"use client";

import React, { useCallback, useMemo, useRef, useState } from "react";
import { ChevronRight } from "@/components/icons";
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuGroup, DropdownMenuItem, DropdownMenuSeparator,
  DropdownMenuSub, DropdownMenuSubTrigger,
} from "@/components/ui/dropdown-menu";

export interface ContextAction {
  label: string;
  icon?: React.ElementType;
  danger?: boolean;
  disabled?: boolean;
  /** Draws a separator above the item. */
  separator?: boolean;
  onSelect?: () => void;
  /** Opens a submenu instead of running an action. */
  children?: ContextAction[];
}

interface ActionMenuProps {
  x: number;
  y: number;
  items: ContextAction[];
  onClose: () => void;
  /** Extra attributes for the popup (e.g. `data-canvas-toolbar`). */
  contentProps?: Record<string, unknown>;
}

const dangerItem = "text-error data-highlighted:bg-error-bg data-highlighted:text-error [&_svg]:text-error";

function Items({ items, onClose, contentProps }: Pick<ActionMenuProps, "items" | "onClose" | "contentProps">) {
  return (
    <DropdownMenuGroup>
      {items.map(({ label, icon: Icon, separator, danger, disabled, onSelect, children }, index) => (
        <React.Fragment key={index}>
          {separator && <DropdownMenuSeparator />}
          {children ? (
            <DropdownMenuSub>
              <DropdownMenuSubTrigger disabled={disabled}>
                {Icon && <Icon size={14} />}{label}<ChevronRight className="ml-auto" />
              </DropdownMenuSubTrigger>
              <DropdownMenuContent side="right" align="start" aria-label={label} {...contentProps}>
                <Items items={children} onClose={onClose} contentProps={contentProps} />
              </DropdownMenuContent>
            </DropdownMenuSub>
          ) : (
            <DropdownMenuItem disabled={disabled} onClick={onSelect} className={danger ? dangerItem : undefined}>
              {Icon && <Icon size={14} />}
              {label}
            </DropdownMenuItem>
          )}
        </React.Fragment>
      ))}
    </DropdownMenuGroup>
  );
}

/** Menu opened at a point (right click, Menu key, Shift+F10). Closes on outside click and Esc. */
export function ActionMenu({ x, y, items, onClose, contentProps }: ActionMenuProps) {
  const anchor = useMemo(() => ({ getBoundingClientRect: () => new DOMRect(x, y, 0, 0) }), [x, y]);
  return (
    <DropdownMenu open onOpenChange={next => { if (!next) onClose(); }}>
      <DropdownMenuContent anchor={anchor} align="start" sideOffset={0} className="min-w-52" {...contentProps}>
        <Items items={items} onClose={onClose} contentProps={contentProps} />
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

/**
 * Right-click menu for list rows and cards. Spread `bind(items)` on the row:
 * the mouse opens the menu at the pointer; the Menu key and Shift+F10 (which
 * fire `contextmenu` on the focused element, without pointer coordinates)
 * open it under the row. Focus returns to the row when the menu closes.
 */
export function useContextMenu() {
  const [menu, setMenu] = useState<{ x: number; y: number; items: ContextAction[] } | null>(null);
  const origin = useRef<HTMLElement | null>(null);
  const bind = useCallback((items: ContextAction[] | (() => ContextAction[])) => ({
    onContextMenu: (event: React.MouseEvent<HTMLElement>) => {
      if (event.defaultPrevented) return;
      event.preventDefault();
      event.stopPropagation();
      const keyboard = event.nativeEvent.button !== 0 && event.nativeEvent.button !== 2 || (event.clientX === 0 && event.clientY === 0);
      const rect = event.currentTarget.getBoundingClientRect();
      origin.current = event.currentTarget;
      setMenu({
        x: keyboard ? rect.left + 12 : event.clientX,
        y: keyboard ? rect.bottom : event.clientY,
        items: typeof items === "function" ? items() : items,
      });
    },
  }), []);
  const close = useCallback(() => {
    setMenu(null);
    const target = origin.current;
    origin.current = null;
    // Only when focus was lost: an action that opened a dialog keeps the dialog's focus.
    requestAnimationFrame(() => {
      const lost = !document.activeElement || document.activeElement === document.body;
      if (lost && target?.isConnected) target.focus({ preventScroll: true });
    });
  }, []);
  const element = menu ? <ActionMenu x={menu.x} y={menu.y} items={menu.items} onClose={close} /> : null;
  return { bind, element };
}
