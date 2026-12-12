import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { PGlite } from "@electric-sql/pglite";
import { NextRequest } from "next/server";
import type { CVProfile } from "../src/hooks/use-profile-manager";
import type { Db } from "../src/lib/db";
import { emptyCV } from "../src/lib/cv-layout";
import { groupLibrary } from "../src/lib/profile-library";

const url = "http://localhost/api/cv-profiles";
const json = (method: string, body: unknown) => new NextRequest(url, {
  method, headers: { "Content-Type": "application/json" }, body: JSON.stringify(body),
});

async function main() {
  const pg = await PGlite.create();
  try {
    // Start from the existing constraint and data, then migrate through the route.
    const schema = readFileSync("scripts/init.sql", "utf8");
    await pg.exec(schema.replace("REFERENCES cv_profiles(id) ON DELETE CASCADE", "REFERENCES cv_profiles(id) ON DELETE SET NULL"));
    await pg.exec("DROP TABLE cv_profile_preferences");
    const isolated: Db = {
      async query<T>(sql: string, params?: unknown[]) {
        const result = await pg.query<T>(sql, params);
        return { rows: result.rows, rowCount: result.affectedRows ?? result.rows.length };
      },
    };
    Object.assign(globalThis, { kompyleDb: isolated });
    const api = await import("../src/app/api/cv-profiles/route");
    const documents = await import("../src/app/api/cv-profiles/[id]/route");
    const list = async (): Promise<CVProfile[]> => {
      const response = await api.GET(new NextRequest(url));
      assert.equal(response.status, 200);
      return response.json();
    };
    const create = async (data: unknown) => {
      const response = await api.POST(json("POST", data));
      assert.equal(response.status, 201);
      return response.json();
    };

    const cv = emptyCV();
    const [fr] = await create({
      slug: "jane", name: "Jane Doe · Design", versions: [{ locale: "fr", cv_data: { ...cv, language: "fr" } }],
    }) as CVProfile[];
    assert.equal(fr.cv_data!.personalInfo.name, "");
    assert.equal(fr.cv_data!.experiences.length, 0);

    const en = await create({
      slug: "jane", name: "Jane Doe · Design", add_language: true, locale: "en", cv_data: { ...cv, language: "en" },
    }) as CVProfile;
    assert.equal(en.cv_data!.language, "en");
    const tailored = await create({
      slug: "jane-tailored", name: "Designer", is_adaptation: true, parent_id: en.id, locale: "en",
      cv_data: { ...cv, language: "en" }, original_cv: en.cv_data, cover_letter: { subject: "Designer" },
    }) as CVProfile;
    const orphan = await create({
      slug: "legacy-tailored", name: "Legacy tailored CV", is_adaptation: true, cv_data: cv,
    }) as CVProfile;
    await pg.query("INSERT INTO cv_revisions (profile_id, name, template, cv_data) VALUES ($1, 'First draft', $2, $3)", [
      tailored.id, tailored.template, JSON.stringify(tailored.cv_data),
    ]);
    await pg.query("INSERT INTO job_applications (id, data) VALUES (gen_random_uuid(), $1)", [
      JSON.stringify({ title: "Designer", company: "Studio Atlas", documentId: tailored.id }),
    ]);

    assert.equal((await api.PATCH(json("PATCH", { slug: "jane", name: "Jane Doe · Portfolio" }))).status, 200);
    assert.equal((await api.PATCH(json("PATCH", { slug: "jane", favorite: true }))).status, 200);
    assert.equal((await api.PATCH(json("PATCH", { slug: "jane", archived: true }))).status, 200);
    assert.equal((await documents.PUT(json("PUT", { name: "Designer · Studio Atlas" }), { params: Promise.resolve({ id: tailored.id }) })).status, 200);
    const summaries = await list();
    for (const row of summaries) {
      assert.ok("role" in row);
      for (const field of ["cv_data", "cover_letter", "original_cv"]) assert.ok(!(field in row));
    }
    assert.equal(summaries.find((row) => row.id === tailored.id)?.has_letter, true);
    assert.equal(summaries.find((row) => row.id === en.id)?.has_letter, false);
    const detail = (query = "") => documents.GET(new NextRequest(url + "/" + tailored.id + query), { params: Promise.resolve({ id: tailored.id }) });
    const loaded = await (await detail()).json();
    assert.deepEqual(loaded.cv_data, tailored.cv_data);
    assert.deepEqual(loaded.original_cv, tailored.original_cv);
    assert.deepEqual(loaded.cover_letter, tailored.cover_letter);
    assert.deepEqual(Object.keys(await (await detail("?revision")).json()), ["revision"]);
    const groups = groupLibrary(summaries);
    const jane = groups.find(({ root }) => root.slug === "jane");
    assert.equal(jane?.root.name, "Jane Doe · Portfolio");
    assert.equal(jane?.root.favorite, true);
    assert.equal(jane?.root.archived, true);
    assert.deepEqual(jane?.bases.map((row) => row.locale).sort(), ["en", "fr"]);
    assert.equal(jane?.adaptations[0].name, "Designer · Studio Atlas");
    assert.equal(groups.find(({ root }) => root.id === orphan.id)?.adaptations[0].id, orphan.id);

    const copy = await create({ slug: "jane-copy", name: "Jane Doe · Copy", duplicate_from: "jane" }) as CVProfile[];
    assert.equal(copy.length, 3);
    const copyEn = copy.find((row) => !row.is_adaptation && row.locale === "en");
    const copyTailored = copy.find((row) => row.is_adaptation);
    assert.ok(copyEn && copyTailored);
    assert.notEqual(copyEn.id, en.id);
    assert.equal(copyTailored.parent_id, copyEn.id);
    assert.ok(!("cv_data" in copyTailored));
    const copyDocument = await documents.GET(new NextRequest(url + "/" + copyTailored.id), { params: Promise.resolve({ id: copyTailored.id }) });
    const copied = await copyDocument.json();
    assert.deepEqual(copied.original_cv, tailored.original_cv);
    assert.deepEqual(copied.cover_letter, tailored.cover_letter);

    const impact = await api.GET(new NextRequest(url + "?slug=jane&deletionImpact"));
    assert.equal(impact.status, 200);
    assert.deepEqual((await impact.json()).map((item: { company: string }) => item.company), ["Studio Atlas"]);
    assert.equal((await api.DELETE(new NextRequest(url + "?slug=jane", { method: "DELETE" }))).status, 200);
    const remaining = await list();
    assert.ok(remaining.some((row) => row.id === copyTailored.id));
    assert.ok(remaining.some((row) => row.id === orphan.id));
    assert.ok(remaining.every((row) => ![fr.id, en.id, tailored.id].includes(row.id)));
    assert.equal((await pg.query("SELECT * FROM cv_revisions WHERE profile_id = $1", [tailored.id])).rows.length, 0);
    assert.equal((await pg.query("SELECT * FROM cv_profile_preferences WHERE slug = 'jane'")).rows.length, 0);
    assert.equal((await pg.query("SELECT * FROM job_applications")).rows.length, 1);
    console.log("Profile library checks passed.");
  } finally {
    await pg.close();
  }
}

void main().catch((error: unknown) => {
  console.error(error);
  process.exitCode = 1;
});
