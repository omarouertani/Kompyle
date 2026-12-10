import { useEffect, useRef } from "react";
import { getDesktop } from "@/lib/desktop";

/**
 * Keyboard shortcuts of the app (desktop-first). One list for the handlers and
 * for the Settings › Shortcuts table. Texts: messages › Shortcuts.<id>.
 * "Mod" is Ctrl (Cmd on macOS). Chosen not to clash with the text editor
 * (Ctrl+B bold, Ctrl+E center…).
 */
export const SHORTCUTS = [
  { id: "save", mod: true, shift: false, key: "s" },
  { id: "import", mod: true, shift: false, key: "o" },
  { id: "export", mod: true, shift: true, key: "e" },
  { id: "settings", mod: true, shift: false, key: "," },
  { id: "togglePanel", mod: true, shift: false, key: "\\" },
  { id: "cyclePanes", mod: false, shift: false, key: "F6" },
  { id: "tour", mod: false, shift: false, key: "F1" },
] as const;

export type ShortcutId = (typeof SHORTCUTS)[number]["id"];
export type DesktopCommand = ShortcutId | "library" | "viewCV" | "viewLetter" | "viewATS" | "viewApplications";
export type Shortcut = (typeof SHORTCUTS)[number];

const isMac = () => typeof navigator !== "undefined" && /Mac|iPhone|iPad/.test(navigator.platform);

/** Keys of a shortcut as shown to the user: ["Ctrl", "Shift", "E"]. */
export function shortcutKeys(s: Shortcut): string[] {
  const keys: string[] = [];
  if (s.mod) keys.push(isMac() ? "⌘" : "Ctrl");
  if (s.shift) keys.push("Shift");
  keys.push(s.key.length === 1 ? s.key.toUpperCase() : s.key);
  return keys;
}

function matches(s: Shortcut, e: KeyboardEvent): boolean {
  const mod = isMac() ? e.metaKey : e.ctrlKey;
  return mod === s.mod && e.shiftKey === s.shift && !e.altKey && e.key.toLowerCase() === s.key.toLowerCase();
}

/** Runs the handler of a shortcut pressed anywhere in the app. */
export function useShortcuts(handlers: Partial<Record<DesktopCommand, () => void>>) {
  // Latest handlers, without re-registering the listener on every render.
  const ref = useRef(handlers);
  useEffect(() => {
    ref.current = handlers;
  });

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.defaultPrevented || e.repeat) return;
      const shortcut = SHORTCUTS.find((s) => matches(s, e));
      const run = shortcut && ref.current[shortcut.id];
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
