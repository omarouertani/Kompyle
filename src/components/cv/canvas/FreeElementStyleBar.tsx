"use client";

import React from "react";
import { useTranslations } from "next-intl";
import type { FreeElement } from "@/types/cv";
import { stripDecl } from "./use-selection-format";
import { CV_ICON_STROKES } from "@/lib/cv-icons";
import { Copy, Trash2, Check } from "@/components/icons";
import { cn } from "@/lib/utils";

interface FreeElementStyleBarProps {
  el: FreeElement;
  /** Couleur de texte par défaut (thème), pour un texte sans couleur propre. */
  defaultTextColor: string;
  /** Couleur d'accent du thème (proposée en premier). */
  accent: string;
  /** Couleurs de marque épinglées dans le thème. */
  brandColors?: string[];
  onPatch: (patch: Partial<FreeElement>) => void;
  onDuplicate: () => void;
  onDelete: () => void;
}

/** Retire les couleurs de texte internes (`color:` mais pas `background-color:`,
 *  et les `<font color>` d'execCommand) pour que la couleur de la zone s'applique partout. */
function stripTextColor(html: string): string {
  return stripDecl(html, "(?<![-a-z])color").replace(/<font\b[^>]*>|<\/font>/gi, "");
}

const NONE = "transparent";
const LINE_WIDTHS = [0.5, 1, 1.5, 2, 3, 4];
const BORDER_WIDTHS = [0, 0.5, 1, 2, 3];
const RADII = [0, 4, 8, 16];
const NEUTRALS = ["#ffffff", "#f4f4f5", "#e4e4e7", "#a1a1aa", "#3f3f46", "#1a1a1a"];

const same = (a?: string, b?: string) => (a ?? "").toLowerCase() === (b ?? "").toLowerCase();

/**
 * Réglages de l'élément libre sélectionné, regroupés par rôle (fond, bordure,
 * coins, trait…) : seuls les réglages qui ont un effet sur ce type d'élément
 * sont affichés. Barre flottante en haut du canvas, toujours visible.
 */
