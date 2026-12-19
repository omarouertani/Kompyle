/**
 * Editor reliability regressions (fictional Jane Doe data only):
 * - hidden content stays out of PDF, Word and TXT; visible free text is in
 *   Word and TXT exactly once;
 * - and the other editor checks added below.
 *
 *   npm run editor:check
 *
 * Generated files are written to KOMPYLE_CHECK_OUT (default: OS temp dir) so
 * they can be opened and inspected.
 */
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import React from "react";
import { renderToBuffer, type DocumentProps } from "@react-pdf/renderer";
import { extractText } from "unpdf";
import CVTemplateCanadian from "../src/components/cv/CVTemplateCanadian";
import { mockCV } from "../src/lib/mock-cv";
import { getSectionLabel, computePaginatedFlow, experienceFragments, fragmentRange, getParentSectionId, pagesFromPositions, paginationChoiceOf, removeLayoutPage, setPaginationChoice, settleBlockState, switchCVTemplate, type EntryParts } from "../src/lib/cv-layout";
import { markUndoableChange, undoablePrevious } from "../src/lib/undoable-change";
import { buildExportModel } from "../src/lib/cv-export-model";
import { cvToDocxBuffer } from "../src/lib/cv-docx";
import { cvToPlainText } from "../src/lib/cv-text";
import { extractDocxText } from "../src/lib/cv-import/docx-text";
import type { CVData, CVLang, ElementPosition } from "../src/types/cv";
import { deleteSelection, hideSections, sectionsOf } from "../src/lib/canvas-delete";
import { parseFontSize } from "../src/lib/font-size";
import { DocumentUndo, aliasDocKey, resetDocHistories } from "../src/lib/document-history";
import { canvasTextStyle, clearInlineFormatting, pdfTextStyle, setTextStyle } from "../src/lib/cv-text-styles";
import { getStyles } from "../src/components/cv/template/classic-styles";
import { makeScaledStyles } from "../src/components/cv/template/scaled-styles";
import { cvDocxParagraphs } from "../src/lib/cv-docx";
import { sanitizeRichHtml } from "../src/utils/sanitize-html";
import { stripMarkup } from "../src/utils/strip-html";
import { carrySkillLevels, getSkillLevel, renameSkillLevel, setSkillLevel } from "../src/lib/skill-levels";

const OUT = process.env.KOMPYLE_CHECK_OUT ?? fs.mkdtempSync(path.join(os.tmpdir(), "kompyle-editor-check-"));
fs.mkdirSync(OUT, { recursive: true });

let passed = 0;
async function test(name: string, fn: () => void | Promise<void>) {
  await fn();
  passed++;
  console.log(`✓ ${name}`);
}

const squash = (s: string) => s.replace(/\s+/g, " ");
const count = (hay: string, needle: string) => squash(hay).split(needle).length - 1;

/** Measured heights stand-in: big enough entries to make two pages when long. */
const measure = (id: string) => (id.startsWith("experience_") ? 120 : id.startsWith("title_") ? 18 : 40);

/** Absolute, auto-paginated CV as the canvas saves it. */
export function paginated(template: string, lang: CVLang, extraJobs = 0): CVData {
  const data = mockCV(template, lang);
  const first = data.experiences[0];
  for (let i = 0; i < extraJobs; i++) {
    data.experiences.push({ ...first, org: `Studio Example ${i + 1}`, date: String(2015 - i), bullets: first.bullets.slice(0, 2) });
  }
  const flow = computePaginatedFlow(template, data, measure);
  data.layout = {
    ...data.layout!, pages: pagesFromPositions(data.layout!, data, flow.positions, flow.pageCount),
    absolutePositions: flow.positions as Record<string, ElementPosition>, autoPaginated: true,
  };
  return data;
}

async function exportsOf(data: CVData, name: string) {
  const element = React.createElement(CVTemplateCanadian, { data, collection: true }) as React.ReactElement<DocumentProps>;
  const pdfBytes = new Uint8Array(await renderToBuffer(element));
  const docxBytes = await cvToDocxBuffer(data);
  const txt = cvToPlainText(data);
  fs.writeFileSync(path.join(OUT, `${name}.pdf`), pdfBytes);
  fs.writeFileSync(path.join(OUT, `${name}.docx`), docxBytes);
  fs.writeFileSync(path.join(OUT, `${name}.txt`), txt);
  const pdf = (await extractText(pdfBytes, { mergePages: true })).text;
  const word = await extractDocxText(docxBytes);
  return { pdf, word, txt };
}

