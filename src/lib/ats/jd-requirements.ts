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

const PREFERRED_INLINE = ure(/\b(is a plus|are a plus|a plus|nice to have|preferred|preferably|ideally|bonus|optional|un plus|est un plus|serait un plus|atout|appr[ée]ci[ée]e?s?|souhait[ée]e?s?|id[ée]alement|optionnel(?:le)?|de pr[ée]f[ée]rence)\b/iu);
const REQUIRED_INLINE = ure(/\b(must|required|requires?|mandatory|essential|strong|proven|solid|expert(?:ise)?|extensive|in[- ]depth|minimum|at least|obligatoire|requis(?:e|es)?|exig[ée]e?s?|indispensable|imp[ée]ratif|ma[iî]trise|solides?|confirm[ée]e?|au moins|minimum)\b/iu);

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
    // A section header: ends with ":" or is a very short label ("Nice to have", "Profil recherché").
    const isHeader = piece.length <= 60 && (/:\s*$/.test(piece) || (piece.split(/\s+/).length <= 3 && !/[.,;]/.test(piece)));
    if (isHeader && PREFERRED_HEADER.test(piece)) context = "optional";
    else if (isHeader && REQUIRED_HEADER.test(piece)) context = "critical";
    else if (isHeader && OTHER_HEADER.test(piece)) context = null;

    // "Nice to have: GraphQL, Terraform" — inline header with content on the same line.
    const inlineHeader = /^([^:]{3,40}):\s*\S/.exec(piece)?.[1] ?? "";
    // "Fluent English, German is a plus": the marker only covers its own clause.
    const clauses = group === 0 || inlineHeader || !PREFERRED_INLINE.test(piece)
      ? [piece]
      : piece.split(/\s*[,;]\s*|\s+(?:but|mais)\s+/u).filter(Boolean);

    for (const text of clauses) {
      let importance: RequirementImportance;
      if (PREFERRED_INLINE.test(text) || (inlineHeader && PREFERRED_HEADER.test(inlineHeader))) importance = "optional";
      else if (REQUIRED_INLINE.test(text) || (inlineHeader && REQUIRED_HEADER.test(inlineHeader))) importance = "critical";
      else if (group === 0 && text.length <= 90) importance = "critical"; // job title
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
      if (!best || years > best.years) best = { years, importance: line.importance === "optional" ? "optional" : "critical", evidence: line.text };
    }
  }
  return best;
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
  importance: RequirementImportance;
  evidence: string;
}

export function extractEducationRequirement(lines: JdLine[]): EducationRequirement | null {
  for (const line of lines) {
    const degree = degreeLevel(line.text);
    if (degree) return { ...degree, importance: line.importance, evidence: line.text };
    if (GENERIC_DEGREE.test(line.text) && /\b(in|en)\b/iu.test(line.text)) {
      return { level: 3, label: "Degree", importance: line.importance, evidence: line.text };
    }
  }
  return null;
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

const LANGUAGE_CUE = ure(/\b(fluent|fluency|native|bilingual|proficien\w*|written|spoken|speak\w*|level|language|c1|c2|b1|b2|courant|bilingue|ma[iî]trise|niveau|langues?|parl[ée]|[ée]crit|professionnel)\b/iu);

export interface LanguageRequirement {
  language: string;
  /** Word used by the posting ("anglais"). */
  surface: string;
  importance: RequirementImportance;
  evidence: string;
}

export function extractLanguageRequirements(lines: JdLine[]): LanguageRequirement[] {
  const out = new Map<string, LanguageRequirement>();
  for (const line of lines) {
    // The cue may sit in a sibling clause of the same line ("Fluent English, German is a plus").
    if (!lines.some((l) => l.group === line.group && LANGUAGE_CUE.test(l.text))) continue;
    for (const [language, names] of Object.entries(LANGUAGE_NAMES)) {
      const surface = names.find((n) => containsToken(line.text, n));
      if (!surface) continue;
      const prev = out.get(language);
      if (!prev) out.set(language, { language, surface, importance: line.importance, evidence: line.text });
      else prev.importance = strongest(prev.importance, line.importance);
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
