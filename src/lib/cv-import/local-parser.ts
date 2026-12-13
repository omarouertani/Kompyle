import { detectJobLanguage, languageScores } from "@/lib/detect-language";
import { cvDocText } from "@/lib/cv-i18n";
import type { CVLang } from "@/types/cv";
import { importedCvSchema, importWarnings, isEmptyImport, normalizeImportedCV, type ImportedCV, type ImportedCVRaw, type ImportWarning } from "./schema";
import { completeFromSource, EDUCATION_DETAIL, measureCoverage, mentionsSpokenLanguage, hasPartialCoverage, recoverContacts } from "./postprocess";
import { readFormCv } from "./form-cv";
import { templateLineFlags } from "./placeholders";

/**
 * Structuration d'un CV SANS IA : le texte extrait (PDF, DOCX, TXT, texte
 * collé) est découpé en sections d'après leurs titres (français et anglais),
 * puis chaque section est lue par des règles propres à son contenu
 * (coordonnées, périodes, puces, groupes de compétences…).
 *
 * Inspiré de l'algorithme d'OpenResume (lignes → sections → règles par champ),
 * réécrit pour le français et l'anglais, pour le texte de `extract-text.ts`
 * (colonnes déjà séparées, «  ·  » pour un grand écart horizontal, ligne
 * finale « Liens / Links : ») et pour les exports de Kompyle (PDF, DOCX, TXT).
 *
 * Rien n'est inventé ni reformulé : chaque valeur est un morceau du texte du
 * candidat. Tout tourne dans le navigateur, sans réseau.
 */

// ─── Outils de texte ────────────────────────────────────────────────────────

const deaccent = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "");