async function visibility() {
  for (const template of ["sillage", "aurore"]) {
    for (const lang of ["fr", "en"] as const) {
      await test(`hidden content stays out of PDF, DOCX and TXT (${template}, ${lang})`, async () => {
        const data = paginated(template, lang, 4);
        const layout = data.layout!;
        const pos = layout.absolutePositions!;
        const hiddenJob = data.experiences[1].org;
        const visibleJob = data.experiences[0].org;
        // Hidden experience entry.
        pos.experience_1 = { ...pos.experience_1, hidden: true };
        // Hidden section (every block, as the Layers panel does).
        for (const id of ["title_interests", "content_interests"]) pos[id] = { ...pos[id], hidden: true };
        // A hidden free text box and a visible one; a visible shape (omitted from text formats).
        layout.freeElements = [
          { id: "free_hidden", kind: "text", page: 0, x: 40, y: 300, w: 200, h: 20, html: "Secret note Zeta" },
          { id: "free_shown", kind: "text", page: 0, x: 40, y: 320, w: 200, h: 20, html: "Open to relocation Alpha" },
          { id: "free_rect", kind: "rect", page: 0, x: 40, y: 340, w: 100, h: 40 },
        ];
        pos.free_hidden = { x: 40, y: 300, w: 200, h: 20, page: 0, hidden: true };
        const interests = data.personalInfo.interests!;
        const out = await exportsOf(data, `visibility-${template}-${lang}`);
        for (const [format, text] of Object.entries(out)) {
          assert.equal(count(text, hiddenJob), 0, `${format}: hidden experience printed`);
          assert.equal(count(text, squash(interests)), 0, `${format}: hidden section printed`);
          assert.equal(count(text, "Secret note Zeta"), 0, `${format}: hidden free text printed`);
          assert.ok(count(text, visibleJob) >= 1, `${format}: visible experience missing`);
        }
        for (const format of ["word", "txt"] as const) {
          assert.equal(count(out[format], visibleJob), 1, `${format}: visible experience not exactly once`);
          assert.equal(count(out[format], "Open to relocation Alpha"), 1, `${format}: visible free text not exactly once`);
        }
        assert.equal(count(out.pdf, "Open to relocation Alpha"), 1, "pdf: visible free text");

        // Restoring visibility brings the content back in the next export.
        pos.experience_1 = { ...pos.experience_1, hidden: false };
        for (const id of ["title_interests", "content_interests"]) pos[id] = { ...pos[id], hidden: false };
        pos.free_hidden = { ...pos.free_hidden, hidden: false };
        const back = await exportsOf(data, `visibility-restored-${template}-${lang}`);
        for (const [format, text] of Object.entries(back)) {
          assert.ok(count(text, hiddenJob) >= 1, `${format}: restored experience missing`);
          assert.ok(count(text, "Secret note Zeta") >= 1, `${format}: restored free text missing`);
        }
      });
    }
  }

  await test("hidden contact block removes its links from DOCX and TXT", async () => {
    const data = paginated("aurore", "en");
    const pos = data.layout!.absolutePositions!;
    if (!data.layout!.pages.some((p) => [...p.main, ...p.sidebar].includes("contact"))) data.layout!.pages[0].sidebar.unshift("contact");
    pos.content_contact = { ...(pos.content_contact ?? { x: 24, y: 120, w: 150, page: 0 }), hidden: true };
    const out = await exportsOf(data, "visibility-contact");
    for (const format of ["word", "txt"] as const) {
      assert.equal(count(out[format], "linkedin.com/in/janedoe-example"), 0, `${format}: hidden link printed`);
    }
  });
}

