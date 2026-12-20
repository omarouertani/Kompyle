import { cloudflareCredentials, MANAGED_CLOUDFLARE } from "./cloudflare";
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
  writeKey("cloudflare", managed ? MANAGED_CLOUDFLARE : cloudflareCredentials(pair) ? pair : "");
}

export function setCloudflareField(field: "account" | "token", value: string) {
  cloudflare = { ...cloudflare, [field]: value.trim() };
  syncCloudflare();
}

const listeners = new Set<() => void>();

export function subscribe(cb: () => void) {
  if (typeof window !== "undefined") checkInstance();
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

/** Sets or clears a provider key for the lifetime of the current page. */
export function writeKey(provider: AIProvider, key: string): void {
  const trimmed = key.trim();
  const next: ApiKeys = { ...snapshot };
  if (trimmed) next[provider] = trimmed;
  else delete next[provider];
  snapshot = next;
  for (const listener of listeners) listener();
}
