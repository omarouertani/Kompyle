"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import type { CVData, CVTextStyle, CVTextStyleRole, CVTheme } from "@/types/cv";
import { Minus, Plus, RotateCcw, RemoveFormatting } from "@/components/icons";
import { clearInlineFormatting, setTextStyle, TEXT_STYLE_ROLES, textStyleOf } from "@/lib/cv-text-styles";
import { cn } from "@/lib/utils";

const HEX_RE = /^#[0-9a-f]{6}$/i;

/** Look of each kind of text in the templates, shown while no style is set. */
function templateLook(theme: CVTheme, role: CVTextStyleRole) {
  const base = theme.fontSize ?? 10;
  switch (role) {
    case "sectionHeading":
      return { size: theme.headingSize ?? 12, uppercase: true, italic: false, color: theme.primaryColor || "#1a1a1a" };
    case "jobTitle":
      return { size: base + 0.5, uppercase: false, italic: false, color: theme.textColor || "#27272a" };
    case "date":
      return { size: base - 1.5, uppercase: false, italic: false, color: "#555555" };
    default:
      return { size: base, uppercase: false, italic: false, color: theme.textColor || "#27272a" };
  }
}

const segment = (active: boolean) =>
  cn(
    "h-6 flex-1 rounded-md px-1.5 text-[10px] font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
    active ? "bg-selected text-foreground" : "text-muted-foreground hover:bg-muted hover:text-foreground",
  );

interface TextStylesSectionProps {
  theme: CVTheme;
  onThemeChange: (updates: Partial<CVTheme>, opts?: { reflow?: boolean }) => void;
  /** With the CV: offers to remove inline formatting so the style shows everywhere. */
  data?: CVData;
  onDataChange?: (data: CVData) => void;
}

/**
 * Theme panel › Styles: one reusable style per kind of text (section
 * headings, job titles, dates, body). Formatting applied to a selection keeps
 * precedence; "Remove inline formatting" clears it for one kind of text.
 */
