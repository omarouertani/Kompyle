"use client";

import { useEffect, useRef, useState } from "react";
import { cn } from "@/lib/utils";

export function usePaneSize(key: string, initial: number, min: number, max: number) {
  const clamp = (value: number) => Math.max(min, Math.min(max, Math.round(value)));
  const [size, setSize] = useState(initial);
  useEffect(() => {
    const timer = window.setTimeout(() => {
      try {
        const stored = Number(localStorage.getItem(key));
        if (Number.isFinite(stored) && stored > 0) setSize(Math.max(min, Math.min(max, stored)));
      } catch {
        // The splitter can still be used without storage.
      }
    }, 0);
    return () => window.clearTimeout(timer);
  }, [key, min, max]);

  return {
    size, min, max, initial,
    onResize(value: number, persist = false) {
      const next = clamp(value);
      setSize(next);
      if (persist) {
        try { localStorage.setItem(key, String(next)); } catch { /* Optional storage. */ }
      }
    },
  };
}

type PaneSize = ReturnType<typeof usePaneSize>;

export function PaneDivider({ pane, label, controls, orientation = "vertical", edge = "start", fraction = 1, className }: {
  pane: PaneSize;
  label: string;
  controls: string;
  orientation?: "vertical" | "horizontal";
  edge?: "start" | "end";
  fraction?: number;
  className?: string;
}) {
  const drag = useRef<{ pointerId: number; at: number; size: number; next: number } | null>(null);
  const divider = useRef<HTMLDivElement>(null);
  const [rendered, setRendered] = useState<{ size: number; available: number } | null>(null);
  const vertical = orientation === "vertical";
  const direction = edge === "start" ? 1 : -1;
  const maxFor = (available: number) => Math.max(pane.min,
    Math.min(pane.max, Math.floor(available * fraction), Math.floor(available - (vertical ? 330 : 160))));
  useEffect(() => {
    const target = document.getElementById(controls);
    const parent = divider.current?.closest<HTMLElement>("[data-docked]")?.closest<HTMLElement>("[data-desktop-workspace]") ?? divider.current?.parentElement;
    if (!target || !parent) return;
    const observer = new ResizeObserver(() => {
      const size = Math.round(vertical ? target.getBoundingClientRect().width : target.getBoundingClientRect().height);
      const available = vertical ? parent.clientWidth : parent.clientHeight;
      if (size > 0 && available > 0) {
        setRendered((previous) => previous?.size === size && previous.available === available ? previous : { size, available });
      }
    });
    observer.observe(target);
    observer.observe(parent);
    return () => observer.disconnect();
  }, [controls, vertical]);
  const coordinate = (event: React.PointerEvent) => vertical ? event.clientX : event.clientY;
  const elementSize = () => {
    const rect = document.getElementById(controls)?.getBoundingClientRect();
    return (vertical ? rect?.width : rect?.height) || pane.size;
  };
  const limit = (element: HTMLElement, size: number) => {
    const container = element.closest("[data-docked]")?.closest("[data-desktop-workspace]") ?? element.parentElement;
    const rect = container?.getBoundingClientRect();
    const available = vertical ? rect?.width : rect?.height;
    return Math.max(pane.min, Math.min(size, maxFor(available ?? Infinity)));
  };

  return (
    <div
      ref={divider} role="separator" tabIndex={0} aria-label={label} aria-controls={controls}
      aria-orientation={orientation} aria-valuemin={pane.min} aria-valuemax={maxFor(rendered?.available ?? Infinity)}
      aria-valuenow={Math.max(pane.min, Math.min(rendered?.size ?? pane.size, maxFor(rendered?.available ?? Infinity)))} title={label}
      className={cn("pane-divider relative z-10 flex shrink-0 touch-none items-center justify-center",
        vertical ? "w-2 cursor-col-resize" : "h-2 cursor-row-resize", className)}
      onKeyDown={(event) => {
        if (event.key === "Escape" && drag.current) {
          event.preventDefault();
          event.stopPropagation();
          const { pointerId, size } = drag.current;
          drag.current = null;
          if (event.currentTarget.hasPointerCapture(pointerId)) event.currentTarget.releasePointerCapture(pointerId);
          pane.onResize(size, true);
          return;
        }
        const increase = vertical ? "ArrowRight" : "ArrowDown";
        const decrease = vertical ? "ArrowLeft" : "ArrowUp";
        let next: number;
        if (event.key === increase || event.key === decrease) {
          next = elementSize() + (event.key === increase ? direction : -direction) * (event.shiftKey ? 48 : 16);
        } else if (event.key === "Home") next = pane.min;
        else if (event.key === "End") next = pane.max;
        else return;
        event.preventDefault();
        pane.onResize(limit(event.currentTarget, next), true);
      }}
      onPointerDown={(event) => {
        if (!event.isPrimary || event.button !== 0) return;
        event.currentTarget.focus({ preventScroll: true });
        const size = elementSize();
        drag.current = { pointerId: event.pointerId, at: coordinate(event), size, next: size };
        event.currentTarget.setPointerCapture(event.pointerId);
      }}
      onPointerMove={(event) => {
        const start = drag.current;
        if (!start || start.pointerId !== event.pointerId) return;
        start.next = limit(event.currentTarget, start.size + direction * (coordinate(event) - start.at));
        pane.onResize(start.next);
      }}
      onPointerCancel={event => {
        if (drag.current?.pointerId !== event.pointerId) return;
        const { size } = drag.current;
        drag.current = null;
        pane.onResize(size, true);
      }}
      onLostPointerCapture={(event) => {
        const start = drag.current;
        if (start?.pointerId !== event.pointerId) return;
        drag.current = null;
        pane.onResize(start.next, true);
      }}
      onDoubleClick={(event) => pane.onResize(limit(event.currentTarget, pane.initial), true)}
    >
      <span aria-hidden className={cn("rounded-full", vertical ? "h-8 w-0.5" : "h-0.5 w-8")} />
    </div>
  );
}
