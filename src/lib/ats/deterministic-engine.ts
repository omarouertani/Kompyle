import { analyzeResume } from "@pranavraut033/ats-checker";
import { z } from "zod";
import type { CVData } from "@/types/cv";
import { stripHtml } from "@/utils/strip-html";
import { currentAsOf, experienceEvidence, mergedMonths, positionEvidence, scopedMonths } from "@/lib/experience-evidence";
import { coverageOf, HYBRID_SCORING } from "./config";
import { credentialsIn, satisfies } from "./credentials";
import { AMBIGUOUS_FORMS, registryEntry, type TermCandidate } from "./lexicon/registry";
import { meaningfulWords, readPosting, type FoundTerm, type Leftover } from "./requirement-lines";
import {
  classifyJdLines,
  degreeLevel,
  extractCertificationRequirements,
  extractEducationRequirement,
  extractLanguageRequirements,
  extractYearsRequirements,
  languageLevel,
  LANGUAGE_NAMES,
  locateInPosting,
  matchesDegreeField,
  meetsLanguageLevel,
  surfaceForm,
  postingText,
  type JdLine,
} from "./jd-requirements";
import { hasNearWord } from "./synonyms";
import { askedTrade, tradesOfTitle } from "./trades";
import { buildCvSegments, compact, containsToken, evidenceFrom, excerptAround, matchTerm, normalizeText, proofOf, segmentTokens, type CvSegment, type TermMatch } from "./matching";
import type {
  CvEvidence,
  DeterministicAnalysis,
  DeterministicRequirement,
  ExperienceComparison,
  ExperienceInfo,
  ReadabilityCheck,
  ReadabilityReport,
  RequirementCategory,
  RequirementImportance,
} from "./types";

/**
 * Engine A — deterministic ATS analysis. No AI, no network, same input → same output.
 *
 * Built on @pranavraut033/ats-checker (keyword registry, aliases, parseability),
 * with a Kompyle layer that fixes what the package cannot do reliably:
 *  - French postings (importance markers, years, degrees, languages);
 *  - requirements it invents (e.g. "javascript" from the "js" of "Node.js") —
 *    every requirement must literally appear in the posting;
 *  - evidence: each match points at the exact CV field and quotes it;
 *  - years of experience come from Kompyle's own policy (same number the AI
 *    is forced to use), not from the package's date parser.
 */

// ─── Package output validation ────────────────────────────────────────────

/** Only the fields we read. If a future version of the package changes them, we fail loudly instead of trusting garbage. */
const packageResultSchema = z.object({
  score: z.number().finite(),
  breakdown: z.object({ parseability: z.number().finite() }).passthrough(),
  matchedSkills: z.array(z.string()),
  missingSkills: z.array(z.string()),
  matchedKeywords: z.array(z.string()),
  missingKeywords: z.array(z.string()),
});
type PackageResult = z.infer<typeof packageResultSchema>;

const clamp = (n: number) => Math.max(0, Math.min(100, Math.round(n)));

/** Plain text for the package, with canonical English headings so its section detector works on French CVs too. */
export function cvToAtsText(cv: CVData): string {
  const s = (v: string | undefined | null) => stripHtml(v ?? "").trim();
  const pi = cv.personalInfo;
  const out: string[] = [
    [s(pi.name), s(pi.role)].filter(Boolean).join("\n"),
    [s(pi.email), s(pi.phone), s(pi.location), s(pi.linkedin)].filter(Boolean).join(" | "),
  ];
  const section = (title: string, body: string) => {
    if (body.trim()) out.push(`${title}\n${body.trim()}`);
  };
  section("SUMMARY", [s(pi.summary), s(pi.techLine)].filter(Boolean).join("\n"));
  section(
    "EXPERIENCE",
    (cv.experiences ?? [])
      .map((e) => [`${s(e.title)}${e.org ? ` — ${s(e.org)}` : ""}`, s(e.date), ...(e.bullets ?? []).map((b) => `- ${s(b)}`)].filter(Boolean).join("\n"))
      .join("\n\n"),
  );
  section("SKILLS", (cv.skills ?? []).map((g) => `${s(g.category)}: ${s(g.items)}`).join("\n"));
  section("PROJECTS", (cv.projects ?? []).map((p) => [s(p.title), s(p.description), s(p.stack)].filter(Boolean).join("\n")).join("\n\n"));
  section("EDUCATION", (cv.education ?? []).map((e) => [`${s(e.degree)}${e.institution ? ` — ${s(e.institution)}` : ""}`, s(e.date)].filter(Boolean).join("\n")).join("\n\n"));
  section("CERTIFICATIONS", s(pi.certifications));
  section("LANGUAGES", (cv.spokenLanguages ?? []).map(s).join("\n"));
  for (const c of cv.customSections ?? []) section(s(c.title).toUpperCase() || "OTHER", s(c.content));
  return out.filter(Boolean).join("\n\n");
}

