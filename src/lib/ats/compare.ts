import type { CVData } from "@/types/cv";
import { runDeterministicAnalysis } from "./deterministic-engine";
import { buildHybridAnalysis } from "./hybrid";
import type { DeterministicAnalysis, DeterministicRequirement } from "./types";

/** What changed between two versions of a CV against the same posting. Local rules only, so both sides are measured alike. */
export interface ATSComparison {
  before: number | null;
  after: number | null;
  gained: ComparedRequirement[];
  lost: ComparedRequirement[];
}

export type ComparedState = "missing" | "to_check" | "partial" | "mentioned" | "proven" | "matched";
export interface ComparedRequirement { name: string; from: ComparedState; to: ComparedState }

const RANK: Record<ComparedState, number> = { missing: 0, to_check: 1, partial: 2, mentioned: 3, proven: 4, matched: 4 };
const MAX_LISTED = 20;

const stateOf = (r: DeterministicRequirement): ComparedState => (r.status === "matched" ? r.proof ?? "matched" : r.status);

/** The score the report shows for a local audit, caps included. */
const localAudit = (cv: CVData, jobDescription: string) => {
  const deterministic = runDeterministicAnalysis(cv, jobDescription);
  const report = buildHybridAnalysis({ cv, jobDescription, deterministic, deterministicStatus: { status: "ok" }, ai: null, aiStatus: { status: "skipped" } });
  return { requirements: deterministic.requirements, score: report.scores.hybrid };
};

export const compareVersions = (before: CVData, after: CVData, jobDescription: string): ATSComparison =>
  compareAnalyses(localAudit(before, jobDescription), localAudit(after, jobDescription));

type Audited = Pick<DeterministicAnalysis, "requirements" | "score">;

function compareAnalyses(before: Audited, after: Audited): ATSComparison {
  const next = new Map(after.requirements.map((r) => [r.id, r]));
  const gained: ComparedRequirement[] = [];
  const lost: ComparedRequirement[] = [];
  for (const old of before.requirements) {
    const now = next.get(old.id);
    if (!now) continue;
    const change = { name: old.name, from: stateOf(old), to: stateOf(now) };
    if (RANK[change.to] > RANK[change.from]) gained.push(change);
    else if (RANK[change.to] < RANK[change.from]) lost.push(change);
  }
  return { before: before.score, after: after.score, gained: gained.slice(0, MAX_LISTED), lost: lost.slice(0, MAX_LISTED) };
}
