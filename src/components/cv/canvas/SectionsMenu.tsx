"use client";

import { useRef, useState } from "react";
import { useDismiss } from "@/hooks/use-dismiss";
import { Popover, PopoverContent } from "@/components/ui/popover";
import { useTranslations } from "next-intl";
import { LayoutPanelLeft } from "@/components/icons";
import type { CVData } from "@/types/cv";
import LayoutManager from "../LayoutManager";
import { toolbarPill } from "./toolbar-styles";

/** Bouton « Sections » de la barre d'outils du canvas : afficher / masquer,
 *  renommer les sections et ajouter une section libre (repris de l'ancien
 *  formulaire « Éditer le CV »). */
export function SectionsMenu({ data, onChange }: { data: CVData; onChange: (data: CVData) => void }) {
  const tu = useTranslations("UI");
  const [open, setOpen] = useState(false);
  const trigger = useRef<HTMLButtonElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  useDismiss(open, () => setOpen(false), trigger, panel);

  return (
    <Popover.Root open={open} onOpenChange={setOpen}>
      <Popover.Trigger ref={trigger} className={toolbarPill(open)} aria-label={tu("sections")}>
        <LayoutPanelLeft size={14} />
        <span className="toolbar-pill-label">{tu("sections")}</span>
      </Popover.Trigger>
      <PopoverContent ref={panel} data-canvas-toolbar aria-label={tu("sections")}
        className="flex max-h-[min(70dvh,var(--available-height))] w-72 cursor-default flex-col p-3 select-text"
        onMouseDown={event => event.stopPropagation()}>
        <LayoutManager data={data} onChange={onChange} />
      </PopoverContent>
    </Popover.Root>
  );
}
