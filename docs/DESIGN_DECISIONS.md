# Design decisions

Each entry records a decision, why it was made and what it rules out. Newest first. Change a decision by adding a new entry that replaces it, not by editing the old one.

## D-27 · Panels move by interruptible transitions; one icon grid (2026-12-25)

The inspector's dock, the sidebar's modes, the Flow and Table switch, the inspector's folds and hover states all move by CSS transitions of about 90 to 240 ms (`--m-*`), not keyframe animations. A transition starts from where the element is, so a second click part-way reverses the change smoothly instead of jumping to the end and replaying. The inspector became a track of the workspace grid so its width and height can transition; the sidebar's hidden state holds `visibility` until its width reaches 0 and sets `inert`. `prefers-reduced-motion` still reduces every duration to almost nothing. This rules out `@keyframes` for anything a person can toggle; keyframes remain only for entrances that have nothing to reverse (a dialog opening) and for marks that play once on their own (the glow of a transfer arriving in Finished).

Icons follow one grid of five sizes (12, 14, 16, 20, 24 px) with one stroke per size, set by `index.css` from the `--icon-*` tokens, so the drawn line is 1.1 to 1.3 px everywhere, including Media Studio and FLUX Command. Components pass only `size`; a size off the grid or a `strokeWidth` prop fails `frontend/test/icons.test.ts`.

## D-26 · One list of transfer actions (2026-12-25)

Flow rows, Table rows, the inspector, the row menu, the native (macOS) menu and FLUX Command's Selection group take their actions from one model, `frontend/src/actionModel.ts`: Pause, Resume, Retry, Open, Show in Finder (Show in folder off macOS), Copy link, Download again, Open in Media Studio and Remove…, in that order and in three groups (state and file, link and media, Remove). Each has one label, one icon (`transferActions.ts`), one rule for when it applies and when it is enabled, and one shortcut (Space for the state verbs, ⌘O, ⌥⌘R, ⌘⌫). Rows show the first group as icon buttons and the rest under More; the inspector shows the first group as buttons, the first of them primary, and the others as text buttons; the menus show every action that applies, with its icon and shortcut.

The row menu's own choices (Download next, Copy file path, Copy error, Copy activity log, Review download or Choose quality, Torrent limits, Show activity, Show details) and the counts for a selection ("Pause (3)", "Remove selected…") are in the same model (`transferChoices`, `jobChoices`). FLUX Command lists the choices that can run now, in its own priority order (`commandOrder`).

A surface may show fewer actions than the model, never other labels, another order or a different enabled state. `frontend/test/actionModel.test.ts` checks the model, that the native menu's labels and accelerators match it, and that the components, `commands.tsx` and `CommandPalette.tsx` included, do not spell out action labels of their own; `command-model.test.ts` checks Command's choices against it.

## D-25 · An upgrade keeps its layout and opens in Table (2026-12-24)

The workspace layout is now version 3 (`flux.workspace.v3`, `frontend/src/layout-model.ts`). It adds the presentation (Flow or Table), where the inspector sits (right, bottom or one line), the sidebar's rail and hidden modes, and the folded Flow groups, all remembered between launches.

- **A new installation** opens in Flow, with the inspector on the right, the sidebar shown and D's Balanced density (46 px rows, 13 px text).
- **An upgrade** from version 2, and from version 1 or the KELEX keys through their own migrations, opens in Table with the inspector at the bottom, where the activity pane was. Every customized value is kept: row height and list font, columns with their order, widths and visibility, thumbnails, charts and their order, sizes and visibility, chart height, padding, the inspector's height, full width, the status bar items and the Media Studio split.
- Only values still at version 2's shipped defaults take version 3's: the density pair 38 px and 13 px (both must be default) becomes 46 px and 13 px, and a Media Studio split left at 0.65 gives the export inspector its own width. A density that matches none of D's presets, such as the old Compact (30 px), stays exactly as it was and reads as a custom density, so no preset is checked in the menus.
- Version 2's key is left in place, so going back to the previous release finds its layout as it was.
- The Direction D settings that review builds stored under `flux.review.direction.d.*` (presentation, dock, sidebar, hidden sidebar, folded groups) are read once as the starting values of a first version 3 layout, and are never changed or removed.

Defaults never overwrite a choice the person made (D-05). Tests: `frontend/test/layout-model.test.ts`, on synthetic version 1, version 2, pre-version 1 and review-build fixtures.

## D-24 · Direction D · Adaptive Flow is the one design (owner decision, 2026-12-24)

The owner approved Direction D for the whole application: "Adopt Direction D across the entire application. Flow is the default presentation for new installations. Table remains a first-class professional alternative." It replaces the earlier interface and the directions A, B and C it was drawn from. Those are archived outside the app in `design/archive/directions-2026-12-24/`; the last commit with all four live is `b63018f`. The review switch, the `VITE_FLUX_REVIEW*` variables, `?direction=` and the `data-direction` scoping are gone, and D's styles and tokens are the production ones. The design note is [`design/DIRECTION_D.md`](design/DIRECTION_D.md).

