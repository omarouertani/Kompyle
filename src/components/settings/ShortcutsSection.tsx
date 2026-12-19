"use client";

import { useRef, useState } from "react";
import { useTranslations } from "next-intl";
import { useShortcutPlatform } from "@/lib/shortcuts";
import { SHORTCUT_GROUPS, shortcutKeys, type ShortcutId, type ShortcutPlatform } from "@/lib/shortcut-bindings";
import { matchesQuery } from "@/lib/workspace";
import { Kbd } from "@/components/ui/kbd";
import { Input } from "@/components/ui/input";
import { Search, X } from "@/components/icons";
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

type ShortcutGroup = keyof typeof SHORTCUT_GROUPS;
type KeyNames = { command: string; shift: string; control: string };

/** Text a shortcut is found by: its label and its keys as shown on this platform. */
function searchText(label: string, keys: string[], names: KeyNames) {
  const spoken = keys.map((key) =>
    key === "⌘" ? names.command : key === "Shift" ? `Shift ${names.shift}` : key === "Ctrl" ? `Ctrl ${names.control}` : key);
  return [label, keys.join("+"), keys.join(" "), spoken.join(" ")].join(" ");
}

export function ShortcutsSection() {
  const t = useTranslations("Shortcuts");
  const platform = useShortcutPlatform();
  const [query, setQuery] = useState("");
  const input = useRef<HTMLInputElement>(null);
  const names: KeyNames = { command: t("commandKey"), shift: t("shiftKey"), control: t("controlKey") };
  const filtering = !!query.trim();
  const matches = (label: string, keys: string[]) => !filtering || matchesQuery(searchText(label, keys, names), query);
  const groups = (Object.keys(SHORTCUT_GROUPS) as ShortcutGroup[]).map((group) => ({
    group,
    ids: (Object.keys(SHORTCUT_GROUPS[group]) as ShortcutId[]).filter((id) => matches(t(id), shortcutKeys(id, platform))),
  }));
  const helpVisible = matches(t("show_shortcuts"), ["?"]);
  const count = groups.reduce((total, { ids }) => total + ids.length, 0) + (helpVisible ? 1 : 0);
  const clear = () => { setQuery(""); input.current?.focus(); };

  return (
    <div className="flex min-w-0 flex-col gap-4">
      <p className="text-sm text-muted-foreground">{t("platform", { system: t(`systems.${platform}`) })}</p>
      <div className="relative">
        <Search size={15} aria-hidden className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
        <Input ref={input} type="search" value={query} autoComplete="off" aria-label={t("filter_label")} placeholder={t("filter_placeholder")}
          className="h-8 bg-elevated px-9 text-[13px] [&::-webkit-search-cancel-button]:hidden"
          onChange={(event) => setQuery(event.target.value)}
          onKeyDown={(event) => {
            // Esc clears the filter first; a second Esc closes the dialog.
            if (event.key === "Escape" && query && !event.nativeEvent.isComposing) {
              event.preventDefault();
              event.stopPropagation();
              setQuery("");
            }
          }} />
        {query && <button type="button" aria-label={t("filter_clear")} onClick={clear}
          className="absolute top-0.5 right-1 grid size-7 place-items-center rounded-md hover:bg-surface-hover"><X size={14} /></button>}
      </div>
      <p role="status" aria-live="polite" className={filtering ? "-mt-2 text-xs text-muted-foreground" : "sr-only"}>
        {filtering ? t("filter_count", { count }) : ""}
      </p>
      {helpVisible && <div className="flex items-center justify-between gap-4 text-sm">
        <span className="min-w-0">{t("show_shortcuts")}</span><Kbd>?</Kbd>
      </div>}
      {groups.filter(({ ids }) => ids.length).map(({ group, ids }) => (
        <section key={group}>
          <h3 className="mb-2 text-sm font-medium text-foreground">{t(`groups.${group}`)}</h3>
          <ul className="overflow-hidden rounded-md border border-divider bg-panel">
            {ids.map((id) => <ShortcutRow key={id} id={id} label={t(id)} platform={platform} command={names.command} />)}
          </ul>
        </section>
      ))}
      {!count && <div className="rounded-md border border-dashed border-divider px-4 py-6 text-center text-sm text-muted-foreground">
        <p className="break-words">{t("filter_empty", { query: query.trim() })}</p>
        <button type="button" onClick={clear} className="mt-2 text-foreground underline underline-offset-2">{t("filter_clear")}</button>
      </div>}
    </div>
  );
}

function ShortcutRow({ id, label, platform, command }: { id: ShortcutId; label: string; platform: ShortcutPlatform; command: string }) {
  const keys = shortcutKeys(id, platform);
  return (
    <li className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1.5 border-b border-divider px-4 py-2.5 last:border-b-0">
      <span className="min-w-0 flex-1 basis-48 text-sm text-foreground">{label}</span>
      <kbd className="flex shrink-0 gap-1" aria-label={keys.map((key) => key === "⌘" ? command : key).join(" + ")}>
        {keys.map((key) => <Kbd key={key}>{key}</Kbd>)}
      </kbd>
    </li>
  );
}
