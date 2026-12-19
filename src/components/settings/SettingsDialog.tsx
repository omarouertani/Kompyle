"use client";

import { SidebarPanel, useSidebarHost } from "@/components/workspace/Sidebar";
import { setToolbarLabels, useToolbarLabels } from "@/lib/toolbar-labels";

import React, { useEffect, useRef, useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import { useWorkspacePreference } from "@/lib/workspace-preferences";
import { useTheme } from "next-themes";
import {
  ArrowLeft,
  ArrowUpCircle,
  Database,
  ExternalLink,
  FolderOpen,
  Info,
  Keyboard,
  KeyRound,
  Monitor,
  Moon,
  Search,
  X,
  SlidersHorizontal,
  Sun,
  UsersRound,
} from "@/components/icons";
import { Button, buttonVariants } from "@/components/ui/button";
import { useDismiss } from "@/hooks/use-dismiss";
import { matchesQuery } from "@/lib/workspace";
import { Input } from "@/components/ui/input";
import { SegmentedControl } from "@/components/ui/segmented-control";
import { ApiKeysPanel } from "@/components/ApiKeysDialog";
import { routing } from "@/i18n/routing";
import { useDesktop, type DesktopInfo } from "@/lib/desktop";
import { APP_VERSION, RELEASE_MANIFEST } from "@/lib/release";
import { ShortcutsSection } from "./ShortcutsSection";
import { cn } from "@/lib/utils";
import type { UpdateCheckResponse } from "@/app/api/update-check/route";
import { BackupSection } from "@/components/settings/BackupSection";
import { UpdatesSection } from "@/components/settings/UpdatesSection";

export const SETTINGS_SECTIONS = ["general", "ai", "profiles", "data", "updates", "shortcuts", "about"] as const;
export type SettingsSection = (typeof SETTINGS_SECTIONS)[number];

const SECTION_ICONS: Record<SettingsSection, React.ComponentType<{ size?: number; className?: string }>> = {
  general: SlidersHorizontal,
  ai: KeyRound,
  profiles: UsersRound,
  data: Database,
  updates: ArrowUpCircle,
  shortcuts: Keyboard,
  about: Info,
};

type SettingTarget = { section: SettingsSection; label: string; keywords?: string; anchor?: string };

function SettingsSearch({ sections, onChoose }: {
  sections: SettingsSection[];
  onChoose: (target: SettingTarget) => void;
}) {
  const t = useTranslations("Settings");
  const backup = useTranslations("Backup");
  const desktop = useDesktop();
  const [query, setQuery] = useState("");
  const [index, setIndex] = useState(0);
  const box = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const listId = React.useId();
  const show = !!query.trim();
  const clear = () => { setQuery(""); setIndex(0); };
  useDismiss(show, clear, box);

  // Only translated static labels are searchable, never form values.
  const general = {
    language: ["language_fr", "language_en"],
    theme: ["theme_light", "theme_dark", "theme_system"],
    dark_surface: ["graphite", "oled"],
    density: ["comfortable", "compact"],
    toolbar_labels: ["toolbar_labels_icons", "toolbar_labels_text"],
  } as const;
  const targets: SettingTarget[] = [
    ...sections.map(section => ({ section, label: t(`nav_${section}`), keywords: t(`${section}_intro`) })),
    ...Object.entries(general).map(([anchor, options]) => ({
      section: "general" as const, anchor, label: t(anchor),
      keywords: [t(anchor + "_help"), ...options.map(option => t(option))].join(" "),
    })),
    { section: "data", label: backup("export"), anchor: "export" },
    { section: "data", label: backup("restore"), anchor: "restore" },
    ...(desktop ? ["data_cvs", "data_logs"].map(anchor => ({ section: "data" as const, label: t(anchor), anchor })) : []),
  ];
  const hits = show ? targets.filter(item => matchesQuery([item.label, item.keywords, t(`nav_${item.section}`)].join(" "), query)) : [];
  const active = Math.min(index, hits.length - 1);
  useEffect(() => {
    if (active >= 0) document.getElementById(listId + active)?.scrollIntoView({ block: "nearest" });
  }, [listId, active, query]);
  const select = (hit: SettingTarget) => { clear(); onChoose(hit); };

  return (
    <div ref={box} className="relative ml-auto w-full min-w-0 @xl:max-w-72"
      onBlur={event => { if (!event.currentTarget.contains(event.relatedTarget)) clear(); }}>
      <Search size={15} aria-hidden className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
      <Input ref={input} value={query} role="combobox" aria-autocomplete="list" aria-expanded={show}
        aria-label={t("find_setting")} placeholder={t("find_setting")} autoComplete="off"
        aria-controls={show ? listId : undefined} aria-activedescendant={active >= 0 ? listId + active : undefined}
        className="h-8 bg-elevated px-9 text-[13px]"
        onChange={event => { setQuery(event.target.value); setIndex(0); }}
        onKeyDown={event => {
          if (event.nativeEvent.isComposing) return;
          if (event.key === "Escape" && query) {
            event.preventDefault();
            event.stopPropagation();
            clear();
          } else if (hits.length && (event.key === "ArrowDown" || event.key === "ArrowUp")) {
            event.preventDefault();
            setIndex((active + (event.key === "ArrowDown" ? 1 : -1) + hits.length) % hits.length);
          } else if (event.key === "Enter" && active >= 0) {
            event.preventDefault();
            select(hits[active]);
          }
        }} />
      {query && <button type="button" aria-label={t("clear_filter")} className="absolute top-0.5 right-1 grid size-7 place-items-center rounded-md hover:bg-surface-hover"
        onMouseDown={event => event.preventDefault()} onClick={() => { clear(); input.current?.focus(); }}><X size={14} /></button>}
      {show && <div id={listId} role="listbox" aria-label={t("find_setting")}
        className="popover-surface absolute top-full right-0 z-50 mt-1 max-h-[45dvh] w-full overflow-y-auto overscroll-contain p-1">
        {hits.map((hit, i) => {
          const Icon = SECTION_ICONS[hit.section];
          return <div role="option" aria-selected={i === active} id={listId + i} key={hit.anchor ?? hit.section}
            onMouseDown={e => e.preventDefault()} onClick={() => select(hit)}
            className="flex min-h-9 cursor-pointer items-center gap-2 rounded-md px-2 py-1.5 text-[13px] hover:bg-surface-hover aria-selected:bg-selected">
            <Icon size={15} className="shrink-0 text-muted-foreground" />
            <span className="min-w-0 flex-1">{hit.label}</span>
            {hit.anchor && <span className="text-xs text-muted-foreground">{t(`nav_${hit.section}`)}</span>}
          </div>;
        })}
        {!hits.length && <p role="status" className="p-3 text-sm text-muted-foreground">{t("no_setting")}</p>}
      </div>}
    </div>
  );
}

interface SettingsViewProps {
  saveWorkspace: () => Promise<boolean>;
  backupBlocked: boolean;
  /** Back to where Settings was opened from (the document, or the import). */
  onClose: () => void;
  /** Label of the back button (« Back to the document », « Back to the import »). */
  backLabel: string;
  section: SettingsSection;
  onSectionChange: (section: SettingsSection) => void;
  onOpenLibrary: () => void;
  onSwitchLanguage: (locale: string) => void;
  onReplayTour: () => void;
  /** Desktop: "Restart and update" (the page checks for work in progress first). */
  onInstallUpdate?: () => void;
}

/**
 * Settings, shown in the window in place of the document (not a modal): what
 * the user does not need at every moment — language and theme, AI keys, CV
 * profiles, data folder (desktop app), keyboard shortcuts, version and updates.
 * Opened from the gear of the title bar or with Ctrl+, ; Esc or the back button
 * returns to the document as it was left (it stays mounted underneath).
 */
export function SettingsView(props: SettingsViewProps) {
  const sidebar = useSidebarHost("settings");
  const { onClose, backLabel, section, onSectionChange } = props;
  const t = useTranslations("Settings");
  const desktop = useDesktop();
  const sections = SETTINGS_SECTIONS.filter((s) => s !== "updates" || desktop?.updates);
  const current = sections.includes(section) ? section : "general";
  const headingRef = useRef<HTMLHeadingElement>(null);
  const body = useRef<HTMLDivElement>(null);
  const [destination, setDestination] = useState<SettingTarget | null>(null);
  React.useLayoutEffect(() => {
    const panel = body.current;
    if (!panel) return;
    panel.scrollTop = 0;
    if (!destination || current !== destination.section) return;
    const row = destination.anchor && panel.querySelector<HTMLElement>('[data-setting="' + destination.anchor + '"]');
    const target = row || panel.querySelector<HTMLElement>("h3");
    target?.focus({ preventScroll: true });
    target?.scrollIntoView({ block: "nearest" });
  }, [current, destination]);

  // Focus moves into the view when it opens (the caller returns it on close).
  useEffect(() => {
    headingRef.current?.focus();
  }, []);

  return (
    <section
      aria-labelledby="settings-title"
      className="workspace-frame absolute inset-0 z-40 flex min-h-0 bg-workspace"
      onKeyDown={(e) => {
        if (e.key === "Escape" && !e.defaultPrevented && !document.querySelector('[role="alertdialog"]')) {
          e.preventDefault();
          onClose();
        }
      }}
    >
      <div className="@container flex min-h-0 w-full flex-col overflow-hidden">
        <header className="relative z-10 flex min-h-12 shrink-0 flex-wrap items-center gap-2 border-b border-divider bg-chrome px-3 py-2 @xl:flex-nowrap">
          <Button variant="ghost" size="sm" className="h-8 gap-1.5 px-2 text-xs text-muted-foreground hover:text-foreground" onClick={onClose}>
            <ArrowLeft size={14} />
            <span className="truncate">{backLabel}</span>
            <kbd className="ml-1 rounded border border-divider px-1 font-sans text-xs font-medium text-muted-foreground">Esc</kbd>
          </Button>
          <span className="h-4 w-px shrink-0 bg-divider" aria-hidden />
          <h2 id="settings-title" ref={headingRef} tabIndex={-1} className="px-1.5 text-xl font-semibold tracking-tight text-foreground outline-none">
            {t("title")}
          </h2>
          <SettingsSearch sections={sections} onChoose={target => {
            setDestination(target);
            onSectionChange(target.section);
          }} />
        </header>

        <div className="flex min-h-0 flex-1">
          <SidebarPanel host={sidebar} width={266} title={t("title")}>
          <nav
            aria-label={t("title")}
            className="scrollbar-thin flex w-14 shrink-0 flex-col gap-0.5 overflow-y-auto border-r border-divider bg-chrome p-2 @2xl:w-[232px] lg:w-full lg:border-0"
          >
            {sections.map((s) => {
              const Icon = SECTION_ICONS[s];
              const selected = current === s;
              return (
                <button
                  key={s}
                  type="button"
                  onClick={() => { setDestination(null); onSectionChange(s); }}
                  data-tour={s === "data" ? "backup" : undefined}
                  aria-current={selected ? "page" : undefined}
                  title={t(`nav_${s}`)}
                  className={cn(
                    "flex h-8 items-center justify-center gap-2.5 rounded-xl px-2.5 text-left text-sm transition-colors @2xl:justify-start lg:justify-start",
                    selected ? "bg-selected font-medium text-foreground" : "text-muted-foreground hover:bg-muted hover:text-foreground",
                  )}
                >
                  <Icon size={16} className={cn("shrink-0", selected && "text-primary")} />
                  <span className="sr-only truncate @2xl:not-sr-only lg:not-sr-only">{t(`nav_${s}`)}</span>
                </button>
              );
            })}
          </nav>
          </SidebarPanel>

          <div ref={body} className="scrollbar-thin min-h-0 min-w-0 flex-1 overflow-y-auto">
            <div key={current} className="mx-auto max-w-[900px] px-5 py-6 @2xl:px-8 @3xl:py-10">
              <h3 tabIndex={-1} className="text-xl font-semibold tracking-tight text-foreground text-balance">{t(`nav_${current}`)}</h3>
              <p className="mt-1 text-sm text-muted-foreground text-pretty">{t(`${current}_intro`)}</p>
              <div className="mt-5">
                {current === "general" && <GeneralSection onSwitchLanguage={props.onSwitchLanguage} />}
                {current === "ai" && <ApiKeysPanel />}
                {current === "profiles" && <Button variant="outline" onClick={props.onOpenLibrary}><UsersRound data-icon="inline-start" />{t("open_library")}</Button>}
                {current === "data" && (
                  <div className="space-y-6">
                    <BackupSection save={props.saveWorkspace} blocked={props.backupBlocked} />
                    {desktop && <DataSection />}
                  </div>
                )}
                {current === "updates" && desktop?.updates && <UpdatesSection onInstall={props.onInstallUpdate} />}
                {current === "shortcuts" && <ShortcutsSection />}
                {current === "about" && <AboutSection onReplayTour={props.onReplayTour} onOpenUpdates={desktop?.updates ? () => onSectionChange("updates") : undefined} />}
              </div>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}

/** A group of preference rows (one bordered list). */
function Rows({ children }: { children: React.ReactNode }) {
  return <div className="divide-y divide-divider rounded-md border border-divider bg-panel">{children}</div>;
}

/** A preference row: label and help on the left, the control trailing. Wraps
 *  below the label on a narrow pane instead of overflowing. */
function Row({ anchor, label, help, wide, children }: { anchor?: string; label: string; help?: string; wide?: boolean; children: React.ReactNode }) {
  return (
    <div data-setting={anchor} tabIndex={anchor ? -1 : undefined} className="flex scroll-my-4 flex-wrap items-center justify-between gap-x-6 gap-y-2 px-4 py-3 focus-visible:bg-selected">
      <div className="min-w-0 flex-1 basis-56">
        <div className="text-sm font-medium text-foreground">{label}</div>
        {help && <p className="mt-0.5 text-xs leading-relaxed text-muted-foreground text-pretty">{help}</p>}
      </div>
      <div className={cn("flex min-w-0 max-w-full flex-wrap items-center gap-2", wide && "basis-full")}>{children}</div>
    </div>
  );
}

/** Interface tones drawn in the previews (globals.css, light / graphite / OLED). */
const SKETCH_TONES = {
  light: { bg: "#ffffff", nav: "#f7f7f5", line: "#e6e6e3", text: "#202020", muted: "#d6d6d2", accent: "#a34527" },
  dark: { bg: "#191919", nav: "#151515", line: "#343434", text: "#ededed", muted: "#4a4a47", accent: "#e68c68" },
  oled: { bg: "#090909", nav: "#0e0e0e", line: "#242424", text: "#ededed", muted: "#3a3a38", accent: "#e68c68" },
} as const;
type SketchTone = keyof typeof SKETCH_TONES;

function SketchWindow({ tone, className, style }: { tone: SketchTone; className?: string; style?: React.CSSProperties }) {
  const c = SKETCH_TONES[tone];
  return (
    <span className={cn("absolute inset-0 flex", className)} style={{ background: c.bg, ...style }}>
      <span className="w-1/4 border-r" style={{ background: c.nav, borderColor: c.line }} />
      <span className="flex flex-1 flex-col gap-1 p-1.5">
        <span className="h-1.5 w-2/3 rounded-full" style={{ background: c.text }} />
        <span className="h-1 w-full rounded-full" style={{ background: c.muted }} />
        <span className="h-1 w-4/5 rounded-full" style={{ background: c.muted }} />
        <span className="mt-auto h-2 w-6 rounded-sm" style={{ background: c.accent }} />
      </span>
    </span>
  );
}

/** A small window in the given tones; split adds a diagonal half for System. */
function ThemeSketch({ tone, split }: { tone: SketchTone; split?: SketchTone }) {
  return (
    <span aria-hidden className="relative block h-14 w-full overflow-hidden rounded-[5px] border border-divider">
      <SketchWindow tone={tone} />
      {split && <SketchWindow tone={split} style={{ clipPath: "polygon(100% 0, 100% 100%, 0 100%)" }} />}
    </span>
  );
}

/** List rows at the two spacings, in the current theme. */
function DensitySketch({ compact }: { compact: boolean }) {
  return (
    <span aria-hidden className={cn("flex h-14 w-full flex-col overflow-hidden rounded-[5px] border border-divider bg-workspace px-2", compact ? "gap-1 py-1.5" : "gap-2.5 py-2")}>
      {[0, 1, 2, 3].map(row => (
        <span key={row} className="flex shrink-0 items-center gap-1.5">
          <span className="size-1.5 rounded-full bg-muted-foreground/50" />
          <span className={cn("h-1 rounded-full bg-muted-foreground/30", row % 2 ? "w-3/5" : "w-4/5")} />
        </span>
      ))}
    </span>
  );
}

/** Radio cards with a preview above each label; arrows move between them as in any radio group. */
function PreviewChoice<T extends string>({ value, options, onChange, "aria-label": ariaLabel }: {
  value: T;
  options: { value: T; label: string; icon?: React.ReactNode; preview: React.ReactNode }[];
  onChange: (value: T) => void;
  "aria-label": string;
}) {
  const name = React.useId();
  return (
    <div role="radiogroup" aria-label={ariaLabel} className="grid w-full max-w-md grid-cols-[repeat(auto-fill,minmax(6.5rem,1fr))] gap-2">
      {options.map(option => {
        const active = option.value === value;
        return (
          <label key={option.value} className={cn(
            "flex min-w-0 cursor-pointer flex-col gap-1.5 rounded-lg border p-1.5 transition-colors has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-ring",
            active ? "border-primary bg-selected" : "border-divider hover:bg-surface-hover",
          )}>
            <input type="radio" name={name} checked={active} className="sr-only" onChange={() => onChange(option.value)} />
            {option.preview}
            <span className={cn("flex min-w-0 items-center gap-1.5 px-0.5 text-xs font-medium", active ? "text-foreground" : "text-muted-foreground")}>
              {option.icon}
              <span className="truncate">{option.label}</span>
            </span>
          </label>
        );
      })}
    </div>
  );
}

function GeneralSection({ onSwitchLanguage }: { onSwitchLanguage: (locale: string) => void }) {
  const t = useTranslations("Settings");
  const locale = useLocale();
  const { theme, setTheme } = useTheme();
  const toolbarLabels = useToolbarLabels();
  const [density, setDensity] = useWorkspacePreference("density", "comfortable");
  const [black, setBlack] = useWorkspacePreference("black", "graphite");

  return (
    <Rows>
      <Row anchor="language" label={t("language")} help={t("language_help")}>
        <div data-tour="prefs">
        <SegmentedControl
          value={locale}
          aria-label={t("language")}
          options={routing.locales.map((l) => ({ value: l, label: t(`language_${l}`) }))}
          onChange={onSwitchLanguage}
        />
        </div>
      </Row>
      <Row anchor="theme" label={t("theme")} help={t("theme_help")} wide>
        <PreviewChoice
          value={theme ?? "system"}
          aria-label={t("theme")}
          options={[
            { value: "light", label: t("theme_light"), icon: <Sun size={14} />, preview: <ThemeSketch tone="light" /> },
            { value: "dark", label: t("theme_dark"), icon: <Moon size={14} />, preview: <ThemeSketch tone={black === "oled" ? "oled" : "dark"} /> },
            { value: "system", label: t("theme_system"), icon: <Monitor size={14} />, preview: <ThemeSketch tone="light" split={black === "oled" ? "oled" : "dark"} /> },
          ]}
          onChange={setTheme}
        />
      </Row>
      <Row anchor="dark_surface" label={t("dark_surface")} help={t("dark_surface_help")} wide>
        <PreviewChoice value={black} aria-label={t("dark_surface")} onChange={setBlack}
          options={(["graphite", "oled"] as const).map(value => ({
            value, label: t(value), preview: <ThemeSketch tone={value === "oled" ? "oled" : "dark"} />,
          }))} />
      </Row>
      <Row anchor="density" label={t("density")} help={t("density_help")} wide>
        <PreviewChoice value={density} aria-label={t("density")} onChange={setDensity}
          options={(["comfortable", "compact"] as const).map(value => ({
            value, label: t(value), preview: <DensitySketch compact={value === "compact"} />,
          }))} />
      </Row>
      <Row anchor="toolbar_labels" label={t("toolbar_labels")} help={t("toolbar_labels_help")}>
        <SegmentedControl
          value={toolbarLabels ? "labels" : "icons"}
          aria-label={t("toolbar_labels")}
          options={[
            { value: "icons", label: t("toolbar_labels_icons") },
            { value: "labels", label: t("toolbar_labels_text") },
          ]}
          onChange={(value) => setToolbarLabels(value === "labels")}
        />
      </Row>
    </Rows>
  );
}

function DataSection() {
  const t = useTranslations("Settings");
  const desktop = useDesktop();
  const [info, setInfo] = useState<DesktopInfo | null>(null);
  useEffect(() => {
    desktop?.getInfo().then(setInfo, () => setInfo(null));
  }, [desktop]);
  if (!desktop) return null;

  const folder = (anchor: string, label: string, help: string, path: string | undefined, open: () => Promise<void>) => (
    <Row anchor={anchor} label={label} help={help}>
      <span className="flex min-w-0 max-w-full flex-wrap items-center gap-2">
        {path && <code className="min-w-0 max-w-full truncate rounded-md bg-muted px-2 py-1 text-xs text-muted-foreground sm:max-w-72" title={path}>
          {/* Ellipsis at the start: the folder name at the end stays readable. */}
          <span className="block truncate [direction:rtl]"><bdi dir="ltr">{path}</bdi></span>
        </code>}
        <Button variant="outline" size="sm" className="h-8 gap-1.5" onClick={() => open()}>
          <FolderOpen size={15} />
          {t("data_open")}
        </Button>
      </span>
    </Row>
  );

  return (
    <Rows>
      {folder("data_cvs", t("data_cvs"), t("data_cvs_help"), info?.dataDir, desktop.openDataFolder)}
      {folder("data_logs", t("data_logs"), t("data_logs_help"), info?.logsDir, desktop.openLogsFolder)}
    </Rows>
  );
}

function AboutSection({ onReplayTour, onOpenUpdates }: { onReplayTour: () => void; onOpenUpdates?: () => void }) {
  const t = useTranslations("Settings");
  // undefined: checking · null: the check itself failed (offline, server).
  const [update, setUpdate] = useState<UpdateCheckResponse | null | undefined>(undefined);
  useEffect(() => {
    // Desktop with the in-app updater: Settings › Updates owns the update state.
    if (onOpenUpdates) return;
    fetch("/api/update-check")
      .then((r) => (r.ok ? (r.json() as Promise<UpdateCheckResponse>) : null))
      .then(setUpdate, () => setUpdate(null));
  }, [onOpenUpdates]);
  const updateHelp = onOpenUpdates
    ? t("about_update_see")
    : update === undefined
      ? t("about_update_checking")
      : update === null || (update.enabled && !update.checked)
        ? t("about_update_failed")
        : !update.enabled
          ? t("about_update_disabled")
          : update.updateAvailable
            ? t("about_update_available", { version: update.latest })
            : t("about_up_to_date");
  const repo = `https://github.com/${RELEASE_MANIFEST.repository}`;

  return (
    <Rows>
      <Row anchor="about_version" label={t("about_version")} help={updateHelp}>
        <span className="flex items-center gap-3">
          <span className="font-mono text-sm text-foreground">v{APP_VERSION}</span>
          {onOpenUpdates ? (
            <Button variant="outline" size="sm" className="h-8" onClick={onOpenUpdates}>
              {t("about_open_updates")}
            </Button>
          ) : update?.updateAvailable && (
            <a className={cn(buttonVariants({ size: "sm" }), "h-8 gap-1.5")} href={update.desktop ? `${repo}/releases/latest` : `${repo}/blob/main/release.json`} target="_blank" rel="noopener noreferrer">
              {t("about_get_update")}
            </a>
          )}
        </span>
      </Row>
      <Row anchor="about_tour" label={t("about_tour")} help={t("about_tour_help")}>
        <Button variant="outline" size="sm" className="h-8" onClick={onReplayTour}>
          {t("about_tour_start")}
        </Button>
      </Row>
      <Row anchor="about_notes" label={t("about_notes")} help={t("about_notes_help")}>
        <a className={cn(buttonVariants({ variant: "ghost", size: "sm" }), "h-8 gap-1.5")} href={`${repo}/blob/main/release.json`} target="_blank" rel="noopener noreferrer">
          {t("about_open")}
          <ExternalLink size={13} />
        </a>
      </Row>
      <Row anchor="about_license" label={t("about_license")} help={t("about_license_help")}>
        <a className={cn(buttonVariants({ variant: "ghost", size: "sm" }), "h-8 gap-1.5")} href={repo} target="_blank" rel="noopener noreferrer">
          {t("about_source")}
          <ExternalLink size={13} />
        </a>
      </Row>
    </Rows>
  );
}