async function undoScope() {
  const opts = { limit: 30, coalesceMs: 400, derivedKey: "auto-reflow" };
  const withName = (cv: CVData, name: string): CVData => ({ ...cv, personalInfo: { ...cv.personalInfo, name } });
  const name = (cv: CVData | null) => cv?.personalInfo.name;

  await test("undo history is scoped to profile, version and CV language", () => {
    resetDocHistories();
    // Five documents: two profiles, a job version, and the FR / EN rows of one profile.
    const docs: Record<string, CVData> = {
      "row:alice-fr": withName(mockCV("sillage", "fr"), "Jane Doe A"),
      "row:alice-en": withName(mockCV("sillage", "en"), "Jane Doe A (EN)"),
      "row:alice-job": withName(mockCV("sillage", "fr"), "Jane Doe A job"),
      "row:bob-fr": withName(mockCV("aurore", "fr"), "Jane Doe B"),
    };
    // The "persisted" records: what autosave would write, per document.
    const persisted: Record<string, string | undefined> = {};
    let open = "row:alice-fr";
    const ctrl = new DocumentUndo(open, docs[open], opts);
    let t = 1_000;
    const edit = (suffix: string) => {
      const next = withName(ctrl.present, `${name(ctrl.present)} ${suffix}`);
      assert.ok(ctrl.record(next, undefined, open, (t += 1_000)));
      docs[open] = next;
      persisted[open] = name(next);
    };
    const switchTo = (key: string) => {
      open = key;
      ctrl.switchTo(key, docs[key]);
    };
    const apply = (cv: CVData | null) => {
      if (!cv) return;
      docs[open] = cv;
      persisted[open] = name(cv);
    };

    edit("1");
    edit("2");
    for (const key of ["row:alice-en", "row:alice-job", "row:bob-fr"]) {
      switchTo(key);
      assert.equal(ctrl.sizes().undo, 0, key + " starts with its own (empty) history");
      assert.equal(ctrl.undo(), null, key + ": undo never reaches another document");
      edit("x");
    }
    // Undo in Bob only touches Bob.
    apply(ctrl.undo());
    assert.equal(name(docs["row:bob-fr"]), "Jane Doe B");
    assert.equal(persisted["row:alice-fr"], "Jane Doe A 1 2");
    // Back to Alice FR: her own two steps are restored.
    switchTo("row:alice-fr");
    assert.equal(ctrl.sizes().undo, 2);
    apply(ctrl.undo());
    assert.equal(name(docs["row:alice-fr"]), "Jane Doe A 1");
    apply(ctrl.redo());
    assert.equal(name(docs["row:alice-fr"]), "Jane Doe A 1 2");
    // Other documents untouched.
    assert.equal(persisted["row:alice-en"], "Jane Doe A (EN) x");
    assert.equal(persisted["row:alice-job"], "Jane Doe A job x");
  });

  await test("a late change from a document left is refused", () => {
    resetDocHistories();
    const a = withName(mockCV("sillage", "fr"), "Jane Doe A");
    const b = withName(mockCV("sillage", "fr"), "Jane Doe B");
    const ctrl = new DocumentUndo("row:a", a, opts);
    ctrl.switchTo("row:b", b);
    // E.g. an inline editor's 800 ms commit timer firing after the switch.
    assert.equal(ctrl.record(withName(a, "Jane Doe A late"), undefined, "row:a"), false);
    assert.equal(name(ctrl.present), "Jane Doe B");
    assert.equal(ctrl.sizes().undo, 0);
  });

  await test("history survives an editor remount (PDF preview and back)", () => {
    resetDocHistories();
    const a = withName(mockCV("sillage", "en"), "Jane Doe");
    const first = new DocumentUndo("row:a", a, opts);
    const edited = withName(a, "Jane Doe Edited");
    first.record(edited, undefined, "row:a", 5_000);
    first.detach(); // canvas unmounts for the PDF preview
    const again = new DocumentUndo("row:a", edited, opts); // canvas remounts
    assert.equal(name(again.undo()), "Jane Doe");
    assert.equal(name(again.redo()), "Jane Doe Edited");
  });

  await test("history restarts when the document changed outside the editor", () => {
    resetDocHistories();
    const a = withName(mockCV("sillage", "fr"), "Jane Doe");
    const ctrl = new DocumentUndo("row:a", a, opts);
    const a1 = withName(a, "Jane Doe 1");
    ctrl.record(a1, undefined, "row:a", 5_000);
    ctrl.switchTo("row:b", withName(a, "Other"));
    // Read back from the database with reordered keys (JSONB): still the same document.
    const reordered = JSON.parse(JSON.stringify({ layout: a1.layout, ...a1, personalInfo: Object.fromEntries(Object.entries(a1.personalInfo).reverse()) })) as CVData;
    ctrl.switchTo("row:a", reordered);
    assert.equal(ctrl.sizes().undo, 1, "same content in another key order keeps the history");
    ctrl.switchTo("row:b", withName(a, "Other"));
    // Reopened with different content (e.g. translated elsewhere): no stale snapshots.
    ctrl.switchTo("row:a", withName(a, "Jane Doe changed elsewhere"));
    assert.equal(ctrl.sizes().undo, 0);
  });

  await test("an unsaved draft keeps its history when it gets a row", () => {
    resetDocHistories();
    const a = withName(mockCV("sillage", "fr"), "Jane Doe");
    const ctrl = new DocumentUndo("draft:1", a, opts);
    ctrl.record(withName(a, "Jane Doe 1"), undefined, "draft:1", 5_000);
    aliasDocKey("draft:1", "row:new");
    ctrl.switchTo("row:new", ctrl.present);
    assert.equal(ctrl.sizes().undo, 1);
    // A callback still bound to the draft key targets the same document.
    assert.ok(ctrl.record(withName(a, "Jane Doe 2"), undefined, "draft:1", 9_000));
  });
}

/** What the canvas does after a geometry reset: measure, paginate, re-apply settings. */
function reflow(template: string, data: CVData): CVData {
  const flow = computePaginatedFlow(template, data, measure);
  return { ...data, layout: { ...data.layout!, absolutePositions: settleBlockState(flow.positions, data.layout!), autoPaginated: true, useAbsolutePositioning: true, pendingBlockState: undefined } };
}

