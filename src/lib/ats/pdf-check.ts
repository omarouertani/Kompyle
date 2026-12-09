/**
 * ATS check of the FINAL PDF: reads the text layer of the exported file (the
 * bytes the user downloads) and reports what an applicant tracking system can
 * detectably get wrong. The CV-data checks (`readabilityReport`) judge the
 * content; this judges the file.
 *
 * - The text is shown in FILE ORDER (content stream), what a plain extractor
 *   returns. When a page has two columns, the line-by-line reading (what a
 *   layout-blind parser returns) is given too, since it mixes the columns.
 * - Expectations come from the same visibility rules as the text exports
 *   (`buildExportModel`): hidden content is never expected in the PDF.
 *
 * Pure functions: testable in Node (scripts/check-pdf-ats.ts).
 */

import type { CVData } from "@/types/cv";
import { buildExportModel, type CVExportModel } from "@/lib/cv-export-model";
import { cvToTextParts } from "@/lib/cv-text";
import { findGutter, rowText, type PdfPageItems, type PdfTextItem } from "@/lib/cv-import/pdf-layout";
import { stripHtml } from "@/utils/strip-html";

export type PdfIssueId =
  | "no_text"
  | "contact_missing"
  | "contact_split"
  | "contact_link_only"
  | "heading_missing"
  | "content_missing"
  | "order_mismatch"
  | "date_detached"
  | "columns"
  | "garbled"
  | "spaced_letters";

export type PdfIssueSeverity = "error" | "warning";

export interface PdfIssue {
  id: PdfIssueId;
  severity: PdfIssueSeverity;
  /** Pages concerned (1-based), when the issue is tied to pages. */
  pages?: number[];
  /** Examples to show (values, labels), already limited. */
  values?: string[];
  /** Total count behind `values` (may exceed the examples shown). */
  count?: number;
}

export type ContactField = "name" | "email" | "phone" | "linkedin" | "portfolio" | "location";

export interface ContactCheck {
  field: ContactField;
  value: string;
  /** found: readable as is; split: present only once spaces are removed
   *  (a parser will not recognise it); link_only: the address is only in a
   *  clickable link (parsers read the text, not links); missing: absent. */
  status: "found" | "split" | "link_only" | "missing";
}

export interface PdfAtsReport {
  pageCount: number;
  /** Text layer in file order, pages separated by a blank line. */
  text: string;
  /** Line-by-line reading across the full width, only when a page has columns. */
  rowText: string | null;
  /** Pages laid out in two columns (1-based). */
  columnPages: number[];
  contacts: ContactCheck[];
  /** Visible CV entries (titles, organisations, skills…) found in the text. */
  coverage: { found: number; total: number };
  /** Errors first, then warnings. */
  issues: PdfIssue[];
}

const MAX_EXAMPLES = 5;
/** Below this many letters/digits the file has no usable text layer. */
const MIN_TEXT_CHARS = 40;
/** A job's date further than this (characters) from its title/organisation is detached. */
const DATE_DISTANCE = 240;

// ─── Text normalisation ──────────────────────────────────────────────────

