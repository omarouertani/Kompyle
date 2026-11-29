"use client";

import { useTranslations } from "next-intl";
import type { ATSReport } from "@/types/cv";
import type {
  CvSectionKey,
  HybridATSAnalysis,
  HybridRecommendation,
  HybridRequirement,
  RequirementStatus,
} from "@/lib/ats/types";
import { HYBRID_SCORING } from "@/lib/ats/config";
import { cn } from "@/lib/utils";
import { Dot, Empty, Panel, PanelHeader, Tag } from "./ats-ui";
import { cssVarForScore } from "./ats-utils";

type T = ReturnType<typeof useTranslations<"ATS">>;

export function cssVarForRequirement(status: RequirementStatus): string {
  if (status === "matched") return "var(--ats-excellent)";
  if (status === "partial" || status === "contextual") return "var(--ats-warning)";
  if (status === "missing") return "var(--ats-poor)";
  return "var(--muted-foreground)";
}

function requirementName(r: HybridRequirement, t: T): string {
  return r.category === "experience" && r.years ? t("req_experience_name", { years: String(r.years.required) }) : r.name;
}

// ─── Partial-analysis banner ──────────────────────────────────────────────

export function ATSPartialBanner({ analysis }: { analysis: HybridATSAnalysis }) {
  const t = useTranslations("ATS");
  if (analysis.complete) return null;
  const { deterministic, ai } = analysis.engines;
  const message =
    deterministic.status !== "ok"
      ? t("partial_det_failed")
      : ai.status === "skipped"
        ? t("partial_ai_skipped")
        : t("partial_ai_failed");
  return (
    <div role="status" className="rounded-xl border border-[color-mix(in_oklab,var(--ats-warning)_45%,transparent)] bg-[color-mix(in_oklab,var(--ats-warning)_8%,transparent)] px-4 py-3">
      <p className="text-sm font-semibold text-foreground">{t("partial_title")}</p>
      <p className="text-sm text-muted-foreground">{message}</p>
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
  { key: "readability", label: "score_readability", desc: "score_readability_desc" },
] as const;

export function ATSScoreGrid({ analysis }: { analysis: HybridATSAnalysis }) {
  const t = useTranslations("ATS");
  return (
    <div className="grid grid-cols-1 gap-x-8 gap-y-4 sm:grid-cols-2 xl:grid-cols-3">
      {SCORE_ROWS.map((row, i) => (
        <ScoreBar key={row.key} label={t(row.label)} desc={t(row.desc)} value={analysis.scores[row.key]} index={i} na={t("score_na")} />
      ))}
    </div>
  );
}

function ScoreBar({ label, desc, value, index, na }: { label: string; desc: string; value: number | null; index: number; na: string }) {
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
            className="motion-grow h-full rounded-full"
            style={{ width: `${clamped}%`, backgroundColor: cssVarForScore(clamped), "--i": index + 2 } as React.CSSProperties}
          />
        )}
      </div>
      <p className="text-[11px] leading-snug text-muted-foreground">{desc}</p>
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
        <p className="text-[11px]">{t("methodology_version", { version: String(analysis.methodologyVersion) })}</p>
      </div>
    </details>
  );
}

// ─── Requirements ─────────────────────────────────────────────────────────

export function ATSRequirementsPanel({ analysis }: { analysis: HybridATSAnalysis }) {
  const t = useTranslations("ATS");
  const reqs = analysis.requirements;
  const missing = reqs.filter((r) => r.status === "missing" || r.status === "unverified");
  const partial = reqs.filter((r) => r.status === "partial" || r.status === "contextual");
  const matched = reqs.filter((r) => r.status === "matched");
  return (
    <Panel>
      <PanelHeader title={t("requirements_title")} meta={t("requirements_meta", { matched: String(matched.length), total: String(reqs.length) })} />
      <div className="flex flex-col gap-6">
        <RequirementGroup title={t("group_missing")} color="var(--ats-poor)" items={missing} empty={t("group_missing_empty")} />
        <RequirementGroup title={t("group_partial")} color="var(--ats-warning)" items={partial} empty={t("group_partial_empty")} />
        <RequirementGroup title={t("group_matched")} color="var(--ats-excellent)" items={matched} empty={t("group_matched_empty")} />
      </div>
    </Panel>
  );
}

function RequirementGroup({ title, color, items, empty }: { title: string; color: string; items: HybridRequirement[]; empty: string }) {
  return (
    <div className="flex flex-col gap-2">
      <div className="flex items-center gap-2 text-[13px] font-medium text-foreground">
        <Dot color={color} />
        {title}
        <span className="tabular-nums text-muted-foreground">{items.length}</span>
      </div>
      {items.length === 0 ? <Empty>{empty}</Empty> : <ul className="flex flex-col divide-y divide-border rounded-lg border border-border/70">{items.map((r) => <RequirementRow key={r.id} r={r} />)}</ul>}
    </div>
  );
}

function RequirementRow({ r }: { r: HybridRequirement }) {
  const t = useTranslations("ATS");
  const color = cssVarForRequirement(r.status);
  return (
    <li>
      <details className="group">
        <summary className="flex cursor-pointer list-none flex-wrap items-center gap-x-2 gap-y-1 px-3 py-2 text-sm [&::-webkit-details-marker]:hidden">
          <Dot color={color} />
          <span className="font-medium text-foreground">{requirementName(r, t)}</span>
          <Tag color={r.importance === "critical" ? "var(--ats-poor)" : undefined}>{t(`importance_${r.importance}`)}</Tag>
          <Tag>{t(`category_${r.category}`)}</Tag>
          <span className="ml-auto text-xs" style={{ color }}>{t(`status_req_${r.status}`)}</span>
        </summary>
        <div className="flex flex-col gap-2 border-t border-border/60 bg-muted/30 px-3 py-2.5 text-xs leading-relaxed">
          <p className="text-muted-foreground">
            {t(`match_${r.matchType}`)} · {t(`confidence_${r.confidence}`)}
            {r.years && <> · {t("req_experience_detail", { years: String(r.years.candidate) })}</>}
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
    </li>
  );
}

function EvidenceBlock({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex flex-col gap-0.5">
      <span className="text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">{label}</span>
      <div>{children}</div>
    </div>
  );
}

// ─── Recommendations ──────────────────────────────────────────────────────

const PRIORITY_COLOR = { high: "var(--ats-poor)", medium: "var(--ats-warning)", low: "var(--ats-good)" } as const;

export function recommendationText(rec: HybridRecommendation, t: T): string {
  if (rec.kind === "ai") return rec.text ?? "";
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
                <span className="text-foreground/90">{recommendationText(rec, t)}</span>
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
