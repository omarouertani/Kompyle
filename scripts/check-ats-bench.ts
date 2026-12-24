/**
 * ATS benchmark on fictional postings of twelve trades, in French, English and German.
 *
 *   npm run ats:bench                 # both sets, thresholds enforced (CI)
 *   npm run ats:bench -- --guide      # the 40 working postings only, with details
 *   npm run ats:bench -- --held-out   # the 20 set-aside postings only
 *
 * No AI, no network. Thresholds come from
 * docs/superpowers/specs/2026-12-23-ats-all-trades-design.md.
 */
import { mockCV } from "../src/lib/mock-cv";
import type { CVData } from "../src/types/cv";
import { runDeterministicAnalysis } from "../src/lib/ats/deterministic-engine";
import { degreeLevel, LANGUAGE_NAMES } from "../src/lib/ats/jd-requirements";
import { normalizeText } from "../src/lib/ats/matching";
import { foldTokens } from "../src/lib/ats/fold";
import type { DeterministicRequirement } from "../src/lib/ats/types";
import type { BenchCv, BenchPosting } from "./ats-bench/format";
import { GUIDE } from "./ats-bench/postings";
import { HELD_OUT } from "./ats-bench/held-out";

const THRESHOLDS = { found: 0.9, falseRate: 0.05, wrongMissing: 0.02, tradeFound: 0.8, ms60: 100, ms300: 400 };
/** Shared CI runners vary: only a clear slowdown fails there. */
const SPEED_MARGIN = 3;

export function benchCv(b: BenchCv, lang: "fr" | "en" | "de"): CVData {
  const base = mockCV("sillage", lang === "de" ? "en" : lang);
  return {
    ...base,
    personalInfo: { ...base.personalInfo, role: b.role, techLine: "", summary: b.summary ?? "", certifications: b.certs ?? "" },
    experiences: b.exp.map((line, i) => {
      const [title, date, bullets] = line.split(" | ");
      return { ...base.experiences[0], id: `x${i}`, title, org: "Exemple SA", date, bullets: bullets.split(" ; ") };
    }),
    skills: b.skills ? [{ ...base.skills[0], category: "Skills", items: b.skills }] : [],
    education: (b.edu ?? []).map((degree, i) => ({ ...base.education[0], id: `e${i}`, degree, institution: "", date: "2014" })),
    projects: [],
    customSections: [],
    spokenLanguages: b.langs ?? [],
  } as CVData;
}

interface Key { text: string; shown: boolean | null; mandatory: boolean }
interface Line { mark: string; text: string; keys: Key[] }

export function parsePosting(text: string): { lines: Line[]; plain: string } {
  const lines = text.split("\n").filter(Boolean).map((raw): Line => {
    const mark = "#-!+~".includes(raw[0]) && raw[1] === " " ? raw[0] : "-";
    const body = mark === raw[0] ? raw.slice(2) : raw;
    const keys = [...body.matchAll(/\[\[(.+?)([=!]?)\]\]/g)].map((m) => ({ text: m[1], shown: m[2] ? m[2] === "=" : null, mandatory: mark === "!" }));
    return { mark, keys, text: body.replace(/\[\[(.+?)[=!]?\]\]/g, "$1") };
  });
  return { lines, plain: lines.map((l) => (l.mark === "#" || !text.includes("# ") ? l.text : `- ${l.text}`)).join("\n") };
}

const isEducation = (k: string) => !!degreeLevel(k) || /^(?:studium|ausbildung|kaufmännische ausbildung|bep|cap\b.*|diplôme.*|.*degree)$/iu.test(k);

function covers(r: DeterministicRequirement, key: string): boolean {
  const years = /^(\d+)\+? ?(?:ans?|years?|jahre)/iu.exec(key);
  if (years && r.years?.required === Number(years[1])) return true;
  if (r.category === "language") return (LANGUAGE_NAMES[r.id.replace("language-", "")] ?? []).some((n) => normalizeText(key).includes(n));
  if (r.category === "education" && isEducation(key)) return true;
  const wanted = foldTokens(key).map((t) => t.key);
  const named = new Set(foldTokens(r.name).map((t) => t.key));
  return wanted.length > 0 && wanted.filter((w) => named.has(w)).length / wanted.length >= 0.5;
}

interface Tally { keys: number; mandatory: number; found: number; judged: number; reqs: number; falses: number; toCheck: number; shown: number; wrongMissing: number; absent: number; wrongMatch: number; withheld: number; postings: number }
const empty = (): Tally => ({ keys: 0, mandatory: 0, found: 0, judged: 0, reqs: 0, falses: 0, toCheck: 0, shown: 0, wrongMissing: 0, absent: 0, wrongMatch: 0, withheld: 0, postings: 0 });

