import type { ATSReport, CVData } from "@/types/cv";
import { stripHtml } from "@/utils/strip-html";
import { coverageOf, HYBRID_SCORING, requirementCredit } from "./config";
import { evaluateTerm, registryEntry, requirementWeight, runDeterministicAnalysis } from "./deterministic-engine";
import { foldTokens } from "./fold";
import { classifyJdLines, degreeLevel, LANGUAGE_NAMES, languageLevel, locateInPosting } from "./jd-requirements";
import { buildCvSegments, compact, containsToken, normalizeText, verifyQuote } from "./matching";
import type {
  AIContextualMatch,
  CvSectionKey,
  DeterministicAnalysis,
  DeterministicRequirement,
  EngineConflict,
  EngineStatus,
  HybridATSAnalysis,
  HybridRecommendation,
  HybridRequirement,
  ReadabilityCheckId,
  ScoreCap,
  ScoreComponent,
} from "./types";

/**
 * Hybrid reconciliation layer — merges Engine A (deterministic) and Engine B
 * (the existing AI audit) into one explainable report.
 *
 * Rules, in order of authority:
 *  1. Deterministic evidence wins on presence/absence of a written term.
 *  2. The AI can add credit only through a contextual match whose CV quote is
 *     found in the CV; otherwise the claim is shown as "unverified" (0 credit).
 *  3. A requirement the AI lists but the posting never mentions is dropped.
 *     A line the deterministic engine could not judge ("to check") is settled
 *     the same way: by a quote found in the CV, never by the AI's word alone.
 *  4. Each requirement is scored once (no keyword + skill double count).
 *  5. The AI holistic score is a bounded adjustment, never the base.
 */

export interface HybridInput {
  cv: CVData;
  jobDescription: string;
  deterministic: DeterministicAnalysis | null;
  deterministicStatus: EngineStatus;
  ai: ATSReport | null;
  aiStatus: EngineStatus;
  /** Terms the existing keyword verifier moved between lists (already-reconciled AI report). */
  aiCorrections?: { removedFalsePositives: string[]; recoveredFalseNegatives: string[] };
}

const clamp = (n: number) => Math.max(0, Math.min(100, Math.round(n)));
const keyOf = (term: string) => registryEntry(term)?.id ?? compact(term);

/** AI terms that name a years / degree / language requirement in other words ("5+ years", "Bachelor", "English" for "anglais"). */
function structuralId(term: string): string | null {
  if (/\d+\s*\+?\s*(?:years?|yrs?|ans|années?)/iu.test(term)) return "experience-years";
  if (degreeLevel(term)) return "education-degree";
  const n = normalizeText(term).replace(/\s*(?:\(.*\)|[abc][12])$/, "").trim();
  // "Anglais courant" is the language requirement, not a second one.
  const words = n.split(/\s+/);
  const levelled = words.length <= 3 && languageLevel(term) !== undefined;
  for (const [lang, names] of Object.entries(LANGUAGE_NAMES)) if (names.includes(n) || (levelled && words.some((w) => names.includes(w)))) return `language-${lang}`;
  return null;
}

/** Which requirement an AI term refers to (same canonical id, or same compact spelling as name/id). */
function findRequirement(reqs: HybridRequirement[], term: string): HybridRequirement | undefined {
  const structural = structuralId(term);
  if (structural) return reqs.find((r) => r.id === structural);
  const key = keyOf(term);
  const c = compact(term);
  return reqs.find((r) => r.id === key || compact(r.name) === c || compact(r.id) === c)
    ?? reqs.find((r) => r.alternatives?.some((a) => compact(a) === c || keyOf(a) === key));
}

/** "Maîtrise de": a line cut before what it asks for. */
const isCutShort = (term: string) => {
  const words = term.trim().split(/\s+/);
  return words.length > 1 && foldTokens(words[words.length - 1]).length === 0 && /\p{L}$/u.test(term.trim());
};

/** A whole posting line ("Maîtrise de React et TypeScript") whose requirements are all listed already. */
function alreadySplit(reqs: HybridRequirement[], term: string, cv: CVData): boolean {
  if (term.trim().split(/\s+/).length < 3) return false;
  const parts = runDeterministicAnalysis(cv, `Requirements:\n- ${term}`).requirements;
  return parts.length > 0 && parts.every((part) => reqs.some((r) => r.id === part.id));
}

function toHybrid(r: DeterministicRequirement): HybridRequirement {
  return {
    ...r,
    confidence: r.status === "to_check" ? "low" : r.status === "partial" ? "medium" : "high",
    aiOpinion: null,
    aiReasoning: null,
    conflict: null,
  };
}

