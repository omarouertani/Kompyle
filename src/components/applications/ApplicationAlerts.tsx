"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import { Popover } from "@base-ui/react/popover";
import { toast } from "sonner";
import { Bell, CalendarDays, CheckCheck, Clock3 } from "@/components/icons";
import { Button } from "@/components/ui/button";
import { useDismiss } from "@/hooks/use-dismiss";
import { reminders } from "@/lib/application-tracking";
import { localCalendarDate } from "@/lib/calendar-date";
import type { Application } from "@/lib/applications";
import { useDesktop } from "@/lib/desktop";
import { cn } from "@/lib/utils";

const key = "kompyle_application_alerts_v1";
type Preferences = { read: string[]; shown: string[]; desktop: boolean };
function readPreferences(): Preferences {
  try {
    const data = JSON.parse(localStorage.getItem(key) ?? "null");
    if (Array.isArray(data?.read) && Array.isArray(data?.shown)) return data;
  } catch { /* In-memory reminders still work. */ }
  return { read: [], shown: [], desktop: false };
}

export function ApplicationAlerts({ items, disabled, onOpen }: {
  items: Application[]; disabled: boolean; onOpen: (id: string) => void;
}) {
  const t = useTranslations("Tracking");
  const ta = useTranslations("Applications");
  const locale = useLocale();
  const [now, setNow] = useState<Date | null>(null);
  const [prefs, setPrefs] = useState<Preferences>(readPreferences);
  const native = useDesktop()?.reminders;
  const [background, setBackground] = useState(false);
  const ready = !!now;
  const enabled = ready && prefs.desktop && "Notification" in window && Notification.permission === "granted";
  const [open, setOpen] = useState(false);
  const trigger = useRef<HTMLButtonElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  const seen = useRef(new Set(prefs.shown));
  useDismiss(open, () => setOpen(false), panel, trigger);

  useEffect(() => {
    if (!native || !ready) return;
    let current = true;
    native.background(enabled, locale).catch(() => false).then(active => {
      if (current) setBackground(active);
    });
    return () => { current = false; };
  }, [native, enabled, locale, ready]);

  useEffect(() => {
    const tick = () => setNow(new Date());
    const unsubscribe = native?.subscribe(tick, () => setOpen(true));
    const timer = background ? undefined : window.setInterval(tick, 30000);
    const first = window.setTimeout(tick, 0);
    window.addEventListener("focus", tick);
    return () => {
      unsubscribe?.();
      clearTimeout(first);
      clearInterval(timer);
      window.removeEventListener("focus", tick);
    };
  }, [native, background]);

  const due = useMemo(() => now ? reminders(items, now) : [], [items, now]);
  const unread = due.filter(event => !prefs.read.includes(event.key));
  const save = (next: Preferences) => {
    next = { ...next, shown: [...seen.current] };
    setPrefs(next);
    try { localStorage.setItem(key, JSON.stringify(next)); } catch { /* Session only. */ }
  };
  useEffect(() => {
    if (!now) return;
    const fresh = due.filter(e => !seen.current.has(e.key) && !prefs.read.includes(e.key));
    if (!fresh.length) return;
    const shown = [...seen.current, ...fresh.map(e => e.key)].slice(-Math.max(500, due.length));
    seen.current = new Set(shown);
    const message = t("newAlerts", { count: fresh.length });
    const description = fresh.slice(0, 3).map(event =>
      [event.item.company, ta(event.kind), event.date.slice(11, 16)].filter(Boolean).join(" · ")
    ).join("\n");
    toast(message, { description, id: key, action: { label: t("view"), onClick: () => setOpen(true) } });
    if (enabled && native) {
      native.notify(message, description);
    } else if (enabled) {
      try {
        const notification = new Notification(message, { body: description, tag: key });
        notification.onclick = () => { window.focus(); setOpen(true); notification.close(); };
      } catch { /* Unsupported system notifications leave the inbox available. */ }
    }
    try { localStorage.setItem(key, JSON.stringify({ ...prefs, shown })); } catch { /* Session only. */ }
  }, [due, enabled, native, now, prefs, t, ta]);

  const mark = (keys: string[]) => save({ ...prefs, read: [...new Set([...prefs.read, ...keys])].slice(-Math.max(500, due.length)) });
  const toggleDesktop = async () => {
    if (enabled) return save({ ...prefs, desktop: false });
    try {
      if (await Notification.requestPermission() === "granted") return save({ ...prefs, desktop: true });
    } catch { /* The browser may block permission requests. */ }
    toast.error(t("denied"));
  };
  return (
    <Popover.Root open={open && !disabled} onOpenChange={setOpen}>
      <Popover.Trigger ref={trigger} disabled={disabled} data-tour="application-alerts" title={t("bell")}
        aria-label={t("unread", { count: unread.length })} className="relative grid size-7 shrink-0 place-items-center rounded-md text-muted-foreground hover:bg-muted focus-visible:outline-focus">
        <Bell size={15} />
        {!!unread.length && <span className="absolute -right-0.5 -top-0.5 grid min-w-3.5 place-items-center rounded-full bg-primary px-0.5 text-[10px] font-semibold leading-[14px] text-primary-foreground">{unread.length}</span>}
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Positioner align="end" sideOffset={8} className="z-[80]">
          <Popover.Popup ref={panel} className="popover-surface flex max-h-[min(75dvh,var(--available-height))] w-[min(370px,94vw)] flex-col overflow-hidden">
            <div className="flex items-center justify-between gap-2 border-b border-divider p-3">
              <Popover.Title className="text-sm font-semibold">{t("bell")}</Popover.Title>
              {!!unread.length && <Button size="sm" variant="ghost" onClick={() => mark(unread.map(e => e.key))}><CheckCheck />{t("mark")}</Button>}
            </div>
            <div className="min-h-0 divide-y divide-divider overflow-y-auto">
              {due.map(event => {
                const late = event.day < localCalendarDate(now ?? undefined);
                return <button key={event.key} type="button" className="flex w-full items-center gap-3 p-3 text-left hover:bg-muted"
                  onClick={() => { mark([event.key]); setOpen(false); onOpen(event.item.id); }}>
                  <span className={cn("grid size-9 shrink-0 place-items-center rounded-xl bg-chart-2/10 text-chart-2", event.kind === "followUp" && "bg-primary/10 text-primary")}>
                    {event.kind === "interview" ? <CalendarDays size={17} /> : <Clock3 size={17} />}
                  </span>
                  <span className="min-w-0 flex-1">
                    <strong className="block truncate text-sm">{event.item.company} · {event.item.title}</strong>
                    <span className={cn("text-xs text-muted-foreground", late && "text-primary")}>{ta(event.kind)} · {late && t("late") + " · "}
                      {new Date(event.day + "T12:00:00").toLocaleDateString(locale, { day: "numeric", month: "short" })} {event.date.slice(11, 16)}</span>
                  </span>
                  {!prefs.read.includes(event.key) && <span className="size-2 rounded-full bg-primary" />}
                </button>;
              })}
              {!due.length && <div className="space-y-2 p-6 text-center text-sm text-muted-foreground"><Bell size={22} className="mx-auto opacity-60" /><p>{t("quiet")}</p></div>}
            </div>
            <div className="space-y-2 border-t border-divider bg-panel p-3">
              <p className="text-xs leading-relaxed text-muted-foreground">{t(background && enabled ? "backgroundHelp" : "reminderHelp")}</p>
              {now && "Notification" in window && <button type="button" role="switch" aria-checked={enabled} onClick={toggleDesktop}
                className="flex w-full items-center justify-between rounded-md py-1 text-xs font-medium">
                {t("system")}
                <span className={cn("flex h-5 w-9 items-center rounded-full bg-muted-foreground/40 p-0.5", enabled && "justify-end bg-primary")}>
                  <span className="size-4 rounded-full bg-white shadow-sm" />
                </span>
              </button>}
            </div>
          </Popover.Popup>
        </Popover.Positioner>
      </Popover.Portal>
    </Popover.Root>
  );
}
