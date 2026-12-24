"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import type { ATSEngineError, ATSReport, CVData } from "@/types/cv";
import { KeyRound, RotateCcw } from "@/components/icons";
import { Button } from "@/components/ui/button";
import { ErrorDetails } from "@/components/ui/error-details";
import { useErrorText } from "@/hooks/use-error-text";
import { ApiError, type ApiErrorCode } from "@/lib/api-error";
import type {
  CvSectionKey,
  HybridATSAnalysis,
  HybridRecommendation,
  HybridRequirement,
  RequirementStatus,
} from "@/lib/ats/types";
import { HYBRID_SCORING } from "@/lib/ats/config";
import { cn } from "@/lib/utils";
import { useFormatMonths } from "@/lib/format-duration";
import { Dot, Empty, Panel, PanelHeader, Tag } from "./ats-ui";
import { ATSProofForm } from "./ATSProofForm";
import { cssVarForScore } from "./ats-utils";

type T = ReturnType<typeof useTranslations<"ATS">>;

export function cssVarForRequirement(status: RequirementStatus): string {
  if (status === "matched") return "var(--ats-excellent)";
  if (status === "partial" || status === "contextual") return "var(--ats-warning)";
  if (status === "missing") return "var(--ats-poor)";
  return "var(--muted-foreground)";
}

/** What the user said about unproven requirements, by id. An answer never edits the CV nor the score. */
export interface RequirementAnswers {
  has: ReadonlySet<string>;
  lacks: ReadonlySet<string>;
  /** Absent when the report no longer matches the CV or the posting. */
  onAnswer?: (id: string, answer: "has" | "lacks") => void;
  /** CV the proof is added to. */
  cv: CVData;
  /** Requirements the user just wrote a proof for. */
  added: ReadonlySet<string>;
  onAddProof: (id: string, cv: CVData) => void;
  onForget?: () => void;
}

function requirementName(r: HybridRequirement, t: T): string {
  if (r.category !== "experience" || !r.years) return r.name;
  return r.months?.subject
    ? t("req_experience_scoped_name", { years: String(r.years.required), subject: r.months.subject })
    : t("req_experience_name", { years: String(r.years.required) });
}

// ─── Partial-analysis banner ──────────────────────────────────────────────

/**
 * Says why the report is partial, telling apart "no AI by choice", "no AI key"
 * and an AI engine failure (named provider, actionable next step). The
 * deterministic report stays usable below it.
 */
export function ATSPartialBanner({
  analysis,
  aiError,
  onRetry,
  onOpenKeys,
}: {
  analysis: HybridATSAnalysis;
  aiError?: ATSEngineError | null;
  onRetry?: () => void;
  onOpenKeys?: () => void;
}) {
  const t = useTranslations("ATS");
  const describe = useErrorText();
  if (analysis.complete) return null;
  const { deterministic, ai } = analysis.engines;

  let message: string;
  let failure: ReturnType<typeof describe> | null = null;
  let keyAction = false;
  if (deterministic.status !== "ok") {
    message = t("partial_det_failed");
  } else if (ai.status === "skipped") {
    keyAction = ai.reason === "missing_key";
    message = keyAction ? t("partial_ai_no_key") : t("partial_ai_skipped");
  } else {
    const code = (aiError?.code ?? ai.reason ?? "ai_failed") as ApiErrorCode;
    failure = describe(
      new ApiError(code, {
        provider: aiError?.provider,
        model: aiError?.model,
        retryAfterSeconds: aiError?.retryAfterSeconds,
        failures: aiError?.failures,
        details: Array.isArray(aiError?.details) ? aiError.details : undefined,
      }),
    );
    message = t("partial_ai_failed_reason", { reason: failure.message });
    keyAction = failure.action === "check_key";
  }

  return (
    <div role="note" className="flex flex-col gap-2 rounded-lg border border-[color-mix(in_oklab,var(--ats-warning)_45%,transparent)] bg-[color-mix(in_oklab,var(--ats-warning)_8%,transparent)] px-4 py-3">
      <div>
        <p className="text-sm font-semibold text-foreground">{t("partial_title")}</p>
        <p className="text-sm text-muted-foreground">{message}</p>
      </div>
      {(keyAction && onOpenKeys) || (failure && failure.action !== "none" && failure.action !== "check_key" && onRetry) ? (
        <div className="flex flex-wrap gap-2">
          {keyAction && onOpenKeys && (
            <Button variant="outline" size="sm" className="h-7 gap-1.5 px-2.5 text-xs" onClick={onOpenKeys}>
              <KeyRound size={13} />
              {failure?.actionLabel ?? t("partial_add_key")}
            </Button>
          )}
          {failure && failure.action !== "none" && failure.action !== "check_key" && onRetry && (
            <Button variant="outline" size="sm" className="h-7 gap-1.5 px-2.5 text-xs" onClick={onRetry}>
              <RotateCcw size={13} />
              {t("partial_retry_ai")}
            </Button>
          )}
        </div>
      ) : null}
      {failure && <ErrorDetails lines={failure.details} />}
    </div>
  );
}