function runPackage(cv: CVData, jobDescription: string): { result: PackageResult | null; warning?: string } {
  try {
    const raw = analyzeResume({
      resumeText: cvToAtsText(cv),
      jobDescription: postingText(jobDescription),
      config: { referenceDate: new Date().toISOString().slice(0, 10) },
    });
    const parsed = packageResultSchema.safeParse(raw);
    if (!parsed.success) return { result: null, warning: "package_output_invalid" };
    return { result: parsed.data };
  } catch {
    return { result: null, warning: "package_failed" };
  }
}

// ─── Term discovery ───────────────────────────────────────────────────────

export { registryEntry };

/** Job-title noise the package returns as keywords. */
const GENERIC_TERMS = new Set([
  "check", "good",
  "engineer", "engineering", "developer", "development", "senior", "junior", "lead", "manager", "team", "experience", "years",
  "ingénieur", "développeur", "developpeur", "chef", "équipe", "expérience", "ans", "poste", "profil", "job", "role", "work",
]);

/** Drops each complete parenthetical qualifier without scanning the same text again. */
function stripListQualifiers(text: string): string {
  return text.split(/([\r\n\u2028\u2029])/u).map((line) => {
    let result = "";
    let start = 0;
    for (let open = line.indexOf("("); open !== -1; open = line.indexOf("(", start)) {
      const close = line.indexOf(")", open + 1);
      if (close === -1) break;
      result += line.slice(start, open);
      start = close + 1;
    }
    return result + line.slice(start);
  }).join("");
}

/** Splits "React, Node.js · Docker / AWS" into tokens. */
function tokenizeList(raw: string | undefined | null): string[] {
  return stripHtml(raw ?? "")
    .split(/[,;·•|/\n]+|(?<=\s)[-–](?=\s)/)
    .map((t) => stripListQualifiers(t).trim())
    .filter((t) => t.length >= 2 && t.length <= 40);
}

function cvSkillTokens(cv: CVData): string[] {
  return [
    ...(cv.skills ?? []).flatMap((g) => tokenizeList(g.items)),
    ...(cv.projects ?? []).flatMap((p) => tokenizeList(p.stack)),
    ...tokenizeList(cv.personalInfo?.techLine),
  ];
}

/**
 * Terms outside the lexicon: skills the package extracted (its plain keywords are
 * ordinary words and are ignored) and skills the CV declares, which covers tools
 * no list knows ("Dapr"). They count only where the posting names them.
 */
function extraTerms(cv: CVData, pkg: PackageResult | null): TermCandidate[] {
  const found = new Map<string, TermCandidate>();
  for (const term of [...(pkg ? [...pkg.matchedSkills, ...pkg.missingSkills] : []), ...cvSkillTokens(cv)]) {
    const clean = term.trim();
    const key = normalizeText(clean);
    if (clean.length < 2 || GENERIC_TERMS.has(key) || AMBIGUOUS_FORMS.has(key)) continue;
    // Web addresses and words glued by punctuation ("Right...even", "customer/industry").
    if (/\.{2}|…|\.(?:com|org|net|io|ai|fr|de)(?:\/|$)|^\p{Ll}{3,}\/\p{Ll}{3,}$/u.test(clean)) continue;
    // "Bac+5" and "Permis B" are read as a degree and a licence; an ordinary word is not a skill.
    if (degreeLevel(clean) || credentialsIn(clean).length || /^\d+$/.test(clean) || meaningfulWords(clean).length === 0 || registryEntry(clean)) continue;
    const id = compact(clean);
    if (id && !found.has(id)) found.set(id, { id, forms: [clean], category: "skill" });
  }
  return [...found.values()];
}

