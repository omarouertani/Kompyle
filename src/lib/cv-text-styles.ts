import type { CSSProperties } from "react";
import type { CVData, CVTextStyle, CVTextStyleRole, CVTheme } from "@/types/cv";

/**
 * Reusable CV styles (Theme panel › Styles): one style per kind of text,
 * applied everywhere that kind of text is printed, on the canvas and in the
 * PDF (Word keeps colour, weight, italic and capitals).
 *
 * - An absent style keeps the template's look, so existing CVs are unchanged.
 * - Formatting applied inline to a selection (bold, colour…) is nested inside
 *   the styled element, so it always wins over the style.
 * - `size` is in points at the theme's base size; a block enlarged with its
 *   corner handle scales it like the rest of its text.
 */
export const TEXT_STYLE_ROLES: CVTextStyleRole[] = ["sectionHeading", "jobTitle", "date", "body"];

export const DEFAULT_BASE_FONT_SIZE = 10;

export function textStyleOf(theme: CVTheme | undefined, role: CVTextStyleRole): CVTextStyle | undefined {
  const s = theme?.textStyles?.[role];
  return s && Object.values(s).some((v) => v !== undefined) ? s : undefined;
}

export const hasTextStyles = (theme?: CVTheme): boolean => TEXT_STYLE_ROLES.some((r) => !!textStyleOf(theme, r));

const WEIGHT = { normal: 400, semibold: 600, bold: 700 } as const;

/** Style size scaled with the block (the canvas and PDF pass the base size they print with). */
function scaledSize(theme: CVTheme | undefined, style: CVTextStyle, basePt?: number): number | undefined {
  if (style.size === undefined) return undefined;
  const themeBase = theme?.fontSize ?? DEFAULT_BASE_FONT_SIZE;
  return basePt !== undefined && themeBase > 0 ? style.size * (basePt / themeBase) : style.size;
}

/** CSS of a role on the canvas (sizes in points, converted by the caller). */
export function canvasTextStyle(
  theme: CVTheme | undefined,
  role: CVTextStyleRole,
  basePt: number | undefined,
  toPx: (pt: number) => number | string,
): CSSProperties {
  const s = textStyleOf(theme, role);
  if (!s) return {};
  const size = scaledSize(theme, s, basePt);
  return {
    ...(s.color ? { color: s.color } : {}),
    ...(s.weight ? { fontWeight: WEIGHT[s.weight] } : {}),
    ...(s.italic !== undefined ? { fontStyle: s.italic ? "italic" : "normal" } : {}),
    ...(s.uppercase !== undefined ? { textTransform: s.uppercase ? "uppercase" : "none" } : {}),
    ...(size !== undefined ? { fontSize: toPx(size) } : {}),
  };
}

/** react-pdf style of a role (same decisions as the canvas). */
export function pdfTextStyle(theme: CVTheme | undefined, role: CVTextStyleRole, basePt?: number): Record<string, string | number> {
  const s = textStyleOf(theme, role);
  if (!s) return {};
  const size = scaledSize(theme, s, basePt);
  return {
    ...(s.color ? { color: s.color } : {}),
    ...(s.weight ? { fontWeight: WEIGHT[s.weight] } : {}),
    ...(s.italic !== undefined ? { fontStyle: s.italic ? "italic" : "normal" } : {}),
    ...(s.uppercase !== undefined ? { textTransform: s.uppercase ? "uppercase" : "none" } : {}),
    ...(size !== undefined ? { fontSize: size } : {}),
  };
}

/** Word subset: colour, bold (semibold prints bold), italic, capitals. Sizes stay the document's. */
export interface DocxRunStyle {
  color?: string;
  bold?: boolean;
  italics?: boolean;
  allCaps?: boolean;
}

export function docxTextStyle(theme: CVTheme | undefined, role: CVTextStyleRole): DocxRunStyle {
  const s = textStyleOf(theme, role);
  if (!s) return {};
  return {
    ...(s.color ? { color: s.color.replace("#", "") } : {}),
    ...(s.weight ? { bold: s.weight !== "normal" } : {}),
    ...(s.italic !== undefined ? { italics: s.italic } : {}),
    ...(s.uppercase !== undefined ? { allCaps: s.uppercase } : {}),
  };
}

/** Sets (or, with `undefined`, resets) one property of a role's style. */
export function setTextStyle(
  theme: CVTheme | undefined,
  role: CVTextStyleRole,
  patch: Partial<CVTextStyle> | null,
): CVTheme {
  const styles = { ...(theme?.textStyles ?? {}) };
  if (patch === null) {
    delete styles[role];
  } else {
    const next: CVTextStyle = { ...(styles[role] ?? {}), ...patch };
    for (const k of Object.keys(next) as (keyof CVTextStyle)[]) if (next[k] === undefined) delete next[k];
    if (Object.keys(next).length) styles[role] = next;
    else delete styles[role];
  }
  const out: CVTheme = { ...(theme ?? {}) };
  if (Object.keys(styles).length) out.textStyles = styles;
  else delete out.textStyles;
  return out;
}

/** Inline formatting tags (the content is kept; links, line breaks and lists stay). */
const INLINE_FORMAT_TAG = /<\/?(?:b|strong|i|em|u|s|strike|mark|span|font)(?:\s[^>]*)?>/gi;

export const stripInlineFormatting = (html: string | undefined): string | undefined =>
  html === undefined ? html : html.replace(INLINE_FORMAT_TAG, "");

/**
 * Removes the formatting applied by hand to one kind of text, so its style
 * (or the template's look) shows everywhere. One change: one undo step.
 */
export function clearInlineFormatting(data: CVData, role: CVTextStyleRole): CVData {
  const s = stripInlineFormatting;
  switch (role) {
    case "sectionHeading": {
      const layout = data.layout;
      const titles = layout?.sectionTitles;
      return {
        ...data,
        ...(data.customSections ? { customSections: data.customSections.map((c) => ({ ...c, title: s(c.title) ?? c.title })) } : {}),
        ...(layout && titles
          ? { layout: { ...layout, sectionTitles: Object.fromEntries(Object.entries(titles).map(([k, v]) => [k, s(v) ?? v])) } }
          : {}),
      };
    }
    case "jobTitle":
      return { ...data, experiences: data.experiences.map((e) => ({ ...e, title: s(e.title) ?? e.title })) };
    case "date":
      return {
        ...data,
        experiences: data.experiences.map((e) => ({ ...e, date: s(e.date) ?? e.date })),
        education: data.education.map((e) => ({ ...e, date: s(e.date) })),
      };
    default:
      return {
        ...data,
        personalInfo: { ...data.personalInfo, summary: s(data.personalInfo.summary) ?? data.personalInfo.summary },
        experiences: data.experiences.map((e) => ({ ...e, bullets: e.bullets.map((b) => s(b) ?? b) })),
        projects: data.projects.map((p) => ({ ...p, description: s(p.description) ?? p.description })),
        ...(data.customSections ? { customSections: data.customSections.map((c) => ({ ...c, content: s(c.content) ?? c.content })) } : {}),
      };
  }
}