/** Clé de comparaison d'un titre : sans accents, minuscules, ponctuation de fin retirée. */
function headingKey(line: string): string {
  let k = deaccent(line)
    .toLowerCase()
    .replace(/[’`´]/g, "'")
    .replace(/^[#*=_\s\-–—•▪■►]+/, "")
    .replace(/[*_=\s:.·|—–\-]+$/, "")
    .replace(/\s+/g, " ")
    .trim();
  // Titre en lettres espacées : « l a n g u e s » → « langues ».
  if (/^([a-z'&]\s){2,}[a-z]$/.test(k)) k = k.replace(/\s/g, "");
  else if (/^([a-z'&](\s)?){2,}(\s{2,}([a-z'&](\s)?){2,})+$/.test(k)) k = k.split(/\s{2,}/).map((w) => w.replace(/\s/g, "")).join(" ");
  return k.replace(/\s*&\s*/g, " & ");
}

const BULLET_RE = /^(?:[•·▪◦●■□○➢➤►▸‣⁃✓✔→*]|[-–—](?=\s)|\d{1,2}[.)](?=\s))\s*/;
const isBullet = (line: string) => BULLET_RE.test(line);
const stripBullet = (line: string) => line.replace(BULLET_RE, "").trim();
const endsSentence = (s: string) => /[.!?…;]["»)]?$/.test(s.trim());
const startsLower = (s: string) => /^[\p{Ll}\d(&+,;:/%]/u.test(s.trim());
const CONTRACT_TYPE = /^(?:apprentissage|alternance|stage|apprenticeship|internship|work placement)$/i;

/** Une ligne coupée par la largeur de la page continue-t-elle la précédente ? */
function continues(prev: string, next: string): boolean {
  if (!prev || !next || isBullet(next)) return false;
  if (startsLower(next)) return true;
  if (/[,\-–(/&+]$/.test(prev.trim())) return true;
  // Parenthèse ouverte (« … (Adobe » ⏎ « Illustrator, Photoshop). »).
  return (prev.match(/\(/g)?.length ?? 0) > (prev.match(/\)/g)?.length ?? 0);
}

/** Joint deux morceaux d'une même phrase (« full-» + «stack » sans espace). */
function joinWrapped(prev: string, next: string): string {
  if (/\p{L}-$/u.test(prev) && /^\p{L}/u.test(next)) return prev + next;
  return `${prev} ${next}`;
}

/** Paragraphe : lignes coupées rejointes, une ligne vide = nouveau paragraphe. */
function paragraph(lines: string[]): string {
  const paras: string[] = [];
  let cur = "";
  for (const raw of lines) {
    const line = raw.trim();
    if (!line) {
      if (cur) paras.push(cur);
      cur = "";
      continue;
    }
    if (!cur) cur = line;
    else if (isBullet(line) || (isBullet(cur.split("\n").pop() ?? "") && !continues(cur, line))) cur += `\n${line}`;
    else cur = joinWrapped(cur, line);
  }
  if (cur) paras.push(cur);
  return paras.join("\n\n");
}

/** Titre écrit en CAPITALES par la mise en forme → casse de phrase (« BÉNÉVOLAT » → « Bénévolat »). */
function sentenceCase(s: string): string {
  if (s !== s.toUpperCase() || !/\p{Lu}{2}/u.test(s)) return s;
  const lower = s.toLowerCase();
  return lower.charAt(0).toUpperCase() + lower.slice(1);
}

// ─── Titres de section ──────────────────────────────────────────────────────

export type SectionKind =
  | "summary" | "experience" | "education" | "skills" | "languages"
  | "certifications" | "interests" | "projects" | "contact" | "custom";

const HEADINGS: [Exclude<SectionKind, "custom">, RegExp][] = [
  ["summary", /^(profil|profil professionnel|mon profil|resume|resume professionnel|a propos|a propos de moi|objectifs?|objectif professionnel|presentation|qui suis-je|accroche|summary|professional summary|career summary|executive summary|profile|professional profile|about|about me|objective|career objective|personal statement)$/],
  ["experience", /^(experiences?|experiences? professionnelles?|experiences? pro|parcours|parcours professionnel|emplois?|historique professionnel|stages?|stages? et experiences?|experiences? et stages?|alternances?|work experience|professional experience|experience professionnelle|employment|employment history|work history|career history|internships?|relevant experience|experience & internships)$/],
  ["education", /^(formations?|formations? academiques?|formation & diplomes|diplomes? & formations?|diplomes?|etudes|cursus|cursus scolaire|parcours academique|parcours scolaire|scolarite|education|academic background|academic history|education & training|education & qualifications|qualifications)$/],
  ["skills", /^(competences?|competences? cles|competences? techniques|competences? professionnelles|competences? & outils|savoir-faire|savoir-faire & outils|outils|outils & technologies|technologies|informatique|connaissances|connaissances techniques|domaines d'expertise|expertises?|aptitudes|skills|core skills|key skills|technical skills|hard skills|skills & tools|tools|tools & technologies|tech stack|competencies|core competencies|areas of expertise)$/],
  ["languages", /^(langues?|langues? parlees|langues? etrangeres|langues? vivantes|competences? linguistiques|langues & niveaux|languages?|spoken languages|language skills)$/],
  ["certifications", /^(certifications?|certificats?|certifications? & licences|licences? & certifications?|certificates?|licenses? & certifications?|certifications? & licenses?|accreditations?)$/],
  ["interests", /^(centres? d'interets?|centres? d'interet|interets?|loisirs|loisirs & interets?|loisirs & centres d'interet|passions?|activites extra-?professionnelles|hobbies|interests|hobbies & interests|interests & hobbies|personal interests)$/],
  ["projects", /^(projets?|projets? personnels|projets? academiques|projets? professionnels|projets? realises|projects?|personal projects|side projects|key projects|academic projects|selected projects)$/],
  ["contact", /^(contact|contacts|coordonnees|informations? personnelles|infos? personnelles|details personnels|personal information|personal details|contact information|contact details|details)$/],
];

/** Mêmes titres sans espaces, pour les titres en lettres espacées sur plusieurs mots. */
const COMPACT_HEADINGS = HEADINGS.map(([kind, re]) => [kind, new RegExp(re.source.replace(/ /g, ""))] as const);

/** Sections libres courantes : titre reconnu même sans CAPITALES. */
const CUSTOM_HEADINGS = /^(benevolat|volontariat|engagements?|engagement associatif|vie associative|associations?|activites|activites associatives|publications?|conferences?|prix|prix & distinctions|distinctions|recompenses|realisations|references|recommandations|brevets|volunteering|volunteer experience|volunteer work|leadership|awards|honors|honours|awards & honors|achievements|accomplishments|patents|extracurricular activities|activities|presentations|talks|memberships|affiliations)$/;

function headingKind(line: string): Exclude<SectionKind, "custom"> | null {
  const key = headingKey(line);
  if (!key || key.length > 50) return null;
  for (const [kind, re] of HEADINGS) if (re.test(key)) return kind;
  // Lettres espacées sur plusieurs mots (« E X P E R I E N C E S  P R O … ») :
  // les espaces entre mots sont perdus, on compare sans espaces.
  if (!/\s/.test(key) && /^(?:\p{L}\s){3,}/u.test(deaccent(line).trim())) {
    for (const [kind, re] of COMPACT_HEADINGS) if (re.test(key)) return kind;
  }
  // Titre combiné (« Education & Certifications », « Formation et diplômes ») :
  // la première partie reconnue donne la rubrique ; les lignes « Certifications : … »
  // de son contenu sont ensuite rangées à part (titres en ligne).
  const parts = key.split(/\s*(?:&|\+|\/|,|\band\b|\bet\b)\s*/).filter(Boolean);
  // Toutes les parties doivent être des titres connus : « Outils & Cloud » reste
  // une catégorie de compétences, pas une rubrique.
  const kinds = parts.map((part) => HEADINGS.find(([, re]) => re.test(part))?.[0] ?? null);
  if (parts.length > 1 && kinds.every(Boolean)) return kinds[0];
  return null;
}

// ─── Coordonnées ────────────────────────────────────────────────────────────

const EMAIL_RE = /[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/i;
const PHONE_RE = /^(?:\+|00)?[\d\s().\-/]{8,}\d$/;
/** Domaines de premier niveau d'un site personnel (pas « Node.js », « Vue.js »). */
const TLD = "(?:com|net|org|io|dev|app|me|co|ai|tech|site|design|page|xyz|info|pro|online|blog|portfolio|fr|eu|uk|de|ca|be|ch|lu|es|it|nl|pt|tn|ma|dz|sn|ci|cm|us|in|au)";
const URL_RE = new RegExp(
  `^(?:https?:\\/\\/)?(?:www\\.)?(?:[a-z0-9-]+\\.)+${TLD}(?:[/?#]\\S*)?$|^https?:\\/\\/\\S+$`,
  "i",
);
const LINKEDIN_RE = /(?:https?:\/\/)?(?:[a-z]{2,3}\.)?linkedin\.com\/(?:in|pub|company)\/[^\s,;·|]+/i;

const stripProtocol = (u: string) => u.replace(/^https?:\/\/(www\.)?/i, "").replace(/\/+$/, "");

function isPhone(s: string): boolean {
  const t = s.trim();
  if (!PHONE_RE.test(t)) return false;
  const digits = t.replace(/\D/g, "");
  if (digits.length < 8 || digits.length > 15) return false;
  return !/^(19|20)\d{2}\s*[-–/]\s*(19|20)\d{2}$/.test(t);
}

const CONTACT_LABEL = /^(e-?mail|courriel|mail|t[ée]l(?:[ée]phone)?|phone|mobile|portable|gsm|cell|adresse|address|localisation|location|lieu|ville|city|linkedin|github|gitlab|portfolio|site(?: web| internet| perso(?:nnel)?)?|website|web|blog|n[ée]\(?e?\)? le|date de naissance|naissance|birth ?date|date of birth|born|[aâ]ge|nationalit[ée]|nationality|permis|driving licen[cs]e)(?:\s*[:：]\s*|\s+(?=\S))/i;
const BIRTH_LABEL = /^(n[ée]\(?e?\)? le|date de naissance|naissance|birth ?date|date of birth|born( on)?)(?:\s*[:：]\s*|\s+(?=\S))/i;
const LOCATION_LABEL = /^(adresse|address|localisation|location|lieu|ville|city)\s*[:：]\s*/i;

interface Contacts {
  email: string;
  phone: string;
  location: string;
  linkedin: string;
  portfolio: string;
  birthDate: string;
  /** Segments reconnus comme non-coordonnées (à replacer ailleurs). */
  other: string[];
}

/** Segments d'une ligne de coordonnées (« tél · e-mail | ville »). Une ligne
 *  coupée par la mise en page commence ou finit par un séparateur (« … · »). */
const contactTokens = (line: string) => {
  // OCR often reads the separators in the contact row as hyphens or loses
  // them entirely. Keep grouped phone numbers and hyphens inside URLs.
  const contactRow = EMAIL_RE.test(line) || LINKEDIN_RE.test(line);
  return line
    .replace(/^[\s·|•▪◆]+|[\s·|•▪◆]+$/g, "")
    .split(/\s+[·|•▪◆✉☎]\s+|\s{2,}|\s+[|]\s*|\s*[|]\s+|\t/)
    .flatMap(part => {
      if (!contactRow) return [part];
      return part.split(/\s+[-–—]\s+/).flatMap(chunk => {
        const tokens = chunk.trim().split(/\s+/);
        const result: string[] = [];
        let start = 0;
        for (const [index, token] of tokens.entries()) {
          if (!URL_RE.test(token) && !EMAIL_RE.test(token)) continue;
          if (index > start) result.push(tokens.slice(start, index).join(" "));
          result.push(token);
          start = index + 1;
        }
        if (start < tokens.length) result.push(tokens.slice(start).join(" "));
        return result;
      });
    })
    .map((t) => t.trim())
    .filter(Boolean);
};

function looksLikeLocation(s: string): boolean {
  const t = s.trim();
  if (t.length > 60 || /@|https?:|www\./i.test(t)) return false;
  if (!/^[\p{Lu}\d]/u.test(t)) return false;
  if (t.split(/\s+/).length > 7) return false;
  if (/\d{4,}/.test(t) && !/\b\d{5}\b/.test(t)) return false;
  return /\p{L}{2}/u.test(t);
}

/** Classe un segment de coordonnées ; renvoie false s'il n'en est pas une. */
function classifyContact(token: string, c: Contacts, linkedinHandles: Set<string>, allowLocation: boolean): boolean {
  const raw = token.trim().replace(/^[✉☎📞📧📍🔗🌐]\s*/u, "");
  if (!raw) return true;
  if (BIRTH_LABEL.test(raw)) {
    c.birthDate ||= raw.replace(BIRTH_LABEL, "").trim();
    return true;
  }
  // Libellé d'un lien cliquable (« LinkedIn », « Portfolio ») : l'URL vient de la ligne des liens.
  if (/^(linkedin|github|gitlab|portfolio|site web|site internet|website|behance|dribbble|blog|web)$/i.test(raw)) return true;
  const locLabel = LOCATION_LABEL.test(raw);
  const value = raw.replace(CONTACT_LABEL, "").trim();
  if (!value) return true; // libellé seul (« Téléphone »)
  const email = value.match(EMAIL_RE);
  if (email && email[0].length >= value.replace(/^mailto:/i, "").length - 1) {
    c.email ||= email[0];
    return true;
  }
  if (isPhone(value)) {
    c.phone ||= value;
    return true;
  }
  if (LINKEDIN_RE.test(value)) {
    c.linkedin ||= stripProtocol(value.match(LINKEDIN_RE)![0]).replace(/^www\./i, "");
    return true;
  }
  if (/^linkedin\s*[:：]/i.test(raw) || linkedinHandles.has(value.toLowerCase().replace(/^@/, "").replace(/\/$/, ""))) {
    c.linkedin ||= value;
    return true;
  }
  if (URL_RE.test(value) && !/^\d/.test(value)) {
    c.portfolio ||= stripProtocol(value);
    return true;
  }
  if (locLabel || (allowLocation && looksLikeLocation(value) && !c.location)) {
    c.location ||= value;
    return true;
  }
  return false;
}

/** Vrai si la ligne contient au moins une coordonnée certaine. */
function hasContactData(line: string): boolean {
  return contactTokens(line).some((t) => {
    const v = t.replace(CONTACT_LABEL, "").trim();
    return EMAIL_RE.test(v) || isPhone(v) || LINKEDIN_RE.test(v) || (URL_RE.test(v) && !/^\d/.test(v)) || BIRTH_LABEL.test(t);
  });
}

// ─── Dates ──────────────────────────────────────────────────────────────────

const MONTH = "(?:janv(?:ier)?|f[ée]vr?(?:ier)?|mars|avr(?:il)?|mai|juin|juil(?:let)?|ao[uû]t|sept?(?:embre)?|oct(?:obre)?|nov(?:embre)?|d[ée]c(?:embre)?|jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sep(?:t(?:ember)?)?|october|november|december|(?:été|ete|summer|hiver|winter|printemps|spring|automne|fall|autumn))\\.?";
const YEAR = "(?:19|20)\\d{2}";
// « Fév/Août. 2025 » : deux mois de la même année.
const POINT = `(?:${MONTH}\\s*/\\s*${MONTH}\\s*,?\\s*${YEAR}|(?:\\d{1,2}(?:er)?\\s+)?${MONTH}\\s*,?\\s*${YEAR}|\\d{1,2}[/.\\-]\\d{1,2}[/.\\-]${YEAR}|\\d{1,2}[/.\\-]${YEAR}|${YEAR}[/.\\-]\\d{1,2}|${YEAR})`;
const NOW = "(?:pr[ée]sent|aujourd['’]hui|ce jour|à ce jour|en cours|actuel(?:lement)?|maintenant|current(?:ly)?|now|today|ongoing|to date|date)";
const RANGE_SEP = "(?:\\s*[-–—~→>]+\\s*|\\s+(?:to|à|a|au|jusqu['’]?(?:à|au)|until|till)\\s+)";
const DURATION = "(?:\\s*[(·•,]?\\s*\\(?\\d+\\s*(?:ans?|mois|years?|yrs?|months?|mos?)(?:\\s*(?:et|and|,)?\\s*\\d+\\s*(?:mois|months?|mos?))?\\)?)?";
// « 2001 → » : période ouverte (formulaires Europass), sans borne de fin.
const DATE = `(?:(?:de|du|from|depuis|since|d[eè]s)\\s+)?(?:${POINT}(?:${RANGE_SEP}(?:${POINT}|${NOW})|\\s*→)?|${NOW})${DURATION}`;

const DATE_ONLY_RE = new RegExp(`^[([{]?\\s*${DATE}\\s*[)\\]}]?\\.?$`, "iu");
const DATE_END_RE = new RegExp(`(^|\\s*[·|,•–—\\-:]\\s*|\\s+|\\s*\\()\\s*(${DATE})\\s*\\)?\\.?$`, "iu");
const DATE_START_RE = new RegExp(`^[([]?\\s*(${DATE})\\s*[)\\]]?\\s*(?:[·|,•:–—\\-]\\s*|\\s+)`, "iu");

const isDateOnly = (line: string) => {
  const t = line.trim();
  return DATE_ONLY_RE.test(t) && /\d|pr[ée]sent|present|aujourd|current|now/i.test(t) && !/^(date|now|today|current)$/i.test(t);
};

/** Période placée en tête ou en fin de ligne, et le reste de la ligne. */
export function splitDate(line: string): { date: string; rest: string } | null {
  const t = line.trim();
  // Une durée « (3 ans) » garde sa parenthèse fermante ; une période entre
  // parenthèses « (2017-2019) » perd les deux.
  const balance = (d: string) => {
    let s = d.trim();
    if (/^[([]/.test(s) && /[)\]]\.?$/.test(s)) s = s.replace(/^[([]\s*|\s*[)\]]\.?$/g, "");
    const open = (s.match(/\(/g) ?? []).length;
    const close = (s.match(/\)/g) ?? []).length;
    return open > close ? `${s})` : s.replace(/^\(\s*/, "");
  };
  if (isDateOnly(t)) return { date: balance(t), rest: "" };
  const end = t.match(DATE_END_RE);
  if (end && end.index !== undefined && /\d/.test(end[2])) {
    const rest = t.slice(0, end.index).replace(/[\s·|,•–—\-:(]+$/, "").trim();
    if (rest) return { date: balance(end[2]), rest };
  }
  const start = t.match(DATE_START_RE);
  if (start && /\d/.test(start[1])) {
    const rest = t.slice(start[0].length).trim();
    if (rest) return { date: balance(start[1]), rest };
  }
  return null;
}

// ─── Découpage en sections ──────────────────────────────────────────────────

interface Section {
  kind: SectionKind;
  title: string;
  lines: string[];
  /** Titre « en ligne » (« Langues : Français, Anglais ») : une seule ligne. */
  inline?: boolean;
  /** Niveau du titre Markdown (« ## » → 2), s'il en est un. */
  level?: number;
}

function isUnknownHeading(line: string, next: string | undefined): boolean {
  const t = line.trim().replace(/[:：]$/, "");
  if (t.length < 3 || t.length > 40 || /\d|@|[,;·|•]/.test(t)) return false;
  if (t !== t.toUpperCase() || !/\p{Lu}{3}/u.test(t)) return false;
  if (t.split(/\s+/).length > 5) return false;
  return !!next && !!next.trim();
}

function splitSections(lines: string[]): { header: string[]; sections: Section[] } {
  const header: string[] = [];
  const sections: Section[] = [];
  let current: Section | null = null;
  // Le document sépare-t-il ses blocs par des lignes vides (PDF, TXT) ?
  const usesBlankLines = lines.filter((l) => !l.trim()).length >= 3;

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const next = lines.slice(i + 1).find((l) => l.trim());
    const trimmed = line.trim();
    const underlined = /^[-=_]{3,}$/.test((lines[i + 1] ?? "").trim());
    const markdown = /^#{1,4}\s+\S/.test(trimmed);
    const level = markdown ? (trimmed.match(/^#+/)?.[0].length ?? 0) : 0;

    if (trimmed) {
      // Markdown : « # Nom » avant toute rubrique appartient à l'en-tête ; un titre
      // plus profond que celui de sa rubrique (« ### Poste | Société | 2022 » sous
      // « ## Expériences ») est l'en-tête d'une entrée, pas une rubrique.
      if (markdown && !headingKind(trimmed) && !CUSTOM_HEADINGS.test(headingKey(trimmed))) {
        const plain = trimmed.replace(/^#+\s+/, "");
        if (!current && level === 1) {
          header.push(plain);
          continue;
        }
        if (current?.level && level > current.level && current.kind !== "summary" && current.kind !== "skills") {
          current.lines.push(plain);
          continue;
        }
      }
      const kind = headingKind(trimmed);
      // « - Stage » sous Expériences : valeur d'un champ, pas une nouvelle rubrique.
      if (kind === "experience" && current?.kind === "experience" && isBullet(trimmed) && CONTRACT_TYPE.test(stripBullet(trimmed))) {
        current.lines.push(line);
        continue;
      }
      const known = kind || (CUSTOM_HEADINGS.test(headingKey(trimmed)) ? "custom" : null);
      const prevBlank = i === 0 || !lines[i - 1].trim() || !usesBlankLines;
      const unknown =
        !known &&
        (underlined ||
          markdown ||
          (current !== null && prevBlank && isUnknownHeading(trimmed, next) && !(current.kind === "experience" || current.kind === "education" ? next && splitDate(next) : false)));
      if (known || unknown) {
        const title = trimmed.replace(/^#{1,4}\s+/, "").replace(/^\*\*(.+)\*\*$/, "$1").replace(/\s*[:：]$/, "").trim();
        current = { kind: kind ?? "custom", title, lines: [], level: level || undefined };
        sections.push(current);
        if (underlined) i++;
        continue;
      }
      // Titre en ligne : « Langues : Français, Anglais ».
      const inline = trimmed.match(/^([^:：]{2,40}?)\s*[:：]\s+(.+)$/);
      const inlineKind = inline ? headingKind(inline[1]) : null;
      // « Technologies : … » sous un poste ou un projet est une ligne de l'entrée, pas une section.
      const inEntries = !!current && (current.kind === "experience" || current.kind === "projects" || current.kind === "education");
      // « Languages: Java, Python, Go » dans les compétences : langages de programmation, pas langues parlées.
      const codeLanguages = current?.kind === "skills" && inlineKind === "languages" && !!inline && !mentionsSpokenLanguage(inline[2]);
      if (inline && inlineKind && !codeLanguages && inlineKind !== "summary" && !(current && current.kind === inlineKind) && !(inEntries && STACK_RE.test(stripBullet(trimmed)))) {
        sections.push({ kind: inlineKind, title: inline[1].trim(), lines: [inline[2]], inline: true });
        continue;
      }
      if (/^[-=_]{3,}$/.test(trimmed)) continue;
    }
    if (current) current.lines.push(line);
    else header.push(line);
  }
  return { header, sections };
}

// ─── Lecture par section ────────────────────────────────────────────────────

const JOB_WORDS = /\b(d[ée]veloppeu(?:r|se)|developer|engineer|ing[ée]nieur(?:e)?|manager|chef|head|lead|consultant(?:e)?|stagiaire|intern|internship|stage|alternant(?:e)?|apprenti(?:e)?|analyst|analyste|designer|directeur|directrice|director|assistant(?:e)?|responsable|technicien(?:ne)?|technician|architect(?:e)?|officer|specialist|sp[ée]cialiste|coordinat(?:or|eur|rice)|charg[ée]e? de|administrat(?:or|eur|rice)|programmer|scientist|data|product owner|scrum master|cto|ceo|founder|fondat(?:eur|rice)|vendeu(?:r|se)|commercial(?:e)?|comptable|accountant|teacher|enseignant(?:e)?|professeur|formateur|formatrice|nurse|infirmi(?:er|ère)|freelance|associate|executive|agent|op[ée]rat(?:or|eur|rice)|conseill(?:er|ère)|auditeur|auditor|full-?stack|front-?end|back-?end|devops)\b/i;
const ORG_WORDS = /\b(inc|corp|corporation|ltd|llc|gmbh|sas|sarl|sa|group|groupe|company|soci[ée]t[ée]|agence|agency|bank|banque|studio|labs?|technologies|solutions|consulting|services|minist[eè]re|ministry|h[oô]pital|hospital|association|startup|freelance)\b/i;
// Bornes « lettre » explicites : \b ignore les lettres accentuées (« Faculté », « École »).
const SCHOOL_WORDS = /(?<!\p{L})(universit[ée]|university|[ée]cole|school|institut|institute|college|coll[eè]ge|lyc[ée]e|iut|academy|acad[ée]mie|facult[ée]|faculty|polytechni(?:que|c)|campus|business school|ensi\p{L}*|insa|cnam|conservatoire|bts|cfa)(?!\p{L})/iu;
const CERT_WORDS = /\b(certified|certification|certificat|certificate|certifi[ée]e?|accredited|licensed)\b/i;
const DEGREE_WORDS = /\b(master|licence|bachelor|bachelor's|master's|mba|phd|doctorat|doctorate|dipl[oô]me|degree|bts|dut|but|bac|baccalaur[ée]at|ing[ée]nieur|engineering|certificat|certificate|associate|msc|bsc|ma|ba|m\.?sc|b\.?sc|cap|bep|deug|dea|dess|titre|formation)\b/i;

/** Sépare « A — B », « A | B », « A chez B », « A at B », « A, B ». */
function splitPair(line: string): [string, string] | null {
  for (const sep of [/\s+[—–]\s+/, /\s+\|\s+/, /\s+·\s+/, /\s+@\s+/, /\s+-\s+/]) {
    const m = line.match(sep);
    if (m && m.index !== undefined) return [line.slice(0, m.index).trim(), line.slice(m.index + m[0].length).trim()];
  }
  const word = line.match(/\s+(?:chez|at|pour|for|à|au sein de|within)\s+/i);
  if (word && word.index !== undefined && word.index > 0) return [line.slice(0, word.index).trim(), line.slice(word.index + word[0].length).trim()];
  return null;
}

interface Entry {
  head: string[];
  date: string;
  body: string[];
  /** La période est venue avant l'intitulé (« 2019 – 2021 » puis « Poste »). */
  dateFirst: boolean;
  /** Période sur la ligne de l’intitulé (« Poste – Société · 2021 – 2023 »). */
  dateOnTitle?: boolean;
}

/**
 * Découpe une section en entrées (expériences, formations, projets) : un
 * en-tête de 1 à 3 lignes (intitulé, organisme, période), puis des puces ou
 * des lignes de description.
 */
function splitEntries(lines: string[], opts: { descriptions: boolean; stackLine?: RegExp }): Entry[] {
  const entries: Entry[] = [];
  let cur: Entry | null = null;
  let blankBefore = false;
  // La dernière ligne du corps est une puce marquée (•, -) ou sa suite.
  let inMarked = false;
  // Toutes les entrées commencent par une période : la période ouvre l'entrée.
  const firstText = lines.find((l) => l.trim());
  const datesLead = !!firstText && !isBullet(firstText) && (isDateOnly(firstText) || !!firstText.trim().match(DATE_START_RE));
  const start = () => {
    cur = { head: [], date: "", body: [], dateFirst: false };
    entries.push(cur);
    return cur;
  };

  const texts = lines.map((l) => l.trim());
  // Largeur de la colonne (en caractères) : une ligne sans marqueur qui l'atteint
  // sans ponctuation finale a été coupée par la page (« … sur une API » ⏎ « GraphQL. »).
  const width = Math.max(0, ...texts.filter((l) => !isBullet(l)).map((l) => l.length));
  const cutByPage = (prev: string | undefined) => !!prev && width >= 60 && prev.length >= width * 0.85 && !endsSentence(prev) && !isBullet(prev);
  const nextText = (i: number) => {
    for (let j = i + 1; j < texts.length; j++) if (texts[j]) return { line: texts[j], index: j };
    return null;
  };

  for (let i = 0; i < texts.length; i++) {
    const line = texts[i];
    if (!line) {
      blankBefore = true;
      continue;
    }
    const wasBlank = blankBefore;
    blankBefore = false;
    let e: Entry = cur ?? start();

    if (isBullet(line)) {
      // Puce d'une entrée sans en-tête encore : une puce « Poste — Société · 2020 »
      // n'existe guère ; on la range dans l'entrée en cours.
      e.body.push(stripBullet(line));
      inMarked = true;
      continue;
    }
    const markedRun: boolean = inMarked && !wasBlank;
    inMarked = false;

    const hasBody = e.body.length > 0;
    const lastBody = e.body[e.body.length - 1] ?? "";
    const dated = splitDate(line);
    const after = nextText(i);
    const nextIsDate = !!after && isDateOnly(after.line);
    const afterNext = after ? nextText(after.index) : null;
    const isStack = opts.stackLine?.test(line);

    if (isStack) {
      e.body.push(line);
      continue;
    }

    // En-tête complet (« Poste – Société · 2021 – 2023 ») : les lignes suivantes
    // sont les puces de l'entrée, même sans marqueur (puces dessinées dans le PDF),
    // tant qu'aucune ligne ne ressemble à l'en-tête d'une nouvelle entrée.
    // « SOCIÉTÉ – Client · 2025 » ⏎ « Poste » : la 2e ligne courte est l'intitulé, pas une puce.
    const titleLine = e.head.length === 1 && line.length <= 60 && !endsSentence(line) && JOB_WORDS.test(line) && !JOB_WORDS.test(e.head[0]);
    const headDone = !hasBody && !titleLine && !!e.date && (!e.dateFirst || !!e.dateOnTitle) && !datesLead && e.head.length > 0 && (e.head.length >= 2 || !!splitPair(e.head[0]));
    const nextDated = !!after && after.index === i + 1 && !!splitDate(after.line);
    const opensEntry =
      !!dated ||
      nextIsDate ||
      (nextDated && line.length <= 90 && !endsSentence(line)) ||
      (!!after && after.index === i + 1 && !!afterNext && isDateOnly(afterNext.line) && line.length <= 90 && !endsSentence(line));
    if (headDone && !opensEntry) {
      e.body.push(line);
      continue;
    }

    // Les périodes ouvrent les entrées : chaque ligne qui commence par une période en démarre une.
    if (datesLead && dated && (e.head.length || hasBody || e.date) && (isDateOnly(line) || line.match(DATE_START_RE))) {
      e = start();
    } else if (hasBody) {
      const stacked = opts.stackLine && opts.stackLine.test(lastBody);
      // Suite d'une puce marquée : une ligne sans marqueur juste après une puce
      // la prolonge (« … the team's monthly » ⏎ « EC2 bill … »), sauf en-tête d'entrée.
      const nextShortDated = !!after && after.index === i + 1 && !!splitDate(after.line) && line.length <= 90 && !endsSentence(line);
      const bulletTail = markedRun && !nextIsDate && !nextShortDated && !(!!afterNext && isDateOnly(afterNext.line) && line.length <= 90);
      const continuation = !stacked && !wasBlank && (continues(lastBody, line) || cutByPage(texts[i - 1]) || bulletTail) && !dated;
      const headerLike =
        stacked ||
        !!dated ||
        // Ligne courte juste avant « Employeur · période » : intitulé du poste suivant.
        (nextShortDated && !isBullet(lines[i])) ||
        nextIsDate ||
        (!!after && !isBullet(after.line) && !!afterNext && isDateOnly(afterNext.line) && line.length <= 90 && !endsSentence(line) && !splitPair(after.line)) ||
        (!!after && isBullet(after.line) && line.length <= 100 && !endsSentence(line) && (endsSentence(lastBody) || wasBlank || !!splitPair(line))) ||
        (wasBlank && line.length <= 100 && !endsSentence(line));
      if (continuation || !headerLike) {
        if (!opts.descriptions && !isBullet(lines[i]) && e.body.length && !continuation) e.body.push(line);
        else if (continuation || (e.body.length && !endsSentence(lastBody) && !opts.descriptions)) {
          e.body[e.body.length - 1] = joinWrapped(lastBody, line);
          inMarked = markedRun;
        }
        else e.body.push(line);
        continue;
      }
      e = start();
    } else if (e.date && !e.dateFirst && e.head.length && !datesLead) {
      // Période après l'en-tête (« Poste / Société / 2019 – 2021 ») : l'entrée est complète,
      // sauf si la ligne est une description (phrase longue).
      if (opts.descriptions && (line.length > 90 || endsSentence(line)) && !dated && !nextIsDate) {
        e.body.push(line);
        continue;
      }
      if (!opts.descriptions && line.length > 90 && !dated && !nextIsDate) {
        e.body.push(line);
        continue;
      }
      e = start();
    } else if (e.head.length >= 3 && !dated) {
      e.body.push(line);
      continue;
    } else if (opts.descriptions && e.head.length >= 1 && (line.length > 100 || endsSentence(line)) && !dated) {
      e.body.push(line);
      continue;
    }

    if (dated) {
      if (e.date && (e.head.length || dated.rest)) {
        e = start();
      }
      if (!e.date) {
        e.date = dated.date;
        e.dateFirst = e.head.length === 0;
        e.dateOnTitle = e.head.length === 0 && !!dated.rest && !line.match(DATE_START_RE);
      }
      if (dated.rest) e.head.push(dated.rest);
    } else {
      e.head.push(line);
    }
  }
  return entries.filter((e) => e.head.length || e.body.length || e.date);
}

const BAD_EDGE = /^[\s·|,•–—\-:]+|[\s·|,•–—\-:]+$/g;

/** Libellé de champ en tête d'un segment (« Company 1: », « Highest Degree: », « Poste : »). */
const FIELD_LABEL = /^(?:(?:highest|last|current|dernier|derni[eè]re)\s+)?(?:company|employer|entreprise|soci[ée]t[ée]|organi[sz]ation|client|position|poste|job title|title|intitul[ée]|role|r[ôo]le|degree|dipl[ôo]me|school|[ée]cole|[ée]tablissement|university|universit[ée]|institution)(?:\s*\d{1,2})?\s*[:：]\s*/i;
/** Retire ces libellés de chaque segment d'un en-tête d'entrée. */
const stripFieldLabels = (line: string) =>
  line
    .split(/(\s+[|—–·]\s+)/)
    .map((seg) => seg.replace(FIELD_LABEL, ""))
    .join("");

/** Intitulé + organisme d'un en-tête d'expérience. */
function readExperienceHead(head: string[]): { title: string; org: string } {
  const parts = head.map((h) => stripFieldLabels(h).replace(BAD_EDGE, "").trim()).filter(Boolean);
  if (!parts.length) return { title: "", org: "" };
  let title = "";
  let org = "";
  // « Société — Ville » puis « Poste » (export LinkedIn, CV anglo-saxons).
  if (parts.length >= 2 && !JOB_WORDS.test(parts[0]) && JOB_WORDS.test(parts[1]) && (!splitPair(parts[1]) || /\p{Lu}{3}/u.test(parts[0]) && parts[0] === parts[0].toUpperCase())) {
    return { title: parts[1], org: [parts[0], ...parts.slice(2)].join(", ") };
  }
  const pair = splitPair(parts[0]);
  if (pair) {
    [title, org] = pair;
    if (parts.length > 1) org = [org, ...parts.slice(1)].join(", ");
  } else {
    title = parts[0];
    org = parts.slice(1).join(", ");
    // « Société, Ville » sur la 2e ligne reste tel quel ; une seule ligne
    // « Poste, Société » est coupée à la virgule.
    if (!org && /,\s/.test(title) && JOB_WORDS.test(title.split(/,\s/)[0])) {
      const idx = title.indexOf(", ");
      org = title.slice(idx + 2);
      title = title.slice(0, idx);
    }
  }
  // Ordre « Société — Poste » : on remet le poste en premier.
  const titleIsJob = JOB_WORDS.test(title);
  const orgIsJob = JOB_WORDS.test(org);
  if (org && !titleIsJob && orgIsJob && (ORG_WORDS.test(title) || !ORG_WORDS.test(org))) [title, org] = [org, title];
  return { title, org };
}


/** « Chicago, IL », « Lyon, France » : lieu d'un segment d'en-tête de formation. */
const isPlaceSegment = (s: string) =>
  /^[\p{Lu}][\p{L}'’.\- ]{1,30},\s*[\p{Lu}][\p{L}'’.\- ]{1,30}$/u.test(s.trim()) &&
  s.trim().split(/\s+/).length <= 5 &&
  // Noms propres seulement (« Minor in Mathematics » n'est pas un lieu).
  s.trim().split(/[\s,]+/).filter(Boolean).every((w) => /^\p{Lu}/u.test(w) || /^(de|du|la|le|sur|en|d'|l')$/i.test(w)) &&
  !SCHOOL_WORDS.test(s) &&
  !DEGREE_WORDS.test(s);

/** Retire d'une ligne les segments (séparés par `sep`) qui passent `test`, rangés dans `out`. */
function pullSegments(line: string, sep: RegExp, test: (s: string) => boolean, out: string[]): string {
  const bits = line.split(sep);
  const keep: string[] = [];
  for (let k = 0; k < bits.length; k += 2) {
    const seg = bits[k].trim();
    if (seg && test(seg)) {
      out.push(seg);
      continue;
    }
    if (keep.length) keep.push(bits[k - 1]);
    keep.push(bits[k]);
  }
  return keep.join("");
}

const PREPOSITIONS = new Set(["in", "of", "and", "en", "de", "du", "des", "et", "&", "d'", "for", "pour"]);

function readEducationHead(head: string[]): { degree: string; institution: string } {
  // Lieu (« Lakeshore State University · Chicago, IL ») et détails (« GPA: 3.7 »,
  // « Mention Bien ») sortis de l'en-tête avant de chercher diplôme et établissement :
  // l'établissement ne garde que son nom, le lieu le suit, les détails vont au diplôme.
  const places: string[] = [];
  const details: string[] = [];
  const parts = head
    .map((h) => stripFieldLabels(h).replace(/\s*\t+\s*/g, " · "))
    .map((h) => pullSegments(h, /(\s+[·|—–]\s+)/, isPlaceSegment, places))
    .map((h) => pullSegments(h, /(\s*,\s+|\s+[·|—–]\s+|\s+-\s+)/, (s) => EDUCATION_DETAIL.test(s), details))
    .map((h) => h.replace(BAD_EDGE, "").trim())
    .filter(Boolean);
  // Intitulé coupé par une colonne étroite (« … in Computer » ⏎ « Science, Minor … »).
  for (let k = 0; k + 1 < parts.length; k++) {
    const words = parts[k].split(/\s+/);
    const tail = words[words.length - 2]?.toLowerCase();
    if (
      words.length >= 3 && tail && PREPOSITIONS.has(tail) && !/[.,;:)]$/.test(parts[k]) &&
      /^\p{Lu}\p{Ll}+(?:,|$)/u.test(parts[k + 1]) && !SCHOOL_WORDS.test(parts[k]) && !SCHOOL_WORDS.test(parts[k + 1])
    ) {
      parts.splice(k, 2, `${parts[k]} ${parts[k + 1]}`);
      k--;
    }
  }
  const { degree, institution } = splitEducationHead(parts);
  return {
    degree: [degree, ...details].filter(Boolean).join(", "),
    institution: [institution, ...places.filter((p) => !institution.includes(p))].filter(Boolean).join(", "),
  };
}

function splitEducationHead(parts: string[]): { degree: string; institution: string } {
  if (!parts.length) return { degree: "", institution: "" };
  let degree = "";
  let institution = "";
  // « Diplôme – Spécialité » puis « Établissement » sur la ligne suivante.
  if (parts.length > 1 && !SCHOOL_WORDS.test(parts[0]) && parts.slice(1).some((p) => SCHOOL_WORDS.test(p))) {
    return { degree: parts[0], institution: parts.slice(1).join(", ") };
  }
  // « Diplôme – Spécialité – Établissement » : l'établissement est le segment
  // qui nomme une école (sinon le dernier) ; tout ce qui précède est le diplôme.
  const segments = parts[0].split(/\s+[—–|]\s+/);
  if (segments.length >= 3) {
    let at = segments.findIndex((s) => SCHOOL_WORDS.test(s));
    if (at <= 0) at = segments.length - 1;
    return {
      degree: segments.slice(0, at).join(" – "),
      institution: [segments.slice(at).join(", "), ...parts.slice(1)].join(", "),
    };
  }
  const pair = splitPair(parts[0]);
  if (pair) {
    [degree, institution] = pair;
    if (parts.length > 1) institution = [institution, ...parts.slice(1)].join(", ");
  } else if (parts.length > 1) {
    degree = parts[0];
    institution = parts.slice(1).join(", ");
  } else {
    degree = parts[0];
    // « Master Informatique, Université Exemple » : coupe à la virgule qui précède l'école.
    const m = degree.match(/,\s+(?=[^,]*(?:universit|university|[ée]cole|school|institut|college|coll[eè]ge|lyc[ée]e|iut|academ|facult))/i);
    if (m && m.index !== undefined) {
      institution = degree.slice(m.index).replace(/^,\s+/, "");
      degree = degree.slice(0, m.index);
    }
  }
  if (institution && SCHOOL_WORDS.test(degree) && !SCHOOL_WORDS.test(institution) && (DEGREE_WORDS.test(institution) || !DEGREE_WORDS.test(degree))) {
    [degree, institution] = [institution, degree];
  }
  return { degree, institution };
}

/** Puces d'une expérience : une ligne de description sans puce = une puce. */
function experienceBullets(body: string[]): string[] {
  // « Missions : », « Réalisations : » seuls sur leur ligne : intertitres, pas des puces.
  return body.map((b) => b.trim()).filter((b) => b && !/^[\p{L} ’'&/-]{2,30}\s*[:：]$/u.test(b));
}

const EXPERIENCE_TITLE_LABEL = /^(?:type de contrat|nature de l['’]expérience|poste|fonction|job title|position|role|contract type)\s*[:：]\s*/i;
const EMPLOYER_LABEL = /^(?:nom de l['’]entreprise|entreprise|employeur|company(?: name)?|employer(?: name)?)\s*[:：]\s*/i;
const EMPLOYER_NAME = /^\p{Lu}[\p{L}\p{N}'’&.-]*(?:\s+(?:(?:de|du|des|la|le|et|of|the|and)\s+)*\p{Lu}[\p{L}\p{N}'’&.-]*)+$/u;

function readExperience(entry: Entry, fromTemplate: boolean) {
  const head = readExperienceHead(entry.head);
  const bullets = experienceBullets(entry.body);
  const experience = { ...head, date: entry.date, bullets };
  // Certains formulaires placent la période avant les champs Poste et
  // Employeur, tous deux affichés comme des puces au même niveau que les missions.
  if (!fromTemplate || entry.head.length || !entry.dateFirst || !entry.date || !bullets.length) return experience;
  const [first, second = ""] = bullets;
  const title = first.replace(EXPERIENCE_TITLE_LABEL, "");
  if (!title || (title === first && !CONTRACT_TYPE.test(first))) return experience;

  const org = second.replace(EMPLOYER_LABEL, "");
  const looksLikeEmployer = org !== second || (org.length <= 80 && EMPLOYER_NAME.test(org));
  return { title, org: looksLikeEmployer ? org : "", date: entry.date, bullets: bullets.slice(looksLikeEmployer ? 2 : 1) };
}

const STACK_RE = /^(stack(?: technique)?|technologies(?: utilisées)?|technos?|tech(?:nologies)?(?: stack)?|outils|tools|environnement(?: technique)?|built with|langages?)\s*[:：]\s*/i;

function readProjects(lines: string[]) {
  return splitEntries(lines, { descriptions: true, stackLine: STACK_RE }).map((e) => {
    let title = e.head.join(" ").replace(BAD_EDGE, "").trim();
    const desc: string[] = [];
    let stack = "";
    for (const b of e.body) {
      if (STACK_RE.test(b)) stack = [stack, b.replace(STACK_RE, "").trim()].filter(Boolean).join(", ");
      else desc.push(b);
    }
    // « Titre — description » sur une ligne.
    if (!desc.length) {
      const pair = splitPair(title) ?? (title.match(/^([^:]{3,60}):\s+(.{20,})$/)?.slice(1, 3) as [string, string] | undefined) ?? null;
      if (pair && pair[1].length > 20) {
        title = pair[0];
        desc.push(pair[1]);
      }
    }
    if (e.date) title = title ? `${title} (${e.date})` : e.date;
    return { title, description: desc.join("\n\n"), stack };
  });
}

/** Sépare une liste (virgules hors parenthèses, ·, |, ;, •). */
const splitList = (s: string) => s.split(/\s*(?:[|·•;▪]|\s[/–]\s|,(?![^()]*\)))\s*/).map((x) => x.trim()).filter(Boolean);

function readSkills(lines: string[], lang: CVLang) {
  const groups: { category: string; items: string; fromHeading: boolean }[] = [];
  let pending: string | null = null;
  let last: { category: string; items: string; fromHeading: boolean } | null = null;
  let lastLine = "";
  const texts = lines.map((l) => l.trim());
  const normalizeItems = (s: string) => s.replace(/\s*(?:[|·•;▪])\s*/g, ", ").replace(/,\s*,/g, ",").replace(/^,\s*|,\s*$/g, "").trim();
  const hasSeparators = (s: string) => /[,|·•;]/.test(s);

  for (let i = 0; i < texts.length; i++) {
    const raw = texts[i];
    if (!raw) {
      lastLine = "";
      continue;
    }
    const bullet = isBullet(raw);
    const line = bullet ? stripBullet(raw) : raw;
    const next = texts.slice(i + 1).find(Boolean);
    const nextLine = next ? (isBullet(next) ? stripBullet(next) : next) : "";
    const inline = line.match(/^([^:：]{1,50}?)\s*[:：]\s*(.+)$/);
    if (inline && !/^https?$/i.test(inline[1])) {
      last = { category: inline[1].trim(), items: normalizeItems(inline[2]), fromHeading: false };
      groups.push(last);
      pending = null;
      lastLine = line;
      continue;
    }
    const categoryOnly = line.match(/^(.{1,50}?)\s*[:：]$/);
    if (categoryOnly) {
      pending = categoryOnly[1].trim();
      last = null;
      lastLine = "";
      continue;
    }
    const wrapped = !!last && !!lastLine && (/[,&/+(\-–]$/.test(lastLine) || startsLower(line));
    // Ligne courte sans séparateur suivie d'une liste : titre de groupe.
    if (!wrapped && !hasSeparators(line) && line.length <= 40 && line.split(/\s+/).length <= 5 && nextLine && hasSeparators(nextLine) && (!/^[\p{Ll}]/u.test(nextLine) || /^\p{Lu}/u.test(line))) {
      pending = line;
      last = null;
      lastLine = "";
      continue;
    }
    if (pending !== null) {
      last = { category: pending, items: normalizeItems(line), fromHeading: true };
      groups.push(last);
      pending = null;
    } else if (last && (wrapped || (last.fromHeading && lastLine && !bullet))) {
      // Suite d'une liste coupée par la largeur de la page.
      // (la virgule de fin de ligne a été retirée par normalizeItems : on la remet).
      last.items = normalizeItems(/[,;|·•]$/.test(lastLine) ? `${last.items}, ${line}` : joinWrapped(last.items, line));
    } else if (last && !last.category && !last.fromHeading) {
      last.items = normalizeItems(`${last.items}, ${line}`);
    } else {
      last = { category: "", items: normalizeItems(line), fromHeading: false };
      groups.push(last);
    }
    lastLine = line;
  }
  if (pending !== null) groups.push({ category: "", items: pending, fromHeading: false });
  const fallback = cvDocText(lang).default_skill_group;
  return groups.filter((g) => g.items).map((g) => ({ category: g.category || fallback, items: g.items }));
}

const LANGUAGE_WORD = /\b(fran[cç]ais|anglais|arabe|espagnol|allemand|italien|portugais|n[ée]erlandais|russe|chinois|mandarin|cantonais|japonais|cor[ée]en|turc|polonais|roumain|grec|h[ée]breu|hindi|ourdou|persan|farsi|berb[eè]re|amazigh|kabyle|wolof|swahili|su[ée]dois|norv[ée]gien|danois|finnois|tch[eè]que|hongrois|ukrainien|vietnamien|tha[iï]|indon[ée]sien|malais|bengali|tamoul|catalan|basque|breton|cr[ée]ole|lingala|bambara|peul|haoussa|yoruba|french|english|arabic|spanish|german|italian|portuguese|dutch|russian|chinese|japanese|korean|turkish|polish|romanian|greek|hebrew|urdu|persian|swedish|norwegian|danish|finnish|czech|hungarian|ukrainian|vietnamese|indonesian|malay|tamil|berber|tunisien|darija)\b/i;

function readLanguages(lines: string[]): string[] {
  const out: string[] = [];
  let carry = "";
  for (const raw of lines) {
    const line = stripBullet(raw.trim());
    if (!line) continue;
    const text = carry ? `${carry} ${line}` : line;
    // Parenthèse ouverte : la ligne continue sur la suivante.
    if ((text.match(/\(/g)?.length ?? 0) > (text.match(/\)/g)?.length ?? 0)) {
      carry = text;
      continue;
    }
    carry = "";
    const names = text.match(new RegExp(LANGUAGE_WORD.source, "gi")) ?? [];
    const parts = names.length >= 2 || /[|·•;]/.test(text) ? splitList(text) : [text];
    for (const p of parts) {
      if (!LANGUAGE_WORD.test(p) && out.length && p.length <= 40) out[out.length - 1] = `${out[out.length - 1]} (${p.replace(/^[(]|[)]$/g, "")})`;
      else out.push(p);
    }
  }
  if (carry) out.push(carry);
  return out;
}

/** Liste courte (certifications, centres d'intérêt) : puces ou lignes → éléments, sinon un paragraphe. */
function readShortList(lines: string[], sep: string): string {
  const texts = lines.map((l) => l.trim()).filter(Boolean);
  if (!texts.length) return "";
  const items: string[] = [];
  const anyBullet = texts.some(isBullet);
  const inlineList = texts.some((t) => /[,·|;•]/.test(stripBullet(t)));
  for (const t of texts) {
    const line = stripBullet(t);
    const prev = items[items.length - 1];
    if (prev !== undefined && (anyBullet ? !isBullet(t) : inlineList || continues(prev, line))) items[items.length - 1] = joinWrapped(prev, line);
    else items.push(line);
  }
  return items.join(sep);
}

/** Contenu libre : une ligne par élément, lignes coupées rejointes. */
function readBlock(lines: string[]): string {
  const out: string[] = [];
  for (const raw of lines) {
    const line = raw.trim();
    if (!line) {
      if (out.length && out[out.length - 1] !== "") out.push("");
      continue;
    }
    const prev = out[out.length - 1];
    if (prev && continues(prev, line)) out[out.length - 1] = joinWrapped(prev, line);
    else out.push(line);
  }
  while (out[out.length - 1] === "") out.pop();
  return out.join("\n");
}

// ─── En-tête : nom, titre, ligne de technologies ────────────────────────────

const NAME_RE = /^[\p{Lu}][\p{L}'’.\-]*(?:\s+[\p{L}][\p{L}'’.\-]*){1,4}$/u;

function looksLikeName(line: string): boolean {
  const t = line.trim();
  if (t.length < 4 || t.length > 50 || /\d|@|[,:;|·•]/.test(t)) return false;
  if (headingKind(t) || JOB_WORDS.test(t)) return false;
  if (!NAME_RE.test(t)) return false;
  // Chaque mot commence par une majuscule (ou particule : de, van, el…).
  return t.split(/\s+/).every((w) => /^\p{Lu}/u.test(w) || /^(de|du|des|la|le|van|von|der|den|da|di|del|el|al|ben|bin|ibn|y|e)$/i.test(w));
}

function looksLikeTechLine(line: string): boolean {
  const tokens = line.split(/\s*[·|•▪,/]\s*/).map((t) => t.trim()).filter(Boolean);
  return tokens.length >= 3 && tokens.every((t) => t.length <= 30 && t.split(/\s+/).length <= 4) && !endsSentence(line);
}

// ─── Point d'entrée ─────────────────────────────────────────────────────────

const LINKS_LINE = /^liens\s*\/\s*links\s*:\s*(.+)$/i;
const PAGE_NUMBER = /^(?:page\s*)?\d{1,2}\s*(?:\/|sur|of)\s*\d{1,2}$|^[-–]\s*\d{1,2}\s*[-–]$/i;

/** Numéro de page (« Page 2 / 3 », « 2 of 3 », « – 2 – ») : sans contenu du CV. */
export const isPageNumber = (line: string) => PAGE_NUMBER.test(line.trim());

/**
 * Retire les éléments de page : numéros (« Page 2 / 3 ») et en-têtes ou pieds
 * répétés qui reprennent le nom du titulaire (« Jane Doe — CV »), placés près
 * d'un numéro de page ou présents plusieurs fois. La première ligne (le nom)
 * est gardée. La ligne vide du saut de page autour d'eux est retirée aussi :
 * une puce en haut de la page 2 reste rattachée au poste de la page 1.
 */
export function dropPageFurniture(lines: string[]): string[] {
  const first = lines.findIndex((l) => l.trim());
  if (first < 0) return lines;
  const name = lines[first].trim();
  const count = new Map<string, number>();
  for (const l of lines) {
    const k = l.trim();
    if (k) count.set(k, (count.get(k) ?? 0) + 1);
  }
  const isPage = (l: string | undefined) => !!l && PAGE_NUMBER.test(l.trim());
  const nearPage = (i: number) => [i - 2, i - 1, i + 1, i + 2].some((j) => isPage(lines[j]));
  const owner = (t: string) => name.length >= 3 && (t === name || new RegExp(`^${name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\s*[—–\\-|·,:]`, "u").test(t));
  const furniture = (i: number) => {
    const t = lines[i].trim();
    if (!t || i === first) return false;
    if (isPage(t)) return true;
    if (t.length > 80 || !owner(t)) return false;
    return nearPage(i) || (count.get(t) ?? 0) >= 2;
  };
  const out: string[] = [];
  let skipBlank = false;
  for (let i = 0; i < lines.length; i++) {
    if (furniture(i)) {
      while (out.length && !out[out.length - 1].trim()) out.pop();
      skipBlank = true;
      continue;
    }
    if (skipBlank && !lines[i].trim()) continue;
    skipBlank = false;
    out.push(lines[i]);
  }
  return out;
}

/** Titres de rubrique propres à chaque langue (avec accents : « Expérience » ≠ « Experience »). */
const FR_TITLE = /^(exp[ée]riences? professionnelles?|exp[ée]riences?|formations?|comp[ée]tences|langues|projets|profil|centres? d|b[ée]n[ée]volat|loisirs|parcours|dipl[ôo]mes|[ée]tudes|stages?|r[ée]alisations|informations)/;
const EN_TITLE = /^(work experience|professional experience|experience|education|skills|technical skills|languages|projects|summary|profile|volunteer|interests|hobbies|employment|awards|achievements|references)\b/;
const FR_DATE = /\b(janv|f[ée]vr|avr|mai|juil|ao[uû]t|d[ée]c|aujourd|ce jour|en cours|depuis)/;
const EN_DATE = /\b(jan|feb|apr|may|jun|jul|aug|dec|january|february|april|june|july|august|december|present|current|since)\b/;

/**
 * Langue d'un CV importé : les titres de rubrique et les mois des périodes
 * s'ajoutent aux mots-outils, car un CV court en contient peu (un CV anglais
 * sans phrase était étiqueté français). Égalité : français.
 */
function importLanguage(cv: ImportedCV, titles: string[]): CVLang {
  const parts = [
    cv.personalInfo.role,
    cv.personalInfo.summary,
    ...cv.experiences.flatMap((e) => [e.title, ...e.bullets]),
    ...cv.education.map((e) => e.degree),
    ...cv.projects.map((p) => p.description),
  ];
  let { fr, en } = languageScores(parts.filter(Boolean).join(" "));
  for (const t of titles) {
    const k = t.toLowerCase().trim();
    if (FR_TITLE.test(k)) fr += 3;
    else if (EN_TITLE.test(k)) en += 3;
  }
  for (const d of [...cv.experiences, ...cv.education].map((e) => (e.date ?? "").toLowerCase())) {
    if (FR_DATE.test(d)) fr += 1;
    else if (EN_DATE.test(d)) en += 1;
  }
  return en > fr ? "en" : "fr";
}

export interface LocalParseResult {
  cv: ImportedCV;
  warnings: ImportWarning[];
  /** Document écarté (CV vide) : hors sujet, ou formulaire de CV jamais rempli. */
  rejected?: "not_a_cv" | "blank_template";
}

/** Structure le texte d'un CV en `ImportedCV`, sans IA. */
export function parseCvTextLocally(source: string): LocalParseResult {
  // CV formulaire (Europass…) : réécrit en CV ordinaire avant l'analyse.
  const normalized = source.replace(/\r\n?/g, "\n");
  const text = (readFormCv(normalized) ?? normalized).replace(/[   ]/g, " ");
  const links: string[] = [];
  const lines: string[] = [];
  // Modèle de CV laissé tel quel (« Nom de l'entreprise », « Exemple : … ») :
  // ces lignes ne sont pas des données. Les titres de rubrique restent.
  const pageLines = dropPageFurniture(text.split("\n"));
  const isHeading = (l: string) => !!headingKind(l.trim()) || CUSTOM_HEADINGS.test(headingKey(l.trim()));
  const template = templateLineFlags(pageLines, isHeading);
  const templateCount = template.filter(Boolean).length;
  const fromTemplate = templateCount >= 3;
  for (const [index, raw] of pageLines.entries()) {
    if (template[index]) continue;
    // « ü CAP », « § Excel » : coches et puces Wingdings d'un PDF exporté de Word, retirées.
    const line = raw.replace(/\s+$/, "").replace(/^\s+/, "").replace(/^\*\*(.+)\*\*$/, "$1").replace(/^[üØ§]\s+(?=[\p{Lu}\d])/u, "");
    const l = line.match(LINKS_LINE);
    if (l) {
      links.push(...l[1].split(/\s+·\s+/).map((u) => u.trim()).filter(Boolean));
      continue;
    }
    if (PAGE_NUMBER.test(line)) continue;
    lines.push(line);
  }
  const lang: CVLang = detectJobLanguage(text);
  const { header, sections } = splitSections(lines);

  const linkedinUrl = links.find((u) => LINKEDIN_RE.test(u));
  const linkedinHandles = new Set<string>();
  if (linkedinUrl) {
    const path = stripProtocol(linkedinUrl).split("/").filter(Boolean);
    const handle = path[path.length - 1]?.toLowerCase();
    if (handle) linkedinHandles.add(handle);
    linkedinHandles.add(stripProtocol(linkedinUrl).toLowerCase());
  }

  const contacts: Contacts = { email: "", phone: "", location: "", linkedin: "", portfolio: "", birthDate: "", other: [] };
  const pi = { name: "", role: "", techLine: "", summary: "" };
  const headerRest: string[] = [];

  // En-tête : nom, titre, coordonnées, ligne de technologies, accroche.
  for (const raw of header) {
    const line = raw.trim();
    if (!line) {
      headerRest.push("");
      continue;
    }
    if (hasContactData(line)) {
      for (const tok of contactTokens(line)) if (!classifyContact(tok, contacts, linkedinHandles, true)) headerRest.push(tok);
      continue;
    }
    if (!pi.name && looksLikeName(line.replace(/\s+/g, " ")) ) {
      // Nom gardé tel qu'il est écrit (« JANE DOE » reste en capitales).
      pi.name = line;
      continue;
    }
    // « Work Authorization: Green Card », « Mobilité : France » : information, pas l'intitulé du poste.
    const labeled = line.match(/^([\p{L}][\p{L} '’-]{1,30}?)\s*[:：]\s+\S/u);
    if (labeled && !JOB_WORDS.test(labeled[1])) {
      contacts.other.push(line);
      continue;
    }
    if (pi.name && !pi.role && line.length <= 100 && !looksLikeTechLine(line) && !endsSentence(line)) {
      pi.role = line;
      continue;
    }
    if (!pi.techLine && looksLikeTechLine(line)) {
      pi.techLine = line;
      continue;
    }
    if (!pi.name && !pi.role && line.length <= 60 && !endsSentence(line)) {
      // Pas de nom reconnu : la première ligne courte reste le nom.
      pi.name = line;
      continue;
    }
    // Coordonnée seule sans repère (« Villexemple, France ») juste sous le titre.
    if (!contacts.location && line.length <= 50 && classifyContact(line, contacts, linkedinHandles, looksLikeLocation(line) && /,/.test(line))) continue;
    headerRest.push(line);
  }

  // Colonne latérale lue avant la colonne principale : le nom et le titre de
  // la colonne principale terminent alors la dernière section de la colonne
  // latérale (« LOISIRS / Escalade / ⏎ / Jane Doe / Développeuse »).
  if (!pi.name) {
    for (const s of sections) {
      const k = s.lines.findIndex((l, i) => looksLikeName(l.trim()) && (i === 0 || !s.lines[i - 1].trim()));
      if (k < 0) continue;
      const rest = s.lines.slice(k + 1).map((l) => l.trim()).filter(Boolean);
      if (rest.length > 2 || rest.some((l) => l.length > 80 || endsSentence(l) || hasContactData(l))) continue;
      pi.name = s.lines[k].trim();
      for (const l of rest) {
        if (!pi.role && !looksLikeTechLine(l)) pi.role = l;
        else if (!pi.techLine) pi.techLine = l;
      }
      s.lines = s.lines.slice(0, k);
      break;
    }
  }

  const raw: ImportedCVRaw = {
    personalInfo: { ...pi, email: "", phone: "", location: "", linkedin: "", portfolio: "", birthDate: "", certifications: "", interests: "" },
    skills: [],
    spokenLanguages: [],
    education: [],
    experiences: [],
    projects: [],
    customSections: [],
  };

  const summaryParts: string[] = [];
  const intro = paragraph(headerRest);
  if (intro) summaryParts.push(intro);

  const certs: string[] = [];
  const interests: string[] = [];

  for (const s of sections) {
    const body = s.lines;
    switch (s.kind) {
      case "summary": {
        // Coordonnée seule sur sa ligne (« jane.doe@example.com » sous « Profil ») :
        // une coordonnée, pas une phrase de l'accroche.
        const prose = body.filter((l) => {
          const t = l.trim();
          if (!t || t.length > 80 || !hasContactData(t)) return true;
          const rest = contactTokens(t).filter((tok) => !classifyContact(tok, contacts, linkedinHandles, true));
          return rest.length > 0;
        });
        const p = paragraph(prose);
        if (p) summaryParts.push(p);
        break;
      }
      case "contact": {
        for (const raw of body) {
          const line = stripBullet(raw.trim());
          if (!line) continue;
          for (const tok of contactTokens(line)) if (!classifyContact(tok, contacts, linkedinHandles, true)) contacts.other.push(tok);
        }
        break;
      }
      case "experience":
        for (const e of splitEntries(body, { descriptions: false })) {
          raw.experiences.push(readExperience(e, fromTemplate));
        }
        break;
      case "education":
        for (const e of splitEntries(body, { descriptions: false })) {
          const extra = e.body.map((b) => b.trim()).filter(Boolean);
          // Liste à puces sans en-tête (« - Degree: Bachelor … | University (2019) ») :
          // chaque puce datée ou « diplôme | école » est une formation.
          if (!e.head.length && !e.date) {
            for (const b of extra) {
              const d = splitDate(b);
              const head = readEducationHead([d?.rest ?? b]);
              if (d || splitPair(stripFieldLabels(b))) raw.education.push({ ...head, date: d?.date ?? "" });
            }
            continue;
          }
          const { degree, institution } = readEducationHead(e.head);
          // Lieu seul (« Chicago, IL ») : complète l'établissement. Les autres lignes
          // (moyenne, cours suivis) ne sont pas un diplôme : elles restent hors du
          // champ et sont signalées comme non classées à la vérification.
          // Une ligne de note ou de distinction (« GPA: 3.7/4.0, Dean's List ») n'est pas un lieu.
          const place = extra.filter((x) => x.length <= 40 && looksLikeLocation(x) && !endsSentence(x) && !EDUCATION_DETAIL.test(x) && !/[:：]|\d\/\d/.test(x));
          const where = institution && place.length && !institution.includes(place[0]) ? `${institution}, ${place[0]}` : institution;
          // Certification sans établissement (« Certified Frontend Developer (2022) »,
          // fréquent sous « Education & Certifications ») : rangée avec les certifications.
          if (!where && !extra.length && CERT_WORDS.test(degree)) {
            certs.push(e.date ? `${degree} (${e.date})` : degree);
            continue;
          }
          // « Diplôme / Année / Établissement » : la date coupe l'entrée en deux ;
          // une école seule, sans date, complète la formation précédente.
          const prev = raw.education[raw.education.length - 1];
          if (prev && !prev.institution && prev.date && !e.date && !where && !extra.length && SCHOOL_WORDS.test(degree) && !DEGREE_WORDS.test(degree)) {
            prev.institution = degree;
            continue;
          }
          raw.education.push({ degree: degree || extra.find((x) => !place.includes(x) && !EDUCATION_DETAIL.test(x)) || "", institution: where, date: e.date });
        }
        break;
      case "projects":
        raw.projects.push(...readProjects(body));
        break;
      case "skills":
        raw.skills.push(...readSkills(body, lang));
        break;
      case "languages":
        raw.spokenLanguages.push(...readLanguages(body));
        break;
      case "certifications": {
        const c = readShortList(body, ", ");
        if (c) certs.push(c);
        break;
      }
      case "interests": {
        const c = readShortList(body, " · ");
        if (c) interests.push(c);
        break;
      }
      case "custom": {
        const content = readBlock(body);
        if (content) raw.customSections.push({ title: sentenceCase(s.title), content });
        break;
      }
    }
  }

  // Nom absent de l'en-tête (colonne latérale en premier) : premier nom plausible.
  if (!raw.personalInfo.name) {
    for (const s of sections) {
      const idx = s.lines.findIndex((l) => looksLikeName(l.trim()));
      if (idx >= 0 && (s.kind === "contact" || s.kind === "summary" || idx === 0)) {
        raw.personalInfo.name = s.lines[idx].trim();
        break;
      }
    }
  }

  if (contacts.other.length) {
    raw.customSections.push({ title: lang === "fr" ? "Informations" : "Information", content: contacts.other.join("\n") });
  }

  raw.personalInfo.summary = summaryParts.join("\n\n");
  raw.personalInfo.email = contacts.email;
  raw.personalInfo.phone = contacts.phone;
  raw.personalInfo.location = contacts.location;
  raw.personalInfo.birthDate = contacts.birthDate;
  // Liens cliquables : l'URL complète l'emporte sur le libellé (« janedoe-example »).
  raw.personalInfo.linkedin = linkedinUrl && (!contacts.linkedin || !LINKEDIN_RE.test(contacts.linkedin)) ? stripProtocol(linkedinUrl) : contacts.linkedin;
  const portfolioLink = links.find((u) => !LINKEDIN_RE.test(u) && /^https?:/i.test(u));
  raw.personalInfo.portfolio = contacts.portfolio || (portfolioLink ? stripProtocol(portfolioLink) : "");
  raw.personalInfo.certifications = certs.join(", ");
  raw.personalInfo.interests = interests.join(" · ");

  let cv = normalizeImportedCV(importedCvSchema.parse(raw));
  // Rattrapages relus dans le texte SANS les lignes de modèle écartées.
  const kept = templateCount ? pageLines.filter((_, i) => !template[i]).join("\n") : text;
  cv = recoverContacts(cv, kept).cv;
  cv = completeFromSource(cv, kept).cv;
  cv.language = isEmptyImport(cv) ? lang : importLanguage(cv, sections.map((s) => s.title));

  // Document hors sujet (facture, courrier…) : aucun titre de rubrique de CV,
  // aucune coordonnée et aucune entrée. Ce n'est pas un CV : résultat vide,
  // signalé « pas un CV ». Un CV junior sans expérience garde ses rubriques
  // (formation, compétences) ou ses coordonnées et reste accepté.
  const cvSections = sections.some((s) => !s.inline && (s.kind !== "custom" ||
    /^(benevolat|volontariat|engagement associatif|vie associative|volunteering|volunteer experience|volunteer work)$/.test(headingKey(s.title))));
  const reachable = !!(cv.personalInfo.email || cv.personalInfo.phone || cv.personalInfo.linkedin);
  const entries = cv.experiences.length + cv.education.length + cv.skills.length + cv.projects.length;
  if (!cvSections && !reachable && !entries) {
    return { cv: { ...normalizeImportedCV(importedCvSchema.parse({})), language: lang }, warnings: [], rejected: "not_a_cv" };
  }
  // Formulaire de CV vierge : une fois ses champs à remplir et ses consignes
  // écartés, il ne reste ni nom, ni coordonnée, ni entrée. Une accroche ou une
  // rubrique libre seules ne suffisent pas à faire un CV.
  const usable =
    !!cv.personalInfo.name || reachable || entries > 0 || cv.spokenLanguages.length > 0 || !!cv.personalInfo.certifications;
  if (fromTemplate && !usable) {
    return { cv: { ...normalizeImportedCV(importedCvSchema.parse({})), language: lang }, warnings: [], rejected: "blank_template" };
  }

  const warnings = importWarnings(cv);
  if (hasPartialCoverage(measureCoverage(text, cv))) warnings.push("partial");
  return { cv, warnings };
}
