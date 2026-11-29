/**
 * Anti-hallucination guards (src/lib/fact-guard.ts): invented figures and
 * unsupported skills never reach the adapted CV or the cover letter.
 * Run: npm run facts:check
 */
import assert from "node:assert/strict";
import { mockCV } from "../src/lib/mock-cv";
import { guardAdaptedCV, guardCoverLetter, numbersIn } from "../src/lib/fact-guard";
import type { CoverLetterData, CVData } from "../src/types/cv";

const clone = <T,>(v: T): T => JSON.parse(JSON.stringify(v));
const original: CVData = mockCV("sillage", "en");
original.experiences[0].bullets[0] = "Built REST APIs in Node and Spring Boot for 12 internal teams.";
original.skills[0].items = "React, Node, Spring Boot, JUnit, Git";

// Numbers: names with digits are not figures.
assert.deepEqual(numbersIn("HTML5, CSS3 and S3 — 87,8 % accuracy, 40% faster, x 3"), ["87.8", "40", "3"]);

// 0. No false alarm: an unchanged CV (FR and EN samples) is left untouched.
for (const lang of ["fr", "en"] as const) {
  const cv = mockCV("sillage", lang);
  const a = clone(cv);
  assert.deepEqual(guardAdaptedCV(a, cv), [], lang);
  assert.deepEqual(a, cv, lang);
}

// 1. Invented metric → original bullet back; a real figure reused → kept.
{
  const a = clone(original);
  a.experiences[0].bullets[0] = "Delivered REST APIs serving 12 teams, cutting response time by 35%.";
  a.experiences[0].bullets[1] = original.experiences[0].bullets[1].replace(/\.$/, "") + " for 12 teams.";
  const fixes = guardAdaptedCV(a, original);
  assert.equal(a.experiences[0].bullets[0], original.experiences[0].bullets[0]);
  assert.ok(a.experiences[0].bullets[1].includes("12 teams"));
  assert.ok(fixes.some((f) => f.includes("35")));
}

// 2. Summary with invented years-like figure is reverted, allowed years kept.
{
  const a = clone(original);
  a.personalInfo.summary = "Engineer with 9 years of experience.";
  guardAdaptedCV(a, original, [4]);
  assert.equal(a.personalInfo.summary, original.personalInfo.summary);
  const b = clone(original);
  b.personalInfo.summary = "Engineer with 4 years of experience.";
  guardAdaptedCV(b, original, [4]);
  assert.equal(b.personalInfo.summary, "Engineer with 4 years of experience.");
}

// 3. Skills: unsupported removed; alias and implied keywords kept.
{
  const a = clone(original);
  a.skills[0].items = "React, Node.js, Spring Boot, Maven, Unit Testing, Version Control, Kubernetes, Terraform, JUnit, Git";
  const fixes = guardAdaptedCV(a, original);
  const items = a.skills[0].items.split(", ");
  for (const kept of ["Node.js", "Maven", "Unit Testing", "Version Control", "React"]) assert.ok(items.includes(kept), kept);
  for (const removed of ["Kubernetes", "Terraform"]) assert.ok(!items.includes(removed), removed);
  assert.ok(fixes.some((f) => f.includes("Kubernetes")));
}

// 4. Cover letter: sentence with an invented figure removed; CV, posting and allowed years kept.
{
  const letter = {
    paragraphs: [
      "I built REST APIs for 12 internal teams. That work cut costs by 30%. I would love to bring this to your team of 40 engineers.",
      "With 4 years of experience, I learn fast.",
    ],
  } as CoverLetterData;
  const fixes = guardCoverLetter(letter, original, "We are a team of 40 engineers building payments.", [4]);
  assert.ok(!letter.paragraphs[0].includes("30%"));
  assert.ok(letter.paragraphs[0].includes("12 internal teams"));
  assert.ok(letter.paragraphs[0].includes("40 engineers"));
  assert.equal(letter.paragraphs[1], "With 4 years of experience, I learn fast.");
  assert.equal(fixes.length, 1);
}

console.log("Fact guards: OK");
