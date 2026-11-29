"use client";

import React, { useEffect, useRef, useState } from "react";
import { useTranslations } from "next-intl";
import { useDismiss } from "@/hooks/use-dismiss";
import { cn } from "@/lib/utils";
import { toolbarPill } from "./toolbar-styles";
import {
  Minus,
  Plus,
  Info,
  FilePlus,
  RotateCcw,
  Grid3x3,
  Bold,
  Italic,
  Underline,
  Strikethrough,
  AlignLeft,
  AlignCenter,
  AlignRight,
  AlignJustify,
  List,
  Heading1,
  Heading2,
  ChevronDown,
  Undo2,
  Redo2,
  MoreHorizontal,
  Layers,
  Pin,
  PinOff,
  SlidersHorizontal,
} from "@/components/icons";
import { useToolbarAutoHide } from "./use-toolbar-autohide";
import type { BlockTextAlign, CVData, CVTheme, CVFontFamily } from "@/types/cv";
import { FONT_FAMILIES, ThemePanel, fontKeyFromStack } from "./ThemePanel";
import { withProfilePhoto } from "@/lib/cv-layout";
import { InsertMenu, type InsertHandler } from "./InsertMenu";
import { SectionsMenu } from "./SectionsMenu";
import { ColorDrawer } from "./ColorDrawer";
import { useCanvasFormat } from "./use-canvas-format";
import { TextExtrasGroup } from "./TextExtrasGroup";

export type CanvasBackground = "neutral" | "dots" | "grid";

interface CanvasToolbarProps {
  pageCount: number;
  /** Historique unifié (texte + blocs). */
  canUndo?: boolean;
  canRedo?: boolean;
  onUndo?: () => void;
  onRedo?: () => void;
  activePageIndex: number;
  zoom: number;
  theme: CVTheme;
  canvasBg: CanvasBackground;
  onThemeChange: (updates: Partial<CVTheme>, opts?: { reflow?: boolean }) => void;
  onSelectPage: (index: number) => void;
  onAddPage: () => void;
  onZoomChange: (zoom: number) => void;
  onZoomFit: () => void;
  onRealign: () => void;
  onCanvasBgChange: (bg: CanvasBackground) => void;
  /** Re-stacks blocks (preserving manual positions) after a change that alters
   *  a block's height — e.g. a selection font-size/font-family change — so the
   *  canvas stays overlap-free and matches the PDF, which uses these positions. */
  onReflow?: () => void;
  /** Blocs actuellement sélectionnés sur le canvas (sélection au niveau bloc). */
  selectedIds?: string[];
  /** Faux quand la sélection ne contient que des formes (rien à mettre en forme comme du texte). */
  textTools?: boolean;
  /** Applique une commande d'édition (bold/italic/underline/strikeThrough/foreColor)
   *  à TOUT le texte des blocs sélectionnés — vrai comportement bascule. Renvoie
   *  true si appliqué. Utilisé quand aucun texte n'est sélectionné DANS un éditeur. */
  onBlockCommand?: (command: string, value?: string, opts?: { toggle?: boolean }) => boolean;
  /** Enveloppe le texte des blocs sélectionnés dans un style (police/taille/titre). */
  onBlockStyles?: (styles: Record<string, string>) => boolean;
  /** Aligne le texte des blocs sélectionnés (aucun éditeur actif). */
  onBlockAlign?: (align: BlockTextAlign) => void;
  /** Alignement commun des blocs sélectionnés (null si mixte / aucun). */
  selectedAlign?: BlockTextAlign | null;
  /** Insère un élément libre (texte, ligne, forme, image, icône) sur la page active. */
  onInsert?: InsertHandler;
  /** Panneau de calques ouvert / bascule. */
  layersOpen?: boolean;
  onToggleLayers?: () => void;
  /** Données du CV : gestionnaire de sections (afficher / renommer / ajouter). */
  data?: CVData;
  onDataChange?: (data: CVData) => void;
}

