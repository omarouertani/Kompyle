/**
 * Import de CV SANS IA (`src/lib/cv-import/local-parser.ts`), appelé par
 * `npm run import:check` :
 *  1. aller-retour exact : pour chaque modèle et chaque langue, le CV d'exemple
 *     (complété d'une section libre) puis une version « chargée » (longues
 *     puces coupées, plusieurs pages, formats de dates variés) sont exportés
 *     en PDF, DOCX et TXT comme le fait l'application, relus comme à l'import
 *     (`readPdfLayout`, `extractDocxText`), puis structurés sans IA : chaque
 *     champ doit revenir à l'identique ;
 *  2. CV synthétiques variés : PDF en deux colonnes (colonne latérale lue en
 *     premier), titres de section français et anglais usuels, en-têtes
 *     « Société | Poste | dates », périodes en tête de ligne, Markdown, export
 *     de type LinkedIn ;
 *  3. formats de dates ;
 *  4. régressions de l'audit de l'import sans IA (`check-cv-import-regressions.ts`).
 * Données fictives uniquement (Jane Doe).
 */
import assert from "node:assert/strict";
import React from "react";
import { Document, Link, Page, Text, View, renderToBuffer, type DocumentProps } from "@react-pdf/renderer";
import CVTemplateCanadian from "../src/components/cv/CVTemplateCanadian";
import { mockCV } from "../src/lib/mock-cv";
import { currentTemplateData } from "../src/lib/cv-layout";
import { TEMPLATES } from "../src/lib/cv-templates";
import { cvToPlainText } from "../src/lib/cv-text";
import { cvToDocxBuffer } from "../src/lib/cv-docx";
import { readPdfLayout } from "../src/lib/cv-import/pdf-layout";
import { appendLinks, cleanExtractedText } from "../src/lib/cv-import/limits";
import { extractDocxLinks, extractDocxText } from "../src/lib/cv-import/docx-text";
import { parseCvTextLocally, splitDate } from "../src/lib/cv-import/local-parser";
import { checkImportRegressions } from "./check-cv-import-regressions";
import type { CVData, CVLang } from "../src/types/cv";

const h = React.createElement;

/** Contenu comparable : sans identifiants, mise en page ni provenance (non imprimée). */
const content = (cv: unknown) => JSON.parse(JSON.stringify(cv, (k, v) => (k === "id" || k === "layout" || k === "origin" ? undefined : v)));

/** Écarts champ par champ (« experiences.1.date : attendu … reçu … »). */
function diff(expected: unknown, actual: unknown, path = ""): string[] {
  if (typeof expected !== "object" || expected === null || typeof actual !== "object" || actual === null) {
    return expected === actual ? [] : [`${path || "(racine)"} : attendu ${JSON.stringify(expected)}, reçu ${JSON.stringify(actual)}`];
  }
  const keys = new Set([...Object.keys(expected), ...Object.keys(actual)]);
  return [...keys].flatMap((k) => diff((expected as Record<string, unknown>)[k], (actual as Record<string, unknown>)[k], path ? `${path}.${k}` : k));
}

/** Ajoute une section libre au CV et la place sur la page. */
function withCustom(data: CVData, id: string, title: string, contentText: string): CVData {
  data.customSections = [...(data.customSections ?? []), { id, title, content: contentText }];
  data.layout!.pages[0].main.push(`custom_${id}`);
  return data;
}

/** CV d'exemple + une section libre (bénévolat). */
function sampleCV(template: string, lang: CVLang): CVData {
  const fr = lang === "fr";
  return withCustom(
    mockCV(template, lang),
    "vol",
    fr ? "Bénévolat" : "Volunteering",
    fr ? "Mentore pour une association de reconversion numérique\nAteliers de code pour lycéennes" : "Mentor for a career-change coding nonprofit\nCoding workshops for high-school students",
  );
}

/** CV « chargé » : six expériences (plusieurs pages), puces coupées sur deux lignes,
 *  longues listes de compétences et de certifications, dates variées. */
