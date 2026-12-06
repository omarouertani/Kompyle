import type { CVData } from "@/types/cv";
import { stripHtml } from "@/utils/strip-html";
import type { CvEvidence, CvSectionKey, MatchType } from "./types";

/**
 * Deterministic text matching between job-posting terms and the CV.
 * No AI, no network: only string normalisation and bounded edit distance.
 */

export interface CvSegment {
  section: CvSectionKey;
  location: string;
  text: string;
}

/** Lowercase, NFKC, accents kept (French words must stay distinct), spaces collapsed. */
export function normalizeText(text: string): string {
  return text.normalize("NFKC").toLowerCase().replace(/\s+/g, " ").trim();
}

/** Letters and digits only, accents removed: "Tailwind CSS" → "tailwindcss", "Node.js" → "nodejs". */
export function compact(text: string): string {
  return text
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9+#]/g, "");
}

const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/**
 * Whole-token matcher, case-insensitive, Unicode-aware. A term never matches
 * inside a larger word: "Java" ≠ "JavaScript", "js" ≠ "Node.js", "Go" ≠ "Google".
 * A dot or a hyphen glued to a letter counts as part of the word.
 */
export function tokenRegex(term: string): RegExp | null {
  const cleaned = normalizeText(term);
  if (!cleaned) return null;
  const body = escapeRe(cleaned).replace(/\\ |\s+/g, "[\\s\\-_/]+");
  return new RegExp(`(?<![\\p{L}\\p{N}]|[\\p{L}\\p{N}][.\\-])${body}(?![\\p{L}\\p{N}]|[.\\-][\\p{L}\\p{N}])`, "iu");
}

export function containsToken(text: string, term: string): boolean {
  const re = tokenRegex(term);
  return !!re && re.test(text.normalize("NFKC"));
}

function push(out: CvSegment[], section: CvSectionKey, location: string, raw: string | undefined | null) {
  const text = stripHtml(raw ?? "").trim();
  if (text) out.push({ section, location, text });
}

/** Splits the CV into labelled text segments (contact details and photo excluded). */
export function buildCvSegments(cv: CVData): CvSegment[] {
  const out: CvSegment[] = [];
  const pi = cv.personalInfo;
  if (pi) {
    push(out, "header", "personalInfo.role", pi.role);
    push(out, "header", "personalInfo.techLine", pi.techLine);
    push(out, "summary", "personalInfo.summary", pi.summary);
    push(out, "certifications", "personalInfo.certifications", pi.certifications);
  }
  for (const exp of cv.experiences ?? []) {
    const where = `${stripHtml(exp.title ?? "").trim() || "role"}${exp.org ? ` @ ${stripHtml(exp.org).trim()}` : ""}`;
    push(out, "experience", `experiences.title (${where})`, exp.title);
    for (const bullet of exp.bullets ?? []) push(out, "experience", `experiences.bullets (${where})`, bullet);
  }
  for (const group of cv.skills ?? []) {
    push(out, "skills", `skills.items (${stripHtml(group.category ?? "").trim() || "Skills"})`, group.items);
  }
  for (const project of cv.projects ?? []) {
    const title = stripHtml(project.title ?? "").trim() || "project";
    push(out, "projects", `projects.stack (${title})`, project.stack);
    push(out, "projects", `projects.description (${title})`, project.description);
  }
  for (const edu of cv.education ?? []) {
    push(out, "education", "education", [edu.degree, edu.institution].filter(Boolean).join(" — "));
  }
  if (cv.spokenLanguages?.length) push(out, "languages", "spokenLanguages", cv.spokenLanguages.join(", "));
  for (const section of cv.customSections ?? []) {
    push(out, "custom", `customSections (${stripHtml(section.title ?? "").trim() || "section"})`, section.content);
  }
  return out;
}

