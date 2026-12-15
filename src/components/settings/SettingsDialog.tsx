"use client";

import { SidebarPanel, useSidebarHost } from "@/components/workspace/Sidebar";

import React, { useEffect, useRef, useState } from "react";
import { useLocale, useTranslations } from "next-intl";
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
  SlidersHorizontal,
  Sun,
  UsersRound,
} from "@/components/icons";
import { Button, buttonVariants } from "@/components/ui/button";
import { SegmentedControl } from "@/components/ui/segmented-control";
import { ApiKeysPanel } from "@/components/ApiKeysDialog";
import { routing } from "@/i18n/routing";
import { useDesktop, type DesktopInfo } from "@/lib/desktop";
import { APP_VERSION, RELEASE_MANIFEST } from "@/lib/release";
import { useShortcutPlatform } from "@/lib/shortcuts";
import { SHORTCUT_GROUPS, shortcutKeys, type ShortcutId } from "@/lib/shortcut-bindings";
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

  // Focus moves into the view when it opens (the caller returns it on close).
  useEffect(() => {
    headingRef.current?.focus();
  }, []);

  return (
    <section
      aria-labelledby="settings-title"
      className="absolute inset-0 z-40 flex min-h-0 bg-elevated"
      onKeyDown={(e) => {
        if (e.key === "Escape" && !e.defaultPrevented && !document.querySelector('[role="alertdialog"]')) {
          e.preventDefault();
          onClose();
        }
      }}
    >
      <div className="@container flex min-h-0 w-full flex-col overflow-hidden">
        <header className="flex h-12 shrink-0 items-center gap-2 border-b border-divider bg-chrome px-2">
          <Button variant="ghost" size="sm" className="h-8 gap-1.5 px-2 text-xs text-muted-foreground hover:text-foreground" onClick={onClose}>
            <ArrowLeft size={14} />
            <span className="truncate">{backLabel}</span>
            <kbd className="ml-1 rounded border border-divider px-1 font-sans text-[10px] font-medium text-muted-foreground">Esc</kbd>
          </Button>
          <span className="h-4 w-px shrink-0 bg-divider" aria-hidden />
          <h2 id="settings-title" ref={headingRef} tabIndex={-1} className="px-1.5 text-sm font-semibold text-foreground outline-none">
            {t("title")}
          </h2>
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
                  onClick={() => onSectionChange(s)}
                  data-tour={s === "data" ? "backup" : undefined}
                  aria-current={selected ? "page" : undefined}
                  title={t(`nav_${s}`)}
                  className={cn(
                    "flex h-8 items-center justify-center gap-2.5 rounded-md px-2.5 text-left text-sm transition-colors @2xl:justify-start lg:justify-start",
                    "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus",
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

          <div className="scrollbar-thin min-h-0 min-w-0 flex-1 overflow-y-auto">
            <div key={current} className="mx-auto max-w-[900px] px-5 py-6 @2xl:px-8 @3xl:py-10">
              <h3 className="text-xl font-semibold tracking-tight text-foreground text-balance">{t(`nav_${current}`)}</h3>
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
function Row({ label, help, children }: { label: string; help?: string; children: React.ReactNode }) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-2 px-4 py-3">
      <div className="min-w-0 flex-1 basis-56">
        <div className="text-sm font-medium text-foreground">{label}</div>
        {help && <p className="mt-0.5 text-xs leading-relaxed text-muted-foreground text-pretty">{help}</p>}
      </div>
      <div className="flex shrink-0 flex-wrap items-center gap-2">{children}</div>
    </div>
  );
}

function GeneralSection({ onSwitchLanguage }: { onSwitchLanguage: (locale: string) => void }) {
  const t = useTranslations("Settings");
  const locale = useLocale();
  const { theme, setTheme } = useTheme();

  return (
    <Rows>
      <Row label={t("language")} help={t("language_help")}>
        <SegmentedControl
          value={locale}
          aria-label={t("language")}
          options={routing.locales.map((l) => ({ value: l, label: t(`language_${l}`) }))}
          onChange={onSwitchLanguage}
        />
      </Row>
      <Row label={t("theme")} help={t("theme_help")}>
        <SegmentedControl
          value={theme ?? "system"}
          aria-label={t("theme")}
          options={[
            { value: "light", label: t("theme_light"), icon: <Sun size={14} /> },
            { value: "dark", label: t("theme_dark"), icon: <Moon size={14} /> },
            { value: "system", label: t("theme_system"), icon: <Monitor size={14} /> },
          ]}
          onChange={setTheme}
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

  const folder = (label: string, help: string, path: string | undefined, open: () => Promise<void>) => (
    <Row label={label} help={help}>
      <span className="flex items-center gap-3">
        {path && <code className="max-w-60 truncate rounded-md bg-muted px-2 py-1 text-[11px] text-muted-foreground" dir="rtl" title={path}>{path}</code>}
        <Button variant="outline" size="sm" className="h-8 gap-1.5" onClick={() => open()}>
          <FolderOpen size={15} />
          {t("data_open")}
        </Button>
      </span>
    </Row>
  );

  return (
    <Rows>
      {folder(t("data_cvs"), t("data_cvs_help"), info?.dataDir, desktop.openDataFolder)}
      {folder(t("data_logs"), t("data_logs_help"), info?.logsDir, desktop.openLogsFolder)}
    </Rows>
  );
}

function ShortcutsSection() {
  const t = useTranslations("Shortcuts");
  const platform = useShortcutPlatform();
  return (
    <div className="space-y-4">
      <p className="text-sm text-muted-foreground">{t("platform", { system: t(`systems.${platform}`) })}</p>
      {(Object.keys(SHORTCUT_GROUPS) as (keyof typeof SHORTCUT_GROUPS)[]).map((group) => (
        <section key={group}>
          <h3 className="mb-2 text-sm font-medium text-foreground">{t(`groups.${group}`)}</h3>
          <ul className="overflow-hidden rounded-md border border-divider bg-panel">
            {(Object.keys(SHORTCUT_GROUPS[group]) as ShortcutId[]).map((id) => (
              <li key={id} className="flex items-center justify-between gap-4 border-b border-divider px-4 py-2.5 last:border-b-0">
                <span className="text-sm text-foreground">{t(id)}</span>
                <kbd className="flex shrink-0 gap-1" aria-label={shortcutKeys(id, platform).map((key) => key === "⌘" ? t("commandKey") : key).join(" + ")}>
                  {shortcutKeys(id, platform).map((key) => (
                    <kbd key={key} className="min-w-6 rounded-md border border-border bg-muted px-1.5 py-0.5 text-center font-sans text-[11px] font-medium text-muted-foreground shadow-[inset_0_-1px_0_var(--border)]">
                      {key}
                    </kbd>
                  ))}
                </kbd>
              </li>
            ))}
          </ul>
        </section>
      ))}
    </div>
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
      <Row label={t("about_version")} help={updateHelp}>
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
      <Row label={t("about_tour")} help={t("about_tour_help")}>
        <Button variant="outline" size="sm" className="h-8" onClick={onReplayTour}>
          {t("about_tour_start")}
        </Button>
      </Row>
      <Row label={t("about_notes")} help={t("about_notes_help")}>
        <a className={cn(buttonVariants({ variant: "ghost", size: "sm" }), "h-8 gap-1.5")} href={`${repo}/blob/main/release.json`} target="_blank" rel="noopener noreferrer">
          {t("about_open")}
          <ExternalLink size={13} />
        </a>
      </Row>
      <Row label={t("about_license")} help={t("about_license_help")}>
        <a className={cn(buttonVariants({ variant: "ghost", size: "sm" }), "h-8 gap-1.5")} href={repo} target="_blank" rel="noopener noreferrer">
          {t("about_source")}
          <ExternalLink size={13} />
        </a>
      </Row>
    </Rows>
  );
}
