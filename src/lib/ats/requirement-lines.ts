import { credentialsIn } from "./credentials";
import { foldPhrase, foldTokens } from "./fold";
import {
  asksSomething,
  extractCertificationRequirements,
  extractLanguageRequirements,
  LANGUAGE_NAMES,
  OBLIGATION,
  statesDegree,
  statesYears,
  strongest,
  type JdLine,
} from "./jd-requirements";
import { escoSkill } from "./lexicon/esco";
import { MAX_PHRASE_WORDS, PHRASES, SPELLED, type TermCandidate } from "./lexicon/registry";
import { containsToken, tokenRegex } from "./matching";
import type { RequirementImportance } from "./types";

/**
 * Turns the lines of a posting into requirements. Each line is cut into
 * fragments ("React, Vue ou Angular"), known terms are looked up in them, and
 * what nobody recognises is kept as a leftover instead of being dropped.
 */

export interface FoundTerm {
  candidate: TermCandidate;
  /** Wording of the posting. */
  name: string;
  importance: RequirementImportance;
  mentions: number;
  evidence: string;
}

export interface FoundGroup {
  members: FoundTerm[];
  /** Alternative no lexicon knows ("PostgreSQL ou Zylog"). */
  unknown: string[];
  importance: RequirementImportance;
  evidence: string;
}

export interface Leftover {
  name: string;
  /** Describes how the person behaves: nothing a CV can prove, so it never holds back a score. */
  soft: boolean;
  importance: RequirementImportance;
  evidence: string;
}

export interface ReadPosting {
  terms: FoundTerm[];
  groups: FoundGroup[];
  leftovers: Leftover[];
  /** Lines whose degree is a named diploma, already in `terms`. */
  diplomaGroups: Set<number>;
}

interface Hit { start: number; end: number; candidates: TermCandidate[]; rank: number }
type Join = "and" | "or" | "comma" | "break";
interface Fragment { start: number; end: number; text: string; join: Join; hits: Hit[]; structured: boolean }

// "organisé(e)", "Rigoureux(se)": the brackets of an inclusive form separate nothing.
const SEPARATOR = /\s*(?:[,;•|]|\((?!\p{Ll}{1,5}\))|(?<!\(\p{Ll}{1,5})\)|:(?=\s))\s*|\s+[/–—-]\s+|\s+(et\/ou|et|and|und|sowie|ainsi que|as well as|ou|or|oder|mais|but|aber)\s+/giu;

const joinOf = (match: RegExpMatchArray): Join => {
  const word = match[1]?.toLowerCase();
  if (word) return /^(?:et\/ou|ou|or|oder)$/.test(word) ? "or" : "and";
  return match[0].trim() === "," ? "comma" : "break";
};

/** Words that carry no requirement of their own. */
const FILLER = new Set(foldPhrase(`
expérience expériences connaissance connaissances maîtrise pratique niveau minimum requis requise requises exigé exigée obligatoire obligatoires indispensable indispensables
souhaité souhaitée souhaités apprécié appréciée appréciés apprécié plus atout atouts serait seraient est sont être ou équivalent équivalente similaire similaires poste jour valide validité cours
bonne bon bonnes bons excellente excellent parfaite solide solides forte première premier vous vos votre avez êtes savez possédez maîtrisez justifiez titulaire formation diplôme type tel tels telle comme notamment
idéalement impératif impérativement confirmé confirmée capacité capacités aisance aise sens goût notions notion usage utilisation etc divers autres autre leur leurs ce cette ces qui que dont il elle se son sa ses nous très bien
habitude envie compétences compétence qualité qualités outil outils logiciel logiciels domaine secteur environnement contexte
experience experiences knowledge required requirement mandatory essential preferred plus bonus advantage desirable similar equivalent related strong good great excellent solid proven working hands-on hand deep previous prior valid current full
you have must be is are would as such like at least able ability skills skill skilled comfortable familiarity familiar proficiency proficient understanding use using etc other field role position degree qualified ideally nice we need
erfahrung erfahrungen berufserfahrung kenntnisse kenntnis sehr gute gut guter gutes sicherer sichere sicher umgang erforderlich zwingend wünschenswert vorteil idealerweise ist sind wäre sie haben hast du ihr ihre dein deine abgeschlossene abgeschlossenes mindestens gültiger gültige
beherrschen bereitschaft routine fundierte grundkenntnisse vergleichbar vergleichbare bereich auf als dich sich
`).split(" "));

