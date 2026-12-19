"use client";

import { stageColor } from "./ApplicationBoard";
import { SidebarPanel, useSidebarHost } from "@/components/workspace/Sidebar";

import { useMemo, useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import { CalendarDays, ChevronLeft, ChevronRight, Clock3, Plus } from "@/components/icons";
import { Select, SelectContent, SelectGroup, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Button } from "@/components/ui/button";
import { eventsFor, monthGrid, shiftDate } from "@/lib/application-tracking";
import { isClosedApplication, type Application } from "@/lib/applications";
import { cn } from "@/lib/utils";

export function ApplicationCalendar({ items, today, open, create, schedule }: {
  schedule: (item: Application, day: string, kind: "followUp" | "interview") => void;
  items: Application[]; today: string; open: (id: string) => void; create: (day: string) => void;
}) {
  const t = useTranslations("Tracking");
  const sidebar = useSidebarHost("applications");
  const ta = useTranslations("Applications");
  const locale = useLocale();
  const [selected, setSelected] = useState(today);
  const [month, setMonth] = useState(today.slice(0, 7) + "-01");
  const days = monthGrid(month);
  const format = (date: string, options: Intl.DateTimeFormatOptions) =>
    new Date(date + "T12:00:00").toLocaleDateString(locale, options);
  const events = useMemo(() => eventsFor(items), [items]);
  const byDay = useMemo(() => {
    const result = new Map<string, typeof events>();
    for (const event of events) {
      if (!result.has(event.day)) result.set(event.day, []);
      result.get(event.day)!.push(event);
    }
    return result;
  }, [events]);
  const change = (date: string) => {
    setMonth(date.slice(0, 7) + "-01");
    setSelected(date);
  };
  const active = items.filter(item => !isClosedApplication(item.stage));
  const monthEvents = events.filter(event => event.day.slice(0, 7) === month.slice(0, 7));
  const focusDay = (date: string) => {
    change(date);
    requestAnimationFrame(() => document.getElementById("tracking-" + date)?.focus());
  };
  return (
    <div className={cn("grid min-h-0 min-w-0 flex-1 overflow-auto", !sidebar && "@4xl:grid-cols-[290px_minmax(0,1fr)]")}>
      <section className="flex min-w-0 flex-col p-3 @2xl:p-5">
        <header className="mb-4 flex flex-wrap items-center gap-1">
          <h2 aria-live="polite" className="mr-auto font-semibold capitalize">{format(month, { month: "long", year: "numeric" })}</h2>
          <Button variant="outline" size="sm" onClick={() => change(today)}>{t("today")}</Button>
          {[-1, 1].map(step => <Button key={step} variant="ghost" size="icon" className="size-8" aria-label={t(step < 0 ? "prev" : "next")}
            onClick={() => change(shiftDate(month, 0, step))}>
            {step < 0 ? <ChevronLeft /> : <ChevronRight />}
          </Button>)}
        </header>
        <div className="grid grid-cols-7 text-center text-xs font-medium uppercase tracking-wide text-muted-foreground">
          {days.slice(0, 7).map(day => <span key={day} className="pb-2">{format(day, { weekday: "short" })}</span>)}
        </div>
        <div className="grid flex-1 grid-cols-7 grid-rows-6 gap-px overflow-hidden rounded-xl border border-divider bg-divider">
          {days.map(day => {
            const entries = byDay.get(day) ?? [];
            const inMonth = day.slice(0, 7) === month.slice(0, 7);
            const agendaLabel = entries.map(({ kind, date, item }) =>
              [ta(kind), kind === "interview" && date.slice(11, 16), item.company, item.title].filter(Boolean).join(" · ")
            ).join("\n");
            return <button type="button" title={agendaLabel || undefined} id={"tracking-" + day} key={day} aria-pressed={selected === day}
              aria-current={day === today ? "date" : undefined} onClick={() => change(day)}
              aria-label={format(day, { dateStyle: "full" }) + " · " + t("events", { count: entries.length }) + (agendaLabel ? " · " + agendaLabel : "")}
              tabIndex={selected === day ? 0 : -1}
              onKeyDown={event => {
                const step = new Map([["ArrowLeft", -1], ["ArrowRight", 1], ["ArrowUp", -7], ["ArrowDown", 7]]).get(event.key);
                if (step) { event.preventDefault(); focusDay(shiftDate(day, step)); }
              }}
              className={cn("flex min-h-12 flex-col items-center gap-1 bg-elevated p-1 text-xs hover:bg-muted @2xl:min-h-20 @2xl:items-start",
                !inMonth && "bg-chrome text-muted-foreground", selected === day && "bg-selected text-primary font-semibold ring-1 ring-inset ring-primary")}>
              <span className={cn("grid size-6 place-items-center rounded-full font-medium tabular-nums", today === day && "bg-primary text-primary-foreground")}>{Number(day.slice(-2))}</span>
              <span className="flex w-full justify-center gap-1 @2xl:flex-col">
                {entries.slice(0, 2).map(event => <span key={event.key} className={cn("size-1.5 truncate rounded-full text-left @2xl:h-auto @2xl:w-full @2xl:rounded @2xl:px-1 @2xl:text-xs",
                  event.kind === "followUp" ? "bg-primary @2xl:bg-primary/10 @2xl:text-primary" : "bg-chart-2 @2xl:bg-chart-2/15")}>
                  <span className="hidden @2xl:inline">{event.kind === "interview" && event.date.slice(11, 16) + " "}{event.item.company}</span>
                </span>)}
                {entries.length > 2 && <span className="text-xs">+{entries.length - 2}</span>}
              </span>
            </button>;
          })}
        </div>
        <div className="mt-3 flex gap-4 text-xs text-muted-foreground">
          {(["followUp", "interview"] as const).map(kind => <span key={kind} className="flex items-center gap-1.5"><span className={cn("size-2 rounded-full", kind === "followUp" ? "bg-primary" : "bg-chart-2")} />{ta(kind)}</span>)}
        </div>
      </section>
      <SidebarPanel host={sidebar} width={310} title={t("calendar")}>
      <aside className="space-y-4 border-divider bg-chrome p-4 @4xl:order-first @4xl:overflow-auto @4xl:border-r">
        <h3 className="font-semibold capitalize">{format(selected, { weekday: "long", day: "numeric", month: "long" })}</h3>
        {active.length > 0 && <div className="grid grid-cols-2 gap-1.5">
          {(["followUp", "interview"] as const).map(kind => (
            <Select key={kind} value={null} onValueChange={(id: string | null) => {
              const item = active.find(row => row.id === id);
              if (item) schedule(item, selected, kind);
            }}>
              <SelectTrigger size="sm" className="w-full bg-elevated text-xs" aria-label={t("schedule", { kind: ta(kind) })}>
                <SelectValue><Plus size={12} />{ta(kind)}</SelectValue>
              </SelectTrigger>
              <SelectContent alignItemWithTrigger={false} className="max-w-[min(320px,90vw)]">
                <SelectGroup>{active.map(item => <SelectItem key={item.id} value={item.id}>
                  <span className="block truncate">{item.company} · {item.title}</span>
                </SelectItem>)}</SelectGroup>
              </SelectContent>
            </Select>
          ))}
        </div>}
        <Button size="sm" variant="outline" className="w-full" onClick={() => create(selected)}><Plus />{t("plan")}</Button>
        {!byDay.has(selected) && <p className="text-sm text-muted-foreground">{t("free")}</p>}
        {[byDay.get(selected) ?? [], monthEvents.filter(e => e.day !== selected)].map((group, index) => group.length > 0 && (
          <div key={index} className="space-y-2">
            {index === 1 && <h4 className="pt-2 text-xs font-semibold text-muted-foreground">{t("also")}</h4>}
            {group.map(({ item, kind, date, day, key }) =>
              <button key={key} type="button" onClick={() => open(item.id)} className="block w-full space-y-1 rounded-lg border border-divider bg-elevated p-3 text-left text-xs hover:border-primary">
                <span className="flex items-center gap-1.5 text-muted-foreground">
                  {kind === "interview" ? <CalendarDays size={13} className="text-chart-2" /> : <Clock3 size={13} className="text-primary" />}
                  {ta(kind)} · {format(day, { day: "numeric", month: "short" })} {date.slice(11, 16)}
                </span>
                <strong className="block break-words text-sm">{item.company}</strong>
                <span className="inline-flex items-center gap-1.5 text-xs text-muted-foreground">
                  <span aria-hidden className={cn("size-2 rounded-full", stageColor[item.stage])} />
                  {ta("stage_" + item.stage)}
                </span><span className="block break-words">{item.title}</span>
              </button>)}
          </div>
        ))}
      </aside>
      </SidebarPanel>
    </div>
  );
}
