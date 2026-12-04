"use client";

import { useTranslations } from "next-intl";
import { AlertTriangle, KeyRound, RotateCcw } from "@/components/icons";
import { Button } from "@/components/ui/button";
import { Separator } from "@/components/ui/separator";
import { ErrorDetails } from "@/components/ui/error-details";
import { PROVIDER_META, getModelName, providerForModel } from "@/hooks/use-ai-provider-config";
import { useErrorText } from "@/hooks/use-error-text";
import type { ApiError } from "@/lib/api-error";

interface ATSAIErrorProps {
  /** Normalized failure (its most actionable cause is the code). */
  error: ApiError;
  onRetry: () => void;
  /** Opens the AI key settings (auth / missing key). */
  onOpenKeys?: () => void;
}

const HINT: Record<string, string> = {
  missing_key: "error_hint_missing_key",
  auth: "error_hint_auth",
  quota: "error_hint_quota",
  rate_limit: "error_hint_quota",
  model_unavailable: "error_hint_model_unavailable",
  network: "error_hint_network",
  timeout: "error_hint_network",
};

export function ATSAIError({ error, onRetry, onOpenKeys }: ATSAIErrorProps) {
  const t = useTranslations("ATS");
  const describe = useErrorText();
  const e = describe(error, t("btn_retry"));
  const failures = error.failures ?? [];
  const hint = t(HINT[error.code] ?? "error_hint_generic");

  return (
    <div className="mx-auto flex max-w-2xl flex-col items-center justify-center gap-4 px-6 py-8">
      <AlertTriangle size={22} strokeWidth={1.75} className="text-destructive" />

      <div className="flex flex-col gap-2 text-center">
        <h3 className="text-lg font-semibold text-foreground">{t("error_title")}</h3>
        <p className="text-sm leading-relaxed text-muted-foreground">{e.message}</p>
        <p className="mt-1 text-sm leading-relaxed text-foreground/90">{hint}</p>
      </div>

      {failures.length > 1 && (
        <div className="flex w-full flex-col gap-2 rounded-lg border border-divider bg-elevated p-4">
          <div className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">{t("error_providers_title")}</div>
          <Separator />
          <ul className="mt-1 flex flex-col gap-2.5">
            {failures.map((f, i) => {
              const provider = f.provider ?? providerForModel(f.model);
              return (
                <li key={`${f.model}-${i}`} className="flex items-center gap-3 text-sm">
                  <span className="size-2.5 shrink-0 rounded-full" style={{ backgroundColor: PROVIDER_META[provider]?.color }} aria-hidden />
                  <span className="font-semibold text-foreground">{getModelName(f.model)}</span>
                  <span className="inline-flex items-center rounded-md bg-muted px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-muted-foreground">
                    {t(`error_reason_${f.reason}` as const)}
                  </span>
                </li>
              );
            })}
          </ul>
        </div>
      )}

      <div className="flex flex-wrap items-center justify-center gap-2">
        {e.action === "check_key" && onOpenKeys && (
          <Button variant="outline" onClick={onOpenKeys}>
            <KeyRound />
            {e.actionLabel}
          </Button>
        )}
        <Button variant="outline" onClick={onRetry}>
          <RotateCcw />
          {t("btn_retry")}
        </Button>
      </div>
      <ErrorDetails lines={e.details} className="w-full" />
    </div>
  );
}
