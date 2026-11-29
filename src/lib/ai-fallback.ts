import type { AIProvider } from "@/types/cv";
import { FREE_PROVIDERS, PROVIDERS } from "@/lib/ai-models";
import { getSnapshot as getApiKeys } from "@/lib/api-keys";

// ─── Secours vers les autres clés de l'utilisateur (opt-in) ──────────────────
// Désactivé par défaut : sans accord, le CV ne part que chez le provider
// choisi. Activé dans « Clés API », une requête qui échoue chez le provider
// choisi est retentée chez les AUTRES providers GRATUITS dont l'utilisateur a
// enregistré une clé (jamais vers un provider payant : aucun coût surprise).

const STORAGE_KEY = "kompyle.aiFallback";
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
export function backupProvidersFor(provider: AIProvider): AIProvider[] {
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
