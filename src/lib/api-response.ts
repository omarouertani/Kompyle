import type { AIProvider } from "@/types/cv";
import { AllProvidersFailedError } from "@/lib/ai-orchestrator";
import { failureDetails, primaryFailure, safeFailures, type ApiErrorBody, type ApiErrorCode, type SafeFailure } from "@/lib/api-error";

/**
 * Server side of `api-error.ts`: builds the normalized error answer. Only
 * codes, statuses and safe structured details leave the server; diagnostics
 * written to the log are limited to codes and reasons (never a key, a prompt,
 * a provider payload or document text).
 */

interface ErrorInit {
  retryAfterSeconds?: number;
  provider?: AIProvider;
  model?: string;
  failures?: SafeFailure[];
  details?: string[];
}

export function apiError(code: ApiErrorCode, status: number, init: ErrorInit = {}): Response {
  const retry = init.retryAfterSeconds !== undefined && Number.isFinite(init.retryAfterSeconds) ? Math.max(0, Math.ceil(init.retryAfterSeconds)) : undefined;
  const body: ApiErrorBody = {
    error: code,
    code,
    ...(retry !== undefined ? { retryAfterSeconds: retry } : {}),
    ...(init.provider ? { provider: init.provider } : {}),
    ...(init.model ? { model: init.model } : {}),
    ...(init.failures?.length ? { failures: init.failures } : {}),
    ...(init.details?.length ? { details: init.details.slice(0, 20).map((d) => String(d).slice(0, 300)) } : {}),
  };
  return Response.json(body, { status, headers: retry !== undefined ? { "Retry-After": String(retry) } : undefined });
}

/** 429 from the app's own rate limiter (not the provider's). */
export function rateLimitedResponse(retryAfterMs: number | undefined): Response {
  return apiError("rate_limited", 429, { retryAfterSeconds: Math.ceil((retryAfterMs ?? 60_000) / 1000) });
}

/** HTTP status for the primary provider failure. */
function statusForReason(reason: string): number {
  switch (reason) {
    case "missing_key":
      return 400;
    case "auth":
      return 401;
    case "quota":
      return 402;
    case "rate_limit":
      return 429;
    case "too_large":
      return 413;
    case "timeout":
      return 504;
    default:
      return 502;
  }
}

/**
 * Answer for a provider failure: the most actionable diagnosis is the code,
 * the provider it concerns is named, a REAL Retry-After is forwarded, and the
 * per-attempt list is reduced to provider/model/reason.
 */
export function aiFailureResponse(err: unknown, route: string): Response {
  if (err instanceof AllProvidersFailedError) {
    const failures = safeFailures(err.failures);
    const primary = primaryFailure(failures);
    console.error(`[${route}] all AI models failed:`, failures.map((f) => `${f.provider ?? "?"}/${f.reason}`).join(", "));
    if (primary) {
      return apiError(primary.reason, statusForReason(primary.reason), {
        provider: primary.provider,
        model: primary.model,
        retryAfterSeconds: primary.reason === "rate_limit" ? primary.retryAfterSeconds : undefined,
        failures,
        details: failureDetails(failures),
      });
    }
  } else {
    console.error(`[${route}] AI call failed`);
  }
  return apiError("ai_failed", 502);
}

/** Unexpected exception: logged as a type only, answered with a stable code. */
export function internalErrorResponse(err: unknown, route: string): Response {
  console.error(`[${route}] unexpected error:`, err instanceof Error ? err.name : typeof err);
  return apiError("internal", 500);
}

/** Request body → JSON, or null when it is not JSON. */
export async function readJsonBody<T>(request: Request): Promise<T | null> {
  try {
    return (await request.json()) as T;
  } catch {
    return null;
  }
}
