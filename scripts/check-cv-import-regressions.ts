/**
 * Régressions de l'import SANS IA (audit du 2026-12-09), appelées par
 * `npm run import:check` via `check-cv-import-local.ts`. Chaque cas reproduit,
 * avec des données fictives (Jane Doe), une mise en page qui cassait l'import :
 * on vérifie le contenu des champs et le rattachement des puces, pas seulement
 * des comptes.
 *  - PDF : en-tête et résumé pleine largeur au-dessus de deux colonnes (lignes
 *    de base décalées), dates alignées à droite (pas de fausse colonne),
 *    formulaire libellé ⇥ valeur de type Europass ;
 *  - DOCX : `<w:rPr/>` vides, mise en page en tableau à deux cellules ;
 *  - CV de trois pages (PDF et texte collé) : nom et numéro de page répétés,
 *    puce en haut de page 2 ; langue anglaise détectée ;
 *  - TXT : « Education & Certifications », « Company 1: » ; Markdown à titres
 *    de niveaux ; titres en lettres espacées ; « Languages: Java » en compétence ;
 *  - document hors sujet rejeté, CV junior sans expérience accepté ;
 *  - modèle de CV vierge (FR, EN) rejeté ; formulaire en partie rempli : seuls
 *    les champs remplis sont importés ;
 *  - formation : nom de l'établissement seul dans son champ, lieu à la suite,
 *    note et distinctions gardées (diplôme ou lignes non classées).
 */
import assert from "node:assert/strict";
import React from "react";
import { Document, Page, Text, View, renderToBuffer, type DocumentProps } from "@react-pdf/renderer";
import { readPdfLayout } from "../src/lib/cv-import/pdf-layout";
import { wordXmlToText } from "../src/lib/cv-import/docx-text";
import { readFormCv } from "../src/lib/cv-import/form-cv";
import { dropPageFurniture, parseCvTextLocally } from "../src/lib/cv-import/local-parser";
import { isTemplateLine } from "../src/lib/cv-import/placeholders";
import { measureCoverage } from "../src/lib/cv-import/postprocess";
import { isEmptyImport, type ImportedCV } from "../src/lib/cv-import/schema";
import { parseExperienceDate } from "../src/lib/cv-dates";

const h = React.createElement;
const DEBUG = process.env.IMPORT_DEBUG === "1";

async function pdfText(page: React.ReactElement): Promise<string> {
  const doc = h(Document, null, page);
  const { text } = await readPdfLayout(new Uint8Array(await renderToBuffer(doc as unknown as React.ReactElement<DocumentProps>)));
  return text;
}

type Job = [title: string, org: string, date: string, bullets: string[]];

/** Postes attendus, champ par champ et puce par puce. */
function expectJobs(label: string, cv: ImportedCV, jobs: Job[]) {
  const got = cv.experiences.map((e) => [e.title, e.org, e.date, e.bullets] as Job);
  assert.deepEqual(got, jobs, `${label} : postes`);
}

function expectEducation(label: string, cv: ImportedCV, edu: [degree: string, institution: string, date: string][]) {
  assert.deepEqual(cv.education.map((e) => [e.degree, e.institution, e.date ?? ""]), edu, `${label} : formation`);
}

const skillText = (cv: ImportedCV) => cv.skills.map((s) => `${s.category}: ${s.items}`).join(" | ");

function parse(label: string, text: string) {
  const res = parseCvTextLocally(text);
  if (DEBUG) console.log(`\n── ${label}\n${text}\n→ ${JSON.stringify(res.cv, (k, v) => (k === "id" ? undefined : v), 1)}`);
  return res.cv;
}

// ── PDF ────────────────────────────────────────────────────────────────────

