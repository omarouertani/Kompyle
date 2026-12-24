# ATS for every trade: implementation plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task.

**Goal:** Every requirement line of a French, English or German posting is reported, with evidence, without an AI key.

**Architecture:** The posting is split into clauses. Each clause is scanned for known terms (package registry, Kompyle's list, ESCO, CV skills) and structured requirements. What is left becomes a `to_check` requirement. Scoring counts only what could be judged.

**Tech stack:** TypeScript, tsx check scripts with `node:assert`, Next.js route handlers (the engine is server-only).

**Spec:** `docs/superpowers/specs/2026-12-23-ats-all-trades-design.md`

## Global constraints

- One commit at the end, on `feat/ats-all-trades`. No commits per task.
- Fictional data only. User-visible text in `messages/fr.json` and `messages/en.json`.
- The app and CI never contact ESCO. Lexicon data at most 3 MB compressed.
- `HYBRID_SCORING.version` = 3. Credit: proven 1, mentioned 0.75, partial 0.5, missing 0. Score withheld below 60 % reading coverage.
- The 20 set-aside postings are written before the engine and run only in task 6.

## Review focus

1. A posting pasted as one paragraph, without headings: still read.
2. A CV sentence that denies a skill next to one that proves another: only the denied one is ignored.
3. "Permis B" in the posting and "Permis C" in the CV: not a match.
4. "driving licence" must not become a Bachelor's degree ("licence").
5. An audit saved before this version opens and restores unchanged.

## Tasks

- [ ] **1. Benchmark.** `scripts/ats-bench/{postings,held-out}.ts`, `scripts/check-ats-bench.ts` (`npm run ats:bench`), `scripts/check-ats-rules.ts` (`npm run ats:rules-check`) with one test per row of the spec's table and per review-focus line. They fail on the current engine.
- [ ] **2. Lexicon.** `src/lib/ats/fold.ts` (`foldTokens(text): FoldedToken[]`, `foldPhrase(text): string`), `src/lib/ats/lexicon/{own,esco}.ts`, `scripts/build-ats-lexicon.ts` (`npm run ats:lexicon`).
- [ ] **3. Posting.** `jd-requirements.ts`: `JdLine` gains `section` and `waived`; German cues, durations, degrees. `credentials.ts`: `credentialsIn(text)`, used on both posting and CV. `requirement-lines.ts`: terms, alternatives and leftovers per clause.
- [ ] **4. Matching and score.** `matching.ts`: negated clauses hidden from matching, folded phrases, proof level. `types.ts`, `config.ts`, `deterministic-engine.ts`, `hybrid.ts`: `to_check`, `proof`, `alternatives`, `readingCoverage`.
- [ ] **5. Interface.** `ATSHybridPanels`, `ATSResultsView`, `ATSAdaptPanel`, `ATSChecker`, `ApplicationsView`, `applicationAuditSchema`, `evidence-map`, `adaptation-context`, `adaptation-guard`, messages.
- [ ] **6. Proof.** All checks, set-aside postings, speed, the running app in both languages and themes.
- [ ] **7. Delivery.** Docs, `release.json` and `package.json` 0.23.0, CI, `graphify update .`, one commit.
