"use client";

import { useEffect, useRef } from "react";
import { matchesShortcut, type ShortcutId } from "@/lib/shortcut-bindings";
import { getShortcutPlatform } from "@/lib/shortcuts";
import type { CVData, CVLayout } from "@/types/cv";
import type { BlockPos } from "./snap";

interface UseKeyboardShortcutsArgs {
  selectedIds: string[];
  layout: CVLayout;
  data: CVData;
  defaultPositions: Record<string, BlockPos>;
  onChange: (newData: CVData, coalesceKey?: string) => void;
  clearSelection: () => void;
  canDuplicate: (blockId: string) => boolean;
  duplicateItem: (blockId: string) => string | undefined;
  /** Colle (duplique, décalé) les éléments copiés ; renvoie les ids des copies. */
  pasteItems: (blockIds: string[]) => string[];
  /** Ids des blocs de la page active (Ctrl+A). */
  getActivePageBlockIds: () => string[];
  setSelectedIds: (ids: string[]) => void;
  /** Supprime tous les éléments éligibles de la sélection (une étape d'annulation). */
  deleteSelected: (blockIds: string[]) => void;
  undo: () => void;
  redo: () => void;
  fitToScreen: () => void;
  groupSelected: () => void;
  ungroupSelected: () => void;
}

/** Raccourcis clavier : Ctrl+Z/Y (undo/redo), Ctrl+0 (ajuster), Ctrl+G /
 *  Ctrl+Shift+G (grouper/dégrouper), Échap, Suppr (masquer), Ctrl+D (dupliquer),
 *  flèches (déplacer la sélection), Ctrl+A (tout sélectionner sur la page),
 *  Ctrl+C / Ctrl+V (copier / coller des éléments, décalés de 12 pt). */