/** Shortens `text` around `index` to roughly `max` characters, keeping words whole. */
export function excerptAround(text: string, index: number, length: number, max = 140): string {
  if (text.length <= max) return text;
  const half = Math.max(0, Math.floor((max - length) / 2));
  let start = Math.max(0, index - half);
  let end = Math.min(text.length, index + length + half);
  if (start > 0) start = text.lastIndexOf(" ", start) + 1 || start;
  if (end < text.length) {
    const space = text.indexOf(" ", end);
    end = space === -1 ? text.length : space;
  }
  return `${start > 0 ? "…" : ""}${text.slice(start, end).trim()}${end < text.length ? "…" : ""}`;
}

/** Bounded Levenshtein distance (returns max+1 as soon as it is exceeded). */
export function boundedLevenshtein(a: string, b: string, max: number): number {
  if (Math.abs(a.length - b.length) > max) return max + 1;
  let prev = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const cur = [i];
    let rowMin = i;
    for (let j = 1; j <= b.length; j++) {
      const v = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
      cur.push(v);
      if (v < rowMin) rowMin = v;
    }
    if (rowMin > max) return max + 1;
    prev = cur;
  }
  return prev[b.length];
}

const STOPWORDS = new Set([
  "and", "or", "the", "of", "with", "for", "in", "on", "to", "a", "an", "using",
  "et", "ou", "le", "la", "les", "de", "des", "du", "en", "avec", "pour", "un", "une", "sur", "au", "aux",
]);

