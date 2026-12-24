# Direction D · FLUX Adaptive Flow

**Status (2026-12-24):** a review candidate in review builds only (the dev server, or a build with `VITE_FLUX_REVIEW=1`). Release builds still ship the current design. The owner reviews D against A, B, C and the current design before any consolidation.

The owner's brief: B is the strongest practical workspace, C the strongest identity, A has the most useful table refinements; none is to be adopted unchanged. D combines them:

| From | What D takes | What D changes |
| --- | --- | --- |
| B · Adaptive Workspace | The collapsible sidebar (Transfers, then file types), the view title, the adaptive inspector | Three sidebar modes instead of two; it adapts to the window as well as to the inspector; separation by surface, not by a rule |
| C · FLUX Flow | The Pulse strip, the queue grouped by lifecycle, monochrome controls, Geist with Geist Mono for live figures | Pulse sits in the canvas beside the sidebar and opens a monitoring view; the inspector is docked, never floating over the list |
| A · Refined Precision | The contextual table (finished time, Retry and waiting reasons in the Progress cell), no rules between rows | Offered as the second presentation of the same queue, with sortable, movable and resizable columns |

The sidebar goes against decision D-02 ("No sidebar"). The owner asked for it in this brief, so D has one. D-02 still governs the shipped design until the owner chooses.

## Identity

`frontend/src/explore/d.css`. Everything is scoped to `[data-direction='d']` or to D-only classes.

- **Ink for action, colour for state.** Primary actions, progress and the current item use ink (`--ink`). Colour appears only as a small signal: green for finished, amber for paused or waiting, coral for failure. The existing accent blue remains only inside the inspector's charts.
- **Surfaces, not rules.** The title bar, sidebar, inspector and status bar share one chrome surface (`--chrome`). The list sits on the page background with a rounded top-left corner where it meets the sidebar. Transfers in motion sit on a raised surface (`--xd-surface`). The only lines left are the table's header hairline and a raised item's inner edge.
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

### Pulse

C's strip, inside the canvas: a "Live transfer" label, the engine's total rate (and the torrent upload rate when there is one), the last 90 seconds as a line, counts of active, waiting and failed transfers, and a Monitor button that opens the activity charts under it. It folds away when nothing moves or the engine is offline. As its column narrows, it gives up the waiting count first, then the Monitor button's label, then the line. Every figure is the engine's own reading, sampled once a second (`explore/pulse-store.ts`).

### Flow and Table

One queue, two presentations (the Flow | Table switch at the right of the toolbar). Both read the same filtered and sorted list, so the view, file type, search, status filter, sort and selection carry across a switch, and the current transfer is scrolled back into view. The choice is stored per direction under `flux.review.direction.d.presentation`.

- **Flow** groups transfers by what they need: In motion, Needs attention, Up next, Finished. Groups fold. Within each group the queue's sort applies. In-motion rows sit on a surface with their progress lane, rate and time left. Failures show the diagnosis and a Retry. Finished rows show size, source and the time they finished.
- **Table** is A's contextual table, with the production table's sortable headers, column drag and resize, and density.
  - When the list column is narrow, D's table sets aside Time left (list under 1000 px), then Speed (under 820 px), so names keep their room. The inspector and Flow still show both for each transfer, and the stored column choices are not changed.

### Inspector

The explore inspector, docked right, docked at the bottom, collapsed to one line, or closed. It sits on the chrome surface with no border. Under 1000 px a right dock moves to the bottom until the window widens. In a narrow window, the bottom dock uses two columns so each fact stays on one line.

## Settings and dialogs

D gives Settings and the dialogs layouts of their own, not only its colours. They render only when the shown direction is D: `useShownDirection()` reads `DirectionContext` (`explore/direction.ts`), which `App.tsx` provides once. Their styles are `explore/d-settings.css` and `explore/d-dialogs.css`, loaded through `explore/explore.css`, so a release build has none of them. Both designs read and write the same state through shared code (`settingRows.tsx`, `useAddDownload.ts`), so a setting or a link behaves the same in either.

### Settings

`explore/SettingsD.tsx`.

