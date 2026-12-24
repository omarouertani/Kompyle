/**
 * Rules of the ATS reading: one regression per defect measured before version
 * 0.23.0, plus the inputs most likely to mislead it. No AI, no network.
 *
 *   npm run ats:rules-check
 */
import assert from "node:assert/strict";
import { runDeterministicAnalysis } from "../src/lib/ats/deterministic-engine";
import { buildHybridAnalysis } from "../src/lib/ats/hybrid";
import { adaptationConstraints, buildAdaptationInstruction } from "../src/lib/ats/adaptation-context";
import { atsReportSchema } from "../src/schemas/atsSchema";
import { guardATSAdaptation } from "../src/lib/ats/adaptation-guard";
import { compareVersions } from "../src/lib/ats/compare";
import { addProof, isUnfinishedProof } from "../src/lib/ats/proof";
import { hasNearWord } from "../src/lib/ats/synonyms";
import { askedTrade, tradesOfTitle } from "../src/lib/ats/trades";
import { parseAnswers, withAnswer } from "../src/hooks/use-ats-answers";
import { mapRequirements } from "../src/lib/evidence-map";
import { applicationAuditSchema } from "../src/lib/applications";
import { mockCV } from "../src/lib/mock-cv";
import type { CVData } from "../src/types/cv";

let passed = 0;
let failed = 0;
function test(name: string, fn: () => void) {
  try { fn(); passed++; console.log(`✓ ${name}`); } catch (e) { failed++; console.error(`✗ ${name}\n    ${(e as Error).message.split("\n").slice(0, 6).join("\n    ")}`); }
}

const cv = (over: { summary?: string; bullets?: string[]; skills?: string; edu?: string[]; certs?: string; langs?: string[]; date?: string } = {}): CVData => {
  const base = mockCV("sillage", "fr");
  return {
    ...base,
    personalInfo: { ...base.personalInfo, role: "Employée", techLine: "", summary: over.summary ?? "", certifications: over.certs ?? "" },
    experiences: [{ ...base.experiences[0], title: "Employée", org: "Exemple SA", date: over.date ?? "01/2015 - 12/2024", bullets: over.bullets ?? ["Travail quotidien en équipe de dix personnes"] }],
    skills: over.skills ? [{ ...base.skills[0], category: "Compétences", items: over.skills }] : [],
    education: (over.edu ?? []).map((degree) => ({ ...base.education[0], degree, institution: "" })),
    projects: [], customSections: [], spokenLanguages: over.langs ?? [],
  } as CVData;
};
const run = (c: CVData, posting: string) => runDeterministicAnalysis(c, posting);
type Req = ReturnType<typeof run>["requirements"][number];
const has = (reqs: Req[], text: RegExp) => reqs.find((r) => text.test(r.name));
const hybridOf = (c: CVData, posting: string, ai: Parameters<typeof buildHybridAnalysis>[0]["ai"] = null) =>
  buildHybridAnalysis({ cv: c, jobDescription: posting, deterministic: run(c, posting), deterministicStatus: { status: "ok" }, ai, aiStatus: { status: ai ? "ok" : "skipped" } });

