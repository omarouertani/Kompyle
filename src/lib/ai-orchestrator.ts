import { autoPlan, recordTiming, resetTimings, type AITask } from "./ai-routing";
import { IncompleteAnswerError, joinAnswer, looksLikeJson, stripThinking, wholeWords, wrapAnswer } from "./ai-stream";
import type { AIProvider } from "@/types/cv";
import { supportsFastNim, AI_CALL_TIMEOUT_MS, type Generation, callOpenRouter, callCloudflare, callGoogle, callGroq, callNvidia, ProviderHttpError } from "./ai-providers";
import { AUTO_MODEL, currentModel, FALLBACK_MODELS, FREE_PROVIDERS, defaultModelFor, isKnownProvider, providerForModel } from "./ai-models";

/** Catégorise la raison d'échec d'un appel modèle, pour guider l'utilisateur. */
export type ProviderFailureReason =
  | "missing_key"
  | "auth"
  | "rate_limit"
  | "quota"
  | "model_unavailable"
  | "timeout"
  | "network"
  | "server"
  | "malformed"
  | "too_large"
  | "empty"
  | "unknown";

export interface ProviderFailure {
  /** Identifiant du modèle qui a échoué (ex: "claude-sonnet-5-5", "gemini-3.8-flash"). */
  model: string;
  /** Provider du modèle (utile quand un secours vers une autre clé a été tenté). */
  provider?: AIProvider;
  reason: ProviderFailureReason;
  message: string;
  /** Délai conseillé avant de réessayer (secondes), quand le provider le donne (429). */
  retryAfterSeconds?: number;
}

export interface CallWithFallbackResult {
  text: string;
  provider: AIProvider;
  /** Modèle qui a effectivement répondu. */
  model: string;
  failures: ProviderFailure[];
  /** The answer stops before its end: every continuation failed. */
  truncated?: boolean;
}

/** Erreur enrichie : on connaît PRÉCISÉMENT pourquoi chaque modèle a planté. */
export class AllProvidersFailedError extends Error {
  failures: ProviderFailure[];
  constructor(failures: ProviderFailure[]) {
    super(
      failures.length === 0
        ? "All AI models failed."
        : `All AI models failed — ${failures.map((f) => `${f.model}: ${f.reason}`).join(" · ")}`,
    );
    this.name = "AllProvidersFailedError";
    this.failures = failures;
  }
}

/** Corps d'erreur signalant un modèle retiré / inconnu (souvent en 400 ou 404). */
const MODEL_GONE_PATTERNS = [
  "model_not_found",
  "model not found",
  "does not exist",
  "decommissioned",
  "deprecated",
  "no longer available",
  "no longer supported",
  "has been retired",
  "no endpoints found",
  "is not found",
  "unknown model",
  "invalid model",
  "not a valid model",
];

/** Corps d'erreur signalant un manque de crédit (à distinguer d'une limite de débit). */
const BILLING_PATTERNS = ["insufficient_quota", "billing", "credit balance", "insufficient credit", "payment required", "out of credits"];

/** The prompt does not fit this model or the account's per-minute budget. */
const TOO_LARGE_PATTERNS = ["request too large", "context_length_exceeded", "maximum context length", "reduce the length", "exceeds the maximum number of tokens"];

function classifyHttpError(model: string, err: ProviderHttpError): ProviderFailure {
  const { status, message, retryAfterSeconds } = err;
  const body = err.body.toLowerCase();
  const base = { model, message, ...(retryAfterSeconds !== undefined ? { retryAfterSeconds } : {}) };

  if (status === 401 || status === 403) return { ...base, reason: "auth" };
  if (status === 413 || ((status === 400 || status === 422 || status === 429) && TOO_LARGE_PATTERNS.some((p) => body.includes(p)))) {
    return { ...base, reason: "too_large" };
  }
  if (body.includes("json_validate_failed") || body.includes("failed to generate json")) return { ...base, reason: "malformed" };
  if (status === 402) return { ...base, reason: "quota" };
  if (status === 404 || status === 410) return { ...base, reason: "model_unavailable" };
  if (status === 429) {
    // OpenAI renvoie 429 + "insufficient_quota" quand le solde est épuisé.
    // Groq links to its billing page in every per-minute limit message.
    const perMinute = body.includes("rate_limit_exceeded") || body.includes("rate limit reached");
    return { ...base, reason: !perMinute && BILLING_PATTERNS.some((p) => body.includes(p)) ? "quota" : "rate_limit" };
  }
  if (status === 408 || status === 504) return { ...base, reason: "timeout" };
  if (status >= 500 || body.includes("degraded function cannot be invoked")) return { ...base, reason: "server" };
  if ((status === 400 || status === 422) && MODEL_GONE_PATTERNS.some((p) => body.includes(p))) {
    return { ...base, reason: "model_unavailable" };
  }
  if (BILLING_PATTERNS.some((p) => body.includes(p))) return { ...base, reason: "quota" };
  if (body.includes("api key not valid") || body.includes("invalid api key") || body.includes("api_key_invalid")) {
    return { ...base, reason: "auth" };
  }
  return { ...base, reason: "unknown" };
}

