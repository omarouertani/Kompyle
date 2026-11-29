import { cn } from "@/lib/utils";

/** Pastille de la barre du canvas qui ouvre un panneau (Thème, Insérer, Calques). */
export function toolbarPill(active: boolean): string {
  return cn(
    "flex h-7 shrink-0 items-center gap-1 whitespace-nowrap rounded-md border border-border px-2.5 text-[11px] font-semibold shadow-sm transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
    active ? "bg-primary text-primary-foreground" : "bg-card text-foreground hover:bg-muted",
  );
}
