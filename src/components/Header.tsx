"use client";

import React from "react";
import { Link } from "@/i18n/routing";
import { useTranslations, useLocale } from "next-intl";
import { requestTour } from "@/components/OnboardingTour";
import { UpdateNotice } from "@/components/UpdateNotice";
import { BrandLogo } from "@/components/brand/BrandLogo";
import { Check, ChevronDown, CircleHelp, CloudOff, FileUp, Globe, Save, Settings, UsersRound } from "@/components/icons";
import { Button, buttonVariants } from "@/components/ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Skeleton } from "@/components/ui/skeleton";
import { Spinner } from "@/components/ui/motion";
import { PRIMARY_OUTLINE } from "@/lib/ui-styles";
import { cn } from "@/lib/utils";
import type { SettingsProfile } from "@/components/settings/SettingsDialog";
import type { SaveStatus } from "@/hooks/use-profile-manager";

interface HeaderProps {
  profiles: SettingsProfile[];
  selectedSlug: string;
  profilesLoading: boolean;
  onSelectProfile: (slug: string) => void;
  onManageProfiles: () => void;
  onImport: () => void;
  onOpenSettings: () => void;
  saveStatus: SaveStatus;
  hasUnsavedChanges: boolean;
  onSave: () => void;
}

/**
 * The app's header, which is also the window's title bar in the desktop app
 * (.app-titlebar: draggable, room left on the right for the Windows buttons).
 * Only what is used all the time: the active CV, saving, the CV language, help
 * and Settings (everything else is in Settings).
 */
export default function Header({
  profiles,
  selectedSlug,
  profilesLoading,
  onSelectProfile,
  onManageProfiles,
  onImport,
  onOpenSettings,
  saveStatus,
  hasUnsavedChanges,
  onSave,
}: HeaderProps) {
  const t = useTranslations("Header");
  const tp = useTranslations("Profiles");
  const tt = useTranslations("Tour");
  const locale = useLocale();
  const nextLocale = locale === "fr" ? "en" : "fr";
  const active = profiles.find((p) => p.slug === selectedSlug);

  return (
    <header className="app-titlebar z-20 flex h-11 shrink-0 items-center gap-2 border-b border-border bg-card pl-3">
      <Link href="/" aria-label="Kompyle" className="flex h-8 items-center rounded-md px-1.5 outline-none focus-visible:ring-2 focus-visible:ring-ring">
        <BrandLogo height={20} />
      </Link>
      <span className="mx-1 h-5 w-px bg-border" aria-hidden />

      {/* Active CV: switch here, manage in Settings */}
      <span data-tour="profiles" className="inline-flex">
        {profilesLoading && profiles.length === 0 ? (
          <Skeleton className="h-7 w-28 rounded-lg" aria-hidden />
        ) : (
          <DropdownMenu>
            <DropdownMenuTrigger
              render={
                <Button variant="ghost" size="sm" className="h-8 max-w-64 gap-1.5 px-2.5 font-semibold" title={t("cv_switcher")}>
                  <span className="truncate">{active?.name ?? t("sample_cv")}</span>
                  <ChevronDown className="size-3.5 opacity-60" />
                </Button>
              }
            />
            <DropdownMenuContent align="start" className="w-64">
              {profiles.map((p) => (
                <DropdownMenuItem key={p.slug} onClick={() => onSelectProfile(p.slug)}>
                  <span className="min-w-0 flex-1 truncate">{p.name}</span>
                  {p.slug === selectedSlug && <Check className="text-primary" />}
                </DropdownMenuItem>
              ))}
              {profiles.length > 0 && <div role="separator" className="my-1 h-px bg-border" />}
              <DropdownMenuItem onClick={onImport}>
                <FileUp />
                {t("import_cv")}
              </DropdownMenuItem>
              <DropdownMenuItem onClick={onManageProfiles}>
                <UsersRound />
                {t("manage_profiles")}
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        )}
      </span>

      {/* Saving: a quiet status, a button only when there is something to save */}
      <span className="flex items-center text-xs font-medium" aria-live="polite">
        {saveStatus === "saving" ? (
          <span className="flex items-center gap-1.5 px-2 text-muted-foreground">
            <Spinner size={12} />
            {tp("saving")}
          </span>
        ) : saveStatus === "error" ? (
          <span className="flex items-center gap-1.5 px-2 text-destructive">
            <CloudOff size={13} />
            {tp("save_error")}
          </span>
        ) : hasUnsavedChanges ? (
          <Button variant="outline" size="xs" className={cn("h-7 gap-1.5 rounded-lg px-2.5 text-xs", PRIMARY_OUTLINE)} onClick={onSave} title={t("save_hint")}>
            <Save size={12} />
            {tp("save")}
          </Button>
        ) : (
          saveStatus === "saved" && (
            <span className="flex items-center gap-1.5 px-2 text-muted-foreground">
              <Check size={13} className="text-success" />
              {tp("saved")}
            </span>
          )
        )}
      </span>

      <div className="ml-auto flex items-center gap-0.5 pr-2">
        <UpdateNotice />
        {/* CV and interface language: switched often for a bilingual CV */}
        <Link
          href="/"
          locale={nextLocale}
          data-tour="prefs"
          title={t("switch_language")}
          aria-label={t("switch_language")}
          className={cn(buttonVariants({ variant: "ghost", size: "sm" }), "h-8 gap-1.5 font-semibold text-muted-foreground")}
        >
          <Globe size={15} />
          {locale.toUpperCase()}
        </Link>
        <Button variant="ghost" size="icon" onClick={requestTour} data-tour="help" title={tt("replay")} aria-label={tt("replay")} className="size-8 text-muted-foreground">
          <CircleHelp size={17} />
        </Button>
        <Button variant="ghost" size="icon" onClick={onOpenSettings} data-tour="settings" title={t("settings")} aria-label={t("settings")} className="size-8 text-muted-foreground">
          <Settings size={17} />
        </Button>
      </div>
    </header>
  );
}