const LEAD = new RegExp(`^(?:(?:${[
  "(?:vous|you|sie|du)\\s+(?:êtes\\s+(?:titulaire|diplômée?|à l['’]aise|capable)|must have|must|need|have|avez|savez|maîtrisez|possédez|justifiez|haben|beherrschen|hast)",
  "(?:une?|la|le|les|l['’]|des|de|du|d['’]|the|an?|eine?n?)(?=\\s|(?<=['’]))",
  "(?:parfaitement|bien|couramment|bonnes?|très|solides?|parfaite|réelle?|excellentes?|premi[èe]re|strong|good|great|excellent|solid|proven|previous|sound|sehr|gute[rsn]?|sichere[rsn]?|fundierte)",
  "(?:maîtrise|connaissances?|pratique|expériences?|expertise|notions?|aisance|usage|utilisation|goût|habitude|capacités?|à l['’]aise|experience|knowledge|understanding|familiarity|proficiency|ability|able|skilled|comfortable|erfahrung(?:en)?|kenntnisse|umgang|routine|bereitschaft)",
  "(?:et|and|und|ou|or|oder|as well as|ainsi que|including|incl\\.|such as|notamment|y compris|inklusive|sowie)(?=\\s)",
  "(?:de|du|des|d['’]|à|au|aux|en|avec|dans|sur|pour|of|in|with|to|at|mit|zu[mr]?|im|der|den|dem)(?=\\s|(?<=['’]))",
].join("|")})(?:(?<=['’])|(?![\\p{L}(])))\\s*`, "iu");
const TRAIL = /\s*(?:[.!…]+|(?:(?:est|sont|serait|seraient|is|are|would be|ist|sind|wäre)\s+)?(?:un\s+|an?\s+|von\s+)?(?:obligatoires?|exigée?s?|requise?s?|indispensables?|souhaitée?s?|appréciée?s?|plus|atouts?|required|essential|mandatory|preferred|desirable|beneficial|advantage|bonus|erforderlich|wünschenswert|vorteil))$/iu;

/** "Maîtrise AutoCAD", "Bonne connaissance des Eurocodes": asks for something without any heading. */
const ASKING = /^(?:(?:bonnes?|très bonnes?|solides?|parfaite|excellentes?|good|strong|solid|excellent|gute|sehr gute|fundierte)\s+)?(?:ma[iî]trise|connaissances?|compétences? en|aisance|capacités? [àa]|expérience|knowledge of|experience (?:in|with|of)|proficien\p{L}+|familiarity|kenntnisse|erfahrung)(?![\p{L}])/iu;

/** A sentence about the person rather than a list of skills. */
const CLAUSE = /(?<!\p{L})(?:vous|tu|toi|vos|votre|tes|qui|que|you|your|we|us|who|that|when|du|dich|dir|dein\p{L}*|sie|wir|uns\p{L}*|wenn|dass)(?!\p{L})/iu;
const MAX_LISTED_WORDS = 6;
/** A product, an acronym or a figure: something a CV could show. */
const NAMED = /\d|(?<!\p{L})\p{Lu}{2,}|\p{Ll}\p{Lu}/u;

const MAX_NAME = 120;

/** Shortest readable wording, always a piece of the posting line. */
export function requirementName(text: string): string {
  let name = text.trim();
  for (let i = 0; i < 8; i++) {
    const next = name.replace(LEAD, "").replace(TRAIL, "").trim();
    if (next === name || next.length < 2) break;
    name = next;
  }
  if (name.length <= MAX_NAME) return name;
  const cut = name.lastIndexOf(" ", MAX_NAME);
  return `${name.slice(0, cut > 40 ? cut : MAX_NAME)}…`;
}

/** Folded words that mean something in a fragment. */
export function meaningfulWords(text: string): string[] {
  return foldTokens(text).map((t) => t.key).filter((k) => !FILLER.has(k) && !/^\d+$/.test(k) && k.length > 1);
}