function evaluate(p: BenchPosting, details: string[]): Tally {
  const t = empty();
  const { lines, plain } = parsePosting(p.text);
  const cv = benchCv(p.cv, p.lang);
  const a = runDeterministicAnalysis(cv, plain);
  if (JSON.stringify(runDeterministicAnalysis(cv, plain)) !== JSON.stringify(a)) details.push(`${p.id}: NOT DETERMINISTIC`);
  t.postings = 1;
  if (a.score === null) { t.withheld = 1; details.push(`${p.id}: score withheld`); }
  const norm = (s: string | null) => normalizeText(s ?? "").replace(/…$/, "");
  const lineOf = (r: DeterministicRequirement) => lines.find((l) => norm(r.jdEvidence) && norm(l.text).includes(norm(r.jdEvidence)));
  for (const line of lines) {
    const here = a.requirements.filter((r) => lineOf(r) === line);
    for (const k of line.keys) {
      t.keys++;
      const hits = here.filter((r) => covers(r, k.text));
      // A term also asked for elsewhere is reported once, on its strongest line.
      if (!hits.length) hits.push(...a.requirements.filter((r) => covers(r, k.text)));
      const judged = hits.filter((r) => (r.status as string) !== "to_check");
      if (k.mandatory) { t.mandatory++; if (hits.length) t.found++; else details.push(`${p.id}: not found        "${k.text}"`); if (judged.length) t.judged++; }
      const status = judged[0]?.status;
      if (k.shown === true) { t.shown++; if (status === "missing") { t.wrongMissing++; details.push(`${p.id}: wrongly missing  "${k.text}"`); } else if (hits.length && status !== "matched") details.push(`${p.id}:   (${status ?? "to_check"} though shown) "${k.text}"`); }
      if (k.shown === false) { t.absent++; if (status === "matched" && !judged[0].alternatives) { t.wrongMatch++; details.push(`${p.id}: wrongly matched  "${k.text}"`); } }
    }
  }
  for (const r of a.requirements) {
    const line = lineOf(r);
    if (line?.mark === "~") continue;
    t.reqs++;
    if ((r.status as string) === "to_check") { t.toCheck++; details.push(`${p.id}:   to check: "${r.name}"`); }
    if (!line || !"!+".includes(line.mark) || !line.keys.some((k) => covers(r, k.text))) { t.falses++; details.push(`${p.id}: false requirement "${r.name}" (${r.category}) ← ${r.jdEvidence}`); }
  }
  return t;
}

const add = (a: Tally, b: Tally) => { for (const k of Object.keys(a) as (keyof Tally)[]) a[k] += b[k]; };
const pct = (n: number, d: number) => (d ? `${((100 * n) / d).toFixed(1)} %` : "n/a");

function run(name: string, set: BenchPosting[], verbose: boolean): string[] {
  const total = empty();
  const trades = new Map<string, Tally>();
  const details: string[] = [];
  for (const p of set) {
    const t = evaluate(p, details);
    add(total, t);
    if (!trades.has(p.trade)) trades.set(p.trade, empty());
    add(trades.get(p.trade)!, t);
  }
  console.log(`\n${name}: ${set.length} postings, ${total.keys} annotated requirements`);
  console.log(`  mandatory requirements found     ${pct(total.found, total.mandatory)}  (judged, not only "to check": ${pct(total.judged, total.mandatory)})`);
  console.log(`  false requirements               ${pct(total.falses, total.reqs)}  (${total.falses}/${total.reqs})`);
  console.log(`  "missing" while the CV shows it  ${pct(total.wrongMissing, total.shown)}  (${total.wrongMissing}/${total.shown})`);
  console.log(`  matched while the CV lacks it    ${pct(total.wrongMatch, total.absent)}  (${total.wrongMatch}/${total.absent})`);
  console.log(`  "to check" lines                 ${pct(total.toCheck, total.reqs)}   scores withheld: ${total.withheld}/${total.postings}`);
  console.log(`  by trade: ${[...trades].map(([k, t]) => `${k} ${pct(t.found, t.mandatory)}`).join(" · ")}`);
  if (verbose) for (const d of details) console.log(`    ${d}`);
  const fails: string[] = [];
  const check = (ok: boolean, text: string) => { if (!ok) fails.push(`${name}: ${text}`); };
  check(total.found / total.mandatory >= THRESHOLDS.found, "mandatory requirements found below 90 %");
  check(total.falses / total.reqs <= THRESHOLDS.falseRate, "false requirements above 5 %");
  check(total.wrongMissing / total.shown <= THRESHOLDS.wrongMissing, '"missing" while shown above 2 %');
  for (const [k, t] of trades) check(t.found / t.mandatory >= THRESHOLDS.tradeFound, `${k} below 80 %`);
  check(!details.some((d) => d.includes("NOT DETERMINISTIC")), "output changes between two runs");
  return fails;
}

function speed(): string[] {
  const all = GUIDE.map((p) => parsePosting(p.text).plain.split("\n")).flat();
  const cv = mockCV("sillage", "fr");
  const fails: string[] = [];
  runDeterministicAnalysis(cv, all.slice(0, 60).join("\n"));
  for (const [n, limit] of [[60, THRESHOLDS.ms60], [300, THRESHOLDS.ms300]] as const) {
    const posting = Array.from({ length: n }, (_, i) => all[i % all.length]).join("\n");
    const runs = Array.from({ length: 5 }, () => { const s = performance.now(); runDeterministicAnalysis(cv, posting); return performance.now() - s; }).sort((a, b) => a - b);
    console.log(`  ${n} lines: ${runs[2].toFixed(0)} ms median (target ${limit} ms)`);
    if (runs[2] > limit * SPEED_MARGIN) fails.push(`${n} lines slower than ${limit * SPEED_MARGIN} ms`);
  }
  return fails;
}

const only = process.argv.includes("--guide") ? "guide" : process.argv.includes("--held-out") ? "held-out" : null;
const verbose = only !== null && !process.argv.includes("--summary");
const failures: string[] = [];
if (only !== "held-out") failures.push(...run("Working postings", GUIDE, verbose));
if (only !== "guide") failures.push(...run("Set-aside postings", HELD_OUT, verbose));
console.log("\nSpeed");
failures.push(...speed());
if (failures.length) { console.error(`\n${failures.map((f) => `✗ ${f}`).join("\n")}`); process.exit(1); }
console.log("\n✓ ATS benchmark passed");
