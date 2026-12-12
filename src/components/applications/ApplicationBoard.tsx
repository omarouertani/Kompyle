"use client";

import { useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import { DndContext, DragOverlay, PointerSensor, useDraggable, useDroppable, useSensor, useSensors } from "@dnd-kit/core";
import { CalendarDays, Clock3, GripVertical, Plus } from "@/components/icons";
import { Button } from "@/components/ui/button";
import { Select, SelectContent, SelectGroup, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { APPLICATION_STAGES, isClosedApplication, type Application, type ApplicationStage } from "@/lib/applications";
import { cn } from "@/lib/utils";

export const stageColor: Record<ApplicationStage, string> = {
  preparing: "bg-muted-foreground", sent: "bg-primary", interview: "bg-chart-2", offer: "bg-warning",
  accepted: "bg-success", rejected: "bg-destructive", withdrawn: "bg-muted-foreground/60",
};

interface Actions {
  today: string;
  busy: boolean;
  open: (id: string) => void;
  move: (item: Application, stage: ApplicationStage) => void;
  create: (stage: ApplicationStage) => void;
}

export function ApplicationBoard({ items, closedFirst, ...actions }: Actions & { items: Application[]; closedFirst: boolean }) {
  const [dragging, setDragging] = useState<Application | null>(null);
  const stages = closedFirst
    ? [...APPLICATION_STAGES].sort((a, b) => Number(isClosedApplication(b)) - Number(isClosedApplication(a)))
    : APPLICATION_STAGES;
  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 6 } }));
  const t = useTranslations("Tracking");
  return (
    <DndContext sensors={sensors} onDragStart={({ active }) => setDragging(items.find(item => item.id === active.id) ?? null)}
      onDragCancel={() => setDragging(null)} onDragEnd={({ over }) => {
        const stage = APPLICATION_STAGES.find(value => value === over?.id);
        if (dragging && stage && stage !== dragging.stage) actions.move(dragging, stage);
        setDragging(null);
      }}>
      <div id="tracking-board" className="flex min-h-0 flex-1 gap-3 overflow-x-auto bg-workspace p-3" aria-label={t("board")}>
        {stages.map(stage => <Lane key={stage} stage={stage} items={items.filter(item => item.stage === stage)} {...actions} />)}
      </div>
      <DragOverlay dropAnimation={null}>
        {dragging && <div className="rotate-2 rounded-xl border border-primary bg-elevated p-4 text-sm shadow-xl">
          <strong className="block truncate">{dragging.title}</strong><div className="truncate">{dragging.company}</div>
        </div>}
      </DragOverlay>
    </DndContext>
  );
}

function Lane({ items, stage, ...actions }: Actions & { items: Application[]; stage: ApplicationStage }) {
  const t = useTranslations("Applications");
  const tr = useTranslations("Tracking");
  const { setNodeRef, isOver } = useDroppable({ id: stage, disabled: actions.busy });
  const label = t(`stage_${stage}`);
  return (
    <section ref={setNodeRef} aria-label={label} className={cn(
      "flex w-[clamp(232px,calc(20%_-_10px),320px)] shrink-0 flex-col rounded-xl border border-divider bg-panel/65 transition-colors",
      isOver && "border-primary bg-selected ring-1 ring-primary")}>
      <header className="flex items-center gap-2 px-3 py-2">
        <span className={cn("size-2 rounded-full", stageColor[stage])} />
        <h2 className="text-[13px] font-semibold">{label}</h2>
        <span className="rounded-md bg-muted px-1.5 text-xs tabular-nums text-muted-foreground">{items.length}</span>
        <Button size="icon" variant="ghost" disabled={actions.busy} className="ml-auto size-7" title={tr("add", { stage: label })}
          aria-label={tr("add", { stage: label })} onClick={() => actions.create(stage)}><Plus size={15} /></Button>
      </header>
      <div className="min-h-0 flex-1 space-y-2 overflow-y-auto px-2 pb-3">
        {items.map(item => <Card key={item.id} item={item} {...actions} />)}
        {!items.length && <div className="rounded-lg border border-dashed border-divider p-5 text-center text-xs text-muted-foreground">{tr("drop")}</div>}
      </div>
    </section>
  );
}

