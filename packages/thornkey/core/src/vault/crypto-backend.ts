/**
 * Cryptographic backend abstraction for ThornKey.
 *
 * Supports both:
 * 1. `@bramble/kms-krusty` (`@starknetfoundation/krusty-kms-wasm`) for audited
 *    Rust/WASM key derivation and signing.
 * 2. Pure-TS fallback (`starknet.js` `ec.starkCurve` + Web Crypto) for
 *    environments that want zero extra WASM binaries alongside `meduwire-wasm`.
 */
import { WalletError } from "@bramble/core/errors";
import { createKrustyKms } from "@bramble/kms-krusty/adapter";
import type { KmsPort } from "@bramble/vault/kms-port";
import {
  canonicalFelt,
  isStarkFieldElement,
  isStarkPrivateKey,
} from "@bramble/wallet-model/networks";
import type { StarkSignature } from "@bramble/wallet-model/signing";
import { CallData, ec, hash } from "starknet";
import { DEFAULT_OZ_ACCOUNT_CLASS_HASH } from "../heretic/constants";

export type ThornKeyCryptoBackend = {
  readonly kind: "krusty" | "pure-ts";
  readonly deriveOzAccountAddress: (
    publicKeyX: string,
    classHash?: string,
    salt?: string,
  ) => Promise<string>;
  readonly deriveKeypairFromPrivateKey: (privateKey: string) => Promise<{
    readonly privateKey: string;
    readonly publicKeyX: string;
  }>;
  readonly generatePrivateKey: () => Promise<string>;
  readonly signStarkHash: (privateKey: string, messageHash: string) => Promise<StarkSignature>;
  readonly kmsPort?: KmsPort;
};

const toCanonicalHex = (value: string): string => {
  const normalized = canonicalFelt(value);
  if (!normalized) {
    throw new WalletError("Invalid Stark field element");
  }
  return normalized;
};

/**
 * Wraps a loaded `@starknetfoundation/krusty-kms-wasm` module via `@bramble/kms-krusty`.
 */
export function createKrustyBackend(krustyModule: unknown): ThornKeyCryptoBackend {
  const kms = createKrustyKms(krustyModule);
  return {
    deriveKeypairFromPrivateKey: async (privateKey) => {
      if (!isStarkPrivateKey(privateKey)) {
        throw new WalletError("Invalid Stark private key");
      }
      const canonical = toCanonicalHex(privateKey);
      const publicKeyX = toCanonicalHex(ec.starkCurve.getStarkKey(canonical));
      return { privateKey: canonical, publicKeyX };
    },
    deriveOzAccountAddress: async (
      publicKeyX,
      classHash = DEFAULT_OZ_ACCOUNT_CLASS_HASH,
      salt,
    ) => {
      const address = await kms.deriveOzAccountAddress(publicKeyX, classHash, salt);
      return toCanonicalHex(address);
    },
    generatePrivateKey: async () => {
      const bytes = ec.starkCurve.utils.randomPrivateKey();
      const hex = `0x${Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("")}`;
      return toCanonicalHex(hex);
    },
    kind: "krusty",
    kmsPort: kms,
    signStarkHash: (privateKey, messageHash) => kms.signStarkHash(privateKey, messageHash),
  };
}

/**
 * Pure TypeScript crypto backend using `starknet.js` (`ec.starkCurve`) and Web Crypto.
 * Requires no extra WASM binary when embedded in `www/embed.js` / `meduwire-wasm`.
 */
export function createPureTsBackend(): ThornKeyCryptoBackend {
  return {
    deriveKeypairFromPrivateKey: async (privateKey) => {
      if (!isStarkPrivateKey(privateKey)) {
        throw new WalletError("Invalid Stark private key");
      }
      const canonical = toCanonicalHex(privateKey);
      const publicKeyX = toCanonicalHex(ec.starkCurve.getStarkKey(canonical));
      return { privateKey: canonical, publicKeyX };
    },
    deriveOzAccountAddress: async (
      publicKeyX,
      classHash = DEFAULT_OZ_ACCOUNT_CLASS_HASH,
      salt,
    ) => {
      const pk = toCanonicalHex(publicKeyX);
      const constructorCalldata = CallData.compile({ publicKey: pk });
      const address = hash.calculateContractAddressFromHash(
        salt ?? pk,
        classHash,
        constructorCalldata,
        0,
      );
      return toCanonicalHex(address);
    },
    generatePrivateKey: async () => {
      const bytes = ec.starkCurve.utils.randomPrivateKey();
      const hex = `0x${Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("")}`;
      return toCanonicalHex(hex);
    },
    kind: "pure-ts",
    signStarkHash: async (privateKey, messageHash) => {
      if (!isStarkPrivateKey(privateKey)) {
        throw new WalletError("Invalid Stark private key");
      }
      if (!isStarkFieldElement(messageHash)) {
        throw new WalletError("Invalid message hash");
      }
      const sig = ec.starkCurve.sign(messageHash, privateKey);
      const publicKey = toCanonicalHex(ec.starkCurve.getStarkKey(privateKey));
      return {
        publicKey,
        r: toCanonicalHex(`0x${sig.r.toString(16)}`),
        s: toCanonicalHex(`0x${sig.s.toString(16)}`),
      };
    },
  };
}
