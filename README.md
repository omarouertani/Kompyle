<div align="center">
  <img src="public/logo.svg" alt="Kompyle" height="56">

  <p><b>An open-source, privacy-first CV editor with a drag-and-drop canvas, AI you bring yourself, and a built-in ATS checker.</b></p>

  <p>
    <a href="#quick-start-desktop-app">Quick start</a> •
    <a href="#features">Features</a> •
    <a href="#screenshots">Screenshots</a> •
    <a href="#ai-providers-bring-your-own-key">AI providers</a> •
    <a href="#privacy">Privacy</a> •
    <a href="#local-development">Development</a> •
    <a href="#configuration">Configuration</a> •
    <a href="#contributing">Contributing</a>
  </p>

  <p>
    <img src="https://img.shields.io/badge/Next.js-16-black?style=flat-square&logo=next.js" alt="Next.js 16">
    <img src="https://img.shields.io/badge/React-19-61dafb?style=flat-square&logo=react&logoColor=black" alt="React 19">
    <img src="https://img.shields.io/badge/Node.js-22-5fa04e?style=flat-square&logo=node.js&logoColor=white" alt="Node.js 22">
    <img src="https://img.shields.io/badge/Docker-ready-2496ed?style=flat-square&logo=docker&logoColor=white" alt="Docker ready">
    <img src="https://img.shields.io/badge/License-MIT-green?style=flat-square" alt="MIT License">
  </p>
</div>

<p align="center">
  <img src="docs/screenshots/editor-light.webp" alt="The Kompyle editor: a CV on a canvas, with the AI panel on the left" width="900">
</p>

**Kompyle** lets you build a CV the way you would in a design tool: every block sits on a canvas that maps one-to-one to the exported PDF, and you edit everything directly on the page. Import the CV you already have (it is kept in French and English), tailor it to a job offer with the AI assistant and the provider of your choice, write the cover letter, check how an Applicant Tracking System (ATS) will read it, and export it as PDF, Word or plain text.

The app ships with a **fictional sample CV (Jane Doe)**, so you can try everything before entering any personal data.

---

## Quick start (desktop app)

The simplest way to use Kompyle: no Docker, no database, no command line.