export function useKeyboardShortcuts({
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
}: UseKeyboardShortcutsArgs) {
  // Presse-papiers interne : ids des éléments copiés (Ctrl+C).
  const copiedRef = useRef<string[]>([]);

  useEffect(() => {
    const platform = getShortcutPlatform();
    const handler = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement;
      // Dans un menu (Insérer, menu du bloc…), Échap et les flèches appartiennent au menu.
      if (e.defaultPrevented || e.isComposing || !(target instanceof Element) || target.closest("[role=dialog], [role=alertdialog], [role=menu]")) return;
      const isEditingText = target.isContentEditable || target.tagName === "INPUT" || target.tagName === "TEXTAREA";
      const matches = (id: ShortcutId) => matchesShortcut(id, e, platform);

      // Undo / Redo — actifs même sans sélection, et AUSSI dans un éditeur du
      // canvas (contentEditable) : une seule pile pour le texte et les blocs.
      // `undo`/`redo` commitent d'abord l'éditeur actif. Les <input>/<textarea>
      // (champs de la barre d'outils, formulaires) gardent leur undo natif.
      const isNativeField = target.tagName === "INPUT" || target.tagName === "TEXTAREA";
      if (matches("undo")) {
        if (isNativeField) return;
        e.preventDefault();
        undo();
        return;
      }
      if (matches("redo") || (platform !== "darwin" && matchesShortcut("redo", e, platform === "win32" ? "linux" : "win32"))) {
        if (isNativeField) return;
        e.preventDefault();
        redo();
        return;
      }

      // Ctrl/Cmd + 0 → « Ajuster à la largeur visible » (actif sans sélection)
      if (matches("fitCanvas")) {
        if (isEditingText) return;
        e.preventDefault();
        fitToScreen();
        return;
      }

      // Ctrl/Cmd + A / C / V : dans un champ texte, on laisse le natif.
      if (!isEditingText) {
        if (matches("selectBlocks")) {
          e.preventDefault();
          setSelectedIds(getActivePageBlockIds());
          return;
        }
        if (matches("copyBlocks") && selectedIds.length > 0) {
          // Pas de preventDefault : une sélection de texte native reste copiable.
          copiedRef.current = selectedIds.filter(canDuplicate);
          return;
        }
        if (matches("pasteBlocks") && copiedRef.current.length > 0) {
          e.preventDefault();
          const pasted = pasteItems(copiedRef.current);
          if (pasted.length > 0) setSelectedIds(pasted);
          return;
        }
      }

      if (selectedIds.length === 0) return;
      if (isEditingText) return;

      if (matches("editBlock") && target.dataset.blockId && selectedIds.includes(target.dataset.blockId)) {
        const field = target.querySelector<HTMLElement>("[contenteditable=true]");
        if (field) {
          e.preventDefault();
          field.focus();
        }
        return;
      }

      // Ctrl/Cmd + G → grouper · Ctrl/Cmd + Shift + G → dégrouper
      if (matches("groupBlocks") || matches("ungroupBlocks")) {
        e.preventDefault();
        if (e.shiftKey) ungroupSelected();
        else groupSelected();
        return;
      }

      if (matches("selectBlock")) {
        clearSelection();
        return;
      }

      if (matches("deleteBlock") || e.key === "Backspace") {
        // Tous les éléments éligibles de la sélection, en une étape d'annulation
        // (verrouillés et titres de section conservés, voir deleteSelected).
        e.preventDefault();
        deleteSelected(selectedIds);
        clearSelection();
        return;
      }

      // Ctrl/Cmd + D → duplique le 1er élément duplicable sélectionné
      if (matches("duplicateBlock")) {
        const duplicable = selectedIds.find(canDuplicate);
        if (duplicable) {
          e.preventDefault();
          const copyId = duplicateItem(duplicable);
          if (copyId) setSelectedIds([copyId]);
        }
        return;
      }

      const step = e.shiftKey ? 10 : 1;
      const dx = e.key === "ArrowLeft" ? -step : e.key === "ArrowRight" ? step : 0;
      const dy = e.key === "ArrowUp" ? -step : e.key === "ArrowDown" ? step : 0;
      if (dx === 0 && dy === 0) return;

      e.preventDefault();
      // Fusion défauts + sauvegardées : un bloc SANS position sauvegardée (ex.
      // section libre fraîchement ajoutée) doit rester déplaçable même si
      // d'autres blocs en ont une. Avant, `?? defaultPositions` ignorait les
      // défauts dès qu'UNE position était sauvegardée → flèches inopérantes.
      const positions: Record<string, BlockPos> = { ...defaultPositions, ...(layout.absolutePositions ?? {}) };
      const updates: Record<string, BlockPos> = {};
      for (const id of selectedIds) {
        const pos = positions[id];
        if (pos && !pos.locked) updates[id] = { ...pos, x: Math.max(0, pos.x + dx), y: Math.max(0, pos.y + dy) };
      }
      if (Object.keys(updates).length === 0) return;
      onChange({
        ...data,
        // autoPaginated:false → l'utilisateur a pris la main : la re-pagination
        // automatique ne réécrasera plus son placement (cf. use-canvas-pagination).
        layout: { ...layout, autoPaginated: false, absolutePositions: { ...positions, ...updates } },
      }, "move");
    };
    // Annuler/Rétablir venus du menu du navigateur (clic droit, menu Édition)
    // dans un éditeur : on remplace l'historique natif par le nôtre.
    const onBeforeInput = (e: InputEvent) => {
      const target = e.target as HTMLElement;
      if (!target.isContentEditable) return;
      if (e.inputType === "historyUndo") {
        e.preventDefault();
        undo();
      } else if (e.inputType === "historyRedo") {
        e.preventDefault();
        redo();
      }
    };
    // Clavier seul (WCAG 2.1.1) : Échap dans un champ du CV quitte le champ et
    // sélectionne son bloc (le focus passe au bloc, le texte est enregistré au
    // blur). Ensuite : flèches = déplacer, Suppr = supprimer, Entrée = revenir
    // dans le champ, Échap = désélectionner. En capture : ProseMirror associe
    // Échap à « sélectionner le nœud parent » et consommerait la touche.
    const onEscapeCapture = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement;
      if (e.defaultPrevented || e.isComposing || !target.isContentEditable || !matchesShortcut("selectBlock", e, platform)) return;
      const block = target.closest<HTMLElement>("[data-block-id]");
      const id = block?.dataset.blockId;
      if (!block || !id) return;
      e.preventDefault();
      e.stopPropagation();
      setSelectedIds([id]);
      block.focus({ preventScroll: true });
    };
    window.addEventListener("keydown", onEscapeCapture, true);
    window.addEventListener("keydown", handler);
    window.addEventListener("beforeinput", onBeforeInput);
    return () => {
      window.removeEventListener("keydown", onEscapeCapture, true);
      window.removeEventListener("keydown", handler);
      window.removeEventListener("beforeinput", onBeforeInput);
    };
  }, [selectedIds, layout, data, defaultPositions, onChange, clearSelection, canDuplicate, duplicateItem, pasteItems, getActivePageBlockIds, setSelectedIds, deleteSelected, undo, redo, fitToScreen, groupSelected, ungroupSelected]);
}