function denseCV(template: string, lang: CVLang): CVData {
  const fr = lang === "fr";
  const d = mockCV(template, lang);
  d.personalInfo.certifications = "AWS Certified Developer – Associate, Scrum Master (PSM I), Google Cloud Professional Data Engineer, Certified Kubernetes Application Developer (CKAD)";
  d.skills.push({ category: fr ? "Méthodes" : "Methods", items: "Scrum, Kanban, TDD, DDD, Clean Architecture, Event Sourcing, CQRS, Pair programming, Code review, Continuous delivery, Observability" });
  const dates = fr ? ["janv. 2015 — déc. 2017", "Sept. 2013 – Juin 2015", "03/2012 – 08/2013", "Été 2011"] : ["Jan 2015 — Dec 2017", "Sept. 2013 – June 2015", "03/2012 – 08/2013", "Summer 2011"];
  d.experiences.push(
    ...dates.map((date, i) => ({
      title: fr ? `Ingénieure logiciel ${i + 1}` : `Software Engineer ${i + 1}`,
      org: fr ? `Exemple Industries ${i + 1}, Lyon` : `Example Industries ${i + 1}, London`,
      date,
      bullets: [
        fr
          ? `Piloté la refonte complète de l'architecture de facturation (${i + 2} équipes, 14 microservices) avec une migration progressive sans interruption de service pour les clients professionnels.`
          : `Led the full redesign of the billing architecture (${i + 2} teams, 14 microservices) with a progressive migration and no downtime for business customers across every region.`,
        fr ? "Automatisé les déploiements." : "Automated deployments.",
      ],
    })),
  );
  d.education.push({ degree: fr ? "Baccalauréat scientifique" : "High school diploma", institution: fr ? "Lycée Exemple, Villexemple" : "Sample High School, Sampletown", date: "2013" });
  return withCustom(
    d,
    "pub",
    "Publications",
    fr
      ? "Doe J., « Architectures évolutives pour applications web à fort trafic et leurs compromis », Revue Fictive du Logiciel, 2022\nDoe J., « Tests de bout en bout », Conférence Exemple, 2021"
      : 'Doe J., "Scalable architectures for high-traffic web applications and their trade-offs", Fictional Software Review, 2022\nDoe J., "End-to-end testing", Sample Conference, 2021',
  );
}

/** Texte que l'import lit pour chaque format exporté par l'application. */
async function exportedText(data: CVData, format: "pdf" | "docx" | "txt"): Promise<{ text: string; pages?: number }> {
  if (format === "txt") return { text: cleanExtractedText(cvToPlainText(data)) };
  if (format === "docx") {
    const buf = await cvToDocxBuffer(data);
    return { text: cleanExtractedText(appendLinks(await extractDocxText(buf), await extractDocxLinks(buf))) };
  }
  const element = h(CVTemplateCanadian, { data, collection: true }) as unknown as React.ReactElement<DocumentProps>;
  const { text, links, pageCount } = await readPdfLayout(new Uint8Array(await renderToBuffer(element)));
  return { text: cleanExtractedText(appendLinks(text, links)), pages: pageCount };
}

async function roundTrips() {
  let count = 0;
  let multiPage = false;
  for (const [label, build] of [["exemple", sampleCV], ["chargé", denseCV]] as const) {
    for (const { id } of TEMPLATES) {
      for (const lang of ["fr", "en"] as const) {
        const data = currentTemplateData(build(id, lang), id);
        for (const format of ["pdf", "docx", "txt"] as const) {
          const { text, pages } = await exportedText(data, format);
          if ((pages ?? 0) > 1) multiPage = true;
          const started = performance.now();
          const { cv, warnings } = parseCvTextLocally(text);
          const ms = performance.now() - started;
          const errors = diff(content(data), content(cv));
          assert.deepEqual(errors, [], `aller-retour ${label} ${id}/${lang}/${format} :\n${errors.join("\n")}`);
          assert.deepEqual(warnings, [], `${label} ${id}/${lang}/${format} : avertissements ${warnings}`);
          assert.ok(ms < 200, `${label} ${id}/${lang}/${format} : ${ms.toFixed(0)} ms`);
          count++;
        }
      }
    }
  }
  assert.ok(multiPage, "le CV chargé tient sur plusieurs pages");
  console.log(`✓ sans IA : ${count} allers-retours export → import identiques (${TEMPLATES.length} modèles × FR/EN × PDF/DOCX/TXT, CV d'exemple et CV chargé sur plusieurs pages)`);
}

