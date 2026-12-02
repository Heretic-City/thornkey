/**
 * Heretic City & Starknet Mainnet constants for ThornKey (@heretic-city/thornkey).
 */
import {
  STARKNET_NETWORKS,
  STRK_TOKEN_ADDRESS,
  STRK_TOKEN_DECIMALS,
} from "@bramble/wallet-model/networks";
import type { TokenConfig } from "@bramble/wallet-model/preferences";

export const THORNKEY_COATING_ID = "meduwire-coating-thornkey" as const;

export const SN_MAIN_CHAIN_ID = STARKNET_NETWORKS.SN_MAIN.chainId;

export const THORNKEY_MAINNET_RPC_URLS: readonly [string, ...string[]] =
  STARKNET_NETWORKS.SN_MAIN.rpcUrls;

export const ETH_TOKEN_ADDRESS =
  "0x049d36570d4e46f48e99674bd3fcc84644ddd6b96f7c741b1562b82f9e004dc7" as const;

/**
 * Heretic City Starknet Mainnet contract addresses (`Heretic-City/suite--`).
 */
export const HERETIC_CITY_CONTRACTS = {
  sXRP: "0x05483f80138a35ee902febe115e831ab3fe3126ce54c272c809cabd2984d530c",
  HXT: "0x05fc519eb3EA97146c47550707c2D8473E7373b80AFE41f89596870f2118181c",
  VESTING: "0x0641d232db5fa521659d507dfedd010650a96121addd0d910a67cb9d7558fe8e",
  STRK: STRK_TOKEN_ADDRESS,
  ETH: ETH_TOKEN_ADDRESS,
} as const;

/**
 * Built-in tracked tokens for ThornKey balance queries (`sXRP`, `HXT`, `STRK`, `ETH`).
 */
export const HERETIC_TOKENS: readonly TokenConfig[] = [
  {
    address: HERETIC_CITY_CONTRACTS.sXRP,
    decimals: 18,
    id: `SN_MAIN:${HERETIC_CITY_CONTRACTS.sXRP}`,
    name: "Staked XRP",
    networkId: "SN_MAIN",
    symbol: "sXRP",
  },
  {
    address: HERETIC_CITY_CONTRACTS.HXT,
    decimals: 18,
    id: `SN_MAIN:${HERETIC_CITY_CONTRACTS.HXT}`,
    name: "Heretic Token",
    networkId: "SN_MAIN",
    symbol: "HXT",
  },
  {
    address: HERETIC_CITY_CONTRACTS.STRK,
    decimals: STRK_TOKEN_DECIMALS,
    id: `SN_MAIN:${HERETIC_CITY_CONTRACTS.STRK}`,
    name: "Starknet Token",
    networkId: "SN_MAIN",
    symbol: "STRK",
  },
  {
    address: HERETIC_CITY_CONTRACTS.ETH,
    decimals: 18,
    id: `SN_MAIN:${HERETIC_CITY_CONTRACTS.ETH}`,
    name: "Ether",
    networkId: "SN_MAIN",
    symbol: "ETH",
  },
] as const;

/**
 * Default OpenZeppelin Account class hash on Starknet Mainnet (used when
 * deriving counterfactual addresses in pure-TS mode without Krusty WASM).
 */
export const DEFAULT_OZ_ACCOUNT_CLASS_HASH =
  "0x05b4b537eaa2399e3aa99c4e2e0208ebd6c71bc1467938cd52c798c601e43564" as const;
