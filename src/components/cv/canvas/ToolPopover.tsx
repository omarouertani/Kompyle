"use client";

import { useRef, type ReactNode } from "react";
import { IconButton } from "@/components/ui/icon-button";
import { Popover, PopoverContent } from "@/components/ui/popover";
import { useDismiss } from "@/hooks/use-dismiss";
import { cn } from "@/lib/utils";

type Props = {
  label: string;
  icon: ReactNode;
  open: boolean;
  disabled?: boolean;
  onOpenChange: (open: boolean) => void;
  children: ReactNode;
  className?: string;
  focusInput?: boolean;
};

/** Keep the active text selection until a command runs or the user edits a field. */
export function ToolPopover({ label, icon, open, disabled, onOpenChange, children, className, focusInput }: Props) {
  const trigger = useRef<HTMLButtonElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  useDismiss(open, () => onOpenChange(false), trigger, panel);
  return (
    <Popover.Root open={open} onOpenChange={onOpenChange}>
      <Popover.Trigger ref={trigger} disabled={disabled}
        render={<IconButton label={label} aria-pressed={open} onMouseDown={event => event.preventDefault()}>{icon}</IconButton>} />
      <PopoverContent ref={panel} data-canvas-toolbar aria-label={label}
        initialFocus={type => focusInput ? panel.current?.querySelector("input") ?? true : type === "keyboard"}
        finalFocus={type => type === "keyboard"}
        onMouseDown={event => { if (!(event.target instanceof HTMLInputElement)) event.preventDefault(); }}
        className={cn("p-2 text-xs", className)}>
        {children}
      </PopoverContent>
    </Popover.Root>
  );
}
