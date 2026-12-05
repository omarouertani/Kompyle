import type { CVData, Experience } from "@/types/cv";
import { stripHtml } from "@/utils/strip-html";
import { isPresentToken, splitDateRange } from "@/lib/cv-analysis";

/**
 * EXPERIENCE EVIDENCE — the single, deterministic source of truth for "how much
 * professional experience does this CV document?". Used by the CV routes, both
 * letter routes, the ATS engines, the prompts and the output guards.
 *
 * Rules (month-based, never rounded up):
 *  - A period is counted in INCLUSIVE calendar months: Jan–Jun 2023 = 6 months,
 *    a one-month role ("Mar 2023 – Mar 2023") = 1 month.
 *  - Overlapping periods are merged before the total (concurrent jobs count once);
 *    gaps are never counted; the span "earliest start → latest end" is never used.
 *  - A position is ongoing ONLY with an explicit Present/Current marker; it then
 *    ends at the explicit `asOf` month.
 *  - Year-only dates, ambiguous month abbreviations, missing endpoints, unreadable
 *    or reversed ranges and future periods never become precise employment: they
 *    produce a lower bound (`months`) and an upper bound (`upperMonths`), or no
 *    usable evidence at all.
 */

// ─── Months ─────────────────────────────────────────────────────────────────

const MONTH_NAMES: Record<string, number> = {
  jan: 0, january: 0, janvier: 0, janv: 0,
  feb: 1, february: 1, fevrier: 1, fevr: 1, fev: 1,
  mar: 2, march: 2, mars: 2,
  apr: 3, april: 3, avril: 3, avr: 3,
  may: 4, mai: 4,
  jun: 5, june: 5, juin: 5,
  jul: 6, july: 6, juillet: 6, juil: 6,
  aug: 7, august: 7, aout: 7,
  sep: 8, sept: 8, september: 8, septembre: 8,
  oct: 9, october: 9, octobre: 9,
  nov: 10, november: 10, novembre: 10,
  dec: 11, december: 11, decembre: 11,
};
const FULL_NAMES = Object.keys(MONTH_NAMES);

const fold = (s: string) =>
  s.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().replace(/\./g, " ").replace(/\s+/g, " ").trim();

/** Month index (year*12 + month, month 0-based). */
export type MonthIndex = number;
export const monthIndex = (year: number, month: number): MonthIndex => year * 12 + month;
export const monthOf = (i: MonthIndex) => ({ year: Math.floor(i / 12), month: ((i % 12) + 12) % 12 });

/** The month "now" for ongoing positions (explicit, so results are reproducible). */
export function currentAsOf(date = new Date()): MonthIndex {
  return monthIndex(date.getFullYear(), date.getMonth());
}

/** ISO "YYYY-MM" of a month index. */
export const isoMonth = (i: MonthIndex) => {
  const { year, month } = monthOf(i);
  return `${year}-${String(month + 1).padStart(2, "0")}`;
};

type Point =
  | { kind: "month"; at: MonthIndex }
  | { kind: "year"; year: number; ambiguous: boolean }
  | { kind: "present" }
  | { kind: "unreadable" };

/** Resolves a month word: exact name, or an unambiguous prefix (≥ 3 letters). */
function monthWord(word: string): number | "ambiguous" | null {
  if (MONTH_NAMES[word] !== undefined) return MONTH_NAMES[word];
  if (word.length < 2) return null;
  const candidates = new Set(FULL_NAMES.filter((k) => k.startsWith(word)).map((k) => MONTH_NAMES[k]));
  if (candidates.size === 1 && word.length >= 3) return [...candidates][0];
  if (candidates.size > 1) return "ambiguous";
  return null;
}

