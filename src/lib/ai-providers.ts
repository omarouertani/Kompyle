import { cloudflareCredentials, MANAGED_CLOUDFLARE } from "./cloudflare";
import { managedCloudflare } from "./cloudflare-server";
import { checkRateLimit } from "./rate-limiter";
import { IncompleteAnswerError, lines } from "./ai-stream";
import type { AIProvider } from "@/types/cv";
import { defaultModelFor } from "./ai-models";

// ─── Clients provider (BYOK) ──────────────────────────────────────────────────
// Signature commune : (system, user, model, temperature, apiKey) => Promise<string>
// Une réponse HTTP en erreur lève un `ProviderHttpError` (status + extrait du
// corps + Retry-After) pour que `classifyFailure` (orchestrateur) catégorise
// sans deviner : 401/403 auth, 404 modèle retiré, 429 limite, 402 crédit, …
// La clé API n'apparaît JAMAIS dans un message d'erreur ni dans une URL.

/** Taille max de l'extrait de corps d'erreur conservé (lisible, sans noyer l'UI). */
const MAX_ERROR_BODY = 600;

export const AI_CALL_TIMEOUT_MS = 60_000;

export interface Generation {
  signal?: AbortSignal;
  onText?: (text: string) => void;
  /** The prompt asks for plain text: do not request JSON mode. */
  plain?: boolean;
  /** "low" for conversations: less hidden reasoning before the first word. */
  effort?: "low";
}

const LENGTH_STOP = new Set(["length", "max_tokens", "MAX_TOKENS"]);
const NORMAL_STOP = new Set(["stop", "eos", "end_turn", "STOP", "FINISH_REASON_UNSPECIFIED"]);

/** A cut answer must never pass for a finished one. */
function checkStop(reason: unknown, text: string) {
  if (typeof reason !== "string" || NORMAL_STOP.has(reason)) return;
  if (LENGTH_STOP.has(reason)) throw new IncompleteAnswerError(text);
  throw new Error("Invalid model output");
}

/** Workers AI reports "stop" even when `max_tokens` ends the answer: compare its token count. */
const hitLimit = (usage: { completion_tokens?: number } | undefined, maxTokens?: number) =>
  maxTokens !== undefined && (usage?.completion_tokens ?? 0) >= maxTokens;

async function readEvents(response: Response, generation: Generation, provider: AIProvider, maxTokens?: number) {
  const google = provider === "google";
  let text = "";
  let complete = false;
  let stop: unknown;
  if (!response.body) throw new Error("Empty response");
  for await (const line of lines(response.body)) {
    if (!line.startsWith("data:")) continue;
    const data = line.slice(5).trim();
    if (!data) continue;
    if (data === "[DONE]") { complete = true; break; }
    const event = JSON.parse(data);
    if (event.error) {
      const code = Number(event.error.code);
      throw new ProviderHttpError(provider,
        "Stream", Number.isInteger(code) && code >= 400 && code < 600 ? code : 502, "Stream failed", "");
    }
    const delta = google
      ? (event.candidates?.[0]?.content?.parts ?? []).map((part: { thought?: boolean; text?: string }) => part.thought ? "" : part.text ?? "").join("")
      : chatContentText(event.choices?.[0]?.delta?.content);
    if (delta) {
      text += delta;
      if (text.length > 120000) throw new Error("Response too large");
      generation.onText?.(text);
    }
    if (hitLimit(event.usage, maxTokens)) throw new IncompleteAnswerError(text);
    stop = (google ? event.candidates?.[0]?.finishReason : event.choices?.[0]?.finish_reason) || stop;
    if (stop) {
      complete = true;
      // Workers AI sends its token count after the stop event.
      if (provider !== "cloudflare") break;
    }
  }
  checkStop(stop, text);
  if (!text.trim()) throw new Error("Empty response");
  if (!complete) throw new IncompleteAnswerError(text);
  return text;
}


export class ProviderHttpError extends Error {
  readonly provider: AIProvider;
  readonly status: number;
  readonly body: string;
  /** Délai conseillé avant de réessayer (secondes), si le provider le donne. */
  readonly retryAfterSeconds?: number;

  constructor(provider: AIProvider, label: string, status: number, statusText: string, body: string, retryAfterSeconds?: number) {
    const excerpt = body.length > MAX_ERROR_BODY ? `${body.slice(0, MAX_ERROR_BODY)}…` : body;
    super(`${label} API error: ${status} ${statusText} - ${excerpt}`.trim());
    this.name = "ProviderHttpError";
    this.provider = provider;
    this.status = status;
    this.body = excerpt;
    this.retryAfterSeconds = retryAfterSeconds;
  }
}

