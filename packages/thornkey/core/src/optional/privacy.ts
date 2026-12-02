/**
 * Optional STRK20 privacy entrypoint (`@heretic-city/thornkey/privacy`).
 *
 * Re-exports `@bramble/privacy` lazily so bundlers exclude the ~9.5k LOC
 * STRK20 proving/note-discovery stack unless explicitly imported.
 */
export * from "@bramble/privacy/config";
export * from "@bramble/privacy/service";
