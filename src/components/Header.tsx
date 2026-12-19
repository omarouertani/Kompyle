"use client";

import React from "react";
import { useWorkspacePreference } from "@/lib/workspace-preferences";
import type { ApplicationView } from "@/components/applications/ApplicationsView";
import type { WorkspaceDocument } from "@/lib/workspace";
import { useTranslations } from "next-intl";
import { requestTour } from "@/components/OnboardingTour";
import { UpdateNotice } from "@/components/UpdateNotice";
import { DesktopUpdateIndicator } from "@/components/DesktopUpdateBanner";
import { useDesktop } from "@/lib/desktop";
import { BrandLogo } from "@/components/brand/BrandLogo";
import {
  CalendarDays, ChartNoAxesColumn, Briefcase, PanelLeftClose, PanelLeftOpen,
  Check,
  ChevronDown,
  CircleHelp,
  CloudOff,
  FileText,
  FileUp,
  House,
  Search,
  Mail,
  Save,
  Settings,
  ShieldCheck,
  UsersRound,
} from "@/components/icons";
import { Button } from "@/components/ui/button";
import { Kbd } from "@/components/ui/kbd";
import { DropdownMenu, DropdownMenuGroup, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Skeleton } from "@/components/ui/skeleton";
import { useShortcutPlatform } from "@/lib/shortcuts";
import { shortcutAria, shortcutKeys } from "@/lib/shortcut-bindings";
import type { SaveStatus } from "@/hooks/use-profile-manager";
import type { CVLang } from "@/types/cv";

export type DocumentView = "home" | "cv" | "letter" | "ats" | "applications";

interface HeaderProps {

  profiles: { slug: string; name: string; archived?: boolean }[];
  selectedSlug: string;
  documentTitle?: string;
  documentSaved?: boolean;
  profilesLoading: boolean;
  onSelectProfile: (slug: string) => void;
  onManageProfiles: () => void;
  documentLanguages: CVLang[];
  currentDocumentLanguage: CVLang;
  onDocumentLanguageChange: (language: CVLang) => void;
  historyControls: React.ReactNode;
  trackingView: ApplicationView;
  recentDocuments: WorkspaceDocument[];
  openRecent: (document: WorkspaceDocument) => void;
  openTracking: (view?: ApplicationView) => void;
  assistant: React.ReactNode;
  alerts: React.ReactNode;
  commandsDisabled: boolean;
  onCommands: () => void;
  onImport: () => void;
  onOpenSettings: () => void;
  onShortcuts: () => void;
  saveStatus: SaveStatus;
  hasUnsavedChanges: boolean;
  onSave: () => void;
  /** Why the last save failed (localized), shown with the Retry save action. */
  saveErrorText?: string | null;
  /** Document view shown in the workspace (CV, letter, ATS). */
  view: DocumentView;
  onViewChange: (view: DocumentView) => void;
  /** Settings or Import is shown in place of the document: no view is current. */
  viewCovered?: boolean;
  /** Desktop: opens Settings › Updates (title-bar download indicator). */
  onOpenUpdates?: () => void;
}


/**
 * The window's title bar (desktop app) and the app header (browser). Grouped
 * by purpose: what you work on (active CV, save state), where you are (CV ·
 * Letter · ATS), and the app commands (language, help, Settings).
 * Draggable except its controls (.app-titlebar); room is left for the
 * platform's window buttons (right on Windows/Linux, left on macOS).
 */