// ─── Defects measured on 2026-12-23 ───────────────────────────────────────
test("nurse posting: every mandatory line is reported", () => {
  const { requirements: r } = run(cv(), "Profil recherché :\n- Diplôme d'État d'infirmier exigé\n- Maîtrise de la ventilation mécanique\n- Pose de cathéters et de perfusions\n- Hémodialyse");
  for (const t of [/infirmier/i, /ventilation/i, /cath[ée]ter/i, /perfusion/i, /h[ée]modialyse/i]) assert.ok(has(r, t), String(t));
});
test("accountant posting: tools and tasks are reported", () => {
  const { requirements: r } = run(cv(), "Compétences requises :\n- Maîtrise de Sage 100\n- Déclarations de TVA et liasse fiscale\n- Clôture mensuelle");
  for (const t of [/sage/i, /tva/i, /liasse/i, /cl[ôo]ture/i]) assert.ok(has(r, t), String(t));
});
test("German posting: years, degree and language", () => {
  const { requirements: r } = run(cv(), "Anforderungen:\n- Mindestens 5 Jahre Berufserfahrung\n- Abgeschlossenes Studium\n- Fließend Deutsch");
  assert.equal(r.find((x) => x.category === "experience")?.years?.required, 5);
  assert.ok(r.some((x) => x.category === "education"));
  assert.equal(r.find((x) => x.category === "language")?.id, "language-german");
});
test("a denied skill is not evidence, the next one still is", () => {
  const c = cv({ bullets: ["Je n'ai jamais utilisé Kubernetes. Mise en production avec Docker", "Aucune expérience en Terraform, mais pratique quotidienne d'Ansible"] });
  const { requirements: r } = run(c, "Compétences requises :\n- Kubernetes\n- Docker\n- Terraform\n- Ansible");
  assert.equal(has(r, /kubernetes/i)?.status, "missing");
  assert.equal(has(r, /docker/i)?.status, "matched");
  assert.equal(has(r, /terraform/i)?.status, "missing");
  assert.equal(has(r, /ansible/i)?.status, "matched");
});
test("denials in English and German; 'not only' is not a denial", () => {
  const posting = "Requirements:\n- Kubernetes\n- Docker";
  assert.equal(has(run(cv({ bullets: ["No experience with Kubernetes yet"] }), posting).requirements, /kubernetes/i)?.status, "missing");
  assert.equal(has(run(cv({ bullets: ["Kubernetes noch nie verwendet"] }), posting).requirements, /kubernetes/i)?.status, "missing");
  assert.equal(has(run(cv({ bullets: ["Used not only Docker but also Kubernetes"] }), posting).requirements, /kubernetes/i)?.status, "matched");
});
test("alternatives form one requirement", () => {
  const { requirements: r } = run(cv({ bullets: ["Interfaces React"] }), "Compétences requises :\n- React ou Vue.js ou Angular\n- React, Svelte ou Ember.js en production");
  const group = has(r, /vue/i);
  assert.equal(group?.status, "matched");
  assert.ok(group?.name.includes("React") && group.name.includes("Angular"));
  assert.ok(!r.some((x) => x.status === "missing"), JSON.stringify(r.map((x) => [x.name, x.status])));
});
test("a skill the posting does not ask for is not a requirement", () => {
  for (const [line, term] of [["Aucune connaissance de Java n'est nécessaire", /java/i], ["No experience with Java is required", /java/i], ["Kenntnisse in Java sind nicht erforderlich", /java/i], ["Keine Java-Kenntnisse erforderlich", /java/i]] as const) {
    assert.ok(!has(run(cv(), `Requirements:\n- Python\n- ${line}`).requirements, term), line);
  }
  assert.equal(has(run(cv(), "Profil recherché :\n- Python\n- Java, sans être obligatoire").requirements, /java/i)?.importance, "optional");
});
test("permits, safety certificates and Bac+4", () => {
  const posting = "Profil recherché :\n- Permis B obligatoire\n- CACES 3 à jour\n- Bac+4 minimum";
  const none = run(cv(), posting).requirements;
  assert.equal(has(none, /permis/i)?.status, "missing");
  assert.equal(has(none, /caces/i)?.status, "missing");
  assert.ok(none.some((r) => r.category === "education"));
  const all = run(cv({ certs: "CACES R489 cat. 1, 3 et 5 ; permis B", edu: ["Master gestion"] }), posting).requirements;
  assert.ok(all.every((r) => r.status === "matched"), JSON.stringify(all.map((x) => [x.name, x.status])));
});
test("a list of skills without proof scores less than the same skills in a job", () => {
  const posting = "Compétences requises :\n- React\n- Docker\n- Kubernetes\n- PostgreSQL";
  const listed = run(cv({ skills: "React, Docker, Kubernetes, PostgreSQL" }), posting);
  const proven = run(cv({ skills: "React, Docker, Kubernetes, PostgreSQL", bullets: ["React, Docker, Kubernetes et PostgreSQL en production"] }), posting);
  assert.equal(listed.requirements[0].proof, "mentioned");
  assert.equal(proven.requirements[0].proof, "proven");
  assert.equal(listed.requirementCoverage, 75);
  assert.equal(proven.requirementCoverage, 100);
});

