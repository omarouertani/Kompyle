/**
 * Hybrid ATS engine (src/lib/ats): deterministic matching, requirement weights,
 * evidence, scoring, AI/deterministic reconciliation, engine failures, the
 * /api/ats-check route and the hand-off to the existing CV adaptation engine
 * (/api/refine-cv). The AI providers are simulated with a fake `fetch`:
 * no network, no real key.
 *
 *   npm run ats:hybrid-check
 */
import assert from "node:assert/strict";
import { NextRequest } from "next/server";
import { mockCV } from "../src/lib/mock-cv";
import { FALLBACK_MODELS } from "../src/lib/ai-models";
import { resetModelCooldowns } from "../src/lib/ai-orchestrator";
import { stripHtml } from "../src/utils/strip-html";
import type { ATSCheckResponse, ATSReport, CVData } from "../src/types/cv";
import { HYBRID_SCORING } from "../src/lib/ats/config";
import { buildCvSegments, containsToken, matchTerm, significantWords, verifyQuote } from "../src/lib/ats/matching";
import { classifyJdLines, extractYearsRequirement } from "../src/lib/ats/jd-requirements";
import { DeterministicInputError, evaluateTerm, readabilityReport, requirementWeight, runDeterministicAnalysis } from "../src/lib/ats/deterministic-engine";
import { buildHybridAnalysis } from "../src/lib/ats/hybrid";
import { adaptationConstraints, buildAdaptationInstruction } from "../src/lib/ats/adaptation-context";
import type { HybridATSAnalysis } from "../src/lib/ats/types";

const clone = <T,>(v: T): T => JSON.parse(JSON.stringify(v));
let passed = 0;
function test(name: string, fn: () => void | Promise<void>) {
  return Promise.resolve()
    .then(fn)
    .then(() => { passed++; console.log(`✓ ${name}`); });
}

// ─── Fixtures (fictional: Jane Doe) ───────────────────────────────────────

const CV: CVData = mockCV("sillage", "en");
CV.skills[0].items = CV.skills[0].items.replace(/,?\s*Tailwind CSS/, "");
CV.skills[2].items = "Git, Docker, AWS, k8s, CI/CD, Jest, TailwindCSS";
CV.experiences[0].bullets.push("Automated the release workflow with GitHub Actions, deploying every merge to production.");
CV.experiences[1].bullets.push("Ran agile ceremonies and sprint reviews with product owners.");

const JD_EN = `Senior Full-Stack Engineer
Requirements:
- 5+ years of experience with React and TypeScript
- Strong knowledge of Node.js, PostgreSQL and Docker
- Experience with Kubernetes and AWS
- Tailwind CSS for styling
- Fluent English, German is a plus
Nice to have: GraphQL, Terraform, zero-downtime releases
Bachelor's degree in Computer Science`;

const JD_FR = `Développeur Full-Stack Senior
Profil recherché :
- 7 ans d'expérience minimum en React et TypeScript
- Maîtrise de Node.js, PostgreSQL et Docker
- Anglais courant
Atouts : GraphQL, Terraform. La certification AWS est un plus.
Diplôme Bac+5 en informatique`;

const cvText = (cv: CVData) => buildCvSegments(cv).map((s) => s.text).join("\n");

/** Every evidence excerpt must be copied from the CV (no fabricated proof). */
function assertEvidenceIsVerbatim(analysis: { requirements: { name: string; cvEvidence: { excerpt: string }[] }[] }, cv: CVData) {
  const text = cvText(cv);
  // Experience-years evidence quotes "title — org — date" of a real role.
  const roles = (cv.experiences ?? []).map((x) => [x.title, x.org, x.date].map((v) => stripHtml(v ?? "").trim()).filter(Boolean).join(" — "));
  for (const r of analysis.requirements) {
    for (const e of r.cvEvidence) {
      const core = e.excerpt.replace(/^…|…$/g, "").trim();
      if (!core) continue;
      assert.ok(text.includes(core) || roles.includes(core), `evidence for "${r.name}" not found in the CV: "${core}"`);
    }
  }
}

const find = <R extends { name: string; id: string }>(a: { requirements: R[] }, name: string): R | undefined =>
  a.requirements.find((r) => r.name.toLowerCase() === name.toLowerCase() || r.id === name.toLowerCase());

