"use client";

import { useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import { Briefcase, CalendarDays, CircleCheck, Handshake } from "@/components/icons";
import { Button } from "@/components/ui/button";
import { trackingStats } from "@/lib/application-tracking";
import type { Application } from "@/lib/applications";
import { cn } from "@/lib/utils";
import { stageColor } from "./ApplicationBoard";

export function ApplicationStats({ items, today, open }: { items: Application[]; today: string; open: (id: string) => void }) {
  const t = useTranslations("Tracking");
  const ta = useTranslations("Applications");
  const locale = useLocale();
  const [days, setDays] = useState(0);
  const [stageFilter, setStageFilter] = useState("");
  const stats = trackingStats(items, today, days);
  const { cohort, since } = stats;
  const date = (day: string) => new Date(day + "T12:00:00").toLocaleDateString(locale, { dateStyle: "medium" });
  const matches = cohort.filter(item => item.stage === stageFilter);
  const peak = Math.max(1, ...stats.months.map(m => m.count));
  const percent = (count: number) => new Intl.NumberFormat(locale, { style: "percent", maximumFractionDigits: 1 }).format(cohort.length ? count / cohort.length : 0);
  return (
    <div className="min-h-0 flex-1 space-y-4 overflow-auto bg-workspace p-4 @3xl:p-6">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-sm font-medium">{t("created")}
          {since && <span className="ml-2 text-xs text-muted-foreground">{date(since)} – {date(today)}</span>}
        </h2>
        <div className="flex rounded-lg border border-divider bg-panel p-0.5">
          {[30, 90, 0].map(n => <Button key={n} size="sm" variant={days === n ? "secondary" : "ghost"}
            aria-pressed={days === n} onClick={() => { setDays(n); setStageFilter(""); }}>{n ? t("days", { count: n }) : t("allTime")}</Button>)}
        </div>
      </div>
      <div className="grid grid-cols-2 gap-3 @3xl:grid-cols-4">
        {([
          ["total", cohort.length, Briefcase], ["active", stats.active, CircleCheck],
          ["interviewed", stats.interviewed, CalendarDays], ["offers", stats.offers, Handshake],
        ] as const).map(([key, count, Icon]) => (
          <div key={key} className="rounded-xl border border-border-subtle bg-panel p-4">
            <div className="flex items-center gap-2 text-xs font-medium text-muted-foreground"><Icon size={15} className="text-primary" />{t(key)}</div>
            <div className="mt-3 flex items-end justify-between gap-1 tabular-nums">
              <strong className="text-3xl font-semibold tracking-tight">{count}</strong>
              {key !== "total" && !!cohort.length && <span className="rounded-md bg-muted px-2 py-1 text-xs">{percent(count)}</span>}
            </div>
          </div>
        ))}
      </div>
      {!cohort.length ? (
        <p className="rounded-xl bg-panel p-5 text-sm text-muted-foreground">{t("empty_period")}</p>
      ) : <div className="grid gap-4 @3xl:grid-cols-2">
        <section className="rounded-xl border border-border-subtle bg-panel p-5">
          <h3 className="mb-5 text-sm font-semibold">{t("distribution")}</h3>
          <div className="space-y-3">
            {stats.stages.map(({ stage, count }) => <button key={stage} type="button" disabled={!count} aria-pressed={stageFilter === stage} onClick={() => setStageFilter(old => old === stage ? "" : stage)} className="grid w-full grid-cols-[7rem_1fr_4.75rem] items-center gap-2 rounded-md text-left text-xs enabled:hover:text-primary aria-pressed:font-bold aria-pressed:text-primary">
              <span>{ta(`stage_${stage}`)}</span>
              <div className="h-2 overflow-hidden rounded-full bg-muted"><div className={cn("h-full rounded-full motion-safe:transition-[width] motion-safe:duration-(--motion-slow)", stageColor[stage])}
                style={{ width: (count / Math.max(1, cohort.length)) * 100 + "%" }} /></div>
              <strong className="text-right tabular-nums">{count} <span className="font-normal text-muted-foreground">{percent(count)}</span></strong>
            </button>)}
          </div>
        </section>
        <section className="flex flex-col rounded-xl border border-border-subtle bg-panel p-5">
          <h3 className="text-sm font-semibold">{t(days ? "periodTrend" : "trend")}</h3>
          <div className="mt-5 flex min-h-48 flex-1 gap-2 overflow-x-auto">
            {stats.months.map(({ start, count }) =>
              <div key={start} className="flex flex-1 flex-col items-center gap-2 text-xs">
                <div className="flex w-full max-w-16 flex-1 flex-col items-center justify-end gap-2 border-b border-divider">
                  <strong className="tabular-nums">{count}</strong>
                  <div className="w-full rounded-t-md bg-primary motion-safe:transition-[height] motion-safe:duration-(--motion-slow)" style={{ height: (count / peak) * 80 + "%" }} />
                </div>
                <span className="text-muted-foreground">{new Date(start + "T12:00:00").toLocaleDateString(locale, { month: "short", year: "2-digit" })}</span>
              </div>)}
          </div>
        </section>
      </div>}
      {!!matches.length && <section className="rounded-xl border border-border-subtle bg-panel px-5 py-3">
        <h3 className="mb-2 text-sm font-semibold">{ta(`stage_${stageFilter}`)} · {matches.length}</h3>
        {matches.map(item => <button type="button" key={item.id} onClick={() => open(item.id)}
          className="flex w-full items-center justify-between gap-3 border-t border-divider py-2 text-left text-sm hover:text-primary">
          <span className="truncate">{item.company} · {item.title}</span>
          <span className="shrink-0 text-xs text-muted-foreground">{new Date(item.createdAt).toLocaleDateString(locale)}</span>
        </button>)}
      </section>}
      <p className="text-xs leading-relaxed text-muted-foreground">{t("method")}</p>
    </div>
  );
}
