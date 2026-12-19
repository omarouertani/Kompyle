"use client";

import { useTranslations } from "next-intl";
import { ArrowRight, Check, X } from "@/components/icons";
import { IconButton } from "@/components/ui/icon-button";
import { updateGettingStarted } from "@/lib/getting-started";
import { cn } from "@/lib/utils";

export interface GettingStartedStep {
  id: "cv" | "ats" | "export" | "application";
  done: boolean;
  onSelect: () => void;
}

/** Optional checklist on Home. Steps tick themselves; the card can be dismissed and hides once all are done. */
export function GettingStarted({ steps }: { steps: GettingStartedStep[] }) {
  const t = useTranslations("GettingStarted");
  const done = steps.filter((step) => step.done).length;
  const remaining = steps.filter((step) => !step.done);
  const compact = done >= 2;
  return (
    <section aria-labelledby="getting-started-title" className={cn("rounded-xl bg-panel p-4", compact && "py-3")}>
      <div className="flex items-center justify-between gap-3">
        <div className={cn(compact && "flex flex-wrap items-baseline gap-x-3")}>
          <h2 id="getting-started-title" className="text-[15px] font-semibold tracking-tight">{t("title")}</h2>
          <p className="mt-0.5 text-sm text-muted-foreground">{t("progress", { done, total: steps.length })}</p>
        </div>
        <IconButton label={t("dismiss")} onClick={() => updateGettingStarted({ dismissed: true })}>
          <X />
        </IconButton>
      </div>
      {!compact && <div className="mt-3 h-1 overflow-hidden rounded-full bg-muted" aria-hidden>
        <div className="h-full rounded-full bg-primary transition-[width] duration-(--motion-slow)" style={{ width: `${(done / steps.length) * 100}%` }} />
      </div>}
      <ol className={cn("flex flex-col gap-0.5", !compact && "mt-3")}>
        {(compact ? remaining : steps).map((step) => (
          <li key={step.id}>
            <button type="button" onClick={step.onSelect}
              className="group flex w-full items-center gap-3 rounded-md px-2 py-2 text-left text-sm hover:bg-muted">
              <span aria-hidden className={cn("flex size-5 shrink-0 items-center justify-center rounded-full border",
                step.done ? "border-primary bg-primary text-primary-foreground" : "border-border-strong")}>
                {step.done && <Check size={12} strokeWidth={3} />}
              </span>
              <span className={cn("min-w-0 flex-1", step.done && "text-muted-foreground line-through decoration-1")}>
                {t(`steps.${step.id}`)}
                <span className="sr-only"> · {t(step.done ? "done" : "todo")}</span>
              </span>
              {!step.done && <ArrowRight size={14} className="shrink-0 text-muted-foreground group-hover:text-foreground" aria-hidden />}
            </button>
          </li>
        ))}
      </ol>
    </section>
  );
}
