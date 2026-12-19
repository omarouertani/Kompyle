"use client";

import { ColorPicker } from "./ColorPicker";

import { useState } from "react";
import { useTranslations } from "next-intl";
import { normalizeColor } from "@/lib/cv-colors";
import { cn } from "@/lib/utils";

export function ColorField({ label, value, colors, onChange }: {
  label: string; value: string; colors: string[]; onChange: (value: string) => void;
}) {
  const t = useTranslations("Theme");
  const [expanded, setExpanded] = useState(false);
  const [draft, setDraft] = useState<string | null>(null);
  const commit = () => {
    const color = draft && normalizeColor(draft);
    if (color && color !== value) onChange(color);
    setDraft(null);
  };
  return (
    <div role="group" aria-label={label} className="space-y-1">
      <div className="flex items-center justify-between gap-1">
        <button type="button" className="flex min-h-8 items-center gap-2 text-[13px] font-medium hover:text-primary"
          aria-expanded={expanded} onClick={() => setExpanded(!expanded)}>
          <span aria-hidden className={cn("size-2 rotate-[-45deg] border-r border-b border-current", expanded && "rotate-45")} />
          {label}
        </button>
        <div className="flex items-center gap-1 rounded-md border border-divider bg-background px-1">
          <ColorPicker value={value} label={label + " · " + t("pick_color")} onPick={onChange} />
          <input type="text" aria-label={label + " HEX"} spellCheck={false} value={draft ?? value}
            className="h-7 w-16 rounded-sm font-mono text-xs"
            onFocus={e => e.target.select()} onChange={e => setDraft(e.target.value)} onBlur={commit}
            onKeyDown={e => {
              if (e.key === "Enter") e.currentTarget.blur();
              if (e.key === "Escape") { e.preventDefault(); setDraft(null); }
            }} />
        </div>
      </div>
      {expanded && <div className="grid grid-cols-8 gap-1">
        {colors.slice(0, 8).map(color => (
          <button key={color} type="button" title={color} aria-label={label + " " + color}
            aria-pressed={value.toLowerCase() === color} onClick={() => onChange(color)}
            className={cn("color-swatch h-7 rounded-md border border-black/15 hover:scale-105",
              value.toLowerCase() === color && "border-2 border-foreground")}
            style={{ backgroundColor: color }} />
        ))}
      </div>}
    </div>
  );
}
