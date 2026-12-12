import type { CVData, CVTheme } from "@/types/cv";
import { computePaginatedFlow, entryHeight, type EntryParts } from "./cv-layout";

/** Try the actual pagination rules first, including the header, portrait, paper
 * size and section gaps. Measure each block once across all candidate sizes.
 * The canvas measures again after applying the winner, since line wraps vary. */
export function autoFitTheme(
  template: string, data: CVData, measure: (id: string) => number | null,
  parts: (id: string) => EntryParts | null,
): CVTheme | null {
  const layout = data.layout;
  if (!layout) return null;
  const states = { ...layout.pendingBlockState, ...layout.absolutePositions };
  if (Object.values(states).some(p => p.breakBefore || (p.startPage ?? 0) > 0 || ("contentScale" in p && p.contentScale))) return null;
  const theme = layout.theme ?? {};
  const font = theme.fontSize ?? 10;
  const heading = theme.headingSize ?? 12;
  const line = theme.lineHeight ?? 1.15;
  const heights = new Map<string, number>();
  const fits = (candidate: CVTheme) => {
    const bodyScale = (candidate.fontSize ?? font) / font;
    const headingScale = (candidate.headingSize ?? heading) / heading;
    const lineScale = (candidate.lineHeight ?? line) / line;
    const flow = computePaginatedFlow(template, { ...data, layout: { ...layout, theme: candidate } }, id => {
      if (!heights.has(id)) {
        const entry = id.startsWith("experience_") ? parts(id) : null;
        heights.set(id, entry?.bullets.length ? entryHeight(entry) : measure(id) ?? 20);
      }
      const height = heights.get(id)!;
      if (id.startsWith("title_")) return height * (theme.textStyles?.sectionHeading?.size ? 1 : headingScale);
      if (["name", "role", "contactLine", "techLine"].includes(id)) return height;
      // Keep room for fixed paddings, separators and inline styles.
      const scale = (theme.textStyles?.body?.size ? 1 : bodyScale) * lineScale;
      return height * (0.2 + 0.8 * scale);
    });
    return flow.pageCount === 1;
  };
  if (fits(theme)) return null;
  // Spend whitespace before reducing text. Never enlarge a user's small type.
  let candidate = theme;
  for (let step = 1; step <= 12; step++) {
    const lineHeight = Math.max(1.05, Math.round((line - step * 0.05) * 100) / 100);
    if (lineHeight >= (candidate.lineHeight ?? line)) break;
    candidate = { ...candidate, lineHeight };
    if (fits(candidate)) return candidate;
  }
  for (let size = font - 0.5; size >= 9; size -= 0.5) {
    candidate = { ...candidate, fontSize: size,
      headingSize: Math.min(heading, Math.max(10, heading - (font - size))) };
    if (fits(candidate)) return candidate;
  }
  return null;
}
