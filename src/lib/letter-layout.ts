import type { CoverLetterTemplateId, CVTheme } from "@/types/cv";

/**
 * Geometry of each cover letter design, in points. The editable page
 * (CoverLetterCanvas, CSS) and the PDF (CoverLetterTemplate, react-pdf) both
 * read it, so the two always show the same letter.
 */
export interface LetterLayout {
  variant: CoverLetterTemplateId;
  /** Page margins (the Tribune band ignores them on page 1). */
  margin: { top: number; bottom: number; x: number };
  fontSize: number;
  lineHeight: number;
  colors: { text: string; muted: string; accent: string; page: string };
  header: {
    align: "left" | "center";
    /** Full-width accent band (Tribune). */
    band: boolean;
    bandPadding: { top: number; bottom: number };
    nameSize: number;
    nameUppercase: boolean;
    nameLetterSpacing: number;
    roleSize: number;
    contactSize: number;
    /** Accent rule under the header: full width, a short centred bar, or none. */
    rule: "full" | "short" | "none";
    ruleWidth: number;
    gapAfter: number;
  };
  /** Recipient and date on one row (date on the right), or stacked. */
  recipientRow: boolean;
  gaps: { afterRecipient: number; afterSubject: number; afterSalutation: number; paragraph: number; beforeSignOff: number };
  subjectRules: boolean;
  signature: { width: number; maxHeight: number };
}

export function letterLayout(variant: CoverLetterTemplateId = "classic", theme?: CVTheme): LetterLayout {
  const text = theme?.textColor || "#1f2328";
  const colors = {
    text,
    muted: "#5b616e",
    accent: theme?.primaryColor || text,
    page: theme?.pageBg || "#ffffff",
  };
  const common = {
    variant,
    margin: { top: 50, bottom: 50, x: 58 },
    fontSize: 10.5,
    lineHeight: 1.5,
    colors,
    gaps: { afterRecipient: 22, afterSubject: 16, afterSalutation: 10, paragraph: 10, beforeSignOff: 14 },
    signature: { width: 130, maxHeight: 56 },
  };
  if (variant === "modern") {
    return {
      ...common,
      header: {
        align: "left", band: true, bandPadding: { top: 34, bottom: 24 },
        nameSize: 22, nameUppercase: false, nameLetterSpacing: 0.2,
        roleSize: 11, contactSize: 9.5, rule: "none", ruleWidth: 0, gapAfter: 28,
      },
      recipientRow: false,
      subjectRules: false,
    };
  }
  if (variant === "folio") {
    return {
      ...common,
      margin: { top: 54, bottom: 54, x: 66 },
      lineHeight: 1.55,
      header: {
        align: "center", band: false, bandPadding: { top: 0, bottom: 0 },
        nameSize: 18, nameUppercase: true, nameLetterSpacing: 2.2,
        roleSize: 10.5, contactSize: 9.5, rule: "short", ruleWidth: 1, gapAfter: 26,
      },
      recipientRow: false,
      subjectRules: true,
    };
  }
  return {
    ...common,
    header: {
      align: "left", band: false, bandPadding: { top: 0, bottom: 0 },
      nameSize: 20, nameUppercase: false, nameLetterSpacing: 0.2,
      roleSize: 11, contactSize: 9.5, rule: "full", ruleWidth: 0.75, gapAfter: 24,
    },
    recipientRow: true,
    subjectRules: false,
  };
}

/** Length of the short centred rule (Folio). */
export const SHORT_RULE = 48;
/** Space between the name, the role and the contact lines (pt). */
export const HEADER_LINE_GAP = 3;
