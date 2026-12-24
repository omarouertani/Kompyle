import type { ATSReport } from "@/types/cv";
import type { HybridATSAnalysis, HybridRecommendation, HybridRequirement } from "./types";
import type { AdaptationConstraints } from "./adaptation-guard";
import { formatMonthsEn } from "@/lib/experience-evidence";

/**
 * Turns a finished hybrid ATS analysis into the instruction sent to the
 * EXISTING CV editing engine (/api/refine-cv). No new AI call, no new
 * generator: the analysis is reused as-is, and the refine route keeps its own
 * guard-rails (schema validation, years enforcement, id preservation).
 *
 * The instruction separates three kinds of items so the model cannot turn a
 * gap into an invented fact:
 *  1. proven strengths to keep visible,
 *  2. evidence the CV already has but words differently (safe to reword),
 *  3. requirements NOT demonstrated — never to be added unless the user
 *     confirms them in their own instructions.
 */

export interface AdaptationContextInput {
  analysis: HybridATSAnalysis;
  /** Existing AI report, when the AI engine ran (strengths, section feedback, summary). */
  report: ATSReport | null;
  /** Free text typed by the user — the only source of new facts. */
  userInstructions?: string;
  confirmedIds?: ReadonlySet<string>;
}

const MAX_ITEMS = 12;

const label = (r: HybridRequirement) => `${r.alternatives ? "one of " : ""}"${r.name}" (${r.importance}${r.category !== "skill" ? `, ${r.category}` : ""})`;
const where = (r: HybridRequirement) => r.cvEvidence[0]?.location ?? "";

function readabilityLine(rec: HybridRecommendation): string | null {
  switch (rec.params.check) {
    case "has_summary": return "The professional summary is missing or very short: write 2-3 sentences from facts already in the CV.";
    case "quantified_bullets": return "Few experience bullets carry measurable results: surface figures ALREADY present in the CV (never invent numbers).";
    case "bullet_length": return "Some experience bullets are very long: split or tighten them without losing facts.";
    case "dated_experiences": return "Some experiences have no parseable dates: keep existing dates, do not invent any.";
    default: return null;
  }
}

export function canReword(r: HybridRequirement): boolean {
  return r.cvEvidence.length > 0 && (r.status === "contextual" || (r.status === "partial" && r.matchType === "fuzzy"));
}

export function isAdaptationGap(r: HybridRequirement): r is HybridRequirement & { category: Exclude<HybridRequirement["category"], "experience"> } {
  return r.category !== "experience" && r.status !== "matched" && !canReword(r);
}

export function adaptationConstraints(reqs: HybridRequirement[], confirmedIds: ReadonlySet<string>): AdaptationConstraints {
  return {
    blocked: reqs.filter(isAdaptationGap).filter((r) => !confirmedIds.has(r.id))
      .map(({ name, category, jdEvidence, alternatives }) => ({ name: name.slice(0, 500), category, jdEvidence, ...(alternatives ? { alternatives } : {}) })),
    allowedSkills: reqs.filter((r) => (r.category === "skill" || r.category === "keyword") &&
      (canReword(r) || (isAdaptationGap(r) && confirmedIds.has(r.id)))).flatMap((r) => (r.alternatives ?? [r.name]).map((name) => name.slice(0, 500))),
  };
}

