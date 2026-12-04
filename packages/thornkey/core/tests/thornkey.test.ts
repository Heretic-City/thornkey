/** Unit tests for @heretic-city/thornkey core, vault, SNIP-12, Paymaster, and MeduWire provider. */
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  buildApproveAndCall,
  createMeduWireProvider,
  createMemoryStorage,
  HERETIC_CITY_CONTRACTS,
  HERETIC_TOKENS,
  SN_MAIN_CHAIN_ID,
  THORNKEY_COATING_ID,
  ThornKeySigner,
  ThornKeyVault,
} from "../src/index";

const TEST_PASSPHRASE = "heretic-city-thornkey-passphrase";
const BACKUP_PASSPHRASE = "portable-backup-passphrase-123";

const sampleSnip12Rev1Auth = (chainId = "SN_MAIN") => ({
  domain: {
    chainId,
    name: "MeduWire",
    revision: "1",
    version: "1",
  },
  message: {
    challenge: "0x1234abcd",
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
});

describe("@heretic-city/thornkey", () => {
  it("exposes Heretic City Mainnet contracts and tracked tokens", () => {
    assert.equal(
      HERETIC_CITY_CONTRACTS.sXRP,
      "0x05483f80138a35ee902febe115e831ab3fe3126ce54c272c809cabd2984d530c",
    );
    assert.equal(
      HERETIC_CITY_CONTRACTS.HXT,
      "0x05fc519eb3EA97146c47550707c2D8473E7373b80AFE41f89596870f2118181c",
    );
    assert.equal(
      HERETIC_CITY_CONTRACTS.VESTING,
      "0x0641d232db5fa521659d507dfedd010650a96121addd0d910a67cb9d7558fe8e",
    );
    assert.deepEqual(
      HERETIC_TOKENS.map((t) => t.symbol),
      ["sXRP", "HXT", "STRK", "ETH"],
    );
  });

  it("generates an account, locks/unlocks, and round-trips portable backup", async () => {
    const storage1 = createMemoryStorage();
    const vault1 = new ThornKeyVault({ storage: storage1 });
    const created = await vault1.generateAccount({
      label: "primary",
      passphrase: TEST_PASSPHRASE,
    });

    assert.ok(created.address.startsWith("0x"));
    assert.equal(vault1.isUnlocked(), true);

    const backupJson = await vault1.exportPortableBackup(BACKUP_PASSPHRASE);
    vault1.lock();
    assert.equal(vault1.isUnlocked(), false);

    await assert.rejects(() => vault1.unlock("wrong-passphrase-1234"), /Incorrect passphrase/);
    const unlocked = await vault1.unlock(TEST_PASSPHRASE);
    assert.equal(unlocked.address, created.address);

    const storage2 = createMemoryStorage();
    const vault2 = new ThornKeyVault({ storage: storage2 });
    const imported = await vault2.importPortableBackup(
      backupJson,
      BACKUP_PASSPHRASE,
      TEST_PASSPHRASE,
    );
    assert.equal(imported.address, created.address);
    assert.equal(imported.publicKeyX, created.publicKeyX);
  });

  it("signs SNIP-12 Rev 1 typed data, verifies locally, and rejects foreign chainId", async () => {
    const vault = new ThornKeyVault();
    await vault.generateAccount({ passphrase: TEST_PASSPHRASE });
    const signer = new ThornKeySigner(vault, { chainId: SN_MAIN_CHAIN_ID });

    const typedData = sampleSnip12Rev1Auth("SN_MAIN");
    const sig = await signer.signSnip12(typedData);
    assert.ok(sig.r.startsWith("0x"));
    assert.ok(sig.s.startsWith("0x"));

    await assert.rejects(
      () => signer.signSnip12(sampleSnip12Rev1Auth("SN_SEPOLIA")),
      /chain does not match/,
    );
  });

  it("executes sponsored Paymaster calls via SNIP-29 JSON-RPC", async () => {
    const vault = new ThornKeyVault();
    await vault.generateAccount({ passphrase: TEST_PASSPHRASE });
    const signer = new ThornKeySigner(vault);
    const typedData = sampleSnip12Rev1Auth("SN_MAIN");

    const seenMethods: string[] = [];
    const mockFetch = (async (_url: RequestInfo | URL, init?: RequestInit) => {
      const payload = JSON.parse(String(init?.body)) as { method: string };
      seenMethods.push(payload.method);
      if (payload.method === "paymaster_buildTransaction") {
        return new Response(
          JSON.stringify({
            id: 1,
            jsonrpc: "2.0",
            result: {
              parameters: { fee_mode: { mode: "sponsored" }, version: "0x1" },
              typed_data: typedData,
            },
          }),
          { status: 200 },
        );
      }
      return new Response(
        JSON.stringify({
          id: 1,
          jsonrpc: "2.0",
          result: { transaction_hash: "0xdeadbeef" },
        }),
        { status: 200 },
      );
    }) as typeof fetch;

    const calls = buildApproveAndCall({
      amount: 1000n,
      spenderAddress: HERETIC_CITY_CONTRACTS.VESTING,
      targetCall: {
        calldata: ["0x1"],
        contractAddress: HERETIC_CITY_CONTRACTS.VESTING,
        entrypoint: "buy_room_pass",
      },
      tokenAddress: HERETIC_CITY_CONTRACTS.HXT,
    });

    const res = await signer.executeCalls(calls, {
      paymaster: {
        fetchImpl: mockFetch,
        mode: "sponsored",
        paymasterUrl: "https://starknet.api.avnu.fi/paymaster/v1",
      },
    });

    assert.equal(res.sponsored, true);
    assert.equal(res.transactionHash, "0xdeadbeef");
    assert.deepEqual(seenMethods, ["paymaster_buildTransaction", "paymaster_executeTransaction"]);
  });

  it("exposes meduwire-coating-thornkey provider with approval gating", async () => {
    const vault = new ThornKeyVault();
    await vault.generateAccount({ passphrase: TEST_PASSPHRASE });
    const signer = new ThornKeySigner(vault);

    let approved = false;
    const provider = createMeduWireProvider(signer, {
      onApproval: async () => approved,
      origin: "https://meduwire.heretic.city",
    });

    assert.equal(provider.coating, THORNKEY_COATING_ID);
    await assert.rejects(() => provider.signSnip12(sampleSnip12Rev1Auth()), /rejected/);

    approved = true;
    const accounts = await provider.requestAccounts();
    assert.equal(accounts.length, 1);
    const sig = await provider.signSnip12(sampleSnip12Rev1Auth());
    assert.ok(sig.r.startsWith("0x"));
  });
});
