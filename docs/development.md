# Developer guide

How to run Kompyle from source, how the code is organized, and which checks to run. To contribute, also read [CONTRIBUTING.md](../CONTRIBUTING.md). Releases are covered in [Releasing](releasing.md).

- [Run from source](#run-from-source)
- [Database](#database)
- [Desktop app](#desktop-app)
- [Scripts](#scripts)
- [Project structure](#project-structure)
- [Architecture notes](#architecture-notes)
- [Tech stack](#tech-stack)

## Run from source

**Requirements:** [Node.js 22](https://nodejs.org/) (see `.nvmrc`) and npm. Docker is optional.

```bash
git clone https://github.com/omarouertani/Kompyle.git
cd Kompyle
npm ci
npm run dev                 # http://localhost:3000
```

No environment variable and no AI key is needed to start. To try AI features, add a key in **Settings â€º AI keys** (Gemini and Groq have free tiers). Optional settings are in [Configuration](install.md#configuration).

## Database

The backend is chosen by `DATABASE_URL` ([`src/lib/db.ts`](../src/lib/db.ts)):

- **Not set**: embedded PostgreSQL ([PGlite](https://pglite.dev/), WebAssembly) in the server process, stored in `.kompyle-data/` (or `KOMPYLE_DATA_DIR`). Nothing to install. The desktop app uses this.
- **Set**: a regular PostgreSQL server, for example `npm run db:up` with `DATABASE_URL` from [`.env.example`](../.env.example) in `.env.local`. `npm run db:seed` loads the fictional "Jane Doe" profile.

Both run the same schema ([`scripts/init.sql`](../scripts/init.sql)) and the same SQL. Docker applies `init.sql` only to a new database, so the revisions and application routes also create their tables on first use. Keep those statements idempotent. [Revisions storage](../src/lib/revisions-db.ts) Â· [Application storage](../src/lib/applications-db.ts)

## Desktop app

The Electron shell lives in [`desktop/`](../desktop/) (its own `package.json`). It starts the Next.js standalone server with Electron's Node runtime and opens a window on it.

Windows and Linux use Electronâ€™s native title bar overlay (`titleBarOverlay`), recoloured with the theme (`desktop/chrome.json`): on Windows 11 it brings Snap Layouts on hover of Maximize, the system menu and native accessibility. The header leaves room for it with the `titlebar-area-*` environment variables. macOS keeps its traffic lights. Closing still uses the normal save and background reminder handlers.

To try desktop changes without a production build, point the shell at a running `next dev`: `KOMPYLE_DEV_URL=http://localhost:3000 npm --prefix desktop start` (ignored by the packaged app; no local server is started).

```bash
npm run build && (cd desktop && npm install)
npm run desktop:dev         # run the desktop app on the current build
npm run desktop:dist        # build + installer for the current OS in desktop/dist/
```

**Artwork.** [`desktop/build/`](../desktop/build/) holds the vector icon, a 1024 px PNG, a multi-size ICO and a monochrome wordmark. The launch screen and the Windows installer animate the mark from `desktop/build/logo.svg` ([`desktop/scripts/brand.cjs`](../desktop/scripts/brand.cjs)): replace the logo and run `npm --prefix desktop run ui`.

**Windows installer.** `Kompyle-Setup-<version>.exe` is a custom installer ([`desktop/installer/`](../desktop/installer/), C# on .NET Framework 4.8 with a WebView2 interface from [`desktop/ui/setup.template.html`](../desktop/ui/setup.template.html)). It runs the electron-builder NSIS installer silently, so the uninstaller, Start menu shortcut and Apps entry stay standard. Without WebView2, or if the custom window fails before it appears, it falls back to the classic NSIS installer before anything is installed. Updates and repairs keep the existing folder, scope, shortcut and language. Preview every screen in a browser by opening `desktop/installer/ui/setup.html` (query parameters are listed at the end of the template). Building it needs the [.NET SDK](https://dotnet.microsoft.com/download) 8 or later.

**Installer texts and launch intents.** Installer and shell texts live in [`desktop/locales/`](../desktop/locales/) (`en.json`, `fr.json`, same keys, checked by `npm --prefix desktop run ui`). The languages and **Get started** actions are in [`desktop/launch-options.json`](../desktop/launch-options.json). The app receives the chosen action as `--start=<id>` and `?start=<id>` ([`src/lib/launch-intent.ts`](../src/lib/launch-intent.ts)); a launch intent takes priority over the automatic tour.

**Saved AI keys.** [`desktop/key-vault.cjs`](../desktop/key-vault.cjs) encrypts each key with Electron `safeStorage` in `ai-keys.json` (app-data folder) and refuses Linux's `basic_text` backend. Only the main frame of the app's own origin can call it. Browsers use IndexedDB ([`src/lib/key-vault.ts`](../src/lib/key-vault.ts)). Both keep the order in which keys were added, because the first one is Auto's default provider.

**In-app updates.** [`desktop/updater.cjs`](../desktop/updater.cjs) wraps [electron-updater](https://www.electron.build/auto-update) in the main process and keeps one update state for the banner, Settings â€º Updates and the title-bar indicator. The page reaches it through a narrow preload API (`kompyleDesktop.updates`: state, check, download, install, open the release page) and never passes a path, URL or command. The feed is the latest published GitHub release (`publish` in [`desktop/electron-builder.config.cjs`](../desktop/electron-builder.config.cjs)); the notes shown in the app are read from `release.json` at the version's tag. How these files are produced and checked is in [Releasing](releasing.md#what-the-desktop-workflow-does). On Windows the classic NSIS installer runs with `--updated` and without `/S`, so its progress window shows while files are replaced; [`desktop/build/installer.nsh`](../desktop/build/installer.nsh) skips its install-mode and finish pages in that mode and relaunches Kompyle. To keep installs short, the package ships only the `en-US`, `en-GB` and `fr` Chromium locales, and [`desktop/scripts/after-pack.cjs`](../desktop/scripts/after-pack.cjs) drops a `node_modules` package that Turbopack already copied under a hashed name in `.next/node_modules`.

**Testing an update locally.** Build two isolated versions with `KOMPYLE_DESKTOP_TEST_ID=1 KOMPYLE_DESKTOP_TEST_VERSION=<x.y.z>`. They use another name, app id, install folder, app-data folder and shortcut, so they never touch an installed Kompyle. Serve the newer build's `latest.yml`, installer, blockmap and a `release.json` from a local folder, then start the older build with `KOMPYLE_DESKTOP_UPDATE_FEED=http://127.0.0.1:<port>/`.

Use npm for both the app and the desktop shell. Keep each packageâ€™s `package-lock.json` in sync with its dependencies.

## Workspace navigation

`SidebarProvider` tracks the active view or overlay. At 64rem and above, `SidebarPanel` renders the active viewâ€™s controls in a `SidebarSlot` beside the navigation rail through a React portal. The view owns its state and sets the panel width. The rail has its own compact setting shared by all views. Narrow windows render those controls inline.

Use the wrappers in `src/components/ui/` for Base UI controls. Use DropdownMenu for commands, Select for choosing a value, PopoverContent for interactive panels and IconButton for labelled icon actions. The alert-dialog module manages modal focus and the shared sticky footer. ApplicationFormDialog keeps actions in a separate row and scrolls the fields and heading together. Clip the form, leaving the popup free to display its calendar and select menus outside the scrolling fields. ApplicationForm groups tracking fields in a disclosure on creation and expands it for preset tracking data. Keep document colors separate from theme colors with the paper tokens in `globals.css`. The layout and Electron both read the window colors from `desktop/chrome.json`. The layout injects the four light and dark chrome and ink values on `html`. Navigation, contextual sidebars and the assistant share `bg-chrome`. The central view uses `workspace-frame` for its single rounded edge. Only the overlapping assistant drawer needs a separate border and shadow. Define surface and focus tokens in `globals.css` and keep Tailwind shadow names separate from their elevation values. Text inputs and textareas keep their background on focus and show the native caret. Other controls and forced colors use a single `:focus-visible` outline. Use `aria-pressed` or `aria-expanded` for persistent button states. Base UI tooltips also set `data-popup-open` on hover.

Home and the command palette share actions from the page and derive results from the existing profile metadata and application store. `src/lib/workspace.ts` holds the shared filters, agenda and document ordering. `useWorkspaceDocuments` tracks visits locally without persisting CV text. Keyboard commands use the same bindings as the Electron menu.

The applications board, list, calendar and statistics share `useApplications`. Stage changes and calendar edits use the existing revision-checked PATCH route. The app derives appointments, reminder keys and stage counts in `src/lib/application-tracking.ts` from local calendar dates and recorded history. The title bar checks reminders every 30 seconds and on focus. Read and delivery keys stay in local storage. When desktop notifications are enabled, Electron keeps the window hidden on close, supplies the timer and wake events over the preload bridge and displays native notifications. Quitting stops the embedded server and reminders.

## Profile loading and translation

The 44 px title bar matches TITLEBAR_HEIGHT in desktop/main.cjs. Header renders the navigation groups. The page owns the shared application view, bounded view history and focus mode. The navigation divider uses usePaneSize. Device preferences use kompyle_ui_* in local storage. The layout applies density and dark surface before paint. DocumentTabs references saved row IDs from the visit history, calls saveNow before switching and reuses the profile manager and per-document history. Tab closures are session-local timestamps compared with the six most recent visits. The editor owns the only live draft. The sidebar remembers an explicit list or board selection under kompyle_ui_application_view. Temporary links to filtered views leave that setting unchanged. Failed preference writes fall back to memory for the session.

The Assistant dock uses one conversation. `AssistantPanel` builds document requests and review cards. `CareerChat` anchors those in-memory cards to chat turns and renders the action menu inside the active composer. `CareerChat` restores capped conversations from IndexedDB by document identity. `chat-history.ts` validates stored records and moves sample chats to the assigned row in one transaction. Provider keys are excluded. `/api/assistant` validates the mode, settings and context before calling the selected provider through the orchestrator. Suggestions refer to field indexes captured at submission. `career-assistant.ts` rechecks ownership, source text, figures and experience claims before a user-approved edit. Full CV translation uses the existing translation review and language storage path.

The library lists metadata including the searchable role. The editor fetches a single document from `/api/cv-profiles/[id]` on open. Application audits request only its revision with `?revision`. After local import, the optional `/api/translate-cv` action accepts selected text fields and returns a validated translation for review.

## Workspace backups

The POST handler at `/api/workspace-backup` serves export, preview, restore and recovery status. The client handles optional password encryption. Version 1 contains a compressed JSON snapshot with a SHA-256 checksum. The checksum detects corruption and does not authenticate the author.

The snapshot reads all five workspace tables in a single statement. Restore locks writes, verifies the preview fingerprint and replaces rows in dependency order inside one transaction on the same PostgreSQL connection or PGlite transaction. A single recovery record is updated in that transaction and excluded from future exports. When adding persistent data, update the projection, validation, summary and round-trip fixtures in tandem.

## Scripts

`npx tsc --noEmit` uses the TypeScript 7 compiler. The `typescript` dependency provides the TypeScript 6 API for tools such as ESLint that still need it.

| Script | What it does |
| --- | --- |
| `npm run dev` | Development server with hot reload |
| `npm run build` / `npm run start` | Production build (standalone output) / serve it |
| `npm run lint` | ESLint |
| `npm run db:up` / `db:down` | Start / stop the PostgreSQL container |
| `npm run db:seed` | Insert the fictional sample profile ([`scripts/seed_profiles.sql`](../scripts/seed_profiles.sql)) |
| `npm run applications:check` | Check stage transitions, calendar dates, reminders, statistics, audit invalidation and exact file recovery with an isolated PGlite database |
| `npm run backup:check -- --postgres` | Run the same checks in an isolated Docker container using the local `postgres:16-alpine` image |
| `npm run backup:check` | Test the complete backup cycle, attachment bytes, corruption, stale previews, passwords, recovery and transaction rollback on isolated PGlite |
| `npm run workspace:check` | Check document history, agenda dates, shared application filters and command search |
| `npm run shortcuts:check` | Verify Windows, macOS and Linux bindings with simulated AZERTY and QWERTY events |
| `npm run assistant:check` | Exercise the five chat tools with simulated providers, verify context limits, translations, numeric integrity, stale edits, compact chat archives and isolated changes |
| `npm run translation:check` | Check translation validation and preservation of facts without contacting a provider |
| `npm run profiles:check` | Check profile migration, duplicate documents, favorites, archives and deletion with an isolated PGlite database |
| `npm run desktop:dev` | Run the desktop app on the current production build |
| `npm run desktop:dist` | Build the app and the desktop installer for the current OS (`desktop/dist/`) |
| `npm run release:check` | Validate [`release.json`](../release.json): versions in sync, FR/EN texts, `data-tour` targets |
| `npm run onboarding:check` | The guided tour stays at four steps whatever `release.json` contains; skipped versions give one What's new summary; fix-only updates stay silent |
| `npm run release:notes -- <version>` | Print bilingual GitHub release notes from `release.json` |
| `npm run desktop-update:check` | Desktop updates with a simulated updater: offline and failed checks, broken downloads, cancelled installs, read-only AppImage, timing, and the release-asset validator |
| `npm run desktop-update:assets -- <folder> <version>` | Validate the update files of a desktop release (manifests, names, architectures, sizes, SHA-512, blockmaps) |
| `npm run ats:check` | PDF and Word text extraction for all six templates in French and English |
| `npm run editor:check` | CV editor regressions with Jane Doe fixtures (1 and 2 columns, multi-page, French and English): hidden content in PDF/Word/TXT, undo per document, template switch and page delete, long experiences split across pages, delete and font size parsing, page breaks, CV styles, revisions API (temporary embedded database) |
| `npm run ats:bench` | ATS engine on 60 annotated fictional postings (12 trades, French, English and German): requirements found, false and wrongly missing requirements, speed. `-- --guide` runs the 40 working postings only: use it while changing the engine |
| `npm run ats:rules-check` | ATS reading rules: headings, waived requirements, choices, licences, degrees, denials, proof, years by trade, near wording, added proofs, before/after comparison, very long postings |
| `npm run ats:lexicon` | Rebuilds `src/lib/ats/lexicon/esco-*.json` from the ESCO API (network). Rarely needed |
| `npm run ats:hybrid-check` | ATS matching, scoring, engine failures and the adaptation safeguards (simulated AI, no network) |
| `npm run experience:check` | Month-based experience calculation and its guards on CV and letter text |
| `npm run facts:check` | Invented figures and unsupported skills never reach the adapted CV or the letter |
| `npm run letter:check` | Cover letter PDF, DOCX and TXT exports for the three layouts |
| `npm run pdf-ats:check` | ATS check of the final PDF: every template passes, synthetic files trigger each problem (missing contact, columns, order, dates, glyphs) |
| `npm run predev` / `npm run prebuild` | Stage the Tesseract worker, LSTM WebAssembly variants and compressed English and French models in ignored `public/ocr`. npm runs this automatically before dev and build. Desktop and Docker copy the same public directory. |
| `npm run import:check` | Local CV import including offline French and English OCR on a fictional scan, ODT, RTF, HTML, JSON Resume, uneven lighting, OCR line grouping, contact separators, 12 consecutive jobs, page order, size limits, two-column PDFs, link URLs, contact recovery and section mapping (`local-parser.ts`): PDF/DOCX/TXT export â†’ reimport round trip of every template in both languages, synthetic CVs, date formats, layout regressions (`check-cv-import-regressions.ts`: columns under a header, Europass forms via `form-cv.ts`, Word tables, running page headers, Markdown, non-CV rejection) |
| `npm run sparse-cv:check` | CVs without professional experience, end to end with a simulated AI; nothing is invented |
| `npm run api-keys:check` | Saved AI keys: desktop vault and key store with fake system encryption |
| `npm run ai:auto-check` | Auto routing, provider restrictions and Cloudflare streaming with simulated requests |
| `npm run ai:fallback-check` | AI fallback logic with a simulated network (no keys needed) |
| `npm run models:check` | Checks OpenRouter pricing, NVIDIA model IDs and Cloudflare model pages. Gemini and Groq require keys. |
| `npm run logo:generate` | Regenerate the animated logo after replacing [`public/logo.svg`](../public/logo.svg) |

Type-check with `npx tsc --noEmit`. Screenshots and the demo video have their own scripts in [`demo-video/`](../demo-video/README.md).

## Project structure

```
src/
â”œâ”€ app/
â”‚  â”œâ”€ [locale]/            The workspace (English / French): title bar, document views,
â”‚  â”‚                       Assistant dock, Import and Settings views
â”‚  â””â”€ api/                 Route handlers: adapt-cv, refine-cv, ats-check,
â”‚                          generate-cover-letter, refine-cover-letter, cv-profiles, cv-revisions,
â”‚                          render-pdf, render-docx, update-check
â”œâ”€ components/
â”‚  â”œâ”€ cv/                  Canvas editor, templates (PDF), import, ATS, cover letter editor
â”‚  â”œâ”€ ai-elements/         Chat building blocks of the Assistant
â”‚  â”œâ”€ icons/               App icons (lucide-animated + generated index, one import point)
â”‚  â”œâ”€ OnboardingTour.tsx   Four-step guided tour (Driver.js) and the What's new trigger
â”‚  â”œâ”€ WhatsNewNotice.tsx   What's new summary card
â”‚  â”œâ”€ UpdateNotice.tsx     "Update available" badge of self-hosted instances
â”‚  â”œâ”€ DesktopUpdateBanner.tsx  Desktop update notice under the title bar
â”‚  â”œâ”€ Header.tsx           Title bar and responsive navigation
â”‚  â”œâ”€ settings/            Settings view
â”‚  â””â”€ ui/                  shadcn/ui primitives
â”œâ”€ lib/                    Layout engine, AI providers and orchestration, CV import, CV language,
â”‚  â”‚                       experience evidence, releases, onboarding plan, DOCX export,
â”‚  â”‚                       database access, desktop bridge, shortcuts, launch intents
â”‚  â””â”€ ats/                 Hybrid ATS engine: rules, posting parser, matching, scoring, AI reconciliation
â”œâ”€ schemas/                Zod schemas for CV, cover letter and ATS results
â””â”€ hooks/                  Profile manager, AI submission, outside-click dismiss
messages/                  en.json / fr.json (UI, CV labels, tour)
scripts/                   Schema, seed data, release and regression checks
demo-video/                Reproducible screenshots and demo video (Playwright + ffmpeg)
desktop/                   Electron shell, in-app updates, installer, electron-builder config
docs/                      User, install, developer and release guides; screenshots
release.json               Versions, release notes and What's new highlights
```

## Architecture notes

- **Workspace layout.** The header owns navigation. The application detail panel keeps the originating view mounted. On wide canvases the editor renders its toolbar in the document command row and its formatting controls inside the inspector via React portals. Smaller canvases retain inline tools. Selection and undo history stay with the canvas.
- **One layout for canvas and PDF.** CV data and its layout are stored separately (JSON in PostgreSQL), so the same content fits any template. The PDF is rendered on the server with `@react-pdf/renderer` from the layout the canvas shows. Letters share one layout too ([`src/lib/letter-layout.ts`](../src/lib/letter-layout.ts)).
- **Auto model selection** uses the configured provider plus the opt-in providers supplied by the client. The server ranks allowed models by task, prompt size, recent elapsed time and cooldowns. Chat gives more weight to the first content. Timings expire after 30 minutes in the server process. The optional `/api/ai-config` endpoint exposes only whether shared Workers AI is enabled.
- **AI latency**. Chat, interviews, email and suggestions request NDJSON previews, followed by a validated JSON result. Chat and interviews stream plain text with every provider, and the server wraps it for schema validation. Workers AI reports a normal stop at its limit, so the server compares its token count with the requested maximum. When a provider stops at its length limit, goes silent or drops the stream, the server keeps answers of at least 80 characters and asks the same model for the rest, up to three times. An answer that still lacks its end is marked as incomplete. Shorter excerpts and structured replies restart with the next model. Other clients can still use JSON. Quick replies get 18 seconds per attempt and 35 seconds overall, documents 60 and 95 seconds including schema correction. Streamed replies have 65 seconds to start. Light models get 10 seconds for the first content in quick mode and 15 seconds otherwise, other models 15 and 25 seconds. Once a reply is being written, only 15 seconds of silence or a 3-minute limit stops it. Gemini always gets low reasoning effort. Groq and OpenRouter get it for streamed replies, translations and scan corrections, and the call is repeated without that option if a model rejects it. A request too large for Groq moves to the next provider, because all its models have the same per-minute size limit. In Auto, a document model gets 40 seconds before the next one is tried. For Qwen4 35B and Nemotron 3.5 Lightning on NVIDIA, the server disables extended thinking and reads document streams internally with a 20-second inactivity timeout. These streams may continue past 60 seconds while content arrives, within the same 95-second budget. Document clients receive only validated results. Server logs record elapsed time and first content time (completion time for buffered responses). Recent model timings help order backups in memory. No prompts or keys are needed for timing.
- **AI routes** call providers through `callWithFallback` (timeouts, fallback to another model), validate with `extractAndValidate` (fills sections a model omitted), re-impose locked fields, and enforce experience years from dated roles ([`src/lib/experience-evidence.ts`](../src/lib/experience-evidence.ts)).
- **ATS lexicons** are read on the server only and never reach the browser. `src/lib/ats/lexicon/own.ts` holds the terms Kompyle maintains: add a missing diploma, certificate or skill there. Trades used to count years of experience are in [`src/lib/ats/trades.ts`](../src/lib/ats/trades.ts), near-synonyms in [`src/lib/ats/synonyms.ts`](../src/lib/ats/synonyms.ts). Two small multilingual embedding models were measured for near wording and rejected: they did not separate true pairs from false ones. The `esco-*.json` files are generated: do not edit them. This service uses the ESCO classification of the European Commission (v1.2.1); the labels were filtered and grouped by Kompyle.
- **ATS weights** live in one file ([`src/lib/ats/config.ts`](../src/lib/ats/config.ts)).
- **Onboarding** is planned from pure data in [`src/lib/onboarding.ts`](../src/lib/onboarding.ts): the four `ESSENTIAL_STEPS` and the What's new decision. Releases never add tour steps.
- **Theme tokens** (chrome, workspace, panel, elevated, divider, selected, focus) are in [`src/app/globals.css`](../src/app/globals.css). Menus use `popover-surface` and `useDismiss`.
- **Keyboard shortcuts** are listed once in [`src/lib/shortcuts.ts`](../src/lib/shortcuts.ts), for the handlers and the Settings table.

## Tech stack

| Layer | Technology |
| --- | --- |
| Framework | [Next.js 16](https://nextjs.org/) (App Router), [React 19](https://react.dev/), TypeScript |
| UI | [Tailwind CSS v4](https://tailwindcss.com/), [shadcn/ui](https://ui.shadcn.com/), Base UI |
| Editor | [Tiptap](https://tiptap.dev/), [dnd-kit](https://dndkit.com/) |
| Guided tour | [Driver.js](https://driverjs.com/) |
| Icons | [Lucide](https://lucide.dev/), [lucide-animated](https://lucide-animated.com/) ([Motion](https://motion.dev/)) |
| Export | [`@react-pdf/renderer`](https://react-pdf.org/) (PDF), [`docx`](https://docx.js.org/) (Word) |
| Import | [`unpdf`](https://github.com/unjs/unpdf) (PDF text), DOCX and TXT extraction in the browser |
| i18n | [`next-intl`](https://next-intl.dev/) |
| Database | [PostgreSQL](https://www.postgresql.org/) via `pg`, or embedded [PGlite](https://pglite.dev/) |
| Desktop | [Electron](https://www.electronjs.org/), [electron-builder](https://www.electron.build/), [electron-updater](https://www.electron.build/auto-update) |
| Validation | [Zod](https://zod.dev/) |
