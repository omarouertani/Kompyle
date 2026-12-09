import type { ImportedCV } from "./schema";
import { templateLineFlags } from "./placeholders";

/**
 * Contrôles DÉTERMINISTES après l'extraction par l'IA (aucun appel réseau) :
 *  - coordonnées oubliées récupérées dans le texte source (e-mail, téléphone,
 *    LinkedIn, site / GitHub) ;
 *  - sections libres qui correspondent à une section du modèle (Langues,
 *    Certifications, Centres d'intérêt, Compétences, Profil) rangées dans
 *    cette section quand elle est vide : le modèle de CV les met en forme ;
 *  - mesure de couverture : quelles lignes du CV source n'apparaissent nulle
 *    part dans le résultat (pour une relance ciblée).
 * Rien n'est inventé : tout vient du texte du candidat.
 */

const EMAIL_RE = /[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/i;
// Numéro avec au moins 9 chiffres (formats FR, internationaux, avec séparateurs).
const PHONE_RE = /(?:\+|00)?\d[\d .\-()/]{7,}\d/g;
const LINKEDIN_RE = /(?:https?:\/\/)?(?:[a-z]{2,3}\.)?linkedin\.com\/(?:in|pub)\/[A-Za-z0-9\-_%.]+/i;
const URL_RE = /(?:https?:\/\/)?(?:www\.)?(?:github\.com|gitlab\.com|behance\.net|dribbble\.com|[a-z0-9-]+\.(?:dev|io|me|fr|com|net|org|app|site|tech|design))(?:\/[^\s,;)·•]*)?/gi;

const stripProtocol = (u: string) => u.replace(/^https?:\/\/(www\.)?/i, "").replace(/\/+$/, "");

function findPhone(text: string): string | undefined {
  for (const m of text.matchAll(PHONE_RE)) {
    const raw = m[0].trim();
    const digits = raw.replace(/\D/g, "");
    // Ni une année (« 2019 - 2021 »), ni une période, ni un code trop court.
    if (digits.length < 9 || digits.length > 15) continue;
    if (/^(19|20)\d{2}\s*[-–]\s*(19|20)\d{2}$/.test(raw)) continue;
    if (/(19|20)\d{2}\s*[-–/]\s*(19|20)\d{2}/.test(raw) && !raw.startsWith("+")) continue;
    return raw;
  }
  return undefined;
}

/** Remplit les coordonnées vides à partir du texte source. */
export function recoverContacts(cv: ImportedCV, source: string): { cv: ImportedCV; recovered: string[] } {
  const pi = { ...cv.personalInfo };
  const recovered: string[] = [];
  if (!pi.email) {
    const m = source.match(EMAIL_RE);
    if (m) {
      pi.email = m[0];
      recovered.push("email");
    }
  }
  if (!pi.phone) {
    const p = findPhone(source);
    if (p) {
      pi.phone = p;
      recovered.push("phone");
    }
  }
  if (!pi.linkedin) {
    const m = source.match(LINKEDIN_RE);
    if (m) {
      pi.linkedin = stripProtocol(m[0]);
      recovered.push("linkedin");
    }
  }
  if (!pi.portfolio) {
    const emailDomain = pi.email?.split("@")[1]?.toLowerCase();
    for (const m of source.matchAll(URL_RE)) {
      const url = stripProtocol(m[0]);
      const host = url.split("/")[0].toLowerCase();
      if (/linkedin\.com/i.test(url) || host === emailDomain) continue;
      // Un domaine seul (« react.dev » cité comme techno) n'est pas un site perso.
      if (!/github|gitlab|behance|dribbble/.test(host) && !url.includes("/") && !/portfolio|site|web|www/i.test(source.slice(Math.max(0, (m.index ?? 0) - 25), m.index))) continue;
      pi.portfolio = url;
      recovered.push("portfolio");
      break;
    }
  }
  return { cv: { ...cv, personalInfo: pi }, recovered };
}

// ─── Sections libres → sections du modèle ───────────────────────────────────

const deaccent = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().trim();

