"use client";

import React, { useRef, useState } from "react";
import { useDismiss } from "@/hooks/use-dismiss";
import type { CVData, CVTheme, CVFontFamily, PhotoShape, SkillMode } from "@/types/cv";
import { TextStylesSection } from "./TextStylesSection";
import { Palette, Check, AlignLeft, Tags, BarChart3 } from "@/components/icons";
import { useTranslations } from "next-intl";
import { cn } from "@/lib/utils";
import { toolbarPill } from "./toolbar-styles";
import { PHOTO_BORDER_WIDTHS, DEFAULT_PHOTO_BORDER_WIDTH } from "@/lib/photo-frame";
import { ITEM_SEPARATORS, separatorSpec } from "@/lib/item-separator";

const PRESETS = [
  { name: "preset_amber", primary: "#fbbf24", sidebarBg: "#f4f4f5", textColor: "#27272a" },
  { name: "preset_blue", primary: "#2563eb", sidebarBg: "#f8fafc", textColor: "#1e293b" },
  { name: "preset_green", primary: "#059669", sidebarBg: "#f0fdf4", textColor: "#0f5132" },
  { name: "preset_red", primary: "#dc2626", sidebarBg: "#fef2f2", textColor: "#7f1d1d" },
  { name: "preset_indigo", primary: "#6366f1", sidebarBg: "#eef2ff", textColor: "#312e81" },
  { name: "preset_dark", primary: "#18181b", sidebarBg: "#fafafa", textColor: "#27272a" },
];

/** Teintes rapides proposées sous chaque champ couleur. */
const QUICK_SWATCHES: Record<string, string[]> = {
  accent: ["#fbbf24", "#2563eb", "#059669", "#dc2626", "#6366f1"],
  sidebar: ["#f4f4f5", "#f8fafc", "#f0fdf4", "#fef2f2", "#eef2ff"],
  text: ["#27272a", "#1e293b", "#0f5132", "#7f1d1d", "#374151"],
  page: ["#ffffff", "#fdfcf7", "#f7f7f8", "#fbf8f1", "#f5f8fb"],
};

/** Polices disponibles sur le canvas (la clé est persistée dans theme.fontFamily). */
// Stacks alignées sur les polices PDF (src/utils/pdf-fonts.ts) pour que les
// métriques (chasse, ascendants/descendants) soient identiques canvas ↔ PDF :
//   sans  → Carlito          (PDF: Carlito ; @font-face auto-hébergé dans globals.css)
//   serif → Times New Roman  (PDF: Times-Roman, standard PDF)
//   modern → Inter           (PDF: Inter — préchargée via next/font dans le layout)
//   mono  → Courier New      (PDF: Courier, standard PDF)
export const FONT_FAMILIES: Record<CVFontFamily, { label: string; stack: string }> = {
  sans: { label: "Sans", stack: "'Carlito', sans-serif" },
  serif: { label: "Serif", stack: "'Times New Roman', Times, serif" },
  modern: { label: "Modern", stack: "var(--font-inter), 'Inter', system-ui, sans-serif" },
  mono: { label: "Mono", stack: "'Courier New', Courier, monospace" },
  // Pack pro : la pile référence la variable next/font (canvas) ET le nom
  // gstatic (repli) — identique à la famille enregistrée côté PDF.
  lato: { label: "Lato", stack: "var(--font-lato), 'Lato', sans-serif" },
  montserrat: { label: "Montserrat", stack: "var(--font-montserrat), 'Montserrat', sans-serif" },
  poppins: { label: "Poppins", stack: "var(--font-poppins), 'Poppins', sans-serif" },
  opensans: { label: "Open Sans", stack: "var(--font-opensans), 'Open Sans', sans-serif" },
  sourcesans: { label: "Source Sans", stack: "var(--font-sourcesans), 'Source Sans 3', sans-serif" },
  merriweather: { label: "Merriweather", stack: "var(--font-merriweather), 'Merriweather', serif" },
  playfair: { label: "Playfair", stack: "var(--font-serif), 'Playfair Display', serif" },
  georgia: { label: "Georgia", stack: "var(--font-gelasio), Georgia, serif" },
};

/** Noms de famille reconnus dans une pile CSS calculée → clé de police. Ordre :
 *  du plus spécifique au plus générique (aucun repli générique « sans/serif »). */