/** Catégorise un échec : d'abord le status HTTP (fiable), sinon le message. */
export function classifyFailure(model: string, err: unknown): ProviderFailure {
  if (err instanceof ProviderHttpError) return classifyHttpError(model, err);

  const msg = err instanceof Error ? err.message : String(err ?? "Unknown error");
  const lower = msg.toLowerCase();

  if (lower.includes("api key is not set")) return { model, reason: "missing_key", message: msg };
  if (lower.includes("timeout") || lower.includes("etimedout") || lower.includes("aborted")) {
    return { model, reason: "timeout", message: msg };
  }
  if (lower.includes("fetch failed") || lower.includes("network") || lower.includes("enotfound") || lower.includes("econnreset") || lower.includes("econnrefused")) {
    return { model, reason: "network", message: msg };
  }
  if (err instanceof IncompleteAnswerError || msg === "Invalid model output") return { model, reason: "malformed", message: msg };
  if (lower.includes("empty response")) return { model, reason: "empty", message: msg };
  return { model, reason: "unknown", message: msg };
}

/** Shared across fallbacks and schema correction. */
export function documentBudget(signal: AbortSignal, task: AITask = "cv") {
  return { signal, task, deadline: Date.now() + 95_000 };
}

const latency = new Map<string, number>();
const quickModel = /flash-lite|-20b$|nemotron-3\.5-super-vl:free|qwen4-35b|llama-3\.3-70b-instruct-fp8-fast/;

// Conversation: a model that is writing is never cut by a fixed limit, only by
// a silence. The last bound protects the server from an endless stream.
/** Auto leaves a slow document model early enough to finish with another one. */
const AUTO_DOCUMENT_MS = 40_000;
const STREAM_SILENCE_MS = 15_000;
const STREAM_MAX_MS = 180_000;
/** Shorter partial answers are replaced by another model's complete answer. */
const MIN_KEPT_CHARS = 80;
const MAX_CONTINUATIONS = 3;
/** The reply schema accepts 16,000 characters. */
const MAX_ANSWER_CHARS = 16_000;

function continuationPrompt(userPrompt: string, written: string) {
  return `${userPrompt}

## Your answer so far
${written}

## Instruction
Your answer was cut off. Continue from the exact point where it stops, in the same language and format. Output only the missing part. Do not repeat or comment on what is already written.`;
}

// ─── Mise en pause des modèles qui viennent d'échouer ──────────────────────
// Un modèle retiré ou saturé échouerait encore au prochain appel : on le
// tente EN DERNIER pendant un moment (jamais exclu : s'il est le seul, il est
// quand même essayé). Mémoire du processus serveur, par modèle.
const cooldownUntil = new Map<string, number>();
const COOLDOWN_MS: Partial<Record<ProviderFailureReason, number>> = {
  model_unavailable: 30 * 60_000,
  rate_limit: 60_000,
  timeout: 2 * 60_000,
  server: 60_000,
  malformed: 60_000,
  empty: 60_000,
};

function noteFailure(f: ProviderFailure) {
  const base = COOLDOWN_MS[f.reason];
  if (!base) return;
  const ms = f.reason === "rate_limit" && f.retryAfterSeconds ? Math.min(f.retryAfterSeconds * 1000, 10 * 60_000) : base;
  cooldownUntil.set(f.model, Date.now() + ms);
}

