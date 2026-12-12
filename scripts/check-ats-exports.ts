import assert from "node:assert/strict";
import React from "react";
import { renderToBuffer, type DocumentProps } from "@react-pdf/renderer";
import { extractText } from "unpdf";
import CVTemplateCanadian from "../src/components/cv/CVTemplateCanadian";
import { autoFitTheme } from "../src/lib/cv-auto-fit";
import { fromHsl, toHsl, contrastRatio, normalizeColor, palettes, recentWith } from "../src/lib/cv-colors";
import { mockCV } from "../src/lib/mock-cv";
import { getTemplateEngine, TEMPLATES } from "../src/lib/cv-templates";
import { cvToDocxBuffer } from "../src/lib/cv-docx";
import { extractDocxText } from "../src/lib/cv-import/docx-text";
import { computePaginatedFlow, switchCVTemplate } from "../src/lib/cv-layout";

async function checkExports() {
  for (const palette of palettes) {
    assert.ok(contrastRatio(palette.primaryColor, palette.pageBg) >= 4.5);
    assert.ok(contrastRatio(palette.textColor, palette.pageBg) >= 4.5);
  }
  for (const hex of ["#000000", "#ffffff", "#ababab", "#ff0000", "#00ff00", "#0000ff", "#92500d", "#d41767"]) {
    assert.equal(fromHsl(toHsl(hex)), hex);
  }
  assert.equal(normalizeColor(" F0a "), "#ff00aa");
  assert.equal(normalizeColor("bad-input"), null);
  assert.deepEqual(recentWith({ recentColors: ["#FF0000", "#333"] }, "#f00"), ["#ff0000", "#333333"]);

  const sample = mockCV("sillage", "fr");
  const fitAt = (height: number) => autoFitTheme("sillage", sample, () => height, () => null);
  assert.equal(fitAt(10), null);
  assert.equal(fitAt(120), null);
  const trials = Array.from({ length: 45 }, (_, i) => fitAt(10 + i));
  assert.ok(trials.some(theme => theme && theme.lineHeight! < 1.15 && !theme.fontSize));
  assert.ok(trials.some(theme => theme?.fontSize && theme.fontSize >= 9));
  sample.layout!.pendingBlockState = { title_experience: { breakBefore: true } };
  assert.ok(trials.every((_, i) => !fitAt(10 + i)));
  sample.layout!.theme!.primaryColor = "#123456";
  assert.equal(switchCVTemplate(sample, "sillage", "cap").layout!.theme!.primaryColor, "#123456");

  for (const { id } of TEMPLATES) {
    assert.equal(getTemplateEngine(id), "canadian");
    for (const language of ["fr", "en"] as const) {
      for (const long of [false, true]) {
        const data = mockCV(id, language);
        assert.deepEqual(data.layout!.pages[0].sidebar, []);
        const sections = data.layout!.pages[0].main;
        if (id === "prisme") assert.ok(sections.indexOf("skills") < sections.indexOf("experience"));
        if (id === "cap") assert.equal(sections[0], "experience");
        if (id === "plume") assert.ok(sections.indexOf("projects") < sections.indexOf("experience"));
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

  // A dense imported page must keep its last section in both canvas and PDF.
  const imported = mockCV("sillage", "en");
  const measure = (id: string) => id.startsWith("experience_") ? 320 : 32;
  assert.ok(computePaginatedFlow("sillage", imported, measure).pageCount > 1);
  const fit = computePaginatedFlow("sillage", imported, measure, true);
  assert.equal(fit.pageCount, 1);
  for (const [id, pos] of Object.entries(fit.positions)) {
    assert.ok(pos.y + measure(id) * (pos.contentScale ?? 1) < 842, id);
  }
  imported.layout!.absolutePositions = fit.positions;
  const fittedDoc = React.createElement(CVTemplateCanadian, { data: imported, collection: true }) as React.ReactElement<DocumentProps>;
  const fitted = await extractText(new Uint8Array(await renderToBuffer(fittedDoc)), { mergePages: true });
  assert.equal(fitted.totalPages, 1);
  assert.ok(fitted.text.includes(imported.education[0].institution));
  assert.ok(fitted.text.includes(imported.experiences.at(-1)!.org));

  const legacy = mockCV("modern");
  const before = JSON.stringify(legacy);
  const converted = switchCVTemplate(legacy, "modern", "sillage");
  assert.equal(JSON.stringify(legacy), before);
  assert.deepEqual(converted.layout!.pages[0].sidebar, []);
  assert.ok(converted.layout!.pages[0].main.includes("languages"));
}

checkExports().catch(error => { console.error(error); process.exitCode = 1; });
