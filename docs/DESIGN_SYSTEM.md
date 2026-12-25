# Design system

FLUX should feel like a native utility: dense, calm and quick to scan, closer to a torrent client or Finder's list view than to a dashboard. The brand (mark, name, colors outside the app) is in [`BRAND_IDENTITY.md`](BRAND_IDENTITY.md). This document covers the interface, which has one design: Direction D · Adaptive Flow (decision D-24). [`design/DIRECTION_D.md`](design/DIRECTION_D.md) describes its workspace, Settings, dialogs and Media Studio in detail.

Tokens live in `frontend/src/index.css`, which is the only file with colour values. Components read only these variables; a hex, `rgb()` or other colour literal anywhere else in `frontend/src` is a bug. The theme previews in Appearance read `--swatch-*` tokens, which carry each theme's colours whatever theme is on.

## Principles

1. **The queue is the product.** Everything else (toolbar, inspector, graphs) supports reading and acting on the list.
2. **Surfaces, not boxes.** Regions are told apart by surface tone: the title bar, sidebar, inspector and status bar share the chrome surface, and the list sits on the page background with a rounded corner where they meet. There are no cards, shadows or outlines around regions. The lines left are the table header's hairline and the inner edge of a raised item.
3. **Ink for action, colour for state.** The neutral ramp carries the layout. Ink (`--ink`) marks what you act on and what moves: the primary button, progress, the Pulse line, the current item. Four status hues mark transfer state, as a dot, a count or a short phrase, never a filled row. The accent is kept for focus rings, engaged filters, drop targets and chart series. Nothing else is coloured: no gradients, no glass, no neon, no multi-coloured file icons.
4. **Quiet until needed.** Row actions appear on hover and focus. Empty cells show a dash. Graphs are off by default, and the Pulse strip folds away when nothing moves.
5. **Readable first.** Body text 13 px, nothing below 11 px. Text contrast at least 4.5:1, and form field borders at least 3:1, in every theme.

## Themes

| Theme | Background | Use |
|---|---|---|
| System (default) | Follows macOS: Obsidian or Light | |
| Obsidian | True black `#000` | OLED and dark rooms |
| Graphite | Neutral dark `#161618` | Dark without pure black |
| Light | Paper white `#fff` | Bright rooms |

Each theme defines the same token set:

