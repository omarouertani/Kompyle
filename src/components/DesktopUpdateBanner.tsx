"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import { ArrowUpCircle, CheckCircle2, Loader2, TriangleAlert, X } from "@/components/icons";
import { Button } from "@/components/ui/button";
import {
  availableDismissed,
  dismissAvailable,
  markReadySeen,
  readySeen,
  useDesktopUpdate,
} from "@/hooks/use-desktop-update";

interface DesktopUpdateBannerProps {
  /** Opens Settings › Updates. */
  onOpenUpdates: () => void;
  /** "Restart and update" (the page checks for work in progress first). */
  onInstall: () => void;
}

/**
 * One-line notice in its own row under the title bar (never over the canvas).
 * At most one notice per version and stage: "available" until dismissed,
 * "ready" once until "Later", and the outcome of a restart. Everything else
 * (progress, errors, retries) lives in Settings › Updates.
 */
export function DesktopUpdateBanner({ onOpenUpdates, onInstall }: DesktopUpdateBannerProps) {
  const t = useTranslations("DesktopUpdate");
  const update = useDesktopUpdate();
  const [outcomeClosed, setOutcomeClosed] = useState(false);
  if (!update) return null;

  let tone: "info" | "success" | "error" = "info";
  let text: string | null = null;
  let actions: React.ReactNode = null;
  let onDismiss: (() => void) | null = null;

  const installError = update.error?.during === "install" ? update.error : null;

  if (update.installed && !outcomeClosed) {
    // After a relaunch: say whether the update was installed (once).
    tone = update.installed.ok ? "success" : "error";
    text = update.installed.ok ? t("banner_installed", { version: update.installed.version }) : t("banner_not_installed", { version: update.installed.version });
    if (!update.installed.ok) {
      actions = (
        <Button size="sm" variant="outline" className="h-7 px-2.5 text-xs" onClick={onOpenUpdates}>
          {t("banner_open_settings")}
        </Button>
      );
    }
    onDismiss = () => setOutcomeClosed(true);
  } else if (update.status === "downloaded" && installError && installError.code !== "install_failed") {
    // "Restart and update" did not go through (save failed, work in progress…).
    tone = "error";
    text = t(`error_${installError.code}` as "error_unknown");
    actions = (
      <Button size="sm" className="h-7 px-2.5 text-xs" onClick={onInstall}>
        {t("retry_install")}
      </Button>
    );
  } else if (update.status === "downloaded" && update.version && !readySeen(update.version)) {
    text = t("banner_ready", { version: update.version });
    const version = update.version;
    actions = (
      <>
        <Button size="sm" className="h-7 px-2.5 text-xs" onClick={onInstall}>
          {t("banner_restart")}
        </Button>
        <Button size="sm" variant="ghost" className="h-7 px-2 text-xs" onClick={() => markReadySeen(version)}>
          {t("banner_later")}
        </Button>
      </>
    );
  } else if (update.status === "available" && update.version && !availableDismissed(update.version)) {
    text = t("banner_available", { version: update.version });
    const version = update.version;
    actions = (
      <Button size="sm" variant="outline" className="h-7 px-2.5 text-xs" onClick={onOpenUpdates}>
        {t("banner_view")}
      </Button>
    );
    onDismiss = () => dismissAvailable(version);
  }

  if (!text) return null;
  const Icon = tone === "success" ? CheckCircle2 : tone === "error" ? TriangleAlert : ArrowUpCircle;

  return (
    <div
      role={tone === "error" ? "alert" : "status"}
      data-tour="update-banner"
      className="flex min-h-10 shrink-0 flex-wrap items-center gap-x-3 gap-y-1 border-b border-border-subtle bg-chrome px-3 py-1.5 text-sm"
    >
      <Icon size={16} className={tone === "error" ? "shrink-0 text-destructive" : "shrink-0 text-primary"} aria-hidden />
      <span className="min-w-0 flex-1 basis-48 text-foreground">{text}</span>
      <span className="flex shrink-0 items-center gap-1.5">
        {actions}
        {onDismiss && (
          <Button size="icon" variant="ghost" className="size-7 text-muted-foreground" onClick={onDismiss} aria-label={t("banner_dismiss")} title={t("banner_dismiss")}>
            <X size={14} />
          </Button>
        )}
      </span>
    </div>
  );
}

/**
 * Discreet title-bar indicator next to Settings while an update downloads or
 * waits to be installed (the banner may have been answered "Later").
 */
export function DesktopUpdateIndicator({ onOpenUpdates }: { onOpenUpdates: () => void }) {
  const t = useTranslations("DesktopUpdate");
  const update = useDesktopUpdate();
  if (!update || (update.status !== "downloading" && update.status !== "downloaded")) return null;
  const percent = update.progress?.percent ?? null;
  const label =
    update.status === "downloaded"
      ? t("indicator_ready")
      : percent === null
        ? t("indicator_downloading_unknown")
        : t("indicator_downloading", { percent: Math.floor(percent) });
  return (
    <Button
      variant="ghost"
      size="icon"
      onClick={onOpenUpdates}
      title={label}
      aria-label={label}
      data-tour="update-indicator"
      className="relative size-7 text-muted-foreground"
    >
      {update.status === "downloading" ? (
        <Loader2 size={15} className="animate-spin motion-reduce:animate-none" />
      ) : (
        <>
          <ArrowUpCircle size={16} className="text-primary" />
          <span aria-hidden className="absolute right-1 top-1 size-1.5 rounded-full bg-primary" />
        </>
      )}
    </Button>
  );
}