- D has a sidebar for views and file types (expanded, a rail of icons, or hidden), and docks the inspector on the right by default. This supersedes D-02 and D-03.
- Table keeps every capability of the earlier queue: sortable, movable and resizable columns, column visibility, densities, thumbnails, and windowing. The choice of presentation is remembered (D-25), and FLUX Command and the macOS View menu switch it.
- Nothing the earlier interface could do was dropped. The inspector can still sit at the bottom with an adjustable height or fold to one line, shows the speed history, the engine log and the transfer's details, and Media Studio keeps its draggable split.
- Obsidian stays true black, and Graphite, Light and System are kept (D-06). D-01 (no cards around regions), D-04 (monochrome glyphs) and D-15 (faint grey is decoration only) still hold.

## D-23 · Columns move by dragging their title, or with Alt and an arrow (2026-12-24)

A column title dragged sideways moves the column, with a marker where it will land; Alt with ← or → moves the focused column one place. The Layout dialog's list stays the full editor, with visibility. Hidden columns keep their place in the order, so a column shown again returns where it was. A drag starts only after 6 px of movement, so an ordinary click still sorts.

## D-22 · Column titles sort the queue; one sort for menu and titles (2026-12-24)

Clicking a column title sorts by it, and clicking again reverses; the header carries `aria-sort`. Each column starts in the direction people look for first: names A to Z, sizes, progress and speed largest first, time left soonest first, status in lifecycle order (moving, waiting, paused, failed, finished). The filter menu and the titles set the same value, so the menu names a title's sort while it is in use. An unknown size, speed or time left sorts last in both directions, and ties keep newest first, so rows with equal values never trade places as progress messages arrive. The sort is not stored between launches, as before.

## D-21 · A drop fills in New download; it never starts a transfer (2026-12-24)

Links or one `.torrent` file dropped on Downloads open New download with them filled in, where the person sees the links, the Tor choice and the qualities before anything is added, the same as after pasting. Starting straight from a drop would let a careless drag queue a page of links. Other files get a sentence pointing to Media Studio, several `.torrent` files a request to drop one at a time, and text fields keep their own drops. Drops are taken only on Downloads with no dialog open; Media Studio keeps its own drop zone.

## D-20 · A torrent that receives nothing stops after 10 minutes (2026-12-24)

A magnet with no peers used to look for metadata forever and hold one of the transfer slots, so everything behind it waited. Now a torrent that receives nothing for 10 minutes stops with "No peers sent data for 10 minutes. Retry when the torrent has peers." It is not retried automatically, because an immediate retry would usually wait another 10 minutes in the same slot. Seeding is not affected, and a seeding torrent no longer counts toward transfers at once, since its files are complete. `FLUX_TORRENT_TIMEOUT` changes the wait, and `0` restores waiting forever.

## D-19 · Settings is a page, and a setting saves when it changes (2026-12-24)

The Engine settings dialog became a Settings workspace beside Downloads and Media Studio, opened with ⌘, or the gear, with tabs for Transfers, Speed, Privacy, Browser and Appearance; FLUX Command opens each tab by name. There is no Save button: a choice saves when it is made, and a typed limit when the field is left or Enter is pressed (Escape restores it), with the result announced. Settings that only an environment variable could change (transfers at once, retries, Tor for new downloads) are now kept by the engine; when the variable is set it still wins, and the row shows its name read-only rather than accepting a change that would not take effect. The download folder stays a startup choice, because moving it would move the queue's state with it. An explicit Tor choice in New download always wins, and torrents never take the Tor default, since aria2 cannot route peer traffic through Tor. This replaces the Engine settings part of D-13.

## D-18 · A menu bar on macOS only; Open never runs a program (2026-12-24)

The macOS app has a full menu bar. Each item is a FLUX Command entry, so a menu choice runs the same function as the palette and the toolbar, and items are disabled while they would do nothing or while a dialog is open. Windows and Linux get no menu bar: there it would sit inside the window above the toolbar, and the shortcuts already work. Open (⌘O, the row menu, the inspector) opens a finished file with its default app, but never a program, script, installer or shortcut, by name or by executable bit; those are shown in their folder instead, so nothing in FLUX starts code that came from the internet. Enter keeps showing a row's details, because the row's name is a button; double-click keeps showing the file in its folder.

## D-17 · The queue is one tab stop; news is announced, not shown (2026-12-24)

The queue is a grid with a single tab stop (the current row, plus its action buttons), so Tab moves past a list of any length in one step, and the arrow keys move between rows. Completions and failures the user did not trigger are read by screen readers in one batched sentence rather than shown as extra toasts; the visible interface already changes in the row and the status bar.

## D-16 · ⌘K is the command palette, ⌘F is search (2026-12-24)

