/**
 * Browser-owned side-panel composition root. Hardware access and the wall
 * clock are injected into the presentation package so UI code cannot
 * instantiate transports or read time itself.
 */
import { ledgerConnector } from "@bramble/ledger-browser/connector";
import { startWalletUi } from "@bramble/wallet-ui/start";
import { resolveExtensionApi } from "../extension-api";

await startWalletUi(
  ledgerConnector,
  resolveExtensionApi<NonNullable<Parameters<typeof startWalletUi>[1]>>(),
  () => Date.now(),
);

const DEFAULT_GOS_URL = "https://shai.heretic.city";
let meduwireMounted = false;

const tabButtons = Array.from(document.querySelectorAll<HTMLButtonElement>(".tk-tab-btn"));
const tabPanels = Array.from(document.querySelectorAll<HTMLElement>(".tk-tab-panel"));
const meduwirePanel = document.getElementById("tab-meduwire");
const gosUrlInput = document.getElementById("gos-url-input") as HTMLInputElement | null;
const gosLoadBtn = document.getElementById("gos-load-btn");

const getSavedGosUrl = (): string =>
  window.localStorage.getItem("tk_gos_url")?.trim() || DEFAULT_GOS_URL;

const openGosUrl = (rawUrl: string): void => {
  const url = rawUrl.trim() || DEFAULT_GOS_URL;
  window.localStorage.setItem("tk_gos_url", url);
  if (gosUrlInput) gosUrlInput.value = url;
  window.open(url, "_blank", "noopener,noreferrer");
};

if (gosUrlInput) {
  gosUrlInput.value = getSavedGosUrl();
}
gosLoadBtn?.addEventListener("click", () => {
  openGosUrl(gosUrlInput?.value ?? DEFAULT_GOS_URL);
});

const mountMeduWire = async (): Promise<void> => {
  if (meduwireMounted || !meduwirePanel) return;
  meduwireMounted = true;
  try {
    const meduwireModulePath = "../coatings/meduwire/embed.js";
    await import(/* @vite-ignore */ meduwireModulePath);
    const el = document.createElement("meduwire-channel");
    el.setAttribute("relay", "wss://relay.meduwire.com");
    el.style.display = "block";
    el.style.height = "100%";
    meduwirePanel.replaceChildren(el);
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    meduwirePanel.textContent = `Failed to load MeduWire coating: ${msg}`;
  }
};

for (const btn of tabButtons) {
  btn.addEventListener("click", () => {
    const target = btn.dataset["tab"] ?? "wallet";
    for (const b of tabButtons) b.classList.toggle("active", b === btn);
    for (const p of tabPanels) p.classList.toggle("active", p.id === `tab-${target}`);
    if (target === "meduwire") {
      void mountMeduWire();
    }
  });
}
