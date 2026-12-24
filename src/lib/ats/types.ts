/**
 * Types of the hybrid ATS analysis (deterministic engine + existing AI audit).
 *
 * Everything here is plain JSON (no Date, no Map) so the analysis can travel
 * from /api/ats-check to the client and back into the CV adaptation flow
 * without being recomputed.
 */

/** What kind of requirement the job posting expresses. */
export type RequirementCategory = "skill" | "keyword" | "experience" | "education" | "certification" | "language";

/** How much the posting insists on a requirement (drives its weight). */
export type RequirementImportance = "critical" | "important" | "optional";

/**
 * Final status of a requirement.
 *  - matched    : the CV literally demonstrates it (exact / alias / normalized form).
 *  - partial    : the CV shows part of it (typo-level spelling, part of a multi-word term, fewer years…).
 *  - contextual : the term is absent but the AI quoted CV text proving equivalent experience,
 *                 and that quote was found verbatim in the CV.
 *  - missing    : not demonstrated anywhere in the CV.
 *  - unverified : the AI claims a match but its evidence could not be found in the CV.
 *  - to_check   : the posting asks for it, but Kompyle cannot tell whether the CV covers it. Not scored.
 */
export type RequirementStatus = "matched" | "partial" | "contextual" | "missing" | "unverified" | "to_check";

/** Where a match was found: in a job, project, degree or certificate, or only in a list or summary. */
export type ProofLevel = "proven" | "mentioned";

/** How a match was established. */
export type MatchType = "exact" | "alias" | "normalized" | "fuzzy" | "partial" | "computed" | "contextual" | "none";

export type Confidence = "high" | "medium" | "low";

/** Where the deterministic engine looks in the CV. Used as "where to improve". */
export type CvSectionKey =
  | "header"
  | "summary"
  | "experience"
  | "skills"
  | "projects"
  | "education"
  | "certifications"
  | "languages"
  | "custom";

/** A piece of CV text that proves (part of) a requirement. Always copied from the CV, never generated. */
export interface CvEvidence {
  section: CvSectionKey;
  /** Human label of the precise location, e.g. "skills.items (Backend)". */
  location: string;
  /** Verbatim excerpt of the CV text (possibly shortened with "…"). */
  excerpt: string;
}

/** Requirement as evaluated by the deterministic engine alone. */
export interface DeterministicRequirement {
  /** Stable key (canonical, lowercase) — used to reconcile with the AI. */
  id: string;
  /** Display name, in the posting's spelling when available. */
  name: string;
  category: RequirementCategory;
  importance: RequirementImportance;
  /** Relative weight in the requirement coverage (importance × category). */
  weight: number;
  status: "matched" | "partial" | "missing" | "to_check";
  matchType: MatchType;
  /** Set on matched requirements only. */
  proof?: ProofLevel;
  /** Human quality ("rigueur"): silence in the CV says nothing, for or against. */
  soft?: boolean;
  /** "React ou Vue.js": each accepted answer. One is enough. */
  alternatives?: string[];
  cvEvidence: CvEvidence[];
  /** Line of the job posting that expresses the requirement. */
  jdEvidence: string | null;
  /** Who surfaced this requirement: the posting parser, or a term proposed by the AI and verified in the posting. */
  source: "jd" | "ai";
  /** Extra numbers for experience requirements (whole years, never rounded up). */
  years?: { required: number; candidate: number };
  /** Month-based comparison for experience requirements (the reference). */
  months?: ExperienceRequirementMonths;
}

export type ReadabilityCheckId =
  | "has_summary"
  | "has_experience"
  | "has_skills"
  | "has_education"
  | "contact_email"
  | "dated_experiences"
  | "quantified_bullets"
  | "bullet_length";

export interface ReadabilityCheck {
  id: ReadabilityCheckId;
  passed: boolean;
}

export interface ReadabilityReport {
  /** 0-100. Mix of the package's parseability score and Kompyle's structural checks. */
  score: number;
  /** Parseability score computed by @pranavraut033/ats-checker on the CV text (0-100). */
  parseability: number;
  checks: ReadabilityCheck[];
}

/** How an experience-duration requirement compares with the dated CV evidence. */
export type ExperienceComparison =
  /** Dated roles prove at least the required months. */
  | "met"
  /** Imprecise dates (or the candidate’s own claim) might cover it: not proven either way. */
  | "uncertain"
  /** Even the most generous reading of the dates is below the requirement. */
  | "short"
  /** No usable dated role to compare with (unknown, not zero). */
  | "no_evidence";

export interface ExperienceRequirementMonths {
  required: number;
  /** Certain months (merged, gaps excluded). */
  documented: number;
  /** Largest plausible months. */
  upper: number;
  state: ExperienceComparison;
  /** Skill / domain the requirement is about; null = overall career. */
  subject: string | null;
}

