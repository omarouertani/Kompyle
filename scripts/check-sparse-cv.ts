/**
 * Candidates with little or no professional experience (first internship,
 * projects only, volunteering only, self-taught, no skills section) and an
 * experienced control, end to end with a SIMULATED AI provider (fake `fetch`,
 * no network, no real key) and a throw-away local database:
 *   file / pasted text → /api/import-cv → review → apply → save / reopen →
 *   /api/translate-cv, /api/ats-check, /api/adapt-cv, /api/refine-cv,
 *   /api/generate-cover-letter, /api/refine-cover-letter, /api/render-pdf.
 * Asserts that every action succeeds and that no experience, date or duration
 * is invented. Fictional data only.
 *
 *   npm run sparse-cv:check
 */
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import React from "react";
import { Document, Page, Text, View, renderToBuffer } from "@react-pdf/renderer";
import { NextRequest } from "next/server";
import { FALLBACK_MODELS } from "../src/lib/ai-models";
import { resetModelCooldowns } from "../src/lib/ai-orchestrator";
import { importedCvSchema, isEmptyImport, normalizeImportedCV, type ImportCVResponse } from "../src/lib/cv-import/schema";
import { applyImportedCV } from "../src/lib/cv-import/apply";
import { ExtractError, extractCvText, finalizeText } from "../src/lib/cv-import/extract-text";
import { MAX_IMPORT_FILE_BYTES } from "../src/lib/cv-import/limits";
import { emptiedSections, resumeSchema } from "../src/schemas/resumeSchema";
import { mockCV } from "../src/lib/mock-cv";
import type { ATSCheckResponse, AdaptCVResponse, CVData, GenerateCoverLetterResponse } from "../src/types/cv";
import * as F from "./fixtures/zero-experience";

// Throw-away database (never the user's data).
const DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), "kompyle-sparse-"));
process.env.KOMPYLE_DATA_DIR = DATA_DIR;
delete process.env.DATABASE_URL;

let passed = 0;
async function test(name: string, fn: () => void | Promise<void>) {
  await fn();
  passed++;
  console.log(`✓ ${name}`);
}

const h = React.createElement;
const pdf = async (lines: string[]) => {
  const doc = h(Document, null, h(Page, { size: "A4", style: { padding: 36, fontSize: 11 } }, lines.length ? lines.map((l, i) => h(Text, { key: i }, l)) : h(View, { style: { width: 300, height: 400, backgroundColor: "#888" } })));
  return new Uint8Array(await renderToBuffer(doc as React.ReactElement<React.ComponentProps<typeof Document>>));
};
const file = (bytes: Uint8Array | string, name: string, type: string) => new File([typeof bytes === "string" ? bytes : new Uint8Array(bytes)], name, { type });
const extractCode = async (p: Promise<unknown>) => p.then(() => "ok", (e) => (e instanceof ExtractError ? e.code : `unexpected:${e}`));

/** Every date or duration in a text (years, "N months", "N ans"…). */
const durations = (s: string) => s.match(/\b\d+\s*(?:\+\s*)?(?:years?|ans?|années?|months?|mois)\b/gi) ?? [];

