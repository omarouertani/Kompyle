"use client";

import { useState, useEffect, useCallback } from "react";
import type { CVData, CVLayout } from "@/types/cv";
import { emptyLayoutPage, removeLayoutPage } from "@/lib/cv-layout";

interface UsePageManagementArgs {
  layout: CVLayout;
  data: CVData;
  onChange: (newData: CVData, coalesceKey?: string) => void;
}

/** Gestion des pages du CV : index actif (clampé), ajout / suppression de page,
 *  et défilement automatique vers la page active. */
export function usePageManagement({ layout, data, onChange }: UsePageManagementArgs) {
  const [rawPageIndex, setActivePageIndex] = useState(0);
  // Clampé au nombre de pages réel (évite un index orphelin après suppression)
  const activePageIndex = Math.min(rawPageIndex, layout.pages.length - 1);

  useEffect(() => {
    document.getElementById(`cv-page-${activePageIndex}`)?.scrollIntoView({ behavior: "smooth", block: "nearest" });
  }, [activePageIndex]);

  const addPage = useCallback(() => {
    const nextPages = [...layout.pages, emptyLayoutPage()];
    onChange({ ...data, layout: { ...layout, pages: nextPages } });
    setActivePageIndex(nextPages.length - 1);
  }, [layout, data, onChange]);

  /** Supprime une page : celle d'index `pageIndex` si fourni (menu contextuel),
   *  sinon la page active.
   *
   *  Les sections de la page supprimée sont FUSIONNÉES dans une page voisine
   *  (jamais perdues — avant, elles disparaissaient silencieusement). On repart
   *  ensuite d'un placement automatique propre (positions absolues effacées) :
   *  cela évite le chevauchement en-tête (nom/photo) ↔ contenu observé en
   *  supprimant la page 1, et laisse le canvas recalculer un empilement mesuré,
   *  exactement comme lors d'un changement de template. */
  const removePage = useCallback(
    (pageIndex?: number) => {
      if (layout.pages.length <= 1) return;
      const idx = pageIndex ?? activePageIndex;
      if (idx < 0 || idx >= layout.pages.length) return;

      // ONE undo step; the reflow that follows is derived (no extra step).
      onChange({ ...data, layout: removeLayoutPage(layout, idx) }, "page-delete");
      setActivePageIndex(Math.min(idx, layout.pages.length - 2));
    },
    [layout, data, onChange, activePageIndex]
  );

  return { activePageIndex, setActivePageIndex, addPage, removePage };
}
