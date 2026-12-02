/**
 * Balance queries for Heretic City (`sXRP`, `HXT`) and Starknet (`STRK`, `ETH`) tokens.
 */
import { getTokenBalances } from "@bramble/starknet/rpc";
import type { TokenConfig } from "@bramble/wallet-model/preferences";
import { HERETIC_TOKENS, THORNKEY_MAINNET_RPC_URLS } from "./constants";

export type TokenBalance = Awaited<ReturnType<typeof getTokenBalances>>[number];

export type BalanceQueryOptions = {
  readonly extraTokens?: readonly TokenConfig[];
  readonly isolateTokenFailures?: boolean;
  readonly rpcUrls?: readonly string[];
};

export type HereticBalances = {
  readonly address: string;
  readonly tokens: readonly TokenBalance[];
  readonly bySymbol: Readonly<Record<string, TokenBalance>>;
};

/**
 * Reads `sXRP`, `HXT`, `STRK`, and `ETH` balances (plus any `extraTokens`) for
 * `accountAddress` over Starknet Mainnet RPC with endpoint failover.
 */
export async function getHereticBalances(
  accountAddress: string,
  options: BalanceQueryOptions = {},
): Promise<HereticBalances> {
  const tokens = options.extraTokens
    ? [...HERETIC_TOKENS, ...options.extraTokens]
    : HERETIC_TOKENS;
  const results = await getTokenBalances({
    accountAddress,
    isolateTokenFailures: options.isolateTokenFailures ?? true,
    rpcUrls: options.rpcUrls ?? THORNKEY_MAINNET_RPC_URLS,
    tokens,
  });

  const bySymbol: Record<string, TokenBalance> = {};
  for (const entry of results) {
    bySymbol[entry.symbol] = entry;
  }

  return {
    address: accountAddress,
    bySymbol,
    tokens: results,
  };
}