function parsePoint(token: string): Point {
  const norm = fold(token);
  if (!norm) return { kind: "unreadable" };
  if (isPresentToken(token)) return { kind: "present" };
  const yearMatch = norm.match(/\b(19|20)\d{2}\b/);
  if (!yearMatch) return { kind: "unreadable" };
  const year = Number(yearMatch[0]);

  const numAfter = norm.match(/\b(\d{1,2})[\s/\-.]+(?:19|20)\d{2}\b/);
  const numBefore = norm.match(/\b(?:19|20)\d{2}[\s/\-.]+(\d{1,2})\b/);
  const num = numAfter?.[1] ?? numBefore?.[1];
  if (num) {
    const m = Number(num);
    if (m >= 1 && m <= 12) return { kind: "month", at: monthIndex(year, m - 1) };
    return { kind: "year", year, ambiguous: true };
  }
  let ambiguous = false;
  for (const word of norm.match(/[a-z]+/g) ?? []) {
    const m = monthWord(word);
    if (typeof m === "number") return { kind: "month", at: monthIndex(year, m) };
    if (m === "ambiguous") ambiguous = true;
  }
  return { kind: "year", year, ambiguous };
}

// ─── Positions ──────────────────────────────────────────────────────────────

export type PositionStatus =
  /** Month-precise start and end (or explicit Present). */
  | "exact"
  /** Usable but imprecise (year-only, ambiguous month, missing end, future end). */
  | "approximate"
  /** No usable period (no date, unreadable, reversed, entirely future). */
  | "unusable";

export type PositionIssue =
  | "no_date"
  | "unreadable"
  | "year_only"
  | "ambiguous_month"
  | "missing_end"
  | "reversed"
  | "future"
  | "future_end";

export interface PositionEvidence {
  /** Stable id (the experience id, or `experience-<index>`). */
  id: string;
  index: number;
  title: string;
  org: string;
  /** Original date text, untouched. */
  date: string;
  status: PositionStatus;
  issues: PositionIssue[];
  ongoing: boolean;
  /** Certain months (lower bound, inclusive). 0 when unusable. */
  months: number;
  /** Largest plausible months (upper bound). 0 when unusable. */
  upperMonths: number;
  /** Interval used for the lower bound (inclusive), null if none is certain. */
  certain: [MonthIndex, MonthIndex] | null;
  /** Interval used for the upper bound (inclusive), null if unusable. */
  plausible: [MonthIndex, MonthIndex] | null;
}

const span = (iv: [MonthIndex, MonthIndex] | null) => (iv && iv[1] >= iv[0] ? iv[1] - iv[0] + 1 : 0);

export const experienceId = (e: Pick<Experience, "id">, index: number) => e.id || `experience-${index}`;

