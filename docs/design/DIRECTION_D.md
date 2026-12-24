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

## Production changes that came with D

- **Sortable headers** (all designs): see D-22. `frontend/src/sortModel.ts`, tests in `frontend/test/sort-model.test.ts`.
- **Movable columns** (all designs): see D-23. `moveColumn` in `frontend/src/layout-model.ts`.
- The status bar's Tor label no longer shrinks under the folder path in a narrow window.

## Trying D

- In a development build: the switcher at the foot of the window, `?direction=d` in the address, or the stored `flux.review.direction`.
- A packaged review app opens on D when it is built with `VITE_FLUX_REVIEW=1 VITE_FLUX_REVIEW_DIRECTION=d` (add `VITE_FLUX_REVIEW_PRESENTATION=table` to start in Table). A stored choice still wins. Release builds ignore these variables.

## Not covered yet

- Media Studio, the browser extension, Settings and the dialogs get D layouts in separate changes; until then they only take D's colours and type.
- D's Table has no column menu of its own. Column visibility is in the Layout dialog, as in the current design.
