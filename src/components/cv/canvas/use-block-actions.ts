"use client";

import { useCallback, useMemo } from "react";
import { v4 as uuidv4 } from "uuid";
import type { CVData } from "@/types/cv";
import { defaultLayout } from "@/lib/cv-layout";
import { ITEM_BLOCK, ITEM_KEYS, deleteSelection, hideSections, isDeletableBlock, reindexFamily, sectionsOf, type DeleteResult } from "@/lib/canvas-delete";
import { isSectionBlock } from "./block-helpers";
import type { BlockPos } from "./snap";
import { cloneFreeElement, freeElementPos, isFreeElementId } from "@/lib/free-elements";
import { withFirstEntry } from "@/lib/section-entry";

/** Sections de liste où l'on peut AJOUTER un élément (id de section → clé de données). */
const ADDABLE_SECTIONS = {
  experience: "experiences",
  projects: "projects",
  education: "education",
  skills: "skills",
} as const;
export type AddableSection = keyof typeof ADDABLE_SECTIONS;
export const isAddableSection = (id: string): id is AddableSection => id in ADDABLE_SECTIONS;

const DUPLICABLE = ITEM_BLOCK;
const SECTION_KEYS = ITEM_KEYS;

interface UseBlockActionsArgs {
  data: CVData;
  defaultPositions: Record<string, BlockPos>;
  onChange: (newData: CVData) => void;
}

/** Actions sur les blocs partagées entre le menu contextuel et le clavier :
 *  hauteur auto, position par défaut, duplication, masquage de section. */