async function modelAndPages() {
  const decorate = (data: CVData) => {
    const layout = data.layout!;
    const pos = layout.absolutePositions!;
    pos.experience_1 = { ...pos.experience_1, hidden: true };
    pos.content_summary = { ...pos.content_summary, locked: true, align: "justify", fontScale: 1.2 };
    pos.skill_0 = { ...pos.skill_0, groupId: "g1" };
    pos.skill_1 = { ...pos.skill_1, groupId: "g1" };
    layout.freeElements = [{ id: "free_note", kind: "text", page: 1, x: 300, y: 200, w: 200, h: 20, html: "Portfolio on request" }];
    pos.free_note = { x: 300, y: 200, w: 200, h: 20, page: 1, locked: true };
    return data;
  };
  const checkSettings = (data: CVData, label: string) => {
    const pos = data.layout!.absolutePositions!;
    assert.equal(pos.experience_1?.hidden, true, label + ": hidden kept");
    assert.equal(pos.content_summary?.locked, true, label + ": lock kept");
    assert.equal(pos.content_summary?.align, "justify", label + ": alignment kept");
    assert.equal(pos.content_summary?.fontScale, 1.2, label + ": text size kept");
    assert.equal(pos.skill_0?.groupId, "g1", label + ": group kept");
    assert.equal(pos.skill_1?.groupId, "g1", label + ": group kept");
    assert.equal(pos.free_note?.locked, true, label + ": free element lock kept");
  };

  for (const lang of ["fr", "en"] as const) {
    await test(`model switch keeps content and block settings; one undo restores model and layout (${lang})`, () => {
      resetDocHistories();
      const before = decorate(paginated("sillage", lang, 6));
      assert.ok(computePaginatedFlow("sillage", before, measure).pageCount > 1, "multi-page fixture");
      const stamped: CVData = { ...before, layout: { ...before.layout!, template: "sillage" } };
      const switched = markUndoableChange(switchCVTemplate(before, "sillage", "aurore"), stamped);
      assert.equal(switched.layout!.template, "aurore");
      assert.equal(switched.layout!.absolutePositions, undefined, "geometry recomputed");
      // Hidden content stays hidden in exports even before the canvas re-measures.
      assert.ok(!cvToPlainText(switched).includes(before.experiences[1].org));
      const after = reflow("aurore", switched);
      checkSettings(after, "after switch");
      assert.equal(after.experiences.length, before.experiences.length);
      assert.equal(after.layout!.freeElements![0].page, 1);

      // Canvas history: the switch is ONE step; the derived reflow adds none.
      const ctrl = new DocumentUndo("row:a", before, { limit: 30, coalesceMs: 400, derivedKey: "auto-reflow" });
      ctrl.external(switched, true, undoablePrevious(switched));
      ctrl.record(after, "auto-reflow", "row:a");
      assert.equal(ctrl.sizes().undo, 1);
      const undone = ctrl.undo()!;
      assert.equal(undone.layout!.template, "sillage", "undo restores the previous model");
      assert.deepEqual(undone.layout!.absolutePositions, before.layout!.absolutePositions, "and its exact layout");
      const redone = ctrl.redo()!;
      assert.equal(redone.layout!.template, "aurore", "redo restores the new model");
      checkSettings(redone, "after redo");
    });
  }

  await test("page deletion keeps settings, moves free elements explicitly, one undo step", () => {
    resetDocHistories();
    const before = decorate(paginated("sillage", "en", 6));
    // Manual pages: two pages, experience on page 2.
    before.layout!.autoPaginated = false;
    before.layout!.pages = [
      { main: ["summary", "skills", "education"], sidebar: [] },
      { main: ["experience", "projects", "languages", "certifications", "interests"], sidebar: [] },
    ];
    before.layout!.freeElements!.push({ id: "free_later", kind: "rect", page: 0, x: 10, y: 10, w: 20, h: 20 });
    const removed = removeLayoutPage(before.layout!, 1);
    assert.equal(removed.pages.length, 1);
    assert.ok(removed.pages[0].main.includes("experience"), "sections of the deleted page are kept");
    const note = removed.freeElements!.find((e) => e.id === "free_note")!;
    assert.equal(note.page, 0, "free element of the deleted page moves to the previous page");
    assert.equal(note.x, 300);
    assert.equal(note.locked, true);
    const deleted = { ...before, layout: removed };
    const after = reflow("sillage", deleted);
    checkSettings(after, "after page delete");

    const ctrl = new DocumentUndo("row:p", before, { limit: 30, coalesceMs: 400, derivedKey: "auto-reflow" });
    ctrl.record(deleted, "page-delete", "row:p", 10_000);
    ctrl.record(after, "auto-reflow", "row:p", 10_050);
    assert.equal(ctrl.sizes().undo, 1, "one undo step");
    assert.equal(ctrl.undo()!.layout!.pages.length, 2, "undo brings the page back");
    checkSettings(ctrl.redo()!, "after redo");
  });

  await test("a group with a single surviving member is dissolved", () => {
    const data = paginated("sillage", "fr");
    const pos = data.layout!.absolutePositions!;
    pos.skill_0 = { ...pos.skill_0, groupId: "g2" };
    pos.skill_9 = { x: 0, y: 0, w: 10, page: 0, groupId: "g2" }; // block that no longer exists
    const settled = settleBlockState(computePaginatedFlow("sillage", data, measure).positions, data.layout!);
    assert.equal(settled.skill_0.groupId, undefined);
    // Export model ignores state of blocks that are not in the CV.
    assert.ok(buildExportModel(data).blocks.length > 0);
  });
}

/** Measured parts stand-in: 30 pt heading, bullets of the given heights. */
function longEntryCV(template: string, lang: CVLang, bullets: number[]): { data: CVData; parts: (id: string) => EntryParts | null; flow: ReturnType<typeof computePaginatedFlow> } {
  const data = mockCV(template, lang);
  const first = data.experiences[0];
  data.experiences[0] = { ...first, bullets: bullets.map((_, i) => `Jane Doe delivered milestone KQ${String(i).padStart(2, "0")}Z`) };
  const heights = new Map<string, number[]>([["experience_0", bullets]]);
  const parts = (id: string): EntryParts | null => {
    const own = heights.get(id);
    if (own) return { head: 30, bullets: own };
    const m = /^experience_(d+)$/.exec(id);
    return m ? { head: 30, bullets: (data.experiences[Number(m[1])]?.bullets ?? []).map(() => 18) } : null;
  };
  const flow = computePaginatedFlow(template, data, measure, false, parts);
  data.layout = { ...data.layout!, absolutePositions: flow.positions as Record<string, ElementPosition>, pages: pagesFromPositions(data.layout!, data, flow.positions, flow.pageCount), autoPaginated: true, useAbsolutePositioning: true };
  return { data, parts, flow };
}

