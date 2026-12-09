import assert from "node:assert/strict";
import React from "react";
import { renderToBuffer, type DocumentProps } from "@react-pdf/renderer";
import CVTemplateCanadian from "../src/components/cv/CVTemplateCanadian";
import { mockCV } from "../src/lib/mock-cv";
import { TEMPLATES } from "../src/lib/cv-templates";
import { readPdfPages, type PdfPageItems } from "../src/lib/cv-import/pdf-layout";
import { analyzePdfText, streamText } from "../src/lib/ats/pdf-check";
import type { CVData } from "../src/types/cv";

async function readExport(data: CVData): Promise<{ pages: PdfPageItems[]; links: string[] }> {
  const element = React.createElement(CVTemplateCanadian, { data, collection: true }) as React.ReactElement<DocumentProps>;
  return readPdfPages(new Uint8Array(await renderToBuffer(element)));
}

/** One text item per string, laid out top to bottom (synthetic PDF page). */
function fakePage(lines: Array<string | [string, number]>, width = 595): PdfPageItems {
  return {
    width,
    items: lines.map((l, i) => {
      const [str, x] = typeof l === "string" ? [l, 40] : l;
      return { str, x, y: 800 - i * 14, width: str.length * 5, size: 10, eol: true };
    }),
  };
}

async function main() {
  // Every template, both CV languages: the exported PDF passes its own check.
  for (const { id } of TEMPLATES) {
    for (const language of ["fr", "en"] as const) {
      const data = mockCV(id, language);
      const { pages, links } = await readExport(data);
      const report = analyzePdfText(pages, data, links);
      const errors = report.issues.filter((i) => i.severity === "error");
      assert.deepEqual(errors, [], `${id}/${language}: ${JSON.stringify(errors)}`);
      assert.ok(report.contacts.length >= 2, `${id}/${language}: contacts expected`);
      assert.equal(report.coverage.found, report.coverage.total, `${id}/${language}: ${JSON.stringify(report.issues)}`);
      assert.ok(report.text.includes(data.personalInfo.email), `${id}/${language}: email in text`);
      // Every contact is readable in the text, LinkedIn and portfolio included
      // (full address, not only in the clickable link): no problem at all.
      for (const c of report.contacts) assert.equal(c.status, "found", `${id}/${language}: ${c.field} ${c.status}`);
      assert.ok(report.contacts.some((c) => c.field === "linkedin"), `${id}/${language}: linkedin expected`);
      assert.deepEqual(report.issues, [], `${id}/${language}: ${JSON.stringify(report.issues)}`);
      console.log(id, language, report.pageCount, "pages, no issue");
    }
  }

  const data = mockCV("sillage", "en");
  const pi = data.personalInfo;
  const job = data.experiences[0];

  // Missing contact, hyphenated title kept, letters spread, unmapped glyph.
  const broken = analyzePdfText(
    [fakePage([pi.name, pi.phone, "J A N E", job.title, job.org, job.date, "�"])],
    data,
  );
  const ids = broken.issues.map((i) => i.id);
  for (const id of ["contact_missing", "spaced_letters", "garbled", "heading_missing", "content_missing"] as const) {
    assert.ok(ids.includes(id), `synthetic: ${id} expected, got ${ids}`);
  }
  assert.equal(broken.issues[0].severity, "error");
  assert.equal(broken.contacts.find((c) => c.field === "email")?.status, "missing");
  assert.equal(broken.contacts.find((c) => c.field === "phone")?.status, "found");

  // An email broken by a space is "split", not "found".
  const [user, domain] = pi.email.split("@");
  const split = analyzePdfText([fakePage([pi.name, `${user}@ ${domain}`, job.title, job.org, job.date])], data);
  assert.equal(split.contacts.find((c) => c.field === "email")?.status, "split");

  // No text layer (scan).
  const scan = analyzePdfText([{ width: 595, items: [] }], data);
  assert.deepEqual(scan.issues.map((i) => i.id), ["no_text"]);

  // Jobs in reverse order and a date far from its job.
  if (data.experiences.length >= 2) {
    const [a, b] = data.experiences;
    const filler = Array.from({ length: 30 }, (_, i) => `Filler line number ${i} with some words`);
    const order = analyzePdfText([fakePage([b.title, b.org, b.date, a.title, a.org, ...filler, a.date])], data);
    const found = order.issues.map((i) => i.id);
    assert.ok(found.includes("order_mismatch"), `order: ${found}`);
    assert.ok(found.includes("date_detached"), `date: ${found}`);
  }

  // The organisation also named in the summary: its job entry, next to its
  // dates, is the one checked (no false "detached date").
  {
    const filler = Array.from({ length: 30 }, (_, i) => `Summary sentence ${i} mentioning ${job.org} once`).slice(0, 1)
      .concat(Array.from({ length: 30 }, (_, i) => `Filler line number ${i} with some words`));
    const mentioned = analyzePdfText([fakePage([pi.name, pi.email, ...filler, `${job.title} — ${job.org} ${job.date}`])], data);
    assert.ok(!mentioned.issues.some((i) => i.id === "date_detached" || i.id === "order_mismatch"), JSON.stringify(mentioned.issues));
  }

  // Stream reading: same-line fragments joined, EOL respected.
  assert.equal(
    streamText([
      { str: "Jane", x: 10, y: 100, width: 20, size: 10 },
      { str: "Doe", x: 34, y: 100, width: 15, size: 10, eol: true },
      { str: "", x: 0, y: 0, width: 0, size: 10, eol: true },
      { str: "Paris", x: 10, y: 86, width: 25, size: 10 },
    ]),
    "Jane Doe\nParis",
  );

  // Two columns side by side: flagged, and the line-by-line reading is given.
  const side = Array.from({ length: 10 }, (_, i) => ({ str: `Skill entry number ${i}`, x: 40, y: 760 - i * 14, width: 110, size: 10, eol: true }));
  const main = Array.from({ length: 10 }, (_, i) => ({ str: `Main column sentence ${i} about work`, x: 300, y: 760 - i * 14, width: 200, size: 10, eol: true }));
  const columns = analyzePdfText([{ width: 595, items: [...side, ...main] }], data);
  assert.deepEqual(columns.columnPages, [1]);
  assert.ok(columns.issues.some((i) => i.id === "columns"));
  assert.match(columns.rowText ?? "", /^Skill entry number 0\W+Main column sentence 0/);
  assert.ok(columns.text.startsWith("Skill entry number 0\nSkill entry number 1"));

  console.log("PDF ATS check OK");
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
