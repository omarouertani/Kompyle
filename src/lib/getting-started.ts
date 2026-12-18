import { useSyncExternalStore } from "react";

/** "Getting started" card on Home: dismissal and first export, on this device only (not in backups). */
const KEY = "kompyle_getting_started_v1";
const EVENT = "kompyle:getting-started";

export interface GettingStartedState {
  dismissed?: boolean;
  exported?: boolean;
}

function read(): string {
  try { return localStorage.getItem(KEY) ?? "{}"; } catch { return "{}"; }
}

function parse(raw: string | undefined): GettingStartedState | undefined {
  if (raw === undefined) return undefined;
  try {
    const value: unknown = JSON.parse(raw);
    if (!value || typeof value !== "object") return {};
    const { dismissed, exported } = value as Record<string, unknown>;
    return { dismissed: dismissed === true, exported: exported === true };
  } catch { return {}; }
}

export function updateGettingStarted(patch: GettingStartedState) {
  const next = { ...parse(read()), ...patch };
  try { localStorage.setItem(KEY, JSON.stringify(next)); } catch { /* Not remembered on this device. */ }
  window.dispatchEvent(new Event(EVENT));
}

/** Records the first export (CV or letter), once. */
export function markExported() {
  if (!parse(read())?.exported) updateGettingStarted({ exported: true });
}

const subscribe = (notify: () => void) => {
  window.addEventListener("storage", notify);
  window.addEventListener(EVENT, notify);
  return () => {
    window.removeEventListener("storage", notify);
    window.removeEventListener(EVENT, notify);
  };
};

/** undefined on the server and before hydration. */
export function useGettingStarted(): GettingStartedState | undefined {
  return parse(useSyncExternalStore(subscribe, read, () => undefined));
}