const coversOnce = (data: CVData) => {
  const frags = experienceFragments(data, 0);
  const seen = frags.flatMap((f) => Array.from({ length: f.to - f.from }, (_, k) => f.from + k));
  assert.deepEqual(seen, data.experiences[0].bullets.map((_, i) => i), "every bullet shown exactly once");
  return frags;
};

async function longEntries() {
  await test("a short experience moves whole and is never split", () => {
    const { flow } = longEntryCV("sillage", "en", [18, 18, 18]);
    assert.ok(!Object.keys(flow.positions).some((id) => id.startsWith("experience_0~")));
    assert.equal(flow.positions.experience_0.bulletCuts, undefined);
  });

  for (const template of ["sillage", "aurore"]) {
    for (const lang of ["fr", "en"] as const) {
      await test(`a long experience continues on the next page at a bullet boundary (${template}, ${lang})`, async () => {
        const { data, flow } = longEntryCV(template, lang, Array(40).fill(20));
        const head = flow.positions.experience_0;
        const cont = flow.positions["experience_0~1"];
        assert.ok(cont, "continuation block exists");
        assert.equal(cont.page, head.page + 1, "continuation on the next page");
        assert.ok((head.bulletCuts?.[0] ?? 0) >= 1, "heading keeps at least its first bullet");
        assert.equal(flow.positions.title_experience.page, head.page, "section title stays with the entry");
        const frags = coversOnce(data);
        assert.ok(frags.length >= 2);
        // Same decisions in every export: each bullet exactly once, in order.
        const files = await exportsOf(data, `long-entry-${template}-${lang}`);
        for (const [name, text] of Object.entries(files)) {
          for (let i = 0; i < 40; i++) {
            const token = `KQ${String(i).padStart(2, "0")}Z`;
            assert.equal(count(text, token), 1, `${name}: ${token} printed once`);
          }
          assert.ok(squash(text).indexOf("KQ00Z") < squash(text).indexOf("KQ39Z"), `${name}: bullet order`);
          assert.equal(count(text, data.experiences[0].org), 1, `${name}: heading not repeated`);
        }
      });
    }
  }

  await test("an oversized single bullet gets its own page and is never dropped", () => {
    const { data, flow } = longEntryCV("sillage", "en", [18, 900, 18]);
    assert.ok(flow.positions["experience_0~1"], "oversized bullet continues");
    coversOnce(data);
  });

  await test("editing a split entry keeps every bullet exactly once", () => {
    const { data } = longEntryCV("sillage", "fr", Array(40).fill(20));
    const before = experienceFragments(data, 0);
    // Bullet added at the end: joins the last part.
    data.experiences[0] = { ...data.experiences[0], bullets: [...data.experiences[0].bullets, "Jane Doe added KQ40Z"] };
    assert.equal(coversOnce(data).at(-1)!.to, 41);
    // Bullets removed below a cut: stale continuations disappear.
    data.experiences[0] = { ...data.experiences[0], bullets: data.experiences[0].bullets.slice(0, 2) };
    const after = coversOnce(data);
    assert.ok(after.length <= before.length);
    assert.equal(fragmentRange(data, "experience_0")!.from, 0);
    // Fragments edit the original entry: no copy of the experience exists.
    assert.equal(data.experiences.length, mockCV("sillage", "fr").experiences.length);
  });

  await test("hiding an entry also hides its continuation in PDF, Word and TXT", async () => {
    const { data } = longEntryCV("sillage", "en", Array(40).fill(20));
    data.layout!.absolutePositions!.experience_0 = { ...data.layout!.absolutePositions!.experience_0, hidden: true };
    const files = await exportsOf(data, "long-entry-hidden");
    for (const [name, text] of Object.entries(files)) {
      assert.equal(count(text, "KQ00Z") + count(text, "KQ39Z"), 0, `${name}: hidden split entry absent`);
    }
  });
}