/** En-tête et résumé pleine largeur, puis colonne latérale + colonne principale. */
async function headerOverColumnsPdf() {
  const T = (s: string, style: object = {}) => h(Text, { style: { marginBottom: 3, ...style } }, s);
  const heading = (s: string) => T(s, { marginTop: 10, fontSize: 12 });
  const header = h(
    View,
    { style: { marginBottom: 12 } },
    T("Jane Doe", { fontSize: 22 }),
    T("Product Designer", { fontSize: 13 }),
    T("jane.doe@example.com · +1 555 010 0199 · Springfield"),
    T("Product designer with six years of experience designing accessible interfaces for health and finance products used by large teams."),
  );
  // Colonne latérale en petits corps et interlignes différents : ses lignes de
  // base ne tombent jamais sur celles de la colonne principale.
  const side = h(
    View,
    { style: { width: "30%", paddingRight: 10, fontSize: 8 } },
    heading("SKILLS"), T("Figma", { marginBottom: 6 }), T("Prototyping", { marginBottom: 6 }), T("User research", { marginBottom: 6 }),
    heading("EDUCATION"), T("BA Interaction Design", { marginBottom: 6 }), T("Example University", { marginBottom: 6 }), T("2014 – 2017", { marginBottom: 6 }),
  );
  const main = h(
    View,
    { style: { width: "66%", paddingLeft: 10 } },
    heading("EXPERIENCE"),
    T("Senior Product Designer", { fontSize: 11 }), T("Northwind Health · Jan 2021 – Present"),
    T("• Led the redesign of the patient portal used by two million people."),
    T("• Built the design system shared by four product teams."),
    T("Product Designer", { fontSize: 11 }), T("Contoso Bank · Jun 2017 – Dec 2020"),
    T("• Designed the mobile onboarding flow."),
  );
  return pdfText(h(Page, { size: "A4", style: { padding: 30, fontSize: 9.5 } }, header, h(View, { style: { flexDirection: "row" } }, side, main)));
}

/** Une seule colonne, dates alignées à droite sur la ligne du poste. */
async function rightAlignedDatesPdf() {
  const T = (s: string) => h(Text, { style: { marginBottom: 3 } }, s);
  const row = (l: string, r: string) => h(View, { style: { flexDirection: "row", justifyContent: "space-between", marginBottom: 3 } }, h(Text, null, l), h(Text, null, r));
  return pdfText(
    h(
      Page,
      { size: "A4", style: { padding: 30, fontSize: 10 } },
      T("Jane Doe"), T("jane.doe@example.com"),
      h(Text, { style: { marginTop: 10, fontSize: 12 } }, "EXPERIENCE"),
      row("Data Analyst — Fabrikam", "Mar 2022 – Present"), T("• Automated the weekly sales report."),
      row("Junior Analyst — Tailspin Toys", "Jan 2020 – Feb 2022"), T("• Cleaned the customer database."),
      row("Intern — Wingtip Labs", "Jun 2019 – Dec 2019"), T("• Built dashboards in Power BI."),
      h(Text, { style: { marginTop: 10, fontSize: 12 } }, "EDUCATION"),
      row("MSc Statistics — Example University", "2017 – 2019"),
      row("BSc Mathematics — Example College", "2014 – 2017"),
    ),
  );
}

