/**
 * Minimal storage abstraction for ThornKey encrypted vault persistence across
 * browser (`localStorage`), memory (tests), and Node/CLI environments.
 */
import { WalletError } from "@bramble/core/errors";

export type ThornKeyStorage = {
  readonly get: (key: string) => Promise<string | null>;
  readonly remove: (key: string) => Promise<void>;
  readonly set: (key: string, value: string) => Promise<void>;
};

/**
 * In-memory storage backend for ephemeral sessions and unit tests.
 */
export function createMemoryStorage(initial?: Readonly<Record<string, string>>): ThornKeyStorage {
  const map = new Map<string, string>(initial ? Object.entries(initial) : undefined);
  return {
    get: async (key) => map.get(key) ?? null,
    remove: async (key) => {
      map.delete(key);
    },
    set: async (key, value) => {
      map.set(key, value);
    },
  };
}

/**
 * Browser `localStorage` adapter for `www/embed.js` / `meduwire-wasm`.
 */
export function createBrowserStorage(prefix = "thornkey:"): ThornKeyStorage {
  const storage = (globalThis as { localStorage?: Storage }).localStorage;
  if (!storage) {
    throw new WalletError("Browser localStorage is not available in this environment");
  }
  return {
    get: async (key) => storage.getItem(`${prefix}${key}`),
    remove: async (key) => {
      storage.removeItem(`${prefix}${key}`);
    },
    set: async (key, value) => {
      storage.setItem(`${prefix}${key}`, value);
    },
  };
}
