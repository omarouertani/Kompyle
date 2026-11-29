import { cn } from "@/lib/utils";

/** Shared building blocks of the ATS report (one visual language for every panel). */

export function Panel({ className, children }: { className?: string; children: React.ReactNode }) {
  return <section className={cn("rounded-xl border border-border/70 bg-card p-5 shadow-sm sm:p-6", className)}>{children}</section>;
}

export function PanelHeader({ title, meta }: { title: string; meta?: string }) {
  return (
    <div className="mb-4 flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
      <h3 className="text-base font-semibold text-foreground">{title}</h3>
      {meta && <span className="text-xs text-muted-foreground">{meta}</span>}
    </div>
  );
}

export function Eyebrow({ children }: { children: React.ReactNode }) {
  return <span className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">{children}</span>;
}

export function Empty({ children }: { children: React.ReactNode }) {
  return <p className="text-sm text-muted-foreground">{children}</p>;
}

export function Dot({ color, className }: { color: string; className?: string }) {
  return <span aria-hidden className={cn("size-1.5 shrink-0 rounded-full", className)} style={{ backgroundColor: color }} />;
}

/** Small neutral label (category, importance, source). */
export function Tag({ children, color, className }: { children: React.ReactNode; color?: string; className?: string }) {
  return (
    <span
      className={cn("inline-flex items-center gap-1 rounded-md border border-border px-1.5 py-0.5 text-[10px] font-medium leading-none text-muted-foreground", className)}
      style={color ? { color, borderColor: `color-mix(in oklab, ${color} 40%, transparent)` } : undefined}
    >
      {children}
    </span>
  );
}