/** Formulaire de type Europass : libellés alignés à droite, valeurs à gauche. */
async function formPdf() {
  const row = (label: string, ...values: string[]) =>
    h(
      View,
      { style: { flexDirection: "row", marginBottom: 6 } },
      h(View, { style: { width: "32%", paddingRight: 12 } }, h(Text, { style: { textAlign: "right" } }, label)),
      h(View, { style: { width: "64%" } }, ...values.map((v) => h(Text, null, v))),
    );
  const heading = (s: string) => h(View, { style: { width: "32%", paddingRight: 12, marginTop: 8, marginBottom: 6 } }, h(Text, { style: { textAlign: "right", fontSize: 11 } }, s));
  return pdfText(
    h(
      Page,
      { size: "A4", style: { padding: 30, fontSize: 9 } },
      heading("Information personnelle"),
      row("Nom(s) / Prénom(s)", "Doe Jane"),
      row("Adresse", "1 rue de l'Exemple", "69000 Villexemple"),
      row("Téléphone", "06 00 00 00 00"),
      row("Courrier électronique", "jane.doe@example.com"),
      heading("Expérience professionnelle"),
      row("Dates", "Mars 2020 - aujourd'hui"),
      row("Fonction ou poste occupé", "Développeuse web"),
      row("Principales activités et responsabilités", "- développement du site de réservation", "- maintenance de l'application mobile"),
      row("Nom et adresse de l'employeur", "Atelier Nova, Villexemple"),
      row("Dates", "Septembre 2017 - Juin 2020"),
      row("Fonction ou poste occupé", "Intégratrice"),
      row("Principales activités et responsabilités", "- intégration de maquettes"),
      row("Nom et adresse de l'employeur", "Studio Boréal, Villexemple"),
      heading("Éducation et formation"),
      row("Dates", "2015 - 2017"),
      row("Intitulé du diplôme délivré", "Master informatique"),
      row("Nom et type de l'établissement d'enseignement ou de formation", "Université Exemple"),
      heading("Aptitudes et compétences personnelles"),
      row("Langue(s) maternelle(s)", "français"),
      row("Autre(s) langue(s)", "anglais"),
      row("Niveau européen (*)", "C1"),
    ),
  );
}

// ── DOCX ───────────────────────────────────────────────────────────────────

const para = (text: string, bullet = false) =>
  `<w:p>${bullet ? `<w:pPr><w:numPr><w:ilvl w:val="0"/><w:numId w:val="1"/></w:numPr></w:pPr>` : "<w:pPr/>"}<w:r><w:rPr/><w:t xml:space="preserve">${text}</w:t></w:r></w:p>`;

/** Mise en page en tableau : colonne de gauche (contact, compétences), colonne de droite (parcours). */
const DOCX_TABLE = `<w:document><w:body>
${para("Jane Doe")}${para("Data Engineer")}
<w:tbl><w:tr>
<w:tc>${para("CONTACT")}${para("jane.doe@example.com")}${para("+1 555 010 0199")}${para("SKILLS")}${para("Python, SQL, Airflow")}</w:tc>
<w:tc>${para("EXPERIENCE")}${para("Data Engineer")}${para("Fabrikam | Mar 2021 – Present")}${para("Migrated the warehouse to dbt.", true)}${para("Cut pipeline costs by 30%.", true)}${para("Software Developer")}${para("Contoso | Jan 2019 – Feb 2021")}${para("Built the billing API.", true)}${para("EDUCATION")}${para("BSc Computer Science | Example University | 2018")}</w:tc>
</w:tr></w:tbl>
</w:body></w:document>`;

// ── Textes ─────────────────────────────────────────────────────────────────

/** Trois pages : nom et numéro de page répétés en haut de page, puce de la page 2 rattachée au poste de la page 1. */
const FR_THREE_PAGES = `Jane Doe
Ingénieure logiciel
jane.doe@example.com | 06 00 00 00 00

EXPÉRIENCE PROFESSIONNELLE
Ingénieure logiciel | Atelier Nova | 2021 – Aujourd'hui
• Conçu le service de facturation ORION.
• Migré la base de données vers PostgreSQL.

Page 1 / 3
Jane Doe
• Lancé l'outil interne GALAXIE.

Développeuse Web | Studio Boréal | 2018 – 2021
• Créé le site CASSIOPÉE.

Page 2 / 3
Jane Doe
FORMATION
Master informatique | Université Exemple | 2018

LANGUES
Français, Anglais
Page 3 / 3`;

const EN_THREE_PAGES = `Jane Doe
Software Engineer
jane.doe@example.com | +1 555 010 0199

WORK EXPERIENCE
Software Engineer | Nova Labs | 2021 – Present
• Designed the ORION billing service.
• Moved the database to PostgreSQL.

Page 1 of 3
Jane Doe
• Launched the GALAXY internal tool.

Web Developer | Boreal Studio | 2018 – 2021
• Built the CASSIOPEIA website.

Page 2 of 3
Jane Doe
EDUCATION
MSc Computer Science | Example University | 2018

LANGUAGES
English, French
Page 3 of 3`;

