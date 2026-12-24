"use client";

import { useTranslations } from "next-intl";
import type { ATSEngineError, ATSReport } from "@/types/cv";
import type { HybridATSAnalysis } from "@/lib/ats/types";
import { ATSScoreChart } from "./ATSScoreChart";
import { cssVarForScore, cssVarForStatus, toneForScore } from "./ats-utils";
import { Dot, Empty, Eyebrow, Panel, PanelHeader } from "./ats-ui";
import { HYBRID_SCORING } from "@/lib/ats/config";
import { ATSMethodology, ATSPartialBanner, ATSRecommendationsPanel, ATSRequirementsPanel, ATSScoreGrid, type RequirementAnswers } from "./ATSHybridPanels";

interface ATSResultsViewProps {
  actions?: React.ReactNode;
  /** Existing AI audit — null when the AI engine failed or was skipped. */
  report: ATSReport | null;
  /** Hybrid analysis (deterministic engine + AI, reconciled). */
  hybrid: HybridATSAnalysis;
  /** Why the AI engine failed while the deterministic report is shown. */
  aiError?: ATSEngineError | null;
  onRetry?: () => void;
  onOpenKeys?: () => void;
  /** What the user said about the "to check" requirements (kept by the parent, shared with the adaptation). */
  answers: RequirementAnswers;
}

/**
 * Rapport ATS hybride sur une seule page, du plus important au plus détaillé :
 * Résumé, exigences avec preuves et recommandations, puis détail du score.
 */
export function ATSResultsView({ actions, report, hybrid, aiError, onRetry, onOpenKeys, answers }: ATSResultsViewProps) {
  const t = useTranslations("ATS");
  // Null: too little of the posting could be judged. No other number replaces it.
  const score = hybrid.scores.hybrid;
  const scoreColor = cssVarForScore(score ?? 0);
  const reading = hybrid.scores.readingCoverage;
  const matched = hybrid.requirements.filter((r) => r.status === "matched").length;
  // Le libellé de l'IA décrit son propre score ; il ne suit plus le score hybride affiché.
  const label = score === null ? null : t(`tone_${toneForScore(score)}`);
  const summary = report?.summary ?? t("hybrid_summary_det", { matched: String(matched), total: String(hybrid.requirements.length) });

  return (
    <div className="flex flex-col gap-4">
      <Panel>
        <Eyebrow>{t(report ? "hybrid_score_caption" : "local_score_caption")}</Eyebrow>
        {score === null ? (
          <div className="mt-2 mb-3">
            <p className="text-2xl font-semibold tracking-tight text-balance">{t("score_withheld_title")}</p>
            <p className="mt-1 text-sm leading-relaxed text-muted-foreground text-pretty">
              {reading === null
                ? t("score_withheld_nothing")
                : t("score_withheld_body", { reading: String(reading), min: String(HYBRID_SCORING.minReadingCoverage) })}
            </p>
          </div>
        ) : (
          <>
            <div className="mt-2 flex flex-wrap items-baseline gap-x-4 gap-y-1">
              <span className="text-4xl font-semibold tracking-tight tabular-nums">
                {score}<span className="text-lg font-medium text-muted-foreground">/100</span>
              </span>
              <span className="text-sm font-semibold" style={{ color: scoreColor }}>{label}</span>
              {reading !== null && (
                <span className="text-xs tabular-nums text-muted-foreground" title={t("reading_coverage_hint")}>{t("reading_coverage", { value: String(reading) })}</span>
              )}
            </div>
            <div aria-hidden className="my-3 h-1.5 overflow-hidden rounded-full bg-muted">
              <div className="h-full rounded-full" style={{ backgroundColor: scoreColor, width: Math.min(100, Math.max(0, score)) + "%" }} />
            </div>
          </>
        )}
        <p className="text-sm leading-relaxed text-foreground">{summary}</p>
        {report && <p className="mt-2 text-sm font-medium">{t("requirements_meta", { matched: String(matched), total: String(hybrid.requirements.length) })}</p>}
        {score !== null && <p className="mt-2 text-[13px] leading-relaxed text-muted-foreground">{t("score_explanation")}</p>}
      </Panel>

      {actions}
      <ATSPartialBanner analysis={hybrid} aiError={aiError} onRetry={onRetry} onOpenKeys={onOpenKeys} />

      {/* 2 · Exigences avec preuves */}
      <div>
        <ATSRequirementsPanel analysis={hybrid} answers={answers} />
      </div>

      {/* 3 · Recommandations priorisées + points forts (IA) */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-[3fr_2fr]">
        <ATSRecommendationsPanel analysis={hybrid} />
        <Panel>
          <PanelHeader title={t("strengths_title")} meta={t("strengths_subtitle")} />
          {!report || report.strengths.length === 0 ? (
            <Empty>{t("strengths_empty")}</Empty>
          ) : (
            <ul className="flex flex-col gap-2.5">
              {report.strengths.map((item, i) => (
                <li key={i} className="flex items-start gap-2.5 text-sm leading-relaxed text-foreground/90">
                  <Dot color="var(--ats-excellent)" className="mt-[0.55em]" />
                  {item}
                </li>
              ))}
            </ul>
          )}
        </Panel>
      </div>

      <details className="rounded-lg border border-divider bg-elevated">
        <summary className="cursor-pointer rounded-md px-4 py-3 text-sm font-semibold">
          {t("score_details")}
        </summary>
        <div className="flex flex-col gap-4 border-t border-divider p-4">
          {score !== null && <div className="flex justify-center"><ATSScoreChart score={score} /></div>}
          <ATSScoreGrid analysis={hybrid} />
          <ATSMethodology analysis={hybrid} report={report} />
        </div>
      </details>

      {/* 4 · Sections (IA) */}
      {report && (
        <div>
          <Panel>
            <PanelHeader title={t("ai_section_feedback_title")} />
            {report.sectionFeedback.length === 0 ? (
              <Empty>{t("sections_empty")}</Empty>
            ) : (
              <ul className="flex flex-col divide-y divide-border">
                {report.sectionFeedback.map((s, i) => (
                  <li key={`${s.section}-${i}`} className="flex flex-col gap-1 py-3 first:pt-0 last:pb-0">
                    <div className="flex items-center justify-between gap-3">
                      <span className="text-sm font-semibold text-foreground">{s.section}</span>
                      <span className="flex shrink-0 items-center gap-1.5 text-xs font-medium text-muted-foreground">
                        <Dot color={cssVarForStatus(s.status)} />
                        {t(`status_${s.status}`)}
                      </span>
                    </div>
                    <p className="text-sm leading-relaxed text-muted-foreground">{s.feedback}</p>
                  </li>
                ))}
              </ul>
            )}
          </Panel>
        </div>
      )}
    </div>
  );
}
