"use client";

import { useRef, useState } from "react";
import { Popover } from "@base-ui/react/popover";
import { useTranslations } from "next-intl";
import { Check, Plus, X } from "@/components/icons";
import { Button } from "@/components/ui/button";
import { useDismiss } from "@/hooks/use-dismiss";
import { contrastRatio, fromHsl, normalizeColor, toHsl, type Hsl } from "@/lib/cv-colors";
import { cn } from "@/lib/utils";

const columns = 10;
const shades = [96, 80, 61, 45, 32, 20].flatMap((lightness, row) =>
  [0, 8, 30, 46, 148, 176, 201, 222, 263, 327].map((hue, column) =>
    fromHsl(column === 0
      ? { hue, saturation: 0, lightness: [100, 85, 65, 45, 23, 0][row] }
      : { hue, saturation: 68, lightness })));

type Props = { value?: string; rainbow?: boolean; label: string; onPick: (color: string) => void };

export function ColorPicker({ value, label, onPick, rainbow = false }: Props) {
  const [open, setOpen] = useState(false);
  const trigger = useRef<HTMLButtonElement>(null);
  const popup = useRef<HTMLDivElement>(null);
  useDismiss(open, () => setOpen(false), trigger, popup);
  const current = value && normalizeColor(value);
  const solid = current && !rainbow;
  return (
    <Popover.Root open={open} onOpenChange={setOpen}>
      <Popover.Trigger ref={trigger} title={label} aria-label={label}
        onMouseDown={e => e.preventDefault()}
        className={cn("grid shrink-0 place-items-center border border-black/15 ring-offset-panel hover:ring-2 hover:ring-primary/40 focus-visible:outline-focus",
          solid ? "size-6 rounded-md" : "size-7 rounded-full bg-[conic-gradient(#ef4444,#fbbf24,#22c55e,#06b6d4,#6366f1,#ec4899,#ef4444)]")}
        style={solid ? { backgroundColor: current } : undefined}>
        {!solid && <Plus size={18} className="rounded-full bg-panel p-0.5" />}
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Positioner sideOffset={6} align="end" className="z-[80]">
          <Popover.Popup ref={popup} data-slot="color-picker-popup" data-canvas-toolbar
            initialFocus={type => type === "keyboard"}
            finalFocus={type => type === "keyboard"}
            onKeyDown={e => { if (e.key === "Escape") { e.stopPropagation(); setOpen(false); trigger.current?.focus(); } }}
            className="popover-surface max-h-(--available-height) w-[min(310px,calc(100vw-24px))] overflow-y-auto p-3">
            <Palette value={current || "#214d87"} label={label} onPick={color => { setOpen(false); onPick(color); }} />
          </Popover.Popup>
        </Popover.Positioner>
      </Popover.Portal>
    </Popover.Root>
  );
}