export default function Header({
  profiles,
  selectedSlug,
  documentTitle,
  documentSaved = false,
  profilesLoading,
  onSelectProfile,
  onManageProfiles,
  documentLanguages,
  currentDocumentLanguage,
  onDocumentLanguageChange,
  historyControls, trackingView, recentDocuments, openRecent, openTracking,
  assistant,
  alerts,
  commandsDisabled,
  onCommands,
  onImport,
  onOpenSettings,
  onShortcuts,
  saveStatus,
  hasUnsavedChanges,
  onSave,
  saveErrorText,
  view,
  onViewChange,
  viewCovered = false,
  onOpenUpdates,
}: HeaderProps) {
  // Desktop shells with the in-app updater replace the web update badge.
  const desktop = useDesktop();
  const inAppUpdates = !!desktop?.updates;
  const t = useTranslations("Header");
  const tracking = useTranslations("Tracking");
  const th = useTranslations("Home");
  const ts = useTranslations("Shortcuts");
  const tp = useTranslations("Profiles");
  const tl = useTranslations("ProfileLibrary");
  const tt = useTranslations("Tour");
  const settings = useTranslations("Settings");
  const tw = useTranslations("Workspace");
  const active = profiles.find((p) => p.slug === selectedSlug);
  const title = documentTitle || active?.name || t("sample_cv");
  const platform = useShortcutPlatform();
  const commandKeys = shortcutKeys("commands", platform).join("+");

  const [rail, setRail] = useWorkspacePreference("rail", "expanded");
  const collapsed = rail === "icons";
  const [docs, setDocs] = useWorkspacePreference("documents", "open");
  const [trackingGroup, setTrackingGroup] = useWorkspacePreference("tracking", "open");
  const [recentGroup, setRecentGroup] = useWorkspacePreference("recent", "open");
  const section = (label: string, state: string, update: (value: string) => void) => (
    <button className="nav-desktop nav-section" type="button" aria-expanded={state === "open"}
      onClick={() => update(state === "open" ? "closed" : "open")}>
      <span className="nav-label">{label}</span>
      <ChevronDown size={13} className={state === "open" ? "ml-auto" : "ml-auto -rotate-90"} />
    </button>
  );
  const trackingCurrent = (target: ApplicationView) => !viewCovered && view === "applications" &&
    (trackingView === target || (target === "board" && trackingView === "list")) ? "page" as const : undefined;
  const recent = recentDocuments.filter(doc => doc.profileSlug === selectedSlug && doc.at).slice(0, 3);
  const profileName = active?.name || t("sample_cv");
  const initials = profileName.split(/[\s._-]+/).filter(Boolean).slice(0, 2).map((word) => word[0]).join("").toUpperCase() || "CV";
  const profileMenu = (
    <>
      {profiles.filter((p) => !p.archived || p.slug === selectedSlug).map((p) => (
        <DropdownMenuItem key={p.slug} onClick={() => onSelectProfile(p.slug)}>
          <span className="min-w-0 flex-1 truncate">{p.name}</span>
          {p.slug === selectedSlug && <Check className="text-foreground!" />}
        </DropdownMenuItem>
      ))}
      {profiles.length > 0 && <DropdownMenuSeparator />}
      {documentLanguages.map((language) => (
        <DropdownMenuItem key={language} onClick={() => onDocumentLanguageChange(language)}>
          <FileText />
          <span className="flex-1">{tl("base_language", { language: tl(language) })}</span>
          {currentDocumentLanguage === language && <span className="text-xs text-muted-foreground">{language.toUpperCase()}</span>}
        </DropdownMenuItem>
      ))}
      {documentLanguages.length > 0 && <DropdownMenuSeparator />}
      <DropdownMenuItem onClick={onImport}>
        <FileUp />
        {t("import_cv")}
      </DropdownMenuItem>
      <DropdownMenuItem onClick={onManageProfiles}>
        <UsersRound />
        {tl("title")}
      </DropdownMenuItem>
    </>
  );
  const navigationProps = (id: DocumentView, label: string) => ({
    id: "workspace-tab-" + id,
    "aria-controls": "workspace-panel-" + id,
    title: label,
    "aria-label": label,
    "aria-current": !viewCovered && view === id ? "page" as const : undefined,
    onClick: () => onViewChange(id),
  });

  return (
    <header className="app-titlebar @container/titlebar relative z-30 grid h-11 shrink-0 grid-cols-[minmax(0,1fr)_auto_auto] xl:grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] items-center gap-0.5 lg:gap-3 bg-chrome pl-2">
      {/* What you work on: the active CV and whether it is saved */}
      <div className="flex min-w-0 items-center gap-1 max-sm:pr-10">
        <button type="button" onClick={() => onViewChange("home")} aria-label={th("title")} title={th("title")} className="flex h-8 min-w-9 shrink-0 items-center justify-center rounded-md px-1.5">
          <BrandLogo height={18} />
        </button>
        {/* Narrow windows have no sidebar: the CV switcher stays here. */}
        <span className="mx-1 h-4 w-px shrink-0 bg-divider lg:hidden" aria-hidden />
        <span data-tour="profiles" className="inline-flex min-w-0 lg:hidden">
          {profilesLoading && profiles.length === 0 ? (
            <Skeleton className="h-6 w-28 rounded-md" aria-hidden />
          ) : (
            <DropdownMenu>
              <DropdownMenuTrigger
                render={
                  <Button variant="ghost" size="sm" className="h-8 min-w-0 max-w-72 shrink gap-1.5 px-2 font-semibold" title={title} aria-label={`${t("cv_switcher")}: ${title}`}>
                    <span className="truncate">{title}</span>
                    <ChevronDown className="size-3.5 shrink-0 opacity-60" />
                  </Button>
                }
              />
              <DropdownMenuContent align="start" className="w-56">
                {profileMenu}
              </DropdownMenuContent>
            </DropdownMenu>
          )}
        </span>
        <Button variant="ghost" size="icon-sm" className="hidden shrink-0 md:inline-flex lg:hidden"
          onClick={onManageProfiles} aria-label={tl("title")} title={tl("title")}>
          <UsersRound />
        </Button>

      </div>

      {/* Workspace navigation */}
      <div id="workspace-nav" data-no-drag data-compact={collapsed}>
        {/* Active CV profile, Discord-style at the top of the sidebar; its menu opens to the right. */}
        <div className="nav-desktop nav-profile" data-tour="profiles">
          {profilesLoading && profiles.length === 0 ? (
            <Skeleton className="h-9 flex-1 rounded-md" aria-hidden />
          ) : (
            <DropdownMenu>
              <DropdownMenuTrigger render={<button type="button" className="nav-profile-trigger" title={title} aria-label={`${t("cv_switcher")}: ${title}`} />}>
                <span className="nav-avatar" aria-hidden>{initials}</span>
                <span className="nav-label flex min-w-0 flex-1 flex-col text-left">
                  <span className="truncate text-sm font-semibold text-foreground">{profileName}</span>
                  {(documentTitle && documentTitle !== profileName) || currentDocumentLanguage ? (
                    <span className="truncate text-xs font-normal text-muted-foreground">
                      {documentTitle && documentTitle !== profileName ? documentTitle : tl(currentDocumentLanguage!)}
                    </span>
                  ) : null}
                </span>
                <ChevronDown size={14} className="nav-label shrink-0 opacity-60" aria-hidden />
              </DropdownMenuTrigger>
              <DropdownMenuContent side="right" align="start" sideOffset={8} className="w-60">
                {profileMenu}
              </DropdownMenuContent>
            </DropdownMenu>
          )}
          <button type="button" className="nav-profile-library nav-label" onClick={onManageProfiles} aria-label={tl("title")} title={tl("title")}>
            <UsersRound size={16} aria-hidden />
          </button>
        </div>
        <nav className="workspace-links" data-tour="doc-tabs" aria-label={tw("views_label")}>
        <button data-tour="home" {...navigationProps("home", th("title"))}><House size={16}/><span className="nav-label">{th("title")}</span></button>
        {section(th("documents"), docs, setDocs)}
        <div className="rail-group" data-folded={!collapsed && docs === "closed"}>
        <button {...navigationProps("cv", tw("view_cv"))}><FileText size={16}/><span className="nav-label">{tw("view_cv")}</span></button>
        <button data-tour="letter-tab" {...navigationProps("letter", tw("view_letter"))}><Mail size={16}/><span className="nav-label">{tw("view_letter")}</span></button>
        <button data-tour="ats-tab" {...navigationProps("ats", tw("view_ats"))}><ShieldCheck size={16}/><span className="nav-label">{tw("view_ats")}</span></button>
        <button className="nav-desktop" title={tl("title")} aria-label={tl("title")} onClick={onManageProfiles}>
          <UsersRound size={16}/><span className="nav-label">{tl("title")}</span>
        </button>
        </div>
        {section(tracking("views"), trackingGroup, setTrackingGroup)}
        <div className="rail-group" data-folded={!collapsed && trackingGroup === "closed"}>
        <button data-tour="applications" {...navigationProps("applications", tw("view_applications"))} aria-current={trackingCurrent("board")} onClick={() => openTracking()}><Briefcase size={16}/><span className="nav-label">{tw("view_applications")}</span></button>
        <button className="nav-desktop" aria-current={trackingCurrent("calendar")} title={tracking("calendar")} aria-label={tracking("calendar")} onClick={() => openTracking("calendar")}>
          <CalendarDays size={16}/><span className="nav-label">{tracking("calendar")}</span>
        </button>
        <button className="nav-desktop" aria-current={trackingCurrent("stats")} title={tracking("stats")} aria-label={tracking("stats")} onClick={() => openTracking("stats")}>
          <ChartNoAxesColumn size={16}/><span className="nav-label">{tracking("stats")}</span>
        </button>
        </div>
        {!collapsed && recent.length > 0 && <>
          {section(th("recent"), recentGroup, setRecentGroup)}
          {recentGroup === "open" && recent.map(doc => {
            const Icon = doc.kind === "cv" ? FileText : Mail;
            const label = [tw("view_" + doc.kind), doc.row.name, doc.row.locale.toUpperCase()].join(" · ");
            return (
              <button key={doc.row.id + doc.kind} className="nav-desktop" aria-label={label} title={label} onClick={() => openRecent(doc)}>
                <Icon size={16}/><span className="nav-label">{doc.row.name}</span>
                <span className="ml-auto text-xs text-muted-foreground">{doc.row.locale.toUpperCase()}</span>
              </button>
            );
          })}
        </>}
        </nav>
        <div className="nav-desktop workspace-footer">
          <button className="min-w-0 flex-1" data-tour="settings" onClick={onOpenSettings} aria-label={t("settings")} title={t("settings")}>
            <Settings size={16}/><span className="nav-label">{t("settings")}</span>
          </button>
          <button type="button" className="rail-toggle" aria-controls="workspace-nav" aria-expanded={!collapsed}
            title={th(collapsed ? "expand" : "collapse")} aria-label={th(collapsed ? "expand" : "collapse")}
            onClick={() => setRail(collapsed ? "expanded" : "icons")}>
            {collapsed ? <PanelLeftOpen size={16} /> : <PanelLeftClose size={16} />}
          </button>
        </div>
      </div>

      {/* Search and commands, centred in the title bar on wide windows (VS Code style). */}
      <div className="title-center">
      {historyControls}
      <button type="button" className="title-search" data-tour="commands" aria-haspopup="dialog"
        disabled={commandsDisabled} onClick={onCommands} aria-label={ts("commands")}
        aria-keyshortcuts={shortcutAria("commands", platform)} title={ts("commands") + " (" + commandKeys + ")"}>
        <Search size={14} aria-hidden />
        <span className="min-w-0 flex-1 truncate text-left">{t("search_or_command")}</span>
        <kbd aria-hidden>{commandKeys}</kbd>
      </button>
      </div>

      {/* App commands */}
      <div className="flex min-w-0 items-center justify-end gap-0.5 pr-1.5">
        {/* Save state (right of the title bar, before the commands): quiet text, a button only when there is something to save.
            A failed save stays visible (document-level) with its Retry action. */}
        <span className="flex shrink-0 items-center gap-1 text-xs font-medium">
          <span className="sr-only" role="status" aria-live="polite">
            {saveStatus === "saving" ? tp("saving") : saveStatus === "error" ? `${tp("save_error")}. ${saveErrorText ?? ""}` : saveStatus === "saved" ? tp("saved") : ""}
          </span>
          {saveStatus === "saving" ? (
            <span className="px-1.5 text-muted-foreground" aria-hidden>{tp("saving")}</span>
          ) : saveStatus === "error" ? (
            <>
              <span className="flex items-center gap-1.5 px-1.5 text-destructive" title={saveErrorText ?? undefined} aria-hidden>
                <CloudOff size={13} />
                <span className="max-lg:sr-only">{tp("save_error")}</span>
              </span>
              <Button variant="outline" size="xs" className="h-6 gap-1.5 px-2 text-xs" onClick={onSave} title={saveErrorText ?? undefined}>
                <Save size={12} />
                <span className="max-lg:sr-only">{tp("retry_save")}</span>
              </Button>
            </>
          ) : hasUnsavedChanges ? (
            <Button variant="ghost" size="xs" className="h-6 gap-1.5 px-2 text-xs text-muted-foreground hover:text-foreground" onClick={onSave} aria-keyshortcuts={shortcutAria("save", platform)} title={t("save_hint", { shortcut: shortcutKeys("save", platform).join("+") })}>
              <Save size={12} />
              <span className="max-lg:sr-only">{tp("save")}</span>
            </Button>
          ) : (
            (documentSaved || saveStatus === "saved") && (
              <span className="flex items-center gap-1 px-1 text-muted-foreground" title={tp("saved")}>
                <Check size={13} className="text-success" aria-hidden />
                <span className="sr-only">{tp("saved")}</span>
              </span>
            )
          )}
        </span>
        {!inAppUpdates && <UpdateNotice />}
        {assistant}
        {alerts}
        <Button variant="ghost" size="icon" className="size-7 text-muted-foreground title-command max-sm:absolute max-sm:top-1.5 max-sm:right-2"
          aria-label={ts("commands")} aria-haspopup="dialog" data-tour="commands" disabled={commandsDisabled} onClick={onCommands}
          aria-keyshortcuts={shortcutAria("commands", platform)} title={ts("commands") + " (" + commandKeys + ")"}>
          <Search size={15} />
        </Button>
        <span className="mx-1 h-4 w-px shrink-0 bg-divider max-sm:hidden" aria-hidden />
        <DropdownMenu>
          <DropdownMenuTrigger data-tour="help" aria-label={settings("help_menu")} title={settings("help_menu")}
            render={<Button variant="ghost" size="icon-xs" />}>
            <CircleHelp size={16} />
          </DropdownMenuTrigger>
          <DropdownMenuContent className="w-60">
            <DropdownMenuGroup>
              <DropdownMenuItem onClick={onShortcuts}>
                {settings("nav_shortcuts")}<Kbd className="ml-auto">?</Kbd>
              </DropdownMenuItem>
              <DropdownMenuItem onClick={requestTour}>
                {tt("replay")}<Kbd className="ml-auto">{shortcutKeys("tour", platform).join("+")}</Kbd>
              </DropdownMenuItem>
            </DropdownMenuGroup>
          </DropdownMenuContent>
        </DropdownMenu>
        {inAppUpdates && onOpenUpdates && <DesktopUpdateIndicator onOpenUpdates={onOpenUpdates} />}
        <Button variant="ghost" size="icon" onClick={onOpenSettings} data-tour="settings" title={t("settings")} aria-label={t("settings")} className="size-7 text-muted-foreground title-command">
          <Settings size={16} />
        </Button>
      </div>
    </header>
  );
}
