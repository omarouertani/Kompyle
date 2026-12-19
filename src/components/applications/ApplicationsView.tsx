"use client";

import { EmptyState } from "@/components/ui/empty-state";
import { SidebarPanel, useSidebarHost } from "@/components/workspace/Sidebar";

import { useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent as ReactKeyboardEvent } from "react";
import { useFormatter, useTranslations } from "next-intl";
import { v4 as uuidv4 } from "uuid";
import { ApplicationBoard, stageColor, stageFromKey } from "./ApplicationBoard";
import { ApplicationCalendar } from "./ApplicationCalendar";
import { ApplicationStats } from "./ApplicationStats";
import { toast } from "sonner";
import { ArrowRight, Check, ChevronDown, MoreHorizontal, ChevronLeft, ChevronRight, ChartNoAxesColumn, Columns3, List, CalendarDays, Download, ExternalLink, Eye, FileText, Mail, Plus, ScanText, Search, Trash2, X } from "@/components/icons";
import { Checkbox } from "@/components/ui/checkbox";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { useContextMenu, type ContextAction } from "@/components/ui/context-menu";
import { Button, buttonVariants } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { PaneDivider, usePaneSize } from "@/components/ui/pane-divider";
import { moveListFocus } from "@/components/ui/roving-list";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { Spinner } from "@/components/ui/motion";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { AlertDialog } from "@/components/ui/alert-dialog";
import { cn } from "@/lib/utils";
import { FILTERS, matchesFilter, matchesQuery, type ApplicationFilter } from "@/lib/workspace";
import { localCalendarDate } from "@/lib/calendar-date";
import { fetchJson, toApiError } from "@/lib/api-error";
import { useErrorText } from "@/hooks/use-error-text";
import { APPLICATIONS_API, type useApplications } from "@/hooks/use-applications";
import {
  APPLICATION_STAGES, isClosedApplication, newApplication,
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
  onOpenATS: () => void;
  view: ApplicationView;
  setView: (view: ApplicationView) => void;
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
  active, onOpenATS, view, setView, initialFilter = "all", store, selectedId, onSelect, draft, onDraft, onCreated, currentDocumentId, currentDocumentName,
  documentRevisions, onOpenDocument, recentExports,
}: Props) {
  const t = useTranslations("Applications");
  const tw = useTranslations("Workspace");
  const tr = useTranslations("Tracking");
  const list = useRef<HTMLUListElement>(null);
  const [schedule, setSchedule] = useState<{ item: Application; fields: ApplicationFields } | null>(null);
  const details = useRef<HTMLDivElement>(null);
  const sidebar = useSidebarHost("applications");
  const { load } = store;
  const listPanel = useRef<HTMLElement>(null);
  const boardPanel = useRef<HTMLDivElement>(null);
  const offsets = useRef({ list: 0, board: 0 });
  useLayoutEffect(() => {
    if (!active || load !== "ready") return;
    const panel = view === "list" ? listPanel.current : view === "board" ? boardPanel.current : null;
    if (!panel) return;
    const remember = () => {
      if (view === "list") offsets.current.list = panel.scrollTop;
      else offsets.current.board = panel.scrollLeft;
    };
    if (view === "list") panel.scrollTop = offsets.current.list;
    else panel.scrollLeft = offsets.current.board;
    panel.addEventListener("scroll", remember);
    return () => panel.removeEventListener("scroll", remember);
  }, [active, view, sidebar, load]);
  const listPane = usePaneSize("kompyle_applications_list_width", 332, 253, 460);
  const describe = useErrorText();
  const format = useFormatter();
  const [filter, setFilter] = useState<ApplicationFilter>(initialFilter);
  const [query, setQuery] = useState("");
  const [order, setOrder] = useState<"due" | "recent" | "company">("due");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  // Deleted applications stay hidden while their "Undo" toast is shown, then go to the server.
  const [hidden, setHidden] = useState<ReadonlySet<string>>(() => new Set());
  const pendingDeletes = useRef(new Map<string, string[]>());
  const items = hidden.size ? store.items.filter((item) => !hidden.has(item.id)) : store.items;
  const selected = items.find((item) => item.id === selectedId);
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
  // Right click / Menu key on a card or a list row: the same actions as the detail panel.
  const { bind: bindMenu, element: menuElement } = useContextMenu();
  const [removing, setRemoving] = useState<Application[] | null>(null);
  const menuFor = (item: Application) => bindMenu((): ContextAction[] => [
    { label: t("open"), icon: Eye, onSelect: () => showDetails(item.id) },
    {
      label: t("move_to"), icon: ArrowRight, disabled: busy,
      children: APPLICATION_STAGES.map(stage => ({
        label: t(`stage_${stage}`), disabled: stage === item.stage, onSelect: () => void move(item, stage),
      })),
    },
    ...(item.url ? [{ label: t("source"), icon: ExternalLink, onSelect: () => window.open(item.url, "_blank", "noopener,noreferrer") }] : []),
    { label: t("delete"), icon: Trash2, danger: true, separator: true, disabled: busy, onSelect: () => { setError(""); setRemoving([item]); } },
  ]);
  const unhide = (ids: string[]) => setHidden((old) => {
    const next = new Set(old);
    ids.forEach((id) => next.delete(id));
    return next;
  });
  /** Sends a pending deletion once its toast closes (idempotent: undo or a second call do nothing). */
  const commitDelete = async (batch: string) => {
    const ids = pendingDeletes.current.get(batch);
    if (!ids) return;
    pendingDeletes.current.delete(batch);
    let failed = 0;
    for (const id of ids) {
      try { await store.remove(id); } catch { failed += 1; }
    }
    unhide(ids);
    if (failed) {
      setError(t("bulk_partial", { failed, count: ids.length }));
      await store.refresh().catch(() => {});
    }
  };
  const remove = (list: Application[]) => {
    const ids = list.map((item) => item.id);
    const batch = uuidv4();
    pendingDeletes.current.set(batch, ids);
    setHidden((old) => new Set([...old, ...ids]));
    setPicked(new Set());
    setRemoving(null);
    if (selectedId && ids.includes(selectedId)) onSelect(null);
    toast(t("bulk_deleted", { count: ids.length }), {
      duration: 8000,
      action: {
        label: t("undo"),
        onClick: () => {
          if (!pendingDeletes.current.delete(batch)) return;
          unhide(ids);
          toast.success(t("undone"));
        },
      },
      onAutoClose: () => void commitDelete(batch),
      onDismiss: () => void commitDelete(batch),
    });
    // Safety net if the toast never closes (e.g. hidden behind newer toasts).
    window.setTimeout(() => void commitDelete(batch), 30000);
  };
  // Leaving the page: pending deletions are sent anyway (keepalive).
  useEffect(() => {
    const pending = pendingDeletes.current;
    const flush = () => {
      for (const ids of pending.values()) {
        for (const id of ids) void fetch(`${APPLICATIONS_API}/${id}`, { method: "DELETE", keepalive: true }).catch(() => {});
      }
      pending.clear();
    };
    window.addEventListener("pagehide", flush);
    return () => {
      window.removeEventListener("pagehide", flush);
      flush();
    };
  }, []);

  // Multi-select (list and board): Ctrl/⌘ or Shift+click and X toggle, Shift+click a range in the list,
  // Escape clears. Actions apply to the picked applications that are still visible.
  const [picked, setPicked] = useState<ReadonlySet<string>>(() => new Set());
  const anchor = useRef<string | null>(null);
  const togglePick = (item: Application) => {
    anchor.current = item.id;
    setPicked((old) => {
      const next = new Set(old);
      if (!next.delete(item.id)) next.add(item.id);
      return next;
    });
  };
  /** Handles a modified click; returns true when it was a selection click. */
  const pickClick = (item: Application, event: { shiftKey: boolean; ctrlKey: boolean; metaKey: boolean }, range: boolean) => {
    if (range && event.shiftKey && anchor.current) {
      const ids = visible.map((row) => row.id);
      const from = ids.indexOf(anchor.current);
      const to = ids.indexOf(item.id);
      if (from >= 0 && to >= 0) {
        const span = ids.slice(Math.min(from, to), Math.max(from, to) + 1);
        setPicked((old) => new Set([...old, ...span]));
        return true;
      }
    }
    if (!event.shiftKey && !event.ctrlKey && !event.metaKey) return false;
    togglePick(item);
    return true;
  };
  const pickKey = (event: ReactKeyboardEvent<HTMLElement>, item: Application) => {
    if (event.altKey || event.ctrlKey || event.metaKey) return false;
    if (event.key.toLowerCase() === "x" && !event.shiftKey) {
      event.preventDefault();
      togglePick(item);
      return true;
    }
    if (event.key === "Escape" && picked.size) {
      event.preventDefault();
      setPicked(new Set());
      return true;
    }
    return false;
  };
  const moveMany = async (list: Application[], stage: ApplicationStage) => {
    const targets = list.filter((item) => item.stage !== stage);
    if (busy || !targets.length) return;
    setBusy(true);
    setError("");
    const done: { item: Application; from: ApplicationStage }[] = [];
    let failed = 0;
    for (const item of targets) {
      try { done.push({ item: await store.update(item, { ...item, stage }), from: item.stage }); } catch { failed += 1; }
    }
    setBusy(false);
    if (failed) {
      setError(t("bulk_partial", { failed, count: targets.length }));
      await store.refresh().catch(() => {});
    }
    if (!done.length) return;
    setPicked(new Set());
    toast.success(t("bulk_moved", { count: done.length, stage: t(`stage_${stage}`) }), {
      duration: 8000,
      action: { label: t("undo"), onClick: () => void undoMoves(done) },
    });
  };
  const undoMoves = async (done: { item: Application; from: ApplicationStage }[]) => {
    setBusy(true);
    setError("");
    let failed = 0;
    for (const { item, from } of done) {
      try { await store.update(item, { ...item, stage: from }); } catch { failed += 1; }
    }
    setBusy(false);
    if (!failed) {
      toast.success(t("undone"));
      return;
    }
    setError(t("bulk_partial", { failed, count: done.length }));
    await store.refresh().catch(() => {});
  };
  const visible = items.filter((item) => (view !== "list" || matchesFilter(item, filter)) &&
    matchesQuery(`${item.title} ${item.company}`, query)).sort((a, b) => {
    if (view === "list" && order === "company") return a.company.localeCompare(b.company) || a.title.localeCompare(b.title);
    if (view === "list" && order === "recent") return b.createdAt.localeCompare(a.createdAt);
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

  const empty = load === "ready" && items.length === 0 && view !== "calendar";
  // Vue inactive (PERF-01) : le composant reste monté (filtres, recherche, fiche
  // ouverte et formulaires en cours sont conservés) mais les collections —
  // cartes, lignes, calendrier, statistiques — ne sont pas rendues.
  const shown = active ? visible : [];
  const pickedItems = visible.filter((item) => picked.has(item.id));
  const searchBox = (
            <div className="relative w-full @2xl:max-w-80">
              <Search size={15} aria-hidden className="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 text-muted-foreground" />
              <Input type="search" className="rounded-xl bg-elevated pl-9" aria-label={t("search")} placeholder={t("search")} value={query}
                onChange={event => setQuery(event.target.value)} />
            </div>
  );
  const listControls = (
    <div className="sticky top-0 z-10 flex flex-col gap-2 border-b border-divider bg-chrome p-3">
      {searchBox}
      <div className="flex flex-wrap gap-1">
        <DropdownMenu>
          <DropdownMenuTrigger render={<Button variant="outline" size="sm" aria-label={t("filters") + " · " + t("filter_" + filter)} />}>
            {t("filter_" + filter)}<ChevronDown size={12} />
          </DropdownMenuTrigger>
          <DropdownMenuContent align="start">
            {FILTERS.map(option => <DropdownMenuItem key={option} onClick={() => setFilter(option)}>
              {t("filter_" + option)}{option === filter && <Check size={14} />}
            </DropdownMenuItem>)}
          </DropdownMenuContent>
        </DropdownMenu>
        <DropdownMenu>
          <DropdownMenuTrigger render={<Button size="sm" variant="ghost" aria-label={t("order_list") + " · " + t("order_" + order)} />}>
            {t("order_" + order)}<ChevronDown size={12} />
          </DropdownMenuTrigger>
          <DropdownMenuContent align="start">
            {(["due", "recent", "company"] as const).map(key => <DropdownMenuItem key={key} onClick={() => setOrder(key)}>
              {t("order_" + key)}{key === order && <Check size={14} />}
            </DropdownMenuItem>)}
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
    </div>
  );
  const detail = selected && (
            <ApplicationDetail key={selected.id} item={selected} store={store} currentDocumentId={currentDocumentId}
              currentDocumentName={currentDocumentName} documentRevision={selected.documentId ? documentRevisions[selected.documentId] : undefined}
              recentExports={recentExports.filter((entry) => entry.applicationId === selected.id)}
              onBack={returnToList} onOpenDocument={onOpenDocument} />
  );
  return (
    <div className="@container flex min-h-0 flex-1 justify-center overflow-y-auto bg-workspace">
      <div className="relative flex min-h-0 w-full flex-col overflow-hidden bg-workspace">
        <header className="flex min-h-12 flex-wrap items-center justify-between gap-2 bg-chrome px-4 py-2">
          <h1 className="flex items-center gap-2 text-xl font-semibold tracking-tight">{t("title_view")}</h1>
          <div data-application-views role="group" aria-label={tr("views")} className="order-last flex w-full gap-1 @4xl:order-none @4xl:w-auto">
            {views.map(([id, Icon]) => <Button key={id} size="sm" variant="ghost" title={tr(id)} aria-label={tr(id)}
              aria-pressed={view === id} disabled={busy} className="flex-1 rounded-xl text-muted-foreground @4xl:flex-none"
              onClick={() => { setView(id); onSelect(null); setError(""); setPicked(new Set()); }}>
              <Icon size={14} /><span className="@max-lg:sr-only">{tr(id)}</span>
            </Button>)}
          </div>
          {!empty && <Button size="sm" disabled={busy} onClick={() => start()}>
            <Plus size={14} />{t("new")}
          </Button>}
        </header>
        {error && !draft && !schedule && <Alert variant="destructive" className="m-3 w-auto"><AlertDescription>{error}</AlertDescription></Alert>}
        {empty && (
          <EmptyState className="flex-1" title={t("empty_title")} description={t("empty")}>
            <Button size="sm" onClick={() => start()}><Plus size={14} />{t("new")}</Button>
            <Button size="sm" variant="outline" onClick={onOpenATS}><ScanText size={14} />{t("from_ats")}</Button>
          </EmptyState>
        )}
        {!empty && view !== "stats" && view !== "list" && (
          <div className="flex flex-wrap items-center gap-2 border-b border-border-subtle bg-chrome px-4 pt-1 pb-3">
            {searchBox}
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
        {pickedItems.length > 0 && (view === "list" || view === "board") && (
          <div role="toolbar" aria-label={t("bulk_label")} className="flex flex-wrap items-center gap-2 border-b border-divider bg-chrome px-4 py-2">
            <span role="status" className="text-sm font-medium">{t("picked_count", { count: pickedItems.length })}</span>
            <DropdownMenu>
              <DropdownMenuTrigger render={<Button size="sm" variant="outline" disabled={busy} />}>
                <ArrowRight size={14} />{t("move_to")}
              </DropdownMenuTrigger>
              <DropdownMenuContent>
                {APPLICATION_STAGES.map((stage) => (
                  <DropdownMenuItem key={stage} onClick={() => void moveMany(pickedItems, stage)}>{t(`stage_${stage}`)}</DropdownMenuItem>
                ))}
              </DropdownMenuContent>
            </DropdownMenu>
            <Button size="sm" variant="outline" className="text-destructive" disabled={busy} onClick={() => { setError(""); setRemoving(pickedItems); }}>
              <Trash2 size={14} />{t("delete_short")}
            </Button>
            {view === "list" && pickedItems.length < visible.length && (
              <Button size="sm" variant="ghost" onClick={() => setPicked(new Set(visible.map((item) => item.id)))}>{t("select_all")}</Button>
            )}
            <Button size="sm" variant="ghost" className="ml-auto" onClick={() => setPicked(new Set())}>
              <X size={14} />{t("clear_selection")}
            </Button>
          </div>
        )}
        {view !== "list" && load !== "ready" && <div className="flex items-center gap-2 p-4 text-sm" role="status">
          {load === "loading" ? <><Spinner size={14} />{t("loading")}</> : <>{t("load_failed")}<Button variant="outline" onClick={store.reload}>{t("retry")}</Button></>}
        </div>}
        {!empty && load === "ready" && view === "board" && !visible.length && <p role="status" className="border-b border-divider px-4 py-3 text-sm text-muted-foreground">{t(items.length ? "no_results" : "empty")}</p>}
        <div className={empty ? "hidden" : "relative flex min-h-0 flex-1"}>
        {!empty && load === "ready" && active && view === "board" && <ApplicationBoard panelRef={boardPanel} items={shown} open={showDetails} busy={busy} create={start} today={today} move={move} menu={menuFor}
          pick={{ has: (id) => picked.has(id), click: (item, event) => pickClick(item, event, false), key: pickKey }} />}
        {load === "ready" && active && view === "calendar" && <div className="@container flex min-h-0 min-w-0 flex-1">
          <ApplicationCalendar today={today} items={visible} open={showDetails} create={day => start("preparing", day)}
            schedule={(item, day, kind) => {
              setError("");
              const value = kind === "followUp" ? day : day + "T" + (item.interview.slice(11, 16) || "09:00");
              setSchedule({ item, fields: { ...item, [kind]: value } });
            }} />
        </div>}
        {!empty && load === "ready" && active && view === "stats" && <ApplicationStats open={showDetails} items={items} today={today} />}
        {!empty && view === "list" && <div data-docked={!!sidebar || undefined} className="workspace-list-split grid min-h-0 min-w-0 flex-1" style={{ "--list-width": `${listPane.size}px` } as React.CSSProperties}>
          <SidebarPanel host={sidebar} width={listPane.size} title={tr("list")}>
          <section ref={listPanel} id="applications-list" aria-label={t("title_view")} className={cn(
            "min-h-0 min-w-0 overflow-y-auto bg-chrome",
            !sidebar && selected && "@max-3xl:hidden",
          )}>
            {listControls}
            {load === "loading" && <div role="status" className="flex items-center gap-2 p-4 text-sm"><Spinner size={14} />{t("loading")}</div>}
            {load === "error" && <div className="flex flex-col items-start gap-2 p-4 text-sm" role="alert">
              <p>{t("load_failed")}</p><Button variant="outline" size="sm" onClick={store.reload}>{t("retry")}</Button>
            </div>}
            {load === "ready" && !visible.length && <p className="p-4 text-sm text-muted-foreground">
              {t(items.length ? "no_results" : "empty")}
            </p>}
            <ul ref={list} onKeyDown={moveListFocus} className="space-y-1 px-2 py-2">
              {shown.map((item) => (
                <li key={item.id} className={cn(
                  "flex items-stretch rounded-xl",
                  item.id === selectedId ? "bg-selected" : picked.has(item.id) ? "bg-surface-active" : "hover:bg-surface-hover",
                )}>
                  <span className="flex shrink-0 items-start pl-3 pt-3.5">
                    <Checkbox checked={picked.has(item.id)} tabIndex={-1} aria-label={t("pick", { name: `${item.title} · ${item.company}` })}
                      onClick={(event) => { if (!pickClick(item, event, true)) togglePick(item); }} />
                  </span>
                  <button type="button" data-application-row data-list-row={item.id} aria-current={item.id === selectedId || undefined}
                    tabIndex={item.id === focusableRow ? 0 : -1} {...menuFor(item)}
                    onKeyDown={(event) => {
                      if (pickKey(event, item)) return;
                      const next = busy ? null : stageFromKey(event, item.stage);
                      if (next) { event.preventDefault(); void move(item, next); }
                    }}
                    onClick={(event) => {
                      if (pickClick(item, event, true)) return;
                      const narrow = !sidebar && (event.currentTarget.closest(".workspace-list-split")?.clientWidth ?? 0) < 768;
                      onSelect(item.id);
                      if (narrow) requestAnimationFrame(() => details.current?.focus());
                    }}
                    className="flex min-w-0 flex-1 flex-col gap-1 py-3 pl-3 pr-4 text-left">
                    <span className="break-words text-sm font-semibold">{item.title}{picked.has(item.id) && <span className="sr-only"> · {t("picked")}</span>}</span>
                    <span className="break-words text-[13px] text-muted-foreground">{item.company}</span>
                    <span className="mt-1 flex flex-wrap items-center gap-2">
                      <Badge variant="secondary"><span aria-hidden className={cn("size-2 rounded-full", stageColor[item.stage])} />{t(`stage_${item.stage}`)}</Badge>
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
          <div key={selected.id} ref={details} tabIndex={-1} className="absolute inset-y-0 right-0 z-20 w-full overflow-y-auto border-l border-divider bg-panel outline-none @3xl:relative @3xl:w-[min(48%,620px)] @3xl:shrink-0"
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
        {draft ? (
          <ApplicationForm key={draft.id} initial={draft.fields} busy={busy} mode="create" error={error}
            onSubmit={create} onCancel={() => { setError(""); onDraft(null); }} />
        ) : schedule && (
          <ApplicationForm key={schedule.item.id} initial={schedule.fields} mode="tracking" busy={busy} error={error}
            description={schedule.item.company + " · " + schedule.item.title}
            onSubmit={saveSchedule} onCancel={() => { setError(""); setSchedule(null); }} />
        )}
      </AlertDialog>
      {menuElement}
      <ConfirmDialog open={!!removing} onOpenChange={(open) => { if (!open && !busy) setRemoving(null); }} destructive
        cancelLabel={t("cancel")} confirmLabel={removing && removing.length > 1 ? t("bulk_delete_title", { count: removing.length }) : t("delete")}
        title={removing && removing.length > 1 ? t("bulk_delete_title", { count: removing.length }) : t("delete")}
        description={(removing?.length === 1 ? `${removing[0].company} · ${removing[0].title}. ` : "") + t("bulk_delete_help")}
        onConfirm={() => { if (removing) remove(removing); }} />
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
  const nextAction = isClosedApplication(item.stage) ? null :
    item.followUp && (!item.interview || item.followUp <= item.interview.slice(0, 10)) ? "followUp" :
    item.interview ? "interview" : null;
  const followUpDue = !!item.followUp && item.followUp <= localCalendarDate() && !isClosedApplication(item.stage);

  return (
    <section className="flex min-w-0 flex-col gap-5 p-4 @3xl:p-6" aria-label={item.title}>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex min-w-0 flex-col items-start gap-1">
          <Button size="sm" variant="ghost" className="-ml-2" onClick={onBack}>{home("closeDetails")}</Button>
          <h2 className="text-xl font-semibold leading-snug [overflow-wrap:anywhere]">{item.title}</h2>
          <p className="text-sm text-muted-foreground [overflow-wrap:anywhere]">{item.company}</p>
          <Badge variant="secondary" className="mt-1"><span aria-hidden className={cn("size-2 rounded-full", stageColor[item.stage])} />{t(`stage_${item.stage}`)}</Badge>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button size="sm" onClick={() => { setError(""); setMode("send"); }} disabled={busy}>
            <Mail size={14} />{t(item.stage === "preparing" ? "mark_sent" : "add_send")}
          </Button>
          <DropdownMenu>
            <DropdownMenuTrigger render={<Button size="icon-sm" variant="ghost" disabled={busy} aria-label={t("more_actions")} />}>
              <MoreHorizontal size={16} />
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              <DropdownMenuItem onClick={() => editApplication("edit")}>{t("edit")}</DropdownMenuItem>
              <DropdownMenuItem onClick={() => editApplication("tracking")}>{t("edit_tracking")}</DropdownMenuItem>
              <DropdownMenuItem className="text-destructive" onClick={() => { setError(""); setMode("delete"); }}>
                <Trash2 size={14} />{t("delete")}
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      </div>
      {nextAction && section === "overview" && (
        <button type="button" disabled={busy} onClick={() => editApplication("tracking")}
          className="flex flex-wrap items-center gap-2 rounded-xl bg-selected px-3 py-2 text-left text-[13px] hover:bg-surface-hover">
          <CalendarDays size={15} />
          <span>{t("next_action")}</span>
          <strong className="ml-auto text-right font-semibold tabular-nums">{t(nextAction)} · {nextAction === "followUp" ? dateOnly(item.followUp) : dateTime(item.interview)}</strong>
          <ChevronRight size={14} />
        </button>
      )}
      {error && !mode && <Alert variant="destructive"><AlertDescription>{error}</AlertDescription></Alert>}
      <div role="group" aria-label={item.company} className="flex flex-wrap gap-1 border-b border-divider pb-2">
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
          <Button size="sm" variant="outline" onClick={() => item.posting ? onOpenDocument(item, "ats", true) : editApplication("edit")}><ScanText size={14} />{t(item.posting ? "run_audit" : "add_posting")}</Button>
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
        {!item.posting ? <Button variant="outline" onClick={() => editApplication("edit")}>{t("add_posting")}</Button> :
        <details open className="w-full text-sm">
          <summary className="cursor-pointer font-medium">{t("read_posting")}</summary>
          <p className="mt-2 max-h-96 overflow-auto whitespace-pre-wrap break-words">{item.posting}</p>
        </details>}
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
      <AlertDialog open={mode === "edit" || mode === "tracking" || mode === "send"} onOpenChange={(open) => { if (!open && !busy) setMode(null); }}>
        {(mode === "edit" || mode === "tracking") && (
          <ApplicationForm key={mode} initial={item} mode={mode} busy={busy} error={error}
            onSubmit={(form) => void act(() => store.update({ ...item, revision: editRevision }, form))}
            onCancel={() => setMode(null)} />
        )}
        {mode === "send" && (
          <SubmissionForm exports={recentExports} busy={busy} error={error}
            onCancel={() => setMode(null)} onSave={(body) => void act(async () => {
              await fetchJson<{ id: string }>(submissionsUrl, { method: "POST", body });
              setRefreshFiles((n) => n + 1);
              await store.refresh();
            })} />
        )}
      </AlertDialog>
      <ConfirmDialog open={mode === "delete"} onOpenChange={(open) => { if (!open) setMode(null); }} destructive
        cancelLabel={t("cancel")} confirmLabel={t("delete")} title={t("delete")} description={t("delete_help")}
        onConfirm={() => void act(async () => { await store.remove(item.id); onBack(); })} />
    </section>
  );
}
