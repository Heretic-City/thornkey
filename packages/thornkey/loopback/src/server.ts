/**
 * Localhost-only JSON-RPC/HTTP signing bridge for native `meduwire-gui` and
 * `meduwire-cli` clients.
 *
 * Security boundaries:
 * - Binds strictly to `127.0.0.1` (never `0.0.0.0`).
 * - Requires per-session `Authorization: Bearer <token>` checked with
 *   `crypto.timingSafeEqual`.
 * - Enforces explicit user approval (`onApproval`) before `thornkey_signSnip12`
 *   or `thornkey_executeCalls` executes.
 */
import { randomBytes, timingSafeEqual } from "node:crypto";
import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import { createInterface } from "node:readline/promises";
import type {
  ExecuteCallsOptions,
  MeduWireApprovalHandler,
  MeduWireApprovalRequest,
  ThornKeySigner,
} from "@heretic-city/thornkey";
import type { Call } from "starknet";

const MAX_BODY_BYTES = 256 * 1024;

export type LoopbackServerOptions = {
  readonly signer: ThornKeySigner;
  /** Explicit user-approval callback; required for signing and execution. */
  readonly onApproval: MeduWireApprovalHandler;
  /** Loopback port (default `0` for OS-assigned ephemeral port). */
  readonly port?: number;
  /** Optional pre-shared bearer token (auto-generated if omitted). */
  readonly token?: string;
};

export type LoopbackServerHandle = {
  readonly url: string;
  readonly port: number;
  readonly token: string;
  readonly close: () => Promise<void>;
};

type JsonRpcRequest = {
  readonly jsonrpc?: unknown;
  readonly id?: unknown;
  readonly method?: unknown;
  readonly params?: unknown;
};

const constantTimeTokenMatch = (actual: string | undefined, expected: string): boolean => {
  if (!actual) return false;
  const a = Buffer.from(actual, "utf8");
  const b = Buffer.from(expected, "utf8");
  if (a.length !== b.length) return false;
  return timingSafeEqual(a, b);
};

const readJsonBody = async (req: IncomingMessage): Promise<unknown> => {
  const chunks: Buffer[] = [];
  let total = 0;
  for await (const chunk of req) {
    const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
    total += buf.length;
    if (total > MAX_BODY_BYTES) {
      throw new Error("Request body exceeds 256 KiB limit");
    }
    chunks.push(buf);
  }
  const text = Buffer.concat(chunks).toString("utf8");
  return JSON.parse(text) as unknown;
};

const writeJson = (res: ServerResponse, status: number, body: unknown): void => {
  const payload = JSON.stringify(body);
  res.writeHead(status, {
    "content-length": Buffer.byteLength(payload, "utf8"),
    "content-type": "application/json; charset=utf-8",
  });
  res.end(payload);
};

const rpcError = (
  res: ServerResponse,
  id: unknown,
  code: number,
  message: string,
  status = 200,
): void => {
  writeJson(res, status, {
    error: { code, message },
    id: id ?? null,
    jsonrpc: "2.0",
  });
};

const approveOrThrow = async (
  onApproval: MeduWireApprovalHandler,
  request: MeduWireApprovalRequest,
): Promise<void> => {
  const ok = await onApproval(request);
  if (!ok) {
    throw new Error("User rejected signing request");
  }
};

/**
 * Interactive terminal approval prompt for `meduwire-cli` or daemon use.
 */
export function createCliApprovalPrompt(): MeduWireApprovalHandler {
  return async (request) => {
    const rl = createInterface({
      input: process.stdin,
      output: process.stderr,
    });
    try {
      const summary =
        request.kind === "signSnip12"
          ? `Sign SNIP-12 typed data?`
          : request.kind === "executeCalls"
            ? `Execute ${request.calls.length} Starknet call(s)?`
            : `Allow connection?`;
      const answer = await rl.question(`[ThornKey] ${summary} [y/N]: `);
      return answer.trim().toLowerCase() === "y";
    } finally {
      rl.close();
    }
  };
}

