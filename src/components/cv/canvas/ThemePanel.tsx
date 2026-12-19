"use client";

import React, { useState } from "react";
import type { CVData, CVTheme, CVFontFamily, PhotoShape, SkillMode } from "@/types/cv";
import { TextStylesSection } from "./TextStylesSection";
import { Button } from "@/components/ui/button";
import { Palette, Check, AlignLeft, Tags, BarChart3, X } from "@/components/icons";
import { useTranslations } from "next-intl";
import { cn } from "@/lib/utils";
import { PHOTO_BORDER_WIDTHS, DEFAULT_PHOTO_BORDER_WIDTH } from "@/lib/photo-frame";
import { ITEM_SEPARATORS, separatorSpec } from "@/lib/item-separator";

import { FONT_FAMILIES } from "@/lib/cv-fonts";
import { contrastRatio, palettes, recentWith, swatches } from "@/lib/cv-colors";
import { TemplateThumbnail } from "../TemplateThumbnail";
import { isCollectionTemplate } from "@/lib/cv-templates";
import { PAGE_SIZES, PAGINATION_MARGINS, paginationMargin, type PageSizeId } from "@/lib/page-size";
import { ColorField } from "./ColorField";

/** Mode d'affichage des compétences — chaque mode a sa propre vignette visuelle. */
const SKILL_MODES: Array<{ value: SkillMode; label: string; icon: React.ElementType }> = [
  { value: "text", label: "skill_text", icon: AlignLeft },
  { value: "tags", label: "skill_tags", icon: Tags },
  { value: "bars", label: "skill_bars", icon: BarChart3 },
];

/** Formes de photo proposées (vignette = carré aux coins arrondis en CSS). */
const PHOTO_SHAPE_OPTIONS: Array<{ value: PhotoShape; label: string; radius: string }> = [
  { value: "circle", label: "shape_circle", radius: "9999px" },
  { value: "rounded", label: "shape_rounded", radius: "6px" },
  { value: "square", label: "shape_square", radius: "0" },
];

function SliderField({
  label,
  value,
  unit,
  min,
  max,
  step,
  onChange,
  onCommit,
}: {
  label: string;
  value: number;
  unit?: string;
  min: number;
  max: number;
  step: number;
  onChange: (v: number) => void;
  /** Appelé au relâchement du slider (déclenche le réalignement). */
  onCommit?: () => void;
}) {
  return (
    <div className="flex flex-col gap-2">
      <div className="flex justify-between items-center text-xs font-semibold text-muted-foreground uppercase tracking-wide">
        <span>{label}</span>
        <span className="font-mono text-xs font-bold text-foreground tabular-nums px-1.5 py-0.5 rounded bg-muted/60">
          {value}
          {unit ? ` ${unit}` : ""}
        </span>
      </div>
      <input
        type="range"
        aria-label={label}
        min={min}
        max={max}
        step={step}
        value={value}
        onChange={(e) => onChange(Number(e.target.value))}
        onPointerUp={onCommit}
        onKeyUp={onCommit}
        className="slider-premium w-full"
      />
    </div>
  );
}

/** Petite section avec titre discret pour structurer le popover. */
function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div className="flex flex-col gap-2.5">
      <span className="text-xs font-bold text-foreground/80 uppercase tracking-widest">{title}</span>
      {children}
    </div>
  );
}

interface ThemePanelProps {
  children?: React.ReactNode;
  template: string;
  pageSize: PageSizeId;
  onPageLayout: (patch: { pageSize?: PageSizeId; paginationMarginPt?: number }) => void;
  selection?: string;
  photoSelected?: boolean;
  theme: CVTheme;
  /** `reflow: true` quand le changement affecte les dimensions → réaligner. */
  onThemeChange: (updates: Partial<CVTheme>, opts?: { reflow?: boolean }) => void;
  onRealign: () => void;
  onClose: () => void;
  /** The CV (Styles › remove inline formatting). */
  data?: CVData;
  onDataChange?: (data: CVData) => void;
}

