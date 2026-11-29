"use client";

import { useTranslations } from "next-intl";
import { Button } from "@/components/ui/button";
import { Reveal } from "@/components/ui/motion";
import { Gauge, ListChecks, ScanText, Search } from "@/components/icons";
import { PRIMARY_OUTLINE } from "@/lib/ui-styles";
import { cn } from "@/lib/utils";

interface ATSEmptyStateProps {
  onStart: () => void;
}

const FEATURES = [
  { n: 1, Icon: Gauge },
  { n: 2, Icon: Search },
  { n: 3, Icon: ListChecks },
] as const;

export function ATSEmptyState({ onStart }: ATSEmptyStateProps) {
  const t = useTranslations("ATS");

  return (
    <div className="mx-auto flex min-h-full w-full max-w-3xl flex-col items-center justify-center gap-8 px-4 py-10 text-center">
      <Reveal className="flex flex-col items-center gap-3">
        <h2 className="font-serif text-3xl font-bold tracking-tight text-foreground text-balance">{t("empty_title")}</h2>
        <p className="max-w-xl text-base leading-relaxed text-muted-foreground text-balance">{t("empty_subtitle")}</p>
      </Reveal>

      {/* CTA seul : le contexte du CV vit dans le badge d'en-tête. */}
      <Reveal index={1}>
        <Button variant="outline" size="lg" className={cn("gap-2 rounded-xl px-6", PRIMARY_OUTLINE)} onClick={onStart}>
          <ScanText size={18} />
          {t("empty_cta")}
        </Button>
      </Reveal>

      <Reveal
        index={2}
        className="grid w-full grid-cols-1 gap-3 text-left sm:grid-cols-3"
      >
        {FEATURES.map(({ n, Icon }) => (
          <div key={n} data-icon-trigger className="flex flex-col gap-2 rounded-xl border border-border/70 bg-card p-5 shadow-sm transition-colors hover:border-primary/30">
            <Icon size={20} strokeWidth={1.75} className="text-primary" />
            <span className="text-sm font-semibold text-foreground">{t(`empty_feature${n}_title`)}</span>
            <p className="text-xs leading-relaxed text-muted-foreground">{t(`empty_feature${n}_desc`)}</p>
          </div>
        ))}
      </Reveal>
    </div>
  );
}
