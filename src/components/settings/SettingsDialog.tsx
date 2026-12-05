"use client";

import React, { useEffect, useRef, useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import { useTheme } from "next-themes";
import {
  ArrowLeft,
  ArrowUpCircle,
  Check,
  Database,
  ExternalLink,
  FileUp,
  FolderOpen,
  Info,
  Keyboard,
  KeyRound,
  Monitor,
  Moon,
  Pencil,
  Plus,
  SlidersHorizontal,
  Sun,
  Trash2,
  UsersRound,
  X,
} from "@/components/icons";
import { Button, buttonVariants } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { SegmentedControl } from "@/components/ui/segmented-control";
import { ApiKeysPanel } from "@/components/ApiKeysDialog";
import { routing, usePathname, useRouter } from "@/i18n/routing";
import { useDesktop, type DesktopInfo } from "@/lib/desktop";
import { APP_VERSION, RELEASE_MANIFEST } from "@/lib/release";
import { SHORTCUTS, shortcutKeys } from "@/lib/shortcuts";
import { cn } from "@/lib/utils";
import type { UpdateCheckResponse } from "@/app/api/update-check/route";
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

export interface SettingsProfile {
  id: string;
  slug: string;
  name: string;
}

interface SettingsViewProps {
  /** Back to where Settings was opened from (the document, or the import). */
  onClose: () => void;
  /** Label of the back button (« Back to the document », « Back to the import »). */
  backLabel: string;
  section: SettingsSection;
  onSectionChange: (section: SettingsSection) => void;
  profiles: SettingsProfile[];
  selectedSlug: string;
  onSelectProfile: (slug: string) => void;
  onCreateProfile: (name: string) => Promise<unknown>;
  onRenameProfile: (id: string, name: string) => Promise<boolean>;
  onDeleteProfile: (id: string) => Promise<boolean>;
  onImport: () => void;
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
  const { onClose, backLabel, section, onSectionChange } = props;
  const t = useTranslations("Settings");
  const desktop = useDesktop();
  // The data folder only exists in the desktop app; Updates in shells with the in-app updater.
  const sections = SETTINGS_SECTIONS.filter((s) => (s !== "data" || desktop) && (s !== "updates" || desktop?.updates));
  const current = sections.includes(section) ? section : "general";
  const headingRef = useRef<HTMLHeadingElement>(null);

  // Focus moves into the view when it opens (the caller returns it on close).
  useEffect(() => {
    headingRef.current?.focus();
  }, []);

  return (
    <section
      aria-labelledby="settings-title"
      className="absolute inset-0 z-40 flex min-h-0 justify-center bg-workspace p-3 sm:p-6"
      onKeyDown={(e) => {
        if (e.key === "Escape" && !e.defaultPrevented && !document.querySelector('[role="alertdialog"]')) {
          e.preventDefault();
          onClose();
        }
      }}
    >
      {/* One centred composition: shared header, then navigation and detail
          side by side. Same width for every category; long sections scroll
          inside the detail pane. */}
      <div className="@container flex min-h-0 w-full max-w-[1120px] flex-col overflow-hidden rounded-lg border border-divider bg-elevated">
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
          <nav
            aria-label={t("title")}
            className="scrollbar-thin flex w-14 shrink-0 flex-col gap-0.5 overflow-y-auto border-r border-divider bg-panel p-2 @2xl:w-[232px]"
          >
            {sections.map((s) => {
              const Icon = SECTION_ICONS[s];
              const selected = current === s;
              return (
                <button
                  key={s}
                  type="button"
                  onClick={() => onSectionChange(s)}
                  aria-current={selected ? "page" : undefined}
                  title={t(`nav_${s}`)}
                  className={cn(
                    "flex h-8 items-center justify-center gap-2.5 rounded-md px-2.5 text-left text-sm transition-colors @2xl:justify-start",
                    "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus",
                    selected ? "bg-selected font-medium text-foreground" : "text-muted-foreground hover:bg-muted hover:text-foreground",
                  )}
                >
                  <Icon size={16} className={cn("shrink-0", selected && "text-primary")} />
                  <span className="sr-only truncate @2xl:not-sr-only">{t(`nav_${s}`)}</span>
                </button>
              );
            })}
          </nav>

          <div className="scrollbar-thin min-h-0 min-w-0 flex-1 overflow-y-auto">
            <div className="max-w-[720px] px-5 py-6 @2xl:px-8">
              <h3 className="text-base font-semibold text-foreground text-balance">{t(`nav_${current}`)}</h3>
              <p className="mt-1 text-sm text-muted-foreground text-pretty">{t(`${current}_intro`)}</p>
              <div className="mt-5">
                {current === "general" && <GeneralSection />}
                {current === "ai" && <ApiKeysPanel />}
                {current === "profiles" && <ProfilesSection {...props} />}
                {current === "data" && desktop && <DataSection />}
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

function GeneralSection() {
  const t = useTranslations("Settings");
  const locale = useLocale();
  const router = useRouter();
  const pathname = usePathname();
  const { theme, setTheme } = useTheme();

  return (
    <Rows>
      <Row label={t("language")} help={t("language_help")}>
        <SegmentedControl
          value={locale}
          aria-label={t("language")}
          options={routing.locales.map((l) => ({ value: l, label: t(`language_${l}`) }))}
          onChange={(l) => router.replace(pathname, { locale: l })}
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

function ProfilesSection({
  profiles,
  selectedSlug,
  onSelectProfile,
  onCreateProfile,
  onRenameProfile,
  onDeleteProfile,
  onImport,
}: SettingsViewProps) {
  const t = useTranslations("Settings");
  const [editing, setEditing] = useState<string | null>(null); // profile id, or "new"
  const [value, setValue] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [toDelete, setToDelete] = useState<SettingsProfile | null>(null);

  const startEdit = (id: string, initial: string) => {
    setError(null);
    setEditing(id);
    setValue(initial);
  };
  const cancel = () => {
    setEditing(null);
    setValue("");
  };
  const submit = async () => {
    const name = value.trim();
    if (!name || !editing) return;
    if (editing === "new") {
      await onCreateProfile(name);
    } else if (!(await onRenameProfile(editing, name))) {
      setError(t("profiles_rename_error"));
      return;
    }
    cancel();
  };

  const nameInput = (
    <span className="flex items-center gap-1.5">
      <input
        autoFocus
        value={value}
        onChange={(e) => setValue(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter") submit();
          if (e.key === "Escape") cancel();
        }}
        placeholder={t("profiles_name_placeholder")}
        className="h-8 w-56 max-w-full rounded-md border border-input bg-elevated px-2.5 text-sm focus:border-focus focus:outline-none focus:ring-2 focus:ring-focus/30"
      />
      <Button size="icon" className="size-8" onClick={submit} disabled={!value.trim()} aria-label={t("profiles_confirm")}>
        <Check size={15} />
      </Button>
      <Button variant="ghost" size="icon" className="size-8 text-muted-foreground" onClick={cancel} aria-label={t("profiles_cancel")}>
        <X size={15} />
      </Button>
    </span>
  );

  return (
    <div className="flex flex-col gap-5">
      <ul className="overflow-hidden rounded-md border border-divider bg-panel">
        {profiles.length === 0 && <li className="px-4 py-5 text-sm text-muted-foreground">{t("profiles_empty")}</li>}
        {profiles.map((p) => {
          const active = p.slug === selectedSlug;
          return (
            <li key={p.slug} className="flex min-h-12 items-center gap-3 border-b border-divider px-4 last:border-b-0">
              {editing === p.id ? (
                nameInput
              ) : (
                <>
                  <span className="min-w-0 flex-1 truncate text-sm font-medium text-foreground">{p.name}</span>
                  {active ? (
                    <span className="flex items-center gap-1 px-1 text-xs font-medium text-muted-foreground"><Check size={13} className="text-primary" />{t("profiles_active")}</span>
                  ) : (
                    <Button variant="outline" size="sm" className="h-7 text-xs" onClick={() => onSelectProfile(p.slug)}>
                      {t("profiles_open")}
                    </Button>
                  )}
                  <Button variant="ghost" size="icon" className="size-8 text-muted-foreground" onClick={() => startEdit(p.id, p.name)} title={t("profiles_rename")} aria-label={t("profiles_rename")}>
                    <Pencil size={15} />
                  </Button>
                  <Button
                    variant="ghost"
                    size="icon"
                    className="size-8 text-muted-foreground hover:text-destructive"
                    onClick={() => setToDelete(p)}
                    title={t("profiles_delete")}
                    aria-label={t("profiles_delete")}
                  >
                    <Trash2 size={15} />
                  </Button>
                </>
              )}
            </li>
          );
        })}
      </ul>
      {error && <p className="-mt-2 text-xs text-destructive">{error}</p>}

      <div className="flex items-center gap-2">
        {editing === "new" ? (
          nameInput
        ) : (
          <Button variant="outline" size="sm" className="h-8 gap-1.5" onClick={() => startEdit("new", "")}>
            <Plus size={15} />
            {t("profiles_new")}
          </Button>
        )}
        <Button variant="ghost" size="sm" className="h-8 gap-1.5" onClick={onImport}>
          <FileUp size={15} />
          {t("profiles_import")}
        </Button>
      </div>

      <ConfirmDialog
        open={!!toDelete}
        onOpenChange={(o) => !o && setToDelete(null)}
        destructive
        title={t("profiles_delete_title")}
        description={toDelete ? t("profiles_delete_confirm", { name: toDelete.name }) : undefined}
        cancelLabel={t("profiles_cancel")}
        confirmLabel={t("profiles_delete")}
        onConfirm={async () => {
          const target = toDelete;
          setToDelete(null);
          if (target && !(await onDeleteProfile(target.id))) setError(t("profiles_delete_error"));
        }}
      />
    </div>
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
  return (
    <ul className="overflow-hidden rounded-md border border-divider bg-panel">
      {SHORTCUTS.map((s) => (
        <li key={s.id} className="flex items-center justify-between gap-4 border-b border-divider px-4 py-2.5 last:border-b-0">
          <span className="text-sm text-foreground">{t(s.id)}</span>
          <span className="flex items-center gap-1">
            {shortcutKeys(s).map((k) => (
              <kbd key={k} className="min-w-6 rounded-md border border-border bg-muted px-1.5 py-0.5 text-center font-sans text-[11px] font-medium text-muted-foreground shadow-[inset_0_-1px_0_var(--border)]">
                {k}
              </kbd>
            ))}
          </span>
        </li>
      ))}
    </ul>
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
