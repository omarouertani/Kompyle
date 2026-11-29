import type { CVData, CoverLetterData } from "@/types/cv";
import { stripHtml } from "@/utils/strip-html";

/**
 * ANTI-HALLUCINATION guards applied in code AFTER the AI answers. The prompts
 * forbid inventing facts, but a model can still slip: these checks never trust
 * it. Anything the original CV does not support is reverted or removed.
 *
 *  - Figures: a number (12, 87.8 %, 3x…) absent from the source texts is an
 *    invented metric → the CV text goes back to the user's original wording;
 *    in a letter, the sentence carrying it is removed.
 *  - Skills: a skill added to skills[].items that nothing in the CV supports
 *    (not even a known implied keyword, e.g. Spring Boot → Maven) is removed.
 */

/** Stand-alone numbers ("5", "87,8", "40%"), not digits inside a name (HTML5, S3, Web3). */
const NUMBER_RE = /(?<![\p{L}\d.,])\d+(?:[.,]\d+)?(?![\p{L}\d])/gu;

const normNumber = (s: string) => String(Number(s.replace(",", ".")));

/** Numbers written in a text. */
export function numbersIn(text: string | undefined): string[] {
  return [...stripHtml(text ?? "").matchAll(NUMBER_RE)].map((m) => normNumber(m[0]));
}

/** Every text the candidate wrote (to know which figures are real). */
export function cvTexts(cv: CVData): string[] {
  const pi = cv.personalInfo;
  return [
    pi.summary, pi.role, pi.techLine, pi.certifications ?? "", pi.interests ?? "",
    ...cv.experiences.flatMap((e) => [e.title, e.org, e.date, ...e.bullets]),
    ...cv.projects.flatMap((p) => [p.title, p.description, p.stack ?? ""]),
    ...cv.skills.flatMap((s) => [s.category, s.items]),
    ...cv.education.flatMap((e) => [e.degree, e.institution, e.date ?? ""]),
    ...cv.spokenLanguages,
    ...(cv.customSections ?? []).flatMap((c) => [c.title, c.content]),
  ];
}

const numberSet = (texts: string[]) => new Set(texts.flatMap(numbersIn));

/** Figures of `text` that are not in `allowed`. */
export function inventedNumbers(text: string, allowed: Set<string>): string[] {
  return numbersIn(text).filter((n) => !allowed.has(n));
}

/** Removes the sentences of a paragraph that carry an invented figure. */
function dropSentencesWithInventedNumbers(text: string, allowed: Set<string>, fixes: string[]): string {
  const sentences = text.match(/[^.!?]+[.!?]*\s*/g) ?? [text];
  const kept = sentences.filter((s) => {
    const bad = inventedNumbers(s, allowed);
    if (bad.length) fixes.push(`removed sentence with invented figure ${bad.join(", ")}: "${s.trim().slice(0, 80)}"`);
    return bad.length === 0;
  });
  return kept.join("").trim();
}

// ─── Skills ──────────────────────────────────────────────────────────────────

