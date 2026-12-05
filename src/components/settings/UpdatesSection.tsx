"use client";

import { useFormatter, useLocale, useTranslations } from "next-intl";
import { ExternalLink, Loader2, RefreshCw, TriangleAlert } from "@/components/icons";
import { Button } from "@/components/ui/button";
import { desktopUpdates, useDesktopUpdate } from "@/hooks/use-desktop-update";
import type { DesktopUpdateState } from "@/lib/desktop";

type Translate = ReturnType<typeof useTranslations<"DesktopUpdate">>;

/**
 * Settings › Updates (desktop app with the in-app updater). Reads the same
 * state as the banner and the title-bar indicator: reopening Settings during a
 * download shows its progress, never a second download.
 */
export function UpdatesSection({ onInstall }: { onInstall?: () => void }) {
  const t = useTranslations("DesktopUpdate");
  const format = useFormatter();
  const update = useDesktopUpdate();
  const actions = desktopUpdates();
  if (!update || !actions) return null;

  const busyChecking = update.status === "checking";
  const canCheck = update.status !== "disabled" && !["checking", "downloading", "installing"].includes(update.status);
  const lastCheck = update.lastCheckedAt
    ? t("last_check", { time: format.dateTime(new Date(update.lastCheckedAt), { dateStyle: "medium", timeStyle: "short" }) })
    : t("never_checked");

  return (
    <div className="space-y-4">
      <div className="divide-y divide-divider rounded-md border border-divider bg-panel">
        <Line label={t("installed_version")}>
          <span className="font-mono text-sm text-foreground">v{update.currentVersion}</span>
        </Line>
        {update.version && (
          <Line label={t("available_version")}>
            <span className="font-mono text-sm text-foreground">v{update.version}</span>
          </Line>
        )}
        <Line label={t("status")} help={update.status === "disabled" ? undefined : lastCheck}>
          <Button variant="outline" size="sm" className="h-8 gap-1.5" disabled={!canCheck} onClick={() => void actions.check()}>
            {busyChecking ? <Loader2 size={14} className="animate-spin motion-reduce:animate-none" /> : <RefreshCw size={14} />}
            {busyChecking ? t("checking") : t("check_now")}
          </Button>
        </Line>
      </div>

      <StatusPanel update={update} t={t} onInstall={onInstall} />

      {update.version && update.status !== "up-to-date" && <Notes update={update} t={t} />}
    </div>
  );
}

function Line({ label, help, children }: { label: string; help?: string; children: React.ReactNode }) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-2 px-4 py-3">
      <div className="min-w-0 flex-1 basis-56">
        <div className="text-sm font-medium text-foreground">{label}</div>
        {help && <p className="mt-0.5 text-xs leading-relaxed text-muted-foreground">{help}</p>}
      </div>
      <div className="flex shrink-0 flex-wrap items-center gap-2">{children}</div>
    </div>
  );
}

