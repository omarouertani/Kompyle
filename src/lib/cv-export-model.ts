import type { CVData, CVLayout, ElementPosition, FreeElement, FreeElementKind } from "@/types/cv";
import { blockStateOf, dedupePages, defaultLayout, getSectionBlockIds } from "@/lib/cv-layout";
import { freeElementPos } from "@/lib/free-elements";
import { stripHtml } from "@/utils/strip-html";

/**
 * Projection of a CV for the text-based exports (Word, TXT and their preview).
 *
 * One rule decides what is visible, shared by every export:
 * - a section is shown when it is placed on a page (`layout.pages`) and not
 *   every one of its blocks is hidden in the Layers panel;
 * - a block (heading, entry, header line, free element) is shown when its
 *   position is not `hidden`, and its section is shown: a visible entry of a
 *   hidden section stays out;
 * - hidden content is removed from the data itself, so its links and URLs
 *   cannot reach the file either.
 *
 * Reading order: header, then sections in single-column order (each page:
 * main column, then side column). A visible free text box is placed after the
 * last section (in that order) that starts above it on the page or on an
 * earlier page; a box above every section follows the header. Boxes that share
 * a place keep their page order, top to bottom, then left to right.
 */

export type ExportBlock =
  | { kind: "section"; id: string; showTitle: boolean }
  | { kind: "free"; id: string; html: string };

export interface ExportOmission {
  id: string;
  /** A free element kind, or the profile photo. */
  kind: FreeElementKind | "photo";
  page: number;
}

export interface CVExportModel {
  /** CV with every hidden entry, field and section removed. */
  data: CVData;
  /** Header lines that are visible (rich HTML). */
  header: { name: boolean; role: boolean; techLine: boolean; contactLine: boolean };
  blocks: ExportBlock[];
  /** The Contact section's content block is hidden (its fields stay usable by
   *  the header line, which has its own visibility). */
  contactHidden: boolean;
  /** Visible free elements a text format cannot carry (shapes, images, icons,
   *  lines). Never lists hidden ones. */
  omitted: ExportOmission[];
}

const plainText = (s?: string) => stripHtml(s ?? "").replace(/ /g, " ").trim();

/** Position of a block as the canvas shows it (saved, else none). */
function savedPos(layout: CVLayout, id: string): ElementPosition | undefined {
  return layout.absolutePositions?.[id];
}

export const isBlockHidden = (layout: CVLayout | undefined, id: string): boolean =>
  !!blockStateOf(layout, id)?.hidden;

/** Sections placed on a page, in single-column reading order, without repeats. */
export function placedSectionIds(layout: CVLayout): string[] {
  const seen = new Set<string>();
  for (const page of dedupePages(layout.pages)) {
    for (const id of [...page.main, ...page.sidebar]) seen.add(id);
  }
  return [...seen];
}

/** Home page of each placed section (first page that lists it). */
function sectionHomePages(layout: CVLayout): Map<string, number> {
  const home = new Map<string, number>();
  dedupePages(layout.pages).forEach((p, i) => {
    for (const id of [...p.main, ...p.sidebar]) if (!home.has(id)) home.set(id, i);
  });
  return home;
}

/** True when a section is hidden as a whole (every block hidden in Layers). */
export function isSectionHidden(data: CVData, layout: CVLayout, sectionId: string): boolean {
  const blocks = getSectionBlockIds(sectionId, data);
  return blocks.length > 0 && blocks.every((b) => isBlockHidden(layout, b));
}

/** Data with hidden list entries removed (indices follow the visible order). */
function visibleData(data: CVData, layout: CVLayout, shown: Set<string>): CVData {
  const keep = <T,>(items: T[], prefix: string) => items.filter((_, i) => !isBlockHidden(layout, `${prefix}_${i}`));
  const pi = { ...data.personalInfo };
  const contentHidden = (id: string) => !shown.has(id) || isBlockHidden(layout, `content_${id}`);
  if (contentHidden("summary")) pi.summary = "";
  if (contentHidden("certifications")) pi.certifications = "";
  if (contentHidden("interests")) pi.interests = "";
  const next: CVData = {
    ...data,
    personalInfo: pi,
    experiences: shown.has("experience") ? keep(data.experiences, "experience") : [],
    education: shown.has("education") ? keep(data.education, "education") : [],
    projects: shown.has("projects") ? keep(data.projects, "project") : [],
    skills: shown.has("skills") ? keep(data.skills, "skill") : [],
    spokenLanguages: contentHidden("languages") ? [] : data.spokenLanguages,
    customSections: (data.customSections ?? []).map((c) =>
      contentHidden(`custom_${c.id}`) ? { ...c, content: "" } : c,
    ),
  };
  return next;
}

