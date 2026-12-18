"use client";

import type { ComponentProps, ReactNode } from "react";
import { PopoverContent } from "./popover";
import { ChevronLeft, ChevronRight } from "@/components/icons";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

export function DatePickerPopup({ className, ...props }: ComponentProps<typeof PopoverContent>) {
  return <PopoverContent data-slot="date-picker-popup" className={cn("flex flex-col gap-3 p-3", className)} {...props} />;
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