/** Largeurs (px) de la barre sous lesquelles on compacte / on autorise le retour à la ligne. */
const TOOLBAR_COMPACT_PX = 1180;

export const ZOOM_MIN = 0.3;
export const ZOOM_MAX = 2.5;

/** Canva-style canvas toolbar. Single row with logical groups:
 *  [Theme] | [Font] [Size] [A color] [B I U S] [Align] [Lists] [H1 H2] |
 *  [Pages] [Bg] [Realign] | [Zoom] | [info tooltip]
 *
 *  Font/size/text-color are inline (used to live inside the Theme popover).
 *  The Theme popover now holds only palette presets, skill-mode and dimension
 *  sliders — everything frequent enough to be one click away is exposed here. */
export function CanvasToolbar({
  pageCount,
  canUndo = false,
  canRedo = false,
  onUndo,
  onRedo,
  activePageIndex,
  zoom,
  theme,
  canvasBg,
  onSelectPage,
  onAddPage,
  onZoomChange,
  onZoomFit,
  onRealign,
  onCanvasBgChange,
  onReflow,
  onThemeChange,
  selectedIds = [],
  textTools = true,
  onBlockCommand,
  onBlockStyles,
  onBlockAlign,
  selectedAlign = null,
  onInsert,
  layersOpen = false,
  onToggleLayers,
  data,
  onDataChange,
}: CanvasToolbarProps) {
  const t = useTranslations("Canvas");
  const fmt = useCanvasFormat();
  const [showColorDrawer, setShowColorDrawer] = useState(false);
  const toolbarRef = useRef<HTMLDivElement>(null);
  const autoHide = useToolbarAutoHide(toolbarRef, { hold: showColorDrawer });
  // Couleurs récentes / de marque persistées dans le thème (survivent au
  // rechargement et au changement de navigateur, via cv_data JSONB).
  const recentColors = theme.recentColors ?? [];
  const brandColors = theme.brandColors ?? [];

  const BG_LABELS: Record<CanvasBackground, string> = {
    neutral: t("bg_neutral"),
    dots: t("bg_dots"),
    grid: t("bg_grid"),
  };
  const cycleBg = () => {
    const order: CanvasBackground[] = ["neutral", "dots", "grid"];
    onCanvasBgChange(order[(order.indexOf(canvasBg) + 1) % order.length]);
  };

  // Police / taille affichées = celles du texte au curseur (sinon le thème).
  const activeFont: CVFontFamily =
    (fmt.state.fontFamily && fontKeyFromStack(fmt.state.fontFamily)) || theme.fontFamily || "sans";
  const baseFontSize = theme.fontSize ?? 10;
  // Local UI state for the size stepper so each click bumps the displayed
  // number AND wraps the selection — but doesn't push to the global theme.
  // Sync to the theme default via the compare-during-render pattern (avoids
  // a useEffect + setState cascade that the lint rule flags).
  const [pendingSize, setPendingSize] = useState<number>(baseFontSize);
  const [lastSeenBase, setLastSeenBase] = useState<number>(baseFontSize);
  if (lastSeenBase !== baseFontSize) {
    setLastSeenBase(baseFontSize);
    setPendingSize(baseFontSize);
  }

  const normalizeHex = (c: string) => c.trim().toLowerCase();

  // Cœur du formatage : si l'utilisateur a une VRAIE sélection de texte dans un
  // éditeur (mots surlignés), on applique au niveau caractère (`editorRun`).
  // Sinon, dès qu'au moins un bloc est sélectionné sur le canvas, on applique au
  // TOUT le texte du/des bloc(s) via les commandes natives (`blockRun`) —
  // « sélectionner un bloc » suffit donc, AVEC bascule réelle (gras on/off).
  const applyFmt = (editorRun: () => boolean, blockRun: () => boolean, reflow = false) => {
    if (fmt.state.hasSelection && editorRun()) {
      if (reflow) onReflow?.();
      return true;
    }
    if (selectedIds.length >= 1 && blockRun()) {
      // On ne réaligne QUE si l'opération peut changer la hauteur (police/taille/
      // titre → reflow=true). Le gras/italique/souligné (reflow=false) ne
      // déclenche plus un reflow complet inutile à chaque clic (source de lag).
      if (reflow) onReflow?.();
      return true;
    }
    // Repli : caret actif dans un éditeur (sans sélection) → l'éditeur étend au
    // bloc entier ; sinon no-op.
    const ok = editorRun();
    if (ok && reflow) onReflow?.();
    return ok;
  };

  // Alignement : éditeur focalisé → paragraphe courant (TipTap, HTML) ;
  // sinon bloc(s) sélectionné(s) → alignement stocké dans la position du bloc.
  const alignRun = (cmd: Parameters<typeof fmt.exec>[0], align: BlockTextAlign) => {
    if (fmt.activeEditor) {
      fmt.exec(cmd);
      return;
    }
    if (selectedIds.length >= 1 && onBlockAlign) {
      onBlockAlign(align);
      onReflow?.();
    }
  };
  const currentAlign = fmt.activeEditor ? fmt.state.align : selectedAlign;

  const handlePickColor = (color: string) => {
    const c = normalizeHex(color);
    if (applyFmt(() => fmt.exec("foreColor", color), () => onBlockCommand?.("foreColor", color) ?? false)) {
      onThemeChange({
        recentColors: [c, ...recentColors.filter((x) => x.toLowerCase() !== c)].slice(0, 8),
      });
    }
  };

  const handleAddBrand = (color: string) => {
    const c = normalizeHex(color);
    if (brandColors.some((x) => x.toLowerCase() === c)) return;
    onThemeChange({ brandColors: [...brandColors, c] });
  };

  const handleRemoveBrand = (color: string) => {
    const c = normalizeHex(color);
    onThemeChange({ brandColors: brandColors.filter((x) => x.toLowerCase() !== c) });
  };

  const currentColor = fmt.state.textColor || theme.textColor || "#27272a";

  // H1/H2 = style inline sur la sélection (taille + gras + couleur accent).
  // Se synchronise au PDF via le pipeline inline-html existant.
  const headingBase = theme.headingSize ?? 12;
  const accentColor = theme.primaryColor || "#1a1a1a";
  const applyHeading = (scale: number) => {
    const size = Math.round(headingBase * scale * 10) / 10;
    const styles = { "font-size": `${size}pt`, "font-weight": "bold", color: accentColor };
    applyFmt(() => fmt.applyInlineStyles(styles), () => onBlockStyles?.(styles) ?? false, true);
  };

  // Largeur réelle de la barre : au-dessous de COMPACT_PX, les commandes de vue
  // passent dans « … » ; au-dessous de NARROW_PX, on autorise le retour à la
  // ligne en dernier recours (écran très étroit).
  const rowRef = useRef<HTMLDivElement>(null);
  const [rowWidth, setRowWidth] = useState<number>(Infinity);
  useEffect(() => {
    const el = rowRef.current;
    if (!el || typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver((entries) => setRowWidth(entries[0].contentRect.width));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  const compact = rowWidth < TOOLBAR_COMPACT_PX;

  // Commandes de vue : en ligne sur une barre large, dans le menu « … » sinon.
  const viewGroups = (
    <>
            {/* Page controls */}
            <ToolGroup wrap={compact}>
              {Array.from({ length: pageCount }, (_, idx) => (
                <ToolButton key={idx} onClick={() => onSelectPage(idx)} active={activePageIndex === idx} className="px-2 font-semibold">
                  P{idx + 1}
                </ToolButton>
              ))}
              <ToolButton onClick={onAddPage} title={t("add_page")}>
                <FilePlus size={12} />
              </ToolButton>
              {/* La suppression de page se fait via le menu contextuel (clic droit
                  sur la page) — plus de bouton corbeille ici. */}
            </ToolGroup>

            {/* Canvas tools : bg + realign */}
            <ToolGroup>
              <ToolButton
                onClick={cycleBg}
                title={BG_LABELS[canvasBg]}
                active={canvasBg !== "neutral"}
              >
                <Grid3x3 size={12} />
              </ToolButton>
              <ToolButton onClick={onRealign} title={t("realign_tooltip")}>
                <RotateCcw size={12} />
              </ToolButton>
            </ToolGroup>

            {/* Zoom — isolated on the far right, controls the global view */}
            <ToolGroup>
              <ToolButton onClick={() => onZoomChange(Math.max(ZOOM_MIN, zoom - 0.1))} title="−">
                <Minus size={12} />
              </ToolButton>
              <span className="text-[10px] font-mono font-medium min-w-[34px] text-center text-foreground px-0.5">
                {Math.round(zoom * 100)}%
              </span>
              <ToolButton onClick={() => onZoomChange(Math.min(ZOOM_MAX, zoom + 0.1))} title="+">
                <Plus size={12} />
              </ToolButton>
              <ToolButton onClick={onZoomFit} title={t("zoom_fit_tooltip")} className="px-2 font-semibold text-foreground">
                {t("zoom_fit")}
              </ToolButton>
            </ToolGroup>

            {/* Info / shortcuts — single icon, tooltip on hover instead of the
                long help-text strip that used to swallow horizontal space. */}
            <Divider />
            <ShortcutsHelpButton compact={compact} />
    </>
  );

  return (
    <>
      <div
        ref={toolbarRef}
        data-canvas-toolbar
        data-tour="canvas-toolbar"
        className="relative z-30 shrink-0 w-full"
        onMouseEnter={autoHide.onEnter}
        onMouseLeave={autoHide.onLeave}
        onFocus={autoHide.onFocus}
        onBlur={autoHide.onBlur}
      >
        {/* Bande repliée : signale la barre et l'ouvre au survol / au focus. */}
        {!autoHide.pinned && (
          <button
            type="button"
            onClick={autoHide.onEnter}
            aria-expanded={autoHide.expanded}
            aria-controls="canvas-toolbar-panel"
            className="group flex h-7 w-full items-center justify-center border-b border-border/45 bg-background/90 backdrop-blur-md focus-visible:outline-none"
          >
            <span
              className={cn(
                "flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-[10.5px] font-semibold transition-colors",
                "border-border bg-card text-foreground/80 shadow-sm group-hover:border-primary/40 group-hover:text-foreground group-focus-visible:ring-2 group-focus-visible:ring-ring",
                !autoHide.discovered && "toolbar-hint-pulse border-primary/50 text-primary",
              )}
            >
              <SlidersHorizontal size={11} />
              {t("toolbar_handle")}
              <span className="font-normal text-muted-foreground">· {t("toolbar_handle_hint")}</span>
              <ChevronDown size={11} className={cn("transition-transform", autoHide.expanded && "rotate-180")} />
            </span>
          </button>
        )}

        <div
          id="canvas-toolbar-panel"
          aria-hidden={!autoHide.expanded}
          className={cn(
            "relative w-full border-b border-border/45 bg-background/95 backdrop-blur-md shadow-sm",
            !autoHide.pinned && "absolute inset-x-0 top-0 shadow-lg transition-[opacity,transform,visibility] duration-150 ease-out",
            !autoHide.expanded && "invisible pointer-events-none -translate-y-1 opacity-0",
          )}
        >
        <div ref={rowRef} className="@container py-1.5 pl-3 pr-10 flex flex-wrap items-center gap-1.5">
          {/* Thème & dimensions (palettes, couleurs, sidebar, compétences,
              tailles). Compact : police/taille restent inline ci-dessous. */}
          <ToolGroup>
            <ToolButton title={t("undo")} disabled={!canUndo} onClick={() => onUndo?.()}>
              <Undo2 size={13} strokeWidth={2.25} />
            </ToolButton>
            <ToolButton title={t("redo")} disabled={!canRedo} onClick={() => onRedo?.()}>
              <Redo2 size={13} strokeWidth={2.25} />
            </ToolButton>
          </ToolGroup>

          <ThemePanel theme={theme} onThemeChange={onThemeChange} compact />

          {data && onDataChange && <SectionsMenu data={data} onChange={onDataChange} />}

          {onInsert && <InsertMenu onInsert={onInsert} onPhoto={data && onDataChange ? url => onDataChange(withProfilePhoto(data, url)) : undefined} />}

          {onToggleLayers && (
            <button
              type="button"
              onClick={onToggleLayers}
              data-layers-toggle
              className={toolbarPill(layersOpen)}
              title={t("layers")}
              aria-pressed={layersOpen}
            >
              <Layers size={10} />
              <span className="hidden sm:inline">{t("layers")}</span>
            </button>
          )}

          {/* ── Format group : font · size · A · B I U S · align · lists · H1 H2 ── */}
          {textTools && (<>
          <ToolGroup>
            <FontFamilyPicker
              value={activeFont}
              recent={theme.recentFonts ?? []}
              onChange={(f) => {
                // Sélection de texte → applique au texte ; sinon, au(x) bloc(s)
                // sélectionné(s). Reflow car la hauteur peut changer.
                const stack = FONT_FAMILIES[f].stack;
                if (applyFmt(() => fmt.applyInlineStyle("font-family", stack), () => onBlockStyles?.({ "font-family": stack }) ?? false, true)) {
                  onThemeChange({ recentFonts: [f, ...(theme.recentFonts ?? []).filter((x) => x !== f)].slice(0, 5) });
                }
              }}
            />
            <FontSizeStepper
              size={fmt.state.fontSize ?? pendingSize}
              onChange={(v) => {
                setPendingSize(v);
                // Un changement de taille modifie la hauteur du bloc → re-stack.
                applyFmt(() => fmt.applyInlineStyle("font-size", `${v}pt`), () => onBlockStyles?.({ "font-size": `${v}pt` }) ?? false, true);
              }}
            />
          </ToolGroup>

          <ToolGroup>
            <ToolButton
              title={t("format_text_color_open")}
              active={showColorDrawer}
              onClick={() => setShowColorDrawer((v) => !v)}
              className="px-1.5"
            >
              <span className="flex flex-col items-center leading-none">
                <span className="text-[11px] font-bold text-foreground">A</span>
                <span
                  className="block h-[3px] w-3.5 rounded-sm"
                  style={{ backgroundColor: currentColor }}
                />
              </span>
            </ToolButton>
          </ToolGroup>

          <ToolGroup>
            <ToolButton
              title={t("format_bold")}
              active={fmt.state.bold}
              onClick={() => applyFmt(() => fmt.exec("bold"), () => onBlockCommand?.("bold", undefined, { toggle: true }) ?? false)}
            >
              <Bold size={13} strokeWidth={2.5} />
            </ToolButton>
            <ToolButton
              title={t("format_semibold")}
              active={fmt.state.semibold}
              onClick={() => {
                // Toggle in an editor (600 ↔ normal); on selected blocks, apply 600.
                const w = fmt.state.semibold ? "normal" : "600";
                applyFmt(() => fmt.applyInlineStyle("font-weight", w), () => onBlockStyles?.({ "font-weight": "600" }) ?? false);
              }}
            >
              <span className="text-[12px] leading-none" style={{ fontWeight: 600 }}>B</span>
            </ToolButton>
            <ToolButton
              title={t("format_italic")}
              active={fmt.state.italic}
              onClick={() => applyFmt(() => fmt.exec("italic"), () => onBlockCommand?.("italic", undefined, { toggle: true }) ?? false)}
            >
              <Italic size={13} strokeWidth={2.5} />
            </ToolButton>
            <ToolButton
              title={t("format_underline")}
              active={fmt.state.underline}
              onClick={() => applyFmt(() => fmt.exec("underline"), () => onBlockCommand?.("underline", undefined, { toggle: true }) ?? false)}
            >
              <Underline size={13} strokeWidth={2.5} />
            </ToolButton>
            <ToolButton
              title={t("format_strike")}
              active={fmt.state.strike}
              onClick={() => applyFmt(() => fmt.exec("strikeThrough"), () => onBlockCommand?.("strikeThrough", undefined, { toggle: true }) ?? false)}
            >
              <Strikethrough size={13} strokeWidth={2.5} />
            </ToolButton>
          </ToolGroup>

          <ToolGroup>
            <ToolButton
              title={t("format_align_left")}
              active={currentAlign === "left"}
              onClick={() => alignRun("justifyLeft", "left")}
            >
              <AlignLeft size={13} />
            </ToolButton>
            <ToolButton
              title={t("format_align_center")}
              active={currentAlign === "center"}
              onClick={() => alignRun("justifyCenter", "center")}
            >
              <AlignCenter size={13} />
            </ToolButton>
            <ToolButton
              title={t("format_align_right")}
              active={currentAlign === "right"}
              onClick={() => alignRun("justifyRight", "right")}
            >
              <AlignRight size={13} />
            </ToolButton>
            <ToolButton
              title={t("format_align_justify")}
              active={currentAlign === "justify"}
              onClick={() => alignRun("justifyFull", "justify")}
            >
              <AlignJustify size={13} />
            </ToolButton>
            <ToolButton
              title={t("format_list_bullet")}
              onClick={() => { if (fmt.exec("insertUnorderedList")) onReflow?.(); }}
            >
              <List size={13} />
            </ToolButton>
            <TextExtrasGroup
              fmt={fmt}
              applyFmt={applyFmt}
              onBlockCommand={onBlockCommand}
              onBlockStyles={onBlockStyles}
              onReflow={onReflow}
              ToolButton={ToolButton}
            />
          </ToolGroup>

          <ToolGroup>
            <ToolButton title={t("format_heading_1")} onClick={() => applyHeading(1.6)}>
              <Heading1 size={13} strokeWidth={2.5} />
            </ToolButton>
            <ToolButton title={t("format_heading_2")} onClick={() => applyHeading(1.3)}>
              <Heading2 size={13} strokeWidth={2.5} />
            </ToolButton>
          </ToolGroup>
          </>)}

          {/* Push the layout/zoom controls to the right edge */}
          {/* Sur une barre étroite, les commandes de vue (pages, fond, zoom, aide)
              passent dans un menu « … » pour garder une seule ligne. */}
          {compact ? (
            <MoreMenu title={t("toolbar_more")}>{viewGroups}</MoreMenu>
          ) : (
            viewGroups
          )}

        </div>
          {/* Épingler : garde la barre ouverte en permanence (coin haut-droit,
              hors du flux pour ne pas créer une ligne de plus). */}
          <div className="absolute right-2 top-1.5">
            <ToolButton
              title={autoHide.pinned ? t("toolbar_unpin") : t("toolbar_pin")}
              active={autoHide.pinned}
              onClick={autoHide.togglePinned}
            >
              {autoHide.pinned ? <PinOff size={12} /> : <Pin size={12} />}
            </ToolButton>
          </div>
        </div>
      </div>

      <ColorDrawer
        open={showColorDrawer}
        value={currentColor}
        recent={recentColors}
        brand={brandColors}
        onPick={handlePickColor}
        onAddBrand={handleAddBrand}
        onRemoveBrand={handleRemoveBrand}
        onClose={() => setShowColorDrawer(false)}
      />
    </>
  );
}

/* ── Toolbar primitives ─────────────────────────────────────────────────── */

/** Bouton « … » qui ouvre un panneau contenant des groupes d'outils. */
function MoreMenu({ title, children }: { title: string; children: React.ReactNode }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useDismiss(open, () => setOpen(false), ref);
  return (
    <div ref={ref} className="relative ml-auto shrink-0">
      <ToolGroup>
        <ToolButton title={title} active={open} onClick={() => setOpen((o) => !o)}>
          <MoreHorizontal size={14} />
        </ToolButton>
      </ToolGroup>
      {open && (
        <div className="absolute right-0 top-8 z-40 popover-surface motion-pop p-2 flex flex-wrap items-center gap-2 w-max max-w-[min(100cqw,420px)]">
          {children}
        </div>
      )}
    </div>
  );
}

function Divider() {
  return <div className="w-px h-4 bg-border/60 mx-0.5 shrink-0" />;
}

function ToolGroup({ children, wrap }: { children: React.ReactNode; wrap?: boolean }) {
  return (
    <div className={cn("flex items-center gap-px bg-card p-0.5 rounded-md border border-border shadow-sm", wrap ? "max-w-full flex-wrap" : "h-7 shrink-0")}>
      {children}
    </div>
  );
}

interface ToolButtonProps {
  children: React.ReactNode;
  onClick?: () => void;
  active?: boolean;
  destructive?: boolean;
  disabled?: boolean;
  title?: string;
  className?: string;
}

function ToolButton({ children, onClick, active, destructive, disabled, title, className }: ToolButtonProps) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      // CRITICAL: mousedown must not steal focus from the TipTap editor of the
      // EditableText — otherwise the browser focuses this button and the
      // user's selection collapses, leaving the command nothing to act on.
      onMouseDown={(e) => e.preventDefault()}
      title={title}
      aria-label={title}
      className={cn(
        "h-6 min-w-[24px] px-1 flex items-center justify-center rounded transition-colors text-[11px] font-medium focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
        "disabled:opacity-35 disabled:pointer-events-none",
        active
          ? "bg-card text-primary shadow-sm ring-1 ring-primary/20"
          : destructive
            ? "text-muted-foreground hover:bg-destructive/10 hover:text-destructive"
            : "text-foreground/80 hover:bg-muted hover:text-foreground",
        className,
      )}
    >
      {children}
    </button>
  );
}

function FontFamilyPicker({
  value,
  recent,
  onChange,
}: {
  value: CVFontFamily;
  /** Polices récemment utilisées (affichées en tête). */
  recent: CVFontFamily[];
  onChange: (f: CVFontFamily) => void;
}) {
  const t = useTranslations("Canvas");
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const stack = FONT_FAMILIES[value].stack;
  const label = FONT_FAMILIES[value].label;

  const all = Object.keys(FONT_FAMILIES) as CVFontFamily[];
  const q = query.trim().toLowerCase();
  const matches = q ? all.filter((k) => FONT_FAMILIES[k].label.toLowerCase().includes(q) || k.includes(q)) : all;
  // Récentes en tête (hors recherche) ; jamais en double dans la liste complète.
  const recentKeys = q ? [] : recent.filter((k) => k in FONT_FAMILIES);
  const rest = matches.filter((k) => !recentKeys.includes(k));

  const close = () => { setOpen(false); setQuery(""); };
  const pick = (k: CVFontFamily) => { onChange(k); close(); };
  const fontRef = useRef<HTMLDivElement>(null);
  useDismiss(open, close, fontRef);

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
      <span className="text-muted-foreground text-[10px]">Aa</span>
    </button>
  );

  return (
    <div ref={fontRef} className="relative">
      <button
        type="button"
        onClick={() => (open ? close() : setOpen(true))}
        onMouseDown={(e) => e.preventDefault()}
        title={t("format_font")}
        className="h-6 px-1.5 flex items-center gap-1 rounded hover:bg-muted text-foreground text-[11px] min-w-[78px]"
        style={{ fontFamily: stack }}
      >
        <span className="truncate">{label}</span>
        <ChevronDown size={11} className="text-muted-foreground shrink-0" />
      </button>
      {open && (
        <>
          <div className="absolute left-0 top-7 z-40 w-48 popover-surface motion-pop p-1">
            <input
              autoFocus
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Escape") close();
                if (e.key === "Enter" && matches[0]) pick(matches[0]);
              }}
              placeholder={t("font_search")}
              className="mb-1 h-7 w-full px-2 rounded-md border border-border/70 bg-background text-xs outline-none focus:ring-2 focus:ring-primary/30"
            />
            <div className="max-h-72 overflow-y-auto">
              {recentKeys.length > 0 && (
                <>
                  <div className="px-2 pt-1 pb-0.5 text-[9px] font-semibold uppercase tracking-wide text-muted-foreground">{t("font_recent")}</div>
                  {recentKeys.map(renderItem)}
                  <div className="my-1 h-px bg-border/60" />
                </>
              )}
              {rest.map(renderItem)}
              {matches.length === 0 && (
                <div className="px-2 py-2 text-[11px] text-muted-foreground">{t("font_none")}</div>
              )}
            </div>
          </div>
        </>
      )}
    </div>
  );
}