export function significantWords(term: string): string[] {
  return normalizeText(term)
    .split(/[\s/,&]+/)
    .map((w) => w.replace(/^[^\p{L}\p{N}]+/u, "").replace(/(?<=[\p{L}\p{N}+#])[^\p{L}\p{N}+#]+$/u, ""))
    .filter((w) => w.length >= 2 && !STOPWORDS.has(w));
}

/** Word n-grams (1..3) of a text, compacted — candidates for normalized/fuzzy comparison. */
function compactGrams(text: string): { gram: string; raw: string; index: number }[] {
  const words: { w: string; index: number }[] = [];
  const re = /[\p{L}\p{N}][\p{L}\p{N}.+#\-]*/gu;
  for (const m of text.matchAll(re)) words.push({ w: m[0], index: m.index ?? 0 });
  const out: { gram: string; raw: string; index: number }[] = [];
  for (let i = 0; i < words.length; i++) {
    for (let n = 1; n <= 3 && i + n <= words.length; n++) {
      const slice = words.slice(i, i + n);
      const start = slice[0].index;
      const last = slice[slice.length - 1];
      const raw = text.slice(start, last.index + last.w.length);
      out.push({ gram: compact(raw), raw, index: start });
    }
  }
  return out;
}

export interface TermMatch {
  status: "matched" | "partial" | "missing";
  matchType: MatchType;
  evidence: CvEvidence[];
}

const MAX_EVIDENCE = 2;

function evidenceFrom(seg: CvSegment, index: number, length: number): CvEvidence {
  return { section: seg.section, location: seg.location, excerpt: excerptAround(seg.text, index, length) };
}

/** Prefers evidence from experience/projects (proof of use) over plain skill lists. */
const SECTION_RANK: Record<CvSectionKey, number> = {
  experience: 0, projects: 1, summary: 2, skills: 3, header: 4, certifications: 5, education: 6, languages: 7, custom: 8,
};

function byStrength(a: CvEvidence, b: CvEvidence) {
  return SECTION_RANK[a.section] - SECTION_RANK[b.section];
}

/**
 * Matches one requirement term (plus its aliases) against the CV segments.
 * Order: exact → alias → normalized spelling → fuzzy (typo) → partial (multi-word).
 */
export function matchTerm(term: string, aliases: readonly string[], segments: CvSegment[]): TermMatch {
  const collect = (forms: readonly string[]): CvEvidence[] => {
    const found: CvEvidence[] = [];
    for (const form of forms) {
      const re = tokenRegex(form);
      if (!re) continue;
      for (const seg of segments) {
        const m = re.exec(seg.text.normalize("NFKC"));
        if (m) found.push(evidenceFrom(seg, m.index, m[0].length));
      }
      if (found.length) break;
    }
    return found.sort(byStrength).slice(0, MAX_EVIDENCE);
  };

  const exact = collect([term]);
  if (exact.length) return { status: "matched", matchType: "exact", evidence: exact };

  const viaAlias = collect(aliases.filter((a) => normalizeText(a) !== normalizeText(term)));
  if (viaAlias.length) return { status: "matched", matchType: "alias", evidence: viaAlias };

  const target = compact(term);
  const forms = [target, ...aliases.map(compact)].filter((f) => f.length >= 2);
  if (target.length >= 2) {
    const normalized: CvEvidence[] = [];
    const fuzzy: CvEvidence[] = [];
    for (const seg of segments) {
      for (const g of compactGrams(seg.text)) {
        if (forms.includes(g.gram)) {
          normalized.push(evidenceFrom(seg, g.index, g.raw.length));
          break;
        }
        // Typo-level distance, only on long enough terms and never on digits (S3 ≠ S4).
        if (target.length >= 7 && g.gram[0] === target[0] && !/\d/.test(target) && !/\d/.test(g.gram)) {
          const max = target.length >= 10 ? 2 : 1;
          if (boundedLevenshtein(g.gram, target, max) <= max) {
            fuzzy.push(evidenceFrom(seg, g.index, g.raw.length));
            break;
          }
        }
      }
    }
    if (normalized.length) return { status: "matched", matchType: "normalized", evidence: normalized.sort(byStrength).slice(0, MAX_EVIDENCE) };
    if (fuzzy.length) return { status: "partial", matchType: "fuzzy", evidence: fuzzy.sort(byStrength).slice(0, MAX_EVIDENCE) };
  }

  // Multi-word requirement ("CI/CD pipelines", "gestion de projet agile"): half of the words in one segment.
  const words = significantWords(term);
  if (words.length >= 2) {
    let best: { seg: CvSegment; hits: number; index: number; len: number } | null = null;
    for (const seg of segments) {
      let hits = 0;
      let first = -1;
      let len = 0;
      for (const w of words) {
        const re = tokenRegex(w);
        const m = re?.exec(seg.text);
        if (m) {
          hits++;
          if (first === -1) { first = m.index; len = m[0].length; }
        }
      }
      if (hits > 0 && (!best || hits > best.hits)) best = { seg, hits, index: first, len };
    }
    if (best && best.hits / words.length >= 0.5) {
      return { status: "partial", matchType: "partial", evidence: [evidenceFrom(best.seg, best.index, best.len)] };
    }
  }

  return { status: "missing", matchType: "none", evidence: [] };
}

/**
 * Verifies that a quote produced by the AI really comes from the CV.
 * Accepted when ≥ 80 % of its significant words appear, in order-insensitive
 * fashion, inside ONE segment (tolerates the AI trimming or re-casing a quote).
 * Returns the evidence, or null when the quote cannot be traced.
 */
export function verifyQuote(quote: string, segments: CvSegment[]): CvEvidence | null {
  const words = significantWords(stripHtml(quote));
  if (words.length === 0) return null;
  const needle = compact(quote);
  let best: { seg: CvSegment; ratio: number } | null = null;
  for (const seg of segments) {
    if (needle.length >= 8 && compact(seg.text).includes(needle)) {
      best = { seg, ratio: 1 };
      break;
    }
    const segWords = new Set(significantWords(seg.text).map(compact));
    const hits = words.filter((w) => segWords.has(compact(w))).length;
    const ratio = hits / words.length;
    if (!best || ratio > best.ratio) best = { seg, ratio };
  }
  if (!best || best.ratio < 0.8 || words.length < 2 && best.ratio < 1) return null;
  const firstWord = words[0];
  const idx = Math.max(0, best.seg.text.toLowerCase().indexOf(firstWord));
  return { section: best.seg.section, location: best.seg.location, excerpt: excerptAround(best.seg.text, idx, quote.length, 180) };
}
