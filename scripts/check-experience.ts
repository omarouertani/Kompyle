/**
 * Month-based experience evidence (src/lib/experience-evidence.ts).
 * Run: npm run experience:check
 */
import assert from "node:assert/strict";
import {
  experienceEvidence,
  experienceGuardContext,
  enforceExperienceEvidence,
  enforceExperienceEvidenceInLetter,
  guardExperienceText,
  monthIndex,
  positionEvidence,
  type ClaimFix,
} from "../src/lib/experience-evidence";
import { mockCV } from "../src/lib/mock-cv";
import { splitDateRange } from "../src/lib/cv-analysis";
import type { CVData } from "../src/types/cv";

const AS_OF = monthIndex(2026, 11); // December 2026
const clone = <T,>(v: T): T => JSON.parse(JSON.stringify(v));
let passed = 0;
const test = (name: string, fn: () => void) => {
  fn();
  passed++;
  console.log(`✓ ${name}`);
};

const cvWith = (dates: string[], summary = "Developer."): CVData => {
  const cv = mockCV("sillage", "en");
  cv.personalInfo.summary = summary;
  cv.personalInfo.role = "Developer";
  cv.personalInfo.techLine = "";
  cv.experiences = dates.map((date, i) => ({ id: `e${i}`, title: `Role ${i}`, org: "Fictional Co", date, bullets: [`Built things with React in role ${i}.`] }));
  return cv;
};

test("date ranges keep ISO dates and split French and English connectors", () => {
  for (const separator of [" – ", " — ", " - ", " to ", " au ", " à ", " jusqu'au "]) {
    assert.deepEqual(splitDateRange(`2020-01${separator}2022-04`), ["2020-01", "2022-04"]);
  }
});

test("Jan–Jun 2023 + Jan–Mar 2025 = 9 months", () => {
  const ev = experienceEvidence(cvWith(["Jan 2023 – Jun 2023", "Jan 2025 – Mar 2025"]), AS_OF);
  assert.equal(ev.months, 9);
  assert.equal(ev.upperMonths, 9);
  assert.equal(ev.status, "exact");
});

test("Jan–Jul 2023 + Jan–Mar 2025 = 10 months", () => {
  assert.equal(experienceEvidence(cvWith(["01/2023 - 07/2023", "Janvier 2025 – Mars 2025"]), AS_OF).months, 10);
});

test("one-month role counts one month; concurrent jobs count once", () => {
  assert.equal(positionEvidence({ date: "Mar 2024 – Mar 2024", title: "", org: "" }, 0, AS_OF).months, 1);
  assert.equal(experienceEvidence(cvWith(["Jan 2024 – Dec 2024", "Jun 2024 – Mar 2025"]), AS_OF).months, 15);
});

test("ongoing only with an explicit Present marker, up to the as-of month", () => {
  const ongoing = positionEvidence({ date: "Jan 2026 – Present", title: "", org: "" }, 0, AS_OF);
  assert.equal(ongoing.ongoing, true);
  assert.equal(ongoing.months, 12);
  const open = positionEvidence({ date: "Jan 2026", title: "", org: "" }, 0, AS_OF);
  assert.equal(open.status, "approximate");
  assert.ok(open.issues.includes("missing_end"));
  assert.equal(open.months, 1, "a lone start month proves one month, not employment through today");
});

test("year-only, ambiguous, reversed, unreadable and future dates stay uncertain", () => {
  const yearOnly = positionEvidence({ date: "2018 — 2021", title: "", org: "" }, 0, AS_OF);
  assert.equal(yearOnly.status, "approximate");
  assert.ok(yearOnly.issues.includes("year_only"));
  assert.equal(yearOnly.months, 26);
  assert.equal(yearOnly.upperMonths, 48);
  assert.ok(positionEvidence({ date: "Ju 2020 – Ma 2021", title: "", org: "" }, 0, AS_OF).issues.includes("ambiguous_month"));
  assert.equal(positionEvidence({ date: "Jun 2024 – Jan 2023", title: "", org: "" }, 0, AS_OF).status, "unusable");
  assert.equal(positionEvidence({ date: "some time ago", title: "", org: "" }, 0, AS_OF).status, "unusable");
  assert.equal(positionEvidence({ date: "Jan 2028 – Mar 2028", title: "", org: "" }, 0, AS_OF).status, "unusable");
});

test("no usable evidence is not zero", () => {
  const ev = experienceEvidence(cvWith(["", "unknown"]), AS_OF);
  assert.equal(ev.status, "none");
  assert.equal(ev.preferred, null);
});

test("nine months is never '0 years' nor rounded up", () => {
  const cv = cvWith(["Jan 2023 – Jun 2023", "Jan 2025 – Mar 2025"]);
  const ctx = experienceGuardContext(cv, AS_OF);
  const fixes: ClaimFix[] = [];
  const out = guardExperienceText("Developer with 1 year of experience in web apps.", ctx, false, fixes);
  assert.equal(out, "Developer with 9 months of experience in web apps.");
  const fr = guardExperienceText("Développeur avec 2 ans d'expérience.", ctx, false, fixes);
  assert.equal(fr, "Développeur avec 9 mois d'expérience.");
});