export function positionEvidence(exp: Pick<Experience, "id" | "date" | "title" | "org">, index: number, asOf: MonthIndex): PositionEvidence {
  const base = {
    id: experienceId(exp, index),
    index,
    title: stripHtml(exp.title ?? "").trim(),
    org: stripHtml(exp.org ?? "").trim(),
    date: stripHtml(exp.date ?? "").trim(),
  };
  const unusable = (issue: PositionIssue): PositionEvidence => ({
    ...base, status: "unusable", issues: [issue], ongoing: false, months: 0, upperMonths: 0, certain: null, plausible: null,
  });
  if (!base.date) return unusable("no_date");

  const parts = splitDateRange(base.date);
  const start = parsePoint(parts[0] ?? "");
  const endToken = parts.length >= 2 ? parts[parts.length - 1] : null;
  const end: Point | null = endToken === null ? null : parsePoint(endToken);
  if (start.kind === "unreadable" || start.kind === "present") return unusable("unreadable");
  if (end && end.kind === "unreadable") return unusable("unreadable");

  const issues = new Set<PositionIssue>();
  // Start bounds: earliest / latest possible start month.
  let startEarly: MonthIndex, startLate: MonthIndex;
  if (start.kind === "month") startEarly = startLate = start.at;
  else {
    issues.add(start.ambiguous ? "ambiguous_month" : "year_only");
    startEarly = monthIndex(start.year, 0);
    startLate = monthIndex(start.year, 11);
  }

  const ongoing = end?.kind === "present";
  // End bounds: earliest / latest possible end month.
  let endEarly: MonthIndex, endLate: MonthIndex;
  if (!end) {
    // Single date, no explicit Present: the start month is certain, the end is not.
    issues.add("missing_end");
    endEarly = startLate;
    endLate = asOf;
  } else if (end.kind === "present") {
    endEarly = endLate = asOf;
  } else if (end.kind === "month") {
    endEarly = endLate = end.at;
  } else {
    issues.add(end.ambiguous ? "ambiguous_month" : "year_only");
    endEarly = monthIndex(end.year, 0);
    endLate = monthIndex(end.year, 11);
  }

  if (startEarly > asOf) return unusable("future");
  if (endLate < startEarly) return unusable("reversed");
  // An end after the as-of month is not employment yet: clamp it, and flag a future end.
  if (endEarly > asOf) issues.add("future_end");
  endLate = Math.min(endLate, asOf);
  endEarly = Math.min(endEarly, asOf);

  const plausible: [MonthIndex, MonthIndex] = [startEarly, endLate];
  const certainIv: [MonthIndex, MonthIndex] | null = endEarly >= startLate ? [startLate, endEarly] : null;
  const status: PositionStatus = issues.size === 0 ? "exact" : "approximate";
  return {
    ...base,
    status,
    issues: [...issues],
    ongoing,
    months: span(certainIv),
    upperMonths: span(plausible),
    certain: certainIv,
    plausible,
  };
}

/** Length of the union of inclusive intervals (overlaps merged, gaps excluded). */
export function mergedMonths(intervals: ([MonthIndex, MonthIndex] | null)[]): number {
  const ivs = intervals.filter((iv): iv is [MonthIndex, MonthIndex] => !!iv && iv[1] >= iv[0]).sort((a, b) => a[0] - b[0]);
  let total = 0;
  let cur: [MonthIndex, MonthIndex] | null = null;
  for (const iv of ivs) {
    if (!cur || iv[0] > cur[1] + 1) {
      if (cur) total += cur[1] - cur[0] + 1;
      cur = [iv[0], iv[1]];
    } else cur[1] = Math.max(cur[1], iv[1]);
  }
  if (cur) total += cur[1] - cur[0] + 1;
  return total;
}

// ─── Stated claims ──────────────────────────────────────────────────────────

const NUM = String.raw`(\d+(?:[.,]\d+)?)`;
const YEAR_UNIT = String.raw`(?:ans|années|annees|an|years?|yrs?)`;
const MONTH_UNIT = String.raw`(?:mois|months?|mos?)`;
const UNIT = String.raw`(${YEAR_UNIT}|${MONTH_UNIT})`;
const EXP_WORD = String.raw`(?:exp[ée]riences?|experience)`;

/** Any duration "5 years", "5+ ans", "9 months". Groups: number, plus, unit. */
export const DURATION_RE = new RegExp(String.raw`\b${NUM}(\s*\+?\s*)${UNIT}\b`, "giu");

/** "5 years of experience", "8+ ans d'expérience", "expérience de 5 ans". */
const EXP_DURATION_RE = new RegExp(
  String.raw`\b${NUM}(\s*\+?\s*)${UNIT}\s+(?:d['’]\s*|de\s+|of\s+)?(?:professional\s+|professionnelles?\s+)?${EXP_WORD}|\b${EXP_WORD}\s+(?:de|of)\s+(?:plus\s+de\s+|more\s+than\s+|over\s+)?${NUM}(\s*\+?\s*)${UNIT}\b`,
  "giu",
);

