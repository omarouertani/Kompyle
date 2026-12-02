"use client";

/**
 * Icônes de l'application — FICHIER GÉNÉRÉ par scripts/animated-icons.mjs
 * (ne pas modifier à la main : éditer le manifeste puis lancer `sync`).
 *
 * Point d'import unique pour toutes les icônes (`@/components/icons`) :
 * - les icônes disponibles dans lucide-animated (src/components/icons/animated,
 *   installées depuis https://lucide-animated.com) sont animées ;
 * - les autres restent les icônes statiques de lucide-react.
 *
 * Les icônes animées gardent l'API de lucide-react (`size`, `className`,
 * `aria-*`) et s'animent au survol du bouton / lien / onglet qui les contient
 * (pas seulement de l'icône), ou de l'icône seule si elle est isolée.
 * L'animation est désactivée si l'utilisateur préfère réduire les animations.
 */

import { forwardRef, useEffect, useRef, type ComponentType, type RefAttributes } from "react";
import type { LucideIcon, LucideProps } from "lucide-react";
import { cn } from "@/lib/utils";
import { AArrowDownIcon as AnimatedAArrowDown } from "./animated/a-arrow-down";
import { AArrowUpIcon as AnimatedAArrowUp } from "./animated/a-arrow-up";
import { AlignCenterIcon as AnimatedAlignCenter } from "./animated/align-center";
import { AlignLeftIcon as AnimatedAlignLeft } from "./animated/align-left";
import { AlignRightIcon as AnimatedAlignRight } from "./animated/align-right";
import { ArrowDownIcon as AnimatedArrowDown } from "./animated/arrow-down";
import { ArrowUpIcon as AnimatedArrowUp } from "./animated/arrow-up";
import { BoldIcon as AnimatedBold } from "./animated/bold";
import { BriefcaseBusinessIcon as AnimatedBriefcase } from "./animated/briefcase-business";
import { CalendarDaysIcon as AnimatedCalendarDays } from "./animated/calendar-days";
import { CheckIcon as AnimatedCheck } from "./animated/check";
import { CircleCheckIcon as AnimatedCheckCircle2 } from "./animated/circle-check";
import { ChevronDownIcon as AnimatedChevronDown } from "./animated/chevron-down";
import { ChevronLeftIcon as AnimatedChevronLeft } from "./animated/chevron-left";
import { ChevronRightIcon as AnimatedChevronRight } from "./animated/chevron-right";
import { ChevronUpIcon as AnimatedChevronUp } from "./animated/chevron-up";
import { CircleHelpIcon as AnimatedCircleHelp } from "./animated/circle-help";
import { CopyIcon as AnimatedCopy } from "./animated/copy";
import { DownloadIcon as AnimatedDownload } from "./animated/download";
import { ExternalLinkIcon as AnimatedExternalLink } from "./animated/external-link";
import { EyeIcon as AnimatedEye } from "./animated/eye";
import { EyeOffIcon as AnimatedEyeOff } from "./animated/eye-off";
import { FileTextIcon as AnimatedFileText } from "./animated/file-text";
import { FolderGit2Icon as AnimatedFolderGit2 } from "./animated/folder-git-2";
import { GraduationCapIcon as AnimatedGraduationCap } from "./animated/graduation-cap";
import { GripVerticalIcon as AnimatedGripVertical } from "./animated/grip-vertical";
import { HistoryIcon as AnimatedHistory } from "./animated/history";
import { ItalicIcon as AnimatedItalic } from "./animated/italic";
import { LanguagesIcon as AnimatedLanguages } from "./animated/languages";
import { LayersIcon as AnimatedLayers } from "./animated/layers";
import { Link2Icon as AnimatedLink2 } from "./animated/link-2";
import { LockIcon as AnimatedLock } from "./animated/lock";
import { LockOpenIcon as AnimatedLockOpen } from "./animated/lock-open";
import { Maximize2Icon as AnimatedMaximize2 } from "./animated/maximize-2";
import { MoonIcon as AnimatedMoon } from "./animated/moon";
import { PaletteIcon as AnimatedPalette } from "./animated/palette";
import { PanelLeftCloseIcon as AnimatedPanelLeftClose } from "./animated/panel-left-close";
import { PanelLeftOpenIcon as AnimatedPanelLeftOpen } from "./animated/panel-left-open";
import { PlusIcon as AnimatedPlus } from "./animated/plus";
import { RedoIcon as AnimatedRedo2 } from "./animated/redo";
import { RotateCCWIcon as AnimatedRotateCcw } from "./animated/rotate-ccw";
import { SearchIcon as AnimatedSearch } from "./animated/search";
import { ShieldCheckIcon as AnimatedShieldCheck } from "./animated/shield-check";
import { SlidersHorizontalIcon as AnimatedSlidersHorizontal } from "./animated/sliders-horizontal";
import { SparklesIcon as AnimatedSparkles } from "./animated/sparkles";
import { SunIcon as AnimatedSun } from "./animated/sun";
import { UnderlineIcon as AnimatedUnderline } from "./animated/underline";
import { UndoIcon as AnimatedUndo2 } from "./animated/undo";
import { UploadIcon as AnimatedUpload } from "./animated/upload";
import { UserIcon as AnimatedUser } from "./animated/user";
import { WrenchIcon as AnimatedWrench } from "./animated/wrench";
import { XIcon as AnimatedX } from "./animated/x";
import { BotMessageSquareIcon as AnimatedBotMessageSquare } from "./animated/bot-message-square";
import { FilePenLineIcon as AnimatedFilePenLine } from "./animated/file-pen-line";
import { ScanTextIcon as AnimatedScanText } from "./animated/scan-text";
import { GaugeIcon as AnimatedGauge } from "./animated/gauge";
import { SettingsIcon as AnimatedSettings } from "./animated/settings";