/** Runs of consecutive words, never across punctuation. */
function phraseHits(text: string, line: JdLine): Hit[] {
  const tokens = foldTokens(text);
  const strict = line.section === "required" || line.section === "preferred" || OBLIGATION.test(line.text);
  const hits: Hit[] = [];
  for (let i = 0; i < tokens.length; i++) {
    let phrase = "";
    for (let n = 1; n <= MAX_PHRASE_WORDS && i + n <= tokens.length; n++) {
      if (n > 1 && /[,;:()/.]/.test(text.slice(tokens[i + n - 2].end, tokens[i + n - 1].start))) break;
      phrase = n === 1 ? tokens[i].key : `${phrase} ${tokens[i + n - 1].key}`;
      const [start, end] = [tokens[i].start, tokens[i + n - 1].end];
      // "Sage-femme" or "Teil-Projektleitung": a hyphen makes another word.
      const own = PHRASES.get(phrase);
      if (own) hits.push({ start, end, candidates: [own], rank: 2 });
      else if (strict && n > 1) {
        const skill = escoSkill(phrase);
        if (skill) hits.push({ start, end, rank: 0, candidates: [{ id: skill.id, forms: [text.slice(start, end)], phrases: skill.same, related: skill.related, category: "skill" }] });
      }
    }
  }
  return hits;
}

interface Spelled { candidate: TermCandidate; re: RegExp; form: string; exactCase: boolean; own: boolean }

/** Named terms that the posting contains at least once. */
function spelledTerms(lines: JdLine[], extra: readonly TermCandidate[]): Spelled[] {
  const text = lines.filter(asksSomething).map((l) => l.text).join("\n");
  const all = [
    ...SPELLED.map((s) => ({ ...s, own: s.exactCase || !!s.candidate.phrases })),
    ...extra.flatMap((candidate) => candidate.forms.map((form) => ({ candidate, form, exactCase: false, own: false }))),
  ];
  return all.flatMap((s) => {
    const re = tokenRegex(s.form);
    return re?.test(text) ? [{ ...s, re: new RegExp(re.source, `g${re.flags}`) }] : [];
  });
}

function hitsOf(line: JdLine, spelled: Spelled[]): Hit[] {
  const { text } = line;
  const hits: Hit[] = [];
  const credentials = credentialsIn(text);
  for (const c of credentials) {
    const same = hits.find((h) => h.start === c.start && h.end === c.end);
    const candidate: TermCandidate = { id: c.id, forms: [c.name], category: "certification" };
    if (same) same.candidates.push(candidate);
    else hits.push({ start: c.start, end: c.end, candidates: [candidate], rank: 3 });
  }
  const about = line.section === "about";
  if (!about) hits.push(...phraseHits(text, line));
  for (const s of spelled) {
    if (about && (s.own || s.candidate.category === "keyword")) continue;
    for (const m of text.matchAll(s.re)) {
      if (s.exactCase && m[0] !== s.form) continue;
      // "Go above and beyond" is not the language.
      if (s.form === "Go" && /^\s+(?!(?:and|or|et|ou|und|oder)\s)\p{Ll}/u.test(text.slice(m.index + 2))) continue;
      hits.push({ start: m.index, end: m.index + m[0].length, candidates: [s.candidate], rank: 1 });
    }
  }
  // Longest wording first: "gestion de projet agile" before "agile".
  hits.sort((a, b) => b.end - b.start - (a.end - a.start) || b.rank - a.rank || a.start - b.start);
  const kept: Hit[] = [];
  for (const h of hits) if (!kept.some((k) => h.start < k.end && h.end > k.start)) kept.push(h);
  return kept.sort((a, b) => a.start - b.start);
}

/** "Kubernetes (EKS, GKE or similar)", "Bac+2 (BTS CG, DCG)": the brackets only give examples. */
const EXAMPLES = /\((?=[^)]*(?:similar|equivalent|équivalent|similaire|\betc\b|e\.g\.|\bex\b|par exemple|z\.\s?B\.|o\.\s?ä\.))[^)]*\)/giu;

function exampleSpans(text: string, hits: Hit[]): { start: number; end: number }[] {
  const spans = [...text.matchAll(EXAMPLES)].filter((m) => hits.some((h) => h.end <= m.index && m.index - h.end <= 2)).map((m) => ({ start: m.index, end: m.index + m[0].length }));
  for (const m of text.matchAll(/\([^)]*\)/gu)) if (statesDegree(text.slice(0, m.index)) && !hits.some((h) => h.candidates[0].category === "education" && h.end <= m.index)) spans.push({ start: m.index, end: m.index + m[0].length });
  return spans;
}

function fragmentsOf(text: string, hits: Hit[]): Fragment[] {
  const out: Fragment[] = [];
  let start = 0;
  let join: Join = "break";
  const push = (end: number) => {
    if (text.slice(start, end).trim()) out.push({ start, end, text: text.slice(start, end), join, hits: hits.filter((h) => h.start < end && h.end > start), structured: false });
  };
  for (const m of text.matchAll(SEPARATOR)) {
    const end = m.index + m[0].length;
    if (hits.some((h) => m.index < h.end && end > h.start && !(m.index >= h.end || end <= h.start))) continue;
    push(m.index);
    start = end;
    join = joinOf(m);
  }
  push(text.length);
  return out;
}