function Palette({ value, label, onPick }: Props & { value: string }) {
  const t = useTranslations("Theme");
  const [hsl, setHsl] = useState(() => toHsl(value));
  const [input, setInput] = useState<string | null>(null);
  const [preview, setPreview] = useState<string | null>(null);
  const [cursor, setCursor] = useState(Math.max(0, shades.indexOf(value)));
  const hex = fromHsl(hsl);
  const valid = input === null || !!normalizeColor(input);
  const sample = preview ?? hex;
  const gradient = (key: keyof Hsl) => {
    if (key === "hue") return "linear-gradient(to right,#f00,#ff0,#0f0,#0ff,#00f,#f0f,#f00)";
    const stops = key === "lightness" ? [0, 50, 100] : [0, 100];
    return "linear-gradient(to right," + stops.map(n => fromHsl({ ...hsl, [key]: n })).join(",") + ")";
  };

  return (
    <div className="relative space-y-3">
      <div className="flex h-6 items-center pr-7">
        <Popover.Title className="min-w-0 flex-1 truncate text-xs font-semibold">{label}</Popover.Title>
      </div>
      <div className="grid grid-cols-10 gap-1" onPointerLeave={() => setPreview(null)} onBlur={() => setPreview(null)}>
        {shades.map((color, index) => (
          <button type="button" key={color} title={color} aria-label={color} tabIndex={index === cursor ? 0 : -1}
            aria-pressed={color === hex} style={{ backgroundColor: color }}
            className="grid aspect-square place-items-center rounded-md border border-black/10 hover:scale-110 focus-visible:outline-focus"
            onPointerEnter={() => setPreview(color)} onFocus={() => setPreview(color)}
            onMouseDown={e => e.preventDefault()} onClick={() => onPick(color)}
            onKeyDown={e => {
              const steps: Record<string, number> = { ArrowUp: -columns, ArrowDown: columns, ArrowLeft: -1, ArrowRight: 1 };
              if (!Object.hasOwn(steps, e.key)) return;
              e.preventDefault();
              const next = Math.min(shades.length - 1, Math.max(0, index + steps[e.key]));
              setCursor(next);
              e.currentTarget.parentElement?.querySelectorAll("button")[next]?.focus();
            }}>
            {color === hex && <Check size={14} color={contrastRatio(color, "#ffffff") > 4.5 ? "#fff" : "#000"} />}
          </button>
        ))}
      </div>
      <div className="space-y-1.5 border-t border-divider pt-2">
        {(["hue", "saturation", "lightness"] as const).map(key => (
          <label key={key} className="flex items-center gap-2 text-[11px]">
            <span className="w-16">{t(key)}</span>
            <input type="range" min={0} max={key === "hue" ? 360 : 100} value={Math.round(hsl[key])}
              className="h-3 min-w-0 flex-1 cursor-pointer appearance-none rounded-full border border-black/10 focus-visible:outline-focus [&::-webkit-slider-thumb]:size-4 [&::-webkit-slider-thumb]:appearance-none [&::-webkit-slider-thumb]:rounded-full [&::-webkit-slider-thumb]:border-2 [&::-webkit-slider-thumb]:border-white [&::-webkit-slider-thumb]:bg-zinc-800 [&::-webkit-slider-thumb]:shadow"
              style={{ background: gradient(key) }}
              onChange={e => { setInput(null); setHsl({ ...hsl, [key]: Number(e.target.value) }); }} />
            <span className="w-9 text-right tabular-nums text-muted-foreground">{Math.round(hsl[key])}{key === "hue" ? "°" : "%"}</span>
          </label>
        ))}
      </div>
      <div className="flex items-center gap-2">
        <div className="flex h-9 min-w-0 flex-1 items-center gap-2 rounded-lg border border-divider bg-background px-1">
          <div className="flex h-7 w-11 shrink-0 overflow-hidden rounded-md border border-black/10">
            <span className="flex-1" style={{ backgroundColor: value }} />
            <span className="flex-1" style={{ backgroundColor: sample }} />
          </div>
          <input type="text" aria-label={label + " HEX"} aria-invalid={!valid} spellCheck={false} value={preview ?? input ?? hex}
            className="min-w-0 flex-1 font-mono text-xs focus-visible:outline-focus aria-invalid:text-destructive"
            onFocus={e => e.target.select()} onChange={e => {
              setInput(e.target.value);
              const color = normalizeColor(e.target.value);
              if (color) setHsl(toHsl(color));
            }} onKeyDown={e => { if (e.key === "Enter" && valid) { e.preventDefault(); onPick(hex); } }} />
        </div>
        <Button type="button" size="sm" disabled={!valid} onClick={() => onPick(hex)}>{t("apply_picker")}</Button>
      </div>
      <Popover.Close aria-label={t("close_picker")} className="absolute right-0 top-0 rounded-md p-1 text-muted-foreground hover:bg-muted"><X size={15} /></Popover.Close>
    </div>
  );
}
