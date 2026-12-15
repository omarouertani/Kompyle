"use client";

import React from "react";
import { SidebarSlot } from "./workspace/Sidebar";
import { Link } from "@/i18n/routing";
import { useTranslations, useLocale } from "next-intl";
import { requestTour } from "@/components/OnboardingTour";
import { UpdateNotice } from "@/components/UpdateNotice";
import { DesktopUpdateIndicator } from "@/components/DesktopUpdateBanner";
import { useDesktop } from "@/lib/desktop";
import { BrandLogo } from "@/components/brand/BrandLogo";
import {
  Briefcase, CalendarDays, ChartNoAxesColumn, Columns3, List, PanelLeftClose, PanelLeftOpen,
  Check,
  Copy,
  Minus,
  Square,
  X,
  ChevronDown,
  CircleHelp,
  CloudOff,
  FileText,
  FileUp,
  Globe,
  House,
  Search,
  Mail,
  Save,
  Settings,
  ShieldCheck,
  UsersRound,
} from "@/components/icons";
import { Button, buttonVariants } from "@/components/ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Skeleton } from "@/components/ui/skeleton";
import { useShortcutPlatform } from "@/lib/shortcuts";
import { shortcutAria, shortcutKeys } from "@/lib/shortcut-bindings";
import { cn } from "@/lib/utils";
import type { SaveStatus } from "@/hooks/use-profile-manager";
import type { CVLang } from "@/types/cv";

export type DocumentView = "home" | "cv" | "letter" | "ats" | "applications";

