# Kompyle user guide

How to build, tailor and export a CV with Kompyle. To install the app, see [Installation and updates](install.md).

- [The workspace](#the-workspace)
- [Start with your CV](#start-with-your-cv)
- [Edit the page](#edit-the-page)
- [The Assistant](#the-assistant)
- [Check your CV against a job offer (ATS)](#check-your-cv-against-a-job-offer-ats)
- [Track your applications](#track-your-applications)
- [Cover letters](#cover-letters)
- [Export](#export)
- [Profiles and versions](#profiles-and-versions)
- [Languages](#languages)
- [AI providers](#ai-providers)
- [Privacy](#privacy)
- [Settings and shortcuts](#settings-and-shortcuts)
- [Guided tour and What's new](#guided-tour-and-whats-new)

## The workspace

The title bar holds the active CV, its save state and the **CV · Cover letter · ATS check · Applications** tabs. It also gives access to the **Assistant**, the language, help and **Settings**. The document command row and format bar sit above the page.

The first time you open Kompyle, a four-step tour shows the essentials. You can skip it, and replay it anytime with **?**.

<p align="center">
  <img src="screenshots/tour-edit-step.png" alt="The guided tour's Edit right on the page step highlighting part of the sample CV" width="760">
</p>

## Start with your CV

Kompyle opens on a **fictional sample CV (Jane Doe)**, so you can try everything before entering any personal data. To use your own CV, click **Import mine** on the sample chip above the page, use <kbd>Ctrl</kbd>+<kbd>O</kbd>, or drop a file anywhere on the window.

- Supported files: **PDF** (with selectable text), **Word (DOCX)** and **TXT**. You can also paste the text.
- The text is extracted on your device. It is then sent to the AI provider you selected, which structures it into sections. Importing needs an AI key; if you have none, Kompyle takes you to Settings and back without losing the file.
- You see a **review screen** before anything replaces the current CV. You can cancel at any time, and undo a replacement with <kbd>Ctrl</kbd>+<kbd>Z</kbd>.
- Two-column PDFs are read column by column, link URLs (LinkedIn, GitHub, portfolio) are kept, and lines the AI missed are placed on a second pass.
- A CV with **no professional experience** (first internship, projects, volunteering) imports fine. Empty sections stay empty: nothing is invented.
- Scanned PDFs contain images, not text: export them to Word first, or paste the text.

<p align="center">
  <img src="screenshots/import-view.png" alt="The Import my CV view: a drop zone for PDF, DOCX or TXT files, a Paste text option, and a preview area that shows the extracted CV for review" width="760">
</p>

## Edit the page

The page you edit is the PDF you export.

- **Click any text** to type. The format bar sets bold, semibold, italic, lists, links, alignment, fonts, sizes and spacing. The label at its left says what the formatting will change: the selected **text**, the selected **blocks** or the **whole CV** (theme). Commands with nothing to change are greyed out. Sizes accept `10.5` or `10,5`.
- **Drag, resize and align** blocks; guides help them snap. Select several with a lasso or <kbd>Shift</kbd>-click. Zoom and pan freely.
- **Right-click** an item to add a new one, duplicate it, move it up or down, delete it or hide its section. The page re-arranges itself: no overlaps, no gaps.
- **Delete** removes every selected element in one step (one Undo brings them back). Locked elements and section titles are kept; to remove whole sections, use **Hide section**.
- **Page breaks** (toolbar, with a block selected): **Start on a new page**, **Move to page N** or **Keep with the next block**. The choice is saved with the CV and used in the PDF.
- A **long experience** that does not fit continues on the next page between two bullets; its heading stays with at least its first bullet. Editing the continued part edits the same experience.
- **Sections** shows, hides and renames sections, or adds a free one. **Layers** reorders them.
- **Insert** adds text boxes, lines, shapes, images, icons or a profile photo.
- **Theme** sets palettes, colors, fonts, sizes, spacing, the skill style (text, tags or 1–5 bars) and an optional separator between experiences.
- **Theme › Styles** gives each kind of text (section headings, job titles, dates, body text) one style for the whole CV: weight, italic, capitals, size and colour. Formatting applied to a selection still wins. **Reset style** returns to the template's look; **Remove inline formatting** clears formatting applied by hand to that kind of text. The PDF follows every setting; Word keeps colour, weight, italic and capitals.
- Three templates: **Sillage** for general applications, **Aurore** for early careers, **Atlas** for experienced candidates.
- **Undo / redo** with <kbd>Ctrl</kbd>+<kbd>Z</kbd> / <kbd>Ctrl</kbd>+<kbd>Y</kbd>. Each document (profile, version and CV language) has its own history: switching never undoes another document's edits. Changing the template or deleting a page keeps every block's settings and is one Undo step.

<p align="center">
  <img src="screenshots/cv-styles-v080.png" alt="The v0.8.0 Theme panel with reusable CV text styles visible next to the sample document" width="760">
</p>

## The Assistant

Open it from **Assistant** in the title bar (<kbd>Ctrl</kbd>+<kbd>\\</kbd>). It works on the open document, and its button says what will happen: **Adapt this CV** or **Update summary** on the CV, **Draft letter** or **Revise paragraph** on the letter, **Analyze this CV** in the ATS view.

- **Adapt to a job offer**: paste the posting and choose what to change (the summary, the skills, one experience, or the whole CV). No posting is needed to edit a single section.
- **Review before applying**: each answer shows a **Before / After** comparison. Nothing changes until you click **Apply**.
- **See what was sent**: the composer shows the document, version and scope, and every request keeps a copy of exactly what was sent and which model answered. API keys are never shown.
- **Guardrails**: your contact details, dates, locations and skill levels are locked. Years of experience are calculated from your dates, month by month, and the AI cannot change them. Figures or skills your CV does not support are removed and reported.
- **Free models**: every call has a timeout and falls back to another model of the same provider. You can opt in to retrying with your other free providers.

If you edit the document while the AI works, the result waits until you choose **Apply anyway** or **Keep my edits**.

## Check your CV against a job offer (ATS)

Open the **ATS** view, paste the job posting and click **Run audit**.

- Each requirement shows its status (*matched*, *partial*, *contextual*, *missing*, *unverified*), its importance, the line of the posting and the exact excerpt of your CV that supports it.
- Experience requirements (for example *3+ years with Node.js*) are compared in months against your dated roles.
- Scores are shown separately (requirement coverage, keyword coverage, readability, overall) with how they are calculated. Missing critical requirements cap the score.
- **Works without an AI key**: the rule-based analysis runs on its own. With a key, an AI review adds context and advice; an AI claim counts only if its quote is found in your CV.
- From the report, mark gaps you can confirm with *I have it* and click **Adapt this CV**.

<p align="center">
  <img src="screenshots/ats-checker.png" alt="The local ATS audit for Jane Doe, with the fictional job posting on the left and the results and requirement matches on the right" width="760">
</p>

## Track your applications

Paste an offer in **ATS** and click **Save application**, or use **New application** in the **Applications** tab. Enter the role, company and optional original link. Kompyle keeps a copy of the posting and can reopen the linked CV and letter or run an ATS audit with the saved text.

- Use the search and filters to find applications to prepare, follow up on, interview for or close. Open a card and select **Edit tracking** under **Application tracking** to change the stage, add a contact or notes, or schedule a follow-up or interview.
- Open a CV or letter from the application to make its new exports available in the send form for the current session. After sending, use **Mark as sent** or **Add a submission**, confirm the date and select the exact files from recent exports or your device. Each submission keeps its own downloadable copies, even when the working document changes.
- A linked ATS audit keeps its score and requirement results. Changes to the linked CV are flagged in the application so you can run it again.

Tracking, follow-ups and file archives work without an AI key. Applications and file copies are stored in the same database as your CVs, on your computer in the desktop app or in your own PostgreSQL instance when self-hosted.

<p align="center">
  <img src="screenshots/applications-v090.png" alt="The v0.9.0 Applications workspace with search, status filters and a fictional candidature showing its follow-up, interview, ATS audit and sent file" width="900">
</p>

<p align="center">
  <img src="screenshots/application-tracking-v090.png" alt="The v0.9.0 Edit tracking form with stage, recruiter, follow-up date, interview time and notes" width="760">
</p>

## Cover letters

In the **Letter** view, the Assistant drafts a letter from the job offer and the selected CV. You then edit it on its page: recipient, date, subject, paragraphs and sign-off. Revising one paragraph changes only that paragraph.

Three layouts (**Correspondance**, **Tribune**, **Folio**) use your CV's colors and font, and you can add a signature image.

<p align="center">
  <img src="screenshots/cover-letter.png" alt="The Cover letter view: the starting letter of the sample CV on its page, with the Correspondance, Tribune and Folio layouts and the Add a paragraph and Add a signature buttons" width="760">
</p>

## Export

Click **Export** above the page (<kbd>Ctrl</kbd>+<kbd>Shift</kbd>+<kbd>E</kbd>).

- **PDF**: a vector PDF identical to the page. Multi-page documents show their page count before saving.
- **Word (DOCX)**: single column, editable, formatting kept.
- **Text (TXT)**: plain text for application forms and ATS portals.
- **Word / TXT preview**: shows exactly what the Word and text files will contain, lists the visible elements these formats leave out (shapes, images, the photo), and downloads either file.

Hidden content (hidden blocks, layers or sections) is left out of every format.

Letters export to PDF, DOCX (signature included) and TXT. In the desktop app, **Show in folder** opens the saved file.

<p align="center">
  <img src="screenshots/export-menu.png" alt="The Export menu with PDF, DOCX, TXT and the Word and text preview" width="282">
</p>

<p align="center">
  <img src="screenshots/export-preview-v080.png" alt="The v0.8.0 Word and text export preview showing the CV text before download" width="760">
</p>

## Profiles and versions

Keep several CVs, each in French and English, each with its own cover letter. Adapting a CV to a job offer creates a **version** for that offer; switch between versions, or compare one with the original. Everything is saved automatically, and <kbd>Ctrl</kbd>+<kbd>S</kbd> saves at once, including the last letter you typed.

**Revisions** (button above the page) saves the current CV under a name so you can **restore** it later. Each profile, version and language keeps its own revisions (up to 50; automatic ones are removed first). Revisions are not versions: they never appear in the version list. Restoring first saves the current state as an automatic revision, and **Undo** also brings it back.

<p align="center">
  <img src="screenshots/named-revisions-v080.png" alt="The v0.8.0 Revisions menu showing a saved revision named CV before tailoring" width="760">
</p>

## Languages

The interface and the CV follow the language you pick (English or French). Section titles printed in the CV come from the CV's own language, and titles you renamed are kept. When you import a CV, its language is detected and the other version is generated by the AI.

## AI providers

Kompyle uses the API key you enter in **Settings › AI**. A provider’s models become selectable as soon as you enter its key. Enter your keys again after reloading the page or reopening Kompyle.

| Provider | Free tier | Get a key |
| --- | --- | --- |
| Google Gemini | Yes (Flash models) | https://aistudio.google.com/apikey |
| Groq | Yes (rate-limited) | https://console.groq.com/keys |
| OpenRouter | Yes (`:free` models, daily limit) | https://openrouter.ai/keys |
| NVIDIA NIM | Yes (prototyping use) | https://build.nvidia.com/settings/api-keys |
| Anthropic Claude | No | https://platform.claude.com/settings/keys |
| OpenAI | No | https://platform.openai.com/api-keys |

Free tiers have rate and daily limits. When one is reached, Kompyle says so: wait for the reset or switch provider.

## Privacy

- **Your CV text is sent only to the AI provider you choose**, when you click an AI action (import, adapt, refine, cover letter, ATS review). It is never sent to another provider unless you turn on *Automatic fallback to my other free keys*. There is no analytics or tracking.
- **Files are read locally**: PDF, DOCX and TXT files are never uploaded as files.
- **API keys are held in memory during use.** Kompyle removes keys saved by older versions from local browser storage when you open the app. Keys travel with AI requests to your Kompyle server, which forwards them to the provider's official endpoint without saving them.
- **Profiles are stored locally**: in the app-data folder of the desktop app, or in your own PostgreSQL database when self-hosted.
- **Update checks**: Kompyle reads the public release list from GitHub (every 6 hours at most). Nothing about you or your CV is sent. Turn it off with `KOMPYLE_UPDATE_CHECK=false` ([configuration](install.md#configuration)).

## Settings and shortcuts

**Settings** (gear icon or <kbd>Ctrl</kbd>+<kbd>,</kbd>) holds the language and theme (light, dark, system), AI keys, CV profiles, data and log folders (desktop app), keyboard shortcuts, the version and updates. **Back** or <kbd>Esc</kbd> returns to the document.

| Shortcut | Action |
| --- | --- |
| <kbd>Ctrl</kbd>+<kbd>S</kbd> | Save |
| <kbd>Ctrl</kbd>+<kbd>O</kbd> | Import a CV |
| <kbd>Ctrl</kbd>+<kbd>Shift</kbd>+<kbd>E</kbd> | Export |
| <kbd>Ctrl</kbd>+<kbd>\\</kbd> | Show or hide the Assistant |
| <kbd>F1</kbd> | Guided tour |

On macOS, use <kbd>⌘</kbd> instead of <kbd>Ctrl</kbd>.

## Guided tour and What's new

- **Guided tour**: four steps (start with a CV, edit the page, check against a job offer, export). It opens on first launch, and you can skip it. Replay it with **?**, <kbd>F1</kbd> or **Settings › About**.
- **What's new**: after an update that adds features, a small card lists up to three highlights with a link to the full release notes. It appears once, even if you skipped several versions. Bug-fix updates stay silent.
