"use client";

import * as React from "react";
import { cn } from "@/lib/utils";

export interface SegmentedOption<T extends string> {
  value: T;
  label: React.ReactNode;
  icon?: React.ReactNode;
  disabled?: boolean;
  /** Infobulle (ex. pourquoi l'option est désactivée). */
  title?: string;
}

/**
 * Sélecteur à segments (ex. Éditeur / Aperçu PDF) : fond transparent avec un
 * liseré, segment actif en accent doux de la marque — pas de piste grise.
 */
export function SegmentedControl<T extends string>({
  value,
  options,
  onChange,
  className,
  fullWidth = false,
  "aria-label": ariaLabel,
}: {
  value: T;
  options: SegmentedOption<T>[];
  onChange: (value: T) => void;
  className?: string;
  /** Segments de même largeur occupant toute la ligne. */
  fullWidth?: boolean;
  "aria-label"?: string;
}) {
  return (
    <div
      role="tablist"
      aria-label={ariaLabel}
      className={cn(fullWidth ? "flex w-full" : "inline-flex", "h-8 shrink-0 items-center gap-0.5 rounded-lg border border-border bg-card p-0.5 shadow-xs", className)}
    >
      {options.map((opt) => {
        const active = opt.value === value;
        return (
          <button
            key={opt.value}
            type="button"
            role="tab"
            aria-selected={active}
            disabled={opt.disabled}
            title={opt.title}
            onClick={() => onChange(opt.value)}
            className={cn(
              "inline-flex h-full min-w-0 items-center justify-center gap-1.5 rounded-md px-3 text-xs font-semibold transition-colors",
              fullWidth && "flex-1",
              "disabled:cursor-not-allowed disabled:opacity-40 disabled:hover:bg-transparent disabled:hover:text-muted-foreground",
              "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
              active
                ? "bg-primary/10 text-primary ring-1 ring-inset ring-primary/20"
                : "text-muted-foreground hover:bg-muted/60 hover:text-foreground",
            )}
          >
            {opt.icon}
            {opt.label}
          </button>
        );
      })}
    </div>
  );
}
