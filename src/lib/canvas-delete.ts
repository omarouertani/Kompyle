import type { CVData, ElementPosition } from "@/types/cv";
import { blockStateOf, defaultLayout, fragmentBase, getParentSectionId, removeCustomSection } from "@/lib/cv-layout";
import { freeElementPos, isFreeElementId } from "@/lib/free-elements";

/** List items that can be deleted one by one (`experience_2`, `skill_0`…). */
export const ITEM_BLOCK = /^(skill|experience|project|education)_(\d+)$/;

export const ITEM_KEYS = {
  skill: "skills",
  experience: "experiences",
  project: "projects",
  education: "education",
} as const;

/** Optional content blocks whose content can be emptied without touching the section. */
const CONTENT_BLOCKS = [
  "content_summary",
  "content_certifications",
  "content_interests",
  "content_languages",
  "techLine",
  "photo",
];

/** A block that stands for an element that can be deleted on its own (never a
 *  whole section). A continuation of a long experience stands for its entry. */
export function isDeletableBlock(blockId: string): boolean {
  const id = fragmentBase(blockId);
  return isFreeElementId(id) || ITEM_BLOCK.test(id) || CONTENT_BLOCKS.includes(id);
}

/**
 * Re-indexes the saved positions of an indexed family (`skill_`, `experience_`…)
 * after an item is inserted or deleted, keeping the placement of the others.
 * Continuations (`experience_2~1`) follow their entry.
 */
export function reindexFamily<P>(
  saved: Record<string, P>,
  prefix: string,
  op: { type: "delete"; index: number } | { type: "insert"; index: number },
): Record<string, P> {
  const next: Record<string, P> = {};
  const re = new RegExp(`^${prefix}_(\\d+)(~\\d+)?$`);
  for (const [k, v] of Object.entries(saved)) {
    const m = k.match(re);
    if (!m) {
      next[k] = v;
      continue;
    }
    const i = parseInt(m[1], 10);
    const suffix = m[2] ?? "";
    if (op.type === "delete") {
      if (i === op.index) continue;
      next[`${prefix}_${i > op.index ? i - 1 : i}${suffix}`] = v;
    } else {
      next[`${prefix}_${i >= op.index ? i + 1 : i}${suffix}`] = v;
    }
  }
  return next;
}

export interface DeleteSkip {
  id: string;
  reason: "locked" | "protected";
}

export interface DeleteResult {
  data: CVData;
  deleted: string[];
  skipped: DeleteSkip[];
}

/**
 * Deletes every eligible element of a selection in ONE change (one undo step).
 * Locked elements and blocks that are not elements on their own (section
 * titles, name, contact…) are kept and reported in `skipped`: deleting never
 * hides a section as a side effect.
 */
export function deleteSelection(data: CVData, selection: string[]): DeleteResult {
  const layout = data.layout ?? defaultLayout();
  let saved: Record<string, ElementPosition> = { ...(layout.absolutePositions ?? {}) };
  let freeElements = layout.freeElements ?? [];
  const personalInfo = { ...data.personalInfo };
  let spokenLanguages = data.spokenLanguages;
  const lists: Partial<Record<keyof typeof ITEM_KEYS, number[]>> = {};
  const deleted: string[] = [];
  const skipped: DeleteSkip[] = [];

  for (const id of [...new Set(selection.map(fragmentBase))]) {
    if (!isDeletableBlock(id)) {
      skipped.push({ id, reason: "protected" });
      continue;
    }
    const free = isFreeElementId(id) ? freeElements.find((f) => f.id === id) : undefined;
    const locked = free ? freeElementPos(free, saved).locked : blockStateOf(layout, id)?.locked;
    if (locked) {
      skipped.push({ id, reason: "locked" });
      continue;
    }
    if (isFreeElementId(id)) {
      if (!free) continue;
      freeElements = freeElements.filter((f) => f.id !== id);
      delete saved[id];
      deleted.push(id);
      continue;
    }
    const m = id.match(ITEM_BLOCK);
    if (m) {
      const family = m[1] as keyof typeof ITEM_KEYS;
      const index = parseInt(m[2], 10);
      const list = data[ITEM_KEYS[family]] as unknown[];
      if (index < 0 || index >= list.length) continue;
      (lists[family] ??= []).push(index);
      deleted.push(id);
      continue;
    }
    switch (id) {
      case "content_summary": personalInfo.summary = ""; break;
      case "content_certifications": personalInfo.certifications = undefined; break;
      case "content_interests": personalInfo.interests = undefined; break;
      case "techLine": personalInfo.techLine = ""; break;
      case "photo": personalInfo.photo = undefined; break;
      case "content_languages": spokenLanguages = []; break;
    }
    deleted.push(id);
  }

  const next: CVData = { ...data, personalInfo, spokenLanguages };
  for (const [family, indices] of Object.entries(lists) as [keyof typeof ITEM_KEYS, number[]][]) {
    const key = ITEM_KEYS[family];
    const drop = new Set(indices);
    (next as unknown as Record<string, unknown[]>)[key] = (data[key] as unknown[]).filter((_, i) => !drop.has(i));
    // Highest index first: lower indices stay valid while re-indexing.
    for (const index of [...drop].sort((a, b) => b - a)) saved = reindexFamily(saved, family, { type: "delete", index });
  }
  next.layout = {
    ...layout,
    freeElements,
    ...(layout.absolutePositions ? { absolutePositions: saved } : {}),
  };
  return { data: deleted.length ? next : data, deleted, skipped };
}

/** Sections a selection explicitly targets through their own blocks. */
export function sectionsOf(selection: string[]): string[] {
  return [...new Set(selection.map((id) => getParentSectionId(fragmentBase(id))).filter(Boolean))];
}

/** Hides several sections at once (custom sections are removed), one change. */
export function hideSections(data: CVData, sectionIds: string[]): CVData {
  let next = data;
  for (const sectionId of sectionIds) {
    if (sectionId.startsWith("custom_")) {
      next = removeCustomSection(next, sectionId);
      continue;
    }
    const layout = next.layout ?? defaultLayout();
    next = {
      ...next,
      layout: {
        ...layout,
        pages: layout.pages.map((p) => ({
          main: p.main.filter((s) => s !== sectionId),
          sidebar: p.sidebar.filter((s) => s !== sectionId),
        })),
      },
    };
  }
  return next;
}
