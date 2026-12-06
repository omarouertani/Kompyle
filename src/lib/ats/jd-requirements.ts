import { stripHtml } from "@/utils/strip-html";
import type { RequirementImportance } from "./types";
import { containsToken, normalizeText, tokenRegex } from "./matching";

/**
 * Deterministic job-posting parser (French + English).
 *
 * @pranavraut033/ats-checker only understands English cues ("required",
 * "nice to have", "5+ years"). Kompyle postings are often French, so the
 * importance of each line, the years, degrees and languages are read here
 * with explicit, testable rules.
 */

/** Unicode word boundary: JS `\b` is ASCII-only, so "souhaité" or "maîtrise" would never match. */
const UB = String.raw`(?:(?<![\p{L}\p{N}_])(?=[\p{L}\p{N}_])|(?<=[\p{L}\p{N}_])(?![\p{L}\p{N}_]))`;
function ure(re: RegExp): RegExp {
  return new RegExp(re.source.replaceAll(String.raw`\b`, UB), re.flags.includes("u") ? re.flags : `${re.flags}u`);
}

export interface JdLine {
  text: string;
  importance: RequirementImportance;
  /** Index of the original line: clauses split from one line share it. */
  group: number;
}

const REQUIRED_HEADER = ure(/\b(requirements?|required|must[- ]haves?|qualifications|what you(?:'ll)? (?:bring|need)|who you are|your profile|profil recherch[ée]|votre profil|comp[ée]tences requises|pr[ée]requis|exigences|vous (?:avez|ma[iî]trisez|poss[ée]dez)|ce que nous attendons)\b/iu);
const PREFERRED_HEADER = ure(/\b(nice[- ]to[- ]haves?|bonus(?: points)?|preferred(?: qualifications)?|pluses|a plus|atouts?|serait un plus|appr[ée]ci[ée]s?|souhait[ée]s?|id[ée]alement|les petits plus)\b/iu);
const OTHER_HEADER = ure(/\b(about us|who we are|benefits|perks|what we offer|our offer|nous offrons|avantages|[àa] propos|qui sommes[- ]nous|l'entreprise|missions?|responsabilit[ée]s|responsibilities|your role|le poste|vos missions)\b/iu);

const PREFERRED_INLINE = ure(/\b(a plus|nice[- ]to[- ]have|preferred|preferably|ideally|bonus|optional|desirable|advantageous|not (?:required|essential|mandatory)|would be (?:helpful|beneficial|an advantage|a (?:bonus|plus))|un plus|atouts?|appr[ée]ci[ée]e?s?|souhait[ée]e?s?|id[ée]alement|optionnel(?:le)?|de pr[ée]f[ée]rence|facultati(?:f|ve)s?|(?:pas|non) (?:requis(?:e|es)?|obligatoire)|sans [êe]tre (?:obligatoire|indispensable))\b/iu);
const REQUIRED_INLINE = ure(/\b(must|required|requires?|mandatory|essential|non[- ]negotiable|a condition of|need to have|strong|proven|solid|expert(?:ise)?|extensive|in[- ]depth|minimum|at least|obligatoire|requis(?:e|es)?|exig[ée]e?s?|indispensable|imp[ée]rati(?:f|ve)s?|incontournable|condition sine qua non|ma[iî]trise|solides?|confirm[ée]e?|au moins)\b/iu);

/** Splits the posting into lines and tags each with the importance it expresses. */
export function classifyJdLines(jobDescription: string): JdLine[] {
  const raw = stripHtml(jobDescription).replace(/\r/g, "");
  const pieces = raw
    .split(/\n+|(?<=[.;!?])\s+(?=[A-ZÀ-Ý])/u)
    .map((l) => l.replace(/^[\s\-*•·▪◦●○‣⁃–—>]+/u, "").trim())
    .filter(Boolean);

  const lines: JdLine[] = [];
  let context: RequirementImportance | null = null;
  pieces.forEach((piece, group) => {
    // A heading can include a colon or be a standalone label such as "Nice to have".
    const isHeader = (pattern: RegExp) => piece.length <= 60 &&
      (piece.endsWith(":") ? pattern.test(piece) : pattern.exec(piece)?.[0] === piece);
    if (isHeader(PREFERRED_HEADER)) context = "optional";
    else if (isHeader(REQUIRED_HEADER)) context = "critical";
    else if (isHeader(OTHER_HEADER)) context = null;

    // "Nice to have: GraphQL, Terraform" — inline header with content on the same line.
    const inlineHeader = /^([^:]{3,40}):\s*\S/.exec(piece)?.[1] ?? "";
    // "Fluent English, German is a plus": the marker only covers its own clause.
    const clauses = inlineHeader || !PREFERRED_INLINE.test(piece)
      ? [piece]
      : piece.split(/[,;]|(?<=\s)(?:but|mais)(?=\s)/u).map((clause) => clause.trim()).filter(Boolean);

    for (const text of clauses) {
      let importance: RequirementImportance;
      if (PREFERRED_INLINE.test(text) || (inlineHeader && PREFERRED_HEADER.test(inlineHeader))) importance = "optional";
      else if (REQUIRED_INLINE.test(text) || (inlineHeader && REQUIRED_HEADER.test(inlineHeader))) importance = "critical";
      else importance = context ?? "important";
      lines.push({ text, importance, group });
    }
  });
  return lines;
}

const RANK: Record<RequirementImportance, number> = { optional: 0, important: 1, critical: 2 };

export function strongest(a: RequirementImportance, b: RequirementImportance): RequirementImportance {
  return RANK[a] >= RANK[b] ? a : b;
}

export interface TermInPosting {
  importance: RequirementImportance;
  mentions: number;
  evidence: string;
}

/** Where a term (or one of its aliases) appears in the posting, with the strongest importance. */
export function locateInPosting(forms: readonly string[], lines: JdLine[]): TermInPosting | null {
  let best: TermInPosting | null = null;
  for (const line of lines) {
    if (!forms.some((f) => containsToken(line.text, f))) continue;
    if (!best) best = { importance: line.importance, mentions: 1, evidence: line.text };
    else {
      best.mentions++;
      if (RANK[line.importance] > RANK[best.importance]) {
        best.importance = line.importance;
        best.evidence = line.text;
      }
    }
  }
  if (best && best.evidence.length > 200) best.evidence = `${best.evidence.slice(0, 197).trimEnd()}…`;
  return best;
}

/** The surface form the posting uses for a term ("Node.js" rather than "node"). */
export function surfaceForm(forms: readonly string[], jobDescription: string): string | null {
  const text = stripHtml(jobDescription).normalize("NFKC");
  for (const f of forms) {
    const m = tokenRegex(f)?.exec(text);
    if (m) return m[0].trim();
  }
  return null;
}

// ─── Years of experience ──────────────────────────────────────────────────

const YEARS_RE = ure(/(\d{1,2})\s*(?:\+|plus)?\s*(?:-\s*\d{1,2}\s*)?(?:years?|yrs?|ans|années?)\b/giu);
const EXPERIENCE_CUE = ure(/exp[ée]rience|experienced|background|track record/iu);

export interface YearsRequirement {
  years: number;
  importance: RequirementImportance;
  evidence: string;
}

/** Minimum overall years of experience the posting asks for (the strongest mention wins). */
export function extractYearsRequirement(lines: JdLine[]): YearsRequirement | null {
  let best: YearsRequirement | null = null;
  for (const line of lines) {
    if (!EXPERIENCE_CUE.test(line.text)) continue;
    for (const m of line.text.matchAll(YEARS_RE)) {
      const years = Number(m[1]);
      if (!Number.isFinite(years) || years <= 0 || years > 30) continue;
      if (!best || RANK[line.importance] > RANK[best.importance] ||
        (line.importance === best.importance && years > best.years)) {
        best = { years, importance: line.importance, evidence: line.text };
      }
    }
  }
  return best;
}

export interface ScopedYearsRequirement extends YearsRequirement {
  /** What the duration is about ("React and TypeScript"); null = overall career experience. */
  subject: string | null;
}

const SUBJECT_AFTER_YEARS = ure(
  /^\s*(?:of\s+|d['’]\s*|de\s+)?(?:(?:professional|relevant|hands[- ]on|proven|commercial|professionnelles?)\s+)?(?:experience|exp[ée]riences?)?\s*(?:(?:minimum|professionnelles?|at least|au moins|confirm[ée]e?)\s+)?(?:in|with|using|on|en|avec|sur|dans|of|de|d['’])\s*([^,.;:()\n]+)/iu,
);
const GENERIC_SUBJECT = ure(/\b(similar|related|equivalent|relevant|comparable|the (?:field|industry|role)|a (?:similar|related) (?:role|position)|poste similaire|fonction similaire|domaine|secteur|un poste)\b/iu);
const OVERALL_PREFIX = /^(?:(?:professional|relevant|work|professionnelles?)\s+)?(?:experience|exp[ée]riences?)s?\s*/iu;
const OVERALL_SUBJECT = /^(?:overall|total|in total|au total|globale?s?|minimum|professional|professionnelles?|work)?$/iu;
const SUBJECT_STOP =ure(/\s+(?:is|are|required|preferred|minimum|requis\w*|souhait\w*|exig\w*|obligatoire|est|sont)\b.*$/iu);

/**
 * Every distinct experience-duration requirement: the overall one (strongest
 * mention) and one per subject ("3+ years with Kubernetes"). Each is assessed
 * separately: career length is not experience with a given skill.
 */
export function extractYearsRequirements(lines: JdLine[]): ScopedYearsRequirement[] {
  const out: ScopedYearsRequirement[] = [];
  for (const line of lines) {
    if (!EXPERIENCE_CUE.test(line.text)) continue;
    for (const m of line.text.matchAll(YEARS_RE)) {
      const years = Number(m[1]);
      if (!Number.isFinite(years) || years <= 0 || years > 30) continue;
      const after = line.text.slice((m.index ?? 0) + m[0].length);
      let subject: string | null =
        after.match(SUBJECT_AFTER_YEARS)?.[1]?.replace(SUBJECT_STOP, "").replace(OVERALL_PREFIX, "").trim() ?? null;
      if (subject && (OVERALL_SUBJECT.test(subject) || GENERIC_SUBJECT.test(subject) || subject.length > 48 || subject.length < 2)) subject = null;
      const key = subject ? normalizeText(subject) : "";
      const existing = out.find((r) => (r.subject ? normalizeText(r.subject) : "") === key);
      const candidate = { years, importance: line.importance, evidence: line.text, subject };
      if (!existing) out.push(candidate);
      else if (RANK[line.importance] > RANK[existing.importance] || (line.importance === existing.importance && years > existing.years)) {
        Object.assign(existing, candidate);
      }
    }
  }
  return out;
}

// ─── Education ────────────────────────────────────────────────────────────

/** Degree level, roughly aligned on years after secondary school (bac+N). */
const DEGREE_PATTERNS: { re: RegExp; level: number; label: string }[] = [
  { re: ure(/\b(ph\.?\s?d|doctorat[e]?|doctorate)\b/iu), level: 8, label: "PhD" },
  { re: ure(/\b(master'?s?|m\.?sc|mba|mast[èe]re|bac\s*\+\s*5|dipl[ôo]me d'ing[ée]nieur|[ée]cole d'ing[ée]nieurs?|engineering degree)\b/iu), level: 5, label: "Master" },
  { re: ure(/\b(bachelor'?s?|b\.?sc|b\.?s\.|b\.?a\.|licence|bac\s*\+\s*3|undergraduate degree)\b/iu), level: 3, label: "Bachelor" },
  { re: ure(/\b(bac\s*\+\s*2|bts|dut|associate'?s? degree)\b/iu), level: 2, label: "Associate" },
];
const GENERIC_DEGREE = ure(/\b(degree|dipl[ôo]m[ée]e?|graduate|formation sup[ée]rieure)\b/iu);

export function degreeLevel(text: string): { level: number; label: string } | null {
  for (const p of DEGREE_PATTERNS) if (p.re.test(text)) return { level: p.level, label: p.label };
  return null;
}

export interface EducationRequirement {
  level: number;
  label: string;
  field?: string;
  alternateFields?: string[];
  importance: RequirementImportance;
  evidence: string;
}

const DEGREE_FIELD = /^\s*(?:['’]s)?\s*(?:(?:degree|dipl[oô]me)\s+)?(?:(?:in|en|of|de)\s+|d['’])?([^(),;:.!?]+?)(?=\s+(?:required|preferred|is|must|would|requis\w*|exig[ée]\w*|souhait[ée]\w*|serait|ou [ée]quivalent|or equivalent|or related|dans un domaine)\b|[(),;:.!?]|$)/iu;

const FIELD_ALIASES = [
  ["computer science", "informatique", "sciences informatiques"],
  ["computer engineering", "ingenierie informatique", "genie informatique"],
  ["software engineering", "genie logiciel", "ingenierie logicielle"],
  ["business administration", "administration des affaires", "gestion des entreprises"],
  ["mathematics", "mathematiques"],
  ["electrical engineering", "genie electrique", "ingenierie electrique"],
];

export function matchesDegreeField(degree: string, field: string): boolean {
  const fold = (text: string) => normalizeText(text.normalize("NFD").replace(/\p{M}/gu, ""));
  const wanted = fold(field);
  const text = fold(degree);
  const alternatives = FIELD_ALIASES.find((group) => group.includes(wanted)) ?? [wanted];
  return alternatives.some((term) => containsToken(text, term));
}

export function extractEducationRequirement(lines: JdLine[]): EducationRequirement | null {
  let best: EducationRequirement | null = null;
  for (const line of lines) {
    const degree = degreeLevel(line.text);
    const degreeMention = DEGREE_PATTERNS.find(({ re }) => re.test(line.text))?.re.exec(line.text)
      ?? GENERIC_DEGREE.exec(line.text);
    if (!degreeMention) continue;
    const remainder = line.text.slice(degreeMention.index + degreeMention[0].length);
    if (!degree && !/^\s+(?:in|en)\s+/iu.test(remainder)) continue;
    const fields = (remainder.match(DEGREE_FIELD)?.[1].trim() ?? "").split(/\s+(?:or|ou)\s+/iu)
      .filter((field) => field && !/^(?:degree|dipl[ôo]me|required|preferred|mandatory|requis\w*|exig[ée]\w*|equivalent|[ée]quivalent)$/iu.test(field) && !degreeLevel(field));
    const candidate = {
      ...(degree ?? { level: 3, label: "Degree" }),
      field: fields[0], alternateFields: fields.slice(1), importance: line.importance, evidence: line.text,
    };
    if (!best || RANK[candidate.importance] > RANK[best.importance]) best = candidate;
  }
  return best;
}

// ─── Languages ────────────────────────────────────────────────────────────

/** Canonical language → words used in English / French / the language itself. */
export const LANGUAGE_NAMES: Record<string, string[]> = {
  english: ["english", "anglais", "englisch", "inglés"],
  french: ["french", "français", "francais", "französisch", "francés"],
  german: ["german", "allemand", "deutsch", "alemán"],
  spanish: ["spanish", "espagnol", "español", "spanisch"],
  italian: ["italian", "italien", "italiano"],
  portuguese: ["portuguese", "portugais", "português"],
  dutch: ["dutch", "néerlandais", "neerlandais", "nederlands"],
  arabic: ["arabic", "arabe"],
  chinese: ["chinese", "chinois", "mandarin"],
  japanese: ["japanese", "japonais"],
};

const CEFR = ["A1", "A2", "B1", "B2", "C1", "C2"] as const;
export type CefrLevel = (typeof CEFR)[number];
const LANGUAGE_CUE = ure(/\b(fluent|fluency|native|bilingual|proficien\w*|written|spoken|speak\w*|level|languages?|[abc][12]|courant|bilingue|ma[iî]trise|niveau|langues?|parl[ée]|[ée]crit|professionnel)\b/iu);

export function languageLevel(text: string): CefrLevel | undefined {
  const explicit = ure(/\b[abc][12]\b/iu).exec(text)?.[0].toUpperCase() as CefrLevel | undefined;
  if (explicit) return explicit;
  if (/\b(?:native|natif|maternelle?|bilingual|bilingue)\b/iu.test(text)) return "C2";
  if (/\b(?:fluent|fluency|courante?|advanced|avanc[ée]e?)\b/iu.test(text)) return "C1";
  return undefined;
}

export function meetsLanguageLevel(actual: CefrLevel | undefined, required: CefrLevel): boolean {
  return actual !== undefined && CEFR.indexOf(actual) >= CEFR.indexOf(required);
}

export interface LanguageRequirement {
  language: string;
  /** Word used by the posting ("anglais"). */
  surface: string;
  level?: CefrLevel;
  explicitLevel: boolean;
  importance: RequirementImportance;
  evidence: string;
}

export function extractLanguageRequirements(lines: JdLine[]): LanguageRequirement[] {
  const out = new Map<string, LanguageRequirement>();
  for (const line of lines.flatMap((line) => line.text.split(/\s*[,;]\s*|\s+(?:and|et)\s+/iu).map((text) => ({ ...line, text })))) {
    // The cue may sit in a sibling clause of the same line ("Fluent English, German is a plus").
    if (!lines.some((l) => l.group === line.group && LANGUAGE_CUE.test(l.text))) continue;
    for (const [language, names] of Object.entries(LANGUAGE_NAMES)) {
      const surface = names.find((n) => containsToken(line.text, n));
      if (!surface) continue;
      const prev = out.get(language);
      const level = languageLevel(line.text);
      const explicitLevel = /\b[abc][12]\b/iu.test(line.text);
      if (!prev || RANK[line.importance] > RANK[prev.importance]
        || (line.importance === prev.importance && level && !meetsLanguageLevel(prev.level, level))) {
        out.set(language, { language, surface, level, explicitLevel, importance: line.importance, evidence: line.text });
      }
    }
  }
  return [...out.values()];
}

// ─── Certifications ───────────────────────────────────────────────────────

const CERT_RE = ure(/\b((?:AWS|Azure|GCP|Google Cloud|Kubernetes|CKA|CKAD|PMP|PRINCE2|Scrum|PSM|CSM|SAFe|ITIL|CISSP|CISM|CEH|TOGAF|ISTQB|Salesforce|Oracle|Cisco|CCNA|CCNP|Microsoft|Terraform|HashiCorp)(?:[\s-]+[A-Z][\w+-]*){0,3})\s+(?:certification|certified|certificate|certifi[ée]e?)\b|\b(?:certification|certificat|certifi[ée]e?|certified)\s+((?:AWS|Azure|GCP|Google Cloud|Kubernetes|CKA|CKAD|PMP|PRINCE2|Scrum|PSM|CSM|SAFe|ITIL|CISSP|CISM|CEH|TOGAF|ISTQB|Salesforce|Oracle|Cisco|CCNA|CCNP|Microsoft|Terraform|HashiCorp)(?:[\s-]+[A-Z][\w+-]*){0,3})/gu);
const BARE_CERTS = ure(/\b(PMP|PRINCE2|CISSP|CISM|CKA|CKAD|ITIL|TOGAF|ISTQB|CCNA|CCNP|PSM|CSM)\b/gu);

export interface CertificationRequirement {
  name: string;
  /** Distinctive token searched in the CV ("AWS", "PMP"). */
  key: string;
  importance: RequirementImportance;
  evidence: string;
}

export function extractCertificationRequirements(lines: JdLine[]): CertificationRequirement[] {
  const out = new Map<string, CertificationRequirement>();
  for (const line of lines) {
    const add = (name: string) => {
      const clean = name.trim().replace(/\s+/g, " ");
      const key = clean.split(/[\s-]+/)[0];
      const id = normalizeText(key);
      const prev = out.get(id);
      if (!prev) out.set(id, { name: clean, key, importance: line.importance, evidence: line.text });
      else prev.importance = strongest(prev.importance, line.importance);
    };
    for (const m of line.text.matchAll(CERT_RE)) add(m[1] ?? m[2] ?? "");
    if (/certif/iu.test(line.text)) for (const m of line.text.matchAll(BARE_CERTS)) add(m[1]);
  }
  return [...out.values()].filter((c) => c.key);
}

/** True when the posting literally contains the term (or an alias). Used to drop AI-invented requirements. */
export function postingMentions(jobDescription: string, forms: readonly string[]): boolean {
  const text = stripHtml(jobDescription);
  return forms.some((f) => containsToken(text, f));
}

export { normalizeText };