⌘K used to focus the search field. It now opens FLUX Command, which can do everything the toolbar, menus and dialogs can, plus find any transfer by name; search moved to ⌘F, the usual find shortcut. The palette only calls the same functions as the visible controls, so it can never do something the interface cannot. Label matches rank above keyword matches, and punctuation is ignored ("theme light" finds "Theme: Light").

## D-15 · Faint grey is decoration only (2026-12-24)

`--faint` failed 4.5:1 in every theme. Raising it to pass would have made it almost identical to `--muted` and flattened the hierarchy. Instead, text never uses `--faint`; it stays for dots and bars that always sit beside a text label. Form fields get their own `--control-line` border at 3:1.

## D-14 · Selections survive filters (2026-12-24)

A search or filter no longer removes hidden transfers from the selection. The toolbar shows "N selected · M hidden", and bulk actions apply only to the visible ones, so nothing off-screen is acted on unseen.

## D-13 · Outside clicks close only read-only dialogs (2026-12-24)

About, Browser extension, and Appearance and layout (which applies changes live) close on an outside click. New download, Engine settings, Torrent limits, Remove and the pairing prompt do not. Their input is lost or their decision is consequential. The press must also start outside, so a text selection dragged out of a field never closes anything.

## D-12 · "Download again" adds a new record (2026-12-24)

The context menu used to reset the finished record in place, losing its history and orphaning the old file. Both entry points now add a new transfer (an imported `.torrent`, which has no URL, restarts in place).

## D-11 · Windowing above 120 rows, fixed row height (2026-12-24)

Rows are memoized, and above 120 rows only the visible window plus 10 rows either side is rendered. Row height comes from the density setting, so no measuring is needed. Below 120 rows every row is rendered, so find-in-page and simple scrolling behave as usual. Numbers are in [`PERFORMANCE_REPORT.md`](PERFORMANCE_REPORT.md).

## D-10 · Token on every request; the extension pairs (2026-12-24)

Any local program could control the engine. Every request now needs the engine token. The desktop app and the CLI read it from an owner-only file after checking the engine's proof. The extension cannot read files, so it pairs with a code the user confirms in FLUX. See [`SECURITY_REVIEW.md`](SECURITY_REVIEW.md) F-01 and F-06.

## D-09 · Bundle ID and folder names stay (2026-12-24)

The app is "FLUX Desktop", but the bundle ID stays `com.kelex.downloadengine` and existing `.kelex` folders are used in place. Changing them would install a second app beside the old one and strand the user's queue. See [`BRAND_MIGRATION.md`](BRAND_MIGRATION.md).

## D-08 · The CLI is `flx` (2026-12-24)

`flux` is taken by Flux CD, which many developers have installed. The CLI is `flx`, with `fluxctrl` as a longer alias and `kelex` kept for existing scripts. A `flux` link is only created when the user asks for it. The CLI reads `FLUX_PORT`, not `PORT`, so a variable meant for another program cannot redirect it.

## D-07 · "Media Studio", not "FLUX Studio" (2026-12-24)

The workspace name says what it does. Feature names with the FLUX prefix are kept for the engine (FLUX Engine) and the extension (FLUX Capture).

## D-06 · Four themes, System by default (2026-12-24)

Obsidian (true black), Graphite (neutral dark) and Light, plus System, which follows macOS between Obsidian and Light. Themes share one token set, so a component cannot look right in one theme and wrong in another without a token being wrong.

## D-05 · Density presets, adjustable values (2026-12-24)

Compact, Balanced and Relaxed set row height and list font together. Both remain adjustable, and a stored custom value is never replaced by a new default.

## D-04 · Monochrome file glyphs (2026-12-24)

File types are told apart by shape, not color. Rainbow file icons compete with the status colors, which are the only colors that carry meaning in the list. Thumbnails are an opt-in alternative.

## D-03 · Inspector docked at the bottom (2026-12-24)

The selected transfer's activity and details sit in a dock under the queue. That keeps the full width for columns, and the dock collapses to one line that still names the selection.

*Superseded by D-24 (2026-12-24): the inspector docks on the right by default, and the bottom dock remains a choice. Upgrades keep it at the bottom (D-25).*

## D-02 · No sidebar (owner decision, 2026-12-24)

A left sidebar for views was tried and rejected by the owner. Views are text tabs with counts in the toolbar, and workspaces (Downloads, Media Studio) are a segmented switch in the top bar. Do not reintroduce a sidebar without asking.

*Superseded by D-24 (2026-12-24): the owner approved Direction D, which has a sidebar for views and file types that can rail or hide.*

## D-01 · One surface, rules instead of boxes (2026-12-24)

The earlier interface wrapped every region in a bordered card, which the owner described as heavy and disorganized. Regions are now separated by 1 px rules and small changes in surface tone, with shadows only on things that float (menus, dialogs).
