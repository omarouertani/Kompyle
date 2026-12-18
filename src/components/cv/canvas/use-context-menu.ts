"use client";

import { useState, useCallback, useMemo } from "react";
import { useTranslations } from "next-intl";
import type { CVData, CVLayout } from "@/types/cv";
import { addCustomSection, getParentSectionId } from "@/lib/cv-layout";
import { Maximize2, MoveUpRight, MoveRight, Copy, EyeOff, RotateCcw, SquarePlus, Lock, LockOpen, Group, Ungroup, Trash2, FilePlus, BringToFront, SendToBack, ArrowUp, ArrowDown, ListPlus, ChevronUp, ChevronDown } from "@/components/icons";
import type { ZAction } from "@/lib/z-order";
import type { ContextMenuItem } from "./ContextMenu";
import type { BlockPos } from "./snap";
import { isSectionBlock } from "./block-helpers";
import { isFreeElementId } from "@/lib/free-elements";
import { isAddableSection, type AddableSection } from "./use-block-actions";

interface UseContextMenuArgs {
  data: CVData;
  layout: CVLayout;
  defaultPositions: Record<string, BlockPos>;
  selectedIds: string[];
  setSelectedIds: (ids: string[]) => void;
  clearSelection: () => void;
  onChange: (newData: CVData) => void;
  realign: () => void;
  autoHeight: (ids: string[]) => void;
  resetPosition: (ids: string[]) => void;
  canDuplicate: (blockId: string) => boolean;
  duplicateItem: (blockId: string) => void;
  canDeleteBlock: (blockId: string) => boolean;
  deleteBlock: (blockId: string) => void;
  /** Deletes every eligible element of a selection in one step. */
  deleteSelected: (blockIds: string[]) => void;
  hideSectionOf: (blockId: string) => void;
  addPage: () => void;
  removePage: (pageIndex?: number) => void;
  selectionHasGroup: boolean | undefined;
  groupSelected: () => void;
  ungroupSelected: () => void;
  pageOfSection: (blockId: string) => number;
  moveSectionToPage: (blockId: string, targetPage: number) => void;
  /** Ordre de superposition (premier plan, avancer, reculer, arrière-plan). */
  reorderZ: (ids: string[], action: ZAction) => void;
  /** Ajout d'un élément vide dans une section de liste. */
  addItem: (section: AddableSection) => void;
  canMoveItem: (blockId: string, dir: -1 | 1) => boolean;
  moveItem: (blockId: string, dir: -1 | 1) => void;
}

type Menu = { x: number; y: number; blockId: string | null; pageIndex: number | null } | null;

/** Menu contextuel du canvas : état d'ouverture, handlers clic-droit (bloc /
 *  fond), verrouillage, et génération de la liste d'items selon la cible. */