/** « Education & Certifications » et « Company 1: » (export texte courant). */
const EN_COMBINED = `JANE DOE
Frontend Developer
jane.doe@example.com | (555) 010-0199

PROFESSIONAL EXPERIENCE
Company 1: Northwind Studio
Lead Frontend Developer | 2021 – Present
- Owned the component library.
- Mentored three developers.

Company 2: Contoso
Frontend Developer | 2019 – 2021
- Built single page applications.

EDUCATION & CERTIFICATIONS
Bachelor of Science in Computer Science
Example University | 2019
Certified Frontend Developer (2022)

TECHNICAL SKILLS
Languages: JavaScript, TypeScript, Go
Frameworks: React, Vue`;

const FR_MARKDOWN_LEVELS = `# Jane Doe
Développeuse Web
jane.doe@example.com

## EXPÉRIENCES
### Développeuse Web | Atelier Nova | 2022 à ce jour
- Créé l'outil interne ORION.
- Animé les revues de code.

## FORMATION
Licence informatique | Université Exemple | 2021

## COMPÉTENCES
- HTML
- CSS`;

const SPACED_HEADINGS = `J A N E  D O E
jane.doe@example.com

E X P E R I E N C E S  P R O F E S S I O N N E L L E S
Assistante de gestion | Atelier Nova | 2022 – 2024
• Suivi des commandes fournisseurs.

F O R M A T I O N
BTS Gestion | Lycée Exemple | 2022`;

const INVOICE = `FACTURE N° 2026-0042
Atelier Nova SARL
12 avenue de l'Exemple, 69000 Villexemple
Date d'émission : 03/11/2026
Désignation Quantité Prix unitaire Total
Maintenance du site web 1 450,00 € 450,00 €
Hébergement annuel 1 120,00 € 120,00 €
Total HT 570,00 €
TVA 20 % 114,00 €
Total TTC 684,00 €
Conditions de paiement : 30 jours fin de mois.`;

const JUNIOR = `Jane Doe
Étudiante en BTS SIO
jane.doe@example.com · 06 00 00 00 00

FORMATION
BTS Services informatiques aux organisations | Lycée Exemple | 2025 – 2027
Baccalauréat général | Lycée Exemple | 2025

COMPÉTENCES
HTML, CSS, JavaScript, SQL

LANGUES
Français, Anglais (B1)`;

// Modèle de CV d'apprentissage jamais rempli (lettres espacées, coches Wingdings,
// consignes « Exemple : » et « Vous pouvez… »).
const BLANK_FORM_FR = `P R E N O M   N O M

C O M P É T E N C E S
§ Mes compétences · § Mes compétences

E X P É R I E N C E S
Date - Année
- Type de contrat (exemple : stage, alternance…)
- Nom de l’entreprise
- Missions réalisées
Date - Année
- Type de contrat (exemple : stage, alternance…)
- Nom de l’entreprise
- Missions réalisées
ETC…

F O R M A T I O N S
ü NOM DE LA FORMATION
Année de la formation
Établissement fréquenté

P R O F I L
Qui je suis ?
Adresse postale
Adresse mail
N° de téléphone

L O I S I R S
Vous pouvez indiquer vos loisirs
Exemple :
- lecture
- …`;

const BLANK_TEMPLATE_EN = `[Your Name]
Job Title
Email | Phone | City, State

PROFESSIONAL SUMMARY
Write a short summary about your experience and goals.

WORK EXPERIENCE
Job Title | Company Name | Start Date – End Date
- Describe your responsibilities and achievements.
- Add your key accomplishments here.

EDUCATION
Degree Name | University Name | Graduation Year

SKILLS
Skill 1, Skill 2, Skill 3`;