function StatusPanel({ update, t, onInstall }: { update: DesktopUpdateState; t: Translate; onInstall?: () => void }) {
  const actions = desktopUpdates()!;
  const error = update.error;
  const manual = (
    <Button variant="ghost" size="sm" className="h-8 gap-1.5" onClick={() => void actions.openReleasePage()}>
      {t("manual_download")}
      <ExternalLink size={13} />
    </Button>
  );

  let body: React.ReactNode = null;
  let buttons: React.ReactNode = null;
  let tone: "plain" | "error" = "plain";

  switch (update.status) {
    case "disabled":
      body = update.disabledReason === "unpackaged" ? t("disabled_unpackaged") : t("disabled_preference");
      break;
    case "idle":
      body = t("never_checked");
      break;
    case "checking":
      body = t("checking");
      break;
    case "up-to-date":
      body = t("up_to_date");
      break;
    case "available":
      body = t("available", { version: update.version ?? "" });
      if (update.mode === "external") {
        body = (
          <>
            {body} {t("external_hint")}
          </>
        );
        buttons = (
          <Button size="sm" className="h-8 gap-1.5" onClick={() => void actions.openReleasePage()}>
            {t("download_external")}
            <ExternalLink size={13} />
          </Button>
        );
      } else {
        buttons = (
          <Button size="sm" className="h-8" onClick={() => void actions.download()}>
            {t("download")}
          </Button>
        );
      }
      break;
    case "downloading": {
      const percent = update.progress?.percent ?? null;
      body = (
        <div className="space-y-2">
          <div>{percent === null ? t("downloading_unknown") : t("downloading", { percent: Math.floor(percent) })}</div>
          <div
            role="progressbar"
            aria-label={t("downloading_unknown")}
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={percent === null ? undefined : Math.floor(percent)}
            className="h-1.5 w-full overflow-hidden rounded-full bg-muted"
          >
            <div
              className={percent === null ? "h-full w-1/3 animate-pulse rounded-full bg-primary motion-reduce:animate-none" : "h-full rounded-full bg-primary transition-[width] motion-reduce:transition-none"}
              style={percent === null ? undefined : { width: `${Math.max(2, percent)}%` }}
            />
          </div>
          <div className="text-xs text-muted-foreground">{t("keep_editing")}</div>
        </div>
      );
      break;
    }
    case "downloaded":
      body = (
        <>
          <div>{t("ready", { version: update.version ?? "" })}</div>
          <div className="mt-1 text-xs text-muted-foreground">{t("ready_hint")}</div>
          {update.needsElevation && <div className="mt-1 text-xs text-muted-foreground">{t("elevation_hint")}</div>}
        </>
      );
      buttons = (
        <Button size="sm" className="h-8" disabled={!onInstall} onClick={onInstall}>
          {t("banner_restart")}
        </Button>
      );
      break;
    case "installing":
      body = (
        <span className="flex items-center gap-2">
          <Loader2 size={14} className="animate-spin motion-reduce:animate-none" />
          {t("installing")}
        </span>
      );
      break;
    case "error":
      tone = "error";
      body = <ErrorText error={error} t={t} />;
      buttons = (
        <>
          <Button size="sm" variant="outline" className="h-8" onClick={() => void (error?.during === "download" ? actions.download() : actions.check())}>
            {error?.during === "download" ? t("retry_download") : t("retry_check")}
          </Button>
          {manual}
        </>
      );
      break;
  }

  // An error while an update stays ready or available (install aborted, check
  // failed in the background): shown under the main state, never as "up to date".
  const sideError = update.status !== "error" && error ? <ErrorText error={error} t={t} /> : null;
  if (sideError && update.status === "downloaded" && error?.during === "install") {
    buttons = (
      <>
        <Button size="sm" className="h-8" disabled={!onInstall} onClick={onInstall}>
          {t("retry_install")}
        </Button>
        {manual}
      </>
    );
  }

  return (
    <div
      role={tone === "error" ? "alert" : "status"}
      className={
        tone === "error"
          ? "rounded-md border border-destructive/40 bg-destructive/5 px-4 py-3 text-sm text-foreground"
          : "rounded-md border border-divider bg-panel px-4 py-3 text-sm text-foreground"
      }
    >
      <div className="flex flex-wrap items-start justify-between gap-x-6 gap-y-3">
        <div className="min-w-0 flex-1 basis-64">
          {body}
          {sideError && <div className="mt-2">{sideError}</div>}
        </div>
        {buttons && <div className="flex shrink-0 flex-wrap items-center gap-2">{buttons}</div>}
      </div>
    </div>
  );
}

function ErrorText({ error, t }: { error: DesktopUpdateState["error"]; t: Translate }) {
  if (!error) return <>{t("failed_check")}</>;
  const title = error.during === "download" ? t("failed_download") : error.during === "install" ? t("failed_install") : t("failed_check");
  const known = ["offline", "not_found", "disk_full", "verification", "permission", "save_failed", "install_failed", "busy"];
  const detail = known.includes(error.code) ? t(`error_${error.code}` as "error_unknown") : t("error_unknown");
  return (
    <span className="flex items-start gap-2">
      <TriangleAlert size={15} className="mt-0.5 shrink-0 text-destructive" aria-hidden />
      <span>
        <span className="font-medium">{title}</span> {detail}
      </span>
    </span>
  );
}

function Notes({ update, t }: { update: DesktopUpdateState; t: Translate }) {
  const locale = useLocale() as "fr" | "en";
  const notes = update.notes;
  const pick = (v: { fr?: string; en?: string } | null | undefined) => (v ? v[locale] ?? v.en ?? v.fr ?? "" : "");
  return (
    <section className="rounded-md border border-divider bg-panel px-4 py-3 text-sm">
      <h4 className="font-medium text-foreground">{t("notes_title", { version: update.version ?? "" })}</h4>
      {notes ? (
        <div className="mt-1.5 space-y-2 text-muted-foreground">
          <p className="text-xs uppercase tracking-wide">{notes.type === "feature" ? t("type_feature") : t("type_fix")}</p>
          {notes.summary && <p className="text-foreground">{pick(notes.summary)}</p>}
          {notes.features.length > 0 && (
            <ul className="list-disc space-y-0.5 pl-5">
              {notes.features.map((f) => (
                <li key={f.id}>{pick(f.title)}</li>
              ))}
            </ul>
          )}
        </div>
      ) : (
        <p className="mt-1.5 text-muted-foreground">{t("notes_unavailable")}</p>
      )}
    </section>
  );
}
