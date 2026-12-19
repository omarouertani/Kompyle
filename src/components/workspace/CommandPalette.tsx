"use client";

import { useEffect, useId, useRef, useState } from "react";
import { useTranslations } from "next-intl";
import {
  CalendarDays, ChartNoAxesColumn, Columns3, ArrowDown, ArrowUp, Briefcase, CornerDownLeft, Database, Download, FileText, FileUp, House,
  Mail, Maximize2, PanelRightOpen, Plus, Search, Settings, ShieldCheck, UsersRound, X, type LucideIcon,
} from "@/components/icons";
import { AlertDialog, AlertDialogContent, AlertDialogDescription, AlertDialogTitle } from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { shortcutKeys, type ShortcutId } from "@/lib/shortcut-bindings";
import { useShortcutPlatform } from "@/lib/shortcuts";
import { ADD_ENTRY_LABEL, LIST_SECTIONS, type ListSection } from "@/lib/section-entry";
import type { SettingsSection } from "@/components/settings/SettingsDialog";
import { FILTERS, matchesQuery } from "@/lib/workspace";
import { cn } from "@/lib/utils";
import type { ApplicationView } from "@/components/applications/ApplicationsView";
import type { WorkspaceProps } from "./Dashboard";

type Scope = "all" | "documents" | "commands" | "applications";

interface Command {
  label: string;
  detail?: string;
  icon: LucideIcon;
  run: () => void;
  shortcut?: ShortcutId;
  keywords?: string;
  disabledReason?: string;
}

interface PaletteProps extends WorkspaceProps {
  onTracking: (view?: ApplicationView) => void;
  focused: boolean;
  onToggleFocus?: () => void;
  onClose: () => void;
  onSettings: (section: SettingsSection) => void;
  onTranslate: () => void;
  documentReady: boolean;
  onAddEntry: (section: ListSection) => void;
}

