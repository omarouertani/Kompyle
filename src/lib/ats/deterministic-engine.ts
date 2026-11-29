import { analyzeResume, defaultKeywordRegistry, type KeywordCategory } from "@pranavraut033/ats-checker";
import { z } from "zod";
import type { CVData } from "@/types/cv";
import { stripHtml } from "@/utils/strip-html";
import { experienceYearsPolicy } from "@/lib/experience-years";
import { parseDurationMonths } from "@/lib/cv-analysis";
import { HYBRID_SCORING } from "./config";
import {
  classifyJdLines,
  degreeLevel,
  extractCertificationRequirements,
  extractEducationRequirement,
  extractLanguageRequirements,
  extractYearsRequirement,
  languageLevel,
  LANGUAGE_NAMES,
  locateInPosting,
  matchesDegreeField,
  meetsLanguageLevel,
  postingMentions,
  surfaceForm,
  type JdLine,
} from "./jd-requirements";
import { buildCvSegments, compact, containsToken, excerptAround, matchTerm, normalizeText, type CvSegment } from "./matching";
import type {
  CvEvidence,
  DeterministicAnalysis,
  DeterministicRequirement,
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
      jobDescription: stripHtml(jobDescription),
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

interface TermCandidate {
  id: string;
  forms: string[];
  category: RequirementCategory;
}

/** Short forms that are ordinary words or acronyms in CV/job vocabulary ("CV", "PR", "go", "R"). */
const AMBIGUOUS_FORMS = new Set(["cv", "pr", "go", "r", "ap", "ar", "tf", "dl", "rl", "sem", "cro", "lean", "organization", "documentation", "creativity"]);
/** Job-title noise the package returns as keywords. */
const GENERIC_TERMS = new Set([
  "engineer", "engineering", "developer", "development", "senior", "junior", "lead", "manager", "team", "experience", "years",
  "ingénieur", "développeur", "developpeur", "chef", "équipe", "expérience", "ans", "poste", "profil", "job", "role", "work",
]);

const categoryOf = (c: KeywordCategory): RequirementCategory => (c === "technical" || c === "tool" ? "skill" : "keyword");

const REGISTRY: TermCandidate[] = defaultKeywordRegistry.map((e) => ({
  id: normalizeText(e.canonical),
  forms: [e.canonical, ...e.aliases].filter((f) => f.length >= 2 && !AMBIGUOUS_FORMS.has(normalizeText(f))),
  category: categoryOf(e.category),
}));

/** Registry entry whose canonical or alias equals `term` (case/punctuation-insensitive). */
export function registryEntry(term: string): TermCandidate | null {
  const key = compact(term);
  if (!key) return null;
  return REGISTRY.find((e) => e.forms.some((f) => compact(f) === key)) ?? null;
}

/** Splits "React, Node.js · Docker / AWS" into tokens. */
function tokenizeList(raw: string | undefined | null): string[] {
  return stripHtml(raw ?? "")
    .split(/[,;·•|/\n]+|\s+[-–]\s+/)
    .map((t) => t.replace(/\(.*?\)/g, "").trim())
    .filter((t) => t.length >= 2 && t.length <= 40);
}

function cvSkillTokens(cv: CVData): string[] {
  return [
    ...(cv.skills ?? []).flatMap((g) => tokenizeList(g.items)),
    ...(cv.projects ?? []).flatMap((p) => tokenizeList(p.stack)),
    ...tokenizeList(cv.personalInfo?.techLine),
  ];
}

function discoverTerms(cv: CVData, jobDescription: string, pkg: PackageResult | null): TermCandidate[] {
  const found = new Map<string, TermCandidate>();
  const add = (c: TermCandidate) => {
    if (!found.has(c.id) && c.forms.length && postingMentions(jobDescription, c.forms)) found.set(c.id, c);
  };
  const fromTerm = (term: string, category: RequirementCategory): TermCandidate | null => {
    const clean = term.trim();
    if (clean.length < 2 || GENERIC_TERMS.has(normalizeText(clean)) || AMBIGUOUS_FORMS.has(normalizeText(clean))) return null;
    if (degreeLevel(clean)) return null; // "Bac+5", "Master": evaluated as the education requirement
    if (/^\d+$/.test(clean)) return null;
    return registryEntry(clean) ?? { id: compact(clean), forms: [clean], category };
  };

  // 1. Package keyword registry (canonical terms + aliases).
  for (const entry of REGISTRY) add(entry);
  // 2. Skills the package extracted (its plain "keywords" outside the registry are
  //    ordinary words — "office", "friendly" — and are ignored). Kept only if the posting contains them.
  if (pkg) {
    for (const t of [...pkg.matchedSkills, ...pkg.missingSkills]) { const c = fromTerm(t, "skill"); if (c) add(c); }
    for (const t of [...pkg.matchedKeywords, ...pkg.missingKeywords]) { const c = registryEntry(t); if (c) add(c); }
  }
  // 3. Skills the CV declares that the posting also names (covers tools absent from the registry, e.g. "Dapr").
  for (const t of cvSkillTokens(cv)) { const c = fromTerm(t, "skill"); if (c) add(c); }

  // A term contained in a longer matched term ("testing" inside "unit testing") is kept only if it also appears alone.
  const all = [...found.values()];
  return all.filter((c) => !all.some((o) => o !== c && o.forms.some((f) => f.length > c.forms[0].length && containsToken(f, c.forms[0]) && !standaloneIn(jobDescription, c.forms[0], f))));
}

/** True when `term` appears in the posting outside of `longer`. */
function standaloneIn(jobDescription: string, term: string, longer: string): boolean {
  const text = stripHtml(jobDescription).normalize("NFKC");
  const re = new RegExp(longer.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "giu");
  return containsToken(text.replace(re, " "), term);
}

// ─── Requirement weights ──────────────────────────────────────────────────

export function requirementWeight(importance: RequirementImportance, category: RequirementCategory, mentions = 1): number {
  const base = HYBRID_SCORING.importanceWeight[importance] * HYBRID_SCORING.categoryWeight[category];
  const bonus = Math.min(HYBRID_SCORING.repetitionBonus.max, Math.max(0, mentions - 1) * HYBRID_SCORING.repetitionBonus.perExtraMention);
  return Math.round(base * (1 + bonus) * 100) / 100;
}

// ─── Specific requirements ────────────────────────────────────────────────

function experienceRequirement(cv: CVData, lines: JdLine[]): { req: DeterministicRequirement | null; info: DeterministicAnalysis["experience"] } {
  const policy = experienceYearsPolicy(cv);
  const wanted = extractYearsRequirement(lines);
  const info = { requiredYears: wanted?.years ?? null, candidateYears: policy.years, source: policy.source };
  if (!wanted) return { req: null, info };

  const evidence: CvEvidence[] = (cv.experiences ?? [])
    .filter((e) => parseDurationMonths(e.date) !== null)
    .slice(0, 2)
    .map((e) => ({
      section: "experience",
      location: `experiences (${stripHtml(e.title ?? "").trim() || "role"})`,
      excerpt: [stripHtml(e.title ?? "").trim(), stripHtml(e.org ?? "").trim(), stripHtml(e.date ?? "").trim()].filter(Boolean).join(" — "),
    }));
  const status = policy.years >= wanted.years ? "matched" : policy.years >= wanted.years * HYBRID_SCORING.experiencePartialRatio ? "partial" : "missing";
  return {
    info,
    req: {
      id: "experience-years",
      name: `${wanted.years}+`,
      category: "experience",
      importance: wanted.importance,
      weight: requirementWeight(wanted.importance, "experience"),
      status,
      matchType: "computed",
      cvEvidence: status === "missing" && policy.years === 0 ? [] : evidence,
      jdEvidence: wanted.evidence,
      source: "jd",
      years: { required: wanted.years, candidate: policy.years },
    },
  };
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
    { id: "contact_email", passed: /\S+@\S+\.\S+/.test(cv.personalInfo?.email ?? "") },
    { id: "dated_experiences", passed: experiences.length > 0 && experiences.every((e) => parseDurationMonths(e.date) !== null) },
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
  const name = surfaceForm(forms, jobDescription) ?? term;
  const match = matchTerm(name, forms, segments);
  const category = entry?.category ?? (/\s/.test(term.trim()) ? "keyword" : "skill");
  return {
    id: entry?.id ?? compact(term),
    name,
    category,
    importance: where.importance,
    weight: requirementWeight(where.importance, category, where.mentions),
    status: match.status,
    matchType: match.matchType,
    cvEvidence: match.evidence,
    jdEvidence: where.evidence,
    source,
  };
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

  const requirements: DeterministicRequirement[] = [];
  for (const term of discoverTerms(cv, jobDescription, pkg)) {
    const req = evaluateTerm(term.forms[0], cv, jobDescription, "jd", segments, lines);
    if (req && !requirements.some((r) => r.id === req.id)) requirements.push({ ...req, category: term.category });
  }
  // Languages are evaluated as languages, not as keywords.
  const languageWords = new Set(Object.values(LANGUAGE_NAMES).flat());
  const termReqs = requirements.filter((r) => !languageWords.has(normalizeText(r.name)));
  requirements.length = 0;
  requirements.push(...termReqs);

  const { req: expReq, info: experience } = experienceRequirement(cv, lines);
  if (expReq) requirements.push(expReq);
  const eduReq = educationRequirement(cv, segments, lines);
  if (eduReq) requirements.push(eduReq);
  requirements.push(...languageRequirements(cv, segments, lines));
  requirements.push(...certificationRequirements(segments, lines));

  // Most important first, then missing before matched (what to fix first).
  const statusRank = { missing: 0, partial: 1, matched: 2 } as const;
  requirements.sort((a, b) => b.weight - a.weight || statusRank[a.status] - statusRank[b.status] || a.name.localeCompare(b.name));

  if (requirements.length === 0) warnings.push("no_requirements_detected");

  const readability = readabilityReport(cv, pkg ? pkg.breakdown.parseability : null);
  const totalWeight = requirements.reduce((s, r) => s + r.weight, 0);
  const earned = requirements.reduce((s, r) => s + r.weight * HYBRID_SCORING.statusCredit[r.status], 0);
  const requirementCoverage = totalWeight > 0 ? clamp((earned / totalWeight) * 100) : null;
  const kw = requirements.filter((r) => r.category === "skill" || r.category === "keyword");
  const keywordCoverage = kw.length ? clamp((kw.filter((r) => r.status === "matched").length / kw.length) * 100) : null;
  const d = HYBRID_SCORING.deterministic;
  const score = requirementCoverage === null ? null : clamp(requirementCoverage * d.requirements + readability.score * d.readability);

  return {
    score,
    requirementCoverage,
    keywordCoverage,
    readability,
    requirements,
    experience,
    packageScore: pkg ? clamp(pkg.score) : null,
    warnings,
  };
}
