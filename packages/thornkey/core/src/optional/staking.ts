/**
 * Optional Starknet staking entrypoint (`@heretic-city/thornkey/staking`).
 *
 * Re-exports `@bramble/transactions` staking primitives lazily so they incur
 * zero bundle size unless explicitly imported.
 */
export * from "@bramble/transactions/staking-calls";
export * from "@bramble/transactions/staking-directory";
export * from "@bramble/transactions/staking-positions";
