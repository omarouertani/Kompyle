"use client";

import { useRef, useState } from "react";
import { useTranslations } from "next-intl";
import { ChevronDown } from "@/components/icons";
import { Popover, PopoverContent } from "@/components/ui/popover";
import { Input } from "@/components/ui/input";
import { useDismiss } from "@/hooks/use-dismiss";
import { FONT_FAMILIES } from "@/lib/cv-fonts";
import type { CVFontFamily } from "@/types/cv";
import { cn } from "@/lib/utils";

export function FontFamilyPicker({
  value,
  recent = [],
  title,
  onChange,
}: {
  value?: CVFontFamily;
  title?: string;
  /** Polices récemment utilisées (affichées en tête). */
  recent?: CVFontFamily[];
  onChange: (f: CVFontFamily) => void;
}) {
  const t = useTranslations("Canvas");
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const stack = value && FONT_FAMILIES[value].stack;
  const label = value ? FONT_FAMILIES[value].label : "Aa";

  const all = Object.keys(FONT_FAMILIES) as CVFontFamily[];
  const q = query.trim().toLowerCase();
  const matches = q ? all.filter((k) => FONT_FAMILIES[k].label.toLowerCase().includes(q) || k.includes(q)) : all;
  // Récentes en tête (hors recherche) ; jamais en double dans la liste complète.
  const recentKeys = q ? [] : recent.filter((k) => k in FONT_FAMILIES);
  const rest = matches.filter((k) => !recentKeys.includes(k));

  const close = () => { setOpen(false); setQuery(""); };
  const pick = (k: CVFontFamily) => { onChange(k); close(); };
  const trigger = useRef<HTMLButtonElement>(null);
  const popup = useRef<HTMLDivElement>(null);
  const search = useRef<HTMLInputElement>(null);
  useDismiss(open, close, trigger, popup);

  const renderItem = (key: CVFontFamily) => (
    <button
      key={key}
      type="button"
      onClick={() => pick(key)}
      onMouseDown={(e) => e.preventDefault()}
      className={cn(
        "w-full px-2 py-1.5 rounded-md text-left text-xs transition-colors flex items-center justify-between",
        value === key ? "bg-primary/10 text-primary font-semibold" : "text-foreground hover:bg-primary/10",
      )}
      style={{ fontFamily: FONT_FAMILIES[key].stack }}
    >
      <span>{FONT_FAMILIES[key].label}</span>
      <span className="text-muted-foreground text-xs">Aa</span>
    </button>
  );

  return (
    <Popover.Root open={open} onOpenChange={next => next ? setOpen(true) : close()}>
      <Popover.Trigger ref={trigger}
        onMouseDown={(e) => e.preventDefault()}
        aria-label={title ?? t("format_font")}
        className="h-6 px-1.5 flex items-center gap-1 rounded hover:bg-muted text-foreground text-xs"
        style={{ fontFamily: stack }}
      >
        <span className="truncate">{label}</span>
        <ChevronDown size={11} className="text-muted-foreground shrink-0" />
      </Popover.Trigger>
      <PopoverContent ref={popup} initialFocus={search} data-canvas-toolbar aria-label={title ?? t("format_font")} className="w-48 p-1">
            <Input ref={search} aria-label={t("font_search")} type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && matches[0]) { e.preventDefault(); pick(recentKeys[0] ?? matches[0]); }
              }}
              placeholder={t("font_search")}
              className="mb-1 h-7 w-full px-2 rounded-md border border-border/70 bg-background text-xs"
            />
            <div className="max-h-72 overflow-y-auto">
              {recentKeys.length > 0 && (
                <>
                  <div className="px-2 pt-1 pb-0.5 text-xs font-semibold uppercase tracking-wide text-muted-foreground">{t("font_recent")}</div>
                  {recentKeys.map(renderItem)}
                  <div className="my-1 h-px bg-border/60" />
                </>
              )}
              {rest.map(renderItem)}
              {matches.length === 0 && (
                <div className="px-2 py-2 text-xs text-muted-foreground">{t("font_none")}</div>
              )}
            </div>
      </PopoverContent>
    </Popover.Root>
  );
}