function FontSizeStepper({
  size,
  onChange,
}: {
  size: number;
  onChange: (v: number) => void;
}) {
  const t = useTranslations("Canvas");
  const clamp = (v: number) => Math.max(8, Math.min(72, v));
  // Buffer the typed value as a string so the user can clear the field and
  // type "12" without the parent re-rendering "1" then "12". We sync to the
  // incoming `size` prop using the compare-during-render pattern (no effect).
  const [draft, setDraft] = useState(String(size));
  const [lastSeenSize, setLastSeenSize] = useState(size);
  if (lastSeenSize !== size) {
    setLastSeenSize(size);
    setDraft(String(size));
  }
  const commitDraft = () => {
    const v = Number(draft);
    if (!Number.isNaN(v)) onChange(clamp(v));
    else setDraft(String(size));
  };
  return (
    <div className="flex items-center" title={t("format_size")}>
      <ToolButton onClick={() => onChange(clamp(Math.floor(size) - 1))} title="−">
        <Minus size={12} />
      </ToolButton>
      <input
        type="text"
        inputMode="decimal"
        value={draft}
        onChange={(e) => setDraft(e.target.value)}
        onBlur={commitDraft}
        onKeyDown={(e) => { if (e.key === "Enter") (e.target as HTMLInputElement).blur(); }}
        className="h-5 w-8 text-center bg-background border border-border/60 rounded text-[10px] font-mono font-semibold text-foreground outline-none focus:ring-2 focus:ring-primary/30"
      />
      <ToolButton onClick={() => onChange(clamp(Math.floor(size) + 1))} title="+">
        <Plus size={12} />
      </ToolButton>
    </div>
  );
}

function ShortcutsHelpButton({ compact }: { compact: boolean }) {
  const t = useTranslations("Canvas");
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useDismiss(open, () => setOpen(false), ref);
  return (
    <div ref={ref} className={compact ? "static" : "relative"}>
      <ToolButton onClick={() => setOpen((o) => !o)} title={t("shortcuts_help")}>
        <Info size={13} />
      </ToolButton>
      {open && (
        <>
          <div className={cn("absolute right-0 top-full z-40 w-72 popover-surface motion-pop p-3 text-[11px] text-foreground/90 leading-relaxed", compact && "max-w-full")}>
            <div className="font-semibold text-xs text-foreground mb-1.5">{t("shortcuts_title")}</div>
            <div className="text-muted-foreground">{t("hint")}</div>
          </div>
        </>
      )}
    </div>
  );
}
