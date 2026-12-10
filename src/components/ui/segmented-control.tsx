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
  const name = React.useId();
  return (
    <div
      role="radiogroup"
      aria-label={ariaLabel}
      className={cn(fullWidth ? "flex w-full" : "inline-flex", "h-8 shrink-0 items-center gap-0.5 rounded-lg border border-divider bg-transparent p-0.5", className)}
    >
      {options.map((opt) => {
        const active = opt.value === value;
        return (
          <label
            key={opt.value}
            title={opt.title}
            className={cn(
              "relative inline-flex h-full min-w-0 cursor-pointer items-center justify-center gap-1.5 rounded-md px-2.5 text-xs font-medium transition-colors",
              fullWidth && "flex-1",
              opt.disabled && "cursor-not-allowed opacity-40",
              "has-focus-visible:outline-2 has-focus-visible:outline-offset-1 has-focus-visible:outline-focus",
              active
                ? "bg-selected text-foreground"
                : "text-muted-foreground hover:bg-muted hover:text-foreground",
            )}
          >
            <input name={name} type="radio" checked={active} disabled={opt.disabled}
              className="sr-only" onChange={() => onChange(opt.value)} />
            {opt.icon}
            {opt.label}
          </label>
        );
      })}
    </div>
  );
}
