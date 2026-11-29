import { z } from "zod";
import type { CVData } from "@/types/cv";
import { stripHtml } from "@/utils/strip-html";
import { registryEntry } from "./deterministic-engine";
import { classifyJdLines, degreeLevel, extractEducationRequirement, extractLanguageRequirements, languageLevel, LANGUAGE_NAMES, matchesDegreeField, meetsLanguageLevel } from "./jd-requirements";
import { tokenRegex } from "./matching";

export const adaptationConstraintsSchema = z.object({
  blocked: z.array(z.object({
    name: z.string().trim().min(1).max(500),
    category: z.enum(["skill", "keyword", "education", "certification", "language"]),
    jdEvidence: z.string().nullable(),
  })),
  allowedSkills: z.array(z.string().trim().min(1).max(500)),
});

export type AdaptationConstraints = z.infer<typeof adaptationConstraintsSchema>;

function blockedClaim(gap: AdaptationConstraints["blocked"][number]): (text: string) => boolean {
  const lines = classifyJdLines(gap.jdEvidence ?? "");
  if (gap.category === "language") {
    const [language] = extractLanguageRequirements(lines);
    if (language) {
      const names = LANGUAGE_NAMES[language.language].map(tokenRegex);
      return (text) => names.some((regex) => regex?.test(text)) &&
        (!language.level || meetsLanguageLevel(languageLevel(text), language.level));
    }
  }
  if (gap.category === "education") {
    const degree = extractEducationRequirement(lines);
    if (degree) {
      const fields = degree.field ? [degree.field, ...(degree.alternateFields ?? [])] : [];
      return (text) => (degreeLevel(text)?.level ?? 0) >= degree.level &&
        (!fields.length || fields.some((field) => matchesDegreeField(text, field)));
    }
  }
  const forms = [gap.name, ...(registryEntry(gap.name)?.forms ?? [])].map(tokenRegex);
  return (text) => forms.some((regex) => regex?.test(text));
}

/** Restore edited text that introduces an unconfirmed requirement before the CV is applied. */
export function guardATSAdaptation(adapted: CVData, original: CVData, blocked: AdaptationConstraints["blocked"]): CVData {
  if (!blocked.length) return adapted;
  const claims = blocked.map(blockedClaim);
  const containsBlockedClaim = (value: string) => {
    const text = stripHtml(value).normalize("NFKC");
    return claims.some((test) => test(text));
  };
  const restore = (next: unknown, prev: unknown, key?: string): unknown => {
    if (next === prev || key === "id" || key === "layout" || key === "photo" || key === "levels") return next;
    if (typeof next === "string") {
      if (key === "items") {
        const previousItems = typeof prev === "string" ? prev.split(",").map((item) => item.trim()) : [];
        const kept = next.split(",").map((item) => item.trim())
          .filter((item) => previousItems.includes(item) || !containsBlockedClaim(item));
        return kept.length ? kept.join(", ") : prev ?? "";
      }
      return containsBlockedClaim(next) ? prev ?? "" : next;
    }
    if (Array.isArray(next)) {
      return next.flatMap((item, i) => {
        const previous = Array.isArray(prev) ? prev[i] : undefined;
        const restored = restore(item, previous);
        return restored === "" && item !== "" && previous === undefined ? [] : [restored];
      });
    }
    if (next && typeof next === "object") {
      const previous = prev && typeof prev === "object" ? prev as Record<string, unknown> : {};
      return Object.fromEntries(Object.entries(next).map(([field, value]) => [field, restore(value, previous[field], field)]));
    }
    return next;
  };
  return restore(adapted, original) as CVData;
}