// Le même formulaire, rempli en partie : nom, courriel, un poste, une formation.
const PARTIAL_FORM_FR = BLANK_FORM_FR.replace("P R E N O M   N O M", "JANE DOE")
  .replace("Date - Année\n- Type de contrat (exemple : stage, alternance…)\n- Nom de l’entreprise\n- Missions réalisées", "Sept. 2023 - Juin 2024\n- Apprentissage\n- Boulangerie Exemple\n- Accueil des clients et mise en rayon")
  .replace("ü NOM DE LA FORMATION\nAnnée de la formation\nÉtablissement fréquenté", "ü CAP Boulanger\n2024\nCFA Exemple de Villexemple")
  .replace("Adresse mail", "jane.doe@example.com");

// Formation : établissement + lieu sur une ligne, diplôme + période, puis note et distinctions.
const EDU_TAB = `Jane Doe
jane.doe@example.com
EDUCATION
Example State University\tSpringfield, IL
Bachelor of Science in Computer Science, Minor in Statistics\tAug 2020 – May 2024
• GPA: 3.8/4.0, Dean's List four semesters
• Relevant Coursework: Algorithms, Databases, Operating Systems`;
// Variante PDF : séparateur « · ».
const EDU_DOT = EDU_TAB.replace(/\t/g, " · ");
// Variante PDF à colonne étroite : intitulé et note coupés en plusieurs lignes.
const EDU_NARROW = `Jane Doe
jane.doe@example.com

EDUCATION
Example State University
Bachelor of Science in Computer
Science, Minor in Statistics
Aug 2020 – May 2024
Springfield, IL
• GPA: 3.8/4.0, Dean's List four
semesters`;
const EDU_FR = `Jane Doe
jane.doe@example.com

FORMATION
Master Informatique – Université Exemple, Mention Bien | 2022
Licence Mathématiques · 2020
Université Exemple · Villexemple, France
Mention Très bien, major de promotion`;

