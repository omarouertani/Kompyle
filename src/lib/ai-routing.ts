import type { AIProvider } from "@/types/cv";
import { FALLBACK_MODELS } from "./ai-models";

export type AITask = "chat" | "interview" | "cv" | "letter" | "ats" | "translation" | "scan" | "suggest";
type Candidate = { provider: AIProvider; apiKey?: string; models: string[] };

// Cold-start preferences. No parallel requests or synthetic calls to warm up a key.
const writing: AIProvider[] = ["google", "groq", "nvidia", "cloudflare", "openrouter"];
const conversation: AIProvider[] = ["groq", "google", "nvidia", "cloudflare", "openrouter"];
const preferences: Record<AITask, AIProvider[]> = {
  chat: conversation, interview: conversation, letter: writing, suggest: writing,
  cv: ["nvidia", "google", "groq", "openrouter", "cloudflare"],
  ats: ["google", "nvidia", "groq", "openrouter", "cloudflare"],
  translation: ["groq", "cloudflare", "google", "nvidia", "openrouter"],
  scan: ["google", "groq", "cloudflare", "nvidia", "openrouter"],
};

const samples = new Map<string, { ms: number; at: number }>();
export function resetTimings() { samples.clear(); }

function sample(task: AITask, model: string) {
  const entry = samples.get(task + "/" + model);
  return entry && Date.now() - entry.at < 30 * 60_000 ? entry.ms : undefined;
}

export function recordTiming(task: AITask, model: string, elapsed: number, first?: number) {
  const ms = first !== undefined && (task === "chat" || task === "interview")
    ? first * 0.7 + elapsed * 0.3 : elapsed;
  const previous = sample(task, model);
  samples.set(task + "/" + model, { ms: previous === undefined ? ms : previous * 0.6 + ms * 0.4, at: Date.now() });
}

/** Rank only the providers whose credentials were explicitly supplied for this request. */
export function autoPlan(task: AITask, allowed: Omit<Candidate, "models">[], cooling: (model: string) => boolean, inputSize: number): Candidate[] {
  const fast = task === "chat" || task === "interview" || task === "translation";
  const baseline = fast ? 5000 : 16000;
  const candidates = allowed.flatMap(({ provider, apiKey }) => {
    const models = [...FALLBACK_MODELS[provider]];
    const preferred = fast && provider === "groq" ? "openai/gpt-oss-20b"
      : fast && provider === "google" ? "gemini-3.5-flash-lite"
      : fast && provider === "cloudflare" ? "@cf/meta/llama-4-scout-17b-16e-instruct" : undefined;
    if (preferred && models.includes(preferred)) models.unshift(...models.splice(models.indexOf(preferred), 1));
    return models.map((model, index) => {
      const speed = Math.min(4, (sample(task, model) ?? baseline) / baseline);
      // Groq's small free token budget and Llama's context window constrain long prompts.
      const large = (provider === "groq" && inputSize > 20000) || (model.includes("llama-3.3") && inputSize > 48000);
      const score = (cooling(model) ? 100 : 0) + (large ? 15 : 0) + preferences[task].indexOf(provider) * 0.35
        + index * 1.25 + speed;
      return { provider, apiKey, models: [model], score };
    });
  });
  return candidates.sort((a, b) => a.score - b.score);
}