/** "3 years of React", "2 ans en Java", "4 years with Kubernetes" — a scoped duration. */
const SCOPED_DURATION_RE = new RegExp(
  String.raw`\b${NUM}(\s*\+?\s*)${UNIT}\s+(?:of|with|in|using|on|d['’]\s*|de|en|avec|sur|dans)\s+((?:[\p{L}\d][\p{L}\d.+#/-]*)(?:\s+(?!and\b|et\b|or\b|ou\b)[\p{L}\d][\p{L}\d.+#/-]*){0,2})`,
  "giu",
);

const toNumber = (s: string) => Number(s.replace(",", "."));
const isMonthUnit = (unit: string) => new RegExp(`^${MONTH_UNIT}$`, "iu").test(unit.trim());
const isFrenchUnit = (unit: string) => /^(ans|années|annees|an|mois)$/iu.test(unit.trim());
const claimMonths = (n: string, unit: string) => Math.round(toNumber(n) * (isMonthUnit(unit) ? 1 : 12));
const isExperienceWord = (s: string) => new RegExp(`^(?:professional\\s+|professionnelles?\\s+)?${EXP_WORD}`, "iu").test(s.trim());
/**
 * Whole-career wording ("9 months of professional software development",
 * "3 ans de développement"): a total-experience claim, not a skill-specific one.
 */
const GENERIC_CAREER_RE =
  /^(?:(?:professional|industry|hands-on|work|professionnel(?:le)?s?)\s+)*(?:(?:software|web|full[- ]?stack|it)\s+)?(?:development|engineering|programming|industry|work|career|développement|ingénierie|programmation|carrière|métier)(?![\p{L}\d])/iu;
const isGenericCareer = (s: string) => GENERIC_CAREER_RE.test(s.trim());

export type ClaimState =
  /** Dated evidence proves at least this much. */
  | "supported"
  /** Not contradicted, but the dates cannot prove it (imprecise dates). */
  | "plausible"
  /** More than the dates can possibly allow. */
  | "contradicted"
  /** No usable dates to check it against. */
  | "unverifiable";

export interface StatedClaim {
  /** Exact text in the CV ("5 years"). */
  text: string;
  months: number;
  /** Where it was written (summary, role, techLine). */
  field: string;
  state: ClaimState;
}

// ─── Evidence ───────────────────────────────────────────────────────────────

export interface ExperienceEvidence {
  asOf: string;
  positions: PositionEvidence[];
  /** Certain total months (merged, gaps excluded). Lower bound. */
  months: number;
  /** Largest plausible total months. Equal to `months` when every date is exact. */
  upperMonths: number;
  /** none = no usable dated position; exact = every dated position is exact; partial = some are imprecise/unusable. */
  status: "none" | "exact" | "partial";
  stated: StatedClaim[];
  /** Stated claims that disagree with the dates (shown to the user, never silently "fixed"). */
  discrepancies: StatedClaim[];
  /** The total the AI may write (null = do not mention a total duration). */
  preferred: { months: number; source: "stated" | "dates" } | null;
}

function claimState(months: number, ev: { months: number; upperMonths: number; status: ExperienceEvidence["status"] }): ClaimState {
  if (ev.status === "none") return "unverifiable";
  if (months <= ev.months) return "supported";
  if (months <= ev.upperMonths) return "plausible";
  return "contradicted";
}

/** Fields where a bare duration means total career experience. */
const headlineFields = (cv: Pick<CVData, "personalInfo">): [string, string][] => [
  ["summary", cv.personalInfo?.summary ?? ""],
  ["role", cv.personalInfo?.role ?? ""],
  ["techLine", cv.personalInfo?.techLine ?? ""],
];