export interface ExperienceInfo {
  requiredYears: number | null;
  /** Whole years proven by the dates (floor, never rounded up). */
  candidateYears: number;
  source: "stated" | "computed";
  requiredMonths: number | null;
  months: number;
  upperMonths: number;
  evidence: "none" | "exact" | "partial";
  asOf: string;
}

export interface DeterministicAnalysis {
  /** Weighted requirement coverage blended with readability (0-100), null when no requirement was found. */
  score: number | null;
  /** Σ weight × credit / Σ weight (0-100), null when no requirement was found. */
  requirementCoverage: number | null;
  /** Share of skill/keyword requirements matched, unweighted (0-100). */
  keywordCoverage: number | null;
  /** Share of the requirements' weight that could be judged (0-100). Below the minimum, no score. */
  readingCoverage: number | null;
  readability: ReadabilityReport;
  requirements: DeterministicRequirement[];
  experience: ExperienceInfo;
  /** Raw score of the npm package, kept for transparency only (not used in the hybrid score). */
  packageScore: number | null;
  warnings: string[];
}

// ─── AI side ──────────────────────────────────────────────────────────────

/** Contextual match proposed by the existing AI audit (optional field of its report). */
export interface AIContextualMatch {
  requirement: string;
  /** Verbatim CV excerpt the AI relies on — verified by the hybrid layer. */
  cvEvidence: string;
  reasoning: string;
}

/** Disagreements between the two engines, always resolved in favour of evidence. */
export type ConflictKind =
  /** The AI listed a term as missing but the CV contains it. */
  | "ai_missed_present"
  /** The AI listed a term as matched but the CV does not contain it. */
  | "ai_claimed_absent"
  /** The AI's contextual evidence could not be found in the CV. */
  | "ai_unverified_evidence"
  /** The AI listed a requirement that does not appear in the posting. */
  | "ai_requirement_not_in_jd"
  /** The AI called it matched, the deterministic engine only found part of it. */
  | "ai_overclaimed_partial";

export interface EngineConflict {
  kind: ConflictKind;
  requirement: string;
}

// ─── Hybrid ───────────────────────────────────────────────────────────────

export interface HybridRequirement extends Omit<DeterministicRequirement, "status"> {
  status: RequirementStatus;
  confidence: Confidence;
  /** What the AI said about it, when the AI ran. */
  aiOpinion: "matched" | "missing" | "contextual" | null;
  aiReasoning: string | null;
  conflict: ConflictKind | null;
}

export type RecommendationKind =
  | "add_missing"
  | "use_exact_term"
  | "fix_spelling"
  | "complete_partial"
  | "experience_gap"
  | "education_gap"
  | "language_missing"
  | "certification_missing"
  | "readability"
  | "ai";

export interface HybridRecommendation {
  id: string;
  kind: RecommendationKind;
  priority: "high" | "medium" | "low";
  /** Requirement addressed (display name), if any. */
  requirement: string | null;
  importance: RequirementImportance | null;
  /** Where to make the change. */
  section: CvSectionKey | null;
  /** True when the fix needs facts the CV does not contain (the user must confirm them). */
  requiresUserInput: boolean;
  /** Estimated hybrid points this could recover (0 when unknown). */
  potentialPoints: number;
  source: "deterministic" | "ai";
  /** Extra values for the localized text (evidence excerpt, years, readability check…). */
  params: Record<string, string | number>;
  /** Free text, only for AI recommendations (already in the posting's language). */
  text?: string;
}

export interface EngineStatus {
  status: "ok" | "failed" | "skipped";
  /** Short machine-readable reason (e.g. "missing_key", "exception"). */
  reason?: string;
}

export interface ScoreComponent {
  id: "requirements" | "readability" | "ai";
  weight: number;
  value: number;
  contribution: number;
}

export interface ScoreCap {
  id: "critical_missing" | "ai_uplift";
  /** Score before the cap. */
  before: number;
  /** Ceiling applied. */
  limit: number;
  /** Number of critical requirements missing, for critical_missing. */
  count?: number;
}

export interface HybridScores {
  hybrid: number | null;
  deterministic: number | null;
  ai: number | null;
  requirementCoverage: number | null;
  keywordCoverage: number | null;
  readability: number | null;
  /** Share of the requirements' weight that could be judged (0-100). */
  readingCoverage: number | null;
}

export interface HybridATSAnalysis {
  /** False when one engine failed or was skipped: the report is partial. */
  complete: boolean;
  engines: { deterministic: EngineStatus; ai: EngineStatus };
  scores: HybridScores;
  /** How the hybrid score was built (empty when it could not be computed). */
  components: ScoreComponent[];
  caps: ScoreCap[];
  requirements: HybridRequirement[];
  recommendations: HybridRecommendation[];
  conflicts: EngineConflict[];
  experience: DeterministicAnalysis["experience"] | null;
  readability: ReadabilityReport | null;
  /** Scoring config version, to explain which methodology produced the numbers. */
  methodologyVersion: number;
}
