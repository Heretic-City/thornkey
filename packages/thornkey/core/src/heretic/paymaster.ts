/**
 * Gasless Paymaster (SNIP-29 / AVNU) & 1-click Heretic City call builders.
 */
import { WalletError } from "@bramble/core/errors";
import {
  fetchBoundedJson,
  HTTP_BODY_LIMITS,
  HTTP_REQUEST_TIMEOUT_MS,
} from "@bramble/core/http-json";
import { isRecord } from "@bramble/core/json";
import { isTypedDataShape } from "@bramble/starknet/typed-data";
import { createSwapService, type SwapHttp } from "@bramble/transactions/avnu";
import type { StarkSignature } from "@bramble/wallet-model/signing";
import { type Call, CallData, cairo } from "starknet";

export type PaymasterConfig = {
  /** Paymaster JSON-RPC endpoint (e.g. AVNU Mainnet paymaster). */
  readonly paymasterUrl: string;
  /** Optional API key for sponsored gasless transactions (`x-paymaster-api-key`). */
  readonly apiKey?: string;
  /** `"sponsored"` (dapp/Heretic City pays gas) or `"token"` (user pays gas in `feeTokenAddress`). */
  readonly mode: "sponsored" | "token";
  /** Required when `mode === "token"`. */
  readonly feeTokenAddress?: string;
  /** Optional custom fetch implementation. */
  readonly fetchImpl?: typeof fetch;
};

export type PaymasterExecuteResult = {
  readonly transactionHash: string;
  readonly paymasterUrl: string;
  readonly mode: "sponsored" | "token";
};

type JsonRpcResponse = {
  readonly result?: unknown;
  readonly error?: { readonly code?: number; readonly message?: string };
};

const postPaymasterRpc = async (
  config: PaymasterConfig,
  method: string,
  params: unknown,
): Promise<unknown> => {
  const fetchFn = config.fetchImpl ?? globalThis.fetch;
  if (typeof fetchFn !== "function") {
    throw new WalletError("No fetch implementation available for Paymaster RPC");
  }
  const headers: Record<string, string> = {
    "content-type": "application/json",
  };
  if (config.apiKey) {
    headers["x-paymaster-api-key"] = config.apiKey;
  }

  const response = (await fetchBoundedJson(
    fetchFn,
    config.paymasterUrl,
    HTTP_BODY_LIMITS.swap,
    HTTP_REQUEST_TIMEOUT_MS,
    {
      body: JSON.stringify({
        id: 1,
        jsonrpc: "2.0",
        method,
        params,
      }),
      headers,
      method: "POST",
    },
  )) as JsonRpcResponse;

  if (!isRecord(response)) {
    throw new WalletError("Invalid Paymaster JSON-RPC response");
  }
  if (response.error) {
    const msg = response.error.message ?? "Paymaster rejected transaction";
    throw new WalletError(msg);
  }
  if (response.result === undefined) {
    throw new WalletError(`Paymaster ${method} returned empty result`);
  }
  return response.result;
};

/**
 * Executes `calls` via a SNIP-29 Paymaster (`paymaster_buildTransaction` ->
 * SNIP-12 signature -> `paymaster_executeTransaction`).
 */
export async function executeWithPaymaster(input: {
  readonly accountAddress: string;
  readonly calls: readonly Call[];
  readonly config: PaymasterConfig;
  readonly signSnip12: (typedData: unknown) => Promise<StarkSignature>;
}): Promise<PaymasterExecuteResult> {
  if (input.calls.length === 0) {
    throw new WalletError("At least one call is required");
  }
  if (input.config.mode === "token" && !input.config.feeTokenAddress) {
    throw new WalletError("feeTokenAddress is required when paymaster mode is 'token'");
  }

  const feeMode =
    input.config.mode === "sponsored"
      ? { mode: "sponsored" }
      : { gas_token: input.config.feeTokenAddress, mode: "default" };

  const buildResult = await postPaymasterRpc(input.config, "paymaster_buildTransaction", {
    parameters: {
      fee_mode: feeMode,
      version: "0x1",
    },
    transaction: {
      invoke: {
        calls: input.calls.map((call) => ({
          calldata: CallData.compile(call.calldata ?? []),
          selector: call.entrypoint,
          to: call.contractAddress,
        })),
        user_address: input.accountAddress,
      },
      type: "invoke",
    },
  });

  if (!isRecord(buildResult)) {
    throw new WalletError("Invalid paymaster_buildTransaction result");
  }

  const typedData = buildResult["typed_data"];
  const parameters = buildResult["parameters"];
  if (!isTypedDataShape(typedData)) {
    throw new WalletError("Paymaster returned invalid SNIP-12 typed_data");
  }

  const signature = await input.signSnip12(typedData);

  const execResult = await postPaymasterRpc(input.config, "paymaster_executeTransaction", {
    parameters,
    transaction: {
      invoke: {
        signature: [signature.r, signature.s],
        typed_data: typedData,
        user_address: input.accountAddress,
      },
      type: "invoke",
    },
  });

  if (!isRecord(execResult) || typeof execResult["transaction_hash"] !== "string") {
    throw new WalletError("Invalid paymaster_executeTransaction result");
  }

  return {
    mode: input.config.mode,
    paymasterUrl: input.config.paymasterUrl,
    transactionHash: execResult["transaction_hash"],
  };
}

/**
 * Builds a 1-click `[approve, targetCall]` multicall for ERC-20 room passes or
 * token purchases (e.g. `sXRP` / `HXT` / `STRK`).
 */
export function buildApproveAndCall(input: {
  readonly tokenAddress: string;
  readonly spenderAddress: string;
  readonly amount: bigint;
  readonly targetCall: Call;
}): readonly [Call, Call] {
  const approveCall: Call = {
    calldata: CallData.compile({
      amount: cairo.uint256(input.amount),
      spender: input.spenderAddress,
    }),
    contractAddress: input.tokenAddress,
    entrypoint: "approve",
  };
  return [approveCall, input.targetCall];
}

/**
 * Creates an AVNU Mainnet swap service backed by `@bramble/transactions/avnu`
 * (with pinned router & selector validation).
 */
export function createHereticSwapService(http?: SwapHttp) {
  const boundedHttp: SwapHttp =
    http ??
    ((url, init) => {
      const fetchFn = globalThis.fetch;
      if (typeof fetchFn !== "function") {
        throw new WalletError("No fetch implementation available for AVNU swap");
      }
      return fetchFn(url, init);
    });
  return createSwapService({ http: boundedHttp });
}
