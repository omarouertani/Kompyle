import { z } from "zod";
import type { CVData, CoverLetterData } from "@/types/cv";
import { stripHtml } from "@/utils/strip-html";
import { experienceId } from "@/lib/experience-evidence";
import { carrySkillLevels } from "@/lib/skill-levels";

/**
 * TARGETED EDITS — what an AI edit is allowed to change, shared by the client
 * (scope selector, "Content to send", review) and the server (prompt, patch
 * validation, merge). A scope names real sections and STABLE item ids; the
 * server returns a patch for that scope only, and the merge copies nothing
 * else: untouched text, dates, ordering, ids, layout and formatting stay as
 * they are.
 */

/** Window event: the canvas selection changed (detail: selected block ids). */
export const CANVAS_SELECTION_EVENT = "kompyle:canvas-selection";

// ─── CV ──────────────────────────────────────────────────────────────────────

export type CVScope =
  | { kind: "cv" }
  | { kind: "summary" }
  | { kind: "skills" }
  | { kind: "projects" }
  | { kind: "experience"; id: string }
  | { kind: "custom"; id: string };

export const cvScopeSchema = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("cv") }),
  z.object({ kind: z.literal("summary") }),
  z.object({ kind: z.literal("skills") }),
  z.object({ kind: z.literal("projects") }),
  z.object({ kind: z.literal("experience"), id: z.string().min(1) }),
  z.object({ kind: z.literal("custom"), id: z.string().min(1) }),
]);

export const cvScopeKey = (s: CVScope) => ("id" in s ? `${s.kind}:${s.id}` : s.kind);

export function parseCVScopeKey(key: string): CVScope {
  const [kind, ...rest] = key.split(":");
  const id = rest.join(":");
  if ((kind === "experience" || kind === "custom") && id) return { kind, id };
  if (kind === "summary" || kind === "skills" || kind === "projects") return { kind };
  return { kind: "cv" };
}

export interface CVScopeOption {
  scope: CVScope;
  key: string;
  /** Plain-text name of the item (experience title, section title), when it has one. */
  name?: string;
}

/** The scopes this CV actually offers (real sections, stable ids). */
export function cvScopeOptions(cv: CVData): CVScopeOption[] {
  const out: CVScopeOption[] = [{ scope: { kind: "summary" }, key: "summary" }];
  if ((cv.skills ?? []).length) out.push({ scope: { kind: "skills" }, key: "skills" });
  (cv.experiences ?? []).forEach((e, i) => {
    const scope: CVScope = { kind: "experience", id: experienceId(e, i) };
    const name = [stripHtml(e.title ?? "").trim(), stripHtml(e.org ?? "").trim()].filter(Boolean).join(" · ");
    out.push({ scope, key: cvScopeKey(scope), name: name || undefined });
  });
  if ((cv.projects ?? []).length) out.push({ scope: { kind: "projects" }, key: "projects" });
  for (const c of cv.customSections ?? []) {
    const scope: CVScope = { kind: "custom", id: c.id };
    out.push({ scope, key: cvScopeKey(scope), name: stripHtml(c.title ?? "").trim() || undefined });
  }
  out.push({ scope: { kind: "cv" }, key: "cv" });
  return out;
}

/** True when the scope still exists in this CV. */
export function cvScopeExists(cv: CVData, scope: CVScope): boolean {
  return cvScopeOptions(cv).some((o) => o.key === cvScopeKey(scope));
}

const findExperience = (cv: CVData, id: string) => {
  const i = (cv.experiences ?? []).findIndex((e, j) => experienceId(e, j) === id);
  return i >= 0 ? { index: i, exp: cv.experiences[i] } : null;
};

/** The editable fragment of a scope (sent to the AI, shown in "Content to send"). */
export function cvScopeFragment(cv: CVData, scope: CVScope): Record<string, unknown> | null {
  switch (scope.kind) {
    case "summary":
      return { summary: cv.personalInfo.summary };
    case "skills":
      return { skills: cv.skills.map((g, i) => ({ id: g.id ?? `skills-${i}`, category: g.category, items: g.items })) };
    case "projects":
      return { projects: cv.projects.map((p, i) => ({ id: p.id ?? `project-${i}`, title: p.title, description: p.description })) };
    case "experience": {
      const found = findExperience(cv, scope.id);
      return found ? { experience: { id: scope.id, title: found.exp.title, org: found.exp.org, date: found.exp.date, bullets: found.exp.bullets } } : null;
    }
    case "custom": {
      const c = (cv.customSections ?? []).find((s) => s.id === scope.id);
      return c ? { section: { id: c.id, title: c.title, content: c.content } } : null;
    }
    default:
      return null;
  }
}