1. Open the [**latest release**](https://github.com/omarouertani/Kompyle/releases/latest).
2. Download the installer for your system:

   | System | File |
   | --- | --- |
   | Windows 10/11 | `Kompyle-Setup-<version>.exe` |
   | macOS (Apple Silicon / Intel) | `Kompyle-<version>-mac-arm64.dmg` / `…-mac-x64.dmg` |
   | Linux | `Kompyle-<version>-linux-x86_64.AppImage` |

3. Install it and open **Kompyle**.

Pushing a `v*` tag starts the **Desktop app** workflow. It builds the installers and the update files, checks them, attaches them to a draft release, then publishes it. This works with GitHub immutable releases.

Your profiles are stored on your computer, in the app-data folder (`%APPDATA%\Kompyle\data` on Windows, `~/Library/Application Support/Kompyle/data` on macOS, `~/.config/Kompyle/data` on Linux). They are kept when you update or uninstall the app.

#### Updating the desktop app

From v0.7.0, the app updates itself. It checks for a new version at startup, every 6 hours and when the computer wakes up, and shows a notice under the title bar. In **Settings › Updates** you can read the release notes, **Check now** and **Download update**. You can keep editing during the download. **Restart and update** saves your edits, installs the update and reopens Kompyle on the same profile. **Later** never installs anything when you close the app.

- **Windows**: the update is installed in place, in the same folder and for the same users. A machine-wide installation asks for administrator permission. If you cancel that prompt, the update stays ready and Kompyle says so at the next start.
- **macOS**: in-app installation needs a signed and notarized build. Unsigned builds find the update and **Download** opens the release page; install the DMG over the current app.
- **Linux**: the AppImage replaces itself and restarts. If its folder is read-only, Kompyle says so before it closes; download the new AppImage manually.

Only a **published** GitHub release is offered (no drafts or pre-releases), and only once its update files are online. Each download is checked against its SHA-512 before it can be installed. `KOMPYLE_UPDATE_CHECK=false` turns the checks off in the desktop app too.

> [!IMPORTANT]
> **One manual update to v0.7.0.** Versions 0.6.x and earlier cannot install updates themselves. Download v0.7.0 from the [latest release](https://github.com/omarouertani/Kompyle/releases/latest) and install it over your current app: your CVs and settings are kept. Later versions install from the app.
>
> **Une mise à jour manuelle vers la v0.7.0.** Les versions 0.6.x et antérieures ne savent pas s’installer seules. Téléchargez la v0.7.0 depuis la [dernière version](https://github.com/omarouertani/Kompyle/releases/latest) et installez-la par-dessus l’app actuelle : vos CV et vos réglages sont conservés. Les versions suivantes s’installeront depuis l’app.

> [!NOTE]
> The installers are not code-signed yet. On Windows, SmartScreen may show “Windows protected your PC”: click **More info › Run anyway**. On macOS, if the app is reported as damaged, run `xattr -cr /Applications/Kompyle.app` once. On Linux, make the AppImage executable (`chmod +x`).

The desktop app runs the same server as the Docker image, on `127.0.0.1` only, with an embedded PostgreSQL ([PGlite](https://pglite.dev/)) instead of a database server.

---

## Quick start (Docker)

To self-host Kompyle on a server, or if you prefer containers. The only requirement is [Docker](https://docs.docker.com/get-docker/) with Compose. No account, no API key and no configuration file are needed.

```bash
git clone https://github.com/omarouertani/Kompyle.git
cd Kompyle
docker compose up --build
```

Then open **http://localhost:3000**.

`docker compose up` starts two containers:

| Service | Image | Role |
| --- | --- | --- |
| `app` | built from the [`Dockerfile`](Dockerfile) (Node 22, Next.js standalone output) | The web app on port `3000` |
| `db` | `postgres:16-alpine` | Stores your profiles in the `pgdata` volume; the schema ([`scripts/init.sql`](scripts/init.sql)) is created automatically on first start |

The app waits for the database to be healthy before starting. Your data survives restarts and rebuilds.

<details>
<summary><b>Useful commands</b></summary>

```bash
docker compose up --build -d                  # start in the background
docker compose logs -f app                    # follow the app logs
docker compose --profile seed run --rm seed   # optional: load the fictional "Jane Doe" profile
docker compose down                           # stop (your data is kept)
docker compose down -v                        # stop and DELETE the database volume
```

If port `3000` or `5432` is already taken, change it without editing any file:

```bash
APP_PORT=3100 DB_PORT=5433 docker compose up --build
```

</details>

### Updating

When a new version is published, Kompyle shows an **“Update vX.Y.Z”** badge in the header with the release notes and the command to run. In the project folder:

```bash
git pull && docker compose up -d --build
```

Your profiles are kept (they live in the `pgdata` volume). After the update, a short **“What’s new”** tour shows only the new features; bug-fix releases update silently. The check reads the public [`release.json`](release.json) from GitHub once every 6 hours and sends no data; turn it off with `KOMPYLE_UPDATE_CHECK=false`.

> [!TIP]
> The database password defaults to `kompyle_dev`, and PostgreSQL is only published on `127.0.0.1`. If you deploy Kompyle on a server, set your own `POSTGRES_PASSWORD` (see [Configuration](#configuration)) before the first `docker compose up`.

---

## Features

### AI assistant (bring your own key)
- **The Assistant, docked on demand**: open it from **Assistant** in the title bar (<kbd>Ctrl</kbd>+<kbd>\</kbd>); it docks on the right of the document and starts closed on a fresh install. Your conversation and draft are kept when you close it. The Assistant acts on the **open document**, and its button says what will happen: **Adapt this CV** or **Update summary** on the CV tab, **Draft letter** or **Revise paragraph** on the Letter tab, **Analyze this CV** on the ATS tab. <kbd>Ctrl</kbd>+<kbd>Enter</kbd> (<kbd>⌘</kbd>+<kbd>Enter</kbd> on macOS) sends; <kbd>Enter</kbd> adds a new line. Drafts are kept per profile, version and document. Each request and answer appears in the conversation, with quick actions: *View the CV*, *Check the ATS*, *Write the letter*.
- **Adapt to a job posting or edit one section**: on any CV, choose **Edit a section** and a scope (summary, skills, projects, one experience, a custom section, or the whole CV) — no job posting needed. A canvas selection preselects the scope. On the letter: subject, one paragraph or the whole letter. The server only changes that scope (validated patch merged by stable id) and you review **Before / After** before **Apply** or **Discard**. Suggestions fill the field; they never send.
- **See exactly what was sent**: the composer shows the target document, profile and version, scope and whether the job posting is attached, with an expandable *Content to send*. Each request keeps an immutable *What was sent* (full instruction, full job posting, sanitized content) and the model that actually answered after any fallback. API keys are never shown or logged.
- **Compare** an adapted CV with the original and switch between versions; each job offer gets its own version.
- **Guardrails**: emails, phone numbers, dates, locations and skill levels are locked and re-imposed after the AI answers, and experience durations are checked against your dates (see below). Figures, skills and durations that your CV does not support are removed and reported in the answer's details.
- **Experience counted to the month**: one shared calculation (`src/lib/experience-evidence.ts`) counts inclusive months from your dated roles, merges overlaps and excludes gaps, as of an explicit month; an ongoing role needs an explicit *Present*. Year-only, ambiguous or missing dates make the total a range, never a rounded-up number, and *no evidence* is never shown as *0 years*. A duration stated in your CV is kept only when the dates support it or cannot contradict it; otherwise the discrepancy is shown. All AI routes and the ATS use this policy.
- **Grounded writing**: requirements are mapped to direct, transferable, missing or unknown evidence in your CV (mandatory vs preferred). An instruction or an earlier AI draft is never treated as proof; "quantify my impact" uses an existing metric or asks one focused question.
- **Robust with free models**: partial answers are completed from your CV instead of failing, prompts are compact enough for small free quotas, and every AI call has a timeout (90 s) with automatic fallback to another model of the same provider. A model that just failed (retired, rate-limited, down) is tried last for a while. If you save several free keys, you can **opt in** to retrying with your other free providers when the chosen one fails (never a paid provider).

### Edit everything on the page
- **Free-form canvas** that maps one-to-one to the PDF: click any text to type, drag, resize and align blocks with snapping guides, multi-select (lasso, <kbd>Shift</kbd>-click), zoom and pan. **Insert** places text boxes, lines, shapes, images and icons in free space on the visible page; a panel at the top of the canvas sets their fill, border, corners, color and thickness. Right-click menus only list actions that apply to the clicked element.
- **Right-click** any item to **add** a new one (even in an empty section), **duplicate**, **move up / down**, delete it or hide its section. The page **re-lays itself out automatically** when you add or remove something: no overlaps, no gaps.
- **Sections** button: show, hide and rename sections, or add a free section. Showing an empty section asks for its first entry (a language and its CEFR level, certifications, interests) or adds a blank item, and places the section at its usual spot in the CV. **Layers** panel: reorder sections by column.
- In **Sillage, Aurore and Atlas**, choose **Insert → Profile photo** to crop a portrait for the top-right corner. Adjust its border in **Theme**. Profiles using retired CV templates open in Sillage.
- **Languages and contact fields** are edited on the canvas too (add a language, portfolio or date of birth).
- **Rich text** (Tiptap): bold, italic, underline, lists, links, alignment, fonts and sizes, highlight, line and letter spacing.
- **Theme panel**: palettes, colors, fonts, sizes, spacing, skill style (text, tags, 1–5 bars), photo frame and an optional separator between experiences (line, dashed, dotted, accent bar or double line; visual only, ignored by ATS parsers).
- **Always-visible format bar**: one flat line above the page; formatting keeps your text selection. On a narrow window, alignment, lists, headings and the view controls (pages, background, zoom) move into **More**, always in the same order.
- **Cover letter designs** include Correspondance, Tribune and Folio, built from one shared layout (`src/lib/letter-layout.ts`), so the editable page and the PDF are identical; a marker shows where page 2 starts.
- **Three single-column templates**: Sillage for general applications, Aurore for early careers, and Atlas for experienced candidates. Multi-page PDF downloads show the actual page count and let you return to editing before saving. Multi-page layout, **undo / redo**.

### Bilingual CV (French / English)
- The interface **and** the CV follow the language you pick. Section titles and labels printed in the CV ("Experience" / "Expériences professionnelles"…) come from translation files, in the **CV's own language**; your own renamed titles are kept.
- The **sample CV** exists in both languages.
- For a one-page PDF import, the editor measures the content and tightens spacing and type as needed to keep it on one page.
- An **imported CV** is detected as French or English, the **other language is generated by the AI**, and both versions are saved in the same profile: switching the app language shows the matching version. If your CV is in the other language, the app switches to it.

### Import your existing CV
- Drop a **PDF** (with text), **DOCX** or **TXT** file, or paste the text.
- Import opens **inside the window** with its real steps (choose, confirm, analyze, review). A missing API key takes you to Settings and back without losing the file. The text is extracted **in your browser**; it is only sent to the AI provider you selected, which structures it. The result is validated (Zod) and shown on a **review screen** before it replaces the sample data. You can cancel at any time, and a replacement can be undone with <kbd>Ctrl</kbd>+<kbd>Z</kbd>.
- **Accurate extraction**: two-column PDFs are read column by column (no mixed lines), the URLs behind clickable links (LinkedIn, GitHub, portfolio) are kept, contact details the AI missed are recovered from the text, sections such as *Languages*, *Certifications* or *Interests* are placed in the template's own sections, and if lines of your CV are missing from the result, the AI is asked once more to place them.
- If the analysis fails, you can retry with another provider you have a key for, in one click.
- **No experience required**: a CV with no professional experience (first internship, academic projects, volunteering, self-taught, no skills section) imports and works with adaptation, ATS, letters and export. Empty sections stay empty: no job, employer, date or duration is invented, and an objective such as *seeking an internship* is not turned into an internship.
- Scanned PDFs (images) have no text: export them to DOCX, or paste the text.

### Cover letter
- Generated from the job offer and the **selected CV** (also when you revise it: only the subject or paragraph you chose changes; recipient, sign-off and signature are kept), then **edited directly on its page**: recipient, date, subject, paragraphs (add / remove), sign-off.
- **Correspondance**, **Tribune** or **Folio** layout, your **signature** image, and the colors and font of your CV.
- Export as **PDF**, **DOCX** (editable, signature included, generated in your browser) or **TXT** (to paste into an application form).

### ATS checker
- **Two engines, reconciled.** The deterministic engine uses [`@pranavraut033/ats-checker`](https://github.com/Pranavraut033/ats-checker) and French and English rules to check skills, years of experience, degree level and field of study, language proficiency and certifications. Experience requirements (overall and per skill, e.g. *3+ years with Node.js*) are compared in months against your dated roles, citing the posting line and the CV evidence, and *insufficient evidence* is distinguished from a real shortfall. The AI audit adds contextual matches, personalised advice and priority suggestions for requirements whose wording the rules leave ambiguous. Priority suggestions need a quote from the posting.
- **Evidence for everything**: each requirement shows its status (*matched*, *partial*, *contextual*, *missing*, *unverified*), its importance (*critical*, *important*, *optional*, read from the posting), the exact excerpt of your CV and the line of the posting. An AI claim counts only if its quote is found in your CV; otherwise it is shown as *unverified*.
- **Separate, explained scores**: hybrid, deterministic, AI contextual, requirement coverage, keyword coverage and ATS readability, with the calculation shown. Weights live in one file (`src/lib/ats/config.ts`); missing critical requirements cap the score and the AI can never lift it far above the evidence.
- **Works without an API key**: the deterministic analysis runs on its own, and a failed AI call still returns it, marked as partial.
- **Runs in its view**: paste the posting, pick the model and click **Run audit** next to the report. A new audit keeps the previous report on screen, labelled as previous, until it finishes; errors and retry appear in place.
- **Prioritised recommendations** and **Adapt this CV**. Mark each gap you can confirm with *I have it* and use the instructions field to supply details. The server checks the edited CV for unsupported skills and additions matching unconfirmed gaps before applying it.
- **Results stay available** when you switch tabs. Changing the selected CV version clears the audit.

### Export
- **PDF**: vector PDF rendered on the server, identical to the canvas.
- **DOCX**: single column, formatting kept, editable in Word.
- **TXT**: plain text, handy for application forms and ATS portals.

### Profiles
- Keep several CVs (each in French and English), each with its own cover letter and one adapted version per job offer, saved automatically in PostgreSQL.

### Desktop-first workspace

In compact windows the assistant uses the whole workspace. Close it to return to the document. Wider windows show the assistant beside the editor. Compact windows stack document comparisons vertically. Canvas zoom fits the available panel width. On a mouse or trackpad, compact pointers distinguish text editing, selection, dragging, panning and directional resizing.

- **One title bar**: the header is the window's title bar in the desktop app (drag it, double-click to maximize). It groups the **active CV** with a switcher and the save state, the **CV · Letter · ATS** views, the **Assistant** toggle, the language, help and **Settings**. Below it, one command row per document (mode, template, version, status, **Export**) and the format bar; the page sits on a matte workspace.
- **Truthful status**: an AI action shows a small status next to the document (running, done, failed, cancelled), with no timer or invented progress. Cancelling stops waiting; a late answer is ignored. If you edit the document while the AI works, the result is held until you choose **Apply anyway** or **Keep my edits**.
- **Settings** (gear or <kbd>Ctrl</kbd>+<kbd>,</kbd>): language and theme (light, dark, system), AI keys, CV profiles (create, rename, delete, import), data and logs folders (desktop app), keyboard shortcuts, version and updates. Settings opens inside the window; **Back** (or <kbd>Esc</kbd>) returns to the document where you left it.
- **Keyboard shortcuts**: <kbd>Ctrl</kbd>+<kbd>S</kbd> save, <kbd>Ctrl</kbd>+<kbd>O</kbd> import, <kbd>Ctrl</kbd>+<kbd>Shift</kbd>+<kbd>E</kbd> export, <kbd>Ctrl</kbd>+<kbd>\</kbd> Assistant, <kbd>F1</kbd> guided tour ([`src/lib/shortcuts.ts`](src/lib/shortcuts.ts)).
- **Drop a PDF or Word file anywhere** on the window to import it. In the desktop app, an export offers **Show in folder**, the window remembers its size and position, and text fields have a Cut / Copy / Paste menu.

### Guided tour and updates
- A **guided tour** introduces the whole app on the first visit; replay it anytime with the **?** button in the header.
- Self-hosted instances show an **"Update available"** badge with the release notes and the command to run (see [Updating](#updating)). After an update, a short **"What's new"** tour shows only the new features.
- The **desktop app updates itself**: a notice under the title bar, then **Settings › Updates** to read the notes, download while you keep working, and **Restart and update** with your edits saved (see [Updating the desktop app](#updating-the-desktop-app)).
- **Light and dark** themes built on semantic tokens (chrome, workspace, panel, elevated, divider, selected, focus in `src/app/globals.css`); menus, dialogs, scrollbars and the canvas selection follow the app theme, and every menu closes when you click elsewhere or press <kbd>Esc</kbd>.
- A warm ivory / charcoal palette with one terracotta accent, flat surfaces (no blur or glow), and **animated icons** ([lucide-animated](https://lucide-animated.com/)) that move when you hover their button.

---

## Screenshots

<table>
  <tr>
    <td width="50%"><img src="docs/screenshots/editor-dark.webp" alt="Editor, dark theme, after adapting the CV to a job offer"><br><sub><b>Editor</b>, dark theme: the AI chat on the left, the CV on the right</sub></td>
    <td width="50%"><img src="docs/screenshots/ats-checker.png" alt="ATS checker"><br><sub><b>ATS checker</b>: audit a CV against a job posting</sub></td>
  </tr>
  <tr>
    <td width="50%"><img src="docs/screenshots/cover-letter.png" alt="Cover letter editor"><br><sub><b>Cover letter</b>, written from the job offer and edited on its page</sub></td>
    <td width="50%"><img src="docs/screenshots/guided-tour.png" alt="Guided tour"><br><sub><b>Guided tour</b> on the first visit</sub></td>
  </tr>
  <tr>
    <td width="50%"><img src="docs/screenshots/import-dialog.png" alt="Import my CV dialog"><br><sub><b>Import</b> a PDF, DOCX, TXT or pasted text</sub></td>
    <td width="50%"><img src="docs/screenshots/templates.png" alt="Template picker" width="260"><br><sub><b>Templates</b></sub></td>
  </tr>
  <tr>
    <td width="50%"><img src="docs/screenshots/export-menu.png" alt="Export menu" width="400"><br><sub><b>Export</b> to PDF, DOCX or TXT</sub></td>
    <td width="50%"><img src="docs/screenshots/update-badge.png" alt="Update available panel" width="380"><br><sub><b>Update available</b>: release notes and the update command</sub></td>
  </tr>
</table>

All screenshots use the built-in fictional sample data. They are generated by [`demo-video/scripts/screenshots.cjs`](demo-video/README.md), so they can be refreshed after a UI change.

---

## AI providers (bring your own key)

Kompyle has **no AI account and no hidden quota**: you bring a key for the provider you prefer and enter it in the **API Keys** dialog of the app.

| Provider | Free tier | Get an API key |
| --- | --- | --- |
| Google Gemini | Yes (Flash / Flash-Lite models) | https://aistudio.google.com/apikey |
| Groq | Yes (rate-limited) | https://console.groq.com/keys |
| OpenRouter | Yes (`:free` models, daily limit) | https://openrouter.ai/keys |
| NVIDIA NIM | Yes (prototyping use) | https://build.nvidia.com/settings/api-keys |
| Anthropic Claude | No | https://platform.claude.com/settings/keys |
| OpenAI | No | https://platform.openai.com/api-keys |

Free tiers have rate and daily limits. When one is reached, Kompyle shows a clear message: wait for the reset or switch to another provider. Free models are tried in order within the same provider.

---

## Privacy

- **Your CV text is only sent to the AI provider you choose**, when you click an AI action (adapt, refine, import, cover letter, ATS check). Kompyle never sends it to another provider on its own (unless you turn on *Automatic fallback to my other free keys* in **API keys**), and there is no analytics or tracking.
- **File extraction is local**: PDF, DOCX and TXT files are read in your browser and are never uploaded as files.
- **API keys stay in your browser** (`localStorage`). They travel only in the request to Kompyle's own API routes, which forward them to the provider's official endpoint, and are never stored server-side.
- **Profiles are stored in your own PostgreSQL**: the one running next to the app in Docker, or yours.
- **Update check**: the server downloads the public `release.json` from GitHub at most every 6 hours to know whether a newer version exists. Nothing about you or your CV is sent; disable it with `KOMPYLE_UPDATE_CHECK=false`.

To report a vulnerability, see [`SECURITY.md`](SECURITY.md).

---

## Local development

**Requirements:** [Node.js 22](https://nodejs.org/) (see `.nvmrc`) and npm. Docker is optional.

```bash
git clone https://github.com/omarouertani/Kompyle.git
cd Kompyle
npm install
npm run dev                 # http://localhost:3000
```

**Database.** The backend is chosen by `DATABASE_URL` (see [`src/lib/db.ts`](src/lib/db.ts)):

- **Not set** → embedded PostgreSQL ([PGlite](https://pglite.dev/), WebAssembly) in the server process, stored in `.kompyle-data/` (or `KOMPYLE_DATA_DIR`). Nothing to install. This is what the desktop app uses.
- **Set** → a regular PostgreSQL server, for example `docker compose up -d db` with `DATABASE_URL` from [`.env.example`](.env.example) in `.env.local`. `npm run db:seed` loads the fictional "Jane Doe" profile into it.

Both run the same schema ([`scripts/init.sql`](scripts/init.sql)) and the same SQL.

### Desktop app

The Electron shell lives in [`desktop/`](desktop/) (its own `package.json`). It starts the Next.js standalone server with Electron's Node runtime and opens a window on it.

The [desktop artwork](desktop/build/) includes a vector icon, a 1024 px PNG for Electron, macOS and Linux, and a multi-size ICO for Windows. A monochrome wordmark is included for single-colour use. The launch screen and the Windows installer animate the K mark and the wordmark straight from `desktop/build/logo.svg` ([`desktop/scripts/brand.cjs`](desktop/scripts/brand.cjs)): replace the logo and run `npm --prefix desktop run ui`.

**Windows installer.** `Kompyle-Setup-<version>.exe` is a custom installer ([`desktop/installer/`](desktop/installer/), C# on .NET Framework 4.8 with a WebView2 interface from [`desktop/ui/setup.template.html`](desktop/ui/setup.template.html)). It runs the electron-builder NSIS installer silently, so the uninstaller, the Start menu shortcut and the Apps entry stay standard. Without the WebView2 runtime it falls back to the classic NSIS installer. The default install is one click (per-user, no administrator rights); **Installation options** holds the folder, the desktop shortcut and the app language. Updates and repairs keep the existing folder, scope, shortcut and app language unless you change them. If WebView2 cannot start, or the custom window fails before it appears, Setup falls back to the classic NSIS installer before anything is installed. Preview every screen without the host by opening `desktop/installer/ui/setup.html` in a browser (query parameters are listed at the end of [`desktop/ui/setup.template.html`](desktop/ui/setup.template.html)). Building it needs the [.NET SDK](https://dotnet.microsoft.com/download) 8 or later.

The installer opens in English and can switch to French. It also sets the app language and, on its last step (**Get started**), where the app opens: import a CV, add an AI key or take the guided tour. The installer and desktop-shell texts live in [`desktop/locales/`](desktop/locales/) (`en.json`, `fr.json`, same keys, checked by `npm --prefix desktop run ui`); the languages and start actions in [`desktop/launch-options.json`](desktop/launch-options.json). The app receives them as `--start=<id>` and `?start=<id>` ([`src/lib/launch-intent.ts`](src/lib/launch-intent.ts)).

```bash
npm run build && (cd desktop && npm install)
npm run desktop:dev         # run the desktop app on the current build
npm run desktop:dist        # build + installer for the current OS in desktop/dist/
```

Pushing a `v*` tag starts the [`Desktop app`](.github/workflows/desktop.yml) workflow. It builds the Windows, macOS and Linux installers, attaches them to a draft release and verifies every file before publishing the immutable release. Manual runs keep the installers as workflow artifacts.

**In-app updates.** [`desktop/updater.cjs`](desktop/updater.cjs) wraps [electron-updater](https://www.electron.build/auto-update) in the main process. It keeps one update state shared by the banner, Settings › Updates and the title-bar indicator. The page reaches it through a narrow preload API (`kompyleDesktop.updates`: state, check, download, install, open the release page) and never passes a path, URL or command. The source is the latest published GitHub release (`publish` in [`electron-builder.config.cjs`](desktop/electron-builder.config.cjs)); the release notes shown in the app are read from `release.json` at the version's tag. Each release carries, besides the four installers:

| Platform | Update files |
| --- | --- |
| Windows x64 | `latest.yml`, `Kompyle-<version>-classic-x64.exe` (the NSIS installer the updater runs silently) and its `.blockmap` |
| macOS arm64 + x64 | `latest-mac.yml` listing both zips, `Kompyle-<version>-mac-arm64.zip`, `Kompyle-<version>-mac-x64.zip` and their `.blockmap` files |
| Linux x64 | `latest-linux.yml` and the AppImage |

Before uploading, [`scripts/check-update-assets.mjs`](scripts/check-update-assets.mjs) checks the version and the file names, and that each manifest lists one file per architecture. It also checks that every referenced file exists with the declared size and SHA-512, and that each blockmap is there. The release is published only after every installer and update file is attached.

**Signing.** Verification is never turned off. The SHA-512 of every download is always checked. On Windows the Authenticode signature is checked too once the installer is signed (set `win.signtoolOptions.publisherName`, plus `CSC_LINK` / `CSC_KEY_PASSWORD`). macOS in-app installation needs a Developer ID certificate and notarization: add the repository secrets `MAC_CSC_LINK`, `MAC_CSC_KEY_PASSWORD`, `APPLE_ID`, `APPLE_APP_SPECIFIC_PASSWORD` and `APPLE_TEAM_ID`. The workflow then signs and notarizes the app and builds it with `kompyleUpdates.macInApp`. Without these secrets the mac build is unsigned and opens the release page instead.

**Testing an update.** Build two isolated versions with `KOMPYLE_DESKTOP_TEST_ID=1 KOMPYLE_DESKTOP_TEST_VERSION=<x.y.z>`. They use another name, app id, install folder, app-data folder and shortcut, so they never touch an installed Kompyle. Serve the newer build's `latest.yml`, installer, blockmap and a `release.json` from a local folder. Then start the older build with `KOMPYLE_DESKTOP_UPDATE_FEED=http://127.0.0.1:<port>/`.

### Scripts

| Script | Description |
| --- | --- |
| `npm run dev` | Development server with hot reload |
| `npm run build` | Production build (standalone output) |
| `npm run start` | Serve the production build |
| `npm run lint` | ESLint |
| `npm run db:up` / `db:down` | Start / stop the PostgreSQL container (`docker compose up -d db`) |
| `npm run db:seed` | Insert the fictional sample profile ([`scripts/seed_profiles.sql`](scripts/seed_profiles.sql)) into PostgreSQL |
| `npm run desktop:dev` | Run the desktop app (Electron) on the current production build |
| `npm run desktop:dist` | Build the app and the desktop installer for the current OS (`desktop/dist/`) |
| `npm run release:notes -- <version>` | Generate bilingual GitHub release notes from `release.json` |
| `npm run ats:check` | Verify PDF and Word text extraction for all three templates in French and English |
| `npm run ats:hybrid-check` | Verify ATS matching, posting priorities, language levels, degree fields, scoring, engine failures, and the CV adaptation safeguards (simulated AI, no network) |
| `npm run experience:check` | Verify the month-based experience calculation (overlaps, gaps, Present, imprecise dates, stated vs dated claims) and its guards on CV and letter text |
| `npm run facts:check` | Verify the anti-hallucination guards: invented figures and unsupported skills never reach the adapted CV or the cover letter |
| `npm run letter:check` | Verify the cover letter PDF, DOCX and TXT exports for the three layouts |
| `npm run import:check` | Verify CV import without AI: two-column PDF reading, link URLs, contact recovery, section mapping, missing-line detection |
| `npm run sparse-cv:check` | Verify CVs with no professional experience (first internship, projects or volunteering only, self-taught, no skills) end to end with a simulated AI: import, review, apply, save/reopen, translation, ATS, adaptation, letters, PDF export — and that no job, date or duration is invented |
| `npm run ai:fallback-check` | Verify the AI fallback logic with a simulated network (no keys needed) |
| `npm run models:check` | Verify that every free AI model in `src/lib/ai-models.ts` still exists and is still free (OpenRouter, NVIDIA; Gemini and Groq when `GEMINI_API_KEY` / `GROQ_API_KEY` are set) |
| `npm run release:check` | Validate [`release.json`](release.json) (versions, FR/EN texts, tour targets) before publishing |
| `npm run desktop-update:check` | Verify the desktop in-app updates with a simulated updater: repeated checks, offline and failed checks, interrupted, corrupted or disk-full downloads, failed save before restart, cancelled installation, read-only AppImage, six-hour and wake-up checks, the release-asset validator and one banner per version |
| `npm run desktop-update:assets -- <folder> <version>` | Validate the update files of a desktop release (manifests, names, architectures, sizes, SHA-512, blockmaps) |
| `npm run logo:generate` | Regenerate the app's animated logo ([`src/components/brand/logo-data.ts`](src/components/brand/logo-data.ts)) after replacing [`public/logo.svg`](public/logo.svg) |

Type-check with `npx tsc --noEmit`.

The README screenshots and the demo video have their own scripts in [`demo-video/`](demo-video/README.md).

---

## Configuration

Everything has a working default: **no variable is required**. To change a value, copy the template and edit it:

```bash
cp .env.example .env
```

Docker Compose reads `.env` automatically; for `npm run dev`, use `.env.local` instead. See [`.env.example`](.env.example) for the full list.

| Variable | Default | Purpose |
| --- | --- | --- |
| `DATABASE_URL` | set by Docker Compose | PostgreSQL connection string. When it is not set, the embedded database (PGlite) is used |
| `KOMPYLE_DATA_DIR` | `.kompyle-data` | Folder of the embedded database, used only when `DATABASE_URL` is not set (the desktop app sets it to its app-data folder) |
| `POSTGRES_PASSWORD` | `kompyle_dev` | Database password used by Docker Compose |
| `APP_PORT` / `DB_PORT` | `3000` / `5432` | Ports published on your machine |
| `NEXT_PUBLIC_SITE_URL` | `http://localhost:3000` | Public URL, for link-preview images |
| `OPENROUTER_API_KEY` | none | Optional server-side fallback key for OpenRouter |
| `KOMPYLE_UPDATE_CHECK` | `true` | Set to `false` to disable the “new version available” check (desktop app included: no automatic or manual check) |
| `KOMPYLE_UPDATE_URL` | `release.json` on GitHub `main` | Manifest used for the update check (fork or internal mirror). The desktop app does not use it: it only offers published GitHub releases |
| `KOMPYLE_DESKTOP_UPDATE_FEED` | none | Desktop app only: folder URL of another update source (HTTPS, or `http://127.0.0.1` for tests) holding `latest*.yml`, the update files and `release.json` |

There is no variable for the other AI providers: their keys are entered in the app.

---

## Architecture

```
src/
├─ app/
│  ├─ [locale]/            Pages (English / French) — the workspace: title bar, document
│  │                       views, Assistant dock, Import and Settings views
│  └─ api/                 Route handlers: adapt-cv, refine-cv, import-cv, translate-cv,
│                          ats-check, generate-cover-letter, refine-cover-letter,
│                          cv-profiles, render-pdf, render-docx, update-check
├─ components/
│  ├─ cv/                  Canvas editor, templates (PDF), import, ATS, cover letter editor
│  ├─ ai-elements/         Chat building blocks of the Assistant (conversation, message, suggestion)
│  ├─ ai/                  Model picker
│  ├─ icons/               App icons: lucide-animated components + generated index (one import point)
│  ├─ OnboardingTour.tsx   Guided tour and "What's new" tour (Driver.js)
│  ├─ UpdateNotice.tsx     "Update available" badge
│  ├─ Header.tsx           Title bar of the desktop app (CV switcher, save, CV · Letter · ATS,
│  │                       Assistant, Settings)
│  ├─ settings/            Settings view (general, AI keys, profiles, data, shortcuts, about)
│  ├─ brand/               Animated logo (paths generated from public/logo.svg)
│  └─ ui/                  shadcn/ui primitives and the operation status (operation-status.tsx)
├─ lib/                    Layout engine, AI providers and orchestration, CV import,
│                          CV language (cv-i18n), experience evidence (months), AI scopes, releases,
│                          skill levels, DOCX export, database access, desktop bridge
│                          (desktop.ts), keyboard shortcuts, launch intents, document
│                          revisions (guard against overwriting edits made during an AI call)
│  └─ ats/                 Hybrid ATS engine: deterministic engine, posting parser,
│                          matching, scoring, AI reconciliation, adaptation context and safeguards
├─ schemas/                Zod schemas for CV, cover letter and ATS results
└─ hooks/                  Profile manager, AI submission, outside-click dismiss
messages/                  en.json / fr.json (UI, CV labels, guided tour)
scripts/                   init.sql (schema), seed_profiles.sql, seed.ts, check-release.mjs,
                           animated-icons.mjs (add / sync animated icons), check-*.ts (export,
                           import, letter, AI fallback, model and hybrid ATS checks)
demo-video/                Reproducible README screenshots and demo video (Playwright + ffmpeg)
desktop/                   Desktop app: Electron shell (main.cjs), in-app updates (updater.cjs)
                           and electron-builder config
release.json               Versions, release notes and features shown in the tours
```

The CV data and its layout are stored separately (JSON in PostgreSQL), so the same content can be laid out on any template. The PDF is rendered server-side with `@react-pdf/renderer` from the same layout the canvas shows.

| Layer | Technology |
| --- | --- |
| Framework | [Next.js 16](https://nextjs.org/) (App Router) and [React 19](https://react.dev/) |
| Language | TypeScript |
| UI | [Tailwind CSS v4](https://tailwindcss.com/), [shadcn/ui](https://ui.shadcn.com/), Radix UI and Base UI |
| Editor | [Tiptap](https://tiptap.dev/), [dnd-kit](https://dndkit.com/) |
| Guided tour | [Driver.js](https://driverjs.com/) |
| Icons | [Lucide](https://lucide.dev/) and [lucide-animated](https://lucide-animated.com/) ([Motion](https://motion.dev/)) |
| Export | [`@react-pdf/renderer`](https://react-pdf.org/) (PDF), [`docx`](https://docx.js.org/) (Word) |
| Import | [`unpdf`](https://github.com/unjs/unpdf) (PDF text), DOCX and TXT extraction in the browser |
| i18n | [`next-intl`](https://next-intl.dev/) |
| Database | [PostgreSQL](https://www.postgresql.org/) via `pg`, or embedded [PGlite](https://pglite.dev/) when `DATABASE_URL` is not set |
| Desktop app | [Electron](https://www.electronjs.org/), [electron-builder](https://www.electron.build/) and [electron-updater](https://www.electron.build/auto-update) |
| Validation | [Zod](https://zod.dev/) |

---

## Troubleshooting

- **The app starts but profiles cannot be saved** (a "Save failed" notice): PostgreSQL is not reachable. With Docker, check `docker compose ps` and `docker compose logs db`; in local development, start it with `docker compose up -d db`.
- **The desktop app does not start**: its server log is in the app-data folder, `logs/server.log` (`%APPDATA%\Kompyle\logs\server.log` on Windows).
- **Port already in use**: `APP_PORT=3100 DB_PORT=5433 docker compose up --build`.
- **Start over with an empty database**: `docker compose down -v`, then `docker compose up --build`.
- **The schema changed after an update** (existing volume): the schema script only runs on an empty database; re-run it with `docker compose exec -T db psql -U kompyle -d kompyle < scripts/init.sql` (it is idempotent).

---

## Contributing

Contributions are welcome: bug reports, ideas and pull requests. Please read [`CONTRIBUTING.md`](CONTRIBUTING.md) first; every change also updates [`release.json`](release.json) (see [Releasing a Version](CONTRIBUTING.md#releasing-a-version)). AI coding agents follow the rules in [`AGENTS.md`](AGENTS.md).

## License

Released under the [MIT License](LICENSE). Copyright (c) 2026 Omar Ouertani.
