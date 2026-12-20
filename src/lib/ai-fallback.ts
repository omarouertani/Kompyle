import type { AIProvider } from "@/types/cv";
import { FREE_PROVIDERS, PROVIDERS } from "@/lib/ai-models";
import { getSnapshot as getApiKeys } from "@/lib/api-keys";

// Multi-provider routing and fallback are disabled until explicitly authorized.
// Previous consent covered retries only. Routing before a failure requires new consent.
const STORAGE_KEY = "kompyle.aiRouting";
const EVENT = "kompyle:ai-fallback";

function read(): boolean {
  if (typeof window === "undefined") return false;
  try {
    return window.localStorage.getItem(STORAGE_KEY) === "1";
  } catch {
    return false;
  }
}

export function subscribeFallback(cb: () => void) {
  window.addEventListener(EVENT, cb);
  window.addEventListener("storage", cb);
  return () => {
    window.removeEventListener(EVENT, cb);
    window.removeEventListener("storage", cb);
  };
}

export const getFallbackEnabled = read;
export const getFallbackServerSnapshot = () => false;

export function setFallbackEnabled(on: boolean) {
  try {
    if (on) window.localStorage.setItem(STORAGE_KEY, "1");
    else window.localStorage.removeItem(STORAGE_KEY);
  } catch {
    /* stockage indisponible */
  }
  window.dispatchEvent(new Event(EVENT));
}

/** Autres providers gratuits avec une clé enregistrée (hors provider choisi). */
function backupProvidersFor(provider: AIProvider): AIProvider[] {
  const keys = getApiKeys();
  return PROVIDERS.filter((p) => p !== provider && FREE_PROVIDERS.has(p) && !!keys[p]?.trim());
}

/**
 * Secours à joindre au corps d'une requête IA : vide si le réglage est
 * désactivé. À appeler côté client, au moment de l'envoi.
 */
export function aiBackups(provider: AIProvider): { provider: AIProvider; apiKey: string }[] {
  if (!read()) return [];
  const keys = getApiKeys();
  return backupProvidersFor(provider).map((p) => ({ provider: p, apiKey: keys[p]!.trim() }));
}
