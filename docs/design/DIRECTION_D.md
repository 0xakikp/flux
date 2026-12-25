# Direction D · FLUX Adaptive Flow

**Status (2026-12-24):** the production design of FLUX. The owner adopted D for the whole application (decision D-24): "Flow is the default presentation for new installations. Table remains a first-class professional alternative." Upgrades keep their layout and open in Table (D-25). Directions A, B and C, and the review switch that chose between them, are archived outside the app in `design/archive/directions-2026-12-24/`; the last commit with all four live is `b63018f`.

The brief D was built from: B is the strongest practical workspace, C the strongest identity, A has the most useful table refinements; none is to be adopted unchanged. D combines them:

| From | What D takes | What D changes |
| --- | --- | --- |
| B · Adaptive Workspace | The collapsible sidebar (Transfers, then file types), the view title, the adaptive inspector | Three sidebar modes instead of two; it adapts to the window as well as to the inspector; separation by surface, not by a rule |
| C · FLUX Flow | The Pulse strip, the queue grouped by lifecycle, monochrome controls, Geist with Geist Mono for live figures | Pulse sits in the canvas beside the sidebar and opens a monitoring view; the inspector is docked, never floating over the list |
| A · Refined Precision | The contextual table (finished time, Retry and waiting reasons in the Progress cell), no rules between rows | Offered as the second presentation of the same queue, with sortable, movable and resizable columns |

The sidebar replaced decision D-02 ("No sidebar") when the owner adopted D (D-24).

## Identity

The tokens are in `frontend/src/index.css`, for every theme; the layout is in the component stylesheets (`App.css`, `Sidebar.css`, `Pulse.css`, `Flow.css`, `Inspector.css`, `MediaStudio.css`, `Settings.css`, `Dialogs.css`). [`DESIGN_SYSTEM.md`](../DESIGN_SYSTEM.md) lists the tokens and the measured contrast.

- **Ink for action, colour for state.** Primary actions, progress and the current item use ink (`--ink`). Colour appears only as a small signal: green for finished, amber for paused or waiting, coral for failure. The accent blue stays for focus rings, engaged filters, drop targets and the charts.
- **Surfaces, not rules.** The title bar, sidebar, inspector and status bar share one chrome surface (`--chrome`). The list sits on the page background with a rounded top-left corner where it meets the sidebar. Transfers in motion sit on a raised surface (`--surface`). The only lines left are the table's header hairline and a raised item's inner edge.
- **The lane.** A 2 px ink lane marks progress, the Pulse line, the current view in the sidebar and the current row. It repeats the lane in the FLUX mark, so the interface reads as FLUX without the logo.
- **Type.** Geist for the interface, file names one step above the list size (14 px at the default density) in medium weight. Geist Mono is kept for live figures (rates, times left, the Pulse rate). Counts use tabular Geist, which avoids Mono's slashed zero in "0".
- **Controls.** Pill-shaped segmented controls for workspaces and presentations, a labelled ink New download, small uppercase group labels with wide letter spacing ("IN MOTION · 5").

## The workspace

### Sidebar: expanded, rail, hidden

| Window | Without inspector | With the inspector on the right |
| --- | --- | --- |
| 1360 px and wider | Expanded (232 px) | Expanded |
| 1100–1359 px | Expanded | Rail (56 px) |
| 720–1099 px | Rail | Rail |
| Under 720 px | Hidden | Hidden |

- The title bar's sidebar button collapses or expands it. When the window chose the mode, the button pins the sidebar open until the window no longer needs the room.
- The foot of the sidebar has a Hide button. The title bar's button brings the sidebar back, and focus moves to that button when the sidebar hides.
- The sidebar's foot shows the engine state. While the sidebar is expanded, the status bar does not repeat it.
- Hierarchy (2026-12-25): group labels in `--text-xs` uppercase, items of 32 px in book weight with the icon in a fixed column, counts right-aligned in tabular figures, the current view on the surface with the ink lane. In the rail, labels fade in place and a coral dot marks Failed when it has transfers. Changing mode animates the width and can be reversed part-way (D-27).