test("stated claim contradicted by exact dates is a discrepancy and is not repeated", () => {
  const cv = cvWith(["Jan 2023 – Jun 2023", "Jan 2025 – Mar 2025"], "Developer with 5 years of experience.");
  const ev = experienceEvidence(cv, AS_OF);
  assert.equal(ev.discrepancies.length, 1);
  assert.equal(ev.discrepancies[0].state, "contradicted");
  const adapted = clone(cv);
  adapted.personalInfo.summary = "Backend developer with 5 years of experience shipping APIs.";
  const fixes = enforceExperienceEvidence(adapted, cv, experienceGuardContext(cv, AS_OF));
  assert.equal(adapted.personalInfo.summary, "Backend developer with 9 months of experience shipping APIs.");
  assert.equal(fixes.length, 1);
  assert.equal(cv.personalInfo.summary, "Developer with 5 years of experience.", "source untouched");
});

test("stated claim consistent with imprecise dates is kept (sample CV)", () => {
  const cv = mockCV("sillage", "en");
  const ev = experienceEvidence(cv, AS_OF);
  assert.equal(ev.status, "partial");
  assert.equal(ev.preferred?.source, "stated");
  assert.equal(ev.preferred?.months, 60);
  const a = clone(cv);
  enforceExperienceEvidence(a, cv, experienceGuardContext(cv, AS_OF));
  assert.deepEqual(a, cv, "unchanged CV untouched");
  a.personalInfo.summary = "Full-stack developer with 12 years of experience.";
  enforceExperienceEvidence(a, cv, experienceGuardContext(cv, AS_OF));
  assert.ok(a.personalInfo.summary.includes("5 years"), a.personalInfo.summary);
});

test("skill durations need dated evidence for that skill", () => {
  const cv = cvWith(["Jan 2020 – Dec 2021", "Jan 2022 – Dec 2022"]);
  cv.experiences[1].bullets = ["Maintained Java services."];
  const ctx = experienceGuardContext(cv, AS_OF);
  const fixes: ClaimFix[] = [];
  assert.equal(guardExperienceText("I bring 2 years of React.", ctx, false, fixes), "I bring 2 years of React.");
  assert.equal(guardExperienceText("I bring 3 years of Java.", ctx, false, fixes), null);
  assert.equal(guardExperienceText("I bring 3 years of Kubernetes.", ctx, false, fixes), null);
});

test("whole-career wording is a total claim, not a skill (live Gemini regression)", () => {
  const cv = cvWith(["Jan 2023 – Jun 2023", "Jan 2025 – Mar 2025"]);
  const ctx = experienceGuardContext(cv, AS_OF);
  const fixes: ClaimFix[] = [];
  const ok = "Backend developer with 9 months of professional software development.";
  assert.equal(guardExperienceText(ok, ctx, true, fixes), ok);
  assert.equal(guardExperienceText(ok, ctx, false, fixes), ok);
  assert.equal(guardExperienceText("Développeuse avec 9 mois de développement.", ctx, false, fixes), "Développeuse avec 9 mois de développement.");
  assert.equal(fixes.length, 0, JSON.stringify(fixes));
  // Too long: reworded in a headline, rejected elsewhere.
  assert.equal(guardExperienceText("Developer with 3 years of software development.", ctx, true, fixes), "Developer with 9 months of software development.");
  assert.equal(guardExperienceText("I bring 3 years of software development.", ctx, false, fixes), null);
});

test("a rejected generated sentence is dropped, the source's contradicted claim is not restored", () => {
  const cv = cvWith(["Jan 2023 – Jun 2023", "Jan 2025 – Mar 2025"], "Developer with 5 years of experience.");
  const a = clone(cv);
  a.personalInfo.summary = "Backend developer focused on REST APIs. I bring 3 years of Kubernetes.";
  enforceExperienceEvidence(a, cv, experienceGuardContext(cv, AS_OF));
  assert.equal(a.personalInfo.summary, "Backend developer focused on REST APIs.");
});

test("letter: unsupported claim corrected, unsupported scoped sentence removed", () => {
  const cv = cvWith(["Jan 2023 – Jun 2023"]);
  const letter = { subject: "Application", paragraphs: ["I have 4 years of experience in testing. I also have 6 years of Rust. I like teams."] };
  enforceExperienceEvidenceInLetter(letter, experienceGuardContext(cv, AS_OF));
  assert.equal(letter.paragraphs[0], "I have 6 months of experience in testing. I like teams.");
});

test("a corrected total replaces the captured duration and keeps its surrounding words", () => {
  const ctx = experienceGuardContext(cvWith(["Jan 2023 – Jun 2023"]), AS_OF);
  const fixes: ClaimFix[] = [];
  assert.equal(guardExperienceText("Experience of 4.5+ YEARS.", ctx, false, fixes), "Experience of 6 months.");
});

test("no dates and no claim: an invented total is reverted", () => {
  const cv = cvWith([""]);
  const a = clone(cv);
  a.personalInfo.summary = "Engineer with 7 years of experience.";
  enforceExperienceEvidence(a, cv, experienceGuardContext(cv, AS_OF));
  assert.equal(a.personalInfo.summary, cv.personalInfo.summary);
});

console.log(`\n${passed} experience checks passed.`);