export function experienceEvidence(cv: Pick<CVData, "experiences" | "personalInfo">, asOf: MonthIndex = currentAsOf()): ExperienceEvidence {
  const positions = (cv.experiences ?? []).map((e, i) => positionEvidence(e, i, asOf));
  const usable = positions.filter((p) => p.status !== "unusable");
  const months = mergedMonths(positions.map((p) => p.certain));
  const upperMonths = mergedMonths(positions.map((p) => p.plausible));
  const status: ExperienceEvidence["status"] =
    usable.length === 0 ? "none" : positions.every((p) => p.status === "exact") ? "exact" : "partial";
  const bounds = { months, upperMonths, status };

  const stated: StatedClaim[] = [];
  for (const [field, raw] of headlineFields(cv)) {
    const text = stripHtml(raw);
    for (const m of text.matchAll(new RegExp(DURATION_RE.source, "giu"))) {
      // In the summary only explicit "experience" phrasing counts; role/techLine are short headlines.
      if (field === "summary" && !matchesAt(text, m.index ?? 0, EXP_DURATION_RE)) continue;
      const cm = claimMonths(m[1], m[3]);
      stated.push({ text: m[0].trim(), months: cm, field, state: claimState(cm, bounds) });
    }
  }
  const discrepancies = stated.filter((c) => c.state === "contradicted" || (c.state === "plausible" && status !== "none"));

  const trusted = stated.filter((c) => c.state === "supported" || c.state === "plausible");
  const preferred = trusted.length > 0
    ? { months: Math.max(...trusted.map((c) => c.months)), source: "stated" as const }
    : months > 0 ? { months, source: "dates" as const } : null;

  return { asOf: isoMonth(asOf), positions, months, upperMonths, status, stated, discrepancies, preferred };
}

function matchesAt(text: string, index: number, re: RegExp): boolean {
  for (const m of text.matchAll(new RegExp(re.source, "giu"))) {
    const start = m.index ?? 0;
    if (index >= start && index < start + m[0].length) return true;
  }
  return false;
}

/** Certain months of the positions whose own text (title + bullets) mentions `term`. */
export function scopedMonths(cv: Pick<CVData, "experiences">, term: string, asOf: MonthIndex = currentAsOf()): { months: number; upperMonths: number; positions: PositionEvidence[] } {
  const words = fold(term).split(/\s*(?:,|\/|\band\b|\bet\b|\bor\b|\bou\b)\s*/).map((w) => w.trim()).filter((w) => w.length > 1);
  if (words.length === 0) return { months: 0, upperMonths: 0, positions: [] };
  const positions = (cv.experiences ?? []).flatMap((e, i) => {
    const own = fold(stripHtml([e.title, ...(e.bullets ?? [])].join(" ")));
    return words.some((w) => new RegExp(`(^|[^a-z0-9])${w.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}([^a-z0-9]|$)`).test(own))
      ? [positionEvidence(e, i, asOf)]
      : [];
  });
  return {
    months: mergedMonths(positions.map((p) => p.certain)),
    upperMonths: mergedMonths(positions.map((p) => p.plausible)),
    positions,
  };
}

// ─── Wording ────────────────────────────────────────────────────────────────

/** "2 years 3 months" / "9 months" (English, for prompts and logs). */
export function formatMonthsEn(months: number): string {
  if (months <= 0) return "0 months";
  const y = Math.floor(months / 12);
  const m = months % 12;
  const parts: string[] = [];
  if (y) parts.push(`${y} year${y > 1 ? "s" : ""}`);
  if (m) parts.push(`${m} month${m > 1 ? "s" : ""}`);
  return parts.join(" ");
}

/** Short duration to write in a document: never rounded up, months under a year. */
export function claimWording(months: number, lang: "fr" | "en"): string {
  if (months < 12) return lang === "fr" ? `${months} mois` : `${months} month${months > 1 ? "s" : ""}`;
  const y = Math.floor(months / 12);
  return lang === "fr" ? `${y} an${y > 1 ? "s" : ""}` : `${y} year${y > 1 ? "s" : ""}`;
}

