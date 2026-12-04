# Workspace redesign: before / after review (v0.6.0)

Captures come from the real Windows Electron window (`desktop/` running the
production standalone build), driven by Playwright and taken from the screen
(native frame and caption buttons included). Fictional data only (Jane Doe).

**Fixtures.** Every AI route (`adapt-cv`, `refine-cv`, `ats-check`,
`import-cv`, `translate-cv`, `generate-cover-letter`, `refine-cover-letter`) is
intercepted during the *after* run. A catch-all guard answers any request no
fixture claims. It answered **0** requests. The ATS runs went to the local
server with the key removed (`deterministicOnly`), so no provider was called.

> During the *before* run, one ATS audit reached a real provider with a fake
> key (`test-key-fixture-not-real`). The provider returned "invalid key". The
> CV sent was the fictional sample. The *after* harness fixes this with the
> guard above.

File names: `<width>x<height>-<theme>-<nn>-<scene>.png`, in `before/` and
`after/`, at 1024×680 (minimum) and 1440×900, in light and dark.

## Scenes

| Scene | Before | After |
| --- | --- | --- |
| Editor | 01-editor | 01-editor (Assistant closed), 02-editor-dock (open) |
| ATS input | 02-ats-empty, 03-ats-input (dialog) | 03-ats-input (in the view) |
| ATS loading | 04-ats-loading | 04-ats-loading |
| ATS result | 05-ats-result | 05-ats-result |
| Import | 06-choose, 07-analyzing, 08-review (modal) | 06, 07, 08 (in-window view) |
| Settings | 09-settings (modal) | 09-settings (in-window view) |

The behaviour shots exist only in `after/` (1024×680, light):

- 10: ATS rerun with the previous report kept;
- 11: ATS cancelled;
- 12: ATS failure, inline;
- 13–14: adaptation running, then succeeded;
- 15–16: letter cancelled, then failed;
- 17: result held after an edit made during the request;
- `maximized-light-01-editor`: the maximized window.

## What changed, as seen in the captures

1. **The command toolbar wrapped onto three rows at 1024 px.** It is now one command row per document plus one format bar. Neither wraps. At narrow widths, labels shorten to icons (each keeps its title and accessible name), and advanced formatting and view controls move into **More tools**.
2. **The format bar was hidden behind a hover strip.** It is now always visible. Its buttons still never take focus on mousedown, so the TipTap selection is kept.
3. **The AI panel was open on the left by default.** It is now an optional trailing dock. A fresh launch starts closed. A stored choice wins, and the old sidebar cookie is honoured. The dock opens from **Assistant** in the title bar or with Ctrl+\\. Closing it hides it without unmounting, so the conversation and the draft survive. Focus moves into the composer on open and back to the toggle on close (checked).
4. **Loading was a timer-driven card.** It had invented steps, a fake bar, blur and shimmer. It is now one small status: text, at most one indicator, and Cancel. It shows as a strip under the command row, beside the ATS controls, or inline in Import. Under `prefers-reduced-motion` the indicator does not animate (`animation-name: none`, checked). The ATS score no longer counts up.
5. **ATS** used a dialog that blanked the report. The posting, the model and **Run audit** now sit in the view. During a rerun, the previous report stays on screen, labelled **Previous result** (checked). Cancel and errors show in place, with a retry button (checked).
6. **Import** was a full-window blurred modal that left a white strip behind the caption buttons. It is now a view inside the window, with its real steps: Choose › Confirm › Analyze › Review. A missing key opens Settings over the import. Going back returns to the import with the draft intact.
7. **Settings** was a modal. It is now a view inside the window with category navigation. **Back** or Esc returns to the document. Focus goes to the Settings heading on open and back to the element that opened it (checked).
8. **Late results.** If the document is edited while a request is in flight, the result is held: **Apply anyway** or **Keep my edits** (checked with an edit typed during a slow refine). A result for another profile or version is still ignored. Cancelling means the app stopped waiting; the provider may still finish, and its answer is ignored. The copy says so.
9. **Palette.**
   - Warm ivory, charcoal and terracotta, defined as semantic tokens: chrome, workspace, panel, elevated, divider, selected and focus.
   - The paper sits on a matte workspace, with a fine edge and a subtle shadow.
   - Glows, gradients, large blurs and stacked cards are gone. Dialog overlays are no longer blurred.
   - CV and letter templates are unchanged.

## Checks run

| Check | Result |
| --- | --- |
| `npx tsc --noEmit` | pass |
| `npm run lint` | 0 errors in `src/`. The 46 errors reported are all in the untracked `.claude/skills/…` assets. The 9 warnings in `src/` predate this work. |
| `npm run release:check` | pass (0.6.0, feature) |
| `ats:check`, `ats:hybrid-check` (43), `import:check` | pass |
| `npm run build` | pass |
| en/fr message keys | identical sets |
| Horizontal overflow (page, title bar, command rows, format bar), 4 sizes × themes, dock open and closed | none |
| Real export from the app (PDF through the Electron download path, saved to a temp file) | `%PDF-`, 20.8 KB |
| Title bar drag region, maximize | `app-region: drag`, maximized capture taken |

## Not verified

- macOS and Linux: traffic-light padding and the `darwin` title-bar offset were not run. This machine has Windows only.
- Windows Snap layouts and window bounds remembered across restarts were not exercised. Theme sync of the caption buttons was checked only visually, in the dark and light captures.
- The browser build (`npm run dev` / Docker) was not opened. It shares the same code path without `window.kompyleDesktop`.
- Real screen readers (NVDA, Narrator) were not run. The check counted live regions with text instead. During an adaptation, one live region is visible. A second one, in the hidden ATS view, still holds earlier text, but it sits under `display:none` and is not announced.
- Contrast was reviewed visually only; no automated contrast audit was run.
- The size × theme captures (01–09) predate the last fix to the command row, which compacts the row in the narrow case with an adapted version and the dock open. Shot 17 shows the fixed state.
- `after/_results.json` holds only the last run of the behaviour checks.
