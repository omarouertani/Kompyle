import { stripHtml } from "@/utils/strip-html";
import type { RequirementImportance } from "./types";
import { containsToken, normalizeText, tokenRegex } from "./matching";

/**
 * Deterministic job-posting parser (French, English and German).
 *
 * @pranavraut033/ats-checker only understands English cues ("required",
 * "nice to have", "5+ years"). Kompyle postings are often French, so the
 * importance of each line, the years, degrees and languages are read here
 * with explicit, testable rules.
 */

/** Unicode word boundary: JS `\b` is ASCII-only, so "souhaité" or "maîtrise" would never match. */
const UB = String.raw`(?:(?<![\p{L}\p{N}_])(?=[\p{L}\p{N}_])|(?<=[\p{L}\p{N}_])(?![\p{L}\p{N}_]))`;
function ure(re: RegExp): RegExp {
  return new RegExp(re.source.replaceAll(String.raw`\b`, UB), re.flags.includes("u") ? re.flags : `${re.flags}u`);
}

/** Part of the posting a line belongs to, from the last heading above it. */
export type JdSection = "required" | "preferred" | "duties" | "benefits" | "about" | null;

export interface JdLine {
  text: string;
  importance: RequirementImportance;
  /** Index of the original line: clauses split from one line share it. */
  group: number;
  section: JdSection;
  /** Title or section heading: names the job, asks for nothing. */
  heading?: boolean;
  /** The posting says it is NOT needed ("aucune connaissance de Java n'est nécessaire"). */
  waived?: boolean;
}

