import { useSyncExternalStore } from "react";

const changed = "kompyle:appearance";
type Preference = "density" | "black" | "rail" | "documents" | "tracking" | "recent" | "application_view";

function subscribe(notify: () => void) {
  window.addEventListener(changed, notify);
  window.addEventListener("storage", notify);
  return () => {
    window.removeEventListener(changed, notify);
    window.removeEventListener("storage", notify);
  };
}

const session = new Map<string, string>();

export function useWorkspacePreference(name: Preference, fallback: string) {
  const key = "kompyle_ui_" + name;
  const value = useSyncExternalStore(subscribe, () => {
    // Reading can succeed even when writes fail (quota or read-only storage).
    const temporary = session.get(key);
    if (temporary !== undefined) return temporary;
    try { return localStorage.getItem(key) ?? fallback; }
    catch { return fallback; }
  }, () => fallback);

  function update(next: string) {
    try { localStorage.setItem(key, next); session.delete(key); }
    catch { session.set(key, next); }
    window.dispatchEvent(new Event(changed));
  }
  return [value, update] as const;
}