- **Two regions, as in the workspace.** Section navigation sits on the chrome surface at the left (244 px), with the ink lane on the current section; the section sits on the page background beside it, with the same rounded corner as the queue. The sections are a vertical tab list (`aria-orientation="vertical"`, ↑ and ↓ move, as `tabFromKey(…, vertical)` in `tabModel.ts`). Under 720 px the navigation moves to a row above the section.
- **Each section explains itself and is grouped.** A title and one line on what the section is for (`sectionSummaries`), then small uppercase group labels: Transfers has Storage, Queue, Recovery (the network wait and resume at launch) and Tools; Speed has Download limit, Torrents and Connections; Privacy has Tor; Appearance has Theme and Workspace. A group with a single row of the same name keeps its label for screen readers only.
- **Explanations fold.** An explanation over 200 characters shows its first sentence and a More link (`splitNote`); the rest opens in place (`aria-expanded`). Only the network wait is that long today.
- **Search.** "Find a setting" at the top of the navigation searches names, groups, explanations and each section's search words (`searchSettings`, the matcher FLUX Command uses). Results replace the section, grouped by section with the match marked, and work in place: a setting can be changed from the results. The navigation shows a count per section while searching. Enter or ↓ moves to the first result's control; Escape clears.
- **Saving shows where it happened.** A setting still saves when it changes (D-19). D says "Saved" beside the row that changed, and the page's live region announces it; an error appears under its row.
- **Variables that fix a setting are named.** The row shows a lock and "Set by `FLUX_MAX_RETRIES`. Remove that variable and start FLUX again to change it here." Its control stays read-only, the section opens with a one-line notice of how many of its settings are fixed, and its tab carries a lock.
- Checkboxes read as switches; segmented choices are pills; About FLUX moves to the foot of the navigation.

### New download

`explore/NewDownloadD.tsx`, sharing `useAddDownload.ts` with the current dialog. The dialog is three labelled stages, read top to bottom:

1. **Links.** Paste, type or drop links (one per line) or drop a `.torrent` file onto the field; "Open a .torrent file" picks one. ⌘↵ (Ctrl+Enter) adds from the field. Choosing "Torrent file from device" as the type turns the stage into a file stage with a drop zone.
2. **Source.** What the engine's inspection found: the name with the ink lane, then "File · size · host" or "Video · length". Several links list what each names (an invalid one is flagged) with "Review each before adding". A link that could not be read shows why, with Check again.
3. **Options.** Type, then Quality and Output for a video, and the route: a "Through Tor" switch with Tor's state, or for a torrent a line that says Tor is not used.

The primary button says what will happen: "Add download", "Add 3 downloads", "Add torrent", "Add with automatic detection". Focus, Escape, outside clicks (D-13) and the review of several links work as in the current dialog.

### The other dialogs

All dialogs in D: a 16 px radius and no border, the title with a one-line subtitle, a round close button, pill buttons, the footer on the chrome surface, and item surfaces mixed from the dialog's own surface so they show in Obsidian too.

- **Remove** (`RemoveTransfersD`): the transfers being removed, each with its state ("Completed · 1.5 MB", "Paused at 3%"), up to five and a count of the rest; an amber line when one of them is active and will stop; then "Files on disk" as two choices, Keep and "Delete permanently: from disk, not to the Trash". Cancel has focus; the destructive button names what it does.
- **Torrent limits** (`TorrentLimitsD`): the file name as subtitle; each limit as a field with its unit (KiB/s), choices for Engine default and Unlimited, and a line that says what the value means (`limitMeaning`: "2.5 MiB/s", or "Engine default: the limit set in Settings › Speed"); then when the limits apply, from the torrent's state (`limitTiming`).
- **Appearance and layout:** its sections become a vertical tab list beside the options, in a wider dialog that keeps one height while switching sections.
- **About** (`AboutD`): the mark and wordmark, the version, the components (a missing one in amber, as something waiting), and Copy versions, which puts them on the clipboard as plain lines (`versionsText`) for a report.
- **FLUX Command, the browser extension and pairing** keep their structure, which already fits D. They take D's surfaces and type: in FLUX Command the current option carries the lane, and the extension's setup steps read as a numbered stepper.

## Media Studio

`explore/StudioD.tsx`, `explore/StudioTimeline.tsx`, `explore/studio-d.css`. `MediaStudio.tsx` renders it when the shown direction is D, lazily, so a release bundle does not contain it. Both layouts read one state (`useStudio.ts`) and one set of rules (`studioModel.ts`, tested in `studio-model.test.ts`); the shipped layout sends the same export body as before.