const isCoolingDown = (model: string) => (cooldownUntil.get(model) ?? 0) > Date.now();

/** Ordre d'essai : le modèle choisi d'abord, puis les secours ; ceux en pause en dernier. */
function orderModels(models: string[]): string[] {
  return [...models].sort((a, b) =>
    Number(isCoolingDown(a)) - Number(isCoolingDown(b)) ||
    (latency.get(a) ?? 20000) - (latency.get(b) ?? 20000));
}

/** Réinitialise la mémoire des échecs (tests). */
export function resetModelCooldowns() {
  cooldownUntil.clear();
  latency.clear();
  resetTimings();
}

/**
 * Secours vers un AUTRE provider : uniquement si l'utilisateur l'a activé
 * (réglage « Clés API »), uniquement vers ses propres clés de providers
 * GRATUITS. Sans ce réglage, le CV ne part jamais chez un autre provider.
 */
export interface BackupProvider {
  provider: AIProvider;
  apiKey: string;
}

/** Lit et valide les secours envoyés par le client (corps de requête non fiable). */
export function readBackups(body: unknown): BackupProvider[] {
  const raw = (body as { backups?: unknown } | null)?.backups;
  if (!Array.isArray(raw)) return [];
  const out: BackupProvider[] = [];
  for (const b of raw.slice(0, FREE_PROVIDERS.size)) {
    const p = (b as { provider?: unknown })?.provider;
    const k = (b as { apiKey?: unknown })?.apiKey;
    if (!isKnownProvider(p) || !FREE_PROVIDERS.has(p) || typeof k !== "string" || !k.trim()) continue;
    if (out.some((o) => o.provider === p)) continue;
    out.push({ provider: p, apiKey: k.trim().slice(0, 1024) });
  }
  return out;
}

const KEY_WIDE_REASONS: ReadonlySet<ProviderFailureReason> = new Set(["missing_key", "auth", "quota"]);

async function dispatch(
  provider: AIProvider,
  systemPrompt: string,
  userPrompt: string,
  model: string,
  temperature: number,
  apiKey: string | undefined,
  generation: Generation
): Promise<string> {
  switch (provider) {
    case "google":
      return callGoogle(systemPrompt, userPrompt, model, temperature, apiKey, generation);
    case "groq":
      return callGroq(systemPrompt, userPrompt, model, temperature, apiKey, generation);
    case "nvidia":
      return callNvidia(systemPrompt, userPrompt, model, temperature, apiKey, generation);
    case "cloudflare":
      return callCloudflare(systemPrompt, userPrompt, model, temperature, apiKey, generation);
    case "openrouter":
      return callOpenRouter(systemPrompt, userPrompt, model, temperature, apiKey, generation);
  }
}

export interface CallWithFallbackOptions extends Pick<Generation, "signal" | "onText"> {
  /** Streaming conversations: prompt that asks for plain text, wrapped here as { answer }. */
  plainChatSystem?: string;
  task?: AITask;
  onAttempt?: (model: string) => void;
  deadline?: number;
  quick?: boolean;
  /** Reject unusable replies in Auto and in streams. Other calls correct them with the same model. */
  accepts?: (text: string) => boolean;
  /** Provider choisi. Une valeur inconnue (ex. ancien "mistral") est refusée proprement. */
  provider: AIProvider | string;
  model?: string;
  /** Clé API du provider (BYOK). Pour OpenRouter, env peut servir de fallback. */
  apiKey?: string;
  /** Température. Bas (0–0.1) = extraction factuelle (ATS) ; défaut 0.3. */
  temperature?: number;
  /** Autres clés gratuites de l'utilisateur, tentées si le provider choisi échoue (opt-in). */
  backups?: BackupProvider[];
}

/**
 * Appelle le provider/modèle choisi.
 * - Providers gratuits (Gemini, Groq, OpenRouter, NVIDIA) : secours entre les
 *   modèles du MÊME provider (même clé, aucun coût), arrêté dès qu'une erreur
 *   concerne toute la clé (clé absente / invalide, crédit épuisé). Les modèles
 *   qui viennent d'échouer sont tentés en dernier.
 * - Bascule vers un autre provider UNIQUEMENT si l'utilisateur l'a autorisé
 *   (`backups` : ses autres clés gratuites). Sinon, jamais.
 */
