# Local ATS audit for every trade: design

Status: waiting for approval. Delivered as one commit on `feat/ats-all-trades`.

## Why

Kompyle promises an honest comparison between a job posting and a CV. The local
engine keeps that promise for French and English tech postings only. A term
that is neither in the keyword registry nor in the CV is dropped silently, so a
nurse or an accountant gets a score computed on a fraction of the posting.

Measured on 2026-12-23 with the deterministic engine (no AI, fictional data;
the score is the engine's own, before the caps the app applies):

| Case | Result today |
| --- | --- |
| Nurse posting, 6 lines | Mandatory State diploma, ventilation, catheters and dialysis not reported |
| Accountant posting, 6 lines | Mandatory Sage 100, VAT, tax return and monthly closing not reported |
| German developer posting | "5 Jahre", degree and "Fließend Deutsch" not reported |
| CV says "Je n'ai jamais utilisé Kubernetes" | Kubernetes matched, score 98 |
| "React ou Vue.js ou Angular", CV has React | Vue.js and Angular missing, score 41 |
| "Aucune connaissance de Java n'est nécessaire" | Java missing |
| "Permis B obligatoire", "CACES 3", "Bac+4" | Nothing detected |
| Four skills listed, no experience behind them | Score 98 |

Speed today (one local run, median of 5): 33 ms for 10 lines, 80 ms for 60, 299 ms for 300.

## Goals

1. No requirement line disappears: each one is matched, partial, missing, or shown as "to check".
2. Works without an AI key, in French, English and German postings.
3. Same input, same output. Every result shows the posting line and the CV excerpt.
4. The score says what it is based on, and is withheld when the posting was not understood well enough.

## Non-goals

- Predicting the decision of a real ATS. Each recruiter configures their own.
- Arabic postings, a German interface or German CV templates.
- Changing the AI prompts or adding a model that runs on the device.
- Fetching job offers.

## Approaches considered

| Approach | Trade-off |
| --- | --- |
| Bigger lexicon only | Smallest change. Unknown words still vanish, which is the defect itself |
| Let the AI extract everything | Flexible. Needs a key, and results can vary between runs |
| **Line by line, helped by a lexicon (chosen)** | Works offline and explains itself. Needs a "to check" state for lines it cannot judge |

The user agreed to the third approach, with a benchmark, on 2026-12-23.

## Design

### 1. Read the posting (`jd-requirements.ts`, new `requirement-lines.ts`)

- Classify lines into sections, as today, with German headers and cues added
  ("Anforderungen", "Ihr Profil", "wünschenswert", "zwingend erforderlich").
- In a requirement section, every line yields at least one requirement. Outside
  one, a line yields a requirement only if it holds a known term, a duration, a
  degree, a language, a licence or an obligation cue.
- A posting with no recognisable section is read line by line under the second rule.
- Split enumerations ("Déclarations de TVA et liasse fiscale") on commas and
  "et / and / und" when each side stands alone. Otherwise keep the line whole.
- "A ou B ou C" becomes one requirement with alternatives. One match satisfies it.
- A line saying a skill is not needed ("aucune connaissance de X n'est
  nécessaire", "no X needed", "keine X-Kenntnisse erforderlich") yields nothing.
  "Un plus", "sans être obligatoire" and "not required" stay optional.

### 2. Structured requirements

- **Durations**: add "Jahre".
- **Degrees**: add Bac+4, CAP, BEP, Bac pro, BUT, Ausbildung, Studium, and named
  diplomas ("Diplôme d'État d'infirmier"), compared by name and not only by level.
- **Licences and permits**: new detection for driving licences, CACES,
  "habilitation électrique", and professional cards. They use the existing
  `certification` category, so no new category reaches the interface.
- **Languages**: add German wording and levels ("fließend", "verhandlungssicher").

### 3. Lexicon (`src/lib/ats/lexicon/`)

Two sources, with different trust:

- **Kompyle's own list**: tools, permits and trade terms with strict synonyms,
  written for the 12 benchmark trades. A synonym here is a full match.
- **ESCO** (European Commission): a generated file per language (fr, en, de).
  - Preferred labels of the same concept in two languages count as equivalent.
  - Alternative labels only give "partial". They are not strict synonyms: ESCO
    lists both `scrum` and `prince2` under "ICT project management methodologies".
  - ESCO does not replace the own list: searches for "cathéter" returned nothing,
    and "CACES" and "Sage" returned unrelated skills.

`scripts/build-ats-lexicon.ts` generates the files from ESCO's public API (or
from a downloaded archive). It records the version. The files are committed, so
neither the app nor CI contacts ESCO. The licence asks for a visible notice
("This service uses the ESCO classification of the European Commission.") and for
modified versions to be marked: both go in the app's methodology panel and in the docs.

Size budget: 3 MB compressed for the three languages. If it is exceeded, drop
alternative labels before dropping concepts.

### 4. Compare with the CV (`matching.ts`)

- A term inside a negated clause is not evidence ("jamais utilisé", "no
  experience with", "keine Erfahrung"). "Not only X" is not a negation.
- Light plural and gender folding for French, English and German, on words of
  five letters or more. Never on registry terms ("React", "Java").
- **Proof level** on each match: `proven` when the evidence is in an
  experience, project, degree or certification; `mentioned` when it is only in
  the skills, headline or summary.

### 5. Result and score (`types.ts`, `config.ts`, `hybrid.ts`)

- New status `to_check`: the line is a requirement, but Kompyle cannot tell
  whether the CV covers it. It is never called "missing".
- "Missing" is reserved for terms the engine recognises: lexicon entry,
  duration, degree, language, licence.
- Credit: proven 1, mentioned 0.75, partial 0.5, missing 0. `to_check` is left
  out of the score.
- **Reading coverage** = weight of the judged requirements / weight of all of them.
  Below 60 %, no score is given and the report says why.
- A missing critical requirement still caps the score. `methodologyVersion` becomes 3.
- The AI can resolve a `to_check` line only with a quote found in the CV, as it
  does today for missing terms.

### 6. Interface

- A "To check" group in the report, with *I have it* / *I don't* on each line.
  Answers apply to this report and to the adaptation. They never edit the CV by themselves.
- A "Proven" or "Mentioned" label on matches, and the reading coverage next to the score.
- Saved applications accept the new status. Older reports still open unchanged.
- Texts in `messages/fr.json` and `messages/en.json`.

## Code touched

`src/lib/ats/*`, `src/lib/evidence-map.ts`, `src/lib/applications.ts`,
`src/components/cv/ats/*`, `src/components/applications/ApplicationsView.tsx`,
`src/app/api/ats-check/route.ts`, `src/app/api/refine-cv/route.ts` (reads the
analysis), `messages/*`, `scripts/`, `.github/workflows/ci.yml`, `docs/user-guide.md`,
`docs/development.md`, `release.json` and `package.json` (0.23.0, feature).

`evidence-map.ts` treats every unhandled status as "missing" today, so it needs
an explicit `to_check` case.

## Proof that it works

**Benchmark** (`npm run ats:bench`, in CI): 60 fictional postings with expected
requirements. Twelve trades: development, data, nursing, care work, accounting,
sales, customer service, logistics, construction, hospitality, teaching,
administration. 30 French, 15 English, 15 German.

- 40 postings guide the work. 20 are written first, set aside and run only at
  the end. Both results are reported.
- One author writes the postings and the engine, so the numbers are optimistic.
  Five to ten real postings supplied by the user, kept out of the repository,
  are the independent check.

| Measure | Required on the 20 set-aside postings |
| --- | --- |
| Mandatory requirements found (any status) | at least 90 % |
| False requirements | at most 5 % |
| Requirement called "missing" while the CV shows it | at most 2 % |
| Each trade, mandatory requirements found | at least 80 % |
| Same input twice | identical output |
| 60-line posting, median | at most 100 ms |
| 300-line posting, median | at most 400 ms |

Targets are not lowered to pass. A missed target is reported and discussed.

Speed is measured locally and reported. CI only enforces a loose ceiling (three
times the target), because shared runners vary.

Every row of the "Why" table becomes a regression test. Existing checks keep
passing: `ats:check`, `ats:hybrid-check`, `pdf-ats:check`, `applications:check`,
`backup:check`, `sparse-cv:check`, `experience:check`, `facts:check`. A changed
expectation in them is listed in the pull request with its reason. The checks
missing from CI among these are added to it.

The interface is checked in the running app, light and dark, in both languages.
The AI path is checked with recorded replies. A run with a real key needs the user.

## Risks

- **Too many "to check" lines** would tire the user. The benchmark reports their
  share. Above 25 %, extend the own list before shipping.
- **Scores will change** for existing users. The release note says so, and
  saved reports keep their old score.
- **One large commit** is harder to review and to undo in part. It is the user's
  choice. Work happens on the branch and is committed once everything passes.

## Left to the builder

File split inside `lexicon/`, the lookup structure, exact cue lists, and wording
of the interface texts.