// ─── Requirement weights ──────────────────────────────────────────────────

export function requirementWeight(importance: RequirementImportance, category: RequirementCategory, mentions = 1): number {
  const base = HYBRID_SCORING.importanceWeight[importance] * HYBRID_SCORING.categoryWeight[category];
  const bonus = Math.min(HYBRID_SCORING.repetitionBonus.max, Math.max(0, mentions - 1) * HYBRID_SCORING.repetitionBonus.perExtraMention);
  return Math.round(base * (1 + bonus) * 100) / 100;
}

// ─── Specific requirements ────────────────────────────────────────────────

/**
 * Experience-duration requirements, each assessed separately and in MONTHS
 * against the dated CV evidence (src/lib/experience-evidence.ts). Overall
 * career length never stands in for skill- or domain-specific experience.
 */
/**
 * Months spent in the trade a posting asks for. A role counts when its text names
 * the subject, or when its title belongs to the trade ("Développeuse full-stack"
 * for "développement web"). `elsewhere`: every role is in another known trade.
 */
function monthsInTrade(cv: CVData, subject: string, asOf: number) {
  const named = scopedMonths(cv, subject, asOf);
  const trade = askedTrade(subject);
  if (!trade) return { ...named, possible: named.months, elsewhere: false };
  const roles = (cv.experiences ?? []).map((e, i) => ({ position: positionEvidence(e, i, asOf), trades: tradesOfTitle(stripHtml(e.title ?? "")) }));
  const inTrade = roles.filter((r) => r.trades.has(trade.id)).map((r) => r.position);
  const namedIndexes = new Set(named.positions.map((p) => p.index));
  const all = [...named.positions, ...inTrade.filter((p) => !namedIndexes.has(p.index))].sort((a, b) => a.index - b.index);
  const months = (positions: typeof all) => mergedMonths(positions.map((p) => p.certain));
  return {
    // "Vente B2B": the title proves the sales part only, so these months are possible, not certain.
    months: months(trade.qualifier ? named.positions : all),
    possible: months(all),
    upperMonths: mergedMonths(all.map((p) => p.plausible)),
    positions: all,
    elsewhere: roles.length > 0 && !all.length && roles.every((r) => r.trades.size > 0),
  };
}