const SECTION_MATCHERS: { field: "languages" | "certifications" | "interests" | "skills" | "summary"; re: RegExp }[] = [
  { field: "languages", re: /^(langues?( parlees| etrangeres| vivantes)?|languages?( spoken)?|competences linguistiques|language skills|langues et niveaux)$/ },
  { field: "certifications", re: /^(certifications?|certificats?|certificates?|licences? et certifications|licenses? (?:&|and) certifications)$/ },
  { field: "interests", re: /^(centres? d'interets?|interets?|loisirs|hobbies|interests|passions|activites extra-?professionnelles)$/ },
  { field: "skills", re: /^(competences( techniques)?|skills|technical skills|savoir-faire|outils|technologies)$/ },
  { field: "summary", re: /^(profil( professionnel)?|a propos( de moi)?|resume|summary|about( me)?|objectif|profile|professional summary)$/ },
];

const splitLines = (content: string) =>
  content
    .split(/\n|•|·|;/)
    .map((l) => l.replace(/^[-–*▪◦●]\s*/, "").trim())
    .filter(Boolean);

/** Range une section libre dans la section équivalente du modèle si celle-ci est vide. */
export function promoteCustomSections(cv: ImportedCV): ImportedCV {
  const out: ImportedCV = { ...cv, personalInfo: { ...cv.personalInfo }, customSections: [] };
  for (const section of cv.customSections ?? []) {
    const match = SECTION_MATCHERS.find((m) => m.re.test(deaccent(section.title).replace(/[:.]$/, "")));
    const lines = splitLines(section.content);
    let moved = false;
    if (match && lines.length) {
      switch (match.field) {
        case "languages":
          if (!out.spokenLanguages.length) {
            out.spokenLanguages = lines;
            moved = true;
          }
          break;
        case "certifications":
          if (!out.personalInfo.certifications) {
            out.personalInfo.certifications = lines.join(", ");
            moved = true;
          }
          break;
        case "interests":
          if (!out.personalInfo.interests) {
            out.personalInfo.interests = lines.join(" · ");
            moved = true;
          }
          break;
        case "skills":
          if (!out.skills.length) {
            out.skills = [{ id: section.id, category: section.title, items: lines.join(", ") }];
            moved = true;
          }
          break;
        case "summary":
          if (!out.personalInfo.summary) {
            out.personalInfo.summary = section.content.trim();
            moved = true;
          }
          break;
      }
    }
    if (!moved) out.customSections!.push(section);
  }
  return out;
}

// ─── Sections courtes lues directement dans le texte source ─────────────────
// Les langues, certifications et centres d'intérêt sont des listes courtes que
// les modèles oublient souvent (colonne latérale, une ou deux lignes). On les
// relit dans le texte source, sous leur titre, et on complète ce qui manque.

/** Titres de section connus (comparés sans accents, en minuscules). */
const KNOWN_HEADINGS: RegExp[] = [
  /^(profil( professionnel)?|a propos( de moi)?|resume|summary|about( me)?|objectif|profile|professional summary)$/,
  /^(experiences?( professionnelles?)?|parcours( professionnel)?|emplois?|stages?|work experience|experience|employment|internships?)$/,
  /^(formations?|diplomes?|etudes|cursus|education|academic background)$/,
  /^(competences?( techniques| cles)?|skills|technical skills|key skills|savoir-faire|outils|technologies|tech stack|hard skills|soft skills|savoir-etre)$/,
  /^(langues?( parlees| etrangeres| vivantes)?|languages?( spoken)?|competences linguistiques|language skills|langues et niveaux)$/,
  /^(certifications?|certificats?|certificates?|licences? et certifications|licenses? (?:&|and) certifications)$/,
  /^(centres? d'interets?|interets?|loisirs|hobbies|interests|passions|activites extra-?professionnelles)$/,
  /^(projets?( personnels| academiques)?|projects?|realisations|achievements)$/,
  /^(benevolat|volontariat|volunteering|associations?|engagements?|publications?|prix|awards|references|contact|coordonnees)$/,
];

const headingKey = (line: string) => {
  const k = deaccent(line).replace(/[:.\s·|—–-]+$/, "").replace(/^[#*\-–•\s]+/, "").trim();
  // Titre en lettres espacées : « l a n g u e s » → « langues ».
  return /^([a-z]\s){2,}[a-z]$/.test(k) ? k.replace(/\s/g, "") : k;
};
const isKnownHeading = (line: string) => KNOWN_HEADINGS.some((re) => re.test(headingKey(line)));
/** Ligne-titre probable : titre connu, ou courte ligne en CAPITALES sans chiffre. */
const looksLikeHeading = (line: string) =>
  isKnownHeading(line) || (line.length <= 40 && /[A-ZÀ-Ý]{3}/.test(line) && line === line.toUpperCase() && !/\d/.test(line));

/**
 * Lignes d'une section du texte source : sous son titre (jusqu'au titre
 * suivant), ou sur la même ligne (« Langues : Français, Anglais »).
 */
export function sourceSection(source: string, heading: RegExp): string[] {
  const lines = source.split("\n").map((l) => l.trim());
  const out: string[] = [];
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const inline = line.match(/^([^:·|—–]{2,40}?)\s*(?::|·|\||—|–)\s*(.+)$/);
    if (inline && heading.test(headingKey(inline[1]))) {
      out.push(inline[2]);
      continue;
    }
    if (!line || !heading.test(headingKey(line))) continue;
    for (let j = i + 1; j < lines.length; j++) {
      const next = lines[j];
      if (!next) {
        // Ligne vide : la section continue seulement si la suivante n'est pas un titre.
        if (j + 1 < lines.length && looksLikeHeading(lines[j + 1])) break;
        continue;
      }
      if (looksLikeHeading(next)) break;
      // Titre en ligne (« Centres d'intérêt : … ») : début d'une autre section.
      const nextInline = next.match(/^([^:·|—–]{2,40}?)\s*(?::|·|\||—|–)/);
      if (nextInline && isKnownHeading(nextInline[1])) break;
      out.push(next);
      if (out.length > 30) break;
    }
  }
  return out;
}

const LANGUAGE_NAMES = [
  "francais", "anglais", "arabe", "espagnol", "allemand", "italien", "portugais", "neerlandais", "russe", "chinois", "mandarin", "cantonais",
  "japonais", "coreen", "turc", "polonais", "roumain", "grec", "hebreu", "hindi", "ourdou", "persan", "farsi", "berbere", "amazigh", "tamazight",
  "kabyle", "wolof", "swahili", "suedois", "norvegien", "danois", "finnois", "tcheque", "hongrois", "ukrainien", "vietnamien", "thai",
  "indonesien", "malais", "bengali", "tamoul", "catalan", "basque", "breton", "creole", "lingala", "bambara", "peul", "haoussa", "yoruba",
  "french", "english", "arabic", "spanish", "german", "italian", "portuguese", "dutch", "russian", "chinese", "japanese", "korean", "turkish",
  "polish", "romanian", "greek", "hebrew", "urdu", "persian", "swedish", "norwegian", "danish", "finnish", "czech", "hungarian", "ukrainian",
  "vietnamese", "indonesian", "malay", "tamil", "berber", "dialecte tunisien", "tunisien", "darija",
];
const LANGUAGE_RE = new RegExp(`\\b(${LANGUAGE_NAMES.join("|")})\\b`);
const LEVEL_RE = /\b(natif|native|maternelle|mother tongue|bilingue|bilingual|courant|fluent|professionnel|professional|intermediaire|intermediate|debutant|beginner|notions?|basic|scolaire|avance|advanced|elementaire|elementary|[abc][12]|toeic|toefl|ielts|delf|dalf|cambridge)\b/;

/** Découpe une liste de langues (virgules hors parenthèses, ·, |, ;, •, « / »). */
const splitLanguageList = (line: string) => line.split(/\s*(?:[|·•;]|\s\/\s|,(?![^()]*\)))\s*/).filter(Boolean);

/** Nom de langue d'une entrée (« Anglais (C1) » → « anglais »). */
const languageOf = (entry: string) => deaccent(entry).match(LANGUAGE_RE)?.[1];

/** Vrai si le texte cite une langue parlée (« Anglais (C1) », « English, French »). */
export const mentionsSpokenLanguage = (text: string) => !!languageOf(text);

/** Entrées de langue présentes dans le texte source. */
export function sourceLanguages(source: string): string[] {
  const entries: string[] = [];
  const add = (raw: string) => {
    const e = raw.replace(/^[-–*▪◦●•·]\s*/, "").replace(/\s+/g, " ").trim();
    const lang = languageOf(e);
    if (!lang || e.length > 80) return;
    if (entries.some((x) => languageOf(x) === lang)) return;
    entries.push(e);
  };
  // 1. Sous le titre « Langues / Languages ».
  for (const line of sourceSection(source, KNOWN_HEADINGS[4])) {
    // Plusieurs langues sur une ligne : « Français (natif) · Anglais (C1) ».
    splitLanguageList(line).forEach(add);
  }
  // 2. Sans titre reconnu : une ligne courte qui cite au moins deux langues
  //    (« Arabe (natif), Français (courant), Anglais (B2) »).
  if (!entries.length) {
    for (const line of source.split("\n")) {
      const d = deaccent(line);
      if (line.length > 160 || d.split(/\s+/).length > 22) continue;
      const names = new Set([...d.matchAll(new RegExp(LANGUAGE_RE.source, "g"))].map((m) => m[1]));
      if (names.size >= 2) splitLanguageList(line).forEach(add);
    }
  }
  // 3. Sinon : lignes « Langue : niveau » explicites seulement.
  if (!entries.length) {
    for (const line of source.split("\n")) {
      const l = line.trim();
      const d = deaccent(l);
      if (l.length <= 60 && LANGUAGE_RE.test(d) && LEVEL_RE.test(d) && new RegExp(`^(${LANGUAGE_NAMES.join("|")})\\b`).test(d)) add(l);
    }
  }
  return entries;
}

/**
 * Complète les sections courtes à partir du texte source : langues manquantes
 * ajoutées (sans doublon), certifications et centres d'intérêt remplis s'ils
 * sont vides. Uniquement du texte présent dans le CV.
 */
export function completeFromSource(cv: ImportedCV, source: string): { cv: ImportedCV; added: string[] } {
  const out: ImportedCV = { ...cv, personalInfo: { ...cv.personalInfo }, spokenLanguages: [...cv.spokenLanguages], skills: [] };
  const added: string[] = [];

  // L'IA range souvent « Langues : Arabe, Français… » parmi les compétences :
  // ce groupe va dans la section Langues du modèle (de même pour les
  // certifications et les centres d'intérêt quand leur section est vide).
  for (const group of cv.skills) {
    const key = headingKey(group.category);
    const parts = splitLanguageList(group.items);
    const languageParts = parts.filter((p) => languageOf(p));
    const isLanguages = /langue|language|linguist/.test(key) || (parts.length >= 2 && languageParts.length === parts.length);
    if (isLanguages && languageParts.length) {
      const known = new Set(out.spokenLanguages.map(languageOf));
      for (const p of languageParts) if (!known.has(languageOf(p))) out.spokenLanguages.push(p.trim());
      // Ce qui n'est pas une langue (soft skills mêlés) reste une compétence.
      const rest = parts.filter((p) => !languageOf(p));
      if (rest.length) out.skills.push({ ...group, items: rest.join(", ") });
      added.push("languages");
      continue;
    }
    if (KNOWN_HEADINGS[5].test(key) && !out.personalInfo.certifications) {
      out.personalInfo.certifications = group.items;
      added.push("certifications");
      continue;
    }
    if (KNOWN_HEADINGS[6].test(key) && !out.personalInfo.interests) {
      out.personalInfo.interests = parts.join(" · ");
      added.push("interests");
      continue;
    }
    out.skills.push(group);
  }

  const known = new Set(out.spokenLanguages.map(languageOf).filter(Boolean));
  for (const entry of sourceLanguages(source)) {
    const lang = languageOf(entry);
    if (lang && !known.has(lang)) {
      out.spokenLanguages.push(entry);
      known.add(lang);
      added.push("languages");
    }
  }

  // Une section libre du même nom couvre déjà le contenu : on n'y touche pas.
  const customCovers = (re: RegExp) => (out.customSections ?? []).some((c) => re.test(headingKey(c.title)));
  if (!out.personalInfo.certifications && !customCovers(KNOWN_HEADINGS[5])) {
    const lines = sourceSection(source, KNOWN_HEADINGS[5]).map((l) => l.replace(/^[-–*▪◦●•·]\s*/, "")).filter(Boolean);
    if (lines.length) {
      out.personalInfo.certifications = lines.join(", ");
      added.push("certifications");
    }
  }
  if (!out.personalInfo.interests && !customCovers(KNOWN_HEADINGS[6])) {
    const lines = sourceSection(source, KNOWN_HEADINGS[6]).flatMap((l) => l.split(/\s*[|·•;]\s*/)).map((l) => l.replace(/^[-–*▪◦●]\s*/, "").trim()).filter(Boolean);
    if (lines.length) {
      out.personalInfo.interests = lines.join(" · ");
      added.push("interests");
    }
  }
  return { cv: out, added: [...new Set(added)] };
}


/**
 * Détail d'une formation qui n'est ni le diplôme ni l'établissement : note,
 * mention, distinction, cours suivis, mémoire (« GPA: 3.7/4.0 », « Dean's List »,
 * « Mention Bien », « Cum laude », « Relevant Coursework: … »).
 */
export const EDUCATION_DETAIL =
  /(?<!\p{L})(c?gpa|grade point|moyenne(?: g[ée]n[ée]rale)?\s*[:：]|mention\s+(?:tr[èe]s\s+bien|bien|assez\s+bien|passable|(?:tr[èe]s\s+)?honorable)|avec\s+(?:les\s+)?f[ée]licitations|f[ée]licitations du jury|major de (?:la )?promo(?:tion)?|dean'?s list|(?:summa |magna )?cum laude|with (?:high(?:est)? )?honou?rs|first[- ]class honou?rs|upper second|valedictorian|class rank|ranked \d|relevant coursework|coursework|cours suivis|modules? suivis|th[èe]se\s*[:：]|thesis\s*[:：]|m[ée]moire\s*[:：]|scholarship|bourse d'?excellence)(?!\p{L})/iu;

// ─── Couverture du texte source ─────────────────────────────────────────────

const STOP = new Set(
  "avec dans pour sans chez entre leurs notre votre vous nous elle elles mais plus moins tres tout tous toutes cette ces sont etait etre avoir from with that this have been were their your into over under about than then them they what when where which while also only more most such very".split(" "),
);

const words = (s: string) =>
  deaccent(s)
    .split(/[^a-z0-9+#]+/)
    .filter((w) => w.length >= 4 && !STOP.has(w) && !/^\d+$/.test(w));

/** Tout le texte du CV extrait, pour comparer au texte source. */
function cvText(cv: ImportedCV): string {
  return JSON.stringify(cv);
}

export interface Coverage {
  /** Part des mots significatifs du source retrouvés dans le résultat (0–1). */
  ratio: number;
  /** Lignes du source dont la plupart des mots manquent au résultat. */
  missingLines: string[];
  /** Pour chaque ligne manquante, ses numéros de ligne dans le source (0-based). */
  missingIndexes?: number[][];
}

export function measureCoverage(source: string, cv: ImportedCV): Coverage {
  const output = new Set(words(cvText(cv)));
  const outputText = flat(cvText(cv));
  const all = new Set(words(source));
  let found = 0;
  for (const w of all) if (output.has(w)) found++;
  const missingLines: string[] = [];
  const missingIndexes: number[][] = [];
  // Champs de modèle laissés vides et consignes : écartés exprès, jamais « non classés ».
  const sourceLines = source.split("\n");
  const template = templateLineFlags(sourceLines);
  // Puce coupée par une colonne étroite (« • GPA: 3.7/4.0, Dean's List six » ⏎
  // « semesters ») : ses lignes de suite forment une seule ligne logique.
  const logical: { text: string; last: string; indexes: number[] }[] = [];
  let cur: (typeof logical)[number] | null = null;
  for (const [index, raw] of sourceLines.entries()) {
    const line = raw.trim();
    if (template[index] || !line) {
      cur = null;
      continue;
    }
    const tail =
      !!cur && BULLET_START.test(cur.text) && !/[.!?;]$/.test(cur.last) && !BULLET_START.test(line) &&
      line.length <= 40 && !/[:：]/.test(line) && !/\b(?:19|20)\d{2}\b/.test(line) && !looksLikeHeading(line);
    if (cur && tail) {
      cur.text = `${cur.text} ${line}`;
      cur.last = line;
      cur.indexes.push(index);
      continue;
    }
    cur = { text: line, last: line, indexes: [index] };
    logical.push(cur);
  }
  for (const { text: line, indexes } of logical) {
    const ws = words(line);
    if (!ws.length || /^liens \/ links/i.test(line) || looksLikeHeading(line)) continue;
    const present = ws.filter((w) => output.has(w)).length;
    // Ligne courte (« Anglais — Courant », « Escalade ») : manquante si aucun de
    // ses mots n'est repris ; ligne longue : si moins de 40 % le sont.
    // Note, mention, distinction (« Mention Très bien ») : ses mots se retrouvent
    // souvent ailleurs (« Mention Bien ») ; manquante si le texte n'y est pas tel quel.
    const detailLost = EDUCATION_DETAIL.test(line) && !outputText.includes(flat(line));
    const missing = detailLost || (ws.length < 3 ? present === 0 : present / ws.length < 0.4);
    if (missing) {
      missingLines.push(line.slice(0, 220));
      missingIndexes.push(indexes);
    }
  }
  return { ratio: all.size ? found / all.size : 1, missingLines: missingLines.slice(0, 25), missingIndexes: missingIndexes.slice(0, 25) };
}

/** Texte comparable : sans accents, ponctuation ni puces, « \n » de JSON compris. */
const flat = (s: string) => deaccent(s.replace(/\\n|\n/g, " ")).replace(/[^a-z0-9]+/g, " ").trim();

const BULLET_START = /^[•·▪◦●■►▸‣⁃✓✔*–—-]\s/;

/** Faut-il relancer pour récupérer du contenu oublié ? */
export function needsCoverageRetry(c: Coverage): boolean {
  return c.missingLines.length >= 2 && c.ratio < 0.9;
}