/** What the AI must return for a scope (validated before any merge). */
export function cvPatchSchema(scope: CVScope) {
  switch (scope.kind) {
    case "summary":
      return z.object({ summary: z.string() });
    case "skills":
      return z.object({ skills: z.array(z.object({ id: z.string(), items: z.string() })) });
    case "projects":
      return z.object({ projects: z.array(z.object({ id: z.string(), description: z.string() })) });
    case "experience":
      return z.object({ experience: z.object({ title: z.string().optional(), bullets: z.array(z.string()) }) });
    case "custom":
      return z.object({ section: z.object({ content: z.string() }) });
    default:
      return null;
  }
}

export type CVPatch = Record<string, unknown>;

/**
 * Applies a validated patch to `base`, touching ONLY the authorized fields of
 * the scope, matched by stable id. Returns null when the scope no longer exists.
 */
export function mergeCVPatch(base: CVData, scope: CVScope, patch: CVPatch): CVData | null {
  const next: CVData = { ...base, personalInfo: { ...base.personalInfo } };
  switch (scope.kind) {
    case "summary": {
      const p = patch as { summary?: string };
      if (typeof p.summary !== "string") return null;
      next.personalInfo.summary = p.summary;
      return next;
    }
    case "skills": {
      const p = patch as { skills?: { id: string; items: string }[] };
      if (!Array.isArray(p.skills)) return null;
      const byId = new Map(p.skills.map((s) => [s.id, s.items]));
      // Same groups, same order, same categories; only `items` may change.
      next.skills = carrySkillLevels(
        base.skills.map((g, i) => {
          const items = byId.get(g.id ?? `skills-${i}`);
          return typeof items === "string" && items.trim() ? { ...g, items } : g;
        }),
        base.skills,
      );
      return next;
    }
    case "projects": {
      const p = patch as { projects?: { id: string; description: string }[] };
      if (!Array.isArray(p.projects)) return null;
      const byId = new Map(p.projects.map((s) => [s.id, s.description]));
      next.projects = base.projects.map((proj, i) => {
        const description = byId.get(proj.id ?? `project-${i}`);
        return typeof description === "string" ? { ...proj, description } : proj;
      });
      return next;
    }
    case "experience": {
      const p = patch as { experience?: { title?: string; bullets: string[] } };
      const found = findExperience(base, scope.id);
      if (!found || !p.experience || !Array.isArray(p.experience.bullets)) return null;
      next.experiences = base.experiences.map((e, i) =>
        i === found.index
          ? {
              ...e,
              // Employer and dates are facts: never changed by an edit.
              title: typeof p.experience!.title === "string" && p.experience!.title.trim() ? p.experience!.title : e.title,
              bullets: p.experience!.bullets.map((b) => b.trim()).filter(Boolean),
            }
          : e,
      );
      return next;
    }
    case "custom": {
      const p = patch as { section?: { content: string } };
      const exists = (base.customSections ?? []).some((c) => c.id === scope.id);
      if (!exists || typeof p.section?.content !== "string") return null;
      next.customSections = (base.customSections ?? []).map((c) => (c.id === scope.id ? { ...c, content: p.section!.content } : c));
      return next;
    }
    default:
      return null;
  }
}

/** Readable text of a scope (before/after review, "Content to send"). */
export function cvScopeText(cv: CVData, scope: CVScope): string {
  const clean = (s: string | undefined) => stripHtml(s ?? "").trim();
  switch (scope.kind) {
    case "summary":
      return clean(cv.personalInfo.summary);
    case "skills":
      return cv.skills.map((g) => `${clean(g.category)}: ${clean(g.items)}`).join("\n");
    case "projects":
      return cv.projects.map((p) => `${clean(p.title)} — ${clean(p.description)}`).join("\n");
    case "experience": {
      const found = findExperience(cv, scope.id);
      if (!found) return "";
      const e = found.exp;
      return [[clean(e.title), clean(e.org), clean(e.date)].filter(Boolean).join(" · "), ...e.bullets.map((b) => `• ${clean(b)}`)].join("\n");
    }
    case "custom": {
      const c = (cv.customSections ?? []).find((s) => s.id === scope.id);
      return c ? `${clean(c.title)}\n${clean(c.content)}` : "";
    }
    default:
      return [
        clean(cv.personalInfo.role),
        clean(cv.personalInfo.summary),
        ...cv.experiences.map((e) => [clean(e.title), clean(e.org), clean(e.date)].filter(Boolean).join(" · ")),
      ].filter(Boolean).join("\n");
  }
}