const REQUIRED_HEADER = ure(/\b(requirements?|required|must[- ]haves?|qualifications|what you(?:'ll)? (?:bring|need)|who you are|your profile|profil recherch[ée]|votre profil|comp[ée]tences requises|pr[ée]requis|exigences|vous (?:avez|ma[iî]trisez|poss[ée]dez)|ce que nous attendons|anforderungen|voraussetzungen|(?:ihr|dein) profil)\b/iu);
const PREFERRED_HEADER = ure(/\b(nice[- ]to[- ]haves?|bonus(?: points)?|preferred(?: qualifications)?|pluses|a plus|atouts?|serait un plus|appr[ée]ci[ée]s?|souhait[ée]s?|id[ée]alement|les petits plus|desirable|wünschenswert|von vorteil)\b/iu);

/** Whole headings, with or without a colon. */
const HEADINGS: [JdSection, RegExp][] = [
  ["benefits", /^(?:what['’]s in it for you|what you(?:'ll| will)? get|(?:les |vos )?(?:avantages|atouts) (?:de |du |chez )(?:notre |l'|nos )?\S.{0,25}|(?:was wir (?:dir|ihnen) bieten|das bekommst du|dein benefit|freu dich auf|darauf kannst du dich freuen)|ce qu(?:e l'on|'on|e nous) (?:te|vous) (?:propose|r[ée]serve|offre)(?:ns)?|(?:vos |nos |les )?avantages(?: sociaux)?|(?:ce que )?nous (?:vous )?(?:offrons|proposons)|ce que nous (?:vous )?(?:offrons|proposons)|(?:la )?r[ée]mun[ée]ration(?: et avantages)?|salaire|conditions(?: de travail)?|horaires?|(?:our |the )?benefits|(?:our )?perks(?: and benefits)?|what we offer|we offer|our offer|salary|compensation|working hours|wir bieten(?: ihnen| dir)?|das bieten wir(?: ihnen| dir)?|unser angebot|benefits|ihre vorteile|deine vorteile|(?:l'offre|notre offre)|pourquoi nous rejoindre.*|why join us.*)$/iu],
  ["duties", /^(?:(?:ta|tes|ton|deine|dein) (?:missions?|r[ôo]le|quotidien|rolle|job)|(?:vos|votre) quotidien|was dich erwartet|was du (?:machst|tust)|das machst du|(?:vos |les )?(?:principales )?missions?(?: principales)?|(?:vos |les )?(?:responsabilit[ée]s|t[âa]ches|activit[ée]s)(?: principales)?|votre r[ôo]le|(?:le |descriptif du |description du )?poste|(?:key |main |your )?(?:responsibilities|duties|tasks)|your role|the role|about the (?:role|job)|what you(?:'ll| will) do|(?:ihre |deine )?aufgaben|das erwartet (?:sie|dich)|ihre t[äa]tigkeiten)$/iu],
  ["about", /^(?:informations? (?:suppl[ée]mentaires?|compl[ée]mentaires?)|additional information|(?:notre |le )?processus de recrutement|(?:our |the )?(?:hiring|interview) process|bewerbungsprozess|(?:kontakt|so bewirbst du dich)|[àa] propos(?: de nous)?|qui sommes[- ]nous|notre (?:entreprise|soci[ée]t[ée])|l'entreprise|about us|who we are|our company|the company|[üu]ber uns|wer wir sind|das unternehmen|about (?!you\b|the (?:role|job)\b)\S.{0,30}|[àa] propos (?:de |d['’]|du )(?!vous|poste).{1,30})$/iu],
  ["preferred", /^(?:(?:les |vos )?(?:petits )?(?:plus|atouts)|(?:serait |seraient )?(?:un |des )?(?:plus|atouts)|(?:id[ée]alement|souhait[ée]s?|appr[ée]ci[ée]s?)|(?:comp[ée]tences|qualit[ée]s) (?:souhait[ée]es|appr[ée]ci[ée]es)|nice[- ]to[- ]haves?|bonus(?: points)?|preferred(?: qualifications| skills)?|desirable(?: criteria| skills)?|w[üu]nschenswert|von vorteil|das w[äa]re (?:toll|von vorteil))$/iu],
  ["required", /^(?:et si (?:nous parlions de |c'[ée]tait |on parlait de )?(?:vous|toi)|(?:et )?vous(?: dans tout [çc]a)?|(?:other |minimum |basic |technical )requirements|was du mitbring(?:st|en solltest)|das bringst du mit|das zeichnet dich aus|who we(?:'re| are) looking for|ton profil|(?:vous [êe]tes|tu es) (?:le|la|notre) .{0,30}|(?:le |votre |ton )?profil(?: recherch[ée]| souhait[ée]| id[ée]al| du candidat)?|(?:vos |les )?comp[ée]tences(?: (?:requises|attendues|techniques|cl[ée]s|n[ée]cessaires|et qualit[ée]s|professionnelles))*|(?:les )?(?:pr[ée]requis|exigences|qualifications)(?: (?:requises|du poste))?|vous (?:avez|[êe]tes|ma[iî]trisez|poss[ée]dez|disposez de)|ce que nous (?:attendons|recherchons)|qualit[ée]s requises|formation(?: et exp[ée]rience)?|exp[ée]rience(?: requise)?|(?:the |job |key |minimum )?requirements?|(?:required |key |essential )?(?:skills|qualifications)(?: and experience| required)?|required|must[- ]haves?|essential(?: criteria| skills)?|what (?:you(?:'ll| will)? (?:bring|need|have)|we(?:'re| are) looking for)|who you are|about you|you have|your (?:profile|skills|background)|(?:ihre |deine |unsere )?(?:anforderungen|voraussetzungen|qualifikationen|kenntnisse)(?: an (?:sie|dich))?|(?:ihr |dein |das )?(?:anforderungs)?profil|(?:das |was )(?:bringst du|bringen sie|du|sie)(?: mitbring(?:st|en)| mit)|was wir erwarten|sie bringen mit|du bringst mit|must have)$/iu],
];

/** Free wording of the same headings ("Was wir Dir bieten", "What Makes You a Fit (all programs)"), for short lines that carry no bullet. */
const LOOSE_HEADINGS: [JdSection, RegExp][] = [
  ["preferred", /^(?:nice to have|bonus points|preferred|desirable|les (?:petits )?plus|von vorteil)(?![\p{L}])/iu],
  ["required", /^(?:what you(?:'ll| will)? (?:need|bring|have)|what makes you|what we(?:'re| are)? (?:look|expect)|(?:ce )?que l'on attend|vos atouts pour|qui [êe]tes[- ]vous|was (?:du|sie) mitbring|wir (?:stellen uns vor|suchen dich)|(?:our |the |notre )?(?:tech(?:nology|nical)?[- ]stack|stack technique)|environnement technique|qualifications?(?![\p{L}])|who you are|(?:langues|certifications)(?: \p{L}+)?$)/iu],
  ["duties", /^(?:(?:your|the|deine|ihre) (?:role|rolle)(?![\p{L}])|about the (?:role|job|position)|(?:what )?you(?:'ll| will)(?: (?:do|own|work on))?$|duties|(?:vos|tes|nos) (?:principales )?missions|(?:deine|ihre) aufgaben)/iu],
  ["benefits", /(?<![\p{L}])(?:benefits|perks|avantages|vorteile)(?![\p{L}])|^(?:what (?:you can expect|we offer|you get)|ce que (?:l'on|nous|on) .{0,8}(?:propos|offr|r[ée]serv)|nous vous offrons|pourquoi|warum|why|was (?:wir .{0,12}bieten|macht (?:es|uns))|das erwartet (?:dich|sie) bei|bei uns kannst|(?:deine|ihre) (?:entwicklung|vorteile))/iu],
  ["about", /^(?:about|[üu]ber|our (?:mission|people|culture|core values|values|approach|team|story)|who we are|what we(?:'re| are) doing|how (?:we|you'll) (?:work|hire|use)|what this role is not|equal opportunity|(?:deine|ihre) bewerbung|haben wir|informations? concernant|l'adn|lieu de travail|(?:le |un |notre )?(?:process|processus|parcours)(?: de)? recrutement|un process)/iu],
];

/** Pay, leave and perks, wherever they are written. */
const PERK = ure(/\b(?:401\s?\(?k\)?|(?:health|dental|vision|medical|life) (?:insurance|coverage|benefits|plan)|paid (?:time off|parental|volunteer|leave|vacation|holidays?)|(?:unlimited|flexible|generous) (?:pto|vacation)|(?:parental|maternity) leave|stipend|stock options|(?:start-?up|company) equity|rsus?|(?:base |annual )?salary (?:range|for this|is)|final offer|commuter benefit|employee discount|equal opportunity|background check|reference checks|(?:reasonable |an )?accommodations? (?:is|are|for|during)|recruitment process|applicants to this job|tickets?[- ]restaurants?|mutuelle (?:d'entreprise|prise|avantageuse)|\d+ (?:jours de )?rtt|13e mois|int[ée]ressement et|urlaubstage?|mitarbeiterrabatte?|firmenlaptop|kostenlose getr[äa]nke|flexible arbeitszeiten|betriebliche altersvorsorge|find jobs in)\b/iu);

const PREFERRED_INLINE = ure(/\b(a plus|nice[- ]to[- ]have|preferred|preferably|ideally|bonus|optional|desirable|advantageous|an advantage|not (?:required|essential|mandatory)|would be (?:helpful|beneficial|an advantage|a (?:bonus|plus))|un plus|atouts?|appr[ée]ci[ée]e?s?|souhait[ée]e?s?|id[ée]alement|optionnel(?:le)?|de pr[ée]f[ée]rence|facultati(?:f|ve)s?|(?:pas|non) (?:requis(?:e|es)?|obligatoire)|sans [êe]tre (?:obligatoire|indispensable)|w[üu]nschenswert|von vorteil|idealerweise|gerne gesehen)\b/iu);
const REQUIRED_INLINE = ure(/\b(must|required|requires?|mandatory|essential|non[- ]negotiable|a condition of|need to have|strong|proven|solid|expert(?:ise)?|extensive|in[- ]depth|minimum|at least|obligatoires?|requis(?:e|es)?|exig[ée]e?s?|indispensables?|imp[ée]rati(?:f|ve)s?|incontournable|condition sine qua non|ma[iî]trise|solides?|confirm[ée]e?|au moins|zwingend|erforderlich|vorausgesetzt|mindestens|notwendig|unbedingt|fundierte?)\b/iu);

/** Outside a requirement section, these announce what the candidate must have. */
export const OBLIGATION = ure(/\b(vous (?:[êe]tes (?:titulaire|dipl[ôo]m[ée]|[àa] l'aise|capable|dot[ée])|avez|savez|ma[iî]trisez|poss[ée]dez|justifiez|parlez|disposez|connaissez)|you (?:must|have|need|are (?:able|skilled|experienced)|can|speak|know)|sie (?:haben|beherrschen|sprechen|verf[üu]gen|besitzen|k[öo]nnen|bringen)|du (?:hast|beherrschst|sprichst|verf[üu]gst|besitzt|kannst|bringst)|capacit[ée] [àa]|(?:is|are) (?:required|essential|mandatory)|(?:est|sont) (?:requis\w*|exig\w*|obligatoires?|indispensables?)|obligatoire|indispensable|(?:ist|sind) (?:zwingend |unbedingt )?(?:erforderlich|notwendig|voraussetzung)|zwingend erforderlich)\b/iu);

/** The posting says the thing is not needed, or that beginners are welcome. */
const WAIVED = [
  ure(/\b(?:aucune?|nul(?:le)?)\b[^.;]*\b(?:n['’](?:est|es)t?|n['’]est) ?(?:pas )?(?:n[ée]cessaire|requise?|exig[ée]e?|obligatoire|demand[ée]e?|attendue?)\b/iu),
  ure(/\b(?:aucune?|pas (?:de|d['’]))\s*(?:exp[ée]rience|connaissance|dipl[ôo]me|qualification)[^.;]*\b(?:n[ée]cessaire|requise?|exig[ée]e?|demand[ée]e?)\b/iu),
  ure(/\bd[ée]butante?s?\b[^.;]*\baccept[ée]e?s?\b/iu),
  ure(/\byou (?:don['’]?t|do not) need\b/iu),
  ure(/\bdu (?:musst|brauchst) (?:noch )?(?:kein|nicht)/iu),
  ure(/\bno\b(?: \w+){0,6} (?:is |are )?(?:required|needed|necessary)\b/iu),
  ure(/\b(?:nicht|kein\w*)\b[^.;]*\b(?:erforderlich|notwendig|n[öo]tig|vorausgesetzt)\b/iu),
];

const MARKER_WORDS = /(?<![\p{L}])(?:est|serait|seraient|sont|is|are|would|be|ist|sind|wäre|c['’]est|mais|but|aber|un|a|an|très|von)(?![\p{L}])/giu;

/** "Nous recherchons un infirmier…" names the job, like a title. */
const HIRING = /^(?:(?:nous|on) (?:recherchons|cherchons|recrutons|recherche|cherche)|we(?:['’]re| are) (?:hiring|looking for|seeking)|we need an? |wir suchen|.{0,60}\s(?:recherche|cherche|recrute|sucht|is (?:hiring|looking for))\s)/iu;
const WITH_SKILLS = /(?<![\p{L}])(?:ma[iî]trisant|sachant|ayant|avec|with|mit|titulaire|who|qui)(?![\p{L}])/iu;

/** Sentences about the employer or the job itself, even below a requirements heading. */
const EMPLOYER = /^(?:nous (?!recherchons|cherchons|attendons)|notre |nos |(?:le |la |l['’]|les )?(?:poste|magasin|[ée]quipe|entreprise|cabinet|soci[ée]t[ée]|clinique|v[ée]hicule|[ée]tablissement|restaurant|agence|association|h[ôo]tel|[ée]cole)s? (?:est|sont|a|ont|compte|comptent|dispose|ouvert|[àa] pourvoir|se |de jour|de nuit)|d[ée]part |horaires? |cdi\b|cdd\b|salaire|contrat |poste bas[ée]|bas[ée]e? [àa] |[àa] comp[ée]tences [ée]gales|(?:merci d|envoye[rz]|candidatures?)|haben wir|bewirb|bewerben|we are an equal|what['’]s in it|we(?:['’](?:re|ve|ll|d))? (?!need|are (?:looking|hiring)|looking|hiring|seeking|require|expect)|our |the (?:role|team|school|company|office|position|job|store|clinic|hotel|successful) |you will (?:join|report|work|receive|be based)|wir (?!suchen|erwarten)|unser(?:e|em|en)? |das (?:team|unternehmen) )/iu;

/** Heading text without decoration: "Profil recherché :" → "profil recherché". */
const headingText = (line: string) => line.replace(/^[^\p{L}\d[(]+|[^\p{L}\d)\]]+$/gu, "").replace(/[’]/g, "'").trim();

function headingSection(line: string, loose = false): JdSection | undefined {
  const text = headingText(line);
  if (!text || text.length > 60) return undefined;
  const exact = HEADINGS.find(([, re]) => re.test(text))?.[0];
  if (exact !== undefined || !loose || /[.,;]$|:\s*\S/u.test(line.trim()) || text.split(/\s+/u).length > 8) return exact;
  return LOOSE_HEADINGS.find(([, re]) => re.test(text))?.[0];
}

const BULLET = /^[\s]*[-*•·▪◦●○‣⁃–—>+✓✔]\s*/u;
/** Longer input is not a posting: reading stops there so a pasted file cannot freeze the page. */
const MAX_POSTING = 60_000;
const MAX_LINE = 1_500;

/** A posting copied as HTML: paragraphs, headings and list items are lines of their own. */
const htmlLines = (text: string): string => /<\/?[a-z][^>]*>/iu.test(text)
  ? text.replace(/<!--[\s\S]*?-->/gu, "").replace(/<li(?:\s[^>]*)?>\s*(?:<p(?:\s[^>]*)?>)?/giu, "\n• ").replace(/<\/?(?:p|div|ul|ol|li|h[1-6]|br|hr|section|article|table|tbody|tr|td|header|footer|blockquote)(?:\s[^>]*)?\/?>/giu, "\n").replace(/<\/?(?:img|figure|main|code|pre|sup|sub|mark|small|label|button|svg|path|o:p)(?:\s[^>]*)?\/?>/giu, "")
  : text;

export const postingText = (jobDescription: string): string => stripHtml(htmlLines(jobDescription)).replace(/\r/g, "").slice(0, MAX_POSTING).normalize("NFKC");

/** Splits the posting into lines and tags each with the importance it expresses. */
export function classifyJdLines(jobDescription: string): JdLine[] {
  const rawLines = postingText(jobDescription).split(/\n+/u).filter((l) => l.trim());
  const pieces = rawLines.flatMap((raw, i) => {
    const bulleted = BULLET.test(raw);
    // An unknown heading: a short line without a bullet, above a bulleted one.
    const label = !bulleted && raw.trim().length <= 80 && !/[.;!?]$/u.test(raw.trim()) && rawLines[i + 1] !== undefined
      && (BULLET.test(rawLines[i + 1]) || (i === 0 && rawLines.length > 2 && headingSection(rawLines[1]) !== undefined));
    return raw.split(/(?<=[.;!?])\s+(?=[A-ZÀ-Ý])/u).map((l) => ({ text: l.replace(/^[\s\-*•·▪◦●○‣⁃–—>+✓✔]+/u, "").trim().slice(0, MAX_LINE), label, bulleted }));
  }).filter((p) => p.text);

  const lines: JdLine[] = [];
  let section: JdSection = null;
  pieces.forEach(({ text: piece, label, bulleted }, group) => {
    const known = headingSection(piece, !bulleted);
    const withColon = piece.length <= 60 && piece.endsWith(":");
    if (known !== undefined) section = known;
    else if (withColon && PREFERRED_HEADER.test(piece)) section = "preferred";
    else if (withColon && REQUIRED_HEADER.test(piece)) section = "required";
    else if (withColon || label) section = null;
    const heading = known !== undefined || withColon || label
      || (section === null && HIRING.test(piece) && !WITH_SKILLS.test(piece) && !OBLIGATION.test(piece));

    // "Nice to have: GraphQL, Terraform": heading with content on the same line.
    const inlineHeader = /^([^:]{3,40}):\s*\S/.exec(piece)?.[1] ?? "";
    const inlineSection = inlineHeader ? headingSection(inlineHeader) : undefined;
    // "Fluent English, German is a plus": the marker only covers its own clause.
    const clauses = inlineHeader || !PREFERRED_INLINE.test(piece)
      ? [piece]
      : piece.split(/[,;]|(?<=\s)(?:but|mais|aber)(?=\s)|(?<=\s)(?:et|and|und)\s+(?=(?:id[ée]alement|ideally|preferably|idealerweise|si possible)\s)/iu).map((clause) => clause.trim()).filter(Boolean)
        // "Java, sans être obligatoire": a marker alone belongs to the clause before it.
        .reduce<string[]>((all, clause) => {
          const bare = clause.replace(PREFERRED_INLINE, " ").replace(MARKER_WORDS, " ").trim();
          if (all.length && PREFERRED_INLINE.test(clause) && !/\p{L}/u.test(bare)) all[all.length - 1] += `, ${clause}`;
          else all.push(clause);
          return all;
        }, []);
    const waived = WAIVED.some((re) => re.test(piece));

    for (const text of clauses) {
      let importance: RequirementImportance;
      if (PREFERRED_INLINE.test(text) || (inlineHeader && PREFERRED_HEADER.test(inlineHeader))) importance = "optional";
      else if (REQUIRED_INLINE.test(text) || (inlineHeader && REQUIRED_HEADER.test(inlineHeader))) importance = "critical";
      else importance = section === "preferred" ? "optional" : section === "required" ? "critical" : "important";
      lines.push({
        text, importance, group,
        section: inlineSection ?? (PERK.test(piece) && !OBLIGATION.test(piece) ? "benefits" : EMPLOYER.test(piece) && !OBLIGATION.test(piece) ? "about" : section),
        ...(heading ? { heading } : {}), ...(waived ? { waived } : {}),
      });
    }
  });
  return lines;
}

/** Lines that can state a requirement. */
export const asksSomething = (line: JdLine): boolean => !line.waived && !line.heading && line.section !== "benefits";

const RANK: Record<RequirementImportance, number> = { optional: 0, important: 1, critical: 2 };

export function strongest(a: RequirementImportance, b: RequirementImportance): RequirementImportance {
  return RANK[a] >= RANK[b] ? a : b;
}

export interface TermInPosting {
  importance: RequirementImportance;
  mentions: number;
  evidence: string;
}

/** Where a term (or one of its aliases) appears in the posting, with the strongest importance. */
export function locateInPosting(forms: readonly string[], lines: JdLine[]): TermInPosting | null {
  let best: TermInPosting | null = null;
  for (const line of lines) {
    if (!asksSomething(line) || !forms.some((f) => containsToken(line.text, f))) continue;
    if (!best) best = { importance: line.importance, mentions: 1, evidence: line.text };
    else {
      best.mentions++;
      if (RANK[line.importance] > RANK[best.importance]) {
        best.importance = line.importance;
        best.evidence = line.text;
      }
    }
  }
  if (best && best.evidence.length > 200) best.evidence = `${best.evidence.slice(0, 197).trimEnd()}…`;
  return best;
}

/** The surface form the posting uses for a term ("Node.js" rather than "node"). */
export function surfaceForm(forms: readonly string[], jobDescription: string): string | null {
  const text = stripHtml(jobDescription).normalize("NFKC");
  for (const f of forms) {
    const m = tokenRegex(f)?.exec(text);
    if (m) return m[0].trim();
  }
  return null;
}

// ─── Years of experience ──────────────────────────────────────────────────

const NUMBER_WORDS: Record<string, number> = { un: 1, une: 1, deux: 2, trois: 3, quatre: 4, cinq: 5, six: 6, dix: 10, one: 1, two: 2, three: 3, four: 4, five: 5, ten: 10, einem: 1, zwei: 2, drei: 3, "vier": 4, "fünf": 5, zehn: 10 };
const YEARS_RE = ure(new RegExp(String.raw`(\d{1,2}|\b(?:${Object.keys(NUMBER_WORDS).join("|")}))\s*(?:\+|plus)?\s*(?:(?:-|–|à|to|bis)\s*\d{1,2}\s*)?(?:years?|yrs?|ans?|années?|jahren?)\b`, "giu"));
const yearsOf = (match: string) => NUMBER_WORDS[match.toLowerCase()] ?? Number(match);
const EXPERIENCE_CUE = ure(/exp[ée]rience|experienced|background|track record|erfahrung|years?\s+(?:of\s+)?(?:\p{L}+ing|in|with|as)\b/iu);

/** "5 ans minimum" alone on its line. */
const YEARS_ONLY = /^(?:minimum |au moins |at least |mindestens )?\d{1,2}\s*\+?\s*(?:years?|ans|jahre)(?: minimum| mindestens)?\.?$/iu;

export interface YearsRequirement {
  years: number;
  importance: RequirementImportance;
  evidence: string;
}

/** Minimum overall years of experience the posting asks for (the strongest mention wins). */
export function extractYearsRequirement(lines: JdLine[]): YearsRequirement | null {
  let best: YearsRequirement | null = null;
  for (const line of lines) {
    if (!asksSomething(line) || !(EXPERIENCE_CUE.test(line.text) || YEARS_ONLY.test(line.text))) continue;
    for (const m of line.text.matchAll(YEARS_RE)) {
      const years = yearsOf(m[1]);
      if (!Number.isFinite(years) || years <= 0 || years > 30) continue;
      if (!best || RANK[line.importance] > RANK[best.importance] ||
        (line.importance === best.importance && years > best.years)) {
        best = { years, importance: line.importance, evidence: line.text };
      }
    }
  }
  return best;
}

export interface ScopedYearsRequirement extends YearsRequirement {
  /** What the duration is about ("React and TypeScript"); null = overall career experience. */
  subject: string | null;
}

const SUBJECT_AFTER_YEARS = ure(
  /^\s*(?:of\s+|d['’]\s*|de\s+)?(?:(?:professional|relevant|hands[- ]on|proven|commercial|professionnelles?)\s+)?(?:experience|exp[ée]riences?|(?:berufs)?erfahrung)?\s*(?:(?:minimum|professionnelles?|at least|au moins|confirm[ée]e?)\s+)?(?:in|with|using|on|en|avec|sur|dans|of|de|mit|im|d['’])\s*([^,.;:()\n]+)/iu,
);
const GENERIC_SUBJECT = ure(/\b(similar|related|equivalent|relevant|comparable|cabinet|entreprise|milieu|[ée]quivalent|vergleichbar\w*|[äa]hnlich\w*|the (?:field|industry|role)|a (?:similar|related) (?:role|position)|poste similaire|fonction similaire|domaine|secteur|un poste)\b/iu);
const OVERALL_PREFIX = /^(?:(?:der|die|das|dem|den|la|le|les|the)\s+)?(?:(?:professional|relevant|work|professionnelles?)\s+)?(?:experience|exp[ée]riences?)s?\s*/iu;
const OVERALL_SUBJECT = /^(?:overall|total|in total|au total|globale?s?|minimum|professional|professionnelles?|work)?$/iu;
const SUBJECT_STOP =ure(/\s+(?:is|are|required|preferred|minimum|requis\w*|souhait\w*|exig\w*|obligatoire|est|sont)\b.*$/iu);

/**
 * Every distinct experience-duration requirement: the overall one (strongest
 * mention) and one per subject ("3+ years with Kubernetes"). Each is assessed
 * separately: career length is not experience with a given skill.
 */
export function extractYearsRequirements(lines: JdLine[]): ScopedYearsRequirement[] {
  const out: ScopedYearsRequirement[] = [];
  for (const line of lines) {
    if (!asksSomething(line) || !(EXPERIENCE_CUE.test(line.text) || YEARS_ONLY.test(line.text))) continue;
    for (const m of line.text.matchAll(YEARS_RE)) {
      const years = yearsOf(m[1]);
      if (!Number.isFinite(years) || years <= 0 || years > 30) continue;
      const after = line.text.slice((m.index ?? 0) + m[0].length);
      let subject: string | null =
        after.match(SUBJECT_AFTER_YEARS)?.[1]?.replace(SUBJECT_STOP, "").replace(OVERALL_PREFIX, "").trim() ?? null;
      if (subject && (OVERALL_SUBJECT.test(subject) || GENERIC_SUBJECT.test(subject) || subject.length > 48 || subject.length < 2)) subject = null;
      const key = subject ? normalizeText(subject) : "";
      const existing = out.find((r) => (r.subject ? normalizeText(r.subject) : "") === key);
      const candidate = { years, importance: line.importance, evidence: line.text, subject };
      if (!existing) out.push(candidate);
      else if (RANK[line.importance] > RANK[existing.importance] || (line.importance === existing.importance && years > existing.years)) {
        Object.assign(existing, candidate);
      }
    }
  }
  return out;
}

// ─── Education ────────────────────────────────────────────────────────────

/** Degree level, roughly aligned on years after secondary school (bac+N). */
const DEGREE_PATTERNS: { re: RegExp; level: number; label: string }[] = [
  { re: ure(/\b(DSCG)\b/u), level: 5, label: "Master" },
  { re: ure(/\b(ph\.?\s?d|doctorat[e]?|doctorate)\b/iu), level: 8, label: "PhD" },
  { re: ure(/\b(master'?s?|m\.?sc|mba|mast[èe]re|bac\s*\+\s*5|dipl[ôo]me d'ing[ée]nieur|diplom(?:-\w+)?|magister|[ée]cole d'ing[ée]nieurs?|engineering degree)\b/iu), level: 5, label: "Master" },
  { re: ure(/\b(bac\s*\+\s*4|ma[iî]trise universitaire|master 1)\b/iu), level: 4, label: "Bac+4" },
  { re: ure(/\b(bachelor'?s?|b\.?sc|b\.?s\.|b\.?a\.|(?<!\b(?:driving|driver|driver'?s|forklift|full|valid|clean|software|hgv|lgv|trade|personal)\s)licence|bac\s*\+\s*3|undergraduate degree|DCG|dipl[ôo]me d['’][ée]tat d['’]infirmi(?:er|[èe]re)|studium|hochschulabschluss|studienabschluss)\b/iu), level: 3, label: "Bachelor" },
  // Case matters: "but" and "cap" are English words.
  { re: ure(/\b(BUT)\b/u), level: 3, label: "BUT" },
  { re: ure(/\b(bac\s*\+\s*2|bts|dut|associate'?s? degree)\b/iu), level: 2, label: "Bac+2" },
  { re: ure(/\b(bac(?:calaur[ée]at)? pro(?:fessionnel)?|baccalaur[ée]at|niveau bac|abitur|a[- ]levels? required|high school diploma)\b|\b(?:B[Aa][Cc])\b(?!\s*\+)/u), level: 1, label: "Bac" },
  { re: ure(/\b(abgeschlossene (?:\p{L}+ )?ausbildung|(?:kaufm[äa]nnische|technische|handwerkliche) ausbildung|berufsausbildung|ausbildung (?:zu[rm]?|als|im|in)|lehre als)\b/iu), level: 1, label: "Ausbildung" },
  { re: ure(/\b(CAP|BEP)\b/u), level: 0.5, label: "CAP / BEP" },
];
const GENERIC_DEGREE = ure(/\b(degree|dipl[ôo]m[ée]e?|graduate|formation sup[ée]rieure)\b/iu);

export function degreeLevel(text: string): { level: number; label: string } | null {
  for (const p of DEGREE_PATTERNS) if (p.re.test(text)) return { level: p.level, label: p.label };
  return null;
}

/** "Licence ou Master", "Bac+2 à Bac+5": the lowest level named is enough. */
function requiredDegree(text: string): { level: number; label: string; re: RegExp } | null {
  const named = DEGREE_PATTERNS.filter((p) => p.re.test(text));
  if (!named.length) return null;
  return ure(/\b(?:ou|or|oder|[àa]|to|bis)\b|\//iu).test(text) ? named[named.length - 1] : named[0];
}

export interface EducationRequirement {
  level: number;
  label: string;
  field?: string;
  alternateFields?: string[];
  importance: RequirementImportance;
  evidence: string;
}

const DEGREE_FIELD = /^\s*(?:['’]s)?\s*(?:(?:degree|dipl[oô]me)\s+)?(?:(?:in (?:der|den)|im bereich|im|in|en|of|de|der|als|zu[rm]?)\s+|d['’])?([^(),;:.!?]+?)(?=\s+(?:required|preferred|is|must|would|requis\w*|exig[ée]\w*|souhait[ée]\w*|serait|ou [ée]quivalent|or equivalent|or related|dans un domaine)\b|[(),;:.!?]|$)/iu;

const FIELD_ALIASES = [
  ["computer science", "informatique", "sciences informatiques", "informatik"],
  ["computer engineering", "ingenierie informatique", "genie informatique"],
  ["software engineering", "genie logiciel", "ingenierie logicielle"],
  ["business administration", "administration des affaires", "gestion des entreprises"],
  ["mathematics", "mathematiques", "mathematik"],
  ["electrical engineering", "genie electrique", "ingenierie electrique"],
];

export function matchesDegreeField(degree: string, field: string): boolean {
  const fold = (text: string) => normalizeText(text.normalize("NFD").replace(/\p{M}/gu, ""));
  const wanted = fold(field);
  const text = fold(degree);
  const alternatives = FIELD_ALIASES.find((group) => group.includes(wanted)) ?? [wanted];
  return alternatives.some((term) => containsToken(text, term));
}

export function extractEducationRequirement(lines: JdLine[]): EducationRequirement | null {
  let best: EducationRequirement | null = null;
  for (const line of lines) {
    if (!asksSomething(line)) continue;
    const degree = requiredDegree(line.text);
    const degreeMention = degree?.re.exec(line.text) ?? GENERIC_DEGREE.exec(line.text);
    if (!degreeMention) continue;
    const remainder = line.text.slice(degreeMention.index + degreeMention[0].length);
    if (!degree && !/^\s+(?:in|en)\s+/iu.test(remainder)) continue;
    const fields = (remainder.match(DEGREE_FIELD)?.[1].trim() ?? "").split(/\s+(?:or|ou)\s+/iu)
      .filter((field) => /\p{L}{2}/u.test(field) && !/^(?:(?:or|ou|oder)\s+)?(?:degree|dipl[ôo]me|required|preferred|mandatory|minimum|mindestens|obligatoire|requis\w*|exig[ée]\w*|equivalent|[ée]quivalent|gleichwertig\w*|vergleichbar\w*)$/iu.test(field) && !degreeLevel(field));
    const candidate = {
      ...(degree ? { level: degree.level, label: degree.label } : { level: 3, label: "Degree" }),
      field: fields[0], alternateFields: fields.slice(1), importance: line.importance, evidence: line.text,
    };
    if (!best || RANK[candidate.importance] > RANK[best.importance]) best = candidate;
  }
  return best;
}

// ─── Languages ────────────────────────────────────────────────────────────

/** Canonical language → words used in English / French / the language itself. */
export const LANGUAGE_NAMES: Record<string, string[]> = {
  english: ["english", "anglais", "englisch", "englischkenntnisse", "inglés"],
  french: ["french", "français", "francais", "französisch", "französischkenntnisse", "francés"],
  german: ["german", "allemand", "deutsch", "deutschkenntnisse", "alemán"],
  spanish: ["spanish", "espagnol", "español", "spanisch"],
  italian: ["italian", "italien", "italiano", "italienisch"],
  portuguese: ["portuguese", "portugais", "português", "portugiesisch"],
  dutch: ["dutch", "néerlandais", "neerlandais", "nederlands", "niederländisch"],
  arabic: ["arabic", "arabe", "arabisch"],
  chinese: ["chinese", "chinois", "mandarin", "chinesisch"],
  japanese: ["japanese", "japonais", "japanisch"],
  turkish: ["turkish", "turc", "türkisch"],
  russian: ["russian", "russe", "russisch"],
  polish: ["polish", "polonais", "polnisch"],
};

const CEFR = ["A1", "A2", "B1", "B2", "C1", "C2"] as const;
export type CefrLevel = (typeof CEFR)[number];
const LANGUAGE_CUE = ure(/\b(fluent|fluency|native|bilingual|proficien\w*|written|spoken|speak\w*|level|languages?|[abc][12]|courant|bilingue|ma[iî]trise|niveau|langues?|parl[ée]|[ée]crit|professionnel|flie[ßs]+end\w*|verhandlungssicher\w*|muttersprach\w*|sprach\w*|sprech\w*|sprichst|wort und schrift|\p{L}+kenntnisse|niveau)\b/iu);
/** Words that may surround a language named alone: "Espagnol apprécié", "French is an advantage". */
const LANGUAGE_ALONE = ure(/\b(?:un|une|le|l|la|is|an?|the|of|est|serait|ist|w[äa]re|sehr|gute?|good|bonnes?|very|notions?|d|de|en|basic|advantage|plus|bonus|vorteil|von|appr[ée]ci[ée]e?|souhait[ée]e?|exig[ée]e?|requise?|obligatoire|indispensable|required|preferred|essential|desirable|w[üu]nschenswert|erforderlich|zwingend)\b/giu);
const namedAlone = (text: string, names: string[]) =>
  !normalizeText(names.reduce((t, n) => t.replace(tokenRegex(n) ?? n, " "), text.normalize("NFKC")).replace(LANGUAGE_ALONE, " ").replace(/[^\p{L}\p{N}]+/gu, " "));

export function languageLevel(text: string): CefrLevel | undefined {
  const explicit = ure(/\b[abc][12]\b/iu).exec(text)?.[0].toUpperCase() as CefrLevel | undefined;
  if (explicit) return explicit;
  if (/\b(?:native|natif|native?|maternelle?|bilingual|bilingue|muttersprach\w*|zweisprachig)\b/iu.test(text)) return "C2";
  if (ure(/\b(?:fluent|fluency|courante?|couramment|advanced|avanc[ée]e?|flie[ßs]+end\w*|verhandlungssicher\w*)\b/iu).test(text)) return "C1";
  return undefined;
}

export function meetsLanguageLevel(actual: CefrLevel | undefined, required: CefrLevel): boolean {
  return actual !== undefined && CEFR.indexOf(actual) >= CEFR.indexOf(required);
}

export interface LanguageRequirement {
  language: string;
  /** Word used by the posting ("anglais"). */
  surface: string;
  level?: CefrLevel;
  explicitLevel: boolean;
  importance: RequirementImportance;
  evidence: string;
}

export function extractLanguageRequirements(lines: JdLine[]): LanguageRequirement[] {
  const out = new Map<string, LanguageRequirement>();
  for (const line of lines.filter(asksSomething).flatMap((line) => line.text.split(/\s*[,;]\s*|\s+(?:and|et|und)\s+/iu).map((text) => ({ ...line, text })))) {
    // The cue may sit in a sibling clause of the same line ("Fluent English, German is a plus").
    const cue = lines.some((l) => l.group === line.group && LANGUAGE_CUE.test(l.text));
    for (const [language, names] of Object.entries(LANGUAGE_NAMES)) {
      const surface = names.find((n) => containsToken(line.text, n));
      if (!surface || !(cue || namedAlone(line.text, names))) continue;
      const prev = out.get(language);
      const level = languageLevel(line.text);
      const explicitLevel = /\b[abc][12]\b/iu.test(line.text);
      if (!prev || RANK[line.importance] > RANK[prev.importance]
        || (line.importance === prev.importance && level && !meetsLanguageLevel(prev.level, level))) {
        out.set(language, { language, surface, level, explicitLevel, importance: line.importance, evidence: line.text });
      }
    }
  }
  return [...out.values()];
}

// ─── Certifications ───────────────────────────────────────────────────────

const CERT_RE = ure(/\b((?:AWS|Azure|GCP|Google Cloud|Kubernetes|CKA|CKAD|PMP|PRINCE2|Scrum|PSM|CSM|SAFe|ITIL|CISSP|CISM|CEH|TOGAF|ISTQB|Salesforce|Oracle|Cisco|CCNA|CCNP|Microsoft|Terraform|HashiCorp)(?:[\s-]+[A-Z][\w+-]*){0,3})\s+(?:certification|certified|certificate|certifi[ée]e?)\b|\b(?:certification|certificat|certifi[ée]e?|certified)\s+((?:AWS|Azure|GCP|Google Cloud|Kubernetes|CKA|CKAD|PMP|PRINCE2|Scrum|PSM|CSM|SAFe|ITIL|CISSP|CISM|CEH|TOGAF|ISTQB|Salesforce|Oracle|Cisco|CCNA|CCNP|Microsoft|Terraform|HashiCorp)(?:[\s-]+[A-Z][\w+-]*){0,3})/gu);
const BARE_CERTS = ure(/\b(PMP|PRINCE2|CISSP|CISM|CKA|CKAD|ITIL|TOGAF|ISTQB|CCNA|CCNP|PSM|CSM)\b/gu);

export interface CertificationRequirement {
  name: string;
  /** Distinctive token searched in the CV ("AWS", "PMP"). */
  key: string;
  importance: RequirementImportance;
  evidence: string;
}

export function extractCertificationRequirements(lines: JdLine[]): CertificationRequirement[] {
  const out = new Map<string, CertificationRequirement>();
  for (const line of lines.filter(asksSomething)) {
    const add = (name: string) => {
      const clean = name.trim().replace(/\s+/g, " ");
      const key = clean.split(/[\s-]+/)[0];
      const id = normalizeText(key);
      const prev = out.get(id);
      if (!prev) out.set(id, { name: clean, key, importance: line.importance, evidence: line.text });
      else prev.importance = strongest(prev.importance, line.importance);
    };
    for (const m of line.text.matchAll(CERT_RE)) add(m[1] ?? m[2] ?? "");
    if (/certif/iu.test(line.text)) for (const m of line.text.matchAll(BARE_CERTS)) add(m[1]);
  }
  return [...out.values()].filter((c) => c.key);
}

/** True when the posting literally contains the term (or an alias). Used to drop AI-invented requirements. */
export function postingMentions(jobDescription: string, forms: readonly string[]): boolean {
  const text = stripHtml(jobDescription);
  return forms.some((f) => containsToken(text, f));
}

export { normalizeText };

/** The text states a duration of experience ("3 ans", "5+ years"). */
export const statesYears = (text: string): boolean => [...text.matchAll(YEARS_RE)].length > 0;
/** The text names a degree or level of study. */
export const statesDegree = (text: string): boolean => degreeLevel(text) !== null || GENERIC_DEGREE.test(text);