/** Case, accents, ligatures, dashes and quotes folded; spaces collapsed. */
export function fold(s: string): string {
  return s
    .normalize("NFKD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/[‐-―−]/g, "-")
    .replace(/[‘’‛`´]/g, "'")
    .replace(/[“”«»]/g, '"')
    .replace(/\s+/g, " ")
    .trim();
}

/** Folded, without any whitespace nor hyphen (line wraps, hyphenation). */
const squash = (s: string) => fold(s).replace(/[\s-]+/g, "");

const plain = (s?: string) => stripHtml(s ?? "").replace(/ /g, " ").trim();

/** URL without scheme, `www.` and trailing slash. */
const bareUrl = (s: string) => fold(s).replace(/^[a-z]+:\/\//, "").replace(/^www\./, "").replace(/\/+$/, "");

// ─── Reading the text layer ──────────────────────────────────────────────

/** Text of one page in FILE ORDER (content stream), lines rebuilt from positions. */
export function streamText(items: PdfTextItem[]): string {
  let out = "";
  let prev: PdfTextItem | null = null;
  let breakNext = false;
  for (const it of items) {
    if (!it.str.trim()) {
      // pdf.js emits empty items for line ends and visible spaces.
      if (it.eol) breakNext = true;
      else if (it.str && prev) out += " ";
      continue;
    }
    if (prev) {
      const sameLine = Math.abs(it.y - prev.y) <= Math.max(2, Math.min(it.size, prev.size) * 0.45);
      if (breakNext || prev.eol || !sameLine) out += "\n";
      else {
        const gap = it.x - (prev.x + prev.width);
        if (gap > it.size * 0.18 && !out.endsWith(" ") && !it.str.startsWith(" ")) out += " ";
      }
    }
    out += it.str;
    prev = it;
    breakNext = false;
  }
  return out
    .split("\n")
    .map((l) => l.replace(/[ \t]+/g, " ").trim())
    .filter(Boolean)
    .join("\n");
}

const meaningful = (s: string) => (s.match(/[\p{L}\p{N}]/gu) ?? []).length;

// ─── Expectations (visible CV content) ───────────────────────────────────

interface Expected {
  contacts: Array<{ field: ContactField; value: string }>;
  headings: string[];
  anchors: string[];
  jobs: Array<{ label: string; keys: string[]; date: string }>;
}

function expectations(cv: CVData, model: CVExportModel): Expected {
  const parts = cvToTextParts(cv, model);
  const exported = fold(parts.map((p) => p.text).join("\n"));
  const d = model.data;
  const pi = d.personalInfo;
  const visible = new Set(model.blocks.filter((b) => b.kind === "section").map((b) => b.id));

  // A contact is expected when the text exports print it (same visibility rule).
  const contacts: Expected["contacts"] = [];
  if (model.header.name && plain(pi.name)) contacts.push({ field: "name", value: plain(pi.name) });
  for (const field of ["email", "phone", "linkedin", "portfolio", "location"] as const) {
    const value = plain(pi[field]);
    if (value && exported.includes(fold(value))) contacts.push({ field, value });
  }

  const headings = parts.flatMap((p) => (p.kind === "section" && p.title ? [plain(p.title)] : [])).filter(Boolean);

  const anchors: string[] = [];
  const add = (...values: Array<string | undefined>) => {
    for (const v of values) {
      const s = plain(v);
      if (s.length >= 2 && s.length <= 90) anchors.push(s);
    }
  };
  const jobs: Expected["jobs"] = [];
  if (visible.has("experience")) {
    for (const e of d.experiences ?? []) {
      add(e.title, e.org);
      const keys = [plain(e.org), plain(e.title)].filter(Boolean);
      if (keys.length) jobs.push({ label: keys.join(" · "), keys, date: plain(e.date) });
    }
  }
  if (visible.has("education")) for (const e of d.education ?? []) add(e.degree, e.institution);
  if (visible.has("projects")) for (const p of d.projects ?? []) add(p.title);
  if (visible.has("skills")) {
    for (const g of d.skills ?? []) add(g.category, ...plain(g.items).split(/[,;•·|\n]+/));
  }
  if (visible.has("languages")) for (const l of d.spokenLanguages ?? []) add(l);

  return { contacts, headings, anchors: [...new Set(anchors)], jobs };
}

// ─── Checks ──────────────────────────────────────────────────────────────

/** Fields whose loss blocks the application (no way to identify or reach the candidate). */
const CRITICAL_CONTACTS: ReadonlySet<ContactField> = new Set(["name", "email", "phone"]);

function checkContact(field: ContactField, value: string, folded: string, squashed: string, links: string[]): ContactCheck {
  if (field === "phone") {
    const digits = value.replace(/\D/g, "");
    const textDigits = folded.replace(/[\s().+\-/]/g, "");
    const found = folded.includes(fold(value)) || (digits.length >= 6 && textDigits.includes(digits));
    return { field, value, status: found ? "found" : "missing" };
  }
  const needle = field === "linkedin" || field === "portfolio" ? bareUrl(value) : fold(value);
  if (folded.includes(needle)) return { field, value, status: "found" };
  if (squashed.includes(needle.replace(/[\s-]+/g, ""))) return { field, value, status: "split" };
  const linked = (field === "linkedin" || field === "portfolio") && links.some((l) => bareUrl(l) === needle);
  return { field, value, status: linked ? "link_only" : "missing" };
}

function allIndexes(folded: string, needle: string): number[] {
  const out: number[] = [];
  if (!needle) return out;
  for (let i = folded.indexOf(needle); i >= 0; i = folded.indexOf(needle, i + 1)) out.push(i);
  return out;
}

const issue = (id: PdfIssueId, severity: PdfIssueSeverity, values?: string[], extra: Partial<PdfIssue> = {}): PdfIssue => ({
  id,
  severity,
  ...(values ? { values: values.slice(0, MAX_EXAMPLES), count: values.length } : {}),
  ...extra,
});

/** Analyses the pages of the exported PDF (and its link URLs) against the CV it was made from. */
export function analyzePdfText(pages: PdfPageItems[], cv: CVData, links: string[] = []): PdfAtsReport {
  const texts = pages.map((p) => streamText(p.items));
  const text = texts.join("\n\n");
  const columnPages = pages.flatMap((p, i) => (findGutter(p.items.filter((it) => it.str.trim()), p.width) !== null ? [i + 1] : []));
  const base = {
    pageCount: pages.length,
    text,
    rowText: columnPages.length ? pages.map((p) => rowText(p.items)).join("\n\n") : null,
    columnPages,
  };

  const model = buildExportModel(cv);
  const expected = expectations(cv, model);

  if (meaningful(text) < MIN_TEXT_CHARS) {
    return {
      ...base,
      contacts: expected.contacts.map((c) => ({ ...c, status: "missing" as const })),
      coverage: { found: 0, total: expected.anchors.length },
      issues: [issue("no_text", "error")],
    };
  }

  const folded = fold(text);
  const squashed = squash(text);
  const issues: PdfIssue[] = [];

  // Contact details: the ATS fills the candidate's record from them.
  const contacts = expected.contacts.map((c) => checkContact(c.field, c.value, folded, squashed, links));
  const fieldsWith = (status: ContactCheck["status"]) => contacts.filter((c) => c.status === status).map((c) => c.field);
  for (const [id, status] of [["contact_missing", "missing"], ["contact_split", "split"]] as const) {
    const fields = fieldsWith(status);
    const critical = fields.filter((f) => CRITICAL_CONTACTS.has(f));
    const minor = fields.filter((f) => !CRITICAL_CONTACTS.has(f));
    if (critical.length) issues.push(issue(id, "error", critical));
    if (minor.length) issues.push(issue(id, "warning", minor));
  }
  const linkOnly = fieldsWith("link_only");
  if (linkOnly.length) issues.push(issue("contact_link_only", "warning", linkOnly));

  // Section headings: parsers split the CV into sections with them.
  const missingHeadings = expected.headings.filter((h) => !folded.includes(fold(h)) && !squashed.includes(squash(h)));
  if (missingHeadings.length) issues.push(issue("heading_missing", "warning", missingHeadings));

  // Entries (job titles, organisations, degrees, skills…).
  const missingAnchors = expected.anchors.filter((a) => !squashed.includes(squash(a)));
  const coverage = { found: expected.anchors.length - missingAnchors.length, total: expected.anchors.length };
  if (missingAnchors.length) issues.push(issue("content_missing", "warning", missingAnchors));

  // Jobs read in the CV's order, each with its own dates nearby.
  const outOfOrder: string[] = [];
  const detached: string[] = [];
  let cursor = 0;
  for (const job of expected.jobs) {
    // An organisation or title can also be named elsewhere (summary, another
    // job): the job's own entry is the mention nearest to its dates.
    const mentions = job.keys.flatMap((k) => allIndexes(folded, fold(k))).sort((a, b) => a - b);
    if (!mentions.length) continue;
    const date = fold(job.date);
    const dates = date && meaningful(date) >= 2 ? allIndexes(folded, date) : [];
    let at = mentions.find((i) => i >= cursor) ?? mentions[0];
    if (dates.length) {
      let best = Infinity;
      for (const m of mentions) {
        for (const d of dates) {
          const distance = Math.abs(d - m);
          if (distance < best) [best, at] = [distance, m];
        }
      }
      if (best > DATE_DISTANCE) detached.push(job.label);
    }
    if (at < cursor) outOfOrder.push(job.label);
    else cursor = at + 1;
  }
  if (outOfOrder.length) issues.push(issue("order_mismatch", "warning", outOfOrder));
  if (detached.length) issues.push(issue("date_detached", "warning", detached));

  if (columnPages.length) issues.push(issue("columns", "warning", undefined, { pages: columnPages }));

  // Characters a parser cannot map back to text (missing font mapping, icon
  // fonts, ligatures kept as single glyphs).
  const garbled = text.match(/[�-ﬀ-ﬆ\u0000-\u0008\u000B\u000C\u000E-\u001F]/g) ?? [];
  if (garbled.length) {
    const samples = [...new Set(garbled)].map((c) => `U+${c.codePointAt(0)!.toString(16).toUpperCase().padStart(4, "0")}`);
    issues.push(issue("garbled", "warning", samples, { count: garbled.length }));
  }

  // Letter-spaced words ("J A N E"): read as separate letters.
  const spaced = [...text.matchAll(/(?<![\p{L}\p{N}])(?:\p{L} ){3,}\p{L}(?![\p{L}\p{N}])/gu)].map((m) => m[0]);
  if (spaced.length) issues.push(issue("spaced_letters", "warning", [...new Set(spaced)]));

  issues.sort((a, b) => (a.severity === b.severity ? 0 : a.severity === "error" ? -1 : 1));
  return { ...base, contacts, coverage, issues };
}