/** A compact plain-text view of the whole CV, used as read-only grounding for scoped edits. */
export function cvGroundingText(cv: CVData): string {
  const clean = (s: string | undefined) => stripHtml(s ?? "").replace(/\s+/g, " ").trim();
  const pi = cv.personalInfo;
  const lines: string[] = [];
  if (pi.role) lines.push(`Title: ${clean(pi.role)}`);
  if (pi.summary) lines.push(`Summary: ${clean(pi.summary)}`);
  if (pi.techLine) lines.push(`Tech: ${clean(pi.techLine)}`);
  cv.experiences.forEach((e, i) => {
    lines.push(`[experience ${experienceId(e, i)}] ${[clean(e.title), clean(e.org), clean(e.date)].filter(Boolean).join(" · ")}`);
    for (const b of e.bullets) lines.push(`  - ${clean(b)}`);
  });
  cv.projects.forEach((p) => lines.push(`[project] ${clean(p.title)}${p.stack ? ` (${clean(p.stack)})` : ""}: ${clean(p.description)}`));
  cv.skills.forEach((g) => lines.push(`[skills] ${clean(g.category)}: ${clean(g.items)}`));
  cv.education.forEach((e) => lines.push(`[education] ${[clean(e.degree), clean(e.institution), clean(e.date)].filter(Boolean).join(" · ")}`));
  if (cv.spokenLanguages.length) lines.push(`[languages] ${cv.spokenLanguages.map(clean).join(", ")}`);
  if (pi.certifications) lines.push(`[certifications] ${clean(pi.certifications)}`);
  (cv.customSections ?? []).forEach((c) => lines.push(`[section ${c.id}] ${clean(c.title)}: ${clean(c.content)}`));
  return lines.join("\n");
}

// ─── Cover letter ────────────────────────────────────────────────────────────

export type LetterScope = { kind: "letter" } | { kind: "subject" } | { kind: "paragraph"; index: number };

export const letterScopeSchema = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("letter") }),
  z.object({ kind: z.literal("subject") }),
  z.object({ kind: z.literal("paragraph"), index: z.number().int().min(0) }),
]);

export const letterScopeKey = (s: LetterScope) => (s.kind === "paragraph" ? `paragraph:${s.index}` : s.kind);

export function parseLetterScopeKey(key: string): LetterScope {
  const [kind, idx] = key.split(":");
  if (kind === "paragraph" && Number.isInteger(Number(idx))) return { kind, index: Number(idx) };
  if (kind === "subject") return { kind };
  return { kind: "letter" };
}

export function letterScopeOptions(letter: CoverLetterData | null): LetterScope[] {
  if (!letter) return [{ kind: "letter" }];
  return [{ kind: "subject" }, ...letter.paragraphs.map((_, index) => ({ kind: "paragraph" as const, index })), { kind: "letter" }];
}

export function letterScopeExists(letter: CoverLetterData | null, scope: LetterScope): boolean {
  if (scope.kind === "paragraph") return !!letter && scope.index < letter.paragraphs.length;
  return scope.kind === "letter" || !!letter;
}

export function letterScopeText(letter: CoverLetterData | null, scope: LetterScope): string {
  if (!letter) return "";
  const clean = (s: string | undefined) => stripHtml(s ?? "").trim();
  if (scope.kind === "subject") return clean(letter.subject);
  if (scope.kind === "paragraph") return clean(letter.paragraphs[scope.index]);
  return [clean(letter.subject), ...letter.paragraphs.map(clean)].filter(Boolean).join("\n\n");
}

export function letterPatchSchema(scope: LetterScope) {
  if (scope.kind === "subject") return z.object({ subject: z.string().min(1) });
  if (scope.kind === "paragraph") return z.object({ paragraph: z.string().min(1) });
  return z.object({ subject: z.string().min(1), paragraphs: z.array(z.string()).min(1) });
}

/**
 * Applies a letter patch: only the scoped text changes. Recipient data, date,
 * salutation, sign-off, signature and template are always kept from `base`.
 */
export function mergeLetterPatch(base: CoverLetterData, scope: LetterScope, patch: Record<string, unknown>): CoverLetterData | null {
  if (scope.kind === "subject") {
    return typeof patch.subject === "string" ? { ...base, subject: patch.subject } : null;
  }
  if (scope.kind === "paragraph") {
    if (typeof patch.paragraph !== "string" || scope.index >= base.paragraphs.length) return null;
    return { ...base, paragraphs: base.paragraphs.map((p, i) => (i === scope.index ? (patch.paragraph as string) : p)) };
  }
  const paragraphs = Array.isArray(patch.paragraphs) ? (patch.paragraphs as unknown[]).filter((p): p is string => typeof p === "string" && !!p.trim()) : null;
  if (typeof patch.subject !== "string" || !paragraphs?.length) return null;
  return { ...base, subject: patch.subject, paragraphs };
}
