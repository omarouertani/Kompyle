"use client";

import { useTranslations } from "next-intl";
import { useShortcutPlatform } from "@/lib/shortcuts";
import { SHORTCUT_GROUPS, shortcutKeys, type ShortcutId } from "@/lib/shortcut-bindings";
import { Kbd } from "@/components/ui/kbd";
import {
  AlertDialog, AlertDialogCancel, AlertDialogContent, AlertDialogFooter,
  AlertDialogTitle, AlertDialogDescription,
} from "@/components/ui/alert-dialog";

export function ShortcutsDialog({ open, onOpenChange }: { open: boolean; onOpenChange: (value: boolean) => void }) {
  const t = useTranslations("Settings");
  return (
    <AlertDialog open={open} onOpenChange={onOpenChange}>
      <AlertDialogContent className="max-w-lg grid-rows-[auto_auto_minmax(0,1fr)_auto] overflow-hidden">
        <AlertDialogTitle>{t("nav_shortcuts")}</AlertDialogTitle>
        <AlertDialogDescription>{t("shortcut_hint")}</AlertDialogDescription>
        <div className="overflow-y-auto overscroll-contain pr-1"><ShortcutsSection /></div>
        <AlertDialogFooter><AlertDialogCancel>{t("close")}</AlertDialogCancel></AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}

export function ShortcutsSection() {
  const t = useTranslations("Shortcuts");
  const platform = useShortcutPlatform();
  return (
    <div className="flex flex-col gap-4">
      <p className="text-sm text-muted-foreground">{t("platform", { system: t(`systems.${platform}`) })}</p>
      <div className="flex items-center justify-between text-sm">
        <span>{t("show_shortcuts")}</span><Kbd>?</Kbd>
      </div>
      {(Object.keys(SHORTCUT_GROUPS) as (keyof typeof SHORTCUT_GROUPS)[]).map((group) => (
        <section key={group}>
          <h3 className="mb-2 text-sm font-medium text-foreground">{t(`groups.${group}`)}</h3>
          <ul className="overflow-hidden rounded-md border border-divider bg-panel">
            {(Object.keys(SHORTCUT_GROUPS[group]) as ShortcutId[]).map((id) => (
              <li key={id} className="flex items-center justify-between gap-4 border-b border-divider px-4 py-2.5 last:border-b-0">
                <span className="text-sm text-foreground">{t(id)}</span>
                <kbd className="flex shrink-0 gap-1" aria-label={shortcutKeys(id, platform).map((key) => key === "⌘" ? t("commandKey") : key).join(" + ")}>
                  {shortcutKeys(id, platform).map((key) => (
                    <Kbd key={key}>{key}</Kbd>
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