async function main() {
  // ─── 1. Shared validation and import acceptance (no AI) ──────────────────
  await test("regression: Jane Doe student with experiences: [] passes resumeSchema", () => {
    const cv = normalizeImportedCV(importedCvSchema.parse(F.STUDENT_FR.ai));
    assert.equal(cv.experiences.length, 0);
    assert.equal(isEmptyImport(cv), false);
    const r = resumeSchema.safeParse(cv);
    assert.ok(r.success, r.success ? "" : JSON.stringify(r.error.issues));
  });
  for (const f of F.SPARSE_FIXTURES) {
    await test(`import boundary: ${f.id} is a CV and validates`, () => {
      const cv = normalizeImportedCV(importedCvSchema.parse(f.ai));
      assert.equal(isEmptyImport(cv), false);
      assert.ok(resumeSchema.safeParse(cv).success);
    });
  }
  await test("import boundary: null / omitted sections become []", () => {
    const cv = normalizeImportedCV(importedCvSchema.parse(F.STUDENT_EN_NULLS.ai));
    assert.deepEqual([cv.experiences, cv.projects, cv.customSections, cv.spokenLanguages], [[], [], [], []]);
  });
  await test("import boundary: unrelated and placeholder-only extractions are not a CV", () => {
    assert.ok(isEmptyImport(normalizeImportedCV(importedCvSchema.parse(F.UNRELATED_EN.ai))));
    assert.ok(isEmptyImport(normalizeImportedCV(importedCvSchema.parse(F.PLACEHOLDER_EN.ai))));
    // Contact details alone are not CV content either.
    assert.ok(isEmptyImport(normalizeImportedCV(importedCvSchema.parse({ personalInfo: { name: "Jane Doe", email: "jane.doe@example.com" } }))));
  });
  await test("schema still validates the shape of entries that are present", () => {
    const bad = { ...normalizeImportedCV(importedCvSchema.parse(F.EXPERIENCED_FR.ai)), experiences: [{ title: 1, org: "x", date: "", bullets: "nope" }] };
    assert.equal(resumeSchema.safeParse(bad).success, false);
  });

  // ─── 2. Reading the file / pasted text ───────────────────────────────────
  const shortCv = "Jane Doe\njane.doe@example.com\nBTS SIO — Lycée Exemple\nSQL, Python";
  await test("text: a short but useful CV is accepted (paste and .txt)", async () => {
    assert.equal(finalizeText(shortCv, "paste").kind, "paste");
    assert.equal(await extractCode(extractCvText(file(shortCv, "cv.txt", "text/plain"))), "ok");
  });
  await test("text: empty or too-short input → empty", async () => {
    assert.equal(await extractCode(Promise.resolve().then(() => finalizeText("   ", "paste"))), "empty");
    assert.equal(await extractCode(extractCvText(file("Jane Doe", "cv.txt", "text/plain"))), "empty");
  });
  await test("pdf: a short readable PDF is read, not reported as a scan", async () => {
    const bytes = await pdf(["Jane Doe", "jane.doe@example.com", "BTS SIO — Lycée Exemple", "SQL, Python"]);
    assert.equal(await extractCode(extractCvText(file(bytes, "cv.pdf", "application/pdf"))), "ok");
  });
  await test("pdf: an image-only PDF → scanned; corrupt → read_failed; .odt → unsupported; > 10 MB → too_large", async () => {
    assert.equal(await extractCode(extractCvText(file(await pdf([]), "scan.pdf", "application/pdf"))), "scanned");
    assert.equal(await extractCode(extractCvText(file("%PDF-1.4 not really a pdf", "broken.pdf", "application/pdf"))), "read_failed");
    assert.equal(await extractCode(extractCvText(file("x", "cv.odt", "application/vnd.oasis.opendocument.text"))), "unsupported");
    assert.equal(await extractCode(extractCvText(file(new Uint8Array(MAX_IMPORT_FILE_BYTES + 1), "big.txt", "text/plain"))), "too_large");
  });

  // ─── 3. Routes with a simulated provider ─────────────────────────────────
  type Behaviour = (prompt: string) => string;
  let behaviour: Behaviour = () => "{}";
  const prompts: string[] = [];
  globalThis.fetch = (async (_input: string | URL | Request, init?: RequestInit) => {
    const body = JSON.parse(String(init?.body ?? "{}"));
    const prompt = (body.messages ?? []).map((m: { content: string }) => m.content).join("\n");
    prompts.push(prompt);
    return new Response(JSON.stringify({ choices: [{ message: { content: behaviour(prompt) } }] }), { status: 200, headers: { "Content-Type": "application/json" } });
  }) as typeof fetch;
  const ai = { provider: "groq", model: FALLBACK_MODELS.groq[0], apiKey: "test-key" };
  let ip = 0;
  const call = async (handler: (r: NextRequest) => Promise<Response>, url: string, payload: unknown) => {
    resetModelCooldowns();
    const res = await handler(new NextRequest(`http://localhost${url}`, { method: "POST", body: JSON.stringify(payload), headers: { "x-forwarded-for": `10.1.0.${++ip}` } }));
    const type = res.headers.get("content-type") ?? "";
    return { status: res.status, json: (type.includes("json") ? await res.json() : {}) as Record<string, unknown>, bytes: type.includes("pdf") ? (await res.arrayBuffer()).byteLength : 0 };
  };

  const { POST: importPOST } = await import("../src/app/api/import-cv/route");
  const { POST: translatePOST } = await import("../src/app/api/translate-cv/route");
  const { POST: atsPOST } = await import("../src/app/api/ats-check/route");
  const { POST: adaptPOST } = await import("../src/app/api/adapt-cv/route");
  const { POST: refinePOST } = await import("../src/app/api/refine-cv/route");
  const { POST: letterPOST } = await import("../src/app/api/generate-cover-letter/route");
  const { POST: refineLetterPOST } = await import("../src/app/api/refine-cover-letter/route");
  const { POST: pdfPOST } = await import("../src/app/api/render-pdf/route");
  const { POST: profilesPOST } = await import("../src/app/api/cv-profiles/route");
  const { GET: profileGET } = await import("../src/app/api/cv-profiles/[id]/route");

  const importFixture = async (f: F.Fixture) => {
    behaviour = () => JSON.stringify(f.ai);
    return call(importPOST, "/api/import-cv", { text: f.text, ...ai });
  };

  const imported = new Map<string, ImportCVResponse>();
  for (const f of F.SPARSE_FIXTURES) {
    await test(`import route: ${f.id} reaches review with no invented experience`, async () => {
      const { status, json } = await importFixture(f);
      assert.equal(status, 200, JSON.stringify(json));
      const res = json as unknown as ImportCVResponse;
      const expected = ((f.ai.experiences as unknown[] | null) ?? []).length;
      assert.equal(res.cv.experiences.length, expected);
      if (expected === 0) assert.ok(res.warnings.includes("no_experience"));
      imported.set(f.id, res);
    });
  }
  await test("import route: an objective (\"seeking an internship\") stays in the summary", () => {
    const cv = imported.get("student-en-nulls")!.cv;
    assert.equal(cv.experiences.length, 0);
    assert.match(cv.personalInfo.summary, /internship/);
  });
  await test("import route: a completed internship survives import", () => {
    const e = imported.get("completed-internship-en")!.cv.experiences;
    assert.equal(e.length, 1);
    assert.equal(e[0].title, "Data Analyst Intern");
    assert.equal(e[0].date, "Jun 2025 – Aug 2025");
  });
  await test("import route: the prompt separates objectives from held positions", () => {
    assert.ok(prompts.some((p) => p.includes("is an objective → summary, never an experience")));
  });
  await test("import route: unrelated text and placeholder template → 422 not_a_cv", async () => {
    for (const f of [F.UNRELATED_EN, F.PLACEHOLDER_EN]) {
      const { status, json } = await importFixture(f);
      assert.equal(status, 422);
      assert.equal(json.error, "not_a_cv");
    }
  });
  await test("import route: useful short text passes the server gate; empty text does not", async () => {
    behaviour = () => JSON.stringify(F.NO_SKILLS_FR.ai);
    assert.equal((await call(importPOST, "/api/import-cv", { text: shortCv, ...ai })).status, 200);
    assert.equal((await call(importPOST, "/api/import-cv", { text: "Jane", ...ai })).json.error, "too_short");
  });

  // Review → apply → save → reopen (sample CV replaced, layout kept).
  const sample = mockCV("sillage", "fr");
  const student = applyImportedCV(sample, imported.get("student-fr")!.cv);
  await test("apply: the student CV replaces the sample with experiences: []", () => {
    assert.equal(student.experiences.length, 0);
    assert.equal(student.personalInfo.name, "Jane Doe");
    assert.ok(resumeSchema.safeParse(student).success);
  });
  await test("save / reopen: experiences: [] is stored and read back", async () => {
    const created = await call(profilesPOST, "/api/cv-profiles", { slug: "jane-doe-stage", name: "Jane Doe — stage", locale: "fr", cv_data: student });
    assert.equal(created.status, 201, JSON.stringify(created.json));
    const id = String(created.json.id);
    const res = await profileGET(new NextRequest(`http://localhost/api/cv-profiles/${id}`), { params: Promise.resolve({ id }) });
    const row = (await res.json()) as { cv_data: CVData };
    const back = typeof row.cv_data === "string" ? (JSON.parse(row.cv_data) as CVData) : row.cv_data;
    assert.deepEqual(back.experiences, []);
    assert.equal(back.education[0].degree, "Licence Informatique");
  });

  // Translation keeps experiences: [] even if the model invents a position.
  await test("translate: experiences: [] stays empty (model adding a job is ignored)", async () => {
    const cv = imported.get("student-fr")!.cv;
    behaviour = () => JSON.stringify({ ...F.STUDENT_FR.ai, personalInfo: { ...(F.STUDENT_FR.ai.personalInfo as object), summary: "Seeking a 2-month data analysis internship from June 2027." }, experiences: [{ title: "Data Analyst Intern", org: "Example Corp", date: "2026", bullets: ["Did analysis."] }] });
    const { status, json } = await call(translatePOST, "/api/translate-cv", { cv, target: "en", ...ai });
    assert.equal(status, 200, JSON.stringify(json));
    assert.deepEqual((json.cv as CVData).experiences, []);
  });
  await test("translate: a real experience is kept", async () => {
    const cv = imported.get("completed-internship-en")!.cv;
    behaviour = () => JSON.stringify({ ...F.COMPLETED_INTERNSHIP_EN.ai, experiences: [{ title: "Stagiaire analyste de données", org: "Fictional Corp", date: "juin 2025 – août 2025", bullets: ["Nettoyé des données de vente avec SQL."] }] });
    const { json } = await call(translatePOST, "/api/translate-cv", { cv, target: "fr", ...ai });
    assert.equal((json.cv as CVData).experiences.length, 1);
  });

  // ATS (deterministic engine: no key → no AI call).
  const JD_ENTRY = "Stage Data Analyst (H/F) — 2 mois. Profil : étudiant(e) en informatique ou statistiques. Compétences : SQL, Python, Excel. Débutants bienvenus.";
  const JD_EMPLOYED = "Data Analyst confirmé (H/F). Expérience professionnelle de 3 ans minimum requise en analyse de données. Compétences : SQL, Python, Power BI.";
  await test("ATS: entry-level posting → usable assessment for the student", async () => {
    const { status, json } = await call(atsPOST, "/api/ats-check", { jobDescription: JD_ENTRY, cvData: student, provider: "groq" });
    const data = json as unknown as ATSCheckResponse;
    assert.equal(status, 200, JSON.stringify(json));
    assert.ok(data.hybrid.scores.deterministic !== null);
    assert.ok(data.hybrid.requirements.some((r) => r.name.toLowerCase() === "sql" && r.status === "matched"));
    assert.ok(!data.hybrid.requirements.some((r) => r.category === "experience" && r.status === "missing"));
  });
  await test("ATS: a posting that requires prior employment reports a genuine gap", async () => {
    const { status, json } = await call(atsPOST, "/api/ats-check", { jobDescription: JD_EMPLOYED, cvData: student, provider: "groq" });
    const data = json as unknown as ATSCheckResponse;
    assert.equal(status, 200);
    assert.ok(data.hybrid.requirements.some((r) => r.category === "experience" && r.status === "missing"), JSON.stringify(data.hybrid.requirements.map((r) => [r.category, r.name, r.status])));
  });

  // Adaptation: the student CV is accepted; an invented duration is removed.
  await test("adapt-cv: student CV accepted, no experience or duration invented", async () => {
    behaviour = (prompt) => {
      assert.ok(prompt.includes("NO POSITIONS"), "the prompt warns that the CV has no position");
      const cv = JSON.parse(JSON.stringify(student)) as CVData;
      delete (cv as Partial<CVData>).layout;
      cv.personalInfo.summary = "Étudiante avec 2 ans d'expérience en analyse de données, à la recherche d'un stage. SQL, Python.";
      return JSON.stringify(cv);
    };
    const { status, json } = await call(adaptPOST, "/api/adapt-cv", { jobDescription: JD_ENTRY, cvData: student, ...ai });
    const data = json as unknown as AdaptCVResponse;
    assert.equal(status, 200, JSON.stringify(json));
    assert.deepEqual(data.adaptedCV.experiences, []);
    assert.deepEqual(durations(data.adaptedCV.personalInfo.summary), [], data.adaptedCV.personalInfo.summary);
  });
  await test("refine-cv: student CV accepted; a model that empties a section cannot delete it", async () => {
    behaviour = () => {
      const cv = JSON.parse(JSON.stringify(student)) as CVData;
      delete (cv as Partial<CVData>).layout;
      cv.personalInfo.summary = "Étudiante en informatique à la recherche d'un stage en analyse de données.";
      return JSON.stringify(cv);
    };
    let r = await call(refinePOST, "/api/refine-cv", { instruction: "Raccourcis le résumé", cvData: student, ...ai });
    assert.equal(r.status, 200, JSON.stringify(r.json));
    assert.deepEqual((r.json.refinedCV as CVData).experiences, []);

    const experienced = applyImportedCV(sample, imported.get("experienced-fr")!.cv);
    behaviour = () => JSON.stringify({ ...experienced, layout: undefined, experiences: [], skills: [] });
    r = await call(refinePOST, "/api/refine-cv", { instruction: "Raccourcis le résumé", cvData: experienced, ...ai });
    assert.equal(r.status, 200, JSON.stringify(r.json));
    assert.equal((r.json.refinedCV as CVData).experiences.length, 1);
    assert.equal((r.json.refinedCV as CVData).skills.length, 1);
    assert.deepEqual(emptiedSections({ ...experienced, experiences: [] }, experienced), ["experiences"]);
  });

  // Letters: the student CV reaches the prompt and its safeguards.
  const letter = (paragraphs: string[]) => JSON.stringify({ recipientName: "", recipientCompany: "", recipientAddress: "", date: "5 décembre 2026", subject: "Candidature — Stage Data Analyst", salutation: "Madame, Monsieur,", paragraphs, signOff: "Cordialement," });
  await test("generate-cover-letter: student CV grounds the letter; invented years are removed", async () => {
    behaviour = (prompt) => {
      assert.ok(prompt.includes("Licence Informatique") && prompt.includes("NO POSITIONS"));
      return letter([
        "Étudiante en Licence Informatique, je souhaite rejoindre votre équipe pour un stage en analyse de données.",
        "Forte de 3 ans d'expérience en analyse de données, je maîtrise SQL et Python.",
      ]);
    };
    const { status, json } = await call(letterPOST, "/api/generate-cover-letter", { jobDescription: JD_ENTRY, cvData: student, ...ai });
    const data = json as unknown as GenerateCoverLetterResponse;
    assert.equal(status, 200, JSON.stringify(json));
    const text = data.coverLetter.paragraphs.join("\n");
    assert.deepEqual(durations(text), [], text);
    assert.ok(text.includes("Licence Informatique"));
  });
  await test("refine-cover-letter: student CV reaches the prompt and guards; an invalid CV is refused", async () => {
    const coverLetter = { ...JSON.parse(letter(["Étudiante en Licence Informatique, je souhaite effectuer mon stage chez vous."])), signature: "Jane Doe", template: "classic" };
    behaviour = (prompt) => {
      assert.ok(prompt.includes("Candidate CV (the only source of candidate facts)") && prompt.includes("Licence Informatique") && prompt.includes("NO POSITIONS"));
      return JSON.stringify({ subject: coverLetter.subject, paragraphs: ["Avec 2 ans d'expérience en SQL, je souhaite effectuer mon stage chez vous."] });
    };
    const ok = await call(refineLetterPOST, "/api/refine-cover-letter", { instruction: "Rends-la plus directe", coverLetter, cvData: student, jobDescription: JD_ENTRY, ...ai });
    assert.equal(ok.status, 200, JSON.stringify(ok.json));
    const text = (ok.json.coverLetter as { paragraphs: string[] }).paragraphs.join("\n");
    assert.deepEqual(durations(text), [], text);
    const bad = await call(refineLetterPOST, "/api/refine-cover-letter", { instruction: "Rends-la plus directe", coverLetter, cvData: { personalInfo: {} }, ...ai });
    assert.equal(bad.status, 400);
  });

  // Export.
  for (const id of ["student-fr", "projects-only-en", "volunteer-only-fr", "self-taught-en", "no-skills-fr"]) {
    await test(`export: PDF of ${id}`, async () => {
      const cv = applyImportedCV(mockCV("sillage", "en"), imported.get(id)!.cv);
      const r = await call(pdfPOST, "/api/render-pdf", { data: cv, template: "sillage" });
      assert.equal(r.status, 200, JSON.stringify(r.json));
      assert.ok(r.bytes > 1000);
    });
  }

  console.log(`\n${passed} checks passed.`);
}

main()
  .then(() => fs.rmSync(DATA_DIR, { recursive: true, force: true }))
  .then(() => process.exit(0))
  .catch((err) => {
    console.error(err);
    fs.rmSync(DATA_DIR, { recursive: true, force: true });
    process.exit(1);
  });
