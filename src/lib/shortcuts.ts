import { useEffect, useRef, useSyncExternalStore } from "react";
import { getDesktop } from "@/lib/desktop";
import { matchesShortcut, SHORTCUT_GROUPS, shortcutPlatform, type ShortcutPlatform } from "@/lib/shortcut-bindings";

type AppShortcut = keyof typeof SHORTCUT_GROUPS.global;
const appShortcuts = Object.keys(SHORTCUT_GROUPS.global) as AppShortcut[];
export type DesktopCommand = AppShortcut | "library" | "viewCV" | "viewLetter" | "viewATS" | "viewApplications";

export function getShortcutPlatform(): ShortcutPlatform {
  if (typeof window === "undefined") return "win32";
  return shortcutPlatform(getDesktop()?.platform || navigator.platform || navigator.userAgent);
}

const subscribe = () => () => {};
const serverPlatform = (): ShortcutPlatform => "win32";

export function useShortcutPlatform(): ShortcutPlatform {
  return useSyncExternalStore(subscribe, getShortcutPlatform, serverPlatform);
}

/** Runs the handler of a shortcut pressed anywhere in the app. */
export function useShortcuts(handlers: Partial<Record<DesktopCommand, () => void>>) {
  // Latest handlers, without re-registering the listener on every render.
  const ref = useRef(handlers);
  useEffect(() => {
    ref.current = handlers;
  });

  useEffect(() => {
    const platform = getShortcutPlatform();
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.defaultPrevented || e.repeat || e.isComposing) return;
      const shortcut = appShortcuts.find((id) => matchesShortcut(id, e, platform));
      const run = shortcut && ref.current[shortcut];
      if (!run) return;
      e.preventDefault();
      run();
    };
    window.addEventListener("keydown", onKeyDown);
    const removeMenuListener = getDesktop()?.onCommand?.((command) => ref.current[command]?.());
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      removeMenuListener?.();
    };
  }, []);
}

/** Asks the visible export menu to open (it listens for this event). */
export const OPEN_EXPORT_EVENT = "kompyle:open-export";