export function CommandPalette({ onTracking, focused, onToggleFocus, actions, documents, store, onClose, onSettings, onTranslate, documentReady, onAddEntry }: PaletteProps) {
  const settings = useTranslations("Settings");
  const builder = useTranslations("Builder");
  const ti = useTranslations("CVImport");
  const t = useTranslations("Home");
  const tw = useTranslations("Workspace");
  const tl = useTranslations("ProfileLibrary");
  const ta = useTranslations("Applications");
  const tr = useTranslations("Tracking");
  const ts = useTranslations("Shortcuts");
  const tb = useTranslations("Backup");
  const platform = useShortcutPlatform();
  const [scope, setScope] = useState<Scope>("all");
  const [query, setQuery] = useState("");
  const [index, setIndex] = useState(0);
  const input = useRef<HTMLInputElement>(null);
  const list = useId();
  const unavailable = documentReady ? undefined : tw("document_required");
  const commands: Command[] = [
    { label: t("title"), icon: House, shortcut: "goHome", run: () => actions.view("home") },
    { label: tl("title"), icon: UsersRound, run: actions.library },
    { label: t("new_cv"), icon: Plus, run: actions.create },
    { label: ts("import"), icon: FileUp, run: actions.importCV, shortcut: "import" },
    { label: ta("new"), icon: Plus, run: actions.newApplication },
    { label: tw("view_cv"), icon: FileText, shortcut: "goCV", run: () => actions.view("cv") },
    { label: tw("view_letter"), icon: Mail, shortcut: "goLetter", run: () => actions.view("letter") },
    { label: tw("view_ats"), icon: ShieldCheck, shortcut: "goATS", run: () => actions.view("ats") },
    { label: ta("title_view"), icon: Briefcase, shortcut: "goApplications", run: () => onTracking() },
    { label: tr("list"), detail: ta("title_view"), icon: Briefcase, shortcut: "goList", run: () => onTracking("list") },
    { label: tr("board"), detail: ta("title_view"), icon: Columns3, shortcut: "goBoard", run: () => onTracking("board") },
    { label: tr("calendar"), detail: ta("title_view"), icon: CalendarDays, shortcut: "goCalendar", run: () => onTracking("calendar") },
    { label: tr("stats"), detail: ta("title_view"), icon: ChartNoAxesColumn, shortcut: "goStats", run: () => onTracking("stats") },
    ...(onToggleFocus ? [{
      label: tw(focused ? "leave_focus_mode" : "focus_mode"), icon: Maximize2,
      run: onToggleFocus, shortcut: "focusMode" as const,
    }] : []),
    { label: ts("togglePanel"), icon: PanelRightOpen, run: actions.assistant, shortcut: "togglePanel" },
    { label: ts("export"), icon: Download, run: actions.exportDocument, shortcut: "export", disabledReason: unavailable },
    { label: tb("command"), icon: Database, run: actions.backup },
    { label: ts("settings"), icon: Settings, run: actions.settings, shortcut: "settings" },
    { label: ti("translate_import"), icon: FileText, run: onTranslate, disabledReason: unavailable },
    ...(Object.keys(LIST_SECTIONS) as ListSection[]).map(section => ({
      label: builder(ADD_ENTRY_LABEL[section]), detail: tw("view_cv"), icon: Plus,
      run: () => onAddEntry(section), disabledReason: unavailable,
    })),
    ...FILTERS.filter(filter => filter !== "all").map(filter => ({
      label: ta(`filter_${filter}`), detail: ta("title_view"), icon: Briefcase,
      run: () => actions.applications(filter, undefined, "list"),
    })),
    ...(["general", "ai", "profiles", "shortcuts", "about"] as const).map(section => ({
      label: settings(`nav_${section}`), detail: ts("settings"), icon: Settings,
      run: () => onSettings(section),
    })),
  ];
  const docs: Command[] = documents.map((doc) => ({
    label: doc.row.name, icon: doc.kind === "cv" ? FileText : Mail,
    detail: [tw("view_" + doc.kind), doc.row.locale.toUpperCase(), doc.row.is_adaptation && doc.profile].filter(Boolean).join(" · "),
    keywords: [doc.profile, doc.row.role].join(" "), run: () => actions.open(doc),
  }));
  const applications: Command[] = store.items.map((item) => ({
    label: item.company, detail: item.title, keywords: ta("stage_" + item.stage), icon: Briefcase, run: () => actions.applications("all", item.id),
  }));
  const recentOnly = scope === "all" && !query.trim();
  const categories = [
    { id: "documents", label: t("documents"), items: docs },
    { id: "commands", label: t("actions"), items: commands },
    { id: "applications", label: ta("title_view"), items: applications },
  ] as const;
  const shortcutLabel = (id: ShortcutId) => shortcutKeys(id, platform).join("+");
  const exactShortcut = commands.find(c => c.shortcut && shortcutLabel(c.shortcut).toLowerCase() === query.trim().toLowerCase());
  const matches = categories.map(group => ({
    ...group,
    items: group.items.filter(c => {
      if (exactShortcut && (scope === "all" || scope === "commands")) return c === exactShortcut;
      return !query.trim() || matchesQuery([c.label, c.detail, c.keywords, c.shortcut && shortcutLabel(c.shortcut)].join(" "), query);
    }),
  }));
  const groups = matches
    .filter(group => scope === "all" || group.id === scope)
    .map(group => group.id === "documents" && recentOnly
      ? { ...group, label: t("recent"), items: group.items.filter((_, i) => documents[i].at).slice(0, 3) }
      : group);
  const showApplications = scope === "applications" || scope === "all";
  const results = groups.flatMap((group) => group.items);
  const active = Math.min(index, results.length - 1);
  const selected = list + "-" + active;
  useEffect(() => {
    document.getElementById(selected)?.scrollIntoView({ block: "nearest" });
  }, [selected, query, scope]);

  const choose = (command?: Command) => {
    if (!command || command.disabledReason) return;
    onClose();
    command.run();
  };
  let offset = 0;
  return (
    <AlertDialog open onOpenChange={(open) => { if (!open) onClose(); }}>
      <AlertDialogContent role="dialog" className="flex max-w-xl flex-col gap-0 overflow-y-auto rounded-xl p-0"
        initialFocus={input}>
        <AlertDialogTitle className="sr-only">{ts("commands")}</AlertDialogTitle>
        <AlertDialogDescription className="sr-only">{t("keys")}</AlertDialogDescription>
        <div className="flex shrink-0 items-center gap-3 border-b border-divider px-4 py-3">
          <Search size={18} className="text-muted-foreground" />
          <input ref={input} className="h-8 min-w-0 flex-1 rounded-md bg-transparent px-2 text-sm placeholder:text-muted-foreground"
            role="combobox" aria-expanded aria-autocomplete="list" aria-controls={list}
            aria-activedescendant={active >= 0 ? selected : undefined} aria-label={t("search")}
            placeholder={t("search")} value={query} autoComplete="off"
            onChange={(event) => { setQuery(event.target.value); setIndex(0); }}
            onKeyDown={(event) => {
              if (event.nativeEvent.isComposing || !results.length) return;
              if (event.key === "ArrowDown" || event.key === "ArrowUp") {
                event.preventDefault();
                setIndex((active + (event.key === "ArrowDown" ? 1 : -1) + results.length) % results.length);
              } else if (event.key === "PageDown" || event.key === "PageUp") {
                event.preventDefault();
                const height = document.getElementById(list)?.clientHeight ?? 0;
                const row = document.getElementById(selected)?.offsetHeight || 40;
                const jump = Math.max(1, Math.floor(height / row) - 1);
                setIndex(Math.max(0, Math.min(results.length - 1, active + (event.key === "PageDown" ? jump : -jump))));
              } else if (event.key === "Enter") {
                event.preventDefault();
                choose(results[active]);
              }
            }} />
          <Button variant="ghost" size="icon-sm" aria-label={t("close")} onClick={onClose}><X /></Button>
        </div>
        <div role="group" aria-label={t("search_scope")} className="flex shrink-0 flex-wrap items-center gap-1 border-b border-divider px-3 py-2">
          {[{ id: "all" as const, label: t("all_results"), items: results }, ...matches].map(group => (
            <button key={group.id} type="button" aria-pressed={scope === group.id} aria-controls={list}
              className="flex min-h-7 items-center gap-1.5 rounded-md px-2 text-[13px] font-medium text-muted-foreground transition-colors hover:bg-surface-hover aria-pressed:bg-selected aria-pressed:text-primary"
              onClick={() => {
                setScope(group.id);
                setIndex(0);
                input.current?.focus({ preventScroll: true });
              }}>
              {group.label}
              {group.id !== "all" && (group.id !== "applications" || store.load === "ready") &&
                <span className="text-xs tabular-nums">{group.items.length}</span>}
            </button>
          ))}
        </div>
        <span className="sr-only" role="status">{t("matching_results", { count: results.length })}</span>
        <div id={list} role="listbox" aria-label={t("results")} className="min-h-0 max-h-[min(54dvh,430px)] overflow-y-auto overscroll-contain p-2">
          {groups.map((group) => group.items.length > 0 && (
            <div key={group.id} role="group" aria-label={group.label}>
              <div className="px-3 pt-3 pb-1.5 text-xs font-medium text-muted-foreground">{group.label}</div>
              {group.items.map((command) => {
                const i = offset++;
                return (
                  <div key={i} title={[command.label, command.disabledReason ?? command.detail].filter(Boolean).join(" · ")} id={list + "-" + i} role="option" aria-disabled={!!command.disabledReason} aria-selected={active === i}
                    onMouseMove={event => { if (event.movementX || event.movementY) setIndex(i); }} onMouseDown={(e) => e.preventDefault()} onClick={() => choose(command)}
                    className={cn("flex min-h-10 cursor-pointer items-center gap-3 rounded-lg px-3 py-2 text-sm aria-disabled:cursor-not-allowed aria-disabled:text-muted-foreground", active === i && "bg-selected")}>
                    <command.icon size={16} className={cn("shrink-0", active === i ? "text-primary" : "text-muted-foreground")} />
                    <span className="min-w-0 flex-1 truncate">{command.label}</span>
                    {command.disabledReason ? <span className="text-xs text-muted-foreground">{command.disabledReason}</span> : command.detail && <span className="max-w-[45%] truncate text-xs text-muted-foreground">{command.detail}</span>}
                    {command.shortcut && <kbd className="shrink-0 whitespace-pre rounded-md border border-divider bg-panel px-1.5 py-0.5 font-sans text-xs text-muted-foreground">{shortcutLabel(command.shortcut)}</kbd>}
                  </div>
                );
              })}
            </div>
          ))}
          {!results.length && (!showApplications || store.load === "ready") && <p className="p-6 text-center text-sm text-muted-foreground">{t("none")}</p>}
        </div>
        {showApplications && store.load === "loading" && <p role="status" className="px-5 py-3 text-sm text-muted-foreground">{ta("loading")}</p>}
        {showApplications && store.load === "error" && <Button variant="ghost" size="sm" onClick={store.reload}>{ta("load_failed")} {ta("retry")}</Button>}
        <div className="flex shrink-0 flex-wrap items-center gap-1 border-t border-divider bg-panel px-4 py-2.5 text-xs text-muted-foreground">
          <ArrowUp size={13} /><ArrowDown size={13} />{t("move")}<CornerDownLeft className="ml-3" size={13} />{t("choose")}
          <span className="ml-auto">{t("escape")}</span>
        </div>
      </AlertDialogContent>
    </AlertDialog>
  );
}