/** Requirements when the deterministic engine failed: built from the AI lists, which the keyword verifier already string-checked. */
function requirementsFromAiOnly(ai: ATSReport): HybridRequirement[] {
  const reqs: HybridRequirement[] = [];
  const base = { category: "skill" as const, importance: "important" as const, weight: 2, jdEvidence: null, source: "ai" as const, aiReasoning: null, conflict: null };
  for (const m of ai.matchedKeywords) {
    reqs.push({ ...base, id: keyOf(m.term), name: m.term, status: "matched", matchType: "exact", confidence: "medium", aiOpinion: "matched", cvEvidence: [{ section: "custom", location: m.foundInSection, excerpt: m.term }] });
  }
  for (const t of ai.missingKeywords) {
    reqs.push({ ...base, id: keyOf(t), name: t, status: "missing", matchType: "none", confidence: "medium", aiOpinion: "missing", cvEvidence: [] });
  }
  for (const c of ai.contextualMatches ?? []) {
    const r = findRequirement(reqs, c.requirement);
    if (r && r.status === "missing") Object.assign(r, { status: "unverified", aiOpinion: "contextual", aiReasoning: c.reasoning, conflict: "ai_unverified_evidence" });
  }
  return reqs;
}

export function buildHybridAnalysis(input: HybridInput): HybridATSAnalysis {
  const { cv, jobDescription, deterministic: det, ai } = input;
  const conflicts: EngineConflict[] = [];
  const segments = buildCvSegments(cv);
  const lines = classifyJdLines(jobDescription);
  const posting = normalizeText(stripHtml(jobDescription));
  const postingPriorities = (ai?.postingPriorities ?? []).filter((p) =>
    containsToken(p.postingQuote, p.requirement) &&
    posting.includes(normalizeText(p.postingQuote)) &&
    normalizeText(p.postingQuote) !== normalizeText(p.requirement),
  );

  let requirements: HybridRequirement[];
  if (det) {
    requirements = det.requirements.map(toHybrid);

    if (ai) {
      // AI terms unknown to the deterministic list: kept only if the posting really names them.
      const aiTerms = [
        ...ai.matchedKeywords.map((m) => ({ term: m.term, opinion: "matched" as const })),
        ...ai.missingKeywords.map((t) => ({ term: t, opinion: "missing" as const })),
        ...(ai.contextualMatches ?? []).map((c) => ({ term: c.requirement, opinion: "contextual" as const })),
        ...postingPriorities.map((p) => ({ term: p.requirement, opinion: null })),
      ];
      for (const { term } of aiTerms) {
        if (findRequirement(requirements, term) || structuralId(term) || isCutShort(term) || alreadySplit(requirements, term, cv)) continue;
        const evaluated = evaluateTerm(term, cv, jobDescription, "ai", segments, lines);
        // The AI calling part of an unread line "missing" does not make it missing.
        const line = evaluated?.status === "missing" ? requirements.find((r) => r.status === "to_check" && containsToken(r.name, term)) : undefined;
        if (line) line.aiOpinion = "missing";
        else if (evaluated) requirements.push(toHybrid(evaluated));
        else if (!conflicts.some((c) => c.requirement === term)) conflicts.push({ kind: "ai_requirement_not_in_jd", requirement: term });
      }

      // AI opinion on every requirement it mentioned.
      for (const { term, opinion } of aiTerms) {
        const r = findRequirement(requirements, term);
        if (r && opinion && (r.aiOpinion === null || opinion === "contextual")) r.aiOpinion = opinion;
      }

      // Reconcile each requirement.
      const contextual = new Map<string, AIContextualMatch>();
      for (const c of ai.contextualMatches ?? []) {
        const r = findRequirement(requirements, c.requirement);
        if (r) contextual.set(r.id, c);
      }
      for (const r of requirements) {
        const ctx = contextual.get(r.id);
        if (r.status === "matched") {
          if (r.aiOpinion === "missing") r.conflict = "ai_missed_present";
          continue;
        }
        if (r.status === "partial") {
          if (r.aiOpinion === "matched") r.conflict = "ai_overclaimed_partial";
          if (ctx) r.aiReasoning = ctx.reasoning;
          continue;
        }
        // Missing for the deterministic engine.
        if (ctx && !["language", "education", "experience", "certification"].includes(r.category)) {
          const proof = verifyQuote(ctx.cvEvidence, segments);
          r.aiReasoning = ctx.reasoning;
          if (proof) {
            r.status = "contextual";
            r.matchType = "contextual";
            r.cvEvidence = [proof];
            r.confidence = "medium";
          } else if (r.status === "to_check") {
            r.conflict = "ai_unverified_evidence";
          } else {
            r.status = "unverified";
            r.confidence = "low";
            r.conflict = "ai_unverified_evidence";
          }
        } else if (r.aiOpinion === "matched") {
          r.conflict = "ai_claimed_absent";
        }
      }
    }
  } else if (ai) {
    requirements = requirementsFromAiOnly(ai);
  } else {
    requirements = [];
  }

  // Resolve only ambiguous priorities, based on evidence copied from the posting.
  for (const r of requirements) {
    if (r.importance !== "important") continue;
    const priorities = postingPriorities.filter((p) => findRequirement(requirements, p.requirement) === r);
    const priority = priorities[0];
    if (!priority || priorities.some((p) => p.importance !== priority.importance)) continue;
    const forms = [r.name, ...(registryEntry(r.name)?.forms ?? [])];
    const mentions = r.category === "skill" || r.category === "keyword" ? locateInPosting(forms, lines)?.mentions : undefined;
    r.importance = priority.importance;
    r.weight = requirementWeight(r.importance, r.category, mentions);
  }

  for (const r of requirements) if (r.conflict) conflicts.push({ kind: r.conflict, requirement: r.name });
  for (const t of input.aiCorrections?.removedFalsePositives ?? []) {
    if (!conflicts.some((c) => c.requirement === t)) conflicts.push({ kind: "ai_claimed_absent", requirement: t });
  }
  for (const t of input.aiCorrections?.recoveredFalseNegatives ?? []) {
    if (!conflicts.some((c) => c.requirement === t)) conflicts.push({ kind: "ai_missed_present", requirement: t });
  }

  const statusRank = { missing: 0, unverified: 1, to_check: 2, partial: 3, contextual: 4, matched: 5 } as const;
  requirements.sort((a, b) => b.weight - a.weight || statusRank[a.status] - statusRank[b.status] || a.name.localeCompare(b.name));

  // ─── Scores ───
  const { coverage: requirementCoverage, reading: readingCoverage } = coverageOf(requirements);
  // Most of the posting could not be judged: any number would be a guess, the AI's included.
  const withheld = det !== null && (readingCoverage === null || readingCoverage < HYBRID_SCORING.minReadingCoverage);
  const readability = det?.readability.score ?? null;
  const aiScore = ai ? clamp(ai.overallScore) : null;
  const kw = requirements.filter((r) => (r.category === "skill" || r.category === "keyword") && r.status !== "to_check");
  const keywordCoverage = det?.keywordCoverage ?? (kw.length ? clamp((kw.filter((r) => r.status === "matched").length / kw.length) * 100) : null);

  const w = HYBRID_SCORING.hybrid;
  const parts: { id: ScoreComponent["id"]; weight: number; value: number | null }[] = [
    { id: "requirements", weight: w.requirements, value: requirementCoverage },
    { id: "readability", weight: w.readability, value: readability },
    { id: "ai", weight: w.ai, value: aiScore },
  ];
  const available = parts.filter((p) => p.value !== null) as { id: ScoreComponent["id"]; weight: number; value: number }[];
  const totalWeight = available.reduce((s, p) => s + p.weight, 0);
  const components: ScoreComponent[] = withheld ? [] : available.map((p) => {
    const weight = Math.round((p.weight / totalWeight) * 1000) / 1000;
    return { id: p.id, weight, value: p.value, contribution: Math.round(p.value * weight * 10) / 10 };
  });
  const caps: ScoreCap[] = [];
  let hybrid: number | null = components.length ? clamp(components.reduce((s, c) => s + c.contribution, 0)) : null;

  // AI uplift bound: evidence-only score + maxAiUplift.
  const evidenceParts = available.filter((p) => p.id !== "ai");
  if (hybrid !== null && aiScore !== null && evidenceParts.length) {
    const ew = evidenceParts.reduce((s, p) => s + p.weight, 0);
    const evidenceOnly = evidenceParts.reduce((s, p) => s + p.value * p.weight, 0) / ew;
    const limit = clamp(evidenceOnly + HYBRID_SCORING.maxAiUplift);
    if (hybrid > limit) {
      caps.push({ id: "ai_uplift", before: hybrid, limit });
      hybrid = limit;
    }
  }
  // Missing critical requirements put a ceiling on the score.
  const criticalMissing = requirements.filter((r) => r.importance === "critical" && (r.status === "missing" || r.status === "unverified")).length;
  if (hybrid !== null && criticalMissing > 0) {
    const c = HYBRID_SCORING.criticalMissingCap;
    const limit = Math.max(c.floor, 100 - c.perRequirement * criticalMissing);
    if (hybrid > limit) {
      caps.push({ id: "critical_missing", before: hybrid, limit, count: criticalMissing });
      hybrid = limit;
    }
  }

  const recommendations = buildRecommendations(requirements, det, ai, requirementCoverage !== null ? w.requirements / totalWeight : 0);

  return {
    complete: input.deterministicStatus.status === "ok" && input.aiStatus.status === "ok",
    engines: { deterministic: input.deterministicStatus, ai: input.aiStatus },
    scores: {
      hybrid,
      deterministic: det?.score ?? null,
      ai: aiScore,
      requirementCoverage,
      keywordCoverage,
      readability,
      readingCoverage,
    },
    components,
    caps,
    requirements,
    recommendations,
    conflicts,
    experience: det?.experience ?? null,
    readability: det?.readability ?? null,
    methodologyVersion: HYBRID_SCORING.version,
  };
}