// ─── Scores ───────────────────────────────────────────────────────────────

const SCORE_ROWS = [
  { key: "hybrid", label: "score_hybrid", desc: "score_hybrid_desc" },
  { key: "deterministic", label: "score_deterministic", desc: "score_deterministic_desc" },
  { key: "ai", label: "score_ai", desc: "score_ai_desc" },
  { key: "requirementCoverage", label: "score_requirements", desc: "score_requirements_desc" },
  { key: "keywordCoverage", label: "score_keywords", desc: "score_keywords_desc" },
  { key: "readingCoverage", label: "score_reading", desc: "score_reading_desc" },
  { key: "readability", label: "score_readability", desc: "score_readability_desc" },
] as const;

export function ATSScoreGrid({ analysis }: { analysis: HybridATSAnalysis }) {
  const t = useTranslations("ATS");
  return (
    <div className="grid grid-cols-1 gap-x-8 gap-y-4 sm:grid-cols-2 xl:grid-cols-3">
      {SCORE_ROWS.map((row) => (
        <ScoreBar key={row.key} label={t(row.label)} desc={t(row.desc)} value={analysis.scores[row.key]} na={t("score_na")} />
      ))}
    </div>
  );
}

function ScoreBar({ label, desc, value, na }: { label: string; desc: string; value: number | null; na: string }) {
  const clamped = value === null ? 0 : Math.max(0, Math.min(100, Math.round(value)));
  return (
    <div className="flex flex-col gap-1.5">
      <div className="flex items-baseline justify-between gap-2">
        <span className="text-[13px] font-medium text-foreground">{label}</span>
        <span className="text-sm font-semibold tabular-nums text-foreground">{value === null ? na : clamped}</span>
      </div>
      <div className="h-1.5 overflow-hidden rounded-full bg-muted">
        {value !== null && (
          <div
            className="h-full rounded-full"
            style={{ width: `${clamped}%`, backgroundColor: cssVarForScore(clamped) }}
          />
        )}
      </div>
      <p className="text-xs leading-snug text-muted-foreground">{desc}</p>
    </div>
  );
}

export function ATSMethodology({ analysis, report }: { analysis: HybridATSAnalysis; report: ATSReport | null }) {
  const t = useTranslations("ATS");
  const componentLabel = { requirements: t("component_requirements"), readability: t("component_readability"), ai: t("component_ai") };
  return (
    <details className="group rounded-lg border border-border/70 px-4 py-3 text-sm">
      <summary className="cursor-pointer select-none font-medium text-foreground marker:text-muted-foreground">{t("methodology_title")}</summary>
      <div className="mt-3 flex flex-col gap-3 text-muted-foreground">
        <p className="leading-relaxed">{t("methodology_intro")}</p>
        {analysis.components.length > 0 && (
          <ul className="flex flex-col gap-1 tabular-nums">
            {analysis.components.map((c) => (
              <li key={c.id}>
                {t("methodology_component", {
                  label: componentLabel[c.id],
                  value: String(c.value),
                  weight: String(Math.round(c.weight * 100)),
                  contribution: String(c.contribution),
                })}
              </li>
            ))}
          </ul>
        )}
        {analysis.caps.map((cap) => (
          <p key={cap.id}>
            {cap.id === "ai_uplift"
              ? t("cap_ai_uplift", { points: String(HYBRID_SCORING.maxAiUplift), before: String(cap.before), limit: String(cap.limit) })
              : t("cap_critical_missing", { count: cap.count ?? 0, before: String(cap.before), limit: String(cap.limit) })}
          </p>
        ))}
        {analysis.conflicts.length > 0 && (
          <div className="flex flex-col gap-1">
            <p>{t("methodology_conflicts", { count: analysis.conflicts.length })}</p>
            <ul className="flex flex-col gap-0.5 pl-3">
              {analysis.conflicts.map((c, i) => (
                <li key={`${c.kind}-${c.requirement}-${i}`} className="text-xs">
                  <span className="font-medium text-foreground">{c.requirement}</span> — {t(`conflict_${c.kind}`)}
                </li>
              ))}
            </ul>
          </div>
        )}
        {report && (
          <p className="text-xs tabular-nums">
            {t("methodology_ai_subscores")} — {t("sub_keywords")} {report.subScores.keywords} · {t("sub_skills")} {report.subScores.skills} · {t("sub_experience")} {report.subScores.experience} · {t("sub_formatting")} {report.subScores.formatting}
          </p>
        )}
        <p className="text-xs leading-relaxed">{t("methodology_esco")}</p>
        <p className="text-xs">{t("methodology_version", { version: String(analysis.methodologyVersion) })}</p>
      </div>
    </details>
  );
}

