/** Unit tests for @heretic-city/thornkey-ui controller and approval flow. */
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { createMeduWireProvider, ThornKeySigner, ThornKeyVault } from "@heretic-city/thornkey";
import { ThornKeyUiController } from "../src/index";

const TEST_PASSPHRASE = "heretic-city-thornkey-passphrase";

describe("@heretic-city/thornkey-ui", () => {
  it("transitions onboarding -> home -> locked -> home and handles backup export", async () => {
    const vault = new ThornKeyVault();
    const signer = new ThornKeySigner(vault);
    const ui = new ThornKeyUiController(vault, signer);

    await ui.init();
    assert.equal(ui.state.view, "onboarding");

    await ui.generateAccount(TEST_PASSPHRASE, "main");
    assert.equal(ui.state.view, "home");
    assert.ok(ui.state.account?.address.startsWith("0x"));

    await ui.exportBackup("backup-passphrase-123");
    assert.ok(ui.state.exportedBackup?.includes("thornkey-backup-v1"));

    ui.lock();
    assert.equal(ui.state.view, "locked");
    assert.equal(ui.state.account, null);

    await ui.unlock(TEST_PASSPHRASE);
    assert.equal(ui.state.view, "home");
  });

  it("wires onApproval into MeduWireProvider and resolves approve/reject", async () => {
    const vault = new ThornKeyVault();
    await vault.generateAccount({ passphrase: TEST_PASSPHRASE });
    const signer = new ThornKeySigner(vault);
    const ui = new ThornKeyUiController(vault, signer);
    await ui.init();

    const provider = createMeduWireProvider(signer, {
      onApproval: ui.onApproval,
      origin: "https://meduwire.heretic.city",
    });

    const connectPromise = provider.requestAccounts();
    assert.equal(ui.state.view, "approval");
    assert.equal(ui.state.pendingApproval?.request.kind, "connect");
    ui.resolveApproval(true);

    const accounts = await connectPromise;
    assert.equal(accounts.length, 1);
    assert.equal(ui.state.view, "home");

    const rejectPromise = provider.requestAccounts();
    assert.equal(ui.state.view, "approval");
    ui.resolveApproval(false);
    await assert.rejects(() => rejectPromise, /rejected/);
  });
});
