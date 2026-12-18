"use client";

import React, { useMemo } from "react";
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuGroup, DropdownMenuItem, DropdownMenuSeparator,
} from "@/components/ui/dropdown-menu";

export interface ContextMenuItem {
  label: string;
  icon?: React.ElementType;
  danger?: boolean;
  /** Ligne de séparation au-dessus de l'item. */
  separator?: boolean;
  onClick: () => void;
}

interface ContextMenuProps {
  x: number;
  y: number;
  items: ContextMenuItem[];
  onClose: () => void;
}

/** Menu contextuel léger (clic droit) — se ferme sur clic extérieur ou Échap. */
export function ContextMenu({ x, y, items, onClose }: ContextMenuProps) {
  const anchor = useMemo(() => ({ getBoundingClientRect: () => new DOMRect(x, y, 0, 0) }), [x, y]);
  return (
    <DropdownMenu open onOpenChange={next => { if (!next) onClose(); }}>
      <DropdownMenuContent anchor={anchor} align="start" sideOffset={0} data-canvas-toolbar className="min-w-52">
        <DropdownMenuGroup>
          {items.map(({ label, icon: Icon, separator, danger, onClick }, index) => (
            <React.Fragment key={index}>
              {separator && <DropdownMenuSeparator />}
              <DropdownMenuItem
                onClick={onClick}
                className={danger ? "text-error data-highlighted:bg-error-bg data-highlighted:text-error [&_svg]:text-error" : undefined}
              >
                {Icon && <Icon size={14} />}
                {label}
              </DropdownMenuItem>
            </React.Fragment>
          ))}
        </DropdownMenuGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