function Card({ item, busy, today, move, open }: Actions & { item: Application }) {
  const t = useTranslations("Applications");
  const tr = useTranslations("Tracking");
  const locale = useLocale();
  const { listeners, setNodeRef, isDragging } = useDraggable({ id: item.id, disabled: busy });
  const day = (value: string) => new Date(value.slice(0, 10) + "T12:00:00").toLocaleDateString(locale, { month: "short", day: "numeric" });
  const active = !isClosedApplication(item.stage);
  const initials = item.company.split(/\s+/).filter(word => /[\p{L}\p{N}]/u.test(word)).slice(0, 2).map(word => Array.from(word)[0]).join("").toLocaleUpperCase(locale);
  const tones = ["bg-primary/10 text-primary", "bg-success/10 text-success", "bg-chart-2/15 text-foreground", "bg-warning/15 text-foreground"];
  const tone = tones[Array.from(item.company).reduce((sum, c) => sum + c.charCodeAt(0), 0) % tones.length];
  return (
    <article id={"application-card-" + item.id} ref={setNodeRef} className={cn("rounded-xl border border-divider bg-elevated shadow-sm transition-colors hover:border-primary/55", isDragging && "opacity-35")}>
      <div className="flex items-start gap-1 pl-3 pr-1 pt-3">
        <button type="button" onClick={() => open(item.id)} className="flex min-w-0 flex-1 items-center gap-2.5 rounded-md text-left hover:text-primary focus-visible:outline-focus">
          <span aria-hidden className={cn("grid size-9 shrink-0 place-items-center rounded-xl text-xs font-bold tracking-tight", tone)}>{initials}</span>
          <span className="min-w-0">
            <span className="block truncate text-xs text-muted-foreground">{item.company}</span>
            <span className="mt-0.5 line-clamp-2 break-words text-sm font-semibold leading-snug">{item.title}</span>
          </span>
        </button>
        <span {...listeners} title={tr("drag")} className="flex h-9 w-7 touch-none cursor-grab items-center justify-center rounded-md text-muted-foreground hover:bg-muted active:cursor-grabbing"><GripVertical size={16} /></span>
      </div>
      {active && (item.followUp || item.interview) && <div className="mt-3 flex flex-wrap gap-1 px-3 text-[11px]">
        {item.followUp && <span title={t("followUp")} className={cn("inline-flex items-center gap-1 rounded-md bg-muted px-1.5 py-1", item.followUp <= today && "bg-primary/10 text-primary")}><Clock3 size={12} />{day(item.followUp)}</span>}
        {item.interview && <span title={t("interview")} className="inline-flex items-center gap-1 rounded-md bg-chart-2/10 px-1.5 py-1"><CalendarDays size={12} />{day(item.interview)} · {item.interview.slice(11, 16)}</span>}
      </div>}
      <div className="mx-2 mt-3 flex items-center justify-between border-t border-divider py-1">
        <Select value={item.stage} disabled={busy} onValueChange={stage => { if (stage && stage !== item.stage) move(item, stage); }}>
          <SelectTrigger size="xs" aria-label={tr("move", { title: item.title, company: item.company })}>
            <SelectValue><span className={cn("size-1.5 rounded-full", stageColor[item.stage])} />{t(`stage_${item.stage}`)}</SelectValue>
          </SelectTrigger>
          <SelectContent><SelectGroup>
            {APPLICATION_STAGES.map(stage => <SelectItem key={stage} value={stage}>
              <span className={cn("size-2 rounded-full", stageColor[stage])} />{t(`stage_${stage}`)}
            </SelectItem>)}
          </SelectGroup></SelectContent>
        </Select>
        {item.audit?.score != null && <span className="mr-2 text-[11px] font-medium tabular-nums text-muted-foreground">{tr("score", { score: item.audit.score })}</span>}
      </div>
    </article>
  );
}
