## graphify

This project has a knowledge graph at graphify-out/ with god nodes, community structure, and cross-file relationships.

Rules:
- ALWAYS read graphify-out/GRAPH_REPORT.md before reading any source files, running grep/glob searches, or answering codebase questions. The graph is your primary map of the codebase.
- IF graphify-out/wiki/index.md EXISTS, navigate it instead of reading raw files
- For cross-module "how does X relate to Y" questions, prefer `graphify query "<question>"`, `graphify path "<A>" "<B>"`, or `graphify explain "<concept>"` over grep — these traverse the graph's EXTRACTED + INFERRED edges instead of scanning files
- After modifying code, run `graphify update .` to keep the graph current (AST-only, no API cost).

## Working on Kompyle (rules for AI agents)

Read these rules before changing code. They apply to every task (feature, fix, refactor) and they are **mandatory before any commit or push**.

### 1. Branch and scope
- Never commit to `main`. Branch off an up-to-date `main`: `feat/<short-name>`, `fix/<short-name>`, `refactor/…`, `docs/…`, `chore/…`.
- One logical change per branch / pull request. Commit only when the user asks.
- Commit messages follow [Conventional Commits](https://www.conventionalcommits.org/): `feat(canvas): …`, `fix(ai): …`.

### 2. Classify the change: feature or fix
| The change… | Type |
| --- | --- |
| gives users something new they can see or do (new button, panel, export, AI action, setting) | **feature** |
| repairs a bug, refactors, speeds up, updates docs or dependencies **without** a new visible capability | **fix** |

When in doubt, ask the user.

### 3. Update `release.json` (always, before pushing)
`release.json` (repo root) is the single source of the app version, the "Update available" badge of self-hosted instances, the GitHub release notes and the "What's new" summary. `npm run release:check` validates it.

1. **Is the top entry already released?** Compare with `main`: `git show origin/main:release.json`.
   - The top version **is** on `main` → add a **new entry at the top**.
   - The top version is **not** on `main` yet (pending release on this branch or another open PR) → **extend that entry** instead of creating another version. If you add a feature to a pending `fix` entry, change it to `feature` and bump it to the next **minor**.
2. **Version** ([semver](https://semver.org)): feature → next **minor** (`0.2.0` → `0.3.0`); fix → next **patch** (`0.2.0` → `0.2.1`). Set the **same version in `package.json`**.
3. **Fields**: `version`, `date` (YYYY-MM-DD), `type` (`feature` | `fix`), `summary` `{ fr, en }`: one sentence that users understand.
4. **For a feature**, add one object per user-visible capability to `features`:
   ```json
   { "id": "linkedin-export", "target": "export",
     "title": { "fr": "Export LinkedIn", "en": "LinkedIn export" },
     "body":  { "fr": "Copiez votre CV au format <b>LinkedIn</b>.", "en": "Copy your CV in <b>LinkedIn</b> format." } }
   ```
   - `title` is a highlight in the "What's new" summary; `body` goes in the release notes: 1–3 short sentences that say **what** it does and **how** to use it. Only `<b>`, `<br>`, `<ul>/<ol>/<li>` HTML.
   - Order features by importance: returning users see **one** summary with at most three highlights (newest release first) and a link to the release notes, whatever the number of versions they skipped. Fix-only releases show nothing.
   - `desktopOnly: true` keeps a desktop-only feature out of the web summary.
   - `target` (optional) is the `data-tour` value of the related element; `release:check` fails on unknown targets.
   - Features are **never** added to the guided tour. No other code is needed.
5. **For a fix**: no `features` array.
6. Never edit or delete entries that are already on `main`.

### 4. Guided tour
- The tour is four fixed steps, `ESSENTIAL_STEPS` in `src/lib/onboarding.ts` (start with a CV, edit the page, check against a job offer, export; texts in `messages/*.json` › `Tour`). **Never add steps for new features**: they go in `release.json`. `npm run onboarding:check` fails above four steps.
- If you change, move or remove a UI element that a step or a feature targets (`data-tour`: `import-cv`, `profiles`, `cv-page`, `ats-tab`, `export`, `help`…), update the step's targets or text, or the `release.json` entry, and run `npm run release:check` and `npm run onboarding:check`.
- Keep the localStorage keys `kompyle_tour_v1` and `kompyle_seen_version`: existing users' state depends on them.

### 5. Code conventions that must be kept
- **No hard-coded user-visible text.** Add every string to **both** `messages/fr.json` and `messages/en.json` with the same keys. Text printed **inside the CV** (section titles, contact labels…) goes in the `CVDocument` namespace and follows the CV's language (`src/lib/cv-i18n.ts`), not the UI language.
- **Icons**: import them from `@/components/icons`, never from `lucide-react` (lint enforces it). Icons available in [lucide-animated](https://lucide-animated.com) live in `src/components/icons/animated/` and animate when their button is hovered; add one with `node scripts/animated-icons.mjs add <LucideName> <slug>` (it converts the wrapper `<div>` to a `<span>`, which is required inside `<p>`/`<button>`, and regenerates `src/components/icons/index.tsx`; never edit that file by hand). Icons printed inside the CV stay static.
- **Menus and popovers**: use the `popover-surface` class and the `useDismiss` hook (`src/hooks/use-dismiss.ts`) so they close on outside click and <kbd>Esc</kbd>. Dialogs use `src/components/ui/alert-dialog.tsx` (closes on backdrop click).
- **Canvas**: the page re-stacks itself when the CV structure changes (`use-canvas-pagination.ts`); do not add manual position fixes for added/removed items.
- **AI routes**: call providers through `callWithFallback` (timeouts and fallback), parse with `extractAndValidate(raw, schema, source)` (fills sections a model omitted), re-impose immutable fields, and keep `enforceExperienceYears` on CV/letter output (the AI must never change the number of years of experience).
- Use **fictional data only** (Jane Doe). Never commit secrets, `.env*`, real CVs or API keys.
- New environment variable → document it in `.env.example`, `docker-compose.yml` and the **Configuration** table of `docs/install.md`.

### 6. Checks before pushing
```bash
npx tsc --noEmit
npm run lint            # no new errors
npm run release:check
npm run onboarding:check
npm run build           # for larger changes
graphify update .       # keep the knowledge graph current (if graphify is installed)
```

### 7. Docs
Each topic has one home; update it when behavior, settings or structure change:
- `README.md`: first-time readers only (download, what it does, short privacy, links). Keep it short; no feature lists or developer detail.
- `docs/user-guide.md`: how to use features, AI providers, full privacy.
- `docs/install.md`: desktop install and updates, Docker, **Configuration** table, troubleshooting.
- `docs/development.md`: running from source, desktop app internals, **Scripts** table, structure, architecture.
- `docs/releasing.md`: `release.json`, tags, the desktop workflow (maintainers).
- `CONTRIBUTING.md`: how to contribute.

Screenshots in `docs/screenshots/` use fictional data; if your change makes one outdated, say so in the PR description.

### 8. Pull request
Describe **what** changed and **why**, the `release.json` entry (version + type), how it was tested, and anything not tested.

<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

<!-- BEGIN:nextjs-agent-upgrade -->

## Next.js upgrade reminders

Upgrade reminders emitted by this project's installed Next.js CLI during `next dev` or `next build` are part of the `experimental.agentUpgrade` workflow. Follow these reminders' instructions while respecting user instructions declining upgrades.

<!-- END:nextjs-agent-upgrade -->