export function FreeElementStyleBar({ el, defaultTextColor, accent, brandColors = [], onPatch, onDuplicate, onDelete }: FreeElementStyleBarProps) {
  const t = useTranslations("Canvas");
  const palette = [...new Set([accent, ...brandColors, ...NEUTRALS].map((c) => c.toLowerCase()))].slice(0, 10);

  /** Pastilles de couleur + couleur libre (+ « aucune » pour un fond). */
  const colors = (label: string, value: string | undefined, onValue: (v: string) => void, allowNone = false) => (
    <Field label={label}>
      <div className="flex items-center gap-1">
        {allowNone && (
          <Swatch
            title={t("free_none")}
            active={!value || value === NONE}
            onClick={() => onValue(NONE)}
            className="bg-[linear-gradient(135deg,transparent_45%,#ef4444_45%,#ef4444_55%,transparent_55%)] bg-white"
          />
        )}
        {palette.map((c) => (
          <Swatch key={c} title={c} active={same(value, c)} onClick={() => onValue(c)} style={{ backgroundColor: c }} />
        ))}
        <label className="relative size-5 cursor-pointer rounded-full border border-dashed border-border bg-[conic-gradient(red,yellow,lime,cyan,blue,magenta,red)]" title={t("free_custom_color")}>
          <input
            type="color"
            value={value && /^#[0-9a-f]{6}$/i.test(value) ? value : "#ffffff"}
            onChange={(e) => onValue(e.target.value)}
            className="absolute inset-0 cursor-pointer opacity-0"
            aria-label={t("free_custom_color")}
          />
        </label>
      </div>
    </Field>
  );

  const steps = (label: string, value: number, options: number[], onValue: (v: number) => void, format: (v: number) => string) => (
    <Field label={label}>
      <div className="flex rounded-md border border-border/70 overflow-hidden">
        {options.map((o) => (
          <button
            key={o}
            type="button"
            onClick={() => onValue(o)}
            className={cn(
              "h-6 min-w-7 px-1.5 text-[10px] font-medium transition-colors border-r border-border/50 last:border-r-0",
              value === o ? "bg-primary/15 text-foreground" : "text-muted-foreground hover:bg-muted/60",
            )}
          >
            {format(o)}
          </button>
        ))}
      </div>
    </Field>
  );
  const pt = (v: number) => (v === 0 ? t("free_none") : `${v}`);

  return (
    <div
      data-canvas-toolbar
      role="toolbar"
      aria-label={t("free_style_title")}
      className="absolute top-9 left-1/2 -translate-x-1/2 z-40 flex flex-wrap items-end gap-x-4 gap-y-2 max-w-[calc(100%-24px)] px-3 py-2 rounded-xl popover-surface shadow-lg text-[10px] text-muted-foreground"
      onMouseDown={(e) => e.stopPropagation()}
    >
      {el.kind === "text" && (
        <>
          {colors(t("free_text_color"), el.color ?? defaultTextColor, (v) => onPatch({ color: v, html: stripTextColor(el.html ?? "") }))}
          {colors(t("free_fill"), el.fill, (v) => onPatch({ fill: v }), true)}
        </>
      )}
      {(el.kind === "rect" || el.kind === "ellipse") && (
        <>
          {colors(t("free_fill"), el.fill, (v) => onPatch({ fill: v }), true)}
          {steps(t("free_border"), el.strokeWidth ?? 0, BORDER_WIDTHS, (v) => onPatch({ strokeWidth: v }), pt)}
          {(el.strokeWidth ?? 0) > 0 && colors(t("free_border_color"), el.color, (v) => onPatch({ color: v }))}
          {el.kind === "rect" && steps(t("free_radius"), el.radius ?? 0, RADII, (v) => onPatch({ radius: v }), pt)}
        </>
      )}
      {el.kind === "line" && (
        <>
          {colors(t("free_color"), el.color ?? "#1a1a1a", (v) => onPatch({ color: v }))}
          {steps(t("free_stroke_width"), el.strokeWidth ?? 1.5, LINE_WIDTHS, (v) => onPatch({ strokeWidth: v }), String)}
        </>
      )}
      {el.kind === "icon" && (
        <>
          {colors(t("free_color"), el.color ?? "#1a1a1a", (v) => onPatch({ color: v }))}
          {steps(t("free_stroke_width"), el.strokeWidth ?? 2, CV_ICON_STROKES, (v) => onPatch({ strokeWidth: v }), String)}
        </>
      )}
      {/* Actions courantes, sans passer par le clic droit. */}
      <div className="flex items-center gap-1 self-center border-l border-border/60 pl-3">
        <IconAction title={t("menu_duplicate")} onClick={onDuplicate}><Copy size={13} /></IconAction>
        <IconAction title={t("menu_delete_block")} onClick={onDelete} danger><Trash2 size={13} /></IconAction>
      </div>
    </div>
  );
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex flex-col gap-1">
      <span className="text-[9.5px] font-semibold uppercase tracking-wide">{label}</span>
      {children}
    </div>
  );
}

function Swatch({ title, active, onClick, className, style }: { title: string; active: boolean; onClick: () => void; className?: string; style?: React.CSSProperties }) {
  return (
    <button
      type="button"
      title={title}
      aria-label={title}
      aria-pressed={active}
      onClick={onClick}
      className={cn("relative size-5 rounded-full border border-black/15 transition-transform hover:scale-110", active && "ring-2 ring-primary ring-offset-1 ring-offset-popover", className)}
      style={style}
    >
      {active && <Check size={10} strokeWidth={3} className="absolute inset-0 m-auto text-white mix-blend-difference" />}
    </button>
  );
}

function IconAction({ title, onClick, danger, children }: { title: string; onClick: () => void; danger?: boolean; children: React.ReactNode }) {
  return (
    <button
      type="button"
      title={title}
      aria-label={title}
      onClick={onClick}
      className={cn("flex size-7 items-center justify-center rounded-md transition-colors", danger ? "hover:bg-destructive/10 hover:text-destructive" : "hover:bg-muted/70 hover:text-foreground")}
    >
      {children}
    </button>
  );
}