/** Prompt block: the facts and the rule, in months. */
export function experiencePromptBlock(ev: ExperienceEvidence): string {
  const lines = ev.positions.map((p) => {
    const label = [p.title, p.org].filter(Boolean).join(" @ ") || `role ${p.index + 1}`;
    if (p.status === "unusable") return `  • ${label} — "${p.date || "(no date)"}" → no usable dates (${p.issues.join(", ")})`;
    const amount = p.status === "exact" ? `${p.months} months` : `between ${p.months} and ${p.upperMonths} months (${p.issues.join(", ")})`;
    return `  • ${label} — "${p.date}" → ${amount}${p.ongoing ? ` (ongoing, as of ${ev.asOf})` : ""}`;
  });
  const noPositions = ev.positions.length === 0;
  const total = noPositions
    ? "none listed — the CV has no professional position (e.g. a student seeking a first internship)"
    : ev.status === "none"
      ? "no usable dated employment (unknown — NOT zero)"
      : ev.status === "exact"
        ? `${ev.months} months (${formatMonthsEn(ev.months)}), overlaps merged, gaps excluded`
        : `at least ${ev.months} months (${formatMonthsEn(ev.months)}), at most ${ev.upperMonths} months — some dates are imprecise`;
  const stated = ev.stated.length
    ? ev.stated.map((c) => `  • "${c.text}" written in ${c.field} → ${c.state}`).join("\n")
    : "  • (none)";
  const rule = ev.preferred
    ? `When you mention TOTAL professional experience, write at most "${claimWording(ev.preferred.months, "en")}" / "${claimWording(ev.preferred.months, "fr")}" (${ev.preferred.source === "stated" ? "the candidate's own claim, consistent with the dates" : "computed from the dates"}). Never round up, never use months as years, never use the span from the first to the last job.`
    : "Do NOT mention a total number of years or months of experience: the CV does not document it.";
  return `## EXPERIENCE EVIDENCE (computed from the CV dates as of ${ev.asOf} — do not recompute)
- Total professional experience: ${total}.
- Per position:
${lines.join("\n") || "  • (no positions)"}
- Durations written by the candidate:
${stated}
- RULE: ${rule}
- Overall career duration is NOT experience with a specific skill, tool or domain. Never write "N years of <skill>" unless that exact claim is already in the CV. A skill listed in the CV does not prove it was used for a whole job.
- Job-posting requirements are not candidate facts: if the posting asks for more experience, do not claim it.${noPositions ? `
- NO POSITIONS: never invent or imply a job, employer, completed internship, work dates or professional experience. Build the case on what the CV does contain: education, coursework, academic or personal projects, certifications, volunteering and skills. An objective such as "seeking an internship" is a goal, not a completed internship.` : ""}`;
}

// ─── Output guard ───────────────────────────────────────────────────────────

export interface ExperienceGuardContext {
  evidence: ExperienceEvidence;
  cv: Pick<CVData, "experiences" | "personalInfo" | "projects" | "customSections">;
  asOf: MonthIndex;
  /** Normalized texts already in the source (a claim copied verbatim is the user's own). */
  sourceText: string;
}

export function experienceGuardContext(cv: CVData, asOf: MonthIndex = currentAsOf()): ExperienceGuardContext {
  const texts = [
    cv.personalInfo?.summary, cv.personalInfo?.role, cv.personalInfo?.techLine,
    ...(cv.experiences ?? []).flatMap((e) => e.bullets ?? []),
    ...(cv.projects ?? []).map((p) => p.description),
    ...(cv.customSections ?? []).map((c) => c.content),
  ];
  return { evidence: experienceEvidence(cv, asOf), cv, asOf, sourceText: fold(stripHtml(texts.filter(Boolean).join(" \n "))) };
}

const claimInSource = (ctx: ExperienceGuardContext, claim: string) => ctx.sourceText.includes(fold(claim));

/** Is a total-experience claim of `months` allowed? */
function totalAllowed(ctx: ExperienceGuardContext, months: number): boolean {
  const ev = ctx.evidence;
  if (ev.status !== "none" && months <= ev.months) return true;
  return ev.stated.some((c) => c.months === months && (c.state === "supported" || c.state === "plausible"));
}