// ─── Inputs most likely to mislead ────────────────────────────────────────
test("one paragraph without headings is read", () => {
  const { requirements: r } = run(cv({ langs: ["Anglais (C1)"] }), "Nous cherchons un comptable. Vous maîtrisez Sage et la TVA. Le permis B est obligatoire. Vous parlez anglais couramment et avez 3 ans d'expérience.");
  for (const t of [/sage/i, /tva/i, /permis b/i, /anglais/i]) assert.ok(has(r, t), String(t));
  assert.ok(r.some((x) => x.years?.required === 3));
});
test("Permis B is not proven by Permis C, nor CACES 3 by CACES 1", () => {
  const { requirements: r } = run(cv({ certs: "Permis C, CACES 1" }), "Profil recherché :\n- Permis B\n- CACES 3");
  assert.notEqual(has(r, /permis/i)?.status, "matched");
  assert.notEqual(has(r, /caces/i)?.status, "matched");
});
test("a driving licence is not a Bachelor's degree", () => {
  const { requirements: r } = run(cv(), "Requirements:\n- Full driving licence\n- Experience with Excel");
  assert.ok(!r.some((x) => x.category === "education"));
  assert.ok(has(r, /driving/i));
});
test("French acronyms do not fire on English words (but, cap)", () => {
  const { requirements: r } = run(cv(), "Requirements:\n- Excel, but we can train you\n- Work under a salary cap");
  assert.ok(!r.some((x) => x.category === "education"));
});
test("plural and gender: 'factures fournisseurs' proves 'facture fournisseur'; React never bends", () => {
  const { requirements: r } = run(cv({ bullets: ["Saisie des factures fournisseurs"] }), "Compétences requises :\n- Traitement de la facture fournisseur\n- Reacts");
  assert.notEqual(has(r, /facture/i)?.status, "missing");
  assert.ok(!r.some((x) => x.id === "react"));
});
test("an unknown line is 'to check', never 'missing', and leaves the score alone", () => {
  const a = run(cv({ skills: "Excel", bullets: ["Suivi budgétaire sous Excel"] }), "Compétences requises :\n- Excel\n- Conduite de la zorglubite industrielle");
  const line = has(a.requirements, /zorglubite/i);
  assert.equal(line?.status, "to_check");
  assert.equal(a.requirementCoverage, 100);
  assert.ok(a.readingCoverage !== null && a.readingCoverage < 100);
});
test("a posting that was mostly not understood has no score", () => {
  const posting = "Compétences requises :\n- Excel\n- Conduite de la zorglubite\n- Pratique du grimoulage\n- Montage de tarabiscotes\n- Aisance en flibustage";
  assert.equal(run(cv({ skills: "Excel" }), posting).score, null);
  assert.equal(hybridOf(cv({ skills: "Excel" }), posting).scores.hybrid, null);
});
test("benefits and company lines are not requirements", () => {
  const { requirements: r } = run(cv(), "Profil recherché :\n- Excel\nAvantages :\n- Mutuelle, tickets restaurant\n- Cours d'anglais offerts\n- Salle de sport");
  assert.equal(r.length, 1, JSON.stringify(r.map((x) => x.name)));
});
test("'Licence ou Master' asks for the lower degree", () => {
  assert.equal(run(cv({ edu: ["Licence de gestion"] }), "Profil recherché :\n- Licence ou Master\n- Excel").requirements.find((r) => r.category === "education")?.status, "matched");
});
test("empty lines, symbols and very long input do not crash", () => {
  run(cv(), "•••\n---\n:::\n(((\nProfil recherché :\n- \n- ou\n- et, ou / ;\n- C++ / C# (requis)");
  const start = performance.now();
  run(cv(), `Profil recherché :\n${"ou ".repeat(20_000)}\n${"a".repeat(50_000)}`);
  assert.ok(performance.now() - start < 3000, "long input under 3 s");
});