const dispatchRpcMethod = async (
  method: string,
  params: unknown,
  options: LoopbackServerOptions,
): Promise<{ readonly result: unknown } | { readonly code: number; readonly message: string }> => {
  switch (method) {
    case "thornkey_getAddress":
      return { result: await options.signer.getAddress() };
    case "thornkey_getBalances":
      return { result: await options.signer.getBalances() };
    case "thornkey_signSnip12": {
      const p = params as { readonly typedData?: unknown; readonly chainId?: string } | undefined;
      if (!p || p.typedData === undefined) {
        return { code: -32602, message: "Missing params.typedData" };
      }
      await approveOrThrow(options.onApproval, {
        kind: "signSnip12",
        origin: "loopback",
        typedData: p.typedData,
      });
      return {
        result: await options.signer.signSnip12(
          p.typedData,
          p.chainId !== undefined ? { chainId: p.chainId } : undefined,
        ),
      };
    }
    case "thornkey_executeCalls": {
      const p = params as
        | { readonly calls?: readonly Call[]; readonly options?: ExecuteCallsOptions }
        | undefined;
      if (!p || !Array.isArray(p.calls) || p.calls.length === 0) {
        return { code: -32602, message: "Missing params.calls" };
      }
      await approveOrThrow(options.onApproval, {
        calls: p.calls,
        kind: "executeCalls",
        ...(p.options !== undefined ? { options: p.options } : {}),
        origin: "loopback",
      });
      return { result: await options.signer.executeCalls(p.calls, p.options) };
    }
    default:
      return { code: -32601, message: `Method not found: ${method}` };
  }
};

/**
 * Starts the `127.0.0.1` JSON-RPC/HTTP signing bridge.
 */
export async function startLoopbackServer(
  options: LoopbackServerOptions,
): Promise<LoopbackServerHandle> {
  const token = options.token ?? randomBytes(32).toString("hex");
  const expectedHeader = `Bearer ${token}`;

  const server: Server = createServer(async (req, res) => {
    if (req.method === "GET" && req.url === "/health") {
      writeJson(res, 200, { coating: "meduwire-coating-thornkey", ok: true });
      return;
    }

    if (req.method !== "POST" || req.url !== "/rpc") {
      writeJson(res, 404, { error: "Not found" });
      return;
    }

    const authHeader = req.headers["authorization"];
    if (
      !constantTimeTokenMatch(
        typeof authHeader === "string" ? authHeader : undefined,
        expectedHeader,
      )
    ) {
      writeJson(res, 401, { error: "Unauthorized" });
      return;
    }

    let body: JsonRpcRequest;
    try {
      const parsed = await readJsonBody(req);
      if (typeof parsed !== "object" || parsed === null) {
        rpcError(res, null, -32600, "Invalid Request", 400);
        return;
      }
      body = parsed as JsonRpcRequest;
    } catch (error) {
      rpcError(res, null, -32700, error instanceof Error ? error.message : "Parse error", 400);
      return;
    }

    const id = body.id ?? null;
    if (body.jsonrpc !== "2.0" || typeof body.method !== "string") {
      rpcError(res, id, -32600, "Invalid JSON-RPC 2.0 request");
      return;
    }

    try {
      const outcome = await dispatchRpcMethod(body.method, body.params, options);
      if ("code" in outcome) {
        rpcError(res, id, outcome.code, outcome.message);
        return;
      }
      writeJson(res, 200, { id, jsonrpc: "2.0", result: outcome.result });
    } catch (error) {
      rpcError(res, id, -32000, error instanceof Error ? error.message : "Internal error");
    }
  });

  await new Promise<void>((resolve, reject) => {
    server.once("error", reject);
    server.listen(options.port ?? 0, "127.0.0.1", () => {
      server.removeListener("error", reject);
      resolve();
    });
  });

  const addr = server.address();
  if (!addr || typeof addr === "string") {
    throw new Error("Failed to resolve loopback server address");
  }

  return {
    close: () =>
      new Promise<void>((resolve, reject) => {
        server.close((err) => (err ? reject(err) : resolve()));
      }),
    port: addr.port,
    token,
    url: `http://127.0.0.1:${addr.port}`,
  };
}