- **Editor, not a form.** The source's name and facts (length, size, frame rate, codecs, sample rate, channels, bit rate, from ffprobe) head the canvas. Under them: the preview (a playable video, or the engine's frames), then a transport (Play, Play selection, the time, Start here, End here, Full length) and the timeline.
- **Timeline.** A ruler, a filmstrip of the engine's frames, the source's real waveform (peak and RMS per bucket from one FFmpeg decode, `GET /convert/source/:id/waveform`), trim handles that are the cutter's start and end, and a playhead. Handles and the playhead are dragged with the pointer or moved with the arrow keys.
- **Crop.** For Reframe, a crop box over the preview that moves and resizes from its corners, with ratio choices (9:16, 4:5, 1:1, 16:9, 4:3, 3:2, 2:3), zoom and position. The figures it shows are the engine's crop arithmetic.
- **Inspector.** The tools that fit the source (Convert, Audio cutter, Reframe) as tabs; presets that fit the source and tool, each a real format, quality and size; Output (format, quality, size, where a size sends `resolution`). In D, the trim also applies to video exports.
- **What Export makes** sits in the footer directly above the Export button: encoder and quality setting (CRF or bit rate), output size, length and the folder. It stays in view however far the settings above it scroll.
- **Export queue.** The engine's conversion jobs, newest first, with FFmpeg's progress, Stop (which ends FFmpeg and removes the partial output), Show in Downloads and Open as source.

No control is decorative: each one changes what the engine is asked to do, or what is shown of the source.

## Browser extension (FLUX Capture)

`extension/popup.*`, `extension/present.js`, `extension/theme.js`, `extension/review.*`. The popup and the review window are redesigned in D's language for everyone who installs the extension; it has no separate review build. [`verification/EXTENSION.md`](../verification/EXTENSION.md) records the checks (50: 49 verified, 1 partial).

- **Dark and light.** Both complete; the extension follows the system unless Dark or Light is chosen in its settings, and open popups and review windows follow a change live.
- **The queue in lifecycle groups**, as in Flow, with each transfer's state as a sentence and the engine's message turned into the same diagnosis the app uses. A header line draws the engine's total rate, one reading per poll, never interpolated.
- **Detected media** shows its kind, size and a short format name before it is sent.
- Nothing is loaded from the network (fonts are packaged with their licence), and no permission was added.

## Production changes that came with D

- **Sortable headers** (all designs): see D-22. `frontend/src/sortModel.ts`, tests in `frontend/test/sort-model.test.ts`.
- **Movable columns** (all designs): see D-23. `moveColumn` in `frontend/src/layout-model.ts`.
- The status bar's Tor label no longer shrinks under the folder path in a narrow window.
- With Settings and the dialogs (no change to how the current design looks or behaves): `Modal` moved to `Modal.tsx` and takes an optional class and subtitle; `TabList` takes `vertical`; New download's state is the `useAddDownload` hook, and the Settings rows and their saving are `settingRows.tsx`, shared by both designs. Tests: `settingsModel.test.ts`, `tabs.test.ts`, `newDownloadModel.test.ts`, `dialogModel.test.ts`.

## Trying D

- In a development build: the switcher at the foot of the window, `?direction=d` in the address, or the stored `flux.review.direction`.
- A packaged review app opens on D when it is built with `VITE_FLUX_REVIEW=1 VITE_FLUX_REVIEW_DIRECTION=d` (add `VITE_FLUX_REVIEW_PRESENTATION=table` to start in Table). A stored choice still wins. Release builds ignore these variables.

## Verification

- **Browser:** 68 captures of D (900, 1280 and 1440 px; Obsidian, Graphite and Light) beside 160 of the current design and A–C, all against a scratch engine fed by local fixtures; recordings of Flow and Table, the adaptive layout, inspection, views, the workspaces, and a network outage and its recovery in Flow and in Table. Local board: `design/review/kelex-next/d/index.html`.
- **Packaged app:** review builds with a scratch identifier (`com.flux.dreviewtest`), one opening in Flow at the default window size and one in Table at 1080 × 760, run on a scratch home, download folder and port, captured window by window. The run includes a network outage and recovery ([`verification/NATIVE_DESKTOP.md`](../verification/NATIVE_DESKTOP.md#direction-d-review-builds)).
- **Tests:** `sort-model.test.ts`, `transferStatus.test.ts`, `settingsModel.test.ts`, `newDownloadModel.test.ts`, `dialogModel.test.ts`, `studio-model.test.ts`, `studio-media.test.mjs`, `extension-handoff.test.mjs` ([`TEST_REPORT.md`](../TEST_REPORT.md)).

## Not covered yet

- FLUX Command, the extension's setup dialog and pairing are restyled only (see above).
- D's Table has no column menu of its own. Column visibility is in the Layout dialog, as in the current design.
- D's Media Studio keeps its inspector at a fixed width; the shipped layout's draggable split does not apply to it ([`KNOWN_ISSUES.md`](../KNOWN_ISSUES.md)).
- Nothing of D is in a release build until the owner chooses a direction.