export type ClaimFix = { kind: "total" | "scoped"; claim: string; replacement: string | null };

/**
 * Checks the durations of one generated text.
 * Returns the corrected text, or null when the text carries an unsupported claim
 * that cannot be corrected in place (the caller reverts or drops it).
 */
export function guardExperienceText(text: string, ctx: ExperienceGuardContext, headline: boolean, fixes: ClaimFix[]): string | null {
  if (!text) return text;
  let failed = false;
  // Scoped durations first ("3 years of React") — they are not total experience.
  let out = text.replace(new RegExp(SCOPED_DURATION_RE.source, "giu"), (match, n: string, _plus: string, unit: string, subject: string) => {
    if (isExperienceWord(subject)) return match;
    if (claimInSource(ctx, match)) return match;
    const months = claimMonths(n, unit);
    if (isGenericCareer(subject)) {
      // A total-experience claim: in a headline the total pass below checks
      // it (and can reword it); elsewhere it is checked here.
      if (headline || totalAllowed(ctx, months)) return match;
      fixes.push({ kind: "total", claim: match.trim(), replacement: null });
      failed = true;
      return match;
    }
    const scoped = scopedMonths(ctx.cv, subject, ctx.asOf);
    if (scoped.months >= months) return match;
    fixes.push({ kind: "scoped", claim: match.trim(), replacement: null });
    failed = true;
    return match;
  });
  if (failed) return null;

  // Starts of scoped durations kept above: not a total-experience claim.
  const scopedStarts = new Set(
    [...out.matchAll(new RegExp(SCOPED_DURATION_RE.source, "giu"))].filter((m) => !isExperienceWord(m[4]) && !isGenericCareer(m[4])).map((m) => m.index),
  );
  const re = new RegExp((headline ? DURATION_RE : EXP_DURATION_RE).source, "giu");
  out = out.replace(re, (match: string, ...groups: (string | number | undefined)[]) => {
    const offset = groups.find((g) => typeof g === "number") as number;
    if (scopedStarts.has(offset)) return match;
    const n = (groups[0] ?? groups[3]) as string | undefined;
    const unit = (groups[2] ?? groups[5]) as string | undefined;
    if (!n || !unit) return match;
    const months = claimMonths(n, unit);
    if (totalAllowed(ctx, months)) return match;
    const preferred = ctx.evidence.preferred;
    if (!preferred) {
      fixes.push({ kind: "total", claim: match.trim(), replacement: null });
      failed = true;
      return match;
    }
    const lang = isFrenchUnit(unit) ? "fr" : "en";
    const wording = claimWording(preferred.months, lang);
    // Replace "<number><plus><unit>" by the supported wording (drop the "+": the bound is exact or lower).
    const durationPart = new RegExp(String.raw`${n.replace(/[.]/g, "\\.")}\s*\+?\s*${unit}`, "iu");
    const replaced = match.replace(durationPart, wording);
    fixes.push({ kind: "total", claim: match.trim(), replacement: replaced.trim() });
    return replaced;
  });
  return failed ? null : out;
}

