"use client";

import { SidebarPanel, useSidebarHost } from "@/components/workspace/Sidebar";

import { Button } from "@/components/ui/button";
import { FocusMode } from "@/components/workspace/FocusMode";
import { cvLanguage } from "@/lib/cv-i18n";
import { SelectionFields } from "./canvas/SelectionFields";
import { createPortal } from "react-dom";
import React, { useState, useRef, useEffect, useMemo, useCallback } from "react";
import { useTranslations } from "next-intl";
import type { CVData, FreeElement, FreeElementKind } from "@/types/cv";
import { createFreeElement, findFreeSpot, freeElementPos, freeElementsOnPage, freeImagesSize, isFreeElementId, MAX_FREE_IMAGES_TOTAL_CHARS } from "@/lib/free-elements";
import { toast } from "sonner";
import type { InsertedImage } from "./canvas/InsertMenu";
import type { CvIconName } from "@/lib/cv-icons";
import {
  defaultLayout,
  getDefaultPositions,
  getDefaultPhotoPosition,
  getParentSectionId,
  getPageBlockIds,
  dedupePages,
  hasDuplicateSections,
  getSectionLabel,
  isModernTemplate,
  isCanadianTemplate,
  getColumnSections,
  getSectionBlockIds,
  computeDefaultPositions,
} from "@/lib/cv-layout";
import { isCollectionTemplate } from "@/lib/cv-templates";
import { bakeFreeElementPositions } from "@/lib/free-elements";
import type { LayerColumn } from "./canvas/LayersPanel";
import { Lock } from "@/components/icons";
import { CANVAS_SELECTION_EVENT } from "@/lib/ai-scope";
import { stripHtml } from "@/utils/strip-html";
import { SELECTION_COLOR, selectionTint, PageDimsContext, PT_TO_PX } from "./cv-canvas-primitives";
import { getPageDims } from "@/lib/page-size";
import { type BlockTheme } from "./canvas/BlockContent";
import { CanvasStatusBar, CanvasToolbar } from "./canvas/CanvasToolbar";
import { CanvasFormatProvider } from "./canvas/use-canvas-format";
import { FONT_FAMILIES } from "@/lib/cv-fonts";
import { ThemePanel } from "./canvas/ThemePanel";
import { ContextMenu } from "./canvas/ContextMenu";
import { OverflowBanner } from "./canvas/OverflowBanner";
import { MultiSelectToolbar } from "./canvas/MultiSelectToolbar";
import { useCanvasInteractions, type GrabOffset, type DropMember } from "./canvas/use-canvas-interactions";
import { useBlockActions } from "./canvas/use-block-actions";
import { useSelectionFormat } from "./canvas/use-selection-format";
import { useMarquee } from "./canvas/use-marquee";
import type { BlockPos } from "./canvas/snap";
import { useUndoRedo } from "./canvas/use-undo-redo";
import { AUTO_REFLOW_KEY } from "./canvas/constants";
import { useCanvasZoom } from "./canvas/use-canvas-zoom";
import { useSpacePan } from "./canvas/use-space-pan";
import { usePageManagement } from "./canvas/use-page-management";
import { useGrouping } from "./canvas/use-grouping";
import { useAlignment } from "./canvas/use-alignment";
import { useCanvasPagination } from "./canvas/use-canvas-pagination";
import { usePageRouting } from "./canvas/use-page-routing";
import { useKeyboardShortcuts } from "./canvas/use-keyboard-shortcuts";
import { useContextMenu } from "./canvas/use-context-menu";
import { useLayers } from "./canvas/use-layers";
import { LayersPanel } from "./canvas/LayersPanel";
import { getHeaderBlockIds } from "./canvas/block-helpers";
import { CanvasPage } from "./canvas/CanvasPage";
import { CanvasBlock } from "./canvas/CanvasBlock";
import { FreeElementStyleBar } from "./canvas/FreeElementStyleBar";

interface CVInteractiveCanvasProps {
  commandHost?: HTMLElement | null;
  onReplaceAssistant?: () => void;
  data: CVData;
  /** Reçoit la clé du document visé (refus côté parent si ce n'est plus lui). */
  onChange: (newData: CVData, docKey?: string) => void;
  template: string;
  originalData?: CVData | null;
  onOverflowChange?: (isOverflowing: boolean) => void;
  /** Identité du document affiché (profil ou version, dans une langue) :
   *  l'historique d'annulation lui appartient. */
  documentKey?: string;
}

