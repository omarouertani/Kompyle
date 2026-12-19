import assert from "node:assert/strict";
import { newApplication, type Application } from "../src/lib/applications";
import { addVisit, agenda, matchesFilter, matchesQuery, readVisits, workspaceDocuments } from "../src/lib/workspace";
import type { CVProfile } from "../src/hooks/use-profile-manager";

const profile: CVProfile = {
  id: "fr", slug: "jane", name: "Jane Doe", locale: "fr", template: "atlas", parent_id: null, is_adaptation: false,
};
const english = { ...profile, id: "en", locale: "en", updated_at: "2026-12-11" };
const tailored = { ...english, id: "design", slug: "job", parent_id: "en", is_adaptation: true, has_letter: true };
const rows = [profile, english, tailored];
let visits = readVisits("{corrupt");
assert.deepEqual(visits, []);
assert.deepEqual(readVisits('[null,{"id":7}]'), []);
assert.equal(workspaceDocuments(rows, visits)[0].row.id, "en");
visits = addVisit(visits, { id: "design", kind: "letter", at: 1 });
visits = addVisit(visits, { id: "fr", kind: "cv", at: 2 });
visits = addVisit(visits, { id: "design", kind: "letter", at: 3 });
assert.equal(visits.length, 2);
const docs = workspaceDocuments(rows, visits);
assert.equal(docs.length, 4);
assert.equal(docs[0].kind, "letter");
assert.equal(docs[0].row.locale, "en");
assert.equal(docs[0].profile, "Jane Doe");
assert.equal(docs[0].profileSlug, "jane");
assert.equal(workspaceDocuments(rows.map(row => ({ ...row, archived: true })), visits).length, 0);
assert.equal(docs[1].row.id, "fr");
assert.deepEqual(workspaceDocuments(rows.map((row) => ({ ...row, archived: !row.is_adaptation })), visits), []);
assert.equal(workspaceDocuments([profile], visits).length, 1);
assert.equal(workspaceDocuments([profile, english, { ...tailored, has_letter: false }], visits).length, 3);
for (let i = 0; i < 50; i++) visits = addVisit(visits, { id: String(i), kind: "cv", at: i + 4 });
assert.equal(visits.length, 30);
assert.ok(matchesQuery("Développeuse · Studio Atlas", " ATLAS  develop "));
assert.ok(!matchesQuery("CV anglais", "cv fr"));

const app: Application = {
  ...newApplication(), id: "1", createdAt: "", audit: null, history: [], revision: 1,
  followUp: "2026-12-10", interview: "2026-12-12T09:00",
};
const closed = { ...app, stage: "accepted" } as const;
const past = { ...app, followUp: "", interview: "2026-12-11T10:00" };
assert.deepEqual(agenda([app, closed, past], "2026-12-12").map((event) => event.kind), ["followUp", "interview"]);
assert.equal(matchesFilter(closed, "interviews"), false);
assert.equal(matchesFilter(closed, "closed"), true);
assert.equal(matchesFilter(app, "preparing"), true);
assert.equal(matchesFilter(app, "follow_ups"), true);
console.log("Home, agenda, filtering, document history and search passed.");