async function toolbarAndDelete() {
  await test("font size accepts 10,5 and 10.5; invalid input is refused", () => {
    assert.equal(parseFontSize("10,5"), 10.5);
    assert.equal(parseFontSize("10.5"), 10.5);
    assert.equal(parseFontSize(" 12 pt"), 12);
    for (const bad of ["", "abc", "10,5,2", "-3", "1e3", "0"]) assert.equal(parseFontSize(bad), null, bad);
  });

  await test("Delete removes every eligible selected element in one change, keeps locked and section blocks", () => {
    const data = paginated("sillage", "en", 3);
    const pos = data.layout!.absolutePositions!;
    pos.skill_1 = { ...pos.skill_1, locked: true };
    data.layout!.freeElements = [
      { id: "free_a", kind: "text", page: 0, x: 10, y: 10, w: 50, h: 10, html: "Note" },
      { id: "free_b", kind: "rect", page: 0, x: 10, y: 30, w: 50, h: 10, locked: true },
    ];
    const orgs = data.experiences.map((e) => e.org);
    const keptPos = pos.experience_3;
    const res = deleteSelection(data, ["experience_0", "experience_2~1", "skill_1", "skill_2", "title_skills", "free_a", "free_b", "name"]);
    assert.deepEqual(res.deleted.sort(), ["experience_0", "experience_2", "free_a", "skill_2"].sort());
    assert.deepEqual(res.skipped.map((s) => `${s.id}:${s.reason}`).sort(), ["free_b:locked", "name:protected", "skill_1:locked", "title_skills:protected"]);
    assert.deepEqual(res.data.experiences.map((e) => e.org), [orgs[1], ...orgs.slice(3)]);
    assert.equal(res.data.skills.length, data.skills.length - 1);
    assert.deepEqual(res.data.layout!.freeElements!.map((f) => f.id), ["free_b"]);
    // Positions follow their entry (experience_3 is now experience_1).
    assert.deepEqual(res.data.layout!.absolutePositions!.experience_1, keptPos);
    // Sections are never hidden as a side effect.
    assert.deepEqual(res.data.layout!.pages, data.layout!.pages);
    assert.equal(data.experiences.length, orgs.length, "input not mutated");
  });

  await test("hiding several sections is one explicit change", () => {
    const data = paginated("sillage", "fr");
    const next = hideSections(data, sectionsOf(["title_skills", "title_projects"]));
    const placed = next.layout!.pages.flatMap((p) => [...p.main, ...p.sidebar]);
    assert.ok(!placed.includes("skills") && !placed.includes("projects"));
    assert.ok(placed.includes("experience"));
  });
}

async function paginationChoices() {
  const flowOf = (data: CVData) => computePaginatedFlow("sillage", data, measure).positions;
  const withChoice = (data: CVData, id: string, patch: Parameters<typeof setPaginationChoice>[2]) => {
    const next = setPaginationChoice(data, id, patch);
    return { ...next, layout: { ...next.layout!, absolutePositions: settleBlockState(flowOf(next), next.layout!) } };
  };

  await test("continuation pages respect pagination margins and reject invalid values", () => {
    const data = paginated("sillage", "fr", 14);
    const start = (paginationMarginPt: number) => Math.min(...Object.values(flowOf({
      ...data, layout: { ...data.layout!, paginationMarginPt, pageSize: "LETTER" },
    })).filter(p => p.page === 1).map(p => p.y));
    assert.equal(start(48), 48);
    assert.equal(start(-200), 24);
  });

  await test("page break before a block starts it on a new page; later blocks follow", () => {
    const data = paginated("sillage", "en");
    const before = flowOf(data);
    assert.equal(before.title_education.page, 0, "fixture: education on page 1");
    const next = withChoice(data, "title_education", { breakBefore: true });
    const pos = next.layout!.absolutePositions!;
    assert.equal(pos.title_education.page, 1);
    assert.equal(pos.title_education.y, 24, "top of the new page");
    assert.ok((pos.education_0.page ?? 0) >= 1, "following blocks move too");
    assert.equal(pos.title_education.breakBefore, true, "choice stored with the block");
    // Survives a model switch and comes back.
    const switched = switchCVTemplate(next, "sillage", "aurore");
    assert.equal(switched.layout!.pendingBlockState?.title_education?.breakBefore, true);
    // Removing the choice restores the automatic placement.
    const back = withChoice(next, "title_education", { breakBefore: undefined });
    assert.equal(back.layout!.absolutePositions!.title_education.page, 0);
  });

  await test("move to page N starts the block on page N", () => {
    const data = paginated("sillage", "fr");
    const next = withChoice(data, "title_skills", { startPage: 2 });
    assert.equal(next.layout!.absolutePositions!.title_skills.page, 2);
    assert.equal(computePaginatedFlow("sillage", next, measure).pageCount >= 3, true);
  });

  await test("keep with next: a title can opt out, any block can opt in", () => {
    const data = paginated("sillage", "en", 6);
    const flow = flowOf(data);
    // Find a title whose first block is on the same page (default keep-with-next).
    for (const [id, pos] of Object.entries(flow)) {
      if (!id.startsWith("title_")) continue;
      const first = Object.keys(flow).find((k) => k !== id && getParentSectionId(k) === getParentSectionId(id));
      if (first) assert.equal(flow[first].page, pos.page, `${id} stays with its first block`);
    }
    const choice = paginationChoiceOf(setPaginationChoice(data, "title_skills", { keepWithNext: false }).layout, "title_skills");
    assert.equal(choice.keepWithNext, false);
  });

  await test("the PDF follows the stored page breaks", async () => {
    const data = paginated("sillage", "en");
    const next = withChoice(data, "title_education", { breakBefore: true });
    next.layout!.pages = pagesFromPositions(next.layout!, next, next.layout!.absolutePositions!, 2);
    const element = React.createElement(CVTemplateCanadian, { data: next, collection: true }) as React.ReactElement<DocumentProps>;
    const bytes = new Uint8Array(await renderToBuffer(element));
    const pages = (await extractText(bytes, { mergePages: false })).text as string[];
    assert.equal(pages.length, 2);
    const degree = next.education[0].degree;
    assert.ok(!squash(pages[0]).includes(degree) && squash(pages[1]).includes(degree), "education printed on page 2");
  });
}

