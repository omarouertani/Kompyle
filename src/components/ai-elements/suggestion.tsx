"use client";

import React from "react";
import { cn } from "@/lib/utils";

/** Liste de suggestions envoyables en un clic (pattern « Suggestion » d'AI Elements). */
export function Suggestions({ className, children }: { className?: string; children: React.ReactNode }) {
  return <div className={cn("flex flex-wrap justify-center gap-1.5", className)}>{children}</div>;
}

export function Suggestion({
  icon,
  children,
  className,
  ...props
}: React.ButtonHTMLAttributes<HTMLButtonElement> & { icon?: React.ReactNode }) {
  return (
    <button
      type="button"
      className={cn(
        "flex h-6 items-center gap-1 rounded-full border border-border px-2.5 text-[11px] text-muted-foreground transition-colors hover:bg-muted hover:text-foreground disabled:pointer-events-none disabled:opacity-50",
        className
      )}
      {...props}
    >
      {icon}
      {children}
    </button>
  );
}
