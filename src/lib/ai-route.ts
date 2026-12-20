import { AUTO_MODEL } from "./ai-models";
import type { z } from "zod";
import { callWithFallback, type CallWithFallbackOptions, type CallWithFallbackResult } from "@/lib/ai-orchestrator";
import { extractAndValidate } from "@/utils/ai-helpers";

/**
 * Shared plumbing of the AI routes: one provider call through
 * `callWithFallback` (timeouts, fallback), parsed with `extractAndValidate`,
 * with one self-correction retry on the model that answered.
 */

export function correctionPrompt(originalUserPrompt: string, issues: string[]): string {
  return `${originalUserPrompt}

## Your previous answer was REJECTED
It failed strict validation with these errors:
${issues.map((issue) => `- ${issue}`).join("\n")}

Return ONLY a corrected raw JSON object that fixes these errors and fully respects all rules above. No markdown, no commentary.`;
}

export type JsonCallResult<T> =
  | { ok: true; data: T; call: CallWithFallbackResult; raw: string }
  | { ok: false; issues: string[]; call: CallWithFallbackResult; raw: string };

export async function callForJson<S extends z.ZodTypeAny>(
  system: string,
  user: string,
  schema: S,
  opts: CallWithFallbackOptions,
  source?: unknown,
): Promise<JsonCallResult<z.infer<S>>> {
  let call = await callWithFallback(system, user, { ...opts, accepts: raw => extractAndValidate(raw, schema, source).success });
  let raw = call.text;
  let validation = extractAndValidate(raw, schema, source);
  if (!validation.success) {
    try {
      const retry = await callWithFallback(system, correctionPrompt(user, validation.issues), { ...opts, model: call.model });
      const next = extractAndValidate(retry.text, schema, source);
      call = { ...retry, failures: [...call.failures, ...retry.failures] };
      raw = retry.text;
      validation = next;
    } catch (err) {
      console.error("Self-correction retry failed:", err instanceof Error ? err.message : err);
    }
  }
  return validation.success ? { ok: true, data: validation.data, call, raw } : { ok: false, issues: validation.issues, call, raw };
}

/** Normalized answer for a provider failure (see `api-response.ts`). */
export { aiFailureResponse } from "@/lib/api-response";

/** Which model answered, next to the one the user selected (shown in "What was sent"). */
export function modelTrace(requested: { provider: string; model?: string }, call: CallWithFallbackResult) {
  return {
    provider: call.provider,
    model: call.model,
    requestedProvider: requested.provider,
    requestedModel: requested.model ?? null,
    fellBack: requested.model === AUTO_MODEL ? call.failures.length > 0 : call.model !== requested.model || call.provider !== requested.provider,
  };
}

/** Numbers the user typed in their own instruction (user-provided facts). */
export function instructionNumbers(instruction: string | undefined): number[] {
  return [...(instruction ?? "").matchAll(/\d+(?:[.,]\d+)?/g)].map((m) => Number(m[0].replace(",", "."))).filter(Number.isFinite);
}