/** PDF en deux colonnes : colonne latérale à gauche, lue avant le nom. */
async function twoColumnPdf(): Promise<string> {
  const T = (s: string, style: object = {}) => h(Text, { style: { marginBottom: 3, ...style } }, s);
  const row = (l: string, r: string) => h(View, { style: { flexDirection: "row", justifyContent: "space-between", marginBottom: 3 } }, h(Text, null, l), h(Text, null, r));
  const heading = (s: string) => T(s, { marginTop: 10, fontSize: 12 });
  const side = h(
    View,
    { style: { width: "30%", paddingRight: 10 } },
    heading("CONTACT"), T("jane.doe@example.com"), T("+33 6 39 98 00 00"), T("Villexemple, France"),
    h(Link, { src: "https://www.linkedin.com/in/janedoe-example" }, "LinkedIn"),
    heading("COMPÉTENCES"), T("React, Vue.js, TypeScript"), T("Node.js, Docker"),
    heading("LANGUES"), T("Français — natif"), T("Anglais — C1"),
    heading("LOISIRS"), T("Escalade"), T("Photographie"),
  );
  const main = h(
    View,
    { style: { width: "66%", paddingLeft: 10 } },
    T("Jane Doe", { fontSize: 22 }), T("Développeuse Front-End", { fontSize: 13 }),
    heading("PROFIL"),
    T("Développeuse front-end passionnée par les interfaces accessibles et performantes, avec quatre ans d'expérience en agence et en start-up."),
    heading("EXPÉRIENCE PROFESSIONNELLE"),
    row("Développeuse Front-End", "Janv. 2020 – Aujourd'hui"), T("Exemple Studio, Lyon"),
    T("• Développé une bibliothèque de composants React utilisée par six équipes produit différentes."),
    T("• Mis en place les tests visuels."),
    row("Intégratrice Web (stage)", "Mars 2019 – Août 2019"), T("Agence Fictive"),
    T("• Intégré des maquettes responsives."),
    heading("FORMATION"),
    row("Master Informatique", "2017 – 2019"), T("Université Exemple"),
  );
  const doc = h(Document, null, h(Page, { size: "A4", style: { padding: 30, fontSize: 9.5, flexDirection: "row" } }, side, main));
  const { text, links } = await readPdfLayout(new Uint8Array(await renderToBuffer(doc as unknown as React.ReactElement<DocumentProps>)));
  return appendLinks(text, links);
}

const EN_PLAIN = `JANE DOE
Senior Data Analyst
Sampletown, UK | jane.doe@example.com | (555) 010-0199 | github.com/janedoe-example

PROFESSIONAL SUMMARY
Data analyst with seven years of experience turning messy data into decisions for retail and banking teams.

WORK EXPERIENCE
Example Corp | Senior Data Analyst | Jan 2020 - Present
- Built self-service dashboards used by 300 managers.
- Automated weekly reporting, saving two days per month.

Data Analyst at Sample Bank
03/2017 – 12/2019
• Cleaned and modeled transaction data for the risk team.

EDUCATION
Bachelor of Science in Statistics, Sample University, 2016

PROJECTS
Churn predictor — Gradient-boosting model that flags at-risk customers every week.
Tech: Python, scikit-learn

SKILLS
Python, SQL, Tableau, Power BI

Languages: English (native), French (B2)

CERTIFICATIONS
• Tableau Desktop Specialist
• Google Data Analytics Certificate

HOBBIES
Chess, Running

VOLUNTEERING
Treasurer, Sample Food Bank (2018 – 2020)`;

const FR_MARKDOWN = `Jane Doe
Chargée de communication
📍 Villexemple · 06 39 98 00 00 · jane.doe@example.com
Née le 12 mars 1995

## Profil
Chargée de communication bilingue, j'accompagne les marques dans leurs campagnes print et digitales.

## Expérience professionnelle
2021 – aujourd'hui : Chargée de communication, Exemple Médias (Paris)
- Piloté la refonte du site institutionnel.
- Rédigé les communiqués de presse.
Sept. 2018 - Août 2021 : Assistante communication — Agence Fictive
- Organisé une dizaine d'événements clients.

## Formation
2016 – 2018 : Master Communication, Université Exemple
2013 – 2016 : Licence Information-Communication, Université Fictive

## Compétences
- Rédaction, relations presse
- Suite Adobe : Photoshop, InDesign

## Langues
Anglais : courant (C1) · Espagnol : notions

## Centres d'intérêt
- Photographie
- Théâtre`;

const LINKEDIN_STYLE = `Jane Doe
Engineering Manager
Contact
www.linkedin.com/in/janedoe-example
Experience
Example Corp — London
Senior Developer
January 2020 - Present (3 years)
- Led the platform team.
Education
Sample University
MSc Computer Science
2014 – 2016`;

