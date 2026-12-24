import { defaultKeywordRegistry, type KeywordCategory } from "@pranavraut033/ats-checker";
import { foldPhrase } from "../fold";
import { compact, normalizeText } from "../matching";
import type { RequirementCategory } from "../types";
import { OWN_ENTRIES } from "./own";

export interface TermCandidate {
  id: string;
  /** Spellings compared as whole words, never bent ("React" ≠ "Reacts"). */
  forms: string[];
  /** Folded phrases that mean the same thing (plural and gender ignored). */
  phrases?: string[];
  /** Folded phrases that are close: they only give a partial match. */
  related?: string[];
  category: RequirementCategory;
  soft?: boolean;
}

/** Short forms that are ordinary words or acronyms in CV/job vocabulary ("CV", "PR", "go", "R"). */
export const AMBIGUOUS_FORMS = new Set(["cv", "pr", "go", "r", "ap", "ar", "tf", "dl", "rl", "sem", "cro", "lean", "organization", "documentation", "creativity", "chef"]);

const categoryOf = (c: KeywordCategory): RequirementCategory => (c === "technical" || c === "tool" ? "skill" : "keyword");

/** A single word with a capital is a name ("Sage", "Notion"): spelled exactly, so "des notions de" never names a tool. */
const isName = (form: string) => !/\s/.test(form) && /\p{Lu}/u.test(form);

/** "goods-in" folds to "good" and "check-in" to "check": spelled exactly, or "Good communication" would name a warehouse skill. */
const losesMeaning = (form: string) => /[\s-]/.test(form) && !foldPhrase(form).includes(" ");

function build() {
  const packaged = defaultKeywordRegistry.map((e): TermCandidate => ({
    id: normalizeText(e.canonical),
    forms: [e.canonical, ...e.aliases].filter((f) => f.length >= 2 && !AMBIGUOUS_FORMS.has(normalizeText(f))),
    category: categoryOf(e.category),
    ...(e.category === "soft" ? { soft: true } : {}),
  }));
  const byForm = new Map<string, TermCandidate>();
  for (const e of packaged) for (const f of e.forms) if (!byForm.has(compact(f))) byForm.set(compact(f), e);

  const absorbed = new Set<TermCandidate>();
  const own = OWN_ENTRIES.map((o): TermCandidate => {
    const twins = [...new Set(o.forms.map((f) => byForm.get(compact(f))).filter((e) => e !== undefined))].filter((e) => !absorbed.has(e));
    twins.forEach((t) => absorbed.add(t));
    return {
      id: twins[0]?.id ?? o.id,
      forms: [...new Set([...o.forms, ...twins.flatMap((t) => t.forms)])],
      phrases: [...new Set(o.forms.filter((f) => !isName(f) && !losesMeaning(f)).map(foldPhrase))],
      category: twins[0] && o.category === "skill" ? twins[0].category : o.category,
      ...(o.soft || twins.some((t) => t.soft) ? { soft: true } : {}),
    };
  });
  return { own, packaged: packaged.filter((e) => !absorbed.has(e)) };
}

const { own, packaged } = build();
export const REGISTRY: readonly TermCandidate[] = [...own, ...packaged];

const BY_FORM = new Map<string, TermCandidate>();
for (const e of REGISTRY) for (const f of e.forms) { const k = compact(f); if (k && !BY_FORM.has(k)) BY_FORM.set(k, e); }

/** Names and package terms: looked up in the posting by exact spelling. */
export const SPELLED: readonly { candidate: TermCandidate; form: string; exactCase: boolean }[] = [
  ...own.flatMap((c) => c.forms.filter(isName).map((form) => ({ candidate: c, form, exactCase: true }))),
  ...own.flatMap((c) => c.forms.filter((f) => !isName(f) && !(c.phrases ?? []).includes(foldPhrase(f))).map((form) => ({ candidate: c, form, exactCase: false }))),
  ...packaged.flatMap((c) => c.forms.map((form) => ({ candidate: c, form, exactCase: false }))),
];

/** Kompyle phrases, by folded wording. */
export const PHRASES = new Map<string, TermCandidate>();
for (const c of own) for (const p of c.phrases ?? []) if (p && !PHRASES.has(p)) PHRASES.set(p, c);
export const MAX_PHRASE_WORDS = Math.max(5, ...[...PHRASES.keys()].map((p) => p.split(" ").length));

/** Registry entry with a form equal to `term` (case and punctuation ignored). */
export function registryEntry(term: string): TermCandidate | null {
  const key = compact(term);
  if (!key) return null;
  return BY_FORM.get(key) ?? PHRASES.get(foldPhrase(term)) ?? null;
}