// ─── Requirements ─────────────────────────────────────────────────────────

export function ATSRequirementsPanel({ analysis, answers }: { analysis: HybridATSAnalysis; answers: RequirementAnswers }) {
  const t = useTranslations("ATS");
  const reqs = analysis.requirements;
  const denied = (r: HybridRequirement) => r.status === "to_check" && answers.lacks.has(r.id);
  const missing = reqs.filter((r) => r.status === "missing" || r.status === "unverified" || denied(r));
  const toCheck = reqs.filter((r) => r.status === "to_check" && !denied(r));
  const partial = reqs.filter((r) => r.status === "partial" || r.status === "contextual");
  const matched = reqs.filter((r) => r.status === "matched");
  const answered = reqs.some((r) => r.status !== "matched" && (answers.has.has(r.id) || answers.lacks.has(r.id)));
  return (
    <Panel>
      <PanelHeader title={t("requirements_title")} meta={t("requirements_meta", { matched: String(matched.length), total: String(reqs.length) })} />
      <div className="flex flex-col gap-6">
        <RequirementGroup title={t("group_missing")} color="var(--ats-poor)" items={missing} empty={t("group_missing_empty")} answers={answers} />
        {toCheck.length > 0 && (
          <RequirementGroup title={t("group_to_check")} hint={t("group_to_check_hint")} color="var(--muted-foreground)" items={toCheck} empty="" answers={answers} />
        )}
        <RequirementGroup title={t("group_partial")} color="var(--ats-warning)" items={partial} empty={t("group_partial_empty")} />
        <RequirementGroup collapsed title={t("group_matched")} color="var(--ats-excellent)" items={matched} empty={t("group_matched_empty")} />
        {answered && answers.onForget && (
          <p className="flex flex-wrap items-center gap-x-2 text-xs text-muted-foreground">
            {t("answers_kept")}
            <Button variant="ghost" size="sm" className="h-6 px-1.5 text-xs" onClick={answers.onForget}>{t("answers_forget")}</Button>
          </p>
        )}
      </div>
    </Panel>
  );
}

function RequirementGroup({ title, hint, color, items, empty, collapsed, answers }: { collapsed?: boolean; title: string; hint?: string; answers?: RequirementAnswers; color: string; items: HybridRequirement[]; empty: string }) {
  const rows = items.length === 0 ? <Empty>{empty}</Empty> : (
    <ul className="flex flex-col divide-y divide-border rounded-lg border border-border/70">
      {items.map(r => <RequirementRow key={r.id} r={r} answers={answers} />)}
    </ul>
  );
  if (collapsed && items.length) return (
    <details>
      <summary className="cursor-pointer py-1 text-[13px] font-medium marker:text-muted-foreground">
        {title} <span className="ml-1 tabular-nums text-muted-foreground">{items.length}</span>
      </summary>
      <div className="mt-2">{rows}</div>
    </details>
  );
  return (
    <div className="flex flex-col gap-2">
      <div className="flex items-center gap-2 text-[13px] font-medium text-foreground">
        <Dot color={color} />
        {title}
        <span className="tabular-nums text-muted-foreground">{items.length}</span>
      </div>
      {hint && <p className="text-xs leading-relaxed text-muted-foreground text-pretty">{hint}</p>}
      {rows}
    </div>
  );
}

