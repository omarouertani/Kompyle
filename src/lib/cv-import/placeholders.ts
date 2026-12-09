/**
 * Texte de MODÈLE de CV, laissé tel quel par la personne : champs génériques à
 * remplir (« Nom de l'entreprise », « Date - Année », « Your Name », « [Job
 * Title] ») et consignes (« Exemple : », « Vous pouvez indiquer… », « Describe
 * your role »). Ces lignes ne sont pas des données : l'analyse locale les écarte
 * avant de structurer le CV, et un document qui n'a plus rien d'autre est un
 * formulaire vierge.
 *
 * Règles générales, en français et en anglais : un vocabulaire de libellés de
 * champs et des tournures de consigne. Rien ne dépend d'un modèle, d'un fichier
 * ou d'un nom.
 */

const fold = (s: string) =>
  s
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[’`´]/g, "'");

/** Noms de champs d'un modèle de CV (formes sans accents, en minuscules). */
const FIELD_WORDS = new Set(
  (
    // Français
    "nom noms prenom prenoms date dates annee annees mois jour debut fin periode entreprise entreprises societe employeur " +
    "etablissement etablissements ecole universite organisme formation formations diplome diplomes intitule poste postes fonction metier " +
    "ville pays region adresse postale mail email e-mail courriel telephone tel numero mission missions realisees realisee realisations " +
    "tache taches competence competences experience experiences nature specialite niveau lieu description titre frequente " +
    "langue langues loisir loisirs interet interets outil outils logiciel logiciels candidat cursus " +
    // Anglais
    "name first last full surname company employer organization organisation job title position role start end month year years " +
    "city state country zip address street phone number university school college institution degree major minor field study " +
    "skill skills responsibility responsibilities achievement achievements accomplishment accomplishments location course courses " +
    "certification certificate language languages hobby hobbies interest interests project projects details website yourname " +
    "employment graduation dd mm yy yyyy"
  ).split(" "),
);

/** Mots-outils permis autour des noms de champs. */
const FILLER_WORDS = new Set(
  (
    "de la le les du des l d ou et a au aux en mes ma mon vos votre sa son ses ce cette un une ici " +
    "your the of in and or to at an my here his her their this from"
  ).split(" "),
);

/** Consigne en tête de ligne : impératif, « vous pouvez », « exemple : »… */
const INSTRUCTION_START =
  /^(?:vous pouvez|tu peux|indique[zr]?|precise[zr]?|decri(?:ve)?[zr]?|mentionne[zr]?|insere[zr]?|ajoute[zr]?|remplace[zr]?|saisi(?:sse)?[zr]?|renseigne[zr]?|liste[zr]?|presente[zr]?|explique[zr]?|cite[zr]?|complete[zr]?|il est (?:toujours )?(?:interessant|important|conseille|recommande)|you can|you may|describe|list your|insert|add your|replace (?:this|with)|enter your|type your|write (?:your|a|about)|include your|use this|click (?:here|to)|tell (?:us|the reader))\b/;
/** Introduction d'une liste d'exemples (« Exemple : », « e.g. ») ; « Example University » n'en est pas une. */
const EXAMPLE_INTRO = /^(?:(?:exemples?|examples?|ex|par exemple)\s*[:：]|e\.g\.|ex\.)\s*/;
/** Exemple ou consigne entre parenthèses (« (exemple : stage…) »). */
const INLINE_EXAMPLE = /\((?:exemples?|examples?|e\.g\.|ex\s*[.:]|par ex)/;
/** Ligne de remplissage pure (« ETC… », « … », « xxx », « Lorem ipsum… »). */
const FILLER_LINE = /^(?:etc\.?(?:\s*(?:…|\.\.\.))?|…|\.{3,}|x{2,}|lorem ipsum.*|n\/a)$/;
/** Questions de modèle (« Qui je suis ? », « Who am I? »). */
const PROMPT_QUESTION = /^(?:qui (?:je suis|suis-je)|who am i|what (?:i'?m|am i) looking for|ce que je (?:vise|recherche|cherche))\b/;

const LEAD_SYMBOLS = /^[\s•·▪◦●■□○➢➤►▸‣⁃✓✔→*§¶üØŸðÞ\-–—]+/u;

/** « P R E N O M N O M » → [« prenom », « nom »] si le texte collé se découpe en noms de champs. */
function segmentSpaced(joined: string): string[] | null {
  const best: (string[] | null)[] = [[]];
  for (let i = 1; i <= joined.length; i++) {
    best[i] = null;
    for (let j = Math.max(0, i - 16); j < i; j++) {
      const w = joined.slice(j, i);
      const prev = best[j];
      if (prev && (FIELD_WORDS.has(w) || FILLER_WORDS.has(w))) {
        best[i] = [...prev, w];
        break;
      }
    }
  }
  return best[joined.length] ?? null;
}

/** Un segment n'est fait que de noms de champs (et de mots-outils). */
function isFieldLabel(segment: string): boolean {
  let t = fold(segment).replace(LEAD_SYMBOLS, "").replace(/[:：?.…]+$/, "").trim();
  if (!t || /@|https?:|www\.|\d{2,}/.test(t)) return false;
  // Libellé entre crochets ou chevrons : « [Your Name] », « <Job Title> ».
  const bracketed = t.match(/^[[<{](.+)[\]>}]$/);
  if (bracketed) t = bracketed[1].trim();
  let words: string[];
  if (/^(?:\p{L}\s+){2,}\p{L}$/u.test(t)) {
    const parts = segmentSpaced(t.replace(/\s/g, ""));
    if (!parts) return false;
    words = parts;
  } else {
    words = t.split(/[\s'’/\-–—,().°º]+/).filter(Boolean);
  }
  if (!words.length || words.length > 8) return false;
  let fields = 0;
  for (const w of words) {
    if (FIELD_WORDS.has(w)) fields++;
    else if (!FILLER_WORDS.has(w) && !/^\p{L}$/u.test(w) && !/^[1-9]$/.test(w)) return false;
  }
  return fields > 0;
}

/** Ligne de modèle prise seule : champ générique, consigne ou remplissage. */
export function isTemplateLine(line: string): boolean {
  const t = fold(line).replace(LEAD_SYMBOLS, "").trim();
  if (!t) return false;
  if (FILLER_LINE.test(t) || PROMPT_QUESTION.test(t) || INSTRUCTION_START.test(t) || INLINE_EXAMPLE.test(t)) return true;
  if (EXAMPLE_INTRO.test(t) && t.replace(EXAMPLE_INTRO, "").length < 60) return true;
  // Un libellé de champ commence par une capitale ; une ligne en minuscule est
  // la suite d'une phrase coupée (« the first year »), pas un champ.
  if (/^\p{Ll}/u.test(line.replace(/^[^\p{L}]+/u, "").replace(/^\p{L}\s+(?=\p{L})/u, ""))) return false;
  // « § Mes compétences · § Mes compétences », « City, State | Start Date – End Date ».
  const segments = t.split(/\s+[·|•]\s+|\s+[—–-]\s+|,\s+/).filter((s) => s.trim());
  // Un mot seul (« Téléphone », « Langues ») est un libellé ou un titre de vrai CV,
  // suivi de sa valeur : seuls les libellés d'au moins deux mots comptent.
  const bracketed = /^[[<{].+[\]>}]$/.test(t);
  const spaced = /^(?:\p{L}\s+){2,}\p{L}$/u.test(t) ? segmentSpaced(t.replace(/\s/g, "")) : null;
  const wordCount = spaced ? spaced.length : t.split(/[\s'’/\-–—,·|•]+/).filter((w) => /\p{L}{2}/u.test(w)).length;
  if (!bracketed && wordCount < 2) return false;
  return segments.length > 0 && segments.every(isFieldLabel);
}

/**
 * Lignes de modèle d'un texte (une ligne = une entrée du tableau). En plus des
 * lignes reconnues seules, un paragraphe (lignes sans ligne vide) qui contient
 * « Exemple : » est une consigne entière : la phrase qui l'amène et les
 * exemples listés après. Une ligne `keep` (titre de rubrique) est conservée.
 */
export function templateLineFlags(lines: string[], keep: (line: string) => boolean = () => false): boolean[] {
  const flags = lines.map((l) => !keep(l) && isTemplateLine(l));
  let start = 0;
  for (let i = 0; i <= lines.length; i++) {
    if (i < lines.length && lines[i].trim()) continue;
    // Paragraphe [start, i).
    const intro = lines.slice(start, i).findIndex((l) => EXAMPLE_INTRO.test(fold(l).replace(LEAD_SYMBOLS, "").trim()));
    if (intro >= 0) for (let k = start; k < i; k++) if (!keep(lines[k])) flags[k] = true;
    // Consigne sur plusieurs lignes : ses lignes de suite (minuscule en tête) aussi.
    for (let k = start + 1; k < i; k++) {
      if (flags[k - 1] && !flags[k] && !keep(lines[k]) && /^\p{Ll}/u.test(lines[k].trim()) && INSTRUCTION_START.test(fold(lines[k - 1]).replace(LEAD_SYMBOLS, "").trim())) flags[k] = true;
    }
    start = i + 1;
  }
  return flags;
}
