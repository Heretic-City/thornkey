/**
 * Headless state & approval-queue controller for `@heretic-city/thornkey-ui`.
 *
 * Keeps all state transitions and async approval promises testable without DOM,
 * while driving the Shadow-DOM widget (and any future extension popup).
 */
import type {
  HereticBalances,
  MeduWireApprovalHandler,
  MeduWireApprovalRequest,
  ThornKeyAccountMetadata,
  ThornKeySigner,
  ThornKeyVault,
} from "@heretic-city/thornkey";

export type ThornKeyUiView = "onboarding" | "locked" | "home" | "backup" | "approval";

export type PendingApproval = {
  readonly request: MeduWireApprovalRequest;
  readonly resolve: (approved: boolean) => void;
};

export type ThornKeyUiState = {
  readonly view: ThornKeyUiView;
  readonly account: ThornKeyAccountMetadata | null;
  readonly balances: HereticBalances | null;
  readonly loadingBalances: boolean;
  readonly busy: boolean;
  readonly error: string | null;
  readonly notice: string | null;
  readonly exportedBackup: string | null;
  readonly pendingApproval: PendingApproval | null;
};

export type ThornKeyUiListener = (state: ThornKeyUiState) => void;

export class ThornKeyUiController {
  readonly #vault: ThornKeyVault;
  readonly #signer: ThornKeySigner;
  readonly #listeners = new Set<ThornKeyUiListener>();
  #state: ThornKeyUiState = {
    account: null,
    balances: null,
    busy: false,
    error: null,
    exportedBackup: null,
    loadingBalances: false,
    notice: null,
    pendingApproval: null,
    view: "onboarding",
  };

  constructor(vault: ThornKeyVault, signer: ThornKeySigner) {
    this.#vault = vault;
    this.#signer = signer;
  }

  get state(): ThornKeyUiState {
    return this.#state;
  }

  subscribe(listener: ThornKeyUiListener): () => void {
    this.#listeners.add(listener);
    listener(this.#state);
    return () => {
      this.#listeners.delete(listener);
    };
  }

  /**
   * Initializes view state from vault storage (`onboarding`, `locked`, or `home`).
   */
  async init(): Promise<void> {
    if (this.#vault.isUnlocked()) {
      this.#setState({
        account: this.#vault.getAccountMetadata(),
        error: null,
        view: "home",
      });
      return;
    }
    const hasVault = await this.#vault.hasVault();
    this.#setState({
      account: null,
      error: null,
      view: hasVault ? "locked" : "onboarding",
    });
  }

  /**
   * Approval handler to pass into `createMeduWireProvider(signer, { onApproval })`.
   */
  readonly onApproval: MeduWireApprovalHandler = (request) =>
    new Promise<boolean>((resolve) => {
      if (this.#state.pendingApproval) {
        this.#state.pendingApproval.resolve(false);
      }
      this.#setState({
        error: null,
        notice: null,
        pendingApproval: { request, resolve },
        view: "approval",
      });
    });

  resolveApproval(approved: boolean): void {
    const pending = this.#state.pendingApproval;
    if (!pending) return;
    const nextView: ThornKeyUiView = this.#vault.isUnlocked() ? "home" : "locked";
    this.#setState({
      pendingApproval: null,
      view: nextView,
    });
    pending.resolve(approved);
  }

  setView(view: Exclude<ThornKeyUiView, "approval">): void {
    this.#setState({ error: null, notice: null, view });
  }

  async generateAccount(passphrase: string, label?: string): Promise<void> {
    await this.#runBusy(async () => {
      const account = await this.#vault.generateAccount({
        ...(label !== undefined ? { label } : {}),
        passphrase,
      });
      this.#setState({ account, notice: "Wallet created", view: "home" });
    });
  }

  async importPrivateKey(privateKey: string, passphrase: string, label?: string): Promise<void> {
    await this.#runBusy(async () => {
      const account = await this.#vault.importPrivateKey({
        ...(label !== undefined ? { label } : {}),
        passphrase,
        privateKey,
      });
      this.#setState({ account, notice: "Private key imported", view: "home" });
    });
  }

  async importPortableBackup(
    backupJson: string,
    backupPassphrase: string,
    vaultPassphrase: string,
  ): Promise<void> {
    await this.#runBusy(async () => {
      const account = await this.#vault.importPortableBackup(
        backupJson,
        backupPassphrase,
        vaultPassphrase,
      );
      this.#setState({ account, notice: "Portable backup restored", view: "home" });
    });
  }

  async unlock(passphrase: string): Promise<void> {
    await this.#runBusy(async () => {
      const account = await this.#vault.unlock(passphrase);
      this.#setState({ account, notice: null, view: "home" });
    });
  }

  lock(): void {
    this.#vault.lock();
    this.#setState({
      account: null,
      balances: null,
      error: null,
      exportedBackup: null,
      notice: "Vault locked",
      view: "locked",
    });
  }

  async exportBackup(backupPassphrase: string): Promise<void> {
    await this.#runBusy(async () => {
      const exportedBackup = await this.#vault.exportPortableBackup(backupPassphrase);
      this.#setState({
        exportedBackup,
        notice: "Encrypted backup ready — store it safely",
      });
    });
  }

  async refreshBalances(): Promise<void> {
    if (!this.#vault.isUnlocked()) return;
    this.#setState({ error: null, loadingBalances: true });
    try {
      const balances = await this.#signer.getBalances();
      this.#setState({ balances, loadingBalances: false });
    } catch (error) {
      this.#setState({
        error: error instanceof Error ? error.message : "Failed to load balances",
        loadingBalances: false,
      });
    }
  }

  async #runBusy(fn: () => Promise<void>): Promise<void> {
    this.#setState({ busy: true, error: null, notice: null });
    try {
      await fn();
    } catch (error) {
      this.#setState({
        error: error instanceof Error ? error.message : "Operation failed",
      });
    } finally {
      this.#setState({ busy: false });
    }
  }

  #setState(patch: Partial<ThornKeyUiState>): void {
    this.#state = { ...this.#state, ...patch };
    for (const listener of this.#listeners) {
      listener(this.#state);
    }
  }
}
