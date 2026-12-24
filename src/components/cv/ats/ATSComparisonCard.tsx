"use client";

import { useTranslations } from "next-intl";
import { ArrowRight, X } from "@/components/icons";
import { IconButton } from "@/components/ui/icon-button";
import type { ATSComparison, ComparedRequirement } from "@/lib/ats/compare";
import { Dot, Eyebrow, Panel } from "./ats-ui";

const SHOWN = 5;

/** Before and after a change to the CV, for the same posting. */
export function ATSComparisonCard({ comparison, onClose }: { comparison: ATSComparison; onClose: () => void }) {
  const t = useTranslations("ATS");
  const { before, after, gained, lost } = comparison;
  const list = (items: ComparedRequirement[], color: string, title: string) => items.length > 0 && (
    <div className="flex flex-col gap-1">
      <p className="text-[13px] font-medium">{title}</p>
      <ul className="flex flex-col gap-1 text-sm">
        {items.slice(0, SHOWN).map((r) => (
          <li key={r.name} className="flex flex-wrap items-center gap-x-2">
            <Dot color={color} />
            <span className="font-medium">{r.name}</span>
            <span className="text-xs text-muted-foreground">{t("compare_change", { from: t(`compare_state_${r.from}`), to: t(`compare_state_${r.to}`) })}</span>
          </li>
        ))}
      </ul>
      {items.length > SHOWN && <p className="text-xs text-muted-foreground">{t("compare_more", { count: items.length - SHOWN })}</p>}
    </div>
  );
  return (
    <Panel>
      <div role="status" className="flex flex-col gap-3">
        <div className="flex items-start justify-between gap-2">
          <Eyebrow>{t("compare_title")}</Eyebrow>
          <IconButton label={t("compare_close")} onClick={onClose}><X size={14} /></IconButton>
        </div>
        {before !== null && after !== null ? (
          <p className="flex items-center gap-2 text-2xl font-semibold tabular-nums">
            {before}<ArrowRight size={18} aria-label={t("compare_to")} className="text-muted-foreground" />{after}
            <span className="text-sm font-medium text-muted-foreground">/100</span>
          </p>
        ) : <p className="text-sm text-muted-foreground">{t("compare_no_score")}</p>}
        {!gained.length && !lost.length && <p className="text-sm text-muted-foreground">{t("compare_same")}</p>}
        {list(gained, "var(--ats-excellent)", t("compare_gained", { count: gained.length }))}
        {list(lost, "var(--ats-poor)", t("compare_lost", { count: lost.length }))}
        <p className="text-xs leading-relaxed text-muted-foreground text-pretty">{t("compare_hint")}</p>
      </div>
    </Panel>
  );
}
