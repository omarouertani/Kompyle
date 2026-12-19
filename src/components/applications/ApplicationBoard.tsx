"use client";

import { useState, type KeyboardEvent, type MouseEvent } from "react";
import { useLocale, useTranslations } from "next-intl";
import { DndContext, DragOverlay, PointerSensor, useDraggable, useDroppable, useSensor, useSensors } from "@dnd-kit/core";
import { CalendarDays, Clock3, FileText, GripVertical, Plus } from "@/components/icons";
import { Button } from "@/components/ui/button";
import { Select, SelectContent, SelectGroup, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { APPLICATION_STAGES, isClosedApplication, type Application, type ApplicationStage } from "@/lib/applications";
import { cn } from "@/lib/utils";

export const stageColor: Record<ApplicationStage, string> = {
  preparing: "bg-muted-foreground", sent: "bg-info", interview: "bg-chart-2", offer: "bg-warning",
  accepted: "bg-success", rejected: "bg-destructive", withdrawn: "bg-muted-foreground/60",
};

/** `[` / `]` on a focused card or row: previous / next stage (desktop/shortcuts.json › moveStage). */
export function stageFromKey(event: KeyboardEvent<HTMLElement>, stage: ApplicationStage): ApplicationStage | null {
  if (event.altKey || event.ctrlKey || event.metaKey || (event.key !== "[" && event.key !== "]")) return null;
  if ((event.target as Element).closest("input, textarea, select, [role=combobox], [contenteditable]")) return null;
  return APPLICATION_STAGES[APPLICATION_STAGES.indexOf(stage) + (event.key === "]" ? 1 : -1)] ?? null;
}

interface Actions {
  today: string;
  busy: boolean;
  open: (id: string) => void;
  move: (item: Application, stage: ApplicationStage) => void | Promise<void>;
  create: (stage: ApplicationStage) => void;
  /** Right-click / Menu key handlers for a card (optional). */
  menu?: (item: Application) => { onContextMenu: (event: MouseEvent<HTMLElement>) => void };
  /** Multi-select: picked cards, modified clicks (true = handled) and the X / Escape keys. */
  pick?: {
    has: (id: string) => boolean;
    click: (item: Application, event: MouseEvent<HTMLElement>) => boolean;
    key: (event: KeyboardEvent<HTMLElement>, item: Application) => boolean;
  };
}

export function ApplicationBoard({ items, panelRef, ...actions }: Actions & { items: Application[]; panelRef?: React.Ref<HTMLDivElement> }) {
  const [dragging, setDragging] = useState<Application | null>(null);
  const stages = APPLICATION_STAGES;
  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 6 } }));
  const t = useTranslations("Tracking");
  return (
    <DndContext sensors={sensors} onDragStart={({ active }) => setDragging(items.find(item => item.id === active.id) ?? null)}
      onDragCancel={() => setDragging(null)} onDragEnd={({ over }) => {
        const stage = APPLICATION_STAGES.find(value => value === over?.id);
        if (dragging && stage && stage !== dragging.stage) actions.move(dragging, stage);
        setDragging(null);
      }}>
      <div ref={panelRef} id="tracking-board" className="flex min-h-0 flex-1 gap-3 overflow-x-auto bg-workspace px-3 pb-3" aria-label={t("board")}>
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
    <div ref={setNodeRef} className={cn(
      "flex w-[clamp(232px,calc(20%_-_10px),320px)] shrink-0 flex-col rounded-xl border border-transparent bg-panel transition-colors",
      isOver && "border-primary bg-selected")}>
      <header className="flex items-center gap-2 px-3 py-2">
        <span className={cn("size-2 rounded-full", stageColor[stage])} />
        <h2 className="text-[13px] font-semibold">{label}</h2>
        <span className="rounded-md bg-muted px-1.5 text-xs tabular-nums text-muted-foreground">{items.length}</span>
        <Button size="icon" variant="ghost" disabled={actions.busy} className="ml-auto size-7" title={tr("add", { stage: label })}
          aria-label={tr("add", { stage: label })} onClick={() => actions.create(stage)}><Plus size={15} /></Button>
      </header>
      <div className="min-h-0 flex-1 space-y-2 overflow-y-auto px-2 pb-3">
        {items.map(item => <Card key={item.id} item={item} {...actions} />)}
        {!items.length && (isOver
          ? <div className="rounded-lg border border-dashed border-primary p-4 text-center text-xs text-primary">{tr("drop")}</div>
          : <button type="button" disabled={actions.busy} onClick={() => actions.create(stage)}
              className="flex w-full items-center justify-center gap-2 rounded-lg border border-dashed border-border-strong px-2 py-4 text-xs text-muted-foreground hover:bg-surface-hover hover:text-foreground">
              <Plus size={14} />{t("new")}
            </button>)}
      </div>
    </div>
  );
}