function experienceRequirements(cv: CVData, lines: JdLine[], asOf = currentAsOf()): { reqs: DeterministicRequirement[]; info: ExperienceInfo } {
  const ev = experienceEvidence(cv, asOf);
  const wanted = extractYearsRequirements(lines);
  const overall = wanted.find((w) => !w.subject) ?? null;
  const info: ExperienceInfo = {
    requiredYears: overall?.years ?? null,
    candidateYears: Math.floor(ev.months / 12),
    source: ev.preferred?.source === "stated" ? "stated" : "computed",
    requiredMonths: overall ? overall.years * 12 : null,
    months: ev.months,
    upperMonths: ev.upperMonths,
    evidence: ev.status,
    asOf: ev.asOf,
  };

  const reqs = wanted.map((w): DeterministicRequirement => {
    const required = w.years * 12;
    const scoped = w.subject ? monthsInTrade(cv, w.subject, asOf) : null;
    const positions = scoped ? scoped.positions : ev.positions.filter((p) => p.status !== "unusable");
    const documented = scoped ? scoped.months : ev.months;
    // The candidate's own (non-contradicted) total claim may cover an overall requirement, but never proves it.
    const claimed = !w.subject ? Math.max(0, ...ev.stated.filter((c) => c.state !== "contradicted").map((c) => c.months)) : 0;
    // A role whose text does not name the skill does not prove it was NOT used:
    // the career's plausible length bounds a skill requirement (insufficient evidence, not a mismatch).
    const upper = Math.max(ev.upperMonths, claimed);
    const state: ExperienceComparison =
      positions.length === 0 && claimed === 0 ? "no_evidence"
        : documented >= required ? "met"
          : scoped && scoped.possible >= required ? "uncertain"
          : upper >= required ? "uncertain"
            : "short";
    const status: DeterministicRequirement["status"] =
      state === "met" ? "matched"
        : state === "uncertain" ? "partial"
          : state === "short" && documented >= required * HYBRID_SCORING.experiencePartialRatio ? "partial"
            // No role names the subject, yet the career is long enough: only the candidate knows.
            : state === "no_evidence" && w.subject && upper >= required && !scoped?.elsewhere ? "to_check"
              : "missing";
    const cvEvidence: CvEvidence[] = positions.slice(0, 3).map((p) => ({
      section: "experience",
      location: `experiences (${p.title || "role"})`,
      excerpt: [p.title, p.org, p.date].filter(Boolean).join(" — "),
    }));
    return {
      id: w.subject ? `experience-years-${compact(w.subject)}` : "experience-years",
      name: w.subject ? `${w.years}+ · ${w.subject}` : `${w.years}+`,
      category: "experience",
      importance: w.importance,
      weight: requirementWeight(w.importance, "experience"),
      status,
      matchType: "computed",
      cvEvidence,
      jdEvidence: w.evidence,
      source: "jd",
      years: { required: w.years, candidate: Math.floor(documented / 12) },
      months: { required, documented, upper, state, subject: w.subject },
    };
  });
  return { reqs, info };
}

function educationRequirement(cv: CVData, segments: CvSegment[], lines: JdLine[]): DeterministicRequirement | null {
  const wanted = extractEducationRequirement(lines);
  if (!wanted) return null;
  const eduSegments = segments.filter((s) => s.section === "education");
  const candidates = cv.education.map((e) => {
    const degree = stripHtml(e.degree).trim();
    const text = [e.degree, e.institution].filter(Boolean).join(" — ");
    const segment = eduSegments.find((s) => s.text === stripHtml(text).trim());
    const level = degreeLevel(degree)?.level ?? 0;
    const fieldMatches = !wanted.field || [wanted.field, ...(wanted.alternateFields ?? [])].some((field) => matchesDegreeField(degree, field));
    const credit = Number(level >= wanted.level) + Number(fieldMatches);
    return { segment, credit, level };
  }).filter(({ segment }) => segment).sort((a, b) => b.credit - a.credit || b.level - a.level);
  const best = candidates[0];
  const status = !best ? "missing" : best.credit === 2 ? "matched" : "partial";
  return {
    id: "education-degree",
    name: wanted.field ? `${wanted.label} · ${[wanted.field, ...(wanted.alternateFields ?? [])].join(" / ")}` : wanted.label,
    category: "education",
    importance: wanted.importance,
    weight: requirementWeight(wanted.importance, "education"),
    status,
    matchType: status === "matched" ? "computed" : status === "partial" ? "partial" : "none",
    cvEvidence: best?.segment ? [{ section: "education", location: best.segment.location, excerpt: excerptAround(best.segment.text, 0, 0) }] : [],
    jdEvidence: wanted.evidence,
    source: "jd",
  };
}