const FONT_KEY_MATCHERS: Array<[RegExp, CVFontFamily]> = [
  [/montserrat/, "montserrat"],
  [/poppins/, "poppins"],
  [/open ?sans/, "opensans"],
  [/source ?sans/, "sourcesans"],
  [/merriweather/, "merriweather"],
  [/playfair/, "playfair"],
  [/gelasio|georgia/, "georgia"],
  [/lato/, "lato"],
  [/carlito|calibri/, "sans"],
  [/times/, "serif"],
  [/(^|[^a-z])inter([^a-z]|$)/, "modern"], // aussi « __Inter_abc123 » (next/font)
  [/courier/, "mono"],
];

/** Clé de police (FONT_FAMILIES) correspondant à une pile CSS `font-family`
 *  (valeur calculée ou inline), ou null si aucune n'est reconnue. */
export function fontKeyFromStack(css: string): CVFontFamily | null {
  const s = css.toLowerCase();
  for (const [re, key] of FONT_KEY_MATCHERS) if (re.test(s)) return key;
  return null;
}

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

const HEX_RE = /^#?([0-9a-fA-F]{6})$/;

function ColorField({
  label,
  value,
  swatches,
  onChange,
}: {
  label: string;
  value: string;
  swatches: string[];
  onChange: (v: string) => void;
}) {
  const t = useTranslations("Theme");
  const [draft, setDraft] = useState(value);
  const [lastValue, setLastValue] = useState(value);
  const pickerRef = useRef<HTMLInputElement>(null);

  // Resynchronise le champ texte quand la valeur change ailleurs (preset,
  // swatch) — ajustement au rendu, pattern recommandé par la doc React.
  if (value !== lastValue) {
    setLastValue(value);
    setDraft(value);
  }

  const commitHex = (raw: string) => {
    const m = raw.trim().match(HEX_RE);
    if (m) onChange(`#${m[1].toLowerCase()}`);
    else setDraft(value);
  };

  return (
    <div className="flex flex-col gap-2">
      <span className="text-[10px] font-semibold text-muted-foreground uppercase tracking-wide">{label}</span>
      <div className="flex items-center gap-2">
        {/* Swatch cliquable → ouvre le sélecteur natif */}
        <button
          type="button"
          className="size-7 rounded-lg border border-border/70 shrink-0 cursor-pointer shadow-sm ring-1 ring-inset ring-white/20 transition-transform hover:scale-105"
          style={{ backgroundColor: value }}
          title={t("pick_color")}
          onClick={() => pickerRef.current?.click()}
        />
        <input
          ref={pickerRef}
          type="color"
          value={HEX_RE.test(value) ? value : "#000000"}
          onChange={(e) => onChange(e.target.value)}
          className="sr-only"
          tabIndex={-1}
        />
        {/* Hex inline */}
        <input
          type="text"
          value={draft}
          spellCheck={false}
          onChange={(e) => setDraft(e.target.value)}
          onBlur={(e) => commitHex(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter") commitHex((e.target as HTMLInputElement).value);
          }}
          className="w-full min-w-0 text-[10px] font-mono px-2 py-1 rounded-md border border-border/70 bg-background text-foreground outline-none focus:ring-2 focus:ring-primary/30 focus:border-primary/40 transition-all"
        />
      </div>
      {/* Teintes rapides */}
      <div className="flex gap-1.5">
        {swatches.map((c) => (
          <button
            key={c}
            type="button"
            onClick={() => onChange(c)}
            className={cn(
              "size-4 rounded-full border transition-transform hover:scale-125",
              value.toLowerCase() === c.toLowerCase() ? "border-foreground ring-2 ring-offset-1 ring-offset-popover ring-foreground/30" : "border-border/60"
            )}
            style={{ backgroundColor: c }}
            title={c}
          />
        ))}
      </div>
    </div>
  );
}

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
      <div className="flex justify-between items-center text-[10px] font-semibold text-muted-foreground uppercase tracking-wide">
        <span>{label}</span>
        <span className="font-mono text-[11px] font-bold text-foreground tabular-nums px-1.5 py-0.5 rounded bg-muted/60">
          {value}
          {unit ? ` ${unit}` : ""}
        </span>
      </div>
      <input
        type="range"
        min={min}
        max={max}
        step={step}
        value={value}
        onChange={(e) => onChange(Number(e.target.value))}
        onMouseUp={onCommit}
        onTouchEnd={onCommit}
        className="slider-premium w-full"
      />
    </div>
  );
}

/** Fonds de sidebar proposés en un clic (dont « Aucun » = transparent). */
const SIDEBAR_BG_PRESETS: Array<{ label: string; value: string }> = [
  { label: "bg_none", value: "transparent" },
  { label: "bg_light_gray", value: "#f4f4f5" },
  { label: "bg_gray", value: "#e5e7eb" },
  { label: "bg_navy", value: "#1e293b" },
  { label: "bg_slate", value: "#0f172a" },
];

