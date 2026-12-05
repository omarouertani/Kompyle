"use client";

import { useRef } from "react";
import { useLocale, useTranslations } from "next-intl";
import { ExternalLink, Sparkles, X } from "@/components/icons";
import { Button } from "@/components/ui/button";
import { useDismiss } from "@/hooks/use-dismiss";
import { RELEASE_MANIFEST, pickLocale } from "@/lib/release";
import { releaseNotesUrl, type OnboardingPlan } from "@/lib/onboarding";

/**
 * "What's new" after a feature update: one small card in the bottom-left
 * corner (never over the Export button or the Assistant composer) with up to
 * three highlights and a link to the full release notes. It is stored as seen
 * before it appears (OnboardingTour), so it shows once, whatever the user does.
 */
export function WhatsNewNotice({ plan, onClose }: { plan: Extract<OnboardingPlan, { kind: "whats-new" }>; onClose: () => void }) {
  const t = useTranslations("Tour");
  const locale = useLocale();
  const ref = useRef<HTMLElement>(null);
  useDismiss(true, onClose, ref);

  return (
    <section
      ref={ref}
      role="dialog"
      aria-modal="false"
      aria-labelledby="whats-new-title"
      data-tour="whats-new"
      className="popover-surface fixed bottom-4 left-4 z-50 w-[min(360px,calc(100vw-2rem))] rounded-lg p-4 text-sm"
    >
      <div className="flex items-start gap-2.5">
        <Sparkles size={16} className="mt-0.5 shrink-0 text-primary" aria-hidden />
        <h2 id="whats-new-title" className="min-w-0 flex-1 text-[15px] font-semibold leading-snug text-foreground">
          {t("whats_new_title", { version: plan.version })}
        </h2>
        <Button variant="ghost" size="icon" className="-mr-1.5 -mt-1 size-7 text-muted-foreground" onClick={onClose} aria-label={t("whats_new_dismiss")} title={t("whats_new_dismiss")}>
          <X size={14} />
        </Button>
      </div>
      <ul className="mt-2.5 space-y-1.5 pl-[26px] text-muted-foreground">
        {plan.highlights.map((f) => (
          <li key={f.id} className="list-disc marker:text-primary">
            <span className="text-foreground">{pickLocale(f.title, locale)}</span>
          </li>
        ))}
        {plan.more > 0 && <li className="list-none text-xs">{t("whats_new_more", { count: plan.more })}</li>}
      </ul>
      <div className="mt-3.5 flex items-center justify-between gap-2 pl-[26px]">
        <a
          href={releaseNotesUrl(RELEASE_MANIFEST.repository, plan.version)}
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex items-center gap-1 rounded-sm text-xs font-medium text-primary underline-offset-2 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          {t("whats_new_notes")}
          <ExternalLink size={12} aria-hidden />
        </a>
        <Button size="sm" className="h-7 px-3 text-xs" onClick={onClose}>
          {t("whats_new_ok")}
        </Button>
      </div>
    </section>
  );
}
