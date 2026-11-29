/**
 * Vérifie les exports de la lettre de motivation (DOCX et texte) : chaque
 * composition produit un fichier lisible qui contient tous les textes de la
 * lettre (en-tête, destinataire, date, objet, corps, signature) avec le nom
 * substitué aux placeholders. Données fictives (Jane Doe).
 *
 *   npx tsx scripts/check-letter-exports.ts
 */
import assert from "node:assert/strict";
import React from "react";
import { Packer } from "docx";
import { renderToBuffer, type DocumentProps } from "@react-pdf/renderer";
import { extractText } from "unpdf";
import CoverLetterTemplate from "../src/components/cv/CoverLetterTemplate";
import { mockCV } from "../src/lib/mock-cv";
import { buildLetterDocx } from "../src/lib/letter-docx";
import { letterContent, letterToPlainText } from "../src/lib/letter-content";
import { extractDocxText } from "../src/lib/cv-import/docx-text";
import type { CoverLetterData, CoverLetterTemplateId } from "../src/types/cv";

const letter: CoverLetterData = {
  recipientName: "Mme Martin",
  recipientCompany: "Exemple SaaS Corp",
  recipientAddress: "1 rue de l’Exemple, 75000 Paris",
  date: "",
  subject: "Candidature au poste de développeuse full-stack",
  salutation: "Madame,",
  paragraphs: [
    "Développeuse full-stack depuis cinq ans, je souhaite rejoindre votre équipe produit.",
    "Chez Exemple SaaS Corp, j’ai réduit de 40 % le temps de chargement.",
  ],
  signOff: "Je vous prie d’agréer, Madame, mes salutations distinguées. [Votre nom]",
};

async function main() {
  const cv = mockCV();
  const labels = { subjectPrefix: "Objet :", locale: "fr" };
  const content = letterContent(letter, cv.personalInfo, labels);
  const name = content.sender.name;
  assert.ok(name, "sender name");
  assert.ok(!content.signOff.includes("[Votre nom]"), "placeholder replaced");
  // Les champs du CV peuvent porter du HTML inline (mise en forme du canvas).
  const withHtml = letterContent(letter, { ...cv.personalInfo, role: "<b>Développeuse</b> Full-Stack" }, labels);
  assert.equal(withHtml.sender.role, "Développeuse Full-Stack", "HTML stripped from CV fields");

  const expected = [
    name,
    "Mme Martin",
    "Exemple SaaS Corp",
    "Objet : Candidature au poste de développeuse full-stack",
    "Madame,",
    "réduit de 40 % le temps de chargement",
    `mes salutations distinguées. ${name}`,
  ];

  const txt = letterToPlainText(content);
  for (const e of expected) assert.ok(txt.includes(e), `TXT contains: ${e}`);
  assert.match(txt, /\d{1,2} \S+ \d{4}/, "TXT has a default date");

  const templates: CoverLetterTemplateId[] = ["classic", "modern", "folio"];
  for (const template of templates) {
    const doc = buildLetterDocx(content, { template, theme: cv.layout?.theme, title: "Lettre de motivation", locale: "fr" });
    const buf = await Packer.toBuffer(doc);
    const text = (await extractDocxText(new Uint8Array(buf).buffer)).replace(/\s+/g, " ");
    for (const e of expected) assert.ok(text.includes(e), `DOCX (${template}) contains: ${e}`);
    console.log(`DOCX ${template}: ${buf.length} bytes, OK`);

    // Le PDF (même source de textes) reste identique après la mise en commun.
    const pdfEl = React.createElement(CoverLetterTemplate, {
      data: { ...letter, template },
      personalInfo: cv.personalInfo,
      labels: { ...labels, documentTitle: "Lettre de motivation" },
      theme: cv.layout?.theme,
    }) as unknown as React.ReactElement<DocumentProps>;
    const pdf = await renderToBuffer(pdfEl);
    const pdfText = (await extractText(new Uint8Array(pdf), { mergePages: true })).text.replace(/\s+/g, " ");
    for (const e of expected) assert.ok(pdfText.includes(e), `PDF (${template}) contains: ${e}`);
    console.log(`PDF ${template}: OK`);
  }

  // Signature : une image PNG 1×1 doit être intégrée au document.
  const png = Uint8Array.from(
    atob("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg=="),
    (c) => c.charCodeAt(0),
  );
  const withSig = await Packer.toBuffer(
    buildLetterDocx(content, { title: "Lettre", locale: "fr", signature: { data: png, type: "png", width: 300, height: 100 } }),
  );
  assert.ok(withSig.includes(Buffer.from("word/media/")), "signature image embedded");
  console.log("DOCX with signature: OK");
  console.log("TXT:\n" + txt);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
