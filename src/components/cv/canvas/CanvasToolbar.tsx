"use client";
import { IconButton } from "@/components/ui/icon-button";
import { useToolbarLabels } from "@/lib/toolbar-labels";
import { FontFamilyPicker } from "./FontFamilyPicker";

import { createPortal } from "react-dom";
import React, { useEffect, useRef, useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import { Select, SelectContent, SelectGroup, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Popover, PopoverContent } from "@/components/ui/popover";
import { ToolPopover } from "./ToolPopover";
import { useShortcutPlatform } from "@/lib/shortcuts";
import { shortcutKeys, type ShortcutId } from "@/lib/shortcut-bindings";
import { cn } from "@/lib/utils";
import { toolbarPill } from "./toolbar-styles";
import {
  LayoutPanelLeft,
  Minus,
  Plus,
  Info,
  FilePlus,
  RotateCcw,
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
  Undo2,
  Redo2,
  MoreHorizontal,
  Layers,
} from "@/components/icons";
import type { BlockTextAlign, CVData, CVTheme, CVFontFamily } from "@/types/cv";
import { FONT_FAMILIES, fontKeyFromStack } from "@/lib/cv-fonts";
import { withProfilePhoto } from "@/lib/cv-layout";
import { InsertMenu, type InsertHandler } from "./InsertMenu";
import { SectionsMenu } from "./SectionsMenu";
import { recentWith, swatches } from "@/lib/cv-colors";
import { ColorDrawer } from "./ColorDrawer";
import { useCanvasFormat } from "./use-canvas-format";
import { parseFontSize } from "@/lib/font-size";
import { TextExtrasGroup } from "./TextExtrasGroup";
import { PaginationMenu } from "./PaginationMenu";


interface CanvasToolbarProps {
  pageCount: number;
  /** Historique unifié (texte + blocs). */
  canUndo?: boolean;
  canRedo?: boolean;
  onUndo?: () => void;
  onRedo?: () => void;
  theme: CVTheme;
  onThemeChange: (updates: Partial<CVTheme>, opts?: { reflow?: boolean }) => void;
  onAddPage: () => void;
  inspectorOpen: boolean;
  onToggleInspector: () => void;
  onRealign: () => void;
  /** Re-stacks blocks (preserving manual positions) after a change that alters
   *  a block's height — e.g. a selection font-size/font-family change — so the
   *  canvas stays overlap-free and matches the PDF, which uses these positions. */
  onReflow?: () => void;
  /** Blocs actuellement sélectionnés sur le canvas (sélection au niveau bloc). */
  selectedIds?: string[];
  /** Faux quand la sélection ne contient que des formes (rien à mettre en forme comme du texte). */
  formatHost?: HTMLElement | null;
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
  /** Page of a block (for the page break controls). */
  blockPage?: (blockId: string) => number;
}

/** Bar widths (px): below them, groups move into the "More" menu, in a fixed
 *  order (view controls first, then advanced formatting). Never wraps. */
const VIEW_INLINE_PX = 1540;
const ADVANCED_INLINE_PX = 1430;
/** Below it, Theme / Sections / Insert / Layers show their icon only. */
const LABELS_PX = 1540;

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
  theme,
  onAddPage,
  inspectorOpen,
  onToggleInspector,
  onRealign,
  onReflow,
  onThemeChange,
  selectedIds = [],
  formatHost, textTools = true,
  onBlockCommand,
  onBlockStyles,
  onBlockAlign,
  selectedAlign = null,
  onInsert,
  layersOpen = false,
  onToggleLayers,
  data,
  onDataChange,
  blockPage,
}: CanvasToolbarProps) {
  const t = useTranslations("Canvas");
  const platform = useShortcutPlatform();
  const keys = (id: ShortcutId) => shortcutKeys(id, platform).join("+");
  const fmt = useCanvasFormat();
  const colorTrigger = useRef<HTMLSpanElement>(null);
  const [inlineColors, setInlineColors] = useState<string[]>([]);
  const [showColorDrawer, setShowColorDrawer] = useState(false);
  // Couleurs récentes / de marque persistées dans le thème (survivent au
  // rechargement et au changement de navigateur, via cv_data JSONB).
  const recentColors = swatches(...inlineColors, ...(theme.recentColors ?? [])).slice(0, 8);
  const brandColors = theme.brandColors ?? [];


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

  // What the formatting commands act on, shown next to them: selected text,
  // the selected blocks, the field being edited, or (nothing selected) the
  // theme of the whole CV — then only font, size and colour apply.
  const scope: "text" | "block" | "field" | "theme" = fmt.state.hasSelection
    ? "text"
    : selectedIds.length >= 1
      ? "block"
      : fmt.activeEditor
        ? "field"
        : "theme";
  const noTarget = scope === "theme";
  // Selected blocks, else the block whose text is being edited.
  const editedBlock = (fmt.activeEditor?.closest("[data-block-id]") as HTMLElement | null)?.dataset.blockId;
  const editedBlockIds = selectedIds.length ? selectedIds : editedBlock ? [editedBlock] : [];
  const scopeLabel =
    scope === "text" ? t("scope_text")
      : scope === "block" ? t("scope_blocks", { count: selectedIds.length })
        : scope === "field" ? t("scope_field")
          : t("scope_theme");

  const handlePickColor = (color: string) => {
    const c = normalizeHex(color);
    if (noTarget) {
      onThemeChange({ textColor: c, recentColors: recentWith(theme, c) });
    } else {
      if (applyFmt(() => fmt.exec("foreColor", color), () => onBlockCommand?.("foreColor", color) ?? false)) {
        setInlineColors(previous => swatches(c, ...previous).slice(0, 8));
      }
    }
    setShowColorDrawer(false);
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

  // The inspector and assistant can resize this row independently of the window.
  const rowRef = useRef<HTMLDivElement>(null);
  const [rowWidth, setRowWidth] = useState(0);
  useEffect(() => {
    const el = rowRef.current;
    if (!el || typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver((entries) => setRowWidth(entries[0].contentRect.width));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  const compact = rowWidth < (formatHost ? 900 : VIEW_INLINE_PX);
  const formatInMore = !formatHost && rowWidth < 920;
  const advancedInMore = rowWidth < ADVANCED_INLINE_PX;

  // Advanced formatting (alignment, lists, extras, headings): inline on a wide
  // bar, in "More" on a narrow one.
  const advancedGroups = (
    <>
          <Divider />
          <ToolGroup wrap={!!formatHost}>
            <ToolButton
              title={t("format_align_left")}
              disabled={noTarget}
              active={currentAlign === "left"}
              onClick={() => alignRun("justifyLeft", "left")}
            >
              <AlignLeft size={13} />
            </ToolButton>
            <ToolButton
              title={t("format_align_center")}
              disabled={noTarget}
              active={currentAlign === "center"}
              onClick={() => alignRun("justifyCenter", "center")}
            >
              <AlignCenter size={13} />
            </ToolButton>
            <ToolButton
              title={t("format_align_right")}
              disabled={noTarget}
              active={currentAlign === "right"}
              onClick={() => alignRun("justifyRight", "right")}
            >
              <AlignRight size={13} />
            </ToolButton>
            <ToolButton
              title={t("format_align_justify")}
              disabled={noTarget}
              active={currentAlign === "justify"}
              onClick={() => alignRun("justifyFull", "justify")}
            >
              <AlignJustify size={13} />
            </ToolButton>
            <ToolButton
              title={t("format_list_bullet")}
              disabled={!fmt.activeEditor}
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
              disabled={noTarget}
              ToolButton={ToolButton}
            />
          </ToolGroup>

          <ToolGroup>
            <ToolButton title={t("format_heading_1")} disabled={noTarget} onClick={() => applyHeading(1.6)}>
              <Heading1 size={13} strokeWidth={2.5} />
            </ToolButton>
            <ToolButton title={t("format_heading_2")} disabled={noTarget} onClick={() => applyHeading(1.3)}>
              <Heading2 size={13} strokeWidth={2.5} />
            </ToolButton>
          </ToolGroup>
    </>
  );

  // Commandes de vue : en ligne sur une barre large, dans le menu « … » sinon.
  const viewGroups = (
    <>
            {/* Page controls */}
            <ToolGroup wrap={compact}>
              <ToolButton onClick={onAddPage} title={t("add_page")} text={t("add_page")}>
                <FilePlus size={12} />
              </ToolButton>
              {data && onDataChange && (
                <PaginationMenu
                  data={data}
                  selectedIds={editedBlockIds}
                  pageCount={pageCount}
                  pageOf={(id) => blockPage?.(id) ?? 0}
                  onChange={onDataChange}
                  onReflow={onReflow}
                />
              )}
              {/* La suppression de page se fait via le menu contextuel (clic droit
                  sur la page) — plus de bouton corbeille ici. */}
            </ToolGroup>

            {/* Canvas tools : realign */}
            <ToolGroup>
              <ToolButton onClick={onRealign} title={t("realign_tooltip")} text={t("realign")}>
                <RotateCcw size={12} />
              </ToolButton>
            </ToolGroup>

            {/* Info / shortcuts — single icon, tooltip on hover instead of the
                long help-text strip that used to swallow horizontal space. */}
            <Divider />
            <ShortcutsHelpButton />
    </>
  );

  const formatControls = (
    <>
          <span
            data-format-scope={scope}
            role="status"
            aria-live="polite"
            title={t("scope_title", { scope: scopeLabel })}
            className={cn(
              // Fixed width: the controls never shift when the scope changes.
              "w-[7.5rem] shrink-0 truncate rounded px-1.5 py-0.5 text-center text-xs font-medium",
              noTarget ? "bg-muted text-muted-foreground" : "bg-primary/10 text-primary",
            )}
          >
            {scopeLabel}
          </span>
          <ToolGroup>
            <FontFamilyPicker
              value={activeFont}
              recent={theme.recentFonts ?? []}
              onChange={(f) => {
                // Sélection de texte → applique au texte ; sinon, au(x) bloc(s)
                // sélectionné(s). Reflow car la hauteur peut changer.
                const stack = FONT_FAMILIES[f].stack;
                if (noTarget) {
                  onThemeChange({ fontFamily: f, recentFonts: [f, ...(theme.recentFonts ?? []).filter((x) => x !== f)].slice(0, 5) }, { reflow: true });
                  return;
                }
                if (applyFmt(() => fmt.applyInlineStyle("font-family", stack), () => onBlockStyles?.({ "font-family": stack }) ?? false, true)) {
                  onThemeChange({ recentFonts: [f, ...(theme.recentFonts ?? []).filter((x) => x !== f)].slice(0, 5) });
                }
              }}
            />
            <FontSizeStepper
              size={fmt.state.fontSize ?? pendingSize}
              onChange={(v) => {
                setPendingSize(v);
                if (noTarget) {
                  onThemeChange({ fontSize: v }, { reflow: true });
                  return;
                }
                // Un changement de taille modifie la hauteur du bloc → re-stack.
                applyFmt(() => fmt.applyInlineStyle("font-size", `${v}pt`), () => onBlockStyles?.({ "font-size": `${v}pt` }) ?? false, true);
              }}
            />
          </ToolGroup>

          <ToolGroup>
            <span ref={colorTrigger} className="inline-flex">
              <ToolButton
                title={t("format_text_color_open")}
                expanded={showColorDrawer} active={showColorDrawer}
                onClick={() => setShowColorDrawer((v) => !v)}
                className="px-1.5"
              >
                <span className="flex flex-col items-center leading-none">
                  <span className="text-xs font-bold text-foreground">A</span>
                  <span
                    className="block h-[3px] w-3.5 rounded-sm"
                    style={{ backgroundColor: currentColor }}
                  />
                </span>
              </ToolButton>
            </span>
            {swatches(theme.primaryColor, ...recentColors.slice(0, 1), ...brandColors, ...recentColors, "#18181b", "#214d87").slice(0, 3).map(color =>
              <ToolButton key={color} title={t("apply_color", { color })}
                active={currentColor === color} onClick={() => handlePickColor(color)}>
                <span className="size-4 rounded-full border border-divider" style={{ backgroundColor: color }} />
              </ToolButton>)}
          </ToolGroup>

          {(!formatHost || !noTarget) && <>
          <ToolGroup>
            <ToolButton
              title={t("format_bold", { shortcut: keys("bold") })}
              disabled={noTarget}
              active={fmt.state.bold}
              onClick={() => applyFmt(() => fmt.exec("bold"), () => onBlockCommand?.("bold", undefined, { toggle: true }) ?? false)}
            >
              <Bold size={13} strokeWidth={2.5} />
            </ToolButton>
            <ToolButton
              title={t("format_semibold")}
              disabled={noTarget}
              active={fmt.state.semibold && !fmt.state.bold}
              onClick={() => {
                // Toggle in an editor (600 ↔ normal); on selected blocks, apply 600.
                const w = fmt.state.semibold ? "normal" : "600";
                applyFmt(() => fmt.applyInlineStyle("font-weight", w), () => onBlockStyles?.({ "font-weight": "600" }) ?? false);
              }}
            >
              {/* Distinct from Bold: a two-letter mark at weight 600. */}
              <span aria-hidden className="text-xs leading-none tracking-tight" style={{ fontWeight: 600 }}>{t("format_semibold_glyph")}</span>
            </ToolButton>
            <ToolButton
              title={t("format_italic", { shortcut: keys("italic") })}
              disabled={noTarget}
              active={fmt.state.italic}
              onClick={() => applyFmt(() => fmt.exec("italic"), () => onBlockCommand?.("italic", undefined, { toggle: true }) ?? false)}
            >
              <Italic size={13} strokeWidth={2.5} />
            </ToolButton>
            <ToolButton
              title={t("format_underline", { shortcut: keys("underline") })}
              disabled={noTarget}
              active={fmt.state.underline}
              onClick={() => applyFmt(() => fmt.exec("underline"), () => onBlockCommand?.("underline", undefined, { toggle: true }) ?? false)}
            >
              <Underline size={13} strokeWidth={2.5} />
            </ToolButton>
            <ToolButton
              title={t("format_strike")}
              disabled={noTarget}
              active={fmt.state.strike}
              onClick={() => applyFmt(() => fmt.exec("strikeThrough"), () => onBlockCommand?.("strikeThrough", undefined, { toggle: true }) ?? false)}
            >
              <Strikethrough size={13} strokeWidth={2.5} />
            </ToolButton>
          </ToolGroup>

          {(formatHost || !advancedInMore) && advancedGroups}
          </>}
    </>

  );

  return (
    <>
      {/* Format bar: always visible, one line, flat. Commands keep the
          TipTap selection (buttons never take focus on mousedown). */}
      <div
        data-canvas-toolbar
        data-tour="canvas-toolbar"
        role="toolbar"
        aria-label={t("toolbar_label")}
        className="@container/tools relative z-30 w-full shrink-0 border-b border-divider bg-chrome"
      >
        <div ref={rowRef} data-narrow={rowWidth < LABELS_PX || undefined} className="flex min-h-10 min-w-0 flex-wrap items-center gap-1 px-3 py-1">
          <ToolGroup>
            <ToolButton title={t("undo", { shortcut: keys("undo") })} text={t("undo_short")} disabled={!canUndo} onClick={() => onUndo?.()}>
              <Undo2 size={13} strokeWidth={2.25} />
            </ToolButton>
            <ToolButton title={t("redo", { shortcut: keys("redo") })} text={t("redo_short")} disabled={!canRedo} onClick={() => onRedo?.()}>
              <Redo2 size={13} strokeWidth={2.25} />
            </ToolButton>
          </ToolGroup>

          <button type="button" data-toggle-inspector aria-pressed={inspectorOpen} aria-controls={inspectorOpen ? "canvas-theme-inspector" : undefined}
            onClick={onToggleInspector} className={toolbarPill(inspectorOpen)} title={t("inspector")}>
            <LayoutPanelLeft size={12} />
            <span className="toolbar-pill-label">{t("inspector")}</span>
          </button>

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
              <span className="toolbar-pill-label">{t("layers")}</span>
            </button>
          )}

          {/* ── Format group : font · size · A · B I U S · align · lists · H1 H2 ── */}
          {textTools && !formatInMore && (formatHost
            ? createPortal(<div className="flex flex-wrap items-center gap-2 [&_[data-tool-group]]:border-0 [&_[data-tool-group]]:pl-0">{formatControls}</div>, formatHost)
            : formatControls)}

          {/* Push the layout controls to the right edge */}
          {/* Sur une barre étroite, les commandes de vue (pages, fond, aide)
              passent dans un menu « … » pour garder une seule ligne. */}
          {/* View controls on the right; on a narrow bar they move, with the
              advanced formatting, into "More" (same order every time). */}
          <div className="ml-auto flex shrink-0 items-center gap-1">
            {compact ? (
              <MoreMenu title={t("toolbar_more")}>
                {textTools && formatInMore && formatControls}
                {textTools && !formatHost && advancedInMore && advancedGroups}
                {viewGroups}
              </MoreMenu>
            ) : (
              viewGroups
            )}
          </div>
        </div>
      </div>

      <ColorDrawer
        trigger={colorTrigger}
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
export function CanvasStatusBar({ language, pageSize, page, pageCount, zoom, onPage, onZoom, onFit }: {
  language: string; pageSize: string; page: number; pageCount: number; zoom: number;
  onPage: (index: number) => void; onZoom: (value: number) => void; onFit: () => void;
}) {
  const t = useTranslations("Canvas");
  const platform = useShortcutPlatform();
  return (
    <div data-canvas-toolbar role="group" aria-label={t("view_controls")}
      className="@container/status flex min-h-[26px] shrink-0 items-center gap-2 border-t border-divider bg-chrome px-3 [&_button]:h-6">
      {pageCount > 1 ? (
        <Select value={String(page)} onValueChange={value => { if (value !== null) onPage(Number(value)); }}>
          <SelectTrigger size="xs" aria-label={t("select_page")}>
            <SelectValue>{t("page_position", { page: page + 1, count: pageCount })}</SelectValue>
          </SelectTrigger>
          <SelectContent side="top">
            <SelectGroup>
              {Array.from({ length: pageCount }, (_, index) => (
                <SelectItem key={index} value={String(index)}>{t("page_position", { page: index + 1, count: pageCount })}</SelectItem>
              ))}
            </SelectGroup>
          </SelectContent>
        </Select>
      ) : <span className="text-xs text-muted-foreground">{t("page_position", { page: 1, count: 1 })}</span>}
      <span className="hidden text-xs text-muted-foreground @sm/status:inline">{language.toUpperCase()} · {pageSize}</span>
      <div className="ml-auto flex items-center gap-1">
        <ToolButton title={t("zoom_out")} disabled={zoom <= ZOOM_MIN} onClick={() => onZoom(Math.max(ZOOM_MIN, zoom - 0.1))}><Minus size={13} /></ToolButton>
        <span role="status" aria-label={t("zoom_level", { value: Math.round(zoom * 100) })} className="min-w-10 text-center text-xs tabular-nums">{Math.round(zoom * 100)}%</span>
        <ToolButton title={t("zoom_in")} disabled={zoom >= ZOOM_MAX} onClick={() => onZoom(Math.min(ZOOM_MAX, zoom + 0.1))}><Plus size={13} /></ToolButton>
        <ToolButton title={t("zoom_fit_tooltip", { shortcut: shortcutKeys("fitCanvas", platform).join("+") })} onClick={onFit} className="px-2 font-medium">{t("zoom_fit")}</ToolButton>
      </div>
    </div>
  );
}

function MoreMenu({ title, children }: { title: string; children: React.ReactNode }) {
  const [open, setOpen] = useState(false);
  const panelRef = useRef<HTMLDivElement>(null);
  const onKeyDown = (e: React.KeyboardEvent) => {
    if (!["ArrowDown", "ArrowUp", "ArrowLeft", "ArrowRight", "Home", "End"].includes(e.key)) return;
    if (e.target instanceof HTMLInputElement) return;
    const items = [...(panelRef.current?.querySelectorAll<HTMLElement>("button:not(:disabled)") ?? [])];
    const i = items.indexOf(document.activeElement as HTMLElement);
    if (i < 0 || items.length === 0) return;
    e.preventDefault();
    const next = e.key === "Home" ? 0 : e.key === "End" ? items.length - 1
      : (i + (e.key === "ArrowDown" || e.key === "ArrowRight" ? 1 : -1) + items.length) % items.length;
    items[next].focus();
  };
  return (
    <Popover.Root open={open} onOpenChange={setOpen}>
      <Popover.Trigger aria-label={title} title={title} className={toolbarPill(open)} onMouseDown={event => event.preventDefault()}>
        <MoreHorizontal size={14} />
        <span className="text-xs @max-[400px]/tools:sr-only">{title}</span>
      </Popover.Trigger>
      <PopoverContent ref={panelRef} data-canvas-toolbar align="end" aria-label={title}
        onKeyDown={onKeyDown} initialFocus={type => type === "keyboard"} finalFocus={type => type === "keyboard"}
        className="p-2 flex w-max max-w-[min(420px,calc(100vw-2rem))] max-h-[min(55dvh,var(--available-height))] overflow-auto flex-col items-start gap-2 [&>[data-tool-group]]:border-l-0 [&>[data-tool-group]]:pl-0 [&_[data-divider]]:hidden">
          {children}
      </PopoverContent>
    </Popover.Root>
  );
}

function Divider() {
  return <div data-divider aria-hidden className="mx-1 h-4 w-px shrink-0 bg-divider" />;
}

function ToolGroup({ children, wrap }: { children: React.ReactNode; wrap?: boolean }) {
  return (
    <div data-tool-group className={cn("flex items-center gap-px border-l border-divider pl-1 first:border-l-0 first:pl-0", wrap ? "max-w-full flex-wrap" : "h-7 shrink-0")}>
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
  /** For a button that opens a menu. */
  expanded?: boolean;
  /** Short label shown next to the icon when labels are on (Settings › General). */
  text?: string;
}

function ToolButton({ children, onClick, active, destructive, disabled, title, className, expanded, text }: ToolButtonProps) {
  const labels = useToolbarLabels();
  return (
    <IconButton
      label={title ?? ""}
      onClick={onClick}
      disabled={disabled}
      // Keep the TipTap selection when applying a formatting command.
      onMouseDown={(event) => event.preventDefault()}
      aria-pressed={expanded === undefined ? active : undefined}
      aria-expanded={expanded}
      variant={destructive ? "destructive" : "ghost"}
      className={cn("w-auto min-w-7 px-1 text-xs", text && labels && "gap-1 px-1.5", active && "bg-selected text-primary", className)}
    >
      {children}
      {text && labels && <span className="toolbar-pill-label">{text}</span>}
    </IconButton>
  );
}

function FontSizeStepper({
  size,
  onChange,
  disabled,
}: {
  size: number;
  onChange: (v: number) => void;
  disabled?: boolean;
}) {
  const t = useTranslations("Canvas");
  const locale = useLocale();
  const clamp = (v: number) => Math.max(6, Math.min(72, Math.round(v * 10) / 10));
  const show = (v: number) => new Intl.NumberFormat(locale, { maximumFractionDigits: 1 }).format(v);
  // Buffer the typed value as a string so the user can clear the field and
  // type "12" without the parent re-rendering "1" then "12". We sync to the
  // incoming `size` prop using the compare-during-render pattern (no effect).
  const [draft, setDraft] = useState(show(size));
  const [lastSeenSize, setLastSeenSize] = useState(size);
  if (lastSeenSize !== size) {
    setLastSeenSize(size);
    setDraft(show(size));
  }
  // "10,5" and "10.5" are both accepted; anything else restores the last valid size.
  const commitDraft = () => {
    const v = parseFontSize(draft);
    if (v === null) {
      setDraft(show(size));
      return;
    }
    const next = clamp(v);
    setDraft(show(next));
    if (next !== size) onChange(next);
  };
  return (
    <div className="flex items-center" title={t("format_size")}>
      <ToolButton onClick={() => onChange(clamp(Math.ceil(size - 1)))} title={t("font_size_decrease")} disabled={disabled}>
        <Minus size={12} />
      </ToolButton>
      <input
        type="text"
        inputMode="decimal"
        value={draft}
        onChange={(e) => setDraft(e.target.value)}
        onBlur={commitDraft}
        onKeyDown={(e) => {
          if (e.key === "Enter") { e.preventDefault(); commitDraft(); }
          if (e.key === "Escape") { setDraft(show(size)); (e.target as HTMLInputElement).blur(); }
        }}
        aria-label={t("format_size")}
        disabled={disabled}
        className="h-5 w-8 text-center bg-background border border-border/60 rounded text-xs font-mono font-semibold text-foreground"
      />
      <ToolButton onClick={() => onChange(clamp(Math.floor(size + 1)))} title={t("font_size_increase")} disabled={disabled}>
        <Plus size={12} />
      </ToolButton>
    </div>
  );
}

function ShortcutsHelpButton() {
  const t = useTranslations("Canvas");
  const platform = useShortcutPlatform();
  const [open, setOpen] = useState(false);
  return (
    <ToolPopover label={t("shortcuts_help")} icon={<Info size={14} />} open={open} onOpenChange={setOpen}
      className="w-72 p-3 leading-relaxed">
            <div className="font-semibold text-xs text-foreground mb-1.5">{t("shortcuts_title")}</div>
            <div className="text-muted-foreground">{t("hint", {
              group: shortcutKeys("groupBlocks", platform).join("+"),
              fit: shortcutKeys("fitCanvas", platform).join("+"),
              undo: shortcutKeys("undo", platform).join("+"),
            })}</div>
    </ToolPopover>
  );
}
