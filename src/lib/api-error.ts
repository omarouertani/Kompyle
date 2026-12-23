import type { AIProvider } from "@/types/cv";
import type { ProviderFailureReason } from "@/lib/ai-orchestrator";

/**
 * One error shape for every operation boundary (API routes ⇄ client).
 *
 * Routes answer `{ error, code, retryAfterSeconds?, provider?, model?,
 * failures?, details? }` with a matching HTTP status. The client turns ANY
 * failure (that body, an older body, a non-JSON answer, a network failure, a
 * cancellation, an invalid success payload) into an `ApiError` with a stable
 * `code`, then localizes it (`useErrorText`). Raw exception strings are never
 * primary copy, and provider payloads / document text never travel in here.
 *
 * Pure module: importable on the server and in the browser.
 */

/** Provider failure reasons (ai-orchestrator) are reused as codes. */
export type AIFailureCode = ProviderFailureReason;

export type ApiErrorCode =
  // Transport, seen only by the client
  | "network"
  | "cancelled"
  | "invalid_response"
  // Request / app
  | "invalid_request"
  | "too_large"
  | "too_short"
  | "rate_limited"
  | "not_found"
  | "conflict"
  | "storage_unavailable"
  | "internal"
  // AI
  | AIFailureCode
  | "ai_failed"
  | "invalid_output"
  // Rendering (export)
  | "render_failed";

/** A provider failure as it may leave the server: no message, no payload. */
export interface SafeFailure {
  provider?: AIProvider;
  model: string;
  reason: ProviderFailureReason;
  retryAfterSeconds?: number;
}

export interface ApiErrorBody {
  /** Legacy field (older clients read it): the code itself. */
  error: string;
  code: ApiErrorCode;
  retryAfterSeconds?: number;
  provider?: AIProvider;
  model?: string;
  failures?: SafeFailure[];
  /** Safe, structured technical details (validation paths…), behind a disclosure. */
  details?: string[];
}

const AI_REASONS: ReadonlySet<string> = new Set<ProviderFailureReason>([
  "missing_key",
  "auth",
  "rate_limit",
  "quota",
  "model_unavailable",
  "timeout",
  "network",
  "server",
  "malformed",
  "too_large",
  "empty",
  "unknown",
]);

const KNOWN_CODES: ReadonlySet<string> = new Set<string>([
  ...AI_REASONS,
  "cancelled",
  "invalid_response",
  "invalid_request",
  "too_large",
  "too_short",
  "rate_limited",
  "not_found",
  "conflict",
  "storage_unavailable",
  "internal",
  "ai_failed",
  "invalid_output",
  "render_failed",
]);

export const isAIFailureCode = (code: string): code is AIFailureCode => AI_REASONS.has(code);

/**
 * How actionable a reason is for the user, most first: something they can fix
 * (key, credit), then a known wait, then transient
 * failures. Used to pick the ONE diagnosis shown when several attempts failed.
 */
const ACTIONABILITY: ProviderFailureReason[] = [
  "missing_key",
  "auth",
  "quota",
  "rate_limit",
  "model_unavailable",
  "too_large",
  "network",
  "timeout",
  "server",
  "malformed",
  "empty",
  "unknown",
];

/** The most actionable failure; on a tie, the first attempted (the chosen provider). */
export function primaryFailure<F extends { reason: ProviderFailureReason }>(failures: readonly F[] | undefined): F | undefined {
  if (!failures?.length) return undefined;
  let best: F | undefined;
  for (const f of failures) {
    // A retired backup says nothing about availability of the selected model.
    if (f.reason === "model_unavailable" && failures[0].reason !== "model_unavailable") continue;
    if (!best || ACTIONABILITY.indexOf(f.reason) < ACTIONABILITY.indexOf(best.reason)) best = f;
  }
  return best;
}

/** Strips a provider failure down to what may leave the server. */
export function safeFailures(
  failures: readonly { provider?: AIProvider; model: string; reason: ProviderFailureReason; retryAfterSeconds?: number }[],
): SafeFailure[] {
  return failures.map((f) => ({
    ...(f.provider ? { provider: f.provider } : {}),
    model: String(f.model).slice(0, 120),
    reason: f.reason,
    ...(typeof f.retryAfterSeconds === "number" && Number.isFinite(f.retryAfterSeconds) ? { retryAfterSeconds: f.retryAfterSeconds } : {}),
  }));
}

/** Short safe detail lines for a disclosure: "provider/model: reason". */
export function failureDetails(failures: readonly SafeFailure[] | undefined): string[] {
  return (failures ?? []).map((f) => `${f.provider ? `${f.provider}/` : ""}${f.model}: ${f.reason}`);
}

export class ApiError extends Error {
  readonly code: ApiErrorCode;
  /** HTTP status, when the server answered. */
  readonly status?: number;
  /** Verified delay before a retry may work (Retry-After or provider hint). */
  readonly retryAfterSeconds?: number;
  readonly provider?: AIProvider;
  readonly model?: string;
  readonly failures?: SafeFailure[];
  readonly details?: string[];

  constructor(
    code: ApiErrorCode,
    init: { status?: number; retryAfterSeconds?: number; provider?: AIProvider; model?: string; failures?: SafeFailure[]; details?: string[] } = {},
  ) {
    super(code);
    this.name = "ApiError";
    this.code = code;
    this.status = init.status;
    this.retryAfterSeconds = init.retryAfterSeconds;
    this.provider = init.provider;
    this.model = init.model;
    this.failures = init.failures;
    this.details = init.details;
  }

  /** Worth retrying as is (possibly after `retryAfterSeconds`). */
  get retryable(): boolean {
    return !["missing_key", "auth", "quota", "model_unavailable", "invalid_request", "too_large", "too_short", "not_found", "cancelled"].includes(this.code);
  }
}

