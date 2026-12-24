import type { CVData } from "@/types/cv";
import { runDeterministicAnalysis } from "@/lib/ats/deterministic-engine";
import type { DeterministicRequirement } from "@/lib/ats/types";

/**
 * REQUIREMENT ↔ EVIDENCE MAP for the writing prompts (CV adaptation, both
 * letter routes). Reuses the deterministic ATS engine — the same requirement
 * extraction, matching and month-based experience comparison — so the writer
 * sees, for each requirement of the posting, whether the CV gives DIRECT
 * evidence, TRANSFERABLE evidence, NO evidence, or whether it is UNKNOWN.
 * Posting requirements stay separate from candidate facts.
 */

export type EvidenceKind = "direct" | "transferable" | "missing" | "unknown";

export interface MappedRequirement {
  name: string;
  mandatory: boolean;
  kind: EvidenceKind;
  /** CV location + excerpt used as source reference. */
  cv: { location: string; excerpt: string }[];
  /** The posting line that states the requirement. */
  posting: string | null;
}

function kindOf(r: DeterministicRequirement): EvidenceKind {
  if (r.months) {
    if (r.months.state === "met") return "direct";
    if (r.months.state === "uncertain" || r.months.state === "no_evidence") return "unknown";
    return r.months.documented > 0 ? "transferable" : "missing";
  }
  if (r.status === "matched") return r.matchType === "fuzzy" ? "transferable" : "direct";
  if (r.status === "partial") return "transferable";
  if (r.status === "to_check") return "unknown";
  return "missing";
}

export function mapRequirements(cv: CVData, jobDescription: string): MappedRequirement[] {
  try {
    const analysis = runDeterministicAnalysis(cv, jobDescription);
    return analysis.requirements.map((r) => ({
      name: r.months?.subject ? `${r.years?.required}+ years · ${r.months.subject}` : r.category === "experience" ? `${r.years?.required}+ years of experience` : r.name,
      mandatory: r.importance !== "optional",
      kind: kindOf(r),
      cv: r.cvEvidence.slice(0, 2).map((e) => ({ location: e.location, excerpt: e.excerpt })),
      posting: r.jdEvidence,
    }));
  } catch {
    return [];
  }
}

const LIMIT = 14;

/** Prompt block. Compact on purpose (small free-tier quotas). */
export function evidenceMapPromptBlock(cv: CVData, jobDescription: string): string {
  const reqs = mapRequirements(cv, jobDescription);
  if (reqs.length === 0) return "";
  const line = (r: MappedRequirement) => {
    const ref = r.cv[0] ? ` ← CV ${r.cv[0].location}: "${r.cv[0].excerpt.slice(0, 110)}"` : "";
    return `  - [${r.kind.toUpperCase()}] ${r.name}${ref}`;
  };
  const mandatory = reqs.filter((r) => r.mandatory).slice(0, LIMIT);
  const preferred = reqs.filter((r) => !r.mandatory).slice(0, Math.max(4, LIMIT - mandatory.length));
  return `## REQUIREMENT EVIDENCE MAP (computed from the posting and the CV — posting requirements are NOT candidate facts)
Legend: DIRECT = the CV states it · TRANSFERABLE = related CV evidence, present it honestly as such · MISSING = not in the CV, never claim it · UNKNOWN = the CV cannot prove or disprove it (e.g. imprecise dates, or a line nobody could check), do not assert it.
- Mandatory:
${mandatory.map(line).join("\n") || "  - (none detected)"}
- Preferred:
${preferred.map(line).join("\n") || "  - (none detected)"}
Lead with the strongest DIRECT evidence. Keep the candidate's actual level of ownership (contributed ≠ led).`;
}
