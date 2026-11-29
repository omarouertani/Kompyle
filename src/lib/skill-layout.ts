/**
 * Compact layout of skill groups in "tags" and "bars" mode, shared by the
 * canvas (CSS) and the PDF (react-pdf) so both measure the same height.
 * Category on the left, skills flowing on the right: real text, in reading
 * order (category, then its skills), so ATS parsers read it like plain text.
 */
export const SKILL_CATEGORY_WIDTH = "21%";
/** Space between the category column and the skills (pt). */
export const SKILL_CATEGORY_GAP = 8;
/** Bars mode: skills per row. */
export const SKILL_BAR_COLUMNS = 3;
/** Bars mode: space between a bar and the next column (pt). */
export const SKILL_BAR_CELL_GAP = 10;
/** Bars mode: vertical space between rows (pt). */
export const SKILL_BAR_ROW_GAP = 3;
/** Tags: padding and spacing (pt). */
export const SKILL_TAG = { padY: 1, padX: 4, border: 0.75, radius: 6, gap: 2.5 } as const;
/** Bars mode: width of the level bar (pt). */
export const SKILL_BAR_WIDTH = 27;
