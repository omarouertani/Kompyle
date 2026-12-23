/**
 * Saved AI keys, without Electron or a browser: the desktop vault with a fake
 * system encryption, and the key store (src/lib/api-keys.ts) on top of it.
 *
 *   npm run api-keys:check
 */
import assert from "node:assert/strict";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import os from "node:os";
import path from "node:path";

const require = createRequire(path.join(process.cwd(), "scripts", "check-api-keys.ts"));
const { createKeyVault } = require("../desktop/key-vault.cjs");

const SECRET = "fictional-groq-key";
const flip = (data: Buffer) => Buffer.from(data.map(byte => byte ^ 0x5a));
const fakeSystem = (backend = "gnome_libsecret", available = true) => ({
  getSelectedStorageBackend: () => backend,
  isAsyncEncryptionAvailable: async () => available,
  encryptStringAsync: async (text: string) => flip(Buffer.from("ok:" + text)),
  decryptStringAsync: async (data: Buffer) => {
    const text = flip(data).toString();
    if (!text.startsWith("ok:")) throw new Error("wrong user");
    return { result: text.slice(3), shouldReEncrypt: false };
  },
});

async function checkDesktopVault(folder: string) {
  const file = path.join(folder, "ai-keys.json");
  const open = (system = fakeSystem()) => createKeyVault({ file, safeStorage: system, platform: "linux" });
  const vault = open();
  assert.deepEqual(await vault.load(), {});
  // Simultaneous saves all reach the disk, in order.
  assert.deepEqual(await Promise.all([vault.save("groq", SECRET), vault.save("cloudflare", "a:b"), vault.save("google", "g")]), [true, true, true]);
  assert.ok(!readFileSync(file, "utf-8").includes(SECRET), "never in plain text");
  assert.deepEqual(Object.entries(await open().load()), [["groq", SECRET], ["cloudflare", "a:b"], ["google", "g"]], "kept after a restart, in order");
  await vault.save("google", "");
  assert.ok(!readFileSync(file, "utf-8").includes("google"), "deleted from the disk");
  for (const [id, value] of [["../x", "v"], ["__proto__", "v"], ["groq", 3], ["groq", "x".repeat(5000)]]) assert.equal(await vault.save(id, value), false);

  // One unreadable key does not lose the others.
  const stored = JSON.parse(readFileSync(file, "utf-8"));
  writeFileSync(file, JSON.stringify({ ...stored, keys: { ...stored.keys, cloudflare: "AAAA" } }));
  assert.deepEqual(await vault.load(), { groq: SECRET });

  // Linux without a real vault, or encryption off: nothing is written.
  for (const system of [fakeSystem("basic_text"), fakeSystem("unknown"), fakeSystem("kwallet6", false)]) {
    const weak = createKeyVault({ file: path.join(folder, "weak.json"), safeStorage: system, platform: "linux" });
    assert.equal(await weak.load(), null);
    assert.equal(await weak.save("groq", SECRET), false);
  }
  assert.ok(!existsSync(path.join(folder, "weak.json")));
  console.log("✓ coffre du bureau : chiffré, ordonné, effaçable");
}

const settle = () => new Promise(resolve => setTimeout(resolve, 20));

async function checkStore() {
  const account = "a".repeat(32);
  const disk = new Map<string, string>([["openrouter", "first"], ["cloudflare", account + ":"], ["google", "second"]]);
  let broken = false;
  const removed: string[] = [];
  Object.assign(globalThis, {
    fetch: async () => Response.json({}),
    window: {
      localStorage: { removeItem: (key: string) => removed.push(key) },
      kompyleDesktop: { keys: {
        load: async () => Object.fromEntries(disk),
        save: async (id: string, value: string) => {
          if (broken) return false;
          if (value) disk.set(id, value);
          else disk.delete(id);
          return true;
        },
      } },
    },
  });
  const store = await import("../src/lib/api-keys");
  store.subscribe(() => {});
  store.writeKey("groq", " typed-early "); // Before the vault has answered.
  await settle();
  assert.deepEqual(Object.entries(store.getSnapshot()), [["openrouter", "first"], ["google", "second"], ["groq", "typed-early"]]);
  assert.deepEqual(store.getKeyStorage(), { place: "system", unsaved: [], failed: false });
  assert.equal(disk.get("groq"), "typed-early");
  assert.equal(store.getCloudflare().account, account, "half-filled Cloudflare fields are kept");
  assert.ok(removed.includes("kompyle.apiKeys"), "old plain-text storage is still erased");

  store.setCloudflareField("token", "fictional-token-0123456789");
  await settle();
  assert.equal(disk.get("cloudflare"), `${account}:fictional-token-0123456789`);
  assert.equal(store.getSnapshot().cloudflare, disk.get("cloudflare"));

  broken = true;
  store.writeKey("google", "");
  await settle();
  assert.equal(store.getSnapshot().google, undefined, "removed from use at once");
  assert.deepEqual(store.getKeyStorage(), { place: "system", unsaved: ["google"], failed: true }, "a failed deletion is reported");
  broken = false;
  store.writeKey("groq", "");
  await settle();
  assert.equal(store.getKeyStorage().failed, false);
  assert.deepEqual([...disk.keys()], ["openrouter", "cloudflare"], "the failed deletion is tried again");
  console.log("✓ clés rechargées, échecs signalés puis réessayés");
}

async function main() {
  const folder = mkdtempSync(path.join(os.tmpdir(), "kompyle-keys-"));
  try {
    await checkDesktopVault(folder);
    await checkStore();
  } finally {
    rmSync(folder, { recursive: true, force: true });
  }
}

// The channel between tabs would keep the process open.
main().then(() => process.exit(0), error => { console.error(error); process.exit(1); });
