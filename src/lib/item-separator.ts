import type { CVTheme, ItemSeparator } from "@/types/cv";

/** Separators drawn between two experiences. Purely graphical (borders, no
 *  text glyphs), so ATS parsers read the CV exactly as without them. */
export const ITEM_SEPARATORS: ItemSeparator[] = ["none", "line", "dashed", "dotted", "accent", "double"];

/** Vertical room taken by a separator (pt), identical in canvas and PDF so
 *  the measured pagination matches the export. */
export const SEPARATOR_HEIGHT = 12;
/** Offset of the line inside that room: about as much space above as below. */
export const SEPARATOR_LINE_TOP = 4;
/** Space above an experience when no separator is chosen (pt). */
export const ITEM_SPACING = 8;

export interface SeparatorSpec {
  /** Line width: full column or a short accent bar (pt). */
  width: "100%" | number;
  thickness: number;
  style: "solid" | "dashed" | "dotted";
  color: string;
  double: boolean;
}

export function separatorSpec(theme: CVTheme | undefined, fallbackAccent: string): SeparatorSpec | null {
  const kind = theme?.itemSeparator ?? "none";
  if (kind === "none") return null;
  const accent = theme?.primaryColor || fallbackAccent;
  const grey = "#b4b8c2";
  switch (kind) {
    case "line": return { width: "100%", thickness: 0.75, style: "solid", color: grey, double: false };
    case "dashed": return { width: "100%", thickness: 0.75, style: "dashed", color: grey, double: false };
    case "dotted": return { width: "100%", thickness: 1.25, style: "dotted", color: "#9ca3af", double: false };
    case "accent": return { width: 32, thickness: 2, style: "solid", color: accent, double: false };
    case "double": return { width: "100%", thickness: 0.6, style: "solid", color: accent, double: true };
  }
}
