/**
 * Scoped Shadow-DOM stylesheet for the ThornKey embeddable wallet widget.
 */
export const THORNKEY_WIDGET_CSS = `
:host {
  --tk-bg: #0c0d10;
  --tk-surface: #14161c;
  --tk-surface-2: #1c1f28;
  --tk-border: #2a2e3b;
  --tk-text: #f3f4f6;
  --tk-muted: #9ca3af;
  --tk-accent: #e11d48;
  --tk-accent-hover: #be123c;
  --tk-ok: #10b981;
  --tk-err: #f87171;
  font-family: ui-sans-serif, system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif;
  color: var(--tk-text);
  display: block;
}
* { box-sizing: border-box; }
.tk-card {
  background: var(--tk-bg);
  border: 1px solid var(--tk-border);
  border-radius: 14px;
  padding: 16px;
  width: 100%;
  max-width: 380px;
  box-shadow: 0 12px 32px rgba(0, 0, 0, 0.45);
}
.tk-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  margin-bottom: 14px;
  padding-bottom: 10px;
  border-bottom: 1px solid var(--tk-border);
}
.tk-brand {
  font-weight: 700;
  font-size: 15px;
  letter-spacing: 0.03em;
  display: flex;
  align-items: center;
  gap: 8px;
}
.tk-badge {
  font-size: 11px;
  padding: 2px 8px;
  border-radius: 999px;
  background: var(--tk-surface-2);
  color: var(--tk-muted);
  border: 1px solid var(--tk-border);
}
.tk-title { font-size: 15px; font-weight: 600; margin: 0 0 6px; }
.tk-sub { font-size: 12px; color: var(--tk-muted); margin: 0 0 12px; line-height: 1.4; }
.tk-field { display: flex; flex-direction: column; gap: 6px; margin-bottom: 10px; }
.tk-label { font-size: 12px; color: var(--tk-muted); }
.tk-input, .tk-textarea {
  background: var(--tk-surface);
  border: 1px solid var(--tk-border);
  border-radius: 8px;
  color: var(--tk-text);
  padding: 8px 10px;
  font-size: 13px;
  width: 100%;
  font-family: inherit;
}
.tk-textarea { min-height: 74px; resize: vertical; font-family: ui-monospace, monospace; font-size: 11px; }
.tk-input:focus, .tk-textarea:focus { outline: none; border-color: var(--tk-accent); }
.tk-row { display: flex; gap: 8px; align-items: center; }
.tk-btn {
  background: var(--tk-accent);
  color: #fff;
  border: none;
  border-radius: 8px;
  padding: 9px 12px;
  font-size: 13px;
  font-weight: 600;
  cursor: pointer;
  width: 100%;
}
.tk-btn:hover { background: var(--tk-accent-hover); }
.tk-btn:disabled { opacity: 0.5; cursor: not-allowed; }
.tk-btn-secondary {
  background: var(--tk-surface-2);
  color: var(--tk-text);
  border: 1px solid var(--tk-border);
}
.tk-btn-secondary:hover { background: #262a36; }
.tk-btn-sm { padding: 5px 9px; font-size: 12px; width: auto; }
.tk-tabs { display: flex; gap: 6px; margin-bottom: 12px; }
.tk-tab {
  flex: 1;
  background: var(--tk-surface);
  color: var(--tk-muted);
  border: 1px solid var(--tk-border);
  border-radius: 8px;
  padding: 6px 8px;
  font-size: 12px;
  cursor: pointer;
}
.tk-tab.active {
  background: var(--tk-surface-2);
  color: var(--tk-text);
  border-color: var(--tk-accent);
}
.tk-addr {
  background: var(--tk-surface);
  border: 1px solid var(--tk-border);
  border-radius: 8px;
  padding: 8px 10px;
  font-family: ui-monospace, monospace;
  font-size: 12px;
  display: flex;
  align-items: center;
  justify-content: space-between;
  margin-bottom: 12px;
}
.tk-balances { display: flex; flex-direction: column; gap: 6px; margin-bottom: 12px; }
.tk-token {
  background: var(--tk-surface);
  border: 1px solid var(--tk-border);
  border-radius: 8px;
  padding: 8px 10px;
  display: flex;
  justify-content: space-between;
  align-items: center;
  font-size: 13px;
}
.tk-token-sym { font-weight: 600; }
.tk-token-val { font-family: ui-monospace, monospace; }
.tk-msg { font-size: 12px; margin-top: 8px; line-height: 1.4; }
.tk-err { color: var(--tk-err); }
.tk-ok { color: var(--tk-ok); }
.tk-pre {
  background: var(--tk-surface);
  border: 1px solid var(--tk-border);
  border-radius: 8px;
  padding: 8px;
  font-family: ui-monospace, monospace;
  font-size: 11px;
  max-height: 150px;
  overflow: auto;
  white-space: pre-wrap;
  word-break: break-all;
  margin-bottom: 12px;
}
`;
