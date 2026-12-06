/**
 * Onboarding regression checks (no browser): the essentials tour stays at most
 * four steps whatever release.json contains, and returning users get at most
 * one "What's new" summary (none for fix-only updates).
 *
 *   npm run onboarding:check
 */
import fs from "node:fs";
import path from "node:path";
import manifest from "../release.json";
import { ESSENTIAL_STEPS, MAX_HIGHLIGHTS, MAX_TOUR_STEPS, planOnboarding, type OnboardingState } from "../src/lib/onboarding";
import type { Release } from "../src/lib/release";

let failures = 0;
let passed = 0;
function check(name: string, ok: unknown, detail?: unknown) {
  if (ok) passed++;
  else {
    failures++;
    console.error(`✗ ${name}`, detail === undefined ? "" : JSON.stringify(detail));
  }
}

const real = manifest.releases as Release[];
const current = real[0].version;
const feature = (version: string, ids: string[], extra: Partial<Release["features"] extends (infer F)[] | undefined ? F : never> = {}): Release => ({
  version,
  date: "2026-01-01",
  type: "feature",
  summary: { fr: "x", en: "x" },
  features: ids.map((id) => ({ id, title: { fr: id, en: id }, body: { fr: id, en: id }, ...extra })),
});
const fix = (version: string): Release => ({ version, date: "2026-01-01", type: "fix", summary: { fr: "x", en: "x" } });
const plan = (state: OnboardingState, app: string, releases: Release[], desktop = false) => planOnboarding(state, app, releases, { desktop });

// ── The tour itself ─────────────────────────────────────────────────────────
check("tour: at most four steps", ESSENTIAL_STEPS.length <= MAX_TOUR_STEPS && MAX_TOUR_STEPS === 4, ESSENTIAL_STEPS.length);
check("tour: start → edit → tailor → export", ESSENTIAL_STEPS.map((s) => s.id).join(",") === "start,edit,tailor,export");
check("tour: ends on the Export control", ESSENTIAL_STEPS.at(-1)?.targets[0] === "export");
{
  // Every target exists in the code, and every step has FR + EN texts.
  const src = fs.readdirSync(path.join(process.cwd(), "src"), { recursive: true, withFileTypes: true });
  const code = src.filter((e) => e.isFile() && /\.tsx?$/.test(e.name)).map((e) => fs.readFileSync(path.join(e.parentPath, e.name), "utf8")).join("\n");
  for (const s of ESSENTIAL_STEPS) for (const target of s.targets) check(`tour: data-tour="${target}" exists`, code.includes(`data-tour="${target}"`) || code.includes(`"${target}" : undefined`));
  const fr = JSON.parse(fs.readFileSync("messages/fr.json", "utf8")).Tour;
  const en = JSON.parse(fs.readFileSync("messages/en.json", "utf8")).Tour;
  for (const s of ESSENTIAL_STEPS) for (const k of [`${s.id}_title`, `${s.id}_body`]) check(`tour: ${k} in FR and EN`, fr[k] && en[k]);
  check("tour: FR/EN keys match", JSON.stringify(Object.keys(fr).sort()) === JSON.stringify(Object.keys(en).sort()));
}

// ── First run ───────────────────────────────────────────────────────────────
{
  const p = plan({ tourDone: false, seenVersion: null }, current, real);
  check("new user: the essentials tour, whatever the history", p.plan.kind === "tour" && p.markSeen, p);
  const many = [feature("9.0.0", Array.from({ length: 40 }, (_, i) => `f${i}`)), ...real];
  const q = plan({ tourDone: false, seenVersion: null }, "9.0.0", many);
  check("new user: 40 new features do not lengthen onboarding", q.plan.kind === "tour");
}

// ── Returning users ─────────────────────────────────────────────────────────
{
  const releases = [feature("0.9.0", ["c1", "c2"]), fix("0.8.1"), feature("0.8.0", ["b1", "b2"]), fix("0.7.1"), feature("0.7.0", ["a1"])];
  const p = plan({ tourDone: true, seenVersion: "0.7.0" }, "0.9.0", releases);
  check("skipped versions: one summary", p.plan.kind === "whats-new" && p.markSeen, p);
  if (p.plan.kind === "whats-new") {
    check("skipped versions: at most three highlights, newest first", p.plan.highlights.map((f) => f.id).join(",") === "c1,c2,b1", p.plan.highlights.map((f) => f.id));
    check("skipped versions: the rest is counted", p.plan.more === 1, p.plan.more);
    check("skipped versions: highlights capped", p.plan.highlights.length <= MAX_HIGHLIGHTS);
  }
  const again = plan({ tourDone: true, seenVersion: "0.9.0" }, "0.9.0", releases);
  check("after the summary (seen stored): nothing on restart", again.plan.kind === "none" && !again.markSeen);

  const fixOnly = plan({ tourDone: true, seenVersion: "0.8.0" }, "0.8.1", [fix("0.8.1"), ...releases.slice(2)]);
  check("fix-only update: silent, version stored", fixOnly.plan.kind === "none" && fixOnly.markSeen, fixOnly);

  const legacy = plan({ tourDone: true, seenVersion: null }, "0.9.0", releases);
  check("tour done before version tracking: nothing, version stored", legacy.plan.kind === "none" && legacy.markSeen);

  const downgrade = plan({ tourDone: true, seenVersion: "1.0.0" }, "0.9.0", releases);
  check("older app than seen version: nothing", downgrade.plan.kind === "none" && !downgrade.markSeen);
}
{
  // Desktop-only highlights stay out of the web summary.
  const releases = [feature("0.9.0", ["desk"], { desktopOnly: true }), feature("0.8.0", ["x"])];
  const web = plan({ tourDone: true, seenVersion: "0.8.0" }, "0.9.0", releases, false);
  check("web: no relevant highlight → no summary, version stored", web.plan.kind === "none" && web.markSeen, web);
  const desk = plan({ tourDone: true, seenVersion: "0.8.0" }, "0.9.0", releases, true);
  check("desktop: desktop highlight shown", desk.plan.kind === "whats-new");
}
{
  const [latestFeature, previousFeature] = real.filter((r) => r.type === "feature");
  const p = plan({ tourDone: true, seenVersion: previousFeature.version }, current, real, true);
  check(`real manifest: ${previousFeature.version} → ${current} shows one capped summary`, p.plan.kind === "whats-new" && p.markSeen && p.plan.highlights.length <= MAX_HIGHLIGHTS, p);

  if (latestFeature.version !== current) {
    const fixOnly = plan({ tourDone: true, seenVersion: latestFeature.version }, current, real, true);
    check(`real manifest: ${latestFeature.version} → ${current} stores the version silently`, fixOnly.plan.kind === "none" && fixOnly.markSeen, fixOnly);
  }
}

console.log(`${passed} checks passed${failures ? `, ${failures} failed` : ""}.`);
process.exit(failures ? 1 : 0);