/** Lit l'en-tête Retry-After (secondes ou date HTTP). */
function parseRetryAfter(res: Response): number | undefined {
  const raw = res.headers.get("retry-after");
  if (!raw) return undefined;
  const secs = Number(raw);
  if (Number.isFinite(secs) && secs >= 0) return Math.ceil(secs);
  const date = Date.parse(raw);
  if (!Number.isNaN(date)) return Math.max(0, Math.ceil((date - Date.now()) / 1000));
  return undefined;
}

async function toHttpError(provider: AIProvider, label: string, res: Response): Promise<ProviderHttpError> {
  let body = "";
  try {
    body = await res.text();
  } catch {
    // corps illisible : on garde le status seul
  }
  return new ProviderHttpError(provider, label, res.status, res.statusText, body, parseRetryAfter(res));
}

/** Texte d'un message Chat Completions (string, ou tableau de parts selon le provider). */
function chatContentText(content: unknown): string {
  if (typeof content === "string") return content;
  if (Array.isArray(content)) {
    return content
      .map((p) => (p && typeof p === "object" && typeof (p as { text?: unknown }).text === "string" ? (p as { text: string }).text : ""))
      .join("");
  }
  return "";
}

/** Vrai si une erreur 400 indique que `response_format` n'est pas accepté par ce modèle. */
function isResponseFormatRejected(err: ProviderHttpError): boolean {
  if (err.status !== 400 && err.status !== 422) return false;
  const lower = err.body.toLowerCase();
  // gpt-oss sometimes fails Groq's own JSON check with an empty answer. The prompt already asks for JSON.
  return lower.includes("json_validate_failed") || lower.includes("response_format") || lower.includes("json_object") || lower.includes("json mode");
}

/** Vrai si le modèle refuse un réglage facultatif (réflexion, longueur). */
function isTuningRejected(err: ProviderHttpError): boolean {
  if (err.status !== 400 && err.status !== 422) return false;
  return /reasoning|thinking|max_completion_tokens/i.test(err.body);
}

interface OpenAICompatibleOptions extends Generation {
  provider: AIProvider;
  label: string;
  url: string;
  apiKey: string;
  model: string;
  systemPrompt: string;
  userPrompt: string;
  /** Omis pour les modèles de raisonnement qui refusent `temperature`. */
  temperature?: number;
  /** Paramètres supplémentaires propres au provider (ex. reasoning_effort). */
  extraBody?: Record<string, unknown>;
  /** Réglages facultatifs : l'appel est refait sans eux si le modèle les refuse. */
  tuning?: Record<string, unknown>;
  extraHeaders?: Record<string, string>;
}

/**
 * Appel Chat Completions compatible OpenAI (Groq, OpenRouter, NVIDIA, Cloudflare).
 * Demande le mode JSON ; si ce modèle refuse `response_format` (400), on refait
 * UNE fois l'appel sans (même règle pour les réglages facultatifs) : les prompts imposent déjà « JSON only » et la sortie
 * est de toute façon extraite + validée par zod.
 */
export async function callOpenAICompatible(opts: OpenAICompatibleOptions): Promise<string> {
  const send = async (jsonMode: boolean, tuned: boolean): Promise<string> => {
    const body: Record<string, unknown> = {
      model: opts.model,
      ...(opts.onText && { stream: true }),
      messages: [
        { role: "system", content: opts.systemPrompt },
        { role: "user", content: opts.userPrompt },
      ],
      ...(opts.temperature !== undefined ? { temperature: opts.temperature } : {}),
      ...(jsonMode ? { response_format: { type: "json_object" } } : {}),
      ...opts.extraBody,
      ...(tuned ? opts.tuning : {}),
    };

    const maxTokens = opts.provider === "cloudflare" ? opts.extraBody?.max_tokens as number : undefined;
    const response = await fetch(opts.url, {
      method: "POST",
      redirect: "error",
      // Un modèle qui ne répond jamais ne doit pas bloquer la requête : délai max,
      // classé "timeout" par l'orchestrateur, qui passe au modèle suivant.
      signal: opts.signal ?? AbortSignal.timeout(AI_CALL_TIMEOUT_MS),
      headers: {
        Authorization: `Bearer ${opts.apiKey}`,
        "Content-Type": "application/json",
        ...opts.extraHeaders,
      },
      body: JSON.stringify(body),
    });

    if (!response.ok) throw await toHttpError(opts.provider, opts.label, response);

    if (opts.onText && response.headers.get("content-type")?.includes("text/event-stream")) return readEvents(response, opts, opts.provider, maxTokens);
    const data = await response.json();
    const content = data?.choices?.[0]?.message?.content;
    checkStop(data?.choices?.[0]?.finish_reason, chatContentText(content));
    if (hitLimit(data?.usage, maxTokens)) throw new IncompleteAnswerError(chatContentText(content));
    const text = opts.provider === "cloudflare" && content && typeof content === "object" && !Array.isArray(content)
      ? JSON.stringify(content) : chatContentText(content);
    if (!text) throw new Error(`${opts.label} returned an empty response.`);
    return text;
  };

  // Workers AI JSON mode cannot stream. The chat prompt and reply schema still apply.
  let jsonMode = !opts.plain && !(opts.provider === "cloudflare" && opts.onText);
  let tuned = !!opts.tuning;
  while (true) {
    try {
      return await send(jsonMode, tuned);
    } catch (err) {
      if (!(err instanceof ProviderHttpError)) throw err;
      if (jsonMode && isResponseFormatRejected(err)) jsonMode = false;
      else if (tuned && isTuningRejected(err)) tuned = false;
      else throw err;
      console.warn(`[ai] ${opts.label}/${opts.model} rejected an option, retrying (json=${jsonMode}, tuned=${tuned}).`);
    }
  }
}

