/**
 * Light word folding for French, English and German: accents, case, plural and
 * gender endings. "Soins infirmiers" and "soin infirmier" fold to the same key.
 *
 * Used for lexicon phrases and free wording only, never for product names:
 * "React" and "Reacts" must stay different (see tokenRegex in matching.ts).
 */

const STOPWORDS = new Set([
  "le", "la", "les", "l", "un", "une", "de", "des", "du", "d", "et", "ou", "en", "a", "au", "aux", "dans", "sur", "avec", "pour", "par", "votre", "vos",
  "the", "an", "of", "and", "or", "in", "on", "to", "with", "for", "your", "our",
  "der", "die", "das", "den", "dem", "ein", "eine", "einen", "einer", "und", "oder", "im", "mit", "von", "fur", "zur", "zum",
]);

export function foldWord(word: string): string {
  let w = word.normalize("NFKD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replaceAll("ß", "ss").replaceAll("œ", "oe");
  if (/\d/.test(w)) return w;
  if (w.length >= 5 && /[^s][sx]$/.test(w)) w = w.slice(0, -1);
  for (const ending of ["en", "er", "es", "em", "e", "n"]) {
    if (w.length - ending.length >= 5 && w.endsWith(ending)) return w.slice(0, -ending.length);
  }
  return w;
}

export interface FoldedToken {
  key: string;
  start: number;
  end: number;
}

const WORD = /[\p{L}\p{N}][\p{L}\p{N}\p{M}+#]*/gu;

/** Folded words of a text with their position, small grammatical words left out. */
export function foldTokens(text: string): FoldedToken[] {
  const out: FoldedToken[] = [];
  for (const m of text.matchAll(WORD)) {
    const key = foldWord(m[0]);
    if (key && !STOPWORDS.has(key)) out.push({ key, start: m.index, end: m.index + m[0].length });
  }
  return out;
}

export const foldPhrase = (text: string): string => foldTokens(text).map((t) => t.key).join(" ");

/** First place where a folded phrase appears as consecutive words. */
export function findFolded(tokens: FoldedToken[], phrase: string): { start: number; end: number } | null {
  if (!phrase) return null;
  const words = phrase.split(" ");
  outer: for (let i = 0; i + words.length <= tokens.length; i++) {
    for (let j = 0; j < words.length; j++) if (tokens[i + j].key !== words[j]) continue outer;
    return { start: tokens[i].start, end: tokens[i + words.length - 1].end };
  }
  return null;
}