function languageRequirements(cv: CVData, segments: CvSegment[], lines: JdLine[]): DeterministicRequirement[] {
  const langSegments = segments.filter((s) => s.section === "languages");
  return extractLanguageRequirements(lines).map((l) => {
    const names = LANGUAGE_NAMES[l.language] ?? [l.surface];
    const entries = cv.spokenLanguages.map((x) => stripHtml(x)).filter((x) => names.some((n) => containsToken(x, n)));
    const match = entries.find((x) => !l.level || meetsLanguageLevel(languageLevel(x), l.level));
    const excerpt = match ?? entries[0];
    const status = match ? "matched" : excerpt ? "partial" : "missing";
    return {
      id: `language-${l.language}`,
      name: l.surface.charAt(0).toUpperCase() + l.surface.slice(1) + (l.explicitLevel ? ` (${l.level})` : ""),
      category: "language" as const,
      importance: l.importance,
      weight: requirementWeight(l.importance, "language"),
      status,
      matchType: status === "matched" ? "exact" : status === "partial" ? "partial" : "none",
      cvEvidence: excerpt ? [{ section: "languages", location: langSegments[0]?.location ?? "spokenLanguages", excerpt }] : [],
      jdEvidence: l.evidence,
      source: "jd" as const,
    };
  });
}

function certificationRequirements(segments: CvSegment[], lines: JdLine[]): DeterministicRequirement[] {
  return extractCertificationRequirements(lines).map((c) => {
    const certified = segments.find(
      (s) => containsToken(s.text, c.key) && (s.section === "certifications" || /certif/iu.test(s.text)),
    );
    const mentioned = certified ? null : segments.find((s) => containsToken(s.text, c.key));
    const seg = certified ?? mentioned;
    const status = certified ? "matched" : mentioned ? "partial" : "missing";
    return {
      id: `cert-${compact(c.key)}`,
      name: c.name,
      category: "certification" as const,
      importance: c.importance,
      weight: requirementWeight(c.importance, "certification"),
      status,
      matchType: certified ? ("exact" as const) : mentioned ? ("partial" as const) : ("none" as const),
      cvEvidence: seg ? [{ section: seg.section, location: seg.location, excerpt: excerptAround(seg.text, seg.text.search(new RegExp(c.key, "i")), c.key.length) }] : [],
      jdEvidence: c.evidence,
      source: "jd" as const,
    };
  });
}

// ─── Readability ──────────────────────────────────────────────────────────

export function readabilityReport(cv: CVData, packageParseability: number | null): ReadabilityReport {
  const bullets = (cv.experiences ?? []).flatMap((e) => e.bullets ?? []).map((b) => stripHtml(b).trim()).filter(Boolean);
  const quantified = bullets.filter((b) => /\d/.test(b)).length;
  const experiences = cv.experiences ?? [];
  const checks: ReadabilityCheck[] = [
    { id: "has_summary", passed: stripHtml(cv.personalInfo?.summary ?? "").trim().length >= 40 },
    { id: "has_experience", passed: experiences.length > 0 },
    { id: "has_skills", passed: (cv.skills ?? []).some((g) => stripHtml(g.items ?? "").trim()) },
    { id: "has_education", passed: (cv.education ?? []).length > 0 },
    { id: "contact_email", passed: /^[^\s@]+@[^\s@.]+(?:\.[^\s@.]+)+$/.test((cv.personalInfo?.email ?? "").trim()) },
    { id: "dated_experiences", passed: experiences.length > 0 && experiences.every((e, i) => positionEvidence(e, i, currentAsOf()).status !== "unusable") },
    { id: "quantified_bullets", passed: bullets.length > 0 && quantified / bullets.length >= 0.3 },
    { id: "bullet_length", passed: bullets.every((b) => b.length <= 350) },
  ];
  const checksScore = (checks.filter((c) => c.passed).length / checks.length) * 100;
  const w = HYBRID_SCORING.readabilityPackageWeight;
  const parseability = packageParseability === null ? checksScore : clamp(packageParseability);
  return { score: clamp(packageParseability === null ? checksScore : parseability * w + checksScore * (1 - w)), parseability, checks };
}

// ─── Engine ───────────────────────────────────────────────────────────────

export class DeterministicInputError extends Error {}

const missing: TermMatch = { status: "missing", matchType: "none", evidence: [] };

