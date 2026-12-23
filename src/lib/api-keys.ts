import { cloudflareCredentials, MANAGED_CLOUDFLARE } from "./cloudflare";
import { openKeyVault, type KeyVault } from "./key-vault";
import { PROVIDERS } from "./ai-models";
import type { AIProvider } from "@/types/cv";

const LEGACY_STORAGE_KEY = "kompyle.apiKeys";
const EMPTY: ApiKeys = {};

export type ApiKeys = Partial<Record<AIProvider, string>>;

let snapshot = EMPTY;
let legacyStorageCleared = false;
const blankCloudflare = { account: "", token: "", managed: false };
let cloudflare = blankCloudflare;
export const getCloudflare = () => cloudflare;
export const getServerCloudflare = () => blankCloudflare;

let checkedInstance = false;
function checkInstance() {
  if (checkedInstance) return;
  checkedInstance = true;
  void fetch("/api/ai-config").then(res => res.ok ? res.json() : null).then(config => {
    if (config?.cloudflare === true) {
      cloudflare = { ...cloudflare, managed: true };
      syncCloudflare();
    }
  }).catch(() => { checkedInstance = false; });
}

function syncCloudflare() {
  const { account, token, managed } = cloudflare;
  const pair = account + ":" + token;
  setInMemory("cloudflare", managed ? MANAGED_CLOUDFLARE : cloudflareCredentials(pair) ? pair : "");
}

export function setCloudflareField(field: "account" | "token", value: string) {
  cloudflare = { ...cloudflare, [field]: value.trim() };
  // Saved half-filled too: the account ID is not lost while the token is missing.
  const { account, token } = cloudflare;
  persist("cloudflare", account || token ? account + ":" + token : "");
  syncCloudflare();
}

const listeners = new Set<() => void>();
const emit = () => { for (const listener of listeners) listener(); };

/** Where the keys are kept, and the changes that are not on disk yet. */
export interface KeyStorage {
  place: KeyVault["place"] | "loading" | "session";
  unsaved: readonly string[];
  failed: boolean;
}
const LOADING: KeyStorage = { place: "loading", unsaved: [], failed: false };
let storage = LOADING;
export const getKeyStorage = () => storage;
export const getServerKeyStorage = () => LOADING;

let vault: KeyVault | null = null;
let channel: BroadcastChannel | null = null;
// Latest value of each edited field, until the vault confirms it ("" = deleted).
const unsaved = new Map<string, string>();
// Loads and saves run in order, so a load never brings back an older value.
let queue = Promise.resolve();

function report(change: Partial<KeyStorage>) {
  storage = { ...storage, ...change, unsaved: [...unsaved.keys()] };
  emit();
}

async function loadKeys() {
  if (!vault) return;
  const stored = await vault.load();
  // What the user typed meanwhile wins over the stored value.
  const values = { ...stored, ...Object.fromEntries(unsaved) };
  const next: ApiKeys = {};
  for (const [id, value] of Object.entries(values)) {
    if (value && id !== "cloudflare" && PROVIDERS.includes(id as AIProvider)) next[id as AIProvider] = value;
    // Holds the place of Cloudflare: the order decides Auto's default provider.
    else if (value && id === "cloudflare" && cloudflareCredentials(value)) next.cloudflare = value;
  }
  snapshot = next;
  const [account = "", token = ""] = (values.cloudflare ?? "").split(":", 2);
  cloudflare = { ...cloudflare, account, token };
  syncCloudflare();
}

async function saveKeys() {
  if (!vault) return;
  let failed = false;
  for (const [id, value] of [...unsaved]) {
    try {
      await vault.save(id, value);
      if (unsaved.get(id) === value) unsaved.delete(id);
    } catch {
      failed = true; // Kept in `unsaved`: the next change tries again.
    }
  }
  report({ failed });
  if (!failed) channel?.postMessage("changed");
}

function persist(id: string, value: string) {
  start();
  if (storage.place === "session") return;
  unsaved.set(id, value);
  report({});
  queue = queue.then(saveKeys);
}

let started = false;
function start() {
  if (started) return;
  started = true;
  queue = queue.then(async () => {
    try {
      vault = await openKeyVault();
      await loadKeys();
    } catch {
      vault = null;
    }
    if (!vault) unsaved.clear();
    report({ place: vault?.place ?? "session" });
    if (!vault || typeof BroadcastChannel === "undefined") return;
    // A key added or removed in another tab applies here too.
    channel = new BroadcastChannel("kompyle-keys");
    channel.onmessage = () => { queue = queue.then(loadKeys).catch(() => {}); };
  });
}

export function subscribe(cb: () => void) {
  if (typeof window !== "undefined") {
    checkInstance();
    start();
  }
  if (!legacyStorageCleared && typeof window !== "undefined") {
    try {
      window.localStorage.removeItem(LEGACY_STORAGE_KEY);
      legacyStorageCleared = true;
    } catch {
      // Storage access can be blocked. Retry on the next client subscription.
    }
  }
  listeners.add(cb);
  return () => { listeners.delete(cb); };
}

export function getSnapshot(): ApiKeys {
  return snapshot;
}

export function getServerSnapshot(): ApiKeys {
  return EMPTY;
}

/** Sets or clears a provider key, now and in the encrypted vault. */
export function writeKey(provider: AIProvider, key: string): void {
  persist(provider, key.trim());
  setInMemory(provider, key.trim());
}

function setInMemory(provider: AIProvider, trimmed: string) {
  const next: ApiKeys = { ...snapshot };
  if (trimmed) next[provider] = trimmed;
  else delete next[provider];
  snapshot = next;
  emit();
}
