/**
 * CV « formulaire » (modèle Europass et fiches libellé ⇥ valeur) → CV texte
 * ordinaire, avant l'analyse sans IA.
 *
 * Dans un formulaire, chaque valeur suit un libellé normalisé (« Dates »,
 * « Fonction ou poste occupé », « Nom et adresse de l'employeur »…) au lieu
 * d'être placée sous un titre de poste. Lu tel quel, chaque libellé ouvrirait
 * une fausse expérience. On reconnaît ce vocabulaire (français et anglais) et
 * on réécrit le document dans la forme attendue par `local-parser.ts` :
 * en-tête, puis rubriques avec « Poste — Employeur · Période » et des puces.
 *
 * Le texte vient de `pdf-layout.ts` (« Libellé : valeur », première valeur sur
 * la ligne du libellé) ou d'un DOCX (« Libellé ⇥ valeur »). Aucune donnée n'est
 * inventée : seules les valeurs présentes sont reprises ; un libellé inconnu
 * et sa valeur vont dans « Informations complémentaires ».
 */

type Field =
  | "name" | "address" | "phone" | "fax" | "email" | "web" | "nationality" | "birth" | "gender" | "role"
  | "date" | "title" | "activities" | "employer" | "sector"
  | "degree" | "subjects" | "school" | "level"
  | "mother" | "other_langs" | "grid" | "skills" | "driving" | "extra" | "annex";

type Heading = "experience" | "education" | "personal" | "skills_heading";

