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
- [Back up and restore](#back-up-and-restore)
- [Privacy](#privacy)
- [Settings and shortcuts](#settings-and-shortcuts)
- [Guided tour and What's new](#guided-tour-and-whats-new)

## The workspace

Use the left sidebar to switch between Home, CV, Cover letter, ATS check, the CV library and Applications. On desktop, jump directly to Calendar or Statistics, or reopen one of the last three documents visited in the active profile. Settings, profiles, import, ATS, CV sections, the application list and the calendar agenda open in a panel beside the navigation. Hover over an icon to see its name.

The active CV profile sits at the top of the sidebar, with its initials. Select it to switch CV, choose the CV language, import a CV or open the library; the menu opens to the right. The icon beside it opens the CV library. On smaller screens, the profile menu stays in the title bar. The save state sits at the right of the title bar, before the Assistant: a terracotta check when your work is saved, **Save** when changes are pending, and **Retry** if saving failed.

Use the button beside Settings to collapse the sidebar to icons. In compact mode, the button sits below Settings. Drag the right edge or focus the divider and press the arrow keys to resize it. Double-click a divider to restore its default size or press Escape during a drag to cancel. Select a group heading to fold or unfold its links. Width, collapsed groups and icon mode are remembered on this device. Select **Applications** to return to your last explicit choice of List or Board on this device. Visiting Calendar or Statistics leaves that preference intact. The arrows beside the search field in the title bar move between visited views, including the board, list, calendar and statistics. On smaller screens, navigation moves into the title bar and panels appear within the page.

**Focus mode** hides the navigation, inspector, layers and Assistant while editing a CV or letter. Use the expand button in the title bar or <kbd>Shift</kbd>+<kbd>F11</kbd> to toggle it. Use the same shortcut again to restore the panels.

**Document tabs** appear after opening two saved documents. Up to six recently visited CVs and letters appear above the editor. Use the arrow at the right of the strip to see the profile of each open document or reopen the last closed tab. A dot on the active tab marks unsaved changes. Use the left and right arrow keys to move focus between tab names, Home or End to reach either edge, and Enter to open the focused document. Switching tabs saves pending work first. If saving fails, the current tab stays open. Select **Retry** to save again. Closing a tab hides it for this session without deleting the file. Reopen a document from the library or your recent documents. The editor keeps a separate undo history per document. The assistant’s document thread resets when you switch CVs.

**Home** opens at launch. When there is enough room, the agenda sits beside the document list and application counts. Use **Resume** to reopen the latest document. Its thumbnail illustrates the template. Up to three other documents appear below. Select the application counts to open all-time statistics. Until you dismiss it, **Getting started** lists four steps (create a CV, match it against a job posting, export it, track an application) that tick themselves as you do them. After two steps, only the remaining actions are shown. **To do** shows the first five follow-ups and interviews in date order, including overdue follow-ups. Select an event to see its application. Closed applications are excluded from the agenda.

![Home with fictional applications, upcoming interviews and recent CVs](screenshots/home.png)

**Recent documents** shows up to three additional CVs and letters, with documents opened on this device first, then recently updated documents. Opening one restores its language and version. Archived profiles stay in the library. Kompyle stores up to 30 recent document IDs, types and opening times locally.

Open the [command palette](screenshots/commands.png) with the **Search or run a command** field in the middle of the title bar (the magnifying glass on narrow windows) or **Ctrl+K** (**⌘+K** on macOS) to search for commands, documents and applications. Type part of a name, role, company or application stage. Select **Documents**, **Commands** or **Applications** to narrow the results without losing your query. Select **All** to remove the filter. With an empty search, **Documents** lists the full library of active profiles. Use the arrow keys or Page Up and Page Down, then Enter. Type a shortcut such as **G B** to find its command. From a CV or letter you can also toggle focus mode here. Escape closes the palette. Close any open dialog or return from Settings, Import or the library before opening the palette.

The first time you open Kompyle, a four-step tour shows the essentials. You can skip it, and replay it from **? → Quick tour**.

<p align="center">
  <img src="screenshots/tour-edit-step.png" alt="The guided tour's Edit right on the page step highlighting part of the sample CV" width="760">
</p>

## Start with your CV

On Home, select **Explore the sample CV** to try the editor with fictional data (Jane Doe), **New CV** for a blank document or **Import** to start with a file. To use your own CV, click **Import mine** on the sample chip above the page, use <kbd>Ctrl</kbd>+<kbd>O</kbd> (<kbd>⌘</kbd>+<kbd>O</kbd> on macOS), or drop a file anywhere on the window.

- Open a PDF, DOCX, ODT, RTF, HTML, JSON Resume, TXT or Markdown file. You can also paste text. For a photo CV, select or drop JPEG, PNG, WebP, HEIC/HEIF or TIFF images together, or paste a screenshot in Import. Each file can be up to 10 MB. PDFs and image batches are limited to 12 pages. Resize large photos to 32 megapixels or less.
- Kompyle reads selectable PDF text first and runs local French and English OCR on pages with fewer than 40 non-space characters. Use **Run OCR again** if a PDF has an incorrect text layer. Imported text is limited to 30,000 characters.
- Select a thumbnail and use the arrows to reorder pages. Rotate or crop before editing, since a fresh scan replaces that page’s text. Use **Restore page** to return to the first version before rescanning. Check flagged words, email addresses, dates and column order. Kompyle flags pages without text and photos under 900 pixels on the long side. For small photos, compare highlighted emails and years with the original. A plausible email address can still contain a mistaken letter. Confidence is an estimate. You can type corrections directly.
- **Improve recognition with AI** sends the current page’s text, including contact details, to your chosen provider through your Kompyle server and any enabled fallback providers on failure. The image stays on your device. Review the proposed edits before accepting them. You can skip this step.
- Kompyle extracts and organizes the text locally. Choose **Extract information** to check the result before saving it to your profile.
- You see a **review screen** before anything replaces the current CV: open each job to correct its title, employer, dates and bullets, edit the contact details, education, skills, languages, projects, certifications and free sections (title and content), add or remove entries, and check the **CV language** (detected automatically, French or English). Lines of the document that ended up in no field are listed (for example a GPA, honours or coursework line under a degree: the school field keeps only the school name and its location): copy them into the right field, keep them in a *To sort* section, or open the source text where they are highlighted. You can cancel at any time, and undo a replacement of the open document with <kbd>Ctrl</kbd>+<kbd>Z</kbd> (<kbd>⌘</kbd>+<kbd>Z</kbd> on macOS).
- Two-column PDFs are read column by column, link URLs (LinkedIn, GitHub, portfolio) are kept, and unplaced lines appear in the review.
- Import saves the language selected on the review screen. The editor opens immediately. To translate the imported CV, click **Translate CV**, set up an AI key and select **Translate into English with AI** or **Translate into French with AI**. Review and edit the translation before saving. Kompyle adds the other language to your profile or offers a new profile if that language already exists. Cancelling keeps the imported CV.
- A CV with **no professional experience** (first internship, projects, volunteering) imports fine. Empty sections stay empty: nothing is invented.

<p align="center">
  <img src="screenshots/import-view.png" alt="The Import my CV view: a drop zone for documents and images, a Paste text option, and a preview area that shows the extracted CV for review" width="760">
</p>

## Edit the page

On wide screens the Inspector opens beside the page. Select an experience to edit its role, employer and dates, or select a photo to choose and crop a replacement. Open Layers to reorder sections. Close the Inspector to move formatting controls back above the page.

The page you edit is the PDF you export.

- **Click any text** to type. When space is limited and the Inspector is closed, open **More tools** to find formatting controls. The formatting controls set bold, semibold, italic, lists, links, alignment, fonts, sizes and spacing. The scope label says what the formatting will change: the selected **text**, the selected **blocks** or the **whole CV** (theme). Commands with nothing to change are greyed out. Sizes accept `10.5` or `10,5`.
- **Edit with the keyboard.** While typing in a CV field, press <kbd>Esc</kbd> to select its block. Use the arrow keys to move it, hold <kbd>Shift</kbd> for 10 pt steps, then press <kbd>Enter</kbd> to edit text again.
- **Drag, resize and align** blocks; guides help them snap. Select several with a lasso or <kbd>Shift</kbd>-click. Zoom and pan freely.
- **Right-click** an item to add a new one, duplicate it, move it up or down, delete it or hide its section. The page re-arranges itself: no overlaps, no gaps.
- **Delete** removes every selected element in one step (one Undo brings them back). Locked elements and section titles are kept; to remove whole sections, use **Hide section**.
- **Page breaks** (toolbar, with a block selected): **Start on a new page**, **Move to page N** or **Keep with the next block**. The choice is saved with the CV and used in the PDF.
- A **long experience** that does not fit continues on the next page between two bullets; its heading stays with at least its first bullet. Editing the continued part edits the same experience.
- **Sections** shows, hides and renames sections, or adds a free one. **Layers** reorders them.
- **Insert** adds text boxes, lines, shapes, images, icons or a profile photo.
- **Inspector** sets palettes, colors, fonts, sizes, spacing, the skill style (text, tags or 1–5 bars) and an optional separator between experiences.
- [**Inspector › Type › Styles**](screenshots/cv-styles.png) gives each kind of text (section headings, job titles, dates, body text) one style for the whole CV: weight, italic, capitals, size and colour. Formatting applied to a selection still wins. **Reset style** returns to the template's look; **Remove inline formatting** clears formatting applied by hand to that kind of text. The PDF follows every setting; Word keeps colour, weight, italic and capitals.
- Choose **Prisme** to highlight skills, **Cap** to start with experience or **Plume** to feature projects. **Sillage**, **Aurore** and **Atlas** remain available. All six templates use one column. Check the final PDF in the ATS view, especially after moving blocks by hand.
- Under **Inspector › Colors**, choose a palette or pick the accent, text and page colours separately. Click the colour chip beside a hex value for [60 one-click shades](screenshots/color-picker.png). Use the arrow keys to browse, Enter to pick or Escape to cancel. For a custom shade adjust hue, saturation and lightness, compare the original and preview, then choose **Apply**. Paste a three- or six-digit hex value and press Enter. A warning flags low contrast. The formatting swatches apply to the selection or, when nothing is selected, to the whole CV.
- **Inspector › Layout** groups sizes and spacing with controls for visible content. Add a photo to enable its shape and border. Separators appear when you have multiple jobs.
- **Inspector › Layout › Realign all** tries spacing adjustments before reducing body text in half-point steps down to 9 pt. It respects manual page breaks and keeps longer CVs on several pages.
- **Undo / redo** with <kbd>Ctrl</kbd>+<kbd>Z</kbd> (<kbd>⌘</kbd>+<kbd>Z</kbd> on macOS) / <kbd>Ctrl</kbd>+<kbd>Y</kbd> on Windows, <kbd>⌘</kbd>+<kbd>Shift</kbd>+<kbd>Z</kbd> on macOS or <kbd>Ctrl</kbd>+<kbd>Shift</kbd>+<kbd>Z</kbd> on Linux. Each document (profile, version and CV language) has its own history: switching never undoes another document's edits. Changing the template or deleting a page keeps every block's settings and is one Undo step.

<p align="center">
  <img src="screenshots/editor.png" alt="Prisme with the colour inspector next to the sample document" width="760">
</p>

## The Assistant

Open the [**Assistant**](screenshots/assistant.png) from the title bar beside notifications (<kbd>Ctrl</kbd>+<kbd>Shift</kbd>+<kbd>L</kbd> (<kbd>⌘</kbd>+<kbd>Shift</kbd>+<kbd>L</kbd> on macOS)). Select the same button again or **×** to close the panel. Use the expand icon for a larger workspace. Escape returns to the sidebar.

### One conversation

Use the menu at the bottom of the message box to switch actions in the same thread. The eye button reveals context and reply length in Chat. Chat, interview, email and suggestion replies appear as the provider generates them when streaming is available. If a provider cuts a chat or interview reply, Kompyle asks the same model for the rest. A reply that still lacks its end is marked as incomplete: send “continue” to ask for more. Standalone greetings and thanks omit the CV, job and history. Auto prioritizes responsiveness for conversations. Choosing a specific model keeps that selection for future sessions.

- Ask a question or choose **Interview**, **Email**, **Translation** or **Suggestions**. Enter sends a message and Shift+Enter inserts a line break. The square button stops waiting for a response. The provider might finish processing an already sent request.
- Check the highlighted context chips before sending. The CV chip includes professional details by default. The job chip lets you attach the job description shared with the editor. The eye button previews the shared context. Remove personal details from free text before sending.
- **Interview** asks one question per turn. Try a technical, behavioral or HR interview, answer in your own words, then request feedback. The assistant can use up to six previous exchanges. Use the context preview to exclude them from the next request. A debrief requires at least two shared exchanges.
- **Email** drafts an application, follow-up, thank-you note, introduction or reply. Choose a tone, describe the recipient and review the draft. Edit the subject and body in the draft, then copy them separately or together. Kompyle never sends an email.
- **Translation** accepts text in seven target languages. Insert the current letter to translate its text without the signature image. **Translate full CV** opens a separate French–English translation review. Save to the other language or to a new profile if that language already exists.
- **Suggestions** works on the summary, experience bullets, project descriptions or letter paragraphs. The selected passages are shared even if you turn off general CV context. Compare each change and accept or dismiss it independently. A changed passage requires a new suggestion. Replacements are plain text. Check factual accuracy before accepting.
- **Recent chats** keeps up to 12 conversations of 24 exchanges per document version on this device. Chats and drafts are stored locally in IndexedDB across restarts. Anyone using the same browser profile can see them. They are separate from workspace backups. Use the pencil to start a chat or the cross in Recent chats to delete one. Deleting a version removes its chats on this device.

### Document actions in the same thread

Choose a CV, letter or ATS action in the same menu. A new adaptation carries the active conversation over to the new version and preserves the original history. Document requests and their reviews stay in memory during this session and are excluded from saved chats and follow-up prompts. Translations are excluded from follow-up prompts too.

- **Adapt to a job offer**: check the CV version, paste the posting and optionally add instructions. Use the edit action to work on a single section without a posting.
- **Review before applying**: each answer shows a **Before / After** comparison. Nothing changes until you click **Apply**.
- **See what was sent**: the composer shows the document, version and scope, and every request keeps a copy of exactly what was sent and which model answered. API keys are never shown.
- **Guardrails**: your contact details, dates, locations and skill levels are locked. Years of experience are calculated from your dates, month by month, and the AI cannot change them. Figures or skills your CV does not support are removed and reported.
- **Free models**: every call has a timeout and falls back to another model of the same provider. You can opt in to retrying with your other free providers.

If you edit the document while the AI works, the result waits until you choose **Apply anyway** or **Keep my edits**.

## Check your CV against a job offer (ATS)

Open the **ATS** view, paste the job posting and click **Run audit**.

- Expand the matched group to review confirmed criteria. Each requirement shows its status (*matched*, *partial*, *contextual*, *missing*, *unverified*, *to check*), its importance, the line of the posting and the exact excerpt of your CV that supports it.
- Kompyle reads postings for all trades in French, English and German: skills, diplomas, driving licences, safety certificates, languages and years of experience. "React, Vue or Angular" counts as one requirement: one of them is enough.
- **To check** lists the lines Kompyle read but cannot judge from your CV. They do not count in the score. Answer *I have it* or *I don't*, there or on a missing requirement: your answers are used in this report and in the adaptation. They are kept on this device, per name on the CV, for the next postings. **Forget my answers** erases them.
- After *I have it*, choose the job and complete the suggested sentence, then click **Add to CV**. The sentence is added as you wrote it (<kbd>Ctrl</kbd>+<kbd>Z</kbd> undoes it). Run the audit again to update the report.
- After an adaptation or an added proof, **Before and after** shows the local score of both versions for the same posting and the requirements gained or lost. It can differ from the hybrid score.
- A matched skill is **Proven** when a job, project, degree or certification shows it, and **Mentioned** when it only appears in your skills, headline or summary. Mentioned skills earn 75% of the credit.
- When less than 60% of the posting's requirements could be read, or when too few of its lines could be judged, the report gives **no score** and says why. This is common with postings that mostly describe a personality.
- Experience requirements (for example *3+ years with Node.js*) are compared in months against your dated roles. For a trade (*5 years in web development*), a role counts when its title belongs to that trade. A speciality such as *B2B sales* must also appear in the role.
- Close wording in a job (*organising schedules* for *managing rotas*) gives a partial match at most.
- The summary shows the overall score and whether it is local or hybrid. Expand the score details to see the breakdown. Scores are shown separately (requirement coverage, keyword coverage, readability, overall) with how they are calculated. Missing critical requirements cap the score.
- **Works without an AI key**: the rule-based analysis runs on its own. With a key, an AI review adds context and advice; an AI claim counts only if its quote is found in your CV.
- From the report, mark gaps you can confirm with *I have it*, choose the destination and run the adaptation. **New version** (default) creates an adapted copy linked to the CV and keeps the original, like the assistant; **Replace this version** changes the analysed CV in place (<kbd>Ctrl</kbd>+<kbd>Z</kbd> undoes it).
- **Check the PDF** (under *Final PDF*, or **ATS** in the Export menu) reads the exported PDF file itself, as a parser does. It shows the extracted text in file order, and line by line when a page has two columns, and flags what a parser can get wrong: contact details missing from the text or only in a link, columns read out of order, jobs out of order, dates far from their job, unread headings and unreadable characters. The text is extracted on your device; no job posting or AI key is needed.

<p align="center">
  <img src="screenshots/ats-checker.png" alt="The local ATS audit for Jane Doe, with the fictional job posting on the left and the results and requirement matches on the right" width="760">
</p>

## Track your applications

Switch between the board, list, calendar and statistics at the top of **Applications**. Overdue follow-ups show a clock and a text label.

Paste an offer in **ATS** and click **Save application**, or use **New application** in the **Applications** view. Only the [job title and company](screenshots/quick-application.png) are required. Press <kbd>N</kbd> in Applications to open this form when you are outside a text field. Expand **Application tracking** to add a contact, dates or notes, or change the stage. The section opens automatically for a preset follow-up or a stage other than the default. Add the posting in **Edit** before running an ATS check. Lines starting with **Job title:** or **Company:** fill in empty fields when you paste the posting. Review the suggested values before saving. The original link is optional. Kompyle keeps a copy of the posting and can reopen the linked CV and letter or run an ATS audit with the saved text.

In **List**, use the controls above the rows to filter, search or sort by due date, newest first or company. Select the next appointment on a record to edit tracking. The three-dot menu offers editing and deletion with confirmation.

**Kanban** groups your applications by stage. Select **New application** inside an empty column to start at that stage. Cards show company initials and a document icon when a CV is linked. Search by role or company. Quick filters apply only to List. Drag the handle on a card, or use the Move menu with the keyboard or on a touch screen. Scroll horizontally or use the arrows to reach all seven stages. The plus button creates a new application in that stage. Moving a card changes its status and records the transition. It never sends an email or archives files. To [act on several applications](screenshots/bulk-applications.png), tick them in **List** (Shift+click selects a range) or Ctrl+click cards on the board; **X** selects the focused one and **Esc** clears the selection. The bar that appears moves them to a stage or deletes them. Both offer **Undo** for a few seconds; a deletion is only sent once that toast closes.

[Right-click a card](screenshots/application-menu.png) or press <kbd>Shift</kbd>+<kbd>F10</kbd> on a focused item to open its actions. Use <kbd>[</kbd> and <kbd>]</kbd> to move a focused card or row one stage back or forward. Open [Statistics](screenshots/statistics.png) to compare stages and see how many applications you created each month.

![Kanban board with fictional applications](screenshots/kanban.png)

**Calendar** shows follow-ups and interviews for open applications in local time. Select a date with the mouse or arrow keys. Choose **Follow-up** or **Interview** and an existing application to schedule or reschedule its date. Review the tracking form before saving. Each application holds one date of each kind. **Create with a follow-up** starts a new application. Change or remove a date in **Edit tracking**.

![Calendar with a day agenda](screenshots/calendar.png)

**Notifications** in the title bar shows overdue follow-ups and today’s appointments. Opening a reminder or marking it as read clears its unread badge. It leaves the scheduled date intact. Follow-ups repeat each day until rescheduled, cleared or closed. An interview also gets a reminder 15 minutes before it starts. On the web, keep Kompyle open. In the desktop app, enabling system notifications keeps Kompyle running when you close its window. Use the tray or menu bar icon to reopen Kompyle or quit. Quitting or signing out of your computer stops reminders until you launch Kompyle again. Sleeping devices and suspended tabs can delay delivery. Optional **System notifications** require permission and can show the company name on your lock screen. Read state and notification preferences stay on this device.

**Statistics** groups applications by creation date, across the last 30 days, 90 days or all time. The stage bars show the current status. Select one to open the matching applications. The interview and offer totals use recorded stage history and count each application once per measure. An acceptance also counts as an offer. Scheduling an interview alone does not change the stage. Percentages use all applications created in the selected period.

Select an application in any view to open its details. Switch between Overview, Documents, the posting, Interview and history. Close the details to return to your board, calendar, statistics or list. Under Interview, choose **Prepare for interview** to open a new conversation with the linked CV (or the active CV if none is linked) and posting. Review the included context before sending. Open the command palette to jump directly to Kanban, Calendar or Statistics.

- Use the search and filters to find applications to prepare, follow up on, interview for or close. Open a card and select **Edit tracking** under **Application tracking** to change the stage, add a contact or notes, or schedule a follow-up or interview.
- Open a CV or letter from the application to make its new exports available in the send form for the current session. After sending, use **Mark as sent** or **Add a submission**, confirm the date and select the exact files from recent exports or your device. Each submission keeps its own downloadable copies, even when the working document changes.
- A linked ATS audit keeps its score and requirement results. Changes to the linked CV are flagged in the application so you can run it again.

Tracking, follow-ups and file archives work without an AI key. Applications and file copies are stored in the same database as your CVs, on your computer in the desktop app or in your own PostgreSQL instance when self-hosted.

<p align="center">
  <img src="screenshots/applications.png" alt="The Applications workspace with search, status filters and a fictional application with follow-up and interview dates, an ATS audit and a sent file" width="900">
</p>

<p align="center">
  <img src="screenshots/application-tracking.png" alt="The Edit tracking form with stage, recruiter, follow-up date, interview time and notes" width="760">
</p>

## Cover letters

In the **Letter** view, the Assistant drafts a letter from the job offer and the selected CV. You then edit it on its page: recipient, date, subject, paragraphs and sign-off. Revising one paragraph changes only that paragraph.

Three layouts (**Correspondance**, **Tribune**, **Folio**) use your CV's colors and font, and you can add a signature image.

<p align="center">
  <img src="screenshots/cover-letter.png" alt="The Cover letter view: the starting letter of the sample CV on its page, with the Correspondance, Tribune and Folio layouts and the Add a paragraph and Add a signature buttons" width="760">
</p>

## Export

Click **Export** above the page (<kbd>Ctrl</kbd>+<kbd>Shift</kbd>+<kbd>E</kbd> (<kbd>⌘</kbd>+<kbd>Shift</kbd>+<kbd>E</kbd> on macOS)).

- **PDF**: a vector PDF identical to the page. Multi-page documents show their page count before saving.
- **Word (DOCX)**: single column, editable, formatting kept.
- **Text (TXT)**: plain text for application forms and ATS portals.
- **Word / TXT preview**: shows exactly what the Word and text files will contain, lists the visible elements these formats leave out (shapes, images, the photo), and downloads either file.
- **ATS check of the PDF**: the text an ATS extracts from the exported PDF, with the problems it can detect (see [ATS](#check-your-cv-against-a-job-offer-ats)), and a download of the checked file.

Hidden content (hidden blocks, layers or sections) is left out of every format.

Letters export to PDF, DOCX (signature included) and TXT. In the desktop app, **Show in folder** opens the saved file.

<p align="center">
  <img src="screenshots/export-menu.png" alt="The Export menu with PDF, DOCX, TXT, preview and ATS text check" width="282">
</p>

<p align="center">
  <img src="screenshots/export-preview.png" alt="The Word and text export preview showing the CV text before download" width="760">
</p>

## Profiles and versions

Open **CV library** from the sidebar to manage your profiles. Start with a blank CV, import an existing one, or duplicate a profile. Sort by last modified or name and use **Favorites** to keep frequently used profiles close. **Resume** shows the model and name of the CV it will open. Its thumbnail illustrates the template. A saved letter can be opened directly from the corresponding CV row. For an adapted CV, use the **…** menu to rename it or link an application.

Search by profile, version name, role, language or linked company. Combine terms such as **Horizon English** to locate a particular CV. Press Down to focus the first result or Escape in the search field to clear the query. The **Match** label identifies matching versions. All other versions remain visible in the detail view. Profile actions still apply to the entire profile.

In the [CV library](screenshots/cv-library.png), right-click a profile for actions or press <kbd>F2</kbd> to rename the focused profile.

A profile can have a French and an English base CV, with a separate cover letter for each. Open the language you need from the library or the header’s CV menu. Change the interface language independently in **Settings → General**. Adapting a CV to a job offer in the Assistant creates a separate CV you can compare with the original, rename, and link to an existing application from the library.

**Archive profile** moves it out of the active list and keeps its documents available from linked applications. Use **Archived** to find it or restore it. Permanent deletion removes the profile's CVs, letters and revisions. The confirmation lists any applications that will lose their CV link. Those applications and their submitted files remain available.

Changes save automatically. <kbd>Ctrl</kbd>+<kbd>S</kbd> (<kbd>⌘</kbd>+<kbd>S</kbd> on macOS) saves at once, including the last keystrokes in a field.

**Revisions** (button above the page) saves the current CV under a name so you can **restore** it later. Each profile, version and language keeps its own revisions (up to 50; automatic ones are removed first). Revisions are not versions: they never appear in the version list. Restoring first saves the current state as an automatic revision, and **Undo** also brings it back.

<p align="center">
  <img src="screenshots/named-revisions.png" alt="The Revisions menu showing a saved revision named CV before tailoring" width="760">
</p>

## Languages

Choose the interface language and the CV language independently. Section titles follow the CV’s language and preserve your custom titles. Import detects the source language. You can review it before saving.

## Desktop workspace

The title bar shows the active CV or tailored version and its save status. Use **File**, **View** and **Help** in the desktop menu to reach the same commands as the workspace. On Windows or Linux, press <kbd>Alt</kbd> to reveal the menu.

The status bar shows the CV language and paper format. Open the inspector and choose **Layout** to change between A4 and Letter. Pagination margins apply to the bottom of every page and the top of continuation pages (24–60 pt). Check page breaks and manually placed objects in the PDF preview. In Colors, expand the palettes or a color label for swatches. Select a passage such as an experience and click **Assistant** in the inspector. Check the scope before sending.

The inspector starts closed. Opening the Assistant hides the inspector. In narrow windows the active panel floats on the right and the CV fits the available width. In wide windows, drag the divider to resize the Assistant, or focus the divider and use the arrow keys. <kbd>F6</kbd> switches focus between the document and the Assistant. In the library and application lists, use the arrow keys to move between entries and <kbd>Enter</kbd> to open one.

The CV’s **Inspector** holds formatting and layout settings. Use the bar below the page to change the page or zoom level. The CV and cover letter both offer a preview of Word and text content from **Export**.

## AI providers

Open **Settings → AI** and enter one free-tier key. Choose **Auto** in the model menu. It starts with the first personal provider you configure and chooses a model using the task, recent response times and service availability. Chat favors quick first replies. CV editing and ATS checks favor models suited to long documents. You can pick a model manually at any time.

With two or more configured providers, turn on **Allow multiple providers** to let Auto choose between them. Each attempt sends the request and its attachments to one provider. In manual mode the other providers serve as backups only. Keep this option off to stay with one provider. Re-enter personal keys after a reload.

For **Cloudflare Workers AI**, use a Workers Free account. [Create a Workers AI token](https://developers.cloudflare.com/workers-ai/get-started/rest-api/) and paste the account ID and token into the two fields. A private instance can instead supply [shared Cloudflare access](install.md#configuration). Keep billing disabled on all accounts. Kompyle restricts models to free-tier options but cannot check your billing plan or prevent charges on a paid account.

| Provider | Free tier | Get a key |
| --- | --- | --- |
| Google Gemini | Yes (Flash models) | https://aistudio.google.com/apikey |
| Groq | Yes (rate-limited) | https://console.groq.com/keys |
| OpenRouter | Yes (`:free` models, daily limit) | https://openrouter.ai/keys |
| NVIDIA NIM | Yes (prototyping use) | https://build.nvidia.com/settings/api-keys |
| Cloudflare Workers AI | Workers Free, daily quota | https://developers.cloudflare.com/workers-ai/get-started/rest-api/ |

In chat, Kompyle can try another model from the same free provider first if your previous choice recently timed out or reached a limit. Saved selections for retired or unavailable models stay with the same provider. NVIDIA replaces Mistral Large 4 and Nemotron Ultra with Qwen4 35B A3B. OpenRouter replaces ERNIE Flash and Nemotron Ultra with Nemotron 3.5 Super.

Free tiers have rate and daily limits. When one is reached, Kompyle says so: wait for the reset or switch provider.

## Back up and restore

Open **Settings › Backups**, or press **Ctrl+K** (**⌘+K** on macOS) and search for “restore”.

1. Choose **Download backup**. Save the `.kompyle` file somewhere separate from your computer. Backups are manual: Backups shows when you last downloaded one on this device, highlighted after 30 days. Without a password, anyone with the file can read its contents.
2. To protect the file, enable **Protect the file with a password** before downloading. Enter the password twice and keep it separately. Lost passwords cannot be reset. This option requires the desktop app, localhost or HTTPS.
3. On the destination, finish any edits and close other Kompyle tabs. Select **Choose a .kompyle file** and unlock it if needed. Only open backups you trust. Review the date, version and counts. Cancelling leaves the workspace intact.
4. **Replace and restore** replaces the entire workspace for this instance. The app reloads. To undo, use **Recover previous workspace** in Backups. One recovery copy is kept in the same database until the next restore. It is independent of the file password and does not protect against device loss.

![Preview of the workspace before and after restoration](screenshots/backup.png)

The archive includes active and archived profiles, favorites, CVs and tailored versions, layouts, photos, letters, signatures, revisions, applications, saved ATS reviews, history, submissions and attached files. It carries this browser’s theme, panel preferences, recent documents, checked versions, ATS answers and model choice when local storage is available. It excludes API keys, provider fallback consent, unsaved forms, chat sessions, logs and device settings. Re-enter your API keys after reloading.

In self-hosted mode, your own Kompyle server prepares and validates backups. Password protection is applied in the browser after export and removed before uploading for preview. No backup is sent to an AI provider. The limit is 128 MiB before and after compression.

## Privacy

- **Your CV text is sent only to providers you authorize**, when you click an AI action (adapt, refine, cover letter, ATS review, optional scan correction, translation or chat tools). Translation sends text fields such as your summary, skills and job descriptions. It excludes dedicated contact fields, photo, employer names and dates. Check free text for personal information before translating. Import extracts and structures the CV on your device, then saves the reviewed CV to your Kompyle database when you apply it. Auto and retries can use other configured providers only when you enable *Allow multiple providers*. There is no analytics or tracking.
- **Import reads files locally.** Kompyle bundles the OCR engine and language data. Import never uploads the original files.
- **API keys are saved encrypted on your device.** The desktop app uses the system's own protection (Windows DPAPI, macOS Keychain, or GNOME Keyring/KWallet on Linux). macOS can ask you to allow access. In a browser, keys are encrypted in this browser's storage, so anyone who uses the same browser profile can use them, and clearing site data deletes them. Clear a field to delete its key. Without encrypted storage (plain HTTP on a network address, or Linux without a keyring), keys stay in memory until you close the page, and Settings says so. Encryption does not protect against malware running under your account. Backups never contain keys. Keys travel with AI requests to your Kompyle server, which forwards them to the provider's official endpoint without saving them.
- **Profiles are stored locally**: in the app-data folder of the desktop app, or in your own PostgreSQL database when self-hosted.
- **Update checks**: Kompyle reads the public release list from GitHub (every 6 hours at most). Nothing about you or your CV is sent. Turn it off with `KOMPYLE_UPDATE_CHECK=false` ([configuration](install.md#configuration)).

## Settings and shortcuts

Outside text fields, press <kbd>?</kbd> for the shortcut list. Press <kbd>G</kbd> followed by <kbd>H</kbd> for Home, <kbd>C</kbd> for CV, <kbd>L</kbd> for Cover letter, <kbd>A</kbd> for ATS check or <kbd>K</kbd> for Applications.

**Settings → General** shows a preview of each theme, of the Graphite and OLED black dark backgrounds, and of the comfortable and compact spacing for desktop navigation and lists. Select a preview to apply it. These local preferences do not change the exported CV.

**Settings** (gear icon) holds the interface language and theme, optional editor toolbar labels, AI keys, backups, the CV library link, desktop data and log folders, keyboard shortcuts, and updates. **Back** or <kbd>Esc</kbd> returns to the document.

Open [**Settings › Keyboard shortcuts**](screenshots/shortcuts.png) for the application, Assistant, and CV editor shortcuts. Kompyle detects your system automatically. For example, <kbd>⌘</kbd>+<kbd>,</kbd> opens Settings on macOS and <kbd>Ctrl</kbd>+<kbd>,</kbd> opens it on Windows and Linux. Type a name or keys such as <kbd>Ctrl</kbd>+<kbd>K</kbd> in the filter at the top of the list, in Settings or in the <kbd>?</kbd> help, to find a shortcut. <kbd>Esc</kbd> clears the filter, then closes the help.

| Action | Windows | macOS | Linux |
| --- | --- | --- | --- |
| Command palette | Ctrl+K | ⌘+K | Ctrl+K |
| Focus mode (CV or letter) | Shift+F11 | Shift+F11 | Shift+F11 |
| Import | Ctrl+O | ⌘+O | Ctrl+O |
| Save | Ctrl+S | ⌘+S | Ctrl+S |
| Export | Ctrl+Shift+E | ⌘+Shift+E | Ctrl+Shift+E |
| Toggle Assistant | Ctrl+Shift+L | ⌘+Shift+L | Ctrl+Shift+L |
| Submit to Assistant | Ctrl+Enter | ⌘+Enter | Ctrl+Enter |
| Fit page | Ctrl+0 | ⌘+0 | Ctrl+0 |
| Cycle panes | F6 | F6 | F6 |
| Undo | <kbd>Ctrl</kbd>+<kbd>Z</kbd> | <kbd>⌘</kbd>+<kbd>Z</kbd> | <kbd>Ctrl</kbd>+<kbd>Z</kbd> |
| Redo | <kbd>Ctrl</kbd>+<kbd>Y</kbd> | <kbd>⌘</kbd>+<kbd>Shift</kbd>+<kbd>Z</kbd> | <kbd>Ctrl</kbd>+<kbd>Shift</kbd>+<kbd>Z</kbd> |

## Guided tour and What's new

The tour opens on first launch. Skip it at any time or replay it from **? → Quick tour**, <kbd>F1</kbd> or **Settings › About**.

1. [Start with your CV](screenshots/tour-start-step.png). Import a document or try the sample.
2. [Edit on the page](screenshots/tour-edit-step.png). Click text to type, then select a block and open the Inspector to adjust its style.
3. [Check a job posting](screenshots/tour-tailor-step.png). Paste the offer into ATS check and run the local audit.
4. [Export your CV](screenshots/tour-export-step.png). Download the PDF or preview the Word or text version.

**What's new** appears once after a feature update. It shows up to three highlights and links to the full release notes, even if you skipped several versions. Fix-only updates leave this card hidden.
