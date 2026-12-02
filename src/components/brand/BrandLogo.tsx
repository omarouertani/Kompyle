import React, { useId } from "react";
import { cn } from "@/lib/utils";
import { LOGO } from "./logo-data";

/** Small margin (viewBox units) after the K and after the word. */
const PAD = 6;

interface BrandLogoProps {
  /** Height in px; the widths follow the logo's proportions. */
  height?: number;
  className?: string;
  /** Accessible name. */
  label?: string;
}

/**
 * The Kompyle logo as in the title bar: the K alone; on hover or keyboard focus
 * of the surrounding link, "ompyle" slides out from behind it — the same motion
 * as the launch screen. Paths and sizes come from public/logo.svg
 * (src/components/brand/logo-data.ts, generated). Styles: .brand-logo in globals.css.
 */
export function BrandLogo({ height = 22, className, label = "Kompyle" }: BrandLogoProps) {
  const clipId = useId();
  const viewWidth = LOGO.wordRight + PAD;
  const scale = height / LOGO.height;
  const style = {
    height,
    "--logo-full": `${viewWidth * scale}px`,
    "--logo-collapsed": `${(LOGO.markRight + PAD) * scale}px`,
    // The word starts fully hidden behind the K (viewBox units = px inside the SVG).
    "--logo-word-hidden": `${-(LOGO.wordRight - LOGO.markRight)}px`,
  } as React.CSSProperties;

  return (
    <span className={cn("brand-logo", className)} style={style}>
      <svg viewBox={`0 0 ${viewWidth} ${LOGO.height}`} role="img" aria-label={label}>
        <defs>
          {/* The word is only visible to the right of the K. */}
          <clipPath id={clipId}>
            <rect x={LOGO.markRight} y={0} width={viewWidth} height={LOGO.height} />
          </clipPath>
        </defs>
        <g className="brand-mark" transform={LOGO.mark.transform ?? undefined}>
          {LOGO.mark.paths.map((d) => (
            <path key={d} d={d} />
          ))}
        </g>
        <g clipPath={`url(#${clipId})`}>
          <g className="brand-word-slide">
            <g className="brand-word" transform={LOGO.word.transform ?? undefined}>
              {LOGO.word.paths.map((d) => (
                <path key={d} d={d} />
              ))}
            </g>
          </g>
        </g>
      </svg>
    </span>
  );
}