const fold = (s: string) =>
  s
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[’`]/g, "'")
    .replace(/\s+/g, " ")
    // Libellé coupé en fin de ligne (« d'en- seignement ») : mot recollé.
    .replace(/(\p{Ll})- (\p{Ll})/gu, "$1$2")
    .toLowerCase()
    .trim();

/** Libellés normalisés des CV formulaires (comparés sans accents, en minuscules). */
const LABELS: [RegExp, Field][] = [
  [/^(nom\(s\) ?\/ ?prenom\(s\)|prenom\(s\) ?\/ ?nom\(s\)|nom et prenom|nom, prenom|surname\(s\) ?\/ ?first name\(s\)|first name\(s\) ?\/ ?surname\(s\))$/, "name"],
  [/^(adresse\(s\)|adresse|address\(es\)|address)$/, "address"],
  [/^(telephone\(s\)|telephone|portable|mobile|tel\.?)$/, "phone"],
  [/^(telecopie\(s\)|telecopie|fax\(es\)|fax)$/, "fax"],
  [/^(courrier electronique|courriel|e-?mail\(s\)|e-?mail|adresse e-?mail)$/, "email"],
  [/^(site web|site internet|website|web ?site)$/, "web"],
  [/^(nationalite|nationality)$/, "nationality"],
  [/^(date de naissance|date of birth)$/, "birth"],
  [/^(sexe|gender|sex)$/, "gender"],
  [/^(emploi recherche( ?\/ ?domaine de competence)?|domaine de competence|poste vise|desired employment( ?\/ ?occupational field)?|occupational field)$/, "role"],
  [/^(dates?|periode|period)$/, "date"],
  [/^(fonction ou poste occupe|poste occupe|occupation or position held|position held)$/, "title"],
  [/^(principales activites et responsabilites|main activities and responsibilities)$/, "activities"],
  [/^(nom et adresse de l'employeur|name and address of employer)$/, "employer"],
  [/^(type ou secteur d'activite|type of business or sector)$/, "sector"],
  [/^(intitule du (certificat ou )?diplome delivre|title of qualification awarded)$/, "degree"],
  [/^(principales matieres ?\/ ?competences professionnelles couvertes|principal subjects ?\/ ?occupational skills covered)$/, "subjects"],
  [/^(nom et type de l'etablissement d'enseignement ou de formation|name and type of organisation providing education and training)$/, "school"],
  [/^(niveau dans la classification nationale ou internationale|level in national or international classification)$/, "level"],
  [/^(langue\(s\) maternelle\(s\)|langues? maternelles?|mother tongue\(s\)|mother tongues?)$/, "mother"],
  [/^(autre\(s\) langue\(s\)|autres? langues?|other language\(s\)|other languages?)$/, "other_langs"],
  [/^(auto-?evaluation|self-?assessment|niveau europeen( \(\*\))?|european level( \(\*\))?)$/, "grid"],
  [/^(aptitudes et competences \S.*|.+ skills and competences)$/, "skills"],
  [/^(permis de conduire|driving licen[cs]e)$/, "driving"],
  [/^(informations? complementaires?|additional information)$/, "extra"],
  [/^(annexes?)$/, "annex"],
];

const HEADINGS: [RegExp, Heading][] = [
  [/^(experience professionnelle|experiences professionnelles|work experience)$/, "experience"],
  [/^(education et formation|education and training)$/, "education"],
  [/^(informations? personnelles?|personal information)$/, "personal"],
  [/^(aptitudes et competences personnelles|personal skills and competences)$/, "skills_heading"],
];

/** Éléments de page (pied de page, mentions du modèle) : sans contenu du CV. */
const FURNITURE = [
  /^curriculum vitae( europass)?$/i,
  /^page \d+\s*\/\s*\d+/i,
  /©/,
  /europass\.cedefop|pour plus d'information sur europass|for more information on europass/i,
  /^\(\*\)/,
];

const fieldOf = (label: string): Field | null => {
  const k = fold(label).replace(/[\s:]+$/, "");
  for (const [re, f] of LABELS) if (re.test(k)) return f;
  return null;
};
const headingOf = (line: string): Heading | null => {
  const k = fold(line).replace(/[\s:]+$/, "");
  for (const [re, h] of HEADINGS) if (re.test(k)) return h;
  return null;
};

/** « Libellé : valeur » ou « Libellé ⇥ valeur » ; libellé seul accepté. */
function splitLabel(line: string): { label: string; value: string } | null {
  const m = line.match(/^([^:\t]{2,95}?)\s*(?::|\t)\s*(.*)$/);
  if (m) return { label: m[1].trim(), value: m[2].trim() };
  return null;
}

interface Entry {
  date: string;
  title: string[];
  employer: string[];
  activities: string[];
  sector: string[];
  degree: string[];
  school: string[];
  subjects: string[];
  section: Heading | null;
}

const newEntry = (section: Heading | null): Entry => ({
  date: "", title: [], employer: [], activities: [], sector: [], degree: [], school: [], subjects: [], section,
});

/** Lignes de liste (« - a; » ⏎ « suite » ⏎ « - b ») → éléments. */
function items(lines: string[]): string[] {
  const out: string[] = [];
  for (const raw of lines) {
    const line = raw.trim();
    if (!line) continue;
    const marked = /^[-–•▪*]\s*/.test(line);
    const text = line.replace(/^[-–•▪*]\s*/, "");
    if (!marked && out.length) out[out.length - 1] = `${out[out.length - 1]} ${text}`;
    else out.push(text);
  }
  return out.map((s) => s.replace(/\s*[;,]\s*$/, "").trim()).filter(Boolean);
}

const LEVEL = /\b([ABC][12])\b/g;

/** Lignes d'une même valeur : « Institut X » ⏎ « (Grèce) » → « Institut X (Grèce) ». */
const joinLines = (parts: string[]) =>
  parts.filter(Boolean).reduce((acc, p) => (!acc ? p : /^[(\p{Ll}]/u.test(p) ? `${acc} ${p}` : `${acc}, ${p}`), "");

/**
 * Réécrit un CV formulaire en CV texte ordinaire, ou renvoie null si le texte
 * n'en est pas un (moins de quatre libellés de formulaire distincts, ou aucun
 * libellé de poste, de diplôme ou de période).
 */
export function readFormCv(text: string): string | null {
  const lines = text.replace(/\r\n?/g, "\n").split("\n").map((l) => l.trim());
  const seen = new Set<Field>();
  for (const line of lines) {
    const l = splitLabel(line);
    const f = fieldOf(l ? l.label : line);
    if (f) seen.add(f);
  }
  if (seen.size < 4 || !(seen.has("title") || seen.has("degree") || seen.has("date"))) return null;
  const fr = lines.filter((l) => /\b(fonction|employeur|intitule|competences|maternelle|adresse|telephone)\b/.test(fold(l))).length;
  const en = lines.filter((l) => /\b(occupation|employer|qualification|competences|mother tongue|address|telephone)\b/.test(fold(l))).length;
  const french = fr >= en;

  const person: Partial<Record<Field, string[]>> = {};
  const entries: Entry[] = [];
  const skills: { category: string; lines: string[] }[] = [];
  const languages: { name: string; levels: string[]; native: boolean }[] = [];
  const extra: string[] = [];
  let section: Heading | null = null;
  let field: Field | null = null;
  let entry: Entry | null = null;
  let label = "";

  const target = (f: Field): string[] | null => {
    switch (f) {
      case "name": case "address": case "phone": case "fax": case "email": case "web":
      case "nationality": case "birth": case "gender": case "role": case "driving": case "annex": case "extra":
        return (person[f] ??= []);
      case "title": case "activities": case "employer": case "sector":
      case "degree": case "subjects": case "school":
        if (!entry) entries.push((entry = newEntry(section)));
        return entry[f];
      case "skills":
        return skills[skills.length - 1]?.lines ?? null;
      default:
        return null;
    }
  };

  for (const line of lines) {
    if (!line || FURNITURE.some((re) => re.test(line))) continue;
    const heading = headingOf(line);
    if (heading) {
      section = heading;
      field = null;
      if (heading === "experience" || heading === "education") entry = null;
      continue;
    }
    const pair = splitLabel(line);
    const f = pair ? fieldOf(pair.label) : fieldOf(line);
    const value = pair && f ? pair.value : f ? "" : line;

    if (f) {
      field = f;
      label = pair ? pair.label : line;
      if (f === "date") {
        // Nouvelle période : nouvelle entrée (sauf si l'entrée en cours n'a encore rien).
        if (!entry || entry.date || entry.title.length || entry.degree.length || entry.employer.length || entry.school.length) {
          entries.push((entry = newEntry(section)));
        }
        entry.date = value;
        continue;
      }
      if (f === "title" && entry?.title.length) entries.push((entry = newEntry(section)));
      if (f === "degree" && entry?.degree.length) entries.push((entry = newEntry(section)));
      if (f === "skills") {
        const raw = label.replace(/^aptitudes et comp[ée]tences\s+/i, "").replace(/\s+skills and competences$/i, "");
        skills.push({ category: raw, lines: [] });
      }
      if (f === "mother") {
        for (const name of value.split(/\s*[,;/]\s*/).filter(Boolean)) languages.push({ name, levels: [], native: true });
        continue;
      }
      if (f === "other_langs" || f === "grid") {
        // Les valeurs de la grille (Comprendre, Écouter…) ne sont pas des données du CV.
        if (f === "other_langs" && value && !/utilisateur|user/i.test(value)) {
          for (const name of value.split(/\s*[,;/]\s*/).filter(Boolean)) languages.push({ name, levels: [], native: false });
        }
        // « Niveau européen : C1 » : niveaux de la dernière langue étrangère.
        const last = languages[languages.length - 1];
        if (f === "grid" && last && !last.native) last.levels.push(...[...value.matchAll(LEVEL)].map((m) => m[1]));
        continue;
      }
      if (value) target(f)?.push(value);
      continue;
    }

    // Ligne de la grille d'auto-évaluation : « anglais : Utilisateur · … » puis les niveaux.
    if (pair && /utilisateur|user|\b[ABC][12]\b/i.test(pair.value) && (field === "other_langs" || field === "grid" || field === "mother")) {
      languages.push({ name: pair.label, levels: [...pair.value.matchAll(LEVEL)].map((m) => m[1]), native: false });
      field = "grid";
      continue;
    }
    if (field === "grid" || field === "other_langs") {
      const last = languages[languages.length - 1];
      if (last && !last.native) last.levels.push(...[...line.matchAll(LEVEL)].map((m) => m[1]));
      continue;
    }
    if (pair && !f && field === null && section === null) {
      extra.push(line);
      continue;
    }
    // Suite de la valeur du libellé en cours (adresse sur deux lignes, puces…).
    const list = field ? target(field) : null;
    if (list) list.push(value);
    else extra.push(line);
  }

  const out: string[] = [];
  const P = (f: Field) => (person[f] ?? []).filter(Boolean);
  const name = P("name").join(" ");
  if (name) out.push(name);
  if (P("role").length) out.push(P("role").join(" "));
  const contact = [P("address").join(", "), ...P("phone"), ...P("email"), ...P("web")].filter(Boolean);
  if (contact.length) out.push(contact.join(" | "));
  if (P("birth").length) out.push(`${french ? "Date de naissance" : "Date of birth"} : ${P("birth").join(" ")}`);

  const head = (fr: string, en: string) => out.push("", french ? fr : en);
  const isEducation = (e: Entry) => e.degree.length > 0 || e.school.length > 0 || e.subjects.length > 0 || (e.section === "education" && !e.title.length && !e.employer.length);
  const exp = entries.filter((e) => !isEducation(e) && (e.title.length || e.employer.length || e.activities.length));
  const edu = entries.filter(isEducation);

  if (exp.length) {
    head("EXPÉRIENCE PROFESSIONNELLE", "WORK EXPERIENCE");
    for (const e of exp) {
      const top = [e.title.join(" "), joinLines(e.employer)].filter(Boolean).join(" — ");
      out.push(e.date ? `${top} · ${e.date}` : top);
      for (const it of items(e.activities)) out.push(`• ${it}`);
      for (const s of e.sector) out.push(`• ${french ? "Secteur" : "Sector"} : ${s}`);
      out.push("");
    }
  }
  if (edu.length) {
    head("FORMATION", "EDUCATION");
    for (const e of edu) {
      const top = [e.degree.join(" "), joinLines(e.school)].filter(Boolean).join(" — ");
      out.push(e.date ? `${top} · ${e.date}` : top);
      for (const it of items(e.subjects)) out.push(`• ${it}`);
      out.push("");
    }
  }
  const skillGroups = skills.map((s) => ({ category: s.category, items: items(s.lines) })).filter((s) => s.items.length);
  if (skillGroups.length) {
    head("COMPÉTENCES", "SKILLS");
    for (const s of skillGroups) {
      const category = s.category.charAt(0).toUpperCase() + s.category.slice(1);
      out.push(`${french ? `Compétences ${s.category}` : `${category} skills`} : ${s.items.join(", ")}`);
    }
  }
  if (languages.length) {
    head("LANGUES", "LANGUAGES");
    for (const l of languages) {
      const levels = [...new Set(l.levels)].sort().join("/");
      const note = l.native ? (french ? "langue maternelle" : "mother tongue") : levels;
      out.push(note ? `${l.name} (${note})` : l.name);
    }
  }
  const info = [
    ...P("nationality").map((v) => `${french ? "Nationalité" : "Nationality"} : ${v}`),
    ...P("gender").map((v) => `${french ? "Sexe" : "Gender"} : ${v}`),
    ...P("driving").map((v) => `${french ? "Permis de conduire" : "Driving licence"} : ${v}`),
    ...P("extra"),
    ...P("annex").map((v) => `${french ? "Annexes" : "Annexes"} : ${v}`),
    ...extra,
  ];
  if (info.length) {
    head("INFORMATIONS COMPLÉMENTAIRES", "ADDITIONAL INFORMATION");
    out.push(...info);
  }
  return out.join("\n").replace(/\n{3,}/g, "\n\n").trim();
}
