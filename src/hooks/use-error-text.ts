"use client";

import { useCallback } from "react";
import { useTranslations } from "next-intl";
import type { AIProvider } from "@/types/cv";
import { PROVIDER_META } from "@/hooks/use-ai-provider-config";
import { isAIFailureCode, toApiError, type ApiError } from "@/lib/api-error";

/** What the user can do about an error, chosen from its actual cause. */
export type ErrorAction = "retry" | "wait" | "check_key" | "pick_model" | "none";

export interface ErrorText {
  /** Primary, localized message (never a raw exception string). */
  message: string;
  action: ErrorAction;
  /** Label of the specific action button ("Check Gemini key", "Retry in 30 s"…). */
  actionLabel: string;
  /** Seconds to wait before a retry may work, when verified. */
  retryAfterSeconds?: number;
  provider?: AIProvider;
  /** Safe technical lines for a disclosure (codes, statuses, provider/model/reason). */
  details: string[];
}

export const providerLabel = (provider: string | undefined) =>
  provider ? (PROVIDER_META[provider as AIProvider]?.label ?? provider) : "";

/**
 * Localizes any failure through the English/French catalogs: provider reasons
 * use `AIErrors`, everything else `Errors`. `retryLabel` names the operation
 * ("Retry Word export"…) when the action is a plain retry.
 */
export function useErrorText() {
  const tAI = useTranslations("AIErrors");
  const tE = useTranslations("Errors");

  return useCallback(
    (input: unknown, retryLabel?: string): ErrorText => {
      const err: ApiError = toApiError(input);
      const code = err.code;
      const provider = err.provider;
      const name = providerLabel(provider);
      const seconds = err.retryAfterSeconds;
      let message: string;
      let action: ErrorAction;

      // A provider failure (named provider) vs. the app's own transport failure.
      if (isAIFailureCode(code) && (provider || !["network", "timeout", "unknown"].includes(code))) {
        message =
          code === "rate_limit" && seconds !== undefined ? tAI("rate_limit_retry", { seconds }) : tAI(code);
        if (name) message = tE("with_provider", { provider: name, message });
        action =
          code === "missing_key" || code === "auth"
            ? "check_key"
            : code === "quota" || code === "model_unavailable" || code === "too_large"
              ? "pick_model"
              : code === "rate_limit" && seconds
                ? "wait"
                : "retry";
      } else {
        const key = tE.has(`code_${code}`) ? `code_${code}` : "code_internal";
        message = code === "rate_limited" && seconds !== undefined ? tE("code_rate_limited_retry", { seconds }) : tE(key);
        action = ["invalid_request", "too_large", "too_short", "not_found", "cancelled"].includes(code)
          ? "none"
          : code === "rate_limited" && seconds
            ? "wait"
            : "retry";
      }

      const actionLabel =
        action === "check_key"
          ? name
            ? tE("action_check_key", { provider: name })
            : tE("action_check_keys")
          : action === "pick_model"
            ? tE("action_pick_model")
            : action === "wait"
              ? tE("action_retry_in", { seconds: seconds ?? 0 })
              : (retryLabel ?? tE("action_retry"));

      const details = [
        `code: ${code}`,
        ...(err.status ? [`HTTP ${err.status}`] : []),
        ...(provider ? [`provider: ${provider}${err.model ? ` / ${err.model}` : ""}`] : []),
        ...(err.details ?? []),
      ];
      return { message, action, actionLabel, retryAfterSeconds: seconds, provider, details };
    },
    [tAI, tE],
  );
}