// ─── Around the engine ────────────────────────────────────────────────────
const UNKNOWN = "Compétences requises :\n- Excel\n- Word\n- PowerPoint\n- Suivi du parc de zorglubites";
test("the AI settles a 'to check' line only with a quote found in the CV", () => {
  const c = cv({ skills: "Excel, Word, PowerPoint", bullets: ["Inventaire hebdomadaire de quarante machines de levage"] });
  const report = (cvEvidence: string) => ({
    overallScore: 80, scoreLabel: "", summary: "", subScores: { keywords: 1, skills: 1, experience: 1, formatting: 1 },
    matchedKeywords: [], missingKeywords: ["Suivi du parc de zorglubites"], sectionFeedback: [], strengths: [], recommendations: [],
    contextualMatches: [{ requirement: "Suivi du parc de zorglubites", cvEvidence, reasoning: "Même tâche" }],
  });
  assert.equal(hybridOf(c, UNKNOWN, report("Inventaire hebdomadaire de quarante machines de levage")).requirements.find((r) => /zorglub/.test(r.name))?.status, "contextual");
  assert.equal(hybridOf(c, UNKNOWN, report("Responsable du parc de zorglubites pendant dix ans")).requirements.find((r) => /zorglub/.test(r.name))?.status, "to_check");
});
test("adaptation: 'to check' is never presented as a fact, alternatives are guarded one by one", () => {
  const c = cv({ skills: "Excel, Word, PowerPoint" });
  const h = hybridOf(c, `${UNKNOWN}\n- Vue.js ou Angular`);
  const text = buildAdaptationInstruction({ analysis: h, report: null });
  assert.ok(!text.split("## 1.")[1]?.split("##")[0].includes("zorglubites"));
  const { blocked } = adaptationConstraints(h.requirements, new Set());
  const next = structuredClone(c);
  next.skills[0].items = "Excel, Word, PowerPoint, Angular";
  assert.ok(!guardATSAdaptation(next, c, blocked).skills[0].items.includes("Angular"));
});
test("adaptation: a posting line copied with other endings is taken out, real rewording stays", () => {
  const c = cv({ skills: "Excel, Word, PowerPoint" });
  const h = hybridOf(c, "Compétences requises :\n- Excel\n- Word\n- Vous aimez transmettre et restez calme quand tout change");
  const { blocked } = adaptationConstraints(h.requirements, new Set());
  const next = structuredClone(c);
  next.personalInfo.summary = "Habituée à transmettre et à rester calme quand tout change.";
  assert.equal(guardATSAdaptation(next, c, blocked).personalInfo.summary, c.personalInfo.summary);
  next.personalInfo.summary = "Suivi rigoureux des budgets sous Excel, avec le goût de transmettre.";
  assert.equal(guardATSAdaptation(next, c, blocked).personalInfo.summary, next.personalInfo.summary);
});
const aiReport = { overallScore: 70, scoreLabel: "Bon", summary: "Correct", subScores: { keywords: 70, skills: 70, experience: 70, formatting: 70 },
  missingKeywords: [], sectionFeedback: [{ section: "Résumé", status: "good", feedback: "Clair" }], strengths: ["Précise"], recommendations: ["Citer Excel"] };
test("the AI naming 'Anglais courant' does not add a second language requirement", () => {
  const c = cv({ skills: "Excel, Word" });
  c.spokenLanguages = ["Anglais courant"];
  const h = hybridOf(c, "Compétences requises :\n- Excel\n- Word\n- Anglais courant", { ...aiReport, matchedKeywords: [{ term: "Anglais courant", foundInSection: "spokenLanguages" }] } as Parameters<typeof hybridOf>[2]);
  assert.equal(h.requirements.filter((r) => /anglais/i.test(r.name)).length, 1);
});
test("the AI repeating a whole posting line does not count its skills twice", () => {
  const posting = "Compétences requises :\n- Maîtrise de React et TypeScript\n- Terraform ou Pulumi\n- Excel\n\nVos missions\n- Encadrer deux développeurs juniors";
  const c = cv({ skills: "React, TypeScript, Excel" });
  const names = (ai: Parameters<typeof hybridOf>[2]) => hybridOf(c, posting, ai).requirements.map((r) => r.name);
  const ai = { ...aiReport, matchedKeywords: [], missingKeywords: ["Maîtrise de React et TypeScript", "Terraform ou Pulumi", "Maîtrise de", "Encadrer deux développeurs juniors"] } as Parameters<typeof hybridOf>[2];
  assert.deepEqual(names(ai).filter((n) => !/Encadrer/.test(n)).sort(), names(null).filter((n) => !/Encadrer/.test(n)).sort());
  assert.ok(names(ai).some((n) => /Encadrer/.test(n)), "a requirement of its own is kept");
});
test("AI reports with bare terms or titled sentences are read, broken ones still refused", () => {
  const parsed = atsReportSchema.safeParse({ ...aiReport, matchedKeywords: ["Excel"], strengths: [{ title: "Rigueur", detail: "Suivi des budgets" }] });
  assert.ok(parsed.success);
  assert.equal(parsed.data.matchedKeywords[0].term, "Excel");
  assert.equal(parsed.data.strengths[0], "Rigueur : Suivi des budgets");
  assert.ok(!atsReportSchema.safeParse({ ...aiReport, matchedKeywords: [], strengths: [{}] }).success);
  assert.ok(!atsReportSchema.safeParse({ ...aiReport, matchedKeywords: [3] }).success);
});
test("letters: 'to check' reaches the writing prompt as unknown", () => {
  assert.equal(mapRequirements(cv({ skills: "Excel" }), UNKNOWN).find((r) => /zorglub/.test(r.name))?.kind, "unknown");
});
test("saved audits: the new status is accepted, older ones still open", () => {
  const audit = (status: string) => ({ checkedAt: "2026-12-23T10:00:00.000Z", cvRevision: "3f2f4f63-9a0e-4c5e-8a55-0a4c1d5b7f10", score: null, requirements: [{ label: "Excel", status }] });
  assert.ok(applicationAuditSchema.safeParse(audit("to_check")).success);
  assert.ok(applicationAuditSchema.safeParse(audit("unverified")).success);
});