type ApplicationView = import("./applications/ApplicationsView").ApplicationView;
interface HeaderProps {
  applicationView: ApplicationView;
  onApplicationView: (view: ApplicationView) => void;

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
  alerts: React.ReactNode;
  commandsDisabled: boolean;
  onCommands: () => void;
  onImport: () => void;
  onOpenSettings: () => void;
  saveStatus: SaveStatus;
  hasUnsavedChanges: boolean;
  onSave: () => void;
  /** Why the last save failed (localized), shown with the Retry save action. */
  saveErrorText?: string | null;
  /** The application locale can change independently of the document. */
  onSwitchLanguage?: (locale: string) => void;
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
  alerts,
  commandsDisabled,
  onCommands, applicationView, onApplicationView,
  onImport,
  onOpenSettings,
  saveStatus,
  hasUnsavedChanges,
  onSave,
  saveErrorText,
  onSwitchLanguage,
  view,
  onViewChange,
  viewCovered = false,
  onOpenUpdates,
}: HeaderProps) {
  // Desktop shells with the in-app updater replace the web update badge.
  const desktop = useDesktop();
  const inAppUpdates = !!desktop?.updates;
  const caption = desktop?.caption;
  const [maximized, setMaximized] = React.useState(false);
  React.useEffect(() => caption?.subscribe(setMaximized), [caption]);
  const t = useTranslations("Header");
  const th = useTranslations("Home");
  const ts = useTranslations("Shortcuts");
  const tp = useTranslations("Profiles");
  const tl = useTranslations("ProfileLibrary");
  const tt = useTranslations("Tour");
  const tw = useTranslations("Workspace");
  const locale = useLocale();
  const nextLocale = locale === "fr" ? "en" : "fr";
  const active = profiles.find((p) => p.slug === selectedSlug);
  const title = documentTitle || active?.name || t("sample_cv");
  const platform = useShortcutPlatform();
  const commandKeys = shortcutKeys("commands", platform).join("+");

  const tr = useTranslations("Tracking");
  const editing = view !== "home" && view !== "applications";
  const [compact, setCompact] = React.useState(false);
  const [expandedEditor, setExpandedEditor] = React.useState(false);
  const collapsed = editing ? !expandedEditor : compact;
  const navigationProps = (id: DocumentView, label: string) => ({
    id: "workspace-tab-" + id,
    "aria-controls": "workspace-panel-" + id,
    title: label,
    "aria-label": label,
    "aria-current": !viewCovered && view === id ? "page" as const : undefined,
    onClick: () => onViewChange(id),
  });

  return (
    <header className="app-titlebar @container/titlebar relative z-30 grid h-10 shrink-0 grid-cols-[minmax(0,1fr)_auto_auto] xl:grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] items-center gap-0.5 lg:gap-3 border-b border-divider bg-chrome pl-2">
      {/* What you work on: the active CV and whether it is saved */}
      <div className="flex min-w-0 items-center gap-1 max-sm:pr-10">
        <button type="button" onClick={() => onViewChange("home")} aria-label={th("title")} title={th("title")} className="flex h-8 min-w-9 shrink-0 items-center justify-center rounded-md px-1.5 outline-none focus-visible:ring-2 focus-visible:ring-ring">
          <BrandLogo height={18} />
        </button>
        <span className="mx-1 h-4 w-px shrink-0 bg-divider" aria-hidden />

        <span data-tour="profiles" className="inline-flex min-w-0">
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
              </DropdownMenuContent>
            </DropdownMenu>
          )}
        </span>
        <Button variant="ghost" size="icon-sm" className="hidden shrink-0 md:inline-flex"
          onClick={onManageProfiles} aria-label={tl("title")} title={tl("title")}>
          <UsersRound />
        </Button>

        {/* Save state: quiet text, a button only when there is something to save.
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
      </div>

      {/* Workspace navigation */}
      <div id="workspace-nav" data-no-drag data-compact={collapsed}>
        <nav className="workspace-links" data-tour="doc-tabs" aria-label={tw("views_label")}>
        <button className="nav-desktop" data-tour="commands" onClick={onCommands} disabled={commandsDisabled} title={ts("commands")} aria-label={ts("commands")}>
          <Search size={16}/><span className="nav-label">{th("find")}</span><kbd>{commandKeys}</kbd>
        </button>
        <button data-tour="home" {...navigationProps("home", th("title"))}><House size={16}/><span className="nav-label">{th("title")}</span></button>
        <p>{th("documents")}</p>
        <button {...navigationProps("cv", tw("view_cv"))}><FileText size={16}/><span className="nav-label">{tw("view_cv")}</span></button>
        <button data-tour="letter-tab" {...navigationProps("letter", tw("view_letter"))}><Mail size={16}/><span className="nav-label">{tw("view_letter")}</span></button>
        <button data-tour="ats-tab" {...navigationProps("ats", tw("view_ats"))}><ShieldCheck size={16}/><span className="nav-label">{tw("view_ats")}</span></button>
        <button className="nav-desktop" title={tl("title")} aria-label={tl("title")} onClick={onManageProfiles}>
          <UsersRound size={16}/><span className="nav-label">{tl("title")}</span>
        </button>
        <hr />
        <button data-tour="applications" {...navigationProps("applications", tw("view_applications"))}><Briefcase size={16}/><span className="nav-label">{tw("view_applications")}</span></button>
        {([["board", Columns3], ["list", List], ["calendar", CalendarDays], ["stats", ChartNoAxesColumn]] as const).map(([id, Icon]) =>
          <button key={id} className="nav-desktop nav-child" onClick={() => onApplicationView(id)}
            title={tr(id)} aria-label={tr(id)}
            aria-current={!viewCovered && view === "applications" && applicationView === id ? "page" : undefined}>
            <Icon size={15}/><span className="nav-label">{tr(id)}</span>
          </button>)}
        </nav>
        <SidebarSlot />
        <div className="nav-desktop workspace-footer">
          <button className="min-w-0 flex-1" data-tour="settings" onClick={onOpenSettings} aria-label={t("settings")} title={t("settings")}>
            <Settings size={16}/><span className="nav-label">{t("settings")}</span>
          </button>
          <button type="button" className="rail-toggle" aria-controls="workspace-nav" aria-expanded={!collapsed}
            title={th(collapsed ? "expand" : "collapse")} aria-label={th(collapsed ? "expand" : "collapse")}
            onClick={() => editing ? setExpandedEditor(!expandedEditor) : setCompact(!compact)}>
            {collapsed ? <PanelLeftOpen size={16} /> : <PanelLeftClose size={16} />}
          </button>
        </div>
      </div>

      {/* App commands */}
      <div className="flex min-w-0 items-center justify-end gap-0.5 pr-1.5">
        {!inAppUpdates && <UpdateNotice />}
        {alerts}
        <Button variant="ghost" size="icon" className="size-7 text-muted-foreground title-command max-sm:absolute max-sm:top-1.5 max-sm:right-2"
          aria-label={ts("commands")} aria-haspopup="dialog" data-tour="commands" disabled={commandsDisabled} onClick={onCommands}
          aria-keyshortcuts={shortcutAria("commands", platform)} title={ts("commands") + " (" + commandKeys + ")"}>
          <Search size={15} />
        </Button>
        <span className="mx-1 h-4 w-px shrink-0 bg-divider max-sm:hidden" aria-hidden />
        {/* CV and interface language: switched often for a bilingual CV */}
        <Link
          href="/"
          locale={nextLocale}
          onClick={(e) => {
            if (!onSwitchLanguage) return;
            e.preventDefault();
            onSwitchLanguage(nextLocale);
          }}
          data-tour="prefs"
          title={t("switch_language")}
          aria-label={t("switch_language")}
          className={cn(buttonVariants({ variant: "ghost", size: "sm" }), "h-7 gap-1 px-2 text-xs font-semibold text-muted-foreground")}
        >
          <Globe size={14} className="max-sm:hidden" />
          {locale.toUpperCase()}
        </Link>
        <Button variant="ghost" size="icon" onClick={requestTour} data-tour="help" title={tt("replay")} aria-label={tt("replay")} className="size-7 text-muted-foreground">
          <CircleHelp size={16} />
        </Button>
        {inAppUpdates && onOpenUpdates && <DesktopUpdateIndicator onOpenUpdates={onOpenUpdates} />}
        <Button variant="ghost" size="icon" onClick={onOpenSettings} data-tour="settings" title={t("settings")} aria-label={t("settings")} className="size-7 text-muted-foreground title-command">
          <Settings size={16} />
        </Button>
        {caption && (
          <div data-no-drag className="window-caption">
            <button type="button" title={t("window_minimize")} aria-label={t("window_minimize")} onClick={() => caption.minimize()}>
              <Minus size={16} aria-hidden />
            </button>
            <button type="button" title={t(maximized ? "window_restore" : "window_maximize")}
              aria-label={t(maximized ? "window_restore" : "window_maximize")} onClick={() => caption.toggle()}>
              {maximized ? <Copy size={14} aria-hidden /> : <Square size={13} aria-hidden />}
            </button>
            <button type="button" title={t("window_close")} aria-label={t("window_close")} onClick={() => caption.close()}>
              <X size={16} aria-hidden />
            </button>
          </div>
        )}
      </div>
    </header>
  );
}
