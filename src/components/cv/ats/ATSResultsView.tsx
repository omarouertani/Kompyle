"use client";

import { useTranslations } from "next-intl";
import type { ATSEngineError, ATSReport } from "@/types/cv";
import type { HybridATSAnalysis } from "@/lib/ats/types";
import { ATSScoreChart } from "./ATSScoreChart";
import { cssVarForScore, cssVarForStatus, toneForScore } from "./ats-utils";
import { Dot, Empty, Eyebrow, Panel, PanelHeader } from "./ats-ui";
import { ATSMethodology, ATSPartialBanner, ATSRecommendationsPanel, ATSRequirementsPanel, ATSScoreGrid } from "./ATSHybridPanels";

interface ATSResultsViewProps {
  /** Existing AI audit — null when the AI engine failed or was skipped. */
  report: ATSReport | null;
  /** Hybrid analysis (deterministic engine + AI, reconciled). */
  hybrid: HybridATSAnalysis;
  /** Why the AI engine failed while the deterministic report is shown. */
  aiError?: ATSEngineError | null;
  onRetry?: () => void;
  onOpenKeys?: () => void;
}

/**
 * Rapport ATS hybride sur une seule page, du plus important au plus détaillé :
 * Résumé, exigences avec preuves et recommandations, puis détail du score.
 */
export function ATSResultsView({ report, hybrid, aiError, onRetry, onOpenKeys }: ATSResultsViewProps) {
  const t = useTranslations("ATS");
  const score = hybrid.scores.hybrid ?? report?.overallScore ?? 0;
  const scoreColor = cssVarForScore(score);
  const matched = hybrid.requirements.filter((r) => r.status === "matched").length;
  // Le libellé de l'IA décrit son propre score ; il ne suit plus le score hybride affiché.
  const label = t(`tone_${toneForScore(score)}`);
  const summary = report?.summary ?? t("hybrid_summary_det", { matched: String(matched), total: String(hybrid.requirements.length) });

  return (
    <div className="flex flex-col gap-4">
      <ATSPartialBanner analysis={hybrid} aiError={aiError} onRetry={onRetry} onOpenKeys={onOpenKeys} />

      <Panel className="flex items-start gap-4">
        <div className="min-w-0 flex-1">
          <Eyebrow>{t(report ? "hybrid_score_caption" : "local_score_caption")}</Eyebrow>
          <p className="mt-1 text-sm leading-relaxed text-foreground">{summary}</p>
          <p className="mt-2 text-xs leading-relaxed text-muted-foreground">{t("score_explanation")}</p>
        </div>
        <span className="shrink-0 text-sm font-semibold tabular-nums" style={{ color: scoreColor }}>
          {score}/100 · {label}
        </span>
      </Panel>

      {/* 2 · Exigences avec preuves */}
      <div>
        <ATSRequirementsPanel analysis={hybrid} />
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
          <div className="flex justify-center"><ATSScoreChart score={score} /></div>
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