// ─── Recommendations ──────────────────────────────────────────────────────

const READABILITY_SECTION: Record<ReadabilityCheckId, CvSectionKey> = {
  has_summary: "summary",
  has_experience: "experience",
  has_skills: "skills",
  has_education: "education",
  contact_email: "header",
  dated_experiences: "experience",
  quantified_bullets: "experience",
  bullet_length: "experience",
};

function sectionForMissing(r: HybridRequirement): CvSectionKey {
  switch (r.category) {
    case "experience": return "experience";
    case "education": return "education";
    case "language": return "languages";
    case "certification": return "certifications";
    case "keyword": return "summary";
    default: return "skills";
  }
}

function buildRecommendations(
  reqs: HybridRequirement[],
  det: DeterministicAnalysis | null,
  ai: ATSReport | null,
  requirementsShare: number,
): HybridRecommendation[] {
  const totalWeight = reqs.reduce((s, r) => s + r.weight, 0) || 1;
  const points = (r: HybridRequirement) =>
    Math.round(((r.weight * (1 - (requirementCredit(r) ?? 1))) / totalWeight) * 100 * requirementsShare * 10) / 10;
  const priority = (r: HybridRequirement): HybridRecommendation["priority"] =>
    r.importance === "critical" ? "high" : r.importance === "important" ? "medium" : "low";

  const out: HybridRecommendation[] = [];
  for (const r of reqs) {
    // "To check" lines are answered in the report itself.
    if (r.status === "matched" || r.status === "to_check") continue;
    const evidence = r.cvEvidence[0];
    const common = {
      id: `req-${r.id}`,
      priority: priority(r),
      requirement: r.name,
      importance: r.importance,
      potentialPoints: points(r),
      source: "deterministic" as const,
    };
    if (r.category === "experience" && r.years) {
      out.push({ ...common, kind: "experience_gap", section: "experience", requiresUserInput: false, params: { required: r.years.required, years: r.years.candidate, requiredMonths: r.months?.required ?? r.years.required * 12, months: r.months?.documented ?? r.years.candidate * 12, upperMonths: r.months?.upper ?? 0, state: r.months?.state ?? "short", subject: r.months?.subject ?? "" } });
    } else if (r.category === "education") {
      out.push({ ...common, kind: "education_gap", section: "education", requiresUserInput: true, params: { degree: r.name } });
    } else if (r.category === "language") {
      out.push({ ...common, kind: "language_missing", section: "languages", requiresUserInput: true, params: {} });
    } else if (r.category === "certification" && r.status === "missing") {
      out.push({ ...common, kind: "certification_missing", section: "certifications", requiresUserInput: true, params: {} });
    } else if (r.matchType === "fuzzy" && evidence) {
      out.push({ ...common, kind: "fix_spelling", section: evidence.section, requiresUserInput: false, params: { evidence: evidence.excerpt } });
    } else if ((r.status === "contextual" || r.status === "partial") && evidence) {
      out.push({ ...common, kind: r.status === "contextual" ? "use_exact_term" : "complete_partial", section: evidence.section, requiresUserInput: r.status === "partial", params: { evidence: evidence.excerpt } });
    } else {
      // missing or unverified: only the user can say whether they have it.
      out.push({ ...common, kind: "add_missing", section: sectionForMissing(r), requiresUserInput: true, params: {} });
    }
  }
  const prioRank = { high: 0, medium: 1, low: 2 } as const;
  out.sort((a, b) => prioRank[a.priority] - prioRank[b.priority] || b.potentialPoints - a.potentialPoints);
  const limited = out.slice(0, HYBRID_SCORING.maxRecommendations);

  for (const check of det?.readability.checks ?? []) {
    if (check.passed) continue;
    limited.push({
      id: `read-${check.id}`,
      kind: "readability",
      priority: check.id === "has_experience" || check.id === "contact_email" ? "high" : "low",
      requirement: null,
      importance: null,
      section: READABILITY_SECTION[check.id],
      requiresUserInput: check.id === "has_experience" || check.id === "has_education" || check.id === "contact_email",
      potentialPoints: 0,
      source: "deterministic",
      params: { check: check.id },
    });
  }

  for (const [i, text] of (ai?.recommendations ?? []).entries()) {
    limited.push({
      id: `ai-${i}`,
      kind: "ai",
      priority: "medium",
      requirement: null,
      importance: null,
      section: null,
      requiresUserInput: false,
      potentialPoints: 0,
      source: "ai",
      params: {},
      text,
    });
  }
  return limited;
}
