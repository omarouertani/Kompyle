"use client";

import React from "react";
import { Link } from "@/i18n/routing";
import { useTranslations, useLocale } from "next-intl";
import { requestTour } from "@/components/OnboardingTour";
import { UpdateNotice } from "@/components/UpdateNotice";
import { DesktopUpdateIndicator } from "@/components/DesktopUpdateBanner";
import { useDesktop } from "@/lib/desktop";
import { BrandLogo } from "@/components/brand/BrandLogo";
import {
  Briefcase,
  Check,
  ChevronDown,
  CircleHelp,
  CloudOff,
  FileText,
  FileUp,
  Globe,
  House,
  Search,
  Mail,
  PanelRightClose,
  PanelRightOpen,
  Save,
  Settings,
  ShieldCheck,
  UsersRound,
} from "@/components/icons";
import { Button, buttonVariants } from "@/components/ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Skeleton } from "@/components/ui/skeleton";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { useShortcutPlatform } from "@/lib/shortcuts";
import { shortcutAria, shortcutKeys } from "@/lib/shortcut-bindings";
import { cn } from "@/lib/utils";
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
  assistantOpen: boolean;
  onToggleAssistant: () => void;
  assistantButtonRef?: React.Ref<HTMLButtonElement>;
  /** Desktop: opens Settings › Updates (title-bar download indicator). */
  onOpenUpdates?: () => void;
}


/**
 * The window's title bar (desktop app) and the app header (browser). Grouped
 * by purpose: what you work on (active CV, save state), where you are (CV ·
 * Letter · ATS), and the app commands (Assistant, language, help, Settings).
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
  onCommands,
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
  assistantOpen,
  onToggleAssistant,
  assistantButtonRef,
  onOpenUpdates,
}: HeaderProps) {
  // Desktop shells with the in-app updater replace the web update badge.
  const inAppUpdates = !!useDesktop()?.updates;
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
  const assistantKeys = shortcutKeys("togglePanel", platform).join("+");

  const tabClass = cn(
    "h-7 gap-1.5 rounded-md px-2 max-sm:px-1.5 text-xs font-medium text-muted-foreground after:hidden sm:px-3 sm:text-xs",
    "hover:bg-muted hover:text-foreground",
    "data-[state=active]:bg-selected data-[state=active]:font-semibold data-[state=active]:text-foreground",
  );

  return (
    <header className="app-titlebar @container/titlebar relative z-30 grid h-10 shrink-0 grid-cols-[minmax(0,1fr)_auto_auto] xl:grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] items-center gap-0.5 lg:gap-3 border-b border-divider bg-chrome pl-2">
      {/* What you work on: the active CV and whether it is saved */}
      <div className="flex min-w-0 items-center gap-1 max-sm:pr-10">
        <button type="button" onClick={() => onViewChange("home")} aria-label={th("title")} title={th("title")} className="flex h-8 shrink-0 items-center rounded-md px-1.5 outline-none focus-visible:ring-2 focus-visible:ring-ring">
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
      <Tabs value={viewCovered ? "" : view} onValueChange={(v) => onViewChange(v as DocumentView)}>
        <TabsList data-tour="doc-tabs" aria-label={tw("views_label")} className="h-8 gap-0.5 rounded-lg p-0.5">
          <TabsTrigger title={th("title")} value="home" id="workspace-tab-home" aria-controls="workspace-panel-home" data-tour="home" className={tabClass}>
            <House size={14} />
            <span className="@max-[960px]/titlebar:sr-only">{th("title")}</span>
          </TabsTrigger>
          <TabsTrigger title={tw("view_cv")} value="cv" id="workspace-tab-cv" aria-controls="workspace-panel-cv" className={tabClass}>
            <FileText size={14} />
            <span className="@max-[960px]/titlebar:sr-only">{tw("view_cv")}</span>
          </TabsTrigger>
          <TabsTrigger title={tw("view_letter")} value="letter" id="workspace-tab-letter" aria-controls="workspace-panel-letter" data-tour="letter-tab" className={tabClass}>
            <Mail size={14} />
            <span className="@max-[960px]/titlebar:sr-only">{tw("view_letter")}</span>
          </TabsTrigger>
          <TabsTrigger title={tw("view_ats")} value="ats" id="workspace-tab-ats" aria-controls="workspace-panel-ats" data-tour="ats-tab" className={tabClass}>
            <ShieldCheck size={14} />
            <span className="@max-[960px]/titlebar:sr-only">{tw("view_ats")}</span>
          </TabsTrigger>
          <TabsTrigger title={tw("view_applications")} value="applications" id="workspace-tab-applications" aria-controls="workspace-panel-applications" data-tour="applications" className={tabClass}>
            <Briefcase size={15} />
            <span className="@max-[960px]/titlebar:sr-only">{tw("view_applications")}</span>
          </TabsTrigger>
        </TabsList>
      </Tabs>

      {/* App commands */}
      <div className="flex min-w-0 items-center justify-end gap-0.5 pr-1.5">
        {!inAppUpdates && <UpdateNotice />}
        {alerts}
        <Button variant="ghost" size="icon" className="size-7 text-muted-foreground max-sm:absolute max-sm:top-1.5 max-sm:right-2"
          aria-label={ts("commands")} aria-haspopup="dialog" data-tour="commands" disabled={commandsDisabled} onClick={onCommands}
          aria-keyshortcuts={shortcutAria("commands", platform)} title={ts("commands") + " (" + commandKeys + ")"}>
          <Search size={15} />
        </Button>
        <Button
          ref={assistantButtonRef}
          variant="ghost"
          size="sm"
          onClick={onToggleAssistant}
          aria-pressed={assistantOpen}
          aria-controls="assistant-dock"
          aria-keyshortcuts={shortcutAria("togglePanel", platform)}
          data-tour="assistant-toggle"
          title={`${assistantOpen ? tw("assistant_hide") : tw("assistant_show")} (${assistantKeys})`}
          className={cn("h-7 gap-1.5 px-2 text-xs font-medium", assistantOpen ? "bg-selected text-foreground" : "text-muted-foreground")}
        >
          {assistantOpen ? <PanelRightClose size={15} /> : <PanelRightOpen size={15} />}
          <span className="max-xl:sr-only">{tw("assistant")}</span>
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
        <Button variant="ghost" size="icon" onClick={onOpenSettings} data-tour="settings" title={t("settings")} aria-label={t("settings")} className="size-7 text-muted-foreground">
          <Settings size={16} />
        </Button>
      </div>
    </header>
  );
}