// PDF aux puces dessinées (aucun marqueur dans le texte) : « Poste – Société ·
// période » sur une ligne, puces coupées par la largeur, ligne « Technologies : »
// sous chaque poste, formation en trois parties, nom en capitales.
const FR_UNMARKED = `JANE DOE
Développeuse Full-Stack – React & Node.js
Villexemple, France | 06 39 98 00 00 | jane.doe@example.com | linkedin.com/in/janedoe-example

PROFIL PROFESSIONNEL

Développeuse full-stack avec 5 ans d'expérience sur des applications web performantes.

EXPÉRIENCE PROFESSIONNELLE

Développeuse Senior – Exemple SaaS Corp · 02/2021 – 08/2024
Client : Banque Fictive – Refonte du portail client
Conçu et déployé une plateforme SaaS servant plus de 20 000 utilisateurs actifs mensuels, en s'appuyant sur une API
GraphQL.
Réduit le temps de chargement de 40 % en optimisant le rendu côté serveur et les requêtes SQL (index, cache
Redis, pagination).
Technologies : React, Node.js, PostgreSQL, Redis

Développeuse Web – Agence Fictive · 07/2018 – 01/2021
Développé des interfaces React réutilisables pour une dizaine de clients e-commerce.
Technologies : React, Stripe, Jest

COMPÉTENCES

Frontend : React, Next.js, TypeScript
Backend : Node.js, PostgreSQL

FORMATION

Master – Ingénierie Informatique – Université Exemple · 2018
Licence – Informatique – Institut Fictif · 2016`;

// Modèle « SOCIÉTÉ – Client · Fév/Août. 2025 » puis l'intitulé, intertitre
// « Missions : », formation « Diplôme | École , 2018. » (écoles accentuées).
const FR_ORG_FIRST = `JANE DOE
Développeuse Full-Stack
Villexemple, France | 06 39 98 00 00 | jane.doe@example.com

FORMATIONS ACADÉMIQUES
Master en Ingénierie Informatique | École Exemple , 2018.
Licence en Informatique | Faculté des sciences de Villexemple , 2016.

EXPÉRIENCES PROFESSIONNELLES
EXEMPLE SAAS CORP – Client Banque Fictive · Fév/Août. 2024
Consultante Full-Stack
Missions :
Refonte du portail client en React.
Technologies : React, Node.js.

AGENCE FICTIVE · JUIL. 2021
Stagiaire développement web
Intégration de maquettes responsives.`;