/** Édition du style de la barre latérale : couleur de fond + option « aucun
 *  fond » (transparent) pour la retirer. `sidebarBg` pilote canvas ET PDF. */
function SidebarStyle({
  theme,
  onThemeChange,
}: {
  theme: CVTheme;
  onThemeChange: (updates: Partial<CVTheme>, opts?: { reflow?: boolean }) => void;
}) {
  const t = useTranslations("Theme");
  const raw = theme.sidebarBg ?? "";
  const transparent = raw === "" || raw.toLowerCase() === "transparent";
  const current = transparent ? "#f4f4f5" : raw;

  return (
    <div className="flex flex-col gap-3">
      <button
        type="button"
        onClick={() => onThemeChange({ sidebarBg: transparent ? "#f4f4f5" : "transparent" })}
        className={cn(
          "self-start text-[10px] font-semibold px-2 py-1 rounded-md border transition-colors",
          transparent
            ? "border-primary/40 bg-primary/10 text-primary hover:bg-primary/15"
            : "border-border/70 text-muted-foreground hover:text-foreground hover:bg-muted/50"
        )}
      >
        {transparent ? t("enable_bg") : t("remove_bg")}
      </button>

      {!transparent && (
        <ColorField
          label={t("bg_color")}
          value={current}
          swatches={QUICK_SWATCHES.sidebar}
          onChange={(v) => onThemeChange({ sidebarBg: v })}
        />
      )}

      <div className="flex flex-wrap gap-1.5">
        {SIDEBAR_BG_PRESETS.map((p) => {
          const active = transparent ? p.value === "transparent" : raw.toLowerCase() === p.value.toLowerCase();
          return (
            <button
              key={p.value}
              type="button"
              onClick={() => onThemeChange({ sidebarBg: p.value })}
              title={t(p.label)}
              className={cn(
                "size-6 rounded-md border transition-transform hover:scale-110 relative",
                active ? "border-foreground ring-2 ring-offset-1 ring-offset-popover ring-primary" : "border-border/60"
              )}
              style={
                p.value === "transparent"
                  ? { backgroundImage: "linear-gradient(45deg,#ddd 25%,transparent 25%,transparent 75%,#ddd 75%),linear-gradient(45deg,#ddd 25%,#fff 25%,#fff 75%,#ddd 75%)", backgroundSize: "8px 8px", backgroundPosition: "0 0,4px 4px" }
                  : { backgroundColor: p.value }
              }
            />
          );
        })}
      </div>
    </div>
  );
}

/** Petite section avec titre discret pour structurer le popover. */
function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div className="flex flex-col gap-2.5">
      <span className="text-[10px] font-bold text-foreground/80 uppercase tracking-widest">{title}</span>
      {children}
    </div>
  );
}

interface ThemePanelProps {
  theme: CVTheme;
  /** `reflow: true` quand le changement affecte les dimensions → réaligner. */
  onThemeChange: (updates: Partial<CVTheme>, opts?: { reflow?: boolean }) => void;
  /** En mode compact (toolbar Canva-style), masque les sections déplacées
   *  inline (police, taille). Le bouton garde son rôle de "presets + dimensions". */
  compact?: boolean;
  /** The CV (Styles › remove inline formatting). */
  data?: CVData;
  onDataChange?: (data: CVData) => void;
}

/** Bouton "Thème" de la toolbar canvas + popover de personnalisation
 *  (presets, couleurs, police, compétences, tailles, espacements). */