async function textStyles() {
  const styledCV = (lang: CVLang) => {
    const data = paginated("sillage", lang);
    let theme = data.layout!.theme ?? {};
    theme = setTextStyle(theme, "sectionHeading", { uppercase: false, color: "#aa3300", weight: "semibold" });
    theme = setTextStyle(theme, "jobTitle", { color: "#115e59", italic: true, size: 12 });
    theme = setTextStyle(theme, "date", { weight: "bold" });
    theme = setTextStyle(theme, "body", { color: "#334155" });
    return { ...data, layout: { ...data.layout!, theme } };
  };

  await test("CVs without styles render exactly as before", () => {
    const theme = mockCV("sillage", "en").layout!.theme ?? {};
    assert.deepEqual(getStyles(theme), getStyles({ ...theme, textStyles: {} }));
    assert.deepEqual(setTextStyle(setTextStyle(theme, "body", { italic: true }), "body", null), theme, "reset removes the style entirely");
  });

  await test("canvas and PDF make the same style decisions (also on an enlarged block)", () => {
    const theme = styledCV("en").layout!.theme!;
    for (const role of ["sectionHeading", "jobTitle", "date", "body"] as const) {
      const css = canvasTextStyle(theme, role, theme.fontSize ?? 10, (pt) => pt);
      assert.deepEqual(css, pdfTextStyle(theme, role, theme.fontSize ?? 10), role);
    }
    const pdf = getStyles(theme);
    assert.equal(pdf.h2.color, "#aa3300");
    assert.equal(pdf.h2.textTransform, "none");
    assert.equal(pdf.entryTitle.fontSize, 12);
    assert.equal(pdf.bulletText.color, "#334155");
    const scaled = makeScaledStyles((th) => getStyles(th), theme, 10, pdf)(1.5);
    const canvasScaled = canvasTextStyle(theme, "jobTitle", (theme.fontSize ?? 10) * 1.5, (pt) => pt);
    assert.equal(scaled.entryTitle.fontSize, canvasScaled.fontSize);
  });

  for (const lang of ["fr", "en"] as CVLang[]) {
    await test(`styled CV exports keep every text (${lang}); PDF follows the heading style; Word keeps the subset`, async () => {
      const data = styledCV(lang);
      const label = squash(stripMarkup(getSectionLabel("experience", data)));
      const { pdf, word, txt } = await exportsOf(data, `styles-${lang}`);
      for (const b of data.experiences[0].bullets) {
        const plain = squash(stripMarkup(b)).slice(0, 30);
        assert.ok(squash(pdf).includes(plain) && squash(word).includes(plain) && squash(txt).includes(plain), plain);
      }
      assert.notEqual(label, label.toUpperCase(), "fixture: mixed-case heading");
      assert.ok(squash(pdf).includes(label), `PDF prints "${label}" as written (capitals off)`);
      const plainPdf = squash((await exportsOf(paginated("sillage", lang), `plain-${lang}`)).pdf);
      assert.ok(plainPdf.includes(label.toUpperCase()) && !plainPdf.includes(label), "without the style, headings stay in capitals");
      const xml = JSON.stringify(cvDocxParagraphs(data));
      assert.ok(xml.includes("aa3300") && xml.includes("115e59") && xml.includes("334155"), "Word colours");
    });
  }

  await test("inline formatting wins over the style, and can be removed in one change", () => {
    const data = styledCV("en");
    data.experiences[0].bullets[0] = 'Led <span style="color: #ff0000">migration</span> with <a href="https://example.com">docs</a>';
    const xml = JSON.stringify(cvDocxParagraphs(data));
    assert.ok(xml.includes("FF0000") || xml.includes("ff0000"), "inline colour kept in Word");
    const cleared = clearInlineFormatting(data, "body");
    assert.equal(cleared.experiences[0].bullets[0], 'Led migration with <a href="https://example.com">docs</a>');
    assert.equal(cleared.experiences[0].title, data.experiences[0].title, "other kinds of text untouched");
  });
}