async function synthetic() {
  type Expect = { [K: string]: unknown };
  const cases: [string, string, Expect][] = [
    ["PDF deux colonnes (FR)", await twoColumnPdf(), {
      personalInfo: {
        name: "Jane Doe", role: "Développeuse Front-End", techLine: "", email: "jane.doe@example.com", phone: "+33 6 39 98 00 00",
        location: "Villexemple, France", linkedin: "linkedin.com/in/janedoe-example",
        summary: "Développeuse front-end passionnée par les interfaces accessibles et performantes, avec quatre ans d'expérience en agence et en start-up.",
        interests: "Escalade · Photographie",
      },
      skills: [{ category: "Compétences", items: "React, Vue.js, TypeScript, Node.js, Docker" }],
      spokenLanguages: ["Français — natif", "Anglais — C1"],
      education: [{ degree: "Master Informatique", institution: "Université Exemple", date: "2017 – 2019" }],
      experiences: [
        { title: "Développeuse Front-End", org: "Exemple Studio, Lyon", date: "Janv. 2020 – Aujourd'hui", bullets: ["Développé une bibliothèque de composants React utilisée par six équipes produit différentes.", "Mis en place les tests visuels."] },
        { title: "Intégratrice Web (stage)", org: "Agence Fictive", date: "Mars 2019 – Août 2019", bullets: ["Intégré des maquettes responsives."] },
      ],
      projects: [],
      customSections: [],
      language: "fr",
    }],
    // Le nom est gardé tel qu’il est écrit (en capitales ici), comme le fait l’import IA.
    ["texte anglais (Société | Poste | dates, « at »)", EN_PLAIN, {
      personalInfo: {
        name: "JANE DOE", role: "Senior Data Analyst", techLine: "", email: "jane.doe@example.com", phone: "(555) 010-0199",
        location: "Sampletown, UK", linkedin: "", portfolio: "github.com/janedoe-example",
        summary: "Data analyst with seven years of experience turning messy data into decisions for retail and banking teams.",
        certifications: "Tableau Desktop Specialist, Google Data Analytics Certificate", interests: "Chess, Running",
      },
      skills: [{ category: "Skills", items: "Python, SQL, Tableau, Power BI" }],
      spokenLanguages: ["English (native)", "French (B2)"],
      education: [{ degree: "Bachelor of Science in Statistics", institution: "Sample University", date: "2016" }],
      experiences: [
        { title: "Senior Data Analyst", org: "Example Corp", date: "Jan 2020 - Present", bullets: ["Built self-service dashboards used by 300 managers.", "Automated weekly reporting, saving two days per month."] },
        { title: "Data Analyst", org: "Sample Bank", date: "03/2017 – 12/2019", bullets: ["Cleaned and modeled transaction data for the risk team."] },
      ],
      projects: [{ title: "Churn predictor", description: "Gradient-boosting model that flags at-risk customers every week.", stack: "Python, scikit-learn" }],
      customSections: [{ title: "Volunteering", content: "Treasurer, Sample Food Bank (2018 – 2020)" }],
      language: "en",
    }],
    ["texte collé Markdown (FR, périodes en tête)", FR_MARKDOWN, {
      personalInfo: {
        name: "Jane Doe", role: "Chargée de communication", techLine: "", email: "jane.doe@example.com", phone: "06 39 98 00 00",
        location: "Villexemple", linkedin: "", birthDate: "12 mars 1995",
        summary: "Chargée de communication bilingue, j'accompagne les marques dans leurs campagnes print et digitales.",
        interests: "Photographie · Théâtre",
      },
      skills: [{ category: "Compétences", items: "Rédaction, relations presse" }, { category: "Suite Adobe", items: "Photoshop, InDesign" }],
      spokenLanguages: ["Anglais : courant (C1)", "Espagnol : notions"],
      education: [
        { degree: "Master Communication", institution: "Université Exemple", date: "2016 – 2018" },
        { degree: "Licence Information-Communication", institution: "Université Fictive", date: "2013 – 2016" },
      ],
      experiences: [
        { title: "Chargée de communication", org: "Exemple Médias (Paris)", date: "2021 – aujourd'hui", bullets: ["Piloté la refonte du site institutionnel.", "Rédigé les communiqués de presse."] },
        { title: "Assistante communication", org: "Agence Fictive", date: "Sept. 2018 - Août 2021", bullets: ["Organisé une dizaine d'événements clients."] },
      ],
      projects: [],
      customSections: [],
      language: "fr",
    }],
    ["PDF à puces dessinées (FR, sans marqueur)", FR_UNMARKED, {
      personalInfo: {
        name: "JANE DOE", role: "Développeuse Full-Stack – React & Node.js", techLine: "", email: "jane.doe@example.com", phone: "06 39 98 00 00",
        location: "Villexemple, France", linkedin: "linkedin.com/in/janedoe-example",
        summary: "Développeuse full-stack avec 5 ans d'expérience sur des applications web performantes.",
      },
      skills: [{ category: "Frontend", items: "React, Next.js, TypeScript" }, { category: "Backend", items: "Node.js, PostgreSQL" }],
      spokenLanguages: [],
      education: [
        { degree: "Master – Ingénierie Informatique", institution: "Université Exemple", date: "2018" },
        { degree: "Licence – Informatique", institution: "Institut Fictif", date: "2016" },
      ],
      experiences: [
        {
          title: "Développeuse Senior", org: "Exemple SaaS Corp", date: "02/2021 – 08/2024",
          bullets: [
            "Client : Banque Fictive – Refonte du portail client",
            "Conçu et déployé une plateforme SaaS servant plus de 20 000 utilisateurs actifs mensuels, en s'appuyant sur une API GraphQL.",
            "Réduit le temps de chargement de 40 % en optimisant le rendu côté serveur et les requêtes SQL (index, cache Redis, pagination).",
            "Technologies : React, Node.js, PostgreSQL, Redis",
          ],
        },
        {
          title: "Développeuse Web", org: "Agence Fictive", date: "07/2018 – 01/2021",
          bullets: ["Développé des interfaces React réutilisables pour une dizaine de clients e-commerce.", "Technologies : React, Stripe, Jest"],
        },
      ],
      projects: [],
      customSections: [],
      language: "fr",
    }],
    ["société en capitales puis poste (FR, « Fév/Août. 2024 »)", FR_ORG_FIRST, {
      personalInfo: { name: "JANE DOE", role: "Développeuse Full-Stack", email: "jane.doe@example.com", phone: "06 39 98 00 00", location: "Villexemple, France", techLine: "", linkedin: "", summary: "" },
      skills: [],
      spokenLanguages: [],
      education: [
        { degree: "Master en Ingénierie Informatique", institution: "École Exemple", date: "2018" },
        { degree: "Licence en Informatique", institution: "Faculté des sciences de Villexemple", date: "2016" },
      ],
      experiences: [
        { title: "Consultante Full-Stack", org: "EXEMPLE SAAS CORP – Client Banque Fictive", date: "Fév/Août. 2024", bullets: ["Refonte du portail client en React.", "Technologies : React, Node.js."] },
        { title: "Stagiaire développement web", org: "AGENCE FICTIVE", date: "JUIL. 2021", bullets: ["Intégration de maquettes responsives."] },
      ],
      projects: [],
      customSections: [],
      language: "fr",
    }],
    ["export de type LinkedIn (Société puis Poste)", LINKEDIN_STYLE, {
      personalInfo: { name: "Jane Doe", role: "Engineering Manager", techLine: "", email: "", phone: "", location: "", linkedin: "linkedin.com/in/janedoe-example", summary: "" },
      skills: [],
      spokenLanguages: [],
      education: [{ degree: "MSc Computer Science", institution: "Sample University", date: "2014 – 2016" }],
      experiences: [{ title: "Senior Developer", org: "Example Corp — London", date: "January 2020 - Present (3 years)", bullets: ["Led the platform team."] }],
      projects: [],
      customSections: [],
      language: "en",
    }],
  ];
  for (const [label, text, expected] of cases) {
    const { cv } = parseCvTextLocally(text);
    const errors = diff(expected, content(cv));
    assert.deepEqual(errors, [], `${label} :\n${errors.join("\n")}`);
  }
  console.log(`✓ sans IA : ${cases.length} CV synthétiques (deux colonnes, puces dessinées, société en capitales, Markdown, en-têtes « Société | Poste », LinkedIn) lus champ par champ`);

  // Aucun contenu inventé : un texte sans CV ne donne pas de CV.
  const empty = parseCvTextLocally("Bonjour,\nvoici une liste de courses : pommes, poires, farine et lait demi-écrémé pour la semaine.");
  assert.equal(empty.cv.experiences.length + empty.cv.education.length + empty.cv.skills.length, 0, "pas d'entrée inventée");
}