async function main() {
  await test("punctuation trimming keeps technical keywords and accented letters", () => {
    assert.deepEqual(significantWords("(C++) et ‘Équipe’"), ["c++", "équipe"]);
  });
  await test("readability accepts one contact address with a multi-part domain", () => {
    const cv = clone(CV);
    const hasEmail = () => readabilityReport(cv, null).checks.find(({ id }) => id === "contact_email")?.passed;
    cv.personalInfo.email = " jane.doe@work.example.com ";
    assert.equal(hasEmail(), true);
    cv.personalInfo.email = "Jane Doe @ example.com";
    assert.equal(hasEmail(), false);
  });
  // ─── Matching ───────────────────────────────────────────────────────────
  await test("token boundaries: Java ≠ JavaScript, js ≠ Node.js, Go ≠ Google", () => {
    assert.equal(containsToken("JavaScript developer", "Java"), false);
    assert.equal(containsToken("Built with Node.js", "js"), false);
    assert.equal(containsToken("Google Cloud", "Go"), false);
    assert.equal(containsToken("Modern C++ and C#", "C++"), true);
    assert.equal(containsToken("Expérience avec Kubernetes", "kubernetes"), true);
  });

  const segments = buildCvSegments(CV);
  await test("exact match with verbatim evidence and its CV location", () => {
    const m = matchTerm("React", [], segments);
    assert.equal(m.status, "matched");
    assert.equal(m.matchType, "exact");
    assert.ok(m.evidence[0].location.startsWith("experiences.bullets"), "experience evidence preferred over a skill list");
    assert.ok(m.evidence[0].excerpt.includes("React"));
  });
  await test("alias match (k8s → Kubernetes)", () => {
    const m = matchTerm("Kubernetes", ["k8s", "kubernetes"], segments);
    assert.equal(m.status, "matched");
    assert.equal(m.matchType, "alias");
    assert.equal(m.evidence[0].section, "skills");
  });
  await test("normalized spelling (TailwindCSS ↔ Tailwind CSS)", () => {
    const m = matchTerm("Tailwind CSS", [], segments);
    assert.equal(m.status, "matched");
    assert.equal(m.matchType, "normalized");
  });
  await test("fuzzy typo is only a partial match; short words never fuzzy-match", () => {
    const cv = clone(CV);
    cv.skills[2].items = "Kubernets, Terraform";
    const m = matchTerm("Kubernetes", [], buildCvSegments(cv));
    assert.equal(m.status, "partial");
    assert.equal(m.matchType, "fuzzy");
    const s = matchTerm("Spring", [], buildCvSegments({ ...cv, skills: [{ ...cv.skills[0], items: "String manipulation" }] }));
    assert.equal(s.status, "missing");
  });
  await test("multi-word requirement partially covered", () => {
    const m = matchTerm("agile sprint planning", [], segments);
    assert.equal(m.status, "partial");
    assert.equal(m.matchType, "partial");
  });
  await test("missing requirement has no evidence", () => {
    const m = matchTerm("Terraform", [], segments);
    assert.deepEqual(m, { status: "missing", matchType: "none", evidence: [] });
  });
  await test("AI quotes are verified against the CV", () => {
    assert.ok(verifyQuote("Automated the release workflow with GitHub Actions", segments));
    assert.equal(verifyQuote("Managed Kubernetes clusters on EKS for 3 years", segments), null);
  });

  // ─── Posting parsing & weights ──────────────────────────────────────────
  await test("importance per line and per clause (EN + FR)", () => {
    const en = classifyJdLines(JD_EN);
    const imp = (lines: ReturnType<typeof classifyJdLines>, needle: string) => lines.find((l) => l.text.includes(needle))?.importance;
    assert.equal(imp(en, "Strong knowledge"), "critical");
    assert.equal(imp(en, "Fluent English"), "critical");
    assert.equal(imp(en, "German is a plus"), "optional");
    assert.equal(imp(en, "Nice to have"), "optional");
    const fr = classifyJdLines(JD_FR);
    assert.equal(imp(fr, "Maîtrise"), "critical");
    assert.equal(imp(fr, "Atouts"), "optional");
    assert.equal(imp(fr, "certification AWS"), "optional");
    assert.equal(extractYearsRequirement(fr)?.years, 7);
  });
  await test("weights follow importance, repetition bonus is capped", () => {
    assert.ok(requirementWeight("critical", "skill") > requirementWeight("important", "skill"));
    assert.ok(requirementWeight("important", "skill") > requirementWeight("optional", "skill"));
    assert.ok(requirementWeight("critical", "keyword") < requirementWeight("critical", "skill"));
    const capped = requirementWeight("optional", "skill", 50);
    assert.equal(capped, Math.round(HYBRID_SCORING.importanceWeight.optional * (1 + HYBRID_SCORING.repetitionBonus.max) * 100) / 100);
  });

  // ─── Deterministic engine ───────────────────────────────────────────────
  const detEn = runDeterministicAnalysis(CV, JD_EN);
  await test("deterministic engine: requirements, statuses and evidence", () => {
    assert.equal(find(detEn, "React")?.status, "matched");
    assert.equal(find(detEn, "Kubernetes")?.status, "matched");
    assert.equal(find(detEn, "Kubernetes")?.matchType, "alias");
    assert.equal(find(detEn, "Terraform")?.status, "missing");
    assert.equal(find(detEn, "Terraform")?.importance, "optional");
    assert.equal(find(detEn, "Docker")?.importance, "critical");
    assert.equal(find(detEn, "German")?.status, "missing");
    assert.equal(find(detEn, "English")?.status, "matched");
    // "5+ years with React and TypeScript" is skill-specific: only roles naming React count as
    // evidence; the sample's year-only dates cannot prove 60 months → insufficient evidence, not a mismatch.
    const reactYears = detEn.requirements.find((r) => r.months?.subject === "React and TypeScript");
    assert.equal(reactYears?.status, "partial");
    assert.equal(reactYears?.months?.state, "uncertain");
    assert.equal(detEn.requirements.find((r) => r.id === "experience-years"), undefined, "no overall requirement in this posting");
    assert.equal(detEn.requirements.find((r) => r.id === "education-degree")?.status, "matched");
    for (const r of detEn.requirements) assert.ok(r.jdEvidence, `${r.name} has posting evidence`);
    assertEvidenceIsVerbatim(detEn, CV);
  });
  await test("requirements invented by the package are dropped (no 'javascript' from 'Node.js')", () => {
    assert.equal(find(detEn, "javascript"), undefined);
    assert.equal(find(detEn, "engineer"), undefined);
    const ids = new Set(detEn.requirements.map((r) => r.id));
    assert.equal(ids.size, detEn.requirements.length, "each requirement counted once");
  });
  await test("deterministic score = weighted coverage × 0.85 + readability × 0.15", () => {
    // Since 0.23.0: a skill only listed earns 0.75, and "to check" lines are left out of the score.
    const judged = detEn.requirements.filter((r) => r.status !== "to_check");
    const total = judged.reduce((s, r) => s + r.weight, 0);
    const earned = judged.reduce((s, r) => s + r.weight * (r.status === "matched" && r.proof === "mentioned" ? HYBRID_SCORING.mentionedCredit : HYBRID_SCORING.statusCredit[r.status]), 0);
    assert.equal(detEn.requirementCoverage, Math.round((earned / total) * 100));
    assert.equal(detEn.score, Math.round(detEn.requirementCoverage! * 0.85 + detEn.readability.score * 0.15));
    assert.ok(detEn.keywordCoverage !== null && detEn.keywordCoverage <= 100);
  });
  await test("French posting: years gap partial, Bac+5 vs Master, AWS certification", () => {
    const fr = runDeterministicAnalysis(mockCV("sillage", "fr"), JD_FR);
    const exp = fr.requirements.find((r) => r.category === "experience");
    assert.equal(exp?.status, "partial");
    assert.equal(exp?.months?.required, 84);
    assert.equal(exp?.months?.state, "uncertain");
    assert.equal(fr.requirements.find((r) => r.id === "education-degree")?.status, "matched");
    assert.equal(fr.requirements.find((r) => r.category === "certification")?.status, "matched");
    assert.equal(find(fr, "Anglais")?.status, "matched");
    assert.equal(fr.requirements.some((r) => /bac/i.test(r.name) && r.category === "keyword"), false);
  });
  await test("experience far below the requirement is missing; lower degree is partial", () => {
    const jd = "Lead engineer\nRequirements:\n- 12+ years of experience in React\n- 3 years of experience overall\n- Master's degree required";
    const cv = clone(CV);
    cv.education = [{ ...cv.education[1] }]; // Bachelor only
    const a = runDeterministicAnalysis(cv, jd);
    assert.equal(a.requirements.find((r) => r.months?.subject === "React")?.status, "missing");
    assert.equal(a.requirements.find((r) => r.months?.subject === "React")?.months?.state, "short");
    assert.equal(a.requirements.find((r) => r.id === "experience-years")?.status, "matched", "overall career assessed separately");
    assert.equal(a.requirements.find((r) => r.id === "education-degree")?.status, "partial");
  });
  await test("language levels and degree fields must be supported by the same CV entry", () => {
    const cv = clone(CV);
    cv.spokenLanguages = ["English (B2)", "German (C2)"];
    const jd = "Engineer\nRequirements:\n- English C1 and German C1\n- Master's degree in Computer Science";
    const result = runDeterministicAnalysis(cv, jd);
    assert.equal(find(result, "language-english")?.status, "partial");
    assert.equal(find(result, "language-german")?.status, "matched");
    assert.equal(find(result, "education-degree")?.status, "partial");
    cv.education[0].degree = "Master en sciences informatiques";
    assert.equal(find(runDeterministicAnalysis(cv, jd), "education-degree")?.status, "matched");
  });
  await test("invalid input is rejected", () => {
    assert.throws(() => runDeterministicAnalysis(CV, ""), DeterministicInputError);
    assert.throws(() => runDeterministicAnalysis(CV, "too short"), DeterministicInputError);
    assert.throws(() => runDeterministicAnalysis({} as CVData, JD_EN), DeterministicInputError);
  });
  await test("empty CV: everything missing, no crash", () => {
    const empty: CVData = {
      personalInfo: { name: "Jane Doe", role: "", techLine: "", email: "", phone: "", location: "", linkedin: "", portfolio: "", summary: "", photo: "" } as CVData["personalInfo"],
      skills: [], spokenLanguages: [], education: [], experiences: [], projects: [],
    };
    const a = runDeterministicAnalysis(empty, JD_EN);
    assert.ok(a.warnings.includes("cv_empty"));
    assert.ok(a.requirements.length > 0);
    // Wording no lexicon knows is "to check" since 0.23.0, never "missing".
    assert.ok(a.requirements.every((r) => r.status === "missing" || r.status === "to_check"));
    assert.ok(a.requirements.filter((r) => r.status === "missing").length > a.requirements.length / 2);
    assert.ok((a.score ?? 0) < 30);
  });
  await test("posting without recognisable requirement: score is n/a, not invented", () => {
    const a = runDeterministicAnalysis(CV, "We are a friendly team in a sunny office, come and say hello to us.");
    assert.equal(a.score, null);
    assert.ok(a.warnings.includes("no_requirements_detected"));
  });

  // ─── Hybrid reconciliation ──────────────────────────────────────────────
  const aiReport: ATSReport = {
    overallScore: 95,
    scoreLabel: "Excellent",
    summary: "Strong match.",
    subScores: { keywords: 90, skills: 90, experience: 95, formatting: 90 },
    matchedKeywords: [{ term: "Docker", foundInSection: "skills.items" }],
    missingKeywords: ["React", "Terraform", "zero-downtime releases", "Rust", "German"],
    sectionFeedback: [{ section: "Summary", status: "warning", feedback: "Mention Kubernetes." }],
    strengths: ["Full-stack profile"],
    recommendations: ["Reword the summary around SaaS scale."],
    contextualMatches: [
      { requirement: "zero-downtime releases", cvEvidence: "Automated the release workflow with GitHub Actions, deploying every merge to production.", reasoning: "Deploying every merge safely to production is a zero-downtime release practice." },
      { requirement: "Terraform", cvEvidence: "Provisioned all infrastructure with Terraform modules.", reasoning: "Infrastructure as code." },
    ],
  };
  const ok = { status: "ok" as const };
  const hybrid = buildHybridAnalysis({ cv: CV, jobDescription: JD_EN, deterministic: detEn, deterministicStatus: ok, ai: aiReport, aiStatus: ok });

  await test("verified AI quote → contextual (half credit, evidence from the CV)", () => {
    const r = find(hybrid, "zero-downtime releases");
    assert.equal(r?.status, "contextual");
    assert.equal(r?.matchType, "contextual");
    assert.ok(r?.cvEvidence[0].excerpt.includes("GitHub Actions"));
    assert.equal(HYBRID_SCORING.statusCredit.contextual, 0.5);
  });
  await test("fabricated AI quote → unverified, flagged, zero credit", () => {
    const r = find(hybrid, "Terraform");
    assert.equal(r?.status, "unverified");
    assert.equal(r?.conflict, "ai_unverified_evidence");
    assert.equal(r?.cvEvidence.length, 0);
  });
  await test("AI says missing but the CV has it → deterministic evidence wins", () => {
    const r = find(hybrid, "React");
    assert.equal(r?.status, "matched");
    assert.equal(r?.conflict, "ai_missed_present");
  });
  await test("AI requirement absent from the posting is ignored", () => {
    assert.equal(find(hybrid, "Rust"), undefined);
    assert.ok(hybrid.conflicts.some((c) => c.kind === "ai_requirement_not_in_jd" && c.requirement === "Rust"));
  });
  await test("no double counting: one requirement per term across engines", () => {
    assert.equal(hybrid.requirements.filter((r) => r.name.toLowerCase() === "react").length, 1);
    assert.equal(hybrid.requirements.filter((r) => r.id === "language-german").length, 1);
  });
  await test("hybrid score: components add up, AI cannot inflate beyond evidence", () => {
    const sum = Math.round(hybrid.components.reduce((s, c) => s + c.contribution, 0));
    const capped = hybrid.caps.find((c) => c.id === "ai_uplift");
    if (capped) assert.equal(hybrid.scores.hybrid, capped.limit);
    else assert.equal(hybrid.scores.hybrid, sum);
    const reqPart = hybrid.components.find((c) => c.id === "requirements")!;
    const readPart = hybrid.components.find((c) => c.id === "readability")!;
    const evidenceOnly = (reqPart.value * reqPart.weight + readPart.value * readPart.weight) / (reqPart.weight + readPart.weight);
    assert.ok(hybrid.scores.hybrid! <= Math.round(evidenceOnly) + HYBRID_SCORING.maxAiUplift + 1);
    assert.equal(hybrid.complete, true);
  });
  await test("AI uplift cap with a very generous AI on a weak CV", () => {
    const weak = clone(CV);
    weak.skills = [];
    weak.projects = [];
    weak.personalInfo.techLine = "";
    weak.personalInfo.summary = "Developer.";
    const det = runDeterministicAnalysis(weak, JD_EN);
    const h = buildHybridAnalysis({ cv: weak, jobDescription: JD_EN, deterministic: det, deterministicStatus: ok, ai: { ...aiReport, overallScore: 100, contextualMatches: [] }, aiStatus: ok });
    assert.ok(h.caps.some((c) => c.id === "ai_uplift" || c.id === "critical_missing"));
    assert.ok(h.scores.hybrid! < 100);
  });
  await test("missing critical requirements cap the score", () => {
    const jd = "Platform engineer\nRequirements:\n- Strong Kubernetes, Terraform, Ansible, Rust and Go experience required";
    const det = runDeterministicAnalysis(clone(mockCV("sillage", "en")), jd);
    const h = buildHybridAnalysis({ cv: mockCV("sillage", "en"), jobDescription: jd, deterministic: det, deterministicStatus: ok, ai: null, aiStatus: { status: "skipped" } });
    const cap = h.caps.find((c) => c.id === "critical_missing");
    if (h.scores.hybrid !== null && cap) assert.ok(h.scores.hybrid <= cap.limit);
    assert.ok(h.requirements.filter((r) => r.importance === "critical" && r.status === "missing").length >= 3);
  });
  await test("recommendations: prioritised, traceable, flag missing facts", () => {
    const recs = hybrid.recommendations;
    assert.ok(recs.length > 0);
    const order = { high: 0, medium: 1, low: 2 };
    const det = recs.filter((r) => r.source === "deterministic" && r.kind !== "readability");
    for (let i = 1; i < det.length; i++) assert.ok(order[det[i - 1].priority] <= order[det[i].priority]);
    const terraform = recs.find((r) => r.requirement === "Terraform");
    assert.equal(terraform?.kind, "add_missing");
    assert.equal(terraform?.requiresUserInput, true);
    const cd = recs.find((r) => r.requirement === "zero-downtime releases");
    assert.equal(cd?.kind, "use_exact_term");
    assert.equal(cd?.requiresUserInput, false);
    assert.ok(recs.some((r) => r.source === "ai" && r.text === aiReport.recommendations[0]));
  });

  // ─── Engine failures ────────────────────────────────────────────────────
  await test("AI unavailable → deterministic-only hybrid, flagged partial", () => {
    const h = buildHybridAnalysis({ cv: CV, jobDescription: JD_EN, deterministic: detEn, deterministicStatus: ok, ai: null, aiStatus: { status: "failed", reason: "quota" } });
    assert.equal(h.complete, false);
    assert.equal(h.scores.ai, null);
    assert.equal(h.components.length, 2);
    assert.ok(Math.abs(h.components.reduce((s, c) => s + c.weight, 0) - 1) < 0.01, "weights renormalised");
    assert.ok(h.scores.hybrid !== null);
  });
  await test("deterministic engine failed → AI-only, contextual claims stay unverified", () => {
    const h = buildHybridAnalysis({ cv: CV, jobDescription: JD_EN, deterministic: null, deterministicStatus: { status: "failed", reason: "exception" }, ai: aiReport, aiStatus: ok });
    assert.equal(h.complete, false);
    assert.equal(h.scores.deterministic, null);
    assert.equal(h.scores.readability, null);
    assert.equal(find(h, "Terraform")?.status, "unverified");
    assert.equal(h.scores.hybrid, h.caps.length ? h.caps[h.caps.length - 1].limit : Math.round(h.components.reduce((s, c) => s + c.contribution, 0)));
  });
  await test("both engines down → nothing claimed", () => {
    const h = buildHybridAnalysis({ cv: CV, jobDescription: JD_EN, deterministic: null, deterministicStatus: { status: "failed" }, ai: null, aiStatus: { status: "failed" } });
    assert.equal(h.scores.hybrid, null);
    assert.equal(h.requirements.length, 0);
  });
  await test("AI priority can resolve ambiguous wording with a real quote", () => {
    const jobDescription = "Engineer\nWe only move forward with candidates who use Terraform.\nA background in Docker would be welcome.\nReact is required.\nExperience with PostgreSQL.";
    const deterministic = runDeterministicAnalysis(CV, jobDescription);
    assert.equal(find(deterministic, "Terraform")?.importance, "important");
    const h = buildHybridAnalysis({
      cv: CV, jobDescription, deterministic, deterministicStatus: ok, aiStatus: ok,
      ai: { ...aiReport, postingPriorities: [
        { requirement: "Terraform", importance: "critical", postingQuote: "We only move forward with candidates who use Terraform." },
        { requirement: "Docker", importance: "optional", postingQuote: "A background in Docker would be welcome." },
        { requirement: "React", importance: "optional", postingQuote: "React is required." },
        { requirement: "PostgreSQL", importance: "optional", postingQuote: "PostgreSQL is purely a bonus." },
      ] },
    });
    assert.equal(find(h, "Terraform")?.importance, "critical");
    assert.equal(find(h, "Docker")?.importance, "optional");
    assert.equal(find(h, "React")?.importance, "critical");
    assert.equal(find(h, "PostgreSQL")?.importance, "important");
  });

  // ─── Adaptation context ─────────────────────────────────────────────────
  await test("adaptation context: proven / reword / do-not-add, exact years, user facts", () => {
    const text = buildAdaptationInstruction({ analysis: hybrid, report: aiReport });
    assert.ok(text.includes("## 1. Proven requirements"));
    assert.ok(text.includes("## 2. Evidence already in the CV"));
    assert.ok(text.includes("GitHub Actions"), "reword item quotes real CV text");
    const doNotAdd = text.split("## 3. NOT demonstrated")[1]?.split("##")[0] ?? "";
    assert.ok(doNotAdd.includes("Terraform"));
    assert.ok(doNotAdd.includes("German"));
    assert.ok(!doNotAdd.includes("\"React\""));
    assert.ok(text.includes(`at least ${detEn.experience.months} months`), "experience stated in months, as a lower bound");
    assert.ok(text.includes("Reword the summary around SaaS scale."), "AI recommendation forwarded");
    assert.ok(text.includes("Summary: Mention Kubernetes."), "AI section feedback forwarded");
    assert.ok(!text.includes("ADDITIONAL USER INSTRUCTIONS"));

    const onlyMention = buildAdaptationInstruction({ analysis: hybrid, report: aiReport, userInstructions: "I don't have Terraform. Focus on Docker." });
    assert.ok(onlyMention.split("## 3. NOT demonstrated")[1]?.split("##")[0].includes("Terraform"));
    assert.ok(!onlyMention.includes("## 4. Confirmed by the user"));
    const withUser = buildAdaptationInstruction({
      analysis: hybrid, report: aiReport, confirmedIds: new Set([find(hybrid, "Terraform")!.id]),
      userInstructions: "Used Terraform on AWS infrastructure.",
    });
    const section3 = withUser.split("## 3. NOT demonstrated")[1]?.split("##")[0] ?? "";
    assert.ok(!section3.includes("Terraform"), "user-confirmed gap leaves the do-not-add list");
    assert.ok(withUser.includes("## 4. Confirmed by the user"));
    assert.ok(withUser.trim().endsWith("Used Terraform on AWS infrastructure."));
  });
  await test("adaptation context works without the AI report (partial analysis)", () => {
    const h = buildHybridAnalysis({ cv: CV, jobDescription: JD_EN, deterministic: detEn, deterministicStatus: ok, ai: null, aiStatus: { status: "skipped" } });
    const text = buildAdaptationInstruction({ analysis: h, report: null });
    assert.ok(text.includes("PARTIAL analysis"));
    assert.ok(text.length > 200);
  });

  // ─── Routes (simulated AI provider) ─────────────────────────────────────
  type Behaviour = (prompt: string) => { status: number; body: unknown };
  let behaviour: Behaviour = () => ({ status: 500, body: {} });
  const prompts: string[] = [];
  globalThis.fetch = (async (_input: string | URL | Request, init?: RequestInit) => {
    const body = JSON.parse(String(init?.body ?? "{}"));
    const prompt = (body.messages ?? []).map((m: { content: string }) => m.content).join("\n");
    prompts.push(prompt);
    const r = behaviour(prompt);
    return new Response(JSON.stringify(r.body), { status: r.status, headers: { "Content-Type": "application/json" } });
  }) as typeof fetch;
  const groqOk = (text: string) => ({ status: 200, body: { choices: [{ message: { content: text } }] } });
  const model = FALLBACK_MODELS.groq[0];

  const { POST: atsPOST } = await import("../src/app/api/ats-check/route");
  const { POST: refinePOST } = await import("../src/app/api/refine-cv/route");
  let ip = 0;
  const call = async (handler: (r: NextRequest) => Promise<Response>, url: string, payload: unknown) => {
    const res = await handler(new NextRequest(`http://localhost${url}`, { method: "POST", body: JSON.stringify(payload), headers: { "x-forwarded-for": `10.0.0.${++ip}` } }));
    return { status: res.status, json: (await res.json()) as Record<string, unknown> };
  };

  await test("route: invalid input → 400", async () => {
    assert.equal((await call(atsPOST, "/api/ats-check", { jobDescription: "", cvData: CV })).status, 400);
    assert.equal((await call(atsPOST, "/api/ats-check", { jobDescription: JD_EN, cvData: { nope: true } })).status, 400);
  });
  await test("route: no API key → deterministic analysis only, no AI call", async () => {
    prompts.length = 0;
    const { status, json } = await call(atsPOST, "/api/ats-check", { jobDescription: JD_EN, cvData: CV, provider: "groq" });
    const data = json as unknown as ATSCheckResponse;
    assert.equal(status, 200);
    assert.equal(prompts.length, 0);
    assert.equal(data.report, null);
    assert.equal(data.hybrid.complete, false);
    assert.deepEqual(data.hybrid.engines.ai, { status: "skipped", reason: "missing_key" });
    assert.ok(data.hybrid.scores.deterministic !== null);
  });
  await test("route: AI engine down → 200 with deterministic results + aiError", async () => {
    resetModelCooldowns();
    behaviour = () => ({ status: 500, body: { error: "boom" } });
    const { status, json } = await call(atsPOST, "/api/ats-check", { jobDescription: JD_EN, cvData: CV, provider: "groq", model, apiKey: "test-key" });
    const data = json as unknown as ATSCheckResponse;
    assert.equal(status, 200);
    assert.equal(data.hybrid.engines.ai.status, "failed");
    assert.ok(data.aiError?.error);
    assert.equal(data.hybrid.complete, false);
    assert.ok(data.hybrid.requirements.length > 0);
  });
  let routeHybrid: HybridATSAnalysis | null = null;
  let routeReport: ATSReport | null = null;
  await test("route: both engines → complete hybrid, AI contextual quote verified", async () => {
    resetModelCooldowns();
    const { contextualMatches, ...rest } = aiReport;
    behaviour = (prompt) => {
      assert.ok(prompt.includes("contextualMatches"), "prompt asks for contextual matches");
      return groqOk(JSON.stringify({ ...rest, contextualMatches }));
    };
    const { status, json } = await call(atsPOST, "/api/ats-check", { jobDescription: JD_EN, cvData: CV, provider: "groq", model, apiKey: "test-key" });
    const data = json as unknown as ATSCheckResponse;
    assert.equal(status, 200);
    assert.equal(data.hybrid.complete, true);
    assert.equal(data.model, model);
    assert.equal(find(data.hybrid, "zero-downtime releases")?.status, "contextual");
    assert.equal(find(data.hybrid, "Terraform")?.status, "unverified");
    // Existing keyword verifier still runs: "React" moved back to matched in the AI report itself.
    assert.ok(data.report?.matchedKeywords.some((k) => k.term === "React"));
    assert.ok(!data.report?.missingKeywords.includes("React"));
    routeHybrid = data.hybrid;
    routeReport = data.report;
  });
  await test("route: AI answer without contextualMatches still validates (backward compatible)", async () => {
    resetModelCooldowns();
    const legacy: Partial<ATSReport> = clone(aiReport);
    delete legacy.contextualMatches;
    behaviour = () => groqOk(JSON.stringify(legacy));
    const { status, json } = await call(atsPOST, "/api/ats-check", { jobDescription: JD_EN, cvData: CV, provider: "groq", model, apiKey: "test-key" });
    assert.equal(status, 200);
    assert.equal((json as unknown as ATSCheckResponse).hybrid.complete, true);
  });
  await test("adapt with AI: analysis context reaches the existing refine engine, CV comes back", async () => {
    assert.ok(routeHybrid);
    resetModelCooldowns();
    prompts.length = 0;
    const adapted = clone(CV);
    adapted.personalInfo.summary = "Full-stack developer with 5 years of experience shipping React and Node.js SaaS products, with continuous deployment via GitHub Actions.";
    behaviour = () => groqOk(JSON.stringify(adapted));
    const instruction = buildAdaptationInstruction({ analysis: routeHybrid!, report: routeReport, userInstructions: "" });
    const atsAdaptation = adaptationConstraints(routeHybrid!.requirements, new Set());
    const { status, json } = await call(refinePOST, "/api/refine-cv", { instruction, cvData: CV, jobDescription: JD_EN, atsAdaptation, provider: "groq", model, apiKey: "test-key" });
    assert.equal(status, 200, JSON.stringify(json).slice(0, 300));
    assert.equal(prompts.length, 1, "exactly one AI call — the analysis is reused, not recomputed");
    assert.ok(prompts[0].includes("NOT demonstrated in the CV — DO NOT ADD"));
    assert.ok(prompts[0].includes(JD_EN.split("\n")[0]), "job description forwarded");
    const refined = (json as { refinedCV: CVData }).refinedCV;
    assert.equal(refined.personalInfo.summary, adapted.personalInfo.summary);
    assert.deepEqual(refined.layout, CV.layout, "layout re-imposed by the existing engine");
    assert.deepEqual(refined.experiences.map((e) => e.id), CV.experiences.map((e) => e.id), "ids preserved");
  });
  await test("ATS refinement removes unconfirmed additions across the CV and keeps a confirmed skill", async () => {
    const jobDescription = `${JD_EN}\nAnsible would be an advantage.`;
    const analysis = buildHybridAnalysis({
      cv: CV, jobDescription, deterministic: runDeterministicAnalysis(CV, jobDescription),
      deterministicStatus: ok, ai: null, aiStatus: { status: "skipped" },
    });
    resetModelCooldowns();
    const invented = clone(CV);
    invented.personalInfo.summary = "Hands-on with Terraform and Ansible.";
    invented.experiences[0].bullets[0] = "Automated deployments with Ansible.";
    invented.skills[0].items += ", Terraform, Ansible, COBOL";
    invented.skills.push({ category: "Other", items: "COBOL" });
    invented.spokenLanguages.push("German");
    behaviour = () => groqOk(JSON.stringify(invented));
    const confirmedIds = new Set([find(analysis, "Terraform")!.id]);
    const instruction = buildAdaptationInstruction({ analysis, report: null, confirmedIds });
    const atsAdaptation = adaptationConstraints(analysis.requirements, confirmedIds);
    const { status, json } = await call(refinePOST, "/api/refine-cv", {
      instruction, cvData: CV, jobDescription, atsAdaptation, provider: "groq", model, apiKey: "test-key",
    });
    assert.equal(status, 200, JSON.stringify(json));
    const refined = (json as { refinedCV: CVData }).refinedCV;
    assert.equal(refined.personalInfo.summary, CV.personalInfo.summary);
    assert.equal(refined.experiences[0].bullets[0], CV.experiences[0].bullets[0]);
    assert.deepEqual(refined.spokenLanguages, CV.spokenLanguages);
    assert.ok(containsToken(refined.skills[0].items, "Terraform"));
    assert.ok(refined.skills.every((s) => !containsToken(s.items, "Ansible") && !containsToken(s.items, "COBOL")));
  });
  await test("regression: refine engine still enforces the real years of experience", async () => {
    resetModelCooldowns();
    const inflated = clone(CV);
    inflated.personalInfo.summary = "Full-stack developer with 9 years of experience.";
    behaviour = () => groqOk(JSON.stringify(inflated));
    const instruction = buildAdaptationInstruction({ analysis: routeHybrid!, report: routeReport });
    const { json } = await call(refinePOST, "/api/refine-cv", { instruction, cvData: CV, jobDescription: JD_EN, provider: "groq", model, apiKey: "test-key" });
    const refined = (json as { refinedCV: CVData }).refinedCV;
    assert.ok(!refined.personalInfo.summary.includes("9 years"));
    assert.ok(refined.personalInfo.summary.includes("5 years"), "the candidate's own, date-consistent claim");
  });

  // Ensures the evaluated-term helper refuses terms absent from the posting.
  await test("evaluateTerm refuses a term the posting never mentions", () => {
    assert.equal(evaluateTerm("Haskell", CV, JD_EN, "ai"), null);
  });

  console.log(`\n${passed} hybrid ATS checks passed.`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
