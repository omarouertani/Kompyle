import { APPLICATION_STAGES, isClosedApplication, type Application, type ApplicationStage } from "./applications";
import { localCalendarDate } from "./calendar-date";

export function shiftDate(day: string, days: number, months = 0) {
  const date = new Date(day + "T12:00:00");
  date.setMonth(date.getMonth() + months, date.getDate() + days);
  return localCalendarDate(date);
}

export function monthGrid(day: string) {
  const first = day.slice(0, 7) + "-01";
  const offset = (new Date(first + "T12:00:00").getDay() + 6) % 7;
  return Array.from({ length: 42 }, (_, index) => shiftDate(first, index - offset));
}

export function eventsFor(items: Application[]) {
  return items.filter(item => !isClosedApplication(item.stage)).flatMap(item =>
    (["followUp", "interview"] as const).flatMap(kind => {
      const date = item[kind];
      return date ? [{ item, kind, date, day: date.slice(0, 10), key: [item.id, kind, date].join("/") }] : [];
    })
  ).sort((a, b) => a.date.localeCompare(b.date) || a.item.company.localeCompare(b.item.company));
}

export type Appointment = ReturnType<typeof eventsFor>[number];

// Interview times are local wall-clock values, just like the tracking form.
export function reminders(items: Application[], now: Date) {
  const today = localCalendarDate(now);
  return eventsFor(items).flatMap(event => {
    if (event.kind === "followUp") {
      return event.day <= today ? [{ ...event, key: event.key + "/" + today }] : [];
    }
    const minutes = (new Date(event.date).getTime() - now.getTime()) / 60000;
    if (minutes < -1 || (event.day !== today && minutes > 15)) return [];
    return [{ ...event, key: event.key + (minutes <= 15 ? "/soon" : "/today") }];
  });
}

export function trackingStats(records: Application[], today: string, days = 0) {
  const since = days ? shiftDate(today, 1 - days) : "";
  const monthly = new Map<string, number>();
  const items = records.filter(item => {
    const created = new Date(item.createdAt);
    if (!Number.isFinite(created.getTime())) return false;
    const day = localCalendarDate(created);
    if (day < since || day > today) return false;
    const month = day.slice(0, 7);
    monthly.set(month, (monthly.get(month) ?? 0) + 1);
    return true;
  });
  const reached = (item: Application, stage: ApplicationStage) =>
    item.stage === stage || item.history.some(event => event.stage === stage);
  const first = today.slice(0, 7) + "-01";
  return {
    cohort: items,
    since,
    active: items.filter(item => !isClosedApplication(item.stage)).length,
    interviewed: items.filter(item => reached(item, "interview")).length,
    offers: items.filter(item => reached(item, "offer") || reached(item, "accepted")).length,
    stages: APPLICATION_STAGES.map(stage => ({ stage, count: items.filter(item => item.stage === stage).length })),
    months: Array.from({ length: 6 }, (_, i) => {
      const start = shiftDate(first, 0, i - 5);
      return { start, count: monthly.get(start.slice(0, 7)) ?? 0 };
    }).filter(({ start }) => start.slice(0, 7) >= since.slice(0, 7)),
  };
}
