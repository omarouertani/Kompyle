import assert from "node:assert/strict";
import { resolve } from "node:path";
import { createWorker, OEM, PSM, type Page } from "tesseract.js";
import { crc32, deflateRawSync } from "node:zlib";
import { detectKind, extractCvText } from "../src/lib/cv-import/extract-text";
import { flattenShadows } from "../src/lib/cv-import/images";
import { readSources, combine, readingAngle, recognized } from "../src/lib/cv-import/scan";
import { markupText, rtfText } from "../src/lib/cv-import/formats";
import { parseCvTextLocally } from "../src/lib/cv-import/local-parser";

// One compressed XML entry, with a central directory like a Writer archive.
function odt(xml: string) {
  const name = Buffer.from("content.xml");
  const raw = Buffer.from(xml);
  const data = deflateRawSync(raw);
  const local = Buffer.alloc(30);
  local.writeUInt32LE(0x04034b50);
  local.writeUInt16LE(20, 4);
  local.writeUInt16LE(8, 8);
  local.writeUInt32LE(crc32(raw), 14);
  local.writeUInt32LE(data.length, 18);
  local.writeUInt32LE(raw.length, 22);
  local.writeUInt16LE(name.length, 26);
  const central = Buffer.alloc(46);
  central.writeUInt32LE(0x02014b50);
  local.copy(central, 6, 4, 30);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50);
  end.writeUInt16LE(1, 8);
  end.writeUInt16LE(1, 10);
  end.writeUInt32LE(central.length + name.length, 12);
  end.writeUInt32LE(local.length + name.length + data.length, 16);
  return new File([Buffer.concat([local, name, data, central, name, end])], "jane.odt");
}

function checkScanRegressions() {
  const width = 768, height = 160;
  const gray = Uint8Array.from({ length: width * height }, (_, i) => {
    const x = i % width, y = Math.floor(i / width);
    const paper = 80 + x / 5;
    return y >= 70 && y < 80 ? paper / 4 : paper;
  });
  flattenShadows(gray, width, height);
  assert.ok(gray[30 * width + 60] > 235 && gray[30 * width + 690] > 235, "uneven lighting");
  assert.ok(gray[72 * width + 60] < 80 && gray[72 * width + 690] < 80, "preserve dark strokes");

  // A repeated space in a paragraph must not split every line into two columns.
  const sentences = Array.from({ length: 12 }, (_, i) =>
    "Designed software for project " + (10 + i) + " and wrote automated tests.");
  const lines = sentences.map((text, index) => {
    const y0 = index * 22;
    let x = 0;
    const words = text.split(" ").map(word => {
      const x0 = x;
      x += word.length * 7 + 5;
      return { text: word, confidence: 95, bbox: { x0, x1: x - 5, y0, y1: y0 + 15 } };
    });
    return { text, words, bbox: { x0: 0, x1: x, y0, y1: y0 + 15 } };
  });
  const page = { confidence: 95, text: "", blocks: [{ paragraphs: [{ lines }] }] } as unknown as Page;
  assert.deepEqual(recognized(page, 480).text.split("\n"), sentences);

  const employers = ["Mercury", "Venus", "Earth", "Mars", "Jupiter", "Saturn", "Neptune", "Pluto", "Apollo", "Orion", "Europa", "Titan"];
  const jobs = employers.map((name, i) => [
    "Developer at " + name + " Labs", (2010+i) + " - " + (2011+i),
    "Created product dashboards.", "Automated tests with TypeScript.",
  ].join("\n\n"));
  const text = ["Jane Doe", "Software Developer", "jane@example.com", "EXPERIENCE", ...jobs].join("\n\n");
  const { cv } = parseCvTextLocally(text);
  assert.equal(cv.experiences.length, 12);
  const row = "+33 6 39 98 00 00 - jane@example.com - linkedin.com/in/jane-doe jane.example.com Sampletown, France";
  const { personalInfo } = parseCvTextLocally(text.replace("jane@example.com", row)).cv;
  assert.equal(personalInfo.email, "jane@example.com");
  assert.equal(personalInfo.linkedin, "linkedin.com/in/jane-doe");
  assert.equal(personalInfo.portfolio, "jane.example.com");
  assert.equal(personalInfo.location, "Sampletown, France");
  cv.experiences.forEach((entry, i) => {
    assert.equal(entry.title, "Developer");
    assert.equal(entry.org, employers[i] + " Labs");
    assert.equal(entry.date, (2010+i) + " - " + (2011+i));
    assert.equal(entry.bullets.at(-1), "Automated tests with TypeScript.");
  });
  console.log("✓ OCR shadows, reading order and twelve consecutive experience entries");
}