export * from "lucide-react";

interface AnimationHandle {
  startAnimation: () => void;
  stopAnimation: () => void;
}

type AnimatedComponent = ComponentType<{ size?: number; className?: string } & RefAttributes<AnimationHandle>>;

/** Éléments dont le survol déclenche l'animation de l'icône qu'ils contiennent. */
const HOVER_TRIGGER =
  'button, a, summary, label, [role="button"], [role="tab"], [role="menuitem"], [role="menuitemradio"], [role="option"], [role="radio"], [data-icon-trigger]';

function prefersReducedMotion() {
  return typeof window !== "undefined" && window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
}

function animated(Icon: AnimatedComponent, name: string): LucideIcon {
  const Wrapped = forwardRef<SVGSVGElement, LucideProps>(function AnimatedLucideIcon(
    // strokeWidth / absoluteStrokeWidth : le tracé est piloté par l'animation.
    // eslint-disable-next-line @typescript-eslint/no-unused-vars
    { size = 24, className, style, color, strokeWidth, absoluteStrokeWidth, children, ...rest },
    // eslint-disable-next-line @typescript-eslint/no-unused-vars
    _ref,
  ) {
    const hostRef = useRef<HTMLSpanElement>(null);
    const handleRef = useRef<AnimationHandle>(null);

    useEffect(() => {
      const host = hostRef.current;
      if (!host) return;
      const target = (host.parentElement?.closest(HOVER_TRIGGER) as HTMLElement | null) ?? host;
      const start = () => {
        if (!prefersReducedMotion()) handleRef.current?.startAnimation();
      };
      const stop = () => handleRef.current?.stopAnimation();
      target.addEventListener("pointerenter", start);
      target.addEventListener("pointerleave", stop);
      return () => {
        target.removeEventListener("pointerenter", start);
        target.removeEventListener("pointerleave", stop);
      };
    }, []);

    const px = typeof size === "number" ? size : Number.parseFloat(String(size)) || 24;
    // Taille donnée par une classe (size-4, h-3 w-3…) : l'icône remplit son conteneur.
    const sizedByClass = /(^|\s)(size|w|h)-/.test(className ?? "");
    const labelled = Boolean(rest["aria-label"]);

    return (
      <span
        {...(rest as Record<string, unknown>)}
        ref={hostRef}
        data-icon={name}
        role={labelled ? "img" : undefined}
        aria-hidden={labelled ? undefined : true}
        className={cn("inline-flex w-fit shrink-0 items-center justify-center", sizedByClass && "[&_svg]:size-full", className)}
        style={color ? { ...style, color } : style}
      >
        <Icon ref={handleRef} size={px} className="contents" />
        {children}
      </span>
    );
  });
  Wrapped.displayName = name;
  return Wrapped as unknown as LucideIcon;
}