/** Bouton "Thème" de la toolbar canvas + popover de personnalisation
 *  (presets, couleurs, police, compétences, tailles, espacements). */
export function ThemePanel({ template, pageSize, onPageLayout, children, selection, photoSelected, theme, onThemeChange, data, onDataChange, onRealign, onClose }: ThemePanelProps) {
  const t = useTranslations("Theme");
  const preview = useTranslations("CVPreview");
  const tools = useTranslations("Canvas");
  const [tab, setTab] = useState<"colors" | "type_tab" | "layout_tab">(photoSelected ? "layout_tab" : "colors");
  const accent = theme.primaryColor ?? "#1a1a1a";
  const text = theme.textColor ?? "#27272a";
  const page = theme.pageBg ?? "#ffffff";
  const inks = swatches(...(theme.brandColors ?? []).slice(0, 2), ...(theme.recentColors ?? []).slice(0, 2),
    ...palettes.map(p => p.primaryColor), "#075968", "#475569");
  const pick = (key: "primaryColor" | "textColor" | "pageBg" | "photoBorderColor") => (color: string) =>
    onThemeChange({ [key]: color, recentColors: recentWith(theme, color) });
  const visible = (id: string) => data?.layout?.pages.some(p => p.main.includes(id) || p.sidebar.includes(id));
  const hasSkills = visible("skills") && !!data?.skills.length;
  const hasEntries = visible("experience") && (data?.experiences.length ?? 0) > 1;
  const activeFont = theme.fontFamily ?? "sans";
  const activeSkillMode = theme.skillMode ?? "text";

  return (
    <aside data-canvas-toolbar id="canvas-theme-inspector" aria-label={t("heading")} className="w-[min(300px,46%)] max-[760px]:absolute max-[760px]:inset-y-0 max-[760px]:right-0 max-[760px]:z-30 max-[760px]:w-[min(300px,100%)] shrink-0 overflow-y-auto border-l border-divider bg-chrome p-4 scrollbar-thin"
      onKeyDown={(event) => {
        if (event.key === "Escape" && !event.defaultPrevented) {
          event.preventDefault();
          onClose();
        }
      }}>
      <div className="flex flex-col gap-4">
          {/* En-tête */}
          <div className="flex items-center gap-2 -mb-1">
            <span className="flex items-center text-muted-foreground">
              <Palette size={13} />
            </span>
            <h2 tabIndex={-1} className="min-w-0 flex-1 text-sm font-semibold text-foreground outline-none">{selection || t("heading")}</h2>
            <button type="button" aria-label={t("close_inspector")} title={t("close_inspector")} onClick={onClose}
              className="inline-flex size-8 shrink-0 items-center justify-center rounded-md text-muted-foreground hover:bg-muted"><X size={15} /></button>
          </div>

          {children}
          {selection && <h3 className="border-t border-divider pt-4 text-sm font-semibold">{t("heading")}</h3>}
          <div role="group" aria-label={t("heading")} className="grid grid-cols-3 rounded-lg border border-divider bg-muted/40 p-0.5">
            {(["colors", "type_tab", "layout_tab"] as const).map(id =>
              <button type="button" key={id} aria-pressed={tab === id} onClick={() => setTab(id)}
                className={cn("h-8 rounded-md text-xs font-medium",
                  tab === id ? "bg-selected text-primary" : "text-muted-foreground hover:text-foreground")}>
                {t(id)}
              </button>)}
          </div>
          {tab === "colors" && <>
            {!selection && isCollectionTemplate(template) && (
              <div className="flex items-center gap-3 rounded-xl bg-panel p-3">
                <TemplateThumbnail templateId={template} documentLabel={data?.personalInfo.name} className="w-10 rounded-sm shadow-sm" />
                <div>
                  <div className="text-xs text-muted-foreground">{preview("label_template")}</div>
                  <div className="text-sm font-semibold">{preview("template_" + template)}</div>
                </div>
              </div>
            )}
            <details>
              <summary className="mb-2 cursor-pointer text-[13px] font-medium">{t("palettes")}</summary>
              <div className="grid grid-cols-3 gap-1.5">
                {palettes.map(({ name, primaryColor, textColor, pageBg }) => {
                  const active = accent === primaryColor && text === textColor && page === pageBg;
                  return (
                    <button type="button" key={name} title={t(name)} aria-label={t(name)} aria-pressed={active}
                      className={cn("relative rounded-lg border border-divider p-2 hover:border-primary",
                        active && "border-primary")} style={{ backgroundColor: pageBg }}
                      onClick={() => onThemeChange({ primaryColor, textColor, pageBg })}>
                      <span className="flex items-center gap-2" aria-hidden>
                        <span className="text-lg font-bold" style={{ color: primaryColor }}>Aa</span>
                        <span className="flex flex-1 flex-col gap-1">
                          <span className="h-1 rounded" style={{ backgroundColor: primaryColor }} />
                          <span className="h-0.5 w-3/4 rounded" style={{ backgroundColor: textColor }} />
                        </span>
                      </span>
                      {active && <Check size={14} className="absolute -right-1 -top-1 rounded-full bg-primary p-0.5 text-primary-foreground" />}
                    </button>
                  );
                })}
              </div>
            </details>
            <ColorField label={t("accent")} value={accent} colors={inks} onChange={pick("primaryColor")} />
            <ColorField label={t("text")} value={text} colors={swatches("#18181b", "#334155", ...inks)} onChange={pick("textColor")} />
            <ColorField label={t("page_bg")} value={page} colors={swatches("#ffffff", "#f4f4f5", "#f1f5fa", ...palettes.map(p => p.pageBg), "#fff8ee")} onChange={pick("pageBg")} />
            {Math.min(contrastRatio(text, page), contrastRatio(accent, page)) < 4.5 &&
              <p role="status" className="rounded-lg border border-divider bg-muted p-2 text-xs">{t("low_contrast")}</p>}
          </>}

          {tab === "type_tab" && <>
            <Section title={t("font")}>
              <div className="grid grid-cols-4 gap-1.5">
                {(Object.entries(FONT_FAMILIES) as Array<[CVFontFamily, { label: string; stack: string }]>).map(([key, font]) => (
                  <button
                    key={key}
                    type="button"
                    aria-pressed={activeFont === key}
                    onClick={() => onThemeChange({ fontFamily: key }, { reflow: true })}
                    className={cn(
                      "flex flex-col items-center gap-1 px-1 py-2 rounded-xl border transition-colors",
                      activeFont === key ? "border-primary bg-selected text-foreground" : "border-border/60 bg-card hover:border-border hover:bg-muted/40 text-muted-foreground"
                    )}
                  >
                    <span className="text-base leading-none" style={{ fontFamily: font.stack }}>Aa</span>
                    <span className="text-xs font-medium">{font.label}</span>
                  </button>
                ))}
              </div>
            </Section>

          {/* Reusable styles per kind of text */}
          <Section title={t("styles")}>
            <TextStylesSection theme={theme} onThemeChange={onThemeChange} data={data} onDataChange={onDataChange} />
          </Section>

          </>}
          {tab === "layout_tab" && <>
            <div className="flex items-center justify-between gap-2">
              <span className="text-[13px] font-medium">{t("paper_size")}</span>
              <div className="flex gap-1 rounded-lg bg-panel p-1">
                {Object.values(PAGE_SIZES).map(({ id }) => (
                  <Button key={id} size="xs" variant={id === pageSize ? "secondary" : "ghost"}
                    aria-pressed={id === pageSize} onClick={() => { if (id !== pageSize) onPageLayout({ pageSize: id }); }}>{id}</Button>
                ))}
              </div>
            </div>
            <fieldset className="space-y-1.5">
              <legend className="text-[13px] font-medium">{t("page_margin")}</legend>
              <div className="flex gap-1 rounded-lg bg-panel p-1">
                {PAGINATION_MARGINS.map(value => {
                  const selected = paginationMargin(data?.layout) === value;
                  return <Button type="button" key={value} size="xs" className="flex-1" variant={selected ? "secondary" : "ghost"}
                    aria-pressed={selected} onClick={() => { if (!selected) onPageLayout({ paginationMarginPt: value }); }}>
                    {t("margin_points", { value })}
                  </Button>;
                })}
              </div>
              <p className="text-xs leading-relaxed text-muted-foreground">{t("page_margin_help")}</p>
            </fieldset>
            <div className="space-y-1.5">
              <Button type="button" variant="outline" size="sm" className="w-full" onClick={onRealign}>
                {tools("menu_realign")}
              </Button>
              <p className="text-xs leading-relaxed text-muted-foreground">{tools("realign_tooltip")}</p>
            </div>
          {data?.personalInfo.photo && <Section title={t("photo")}>
            <div className="flex flex-col gap-3">
              <div className="grid grid-cols-3 gap-2">
                {PHOTO_SHAPE_OPTIONS.map(({ value, label, radius }) => {
                  const active = (theme.photoShape ?? "circle") === value;
                  return (
                    <button
                      key={value}
                      type="button"
                      aria-pressed={active}
                      onClick={() => onThemeChange({ photoShape: value })}
                      className={cn(
                        "flex flex-col items-center gap-1.5 px-1 py-2.5 rounded-xl border transition-colors",
                        active ? "border-primary bg-selected text-foreground" : "border-border/60 bg-card hover:border-border hover:bg-muted/40 text-muted-foreground"
                      )}
                      title={t(label)}
                    >
                      <span className={cn("size-6 border-2", active ? "border-primary bg-primary/10" : "border-muted-foreground/50 bg-muted/60")} style={{ borderRadius: radius }} />
                      <span className="text-xs font-medium">{t(label)}</span>
                    </button>
                  );
                })}
              </div>
              <div className="flex flex-col gap-1.5">
                <span className="text-xs font-semibold text-muted-foreground uppercase tracking-wide">{t("border")}</span>
                <div className="flex gap-1">
                  {PHOTO_BORDER_WIDTHS.map((w) => {
                    const active = (theme.photoBorderWidth ?? DEFAULT_PHOTO_BORDER_WIDTH) === w;
                    return (
                      <button
                        key={w}
                        type="button"
                        aria-pressed={active}
                        onClick={() => onThemeChange({ photoBorderWidth: w })}
                        className={cn(
                          "h-7 flex-1 rounded-md border text-xs font-mono transition-colors",
                          active ? "border-primary bg-primary/10 text-foreground" : "border-border/60 hover:bg-muted/60 text-muted-foreground"
                        )}
                      >
                        {w === 0 ? t("border_none") : `${w} pt`}
                      </button>
                    );
                  })}
                </div>
              </div>
              {(theme.photoBorderWidth ?? DEFAULT_PHOTO_BORDER_WIDTH) > 0 && <ColorField
                label={t("border_color")}
                value={theme.photoBorderColor || theme.primaryColor || "#1a1a1a"}
                colors={inks}
                onChange={pick("photoBorderColor")}
              />}
            </div>
          </Section>}
          <Section title={t("dimensions")}>
            <div className="flex flex-col gap-4">
              <SliderField
                label={t("font_size")}
                value={theme.fontSize ?? 10}
                unit="pt"
                min={8}
                max={14}
                step={0.5}
                onChange={(v) => onThemeChange({ fontSize: v })}
                onCommit={() => onThemeChange({}, { reflow: true })}
              />
              <SliderField
                label={t("heading_size")}
                value={theme.textStyles?.sectionHeading?.size ?? theme.headingSize ?? 12}
                unit="pt"
                min={theme.textStyles?.sectionHeading?.size !== undefined ? 6 : 9}
                max={theme.textStyles?.sectionHeading?.size !== undefined ? 30 : 18}
                step={0.5}
                onChange={(v) => onThemeChange(theme.textStyles?.sectionHeading?.size !== undefined
                  ? { textStyles: { ...theme.textStyles, sectionHeading: { ...theme.textStyles.sectionHeading, size: v } } }
                  : { headingSize: v })}
                onCommit={() => onThemeChange({}, { reflow: true })}
              />
              <SliderField
                label={t("section_spacing")}
                value={theme.sectionMargin ?? 8}
                unit="pt"
                min={2}
                max={24}
                step={1}
                onChange={(v) => onThemeChange({ sectionMargin: v })}
                onCommit={() => onThemeChange({}, { reflow: true })}
              />
              <SliderField
                label={t("line_height")}
                value={theme.lineHeight ?? 1.15}
                min={1.0}
                max={1.6}
                step={0.05}
                onChange={(v) => onThemeChange({ lineHeight: v })}
                onCommit={() => onThemeChange({}, { reflow: true })}
              />
            </div>
          </Section>
          {/* Compétences — vignettes illustrées plutôt que boutons texte */}
          {(hasSkills || hasEntries) && <details className="space-y-4">
            <summary className="cursor-pointer text-[13px] font-medium">{t("advanced_layout")}</summary>
          {hasSkills && <Section title={t("skill_style")}>
            <div className="grid grid-cols-3 gap-2">
              {SKILL_MODES.map(({ value, label, icon: Icon }) => {
                const active = activeSkillMode === value;
                return (
                  <button
                    key={value}
                    type="button"
                    aria-pressed={active}
                    onClick={() => onThemeChange({ skillMode: value }, { reflow: true })}
                    className={cn(
                      "flex flex-col items-center gap-1.5 px-1 py-2.5 rounded-xl border transition-colors",
                      active ? "border-primary bg-selected text-foreground" : "border-border/60 bg-card hover:border-border hover:bg-muted/40 text-muted-foreground"
                    )}
                    title={t(label)}
                  >
                    {/* Mini illustration du rendu */}
                    <span className={cn("flex items-center justify-center size-7 rounded-lg", active ? "bg-primary/10 text-primary" : "bg-muted/60")}>
                      <Icon size={15} />
                    </span>
                    <span className="text-xs font-medium">{t(label)}</span>
                  </button>
                );
              })}
            </div>
          </Section>}



          {/* Séparateur entre expériences (optionnel, purement graphique) */}
          {hasEntries && <Section title={t("separator")}>
            <div className="flex flex-col gap-2">
              <div className="grid grid-cols-3 gap-2">
                {ITEM_SEPARATORS.map((value) => {
                  const active = (theme.itemSeparator ?? "none") === value;
                  const spec = separatorSpec({ ...theme, itemSeparator: value }, "#1f2d3d");
                  const line = spec && {
                    width: spec.width === "100%" ? "100%" : 14,
                    borderTop: `${Math.max(1, spec.thickness * 1.5)}px ${spec.style} ${spec.color}`,
                  };
                  return (
                    <button
                      key={value}
                      type="button"
                      aria-pressed={active}
                      onClick={() => onThemeChange({ itemSeparator: value }, { reflow: true })}
                      className={cn(
                        "flex flex-col items-center gap-1.5 px-2 py-2.5 rounded-xl border transition-colors",
                        active ? "border-primary bg-selected text-foreground" : "border-border/60 bg-card hover:border-border hover:bg-muted/40 text-muted-foreground"
                      )}
                      title={t(`sep_${value}`)}
                    >
                      <span className="flex h-6 w-full flex-col justify-center gap-[2px] rounded-md bg-paper px-1.5">
                        {line ? (
                          <>
                            <span className="block" style={line} />
                            {spec.double && <span className="block" style={line} />}
                          </>
                        ) : (
                          <span className="block text-center text-xs text-paper-muted">—</span>
                        )}
                      </span>
                      <span className="text-xs font-medium">{t(`sep_${value}`)}</span>
                    </button>
                  );
                })}
              </div>
              <span className="text-xs text-muted-foreground">{t("separator_hint")}</span>
            </div>
          </Section>}
          </details>}

          </>}
      </div>
    </aside>
  );
}
