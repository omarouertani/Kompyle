import type { ProofLevel, RequirementCategory, RequirementImportance, RequirementStatus } from "./types";

/**
 * Hybrid ATS scoring methodology — the ONLY place where weights live.
 *
 * Principles:
 *  - Requirements are weighted by how much the posting insists on them
 *    (critical / important / optional), not by how often a word is repeated.
 *  - Each requirement is counted once: keywords, skills, years, degree,
 *    languages and certifications are all requirements of the same list, so a
 *    skill never scores twice.
 *  - Evidence beats opinion: the AI can only add credit through a contextual
 *    match whose quote was found verbatim in the CV, and its holistic score
 *    can never lift the result far above what the evidence supports.
 *
 * Bump `version` whenever a number changes, so reports stay explainable.
 */
export const HYBRID_SCORING = {
  version: 3,

  importanceWeight: {
    critical: 3,
    important: 2,
    optional: 1,
  } satisfies Record<RequirementImportance, number>,

  /** Multiplier per category (soft keywords matter less than hard skills or years). */
  categoryWeight: {
    skill: 1,
    keyword: 0.6,
    experience: 1.2,
    education: 0.8,
    certification: 0.8,
    language: 1,
  } satisfies Record<RequirementCategory, number>,

  /** Small bonus when the posting repeats a term, capped so frequency cannot dominate importance. */
  repetitionBonus: { perExtraMention: 0.1, max: 0.3 },

  /** Share of a requirement's weight credited per status. */
  statusCredit: {
    matched: 1,
    partial: 0.5,
    contextual: 0.5,
    unverified: 0,
    missing: 0,
    /** Left out of the score altogether (see readingCoverage). */
    to_check: 0,
  } satisfies Record<RequirementStatus, number>,

  /** A matched requirement only listed in the skills, headline or summary is worth less than one shown in a job. */
  mentionedCredit: 0.75,

  /** Minimum share of the requirements that must be judged before a score is given (0-100). */
  minReadingCoverage: 60,

  /** Deterministic score = coverage × requirements + readability × readability. */
  deterministic: { requirements: 0.85, readability: 0.15 },

  /** Readability = parseability (package) × w + Kompyle structural checks × (1 − w). */
  readabilityPackageWeight: 0.5,

  /** Hybrid score components (renormalised when one engine is missing). */
  hybrid: { requirements: 0.6, readability: 0.15, ai: 0.25 },

  /** The AI holistic score may lift the hybrid at most this many points above the evidence-only score. */
  maxAiUplift: 8,

  /** Each missing critical requirement lowers the ceiling of the hybrid score. */
  criticalMissingCap: { perRequirement: 10, floor: 35 },

  /** A partial experience match needs at least this share of the required years. */
  experiencePartialRatio: 0.7,

  /** Maximum number of deterministic recommendations returned. */
  maxRecommendations: 10,
} as const;

/** Share of the weight a requirement earns; null when it is not scored. */
export function requirementCredit(r: { status: RequirementStatus; proof?: ProofLevel }): number | null {
  if (r.status === "to_check") return null;
  if (r.status === "matched" && r.proof === "mentioned") return HYBRID_SCORING.mentionedCredit;
  return HYBRID_SCORING.statusCredit[r.status];
}

/** Weighted coverage of the judged requirements, and how much of the posting was understood. */
export function coverageOf(reqs: { status: RequirementStatus; proof?: ProofLevel; weight: number; category: RequirementCategory; soft?: boolean }[]): { coverage: number | null; reading: number | null } {
  let total = 0, read = 0, judged = 0, earned = 0, known = 0;
  for (const r of reqs) {
    const credit = requirementCredit(r);
    if (credit !== null || r.category === "experience") known++;
    if (credit === null && r.soft) continue;
    total += r.weight;
    // A duration was understood even when the CV cannot settle it.
    if (credit !== null || r.category === "experience") read += r.weight;
    if (credit === null) continue;
    judged += r.weight;
    earned += r.weight * credit;
  }
  // Two skills among ten unread qualities: a score would rest on too little, whatever the weights say.
  const few = known * 2 < reqs.length - known;
  const byWeight = total > 0 ? Math.round((read / total) * 100) : null;
  return {
    coverage: judged > 0 ? Math.round((earned / judged) * 100) : null,
    reading: byWeight !== null && few ? Math.min(byWeight, Math.round((known / reqs.length) * 100)) : byWeight,
  };
}

export type HybridScoringConfig = typeof HYBRID_SCORING;