// ─── Years by trade ───────────────────────────────────────────────────────
const worked = (...jobs: [title: string, date: string][]): CVData => {
  const c = cv();
  return { ...c, experiences: jobs.map(([title, date], i) => ({ ...c.experiences[0], id: `e${i}`, title, date })) } as CVData;
};
const years = (c: CVData, posting: string) => run(c, posting).requirements.find((r) => r.category === "experience")?.status;
test("a job title proves years in its trade, in three languages", () => {
  assert.equal(years(worked(["Développeuse full-stack", "01/2017 - 12/2024"]), "Profil :\n- 5 ans d'expérience en développement web"), "matched");
  assert.equal(years(worked(["Buchhalterin", "01/2017 - 12/2024"]), "Ihr Profil:\n- 5 Jahre Berufserfahrung in der Buchhaltung"), "matched");
  assert.equal(years(worked(["Bricklayer", "01/2017 - 12/2024"]), "Requirements:\n- 5 years of experience in construction"), "matched");
});
test("only the months in the trade are counted", () => {
  const c = worked(["Développeur web", "01/2023 - 12/2024"], ["Comptable", "01/2010 - 12/2022"]);
  assert.notEqual(years(c, "Profil :\n- 5 ans d'expérience en développement web"), "matched");
});
test("a career in other known trades does not prove the one asked", () => {
  assert.equal(years(worked(["Comptable", "01/2010 - 12/2024"]), "Profil :\n- 5 ans d'expérience en développement web"), "missing");
});
test("a specialisation is never proven by the trade alone", () => {
  assert.equal(askedTrade("vente B2B")?.qualifier, "b2b");
  assert.notEqual(years(worked(["Commerciale", "01/2010 - 12/2024"]), "Profil :\n- 5 ans d'expérience en vente B2B"), "matched");
});
test("titles: ESCO names, and words shared by several trades say nothing", () => {
  assert.ok(tradesOfTitle("Développeuse Full-Stack (H/F)").has("software"));
  assert.ok(tradesOfTitle("Android Developer").has("mobile"));
  assert.ok(!tradesOfTitle("Android Developer").has("web"));
  assert.equal(tradesOfTitle("Manager").size, 0);
});

