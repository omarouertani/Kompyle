import assert from "node:assert/strict";
import { PGlite } from "@electric-sql/pglite";
import { randomUUID } from "node:crypto";
import { applicationCvRevision, newApplication, type Application, type Submission } from "../src/lib/applications";
import type { Db } from "../src/lib/db";
import { mockCV } from "../src/lib/mock-cv";

const base = "http://localhost/api/applications";
const json = (method: string, data: unknown) => new Request(base, {
  method,
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify(data),
});

async function main() {
  const pg = await PGlite.create();
  const isolated: Db = {
    async query<T>(sql: string, params?: unknown[]) {
      const result = await pg.query<T>(sql, params);
      return { rows: result.rows, rowCount: result.affectedRows ?? result.rows.length };
    },
  };
  Object.assign(globalThis, { kompyleDb: isolated });
  try {
    const applications = await import("../src/app/api/applications/route");
    const application = await import("../src/app/api/applications/[id]/route");
    const submissions = await import("../src/app/api/applications/[id]/submissions/route");
    const download = await import("../src/app/api/applications/[id]/submissions/[submissionId]/[file]/route");
    const id = randomUUID();
    const documentId = randomUUID();
    const context = { params: Promise.resolve({ id }) };
    const data = {
      ...newApplication("Build accessible TypeScript tools with the product team.", documentId),
      title: "Frontend developer",
      company: "Atelier Nova",
      url: "https://example.com/jobs/frontend",
    };
    assert.equal((await applications.POST(json("POST", { ...data, id, url: "javascript:alert(1)" }))).status, 400);
    assert.equal((await applications.POST(json("POST", { ...data, id }))).status, 201);
    assert.equal((await applications.POST(json("POST", { ...data, id }))).status, 201);

    const cv = mockCV();
    const audit = { checkedAt: new Date().toISOString(), cvRevision: applicationCvRevision(cv), score: 72, requirements: [] };
    const reversed = Object.fromEntries(Object.entries(cv).reverse()) as typeof cv;
    assert.equal(applicationCvRevision(reversed), audit.cvRevision);
    assert.notEqual(applicationCvRevision({ ...cv, personalInfo: { ...cv.personalInfo, role: "Developer" } }), audit.cvRevision);
    const saveAudit = (posting: string) => application.PATCH(json("PATCH", { action: "audit", posting, documentId, audit }), context);
    assert.equal((await saveAudit("Another posting")).status, 409);
    assert.equal((await saveAudit(data.posting)).status, 200);

    const submissionId = randomUUID();
    const upload = (submission: string, content: Uint8Array<ArrayBuffer>, fileName = "CV Jane Doe.txt") => {
      const form = new FormData();
      form.set("id", submission);
      form.set("sentOn", "2026-12-05");
      form.set("files", new File([content], fileName));
      return submissions.POST(new Request(base, { method: "POST", body: form }), context);
    };
    const original = new TextEncoder().encode("Jane Doe · first version\r\n");
    const next = new TextEncoder().encode("Jane Doe · second version\r\n");
    assert.equal((await upload(submissionId, original, "invalid.html")).status, 400);
    const [first, retry] = await Promise.all([upload(submissionId, original), upload(submissionId, original)]);
    assert.equal(first.status, 201);
    assert.equal(retry.status, 201);
    assert.equal((await upload(randomUUID(), next)).status, 201);
    const archived = await (await submissions.GET(new Request(base), context)).json() as Submission[];
    assert.equal(archived.length, 2);
    assert.deepEqual(archived.find((s) => s.id === submissionId)?.files, [{ name: "CV Jane Doe.txt", size: original.byteLength }]);
    const fileContext = { params: Promise.resolve({ id, submissionId, file: "0" }) };
    const savedFile = await download.GET(new Request(base), fileContext);
    assert.equal(savedFile.status, 200);
    assert.match(savedFile.headers.get("Content-Disposition") ?? "", /attachment/);
    assert.deepEqual(new Uint8Array(await savedFile.arrayBuffer()), original);

    const list = async () => (await (await applications.GET()).json()) as Application[];
    const [saved] = await list();
    assert.equal(saved.stage, "sent");
    assert.equal(saved.history.length, 2);
    assert.equal(saved.audit?.score, 72);
    const edit = (title: string) => application.PATCH(json("PATCH", {
      action: "edit", revision: saved.revision,
      data: { ...data, title, stage: "interview", interview: "2026-12-08T10:30", posting: "New posting description for the same position." },
    }), context);
    const outcomes = await Promise.all([edit("Role A"), edit("Role B")]);
    assert.deepEqual(outcomes.map((r) => r.status).sort(), [200, 409]);
    const [edited] = await list();
    assert.equal(edited.stage, "interview");
    assert.equal(edited.audit, null);
    assert.deepEqual(new Uint8Array(await (await download.GET(new Request(base), fileContext)).arrayBuffer()), original);
    assert.equal((await application.DELETE(new Request(base, { method: "DELETE" }), context)).status, 204);
    assert.deepEqual(await list(), []);
    assert.equal((await download.GET(new Request(base), fileContext)).status, 404);
    console.log("Application tracker checks passed.");
  } finally {
    await pg.close();
  }
}

void main().catch((error: unknown) => {
  console.error(error);
  process.exitCode = 1;
});
