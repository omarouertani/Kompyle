import type { CVData } from "@/types/cv";

/** Still holds the blank to fill in, or says almost nothing. */
export const isUnfinishedProof = (sentence: string): boolean =>
  /…|\.\.\./.test(sentence) || sentence.trim().split(/\s+/).length < 4;

const escapeHtml = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

/** Adds the user's own sentence as the last bullet of one experience. Bullets are stored as HTML. */
export function addProof(cv: CVData, experienceIndex: number, sentence: string): CVData {
  if (isUnfinishedProof(sentence) || !cv.experiences[experienceIndex]) return cv;
  return {
    ...cv,
    experiences: cv.experiences.map((e, i) => (i === experienceIndex ? { ...e, bullets: [...e.bullets, escapeHtml(sentence.trim())] } : e)),
  };
}