/** Applies the guard to a generated CV, field by field (reverting to the source when needed). */
export function enforceExperienceEvidence(adapted: CVData, source: CVData, ctx: ExperienceGuardContext): ClaimFix[] {
  const fixes: ClaimFix[] = [];
  // Untouched text is the user's own: never rewritten, even if it disagrees with the dates.
  // Generated text that fails loses only the failing sentence; reverting the whole
  // field would bring back a source claim the dates contradict.
  const field = (next: string, prev: string, headline: boolean) => {
    if (next === prev) return next;
    const whole = guardExperienceText(next, ctx, headline, fixes);
    if (whole !== null) return whole;
    const sentences = next.match(/[^.!?]+[.!?]*\s*/g) ?? [next];
    const kept = sentences.map((s) => guardExperienceText(s, ctx, headline, []) ?? "").join("").trim();
    return kept || prev;
  };
  const pi = adapted.personalInfo;
  // Summary: explicit "N years of experience" phrasing; role/techLine: any duration.
  pi.summary = field(pi.summary, source.personalInfo.summary, false);
  pi.role = field(pi.role, source.personalInfo.role, true);
  pi.techLine = field(pi.techLine, source.personalInfo.techLine, true);
  const srcExp = new Map((source.experiences ?? []).map((e, i) => [experienceId(e, i), e]));
  adapted.experiences = (adapted.experiences ?? []).map((e, i) => {
    const prev = srcExp.get(experienceId(e, i));
    return { ...e, bullets: (e.bullets ?? []).map((b, j) => field(b, prev?.bullets?.[j] ?? "", false)) };
  });
  adapted.projects = (adapted.projects ?? []).map((p, i) => ({ ...p, description: field(p.description, source.projects?.[i]?.description ?? "", false) }));
  if (adapted.customSections) {
    adapted.customSections = adapted.customSections.map((c) => ({
      ...c,
      content: field(c.content, source.customSections?.find((s) => s.id === c.id)?.content ?? "", false),
    }));
  }
  return fixes;
}

/** Letters: unsupported durations are corrected in place, else the sentence is removed. */
export function enforceExperienceEvidenceInLetter(letter: { subject: string; paragraphs: string[] }, ctx: ExperienceGuardContext): ClaimFix[] {
  const fixes: ClaimFix[] = [];
  const sentenceGuard = (p: string) => {
    const sentences = p.match(/[^.!?]+[.!?]*\s*/g) ?? [p];
    return sentences.map((s) => guardExperienceText(s, ctx, false, fixes) ?? "").join("").trim();
  };
  letter.paragraphs = (letter.paragraphs ?? []).map(sentenceGuard).filter((p) => p.length > 0);
  letter.subject = guardExperienceText(letter.subject, ctx, false, fixes) ?? letter.subject.replace(new RegExp(DURATION_RE.source, "giu"), "").replace(/\s{2,}/g, " ").trim();
  return fixes;
}

/** Numbers a generated text may carry for experience (passed to the figure guard). */
export function experienceAllowedNumbers(ev: ExperienceEvidence): number[] {
  const out = new Set<number>();
  if (ev.preferred) {
    out.add(ev.preferred.months);
    out.add(Math.floor(ev.preferred.months / 12));
  }
  for (const c of ev.stated) if (c.state === "supported" || c.state === "plausible") {
    out.add(c.months);
    out.add(c.months / 12);
  }
  if (ev.status !== "none") {
    for (let y = 1; y <= Math.floor(ev.months / 12); y++) out.add(y);
    if (ev.months < 12) for (let m = 1; m <= ev.months; m++) out.add(m);
  }
  return [...out].filter((n) => Number.isFinite(n) && n > 0);
}

/** Compact, UI-safe summary sent back with AI responses. */
export interface ExperienceSummaryDTO {
  asOf: string;
  months: number;
  upperMonths: number;
  status: ExperienceEvidence["status"];
  discrepancies: { text: string; months: number; field: string; state: ClaimState }[];
  uncertainPositions: { id: string; title: string; date: string; issues: PositionIssue[] }[];
}

export function experienceSummaryDTO(ev: ExperienceEvidence): ExperienceSummaryDTO {
  return {
    asOf: ev.asOf,
    months: ev.months,
    upperMonths: ev.upperMonths,
    status: ev.status,
    discrepancies: ev.discrepancies.map(({ text, months, field, state }) => ({ text, months, field, state })),
    uncertainPositions: ev.positions
      .filter((p) => p.status !== "exact")
      .map((p) => ({ id: p.id, title: p.title, date: p.date, issues: p.issues })),
  };
}