function Card({ item, busy, today, move, open, menu, pick }: Actions & { item: Application }) {
  const picked = pick?.has(item.id) ?? false;
  const t = useTranslations("Applications");
  const tr = useTranslations("Tracking");
  const locale = useLocale();
  const { listeners, setNodeRef, isDragging } = useDraggable({ id: item.id, disabled: busy });
  const day = (value: string) => new Date(value.slice(0, 10) + "T12:00:00").toLocaleDateString(locale, { month: "short", day: "numeric" });
  const active = !isClosedApplication(item.stage);
  const home = useTranslations("Home");
  return (
    <article id={"application-card-" + item.id} ref={setNodeRef} {...menu?.(item)}
      onKeyDown={(event) => {
        if (pick?.key(event, item)) return;
        const next = busy ? null : stageFromKey(event, item.stage);
        if (!next) return;
        event.preventDefault();
        // The card moves to another lane (new element): give it focus back there.
        void Promise.resolve(move(item, next)).then(() => requestAnimationFrame(() =>
          document.getElementById("application-card-" + item.id)?.querySelector("button")?.focus()));
      }}
      className={cn("group relative rounded-xl border border-divider bg-elevated pb-2 shadow-xs transition-colors hover:border-primary/55", picked && "border-primary bg-selected", isDragging && "opacity-35")}>
      <div className="flex items-start gap-1 pl-3 pr-1 pt-3">
        <button type="button" onClick={(event) => { if (!pick?.click(item, event)) open(item.id); }} className="flex min-w-0 flex-1 items-center gap-2.5 rounded-md text-left hover:text-primary">
          <span aria-hidden className="grid size-8 shrink-0 place-items-center rounded-lg bg-muted text-xs font-semibold uppercase text-foreground">
            {item.company.trim().split(/\s+/).slice(0, 2).map(word => Array.from(word)[0]).join("")}
          </span>
          <span className="min-w-0">
            <span className="block truncate text-xs text-muted-foreground">{item.company}</span>
            <span className="mt-0.5 line-clamp-2 break-words text-sm font-semibold leading-snug">{item.title}{picked && <span className="sr-only"> · {t("picked")}</span>}</span>
          </span>
        </button>
        <span {...listeners} title={tr("drag")} className="flex h-9 w-7 [@media(hover:hover)]:opacity-0 group-hover:opacity-100 group-focus-within:opacity-100 touch-none cursor-grab items-center justify-center rounded-md text-muted-foreground hover:bg-muted active:cursor-grabbing"><GripVertical size={16} /></span>
      </div>
      {active && (item.followUp || item.interview) && <div className="mt-3 flex flex-wrap gap-1 px-3 text-xs">
        {item.followUp && <span title={t("followUp")} className={cn("inline-flex items-center gap-1 text-muted-foreground", item.followUp <= today && "rounded bg-warning-bg px-1 text-warning")}><Clock3 size={12} />{item.followUp < today && home("overdue")} {day(item.followUp)}</span>}
        {item.interview && <span title={t("interview")} className="inline-flex items-center gap-1 text-muted-foreground"><CalendarDays size={12} />{day(item.interview)} · {item.interview.slice(11, 16)}</span>}
      </div>}
      <div className="mx-2 mt-2 flex items-center justify-between">
        <Select value={item.stage} disabled={busy} onValueChange={stage => { if (stage && stage !== item.stage) move(item, stage); }}>
          <SelectTrigger className="[@media(hover:hover)]:opacity-0 group-hover:opacity-100 group-focus-within:opacity-100 data-[popup-open]:opacity-100" size="xs" aria-label={tr("move", { title: item.title, company: item.company })}>
            <SelectValue>{home("move")}</SelectValue>
          </SelectTrigger>
          <SelectContent><SelectGroup>
            {APPLICATION_STAGES.map(stage => <SelectItem key={stage} value={stage}>
              <span className={cn("size-2 rounded-full", stageColor[stage])} />{t(`stage_${stage}`)}
            </SelectItem>)}
          </SelectGroup></SelectContent>
        </Select>
        <span className="mr-1 flex items-center gap-2 text-xs font-medium tabular-nums text-muted-foreground">
          {item.documentId && <span title={t("linked_cv")}><FileText size={14} /><span className="sr-only">{t("linked_cv")}</span></span>}
          {item.audit?.score != null && <span>{tr("score", { score: item.audit.score })}</span>}
        </span>
      </div>
    </article>
  );
}