function RequirementRow({ r, answers }: { r: HybridRequirement; answers?: RequirementAnswers }) {
  const t = useTranslations("ATS");
  const formatMonths = useFormatMonths();
  const color = cssVarForRequirement(r.status);
  // Years come from the dates of the CV: an answer cannot replace them.
  const answerable = (r.status === "to_check" || r.status === "missing") && r.category !== "experience" && answers?.onAnswer;
  const [proofOpen, setProofOpen] = useState(false);
  const has = !!answers?.has.has(r.id);
  const added = !!answers?.added.has(r.id);
  // A diploma, licence or language is not proven by a sentence in a job.
  const provable = !!answerable && has && !added && (r.category === "skill" || r.category === "keyword");
  return (
    <li className={answerable ? "flex flex-wrap items-start" : undefined}>
      <details className={cn("group", answerable && "min-w-0 flex-[1_1_16rem]")}>
        <summary className="flex cursor-pointer list-none flex-wrap items-center gap-x-2 gap-y-1 px-3 py-2 text-sm [&::-webkit-details-marker]:hidden">
          <Dot color={color} />
          <span className="font-medium text-foreground">{requirementName(r, t)}</span>
          {(r.status === "missing" || r.status === "unverified") &&
            <span className="text-xs font-medium text-primary group-open:hidden">{t("review_evidence")}</span>}
          <Tag color={r.importance === "critical" ? "var(--ats-poor)" : undefined}>{t(`importance_${r.importance}`)}</Tag>
          <Tag>{t(`category_${r.category}`)}</Tag>
          {r.status === "matched" && r.proof
            ? <span className="ml-auto text-xs" style={{ color: r.proof === "proven" ? color : "var(--ats-warning)" }} title={t(`proof_${r.proof}_hint`)}>{t(`proof_${r.proof}`)}</span>
            : <span className="ml-auto text-xs" style={{ color }}>{t(`status_req_${r.status}`)}</span>}
        </summary>
        <div className="flex flex-col gap-2 border-t border-border/60 bg-muted/30 px-3 py-2.5 text-xs leading-relaxed">
          <p className="text-muted-foreground">
            {t(`match_${r.matchType}`)} · {t(`confidence_${r.confidence}`)}
            {r.months ? (
              <>
                {" · "}
                {r.months.state === "no_evidence"
                  ? t("req_experience_no_evidence")
                  : r.months.documented === r.months.upper
                    ? t("req_experience_detail_exact", { duration: formatMonths(r.months.documented) })
                    : t("req_experience_detail_range", { min: formatMonths(r.months.documented), max: formatMonths(r.months.upper) })}
                {" · "}
                {t(`req_experience_state_${r.months.state}`)}
              </>
            ) : (
              r.years && <> · {t("req_experience_detail", { years: String(r.years.candidate) })}</>
            )}
          </p>
          <EvidenceBlock label={t("evidence_cv")}>
            {r.cvEvidence.length === 0 ? (
              <span className="text-muted-foreground">{t("evidence_none")}</span>
            ) : (
              r.cvEvidence.map((e, i) => (
                <span key={i} className="block">
                  <q className="text-foreground/90">{e.excerpt}</q> <span className="text-muted-foreground">— {t(`section_${e.section}`)} · {e.location}</span>
                </span>
              ))
            )}
          </EvidenceBlock>
          {r.jdEvidence && (
            <EvidenceBlock label={t("evidence_jd")}>
              <q className="text-foreground/90">{r.jdEvidence}</q>
            </EvidenceBlock>
          )}
          {r.aiReasoning && <EvidenceBlock label={t("evidence_ai")}>{r.aiReasoning}</EvidenceBlock>}
          {r.conflict && <p className="text-[color:var(--ats-warning)]">{t(`conflict_${r.conflict}`)}</p>}
        </div>
      </details>
      {answerable && (
        <div role="group" aria-label={requirementName(r, t)} className="ml-auto flex shrink-0 gap-1 px-2 py-1">
          {(["has", "lacks"] as const).map((answer) => (
            <Button key={answer} variant="ghost" size="sm" aria-pressed={answers[answer].has(r.id)} onClick={() => { setProofOpen(answer === "has" && !has); answerable(r.id, answer); }}
              className="h-7 px-2 text-xs text-muted-foreground hover:text-foreground aria-pressed:bg-muted aria-pressed:text-foreground">
              {t(`answer_${answer}`)}
            </Button>
          ))}
        </div>
      )}
      {provable && !proofOpen && (
        <Button variant="ghost" size="sm" className="mb-1 ml-2 h-7 px-2 text-xs text-primary" onClick={() => setProofOpen(true)}>{t("proof_form_open")}</Button>
      )}
      {provable && proofOpen && answers && (
        <ATSProofForm name={r.alternatives?.[0] ?? r.name} cv={answers.cv} onCancel={() => setProofOpen(false)} onAdd={(cv) => { setProofOpen(false); answers.onAddProof(r.id, cv); }} />
      )}
      {answerable && added && <p role="status" className="w-full px-3 pb-2 text-xs text-muted-foreground">{t("proof_form_added")}</p>}
    </li>
  );
}