export function TextStylesSection({ theme, onThemeChange, data, onDataChange }: TextStylesSectionProps) {
  const t = useTranslations("Theme");
  const [role, setRole] = useState<CVTextStyleRole>("sectionHeading");
  const style: CVTextStyle = textStyleOf(theme, role) ?? {};
  const look = templateLook(theme, role);
  const size = style.size ?? look.size;
  const italic = style.italic ?? look.italic;
  const uppercase = style.uppercase ?? look.uppercase;
  const color = style.color ?? look.color;

  const update = (patch: Partial<CVTextStyle> | null, reflow = true) =>
    onThemeChange({ textStyles: setTextStyle(theme, role, patch).textStyles }, { reflow });

  const weights: Array<{ id: CVTextStyle["weight"]; label: string }> = [
    { id: undefined, label: t("style_weight_template") },
    { id: "normal", label: t("style_weight_normal") },
    { id: "semibold", label: t("style_weight_semibold") },
    { id: "bold", label: t("style_weight_bold") },
  ];

  return (
    <div className="flex flex-col gap-3">
      <p className="text-[10px] leading-snug text-muted-foreground">{t("styles_hint")}</p>

      <div role="group" aria-label={t("style_role_label")} className="grid grid-cols-2 gap-1">
        {TEXT_STYLE_ROLES.map((r) => (
          <button
            key={r}
            type="button"
            aria-pressed={role === r}
            onClick={() => setRole(r)}
            className={cn(
              "relative h-7 rounded-md border px-2 text-left text-[11px] font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
              role === r ? "border-primary/50 bg-primary/10 text-foreground" : "border-border/70 text-muted-foreground hover:text-foreground",
            )}
          >
            {t(`style_role_${r}`)}
            {textStyleOf(theme, r) && (
              <span aria-label={t("style_customized")} title={t("style_customized")} className="absolute right-1.5 top-1/2 size-1.5 -translate-y-1/2 rounded-full bg-primary" />
            )}
          </button>
        ))}
      </div>

      {/* Weight */}
      <div className="flex flex-col gap-1">
        <span className="text-[10px] font-semibold uppercase tracking-wide text-muted-foreground">{t("style_weight")}</span>
        <div role="group" aria-label={t("style_weight")} className="flex gap-0.5 rounded-lg border border-border/70 p-0.5">
          {weights.map((w) => (
            <button key={w.label} type="button" aria-pressed={style.weight === w.id} onClick={() => update({ weight: w.id })} className={segment(style.weight === w.id)}>
              {w.label}
            </button>
          ))}
        </div>
      </div>

      {/* Italic + capitals */}
      <div className="flex gap-1.5">
        <button type="button" aria-pressed={italic} onClick={() => update({ italic: !italic })} className={cn(segment(italic), "border border-border/70 italic")}>
          {t("style_italic")}
        </button>
        <button type="button" aria-pressed={uppercase} onClick={() => update({ uppercase: !uppercase })} className={cn(segment(uppercase), "border border-border/70 uppercase")}>
          {t("style_uppercase")}
        </button>
      </div>

      {/* Size + colour */}
      <div className="flex items-end gap-3">
        <div className="flex flex-col gap-1">
          <span className="text-[10px] font-semibold uppercase tracking-wide text-muted-foreground">{t("style_size")}</span>
          <div className="flex items-center gap-0.5 rounded-lg border border-border/70 p-0.5">
            <button type="button" aria-label={t("style_size_smaller")} title={t("style_size_smaller")} onClick={() => update({ size: Math.max(6, size - 0.5) })} className="flex size-6 items-center justify-center rounded hover:bg-muted">
              <Minus size={11} />
            </button>
            <span aria-live="polite" className={cn("min-w-11 text-center text-[11px] font-semibold tabular-nums", style.size === undefined && "text-muted-foreground")}>
              {size} pt
            </span>
            <button type="button" aria-label={t("style_size_larger")} title={t("style_size_larger")} onClick={() => update({ size: Math.min(30, size + 0.5) })} className="flex size-6 items-center justify-center rounded hover:bg-muted">
              <Plus size={11} />
            </button>
          </div>
        </div>
        <label className="flex flex-col gap-1">
          <span className="text-[10px] font-semibold uppercase tracking-wide text-muted-foreground">{t("style_color")}</span>
          <span className="flex h-8 items-center gap-1.5">
            <input
              type="color"
              value={HEX_RE.test(color) ? color : "#000000"}
              onChange={(e) => update({ color: e.target.value }, false)}
              aria-label={t("style_color")}
              className="size-7 cursor-pointer rounded-md border border-border/70 bg-transparent p-0.5"
            />
            {style.color && (
              <button type="button" onClick={() => update({ color: undefined }, false)} className="text-[10px] text-muted-foreground underline-offset-2 hover:text-foreground hover:underline">
                {t("style_color_template")}
              </button>
            )}
          </span>
        </label>
      </div>

      <div className="flex flex-wrap gap-1.5">
        <button
          type="button"
          disabled={!textStyleOf(theme, role)}
          onClick={() => update(null)}
          className="inline-flex h-7 items-center gap-1.5 rounded-md border border-border/70 px-2 text-[11px] font-medium hover:bg-muted disabled:cursor-not-allowed disabled:opacity-40"
        >
          <RotateCcw size={11} />
          {t("style_reset")}
        </button>
        {data && onDataChange && (
          <button
            type="button"
            title={t("style_clear_inline_hint")}
            onClick={() => {
              onDataChange(clearInlineFormatting(data, role));
              onThemeChange({}, { reflow: true });
            }}
            className="inline-flex h-7 items-center gap-1.5 rounded-md border border-border/70 px-2 text-[11px] font-medium hover:bg-muted"
          >
            <RemoveFormatting size={11} />
            {t("style_clear_inline")}
          </button>
        )}
      </div>
    </div>
  );
}
