"use client";

import { useEffect, useMemo, useSyncExternalStore } from "react";
import type { CVProfile } from "./use-profile-manager";
import { addVisit, readVisits, workspaceDocuments } from "@/lib/workspace";

const key = "kompyle_document_visits_v1";
const changed = "kompyle:document-visits";
let memory: string | null = null;

function snapshot() {
  if (memory !== null) return memory;
  try { return localStorage.getItem(key); }
  catch { return null; }
}

function subscribe(refresh: () => void) {
  window.addEventListener("storage", refresh);
  window.addEventListener(changed, refresh);
  return () => {
    window.removeEventListener("storage", refresh);
    window.removeEventListener(changed, refresh);
  };
}

export function useWorkspaceDocuments(rows: CVProfile[], id: string | null, view: string) {
  const raw = useSyncExternalStore(subscribe, snapshot, () => null);
  useEffect(() => {
    if (!id || (view !== "cv" && view !== "letter")) return;
    const next = JSON.stringify(addVisit(readVisits(snapshot()), { id, kind: view, at: Date.now() }));
    try { localStorage.setItem(key, next); memory = null; }
    catch { memory = next; }
    window.dispatchEvent(new Event(changed));
  }, [id, view]);
  return useMemo(() => workspaceDocuments(rows, readVisits(raw)), [rows, raw]);
}
