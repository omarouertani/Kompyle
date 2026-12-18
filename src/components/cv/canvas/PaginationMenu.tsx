"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import {
  DropdownMenu, DropdownMenuTrigger, DropdownMenuContent, DropdownMenuGroup,
  DropdownMenuCheckboxItem, DropdownMenuItem,
} from "@/components/ui/dropdown-menu";
import { SeparatorHorizontal, Check } from "@/components/icons";
import type { CVData } from "@/types/cv";
import { defaultLayout, fragmentBase, getParentSectionId, paginationChoiceOf, setPaginationChoice, type PaginationChoice } from "@/lib/cv-layout";
import { isSectionBlock } from "./block-helpers";
import { cn } from "@/lib/utils";

interface PaginationMenuProps {
  data: CVData;
  /** Canvas blocks selected (the menu acts on one block of a section). */
  selectedIds: string[];
  pageCount: number;
  /** Page the selected block is on (0-based). */
  pageOf: (blockId: string) => number;
  /** Undoable change of the CV. */
  onChange: (data: CVData) => void;
  /** Paginate again (automatic layout) once the change is rendered. */
  onReflow?: () => void;
}

/**
 * Page break controls of the selected block: start it on a new page, on a
 * chosen page, or keep it with the next block. Stored with the block (saved,
 * undoable, same result in the PDF). Disabled with a tooltip when the
 * selection is not one block of a section.
 */
export function PaginationMenu({ data, selectedIds, pageCount, pageOf, onChange, onReflow }: PaginationMenuProps) {
  const t = useTranslations("Canvas");
  const [open, setOpen] = useState(false);

  // One block, or one whole section (Layers selects all its blocks): its title, else its first block.
  const bases = [...new Set(selectedIds.map(fragmentBase))];
  const sections = new Set(bases.map(getParentSectionId));
  const blockId = bases.length > 0 && bases.every(isSectionBlock) && (bases.length === 1 || sections.size === 1)
    ? bases.find((id) => id.startsWith("title_")) ?? bases[0]
    : null;
  const layout = data.layout ?? defaultLayout();
  const choice = blockId ? paginationChoiceOf(layout, blockId) : {};
  const isTitle = !!blockId?.startsWith("title_");
  const keepWithNext = choice.keepWithNext ?? isTitle;
  const current = blockId ? pageOf(blockId) : 0;

  const update = (patch: PaginationChoice) => {
    if (!blockId) return;
    onChange(setPaginationChoice(data, blockId, patch));
    onReflow?.();
  };

  const item = (label: string, active: boolean, onClick: () => void, hint?: string) => (
    <DropdownMenuCheckboxItem
      checked={active}
      closeOnClick={false}
      title={hint}
      onMouseDown={(e) => e.preventDefault()}
      onCheckedChange={onClick}
      className="flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-xs text-foreground data-highlighted:bg-surface-hover"
    >
      <span className="flex size-3.5 shrink-0 items-center justify-center">{active && <Check size={12} />}</span>
      <span>{label}</span>
    </DropdownMenuCheckboxItem>
  );

  return (
    <DropdownMenu open={open && !!blockId} onOpenChange={setOpen}>
      <DropdownMenuTrigger
        type="button"
        onMouseDown={(e) => e.preventDefault()}
        disabled={!blockId}
        aria-label={blockId ? t("pagination_menu") : t("pagination_menu_disabled")}
        title={blockId ? t("pagination_menu") : t("pagination_menu_disabled")}
        className={cn(
          "flex h-7 min-w-7 items-center justify-center rounded px-1 text-foreground/80 transition-colors hover:bg-muted hover:text-foreground",
          "disabled:cursor-not-allowed disabled:opacity-35 disabled:hover:bg-transparent",
          open && "bg-selected text-foreground",
        )}
      >
        <SeparatorHorizontal size={13} />
      </DropdownMenuTrigger>
      <DropdownMenuContent data-canvas-toolbar aria-label={t("pagination_menu")} className="w-64">
        <DropdownMenuGroup>
          <div className="px-2 pt-1 pb-1.5 text-xs font-semibold uppercase tracking-wide text-muted-foreground">
            {t("pagination_title")}
          </div>
          {item(t("pagination_break_before"), !!choice.breakBefore, () => update({ breakBefore: choice.breakBefore ? undefined : true }))}
          {item(
            t("pagination_keep_next"),
            keepWithNext,
            // Titles keep with next by default: storing `false` opts out; for other blocks `true` opts in.
            () => update({ keepWithNext: keepWithNext ? (isTitle ? false : undefined) : (isTitle ? undefined : true) }),
            t("pagination_keep_next_hint"),
          )}
          <div className="my-1 h-px bg-border/60" />
          <div className="px-2 pb-1 text-xs font-semibold uppercase tracking-wide text-muted-foreground">{t("pagination_move_to")}</div>
          <div className="flex flex-wrap gap-1 px-2 pb-1.5">
            {Array.from({ length: pageCount + 1 }, (_, p) => (
              <DropdownMenuItem
                key={p}
                onMouseDown={(e) => e.preventDefault()}
                aria-current={choice.startPage === p ? "page" : undefined}
                aria-label={t("pagination_move_to_page", { page: p + 1 })}
                // A flowing layout cannot move a block above earlier content: earlier pages
                // are only offered to undo a previous choice or in a layout placed by hand.
                disabled={(p === current && choice.startPage === undefined) || (layout.autoPaginated && p < current && choice.startPage === undefined)}
                onClick={() => update({ startPage: p === 0 ? undefined : p, ...(p === 0 ? { breakBefore: undefined } : {}) })}
                className={cn(
                  "h-6 min-w-6 rounded-md border border-border/70 px-1.5 text-xs font-semibold disabled:opacity-40",
                  choice.startPage === p || (p === current && choice.startPage === undefined) ? "bg-selected" : "hover:bg-muted",
                )}
              >
                {p + 1}
              </DropdownMenuItem>
            ))}
          </div>
          {choice.startPage !== undefined && item(t("pagination_auto"), false, () => update({ startPage: undefined }))}
          {!layout.autoPaginated && (
            <p className="px-2 pb-1.5 text-xs leading-snug text-muted-foreground">{t("pagination_manual_hint")}</p>
          )}
        </DropdownMenuGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