### Pulse

C's strip, inside the canvas: a "Live transfer" label, the engine's total rate (and the torrent upload rate when there is one), the last 90 seconds as a line, counts of active, waiting and failed transfers, and a Monitor button that opens the activity charts under it. It folds away when nothing moves or the engine is offline. As its column narrows, it gives up the waiting count first, then the Monitor button's label, then the line. Every figure is the engine's own reading, sampled once a second (`pulseStore.ts`). The line is drawn on a canvas at the display's pixel ratio by `LiveChart.tsx`, one point per reading, so a short history draws a short line; it has a waiting baseline and a dimmed offline state, and the inspector's speed history uses the same chart.

### Flow and Table

One queue, two presentations (the Flow | Table switch at the right of the toolbar). Both read the same filtered and sorted list, so the view, file type, search, status filter, sort and selection carry across a switch, and the current transfer is scrolled back into view. The choice is stored with the workspace layout (D-25), and FLUX Command (Presentation: Flow, Presentation: Table) and the macOS View menu (as Flow, as Table) switch it too.

- **Flow** groups transfers by what they need: In motion, Needs attention, Up next, Finished. Groups fold. Within each group the queue's sort applies. In-motion rows sit on a surface with their progress lane, rate and time left. Failures show the diagnosis and a Retry. Finished rows show size, source and the time they finished.
- **Table** is A's contextual table, with sortable headers, column drag, resize and visibility, and density. Rows of 34 px or more carry a second line under the name; lower rows keep one line.
  - When the list column is narrow, D's table sets aside Time left (list under 1000 px), then Speed (under 820 px), so names keep their room. The inspector and Flow still show both for each transfer, and the stored column choices are not changed.

### Inspector

Docked right (the default for new installations), docked at the bottom with a height you drag, collapsed to one line, or closed; its own buttons and Appearance and layout › Inspector set it. It sits on the chrome surface with no border. Under 1000 px a right dock moves to the bottom until the window widens. Docked at the bottom, the name and all of the actions share the first column, Activity and Details move into the head, and a finished video keeps the small tile, so a 900 × 600 window shows every action without scrolling. In a narrow window, the facts take one column so each stays on one line.