async function revisions() {
  // Embedded database in a temporary folder (never the user's data).
  delete process.env.DATABASE_URL;
  process.env.KOMPYLE_DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), "kompyle-revisions-"));
  const { default: db } = await import("../src/lib/db");
  const { NextRequest } = await import("next/server");
  const list = await import("../src/app/api/cv-revisions/route");
  const one = await import("../src/app/api/cv-revisions/[id]/route");
  const { MAX_REVISIONS } = await import("../src/lib/revisions-db");
  const req = (url: string, init?: { method?: string; body?: unknown }) =>
    new NextRequest(new URL(url, "http://localhost"), init?.body ? { method: init.method, body: JSON.stringify(init.body), headers: { "Content-Type": "application/json" } } : { method: init?.method ?? "GET" });
  const ctx = (id: string) => ({ params: Promise.resolve({ id }) });

  const fr = mockCV("sillage", "fr");
  const en = mockCV("sillage", "en");
  const insert = async (locale: string, data: CVData, parent: string | null = null) =>
    (await db.query<{ id: string }>(
      "INSERT INTO cv_profiles (slug, name, locale, template, cv_data, is_adaptation, parent_id) VALUES ($1, $2, $3, 'sillage', $4, $5, $6) RETURNING id",
      [parent ? "jane-doe-job" : "jane-doe", "Jane Doe", locale, JSON.stringify(data), !!parent, parent],
    )).rows[0].id;
  // cv_profiles comes from init.sql (applied when the embedded database opens).
  await db.query("SELECT 1");
  const mainFr = await insert("fr", fr);
  const mainEn = await insert("en", en);
  const jobFr = await insert("fr", fr, mainFr);

  await test("revisions are scoped to one profile, version and language", async () => {
    const res = await list.POST(req("/api/cv-revisions", { method: "POST", body: { profile_id: mainFr, name: "Avant refonte", template: "sillage", cv_data: fr } }));
    assert.equal(res.status, 201);
    const names = async (id: string) => ((await (await list.GET(req(`/api/cv-revisions?profile_id=${id}`))).json()) as { name: string }[]).map((r) => r.name);
    assert.deepEqual(await names(mainFr), ["Avant refonte"]);
    assert.deepEqual(await names(mainEn), [], "other language");
    assert.deepEqual(await names(jobFr), [], "job version");
    const versions = await db.query("SELECT id FROM cv_profiles WHERE slug = 'jane-doe'");
    assert.equal(versions.rows.length, 2, "a revision is not a job version (no new profile row)");
  });

  await test("a revision gives back the saved CV; the automatic backup keeps the pre-restore state", async () => {
    const edited = { ...fr, personalInfo: { ...fr.personalInfo, role: "Edited role" } };
    const created = await (await list.POST(req("/api/cv-revisions", { method: "POST", body: { profile_id: mainFr, name: "Edited", template: "sillage", cv_data: edited } }))).json() as { id: string };
    const backup = await (await list.POST(req("/api/cv-revisions", { method: "POST", body: { profile_id: mainFr, name: "Before restoring", template: "sillage", cv_data: fr, auto: true } }))).json() as { id: string };
    const back = await (await one.GET(req(`/api/cv-revisions/${created.id}`), ctx(created.id))).json() as { cv_data: CVData };
    assert.equal(back.cv_data.personalInfo.role, "Edited role");
    const pre = await (await one.GET(req(`/api/cv-revisions/${backup.id}`), ctx(backup.id))).json() as { cv_data: CVData; auto: boolean };
    assert.deepEqual(pre.cv_data, fr);
    assert.equal(pre.auto, true);
  });

  await test("at most 50 revisions per document; automatic ones go first; invalid input refused", async () => {
    for (let i = 0; i < MAX_REVISIONS + 2; i++) {
      await list.POST(req("/api/cv-revisions", { method: "POST", body: { profile_id: jobFr, name: `Rev ${i}`, template: "sillage", cv_data: fr, auto: i < 3 } }));
    }
    const rows = (await db.query<{ auto: boolean }>("SELECT auto FROM cv_revisions WHERE profile_id = $1", [jobFr])).rows;
    assert.equal(rows.length, MAX_REVISIONS);
    assert.equal(rows.filter((r) => r.auto).length, 1, "two automatic revisions removed before any named one");
    assert.equal((await list.POST(req("/api/cv-revisions", { method: "POST", body: { profile_id: jobFr, name: " ", cv_data: fr } }))).status, 400);
    assert.equal((await list.GET(req("/api/cv-revisions?profile_id=nope"))).status, 400);
  });

  await test("deleting a document deletes its revisions", async () => {
    await db.query("DELETE FROM cv_profiles WHERE id = $1", [jobFr]);
    const left = await db.query("SELECT 1 FROM cv_revisions WHERE profile_id = $1", [jobFr]);
    assert.equal(left.rows.length, 0);
  });
}

async function main() {
  await test("skill levels survive cleaned labels and are saved under their new key", () => {
    const item = "TypeScript <draft";
    const group = { id: "skills", category: "Languages", items: item, levels: { "typescript <draft": 4 } };
    assert.equal(getSkillLevel(group, item), 4);
    assert.deepEqual(setSkillLevel(group, item, 5).levels, { "typescript draft": 5 });
    assert.deepEqual(renameSkillLevel(group, item, "<b>TypeScript</b>").levels, { typescript: 4 });
    assert.deepEqual(carrySkillLevels([{ ...group, levels: undefined }], [group])[0].levels, { "typescript draft": 4 });
  });
  await test("rich HTML falls back to literal text without a DOM parser", () => {
    const input = "<b>Jane Doe & team</b>";
    assert.equal(sanitizeRichHtml("Jane Doe"), "Jane Doe");
    assert.equal(sanitizeRichHtml(input), "&lt;b&gt;Jane Doe &amp; team&lt;/b&gt;");
  });
  await test("rich HTML falls back to literal text when parsing fails", () => {
    const previousWindow = Object.getOwnPropertyDescriptor(globalThis, "window");
    Object.defineProperty(globalThis, "window", {
      configurable: true,
      value: {
        DOMParser: class {
          parseFromString() { throw new Error("Test parser failure"); }
        },
      },
    });
    try {
      assert.equal(sanitizeRichHtml("<i>Jane Doe</i>"), "&lt;i&gt;Jane Doe&lt;/i&gt;");
    } finally {
      if (previousWindow) Object.defineProperty(globalThis, "window", previousWindow);
      else Reflect.deleteProperty(globalThis, "window");
    }
  });
  await revisions();
  await textStyles();
  await visibility();
  await paginationChoices();
  await toolbarAndDelete();
  await undoScope();
  await modelAndPages();
  await longEntries();
  console.log(`\n${passed} editor checks passed. Files: ${OUT}`);
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
