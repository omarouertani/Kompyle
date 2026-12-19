import { useSyncExternalStore } from "react";

/** Text labels next to the editor toolbar icons (Settings › General), on this device. */
const KEY = "kompyle_toolbar_labels";
const EVENT = "kompyle:toolbar-labels";

const read = () => { try { return localStorage.getItem(KEY) === "1"; } catch { return false; } };
const subscribe = (notify: () => void) => {
  window.addEventListener("storage", notify);
  window.addEventListener(EVENT, notify);
  return () => {
    window.removeEventListener("storage", notify);
    window.removeEventListener(EVENT, notify);
  };
};

export function useToolbarLabels(): boolean {
  return useSyncExternalStore(subscribe, read, () => false);
}

export function setToolbarLabels(on: boolean) {
  try { localStorage.setItem(KEY, on ? "1" : "0"); } catch { /* Not remembered on this device. */ }
  window.dispatchEvent(new Event(EVENT));
}
