# Design system

FLUX should feel like a native utility: dense, calm and quick to scan, closer to a torrent client or Finder's list view than to a dashboard. The brand (mark, name, colors outside the app) is in [`BRAND_IDENTITY.md`](BRAND_IDENTITY.md). This document covers the interface.

Tokens live in `frontend/src/index.css`. Components read only these variables; a hex value in a component stylesheet is a bug. The theme swatches in Appearance are the one exception: they preview themes that are not active, so they carry those themes' colors.

## Principles

1. **The queue is the product.** Everything else (toolbar, inspector, graphs) supports reading and acting on the list.
2. **One surface, few boxes.** Regions are separated by a 1 px rule or a small change in surface tone, not by cards, shadows or outlines around every group.
3. **Color means state.** The neutral ramp carries the layout. The accent marks the current selection and the primary action. The four status hues mark transfer state. Nothing else is colored: no gradients, no glass, no neon, no multi-colored file icons.
4. **Quiet until needed.** Row actions appear on hover and focus. Empty cells show a dash. Graphs are off by default.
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
| Surfaces | `--bg` (content), `--chrome` (top bar, toolbars, status bar, dialog footers), `--raised` (dialogs, menus, popovers), `--control`, `--hover`, `--row-hover`, `--active`, `--selected` |
| Lines | `--line-soft` (row separators), `--line` (region edges), `--line-strong` (emphasis), `--control-line` (form field borders, ≥ 3:1) |
| Text | `--text`, `--text-2` (secondary), `--muted` (labels, hints, ≥ 4.5:1 on every surface), `--faint` (decoration only, never text) |
| Accent | `--accent`, `--accent-hover`, `--accent-ink` (text on accent), `--accent-soft` (tinted backgrounds) |
| Status | `--accent` downloading, `--green` completed and seeding, `--amber` paused, `--coral` failed, `--faint` queued (always beside a text label) |
| Danger | `--danger`, `--danger-hover` (destructive buttons only) |
| Depth | `--shadow-pop` (menus), `--shadow-modal` (dialogs), `--backdrop` |
| Fixed | `--on-media` (white in every theme: text on the destructive button), `--media-guide` (crop guides drawn over video) |

Measured contrast (WCAG 2.x) for the text tokens, worst case across `--bg`, `--chrome`, `--raised`, `--hover` and `--selected`:

| Theme | `--muted` | `--faint` (not for text) | `--control-line` vs dialog and field |
|---|---|---|---|
| Obsidian | 5.24 | 2.59 | 3.02 / 3.41 |
| Graphite | 5.07 | 2.61 | 3.01 / 3.52 |
| Light | 4.65 | 2.17 | 3.02 / 3.02 |

## Type

System UI font (SF Pro on macOS, Segoe UI Variable on Windows), `--mono` for logs and codes.

| Token | Size | Use |
|---|---|---|
| `--text-xs` | 11 px | Table header, status bar, keyboard hints (the minimum) |
| `--text-sm` | 12 px | Toolbar, secondary text, hints |
| `--text-md` | 13 px | Body, rows (the list font is adjustable from 11 to 17 px) |
| `--text-lg` | 15 px | Dialog titles |
| `--text-xl` | 18 px | Rare; no large page headings in the app |

Numbers that change (sizes, speeds, percentages) use tabular figures so columns do not jitter.

## Space, radius and density

- Spacing follows a 4 px rhythm: `--space-1` (4) to `--space-8` (32).
- Radius: `--radius-sm` 4 (chips), `--radius` 6 (controls), `--radius-lg` 10, `--radius-xl` 12 (dialogs).
- Density presets set row height and list font together. Both stay adjustable on their own in Appearance and layout:

| Density | Row height | List font |
|---|---|---|
| Compact | 30 px | 12.5 px |
| Balanced (default) | 38 px | 13 px |
| Relaxed | 46 px | 13.5 px |

## Motion

| Token | Value | Use |
|---|---|---|
| `--dur-fast` | 120 ms | Hover, press, color changes |
| `--dur` | 180 ms | Menus, popovers, pane toggles |
| `--dur-slow` | 280 ms | Dialogs, large panels |
| `--ease` | `cubic-bezier(0.2, 0.7, 0.2, 1)` | Entering and settling |
| `--ease-in-out` | `cubic-bezier(0.45, 0, 0.25, 1)` | Moving between two states |

Progress fills ease to their new width over 0.4 s; numbers change in place without animation, so a busy queue does not shimmer. `prefers-reduced-motion` turns transitions off.

## Layout

```
┌ top bar ─ FLUX · Downloads | Media Studio ··········· Search ⌘K · New download · layout · extension · settings ┐
├ toolbar ─ All · Active · Queued · Paused · Completed · Failed │ type ··········· Pause all · Resume all · Retry ┤
├ table head (sticky) ─ Name · Size · Progress · Status · Speed · Time left ───────────────────────────────────────┤
│ rows …                                                                                                          │
├ inspector dock ─ selected transfer · Activity | Details ──────────────────────────────────────────── collapse ──┤
└ status bar ─ engine · Tor · folder ··································· ↓ speed · ↑ speed · free space · Graphs ┘
```

- There is no sidebar. Views are text tabs with counts in the toolbar (see [`DESIGN_DECISIONS.md`](DESIGN_DECISIONS.md)).
- Columns are resizable and can be reordered and hidden. Widths are stored as weights so they survive window resizes.
- The inspector docks at the bottom and can be collapsed to one line.

## Components

| Component | Rules |
|---|---|
| Buttons | Primary (accent fill) once per view; default (raised, 1 px line); text buttons in toolbars; icon buttons 26 px with an `aria-label` |
| Tabs and toggles | Text tabs with counts for views; segmented control for two or three panes (Activity, Details) |
| Rows | One line per transfer. Monochrome file-type glyph (or a thumbnail when enabled), name, then data cells. Failed rows show the reason after the name in `--coral` |
| Progress | 4 px track, fill colored by status, percentage beside it |
| Status | 6 px dot in the status hue plus the word |
| Menus | `menu` and `menuitem` roles, arrow keys, Home and End, Esc restores focus |
| Dialogs | Native `<dialog>`, title with a 30 px icon tile, footer on `--chrome`. Only read-only dialogs close when you click outside, and only when the press also started outside |
| Form fields | `--bg` fill, `--control-line` border, accent focus ring (`--accent-soft`, 3 px) |
| Toasts | One line, bottom center, `role="status"` |

## Icons

Lucide icons at 14 to 18 px, stroke 1.75 to 2, colored with the text tokens. File-type glyphs are monochrome; the category is the shape, not the color.

## Preferences and migration

Layout preferences are one versioned object (`layout-model.ts`). A new default must never overwrite a value the user changed: a version bump adds migration code with a test in `frontend/test/layout-model.test.ts`, and keys saved under the KELEX names are still read.