export function buildAdaptationInstruction({ analysis, report, userInstructions = "", confirmedIds = new Set() }: AdaptationContextInput): string {
  const reqs = analysis.requirements;
  const matched = reqs.filter((r) => r.status === "matched").slice(0, MAX_ITEMS);
  const reword = reqs.filter(canReword).slice(0, MAX_ITEMS);
  const notDemonstrated = reqs.filter((r) => isAdaptationGap(r) && r.status !== "to_check" && !confirmedIds.has(r.id));
  const unclear = reqs.filter((r) => r.status === "to_check" && !confirmedIds.has(r.id));
  const userConfirmed = reqs.filter((r) => isAdaptationGap(r) && confirmedIds.has(r.id));

  const s = analysis.scores;
  const out: string[] = [];
  out.push(
    "Adapt this CV to the job posting using the hybrid ATS analysis below (deterministic evidence checked against the CV + AI review). " +
      "Stay strictly TRUTHFUL: every statement must be supported by the current CV or by the user's own instructions at the end. " +
      "Never invent skills, tools, years of experience, degrees, certifications, employers, projects, responsibilities or metrics.",
  );
  out.push(
    `## Analysis (context)\nHybrid score ${s.hybrid ?? "n/a"}/100 · requirement coverage ${s.requirementCoverage ?? "n/a"}% · keyword coverage ${s.keywordCoverage ?? "n/a"}%` +
      (analysis.complete ? "" : " · PARTIAL analysis (one engine unavailable)"),
  );

  if (matched.length) {
    out.push(
      "## 1. Proven requirements — keep them and make them easy to find (summary, first bullets, first skills of each group)\n" +
        matched.map((r) => `- ${label(r)} — already in ${where(r) || "the CV"}`).join("\n"),
    );
  }

  if (reword.length) {
    out.push(
      "## 2. Evidence already in the CV — reword it with the posting's exact term (safe: the fact exists)\n" +
        reword
          .map((r) => {
            const ev = r.cvEvidence[0];
            const how = r.matchType === "fuzzy" ? "fix the spelling to" : "use the wording";
            return `- ${how} "${r.name}" where the CV says: "${ev.excerpt}" [${ev.location}]` + (r.aiReasoning ? ` — why: ${r.aiReasoning}` : "");
          })
          .join("\n") +
        "\n- You may also add these exact terms to the matching skills group, since the CV demonstrates them.",
    );
  }

  if (notDemonstrated.length) {
    out.push(
      "## 3. NOT demonstrated in the CV — DO NOT ADD\n" +
        "These requirements are listed only so you know the gaps. They are NOT facts about the candidate. " +
        "Do not add them, imply them, or rename existing items to look like them.\n" +
        notDemonstrated.slice(0, MAX_ITEMS * 2).map((r) => `- ${label(r)}`).join("\n"),
    );
  }

  if (unclear.length) {
    out.push(
      "## 3b. UNCLEAR — not verified, DO NOT CLAIM\n" +
        "Nobody has checked whether the candidate meets these lines. Never state them as facts. " +
        "If the CV already contains related facts, make those facts easier to find, in the CV's own terms.\n" +
        unclear.slice(0, MAX_ITEMS).map((r) => `- ${label(r)}`).join("\n"),
    );
  }

  if (userConfirmed.length) {
    out.push(
      "## 4. Confirmed by the user in their instructions — you may add them, using ONLY the details the user gave\n" +
        userConfirmed.map((r) => `- ${label(r)}`).join("\n"),
    );
  }

  const exp = analysis.experience;
  if (exp) {
    const documented =
      exp.evidence === "none"
        ? "no usable dated roles (unknown, not zero): do not state a total duration"
        : exp.evidence === "exact"
          ? `EXACTLY ${exp.months} months (${formatMonthsEn(exp.months)}) of dated professional experience`
          : `at least ${exp.months} months (${formatMonthsEn(exp.months)}), at most ${exp.upperMonths} months — some dates are imprecise`;
    out.push(
      `## Experience duration (computed from the CV dates as of ${exp.asOf}, in months)\nThe candidate has ${documented}` +
        (exp.requiredMonths ? ` (the posting asks for ${exp.requiredMonths / 12}+ years = ${exp.requiredMonths} months)` : "") +
        ". Never round up, never write more, never derive it from the posting; highlight the most relevant roles instead.",
    );
  }

  const other: string[] = [];
  for (const rec of analysis.recommendations) {
    if (rec.kind === "readability") {
      const line = readabilityLine(rec);
      if (line) other.push(line);
    } else if (rec.kind === "ai" && rec.text) {
      other.push(rec.text);
    }
  }
  if (report?.sectionFeedback?.length) {
    for (const f of report.sectionFeedback) if (f.status !== "good") other.push(`${f.section}: ${f.feedback}`);
  }
  if (other.length) {
    out.push(
      "## Other prioritised improvements (apply only when truthful; skip any that would need a fact from section 3)\n" +
        other.slice(0, MAX_ITEMS).map((t, i) => `${i + 1}. ${t}`).join("\n"),
    );
  }

  out.push(
    "## Editing rules\n" +
      "- Rewrite the professional summary to target this posting using only section 1, 2 and 4 facts.\n" +
      "- Optimise experience bullets: stronger verbs, the posting's vocabulary, existing figures only.\n" +
      "- You may reorder skills within each group (most relevant first) and reorder bullets inside an experience.\n" +
      "- Keep every existing experience, project, education entry and skill (no deletions), the section structure and the CV's language.\n" +
      "- Leave content unrelated to the posting unchanged.",
  );

  const extra = userInstructions.trim();
  if (extra) {
    out.push(`## ADDITIONAL USER INSTRUCTIONS\nApply these instructions within the rules above. A mention in this text does not confirm a gap.\n${extra}`);
  }

  return out.join("\n\n");
}
