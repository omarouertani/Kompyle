import { useEffect, useRef, useSyncExternalStore } from "react";
import { getDesktop } from "@/lib/desktop";
import { matchesShortcut, SHORTCUT_GROUPS, shortcutPlatform, type ShortcutPlatform } from "@/lib/shortcut-bindings";

type AppShortcut = keyof typeof SHORTCUT_GROUPS.global;
const appShortcuts = Object.keys(SHORTCUT_GROUPS.global) as AppShortcut[];
export type DesktopCommand = AppShortcut | "library" | "viewHome" | "viewCV" | "viewLetter" | "viewATS" | "viewApplications";
export type ApplicationsViewId = "board" | "list" | "calendar" | "stats";

/** Second key of a `G` sequence (desktop/shortcuts.json › navigation). */
const GO_VIEWS: Record<string, DesktopCommand> = { h: "viewHome", c: "viewCV", l: "viewLetter", a: "viewATS", k: "viewApplications" };
const GO_APPLICATION_VIEWS: Record<string, ApplicationsViewId> = { b: "board", i: "list", d: "calendar", s: "stats" };
const SEQUENCE_MS = 1500;

/** Single-key shortcuts never fire while typing or inside an overlay. */
export function isTypingOrOverlay(target: EventTarget | null): boolean {
  if (target instanceof Element && target.closest("input, textarea, select, [contenteditable], [role=textbox], [role=combobox]")) return true;
  return !!document.querySelector('[role="dialog"], [role="alertdialog"], [role="menu"]');
}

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
type Handlers = Partial<Record<DesktopCommand | "shortcuts" | "newApplication", () => void>> & {
  applicationsView?: (view: ApplicationsViewId) => void;
};

export function useShortcuts(handlers: Handlers, dismissPalette: () => void) {
  // Latest handlers, without re-registering the listener on every render.
  const ref = useRef({ handlers, dismissPalette });
  useEffect(() => {
    ref.current = { handlers, dismissPalette };
  });

  useEffect(() => {
    const platform = getShortcutPlatform();
    const dispatch = (id: DesktopCommand) => {
      if (id !== "commands") ref.current.dismissPalette();
      ref.current.handlers[id]?.();
    };
    let goPressedAt = 0;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.defaultPrevented || e.repeat || e.isComposing) return;
      const plain = !e.altKey && !e.ctrlKey && !e.metaKey;
      if (plain && e.key.length === 1 && !isTypingOrOverlay(e.target)) {
        const key = e.key.toLowerCase();
        const sequence = goPressedAt && performance.now() - goPressedAt < SEQUENCE_MS;
        goPressedAt = 0;
        if (e.key === "?") {
          e.preventDefault();
          ref.current.handlers.shortcuts?.();
          return;
        }
        if (sequence && GO_VIEWS[key]) {
          e.preventDefault();
          dispatch(GO_VIEWS[key]);
          return;
        }
        if (sequence && GO_APPLICATION_VIEWS[key]) {
          e.preventDefault();
          ref.current.dismissPalette();
          ref.current.handlers.applicationsView?.(GO_APPLICATION_VIEWS[key]);
          return;
        }
        if (key === "g" && !e.shiftKey) {
          goPressedAt = performance.now();
          return;
        }
        if (key === "n" && !e.shiftKey && ref.current.handlers.newApplication) {
          e.preventDefault();
          ref.current.handlers.newApplication();
          return;
        }
      }
      const shortcut = appShortcuts.find((id) => matchesShortcut(id, e, platform));
      if (!shortcut || !ref.current.handlers[shortcut]) return;
      e.preventDefault();
      dispatch(shortcut);
    };
    window.addEventListener("keydown", onKeyDown);
    const removeMenuListener = getDesktop()?.onCommand?.(dispatch);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      removeMenuListener?.();
    };
  }, []);
}

/** Asks the visible export menu to open (it listens for this event). */
export const OPEN_EXPORT_EVENT = "kompyle:open-export";