export function ThemePanel({ theme, onThemeChange, compact = false, data, onDataChange }: ThemePanelProps) {
  const t = useTranslations("Theme");
  const [open, setOpen] = useState(false);
  const panelRef = useRef<HTMLDivElement>(null);

  // Clic ailleurs ou Échap : fermeture.
  useDismiss(open, () => setOpen(false), panelRef);

  const activeFont = theme.fontFamily ?? "sans";
  const activeSkillMode = theme.skillMode ?? "text";

  return (
    <div className="relative shrink-0" ref={panelRef}>
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        className={toolbarPill(open)}
        title={t("button_title")}
      >
        <Palette size={10} />
        <span className="toolbar-pill-label">{t("button")}</span>
      </button>

      {open && (
        <div
          data-toolbar-popover
          className="absolute left-0 top-8 z-50 w-80 popover-surface p-5 flex flex-col gap-5 cursor-default select-text max-h-[76vh] overflow-y-auto scrollbar-thin"
          onMouseDown={(e) => e.stopPropagation()}
        >
          {/* En-tête */}
          <div className="flex items-center gap-2 -mb-1">
            <span className="flex size-6 items-center justify-center rounded-lg bg-primary/10 text-primary">
              <Palette size={13} />
            </span>
            <span className="text-sm font-semibold text-foreground">{t("heading")}</span>
          </div>

          {/* Presets — palettes 2 couleurs (accent + fond) */}
          <Section title={t("palettes")}>
            <div className="grid grid-cols-3 gap-2">
              {PRESETS.map((preset) => {
                const isActive =
                  (theme.primaryColor ?? "#fbbf24").toLowerCase() === preset.primary.toLowerCase() &&
                  (theme.sidebarBg ?? "#f4f4f5").toLowerCase() === preset.sidebarBg.toLowerCase();
                return (
                  <button
                    key={preset.name}
                    type="button"
                    className={cn(
                      "group relative flex flex-col gap-1.5 p-2 rounded-xl border transition-all text-left",
                      isActive ? "border-primary bg-primary/5 shadow-sm" : "border-border/60 bg-card hover:border-border hover:shadow-sm hover:-translate-y-0.5"
                    )}
                    onClick={() =>
                      onThemeChange({
                        primaryColor: preset.primary,
                        sidebarBg: preset.sidebarBg,
                        textColor: preset.textColor,
                      })
                    }
                    title={t(preset.name)}
                  >
                    <span className="flex h-7 w-full rounded-lg overflow-hidden border border-border/30 shadow-inner">
                      <span className="flex-[2]" style={{ backgroundColor: preset.primary }} />
                      <span className="flex-[3]" style={{ backgroundColor: preset.sidebarBg }} />
                    </span>
                    <span className="text-[9px] font-medium text-muted-foreground truncate leading-tight">{t(preset.name)}</span>
                    {isActive && (
                      <span className="absolute -top-1.5 -right-1.5 size-4 rounded-full bg-primary text-primary-foreground flex items-center justify-center shadow-md ring-2 ring-popover">
                        <Check size={9} strokeWidth={3.5} />
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
          </Section>

          {/* Couleurs — aération accrue entre les blocs */}
          <Section title={t("colors")}>
            <div className="grid grid-cols-2 gap-x-5 gap-y-4">
              <ColorField label={t("accent")} value={theme.primaryColor || "#fbbf24"} swatches={QUICK_SWATCHES.accent} onChange={(v) => onThemeChange({ primaryColor: v })} />
              <ColorField label={t("text")} value={theme.textColor || "#27272a"} swatches={QUICK_SWATCHES.text} onChange={(v) => onThemeChange({ textColor: v })} />
              <ColorField label={t("page_bg")} value={theme.pageBg || "#ffffff"} swatches={QUICK_SWATCHES.page} onChange={(v) => onThemeChange({ pageBg: v })} />
            </div>
          </Section>

          {/* Sidebar — fond de la barre latérale (modern / classic), avec option
              « aucun fond » (transparent) pour la retirer. Canvas + PDF synchros. */}
          <Section title={t("sidebar")}>
            <SidebarStyle theme={theme} onThemeChange={onThemeChange} />
          </Section>

          {/* Police — masquée en mode compact (déplacée inline dans la toolbar) */}
          {!compact && (
            <Section title={t("font")}>
              <div className="grid grid-cols-4 gap-1.5">
                {(Object.entries(FONT_FAMILIES) as Array<[CVFontFamily, { label: string; stack: string }]>).map(([key, font]) => (
                  <button
                    key={key}
                    type="button"
                    onClick={() => onThemeChange({ fontFamily: key }, { reflow: true })}
                    className={cn(
                      "flex flex-col items-center gap-1 px-1 py-2 rounded-xl border transition-all",
                      activeFont === key ? "border-primary bg-primary/5 text-foreground shadow-sm" : "border-border/60 bg-card hover:border-border hover:bg-muted/40 text-muted-foreground"
                    )}
                  >
                    <span className="text-base leading-none" style={{ fontFamily: font.stack }}>Aa</span>
                    <span className="text-[9px] font-medium">{font.label}</span>
                  </button>
                ))}
              </div>
            </Section>
          )}

          {/* Compétences — vignettes illustrées plutôt que boutons texte */}
          <Section title={t("skill_style")}>
            <div className="grid grid-cols-3 gap-2">
              {SKILL_MODES.map(({ value, label, icon: Icon }) => {
                const active = activeSkillMode === value;
                return (
                  <button
                    key={value}
                    type="button"
                    onClick={() => onThemeChange({ skillMode: value }, { reflow: true })}
                    className={cn(
                      "flex flex-col items-center gap-1.5 px-1 py-2.5 rounded-xl border transition-all",
                      active ? "border-primary bg-primary/5 text-foreground shadow-sm" : "border-border/60 bg-card hover:border-border hover:bg-muted/40 text-muted-foreground"
                    )}
                    title={t(label)}
                  >
                    {/* Mini illustration du rendu */}
                    <span className={cn("flex items-center justify-center size-7 rounded-lg", active ? "bg-primary/10 text-primary" : "bg-muted/60")}>
                      <Icon size={15} />
                    </span>
                    <span className="text-[9px] font-medium">{t(label)}</span>
                  </button>
                );
              })}
            </div>
          </Section>

          {/* Photo de profil (template Moderne) : forme + bordure */}
          <Section title={t("photo")}>
            <div className="flex flex-col gap-3">
              <div className="grid grid-cols-3 gap-2">
                {PHOTO_SHAPE_OPTIONS.map(({ value, label, radius }) => {
                  const active = (theme.photoShape ?? "circle") === value;
                  return (
                    <button
                      key={value}
                      type="button"
                      onClick={() => onThemeChange({ photoShape: value })}
                      className={cn(
                        "flex flex-col items-center gap-1.5 px-1 py-2.5 rounded-xl border transition-all",
                        active ? "border-primary bg-primary/5 text-foreground shadow-sm" : "border-border/60 bg-card hover:border-border hover:bg-muted/40 text-muted-foreground"
                      )}
                      title={t(label)}
                    >
                      <span className={cn("size-6 border-2", active ? "border-primary bg-primary/10" : "border-muted-foreground/50 bg-muted/60")} style={{ borderRadius: radius }} />
                      <span className="text-[9px] font-medium">{t(label)}</span>
                    </button>
                  );
                })}
              </div>
              <div className="flex flex-col gap-1.5">
                <span className="text-[10px] font-semibold text-muted-foreground uppercase tracking-wide">{t("border")}</span>
                <div className="flex gap-1">
                  {PHOTO_BORDER_WIDTHS.map((w) => {
                    const active = (theme.photoBorderWidth ?? DEFAULT_PHOTO_BORDER_WIDTH) === w;
                    return (
                      <button
                        key={w}
                        type="button"
                        onClick={() => onThemeChange({ photoBorderWidth: w })}
                        className={cn(
                          "h-7 flex-1 rounded-md border text-[10px] font-mono transition-colors",
                          active ? "border-primary bg-primary/10 text-foreground" : "border-border/60 hover:bg-muted/60 text-muted-foreground"
                        )}
                      >
                        {w === 0 ? t("border_none") : `${w} pt`}
                      </button>
                    );
                  })}
                </div>
              </div>
              <ColorField
                label={t("border_color")}
                value={theme.photoBorderColor || theme.primaryColor || "#1a1a1a"}
                swatches={QUICK_SWATCHES.accent}
                onChange={(v) => onThemeChange({ photoBorderColor: v })}
              />
            </div>
          </Section>

          {/* Séparateur entre expériences (optionnel, purement graphique) */}
          <Section title={t("separator")}>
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
                      onClick={() => onThemeChange({ itemSeparator: value }, { reflow: true })}
                      className={cn(
                        "flex flex-col items-center gap-1.5 px-2 py-2.5 rounded-xl border transition-all",
                        active ? "border-primary bg-primary/5 text-foreground shadow-sm" : "border-border/60 bg-card hover:border-border hover:bg-muted/40 text-muted-foreground"
                      )}
                      title={t(`sep_${value}`)}
                    >
                      <span className="flex h-6 w-full flex-col justify-center gap-[2px] rounded-md bg-white px-1.5">
                        {line ? (
                          <>
                            <span className="block" style={line} />
                            {spec.double && <span className="block" style={line} />}
                          </>
                        ) : (
                          <span className="block text-center text-[9px] text-zinc-400">—</span>
                        )}
                      </span>
                      <span className="text-[9px] font-medium">{t(`sep_${value}`)}</span>
                    </button>
                  );
                })}
              </div>
              <span className="text-[10px] text-muted-foreground">{t("separator_hint")}</span>
            </div>
          </Section>

          {/* Reusable styles per kind of text */}
          <Section title={t("styles")}>
            <TextStylesSection theme={theme} onThemeChange={onThemeChange} data={data} onDataChange={onDataChange} />
          </Section>

          {/* Dimensions */}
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
                value={theme.headingSize ?? 12}
                unit="pt"
                min={9}
                max={18}
                step={0.5}
                onChange={(v) => onThemeChange({ headingSize: v })}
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
        </div>
      )}
    </div>
  );
}