/** Visible free text boxes and omitted decorative elements, with positions. */
function freeElementsOf(layout: CVLayout): { texts: Array<{ el: FreeElement; pos: ElementPosition }>; omitted: ExportOmission[] } {
  const texts: Array<{ el: FreeElement; pos: ElementPosition }> = [];
  const omitted: ExportOmission[] = [];
  for (const el of layout.freeElements ?? []) {
    const pos = freeElementPos(el, layout.absolutePositions);
    if (pos.hidden) continue;
    if (el.kind === "text") {
      if (plainText(el.html)) texts.push({ el, pos });
    } else {
      omitted.push({ id: el.id, kind: el.kind, page: pos.page ?? 0 });
    }
  }
  const key = (p: ElementPosition) => [p.page ?? 0, p.y, p.x] as const;
  texts.sort((a, b) => {
    const [pa, ya, xa] = key(a.pos);
    const [pb, yb, xb] = key(b.pos);
    return pa - pb || ya - yb || xa - xb;
  });
  return { texts, omitted };
}

/** Builds the export projection of a CV. Pure: never changes `data`. */
export function buildExportModel(data: CVData): CVExportModel {
  const layout = data.layout ?? defaultLayout();
  const home = sectionHomePages(layout);
  const placed = placedSectionIds(layout).filter((id) => getSectionBlockIds(id, data).length > 0);
  const shownSections = placed.filter((id) => !isSectionHidden(data, layout, id));
  const shown = new Set(shownSections);
  const projected = visibleData(data, layout, shown);

  // Anchor of each section: its first visible block's page and y.
  const anchorOf = (sectionId: string): { page: number; y: number } => {
    const blocks = getSectionBlockIds(sectionId, data).filter((b) => !isBlockHidden(layout, b));
    const homePage = home.get(sectionId) ?? 0;
    let best: { page: number; y: number } | undefined;
    for (const b of blocks) {
      const p = savedPos(layout, b);
      const at = { page: p?.page ?? homePage, y: p?.y ?? 0 };
      if (!best || at.page < best.page || (at.page === best.page && at.y < best.y)) best = at;
    }
    return best ?? { page: homePage, y: 0 };
  };

  const sectionBlocks: ExportBlock[] = shownSections.map((id) => ({
    kind: "section",
    id,
    showTitle: !isBlockHidden(layout, `title_${id}`),
  }));
  const anchors = shownSections.map(anchorOf);
  const { texts, omitted } = freeElementsOf(layout);
  // The photo is printed in the PDF only.
  if (data.personalInfo.photo && !isBlockHidden(layout, "photo")) omitted.unshift({ id: "photo", kind: "photo", page: 0 });

  // slot -1 = after the header; slot i = after sectionBlocks[i].
  const slots = new Map<number, ExportBlock[]>();
  for (const { el, pos } of texts) {
    const page = pos.page ?? 0;
    let slot = -1;
    anchors.forEach((a, i) => {
      if (a.page < page || (a.page === page && a.y <= pos.y)) slot = i;
    });
    const list = slots.get(slot) ?? [];
    list.push({ kind: "free", id: el.id, html: el.html ?? "" });
    slots.set(slot, list);
  }
  const blocks: ExportBlock[] = [...(slots.get(-1) ?? [])];
  sectionBlocks.forEach((b, i) => blocks.push(b, ...(slots.get(i) ?? [])));

  return {
    data: projected,
    header: {
      name: !isBlockHidden(layout, "name"),
      role: !isBlockHidden(layout, "role"),
      techLine: !isBlockHidden(layout, "techLine"),
      contactLine: !isBlockHidden(layout, "contactLine"),
    },
    blocks,
    contactHidden: !shown.has("contact") || isBlockHidden(layout, "content_contact"),
    omitted,
  };
}

/** Contact line printed in the header when no Contact section is placed. */
export function exportHeaderContact(model: CVExportModel, source: CVData): string {
  const layout = source.layout ?? defaultLayout();
  if (placedSectionIds(layout).includes("contact")) return "";
  if (!model.header.contactLine) return "";
  const p = source.personalInfo;
  return [p.phone, p.email, p.linkedin, p.portfolio, p.location].map((v) => plainText(v)).filter(Boolean).join(" · ");
}