export async function callWithFallback(
  systemPrompt: string,
  userPrompt: string,
  opts: CallWithFallbackOptions
): Promise<CallWithFallbackResult> {
  const temperature = opts.temperature ?? 0.3;
  const backups = readBackups(opts);
  const task = opts.task ?? "cv";
  const auto = opts.model === AUTO_MODEL;

  if (!isKnownProvider(opts.provider)) {
    throw new AllProvidersFailedError([
      {
        model: opts.model || `(${String(opts.provider)})`,
        reason: "model_unavailable",
        message: `Provider "${String(opts.provider)}" is no longer supported. Pick another provider.`,
      },
    ]);
  }
  let provider: AIProvider = opts.provider;
  let apiKey = opts.apiKey;
  // Relance de correction après une réponse venue d'un secours : le modèle
  // demandé appartient à ce provider de secours → on garde sa clé.
  if (!auto && opts.model && providerForModel(opts.model) !== provider) {
    const backup = backups.find((b) => b.provider === providerForModel(opts.model!));
    if (backup) {
      provider = backup.provider;
      apiKey = backup.apiKey;
    }
  }
  const preferred = opts.model ? currentModel(opts.model) : defaultModelFor(provider);
  if (!auto && !FALLBACK_MODELS[provider].includes(preferred)) {
    throw new AllProvidersFailedError([{ provider, model: preferred, reason: "model_unavailable", message: "Unsupported model" }]);
  }

  const allowed = [{ provider, apiKey }, ...backups.filter(b => b.provider !== provider)];
  const plan = auto
    ? autoPlan(task, allowed, isCoolingDown, systemPrompt.length + userPrompt.length)
    : allowed.map((entry, i) => {
        const models = FALLBACK_MODELS[entry.provider];
        if (i > 0 || (opts.onText && isCoolingDown(preferred))) return { ...entry, models: orderModels(models) };
        const quick = opts.quick && !opts.model && models.find(m => quickModel.test(m) && !isCoolingDown(m));
        const first = quick || preferred;
        return { ...entry, models: [first, ...orderModels(models.filter(m => m !== first))] };
      });
  const plain = !!opts.onText && !!opts.plainChatSystem;
  const system = plain ? opts.plainChatSystem! : systemPrompt;
  const effort = opts.onText || opts.quick || task === "translation" || task === "scan" ? "low" as const : undefined;
  const blocked = new Set<AIProvider>();
  const failures: ProviderFailure[] = [];
  // Budget global : après un délai dépassé, on ne lance pas une chaîne de
  // modèles de secours qui ferait attendre l'utilisateur plusieurs minutes.
  const deadline = opts.deadline ?? Date.now() + (opts.quick ? 35_000 : opts.onText ? 65_000 : 95_000);

  for (const step of plan) {
    if (blocked.has(step.provider)) continue;
    for (const model of step.models) {
      opts.signal?.throwIfAborted();
      const startedAt = Date.now();
      const remaining = deadline - startedAt;
      if (remaining <= 0) break;
      // For these NIM models only, read the stream internally and give a long
      // document the remaining budget while it is actively making progress.
      const documentStream = !opts.onText && step.provider === "nvidia" && supportsFastNim(model);
      const firstTextLimit = documentStream ? 20_000
        : quickModel.test(model) ? (opts.quick ? 10_000 : 15_000) : (opts.quick ? 15_000 : 25_000);
      let first: number | undefined;

      /** One provider call. `show` receives the visible text as it grows. */
      const call = async (prompt: string, show?: (text: string) => void) => {
        const limit = documentStream ? remaining
          : opts.onText ? STREAM_MAX_MS : Math.min(remaining, opts.quick ? 18_000 : auto ? AUTO_DOCUMENT_MS : AI_CALL_TIMEOUT_MS);
        // SSE heartbeats and reasoning tokens are not document content.
        const silent = new AbortController();
        const expire = () => silent.abort(new DOMException("Content timeout", "TimeoutError"));
        const streaming = documentStream || !!opts.onText;
        let idleTimer = streaming
          ? setTimeout(expire, first === undefined ? Math.min(remaining, firstTextLimit) : firstTextLimit) : undefined;
        const signal = AbortSignal.any([AbortSignal.timeout(limit), silent.signal, ...(opts.signal ? [opts.signal] : [])]);
        const onText = streaming ? (raw: string) => {
          const text = plain ? stripThinking(raw) : raw;
          if (!text.trim()) return;
          first ??= Date.now() - startedAt;
          clearTimeout(idleTimer);
          idleTimer = setTimeout(expire, documentStream ? 20_000 : STREAM_SILENCE_MS);
          show?.(text);
        } : undefined;
        try {
          const text = await dispatch(step.provider, system, prompt, model, temperature, step.apiKey, { signal, onText, plain, effort });
          return plain ? stripThinking(text) : text;
        } catch (err) {
          throw signal.aborted ? signal.reason : err;
        } finally {
          clearTimeout(idleTimer);
        }
      };

      /** Keeps a long plain answer that was cut, and asks the same model for the rest. */
      const generate = async (): Promise<{ text: string; truncated?: boolean }> => {
        if (!plain) return { text: await call(userPrompt, opts.onText) };
        let kept = "";
        for (let part = 0; ; part++) {
          let latest = "";
          try {
            const text = await call(part ? continuationPrompt(userPrompt, kept) : userPrompt, (next) => {
              latest = next;
              opts.onText?.(wrapAnswer(joinAnswer(kept, next)));
            });
            const full = joinAnswer(kept, text);
            if (looksLikeJson(full) || full.length <= MAX_ANSWER_CHARS) return { text: wrapAnswer(full) };
            return { text: wrapAnswer(full.slice(0, MAX_ANSWER_CHARS)), truncated: true };
          } catch (err) {
            opts.signal?.throwIfAborted();
            const whole = joinAnswer(kept, latest);
            // A refused or filtered answer is not a cut answer.
            const refused = err instanceof Error && err.message === "Invalid model output";
            if (!kept && (refused || whole.length < MIN_KEPT_CHARS || looksLikeJson(whole))) throw err;
            const progress = whole.length - kept.length >= MIN_KEPT_CHARS / 2;
            const late = Date.now() - startedAt > STREAM_MAX_MS;
            if (refused || late || !progress || part >= MAX_CONTINUATIONS || whole.length > MAX_ANSWER_CHARS - 2000) {
              return { text: wrapAnswer((refused ? kept : whole).slice(0, MAX_ANSWER_CHARS)), truncated: true };
            }
            console.warn(`[ai] ${step.provider}/${model} answer cut after ${whole.length} chars, continuing`);
            kept = wholeWords(whole);
          }
        }
      };

      try {
        if (auto) opts.onAttempt?.(model);
        const { text, truncated } = await generate();
        if ((auto || opts.onText) && opts.accepts && !opts.accepts(text)) {
          throw new Error("Invalid model output");
        }
        const elapsed = Date.now() - startedAt;
        recordTiming(task, model, elapsed, first);
        if (FALLBACK_MODELS[step.provider].includes(model)) {
          const previous = latency.get(model) ?? elapsed;
          latency.set(model, Math.round((previous + elapsed) / 2));
        }
        console.info(`[ai] ${step.provider}/${model} OK in ${elapsed}ms (first=${first ?? elapsed}ms, ${text.length} chars)`);
        cooldownUntil.delete(model);
        return { text, provider: step.provider, model, failures, ...(truncated && { truncated }) };
      } catch (err) {
        opts.signal?.throwIfAborted();
        if (first !== undefined) opts.onText?.("");
        const f = { ...classifyFailure(model, err), provider: step.provider };
        console.warn(`[ai] ${step.provider}/${model} failed (${f.reason}) after ${Date.now() - startedAt}ms`);
        failures.push(f);
        noteFailure(f);
        // Erreur valable pour toute la clé : on passe au provider suivant.
        if (KEY_WIDE_REASONS.has(f.reason)) {
          blocked.add(step.provider);
          break;
        }
        // Every Groq model has the same per-minute size limit: the others would refuse too.
        if (f.reason === "too_large" && step.provider === "groq") {
          blocked.add(step.provider);
          break;
        }
      }
    }
    if (failures.length > 0 && Date.now() > deadline) break;
  }

  throw new AllProvidersFailedError(failures);
}

/** Provider d'un modèle — réexport pratique pour les routes/UI. */
export { providerForModel };