function matchCandidate(name: string, c: TermCandidate, segments: CvSegment[]): TermMatch {
  if (/^(?:licence-|caces)/.test(c.id)) {
    for (const seg of segments) {
      const held = credentialsIn(seg.searchable).find((x) => satisfies(x.id, c.id));
      if (held) return { status: "matched", matchType: "exact", evidence: [evidenceFrom(seg, held.start, held.end - held.start)] };
    }
    return missing;
  }
  return matchTerm(name, c.forms, segments, { phrases: c.phrases, related: c.related, exactOnly: c.category === "education" || c.category === "certification" });
}

const withProof = (m: TermMatch) => (m.status === "matched" ? { proof: proofOf(m.evidence) } : {});

function termRequirement({ candidate, name, importance, mentions, evidence }: FoundTerm, segments: CvSegment[], source: "jd" | "ai" = "jd"): DeterministicRequirement {
  const match = matchCandidate(name, candidate, segments);
  // A quality nobody wrote down is not a gap: only the candidate can tell.
  const unsaid = candidate.soft && match.status !== "matched" && source === "jd";
  return {
    id: candidate.id,
    name,
    category: candidate.category,
    importance,
    weight: requirementWeight(importance, candidate.category, mentions),
    status: unsaid ? "to_check" : match.status,
    matchType: unsaid ? "none" : match.matchType,
    ...withProof(match),
    ...(candidate.soft ? { soft: true } : {}),
    cvEvidence: unsaid ? [] : match.evidence,
    jdEvidence: evidence,
    source,
  };
}

/** Wording no lexicon knows: matched when the CV has the same words, otherwise left for the user to check. */
function leftoverRequirement({ name, soft, importance, evidence }: Leftover, segments: CvSegment[]): DeterministicRequirement {
  const words = [...new Set(meaningfulWords(name))];
  let match: TermMatch = words.length ? matchTerm(name, [], segments, { phrases: [words.join(" ")], exactOnly: true }) : missing;
  if (match.status !== "matched" && words.length > 1) {
    const seg = segments.find((s) => { const keys = new Set(segmentTokens(s).map((t) => t.key)); return words.every((w) => keys.has(w)); });
    const at = seg && segmentTokens(seg).find((t) => t.key === words[0]);
    // "Gestion des plannings" ~ "Organisation des horaires", in one passage and never in a bare list of skills.
    const near = seg ? undefined : segments.find((s) => { if (s.section === "skills") return false; const keys = new Set(segmentTokens(s).map((t) => t.key)); return words.every((w) => hasNearWord(w, keys)); });
    if (near) match = { status: "partial", matchType: "partial", evidence: [evidenceFrom(near, 0, 0)] };
    else if (seg && at) match = { status: "partial", matchType: "partial", evidence: [evidenceFrom(seg, at.start, at.end - at.start)] };
  }
  const unknown = match.status === "missing";
  return {
    id: `line-${compact(name) || normalizeText(name)}`,
    name,
    category: "keyword",
    importance,
    weight: requirementWeight(importance, "keyword"),
    status: unknown ? "to_check" : match.status,
    matchType: match.matchType,
    ...(soft ? { soft } : {}),
    ...withProof(match),
    cvEvidence: match.evidence,
    jdEvidence: evidence,
    source: "jd",
  };
}

const BEST = { matched: 3, partial: 2, to_check: 1, missing: 0 } as const;

/** Evaluates one extra term (e.g. proposed by the AI) with the same rules as the engine. */
export function evaluateTerm(
  term: string,
  cv: CVData,
  jobDescription: string,
  source: "jd" | "ai",
  segments = buildCvSegments(cv),
  lines = classifyJdLines(jobDescription),
): DeterministicRequirement | null {
  const entry = registryEntry(term);
  const forms = entry ? [...new Set([term, ...entry.forms])] : [term];
  const where = locateInPosting(forms, lines);
  if (!where) return null; // not in the posting → not a requirement
  const candidate = entry ? { ...entry, forms } : { id: compact(term), forms, category: /\s/.test(term.trim()) ? "keyword" as const : "skill" as const };
  return termRequirement({ candidate, name: surfaceForm(forms, jobDescription) ?? term, ...where }, segments, source);
}

