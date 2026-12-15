"use client";

import { SidebarPanel, useSidebarHost } from "@/components/workspace/Sidebar";

import { useEffect, useRef, useState } from "react";
import { useFormatter, useTranslations } from "next-intl";
import { v4 as uuidv4 } from "uuid";
import { ApplicationBoard } from "./ApplicationBoard";
import { ApplicationCalendar } from "./ApplicationCalendar";
import { ApplicationStats } from "./ApplicationStats";
import { toast } from "sonner";
import { ChevronLeft, ChevronRight, ChartNoAxesColumn, Columns3, List, CalendarDays, Download, FileText, Mail, Plus, ScanText } from "@/components/icons";
import { Button, buttonVariants } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { PaneDivider, usePaneSize } from "@/components/ui/pane-divider";
import { moveListFocus } from "@/components/ui/roving-list";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { Spinner } from "@/components/ui/motion";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { AlertDialog, AlertDialogContent, AlertDialogDescription, AlertDialogHeader, AlertDialogTitle } from "@/components/ui/alert-dialog";
import { cn } from "@/lib/utils";
import { FILTERS, matchesFilter, matchesQuery, type ApplicationFilter } from "@/lib/workspace";
import { localCalendarDate } from "@/lib/calendar-date";
import { fetchJson, toApiError } from "@/lib/api-error";
import { useErrorText } from "@/hooks/use-error-text";
import { APPLICATIONS_API, type useApplications } from "@/hooks/use-applications";
import {
  isClosedApplication, newApplication,
  type ApplicationStage, type Application, type ApplicationAudit, type ApplicationForm as ApplicationFields, type RecentApplicationExport, type Submission,
} from "@/lib/applications";
import { ApplicationForm } from "./ApplicationForm";
import { SubmissionForm } from "./SubmissionForm";

const views = [["board", Columns3], ["list", List], ["calendar", CalendarDays], ["stats", ChartNoAxesColumn]] as const;
export type ApplicationView = typeof views[number][0];

export interface NewApplicationDraft {
  fields: ApplicationFields;
  audit: ApplicationAudit | null;
  id: string;
}

type DocumentTarget = "cv" | "letter" | "ats" | "interview";

interface Props {
  onViewChange: (view: ApplicationView) => void;
  initialView?: ApplicationView;
  initialFilter?: ApplicationFilter;
  active: boolean;
  store: ReturnType<typeof useApplications>;
  selectedId: string | null;
  onSelect: (id: string | null) => void;
  draft: NewApplicationDraft | null;
  onDraft: (draft: NewApplicationDraft | null) => void;
  onCreated: (item: Application) => void;
  currentDocumentId: string | null;
  currentDocumentName: string;
  documentRevisions: Readonly<Record<string, string>>;
  onOpenDocument: (item: Application, target: DocumentTarget, run?: boolean) => void;
  recentExports: RecentApplicationExport[];
}