| Token group | Tokens |
|---|---|
| Surfaces | `--bg` (the page: the list, Settings sections), `--chrome` (title bar, sidebar, inspector, status bar, dialog footers), `--surface` and `--surface-hover` (raised items such as Flow's rows in motion, and the current view in the sidebar), `--raised` (dialogs, menus, popovers), `--control`, `--hover`, `--row-hover`, `--active`, `--selected` (the inspected row) |
| Lines | `--line-soft` (row separators), `--line` (region edges), `--line-strong` (emphasis), `--control-line` (form field borders, ≥ 3:1) |
| Text | `--text`, `--text-2` (secondary), `--muted` (labels, hints, ≥ 4.5:1 on every surface), `--faint` (decoration only, never text) |
| Ink | `--ink`, `--ink-soft` (selected rows, the Pulse fill), and the roles built on them: `--primary-bg`, `--primary-ink`, `--primary-hover` (the primary button), `--progress-ink`, `--pulse-stroke`, `--pulse-fill` |
| Accent | `--accent`, `--accent-hover`, `--accent-ink` (text on accent), `--accent-soft` (tinted backgrounds, the focus halo) |
| Status | `--state-live` (ink: in motion), `--state-done` (`--green`: finished and seeding), `--state-wait` (`--amber`: paused or waiting), `--state-fail` (`--coral`: failed); queued uses `--faint`, always beside a text label |
| Danger | `--danger`, `--danger-hover` (destructive buttons only) |
| Depth | `--shadow-pop` (menus), `--shadow-modal` (dialogs), `--backdrop`, `--shadow-segment` and `--shadow-segment-light` (the chosen option of a segmented control) |
| Fixed | `--on-media` (white in every theme: text on the destructive button), `--media-guide` (crop guides drawn over video), `--media-dim` (what lies outside the crop) |
| Previews | `--swatch-obsidian-1…3`, `--swatch-graphite-1…3`, `--swatch-light-1…3` (each theme's page, surface and accent, for the theme picker) |
| Regions | `--sidebar-width` (232 px), `--inspector-width` (352 px; Media Studio's inspector is 316 px under 1280 px) |

Measured contrast (WCAG 2.x) for the text tokens, worst case across `--bg`, `--chrome`, `--surface`, `--surface-hover`, `--raised`, `--hover` and `--selected` (the surface named is the worst one):

| Theme | `--muted` | `--coral` as text | `--faint` (not for text) | `--control-line` vs `--raised`, `--control`, `--bg` |
|---|---|---|---|---|
| Obsidian | 5.34 (hover) | 6.51 | 2.64 | 3.06 / 3.02 / 3.41 |
| Graphite | 5.00 (surface-hover) | 5.50 | 2.58 | 3.01 / 3.01 / 3.52 |
| Light | 4.65 (hover) | 4.57 | 2.17 | 3.02 / 3.02 / 3.02 |

Text drawn on a tint rather than on a token surface was measured too. On a selected row (`--ink-soft`) `--muted` keeps 4.73 or more. On a chosen row in motion (ink mixed 9 % into `--surface`) it would reach only 4.12 in Light and 4.13 in Graphite, so that row's quieter text uses `--text-2`. A check of the rendered app in every theme (Flow, Table, a selection, Media Studio, Settings) found no other text under 4.5:1. The amber "Demo data" badge of demonstration builds, which reached 3.49 in Light, now mixes 28 % of `--text` into `--amber` and passes. The audit after the visual refinement (2026-12-25) covered 21 states (Flow, a row inspected, a selection, Table, the Completed view, Media Studio and Settings, in each theme) and found 0 text under 4.5:1.

## Type

Geist for the interface and Geist Mono (`--mono`) for live figures (rates, times left, the Pulse rate), logs and codes. Both ship with the app as variable woff2 subsets in `frontend/src/fonts/` under the SIL Open Font License (`OFL.txt`), so nothing is fetched from the network and the Content Security Policy keeps `font-src 'self'`. The system font is the fallback.

| Token | Size | Use |
|---|---|---|
| `--text-xs` | 11 px | Table header, status bar, group labels, keyboard hints (the minimum) |
| `--text-sm` | 12 px | Toolbar, secondary text, hints |
| `--text-sub` | 12 px | The quieter second line under a name (rows, the inspector, dialogs) |
| `--text-md` | 13 px | Body, rows (the list font is adjustable from 11 to 17 px) |
| `--text-name` | 14 px | Setting names, the inspector's rate, empty-state titles |
| `--text-lg` | 15 px | Dialog titles |
| `--text-xl` | 18 px | View titles, the Settings title |
| `--text-2xl` | 20 px | The Pulse rate, Settings section headings, Monitor readings |
| `--text-display` | 28 px | The inspector's percentage |

Weights are tokens too, tuned for Geist's variable axis on a black ground: `--weight-regular` 430 (body), `--weight-book` 470 (sidebar items, quiet labels), `--weight-medium` 540 (names, buttons) and `--weight-strong` 620 (titles, counts that matter). Line height is `--leading` 1.5 for running text and `--leading-tight` 1.25 for names and titles; `--tracking-label` (0.06em) spaces uppercase labels and `--tracking-title` (-0.018em) tightens large titles. Components use these tokens, not raw sizes or weights.

File names sit one step above the list font in medium weight. Group labels are 11 px uppercase with wide letter spacing ("IN MOTION · 5"). Numbers that change (sizes, speeds, percentages) use tabular figures so columns do not jitter (the `.num` class, `font-variant-numeric: tabular-nums`); counts use tabular Geist rather than Mono.

## Space, radius and density

- Spacing follows a 4 px rhythm: `--space-1` (4) to `--space-8` (32).
- Radius: `--radius-sm` 4 (chips), `--radius` 6 (fields), `--radius-lg` 10 (rows and items), `--radius-xl` 12, 16 px for dialogs, and `--radius-pill` for what you act on (buttons, segmented controls, the search field).
- Density presets set row height and list font together. Both stay adjustable on their own in Appearance and layout, and a value someone chose is never replaced by a new default (D-05, D-25):

| Density | Row height | List font |
|---|---|---|
| Compact | 36 px | 12.5 px |
| Balanced (default) | 46 px | 13 px |
| Relaxed | 56 px | 13.5 px |

Table follows the row height exactly; rows of 34 px or more carry a second line under the name, and lower rows keep one line. Flow takes the preset nearest to the row height, because its rows change height by group.

## Motion

| Token | Value | Use |
|---|---|---|
| `--dur-fast` | 120 ms | Hover, press, color changes |
| `--dur` | 180 ms | Menus, popovers, pane toggles |
| `--dur-slow` | 280 ms | Dialogs, large panels |
| `--ease` | `cubic-bezier(0.2, 0.7, 0.2, 1)` | Entering and settling |
| `--ease-in-out` | `cubic-bezier(0.45, 0, 0.25, 1)` | Moving between two states |
| `--m-press`, `--m-change`, `--m-panel`, `--m-shared`, `--m-exit` | 90, 160, 200, 240, 120 ms | The workspace: presses, changes of state, panels opening, a row gliding to its new Flow group, leaving |
| `--m-enter`, `--m-standard`, `--m-out` | `cubic-bezier(0.2, 0.8, 0.2, 1)`, `(0.2, 0, 0, 1)`, `(0.3, 0, 1, 1)` | Entering, settling, leaving |

Progress fills ease to their new width over 0.4 s; numbers change in place without animation, so a busy queue does not shimmer. A transfer that finishes glows once as it arrives in Finished. `prefers-reduced-motion` turns transitions off and shortens every `--m-*` duration and animation to almost nothing.

Panels move by transitions, never keyframes, so a second click reverses a change from where it is instead of jumping (D-27):

- The inspector is a grid track of `main.downloads` (`--dock-width`, `--dock-height`), so docking it right, at the bottom, folding it to its head or closing it animates the track over `--m-panel`. Dragging its edge turns the transition off while the pointer is down.
- The sidebar animates its width between expanded (232 px), rail (56 px) and hidden (0, with `visibility` held until the width arrives and `inert` set). Labels and counts fade in place rather than sliding.
- Switching Flow and Table fades the new list in from 4 px below (`@starting-style`); the inspector's Activity and Details fade in the same way. Folds turn one chevron in CSS.
- Measured in headless Chrome: reversing the sidebar 80 ms into a collapse turned it back at 70 px and it reached 232 px again; reversing a dock change at 80 ms turned the right track back at 67 px (`design/review/kelex-next/rc/visual/interrupted-transitions*.mp4`, local).

## Layout

```
┌ title bar ─ ◧ · FLUX · Downloads | Media Studio ········ Search ⌘F · New download · ⌘K · layout · extension · settings ┐
├ sidebar ────────┬ Pulse ─ LIVE TRANSFER · rate ·  last 90 s  ······ 5 active · 2 need attention · Monitor ┬ inspector ──┤
│ TRANSFERS       ├ view title · count │ type ······· pause · resume · retry · filters · Flow | Table      │ state       │
│  All, Active …  │ IN MOTION · 5                                                                        │ name        │
│ FILE TYPES      │  rows …                                                                              │ progress    │
│  Video, Audio … │ NEEDS ATTENTION · 2 …   (Table: sortable column heads, then rows)                    │ actions     │
│ engine · hide   │                                                                                      │ ▸ Activity  │
│                 │                                                                                      │ ▸ Details   │
└ status bar ─ engine · Tor · folder ····································· ↓ speed · ↑ speed · free space ┘
```

- **Sidebar.** Views (All transfers, Active, Waiting, Paused, Completed, Failed) and file types, each with a count. Items are 32 px with the icon in a fixed column, counts right-aligned in tabular figures, and the engine state on the same icon column at the foot; in the rail a coral dot marks a view with failures. Expanded (232 px), a rail of icons (56 px), or hidden; the title bar's sidebar button collapses or expands it, and its foot has Hide. It rails itself when the window needs the room and hides under 720 px. When it is hidden, the view title becomes a view picker.
- **Pulse.** The engine's total rate and the last 90 seconds as a line, with counts and a Monitor button that opens the charts. Present only while something moves and the engine is online. The line and the inspector's speed history are drawn by `LiveChart.tsx` on a canvas at the display's pixel ratio: one point per real reading, newest at the right, joined by a monotone curve that never overshoots a reading (`chart.ts`, tested in `chart.test.ts`). Fewer readings draw a shorter line; nothing is padded. The scale rounds up to a readable ceiling and eases to a new one over 260 ms (at once with reduced motion). Before the first reading it shows a dashed baseline, and with the engine offline the last readings stay dimmed with a note.
- **Flow and Table** show the same filtered, sorted list (D-24). Flow groups it by what each transfer needs; Table has sortable, movable, resizable and hideable columns, with widths stored as weights so they survive window resizes. The choice is remembered.
- **Inspector.** Docked on the right (352 px), at the bottom with a height you drag, folded to one line, or closed. Under 1000 px a right dock moves to the bottom until the window widens. Docked at the bottom, the name and every action share the first column and Activity and Details sit in the head, so a 900 × 600 window shows all of them without scrolling. Its Activity section holds the speed history and the engine log, and Details holds every fact and the source and save paths.

## Components

| Component | Rules |
|---|---|
| Buttons | Pills. Primary (ink fill, `--primary-bg`) once per view, labelled with what it does; default (a quiet fill); text buttons in toolbars; icon buttons with an `aria-label` |
| Segmented controls | Pills on a `--hover` track; the chosen option on `--active` with `--shadow-segment` (`--shadow-segment-light` in Light). Used for workspaces, Flow and Table, and short choices in Settings and dialogs |
| Tabs | Vertical tab lists for Settings sections and Appearance and layout (↑ and ↓ move); horizontal tab lists elsewhere |
| Sidebar items | Icon, label and count; the current view on `--surface-hover` with the 2 px ink lane at its edge. A count of failures is in `--coral` |
| Flow rows | Grouped by lifecycle under 11 px uppercase labels that fold. In motion: a `--surface` item with a 2 px ink progress lane, rate and time left. Needs attention: the diagnosis and a Retry. Up next and Finished: one quieter line with size, source and when |
| Table rows | Monochrome file-type glyph (or a thumbnail when enabled), the name with a second line when the row is 34 px or taller, then contextual cells: a finished time, the waiting reason and Retry sit in the Progress cell |
| Progress | Ink lane (`--progress-ink`); finished transfers use `--progress-done` |
| Status | 6 px dot in the status hue plus the word |
| Menus | `menu` and `menuitem` roles, arrow keys, Home and End, Esc restores focus. 30 px items with a 16 px icon column, the label, and the shortcut at the right in `--text-xs`; groups are separated by a hairline. Disabled items are skipped by the arrow keys |
| Transfer actions | One list, `actionModel.ts` (D-26): Pause, Resume, Retry, Open, Show in Finder, Copy link, Download again, Open in Media Studio, Remove…, in that order, with the same labels, icons (`transferActions.ts`), enabled states and shortcuts in Flow and Table rows, the inspector, the row menu and the native menu |
| Dialogs | Native `<dialog>`, 16 px radius and no border, the title with a one-line subtitle, a round close button, pill buttons, the footer on `--chrome`. Only read-only dialogs close when you click outside, and only when the press also started outside (D-13) |
| Form fields | `--control-line` border, accent focus ring (`--accent-soft`, 3 px); checkboxes in Settings read as switches |
| Toasts | One line, bottom center, `role="status"` |

## Icons

Lucide icons on one grid, colored with the text tokens. File-type glyphs are monochrome; the category is the shape, not the color.

| Token | Size | Stroke | Drawn line | Use |
|---|---|---|---|---|
| `--icon-xs` | 12 px | 2.25 | 1.13 px | Chevrons, inline marks in 11–12 px text |
| `--icon-sm` | 14 px | 2 | 1.17 px | Buttons, menus, toolbar text buttons, the inspector |
| `--icon-md` | 16 px | 1.75 | 1.17 px | Icon buttons, sidebar items, the title bar |
| `--icon-lg` | 20 px | 1.5 | 1.25 px | Dialog headers, the drop overlay |
| `--icon-xl` | 24 px | 1.25 | 1.25 px | Empty states, Media Studio's import area |

Components pass only `size` (one of 12, 14, 16, 20, 24); `index.css` sets the width, height and stroke for each size, so the drawn line stays between 1.1 and 1.3 px at every size. `frontend/test/icons.test.ts` fails on a size off the grid or a `strokeWidth` prop.

## Preferences and migration

Layout preferences are one versioned object (`layout-model.ts`, now version 3, D-25). It holds the presentation, the inspector's dock and height, the sidebar mode and the folded Flow groups beside the columns, charts, density and status bar items. A new default must never overwrite a value the user changed: a version bump adds migration code with a test in `frontend/test/layout-model.test.ts`, older keys are read and left in place, and keys saved under the KELEX names are still read.