// ─── Near wording, proofs, answers, comparison ────────────────────────────
test("near wording is a partial match at most, and look-alikes are not near", () => {
  const status = (asked: string, bullet: string) => run(cv({ bullets: [bullet] }), `Profil :\n- ${asked}\n- Excel`).requirements.find((r) => r.name.toLowerCase().includes(asked.split(" ").pop()!.toLowerCase()))?.status;
  assert.notEqual(status("Gestion des plannings", "Organisation des horaires d'une équipe de 12 personnes"), "missing");
  assert.notEqual(status("Gestion des plannings", "Organisation des horaires d'une équipe de 12 personnes"), "matched");
  const words = (t: string) => new Set(t.split(" "));
  assert.ok(!hasNearWord("permis", words("licence master")));
  assert.ok(!hasNearWord("kubernete", words("docker swarm")));
});
test("a proof is added only once completed, as plain text", () => {
  const c = cv();
  assert.ok(isUnfinishedProof("Utilisation de React pour …"));
  assert.equal(addProof(c, 0, "Utilisation de React pour …"), c);
  const next = addProof(c, 0, "Création de <b>12</b> écrans React pour un site marchand");
  assert.equal(next.experiences[0].bullets.length, c.experiences[0].bullets.length + 1);
  assert.ok(next.experiences[0].bullets.at(-1)!.includes("&lt;b&gt;"));
  assert.equal(addProof(c, 9, "Création de douze écrans React").experiences.length, c.experiences.length);
});
test("before/after: the proof added raises the requirement and never lowers the score", () => {
  const posting = "Profil :\n- React\n- Excel\n- Permis B";
  const c = cv({ skills: "Excel" });
  const diff = compareVersions(c, addProof(c, 0, "Création de douze écrans React pour un site marchand"), posting);
  assert.equal(diff.before, hybridOf(c, posting).scores.hybrid, "same score as the report");
  assert.deepEqual(diff.gained.map((g) => [g.name, g.from, g.to]), [["React", "missing", "proven"]]);
  assert.equal(diff.lost.length, 0);
  assert.ok(diff.after! > diff.before!);
});
test("remembered answers: one per person, taken back on a second click, damaged storage ignored", () => {
  const one = withAnswer({}, "jane doe", "react", "has");
  assert.deepEqual(one, { "jane doe": { react: "has" } });
  assert.deepEqual(withAnswer(one, "jane doe", "react", "has"), { "jane doe": {} });
  assert.deepEqual(withAnswer(one, "john doe", "react", "lacks")["jane doe"], { react: "has" });
  for (const bad of ["", "null", "[]", "{\"a\":3}", "{\"a\":{\"b\":\"x\"}}"]) assert.deepEqual(parseAnswers(bad), {});
});

// ─── Defects seen in real public postings (wording rewritten) ─────────────
test("HTML paragraphs are lines: headings never stick to the text after them", () => {
  const { requirements: r } = run(cv(), "<h2>Qualifications</h2><p>Et si nous parlions de vous ?</p><ul><li><p>Maîtrise de React</p></li></ul><!-- note --><img src=\"https://exemple.test/x.gif\"/>");
  assert.ok(has(r, /^React$/));
  assert.ok(!has(r, /Et si|img|note|exemple/));
});
test("perks and hiring steps are not requirements, even pasted without bullets", () => {
  const { requirements: r } = run(cv(), "What you'll need\nReact\nPerks & Benefits\n401k plan\nAudit of your home office\nOur approach to remote work\nSecurity first\n🎯 Was wir Dir bieten\nOnboarding und Mentoring");
  assert.deepEqual(r.map((x) => x.name), ["React"]);
});
test("a sentence about the person is one line to check, and does not withhold the score", () => {
  const a = run(cv({ skills: "Excel" }), "Profil :\n- Excel\n- Vous aimez les rencontres, gardez votre calme quand tout change, et allez au bout de vos idées");
  assert.equal(a.requirements.filter((x) => x.status === "to_check").length, 1);
  assert.ok(a.score !== null);
});
test("no score when it would rest on a couple of lines among many unread ones", () => {
  const a = run(cv({ skills: "Excel" }), "Profil :\n- Excel\n- Vous aimez les rencontres\n- Vous gardez votre calme\n- Vous allez au bout de vos idées\n- Vous avez envie de progresser");
  assert.equal(a.score, null);
});
test("'Chef de projet' is not the Chef tool; 'Nice to have: …' on one line keeps its content", () => {
  assert.ok(!has(run(cv(), "Profil :\n- Chef de projet confirmé\n- Excel").requirements, /^chef$/i));
  assert.ok(has(run(cv(), "Requirements:\n- Excel\nNice to have: GraphQL, Terraform").requirements, /Terraform/));
});

test("'Good …' is not 'goods-in' and 'Check …' is not 'check-in'", () => {
  const { requirements: r } = run(cv(), "Requirements:\n- Good communication skills\n- Check deliveries every day\n- Goods-in experience");
  assert.ok(!has(r, /^(?:good|check)$/i));
  assert.ok(has(r, /^goods-in$/i));
});

console.log(`\n${passed} passed, ${failed} failed`);
if (failed) process.exit(1);