const norm = (s: string) =>
  stripHtml(s).toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/[^a-z0-9+#]+/g, " ").trim();

/** Keywords a CV entry genuinely implies (left side found in the CV → right side allowed). */
const IMPLIED: Array<[RegExp, string[]]> = [
  [/\b(spring|java)\b/, ["maven", "gradle", "jvm"]],
  [/\b(react|angular|vue|jsp|next js|svelte)\b/, ["html", "html5", "css", "css3", "javascript", "spa"]],
  [/\b(junit|mockito|jest|pytest|cypress|selenium|vitest)\b/, ["unit testing", "testing", "tests", "test automation", "automated testing", "tests unitaires"]],
  [/\b(git|gitlab|github)\b/, ["version control", "git"]],
  [/\b(docker|kubernetes|k8s)\b/, ["containers", "containerization", "conteneurisation"]],
  [/\b(ci|cd|jenkins|github actions|gitlab ci)\b/, ["ci cd", "continuous integration", "integration continue"]],
  [/\b(scrum|kanban|agile)\b/, ["agile", "scrum", "methodologie agile"]],
  [/\b(postgres|postgresql|mysql|oracle|sql server|sqlite|mariadb)\b/, ["sql", "relational databases", "bases de donnees relationnelles"]],
  [/\b(rest|api)\b/, ["rest api", "rest apis", "api rest", "restful", "web services"]],
  [/\b(aws|azure|gcp|google cloud)\b/, ["cloud"]],
  [/\b(node|express|nestjs)\b/, ["node js", "nodejs", "javascript"]],
  [/\b(typescript)\b/, ["javascript"]],
  [/\b(llm|gpt|gemini|mistral|openai|langchain|rag)\b/, ["generative ai", "genai", "ia generative", "ai", "ia", "llms", "prompt engineering"]],
];

/** Is `skill` supported by the CV text (present, an alias, or a known implied keyword)? */
function skillSupported(skill: string, cvNorm: string): boolean {
  const s = norm(skill);
  if (!s) return true;
  if (` ${cvNorm} `.includes(` ${s} `)) return true;
  // Alias / variant: "Node.js" ↔ "node", "REST APIs" ↔ "rest api", "PostgreSQL 15" ↔ "postgresql".
  const words = s.split(" ").filter((w) => w.length > 1);
  if (words.length > 0 && words.every((w) => cvNorm.includes(w.replace(/s$/, "")))) return true;
  return IMPLIED.some(([source, implied]) => source.test(cvNorm) && implied.includes(s));
}

/** Removes from skills[].items the skills the original CV does not support. */
export function guardSkills(adapted: CVData, original: CVData, fixes: string[], allowedSkills: readonly string[] = []): void {
  const cvNorm = norm(cvTexts(original).join(" "));
  const allowed = new Set(allowedSkills.map(norm));
  adapted.skills = adapted.skills.map((group, i) => {
    const items = group.items.split(",").map((s) => s.trim()).filter(Boolean);
    const kept = items.filter((item) => {
      const ok = allowed.has(norm(item)) || skillSupported(item, cvNorm);
      if (!ok) fixes.push(`removed unsupported skill "${item}"`);
      return ok;
    });
    // Never empty a group the user filled: fall back to the original items.
    return { ...group, items: kept.length > 0 ? kept.join(", ") : original.skills[i]?.items ?? "" };
  });
}

// ─── CV ──────────────────────────────────────────────────────────────────────

/**
 * Reverts every adapted text that carries a figure absent from the original
 * CV (invented metric) to the original wording, then removes unsupported
 * skills. Returns the list of corrections (logged by the route).
 */
export function guardAdaptedCV(adapted: CVData, original: CVData, extraAllowed: number[] = [], allowedSkills: readonly string[] = []): string[] {
  const fixes: string[] = [];
  const allowed = numberSet(cvTexts(original));
  for (const n of extraAllowed) allowed.add(String(n));
  const check = (label: string, next: string, prev: string): string => {
    const bad = inventedNumbers(next, allowed);
    if (bad.length === 0) return next;
    fixes.push(`${label}: invented figure ${bad.join(", ")} → original text kept`);
    return prev;
  };
  const pi = adapted.personalInfo;
  const opi = original.personalInfo;
  pi.summary = check("summary", pi.summary, opi.summary);
  pi.role = check("role", pi.role, opi.role);
  pi.techLine = check("techLine", pi.techLine, opi.techLine);
  adapted.experiences = adapted.experiences.map((e, i) => ({
    ...e,
    bullets: e.bullets.map((b, j) => check(`experiences[${i}].bullets[${j}]`, b, original.experiences[i]?.bullets[j] ?? b)),
  }));
  adapted.projects = adapted.projects.map((p, i) => ({
    ...p,
    description: check(`projects[${i}]`, p.description, original.projects[i]?.description ?? p.description),
  }));
  if (adapted.customSections) {
    adapted.customSections = adapted.customSections.map((c, i) => ({
      ...c,
      content: check(`customSections[${i}]`, c.content, original.customSections?.[i]?.content ?? c.content),
    }));
  }
  guardSkills(adapted, original, fixes, allowedSkills);
  return fixes;
}

// ─── Cover letter ────────────────────────────────────────────────────────────

/**
 * Removes from the letter the sentences with a figure found neither in the CV
 * nor in the job posting (nor today's date). The posting may legitimately
 * give figures ("a team of 12"); the candidate's own figures come from the CV.
 */
export function guardCoverLetter(letter: CoverLetterData, cv: CVData, jobDescription: string, extraAllowed: number[] = []): string[] {
  const fixes: string[] = [];
  const allowed = numberSet([...cvTexts(cv), jobDescription]);
  const now = new Date();
  for (const n of [now.getFullYear(), now.getDate(), now.getMonth() + 1, ...extraAllowed]) allowed.add(String(n));
  letter.paragraphs = letter.paragraphs
    .map((p) => dropSentencesWithInventedNumbers(p, allowed, fixes))
    .filter((p) => p.length > 0);
  return fixes;
}