export function useBlockActions({ data, defaultPositions, onChange }: UseBlockActionsArgs) {
  const layout = useMemo(() => data.layout ?? defaultLayout(), [data.layout]);
  const saved = useMemo(() => layout.absolutePositions ?? {}, [layout.absolutePositions]);

  const updatePositions = useCallback(
    (updates: Record<string, BlockPos | undefined>) => {
      const next = { ...saved };
      for (const [id, pos] of Object.entries(updates)) {
        if (pos) next[id] = pos;
        else delete next[id];
      }
      onChange({ ...data, layout: { ...layout, absolutePositions: next } });
    },
    [data, layout, saved, onChange]
  );

  /** Supprime la hauteur explicite → le contenu reprend sa hauteur naturelle. */
  const autoHeight = useCallback(
    (ids: string[]) => {
      const updates: Record<string, BlockPos> = {};
      for (const id of ids) {
        const pos = saved[id];
        if (pos?.h) updates[id] = { ...pos, h: undefined };
      }
      if (Object.keys(updates).length) updatePositions(updates);
    },
    [saved, updatePositions]
  );

  /** Remet les blocs à leur position calculée par défaut. */
  const resetPosition = useCallback(
    (ids: string[]) => {
      const updates: Record<string, BlockPos> = {};
      for (const id of ids) {
        if (defaultPositions[id]) updates[id] = defaultPositions[id];
      }
      if (Object.keys(updates).length) updatePositions(updates);
    },
    [defaultPositions, updatePositions]
  );

  const canDuplicate = useCallback(
    (blockId: string) => DUPLICABLE.test(blockId) || (isFreeElementId(blockId) && !!layout.freeElements?.some((f) => f.id === blockId)),
    [layout.freeElements]
  );

  /** Copies des éléments libres `ids`, décalées de `offset` pt, ajoutées au
   *  layout donné (positions partant des positions par défaut si rien n'est
   *  encore sauvegardé, comme à l'insertion). */
  const cloneFree = useCallback(
    (ids: string[], base: typeof layout, offset: number) => {
      const positions = { ...(base.absolutePositions ?? defaultPositions) };
      const added = [];
      for (const id of ids) {
        const el = base.freeElements?.find((f) => f.id === id);
        if (!el) continue;
        const copy = cloneFreeElement(el, freeElementPos(el, base.absolutePositions), offset);
        positions[copy.el.id] = copy.pos;
        added.push(copy.el);
      }
      return {
        layout: { ...base, freeElements: [...(base.freeElements ?? []), ...added], absolutePositions: positions },
        ids: added.map((e) => e.id),
      };
    },
    [defaultPositions]
  );

  /** Duplique l'élément de données (expérience, projet, compétence, formation)
   *  ou un élément libre. Renvoie l'id de la copie d'un élément libre. */
  const duplicateItem = useCallback(
    (blockId: string): string | undefined => {
      if (isFreeElementId(blockId)) {
        const res = cloneFree([blockId], layout, 12);
        if (res.ids.length) onChange({ ...data, layout: res.layout });
        return res.ids[0];
      }
      const m = blockId.match(DUPLICABLE);
      if (!m) return;
      const key = SECTION_KEYS[m[1] as keyof typeof SECTION_KEYS];
      const idx = parseInt(m[2]);
      const list = data[key] as { id?: string }[];
      const item = list[idx];
      if (!item) return;
      const copy = { ...item, id: uuidv4() };
      // Insère la copie juste après l'original (index idx+1). On RÉINDEXE les
      // positions manuelles de la famille (décalage +1 pour les suivants) au lieu
      // de toutes les purger → les autres éléments gardent leur placement manuel.
      // La copie n'a pas de position sauvegardée → elle prend sa position par
      // défaut, sous ses frères.
      const nextSaved = reindexFamily(saved, m[1], { type: "insert", index: idx + 1 });
      onChange({
        ...data,
        [key]: [...list.slice(0, idx + 1), copy, ...list.slice(idx + 1)],
        layout: { ...layout, absolutePositions: nextSaved },
      });
      return undefined;
    },
    [data, layout, saved, onChange, cloneFree]
  );

  /** Colle (duplique) plusieurs éléments en une seule modification. Chaque copie
   *  est insérée juste après son original et placée à sa position décalée de
   *  `offset` pt (x et y). Renvoie les ids des copies (pour les sélectionner). */
  const pasteItems = useCallback(
    (blockIds: string[], offset = 12): string[] => {
      // Regroupe les index copiés par famille (skill, experience…).
      const byFamily = new Map<string, number[]>();
      for (const id of blockIds) {
        const m = id.match(DUPLICABLE);
        if (!m) continue;
        const list = byFamily.get(m[1]) ?? [];
        const idx = parseInt(m[2]);
        if (!list.includes(idx)) list.push(idx);
        byFamily.set(m[1], list);
      }
      const freeIds = blockIds.filter(isFreeElementId);
      if (byFamily.size === 0 && freeIds.length === 0) return [];

      const next: CVData = { ...data };
      let nextSaved = saved;
      const pastedIds: string[] = [];
      for (const [family, indexes] of byFamily) {
        const key = SECTION_KEYS[family as keyof typeof SECTION_KEYS];
        let list = [...((next[key] as { id?: string }[]) ?? [])];
        const asc = indexes.filter((i) => i >= 0 && i < list.length).sort((a, b) => a - b);
        // Ordre DÉCROISSANT : une insertion en i+1 ne décale pas les index < i,
        // donc les originaux restant à traiter gardent leur index et leur position.
        for (const idx of [...asc].reverse()) {
          const src = nextSaved[`${family}_${idx}`] ?? defaultPositions[`${family}_${idx}`];
          list = [...list.slice(0, idx + 1), { ...list[idx], id: uuidv4() }, ...list.slice(idx + 1)];
          nextSaved = reindexFamily(nextSaved, family, { type: "insert", index: idx + 1 });
          if (src) {
            nextSaved = {
              ...nextSaved,
              [`${family}_${idx + 1}`]: { ...src, x: src.x + offset, y: src.y + offset, locked: undefined, groupId: undefined, hidden: undefined },
            };
          }
        }
        (next as unknown as Record<string, unknown>)[key] = list;
        // Index final de la copie du k-ième original (ordre croissant) = i_k + k.
        asc.forEach((idx, k) => pastedIds.push(`${family}_${idx + k + 1}`));
      }
      let nextLayout = { ...layout, autoPaginated: false, absolutePositions: nextSaved };
      if (freeIds.length) {
        // Les sections déjà collées ont des positions sauvegardées : on part de celles-ci.
        const res = cloneFree(freeIds, { ...nextLayout, absolutePositions: byFamily.size ? nextSaved : layout.absolutePositions }, offset);
        nextLayout = { ...res.layout, autoPaginated: false };
        pastedIds.push(...res.ids);
      }
      onChange({ ...next, layout: nextLayout });
      return pastedIds;
    },
    [data, layout, saved, defaultPositions, onChange, cloneFree]
  );

  /** Un bloc représente-t-il un ÉLÉMENT supprimable individuellement (sans
   *  toucher au reste de sa section) ? */
  const canDeleteBlock = useCallback((blockId: string) => isDeletableBlock(blockId), []);

  /** Supprime en UNE modification (une étape d'annulation) tous les éléments
   *  éligibles : les éléments verrouillés et les blocs qui ne sont pas des
   *  éléments (titres de section, nom…) sont conservés et renvoyés. */
  const deleteBlocks = useCallback(
    (blockIds: string[]): DeleteResult => {
      const result = deleteSelection(data, blockIds);
      if (result.deleted.length) onChange(result.data);
      return result;
    },
    [data, onChange]
  );

  /** Supprime UNIQUEMENT l'élément (l'item de liste, ou le contenu d'un bloc
   *  optionnel) — jamais la section entière. */
  const deleteBlock = useCallback((blockId: string) => { deleteBlocks([blockId]); }, [deleteBlocks]);

  /** Masque les sections indiquées (suppression définitive si custom), une seule modification. */
  const hideSectionsOf = useCallback(
    (blockIds: string[]) => {
      const sections = sectionsOf(blockIds.filter(isSectionBlock));
      if (sections.length) onChange(hideSections(data, sections));
      return sections;
    },
    [data, onChange]
  );
  const hideSectionOf = useCallback((blockId: string) => { hideSectionsOf([blockId]); }, [hideSectionsOf]);

  /** Ajoute un élément VIDE en fin de section (seul moyen d'en créer un quand
   *  la section est vide — dupliquer exige un élément existant). Les champs
   *  vides affichent leurs indications sur le canvas et sont absents du PDF. */
  const addItem = useCallback(
    (section: AddableSection) => {
      onChange(withFirstEntry(data, section));
    },
    [data, onChange]
  );

  /** Peut-on déplacer l'élément de liste `blockId` d'un cran (-1 haut, +1 bas) ? */
  const canMoveItem = useCallback(
    (blockId: string, dir: -1 | 1) => {
      const m = blockId.match(DUPLICABLE);
      if (!m) return false;
      const list = data[SECTION_KEYS[m[1] as keyof typeof SECTION_KEYS]] as unknown[];
      const to = parseInt(m[2]) + dir;
      return to >= 0 && to < list.length;
    },
    [data]
  );

  /** Échange l'élément avec son voisin dans les DONNÉES (ordre du PDF, de l'export
   *  texte et de l'envoi à l'IA). Les positions restent attachées aux index : le
   *  contenu change donc de place à l'écran comme dans le PDF. */
  const moveItem = useCallback(
    (blockId: string, dir: -1 | 1) => {
      const m = blockId.match(DUPLICABLE);
      if (!m) return;
      const key = SECTION_KEYS[m[1] as keyof typeof SECTION_KEYS];
      const list = [...(data[key] as unknown[])];
      const from = parseInt(m[2]);
      const to = from + dir;
      if (to < 0 || to >= list.length) return;
      [list[from], list[to]] = [list[to], list[from]];
      onChange({ ...data, [key]: list });
    },
    [data, onChange]
  );

  return { autoHeight, resetPosition, canDuplicate, duplicateItem, pasteItems, canDeleteBlock, deleteBlock, deleteBlocks, hideSectionOf, hideSectionsOf, addItem, canMoveItem, moveItem };
}
