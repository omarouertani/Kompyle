"use client";

import { useEffect, useState } from "react";
import { ChevronDown, Download } from "@/components/icons";
import { OPEN_EXPORT_EVENT } from "@/lib/shortcuts";
import { Button } from "@/components/ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Spinner } from "@/components/ui/motion";

export interface DownloadFormat {
  /** Identifiant stable (pdf, docx, txt). */
  id: string;
  /** Nom court du format, affiché tel quel (« PDF »). */
  label: string;
  /** À quoi sert ce format, en une ligne. */
  description?: string;
  onSelect: () => void;
  /** Génération en cours pour ce format. */
  busy?: boolean;
}

interface DownloadMenuProps {
  /** Libellé du bouton (« Télécharger »). */
  label: string;
  /** Libellé pendant une génération (« Génération… »). */
  busyLabel: string;
  formats: DownloadFormat[];
}

/**
 * Bouton de téléchargement unique de l'app. Plusieurs formats : bouton principal
 * + menu (le premier format est le format recommandé). Un seul format : bouton
 * simple, de même apparence.
 */
export function DownloadMenu({ label, busyLabel, formats }: DownloadMenuProps) {
  const busy = formats.some((f) => f.busy);
  const [open, setOpen] = useState(false);

  // Export shortcut (Ctrl+Shift+E): the menu of the visible document opens.
  useEffect(() => {
    const onOpen = () => {
      if (busy) return;
      if (formats.length === 1) formats[0].onSelect();
      else setOpen(true);
    };
    window.addEventListener(OPEN_EXPORT_EVENT, onOpen);
    return () => window.removeEventListener(OPEN_EXPORT_EVENT, onOpen);
  }, [busy, formats]);
  const content = busy ? (
    <>
      <Spinner size={14} />
      {busyLabel}
    </>
  ) : (
    <>
      <Download />
      {label}
    </>
  );

  if (formats.length === 1) {
    return (
      <Button className="h-8 shrink-0 rounded-lg px-3.5 text-xs" disabled={busy} onClick={formats[0].onSelect}>
        {content}
      </Button>
    );
  }

  return (
    <DropdownMenu open={open} onOpenChange={setOpen}>
      <DropdownMenuTrigger
        disabled={busy}
        render={
          <Button className="h-8 shrink-0 rounded-lg px-3.5 text-xs">
            {content}
            {!busy && <ChevronDown className="opacity-70" />}
          </Button>
        }
      />
      <DropdownMenuContent className="w-64">
        {formats.map((f) => (
          <DropdownMenuItem key={f.id} onClick={f.onSelect} className="items-start py-1.5">
            <span className="mt-px w-10 shrink-0 rounded border border-border px-1 py-px text-center text-[10px] font-semibold tracking-wide text-foreground">
              {f.label}
            </span>
            {f.description && <span className="text-[12px] leading-snug text-muted-foreground">{f.description}</span>}
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