/** OpenRouter — modèles gratuits `:free`. Clé user, ou env en secours (dev local). */
export async function callOpenRouter(
  systemPrompt: string,
  userPrompt: string,
  model: string = defaultModelFor("openrouter"),
  temperature: number = 0.3,
  apiKey?: string,
  generation: Generation = {}
): Promise<string> {
  const key = apiKey || process.env.OPENROUTER_API_KEY;
  if (!key) throw new Error("OPENROUTER_API_KEY is not set (add your OpenRouter API key).");

  const extraHeaders: Record<string, string> = {};
  if (process.env.OPENROUTER_SITE_URL) extraHeaders["HTTP-Referer"] = process.env.OPENROUTER_SITE_URL;
  if (process.env.OPENROUTER_SITE_NAME) extraHeaders["X-Title"] = process.env.OPENROUTER_SITE_NAME;

  return callOpenAICompatible({
    ...generation,
    provider: "openrouter",
    label: "OpenRouter",
    url: "https://openrouter.ai/api/v1/chat/completions",
    apiKey: key,
    model,
    systemPrompt,
    userPrompt,
    temperature,
    extraHeaders,
    ...(generation.effort && { tuning: { reasoning: { effort: generation.effort } } }),
  });
}

/**
 * Groq's documented default is 1,024 output tokens, too short for a document.
 * Small accounts have about 8,000 tokens per minute for input and output, so
 * leave what the prompt does not use, within sensible bounds.
 */
function groqOutputLimit(inputChars: number, chat: boolean) {
  const left = 7500 - Math.ceil(inputChars / 3.5);
  return chat ? Math.min(4096, Math.max(2048, left)) : Math.min(8192, Math.max(4096, left));
}

/** Groq — API compatible OpenAI, offre gratuite. JSON mode sur tous les modèles. */
export async function callGroq(
  systemPrompt: string,
  userPrompt: string,
  model: string,
  temperature: number = 0.3,
  apiKey?: string,
  generation: Generation = {}
): Promise<string> {
  if (!apiKey) throw new Error("Groq API key is not set (add your Groq API key).");
  return callOpenAICompatible({
    ...generation,
    provider: "groq",
    label: "Groq",
    url: "https://api.groq.com/openai/v1/chat/completions",
    apiKey,
    model,
    systemPrompt,
    userPrompt,
    temperature,
    tuning: {
      max_completion_tokens: groqOutputLimit(systemPrompt.length + userPrompt.length, !!generation.onText),
      ...(generation.effort && { reasoning_effort: generation.effort }),
      // Otherwise Qwen prints its reasoning inside plain text answers.
      ...(model.startsWith("qwen/") && { reasoning_format: "hidden" }),
    },
  });
}

/** These NIM models accept enable_thinking and stream structured responses. */
export function supportsFastNim(model: string) {
  return model === "qwen/qwen4-35b-a3b" || model === "nvidia/nemotron-3.5-lightning-30b-a3b";
}