/** Retry-After header (seconds or HTTP date) → seconds, when present and sane. */
export function parseRetryAfterHeader(raw: string | null | undefined): number | undefined {
  if (!raw) return undefined;
  const secs = Number(raw);
  if (Number.isFinite(secs) && secs >= 0) return Math.min(Math.ceil(secs), 24 * 3600);
  const date = Date.parse(raw);
  if (!Number.isNaN(date)) return Math.max(0, Math.min(Math.ceil((date - Date.now()) / 1000), 24 * 3600));
  return undefined;
}

function statusCode(status: number): ApiErrorCode {
  if (status === 400 || status === 422) return "invalid_request";
  if (status === 404) return "not_found";
  if (status === 409) return "conflict";
  if (status === 413) return "too_large";
  if (status === 429) return "rate_limited";
  if (status === 401 || status === 403) return "auth";
  if (status === 503) return "storage_unavailable";
  return "internal";
}

const asStrings = (v: unknown): string[] | undefined =>
  Array.isArray(v) ? v.filter((x): x is string => typeof x === "string").slice(0, 20).map((s) => s.slice(0, 300)) : undefined;

function readFailures(v: unknown): SafeFailure[] | undefined {
  if (!Array.isArray(v)) return undefined;
  const out: SafeFailure[] = [];
  for (const f of v.slice(0, 20)) {
    const reason = (f as { reason?: unknown })?.reason;
    if (typeof reason !== "string" || !AI_REASONS.has(reason)) continue;
    const model = (f as { model?: unknown }).model;
    const provider = (f as { provider?: unknown }).provider;
    const retry = (f as { retryAfterSeconds?: unknown }).retryAfterSeconds;
    out.push({
      reason: reason as ProviderFailureReason,
      model: typeof model === "string" ? model : "",
      ...(typeof provider === "string" ? { provider: provider as AIProvider } : {}),
      ...(typeof retry === "number" && Number.isFinite(retry) ? { retryAfterSeconds: retry } : {}),
    });
  }
  return out;
}

/** Any error body (current or legacy shape) + status → ApiError. */
export function apiErrorFromBody(body: unknown, status?: number, headerRetry?: number): ApiError {
  const b = (body && typeof body === "object" ? body : {}) as Record<string, unknown>;
  const failures = readFailures(b.failures);
  const primary = primaryFailure(failures);
  let code: ApiErrorCode | undefined;
  if (typeof b.code === "string" && KNOWN_CODES.has(b.code)) code = b.code as ApiErrorCode;
  // Legacy AI bodies ({ error: "All AI models failed.", failures }) → the best diagnosis.
  if ((!code || code === "ai_failed") && primary) code = primary.reason;
  if (!code && typeof b.error === "string" && KNOWN_CODES.has(b.error)) code = b.error as ApiErrorCode;
  if (!code) code = status ? statusCode(status) : "internal";
  const retry =
    typeof b.retryAfterSeconds === "number" && Number.isFinite(b.retryAfterSeconds)
      ? b.retryAfterSeconds
      : headerRetry ?? primary?.retryAfterSeconds;
  const details = asStrings(b.details) ?? (typeof b.details === "string" ? [b.details.slice(0, 300)] : undefined);
  return new ApiError(code, {
    status,
    retryAfterSeconds: code === "rate_limit" || code === "rate_limited" || code === "server" ? retry : undefined,
    provider: typeof b.provider === "string" ? (b.provider as AIProvider) : primary?.provider,
    model: typeof b.model === "string" ? b.model : primary?.model,
    failures,
    details: details ?? (failures?.length ? failureDetails(failures) : undefined),
  });
}

/** A non-OK Response → ApiError (reads JSON when there is some). */
export async function readApiError(res: Response): Promise<ApiError> {
  const headerRetry = parseRetryAfterHeader(res.headers.get("retry-after"));
  let body: unknown = null;
  try {
    const text = await res.text();
    body = text ? JSON.parse(text) : null;
  } catch {
    body = null; // HTML error page, proxy page, empty body…
  }
  return apiErrorFromBody(body, res.status, headerRetry);
}

export const isAbortError = (err: unknown): boolean =>
  (err as { name?: string } | null)?.name === "AbortError";

/** Anything thrown around a request → ApiError. */
export function toApiError(err: unknown): ApiError {
  if (err instanceof ApiError) return err;
  if (isAbortError(err)) return new ApiError("cancelled");
  // fetch() rejects with a TypeError when the network or the server is unreachable.
  if (err instanceof TypeError) return new ApiError("network");
  if ((err as { name?: string } | null)?.name === "TimeoutError") return new ApiError("timeout");
  if (err && typeof err === "object" && ("code" in err || "failures" in err || "error" in err)) return apiErrorFromBody(err);
  return new ApiError("internal");
}

/**
 * fetch + JSON with every failure normalized. `validate` checks a SUCCESS
 * payload: a 200 with an unusable body is an `invalid_response`, not a success.
 */
export async function fetchJson<T>(url: string, init: RequestInit, validate?: (data: unknown) => data is T): Promise<T> {
  let res: Response;
  try {
    res = await fetch(url, init);
  } catch (err) {
    throw toApiError(err);
  }
  if (!res.ok) throw await readApiError(res);
  let data: unknown;
  try {
    data = await res.json();
  } catch (err) {
    if (isAbortError(err)) throw new ApiError("cancelled");
    throw new ApiError("invalid_response", { status: res.status });
  }
  if (validate && !validate(data)) throw new ApiError("invalid_response", { status: res.status });
  return data as T;
}
