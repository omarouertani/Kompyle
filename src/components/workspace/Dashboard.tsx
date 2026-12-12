"use client";

import { useEffect, useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import { ArrowRight, Briefcase, CalendarDays, ChevronRight, FilePenLine, FileText, FileUp, Mail, Plus, Search, Star, UsersRound, Video } from "@/components/icons";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { cn } from "@/lib/utils";
import { localCalendarDate } from "@/lib/calendar-date";
import { agenda, matchesFilter, type ApplicationFilter, type WorkspaceDocument } from "@/lib/workspace";
import type { ApplicationView } from "@/components/applications/ApplicationsView";
import type { useApplications } from "@/hooks/use-applications";
import type { DocumentView } from "@/components/Header";
import { useShortcutPlatform } from "@/lib/shortcuts";
import { shortcutKeys } from "@/lib/shortcut-bindings";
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

const metrics = [
  ["all", Briefcase], ["preparing", FilePenLine], ["follow_ups", Mail], ["interviews", Video],
] as const;

const surface = "rounded-xl border border-divider bg-elevated";
const rowClass = "group flex w-full min-w-0 items-center gap-3 rounded-lg px-3 py-3 text-left hover:bg-muted focus-visible:outline-2 focus-visible:outline-ring";
const titleClass = "text-base font-semibold tracking-tight";
const caption = "block truncate text-xs text-muted-foreground";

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
  const ta = useTranslations("Applications");
  const tw = useTranslations("Workspace");
  const tl = useTranslations("ProfileLibrary");
  const locale = useLocale();
  const platform = useShortcutPlatform();
  const now = useToday();
  const today = now ? localCalendarDate(now) : "";
  const events = agenda(store.items, today);
  const dateLabel = (value: Date) => value.toLocaleDateString(locale, { day: "numeric", month: "short" });
  const ready = store.load === "ready";

  return (
    <div className="mx-auto flex w-full max-w-[1120px] flex-col gap-5 px-4 py-6 sm:px-7 lg:gap-6 lg:py-9">
      <header className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight sm:text-3xl">{t("title")}</h1>
          <p className="mt-1 min-h-5 text-sm text-muted-foreground first-letter:uppercase">
            {now?.toLocaleDateString(locale, { weekday: "long", day: "numeric", month: "long", year: "numeric" })}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button variant="outline" onClick={actions.importCV}><FileUp />{tl("import")}</Button>
          <Button onClick={actions.create}><Plus />{t("new_cv")}</Button>
        </div>
      </header>

      <section aria-label={ta("title_view")} className={cn(surface, "grid grid-cols-2 gap-px overflow-hidden bg-divider md:grid-cols-4")}>
        {metrics.map(([filter, Icon]) => (
          <button key={filter} type="button" onClick={() => actions.applications(filter)}
            className="group flex items-center gap-2 bg-elevated px-2 sm:gap-3 py-4 text-left hover:bg-panel focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring sm:px-5">
            <span className="grid size-9 shrink-0 place-items-center rounded-full bg-selected text-primary"><Icon size={17} /></span>
            <span className="flex flex-col">
              <span className="text-xl font-semibold tabular-nums">{ready ? store.items.filter((item) => matchesFilter(item, filter)).length : "—"}</span>
              <span className="text-xs text-muted-foreground">{filter === "all" ? ta("title_view") : ta("filter_" + filter)}</span>
            </span>
            <ChevronRight size={14} className="ml-auto hidden text-muted-foreground opacity-0 group-hover:opacity-100 lg:block" />
          </button>
        ))}
      </section>

      <div className="grid items-start gap-5 md:grid-cols-[minmax(0,1.3fr)_minmax(0,1fr)]">
        <section className={cn(surface, "min-w-0 p-2")}>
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
          ) : documents.slice(0, 5).map((doc) => {
            const { row, kind, at } = doc;
            const date = new Date(at ?? row.updated_at ?? row.created_at ?? "");
            const Icon = kind === "cv" ? FileText : Mail;
            return (
              <button type="button" key={row.id + kind} onClick={() => actions.open(doc)} className={rowClass}>
                <span className={cn("grid h-11 w-9 shrink-0 place-items-center rounded-md border border-divider", kind === "cv" ? "bg-selected text-primary" : "bg-panel text-success")}><Icon size={18} /></span>
                <span className="min-w-0 flex-1">
                  <span className="flex items-center gap-1.5 text-sm font-semibold">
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
        </section>

        <section className={cn(surface, "min-w-0 p-2")}>
          <div className="flex flex-wrap items-center justify-between gap-1 px-3 py-2">
            <h2 className={titleClass}>{t("agenda")}</h2>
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
              <button type="button" key={item.id + kind} className={rowClass} onClick={() => actions.applications("all", item.id)}>
                <span className={cn("flex w-12 shrink-0 flex-col items-center rounded-lg py-1 text-xs", overdue ? "bg-destructive/10 text-destructive" : "bg-panel")}>
                  <span className="text-base font-semibold">{when.getDate()}</span>{when.toLocaleDateString(locale, { month: "short" })}
                </span>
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
      </div>
      <button type="button" className="flex min-h-11 items-center gap-3 rounded-xl border border-divider bg-panel px-4 text-left text-sm text-muted-foreground hover:bg-elevated hover:text-foreground" onClick={actions.commands}>
        <Search size={16} />{t("search")}<kbd className="ml-auto whitespace-nowrap rounded border border-divider bg-elevated px-2 py-0.5 font-sans text-xs">{shortcutKeys("commands", platform).join("+")}</kbd>
      </button>
    </div>
  );
}
