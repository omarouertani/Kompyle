"use client";

import { useCallback, useMemo, useSyncExternalStore } from "react";

/**
 * "I have it" / "I don't" answers, kept on this device and reused for the next
 * postings. Stored per person (name on the CV): a library can hold several.
 */
export const ATS_ANSWERS_KEY = "kompyle_ats_answers_v1";
const CHANGED = "kompyle:ats-answers";
const MAX_PER_PERSON = 500;

export type Answer = "has" | "lacks";
type Store = Record<string, Record<string, Answer>>;

let memory: string | null = null;
const read = (): string => {
  if (memory !== null) return memory;
  try { return localStorage.getItem(ATS_ANSWERS_KEY) ?? "{}"; } catch { return "{}"; }
};

/** Anything unexpected in storage is ignored, never thrown. */
export function parseAnswers(raw: string): Store {
  try {
    const value: unknown = JSON.parse(raw);
    if (!value || typeof value !== "object" || Array.isArray(value)) return {};
    return Object.fromEntries(Object.entries(value).flatMap(([person, answers]) => {
      if (!answers || typeof answers !== "object") return [];
      const kept = Object.entries(answers).filter((e): e is [string, Answer] => e[1] === "has" || e[1] === "lacks");
      return kept.length ? [[person, Object.fromEntries(kept)]] : [];
    }));
  } catch {
    return {};
  }
}

/** Same answer again: taken back. Oldest answers leave first. */
export function withAnswer(store: Store, person: string, id: string, answer: Answer): Store {
  const { [id]: previous, ...others } = store[person] ?? {};
  const next = previous === answer ? others : { ...others, [id]: answer };
  return { ...store, [person]: Object.fromEntries(Object.entries(next).slice(-MAX_PER_PERSON)) };
}

function write(store: Store) {
  const raw = JSON.stringify(store);
  try { localStorage.setItem(ATS_ANSWERS_KEY, raw); memory = null; } catch { memory = raw; }
  window.dispatchEvent(new Event(CHANGED));
}

function subscribe(notify: () => void) {
  window.addEventListener(CHANGED, notify);
  window.addEventListener("storage", notify);
  return () => {
    window.removeEventListener(CHANGED, notify);
    window.removeEventListener("storage", notify);
  };
}

export function useATSAnswers(personName: string) {
  const person = personName.normalize("NFKC").trim().toLowerCase();
  const raw = useSyncExternalStore(subscribe, read, () => "{}");
  const sets = useMemo(() => {
    const own = Object.entries(parseAnswers(raw)[person] ?? {});
    const of = (answer: Answer): ReadonlySet<string> => new Set(own.filter(([, a]) => a === answer).map(([id]) => id));
    return { has: of("has"), lacks: of("lacks") };
  }, [raw, person]);
  const answer = useCallback((id: string, value: Answer) => write(withAnswer(parseAnswers(read()), person, id, value)), [person]);
  const forget = useCallback(() => {
    const store = parseAnswers(read());
    delete store[person];
    write(store);
  }, [person]);
  return { ...sets, answer, forget };
}
