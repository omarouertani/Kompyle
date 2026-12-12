import assert from "node:assert/strict";
import { NextRequest } from "next/server";
import { POST } from "../src/app/api/translate-cv/route";
import { emptyCV } from "../src/lib/cv-layout";
import { translationFields, translatedCopy } from "../src/lib/cv-import/translation";

async function main() {
  const source = emptyCV();
  source.language = "fr";
  Object.assign(source.personalInfo, { name: "Jane Doe", email: "jane@example.org", role: "Ingénieure", photo: "private" });
  source.experiences = [{ id: "job", title: "Développeuse", org: "Studio Atlas", date: "2024", bullets: ["Création de 3 sites"] }];
  const fields = translationFields(source);
  assert.deepEqual(fields, ["Ingénieure", "Développeuse", "Création de 3 sites"]);
  const english = ["Engineer", "Developer", "Created 3 websites"];
  const copy = translatedCopy(source, "en", english);
  assert.ok(copy);
  assert.equal(copy.experiences[0].id, "job");
  assert.equal(copy.experiences[0].org, "Studio Atlas");
  assert.equal(copy.personalInfo.email, source.personalInfo.email);
  assert.equal(copy.personalInfo.photo, source.personalInfo.photo);
  assert.equal(source.personalInfo.role, "Ingénieure");
  assert.equal(translatedCopy(copy, "fr", fields)?.personalInfo.role, "Ingénieure");
  assert.equal(translatedCopy(source, "fr", english), null);
  assert.equal(translatedCopy(source, "en", ["Engineer with 12 years of experience", ...english.slice(1)]), null);

  let reply: unknown = { fields: english };
  globalThis.fetch = async (_, init) => {
    assert.doesNotMatch(String(init?.body), /Jane Doe|jane@example|Studio Atlas|private/);
    return Response.json({ choices: [{ message: { content: JSON.stringify(reply) } }] });
  };
  const send = (target = "en") => POST(new NextRequest("http://localhost/api/translate-cv", {
    method: "POST", body: JSON.stringify({ target, fields, provider: "groq", apiKey: "fixture" }),
  }));
  assert.equal((await send("de")).status, 400);
  assert.deepEqual(await (await send()).json(), { fields: english });
  for (reply of [{}, { fields: ["Engineer"] }, { fields: [...english, "extra"] },
    { fields: ["Engineer", "Developer", "Created 9 websites"] }]) {
    assert.equal((await send()).status, 502);
  }
  console.log("Translation checks passed with a simulated provider.");
}
void main();
