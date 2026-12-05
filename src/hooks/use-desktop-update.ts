"use client";

import { useSyncExternalStore } from "react";
import { getDesktop, type DesktopUpdateState, type DesktopUpdatesBridge } from "@/lib/desktop";

/**
 * The desktop update state (one per window, owned by the main process). Every
 * view — banner, Settings, title-bar indicator — reads this same store, so
 * reopening Settings shows a download in progress or a ready update at once.
 */
let current: DesktopUpdateState | null = null;
let started = false;
const listeners = new Set<() => void>();

function emit(next: DesktopUpdateState | null) {
  current = next;
  for (const fn of listeners) fn();
}

function bridge(): DesktopUpdatesBridge | null {
  return getDesktop()?.updates ?? null;
}

function startOnce() {
  if (started) return;
  const b = bridge();
  if (!b) return;
  started = true;
  b.onChange((state) => emit(state));
  void b.getState().then((state) => {
    if (state) emit(state);
  });
}

function subscribe(fn: () => void) {
  startOnce();
  listeners.add(fn);
  return () => {
    listeners.delete(fn);
  };
}

/** The update state, or null on the web and in older desktop shells. */
export function useDesktopUpdate(): DesktopUpdateState | null {
  return useSyncExternalStore(subscribe, () => current, () => null);
}

/** Actions of the desktop updater (null on the web). */
export function desktopUpdates(): DesktopUpdatesBridge | null {
  return bridge();
}

// ── Banner memory: one notice per version ─────────────────────────────────

const DISMISSED_KEY = "kompyle_update_dismissed";
const READY_KEY = "kompyle_update_ready_seen";

function read(key: string): string | null {
  try {
    return window.localStorage.getItem(key);
  } catch {
    return null;
  }
}
function write(key: string, value: string) {
  try {
    window.localStorage.setItem(key, value);
  } catch {
    /* without storage the banner may show again next launch */
  }
  // New snapshot: the views re-read the banner memory.
  emit(current ? { ...current } : current);
}

/** The "available" notice was dismissed for this version. */
export const availableDismissed = (version: string | null) => !!version && read(DISMISSED_KEY) === version;
export const dismissAvailable = (version: string) => write(DISMISSED_KEY, version);
/** The "ready to install" notice was answered ("Later") for this version. */
export const readySeen = (version: string | null) => !!version && read(READY_KEY) === version;
export const markReadySeen = (version: string) => write(READY_KEY, version);
