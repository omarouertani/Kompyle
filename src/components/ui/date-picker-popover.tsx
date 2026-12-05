"use client";

import type { ComponentProps, ReactNode } from "react";
import { Popover } from "@base-ui/react/popover";
import { ChevronLeft, ChevronRight } from "@/components/icons";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

export function DatePickerPopup({ children, className, container, ...props }: ComponentProps<typeof Popover.Popup> & {
  container?: ComponentProps<typeof Popover.Portal>["container"];
}) {
  return (
    <Popover.Portal container={container}>
      <Popover.Positioner side="bottom" align="start" sideOffset={6} className="z-50">
        <Popover.Popup data-slot="date-picker-popup" className={cn(
          "popover-surface flex max-h-(--available-height) origin-(--transform-origin) flex-col gap-3 overflow-y-auto p-3",
          "data-open:animate-in data-open:fade-in-0 data-open:zoom-in-95 data-closed:animate-out data-closed:fade-out-0 data-closed:zoom-out-95",
          className,
        )} {...props}>
          {children}
        </Popover.Popup>
      </Popover.Positioner>
    </Popover.Portal>
  );
}

export function DatePickerNavigation({ children, previous, next, previousLabel, nextLabel }: {
  children: ReactNode;
  previous: () => void;
  next: () => void;
  previousLabel: string;
  nextLabel: string;
}) {
  return (
    <div className="flex items-center justify-between">
      <Button size="icon-xs" variant="ghost" onClick={previous} aria-label={previousLabel}><ChevronLeft size={14} /></Button>
      <span aria-live="polite" className="text-sm font-semibold tabular-nums">{children}</span>
      <Button size="icon-xs" variant="ghost" onClick={next} aria-label={nextLabel}><ChevronRight size={14} /></Button>
    </div>
  );
}