function EvidenceBlock({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex flex-col gap-0.5">
      <span className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">{label}</span>
      <div>{children}</div>
    </div>
  );
}

// ─── Recommendations ──────────────────────────────────────────────────────

const PRIORITY_COLOR = { high: "var(--ats-poor)", medium: "var(--ats-warning)", low: "var(--ats-good)" } as const;

export function recommendationText(rec: HybridRecommendation, t: T, formatMonths?: (m: number) => string): string {
  if (rec.kind === "ai") return rec.text ?? "";
  if (rec.kind === "experience_gap" && formatMonths && typeof rec.params.requiredMonths === "number") {
    const state = String(rec.params.state);
    const values = {
      required: formatMonths(Number(rec.params.requiredMonths)),
      documented: formatMonths(Number(rec.params.months)),
      subject: String(rec.params.subject ?? ""),
    };
    const key = state === "uncertain" || state === "no_evidence" ? "rec_experience_unproven" : "rec_experience_short";
    return t(values.subject ? `${key}_scoped` : key, values);
  }
  if (rec.kind === "readability") return t(`rec_readability_${String(rec.params.check)}` as "rec_readability_has_summary");
  const values = {
    requirement: rec.requirement ?? "",
    evidence: String(rec.params.evidence ?? ""),
    required: String(rec.params.required ?? ""),
    years: String(rec.params.years ?? ""),
    degree: String(rec.params.degree ?? rec.requirement ?? ""),
  };
  return t(`rec_${rec.kind}`, values);
}

export function ATSRecommendationsPanel({ analysis }: { analysis: HybridATSAnalysis }) {
  const t = useTranslations("ATS");
  const formatMonths = useFormatMonths();
  const recs = analysis.recommendations;
  return (
    <Panel>
      <PanelHeader title={t("rec_title")} meta={t("rec_subtitle")} />
      {recs.length === 0 ? (
        <Empty>{t("recommendations_empty")}</Empty>
      ) : (
        <ol className="flex flex-col divide-y divide-border">
          {recs.map((rec, i) => (
            <li key={rec.id} className="flex items-start gap-3 py-3 text-sm leading-relaxed first:pt-0 last:pb-0">
              <span className="mt-0.5 w-5 shrink-0 font-serif text-sm font-bold tabular-nums text-primary">{i + 1}</span>
              <div className="flex min-w-0 flex-1 flex-col gap-1">
                <span className="text-foreground/90">{recommendationText(rec, t, formatMonths)}</span>
                <div className="flex flex-wrap items-center gap-1.5">
                  {rec.importance && (
                    <Tag color={PRIORITY_COLOR[rec.priority]}>
                      <Dot color={PRIORITY_COLOR[rec.priority]} />
                      {t(`importance_${rec.importance}`)}
                    </Tag>
                  )}
                  {rec.source === "ai" && <Tag>{t("rec_ai_badge")}</Tag>}
                  {rec.section && <Tag>{t("rec_where", { section: sectionLabel(rec.section, t) })}</Tag>}
                  {rec.potentialPoints > 0 && <Tag>{t("rec_points", { points: String(rec.potentialPoints) })}</Tag>}
                  {rec.requiresUserInput && (
                    <Tag color="var(--ats-warning)" className="cursor-help">
                      <span title={t("rec_needs_input_hint")}>{t("rec_needs_input")}</span>
                    </Tag>
                  )}
                </div>
                {rec.importance && <span className={cn("text-xs text-muted-foreground")}>{t(`rec_why_${rec.importance}`)}</span>}
              </div>
            </li>
          ))}
        </ol>
      )}
    </Panel>
  );
}

function sectionLabel(section: CvSectionKey, t: T): string {
  return t(`section_${section}`);
}
