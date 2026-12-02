/**
 * MeduWire Browser/WASM Provider (`meduwire-coating-thornkey`).
 *
 * Designed to plug into `www/embed.js` and `meduwire-wasm` without browser
 * extension scaffolding, exposing `getAddress()`, `signSnip12()`,
 * `executeCalls()`, and `getBalances()` behind an optional explicit approval
 * callback.
 */
import { WalletError } from "@bramble/core/errors";
import type { StarkSignature } from "@bramble/wallet-model/signing";
import type { Call } from "starknet";
import type { BalanceQueryOptions, HereticBalances } from "../heretic/balances";
import { THORNKEY_COATING_ID } from "../heretic/constants";
import type { ExecuteCallsOptions, ExecuteCallsResult, ThornKeySigner } from "../signer/signer";

export type MeduWireApprovalRequest =
  | { readonly kind: "connect"; readonly origin?: string }
  | { readonly kind: "signSnip12"; readonly typedData: unknown; readonly origin?: string }
  | {
      readonly kind: "executeCalls";
      readonly calls: readonly Call[];
      readonly options?: ExecuteCallsOptions;
      readonly origin?: string;
    };

export type MeduWireApprovalHandler = (request: MeduWireApprovalRequest) => Promise<boolean>;

export type MeduWireProviderOptions = {
  readonly origin?: string;
  readonly onApproval?: MeduWireApprovalHandler;
};

export type MeduWireProvider = {
  readonly id: "thornkey";
  readonly name: "ThornKey";
  readonly coating: typeof THORNKEY_COATING_ID;
  readonly getAddress: () => Promise<string>;
  readonly requestAccounts: () => Promise<readonly [string]>;
  readonly signSnip12: (typedData: unknown) => Promise<StarkSignature>;
  readonly executeCalls: (
    calls: readonly Call[],
    options?: ExecuteCallsOptions,
  ) => Promise<ExecuteCallsResult>;
  readonly getBalances: (options?: BalanceQueryOptions) => Promise<HereticBalances>;
};

const requireApproval = async (
  handler: MeduWireApprovalHandler | undefined,
  request: MeduWireApprovalRequest,
): Promise<void> => {
  if (!handler) return;
  const approved = await handler(request);
  if (!approved) {
    throw new WalletError("User rejected ThornKey signing request");
  }
};

/**
 * Creates a `meduwire-coating-thornkey` provider bound to a `ThornKeySigner`.
 */
export function createMeduWireProvider(
  signer: ThornKeySigner,
  options: MeduWireProviderOptions = {},
): MeduWireProvider {
  const origin = options.origin;

  return {
    coating: THORNKEY_COATING_ID,
    executeCalls: async (calls, callOptions) => {
      await requireApproval(options.onApproval, {
        calls,
        kind: "executeCalls",
        ...(callOptions !== undefined ? { options: callOptions } : {}),
        ...(origin !== undefined ? { origin } : {}),
      });
      return signer.executeCalls(calls, callOptions);
    },
    getAddress: () => signer.getAddress(),
    getBalances: (balanceOptions) => signer.getBalances(balanceOptions),
    id: "thornkey",
    name: "ThornKey",
    requestAccounts: async () => {
      await requireApproval(options.onApproval, {
        kind: "connect",
        ...(origin !== undefined ? { origin } : {}),
      });
      const address = await signer.getAddress();
      return [address];
    },
    signSnip12: async (typedData) => {
      await requireApproval(options.onApproval, {
        kind: "signSnip12",
        ...(origin !== undefined ? { origin } : {}),
        typedData,
      });
      return signer.signSnip12(typedData);
    },
  };
}
