"use client";

import { useRef, useState, type RefObject } from "react";
import { Popover } from "@base-ui/react/popover";
import { useLocale, useTranslations } from "next-intl";
import { CalendarDays } from "@/components/icons";
import { useDismiss } from "@/hooks/use-dismiss";
import { localCalendarDate } from "@/lib/calendar-date";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { DatePickerNavigation, DatePickerPopup } from "@/components/ui/date-picker-popover";

export type PickerContainer = RefObject<HTMLElement | null>;

function CalendarMonth({ value, max, onSelect }: {
  value: string;
  max?: string;
  onSelect: (day: string) => void;
}) {
  const locale = useLocale();
  const t = useTranslations("DatePicker");
  const [visible, setVisible] = useState(() => {
    const date = value ? new Date(`${value}T12:00:00`) : new Date();
    return new Date(date.getFullYear(), date.getMonth(), 1, 12);
  });
  const year = visible.getFullYear();
  const month = visible.getMonth();
  const weekStartsOn = locale.startsWith("fr") ? 1 : 0;
  const blanks = (visible.getDay() + 7 - weekStartsOn) % 7;
  const days = new Date(year, month + 1, 0, 12).getDate();
  const today = localCalendarDate();
  const weekday = new Intl.DateTimeFormat(locale, { weekday: "short" });
  const longDate = new Intl.DateTimeFormat(locale, { dateStyle: "full" });

  return (
    <>
      <DatePickerNavigation previous={() => setVisible(new Date(year, month - 1, 1, 12))}
        next={() => setVisible(new Date(year, month + 1, 1, 12))}
        previousLabel={t("previous_month")} nextLabel={t("next_month")}>
        <span className="capitalize">{visible.toLocaleDateString(locale, { month: "long", year: "numeric" })}</span>
      </DatePickerNavigation>
      <div className="grid grid-cols-7 gap-0.5 text-center">
        {Array.from({ length: 7 }, (_, index) => (
          <span aria-hidden key={index} className="pb-1 text-xs font-medium text-muted-foreground">
            {weekday.format(new Date(2023, 0, 1 + weekStartsOn + index, 12))}
          </span>
        ))}
        {Array.from({ length: blanks }, (_, index) => <span key={`blank-${index}`} aria-hidden />)}
        {Array.from({ length: days }, (_, index) => {
          const day = new Date(year, month, index + 1, 12);
          const iso = localCalendarDate(day);
          return (
            <Button key={iso} size="icon-sm" variant={iso === value ? "default" : "ghost"}
              className="w-full tabular-nums" aria-label={longDate.format(day)} aria-pressed={iso === value}
              aria-current={iso === today ? "date" : undefined} disabled={!!max && iso > max}
              onClick={() => onSelect(iso)}>
              {index + 1}
            </Button>
          );
        })}
      </div>
      <div className="flex flex-wrap items-center justify-end gap-2 border-t border-divider pt-2">
        {value && !max && <Button size="xs" variant="ghost" onClick={() => onSelect("")}>{t("clear_date")}</Button>}
        <Button size="xs" variant="outline" disabled={!!max && today > max} onClick={() => onSelect(today)}>{t("today")}</Button>
      </div>
    </>
  );
}

export function CalendarDatePicker({ id, value, max, onChange, disabled, container }: {
  id: string;
  value: string;
  max?: string;
  onChange: (day: string) => void;
  disabled?: boolean;
  container?: PickerContainer;
}) {
  const locale = useLocale();
  const t = useTranslations("DatePicker");
  const [open, setOpen] = useState(false);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const popupRef = useRef<HTMLDivElement>(null);
  useDismiss(open, () => setOpen(false), triggerRef, popupRef);
  const display = value ? new Date(`${value}T12:00:00`).toLocaleDateString(locale, { dateStyle: "medium" }) : "";
  return (
    <Popover.Root open={open} onOpenChange={setOpen}>
      <Popover.Trigger id={id} ref={triggerRef} disabled={disabled}
        render={<Button size="sm" variant="outline" className={cn("h-9 w-full justify-start gap-2 rounded-lg border-input", !value && "text-muted-foreground")} />}>
        <CalendarDays size={14} />
        <span className="truncate">{display || t("choose_day")}</span>
      </Popover.Trigger>
      <DatePickerPopup ref={popupRef} container={container} className="w-[min(18rem,calc(100vw-3rem))]" aria-label={t("choose_day")}>
        <CalendarMonth value={value} max={max} onSelect={(day) => {
          onChange(day);
          setOpen(false);
        }} />
      </DatePickerPopup>
    </Popover.Root>
  );
}
