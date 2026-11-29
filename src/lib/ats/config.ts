import type { RequirementCategory, RequirementImportance, RequirementStatus } from "./types";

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
  version: 1,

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
  } satisfies Record<RequirementStatus, number>,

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

export type HybridScoringConfig = typeof HYBRID_SCORING;
