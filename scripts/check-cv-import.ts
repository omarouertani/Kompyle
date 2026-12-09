/**
 * Vérifie la lecture et la remise en forme d'un CV importé, sans IA :
 *  1. PDF en deux colonnes : chaque colonne est lue d'un bloc (pas
 *     d'entrelacement), l'en-tête d'abord, l'URL du lien LinkedIn ajoutée ;
 *  2. PDF à une colonne avec dates alignées à droite : pas de fausse colonne ;
 *  3. DOCX : URL des liens hypertexte retrouvées ;
 *  4. post-traitement : coordonnées récupérées, sections libres rangées dans
 *     les sections du modèle, lignes oubliées détectées ;
 *  5. import SANS IA (`local-parser.ts`) : pour chaque modèle et chaque langue,
 *     export PDF / DOCX / TXT du CV d'exemple puis réimport, chaque champ doit
 *     revenir à l'identique ; puis des CV synthétiques variés (deux colonnes,
 *     titres FR/EN usuels, formats de dates).
 * Données fictives (Jane Doe).
 *
 *   npx tsx scripts/check-cv-import.ts
 */
import assert from "node:assert/strict";
import React from "react";
import { Document, Link, Page, Text, View, renderToBuffer } from "@react-pdf/renderer";
import { extractText } from "unpdf";
import { Document as DocxDocument, ExternalHyperlink, Packer, Paragraph, TextRun } from "docx";
import { readPdfLayout } from "../src/lib/cv-import/pdf-layout";
import { appendLinks } from "../src/lib/cv-import/limits";
import { extractDocxLinks, extractDocxText } from "../src/lib/cv-import/docx-text";
import { completeFromSource, measureCoverage, needsCoverageRetry, promoteCustomSections, recoverContacts, sourceLanguages } from "../src/lib/cv-import/postprocess";
import { importedCvSchema, normalizeImportedCV, type ImportedCV } from "../src/lib/cv-import/schema";
import { checkLocalImport } from "./check-cv-import-local";

const h = React.createElement;
const EXP = [
  "Développeuse Full-Stack chez Exemple SaaS Corp",
  "Conçu une plateforme SaaS pour vingt mille utilisateurs",
  "Réduit le temps de chargement de quarante pour cent",
  "Encadré une équipe de trois développeurs juniors",
  "Développeuse Web chez Agence Fictive Web",
  "Développé des interfaces React réutilisables",
  "Intégré des API de paiement et des tests automatisés",
];
const SIDE = ["COMPÉTENCES", "React, Next.js, TypeScript", "Node.js, PostgreSQL", "LANGUES", "Français (natif)", "Anglais (C1)", "FORMATION", "Master Informatique"];

async function twoColumnPdf() {
  const doc = h(
    Document,
    null,
    h(
      Page,
      { size: "A4", style: { padding: 36, fontSize: 10 } },
      h(Text, { style: { fontSize: 22 } }, "Jane Doe"),
      h(Text, { style: { marginBottom: 6 } }, "Développeuse Full-Stack · jane.doe@example.com"),
      h(Link, { src: "https://www.linkedin.com/in/janedoe-example", style: { marginBottom: 14 } }, "LinkedIn"),
      h(
        View,
        { style: { flexDirection: "row", gap: 24 } },
        h(View, { style: { width: "62%" } }, h(Text, { style: { marginBottom: 6 } }, "EXPÉRIENCES"), ...EXP.map((l, i) => h(Text, { key: i, style: { marginBottom: 5 } }, l))),
        h(View, { style: { width: "30%" } }, ...SIDE.map((l, i) => h(Text, { key: i, style: { marginBottom: 5 } }, l))),
      ),
    ),
  );
  return new Uint8Array(await renderToBuffer(doc as React.ReactElement<React.ComponentProps<typeof Document>>));
}

/** Comme Word / Canva : le texte est dessiné LIGNE PAR LIGNE à travers les deux
 *  colonnes (gauche puis droite à chaque hauteur), ce qui entrelace les colonnes
 *  dans une extraction naïve. */
async function rowOrderTwoColumnPdf() {
  const els: React.ReactElement[] = [h(Text, { key: "n", style: { position: "absolute", left: 36, top: 36, fontSize: 22 } }, "Jane Doe")];
  const rows = Math.max(EXP.length, SIDE.length);
  for (let i = 0; i < rows; i++) {
    const top = 90 + i * 16;
    if (EXP[i]) els.push(h(Text, { key: `l${i}`, style: { position: "absolute", left: 36, top, width: 330 } }, EXP[i]));
    if (SIDE[i]) els.push(h(Text, { key: `r${i}`, style: { position: "absolute", left: 400, top, width: 160 } }, SIDE[i]));
  }
  const doc = h(Document, null, h(Page, { size: "A4", style: { fontSize: 10 } }, ...els));
  return new Uint8Array(await renderToBuffer(doc as React.ReactElement<React.ComponentProps<typeof Document>>));
}

