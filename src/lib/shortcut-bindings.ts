import bindings from "../../desktop/shortcuts.json";

export const SHORTCUT_GROUPS = bindings;
export type ShortcutPlatform = "win32" | "darwin" | "linux";
export type ShortcutId = keyof typeof bindings.global | keyof typeof bindings.navigation | keyof typeof bindings.assistant | keyof typeof bindings.canvas;

const shortcuts = { ...bindings.global, ...bindings.navigation, ...bindings.assistant, ...bindings.canvas };

export function shortcutPlatform(value: string): ShortcutPlatform {
  if (/^(darwin|mac|iphone|ipad)/i.test(value)) return "darwin";
  if (/linux|x11/i.test(value)) return "linux";
  return "win32";
}

function bindingKeys(id: ShortcutId, platform: ShortcutPlatform): string[] {
  const binding = shortcuts[id];
  return (typeof binding === "string" ? binding : binding[platform]).split("+");
}

export function shortcutKeys(id: ShortcutId, platform: ShortcutPlatform): string[] {
  return bindingKeys(id, platform).map((key) => key === "Primary" ? (platform === "darwin" ? "⌘" : "Ctrl") : key);
}

export function shortcutAria(id: ShortcutId, platform: ShortcutPlatform): string {
  return bindingKeys(id, platform)
    .map((key) => key === "Primary" ? (platform === "darwin" ? "Meta" : "Control") : key)
    .join("+");
}

type ShortcutEvent = Pick<KeyboardEvent, "key" | "ctrlKey" | "metaKey" | "shiftKey" | "altKey">;

export function matchesShortcut(id: ShortcutId, event: ShortcutEvent, platform: ShortcutPlatform): boolean {
  const keys = bindingKeys(id, platform);
  const primary = keys.includes("Primary");
  return !event.altKey
    && event.metaKey === (primary && platform === "darwin")
    && event.ctrlKey === (primary && platform !== "darwin")
    && event.shiftKey === keys.includes("Shift")
    // On AZERTY, the 0 key can produce “à” without Shift.
    && (event.key.toLowerCase() === keys.at(-1)?.toLowerCase()
      || (id === "fitCanvas" && "code" in event && event.code === "Digit0"));
}