export function ApplicationsView({
  active, onViewChange, initialView, initialFilter = "all", store, selectedId, onSelect, draft, onDraft, onCreated, currentDocumentId, currentDocumentName,
  documentRevisions, onOpenDocument, recentExports,
}: Props) {
  const t = useTranslations("Applications");
  const tw = useTranslations("Workspace");
  const tr = useTranslations("Tracking");
  const [view, setView] = useState<ApplicationView>(initialView ?? (initialFilter === "all" ? "board" : "list"));
  const list = useRef<HTMLUListElement>(null);
  const dialog = useRef<HTMLDivElement>(null);
  const [schedule, setSchedule] = useState<{ item: Application; fields: ApplicationFields } | null>(null);
  const details = useRef<HTMLDivElement>(null);
  const sidebar = useSidebarHost("applications");
  const listPane = usePaneSize("kompyle_applications_list_width", 332, 253, 460);
  const describe = useErrorText();
  const format = useFormatter();
  const { load } = store;
  const [filter, setFilter] = useState<ApplicationFilter>(initialFilter);
  const [query, setQuery] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const selected = store.items.find((item) => item.id === selectedId);
  useEffect(() => { if (active) onViewChange(view); }, [active, view, onViewChange]);
  const [today, setToday] = useState(() => localCalendarDate());
  useEffect(() => {
    if (!active) return;
    const tick = () => setToday(localCalendarDate());
    const timer = window.setInterval(tick, 30000);
    const first = window.setTimeout(tick, 0);
    return () => { clearInterval(timer); clearTimeout(first); };
  }, [active]);
  const start = (stage: ApplicationStage = "preparing", followUp = "") => {
    setError("");
    onDraft({ fields: { ...newApplication("", currentDocumentId), stage, followUp }, audit: null, id: uuidv4() });
  };
  const showDetails = (id: string) => {
    onSelect(id);
    requestAnimationFrame(() => details.current?.focus());
  };
  const move = async (item: Application, stage: ApplicationStage) => {
    if (busy || item.stage === stage) return;
    setBusy(true);
    setError("");
    try {
      await store.update(item, { ...item, stage });
      requestAnimationFrame(() => document.getElementById("application-card-" + item.id)
        ?.scrollIntoView({ block: "nearest", inline: "nearest" }));
      toast.success(tr("moved", { company: item.company, stage: t(`stage_${stage}`) }));
    } catch (e) {
      if (toApiError(e).code === "conflict") await store.refresh().catch(() => {});
      setError(describe(toApiError(e)).message);
    } finally {
      setBusy(false);
    }
  };
  const visible = store.items.filter((item) => (view !== "list" || matchesFilter(item, filter)) &&
    matchesQuery(`${item.title} ${item.company}`, query)).sort((a, b) => {
    const next = (item: Application) => isClosedApplication(item.stage) ? "" :
      [item.followUp, item.interview.slice(0, 10)].filter(Boolean).sort()[0] ?? "";
    return (next(a) || "9999").localeCompare(next(b) || "9999") || b.createdAt.localeCompare(a.createdAt);
  });

  const create = async (fields: ApplicationFields) => {
    if (!draft) return;
    setBusy(true);
    setError("");
    try {
      const audit = fields.posting === draft.fields.posting ? draft.audit : null;
      const item = await store.create(draft.id, fields, audit);
      onDraft(null);
      setFilter("all");
      setQuery("");
      onCreated(item);
    } catch (e) {
      setError(describe(toApiError(e)).message);
    } finally {
      setBusy(false);
    }
  };

  const saveSchedule = async (fields: ApplicationFields) => {
    if (!schedule) return;
    setBusy(true);
    setError("");
    try {
      await store.update(schedule.item, fields);
      setSchedule(null);
      toast.success(tr("scheduled"));
    } catch (e) {
      if (toApiError(e).code === "conflict") await store.refresh().catch(() => {});
      setError(describe(toApiError(e)).message);
    } finally { setBusy(false); }
  };

  const focusableRow = visible.find((row) => row.id === selectedId)?.id ?? visible[0]?.id;
  const returnToList = () => {
    onSelect(null);
    if (view !== "list") {
      requestAnimationFrame(() => document.getElementById("application-card-" + selectedId)?.querySelector("button")?.focus());
      return;
    }
    requestAnimationFrame(() => {
      const rows = list.current?.querySelectorAll<HTMLButtonElement>("[data-list-row]");
      ([...(rows ?? [])].find((row) => row.dataset.listRow === selectedId) ?? rows?.[0])?.focus();
    });
  };

  const detail = selected && (
            <ApplicationDetail key={selected.id} item={selected} store={store} currentDocumentId={currentDocumentId}
              currentDocumentName={currentDocumentName} documentRevision={selected.documentId ? documentRevisions[selected.documentId] : undefined}
              recentExports={recentExports.filter((entry) => entry.applicationId === selected.id)}
              onBack={returnToList} onOpenDocument={onOpenDocument} />
  );
  return (
    <div className="@container flex min-h-0 flex-1 justify-center overflow-y-auto bg-panel">
      <div className="relative flex min-h-0 w-full flex-col overflow-hidden bg-elevated">
        <header className="flex min-h-12 flex-wrap items-center justify-between gap-2 border-b border-divider bg-panel px-4 py-2">
          <h1 className="flex items-center gap-2 text-lg font-semibold tracking-tight">{t("title_view")}</h1>
          <div data-application-views role="group" aria-label={tr("views")} className="order-last flex w-full gap-1 @4xl:order-none @4xl:w-auto">
            {views.map(([id, Icon]) => <Button key={id} size="sm" variant="ghost" title={tr(id)} aria-label={tr(id)}
              aria-pressed={view === id} disabled={busy} className={cn("flex-1 text-muted-foreground @4xl:flex-none", view === id && "bg-muted text-foreground")}
              onClick={() => { setView(id); onSelect(null); setError(""); }}>
              <Icon size={14} /><span className="@max-lg:sr-only">{tr(id)}</span>
            </Button>)}
          </div>
          <Button size="sm" disabled={busy} onClick={() => start()}>
            <Plus size={14} />{t("new")}
          </Button>
        </header>
        {error && !draft && !schedule && <Alert variant="destructive" className="m-3 w-auto"><AlertDescription>{error}</AlertDescription></Alert>}
        {view !== "stats" && (
          <div className="flex flex-wrap items-center gap-2 border-b border-divider bg-panel px-4 py-2">
            <Input type="search" className="w-full @2xl:max-w-80" aria-label={t("search")} placeholder={t("search")} value={query}
              onChange={event => setQuery(event.target.value)} />
            {view === "list" && <div role="group" aria-label={t("filters")} className="flex flex-wrap gap-1">
              {FILTERS.map(option => <Button key={option} size="sm" variant={filter === option ? "secondary" : "ghost"}
                aria-pressed={filter === option} onClick={() => setFilter(option)}>{t(`filter_${option}`)}</Button>)}
            </div>}
            {view === "board" && <div className="ml-auto flex items-center gap-1">
              {[-1, 1].map(step => <Button key={step} variant="outline" size="icon" className="size-7"
                aria-label={tr(step < 0 ? "left" : "right")} aria-controls="tracking-board"
                onClick={() => {
                  const board = document.getElementById("tracking-board");
                  board?.scrollBy({ left: step * ((board.firstElementChild?.clientWidth ?? 230) + 14),
                    behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "instant" : "smooth" });
                }}>{step < 0 ? <ChevronLeft /> : <ChevronRight />}</Button>)}
            </div>}
          </div>
        )}
        {view !== "list" && load !== "ready" && <div className="flex items-center gap-2 p-4 text-sm" role="status">
          {load === "loading" ? <><Spinner size={14} />{t("loading")}</> : <>{t("load_failed")}<Button variant="outline" onClick={store.reload}>{t("retry")}</Button></>}
        </div>}
        {load === "ready" && view === "board" && !visible.length && <p role="status" className="border-b border-divider px-4 py-3 text-sm text-muted-foreground">{t(store.items.length ? "no_results" : "empty")}</p>}
        <div className="relative flex min-h-0 flex-1">
        {load === "ready" && view === "board" && <ApplicationBoard items={visible} open={showDetails} busy={busy} create={start} today={today} move={move} />}
        {load === "ready" && view === "calendar" && <div className="@container flex min-h-0 min-w-0 flex-1">
          <ApplicationCalendar today={today} items={visible} open={showDetails} create={day => start("preparing", day)}
            schedule={(item, day, kind) => {
              setError("");
              const value = kind === "followUp" ? day : day + "T" + (item.interview.slice(11, 16) || "09:00");
              setSchedule({ item, fields: { ...item, [kind]: value } });
            }} />
        </div>}
        {load === "ready" && view === "stats" && <ApplicationStats open={showDetails} items={store.items} today={today} />}
        {view === "list" && <div data-docked={!!sidebar || undefined} className="workspace-list-split grid min-h-0 min-w-0 flex-1" style={{ "--list-width": `${listPane.size}px` } as React.CSSProperties}>
          <SidebarPanel host={sidebar} width={listPane.size} title={tr("list")}>
          <section id="applications-list" aria-label={t("title_view")} className={cn(
            "min-h-0 min-w-0 overflow-y-auto bg-chrome",
            !sidebar && selected && "@max-3xl:hidden",
          )}>
            {load === "loading" && <div role="status" className="flex items-center gap-2 p-4 text-sm"><Spinner size={14} />{t("loading")}</div>}
            {load === "error" && <div className="flex flex-col items-start gap-2 p-4 text-sm" role="alert">
              <p>{t("load_failed")}</p><Button variant="outline" size="sm" onClick={store.reload}>{t("retry")}</Button>
            </div>}
            {load === "ready" && !visible.length && <p className="p-4 text-sm text-muted-foreground">
              {t(store.items.length ? "no_results" : "empty")}
            </p>}
            <ul ref={list} onKeyDown={moveListFocus} className="divide-y divide-divider">
              {visible.map((item) => (
                <li key={item.id}>
                  <button type="button" data-list-row={item.id} aria-current={item.id === selectedId || undefined}
                    tabIndex={item.id === focusableRow ? 0 : -1}
                    onClick={(event) => {
                      const narrow = !sidebar && (event.currentTarget.closest(".workspace-list-split")?.clientWidth ?? 0) < 768;
                      onSelect(item.id);
                      if (narrow) requestAnimationFrame(() => details.current?.focus());
                    }}
                    className={cn("flex w-full flex-col gap-1 px-4 py-3 text-left hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring", item.id === selectedId && "bg-selected")}>
                    <span className="break-words text-sm font-semibold">{item.title}</span>
                    <span className="break-words text-xs text-muted-foreground">{item.company}</span>
                    <span className="mt-1 flex flex-wrap items-center gap-2">
                      <Badge variant="secondary">{t(`stage_${item.stage}`)}</Badge>
                      {item.followUp && !isClosedApplication(item.stage) && (
                        <span className={cn("text-xs text-muted-foreground", item.followUp <= today && "font-semibold text-foreground")}>
                          {item.followUp <= today ? t("follow_up_due") : format.dateTime(new Date(`${item.followUp}T12:00:00`), { dateStyle: "medium" })}
                        </span>
                      )}
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          </section>
          </SidebarPanel>
          <PaneDivider pane={listPane} label={tw("resize_list")} controls="applications-list" fraction={0.5} className="hidden @3xl:flex lg:flex" />
          {selected ? (
            <div key={selected.id} ref={details} tabIndex={-1} className="min-h-0 min-w-0 overflow-y-auto outline-none" onKeyDown={(event) => {
              if (event.key === "Escape" && !event.defaultPrevented && !document.querySelector('[role="alertdialog"]') &&
                (event.currentTarget.parentElement?.clientWidth ?? 768) < 768) {
                event.preventDefault();
                returnToList();
              }
            }}>
            {detail}
            </div>
          ) : <p className="hidden p-6 text-sm text-muted-foreground @3xl:block lg:block">{t("select_application")}</p>}
        </div>}
        {selected && view !== "list" && (
          <div key={selected.id} ref={details} tabIndex={-1} className="absolute inset-y-0 right-0 z-20 w-full overflow-y-auto border-l border-divider bg-elevated outline-none @3xl:relative @3xl:w-[min(48%,620px)] @3xl:shrink-0"
            onKeyDown={event => {
              if (event.key === "Escape" && !event.defaultPrevented && !document.querySelector('[role="alertdialog"]')) returnToList();
            }}>
            {detail}
          </div>
        )}
        </div>
      </div>
      <AlertDialog open={!!(draft || schedule) && active} onOpenChange={open => {
        if (!open && !busy) { onDraft(null); setSchedule(null); setError(""); }
      }}>
        <AlertDialogContent ref={dialog} className="max-w-xl" onEscapeKeyDown={event => {
          if (busy || dialog.current?.querySelector('[data-slot="date-picker-popup"][data-open], [data-slot="select-content"][data-open]')) event.preventDefault();
        }}>
          <div className="flex max-h-[calc(90dvh-2.5rem)] min-w-0 flex-col gap-4 overflow-y-auto p-1">
            <AlertDialogHeader>
              <AlertDialogTitle>{t(draft ? "save_application" : "edit_tracking")}</AlertDialogTitle>
              <AlertDialogDescription>{draft ? t("create_help") : schedule && schedule.item.company + " · " + schedule.item.title}</AlertDialogDescription>
            </AlertDialogHeader>
            {draft ? <ApplicationForm key={draft.id} initial={draft.fields} busy={busy} mode="create" pickerContainer={dialog}
              onSubmit={create} onCancel={() => { setError(""); onDraft(null); }} />
              : schedule && <ApplicationForm key={schedule.item.id} initial={schedule.fields} mode="tracking" busy={busy} pickerContainer={dialog}
                onSubmit={saveSchedule} onCancel={() => { setError(""); setSchedule(null); }} />}
            {error && <Alert variant="destructive"><AlertDescription>{error}</AlertDescription></Alert>}
          </div>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}

function ApplicationDetail({ item, store, currentDocumentId, currentDocumentName, documentRevision, recentExports, onBack, onOpenDocument }: {
  item: Application;
  store: Props["store"];
  currentDocumentId: string | null;
  currentDocumentName: string;
  documentRevision?: string;
  recentExports: RecentApplicationExport[];
  onBack: () => void;
  onOpenDocument: Props["onOpenDocument"];
}) {
  const home = useTranslations("Home");
  const [section, setSection] = useState("overview");
  const t = useTranslations("Applications");
  const format = useFormatter();
  const describe = useErrorText();
  const [mode, setMode] = useState<"edit" | "tracking" | "send" | "delete" | null>(null);
  const dialogRef = useRef<HTMLDivElement>(null);
  const [editRevision, setEditRevision] = useState(item.revision);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [submissions, setSubmissions] = useState<Submission[] | null>(null);
  const [filesError, setFilesError] = useState(false);
  const [refreshFiles, setRefreshFiles] = useState(0);
  const submissionsUrl = `${APPLICATIONS_API}/${item.id}/submissions`;
  useEffect(() => {
    const controller = new AbortController();
    void fetchJson<Submission[]>(submissionsUrl, { method: "GET", signal: controller.signal }).then((result) => {
      if (!controller.signal.aborted) {
        setSubmissions(result);
        setFilesError(false);
      }
    }, () => {
      if (!controller.signal.aborted) setFilesError(true);
    });
    return () => controller.abort();
  }, [submissionsUrl, refreshFiles]);

  const act = async (action: () => Promise<unknown>) => {
    setBusy(true);
    setError("");
    try {
      await action();
      setMode(null);
    } catch (e) {
      const failure = toApiError(e);
      if (failure.code === "conflict") {
        await store.refresh().catch(() => {});
        setError(t("edit_conflict"));
      } else {
        setError(describe(failure).message);
      }
    } finally {
      setBusy(false);
    }
  };

  const dateOnly = (date: string) => format.dateTime(new Date(`${date}T12:00:00`), { dateStyle: "medium" });
  const dateTime = (date: string) => format.dateTime(new Date(date), { dateStyle: "medium", timeStyle: "short" });
  const summary = item.audit;
  const editApplication = (formMode: "edit" | "tracking") => {
    setError("");
    setEditRevision(item.revision);
    setMode(formMode);
  };
  const followUpDue = !!item.followUp && item.followUp <= localCalendarDate() && !isClosedApplication(item.stage);

  return (
    <section className="flex min-w-0 flex-col gap-4 p-4" aria-label={item.title}>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex min-w-0 flex-col items-start gap-1">
          <Button size="sm" variant="ghost" className="-ml-2" onClick={onBack}>{home("closeDetails")}</Button>
          <h2 className="break-words text-xl font-semibold">{item.title}</h2>
          <p className="break-words text-sm text-muted-foreground">{item.company}</p>
          <Badge variant="secondary" className="mt-1">{t(`stage_${item.stage}`)}</Badge>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button size="sm" variant="outline" onClick={() => editApplication("edit")} disabled={busy}>{t("edit")}</Button>
          <Button size="sm" onClick={() => { setError(""); setMode("send"); }} disabled={busy}>
            <Mail size={14} />{t(item.stage === "preparing" ? "mark_sent" : "add_send")}
          </Button>
        </div>
      </div>
      {error && !mode && <Alert variant="destructive"><AlertDescription>{error}</AlertDescription></Alert>}
      <div role="group" aria-label={item.company} className="flex gap-0.5 overflow-x-auto border-b border-divider pb-2 scrollbar-thin">
        {([["overview",home("overview")],["documents",home("documents")],["posting",t("posting")],["interview",t("interview")],["history",t("history")]] as const).map(([id,label]) =>
          <Button key={id} size="xs" variant={section === id ? "secondary" : "ghost"} aria-pressed={section === id} onClick={() => setSection(id)}>{label}</Button>)}
      </div>
      {(section === "overview" || section === "interview") &&
      <section aria-label={t("tracking")} className="flex flex-col gap-3">
        {section === "interview" && <Button className="self-start" size="sm" onClick={() => onOpenDocument(item, "interview")}>{home("prepare")}</Button>}
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="flex items-center gap-2 text-sm font-semibold"><CalendarDays size={16} />{t("tracking")}</h3>
          <Button size="sm" variant="outline" onClick={() => editApplication("tracking")} disabled={busy}>{t("edit_tracking")}</Button>
        </div>
        <dl className="grid gap-x-4 gap-y-2 sm:grid-cols-2">
          <div className="flex flex-col gap-0.5">
            <dt className="text-xs font-medium">{t("followUp")}</dt>
            <dd className={cn("text-sm text-muted-foreground", followUpDue && "font-semibold text-foreground")}>
              {item.followUp ? dateOnly(item.followUp) : t("no_follow_up")}
              {followUpDue && <Badge variant="secondary" className="ml-2">{t("follow_up_due")}</Badge>}
            </dd>
          </div>
          <div className="flex flex-col gap-0.5">
            <dt className="text-xs font-medium">{t("interview")}</dt>
            <dd className="text-sm text-muted-foreground">{item.interview ? dateTime(item.interview) : t("no_interview")}</dd>
          </div>
        </dl>
        {item.contact && <p className="break-words text-sm"><strong>{t("contact")}</strong> · {item.contact}</p>}
        {item.notes && <p className="whitespace-pre-wrap break-words text-sm"><strong>{t("notes")}</strong> · {item.notes}</p>}
      </section>}
      {(section === "overview" || section === "documents") && <>
      <div className="flex flex-col gap-2 border-t border-divider pt-4">
        <h3 className="text-sm font-semibold">{t("working_documents")}</h3>
        <div className="flex flex-wrap gap-2">
          <Button size="sm" variant="outline" onClick={() => onOpenDocument(item, "cv")}><FileText size={14} />{t("open_cv")}</Button>
          <Button size="sm" variant="outline" onClick={() => onOpenDocument(item, "letter")}><Mail size={14} />{t("open_letter")}</Button>
          <Button size="sm" variant="outline" onClick={() => onOpenDocument(item, "ats", true)}><ScanText size={14} />{t("run_audit")}</Button>
        </div>
        {currentDocumentId && currentDocumentId !== item.documentId && (
          <Button size="sm" variant="ghost" className="self-start" disabled={busy}
            onClick={() => void act(() => store.update(item, { ...item, documentId: currentDocumentId }))}>
            {t("link_document", { name: currentDocumentName })}
          </Button>
        )}
        {summary && (
          <details className="rounded-md border border-divider p-3 text-sm">
            <summary className="cursor-pointer font-medium">{summary.score === null ? t("audit") : t("audit_score", { score: Math.round(summary.score) })} · {dateTime(summary.checkedAt)}</summary>
            {documentRevision && documentRevision !== summary.cvRevision && <p className="mt-2 text-muted-foreground">{t("stale_audit")}</p>}
            <ul className="mt-2 max-h-80 divide-y divide-divider overflow-y-auto">
              {summary.requirements.map((r, i) => (
                <li key={i} className="flex flex-col gap-1.5 py-2">
                  <div className="flex flex-wrap items-baseline justify-between gap-1">
                    <span className="font-medium">{r.label}</span><Badge variant="outline">{t(`requirement_${r.status}`)}</Badge>
                  </div>
                  {r.postingLine && <p className="text-xs text-muted-foreground"><strong>{t("posting")}</strong> · {r.postingLine}</p>}
                  {r.evidence?.map((excerpt, j) => <p key={j} className="text-xs text-muted-foreground"><strong>{t("cv")}</strong> · {excerpt}</p>)}
                </li>
              ))}
            </ul>
          </details>
        )}
      </div>
      <div className="flex flex-col gap-2 border-t border-divider pt-4">
        <h3 className="text-sm font-semibold">{t("sent_documents")}</h3>
        {filesError ? <div role="alert" className="flex items-center gap-2 text-sm">{t("load_failed")}
          <Button size="sm" variant="outline" onClick={() => setRefreshFiles((n) => n + 1)}>{t("retry")}</Button>
        </div> : submissions === null ? <p role="status" className="text-sm text-muted-foreground">{t("loading")}</p> :
          !submissions.length && <p className="text-sm text-muted-foreground">{t("no_sent_documents")}</p>}
        {submissions?.map((entry) => <div key={entry.id} className="flex flex-col items-start gap-1 rounded-md border border-divider p-3">
          <p className="text-xs font-medium text-muted-foreground">{dateOnly(entry.sentOn)}</p>
          {entry.files.map((file, i) => (
            <a key={i} className={cn(buttonVariants({ size: "sm", variant: "ghost" }), "max-w-full justify-start")} download
              href={`${submissionsUrl}/${entry.id}/${i}`}><Download size={14} /><span className="truncate">{file.name}</span></a>
          ))}
        </div>)}
      </div>
      </>}
      {section === "posting" && <div className="flex flex-col items-start gap-2">
        <h3 className="text-sm font-semibold">{t("posting")}</h3>
        {item.url && <a className="text-sm text-primary underline underline-offset-4" href={item.url} target="_blank" rel="noreferrer">{t("source")}</a>}
        <details open className="w-full text-sm">
          <summary className="cursor-pointer font-medium">{t("read_posting")}</summary>
          <p className="mt-2 max-h-96 overflow-auto whitespace-pre-wrap break-words">{item.posting}</p>
        </details>
      </div>}
      {section === "history" && <details open className="text-sm">
        <summary className="cursor-pointer font-semibold">{t("history")}</summary>
        <ol className="mt-2 flex flex-col gap-1 text-muted-foreground">
          {[
            ...item.history.map((event) => ({ at: event.at, label: t(`stage_${event.stage}`) })),
            ...(submissions ?? []).map((entry) => ({ at: entry.sentOn, label: t("send_event", { count: entry.files.length }) })),
          ].sort((a, b) => b.at.localeCompare(a.at)).map((event, i) =>
            <li key={i}>{event.at.length === 10 ? dateOnly(event.at) : dateTime(event.at)} · {event.label}</li>)}
        </ol>
      </details>}
      <Button variant="ghost" size="sm" className="self-end text-destructive" disabled={busy}
        onClick={() => { setError(""); setMode("delete"); }}>{t("delete")}</Button>
      <AlertDialog open={mode === "edit" || mode === "tracking" || mode === "send"} onOpenChange={(open) => { if (!open && !busy) setMode(null); }}>
        <AlertDialogContent ref={dialogRef} className="max-w-xl" onEscapeKeyDown={(event) => {
          if (busy || dialogRef.current?.querySelector('[data-slot="date-picker-popup"][data-open], [data-slot="select-content"][data-open]')) {
            event.preventDefault();
          }
        }}>
          <div className="flex max-h-[calc(90dvh-2.5rem)] min-w-0 flex-col gap-4 overflow-y-auto p-1">
            <AlertDialogHeader>
              <AlertDialogTitle>{t(mode === "tracking" ? "edit_tracking" : mode === "edit" ? "edit" : "confirm_send")}</AlertDialogTitle>
              <AlertDialogDescription>{t(mode === "tracking" ? "tracking_help" : mode === "edit" ? "edit_help" : "send_help")}</AlertDialogDescription>
            </AlertDialogHeader>
            {(mode === "edit" || mode === "tracking") && <ApplicationForm key={mode} initial={item} mode={mode} busy={busy}
              pickerContainer={dialogRef} onSubmit={(form) => void act(() => store.update({ ...item, revision: editRevision }, form))}
              onCancel={() => setMode(null)} />}
            {mode === "send" && <SubmissionForm exports={recentExports} busy={busy} pickerContainer={dialogRef}
              onCancel={() => setMode(null)} onSave={(body) => void act(async () => {
                await fetchJson<{ id: string }>(submissionsUrl, { method: "POST", body });
                setRefreshFiles((n) => n + 1);
                await store.refresh();
              })} />}
            {error && <Alert variant="destructive"><AlertDescription>{error}</AlertDescription></Alert>}
          </div>
        </AlertDialogContent>
      </AlertDialog>
      <ConfirmDialog open={mode === "delete"} onOpenChange={(open) => { if (!open) setMode(null); }} destructive
        cancelLabel={t("cancel")} confirmLabel={t("delete")} title={t("delete")} description={t("delete_help")}
        onConfirm={() => void act(async () => { await store.remove(item.id); onBack(); })} />
    </section>
  );
}
