import { cn } from "@/lib/utils";

export function Kbd({ className, ...props }: React.ComponentProps<"kbd">) {
  return <kbd data-slot="kbd" className={cn(
    "inline-flex min-h-5 min-w-5 items-center justify-center rounded border border-current/25 px-1.5 font-sans text-xs font-medium",
    className,
  )} {...props} />;
}
