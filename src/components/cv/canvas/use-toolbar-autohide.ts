"use client";

import { useCallback, useEffect, useState, useSyncExternalStore, type FocusEvent, type RefObject } from "react";

const PINNED_KEY = "kompyle.canvasToolbar.pinned";
const DISCOVERED_KEY = "kompyle.canvasToolbar.discovered";
const FLAG_EVENT = "kompyle:toolbar-flag";

/** Délai avant repli quand la souris quitte la barre (évite le clignotement). */
const CLOSE_DELAY_MS = 350;

/** Éléments ouverts depuis la barre qui doivent la garder dépliée
 *  (menus, popovers, panneau Thème, menu Sections rendu en portail). */
const OPEN_POPOVER_SELECTOR = '[aria-expanded="true"]:not([aria-controls="canvas-toolbar-panel"]), .popover-surface, [data-toolbar-popover]';

function readFlag(key: string): boolean {
  try {
    return window.localStorage.getItem(key) === "1";
  } catch {
    return false;
  }
}

function writeFlag(key: string, value: boolean) {
  try {
    if (value) window.localStorage.setItem(key, "1");
    else window.localStorage.removeItem(key);
  } catch {
    /* stockage indisponible : l'état reste en mémoire pour la session */
  }
  window.dispatchEvent(new Event(FLAG_EVENT));
}

function subscribe(cb: () => void) {
  window.addEventListener(FLAG_EVENT, cb);
  window.addEventListener("storage", cb);
  return () => {
    window.removeEventListener(FLAG_EVENT, cb);
    window.removeEventListener("storage", cb);
  };
}

function useFlag(key: string, serverValue: boolean): boolean {
  return useSyncExternalStore(subscribe, () => readFlag(key), () => serverValue);
}

/**
 * Barre d'outils du canvas repliable : une fine bande signale sa présence,
 * elle se déplie au survol ou au focus clavier et se replie quand la souris
 * part — sauf si un menu ouvert depuis la barre est encore affiché, ou si
 * l'utilisateur l'a épinglée (préférence mémorisée).
 */
export function useToolbarAutoHide(wrapperRef: RefObject<HTMLDivElement | null>, { hold = false }: { hold?: boolean } = {}) {
  const pinned = useFlag(PINNED_KEY, false);
  // Côté serveur : « déjà découvert » pour ne pas faire clignoter l'indice.
  const discovered = useFlag(DISCOVERED_KEY, true);
  const [open, setOpen] = useState(false);
  const [hovering, setHovering] = useState(false);
  // Focus clavier (Tab) ou saisie dans un champ de la barre : on la garde ouverte.
  // Un bouton simplement cliqué à la souris ne compte pas.
  const [keyboardFocus, setKeyboardFocus] = useState(false);

  const hasOpenPopover = useCallback(() => {
    const el = wrapperRef.current;
    if (!el) return false;
    return !!el.querySelector(OPEN_POPOVER_SELECTOR);
  }, [wrapperRef]);

  const onEnter = useCallback(() => {
    setHovering(true);
    setOpen(true);
    if (!readFlag(DISCOVERED_KEY)) writeFlag(DISCOVERED_KEY, true);
  }, []);

  const onLeave = useCallback(() => setHovering(false), []);

  const onFocus = useCallback((e: FocusEvent<HTMLDivElement>) => {
    if (!(e.target as HTMLElement).matches(":focus-visible")) return;
    setKeyboardFocus(true);
    setOpen(true);
  }, []);

  const onBlur = useCallback((e: FocusEvent<HTMLDivElement>) => {
    const next = e.relatedTarget as Node | null;
    if (next && wrapperRef.current?.contains(next)) return;
    setKeyboardFocus(false);
  }, [wrapperRef]);

  // Repli différé : tant qu'un menu est ouvert (ou `hold`), on re-vérifie
  // périodiquement ; la barre se replie dès qu'il est fermé.
  useEffect(() => {
    if (!open || hovering || keyboardFocus || pinned) return;
    const id = window.setInterval(() => {
      if (hold || hasOpenPopover()) return;
      setOpen(false);
    }, CLOSE_DELAY_MS);
    return () => window.clearInterval(id);
  }, [open, hovering, keyboardFocus, pinned, hold, hasOpenPopover]);

  const togglePinned = useCallback(() => {
    writeFlag(PINNED_KEY, !readFlag(PINNED_KEY));
    setOpen(true);
  }, []);

  return {
    pinned,
    discovered,
    expanded: pinned || open,
    onEnter,
    onLeave,
    onFocus,
    onBlur,
    togglePinned,
  };
}
