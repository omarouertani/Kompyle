"use client";

import { useTranslations } from "next-intl";
import { AlertTriangle, RotateCcw, X } from "@/components/icons";
import { Button } from "@/components/ui/button";
import { toApiError, type ApiError } from "@/lib/api-error";

export type ExportFormat = "pdf" | "docx" | "txt";

export interface ExportFailure {
  format: ExportFormat;
  error: ApiError;
}

/** Normalizes an export failure (server answer, network, rendering in the page). */
export const exportFailure = (format: ExportFormat, err: unknown): ExportFailure => {
  const error = toApiError(err);
  // An exception raised while building the file in the page is a rendering failure.
  return { format, error: error.code === "internal" && error.status === undefined ? toApiError({ code: "render_failed" }) : error };
};

/**
 * Inline error next to the export button: which format failed and why (size
 * limit, rendering, connection), with the action that retries that format.
 */
export function ExportErrorNotice({ failure, onRetry, onDismiss, className }: { failure: ExportFailure; onRetry?: () => void; onDismiss: () => void; className?: string }) {
  const t = useTranslations("Errors");
  const format = t(`format_${failure.format}`);
  const code = failure.error.code;
  const message =
    code === "too_large"
      ? t("export_too_large", { format })
      : code === "network"
        ? t("export_network", { format })
        : code === "timeout"
          ? t("export_timeout", { format })
          : code === "rate_limited"
            ? t("export_rate_limited", { format })
            : t("export_render_failed", { format });
  return (
    <span role="alert" className={className ?? "flex min-w-0 items-center gap-1.5 text-xs font-medium text-destructive"}>
      <AlertTriangle size={13} className="shrink-0" />
      <span className="truncate" title={message}>{message}</span>
      {onRetry && code !== "too_large" && (
        <Button variant="outline" size="xs" className="h-6 shrink-0 gap-1 px-2 text-xs" onClick={onRetry}>
          <RotateCcw size={12} />
          {t("export_retry", { format })}
        </Button>
      )}
      <Button variant="ghost" size="icon" className="size-6 shrink-0 text-muted-foreground" onClick={onDismiss} aria-label={t("dismiss")} title={t("dismiss")}>
        <X size={12} />
      </Button>
    </span>
  );
}