Its actions are the shared list of D-26: the first group as buttons (the first primary), then the others as text buttons, with Remove… last. Under the state, progress and actions, two sections fold out: **Activity** (the transfer's speed history and the engine log) and **Details** (every fact the engine reports, and the source URL and save location). The row menu's Show activity and Show details open them.

## Settings and dialogs

D gives Settings and the dialogs layouts of their own, not only its colours. Their styles are `Settings.css` and `Dialogs.css`. They read and write state through shared code (`settingRows.tsx`, `useAddDownload.ts`), so a setting or a link behaves as it did before D.

### Settings

`SettingsPage.tsx`.

- **Two regions, as in the workspace.** Section navigation sits on the chrome surface at the left (244 px), with the ink lane on the current section; the section sits on the page background beside it, with the same rounded corner as the queue. The sections are a vertical tab list (`aria-orientation="vertical"`, ↑ and ↓ move, as `tabFromKey(…, vertical)` in `tabModel.ts`). Under 720 px the navigation moves to a row above the section.
- **Each section explains itself and is grouped.** A title and one line on what the section is for (`sectionSummaries`), then small uppercase group labels: Transfers has Storage, Queue, Recovery (the network wait and resume at launch) and Tools; Speed has Download limit, Torrents and Connections; Privacy has Tor; Appearance has Theme and Workspace. A group with a single row of the same name keeps its label for screen readers only.
- **Explanations fold.** An explanation over 200 characters shows its first sentence and a More link (`splitNote`); the rest opens in place (`aria-expanded`). Only the network wait is that long today.
- **Search.** "Find a setting" at the top of the navigation searches names, groups, explanations and each section's search words (`searchSettings`, the matcher FLUX Command uses). Results replace the section, grouped by section with the match marked, and work in place: a setting can be changed from the results. The navigation shows a count per section while searching. Enter or ↓ moves to the first result's control; Escape clears.
- **Saving shows where it happened.** A setting still saves when it changes (D-19). D says "Saved" beside the row that changed, and the page's live region announces it; an error appears under its row.
- **Variables that fix a setting are named.** The row shows a lock and "Set by `FLUX_MAX_RETRIES`. Remove that variable and start FLUX again to change it here." Its control stays read-only, the section opens with a one-line notice of how many of its settings are fixed, and its tab carries a lock.
- Checkboxes read as switches; segmented choices are pills; About FLUX moves to the foot of the navigation.

### New download

`NewDownload.tsx`, with its state in `useAddDownload.ts`. The dialog is three labelled stages, read top to bottom:

1. **Links.** Paste, type or drop links (one per line) or drop a `.torrent` file onto the field; "Open a .torrent file" picks one. ⌘↵ (Ctrl+Enter) adds from the field. Choosing "Torrent file from device" as the type turns the stage into a file stage with a drop zone.
2. **Source.** What the engine's inspection found: the name with the ink lane, then "File · size · host" or "Video · length". Several links list what each names (an invalid one is flagged) with "Review each before adding". A link that could not be read shows why, with Check again.
3. **Options.** Type, then Quality and Output for a video, and the route: a "Through Tor" switch with Tor's state, or for a torrent a line that says Tor is not used.

The primary button says what will happen: "Add download", "Add 3 downloads", "Add torrent", "Add with automatic detection". Focus, Escape, outside clicks (D-13) and the review of several links work as they did before D.

### The other dialogs

All dialogs in D: a 16 px radius and no border, the title with a one-line subtitle, a round close button, pill buttons, the footer on the chrome surface, and item surfaces mixed from the dialog's own surface so they show in Obsidian too.

- **Remove** (`RemoveTransfers` in `Dialogs.tsx`): the transfers being removed, each with its state ("Completed · 1.5 MB", "Paused at 3%"), up to five and a count of the rest; an amber line when one of them is active and will stop; then "Files on disk" as two choices, Keep and "Delete permanently: from disk, not to the Trash". Cancel has focus; the destructive button names what it does.
- **Torrent limits** (`TorrentLimits`): the file name as subtitle; each limit as a field with its unit (KiB/s), choices for Engine default and Unlimited, and a line that says what the value means (`limitMeaning`: "2.5 MiB/s", or "Engine default: the limit set in Settings › Speed"); then when the limits apply, from the torrent's state (`limitTiming`).
- **Appearance and layout** (`LayoutDialog.tsx`): its sections (Appearance, Queue, Charts, Inspector, Status bar, Window) are a vertical tab list beside the options, in a wider dialog that keeps one height while switching sections. Queue has the presentation, density, row height, list font, columns and thumbnails; Inspector has whether it shows, where it sits and its height at the bottom.
- **About** (`About.tsx`): the mark and wordmark, the version, the components (a missing one in amber, as something waiting), and Copy versions, which puts them on the clipboard as plain lines (`versionsText`) for a report.
- **Set up browser capture** (`Integration` in `Dialogs.tsx`, rules in `pairingModel.ts`) is a three-step stepper: open the extensions page with Developer mode, Load unpacked (with Show extension folder in the desktop app), then connect. The last step is live: it waits for the extension's request, then shows the code, its countdown from the engine's expiry, and Allow and Deny in place; once allowed, the browser is named as connected. Each step reads as done, current, waiting or failed. Connected browsers are listed with Disconnect, here and in Settings › Browser.
- **Connect a browser?** (`PairingPrompt` in `Pairing.tsx`, state in `pairingStore.ts`) opens when a request arrives while the setup dialog is closed: the browser's name, "Code to compare", the code, "Expires in m:ss" from the engine's expiry, the asking origin, and Deny and Allow (Allow has focus). An expired request says so, strikes the code through and offers Dismiss. Token, scope, engine proof and expiry are the engine's, unchanged.

### FLUX Command

`CommandPalette.tsx`, `commands.tsx`, rules in `commandModel.ts` and, for transfers, `actionModel.ts` (D-26), tested in `command-model.test.ts` and `actionModel.test.ts`. A command field rather than a search dialog: it reads the context and offers what can be done with it.

- **Groups, in this order when the field is empty:** Selection (what the selected or inspected transfers allow, named in the header), Media Studio (in Studio: recent finished audio and video, and Download a short video…), Actions, Go to (workspaces, views, Layout, browser setup, About, Keyboard shortcuts), Transfers, Settings, Appearance (themes, Flow/Table, inspector dock, graphs, sidebar, density). In Settings its sections lead; in Media Studio its entries do.
- **Selection** has Pause, Resume, Retry, Open, Show in Finder (Show in folder outside macOS), Copy link, Download again, Open in Media Studio and Remove…, with the labels, rules and enabled states of the row menu, the rows and the inspector: Command lists the row menu's own choices (`transferChoices` in `actionModel.ts`), those that can run now, in its own order (`commandOrder`). Remove opens the Remove dialog.
- **Ranking.** A match in a name counts in full, in search words and the group at half; a transfer is matched by name, by status (0.9) and by address (0.5). With a query, groups sort by their best match, ties keep the order above. Each group shows a few (Selection 6, Media Studio 5, Transfers 6, others 5) and ends in Show all, which opens it as a scope.
- **Transfers** show their live state, progress, speed and time left, with a progress lane. ↵ shows the transfer in Flow or Table with the inspector; ⌘↵ runs its main action (Open when finished in the desktop app, otherwise Pause, Resume or Retry, else Show in Finder).
- **Settings** has each section and each single setting (`searchSettings`): a setting opens Settings with focus on its control. A link typed or pasted offers Add as a download, which opens New download with it and adds nothing.
- **Keys.** ↑ ↓ (wrapping), PageUp and PageDown, Home and End, Tab and Shift+Tab between groups, ↵ and ⌘↵. Escape clears the field, then leaves a scope, then closes; Backspace on an empty field leaves a scope; `?` on an empty field opens Keyboard shortcuts, listed from the menu's own accelerators (`menuAccelerators`, checked against `menu.rs`) and the queue's keys; ⌘K closes.
- **Focus.** The field keeps focus throughout (the dialog is modal and the list never takes focus); on close it returns to what had it. A pointer resting over the list does not move the current row as the list changes under it; only real movement does.
- **Accessibility.** The field is a combobox controlling a listbox, with `aria-activedescendant` on the current option and grouped options; the number of results is announced politely.
- **D look.** The dialog surface, group headers in the small capitals of D's labels, and the ink lane on the current option; status dots in the state colours.

Checked on 2026-12-25 in headless Chrome with a scratch profile against `?demo`, driven only by CDP key and pointer events: 25 checks, all verified (opening with focus and ARIA, the announced count, every key above, Tab between groups with focus kept, hover only on real movement, the shortcuts list, scopes and Escape's steps, focus returned on close, a transfer's live line and lane, ↵ and ⌘↵, Selection first, a link opening New download without adding it, a single setting's deep link, Settings and Media Studio leading in their workspaces, no page errors), and Remove… opening the Remove dialog with the queue unchanged after Escape. Captures and an 18.6 s recording (`command.mp4`) are in `design/review/kelex-next/rc/command/` (local).

## Media Studio

`MediaStudio.tsx`, `StudioTimeline.tsx`, `MediaStudio.css`, in a chunk of its own that loads when Media Studio first opens. It reads one state (`useStudio.ts`) and one set of rules (`studioModel.ts`, tested in `studio-model.test.ts`); its requests go through `studioApi.ts`, which keeps the engine's own sentence when it refuses one.

- **Editor, not a form.** The source's name and facts (length, size, frame rate, codecs, sample rate, channels, bit rate, from ffprobe) head the canvas. Under them: the preview (a playable video, or the engine's frames), then a transport (Play, Play selection, the time, Start here, End here, Full length, the keyboard list) and the timeline. Under 640 px of canvas the transport's pills keep only their icons and tooltips.
- **Preview.** Fitted to the source's display shape (pixel aspect and rotation applied by the engine) in the space left, letterboxed, on whole device pixels; it follows window and split resizes. The crop overlay is placed in the same pixels. An audio source has no preview: the timeline fills the canvas.
- **Timeline.** A ruler whose labels never meet or run past the end, with minor ticks where there is room; a filmstrip of the engine's frames; the source's real waveform (peak and RMS per bucket from one FFmpeg decode, `GET /convert/source/:id/waveform`) drawn on a canvas at the device pixel ratio, with a moving line while it decodes; trim handles; a playhead. There is no zoom.
- **Trim.** Frame-accurate: trim points are boundaries of the source's frames at ffprobe's exact rate (hundredths of a second for audio or a video without a rate). The In point is the first frame kept, the Out point the end of the last one. I and O set them at the playhead, the Trim section takes typed times (83.5, 1:23.5), and the handles (24 px targets, pointer capture) snap to the playhead within 8 px, never cross and keep 0.1 s apart. The trim applies to every tool's export.
- **Keys.** Space plays and pauses; ← and → step a frame, with ⇧ a second; I and O set the trim; Home and End go to its first and last frames; ⌘↩ (Ctrl+Enter) exports. Never while typing in a field, in a dialog, or over a control's own keys; a button reached with the keyboard keeps Space. They avoid the app's ⌘1, ⌘2, ⌘K, ⌘N, ⌘,, ⌘O, ⌥⌘R, ⌘A and ⌘F, and are listed under the keyboard button and in the tooltips.
- **Crop.** For Reframe, a crop box over the preview that moves and resizes from its corners, with ratio choices (9:16, 4:5, 1:1, 16:9, 4:3, 3:2, 2:3), zoom and position. The figures it shows are the engine's crop arithmetic.
- **Inspector.** The tools that fit the source (Convert, Audio cutter, Reframe) as tabs; presets that fit the source and tool, each a real format, quality and size; Output (format, quality, size, where a size sends `resolution`); Trim. The inspector keeps its own width (352 px, 316 px under 1280 px) until the split between source and inspector is dragged or moved with the arrow keys (300 to 560 px, the canvas never under 360); the share is then stored with the layout (`studioShare`). Enter or a double-click on the split resets it.
- **What Export makes** sits in the footer directly above the Export button: encoder and quality setting (CRF or bit rate), output size, length and the folder. It stays in view however far the settings above it scroll.
- **Export queue.** The engine's conversion jobs, newest first: FFmpeg's progress, the time taken and the bytes written, Stop (which ends FFmpeg's process group and removes the partial file), Show in Downloads and Open as source. A stopped export reads "Stopped · the partial file was removed"; a failed or interrupted one shows its reason; both offer Retry when this Studio started them from the source it has open. A name already taken is saved as "name (1)", and the row says so.
- **Errors.** Each says what happened and offers the next step: a source moved or deleted, or a file FFmpeg cannot read (Choose a file); FFmpeg missing (Check again); the engine gone (Export waits; after a restart the Studio opens its source again with the settings kept, and an interrupted export offers Retry); a full disk, refused before the export when the folder has too little room, and reported as such if FFmpeg runs out. Engine messages replace its paths with the file's name and pass through `redactText`.

No control is decorative: each one changes what the engine is asked to do, or what is shown of the source.

## Browser extension (FLUX Capture)

`extension/popup.*`, `extension/present.js`, `extension/theme.js`, `extension/review.*`. The popup and the review window are redesigned in D's language for everyone who installs the extension; it has no separate review build. [`verification/EXTENSION.md`](../verification/EXTENSION.md) records the checks (2026-12-24: 50, 49 verified and 1 partial; 2026-12-25: 55, 54 verified and 1 partial).

- **Dark and light.** Both complete; the extension follows the system unless Dark or Light is chosen in its settings, and open popups and review windows follow a change live.
- **The queue in lifecycle groups**, as in Flow, with each transfer's state as a sentence and the engine's message turned into the same diagnosis the app uses. A header line draws the engine's total rate, one reading per poll, never interpolated.
- **Detected media** shows its kind, size and a short format name before it is sent.
- **Connecting** uses the same three steps as FLUX's setup dialog (open FLUX, ask to connect, compare the code and allow it), each done, current, waiting or failed; the code sits in the last step with its expiry. Denied and expired requests strike the code through and offer Try again.
- **Refusals stay on screen.** When FLUX declines a link in its own words, such as a torrent under the Tor default, the popup shows those words in a notice until dismissed; the context menu's notification carries them too. The extension offers no way round a refusal: a connection route is chosen in FLUX only.
- Light coral is the app's `#c4372f`.
- Nothing is loaded from the network (fonts are packaged with their licence), and no permission was added.

## Production changes that came with D

- **Sortable headers:** see D-22. `frontend/src/sortModel.ts`, tests in `frontend/test/sort-model.test.ts`.
- **Movable columns:** see D-23. `moveColumn` in `frontend/src/layout-model.ts`.
- The status bar's Tor label no longer shrinks under the folder path in a narrow window.
- With Settings and the dialogs: `Modal` moved to `Modal.tsx` and takes an optional class and subtitle; `TabList` takes `vertical`; New download's state is the `useAddDownload` hook, and the Settings rows and their saving are `settingRows.tsx`. Tests: `settingsModel.test.ts`, `tabs.test.ts`, `newDownloadModel.test.ts`, `dialogModel.test.ts`.
- **Visual refinement (2026-12-25):** type, weight and icon tokens (D-27), one action list for every surface (D-26), live charts on a canvas, interruptible panel transitions, a wider Settings column from 960 px (rows of text and a 280–360 px control column, 48 px apart, up to 1040 px), and the bottom dock's lead column. Tests: `icons.test.ts`, `chart.test.ts`, `actionModel.test.ts`.
- **Workspace layout version 3** (D-25): the presentation, the inspector's dock, the sidebar mode and the folded Flow groups are stored with the layout. Tests: `layout-model.test.ts`.

## Consolidation (2026-12-24)

D became the only interface in five steps on `feat/kelex-next`: the layout's version 3, the archive of A, B and C, D in place of the earlier interface (keeping its bottom dock, pane height, Media Studio split and Layout options), the move out of `explore/` under plain names, and D's styles and tokens as the production ones. The review switch, `VITE_FLUX_REVIEW*`, `?direction=`, `data-direction` and the baseline-only components are gone. Review builds stored D's own settings under `flux.review.direction.d.*`; a first version 3 layout starts from them, and they are never removed.

## Verification

- **Consolidation:** the computed styles of every element in 38 states (themes, sizes, docks, sidebar modes, Flow and Table, dialogs, Settings, Media Studio) match the last review build of D, apart from the intended changes; captures in `design/review/kelex-next/rc/consolidation/` (local).
- **Browser (review):** 68 captures of D (900, 1280 and 1440 px; Obsidian, Graphite and Light) beside 160 of the earlier design and A–C, all against a scratch engine fed by local fixtures; recordings of Flow and Table, the adaptive layout, inspection, views, the workspaces, and a network outage and its recovery in Flow and in Table. Local board: `design/review/kelex-next/d/index.html`.
- **Packaged app:** review builds with a scratch identifier (`com.flux.dreviewtest`), one opening in Flow at the default window size and one in Table at 1080 × 760, run on a scratch home, download folder and port, captured window by window. The run includes a network outage and recovery ([`verification/NATIVE_DESKTOP.md`](../verification/NATIVE_DESKTOP.md#direction-d-review-builds)).
- **Tests:** `sort-model.test.ts`, `transferStatus.test.ts`, `settingsModel.test.ts`, `newDownloadModel.test.ts`, `dialogModel.test.ts`, `studio-model.test.ts`, `studio-media.test.mjs`, `extension-handoff.test.mjs` ([`TEST_REPORT.md`](../TEST_REPORT.md)).

## Not covered yet

- D's Table has no column menu of its own. Column visibility is in the Layout dialog, as it was before D.
- The consolidated interface has not yet been run as a packaged app; the packaged checks above were of review builds ([`KNOWN_ISSUES.md`](../KNOWN_ISSUES.md)).