export async function checkAdvancedImport() {
  checkScanRegressions();
  for (const [x, y, expected] of [[60, 0, 0], [0, 60, 270], [0, -60, 90], [-60, 0, 180]]) {
    const words = [{ bbox: { x0: 100, y0: 100 } }, { bbox: { x0: 100 + x, y0: 100 + y } }];
    assert.equal(readingAngle([{ words }]), expected);
  }
  const lines = ["Jane Doe", "Senior Developer", "jane@example.com", "Skills", "SQL, JavaScript"];
  const writer = odt("<office:text>" + lines.map(line => "<text:p>" + line + "</text:p>").join("") + "</office:text>");
  assert.equal((await extractCvText(writer)).text, lines.join("\n"));
  assert.equal(markupText('<head><title>ignore</title></head><p>Jane &amp; Co</p><script>ignore</script><img src="https://example.com">').trim(), "Jane & Co");
  assert.equal(rtfText("{\\rtf1{\\fonttbl skip}Jane\\par Caf\\'e9 \\u233?}"), "Jane\nCafé é");
  const resume = new File([JSON.stringify({
    basics: { name: lines[0], label: lines[1], email: lines[2] },
    work: [{ name: "Example Labs", position: "Developer", startDate: "2020", endDate: "2025", highlights: ["Built a dashboard."] }],
    skills: [{ name: "Data", keywords: ["SQL", "JavaScript"] }],
  })], "cv.json");
  const source = await extractCvText(resume);
  assert.match(source.text, /2020 – 2025/);
  const { cv } = parseCvTextLocally(source.text);
  assert.equal(cv.personalInfo.email, lines[2]);
  assert.equal(cv.experiences.length, 1);
  const image = new File([""], "photo.JPG");
  for (const ext of ["jpg","jpeg","png","webp","tiff","tif","heic","heif"])
    assert.equal(detectKind({ name: "cv." + ext, type: "" }), "image");
  const read = (files: File[]) => readSources(files, new AbortController().signal, () => {});
  await assert.rejects(read([image, writer]), { code: "batch" });
  await assert.rejects(read(Array(13).fill(image)), { code: "pages" });
  const doc = await read([writer]);
  assert.equal(combine(doc, [{ text: "B" }, { text: "A" }]).text, "B\n\nA");
  // Load the same compressed models as the browser, without a network or local cache.
  const worker = await createWorker(["fra", "eng"], OEM.LSTM_ONLY, {
    langPath: resolve("public/ocr"), cacheMethod: "none",
  });
  try {
    await worker.setParameters({ tessedit_pageseg_mode: PSM.AUTO, user_defined_dpi: "250" });
    const { data } = await worker.recognize(resolve("scripts/fixtures/jane-scan.png"));
    assert.match(data.text, /Jane Doe/);
    assert.match(data.text, /jane@example\.com/i);
    assert.match(data.text, /Développeuse/i);
    assert.match(data.text, /2020\s*[-–]\s*2025/);
    assert.match(data.text, /JavaScript/);
    console.log("✓ offline OCR with French and English models");
  } finally {
    await worker.terminate();
  }
  console.log("✓ ODT, HTML, RTF, JSON Resume, images, page order and limits");
}