async function datesRightPdf() {
  const row = (left: string, right: string) =>
    h(View, { style: { flexDirection: "row", justifyContent: "space-between", marginBottom: 4 } }, h(Text, null, left), h(Text, null, right));
  const doc = h(
    Document,
    null,
    h(
      Page,
      { size: "A4", style: { padding: 36, fontSize: 10 } },
      h(Text, { style: { fontSize: 20, marginBottom: 10 } }, "Jane Doe"),
      ...Array.from({ length: 8 }, (_, i) => [
        row(`Développeuse ${i + 1} chez Exemple Corp numéro ${i + 1}`, `20${10 + i} – 20${11 + i}`),
        h(Text, { key: `b${i}`, style: { marginBottom: 8 } }, `Livré la fonctionnalité ${i + 1} avec une équipe pluridisciplinaire de quatre personnes.`),
      ]).flat(),
    ),
  );
  return new Uint8Array(await renderToBuffer(doc as React.ReactElement<React.ComponentProps<typeof Document>>));
}

async function main() {
  const normalized = normalizeImportedCV(importedCvSchema.parse({
    personalInfo: { name: "<b>Jane Doe</b>", summary: "Développement web\net tests\n\nBénévolat <brouillon" },
    customSections: [{ title: "<span>Activités</span>", content: "<section>Atelier & mentorat</section>\n\n  Deuxième ligne <note" }],
  }));
  assert.equal(normalized.personalInfo.name, "Jane Doe");
  assert.equal(normalized.personalInfo.summary, "Développement web et tests\nBénévolat brouillon");
  assert.equal(normalized.customSections?.[0]?.title, "Activités");
  assert.equal(normalized.customSections?.[0]?.content, "Atelier & mentorat\n\nDeuxième ligne note");
  console.log("✓ normalisation : balises retirées, texte des fragments conservé et sauts de ligne adaptés à chaque champ");

  // 1. Deux colonnes
  const pdf = await twoColumnPdf();
  const { text, links, pageCount } = await readPdfLayout(pdf.slice());
  assert.equal(pageCount, 1);
  const full = appendLinks(text, links);
  const lines = text.split("\n").map((l) => l.trim()).filter(Boolean);
  const idx = (s: string) => lines.findIndex((l) => l.includes(s));
  assert.ok(idx("Jane Doe") < idx("EXPÉRIENCES"), "en-tête avant les colonnes");
  const expIdx = EXP.map((l) => idx(l));
  assert.ok(expIdx.every((i) => i >= 0), "toutes les lignes d'expérience lues");
  for (let i = 1; i < expIdx.length; i++) assert.equal(expIdx[i], expIdx[i - 1] + 1, `expériences contiguës : « ${EXP[i]} »`);
  assert.ok(idx("COMPÉTENCES") > expIdx[expIdx.length - 1], "colonne latérale après la colonne principale");
  assert.ok(full.includes("linkedin.com/in/janedoe-example"), "URL du lien LinkedIn ajoutée");
  const old = (await extractText(pdf.slice(), { mergePages: true })).text;
  const oldLines = old.split("\n").map((l) => l.trim());
  const oldInterleaved = oldLines.findIndex((l) => l.includes("Anglais")) < oldLines.findIndex((l) => l.includes(EXP[EXP.length - 1]));
  console.log(`✓ PDF 2 colonnes lu colonne par colonne (ancienne extraction entrelacée : ${oldInterleaved ? "oui" : "non"})`);

  // 1 bis. Colonnes dessinées ligne par ligne (cas Word / Canva)
  const rowPdf = await rowOrderTwoColumnPdf();
  const naive = (await extractText(rowPdf.slice(), { mergePages: true })).text.replace(/\s+/g, " ");
  const naiveJoined = naive.includes(`${EXP[1]} ${EXP[2]}`);
  const rowText = (await readPdfLayout(rowPdf.slice())).text.split("\n").map((l) => l.trim()).filter(Boolean);
  const rIdx = EXP.map((l) => rowText.findIndex((x) => x.includes(l)));
  for (let i = 1; i < rIdx.length; i++) assert.equal(rIdx[i], rIdx[i - 1] + 1, `ligne par ligne : expériences contiguës (« ${EXP[i]} »)`);
  assert.ok(rowText.findIndex((l) => l.includes("Anglais")) > rIdx[rIdx.length - 1], "ligne par ligne : colonne latérale ensuite");
  console.log(`✓ PDF dessiné ligne par ligne : colonnes séparées (extraction naïve contiguë : ${naiveJoined ? "oui" : "non — entrelacée"})`);

  // 2. Une colonne, dates à droite : pas de fausse gouttière
  const single = (await readPdfLayout(await datesRightPdf())).text.split("\n");
  for (let i = 1; i <= 8; i++) {
    const line = single.find((l) => l.includes(`Développeuse ${i} chez`));
    assert.ok(line && /20\d\d – 20\d\d/.test(line), `titre et dates sur la même ligne (${i})`);
  }
  console.log("✓ PDF une colonne avec dates à droite : ordre conservé");

  // 3. DOCX : liens
  const docx = new DocxDocument({
    sections: [{ children: [
      new Paragraph({ children: [new TextRun("Jane Doe")] }),
      new Paragraph({ children: [new ExternalHyperlink({ link: "https://github.com/janedoe-example", children: [new TextRun("GitHub")] })] }),
    ] }],
  });
  const buf = new Uint8Array(await Packer.toBuffer(docx));
  const docxLinks = await extractDocxLinks(buf);
  assert.deepEqual(docxLinks, ["https://github.com/janedoe-example"], "lien DOCX trouvé");
  const docxText = await extractDocxText(buf);
  assert.equal(appendLinks(docxText, docxLinks), `${docxText}\n\nLiens / Links : https://github.com/janedoe-example`);
  console.log("✓ DOCX : URL des liens ajoutées au texte");

  // 4. Post-traitement
  const source = `Jane Doe\nDéveloppeuse Full-Stack\njane.doe@example.com · +33 6 39 98 00 00\nlinkedin.com/in/janedoe-example · github.com/janedoe-example\n2019 – 2021 Exemple Corp\n${EXP.join("\n")}\nBÉNÉVOLAT\nMentore bénévole pour une association de reconversion numérique`;
  const base: ImportedCV = {
    personalInfo: { name: "Jane Doe", role: "Développeuse Full-Stack", techLine: "", email: "", phone: "", location: "", linkedin: "", summary: "" },
    skills: [],
    spokenLanguages: [],
    education: [],
    experiences: [{ id: "e1", title: "Développeuse Full-Stack", org: "Exemple SaaS Corp", date: "2019 – 2021", bullets: EXP.slice(1, 3) }],
    projects: [],
    customSections: [
      { id: "c1", title: "Langues", content: "Français (natif)\nAnglais (C1)" },
      { id: "c2", title: "Centres d'intérêt", content: "Escalade\nPhotographie" },
      { id: "c3", title: "Bénévolat", content: "Mentore bénévole" },
    ],
  };
  const { cv: rec, recovered } = recoverContacts(base, source);
  assert.equal(rec.personalInfo.email, "jane.doe@example.com");
  assert.equal(rec.personalInfo.phone, "+33 6 39 98 00 00");
  assert.equal(rec.personalInfo.linkedin, "linkedin.com/in/janedoe-example");
  assert.equal(rec.personalInfo.portfolio, "github.com/janedoe-example");
  assert.deepEqual(recovered.sort(), ["email", "linkedin", "phone", "portfolio"]);
  console.log("✓ coordonnées oubliées récupérées (e-mail, téléphone, LinkedIn, GitHub) — pas la période 2019 – 2021");

  const promoted = promoteCustomSections(rec);
  assert.deepEqual(promoted.spokenLanguages, ["Français (natif)", "Anglais (C1)"]);
  assert.equal(promoted.personalInfo.interests, "Escalade · Photographie");
  assert.deepEqual(promoted.customSections!.map((c) => c.title), ["Bénévolat"]);
  console.log("✓ sections libres « Langues » et « Centres d'intérêt » rangées dans les sections du modèle");

  const cov = measureCoverage(source, promoted);
  assert.ok(cov.missingLines.some((l) => l.includes("Encadré une équipe")), "ligne oubliée détectée");
  assert.ok(needsCoverageRetry(cov), "relance ciblée déclenchée");
  const complete = { ...promoted, experiences: [{ ...promoted.experiences[0], bullets: EXP }], customSections: [{ id: "c3", title: "Bénévolat", content: "Mentore bénévole pour une association de reconversion numérique" }] };
  assert.ok(!needsCoverageRetry(measureCoverage(source, complete)), "pas de relance quand tout est repris");
  console.log(`✓ couverture : ${Math.round(cov.ratio * 100)} % → lignes manquantes détectées, relance déclenchée`);

  // 5. Langues / certifications / intérêts oubliés par l'IA, relus dans le texte source
  //    (colonne latérale lue après la colonne principale, comme pdf-layout la produit).
  const sideSource = [
    "Jane Doe",
    "AI Engineer – Agents IA, RAG & Automatisation",
    "EXPÉRIENCES",
    "AI & Automation Consultant — Exemple Consulting",
    "Conception d'agents IA à base de LLM pour un grand compte",
    "",
    "COMPÉTENCES",
    "IA générative & agents : LLM, RAG, prompt engineering",
    "LANGUES",
    "Arabe : Langue maternelle",
    "Français : Courant (C1) · Anglais : Professionnel (B2)",
    "CERTIFICATIONS",
    "Azure AI Fundamentals",
    "Centres d'intérêt : Lecture, Randonnée",
  ].join("\n");
  const missingLangs: ImportedCV = { ...base, spokenLanguages: ["Français (C1)"], customSections: [] };
  const done = completeFromSource(missingLangs, sideSource).cv;
  assert.deepEqual(done.spokenLanguages, ["Français (C1)", "Arabe : Langue maternelle", "Anglais : Professionnel (B2)"], "langues manquantes ajoutées sans doublon");
  assert.equal(done.personalInfo.certifications, "Azure AI Fundamentals");
  assert.equal(done.personalInfo.interests, "Lecture, Randonnée");
  // Aucune langue inventée quand le CV n'en mentionne pas.
  assert.deepEqual(completeFromSource({ ...base, spokenLanguages: [], customSections: [] }, source).cv.spokenLanguages, []);
  // « Français » dans une phrase d'expérience n'est pas une langue.
  assert.deepEqual(sourceLanguages("EXPÉRIENCES\nFormatrice en français langue étrangère pour adultes"), []);
  console.log("✓ langues, certifications et centres d'intérêt oubliés récupérés sous leur titre (sans doublon ni invention)");

  // 5 bis. Langues rangées par l'IA dans les compétences → section Langues.
  const inSkills: ImportedCV = {
    ...base,
    spokenLanguages: [],
    customSections: [],
    skills: [
      { id: "s1", category: "IA générative & agents", items: "LLM, RAG, prompt engineering" },
      { id: "s2", category: "Langues", items: "Arabe (natif), Français (courant), Anglais (professionnel)" },
      { id: "s3", category: "Programming languages", items: "Python, Java, TypeScript" },
    ],
  };
  const fixed = completeFromSource(inSkills, "").cv;
  assert.deepEqual(fixed.spokenLanguages, ["Arabe (natif)", "Français (courant)", "Anglais (professionnel)"]);
  assert.deepEqual(fixed.skills.map((g) => g.category), ["IA générative & agents", "Programming languages"], "« Programming languages » reste une compétence");
  console.log("✓ groupe « Langues » rangé par l'IA dans les compétences → section Langues");

  // 5 ter. Mises en page réelles du texte source.
  const layouts: [string, string][] = [
    ["tableau sans « : »", "COMPÉTENCES\nPython, Java\nLangues  ·  Arabe (natif), Français (courant), Anglais (B2)\nCentres d'intérêt  ·  Lecture"],
    ["titre en lettres espacées", "L A N G U E S\nArabe — Natif\nFrançais — Courant\nAnglais — B2\nC E R T I F I C A T I O N S\nAzure AI"],
    ["ligne sans titre", "Jane Doe\nArabe (natif) | Français (courant) | Anglais (B2)"],
    ["titre « Langues parlées »", "Langues parlées\nArabe\nFrançais\nAnglais"],
  ];
  for (const [label, text] of layouts) {
    const langs = completeFromSource({ ...base, spokenLanguages: [], customSections: [] }, text).cv.spokenLanguages;
    assert.equal(langs.length, 3, `${label} : 3 langues (reçu ${JSON.stringify(langs)})`);
  }
  console.log("✓ langues lues dans 4 mises en page (tableau, lettres espacées, sans titre, « Langues parlées »)");

  // 6. Les lignes courtes oubliées (« Arabe : Langue maternelle ») sont détectées.
  const short = measureCoverage(sideSource, { ...missingLangs, personalInfo: { ...missingLangs.personalInfo, summary: sideSource } , spokenLanguages: [] });
  assert.ok(short.missingLines.length === 0, "tout présent → rien de manquant");
  const shortMissing = measureCoverage("LANGUES\nArabe : Langue maternelle\nEspagnol", { ...missingLangs, spokenLanguages: [] });
  assert.ok(shortMissing.missingLines.includes("Arabe : Langue maternelle") && shortMissing.missingLines.includes("Espagnol"), "lignes courtes manquantes détectées");
  assert.ok(!shortMissing.missingLines.includes("LANGUES"), "les titres de section ne comptent pas");
  console.log("✓ lignes courtes oubliées détectées (titres ignorés)");

  await checkLocalImport();

  console.log("\nImport de CV : OK");
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
