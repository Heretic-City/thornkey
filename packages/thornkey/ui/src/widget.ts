/**
 * Embeddable Shadow-DOM wallet widget (`mountThornKeyWidget`).
 *
 * Works inside `www/embed.js` / `meduwire-wasm` as well as a standalone
 * browser extension popup/sidepanel with zero framework dependencies.
 */
import type { ThornKeySigner, ThornKeyVault } from "@heretic-city/thornkey";
import { ThornKeyUiController, type ThornKeyUiState } from "./controller";
import { THORNKEY_WIDGET_CSS } from "./styles";

export type ThornKeyWidgetOptions = {
  readonly vault: ThornKeyVault;
  readonly signer: ThornKeySigner;
  readonly networkLabel?: string;
};

export type ThornKeyWidgetHandle = {
  readonly controller: ThornKeyUiController;
  readonly destroy: () => void;
};

const el = <K extends keyof HTMLElementTagNameMap>(
  tag: K,
  className?: string,
  text?: string,
): HTMLElementTagNameMap[K] => {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
};

const shortAddr = (address: string): string =>
  address.length > 14 ? `${address.slice(0, 8)}...${address.slice(-6)}` : address;

/**
 * Mounts the ThornKey Shadow-DOM wallet UI into `container` and returns the
 * controller (including `controller.onApproval`) plus a `destroy()` handle.
 */
