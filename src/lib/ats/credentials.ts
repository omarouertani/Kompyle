/**
 * Driving licences and CACES certificates, read the same way in the posting and
 * in the CV: "CACES R489 cat. 1, 3 et 5" holds three certificates, and
 * "Permis C" is not "Permis B".
 */
export interface Credential {
  id: string;
  name: string;
  start: number;
  end: number;
}

const CLASS = String.raw`(?:AM|A[12]?|BE?|B1|C1E?|CE?|D1E?|DE?|L|T)`;
const CLASSES = String.raw`${CLASS}(?:\s*(?:,|/|&|et|ou|and|or|und|oder)\s*${CLASS})*(?![\p{L}\p{N}])`;
const LICENCES = [
  new RegExp(String.raw`(?<![\p{L}])(?:[Pp]ermis|PERMIS)(?:\s+de\s+conduire)?\s+(?:(?:de\s+)?(?:cat[ée]gorie|type)s?\s+)?(${CLASSES})`, "gu"),
  new RegExp(String.raw`(?<![\p{L}])(?:[Ff]ührerschein|FS)(?:\s+der)?\s+(?:Klassen?|Kl\.)\s*(${CLASSES})`, "gu"),
  /(?<![\p{L}])permis\s+de\s+conduire(?![\p{L}])/giu,
  /(?<![\p{L}])(?:driving|driver['’]?s?)\s+licen[cs]e(?![\p{L}])/giu,
  /(?<![\p{L}])(?:pkw-)?führerschein(?![\p{L}])/giu,
];
const CACES = /(?<![\p{L}])CACES(?:\s*®)?(?:\s*\(?\s*R\.?\s?(\d{3})(?:[A-C](?![\p{L}]))?\)?)?(?:\s*(?:cat(?:[ée]gories?|s)?\.?|type|n°))?\s*(nacelle|grue|\d[A-C]?(?:\s*(?:,|\/|&|et|ou|and|-)\s*\d[A-C]?)*(?![\p{L}\p{N}]))?/giu;
/** Families whose name is commonly used instead of the number. */
const CACES_FAMILY: Record<string, string> = { "486": "nacelle", "490": "grue", "483": "grue" };

export function credentialsIn(text: string): Credential[] {
  const out: Credential[] = [];
  const free = (start: number, end: number) => !out.some((c) => start < c.end && end > c.start);
  for (const re of LICENCES) {
    for (const m of text.matchAll(re)) {
      const [start, end] = [m.index, m.index + m[0].length];
      if (!free(start, end)) continue;
      const classes = m[1] ? [...m[1].matchAll(new RegExp(CLASS, "gu"))].map((c) => c[0]) : ["B"];
      for (const c of new Set(classes)) out.push({ id: `licence-${c.toLowerCase()}`, name: classes.length > 1 ? `${m[0].slice(0, m[0].indexOf(m[1])).trim()} ${c}` : m[0], start, end });
    }
  }
  for (const m of text.matchAll(CACES)) {
    const [start, end] = [m.index, m.index + m[0].trimEnd().length];
    const family = CACES_FAMILY[m[1] ?? ""];
    const kinds = /^\d/.test(m[2] ?? "") && !family ? m[2].split(/[^\dA-Ca-c]+/).filter((k) => /^\d/.test(k)) : [m[2]?.toLowerCase() ?? family ?? ""];
    for (const k of new Set(kinds)) out.push({ id: k ? `caces-${k.toLowerCase()}` : "caces", name: k ? `CACES ${k}` : "CACES", start, end });
  }
  return out;
}

/** True when holding `held` satisfies `wanted`: any CACES for a bare "CACES", 1A for 1. */
export function satisfies(held: string, wanted: string): boolean {
  if (held === wanted) return true;
  if (wanted === "caces") return held.startsWith("caces");
  if (/^caces-\d$/.test(wanted)) return held.startsWith(wanted);
  if (/^caces-\d[a-c]$/.test(wanted)) return held === wanted.slice(0, -1);
  return /^licence-(?:b|c|d)$/.test(wanted) && held === `${wanted}e`;
}
