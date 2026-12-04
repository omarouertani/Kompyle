"use client";

import * as React from "react";
import { Button } from "@/components/ui/button";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { cn } from "@/lib/utils";

type IconButtonProps = Omit<React.ComponentProps<typeof Button>, "size" | "children"> & {
  /** Accessible name and tooltip text. */
  label: string;
  /** Optional keyboard shortcut shown in the tooltip. */
  shortcut?: string;
  size?: "xs" | "sm";
  children: React.ReactNode;
};

/**
 * Icon-only button with a tooltip (Cursor / v0 style). The label is always the
 * accessible name; the button never grows to reveal it.
 */
export function IconButton({ label, shortcut, size = "xs", variant = "ghost", className, children, ...props }: IconButtonProps) {
  return (
    <Tooltip>
      <TooltipTrigger
        render={
          <Button
            variant={variant}
            size={size === "xs" ? "icon-xs" : "icon-sm"}
            aria-label={label}
            className={cn(
              "text-muted-foreground hover:text-foreground aria-pressed:bg-muted aria-pressed:text-foreground [&_svg:not([class*='size-'])]:size-3.5",
              className,
            )}
            {...props}
          >
            {children}
          </Button>
        }
      />
      <TooltipContent>
        {label}
        {shortcut && <kbd className="ml-1 font-sans text-[10px] opacity-70">{shortcut}</kbd>}
      </TooltipContent>
    </Tooltip>
  );
}