export function readPosting(lines: JdLine[], extra: readonly TermCandidate[]): ReadPosting {
  const spelled = spelledTerms(lines, extra);
  const languages = extractLanguageRequirements(lines).flatMap((l) => LANGUAGE_NAMES[l.language] ?? [l.surface]);
  const certificates = extractCertificationRequirements(lines).map((c) => c.key);
  const terms = new Map<string, FoundTerm>();
  const alone = new Set<string>();
  const groups = new Map<string, FoundGroup>();
  const leftovers = new Map<string, Leftover>();
  const diplomaGroups = new Set<number>();

  for (const line of lines) {
    if (!asksSomething(line)) continue;
    const { text } = line;
    const evidence = text.length > 200 ? `${text.slice(0, 197).trimEnd()}…` : text;
    let hits = hitsOf(line, spelled);
    const examples = exampleSpans(text, hits);
    const isExample = (x: { start: number; end: number }) => examples.some((e) => x.start >= e.start && x.end <= e.end);
    hits = hits.filter((h) => !isExample(h));
    if (hits.some((h) => h.candidates[0].category === "education")) diplomaGroups.add(line.group);
    const fragments = fragmentsOf(text, hits).filter((f) => !isExample(f));
    for (const f of fragments) {
      const years = statesYears(f.text);
      f.structured = years
        || (statesDegree(f.text) && !f.hits.some((h) => h.candidates[0].category === "education"))
        || languages.some((n) => containsToken(f.text, n))
        || certificates.some((k) => containsToken(f.text, k));
      // "3 ans d'expérience en soins intensifs" is one requirement: the duration, with its subject.
      // "NVQ Level 2 in Health and Social Care": the end of the title is not a skill.
      const before = fragments[fragments.indexOf(f) - 1];
      const title = before && f.join === "and" && (before.structured || before.hits.some((h) => h.candidates[0].category === "certification" || h.candidates[0].category === "education"));
      // "Flexibility to work evenings" asks for more than the quality it names: keep the whole wording.
      const rest = meaningfulWords(f.hits.reduceRight((t, h) => t.slice(0, Math.max(0, h.start - f.start)) + " " + t.slice(Math.max(0, h.end - f.start)), f.text));
      const vague = f.hits.length === 1 && f.hits[0].candidates[0].soft && rest.length >= 2;
      if (title || vague) {
        const dropped = new Set(f.hits.filter((h) => vague || h.rank === 0));
        f.hits = f.hits.filter((h) => !dropped.has(h));
        hits = hits.filter((h) => !dropped.has(h));
        }
      if (title && !f.hits.length && rest.length <= 2) f.structured = true;
      if (years) {
        const dropped = new Set(f.hits.filter((h) => h.rank !== 3 && (h.rank !== 1 || h.candidates[0].category !== "skill")));
        f.hits = f.hits.filter((h) => !dropped.has(h));
        hits = hits.filter((h) => !dropped.has(h));
      }
    }

    const found = (candidate: TermCandidate, hit: Hit): FoundTerm => {
      const importance = candidate.soft && line.importance === "critical" ? "important" : line.importance;
      const name = hit.candidates.length > 1 ? candidate.forms[0] : text.slice(hit.start, hit.end);
      const known = terms.get(candidate.id);
      if (!known) {
        const term = { candidate, name, importance, mentions: 1, evidence };
        terms.set(candidate.id, term);
        return term;
      }
      known.mentions++;
      if (strongest(known.importance, importance) !== known.importance) Object.assign(known, { importance, evidence });
      return known;
    };

    // Alternatives: fragments linked by commas and at least one "ou".
    const grouped = new Set<Hit>();
    const absorbed = new Set<Fragment>();
    for (let i = 0; i < fragments.length; i++) {
      let end = i;
      while (end + 1 < fragments.length && (fragments[end + 1].join === "comma" || fragments[end + 1].join === "or")) end++;
      const run = fragments.slice(i, end + 1);
      const at = i;
      i = end;
      if (!run.some((f, k) => k > 0 && f.join === "or")) continue;
      const byOr = (f: Fragment) => { const k = fragments.indexOf(f); return (k > at && f.join === "or") || fragments[k + 1]?.join === "or"; };
      if (run.some((f) => f.structured && byOr(f))) {
        for (const f of run) if (byOr(f) && !f.hits.length) absorbed.add(f);
        continue;
      }
      const options = run.flatMap((f, k) => (f.hits.length ? [k === 0 ? f.hits[f.hits.length - 1] : f.hits[0]] : []));
      const ids = [...new Set(options.flatMap((h) => h.candidates.map((c) => c.id)))];
      const unknown = run.filter((f) => !f.hits.length && byOr(f)).filter((f) => { const n = meaningfulWords(f.text).length; return n > 0 && n <= 3; });
      if (!options.length || ids.length + unknown.length < 2) {
        if (options.length) for (const f of run) if (byOr(f) && !f.hits.length && !meaningfulWords(f.text).length) absorbed.add(f);
        continue;
      }
      options.forEach((h) => grouped.add(h));
      unknown.forEach((f) => absorbed.add(f));
      const members = options.flatMap((h) => h.candidates.map((c) => found(c, h)));
      const key = [...ids].sort().join("|");
      const existing = groups.get(key);
      if (existing) existing.importance = strongest(existing.importance, line.importance);
      else groups.set(key, { members: [...new Set(members)], unknown: unknown.map((f) => requirementName(f.text)), importance: members.every((m) => m.candidate.soft) && line.importance === "critical" ? "important" : line.importance, evidence });
    }

    for (const h of hits) {
      if (grouped.has(h)) continue;
      // "CACES 1 ou 3": one certificate is enough.
      if (h.candidates.length > 1 && /\s(?:ou|or|oder)\s/iu.test(text.slice(h.start, h.end))) {
        const members = h.candidates.map((c) => found(c, h));
        groups.set(h.candidates.map((c) => c.id).sort().join("|"), { members, unknown: [], importance: line.importance, evidence });
        continue;
      }
      for (const c of h.candidates) { found(c, h); alone.add(c.id); }
    }

    // What is left, in the parts of the posting that state requirements.
    const asks = line.section === "required" || line.section === "preferred"
      || (line.section !== "about" && (OBLIGATION.test(text) || ASKING.test(text) || (line.importance === "optional" && /(?:^|\s)(?:est|sont|serait|seraient|is|are|would|ist|sind|wäre)\s/iu.test(text))));
    if (!asks) continue;
    const covered = (f: Fragment) => f.structured || f.hits.length > 0 || absorbed.has(f);
    const any = fragments.some(covered);
    const free: { start: number; end: number }[] = [];
    fragments.forEach((f, i) => {
      if (covered(f)) return;
      const words = meaningfulWords(f.text);
      if (!words.length) return;
      const linked = f.join === "and" || f.join === "or";
      const previous = fragments[i - 1];
      // "Soudure cuivre et acier", "Accueil téléphonique et physique": the tail of a known item.
      if (linked && previous && covered(previous) && words.length <= (previous.structured ? 2 : 1) && !/\p{Lu}|\d/u.test(f.text)) return;
      if (linked && previous?.structured && words.length <= 1) return;
      const last = free[free.length - 1];
      const short = !any && words.length <= 4;
      if (last && previous && last.end === previous.end && (linked || (!any && f.join === "comma" && !short))) last.end = f.end;
      else free.push({ start: f.start, end: f.end });
    });
    // Prose cut at every comma reads as nonsense: one sentence is one thing to check.
    const isClause = (f: { start: number; end: number }) => {
      const raw = text.slice(f.start, f.end);
      const wording = requirementName(raw);
      return CLAUSE.test(wording) || (/(?<!\p{L})du(?!\p{L})/iu.test(raw) && /^\p{Ll}+st\s/u.test(wording)) || meaningfulWords(wording).length > MAX_LISTED_WORDS;
    };
    const sentence = free.length > 1 && (free.some(isClause) || (free.length > 2 && free.some((f) => meaningfulWords(text.slice(f.start, f.end)).length > 2))) ? [{ start: free[0].start, end: free[free.length - 1].end }] : free;
    for (const { start, end } of sentence) {
      const name = requirementName(text.slice(start, end));
      const soft = isClause({ start, end }) && !NAMED.test(name);
      const key = foldPhrase(name);
      if (!key || !/\p{L}{2}/u.test(name)) continue;
      const known = leftovers.get(key);
      if (known) known.importance = strongest(known.importance, line.importance);
      else leftovers.set(key, { name, soft, importance: line.importance, evidence });
    }
  }

  return { terms: [...terms.values()].filter((t) => alone.has(t.candidate.id)), groups: [...groups.values()], leftovers: [...leftovers.values()], diplomaGroups };
}
