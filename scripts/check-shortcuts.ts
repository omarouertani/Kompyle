import assert from "node:assert/strict";
import { matchesShortcut, shortcutAria, shortcutKeys, shortcutPlatform, SHORTCUT_GROUPS, type ShortcutId } from "../src/lib/shortcut-bindings";

const ids = Object.values(SHORTCUT_GROUPS).flatMap(Object.keys) as ShortcutId[];
for (const [platform, userAgent] of [["win32", "Win32"], ["darwin", "MacIntel"], ["linux", "Linux x86_64"]] as const) {
  assert.equal(shortcutPlatform(userAgent), platform);
  const mac = platform === "darwin";
  const primary = mac ? "⌘" : "Ctrl";
  assert.deepEqual(shortcutKeys("commands", platform), [primary, "K"]);
  assert.deepEqual(shortcutKeys("togglePanel", platform), [primary, "Shift", "L"]);
  assert.deepEqual(shortcutKeys("redo", platform), platform === "win32" ? ["Ctrl", "Y"] : [primary, "Shift", "Z"]);
  assert.equal(shortcutAria("togglePanel", platform), (mac ? "Meta" : "Control") + "+Shift+L");
  for (const layout of ["AZERTY", "QWERTY"]) {
    for (const id of ids) {
      const keys = shortcutKeys(id, platform);
      const key = keys.at(-1)!;
      const shiftKey = keys.includes("Shift");
      const event = {
        key: id === "fitCanvas" && layout === "AZERTY" ? "à" : key.length === 1 && !shiftKey ? key.toLowerCase() : key,
        code: id === "fitCanvas" ? "Digit0" : layout === "AZERTY" && key === "Z" ? "KeyW" : "Key" + key,
        ctrlKey: keys.includes("Ctrl"), metaKey: keys.includes("⌘"), shiftKey, altKey: false,
      };
      assert.deepEqual(ids.filter((other) => matchesShortcut(other, event, platform)), [id], [platform, layout, id].join(" "));
      for (const modifier of ["shiftKey", "ctrlKey", "metaKey", "altKey"] as const) {
        assert.equal(matchesShortcut(id, { ...event, [modifier]: !event[modifier] }, platform), false);
      }
    }
  }
}
console.log("Shortcut checks passed on three simulated platforms and two layouts.");
