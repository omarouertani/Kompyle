"use client";

import { useEffect, useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import { ArrowRight, CalendarDays, ChevronRight, FileText, FileUp, FolderOpen, Mail, Plus, Star, UsersRound } from "@/components/icons";
import { useContextMenu } from "@/components/ui/context-menu";
import { trackingStats } from "@/lib/application-tracking";
import { TemplateThumbnail } from "@/components/cv/TemplateThumbnail";
import { GettingStarted } from "@/components/workspace/GettingStarted";
import { useATSCheckedVersions } from "@/hooks/use-ats-checked-versions";
import { useGettingStarted } from "@/lib/getting-started";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { cn } from "@/lib/utils";
import { localCalendarDate } from "@/lib/calendar-date";
import { agenda, type ApplicationFilter, type WorkspaceDocument } from "@/lib/workspace";
import type { ApplicationView } from "@/components/applications/ApplicationsView";
import type { useApplications } from "@/hooks/use-applications";
import type { DocumentView } from "@/components/Header";
import { stripMarkup } from "@/utils/strip-html";

export interface WorkspaceActions {
  view: (view: DocumentView) => void;
  library: () => void;
  create: () => void;
  importCV: () => void;
  newApplication: () => void;
  applications: (filter: ApplicationFilter, id?: string, view?: ApplicationView) => void;
  open: (document: WorkspaceDocument) => void;
  commands: () => void;
  settings: () => void;
  assistant: () => void;
  backup: () => void;
  exportDocument: () => void;
}

export interface WorkspaceProps {
  actions: WorkspaceActions;
  documents: WorkspaceDocument[];
  store: ReturnType<typeof useApplications>;
}

const rowClass = "group flex w-full min-w-0 items-center gap-3 rounded-md px-3 py-2.5 text-left hover:bg-muted";
const titleClass = "text-[15px] font-semibold tracking-tight";
const caption = "block truncate text-[13px] text-muted-foreground";

function useToday() {
  const [date, setDate] = useState<Date | null>(null);
  useEffect(() => {
    const refresh = () => setDate(new Date());
    const timer = window.setInterval(refresh, 60000);
    const first = window.setTimeout(refresh, 0);
    window.addEventListener("focus", refresh);
    return () => {
      window.clearTimeout(first);
      window.clearInterval(timer);
      window.removeEventListener("focus", refresh);
    };
  }, []);
  return date;
}

export function Dashboard({ actions, documents, store, loading, libraryError }: WorkspaceProps & { loading: boolean; libraryError: React.ReactNode }) {
  const t = useTranslations("Home");
  const tracking = useTranslations("Tracking");
  const ta = useTranslations("Applications");
  const tw = useTranslations("Workspace");
  const { bind: bindMenu, element: menuElement } = useContextMenu();
  const tl = useTranslations("ProfileLibrary");
  const locale = useLocale();

  const now = useToday();
  const today = now ? localCalendarDate(now) : "";
  const events = agenda(store.items, today);
  const dateLabel = (value: Date) => value.toLocaleDateString(locale, { day: "numeric", month: "short" });
  const ready = store.load === "ready";
  const latest = !loading && !libraryError ? documents[0] : undefined;
  const lastDate = latest && new Date(latest.at ?? latest.row.updated_at ?? latest.row.created_at ?? "");
  const stats = ready && today && store.items.length ? trackingStats(store.items, today) : null;
  const gettingStarted = useGettingStarted();
  const atsChecks = useATSCheckedVersions().count;
  const steps = [
    { id: "cv" as const, done: documents.some((doc) => doc.kind === "cv"), onSelect: actions.create },
    // An ATS check run on this device, or one saved with an application.
    { id: "ats" as const, done: atsChecks > 0 || store.items.some((item) => !!item.audit), onSelect: () => actions.view("ats") },
    { id: "export" as const, done: !!gettingStarted?.exported, onSelect: actions.exportDocument },
    { id: "application" as const, done: store.items.length > 0, onSelect: actions.newApplication },
  ];
  const showRecent = !latest || documents.length > 1;
  const showGettingStarted = ready && !loading && gettingStarted && !gettingStarted.dismissed && steps.some((step) => !step.done);

  const hasSideContent = showRecent || !!stats || !!(showGettingStarted && latest);
  return (
    <div className={cn("@container/home mx-auto flex w-full flex-col gap-5 px-4 py-6 sm:px-7 lg:gap-6 lg:py-9",
      hasSideContent ? "max-w-[1080px]" : "max-w-[920px]")}>
      <header className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-[26px] leading-8 font-semibold tracking-tight">{t("today")}</h1>
          <p className="mt-1 min-h-5 text-sm text-muted-foreground first-letter:uppercase">
            {now?.toLocaleDateString(locale, { weekday: "long", day: "numeric", month: "long", year: "numeric" })}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button variant="outline" onClick={actions.importCV}><FileUp />{tl("import")}</Button>
          <Button onClick={actions.create}><Plus />{t("new_cv")}</Button>
        </div>
      </header>

      {latest && (
        <button type="button" onClick={() => actions.open(latest)}
          {...bindMenu([
            { label: t("open_document"), icon: latest.kind === "cv" ? FileText : Mail, onSelect: () => actions.open(latest) },
            { label: t("show_in_library"), icon: FolderOpen, onSelect: actions.library },
          ])}
          className="group flex w-full items-center gap-4 rounded-2xl border border-divider bg-panel p-4 text-left transition-colors hover:border-border-strong sm:gap-5 sm:px-6">
          <span aria-hidden className="grid h-20 w-14 shrink-0 place-items-center overflow-hidden rounded-sm border border-divider bg-white text-neutral-600 shadow-sm">
            {latest.kind === "cv" ? <TemplateThumbnail templateId={latest.row.template} documentLabel={latest.row.name} className="h-full w-full" /> : <Mail size={22} />}
          </span>
          <span className="min-w-0 flex-1">
            <span className="block truncate text-xs font-medium text-muted-foreground">
              {tw("view_" + latest.kind)} · {latest.row.locale.toUpperCase()}
              {lastDate && Number.isFinite(+lastDate) && <time dateTime={lastDate.toISOString()} className="ml-2">
                {localCalendarDate(lastDate) === today ? lastDate.toLocaleTimeString(locale, { hour: "2-digit", minute: "2-digit" }) : dateLabel(lastDate)}
              </time>}
            </span>
            <span className="mt-1 block truncate text-xl font-semibold tracking-tight">{latest.row.name}</span>
            <span className={caption}>{latest.row.is_adaptation ? latest.profile : stripMarkup(latest.row.role ?? "")}</span>
          </span>
          <span className="flex items-center gap-2 text-sm font-medium text-primary">
            <span className="max-sm:sr-only">{t("resume")}</span><ArrowRight size={16} />
          </span>
        </button>
      )}

      {showGettingStarted && !latest && <GettingStarted steps={steps} />}

      <div className={cn("grid items-start gap-6", hasSideContent && "@min-[820px]/home:grid-cols-[minmax(0,1.15fr)_minmax(0,1fr)] @min-[820px]/home:gap-8")}>
        <section className="min-w-0 border-t border-divider pt-3">
          <div className="flex flex-wrap items-center justify-between gap-1 px-3 py-2">
            <h2 className={cn(titleClass, "flex items-center gap-2")}>
              {t("tasks")}
              {ready && now && events.length > 0 && (
                <span className="rounded-md bg-panel px-1.5 py-0.5 text-xs font-medium text-muted-foreground tabular-nums">{events.length}</span>
              )}
            </h2>
            <Button variant="ghost" size="sm" className="text-primary" onClick={actions.newApplication}><Plus />{ta("new")}</Button>
          </div>
          {store.load === "error" ? (
            <div role="alert" className="space-y-3 p-4 text-sm">{ta("load_failed")} <Button size="sm" variant="outline" onClick={store.reload}>{ta("retry")}</Button></div>
          ) : !ready || !now ? <Skeleton className="m-3 h-24" /> : !events.length ? (
            <div className="mx-3 flex flex-col items-start gap-2 border-t border-divider py-6">
              <CalendarDays size={21} className="mb-1 text-primary" />
              <h3 className="text-sm font-semibold">{t("clear")}</h3>
              <p className="max-w-sm text-sm text-muted-foreground">{t("clear_hint")}</p>
            </div>
          ) : events.slice(0, 5).map(({ item, kind, date }) => {
            const day = date.slice(0, 10);
            const overdue = day < today;
            const when = new Date(day + "T12:00:00");
            return (
              <button type="button" key={item.id + kind} data-home-row className={rowClass} onClick={() => actions.applications("all", item.id)}>
                <time dateTime={day} className={cn("flex w-12 shrink-0 flex-col items-center rounded-lg py-1 text-xs tabular-nums", overdue ? "bg-destructive/10 text-destructive" : day === today ? "bg-selected text-primary" : "bg-panel text-muted-foreground")}>
                  <span className="text-base font-semibold">{when.getDate()}</span>{when.toLocaleDateString(locale, { month: "short" })}
                </time>
                <span className="min-w-0 flex-1">
                  <span className={cn("block text-xs font-medium", overdue ? "text-destructive" : "text-primary")}>
                    {t(kind)}{overdue ? " · " + t("overdue") : day === today ? " · " + t("today") : ""}
                    {kind === "interview" && " · " + date.slice(11, 16)}
                  </span>
                  <span className="block truncate text-sm font-semibold">{item.company}</span>
                  <span className={caption}>{item.title}</span>
                </span>
                <ChevronRight size={14} className="text-muted-foreground" />
              </button>
            );
          })}
          <div className="border-t border-divider px-1 pt-1.5">
            <Button variant="ghost" size="sm" onClick={() => actions.applications("all")}>{t("all")}<ArrowRight /></Button>
          </div>
        </section>

        {hasSideContent && <div className="grid min-w-0 gap-6">
          {stats && (
            <button type="button" onClick={() => actions.applications("all", undefined, "stats")}
              className="grid grid-cols-3 items-start divide-x divide-divider rounded-xl bg-panel py-4 text-left transition-colors hover:bg-surface-hover"
              title={tracking("stats")}>
              {(["active", "interviewed", "offers"] as const).map(key => (
                <span key={key} className="flex min-w-0 flex-col gap-1 px-2 @min-[480px]/home:px-4">
                  <span className="text-xl font-semibold tabular-nums">{stats[key]}</span>
                  <span className="text-xs font-medium text-muted-foreground [overflow-wrap:anywhere]">{tracking(key)}</span>
                </span>
              ))}
            </button>
          )}

          {showRecent && <section className="min-w-0 border-t border-divider pt-3">
            <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-2">
              <h2 className={titleClass}>{t("recent")}</h2>
              <Button variant="ghost" size="sm" onClick={actions.library} className="text-primary"><UsersRound />{tl("title")}<ArrowRight /></Button>
            </div>
            {libraryError ?? (loading ? <Skeleton className="m-3 h-24" /> : !documents.length ? (
              <div className="m-2 flex flex-col items-center rounded-lg bg-panel px-6 py-8 text-center">
                <div className="relative mb-5 mt-2 flex h-16 w-14 items-center justify-center rounded-md border border-divider bg-elevated text-primary shadow-sm before:absolute before:inset-0 before:-z-10 before:-rotate-12 before:rounded-md before:bg-selected isolate">
                  <FileText size={29} />
                </div>
                <h3 className="text-sm font-semibold">{t("start")}</h3>
                <p className="mt-1 max-w-xs text-sm text-muted-foreground">{t("start_hint")}</p>
                <Button variant="outline" size="sm" className="mt-4" onClick={() => actions.view("cv")}>{t("sample")}<ArrowRight /></Button>
              </div>
            ) : documents.slice(1, 4).map((doc) => {
              const { row, kind, at } = doc;
              const date = new Date(at ?? row.updated_at ?? row.created_at ?? "");
              const Icon = kind === "cv" ? FileText : Mail;
              return (
                <button type="button" key={row.id + kind} onClick={() => actions.open(doc)} data-home-row className={rowClass}
                  {...bindMenu([
                    { label: t("open_document"), icon: Icon, onSelect: () => actions.open(doc) },
                    { label: t("show_in_library"), icon: FolderOpen, onSelect: actions.library },
                  ])}>
                  <span className="grid w-8 shrink-0 place-items-center text-muted-foreground"><Icon size={18} /></span>
                  <span className="min-w-0 flex-1">
                    <span className="flex items-center gap-1.5 text-sm font-medium">
                      <span className="truncate">{row.name}</span>
                      {row.favorite && <Star size={12} className="shrink-0 fill-current text-primary" aria-label={tl("favorite_label")} />}
                    </span>
                    <span className={caption}>{[tw("view_" + kind), row.locale.toUpperCase(), row.is_adaptation ? doc.profile : stripMarkup(row.role ?? "")].filter(Boolean).join(" · ")}</span>
                  </span>
                  {Number.isFinite(+date) && <span className="hidden text-xs text-muted-foreground sm:block" title={date.toLocaleString(locale)}>
                    {localCalendarDate(date) === today ? t("today") : dateLabel(date)}
                  </span>}
                  <ChevronRight size={14} className="text-muted-foreground" />
                </button>
              );
            }))}
          </section>}
          {showGettingStarted && latest && <GettingStarted steps={steps} />}
        </div>}
      </div>
      {menuElement}
    </div>
  );
}