/** Every requirement of the posting that is a term, a choice between terms, or an unknown line. */
function postingRequirements(cv: CVData, lines: JdLine[], pkg: PackageResult | null, segments: CvSegment[]): { reqs: DeterministicRequirement[]; diplomaGroups: Set<number> } {
  const posting = readPosting(lines, extraTerms(cv, pkg));
  const reqs = posting.terms.map((t) => termRequirement(t, segments));
  for (const g of posting.groups) {
    const members = g.members.map((m) => termRequirement({ ...m, importance: g.importance }, segments));
    const unknown = g.unknown.map((name) => leftoverRequirement({ name, soft: false, importance: g.importance, evidence: g.evidence }, segments));
    const options = [...members, ...unknown];
    const best = options.reduce((a, b) => (BEST[b.status] > BEST[a.status] || (b.status === a.status && b.proof === "proven" && a.proof !== "proven") ? b : a));
    const alternatives = options.map((o) => o.name);
    reqs.push({ ...best, id: options.map((o) => o.id).sort().join("|"), name: alternatives.join(" / "), alternatives, category: members[0].category, importance: g.importance, weight: requirementWeight(g.importance, members[0].category), jdEvidence: g.evidence });
  }
  reqs.push(...posting.leftovers.map((l) => leftoverRequirement(l, segments)));
  return { reqs, diplomaGroups: posting.diplomaGroups };
}

export function runDeterministicAnalysis(cv: CVData, jobDescription: string): DeterministicAnalysis {
  if (!cv || typeof cv !== "object" || !cv.personalInfo) throw new DeterministicInputError("cv_invalid");
  if (!jobDescription || stripHtml(jobDescription).trim().length < 20) throw new DeterministicInputError("job_description_too_short");

  const warnings: string[] = [];
  const { result: pkg, warning } = runPackage(cv, jobDescription);
  if (warning) warnings.push(warning);

  const segments = buildCvSegments(cv);
  if (segments.length === 0) warnings.push("cv_empty");
  const lines = classifyJdLines(jobDescription);

  const { reqs, diplomaGroups } = postingRequirements(cv, lines, pkg, segments);
  // Languages are evaluated as languages, not as keywords.
  const languageWords = new Set(Object.values(LANGUAGE_NAMES).flat());
  const requirements = reqs.filter((r) => !languageWords.has(normalizeText(r.name)));

  const { reqs: expReqs, info: experience } = experienceRequirements(cv, lines);
  requirements.push(...expReqs);
  const eduReq = educationRequirement(cv, segments, lines.filter((l) => !diplomaGroups.has(l.group)));
  if (eduReq) requirements.push(eduReq);
  requirements.push(...languageRequirements(cv, segments, lines));
  requirements.push(...certificationRequirements(segments, lines));

  // Most important first, then missing before matched (what to fix first).
  const statusRank = { missing: 0, to_check: 1, partial: 2, matched: 3 } as const;
  requirements.sort((a, b) => b.weight - a.weight || statusRank[a.status] - statusRank[b.status] || a.name.localeCompare(b.name));

  if (requirements.length === 0) warnings.push("no_requirements_detected");

  const readability = readabilityReport(cv, pkg ? pkg.breakdown.parseability : null);
  const { coverage: requirementCoverage, reading: readingCoverage } = coverageOf(requirements);
  const understood = readingCoverage !== null && readingCoverage >= HYBRID_SCORING.minReadingCoverage;
  if (requirements.length && !understood) warnings.push("posting_poorly_read");
  const kw = requirements.filter((r) => (r.category === "skill" || r.category === "keyword") && r.status !== "to_check");
  const keywordCoverage = kw.length ? clamp((kw.filter((r) => r.status === "matched").length / kw.length) * 100) : null;
  const d = HYBRID_SCORING.deterministic;
  const score = requirementCoverage === null || !understood ? null : clamp(requirementCoverage * d.requirements + readability.score * d.readability);

  return {
    score,
    requirementCoverage,
    keywordCoverage,
    readingCoverage,
    readability,
    requirements,
    experience,
    packageScore: pkg ? clamp(pkg.score) : null,
    warnings,
  };
}
