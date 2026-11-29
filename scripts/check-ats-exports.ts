import assert from "node:assert/strict";
import React from "react";
import { renderToBuffer, type DocumentProps } from "@react-pdf/renderer";
import { extractText } from "unpdf";
import CVTemplateCanadian from "../src/components/cv/CVTemplateCanadian";
import { mockCV } from "../src/lib/mock-cv";
import { getTemplateEngine, TEMPLATES } from "../src/lib/cv-templates";
import { cvToDocxBuffer } from "../src/lib/cv-docx";
import { extractDocxText } from "../src/lib/cv-import/docx-text";
import { switchCVTemplate } from "../src/lib/cv-layout";

async function checkExports() {
  for (const { id } of TEMPLATES) {
    assert.equal(getTemplateEngine(id), "canadian");
    for (const language of ["fr", "en"] as const) {
      for (const long of [false, true]) {
        const data = mockCV(id, language);
        const first = data.experiences[0];
        data.experiences = Array.from({ length: long ? 18 : 1 }, (_, i) => ({
          ...first, org: `Studio ${100 + i}`, date: String(2025 - i), bullets: first.bullets.slice(0, 2),
        }));
        data.customSections = [{ id: "award", title: "Distinctions", content: "Prix Solaire" }];
        data.layout!.pages[0].main.push("custom_award");
        const element = React.createElement(CVTemplateCanadian, { data, collection: true }) as React.ReactElement<DocumentProps>;
        const pdf = await extractText(new Uint8Array(await renderToBuffer(element)), { mergePages: true });
        assert.ok(long ? pdf.totalPages > 1 : pdf.totalPages === 1, id + " pagination");
        const word = await extractDocxText(await cvToDocxBuffer(data));
        for (const raw of [pdf.text, word]) {
          const text = raw.replace(/\s+/g, " ");
          for (const value of [data.personalInfo.name, data.personalInfo.email, data.personalInfo.techLine, data.personalInfo.portfolio!, "Prix Solaire"]) {
            assert.ok(text.includes(value), id + " missing " + value);
          }
          let previous = text.indexOf(data.personalInfo.email);
          for (const job of data.experiences) {
            const index = text.indexOf(job.org);
            assert.ok(index > previous && text.slice(index, index + 50).includes(job.date), id + " job " + job.org);
            previous = index;
          }
          const education = text.indexOf(data.education[0].institution);
          assert.ok(education >= 0 && (id === "aurore" ? education < previous : education > previous));
        }
        console.log(id, language, pdf.totalPages, "PDF + DOCX OK");
      }
    }
  }
  // A single visible line near the foot of the canvas must remain on that page.
  const nearBottom = mockCV("sillage", "fr");
  nearBottom.layout = {
    ...nearBottom.layout,
    pages: [{ main: ["interests"], sidebar: [] }],
    absolutePositions: {
      title_interests: { x: 24, y: 780, w: 545 },
      content_interests: { x: 24, y: 800, w: 545 },
    },
  };
  const document = React.createElement(CVTemplateCanadian, { data: nearBottom, collection: true }) as React.ReactElement<DocumentProps>;
  const bottom = await extractText(new Uint8Array(await renderToBuffer(document)), { mergePages: true });
  assert.equal(bottom.totalPages, 1);
  assert.ok(bottom.text.includes("Cuisine"));

  const legacy = mockCV("modern");
  const before = JSON.stringify(legacy);
  const converted = switchCVTemplate(legacy, "modern", "sillage");
  assert.equal(JSON.stringify(legacy), before);
  assert.deepEqual(converted.layout!.pages[0].sidebar, []);
  assert.ok(converted.layout!.pages[0].main.includes("languages"));
}

checkExports().catch(error => { console.error(error); process.exitCode = 1; });