export const AArrowDown = animated(AnimatedAArrowDown, "AArrowDown");
export const AArrowUp = animated(AnimatedAArrowUp, "AArrowUp");
export const AlignCenter = animated(AnimatedAlignCenter, "AlignCenter");
export const AlignLeft = animated(AnimatedAlignLeft, "AlignLeft");
export const AlignRight = animated(AnimatedAlignRight, "AlignRight");
export const ArrowDown = animated(AnimatedArrowDown, "ArrowDown");
export const ArrowUp = animated(AnimatedArrowUp, "ArrowUp");
export const Bold = animated(AnimatedBold, "Bold");
export const Briefcase = animated(AnimatedBriefcase, "Briefcase");
export const CalendarDays = animated(AnimatedCalendarDays, "CalendarDays");
export const Check = animated(AnimatedCheck, "Check");
export const CheckCircle2 = animated(AnimatedCheckCircle2, "CheckCircle2");
export const ChevronDown = animated(AnimatedChevronDown, "ChevronDown");
export const ChevronLeft = animated(AnimatedChevronLeft, "ChevronLeft");
export const ChevronRight = animated(AnimatedChevronRight, "ChevronRight");
export const ChevronUp = animated(AnimatedChevronUp, "ChevronUp");
export const CircleHelp = animated(AnimatedCircleHelp, "CircleHelp");
export const Copy = animated(AnimatedCopy, "Copy");
export const Download = animated(AnimatedDownload, "Download");
export const ExternalLink = animated(AnimatedExternalLink, "ExternalLink");
export const Eye = animated(AnimatedEye, "Eye");
export const EyeOff = animated(AnimatedEyeOff, "EyeOff");
export const FileText = animated(AnimatedFileText, "FileText");
export const FolderGit2 = animated(AnimatedFolderGit2, "FolderGit2");
export const GraduationCap = animated(AnimatedGraduationCap, "GraduationCap");
export const GripVertical = animated(AnimatedGripVertical, "GripVertical");
export const History = animated(AnimatedHistory, "History");
export const Italic = animated(AnimatedItalic, "Italic");
export const Languages = animated(AnimatedLanguages, "Languages");
export const Layers = animated(AnimatedLayers, "Layers");
export const Link2 = animated(AnimatedLink2, "Link2");
export const Lock = animated(AnimatedLock, "Lock");
export const LockOpen = animated(AnimatedLockOpen, "LockOpen");
export const Maximize2 = animated(AnimatedMaximize2, "Maximize2");
export const Moon = animated(AnimatedMoon, "Moon");
export const Palette = animated(AnimatedPalette, "Palette");
export const PanelLeftClose = animated(AnimatedPanelLeftClose, "PanelLeftClose");
export const PanelLeftOpen = animated(AnimatedPanelLeftOpen, "PanelLeftOpen");
export const Plus = animated(AnimatedPlus, "Plus");
export const Redo2 = animated(AnimatedRedo2, "Redo2");
export const RotateCcw = animated(AnimatedRotateCcw, "RotateCcw");
export const Search = animated(AnimatedSearch, "Search");
export const ShieldCheck = animated(AnimatedShieldCheck, "ShieldCheck");
export const SlidersHorizontal = animated(AnimatedSlidersHorizontal, "SlidersHorizontal");
export const Sparkles = animated(AnimatedSparkles, "Sparkles");
export const Sun = animated(AnimatedSun, "Sun");
export const Underline = animated(AnimatedUnderline, "Underline");
export const Undo2 = animated(AnimatedUndo2, "Undo2");
export const Upload = animated(AnimatedUpload, "Upload");
export const User = animated(AnimatedUser, "User");
export const Wrench = animated(AnimatedWrench, "Wrench");
export const X = animated(AnimatedX, "X");
export const BotMessageSquare = animated(AnimatedBotMessageSquare, "BotMessageSquare");
export const FilePenLine = animated(AnimatedFilePenLine, "FilePenLine");
export const ScanText = animated(AnimatedScanText, "ScanText");
export const Gauge = animated(AnimatedGauge, "Gauge");
export const Settings = animated(AnimatedSettings, "Settings");
