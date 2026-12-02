/**
 * Non-custodial encrypted vault for ThornKey (`@heretic-city/thornkey`).
 *
 * Uses `@bramble/vault/encrypted-store` (PBKDF2-SHA-256 + AES-256-GCM with
 * scoped AAD) for both local storage and passphrase-encrypted portable backups.
 */
import { WalletError } from "@bramble/core/errors";
import { hasOnlyKnownKeys, isRecord } from "@bramble/core/json";
import {
  decryptJson,
  encryptJson,
  isEncryptedEnvelope,
} from "@bramble/vault/encrypted-store";
import {
  canonicalFelt,
  isStarkFieldElement,
  isStarkPrivateKey,
} from "@bramble/wallet-model/networks";
import { isVaultPassphrase, MIN_VAULT_PASSPHRASE_LENGTH } from "@bramble/wallet-model/passphrase";
import type { StarkSignature } from "@bramble/wallet-model/signing";
import { DEFAULT_OZ_ACCOUNT_CLASS_HASH } from "../heretic/constants";
import { createPureTsBackend, type ThornKeyCryptoBackend } from "./crypto-backend";
import { createMemoryStorage, type ThornKeyStorage } from "./storage";

const VAULT_STORAGE_KEY = "thornkey.vault.v1";
const VAULT_SCOPE = "thornkey-vault-v1";
const BACKUP_SCOPE = "thornkey-portable-backup-v1";

export type ThornKeyAccountMetadata = {
  readonly address: string;
  readonly publicKeyX: string;
  readonly classHash: string;
  readonly label?: string;
  readonly kind: "mnemonic" | "privateKey";
};

type VaultSecretPayload = {
  readonly version: 1;
  readonly address: string;
  readonly publicKeyX: string;
  readonly classHash: string;
  readonly privateKey: string;
  readonly mnemonic?: string;
  readonly label?: string;
  readonly kind: "mnemonic" | "privateKey";
};

export type ThornKeyPortableBackup = {
  readonly format: "thornkey-backup-v1";
  readonly envelope: ReturnType<typeof encryptJson> extends Promise<infer T> ? T : never;
};

export type ThornKeyVaultOptions = {
  readonly backend?: ThornKeyCryptoBackend;
  readonly storage?: ThornKeyStorage;
  readonly storageKey?: string;
};

const assertPassphrase = (passphrase: string): void => {
  if (!isVaultPassphrase(passphrase)) {
    throw new WalletError(
      `Passphrase must be at least ${MIN_VAULT_PASSPHRASE_LENGTH} characters`,
    );
  }
};

const parseSecretPayload = (raw: unknown): VaultSecretPayload => {
  if (
    !isRecord(raw) ||
    !hasOnlyKnownKeys(raw, [
      "version",
      "address",
      "publicKeyX",
      "classHash",
      "privateKey",
      "mnemonic",
      "label",
      "kind",
    ])
  ) {
    throw new WalletError("Invalid ThornKey vault payload");
  }
  const version = raw["version"];
  const address = raw["address"];
  const publicKeyX = raw["publicKeyX"];
  const classHash = raw["classHash"];
  const privateKey = raw["privateKey"];
  const mnemonic = raw["mnemonic"];
  const label = raw["label"];
  const kind = raw["kind"];

  if (
    version !== 1 ||
    typeof address !== "string" ||
    !isStarkFieldElement(address) ||
    typeof publicKeyX !== "string" ||
    !isStarkFieldElement(publicKeyX) ||
    typeof classHash !== "string" ||
    !isStarkFieldElement(classHash) ||
    typeof privateKey !== "string" ||
    !isStarkPrivateKey(privateKey) ||
    (kind !== "mnemonic" && kind !== "privateKey") ||
    (mnemonic !== undefined && typeof mnemonic !== "string") ||
    (label !== undefined && typeof label !== "string")
  ) {
    throw new WalletError("Corrupted ThornKey vault payload");
  }

  return {
    address: canonicalFelt(address) as string,
    classHash: canonicalFelt(classHash) as string,
    kind,
    ...(label !== undefined ? { label } : {}),
    ...(mnemonic !== undefined ? { mnemonic } : {}),
    privateKey: canonicalFelt(privateKey) as string,
    publicKeyX: canonicalFelt(publicKeyX) as string,
    version: 1,
  };
};