export async function checkImportRegressions() {
  let n = 0;

  // PDF : en-tête pleine largeur au-dessus de deux colonnes.
  {
    const cv = parse("PDF en-tête + colonnes", await headerOverColumnsPdf());
    assert.equal(cv.personalInfo.name, "Jane Doe");
    assert.equal(cv.personalInfo.email, "jane.doe@example.com");
    assert.match(cv.personalInfo.summary, /^Product designer with six years/);
    expectJobs("PDF en-tête + colonnes", cv, [
      ["Senior Product Designer", "Northwind Health", "Jan 2021 – Present", ["Led the redesign of the patient portal used by two million people.", "Built the design system shared by four product teams."]],
      ["Product Designer", "Contoso Bank", "Jun 2017 – Dec 2020", ["Designed the mobile onboarding flow."]],
    ]);
    expectEducation("PDF en-tête + colonnes", cv, [["BA Interaction Design", "Example University", "2014 – 2017"]]);
    for (const s of ["Figma", "Prototyping", "User research"]) assert.ok(skillText(cv).includes(s), `compétence ${s} : ${skillText(cv)}`);
    n++;
  }

  // PDF : dates alignées à droite, une seule colonne (pas de colonne fantôme).
  {
    const cv = parse("PDF dates à droite", await rightAlignedDatesPdf());
    expectJobs("PDF dates à droite", cv, [
      ["Data Analyst", "Fabrikam", "Mar 2022 – Present", ["Automated the weekly sales report."]],
      ["Junior Analyst", "Tailspin Toys", "Jan 2020 – Feb 2022", ["Cleaned the customer database."]],
      ["Intern", "Wingtip Labs", "Jun 2019 – Dec 2019", ["Built dashboards in Power BI."]],
    ]);
    expectEducation("PDF dates à droite", cv, [
      ["MSc Statistics", "Example University", "2017 – 2019"],
      ["BSc Mathematics", "Example College", "2014 – 2017"],
    ]);
    n++;
  }

  // PDF formulaire (Europass) : libellés ≠ postes, coordonnées et diplômes à leur place.
  {
    const text = await formPdf();
    assert.ok(readFormCv(text), "formulaire reconnu");
    const cv = parse("PDF formulaire", text);
    assert.equal(cv.personalInfo.name, "Doe Jane");
    assert.equal(cv.personalInfo.email, "jane.doe@example.com");
    assert.equal(cv.personalInfo.phone, "06 00 00 00 00");
    expectJobs("PDF formulaire", cv, [
      ["Développeuse web", "Atelier Nova, Villexemple", "Mars 2020 - aujourd'hui", ["développement du site de réservation", "maintenance de l'application mobile"]],
      ["Intégratrice", "Studio Boréal, Villexemple", "Septembre 2017 - Juin 2020", ["intégration de maquettes"]],
    ]);
    expectEducation("PDF formulaire", cv, [["Master informatique", "Université Exemple", "2015 - 2017"]]);
    assert.ok(cv.spokenLanguages.some((l) => /^français/i.test(l)) && cv.spokenLanguages.some((l) => /^anglais.*C1/i.test(l)), `langues : ${cv.spokenLanguages}`);
    const everything = JSON.stringify(cv.experiences);
    for (const label of ["Fonction ou poste", "Principales activités", "Nom et adresse"]) assert.ok(!everything.includes(label), `libellé « ${label} » dans les postes`);
    n++;
  }

  // DOCX : <w:rPr/> vides et colonnes en cellules de tableau.
  {
    const text = wordXmlToText(DOCX_TABLE);
    assert.ok(text.includes("Migrated the warehouse to dbt."), "texte après <w:rPr/> conservé");
    const cv = parse("DOCX tableau", text);
    assert.equal(cv.personalInfo.email, "jane.doe@example.com");
    assert.equal(cv.personalInfo.phone, "+1 555 010 0199");
    expectJobs("DOCX tableau", cv, [
      ["Data Engineer", "Fabrikam", "Mar 2021 – Present", ["Migrated the warehouse to dbt.", "Cut pipeline costs by 30%."]],
      ["Software Developer", "Contoso", "Jan 2019 – Feb 2021", ["Built the billing API."]],
    ]);
    expectEducation("DOCX tableau", cv, [["BSc Computer Science", "Example University", "2018"]]);
    assert.ok(skillText(cv).includes("Python, SQL, Airflow"), skillText(cv));
    n++;
  }

  // Trois pages, collé ou PDF : en-têtes de page retirés, puce de la page 2 sur le 1er poste.
  for (const [label, text, lang, jobs, edu] of [
    ["3 pages FR (collé)", FR_THREE_PAGES, "fr", [
      ["Ingénieure logiciel", "Atelier Nova", "2021 – Aujourd'hui", ["Conçu le service de facturation ORION.", "Migré la base de données vers PostgreSQL.", "Lancé l'outil interne GALAXIE."]],
      ["Développeuse Web", "Studio Boréal", "2018 – 2021", ["Créé le site CASSIOPÉE."]],
    ], ["Master informatique", "Université Exemple", "2018"]],
    ["3 pages EN (collé)", EN_THREE_PAGES, "en", [
      ["Software Engineer", "Nova Labs", "2021 – Present", ["Designed the ORION billing service.", "Moved the database to PostgreSQL.", "Launched the GALAXY internal tool."]],
      ["Web Developer", "Boreal Studio", "2018 – 2021", ["Built the CASSIOPEIA website."]],
    ], ["MSc Computer Science", "Example University", "2018"]],
  ] as [string, string, string, Job[], [string, string, string]][]) {
    const cv = parse(label, text);
    assert.equal(cv.language, lang, `${label} : langue`);
    assert.equal(cv.personalInfo.name, "Jane Doe");
    expectJobs(label, cv, jobs);
    expectEducation(label, cv, [edu]);
    n++;
  }
  assert.deepEqual(dropPageFurniture(["Jane Doe", "Dev", "", "Page 1 / 2", "Jane Doe", "• suite"]), ["Jane Doe", "Dev", "• suite"], "en-tête de page retiré");

  // « Education & Certifications » et « Company 1: ».
  {
    const cv = parse("TXT titres combinés", EN_COMBINED);
    assert.equal(cv.language, "en");
    expectJobs("TXT titres combinés", cv, [
      ["Lead Frontend Developer", "Northwind Studio", "2021 – Present", ["Owned the component library.", "Mentored three developers."]],
      ["Frontend Developer", "Contoso", "2019 – 2021", ["Built single page applications."]],
    ]);
    expectEducation("TXT titres combinés", cv, [["Bachelor of Science in Computer Science", "Example University", "2019"]]);
    assert.ok(cv.personalInfo.certifications?.includes("Certified Frontend Developer"), `certifications : ${cv.personalInfo.certifications}`);
    // « Languages: JavaScript… » sous les compétences : langages, pas langues parlées.
    assert.deepEqual(cv.spokenLanguages, []);
    assert.ok(skillText(cv).includes("JavaScript, TypeScript, Go"), skillText(cv));
    n++;
  }

  // Markdown : « # » = nom, « ## » = rubrique, « ### » = poste.
  {
    const cv = parse("Markdown à niveaux", FR_MARKDOWN_LEVELS);
    assert.equal(cv.personalInfo.name, "Jane Doe");
    assert.equal(cv.personalInfo.role, "Développeuse Web");
    expectJobs("Markdown à niveaux", cv, [["Développeuse Web", "Atelier Nova", "2022 à ce jour", ["Créé l'outil interne ORION.", "Animé les revues de code."]]]);
    expectEducation("Markdown à niveaux", cv, [["Licence informatique", "Université Exemple", "2021"]]);
    assert.deepEqual(cv.customSections ?? [], []);
    n++;
  }

  // Titres en lettres espacées sur plusieurs mots.
  {
    const cv = parse("Titres espacés", SPACED_HEADINGS);
    expectJobs("Titres espacés", cv, [["Assistante de gestion", "Atelier Nova", "2022 – 2024", ["Suivi des commandes fournisseurs."]]]);
    expectEducation("Titres espacés", cv, [["BTS Gestion", "Lycée Exemple", "2022"]]);
    n++;
  }

  // Hors sujet rejeté ; CV junior sans expérience accepté.
  {
    assert.ok(isEmptyImport(parse("Facture", INVOICE)), "facture rejetée (pas un CV)");
    const cv = parse("CV junior", JUNIOR);
    assert.ok(!isEmptyImport(cv), "CV junior accepté");
    assert.equal(cv.experiences.length, 0);
    expectEducation("CV junior", cv, [
      ["BTS Services informatiques aux organisations", "Lycée Exemple", "2025 – 2027"],
      ["Baccalauréat général", "Lycée Exemple", "2025"],
    ]);
    assert.equal(cv.personalInfo.email, "jane.doe@example.com");
    n += 2;
  }

  // Modèle vierge rejeté (FR, EN) ; formulaire en partie rempli : seuls les champs remplis.
  {
    for (const [label, text] of [["Formulaire vierge FR", BLANK_FORM_FR], ["Modèle vierge EN", BLANK_TEMPLATE_EN]] as const) {
      const res = parseCvTextLocally(text);
      if (DEBUG) console.log(label, JSON.stringify(res.cv));
      assert.equal(res.rejected, "blank_template", `${label} : rejeté comme modèle vierge`);
      assert.ok(isEmptyImport(res.cv), `${label} : rien d'importé`);
    }
    const res = parseCvTextLocally(PARTIAL_FORM_FR);
    const cv = res.cv;
    assert.equal(res.rejected, undefined, "formulaire en partie rempli accepté");
    assert.equal(cv.personalInfo.name, "JANE DOE");
    assert.equal(cv.personalInfo.email, "jane.doe@example.com");
    assert.equal(cv.personalInfo.summary, "", "aucune consigne dans l'accroche");
    expectJobs("Formulaire en partie rempli", cv, [["Apprentissage", "Boulangerie Exemple", "Sept. 2023 - Juin 2024", ["Accueil des clients et mise en rayon"]]]);
    const withoutEmployer = parse("Formulaire sans employeur", PARTIAL_FORM_FR.replace("- Apprentissage\n- Boulangerie Exemple\n", "- Stage\n"));
    expectJobs("Formulaire sans employeur", withoutEmployer, [["Stage", "", "Sept. 2023 - Juin 2024", ["Accueil des clients et mise en rayon"]]]);
    const partialEN = parse("Formulaire anglais en partie rempli", BLANK_TEMPLATE_EN.replace(
      "Job Title | Company Name | Start Date – End Date\n- Describe your responsibilities and achievements.\n- Add your key accomplishments here.",
      "May 2023 – Aug 2023\n- Job Title: Research Intern\n- Company Name: Northwind\n- Reviewed survey responses.",
    ));
    expectJobs("Formulaire anglais en partie rempli", partialEN, [["Research Intern", "Northwind", "May 2023 – Aug 2023", ["Reviewed survey responses."]]]);
    expectEducation("Formulaire en partie rempli", cv, [["CAP Boulanger", "CFA Exemple de Villexemple", "2024"]]);
    assert.deepEqual(cv.skills, [], "« Mes compétences » n'est pas une compétence");
    assert.deepEqual(measureCoverage(PARTIAL_FORM_FR, cv).missingLines, [], "champs de modèle jamais « non classés »");
    const junior = parseCvTextLocally(JUNIOR);
    assert.equal(junior.rejected, undefined, "CV junior toujours accepté");
    // Lignes de vrais CV qui ressemblent à des libellés : gardées.
    for (const line of ["Stage", "Chef de projet", "Ohio State University", "Permis B", "Date de naissance : 01/01/2000", "the first year", "Responsable d'établissement"]) {
      assert.ok(!isTemplateLine(line), `« ${line} » n'est pas un champ de modèle`);
    }
    for (const line of ["Nom de l’entreprise", "Date - Année", "[Job Title]", "Company Name", "Start Date – End Date", "Exemple :", "N° de téléphone"]) {
      assert.ok(isTemplateLine(line), `« ${line} » est un champ de modèle`);
    }
    n += 5;
  }

  // Établissement seul dans son champ ; note, distinctions, cours : jamais dedans.
  {
    for (const [label, text] of [["Formation (tabulation)", EDU_TAB], ["Formation (·)", EDU_DOT], ["Formation (colonne étroite)", EDU_NARROW]] as const) {
      const cv = parse(label, text);
      expectEducation(label, cv, [["Bachelor of Science in Computer Science, Minor in Statistics", "Example State University, Springfield, IL", "Aug 2020 – May 2024"]]);
      // Lignes de note et de cours : récupérables depuis les lignes non classées.
      const missing = measureCoverage(text, cv).missingLines.join("\n");
      assert.match(missing, /GPA: 3\.8\/4\.0, Dean's List four semesters/, `${label} : note non classée, d'un seul tenant`);
    }
    const cv = parse("Formation FR", EDU_FR);
    expectEducation("Formation FR", cv, [
      ["Master Informatique, Mention Bien", "Université Exemple", "2022"],
      ["Licence Mathématiques", "Université Exemple, Villexemple, France", "2020"],
    ]);
    assert.match(measureCoverage(EDU_FR, cv).missingLines.join("\n"), /Mention Très bien, major de promotion/, "mention sur sa ligne : non classée");
    n += 2;
  }

  // Périodes importées affichées sans perte dans l'éditeur (« à ce jour », « depuis »).
  assert.deepEqual(parseExperienceDate("2022 à ce jour"), { start: { year: 2022, month: 0 }, end: null, current: true });
  assert.deepEqual(parseExperienceDate("Depuis 2020"), { start: { year: 2020, month: 0 }, end: null, current: true });
  n++;

  console.log(`✓ sans IA : ${n} régressions de l'audit (colonnes sous un en-tête, dates à droite, formulaire Europass, tableau DOCX, 3 pages FR/EN, titres combinés, Markdown, lettres espacées, facture rejetée, CV junior, modèles vierges FR/EN, formulaire en partie rempli, établissement sans note ni mention, périodes « à ce jour » et « depuis »)`);
}