function dates() {
  const cases: [string, string, string][] = [
    ["2019 - 2021", "2019 - 2021", ""],
    ["Jan. 2020 – Present", "Jan. 2020 – Present", ""],
    ["janvier 2019 à mars 2021", "janvier 2019 à mars 2021", ""],
    ["01/2020 - 12/2021", "01/2020 - 12/2021", ""],
    ["Depuis 2022", "Depuis 2022", ""],
    ["Since March 2021", "Since March 2021", ""],
    ["2018 to 2020", "2018 to 2020", ""],
    ["Été 2020", "Été 2020", ""],
    ["(2017-2019)", "2017-2019", ""],
    ["mars 2021 – en cours", "mars 2021 – en cours", ""],
    ["2020.01 – 2021.06", "2020.01 – 2021.06", ""],
    ["Sept 2019 - Juin 2021 (1 an 9 mois)", "Sept 2019 - Juin 2021 (1 an 9 mois)", ""],
    ["Développeur · 2019 – 2021", "2019 – 2021", "Développeur"],
    ["Analyste (2016 - 2018)", "2016 - 2018", "Analyste"],
    ["2016 – 2018 : Master Communication", "2016 – 2018", "Master Communication"],
  ];
  for (const [line, date, rest] of cases) assert.deepEqual(splitDate(line), { date, rest }, line);
  assert.equal(splitDate("Administration Windows Server et Active Directory"), null);
  assert.equal(splitDate("Réduit le temps de chargement de 40 %"), null);
  console.log(`✓ sans IA : ${cases.length} formats de dates (FR/EN, mois abrégés, MM/AAAA, « depuis », saisons, durées)`);
}

export async function checkLocalImport() {
  await roundTrips();
  await synthetic();
  dates();
  await checkImportRegressions();
}
