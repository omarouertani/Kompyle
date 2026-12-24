import type { AIProvider } from "@/types/cv";

// ─── Catalogue de modèles multi-provider ──────────────────────────────────────
// Source de vérité unique, importable côté serveur (orchestrateur) ET client
// (sélecteur UI). Module pur (aucun "use client", aucune dépendance React).
//
// Free-tier cloud models only. The server checks these exact IDs before dispatch.
//
// Catalogue revu le 2026-12-20. Vérifier les identifiants avec npm run models:check.
// Les quotas et l'accès individuel dépendent de la clé utilisée.
//
// ⚠️ Un id de modèle doit être UNIQUE tous providers confondus : le provider
// est déduit de l'id (`providerForModel`) et l'id sert de valeur au sélecteur.

export interface OpenRouterModel {
  /** Identifiant de modèle, passé tel quel comme paramètre `model` de l'API du provider. */
  model: string;
  name: string;
}

/** Modèles proposés par provider (ordre = priorité d'affichage ET de secours). */
export const MODELS_BY_PROVIDER: Record<AIProvider, OpenRouterModel[]> = {
  google: [
    // Le Flash le plus capable, gratuit (clé AI Studio).
    { model: "gemini-3.8-flash", name: "Gemini 3.8 Flash" },
    // Secours rapide : quelques secondes par document, contre 35 s et plus pour 3.6 Flash.
    { model: "gemini-3.5-flash-lite", name: "Gemini 3.5 Flash-Lite" },
    { model: "gemini-3.6-flash", name: "Gemini 3.6 Flash" },
    // Réfléchit plus longtemps : après les secours rapides.
    { model: "gemini-4-hydrogen", name: "Gemini 4 Hydrogen" },
    { model: "gemini-3.1-flash-lite", name: "Gemini 3.1 Flash-Lite" },
  ],
  groq: [
    { model: "openai/gpt-oss-120b", name: "GPT-OSS 120B" },
    // Remplaçant de Llama 3.3 70B selon Groq (modèle « preview »).
    { model: "qwen/qwen3.8-27b", name: "Qwen 3.8 27B" },
    { model: "openai/gpt-oss-20b", name: "GPT-OSS 20B" },
  ],
  openrouter: [
    // Gratuits (suffixe `:free`) — gros contexte, JSON structuré annoncé.
    { model: "nvidia/nemotron-3.5-super-vl:free", name: "Nemotron 3.5 Super" },
    { model: "z-ai/glm-5.3:free", name: "GLM 5.3" },
    { model: "google/gemma-4-31b-it:free", name: "Gemma 4 31B" },
    // Routeur OpenRouter : choisit un modèle gratuit disponible (filet de sécurité).
    { model: "openrouter/free", name: "OpenRouter Auto" },
  ],
  nvidia: [
    // Qwen4 gave no answer to seven requests on 2026-12-24; Lightning answered in about 30 s.
    { model: "nvidia/nemotron-3.5-lightning-30b-a3b", name: "Nemotron 3.5 Lightning 30B" },
    { model: "qwen/qwen4-35b-a3b", name: "Qwen4 35B A3B" },
    { model: "nvidia/nemotron-3.5-super-vl-120b-a12b", name: "Nemotron 3.5 Super 120B" },
    { model: "z-ai/glm-5.3-flash", name: "GLM 5.3 Flash" },
    { model: "moonshotai/kimi-k3.1-pro", name: "Kimi K3.1 Pro" },
  ],
  cloudflare: [
    { model: "@cf/meta/llama-3.3-70b-instruct-fp8-fast", name: "Llama 3.3 70B" },
    { model: "@cf/meta/llama-4-scout-17b-16e-instruct", name: "Llama 4 Scout" },
  ],
};

/** Ordre d'affichage des providers (gratuits d'abord). */
export const PROVIDERS: AIProvider[] = ["google", "groq", "openrouter", "nvidia", "cloudflare"];

/** Providers ayant une offre gratuite (clé perso) : secours automatique autorisé. */
export const FREE_PROVIDERS: ReadonlySet<AIProvider> = new Set<AIProvider>(PROVIDERS);

/** Page de création de clé API, par provider. */
export const PROVIDER_KEY_URLS: Record<AIProvider, string> = {
  google: "https://aistudio.google.com/apikey",
  groq: "https://console.groq.com/keys",
  openrouter: "https://openrouter.ai/keys",
  nvidia: "https://build.nvidia.com/settings/api-keys",
  cloudflare: "https://developers.cloudflare.com/workers-ai/get-started/rest-api/",
};

/** Garde de type : chaîne = provider encore supporté (ex. "mistral" → false). */
export function isKnownProvider(value: unknown): value is AIProvider {
  return typeof value === "string" && (PROVIDERS as string[]).includes(value);
}

/** Tous les modèles, à plat (lookups). */
const ALL_MODELS: { provider: AIProvider; model: string; name: string }[] = PROVIDERS.flatMap(
  (p) => MODELS_BY_PROVIDER[p].map((m) => ({ provider: p, ...m })),
);

/** Modèle utilisé par défaut quand l'utilisateur n'en sélectionne aucun. */
export const AUTO_MODEL = "auto";
export const DEFAULT_MODEL = AUTO_MODEL;

/** Old tabs and saved preferences must stay with the original provider. */
export function currentModel(model: string): string {
  switch (model) {
    // Ultra is still listed but its upstream function returns DEGRADED.
    case "nvidia/nemotron-3-ultra-550b-a55b:free":
    case "baidu/ernie-5.5-flash-preview:free": return defaultModelFor("openrouter");
    case "nvidia/nemotron-3-ultra-550b-a55b":
    case "mistralai/mistral-large-4-1t-a52b": return defaultModelFor("nvidia");
    default: return model;
  }
}

/** Premier modèle du catalogue d'un provider (modèle par défaut du provider). */
export function defaultModelFor(provider: AIProvider): string {
  return MODELS_BY_PROVIDER[provider][0].model;
}

/** Only configured providers may receive a request. */
export const FALLBACK_MODELS: Record<AIProvider, string[]> = {
  google: MODELS_BY_PROVIDER.google.map((m) => m.model),
  groq: MODELS_BY_PROVIDER.groq.map((m) => m.model),
  openrouter: MODELS_BY_PROVIDER.openrouter.map((m) => m.model),
  nvidia: MODELS_BY_PROVIDER.nvidia.map((m) => m.model),
  cloudflare: MODELS_BY_PROVIDER.cloudflare.map((m) => m.model),
};

/** Vrai si l'id fait partie du catalogue actuel. */
export function isKnownModel(model: string): boolean {
  return ALL_MODELS.some((m) => m.model === model);
}

/** Provider auquel appartient un identifiant de modèle (défaut: openrouter). */
export function providerForModel(model: string): AIProvider {
  if (model === AUTO_MODEL) return PROVIDERS[0];
  const current = currentModel(model);
  return ALL_MODELS.find((m) => m.model === current)?.provider ?? "openrouter";
}

/** Libellé lisible d'un identifiant de modèle (pour l'UI / les toasts). */
export function getModelName(model: string): string {
  return ALL_MODELS.find((m) => m.model === model)?.name ?? model;
}