export class ThornKeyVault {
  readonly #backend: ThornKeyCryptoBackend;
  readonly #storage: ThornKeyStorage;
  readonly #storageKey: string;
  #unlocked: VaultSecretPayload | null = null;

  constructor(options: ThornKeyVaultOptions = {}) {
    this.#backend = options.backend ?? createPureTsBackend();
    this.#storage = options.storage ?? createMemoryStorage();
    this.#storageKey = options.storageKey ?? VAULT_STORAGE_KEY;
  }

  get backendKind(): ThornKeyCryptoBackend["kind"] {
    return this.#backend.kind;
  }

  isUnlocked(): boolean {
    return this.#unlocked !== null;
  }

  async hasVault(): Promise<boolean> {
    return (await this.#storage.get(this.#storageKey)) !== null;
  }

  lock(): void {
    this.#unlocked = null;
  }

  getAccountMetadata(): ThornKeyAccountMetadata {
    const secret = this.#requireUnlocked();
    return {
      address: secret.address,
      classHash: secret.classHash,
      kind: secret.kind,
      ...(secret.label !== undefined ? { label: secret.label } : {}),
      publicKeyX: secret.publicKeyX,
    };
  }

  async generateAccount(input: {
    readonly passphrase: string;
    readonly accountClassHash?: string;
    readonly accountIndex?: number;
    readonly addressIndex?: number;
    readonly label?: string;
  }): Promise<ThornKeyAccountMetadata> {
    assertPassphrase(input.passphrase);
    const classHash = input.accountClassHash ?? DEFAULT_OZ_ACCOUNT_CLASS_HASH;

    if (this.#backend.kmsPort) {
      const mnemonic = await this.#backend.kmsPort.generateMnemonic(12);
      return this.importMnemonic({
        ...(input.accountIndex !== undefined ? { accountIndex: input.accountIndex } : {}),
        ...(input.addressIndex !== undefined ? { addressIndex: input.addressIndex } : {}),
        accountClassHash: classHash,
        ...(input.label !== undefined ? { label: input.label } : {}),
        mnemonic,
        passphrase: input.passphrase,
      });
    }

    const privateKey = await this.#backend.generatePrivateKey();
    return this.importPrivateKey({
      accountClassHash: classHash,
      ...(input.label !== undefined ? { label: input.label } : {}),
      passphrase: input.passphrase,
      privateKey,
    });
  }

  async importMnemonic(input: {
    readonly mnemonic: string;
    readonly passphrase: string;
    readonly mnemonicPassphrase?: string;
    readonly accountClassHash?: string;
    readonly accountIndex?: number;
    readonly addressIndex?: number;
    readonly label?: string;
  }): Promise<ThornKeyAccountMetadata> {
    assertPassphrase(input.passphrase);
    const kms = this.#backend.kmsPort;
    if (!kms) {
      throw new WalletError(
        "Mnemonic derivation requires the Krusty KMS backend; use importPrivateKey in pure-TS mode",
      );
    }
    const valid = await kms.validateMnemonic(input.mnemonic);
    if (!valid) {
      throw new WalletError("Invalid BIP-39 mnemonic phrase");
    }
    const classHash = input.accountClassHash ?? DEFAULT_OZ_ACCOUNT_CLASS_HASH;
    const keypair = await kms.deriveStarknetKeypair(
      input.mnemonic,
      input.addressIndex ?? 0,
      input.accountIndex ?? 0,
      input.mnemonicPassphrase,
    );
    const address = await kms.deriveOzAccountAddress(keypair.publicKeyX, classHash);

    const payload: VaultSecretPayload = {
      address: canonicalFelt(address) as string,
      classHash: canonicalFelt(classHash) as string,
      kind: "mnemonic",
      ...(input.label !== undefined ? { label: input.label } : {}),
      mnemonic: input.mnemonic,
      privateKey: keypair.privateKey,
      publicKeyX: keypair.publicKeyX,
      version: 1,
    };

    await this.#persist(payload, input.passphrase);
    this.#unlocked = payload;
    return this.getAccountMetadata();
  }

  async importPrivateKey(input: {
    readonly privateKey: string;
    readonly passphrase: string;
    readonly address?: string;
    readonly accountClassHash?: string;
    readonly label?: string;
  }): Promise<ThornKeyAccountMetadata> {
    assertPassphrase(input.passphrase);
    const classHash = input.accountClassHash ?? DEFAULT_OZ_ACCOUNT_CLASS_HASH;
    const keypair = await this.#backend.deriveKeypairFromPrivateKey(input.privateKey);
    const address = input.address
      ? (canonicalFelt(input.address) as string)
      : await this.#backend.deriveOzAccountAddress(keypair.publicKeyX, classHash);

    if (!isStarkFieldElement(address)) {
      throw new WalletError("Invalid Starknet account address");
    }

    const payload: VaultSecretPayload = {
      address,
      classHash: canonicalFelt(classHash) as string,
      kind: "privateKey",
      ...(input.label !== undefined ? { label: input.label } : {}),
      privateKey: keypair.privateKey,
      publicKeyX: keypair.publicKeyX,
      version: 1,
    };

    await this.#persist(payload, input.passphrase);
    this.#unlocked = payload;
    return this.getAccountMetadata();
  }

  async unlock(passphrase: string): Promise<ThornKeyAccountMetadata> {
    assertPassphrase(passphrase);
    const raw = await this.#storage.get(this.#storageKey);
    if (raw === null) {
      throw new WalletError("No ThornKey vault found in storage");
    }
    let parsed: unknown;
    try {
      parsed = JSON.parse(raw);
    } catch {
      throw new WalletError("Corrupted ThornKey vault storage");
    }
    if (!isEncryptedEnvelope(parsed)) {
      throw new WalletError("Invalid ThornKey vault envelope");
    }
    let decrypted: unknown;
    try {
      decrypted = await decryptJson(parsed, passphrase, VAULT_SCOPE);
    } catch {
      throw new WalletError("Incorrect passphrase or tampered vault");
    }
    this.#unlocked = parseSecretPayload(decrypted);
    return this.getAccountMetadata();
  }

  async exportPortableBackup(backupPassphrase: string): Promise<string> {
    assertPassphrase(backupPassphrase);
    const secret = this.#requireUnlocked();
    const envelope = await encryptJson(secret, backupPassphrase, BACKUP_SCOPE);
    const backup: ThornKeyPortableBackup = {
      envelope,
      format: "thornkey-backup-v1",
    };
    return JSON.stringify(backup);
  }

  async importPortableBackup(
    backupJson: string,
    backupPassphrase: string,
    vaultPassphrase: string,
  ): Promise<ThornKeyAccountMetadata> {
    assertPassphrase(backupPassphrase);
    assertPassphrase(vaultPassphrase);
    let parsed: unknown;
    try {
      parsed = JSON.parse(backupJson);
    } catch {
      throw new WalletError("Invalid ThornKey backup JSON");
    }
    if (
      !isRecord(parsed) ||
      !hasOnlyKnownKeys(parsed, ["format", "envelope"]) ||
      parsed["format"] !== "thornkey-backup-v1" ||
      !isEncryptedEnvelope(parsed["envelope"])
    ) {
      throw new WalletError("Unsupported or malformed ThornKey backup format");
    }
    let decrypted: unknown;
    try {
      decrypted = await decryptJson(parsed["envelope"], backupPassphrase, BACKUP_SCOPE);
    } catch {
      throw new WalletError("Incorrect backup passphrase or corrupted backup");
    }
    const payload = parseSecretPayload(decrypted);
    await this.#persist(payload, vaultPassphrase);
    this.#unlocked = payload;
    return this.getAccountMetadata();
  }

  async signHash(messageHash: string): Promise<StarkSignature> {
    const secret = this.#requireUnlocked();
    return this.#backend.signStarkHash(secret.privateKey, messageHash);
  }

  async #persist(payload: VaultSecretPayload, passphrase: string): Promise<void> {
    const envelope = await encryptJson(payload, passphrase, VAULT_SCOPE);
    await this.#storage.set(this.#storageKey, JSON.stringify(envelope));
  }

  #requireUnlocked(): VaultSecretPayload {
    if (!this.#unlocked) {
      throw new WalletError("ThornKey vault is locked");
    }
    return this.#unlocked;
  }
}
