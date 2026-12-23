import { z } from "zod";
import type { CVData, CoverLetterData } from "@/types/cv";
import { stripHtml, stripMarkup } from "@/utils/strip-html";
import { experienceGuardContext, enforceExperienceEvidence, enforceExperienceEvidenceInLetter } from "./experience-evidence";

export const modes = ["chat", "interview", "email", "translate", "suggest"] as const;
export type Mode = typeof modes[number];
export const languages = ["fr", "en", "es", "de", "it", "pt", "ar"] as const;
export const settings = {
  chat: ["balanced", "short", "detailed"],
  interview: ["mixed", "technical", "behavioral", "hr"],
  email: ["application", "followup", "thanks", "network", "reply"],
  translate: languages,
  suggest: ["all", "summary", "experience", "project", "letter"],
} as const;
export const tones = ["professional", "warm", "direct"] as const;
export const suggestionSchema = z.object({
  index: z.number().int().nonnegative(),
  after: z.string().trim().min(1).max(3000),
  reason: z.string().trim().min(1).max(500),
});
export const replySchema = z.object({
  answer: z.string().trim().min(1).max(16000),
  subject: z.string().trim().max(300).optional(),
  suggestions: z.array(suggestionSchema).max(6).optional(),
  /** Set by the server when the end of the answer is missing. */
  truncated: z.boolean().optional(),
});
export type Reply = z.infer<typeof replySchema>;
export type Suggestion = z.infer<typeof suggestionSchema>;

export type Target = {
  kind: "summary" | "experience" | "project" | "letter";
  row: number;
  bullet?: number;
  owner?: string;
  before: string;
};

export function targetsFor(cv: CVData, letter: CoverLetterData | null, section: string) {
  const targets: Target[] = [];
  if (section === "letter") {
    letter?.paragraphs.forEach((before, row) => targets.push({ kind: "letter", row, before }));
  } else {
    targets.push({ kind: "summary", row: 0, before: cv.personalInfo.summary });
    cv.experiences.forEach((entry, row) => entry.bullets.forEach((before, bullet) =>
      targets.push({ kind: "experience", row, bullet, owner: entry.id || entry.org, before })));
    cv.projects.forEach((entry, row) => targets.push({ kind: "project", row, owner: entry.id || entry.title, before: entry.description }));
  }
  return targets.filter(t => (section === "all" || t.kind === section) && t.before?.trim() && t.before.length <= 3000).slice(0, 60);
}

export function safeEdit(before: string, after: string) {
  const numbers = (text: string) => text.match(/\d+(?:[.,]\d+)?%?/g)?.join("|");
  return !!after.trim() && stripMarkup(after) === after && !/[<>]/.test(after) &&
    stripHtml(before).trim() !== after.trim() && numbers(stripHtml(before)) === numbers(after);
}

// Re-read the exact field on Apply. Unrelated edits and earlier accepted suggestions survive.
export function applySuggestion(cv: CVData, letter: CoverLetterData | null, target: Target, after: string) {
  const valid = targetsFor(cv, letter, target.kind).some(t => t.row === target.row && t.bullet === target.bullet &&
    t.owner === target.owner && t.before === target.before);
  if (!valid || !safeEdit(target.before, after)) return null;
  const context = experienceGuardContext(cv);
  if (target.kind === "letter") {
    if (!letter) return null;
    const check = { paragraphs: [after], subject: "" };
    if (enforceExperienceEvidenceInLetter(check, context).length) return null;
    return { letter: { ...letter, paragraphs: letter.paragraphs.map((p, i) => i === target.row ? after : p) } };
  }
  const next = structuredClone(cv);
  if (target.kind === "summary") next.personalInfo.summary = after;
  if (target.kind === "experience") next.experiences[target.row].bullets[target.bullet!] = after;
  if (target.kind === "project") next.projects[target.row].description = after;
  if (enforceExperienceEvidence(next, cv, context).length) return null;
  return { cv: next };
}

export interface PastTurn { prompt: string; answer: string }
export function recentHistory(turns: PastTurn[]) {
  let remaining = 12000;
  const result: PastTurn[] = [];
  for (const { prompt, answer } of turns.slice(-6).reverse()) {
    if (prompt.length + answer.length > remaining) break;
    result.unshift({ prompt, answer });
    remaining -= prompt.length + answer.length;
  }
  return result;
}

/** Only standalone greetings and acknowledgements never need attachments. */
export function isSmallTalk(prompt: string) {
  return /^(bonjour|bonsoir|salut|coucou|merci( beaucoup)?|hi|hello|hey|thanks|thank you)[ !?.]*$/i.test(prompt.trim());
}
