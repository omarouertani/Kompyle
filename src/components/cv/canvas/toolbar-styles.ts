import { cn } from "@/lib/utils";

/** Pastille de la barre du canvas qui ouvre un panneau (Thème, Insérer, Calques). */
export function toolbarPill(active: boolean): string {
  return cn(
    "flex h-7 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-md px-2 text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
    active ? "bg-selected text-foreground" : "text-foreground/85 hover:bg-muted hover:text-foreground",
  );
}
