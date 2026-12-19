import type { CVData, CoverLetterData } from "@/types/cv";

/**
 * Fingerprint of what the user can edit in a CV. Used to tell whether the
 * document changed while an AI request was in flight: a late answer must never
 * silently overwrite edits made after the request was sent.
 *
 * Measured positions and pagination are left out: the canvas rewrites them by
 * itself after a render, which is not an edit.
 */
export function cvRevision(cv: CVData): string {
  const { layout, ...content } = cv;
  const editable = layout
    ? {
        theme: layout.theme,
        pageSize: layout.pageSize,
        paginationMarginPt: layout.paginationMarginPt,
        sidebarWidth: layout.sidebarWidth,
        sectionTitles: layout.sectionTitles,
        freeElements: layout.freeElements,
      }
    : null;
  return JSON.stringify([content, editable]);
}

/** Same for the cover letter (the whole letter is user content). */
export function letterRevision(letter: CoverLetterData | null): string {
  return JSON.stringify(letter ?? null);
}
