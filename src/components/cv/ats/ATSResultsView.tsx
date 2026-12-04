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
 *   1. score hybride, verdict, scores séparés et méthodologie
 *   2. exigences de l'offre avec preuves (manquantes d'abord)
 *   3. recommandations priorisées et points forts (IA)
 *   4. retour section par section (IA)
 * La couleur ne porte que le sens (niveau d'un score, statut) ; pas d'icônes.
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

      {/* 1 · Score hybride, verdict, scores séparés */}
      <div>
        <Panel className="flex flex-col gap-6">
          <div className="flex flex-col items-center gap-6 sm:flex-row sm:items-center sm:gap-8">
            <ATSScoreChart score={score} />
            <div className="flex min-w-0 flex-col gap-2 text-center sm:text-left">
              <Eyebrow>{t("hybrid_score_caption")}</Eyebrow>
              <div className="font-serif text-2xl font-bold leading-tight" style={{ color: scoreColor }}>
                {label}
              </div>
              <p className="max-w-2xl text-sm leading-relaxed text-foreground/85">{summary}</p>
            </div>
          </div>

          <div className="flex flex-col gap-4 border-t border-border pt-5">
            <ATSScoreGrid analysis={hybrid} />
            <ATSMethodology analysis={hybrid} report={report} />
          </div>
        </Panel>
      </div>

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