/** NVIDIA NIM (build.nvidia.com) — API compatible OpenAI, accès gratuit de prototypage. */
export async function callNvidia(
  systemPrompt: string,
  userPrompt: string,
  model: string,
  temperature: number = 0.3,
  apiKey?: string,
  generation: Generation = {}
): Promise<string> {
  if (!apiKey) throw new Error("NVIDIA API key is not set (add your NVIDIA API key).");
  return callOpenAICompatible({
    ...generation,
    provider: "nvidia",
    label: "NVIDIA",
    url: "https://integrate.api.nvidia.com/v1/chat/completions",
    apiKey,
    model,
    systemPrompt,
    userPrompt,
    temperature,
    // Les réponses d'un CV complet sont longues : on évite la coupure par défaut.
    extraBody: {
      max_tokens: 16384,
      // Documents need the same low-latency mode as chat, even without streaming.
      ...(supportsFastNim(model)
        ? { chat_template_kwargs: { enable_thinking: false } } : {}),
    },
  });
}

/** Cloudflare Workers AI, OpenAI-compatible REST endpoint. */
export async function callCloudflare(
  systemPrompt: string, userPrompt: string, model: string, temperature: number,
  apiKey: string | undefined, generation: Generation,
): Promise<string> {
  const managed = apiKey === MANAGED_CLOUDFLARE;
  const credentials = managed ? managedCloudflare() : cloudflareCredentials(apiKey);
  if (!credentials) throw new Error("Cloudflare API key is not set");
  if (managed) {
    const limit = checkRateLimit("shared:workers-ai", { max: 10 });
    if (!limit.allowed) throw new ProviderHttpError("cloudflare", "Cloudflare", 429, "Rate limited", "", Math.ceil((limit.retryAfterMs ?? 60000) / 1000));
  }
  return callOpenAICompatible({
    ...generation, provider: "cloudflare", label: "Cloudflare",
    url: "https://api.cloudflare.com/client/v4/accounts/" + credentials.account + "/ai/v1/chat/completions",
    apiKey: credentials.token, model, temperature, systemPrompt, userPrompt,
    extraBody: { max_tokens: generation.onText ? 4096 : 8192 },
  });
}

/**
 * The default level spends most of a document's time budget on hidden reasoning.
 * Flash-Lite already uses the lowest level.
 */
const geminiThinking = (model: string) => model.includes("flash-lite") ? undefined : "low";

/** Google Gemini — generateContent REST, sortie JSON (sauf conversation en texte simple). */
export async function callGoogle(
  systemPrompt: string,
  userPrompt: string,
  model: string,
  temperature: number = 0.3,
  apiKey?: string,
  generation: Generation = {}
): Promise<string> {
  if (!apiKey) throw new Error("Google Gemini API key is not set (add your Gemini API key).");

  // Clé en en-tête (pas dans l'URL) : elle ne peut pas fuiter dans un log d'URL.
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:${generation.onText ? "streamGenerateContent?alt=sse" : "generateContent"}`;
  const level = geminiThinking(model);
  const send = (thinkingLevel?: string) => fetch(url, {
    method: "POST",
    redirect: "error",
    // Un modèle qui ne répond jamais ne doit pas bloquer la requête : délai max,
    // classé "timeout" par l'orchestrateur, qui passe au modèle suivant.
    signal: generation.signal ?? AbortSignal.timeout(AI_CALL_TIMEOUT_MS),
    headers: { "Content-Type": "application/json", "x-goog-api-key": apiKey },
    body: JSON.stringify({
      systemInstruction: { parts: [{ text: systemPrompt }] },
      contents: [{ role: "user", parts: [{ text: userPrompt }] }],
      generationConfig: {
        temperature,
        ...(!generation.plain && { responseMimeType: "application/json" }),
        ...(thinkingLevel && { thinkingConfig: { thinkingLevel } }),
      },
    }),
  });

  let response = await send(level);
  if (!response.ok) {
    const error = await toHttpError("google", "Google", response);
    if (!level || !isTuningRejected(error)) throw error;
    response = await send();
    if (!response.ok) throw await toHttpError("google", "Google", response);
  }

  if (generation.onText && response.headers.get("content-type")?.includes("text/event-stream")) return readEvents(response, generation, "google");
  const data = await response.json();
  const blockReason = data?.promptFeedback?.blockReason;
  if (blockReason) throw new Error(`Google blocked the request (${blockReason}).`);

  // Les parts « thought » (résumés de réflexion) ne font pas partie de la réponse.
  const parts: { text?: string; thought?: boolean }[] = data?.candidates?.[0]?.content?.parts ?? [];
  const text = parts.filter((p) => !p.thought).map((p) => p.text ?? "").join("");
  checkStop(data?.candidates?.[0]?.finishReason, text);
  if (!text) throw new Error("Google returned an empty response.");
  return text;
}