export function mountThornKeyWidget(
  container: HTMLElement,
  options: ThornKeyWidgetOptions,
): ThornKeyWidgetHandle {
  const controller = new ThornKeyUiController(options.vault, options.signer);
  const host = el("div");
  const shadow = host.attachShadow({ mode: "open" });

  const style = el("style", undefined, THORNKEY_WIDGET_CSS);
  const root = el("div", "tk-card");
  shadow.append(style, root);
  container.append(host);

  let onboardingTab: "create" | "importKey" | "importBackup" = "create";

  const renderHeader = (state: ThornKeyUiState): HTMLElement => {
    const header = el("div", "tk-header");
    const brand = el("div", "tk-brand", "ThornKey");
    const badge = el("span", "tk-badge", options.networkLabel ?? "Starknet Mainnet");
    header.append(brand, badge);
    if (state.view === "home" || state.view === "backup") {
      const lockBtn = el("button", "tk-btn tk-btn-secondary tk-btn-sm", "Lock");
      lockBtn.type = "button";
      lockBtn.onclick = () => controller.lock();
      header.append(lockBtn);
    }
    return header;
  };

  const renderMessages = (state: ThornKeyUiState): HTMLElement[] => {
    const items: HTMLElement[] = [];
    if (state.error) items.push(el("div", "tk-msg tk-err", state.error));
    if (state.notice) items.push(el("div", "tk-msg tk-ok", state.notice));
    return items;
  };

  const renderOnboarding = (state: ThornKeyUiState): HTMLElement => {
    const wrap = el("div");
    wrap.append(el("h3", "tk-title", "Set up ThornKey"));
    wrap.append(el("p", "tk-sub", "Non-custodial Starknet wallet for Heretic City & MeduWire."));

    const tabs = el("div", "tk-tabs");
    const tabDefs: ReadonlyArray<{ id: typeof onboardingTab; label: string }> = [
      { id: "create", label: "New Wallet" },
      { id: "importKey", label: "Private Key" },
      { id: "importBackup", label: "Backup" },
    ];
    for (const t of tabDefs) {
      const btn = el("button", `tk-tab${onboardingTab === t.id ? " active" : ""}`, t.label);
      btn.type = "button";
      btn.onclick = () => {
        onboardingTab = t.id;
        render(controller.state);
      };
      tabs.append(btn);
    }
    wrap.append(tabs);

    const form = el("form");
    const passInput = el("input", "tk-input");
    passInput.type = "password";
    passInput.placeholder = "Vault passphrase (min 10 chars)";
    passInput.required = true;

    if (onboardingTab === "create") {
      const field = el("div", "tk-field");
      field.append(el("label", "tk-label", "Vault Passphrase"), passInput);
      const submit = el("button", "tk-btn", state.busy ? "Creating..." : "Create Wallet");
      submit.disabled = state.busy;
      form.append(field, submit);
      form.onsubmit = (e) => {
        e.preventDefault();
        void controller.generateAccount(passInput.value);
      };
    } else if (onboardingTab === "importKey") {
      const keyInput = el("input", "tk-input");
      keyInput.type = "password";
      keyInput.placeholder = "0x... Stark private key";
      keyInput.required = true;
      const f1 = el("div", "tk-field");
      f1.append(el("label", "tk-label", "Stark Private Key"), keyInput);
      const f2 = el("div", "tk-field");
      f2.append(el("label", "tk-label", "Vault Passphrase"), passInput);
      const submit = el("button", "tk-btn", state.busy ? "Importing..." : "Import Key");
      submit.disabled = state.busy;
      form.append(f1, f2, submit);
      form.onsubmit = (e) => {
        e.preventDefault();
        void controller.importPrivateKey(keyInput.value, passInput.value);
      };
    } else {
      const backupArea = el("textarea", "tk-textarea");
      backupArea.placeholder = '{"format":"thornkey-backup-v1",...}';
      backupArea.required = true;
      const backupPass = el("input", "tk-input");
      backupPass.type = "password";
      backupPass.placeholder = "Backup passphrase";
      backupPass.required = true;
      const f1 = el("div", "tk-field");
      f1.append(el("label", "tk-label", "Portable Backup JSON"), backupArea);
      const f2 = el("div", "tk-field");
      f2.append(el("label", "tk-label", "Backup Passphrase"), backupPass);
      const f3 = el("div", "tk-field");
      f3.append(el("label", "tk-label", "New Local Vault Passphrase"), passInput);
      const submit = el("button", "tk-btn", state.busy ? "Restoring..." : "Restore Backup");
      submit.disabled = state.busy;
      form.append(f1, f2, f3, submit);
      form.onsubmit = (e) => {
        e.preventDefault();
        void controller.importPortableBackup(backupArea.value, backupPass.value, passInput.value);
      };
    }

    wrap.append(form, ...renderMessages(state));
    return wrap;
  };

  const renderLocked = (state: ThornKeyUiState): HTMLElement => {
    const wrap = el("div");
    wrap.append(el("h3", "tk-title", "Unlock ThornKey"));
    wrap.append(el("p", "tk-sub", "Enter your vault passphrase to unlock signing."));
    const form = el("form");
    const passInput = el("input", "tk-input");
    passInput.type = "password";
    passInput.placeholder = "Vault passphrase";
    passInput.required = true;
    const field = el("div", "tk-field");
    field.append(el("label", "tk-label", "Passphrase"), passInput);
    const submit = el("button", "tk-btn", state.busy ? "Unlocking..." : "Unlock");
    submit.disabled = state.busy;
    form.append(field, submit);
    form.onsubmit = (e) => {
      e.preventDefault();
      void controller.unlock(passInput.value);
    };
    wrap.append(form, ...renderMessages(state));
    return wrap;
  };

  const renderHome = (state: ThornKeyUiState): HTMLElement => {
    const wrap = el("div");
    const addr = state.account?.address ?? "";
    const addrBox = el("div", "tk-addr");
    addrBox.append(el("span", undefined, shortAddr(addr)));
    const copyBtn = el("button", "tk-btn tk-btn-secondary tk-btn-sm", "Copy");
    copyBtn.type = "button";
    copyBtn.onclick = () => {
      void navigator.clipboard?.writeText(addr);
    };
    addrBox.append(copyBtn);
    wrap.append(addrBox);

    const balList = el("div", "tk-balances");
    const symbols = ["sXRP", "HXT", "STRK", "ETH"];
    for (const sym of symbols) {
      const token = state.balances?.bySymbol[sym];
      const row = el("div", "tk-token");
      row.append(
        el("span", "tk-token-sym", sym),
        el("span", "tk-token-val", state.loadingBalances ? "..." : (token?.formatted ?? "0")),
      );
      balList.append(row);
    }
    wrap.append(balList);

    const actions = el("div", "tk-row");
    const refreshBtn = el(
      "button",
      "tk-btn tk-btn-secondary",
      state.loadingBalances ? "Refreshing..." : "Refresh",
    );
    refreshBtn.type = "button";
    refreshBtn.disabled = state.loadingBalances;
    refreshBtn.onclick = () => void controller.refreshBalances();

    const backupBtn = el("button", "tk-btn tk-btn-secondary", "Export Backup");
    backupBtn.type = "button";
    backupBtn.onclick = () => controller.setView("backup");

    actions.append(refreshBtn, backupBtn);
    wrap.append(actions, ...renderMessages(state));
    return wrap;
  };

  const renderBackup = (state: ThornKeyUiState): HTMLElement => {
    const wrap = el("div");
    wrap.append(el("h3", "tk-title", "Portable Encrypted Backup"));
    wrap.append(
      el("p", "tk-sub", "Encrypts your key locally with AES-256-GCM before export."),
    );

    const form = el("form");
    const passInput = el("input", "tk-input");
    passInput.type = "password";
    passInput.placeholder = "Backup passphrase (min 10 chars)";
    passInput.required = true;
    const field = el("div", "tk-field");
    field.append(el("label", "tk-label", "Backup Passphrase"), passInput);
    const submit = el("button", "tk-btn", state.busy ? "Encrypting..." : "Generate Backup");
    submit.disabled = state.busy;
    form.append(field, submit);
    form.onsubmit = (e) => {
      e.preventDefault();
      void controller.exportBackup(passInput.value);
    };
    wrap.append(form);

    if (state.exportedBackup) {
      const pre = el("pre", "tk-pre", state.exportedBackup);
      wrap.append(pre);
    }

    const backBtn = el("button", "tk-btn tk-btn-secondary", "Back");
    backBtn.type = "button";
    backBtn.style.marginTop = "8px";
    backBtn.onclick = () => controller.setView("home");
    wrap.append(backBtn, ...renderMessages(state));
    return wrap;
  };

  const renderApproval = (state: ThornKeyUiState): HTMLElement => {
    const wrap = el("div");
    const req = state.pendingApproval?.request;
    wrap.append(el("h3", "tk-title", "Approval Required"));
    wrap.append(
      el(
        "p",
        "tk-sub",
        `Origin: ${req?.origin ?? "local"} — Action: ${req?.kind ?? "unknown"}`,
      ),
    );
    const preview = el(
      "pre",
      "tk-pre",
      JSON.stringify(
        req?.kind === "signSnip12"
          ? req.typedData
          : req?.kind === "executeCalls"
            ? req.calls
            : { action: "connect" },
        null,
        2,
      ),
    );
    const row = el("div", "tk-row");
    const rejectBtn = el("button", "tk-btn tk-btn-secondary", "Reject");
    rejectBtn.type = "button";
    rejectBtn.onclick = () => controller.resolveApproval(false);

    const approveBtn = el("button", "tk-btn", "Approve");
    approveBtn.type = "button";
    approveBtn.onclick = () => controller.resolveApproval(true);

    row.append(rejectBtn, approveBtn);
    wrap.append(preview, row);
    return wrap;
  };

  const render = (state: ThornKeyUiState): void => {
    root.replaceChildren(renderHeader(state));
    switch (state.view) {
      case "onboarding":
        root.append(renderOnboarding(state));
        break;
      case "locked":
        root.append(renderLocked(state));
        break;
      case "home":
        root.append(renderHome(state));
        break;
      case "backup":
        root.append(renderBackup(state));
        break;
      case "approval":
        root.append(renderApproval(state));
        break;
    }
  };

  const unsubscribe = controller.subscribe(render);
  void controller.init();

  return {
    controller,
    destroy: () => {
      unsubscribe();
      host.remove();
    },
  };
}