export function useContextMenu({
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
  reorderZ,
  addItem,
  canMoveItem,
  moveItem,
}: UseContextMenuArgs) {
  const t = useTranslations("Canvas");
  const [menu, setMenu] = useState<Menu>(null);

  const savedPositions = useMemo(() => layout.absolutePositions ?? {}, [layout.absolutePositions]);

  /** Verrouille / déverrouille un groupe de blocs (protège des drags accidentels). */
  const toggleLock = useCallback(
    (ids: string[]) => {
      const positions: Record<string, BlockPos> = layout.absolutePositions ?? defaultPositions;
      const anyUnlocked = ids.some((id) => !positions[id]?.locked);
      const updates: Record<string, BlockPos> = {};
      for (const id of ids) {
        const pos = positions[id] ?? defaultPositions[id];
        if (pos) updates[id] = { ...pos, locked: anyUnlocked };
      }
      if (Object.keys(updates).length === 0) return;
      onChange({
        ...data,
        layout: { ...layout, absolutePositions: { ...positions, ...updates } },
      });
    },
    [data, layout, defaultPositions, onChange]
  );

  const openBlockMenu = useCallback(
    (e: React.MouseEvent, id: string) => {
      // clic droit dans un texte en édition → menu natif (coller, etc.)
      if ((e.target as HTMLElement).closest("[contenteditable]")) return;
      e.preventDefault();
      e.stopPropagation();
      if (!selectedIds.includes(id)) setSelectedIds([id]);
      const pageEl = (e.target as HTMLElement).closest("[data-page-index]") as HTMLElement | null;
      const pageIndex = pageEl ? Number(pageEl.dataset.pageIndex) : null;
      // Touche Menu / Maj+F10 sur un bloc focalisé : pas de coordonnées, menu sous le bloc.
      const keyboard = e.clientX === 0 && e.clientY === 0;
      const rect = (e.currentTarget as HTMLElement).getBoundingClientRect();
      setMenu({ x: keyboard ? rect.left + 12 : e.clientX, y: keyboard ? rect.bottom : e.clientY, blockId: id, pageIndex });
    },
    [selectedIds, setSelectedIds]
  );

  const openCanvasMenu = useCallback((e: React.MouseEvent) => {
    if ((e.target as HTMLElement).closest("[data-block-id]")) return;
    e.preventDefault();
    const pageEl = (e.target as HTMLElement).closest("[data-page-index]") as HTMLElement | null;
    const pageIndex = pageEl ? Number(pageEl.dataset.pageIndex) : null;
    setMenu({ x: e.clientX, y: e.clientY, blockId: null, pageIndex });
  }, []);

  const menuItems = useCallback((): ContextMenuItem[] => {
    if (!menu) return [];
    const targets = menu.blockId
      ? selectedIds.includes(menu.blockId) ? selectedIds : [menu.blockId]
      : [];

    if (!menu.blockId) {
      const bg: ContextMenuItem[] = [
        { label: t("menu_add_section"), icon: SquarePlus, onClick: () => onChange(addCustomSection(data)) },
        { label: t("menu_add_page"), icon: FilePlus, onClick: addPage },
        { label: t("menu_realign"), icon: RotateCcw, onClick: realign },
      ];
      // Supprimer LA page cliquée (jamais la dernière) — depuis le menu, plus
      // besoin du bouton corbeille de la barre d'outils.
      if (layout.pages.length > 1 && menu.pageIndex != null) {
        const pageIndex = menu.pageIndex;
        bg.push({
          label: t("menu_delete_page", { page: pageIndex + 1 }),
          icon: Trash2,
          danger: true,
          separator: true,
          onClick: () => removePage(pageIndex),
        });
      }
      return bg;
    }

    // Seules les actions qui ont un effet sur la cible sont proposées.
    const items: ContextMenuItem[] = [];
    const sections = targets.filter((id) => !isFreeElementId(id));
    const hasFree = targets.some(isFreeElementId);
    // Hauteur fixée à la main (redimensionnement) → retour à la hauteur du contenu.
    if (sections.some((id) => savedPositions[id]?.h)) {
      items.push({ label: t("menu_auto_height"), icon: Maximize2, onClick: () => autoHeight(sections) });
    }
    // Bloc déplacé par rapport à sa place calculée → le remettre en place.
    const moved = sections.filter((id) => {
      const p = savedPositions[id];
      const d = defaultPositions[id];
      return p && d && (Math.round(p.x) !== Math.round(d.x) || (p.page ?? 0) !== (d.page ?? 0));
    });
    if (moved.length > 0) {
      items.push({ label: t("menu_default_position"), icon: MoveUpRight, onClick: () => resetPosition(moved) });
    }
    {
      const allLocked = targets.every((id) => ((savedPositions[id] ?? defaultPositions[id]) as BlockPos | undefined)?.locked);
      items.push({
        label: allLocked ? t("menu_unlock") : t("menu_lock"),
        icon: allLocked ? LockOpen : Lock,
        onClick: () => toggleLock(targets),
      });
    }
    if (canDuplicate(menu.blockId)) {
      const blockId = menu.blockId;
      items.push({ label: t("menu_duplicate"), icon: Copy, onClick: () => duplicateItem(blockId) });
    }
    // Ajouter un élément / réordonner (repris de l'ancien formulaire « Éditer le CV »)
    {
      const blockId = menu.blockId;
      const section = getParentSectionId(blockId);
      if (isAddableSection(section)) {
        items.push({ label: t("menu_add_item"), icon: ListPlus, separator: true, onClick: () => addItem(section) });
      }
      if (canMoveItem(blockId, -1)) items.push({ label: t("menu_move_up"), icon: ChevronUp, onClick: () => moveItem(blockId, -1) });
      if (canMoveItem(blockId, 1)) items.push({ label: t("menu_move_down"), icon: ChevronDown, onClick: () => moveItem(blockId, 1) });
    }
    // Ordre de superposition : utile seulement pour les éléments libres, qui
    // peuvent recouvrir le reste (les sections ne se chevauchent pas).
    if (hasFree) items.push(
      { label: t("menu_bring_front"), icon: BringToFront, separator: true, onClick: () => reorderZ(targets, "front") },
      { label: t("menu_bring_forward"), icon: ArrowUp, onClick: () => reorderZ(targets, "forward") },
      { label: t("menu_send_backward"), icon: ArrowDown, onClick: () => reorderZ(targets, "backward") },
      { label: t("menu_send_back"), icon: SendToBack, onClick: () => reorderZ(targets, "back") },
    );
    // Grouper / dégrouper la multi-sélection
    if (selectionHasGroup) {
      items.push({ label: t("menu_ungroup"), icon: Ungroup, onClick: ungroupSelected });
    } else if (targets.length >= 2) {
      items.push({ label: t("menu_group"), icon: Group, onClick: groupSelected });
    }
    // Déplacer la section vers une autre page
    if (isSectionBlock(menu.blockId) && layout.pages.length > 1) {
      const blockId = menu.blockId;
      const current = pageOfSection(blockId);
      layout.pages.forEach((_, pageIdx) => {
        if (pageIdx === current) return;
        items.push({
          label: t("menu_move_to_page", { page: pageIdx + 1 }),
          icon: MoveRight,
          onClick: () => moveSectionToPage(blockId, pageIdx),
        });
      });
    }
    // Supprimer UNIQUEMENT l'élément sélectionné (item de liste / contenu d'un
    // bloc optionnel) — distinct de « masquer la section ».
    // Menu opened on a block of a multiple selection: acts on the whole selection.
    const multi = selectedIds.length > 1 && selectedIds.includes(menu.blockId);
    if (multi && selectedIds.some(canDeleteBlock)) {
      const ids = [...selectedIds];
      items.push({
        label: t("menu_delete_selection", { count: ids.filter(canDeleteBlock).length }),
        icon: Trash2,
        danger: true,
        separator: true,
        onClick: () => {
          deleteSelected(ids);
          clearSelection();
        },
      });
    } else if (canDeleteBlock(menu.blockId)) {
      const blockId = menu.blockId;
      items.push({
        label: t("menu_delete_block"),
        icon: Trash2,
        danger: true,
        separator: true,
        onClick: () => {
          deleteBlock(blockId);
          clearSelection();
        },
      });
    }
    if (isSectionBlock(menu.blockId)) {
      const blockId = menu.blockId;
      const isCustom = getParentSectionId(blockId).startsWith("custom_");
      items.push({
        label: isCustom ? t("menu_delete_section") : t("menu_hide_section"),
        icon: EyeOff,
        danger: true,
        onClick: () => {
          hideSectionOf(blockId);
          clearSelection();
        },
      });
    }
    return items;
  }, [menu, selectedIds, t, onChange, data, realign, savedPositions, defaultPositions, autoHeight, resetPosition, toggleLock, canDuplicate, duplicateItem, canDeleteBlock, deleteBlock, deleteSelected, selectionHasGroup, ungroupSelected, groupSelected, layout.pages, pageOfSection, moveSectionToPage, hideSectionOf, clearSelection, addPage, removePage, reorderZ, addItem, canMoveItem, moveItem]);

  return { menu, setMenu, openBlockMenu, openCanvasMenu, menuItems };
}
