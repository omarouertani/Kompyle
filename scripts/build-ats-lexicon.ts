/**
 * Builds the ESCO part of the ATS lexicon (src/lib/ats/lexicon/esco-*.json):
 * skills in three languages, and job titles with their ISCO-08 group.
 *
 *   npm run ats:lexicon            # downloads from the ESCO API (about 170 requests)
 *   npm run ats:lexicon -- <dir>   # keeps the downloaded pages in <dir> and reuses them
 *
 * Maintainers only: the files are committed, so neither the app nor CI contacts
 * ESCO. This service uses the ESCO classification of the European Commission.
 * The result is a MODIFIED version: skill labels only, folded, long labels dropped.
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { gzipSync } from "node:zlib";
import { foldPhrase } from "../src/lib/ats/fold";

const VERSION = "v1.2.1";
const LANGS = ["fr", "en", "de"] as const;
const PAGE = 100;
const MAX_WORDS = 5;
const OUT = join(process.cwd(), "src/lib/ats/lexicon");
const cache = process.argv[2];

type Kind = "skill" | "occupation";
interface Skill { uri: string; code?: string; preferredLabel?: Record<string, string>; alternativeLabel?: Record<string, string[]> }
interface Page { total: number; _embedded?: { results?: Skill[] } }
type Slim = Pick<Skill, "uri" | "code" | "preferredLabel" | "alternativeLabel">;

const pick = <T,>(o: Record<string, T> | undefined) => Object.fromEntries(LANGS.filter((l) => o?.[l]).map((l) => [l, o![l]])) as Record<string, T>;

async function page(kind: Kind, offset: number): Promise<{ total: number; skills: Slim[] }> {
  const file = cache ? join(cache, `${kind === "skill" ? "" : `${kind}-`}${VERSION}-${offset}.json`) : null;
  if (file && existsSync(file)) return JSON.parse(readFileSync(file, "utf8"));
  const url = `https://ec.europa.eu/esco/api/search?type=${kind}&language=en&full=true&limit=${PAGE}&offset=${offset}&selectedVersion=${VERSION}`;
  for (let attempt = 1; ; attempt++) {
    try {
      const res = await fetch(url, { signal: AbortSignal.timeout(60_000) });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const body = (await res.json()) as Page;
      const skills = (body._embedded?.results ?? []).map((s) => ({ uri: s.uri, ...(kind === "occupation" ? { code: s.code } : {}), preferredLabel: pick(s.preferredLabel), alternativeLabel: pick(s.alternativeLabel) }));
      const result = { total: body.total, skills };
      if (file) writeFileSync(file, JSON.stringify(result));
      return result;
    } catch (error) {
      if (attempt === 4) throw new Error(`ESCO ${kind} page ${offset}: ${String(error)}`);
      await new Promise((r) => setTimeout(r, attempt * 2000));
    }
  }
}

async function download(kind: Kind): Promise<Slim[]> {
  const first = await page(kind, 0);
  const pages = Math.ceil(first.total / PAGE);
  const all: Slim[][] = [first.skills];
  let next = 1;
  await Promise.all(Array.from({ length: 3 }, async () => {
    while (next < pages) { const i = next++; all[i] = (await page(kind, i)).skills; }
  }));
  const items = [...new Map(all.flat().map((s) => [s.uri, s])).values()].sort((a, b) => (a.uri < b.uri ? -1 : 1));
  if (items.length !== first.total) throw new Error(`Expected ${first.total} ${kind}s, got ${items.length}`);
  return items;
}

async function main() {
  if (cache) mkdirSync(cache, { recursive: true });
  const skills = await download("skill");

  const usable = (label: string) => {
    const key = foldPhrase(label.replace(/\([^)]*\)/g, " "));
    return key.length >= 4 && key.split(" ").length <= MAX_WORDS ? key : "";
  };
  let size = 0;
  for (const lang of LANGS) {
    // One row per skill, same order in every language: "preferred|alternative|alternative".
    const rows = skills.map((s) => {
      const preferred = usable(s.preferredLabel?.[lang] ?? "");
      const others = new Set((s.alternativeLabel?.[lang] ?? []).map(usable).filter((k) => k && k !== preferred));
      return [preferred, ...others].join("|");
    });
    const json = JSON.stringify({ source: "ESCO classification of the European Commission, modified by Kompyle", version: VERSION, rows });
    writeFileSync(join(OUT, `esco-${lang}.json`), `${json}\n`);
    size += gzipSync(json).length;
  }
  // One row per job title, all languages together: "ISCO group|label|label". ESCO writes "infirmier/infirmière".
  const occupations = await download("occupation");
  const titles = occupations.map((o) => {
    const labels = LANGS.flatMap((l) => [o.preferredLabel?.[l] ?? "", ...(o.alternativeLabel?.[l] ?? [])]).flatMap((label) => label.split("/")).map(usable).filter(Boolean);
    return [(o.code ?? "").slice(0, 4), ...new Set(labels)].join("|");
  });
  const titlesJson = JSON.stringify({ source: "ESCO classification of the European Commission, modified by Kompyle", version: VERSION, rows: titles });
  writeFileSync(join(OUT, "esco-occupations.json"), `${titlesJson}\n`);
  size += gzipSync(titlesJson).length;
  console.log(`${occupations.length} job titles`);
  console.log(`${skills.length} skills (${VERSION}), ${(size / 1e6).toFixed(2)} MB compressed`);
  if (size > 3e6) throw new Error("Lexicon above the 3 MB budget");
}

void main();
