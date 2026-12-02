/**
 * ThornKey Signer: clean, non-custodial Starknet signer API (`getAddress`,
 * `signSnip12`, `executeCalls`, `getBalances`, `verifyIsValidSignature`).
 */
import { WalletError } from "@bramble/core/errors";
import { verifyStarkSignature } from "@bramble/starknet/signature-verify";
import { typedDataHashForChain } from "@bramble/starknet/typed-data";
import type { StarkSignature } from "@bramble/wallet-model/signing";
import { Account, CallData, RpcProvider, Signer, type Call } from "starknet";
import { getHereticBalances, type BalanceQueryOptions, type HereticBalances } from "../heretic/balances";
import { SN_MAIN_CHAIN_ID, THORNKEY_MAINNET_RPC_URLS } from "../heretic/constants";
import { executeWithPaymaster, type PaymasterConfig } from "../heretic/paymaster";
import type { ThornKeyVault } from "../vault/vault";

export type ExecuteCallsOptions = {
  readonly paymaster?: PaymasterConfig;
};

export type ExecuteCallsResult = {
  readonly transactionHash: string;
  readonly sponsored: boolean;
};

export type SignSnip12Options = {
  readonly chainId?: string;
};

export type ThornKeySignerOptions = {
  readonly chainId?: string;
  readonly rpcUrls?: readonly [string, ...string[]];
};

const VALID_SIGNATURE_MAGIC = "0x56414c4944"; // shortString("VALID")

export class ThornKeySigner {
  readonly #vault: ThornKeyVault;
  readonly #chainId: string;
  readonly #rpcUrls: readonly [string, ...string[]];

  constructor(vault: ThornKeyVault, options: ThornKeySignerOptions = {}) {
    this.#vault = vault;
    this.#chainId = options.chainId ?? SN_MAIN_CHAIN_ID;
    this.#rpcUrls = options.rpcUrls ?? THORNKEY_MAINNET_RPC_URLS;
  }

  get chainId(): string {
    return this.#chainId;
  }

  async getAddress(): Promise<string> {
    return this.#vault.getAccountMetadata().address;
  }

  async getPublicKey(): Promise<string> {
    return this.#vault.getAccountMetadata().publicKeyX;
  }

  /**
   * Computes the hardened SNIP-12 Rev 1 / Rev 0 message hash (enforcing
   * `domain.chainId` == active chainId) and signs it with the unlocked vault key.
   */
  async signSnip12(typedData: unknown, options: SignSnip12Options = {}): Promise<StarkSignature> {
    const address = await this.getAddress();
    const expectedChainId = options.chainId ?? this.#chainId;
    const messageHash = typedDataHashForChain(typedData, address, expectedChainId);
    return this.#vault.signHash(messageHash);
  }

  /**
   * Local curve verification of a `(r, s)` signature over `messageHash`, plus
   * optional on-chain `ISRC-6` `is_valid_signature` check.
   */
  async verifySignature(input: {
    readonly messageHash: string;
    readonly signature: StarkSignature;
    readonly onChain?: boolean;
  }): Promise<boolean> {
    const meta = this.#vault.getAccountMetadata();
    const localValid = verifyStarkSignature({
      hash: input.messageHash,
      publicKeyX: meta.publicKeyX,
      signature: input.signature,
    });
    if (!localValid || !input.onChain) {
      return localValid;
    }

    const provider = new RpcProvider({ nodeUrl: this.#rpcUrls[0] });
    try {
      const res = await provider.callContract(
        {
          calldata: CallData.compile({
            hash: input.messageHash,
            signature: [input.signature.r, input.signature.s],
          }),
          contractAddress: meta.address,
          entrypoint: "is_valid_signature",
        },
        "latest",
      );
      const first = res[0];
      return typeof first === "string" && BigInt(first) === BigInt(VALID_SIGNATURE_MAGIC);
    } catch {
      return false;
    }
  }

  /**
   * Executes one or more Starknet calls directly via RPC or sponsored/gasless
   * via a SNIP-29 Paymaster.
   */
  async executeCalls(
    calls: readonly Call[],
    options: ExecuteCallsOptions = {},
  ): Promise<ExecuteCallsResult> {
    if (calls.length === 0) {
      throw new WalletError("executeCalls requires at least one call");
    }
    const address = await this.getAddress();

    if (options.paymaster) {
      const res = await executeWithPaymaster({
        accountAddress: address,
        calls,
        config: options.paymaster,
        signSnip12: (typedData) => this.signSnip12(typedData),
      });
      return {
        sponsored: res.mode === "sponsored",
        transactionHash: res.transactionHash,
      };
    }

    const provider = new RpcProvider({ nodeUrl: this.#rpcUrls[0] });
    const vaultSigner = new (class extends Signer {
      readonly #signHash: (hash: string) => Promise<StarkSignature>;
      constructor(signHash: (hash: string) => Promise<StarkSignature>) {
        super("0x1");
        this.#signHash = signHash;
      }
      override async getPubKey(): Promise<string> {
        throw new WalletError("Direct getPubKey not supported on vault signer");
      }
      protected override async signRaw(messageHash: string): Promise<[string, string]> {
        const sig = await this.#signHash(messageHash);
        return [sig.r, sig.s];
      }
    })((hash) => this.#vault.signHash(hash));

    const account = new Account({
      address,
      provider,
      signer: vaultSigner,
    });
    const tx = await account.execute([...calls]);
    return {
      sponsored: false,
      transactionHash: tx.transaction_hash,
    };
  }

  /**
   * Queries `sXRP`, `HXT`, `STRK`, and `ETH` balances for the active account.
   */
  async getBalances(options: BalanceQueryOptions = {}): Promise<HereticBalances> {
    const address = await this.getAddress();
    return getHereticBalances(address, {
      rpcUrls: this.#rpcUrls,
      ...options,
    });
  }
}
