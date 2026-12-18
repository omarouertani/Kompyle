"use client";

import { ColorPicker } from "./ColorPicker";

import { IconButton } from "@/components/ui/icon-button";
import { FontFamilyPicker } from "./FontFamilyPicker";

import { useTranslations } from "next-intl";
import { useShortcutPlatform } from "@/lib/shortcuts";
import { shortcutKeys } from "@/lib/shortcut-bindings";
import {
  AlignStartVertical,
  AlignCenterVertical,
  AlignEndVertical,
  AlignStartHorizontal,
  AlignCenterHorizontal,
  AlignEndHorizontal,
  AlignVerticalSpaceAround,
  AlignHorizontalSpaceAround,
  Group,
  Ungroup,
  Bold,
  Italic,
  AArrowDown,
  AArrowUp,
} from "@/components/icons";
import { FONT_FAMILIES } from "@/lib/cv-fonts";

export type AlignKind =
  | "left"
  | "centerH"
  | "right"
  | "top"
  | "middleV"
  | "bottom"
  | "distV"
  | "distH";

interface MultiSelectToolbarProps {
  count: number;
  /** La sélection contient-elle au moins un bloc groupé ? */
  hasGroup: boolean;
  onAlign: (kind: AlignKind) => void;
  onGroup: () => void;
  onUngroup: () => void;
  /** Applique une couleur à tout le texte des blocs sélectionnés. */
  onApplyColor?: (color: string) => void;
  /** Applique une police à tout le texte des blocs sélectionnés. */
  onApplyFont?: (stack: string) => void;
  /** Bascule gras/italique sur tout le texte des blocs sélectionnés. */
  onToggle?: (command: "bold" | "italic") => void;
  /** Au moins un bloc sélectionné expose-t-il du texte formatable ? */
  canFormat?: boolean;
  /** Agrandit (> 1) ou réduit (< 1) le texte de tous les blocs sélectionnés. */
  onScaleText?: (factor: number) => void;
}

/** Pas d'agrandissement / réduction du texte d'une sélection (+10 % par clic). */
const TEXT_SCALE_STEP = 1.1;


/** Barre flottante d'alignement / distribution / groupement, affichée dès que
 *  2 blocs (ou plus) sont sélectionnés ensemble (style Canva). */
export function MultiSelectToolbar({ count, hasGroup, onAlign, onGroup, onUngroup, onApplyColor, onApplyFont, onToggle, canFormat, onScaleText }: MultiSelectToolbarProps) {
  const t = useTranslations("Canvas");
  const platform = useShortcutPlatform();
  if (count < 2) return null;

  const showFormat = !!onApplyColor && !!onApplyFont && !!onToggle && !!canFormat;

  return (
    <div
      data-canvas-toolbar
      className="absolute top-16 left-1/2 -translate-x-1/2 z-50 flex items-center gap-0.5 popover-surface p-0.5"
      onMouseDown={(e) => e.stopPropagation()}
    >
      <span className="px-1.5 text-xs font-semibold text-muted-foreground tabular-nums">{count}</span>
      <div className="w-px h-4 bg-border/60 mx-0.5" />
      {onScaleText && (
        <>
          <IconButton onClick={() => onScaleText(1 / TEXT_SCALE_STEP)} label={t("ms_text_smaller")}><AArrowDown size={14} /></IconButton>
          <IconButton onClick={() => onScaleText(TEXT_SCALE_STEP)} label={t("ms_text_larger")}><AArrowUp size={14} /></IconButton>
          <div className="w-px h-4 bg-border/60 mx-0.5" />
        </>
      )}
      {showFormat && (
        <>
          <FontFamilyPicker onChange={key => onApplyFont!(FONT_FAMILIES[key].stack)} title={t("ms_apply_font")} />
          <ColorPicker onPick={(c) => onApplyColor!(c)} label={t("ms_apply_color")} />
          <IconButton onClick={() => onToggle!("bold")} label={t("ms_apply_bold")}><Bold size={13} strokeWidth={2.5} /></IconButton>
          <IconButton onClick={() => onToggle!("italic")} label={t("ms_apply_italic")}><Italic size={13} strokeWidth={2.5} /></IconButton>
          <div className="w-px h-4 bg-border/60 mx-0.5" />
        </>
      )}
      <IconButton onClick={() => onAlign("left")} label={t("align_left")}><AlignStartVertical size={13} /></IconButton>
      <IconButton onClick={() => onAlign("centerH")} label={t("align_center_h")}><AlignCenterVertical size={13} /></IconButton>
      <IconButton onClick={() => onAlign("right")} label={t("align_right")}><AlignEndVertical size={13} /></IconButton>
      <div className="w-px h-4 bg-border/60 mx-0.5" />
      <IconButton onClick={() => onAlign("top")} label={t("align_top")}><AlignStartHorizontal size={13} /></IconButton>
      <IconButton onClick={() => onAlign("middleV")} label={t("align_middle_v")}><AlignCenterHorizontal size={13} /></IconButton>
      <IconButton onClick={() => onAlign("bottom")} label={t("align_bottom")}><AlignEndHorizontal size={13} /></IconButton>
      {count >= 3 && (
        <>
          <div className="w-px h-4 bg-border/60 mx-0.5" />
          <IconButton onClick={() => onAlign("distV")} label={t("distribute_v")}><AlignVerticalSpaceAround size={13} /></IconButton>
          <IconButton onClick={() => onAlign("distH")} label={t("distribute_h")}><AlignHorizontalSpaceAround size={13} /></IconButton>
        </>
      )}
      <div className="w-px h-4 bg-border/60 mx-0.5" />
      {hasGroup ? (
        <IconButton onClick={onUngroup} label={t("ungroup_tooltip", { shortcut: shortcutKeys("ungroupBlocks", platform).join("+") })}><Ungroup size={13} /></IconButton>
      ) : (
        <IconButton onClick={onGroup} label={t("group_tooltip", { shortcut: shortcutKeys("groupBlocks", platform).join("+") })}><Group size={13} /></IconButton>
      )}
    </div>
  );
}
