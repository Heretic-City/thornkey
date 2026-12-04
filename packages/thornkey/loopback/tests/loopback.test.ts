/** Unit tests for @heretic-city/thornkey-loopback JSON-RPC/HTTP server. */
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { ThornKeySigner, ThornKeyVault } from "@heretic-city/thornkey";
import { startLoopbackServer } from "../src/index";

const TEST_PASSPHRASE = "heretic-city-thornkey-passphrase";

const sampleSnip12 = {
  domain: {
    chainId: "SN_MAIN",
    name: "MeduWire",
    revision: "1",
    version: "1",
  },
  message: {
    challenge: "0x1234",
    identity: "0x02",
  },
  primaryType: "MeduWireAuth",
  types: {
    MeduWireAuth: [
      { name: "identity", type: "felt" },
      { name: "challenge", type: "felt" },
    ],
    StarknetDomain: [
      { name: "name", type: "shortstring" },
      { name: "version", type: "shortstring" },
      { name: "chainId", type: "shortstring" },
      { name: "revision", type: "shortstring" },
    ],
  },
};

describe("@heretic-city/thornkey-loopback", () => {
  it("enforces bearer auth and explicit approval over 127.0.0.1", async () => {
    const vault = new ThornKeyVault();
    const meta = await vault.generateAccount({ passphrase: TEST_PASSPHRASE });
    const signer = new ThornKeySigner(vault);

    let allowSigning = false;
    const server = await startLoopbackServer({
      onApproval: async () => allowSigning,
      signer,
    });

    try {
      const healthRes = await fetch(`${server.url}/health`);
      assert.equal(healthRes.status, 200);

      const unauthRes = await fetch(`${server.url}/rpc`, {
        body: JSON.stringify({ id: 1, jsonrpc: "2.0", method: "thornkey_getAddress" }),
        headers: { "content-type": "application/json" },
        method: "POST",
      });
      assert.equal(unauthRes.status, 401);

      const addrRes = await fetch(`${server.url}/rpc`, {
        body: JSON.stringify({ id: 1, jsonrpc: "2.0", method: "thornkey_getAddress" }),
        headers: {
          authorization: `Bearer ${server.token}`,
          "content-type": "application/json",
        },
        method: "POST",
      });
      const addrBody = (await addrRes.json()) as { result: string };
      assert.equal(addrBody.result, meta.address);

      const deniedRes = await fetch(`${server.url}/rpc`, {
        body: JSON.stringify({
          id: 2,
          jsonrpc: "2.0",
          method: "thornkey_signSnip12",
          params: { typedData: sampleSnip12 },
        }),
        headers: {
          authorization: `Bearer ${server.token}`,
          "content-type": "application/json",
        },
        method: "POST",
      });
      const deniedBody = (await deniedRes.json()) as { error: { message: string } };
      assert.match(deniedBody.error.message, /rejected/);

      allowSigning = true;
      const okRes = await fetch(`${server.url}/rpc`, {
        body: JSON.stringify({
          id: 3,
          jsonrpc: "2.0",
          method: "thornkey_signSnip12",
          params: { typedData: sampleSnip12 },
        }),
        headers: {
          authorization: `Bearer ${server.token}`,
          "content-type": "application/json",
        },
        method: "POST",
      });
      const okBody = (await okRes.json()) as { result: { r: string; s: string } };
      assert.ok(okBody.result.r.startsWith("0x"));
      assert.ok(okBody.result.s.startsWith("0x"));
    } finally {
      await server.close();
    }
  });
});