export default function CVInteractiveCanvas({ onReplaceAssistant, commandHost, data, onChange: onChangeProp, template, onOverflowChange, documentKey }: CVInteractiveCanvasProps) {
  const t = useTranslations("Canvas");

  // ── Undo / Redo ───────────────────────────────────────────────────────────
  const { onChange, undo: undoData, redo: redoData, canUndo, canRedo } = useUndoRedo(data, onChangeProp, documentKey);
  // Historique unifié texte + blocs : avant d'annuler, on commite l'éditeur de
  // texte actif (blur → onChange) pour que la frappe en cours soit un pas
  // d'historique comme les autres, puis on annule.
  const flushActiveEditor = () => {
    const el = document.activeElement as HTMLElement | null;
    if (el?.isContentEditable) el.blur();
  };
  const undo = useCallback(() => {
    flushActiveEditor();
    undoData();
  }, [undoData]);
  const redo = useCallback(() => {
    flushActiveEditor();
    redoData();
  }, [redoData]);

  // ── Layout & thème dérivés ──────────────────────────────────────────────────
  const layout = data.layout ?? defaultLayout();
  // Format de page actif (A4 / Letter) : partagé par la page, le zoom et la pagination.
  const pageDims = getPageDims(layout);
  const theme = layout.theme ?? {};
  const isChaima = isModernTemplate(template);

  const primaryColor = theme.primaryColor || (isChaima ? "#fbbf24" : "#1a1a1a");
  const textColor = theme.textColor || "#27272a";
  const sidebarBg = theme.sidebarBg || (isChaima ? "#f4f4f5" : "transparent");
  const sidebarWidth = layout.sidebarWidth ?? (isChaima ? 175 : 165);
  const photoSize = getDefaultPhotoPosition(template, sidebarWidth).w;
  const pageBg = theme.pageBg || "#ffffff";
  const fontStack = FONT_FAMILIES[theme.fontFamily ?? "sans"].stack;

  const blockTheme: BlockTheme = {
    collection: isCollectionTemplate(template),
    isChaima,
    primaryColor,
    baseFontSize: theme.fontSize ?? (isChaima ? 9.5 : 10),
    headingFontSize: theme.headingSize ?? 12,
    lineHeight: theme.lineHeight ?? 1.15,
    photoSize,
    skillMode: theme.skillMode,
    cvTheme: theme,
  };

  const pagesKey = useMemo(
    () => layout.pages.map((p) => `${p.main.join(",")}|${p.sidebar.join(",")}`).join("||"),
    [layout.pages]
  );

  // Structural key: only recalculate positions when the NUMBER of items changes
  // (not on every text edit). Text edits change data identity but don't affect
  // block positions — only adding/removing experiences/skills/etc. does.
  const structuralKey = useMemo(
    () =>
      `${data.experiences?.length ?? 0}_${data.projects?.length ?? 0}_${data.skills?.length ?? 0}_${data.education?.length ?? 0}_${data.spokenLanguages?.length ?? 0}_${data.customSections?.length ?? 0}_${data.personalInfo?.photo ? 1 : 0}_${data.personalInfo?.portfolio ? 1 : 0}_${data.personalInfo?.birthDate ? 1 : 0}_${data.personalInfo?.certifications?.length ?? 0}_${data.personalInfo?.interests?.length ?? 0}`,
    [data.experiences?.length, data.projects?.length, data.skills?.length, data.education?.length, data.spokenLanguages?.length, data.customSections?.length, data.personalInfo?.photo, data.personalInfo?.portfolio, data.personalInfo?.birthDate, data.personalInfo?.certifications?.length, data.personalInfo?.interests?.length]
  );

  const defaultPositions = useMemo(
    () => getDefaultPositions(template, data),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [template, structuralKey, layout.sidebarWidth, pagesKey]
  );

  // Résout un drop drag-and-drop inter-pages (assigné par usePageRouting via la
  // ref ; lu par useCanvasInteractions au mouseup).
  const resolveDropRef = useRef<((primaryId: string, clientX: number, clientY: number, grab: GrabOffset, members: DropMember[]) => boolean) | null>(null);

  // ── Interactions de base (sélection / drag / resize / lasso) ────────────────
  const groupScaledRef = useRef<(() => void) | null>(null);
  const {
    selectedIds,
    setSelectedIds,
    clearSelection,
    snapGuides,
    isDragging,
    isResizing,
    resizeCursor,
    handleScaleChange,
    startDrag,
    startResize,
    startSidebarResize,
  } = useCanvasInteractions({ data, template, defaultPositions, onChange, resolveDropRef, onGroupScaled: () => groupScaledRef.current?.() });

  const { autoHeight, resetPosition, canDuplicate, duplicateItem, pasteItems, canDeleteBlock, deleteBlock, deleteBlocks, hideSectionOf, hideSectionsOf, addItem, canMoveItem, moveItem } =
    useBlockActions({ data, defaultPositions, onChange });

  /** Delete key / menu on a selection: every eligible element in one undo step.
   *  A selection made only of section blocks hides those sections (explicit);
   *  in a mixed selection, sections are never hidden as a side effect. */
  const deleteSelected = useCallback((ids: string[]) => {
    const result = deleteBlocks(ids);
    const locked = result.skipped.filter((s) => s.reason === "locked").length;
    const kept = result.skipped.filter((s) => s.reason === "protected");
    if (result.deleted.length === 0 && locked === 0) {
      const hidden = hideSectionsOf(ids);
      if (hidden.length) toast.message(t("delete_sections_hidden", { count: hidden.length }));
      else if (kept.length) toast.message(t("delete_nothing"));
      return;
    }
    const parts = [
      result.deleted.length ? t("delete_done", { count: result.deleted.length }) : "",
      locked ? t("delete_kept_locked", { count: locked }) : "",
      kept.length && result.deleted.length ? t("delete_kept_sections") : "",
    ].filter(Boolean);
    if (locked || kept.length) toast.message(parts.join(" "));
  }, [deleteBlocks, hideSectionsOf, t]);

  // Formatage au niveau bloc (sur la donnée, un seul onChange) : sélectionner un
  // bloc = styliser tout son texte. SET pour couleur/police, bascule pour gras…
  const { applyStyles, toggleCommand, clearFormat } = useSelectionFormat({ data, onChange });

  // The assistant preselects its edit scope from the canvas selection (the user can change it).
  useEffect(() => {
    if (selectedIds.length) window.dispatchEvent(new CustomEvent(CANVAS_SELECTION_EVENT, { detail: selectedIds }));
  }, [selectedIds]);
  const canFormatSelection = selectedIds.some((id) => id !== "photo" && (!isFreeElementId(id) || layout.freeElements?.find((f) => f.id === id)?.kind === "text"));
  // Pont vers les barres d'outils : foreColor / hiliteColor = SET couleur ;
  // removeFormat = tout effacer ; le reste = bascule.
  const runBlockCommand = (command: string, value?: string) => {
    if (command === "foreColor") return applyStyles(selectedIds, { color: value ?? "#000000" });
    if (command === "hiliteColor") {
      return value && value !== "transparent"
        ? applyStyles(selectedIds, { "background-color": value })
        : clearBackground();
    }
    if (command === "removeFormat") return clearFormat(selectedIds);
    return toggleCommand(selectedIds, command);
  };
  // Retirer le surlignage d'un bloc = retirer la déclaration background-color.
  const clearBackground = () => applyStyles(selectedIds, { "background-color": "transparent" });

  const { marqueeRect, startMarquee } = useMarquee(setSelectedIds);

  // ── Refs des conteneurs ─────────────────────────────────────────────────────
  const canvasContainerRef = useRef<HTMLDivElement>(null);
  const scrollContainerRef = useRef<HTMLDivElement>(null);

  // ── Zoom / Pan / Pages ──────────────────────────────────────────────────────
  const { zoom, setZoom, fitToScreen, onScaleChange } = useCanvasZoom({ scrollContainerRef, onScaleChange: handleScaleChange, pageWidthPx: pageDims.widthPt * PT_TO_PX });
  const { activePageIndex, setActivePageIndex, addPage, removePage } = usePageManagement({ layout, data, onChange });
  const { spaceHeldRef, isSpaceHeld, isPanningActive, handlePanCapture } = useSpacePan({ scrollContainerRef });

  // Quadrillage affiché PAR DÉFAUT ; le bouton de la barre d'outils le retire
  // (cycle grid → neutral → dots → grid).

  // Auto-réparation : un layout corrompu (section référencée 2× après un
  // déplacement) provoque des clés dupliquées et des blocs empilés. On dé-duplique.
  useEffect(() => {
    if (hasDuplicateSections(layout.pages)) {
      // A repair, not an edit: no undo step.
      onChange({ ...data, layout: { ...layout, pages: dedupePages(layout.pages) } }, AUTO_REFLOW_KEY);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pagesKey]);

  const savedPositions = useMemo(() => layout.absolutePositions ?? {}, [layout.absolutePositions]);
  const absolutePositions: Record<string, BlockPos> = useMemo(
    () => ({ ...defaultPositions, ...savedPositions }),
    [defaultPositions, savedPositions]
  );

  // ── Pagination / reflow / débordement / thème ───────────────────────────────
  const { measureHeightPt, buildPaginatedLayout, realign, realignAfterRender, realignPreservingAfterRender, updateTheme, paginate, isOverflowing, pageHeightPx } = useCanvasPagination({
    data,
    layout,
    template,
    onChange,
    onOverflowChange,
    absolutePositions,
  });

  // Après un resize d'angle sur une sélection multiple : réalignement (le
  // hook d'interactions est créé avant la pagination → passage par une ref).
  useEffect(() => {
    groupScaledRef.current = realignPreservingAfterRender;
  }, [realignPreservingAfterRender]);

  /** Sélection multiple : agrandit / réduit le texte de TOUS les blocs choisis
   *  d'un coup (même mécanisme que la poignée d'angle : `fontScale`, rendu aussi
   *  dans le PDF), puis réaligne pour éviter les chevauchements. Des clics
   *  rapprochés forment un seul pas d'annulation. */
  const scaleSelectedText = (factor: number) => {
    const saved = layout.absolutePositions ?? {};
    const next = { ...saved };
    let changed = false;
    for (const id of new Set(selectedIds)) {
      const pos = absolutePositions[id];
      if (!pos || id === "photo" || pos.locked) continue;
      const scale = Math.min(3, Math.max(0.4, Math.round((pos.fontScale ?? 1) * factor * 100) / 100));
      if (scale === (pos.fontScale ?? 1)) continue;
      next[id] = { ...(saved[id] ?? pos), fontScale: scale };
      changed = true;
    }
    if (!changed) return;
    onChange({ ...data, layout: { ...layout, absolutePositions: next } }, "text-scale");
    realignPreservingAfterRender();
  };

  // Bannière de débordement : « Réduire l'espacement » baisse d'un pas l'écart
  // entre sections (−2 pt, min 2) et l'interligne (−0,05, min 1,0), puis ré-empile
  // les blocs sur les hauteurs re-mesurées (le placement manuel qui débordait
  // est abandonné ; une 2ᵉ page n'est créée que si ça ne tient toujours pas).
  const curGap = theme.sectionMargin ?? 8;
  const curLh = theme.lineHeight ?? 1.15;
  const canTighten = curGap > 2 || curLh > 1.0;
  const tightenSpacing = () => {
    updateTheme({
      sectionMargin: Math.max(2, curGap - 2),
      lineHeight: Math.max(1.0, Math.round((curLh - 0.05) * 100) / 100),
    });
    realignAfterRender();
  };

  // ── Groupement / alignement ─────────────────────────────────────────────────
  const { selectionHasGroup, groupSelected, ungroupSelected } = useGrouping({ selectedIds, layout, data, onChange, defaultPositions });
  const { alignSelected, setBlocksTextAlign, selectedTextAlign } = useAlignment({ selectedIds, layout, data, onChange, defaultPositions, measureHeightPt });

  // ── Routage inter-pages (déplacement de section, drop) ──────────────────────
  const { moveSectionToPage, pageOfSection, homePageOf } = usePageRouting({
    data,
    layout,
    template,
    defaultPositions,
    onChange,
    setActivePageIndex,
    resolveDropRef,
  });

  // ── Raccourcis clavier ──────────────────────────────────────────────────────
  // Ctrl+A : tous les blocs de la page active (en-tête compris sur la page 1),
  // même liste que celle rendue par CanvasPage.
  const getActivePageBlockIds = useCallback(() => {
    const { sidebar, main } = getPageBlockIds(layout, data, activePageIndex);
    return [...(activePageIndex === 0 ? getHeaderBlockIds(data, template) : []), ...sidebar, ...main];
  }, [layout, data, activePageIndex, template]);

  useKeyboardShortcuts({
    selectedIds,
    layout,
    data,
    defaultPositions,
    onChange,
    clearSelection,
    canDuplicate,
    duplicateItem,
    pasteItems,
    getActivePageBlockIds,
    setSelectedIds,
    deleteSelected,
    undo,
    redo,
    fitToScreen,
    groupSelected,
    ungroupSelected,
  });

  // ── Calques (ordre de superposition, masquer, verrouiller) ─────────────────
  const headerBlockIds = useMemo(() => getHeaderBlockIds(data, template), [data, template]);
  const layers = useLayers({ data, layout, headerBlockIds, defaultPositions, onChange, homePageOf });
  const home = useTranslations("Home");
  const [formatHost, setFormatHost] = useState<HTMLDivElement | null>(null);
  const sidebar = useSidebarHost("cv");
  const [layersOpen, setLayersOpen] = useState(false);
  const [inspectorPreference, setInspectorOpen] = useState(false);
  const [wide, setWide] = useState(false);
  useEffect(() => {
    const root = canvasContainerRef.current;
    if (!root) return;
    const observer = new ResizeObserver(([entry]) => setWide(entry.contentRect.width >= 1080));
    observer.observe(root);
    return () => observer.disconnect();
  }, []);
  const focus = React.useContext(FocusMode);
  const workspace = useTranslations("Workspace");
  const inspectorOpen = !focus.active && !onReplaceAssistant && inspectorPreference;
  const paneVisible = !!onReplaceAssistant || inspectorOpen;
  useEffect(() => {
    if (!paneVisible) return;
    const narrow = window.matchMedia("(width < 80rem)");
    // The page wrapper already scales to its available width at zoom 1.
    const fit = () => { if (narrow.matches) setZoom(1); };
    const frame = requestAnimationFrame(fit);
    narrow.addEventListener("change", fit);
    return () => {
      cancelAnimationFrame(frame);
      narrow.removeEventListener("change", fit);
    };
  }, [paneVisible, setZoom]);
  const [focusedBlock, setFocusedBlock] = useState<string>();
  const selected = selectedIds.length === 1 ? selectedIds[0] : selectedIds.length ? undefined : focusedBlock;
  const toggleInspector = (open: boolean) => {
    if (open) { focus.leave(); onReplaceAssistant?.(); }
    setInspectorOpen(open);
    requestAnimationFrame(() => document.querySelector<HTMLElement>(open ? "#canvas-theme-inspector h2" : "[data-toggle-inspector]")?.focus());
  };

  // ── Panneau « Sections » : ordre des sections sur la page, par colonne ──────
  const hasSidebarColumn = !isCanadianTemplate(template);
  const layerColumns = useMemo(() => {
    const cols = getColumnSections(layout);
    const item = (sectionId: string) => ({ id: sectionId, label: stripHtml(getSectionLabel(sectionId, data)) });
    const withContent = (ids: string[]) => ids.filter((s) => getSectionBlockIds(s, data).length > 0).map(item);
    return { sidebar: withContent(cols.sidebar), main: withContent(cols.main) };
  }, [layout, data]);
  /** Blocs du canvas couverts par une ligne du panneau (section → titre + contenus). */
  const blocksOfLayer = (id: string): string[] => (isFreeElementId(id) ? [id] : getSectionBlockIds(id, data));

  /** Déplace une section dans l'ordre de la page (et de colonne si besoin), puis
   *  remet la page en forme à partir des hauteurs réelles : le CV change aussitôt.
   *  Les réglages des blocs (masqué, verrou, taille du texte…) sont conservés. */
  const moveSection = (sectionId: string, column: LayerColumn, index: number) => {
    const cols = getColumnSections(layout);
    const sidebar = cols.sidebar.filter((s) => s !== sectionId);
    const main = cols.main.filter((s) => s !== sectionId);
    const target = column === "sidebar" && hasSidebarColumn ? sidebar : main;
    target.splice(Math.min(Math.max(0, index), target.length), 0, sectionId);
    if (sidebar.join() === cols.sidebar.join() && main.join() === cols.main.join()) return;
    const nextLayout = {
      ...layout,
      pages: [{ sidebar, main }],
      autoPaginated: false,
      // Les éléments libres gardent leur place exacte malgré la remise en page.
      freeElements: bakeFreeElementPositions(layout),
    };
    // La section prend TOUT DE SUITE la position horizontale et la largeur de sa
    // colonne d'arrivée : la remise en page mesure les hauteurs dans le DOM, et
    // des blocs encore à l'ancienne largeur donnaient de fausses hauteurs
    // (chevauchements dans la colonne étroite, trous au retour).
    const columnDefaults = computeDefaultPositions(template, { ...data, layout: nextLayout });
    const saved = layout.absolutePositions ?? defaultPositions;
    const positions = { ...saved };
    for (const blockId of getSectionBlockIds(sectionId, data)) {
      const d = columnDefaults[blockId];
      if (d) positions[blockId] = { ...(saved[blockId] ?? d), x: d.x, w: d.w };
    }
    const nextData = { ...data, layout: { ...nextLayout, absolutePositions: positions } };
    // Remise en page IMMÉDIATE dans le nouvel ordre (hauteurs mesurées) : les
    // blocs sont déjà rangés verticalement comme dans le panneau. Avant, le
    // ré-empilement automatique (qui trie par Y actuel) passait après et
    // remettait l'ancien ordre.
    const built = buildPaginatedLayout(nextData, nextData.layout, template);
    onChange(built ? { ...data, layout: built } : nextData, "section-order");
    // Changement de colonne : la largeur change, donc la hauteur aussi →
    // nouvelle mesure une fois le rendu à la bonne largeur.
    const changedColumn = cols.sidebar.includes(sectionId) !== sidebar.includes(sectionId);
    if (changedColumn) realignAfterRender();
  };

  // ── Menu contextuel ─────────────────────────────────────────────────────────
  const { menu, setMenu, openBlockMenu, openCanvasMenu, menuItems } = useContextMenu({
    data,
    layout,
    defaultPositions,
    selectedIds,
    setSelectedIds,
    clearSelection,
    onChange,
    realign,
    autoHeight,
    resetPosition,
    canDuplicate,
    duplicateItem,
    canDeleteBlock,
    deleteBlock,
    deleteSelected,
    hideSectionOf,
    selectionHasGroup,
    groupSelected,
    ungroupSelected,
    pageOfSection,
    moveSectionToPage,
    addPage,
    removePage,
    reorderZ: layers.reorder,
    addItem,
    canMoveItem,
    moveItem,
  });

  /** Résout la position d'un bloc : cas photo, position sauvegardée, ou
   *  placement d'un nouveau bloc sous ses voisins de section. */
  const resolvePos = (id: string): BlockPos => {
    // Photo : carrée (hauteur = largeur). La largeur vient de la position
    // sauvegardée → on peut l'AGRANDIR en tirant sur les coins de sélection.
    if (id === "photo") {
      const pos = absolutePositions[id] ?? { x: 50, y: 100, w: photoSize };
      return { ...pos, w: pos.w ?? photoSize, h: undefined };
    }
    if (isFreeElementId(id)) {
      const el = layout.freeElements?.find((f) => f.id === id);
      if (el) return freeElementPos(el, savedPositions);
    }
    if (savedPositions[id]) return savedPositions[id];

    // Nouveau bloc (ajout via sidebar) : si la section a déjà des blocs
    // positionnés à la main, le placer juste en dessous du plus bas.
    const def = defaultPositions[id] ?? { x: 50, y: 100, w: 200 };
    const parent = getParentSectionId(id);
    const siblings = Object.entries(savedPositions).filter(
      ([k]) => k !== id && getParentSectionId(k) === parent
    );
    if (siblings.length === 0) return def;

    const lowest = siblings.reduce((max, [, p]) => Math.max(max, p.y + (p.h ?? 40)), 0);
    const [, ref] = siblings[siblings.length - 1];
    return { x: ref.x, y: lowest + 8, w: ref.w ?? def.w };
  };

  /** Nom lisible d'un bloc (label affiché au survol). */
  const blockLabel = (id: string): string => {
    const HEADER_LABELS: Record<string, string> = {
      photo: t("block_photo"),
      name: t("block_name"),
      role: t("block_role"),
      techLine: t("block_techline"),
      contactLine: t("block_contactline"),
    };
    if (HEADER_LABELS[id]) return HEADER_LABELS[id];
    if (isFreeElementId(id)) {
      const kind = layout.freeElements?.find((f) => f.id === id)?.kind ?? "text";
      const FREE_LABELS = { text: "free_text", line: "free_line", rect: "free_rect", ellipse: "free_ellipse", image: "free_image", icon: "free_icon" } as const;
      return t(FREE_LABELS[kind]);
    }
    // Le titre peut contenir du balisage de mise en forme (gras/couleur/…) —
    // on l'affiche en texte brut dans l'étiquette de survol / la barre d'info.
    return stripHtml(getSectionLabel(getParentSectionId(id), data));
  };


  // ── Éléments libres (texte, ligne, rectangle) ───────────────────────────────
  // Ajoutés sur la page active ; leur position vit dans absolutePositions (on
  // part des positions par défaut si rien n'est encore sauvegardé, comme
  // commitPositions, pour ne pas « perdre » les sections côté PDF).
  const insertFreeElement = (kind: FreeElementKind, image?: InsertedImage, iconName?: CvIconName) => {
    let el = createFreeElement(kind, activePageIndex, pageDims.widthPt, 120, primaryColor);
    if (kind === "icon" && iconName) el = { ...el, iconName };
    if (kind === "image") {
      if (!image) return;
      // Limite du corps de /api/render-pdf : on refuse au-delà d'un total d'images.
      if (freeImagesSize(layout) + image.src.length > MAX_FREE_IMAGES_TOTAL_CHARS) {
        toast.error(t("insert_image_total_error"));
        return;
      }
      // Garde les proportions : largeur 160 pt max (et 1/2 page), hauteur déduite.
      const w = Math.min(160, pageDims.widthPt / 2, image.width * 0.75);
      const h = Math.max(8, Math.round((w * image.height) / Math.max(1, image.width)));
      el = { ...el, src: image.src, w: Math.round(w), h, x: Math.round((pageDims.widthPt - w) / 2) };
    }
    // Emplacement : première zone vide de la partie VISIBLE de la page active
    // (jamais posé sur le texte s'il reste de la place), sinon centre de la vue.
    {
      const positions = layout.absolutePositions ?? defaultPositions;
      const occupied = Object.entries(positions)
        .filter(([, p]) => (p.page ?? 0) === activePageIndex && !p.hidden)
        .map(([id, p]) => ({ x: p.x, y: p.y, w: p.w ?? pageDims.widthPt - p.x, h: p.h ?? measureHeightPt(id) ?? 20 }));
      const pageEl = scrollContainerRef.current?.querySelector(`[data-page-index="${activePageIndex}"]`) as HTMLElement | null;
      const view = scrollContainerRef.current?.getBoundingClientRect();
      let fromY = 0;
      let toY = pageDims.heightPt;
      if (pageEl && view) {
        const r = pageEl.getBoundingClientRect();
        const scale = r.width / pageDims.widthPt;
        const top = (view.top - r.top) / scale;
        const bottom = (view.bottom - r.top) / scale;
        if (bottom > 0 && top < pageDims.heightPt) {
          fromY = Math.max(0, top);
          toY = Math.min(pageDims.heightPt, bottom);
        }
      }
      const spot = findFreeSpot(occupied, el.w, el.h, { width: pageDims.widthPt, height: pageDims.heightPt }, fromY, toY);
      el = { ...el, ...spot };
    }
    // Au premier plan de la page : un nouvel élément ne se cache jamais sous un autre.
    const topZ = Math.max(1, ...Object.values(layout.absolutePositions ?? {}).filter((p) => (p.page ?? 0) === activePageIndex).map((p) => (p.z ?? 0) + 1));
    onChange({
      ...data,
      layout: {
        ...layout,
        freeElements: [...(layout.freeElements ?? []), el],
        absolutePositions: {
          ...(layout.absolutePositions ?? defaultPositions),
          [el.id]: { x: el.x, y: el.y, w: el.w, h: el.h, page: el.page, z: topZ },
        },
      },
    });
    setSelectedIds([el.id]);
    // Placé hors de la vue (page pleine à cet endroit) : on l'amène à l'écran.
    requestAnimationFrame(() => requestAnimationFrame(() =>
      document.querySelector(`[data-block-id="${el.id}"]`)?.scrollIntoView({ block: "nearest", behavior: "smooth" })));
  };
  const patchFreeElement = (id: string, patch: Partial<FreeElement>) =>
    onChange({
      ...data,
      layout: {
        ...layout,
        freeElements: (layout.freeElements ?? []).map((f) => (f.id === id ? { ...f, ...patch } : f)),
      },
    });
  const selectedFree =
    selectedIds.length === 1 && isFreeElementId(selectedIds[0])
      ? layout.freeElements?.find((f) => f.id === selectedIds[0])
      : undefined;

  const renderBlock = (id: string, rank: number) => (
    <CanvasBlock
      key={id}
      id={id}
      rank={rank}
      pos={resolvePos(id)}
      isSelected={selectedIds.includes(id)}
      isInteracting={isDragging || isResizing}
      label={blockLabel(id)}
      blockTheme={blockTheme}
      data={data}
      onChange={onChange}
      onDragStart={startDrag}
      onResizeStart={startResize}
      autoHeight={autoHeight}
      onContextMenu={openBlockMenu}
      onThemeReflow={realignPreservingAfterRender}
    />
  );

  // Fond du canvas : clic gauche → lasso de sélection (clic simple = désélection)
  const handleBackgroundMouseDown = (e: React.MouseEvent) => {
    const target = e.target as HTMLElement;
    if (spaceHeldRef.current) return; // pan en cours / armé → pas de lasso
    if (target.closest("[data-block-id]") || target.closest("[data-canvas-toolbar]")) return;
    clearSelection();
    const container = scrollContainerRef.current;
    if (container) startMarquee(e, container);
  };

  const toolbar = (
      <CanvasToolbar
        pageCount={layout.pages.length}
        canUndo={canUndo}
        canRedo={canRedo}
        onUndo={undo}
        onRedo={redo}
        inspectorOpen={inspectorOpen}
        onToggleInspector={() => toggleInspector(!inspectorOpen)}
        theme={theme}
        onThemeChange={updateTheme}
        onAddPage={addPage}
        onRealign={realign}
        onReflow={realignPreservingAfterRender}
        selectedIds={selectedIds}
        formatHost={inspectorOpen ? formatHost : null}
        textTools={selectedIds.length === 0 || canFormatSelection}
        onBlockCommand={(cmd, val) => runBlockCommand(cmd, val)}
        onBlockStyles={(styles) => applyStyles(selectedIds, styles)}
        onBlockAlign={setBlocksTextAlign}
        selectedAlign={selectedTextAlign}
        onInsert={insertFreeElement}
        layersOpen={!focus.active && layersOpen}
        onToggleLayers={() => { focus.leave(); setLayersOpen(focus.active || !layersOpen); }}
        data={data}
        onDataChange={onChange}
        blockPage={homePageOf}
      />
  );

  return (
    <PageDimsContext.Provider value={pageDims}>
    <CanvasFormatProvider>
    <div
      ref={canvasContainerRef}
      className="relative flex-1 flex flex-col bg-muted/60 select-none overflow-hidden w-full"
      onFocusCapture={event => {
        const block = event.target.closest<HTMLElement>("[data-block-id]");
        if (block) setFocusedBlock(block.dataset.blockId);
      }}
      onMouseDownCapture={event => {
        const target = event.target as HTMLElement;
        if (!target.closest("[data-canvas-toolbar]")) setFocusedBlock(target.closest<HTMLElement>("[data-block-id]")?.dataset.blockId);
      }}
      onMouseDown={handleBackgroundMouseDown}
    >
      {wide && inspectorOpen && commandHost ? createPortal(toolbar, commandHost) : toolbar}

      <MultiSelectToolbar
        count={isDragging || isResizing ? 0 : selectedIds.length}
        hasGroup={!!selectionHasGroup}
        onAlign={alignSelected}
        onGroup={groupSelected}
        onUngroup={ungroupSelected}
        canFormat={canFormatSelection}
        onApplyColor={(c) => { applyStyles(selectedIds, { color: c }); realignPreservingAfterRender(); }}
        onApplyFont={(stack) => { applyStyles(selectedIds, { "font-family": stack }); realignPreservingAfterRender(); }}
        onToggle={(cmd) => { toggleCommand(selectedIds, cmd); realignPreservingAfterRender(); }}
        onScaleText={scaleSelectedText}
      />

      <div className="relative flex min-h-0 flex-1">
      {layersOpen && !focus.active && (
        <SidebarPanel host={sidebar} width={266} title={home("structure")}>
        <LayersPanel docked={!!sidebar || wide}
          hasSidebar={hasSidebarColumn}
          sidebar={layerColumns.sidebar}
          main={layerColumns.main}
          free={[...layers.stackOf(activePageIndex)].reverse().filter(isFreeElementId).map((id) => ({ id, label: blockLabel(id) }))}
          selectedIds={selectedIds}
          isHidden={(id) => blocksOfLayer(id).every((b) => layers.isFlagged(b, "hidden"))}
          isLocked={(id) => blocksOfLayer(id).every((b) => layers.isFlagged(b, "locked"))}
          onSelect={(id) => setSelectedIds(blocksOfLayer(id))}
          onMoveSection={moveSection}
          onMoveFree={(id, overId) => {
            const stack = layers.stackOf(activePageIndex);
            layers.moveTo(activePageIndex, id, stack.indexOf(overId));
          }}
          onToggleHidden={(id) => layers.toggleFlag(blocksOfLayer(id), "hidden")}
          onToggleLocked={(id) => layers.toggleFlag(blocksOfLayer(id), "locked")}
          onClose={() => setLayersOpen(false)}
        />
        </SidebarPanel>
      )}
      <div
        ref={scrollContainerRef}
        data-canvas-scroll
        data-gesture={resizeCursor || isDragging || marqueeRect || isSpaceHeld || isPanningActive ? true : undefined}
        className="min-w-0 flex-1 overflow-auto px-4 py-6 sm:px-8 sm:py-8 flex flex-col gap-8 min-h-0 w-full scrollbar-thin bg-workspace"
        style={{
          cursor: resizeCursor ?? (isDragging ? "var(--cursor-move, move)"
            : isPanningActive ? "var(--cursor-grabbing, grabbing)"
            : isSpaceHeld ? "var(--cursor-grab, grab)"
            : marqueeRect ? "var(--cursor-select, crosshair)" : undefined),

        }}
        onMouseDownCapture={handlePanCapture}
        onContextMenu={openCanvasMenu}
      >
        {layout.pages.map((page, pageIndex) => (
          <CanvasPage
            key={pageIndex}
            pageIndex={pageIndex}
            layout={layout}
            data={data}
            headerBlockIds={headerBlockIds}
            zoom={zoom}
            onScaleChange={onScaleChange}
            pageHeightPx={pageHeightPx}
            textColor={textColor}
            fontStack={fontStack}
            pageBg={pageBg}
            sidebarBg={sidebarBg}
            sidebarWidth={sidebarWidth}
            isChaima={isChaima}
            activePageIndex={activePageIndex}
            isDragging={isDragging}
            snapGuides={snapGuides}
            selectedIds={selectedIds}
            homePageOf={homePageOf}
            onSidebarResize={startSidebarResize}
            renderBlock={renderBlock}
            freeElementIds={freeElementsOnPage(layout, pageIndex).map(({ el }) => el.id)}
          />
        ))}
      </div>

      {inspectorOpen && <ThemePanel template={template} pageSize={pageDims.id} onPageLayout={patch => {
        onChange({ ...data, layout: { ...layout, ...patch } });
        realignPreservingAfterRender();
      }} key={selected === "photo" ? "photo" : "document"} photoSelected={selected === "photo"}
        selection={selected ? blockLabel(selected) : selectedIds.length ? home("format") : undefined}
        onRealign={realign} theme={theme} onThemeChange={updateTheme} data={data} onDataChange={onChange}
        onClose={() => toggleInspector(false)}>
        <div ref={setFormatHost} className="empty:hidden" />
        {selected && /summary|experience_\d+|project|skills|custom_/.test(selected) && <Button variant="outline" size="sm" onClick={() => {
          window.dispatchEvent(new CustomEvent(CANVAS_SELECTION_EVENT, { detail: [selected] }));
          window.dispatchEvent(new Event("kompyle:edit-selection"));
          focus.assist();
        }}>{workspace("assistant")}</Button>}
        {selected && <SelectionFields key={selected} id={selected} data={data} onChange={onChange} />}
        {selected && !isFreeElementId(selected) && selected !== "photo" &&
          <div className="flex flex-wrap gap-1">
            {([-1, 1] as const).map(dir => canMoveItem(selected, dir) && (
              <Button key={dir} size="xs" variant="outline" onClick={() => {
                moveItem(selected, dir);
                setSelectedIds([selected.replace(/_(\d+)$/, (_, n) => "_" + (Number(n) + dir))]);
              }}>{home(dir === -1 ? "up" : "down")}</Button>
            ))}
            {selected.startsWith("title_") && <Button variant="ghost" size="xs" onClick={() => {
              hideSectionOf(selected);
              setFocusedBlock(undefined);
              clearSelection();
            }}>{home("hideSection")}</Button>}
            <Button variant="ghost" size="xs" onClick={() => setLayersOpen(true)}>{home("structure")}</Button>
          </div>}
      </ThemePanel>}
      </div>
      {isOverflowing && (
        <OverflowBanner
          canTighten={canTighten}
          onTighten={tightenSpacing}
          onAddPage={paginate}
        />
      )}
      <CanvasStatusBar language={cvLanguage(data)} pageSize={pageDims.id} page={activePageIndex} pageCount={layout.pages.length} zoom={zoom} onZoom={setZoom} onFit={fitToScreen}
        onPage={(index) => {
          setActivePageIndex(index);
          const scroll = scrollContainerRef.current;
          const target = scroll?.querySelector("#cv-page-" + index);
          if (scroll && target) scroll.scrollTop += target.getBoundingClientRect().top - scroll.getBoundingClientRect().top - 20;
        }} />

      {/* Info-bar de sélection : nom + X/Y/W/H du bloc sélectionné */}
      {selectedIds.length === 1 && !isDragging && !isResizing && (() => {
        const id = selectedIds[0];
        const pos = absolutePositions[id];
        if (!pos) return null;
        const h = pos.h ?? Math.round(measureHeightPt(id) ?? 0);
        const w = pos.w ?? 150;
        return (
          <div className="absolute bottom-11 left-1/2 -translate-x-1/2 z-50 flex items-center gap-2.5 px-2.5 py-1 rounded-md bg-background/95 border border-border/80 shadow-md text-xs font-mono text-muted-foreground pointer-events-none">
            <span className="font-sans font-semibold text-foreground max-w-36 truncate">{blockLabel(id)}</span>
            {pos.locked && <Lock size={9} className="text-foreground" />}
            <span>X {Math.round(pos.x)}</span>
            <span>Y {Math.round(pos.y)}</span>
            <span>L {Math.round(w)}</span>
            <span>H {Math.round(h)}</span>
            <span className="text-border">pt</span>
          </div>
        );
      })()}

      {selectedFree && !isDragging && !isResizing && (
        <FreeElementStyleBar
          el={selectedFree}
          defaultTextColor={textColor}
          accent={primaryColor}
          brandColors={theme.brandColors}
          onPatch={(patch) => patchFreeElement(selectedFree.id, patch)}
          onDuplicate={() => duplicateItem(selectedFree.id)}
          onDelete={() => { deleteBlock(selectedFree.id); clearSelection(); }}
        />
      )}

      {/* Lasso de sélection */}
      {marqueeRect && (
        <div
          className="fixed z-[90] pointer-events-none rounded-sm"
          style={{ ...marqueeRect, border: `1px solid ${SELECTION_COLOR}`, backgroundColor: selectionTint(10) }}
        />
      )}

      {/* Menu contextuel */}
      {menu && <ContextMenu x={menu.x} y={menu.y} items={menuItems()} onClose={() => setMenu(null)} />}
    </div>
    </CanvasFormatProvider>
    </PageDimsContext.Provider>
  );
}
