# KELEX frontend audit

- **Scope:** `frontend/src` (React 19, TypeScript, Vite, in the Tauri 2 shell) and how it uses the engine (`backend/src/routes`, `backend/src/websocket`, `backend/src/services/download-manager.ts`, `backend/src/services/transfer.ts`).
- **Pinned to:** commit `7e922ae` on `feat/kelex-next` (2026-12-24). The branch changed three times while this audit ran (`0ace317` layout model, `95f0c47` demo mode, `7e922ae` themes). Line numbers are correct for `7e922ae`. Earlier commits have different line numbers.
- **Backend citations** refer to the committed files at `7e922ae`. When this audit finished, the working tree had large **uncommitted** edits to `backend/`, `desktop/` and the CLI (apparently a rebrand in progress), so line numbers in those working copies can differ. The frontend source had no uncommitted changes.
- **Method:** I read the source only. I did not run the app and did not take profiler measurements. Every performance figure below is a **labeled estimate** derived from the code. Section 3.5 explains how to measure the real numbers with the new demo mode.
- **Tools run:** `npx tsc -p tsconfig.app.json --noEmit` exited 0 with no diagnostics, and `npx oxlint src` exited 0 with no diagnostics. Both ran at `7e922ae`.

## Remediation status (2026-12-24, `feat/kelex-next`)

The findings below describe the code at `7e922ae` and are kept as written. This table records what changed since.

| Finding | Status | Where |
|---|---|---|
| §0 perf 1: no virtualization | Fixed: windowing above 120 rows, fixed row height, index-based keyboard reveal | `virtualRows.ts`, `App.tsx` |
| §0 perf 2: no event batching | Fixed: socket messages merged per animation frame (250 ms while hidden) | `downloads.ts` |
| §0 perf 3: 5 s snapshot while the socket is healthy | Fixed: 30 s while the socket is open, 5 s otherwise | `downloads.ts` |
| §1 memoized rows (step 2) | Done: `QueueRow` with `memo` and stable handlers | `QueueRow.tsx` |
| §0 perf 4: hidden Media Studio and Graphs panel re-render | Measured, no change: holding the hidden studio made no measurable difference up to 10,000 transfers; the Graphs panel renders nothing while closed | [`PERFORMANCE_REPORT.md`](../PERFORMANCE_REPORT.md#hidden-media-studio-2026-12-24-no-change-made) |
| §0 perf 5: state file rewritten every second | Fixed: progress alone is saved every 15 s | `download-manager.ts` |
| §1 steps 4–6, job store (§3.3-2), summary pass (§3.3-4) | Open | |
| Bug 1 / A11: backdrop closes every dialog | Fixed: only read-only dialogs close on the backdrop, and only when the press also started outside | `Dialogs.tsx` |
| Bug 2: two "Download again" actions | Fixed: one shared function that adds a new record | `downloads.ts` |
| Bug 3: "Download again" cannot reuse a browser session | Open | |
| Bug 4: inspector jumps when its job finishes | Fixed: it stays on the job it is showing | `App.tsx` |
| Bug 5: global busy flag, no request timeout | Fixed: per-transfer pending set; 15 s deadline (120 s for inspect, extractor, convert, torrent import) | `App.tsx`, `api.ts` |
| Bug 6: filters drop selections | Fixed: hidden selections are kept and counted; actions apply to visible ones | `queueSelection.ts` |
| Bug 7: non-functional compact setting | Fixed: the control is hidden in the desktop app, where it cannot apply; the stored value is kept | `LayoutDialog.tsx` |
| Bug 8: Windows paths in Media Studio | Open (Windows not tested) | |
| Bug 9: non-JSON responses | Fixed: one response parser for both envelopes | `api.ts` |
| Bug 10: limit formatting and validators | Fixed: one parser on both sides, shown in the largest exact unit | `rate.ts`, `utils/rate.ts` |
| Bug 11: review links discarded on cancel | Fixed: closing asks to keep reviewing, add the rest, or discard | `Dialogs.tsx` |
| Bug 12: ids not URL-encoded | Fixed: `jobPath()` and `encodeURIComponent` everywhere | `api.ts` |
| Bug 13: bare `select {` leak | Fixed: scoped to `.modal select` | `App.css` |
| Bug 14: version drift | Fixed in the 3.0.0 version work | |
| Bugs 15, 16 (CLI torrent, CLI remove deletes files) | Fixed in `362b9f4` | |
| Bug 17: CLI prints a fixed quality list | Fixed: lists the qualities the source reports; `--quality` and `--format` added | `cli/qualities.ts` |
| A9: `--faint` text and control borders | Fixed: text uses `--muted` (≥ 4.5:1); form fields use `--control-line` (≥ 3:1) | `index.css`, `App.css` |
| A10: text below 11 px | Fixed: 10.5 px rules raised to 11 px | `App.css`, `Activity.css` |
| A12: fixed `modal-heading` id | Fixed: `useId()` | `Dialogs.tsx` |
| A13: missing keyboard paths | Mostly fixed: ⌘K palette, ⌘F, ⌘,, ⌘1/⌘2, Space, ⌘⌫ on the focused row. Shift+arrow ranges and Enter or ⌘O to open are still missing | `App.tsx`, `commands.tsx` |
| A1: no table semantics | Fixed: `grid`, `row` with `aria-rowindex` (correct inside the window), `columnheader`, `gridcell`, `aria-rowcount`, `aria-multiselectable` | `QueueTable.tsx`, `QueueRow.tsx` |
| A2: tab order explodes | Fixed: one row is the list's tab stop (the current row, or the first rendered one); arrows move between rows | `QueueRow.tsx`, `App.tsx` |
| A3: focus lost after inspecting | Fixed: closing the inspector returns focus to its row | `App.tsx` |
| A4: no live announcements | Fixed: finished and failed transfers are read politely, batched over 1.5 s; losing the engine is an alert; only a reconnection is announced | `announce.ts` |
| A6: unlabeled progress bar | Fixed: the bar is hidden from assistive technology; the percentage beside it is read | `QueueRow.tsx` |
| A7: `aria-label` on generic spans | Fixed: visually hidden text instead | `QueueRow.tsx`, `App.tsx` |
| A8: dock label replaces its content | Fixed: the visible filename and status are the name; the action is a description | `App.tsx` |
| A5: tabs built as toggle groups | Fixed | `Tabs.tsx`: tablist, tabs and labelled panels with one tab stop and ← → Home End, in the inspector, Appearance and layout, the Graphs panel and Media Studio |

---

## 0. Summary

**Top structural problems**
1. `App.tsx` (1,297 lines) holds the whole Downloads workspace in one function: the shell, the toolbar, the queue rows, the context-menu builder, the keyboard handlers, the action and batch logic, the status bar and the modal host. Nothing can be memoized, because every render rebuilds all rows and closures (`App.tsx:91-1295`).
2. The job list is one `useState<Job[]>` array in `useEngine` (`downloads.ts:142`). Every engine message replaces the array, and the change spreads through the whole tree.
3. Dialog state is split across five independent slots (`modal`, `deletion`, `limitJob`, `reviewSource`, `shortLink`; `App.tsx:96-150`). Several of them hold **snapshots** of `Job` objects instead of ids.

**Top performance risks**
1. **No list virtualization.** All `items` render as DOM rows (`App.tsx:846-1043`). That is about 30–40 elements per row, so roughly 300–400k elements at 10,000 transfers.
2. **No event batching.** Each WebSocket `download.progress` message runs two O(N) passes over the jobs (`downloads.ts:241-245`). It then triggers a full `App` render, with the filtering, sorting and counting work redone every time (`App.tsx:239-257`, `483-502`).
3. **A full snapshot poll every 5 s, even while the socket is healthy** (`downloads.ts:258`). It downloads and parses every job and replaces every object, so even per-row `memo` could not help.
4. The hidden Media Studio and the Graphs panel re-render on every progress event (`App.tsx:1141-1155`, `633-643`).
5. On the backend, every progress tick marks the state dirty, and the **whole state file is rewritten every second** while anything is active (`download-manager.ts:207`, `262-284`, `1022-1025`). This gets expensive at 10k records.

**Correctness bugs:** see §5. In short:
- Backdrop clicks discard the New download form.
- The two "Download again" actions behave differently.
- A single global `busy` flag blocks the whole queue.
- Searching silently drops the selection.
- The "Stack metrics on small screens" setting has no effect in the desktop window.
- Keyboard focus is lost after the inspector opens.
- Outside the frontend: `kelex torrent` is broken, and `kelex remove`/`clear` delete files by default.

---

## 1. Component structure

### 1.1 Current shape

| File | Lines | Responsibilities |
|---|---|---|
| `App.tsx` | 1,297 | Workspace switch, topbar, search, all Downloads state, filtering and sorting (`239-257`), selection wiring (`262-264`), single and batch actions (`223-309`), clipboard helpers (`310-325`), context-menu builder (`327-419`), two global keyboard handlers (`201-222`, `421-480`), derived counts (`483-502`), toolbar and filters (`645-805`), **inline row renderer** (`846-1043`), empty state (`1045-1087`), inspector/dock switch (`1089-1137`), modal host (`1155-1200`), status bar (`1201-1275`), toast (`1287`). |
| `Dialogs.tsx` | 588 | `Modal` shell plus `AddDownload`, `RemoveTransfers`, `Settings`, `Integration`, `TorrentLimits`. |
| `MediaStudio.tsx` | 670 | The whole studio: source loading, three tools, crop math, export. |
| `TransferPane.tsx` | 408 | Inspector with `SpeedHistory`, `EngineLog` (polls `/logs`) and the Details tab. |
| `Activity.tsx` | 453 | Graphs panel with four cards. |
| `downloads.ts` | 269 | `Job` type, formatters, classifiers, and the `useEngine` hook. |
| `layout.ts` / `layout-model.ts` | 104 / 209 | Layout persistence, already split into a pure, testable model (good precedent). |
| `QueueTable.tsx`, `queueSelection.ts`, `TransferMenu.tsx`, `ResizeHandle.tsx`, `FilePreview.tsx`, `ChartPicker.tsx`, `theme.ts`, `demo.ts` | small | Already well-factored leaf modules. |

### 1.2 Proposed module layout

The goal is to split along existing seams, keep each piece testable in Node (as `layout-model.ts` already is), and add **no** state library.

```
src/
  main.tsx
  App.tsx                     shell only: topbar, workspace switch, StatusBar, DialogHost, toast (~250 lines)
  app/
    dialogs.ts                one discriminated union: {kind:'add',source?,shortLink?} | {kind:'remove',ids} | {kind:'limits',id} | …
    DialogHost.tsx            renders the active dialog from that union (replaces App.tsx:1155-1200, 1276-1285)
    useToast.ts               notify/snack timer (App.tsx:184-188)
    useGlobalShortcuts.ts     ⌘K/⌘N/Esc (App.tsx:201-222)
    StatusBar.tsx             App.tsx:1201-1275
  engine/
    api.ts                    (existing) + request timeout + typed error envelope
    jobStore.ts               Map<id,Job> + ordered ids + version; batched apply; subscribe()   ← key perf change
    useEngine.ts              socket/poll lifecycle only (moved out of downloads.ts)
    useJob.ts                 useSyncExternalStore(jobStore, id) for rows and the inspector
  downloads/
    model.ts                  Job type, labels, kind (WeakMap-cached), size/speed/remaining, diagnosis, matchesView
    summary.ts                one pass over jobs → view counts, type counts, actionable counts, network, Tor requests, history buckets
    useQueueView.ts           view/status/fileType/query/sort state + memoized ordered ids (App.tsx:140-157, 239-257)
    useTransferActions.ts     per-id pending set, action(), batch(), copy helpers (App.tsx:223-325)
    menuActions.ts            pure buildMenuActions(job, targets, caps) → MenuAction[] (App.tsx:327-419), unit-testable
    DownloadsWorkspace.tsx    composes the pieces below (replaces App.tsx:623-1138)
    QueueToolbar.tsx          view nav, type picker, bulk/selection toolbars, filters (App.tsx:645-805)
    QueueTable.tsx            (existing) + windowing + one delegated event handler
    QueueRow.tsx              memo(row) + cells (App.tsx:846-1043)
    EmptyQueue.tsx            App.tsx:1045-1087
    useQueueKeyboard.ts       arrow, ⌘A, Delete and Esc handling (App.tsx:421-480), index-based for windowing
  inspector/                  TransferPane.tsx split into SpeedHistory.tsx, EngineLog.tsx, DetailsTab.tsx
  dialogs/                    one file per dialog (AddDownload, RemoveTransfers, EngineSettings, Integration, TorrentLimits, LayoutDialog)
  studio/                     MediaStudio.tsx → useStudioSource.ts (open/release/abort), ConvertTool, CutterTool, ReframeTool, ExportPanel
  graphs/                     Activity.tsx cards (already separate functions, so this is a file move only)
```

**Migration order.** Each step is shippable on its own and is behavior-preserving.
1. `jobStore` and batching inside `useEngine`, keeping the same public return value.
2. Extract `QueueRow` with `memo` and delegated handlers. Measure in demo mode.
3. Add windowing in `QueueTable`.
4. Extract `summary.ts`, `useQueueView`, `menuActions`, `useTransferActions` (each a mechanical move plus tests).
5. Introduce `DialogHost` and the dialog union.
6. Split the studio and the dialog files last (low risk, low value).

**What not to abstract.** No Redux, Zustand or React Query: a 60-line external store plus `useSyncExternalStore` is enough. No generic "table component" library. `QueueTable` plus `useTracks` already fit the CSS-grid design. Keep `ResizeHandle`, `ChartPicker` and `TransferMenu` as they are.

---

## 2. State management

### 2.1 `App` state inventory and issues

| State | Where | Issue |
|---|---|---|
| `workspace`, `studioVisited` | `App.tsx:93-95` | Fine. `studio` is derived from them. |
| `studioSource: Job` | `App.tsx:96, 99` | Used as an **event trigger**: `MediaStudio` opens the seed in an effect keyed on object identity (`MediaStudio.tsx:202-204`). `{...job}` forces a new identity. Fragile. Replace with an explicit command (for example `studio.open(id)` via a ref, or `{id, nonce}`). |
| `detail` + fallback | `App.tsx:103, 260` | `detailJob` falls back to the first active item and then to the first item. With no explicit selection, the inspector follows whichever job is active first. Because `TransferPane` is keyed by id (`App.tsx:1092`), it remounts when that changes (bug §5-4). |
| `menu {id,x,y}` | `App.tsx:137` | Fine. The actions are rebuilt every render while the menu is open (`327-419`); move that into the `menuActions.ts` pure function. |
| `view`, `query`, `status`, `sort`, `filters`, `fileType` | `App.tsx:141-146` | Belong in `useQueueView`. `select()` (`189-196`) resets five of them. That is fine, but it is coupled to `selection` and `detail`. |
| `modal` + `limitJob` + `deletion` + `reviewSource` + `shortLink` | `App.tsx:96, 147-150` | **Five dialog slots that can coexist in principle.** `limitJob`, `deletion` and `reviewSource` hold `Job` snapshots that go stale. For example, `RemoveTransfers` computes "delete N completed files" from the snapshot (`Dialogs.tsx:389`), and `TorrentLimits` keeps showing a job after it has been removed. Store **ids** in one discriminated union and derive live jobs. |
| `busy: string` | `App.tsx:151, 223-235, 271-309` | **One global in-flight flag** for every single and batch action. It disables every row button (`disabled={!!busy}`, `App.tsx:696, 818, 835, 860, 1010`) and all queue keyboard shortcuts (`App.tsx:422`). Concurrent clicks are dropped silently (`App.tsx:225`). Replace with a `Set<string>` of pending ids plus one batch flag. |
| `snack` + `timer` | `App.tsx:152, 159, 184-188` | Fine. Move to `useToast`. |
| `removable` (declared twice) | `App.tsx:264` and the shadowing `412` | Two variables with the same name and different meanings. |
| `actionLabels` | `App.tsx:265-270` | Re-created every render. Make it a module constant. |
| `connection: string` | `downloads.ts:143` | Untyped string `'Connecting'|'Online'|'Offline'`. |
| `config` | `downloads.ts:148` | Changed by `Settings.saved` (`App.tsx:1194-1196`) and overwritten by the 30 s poll (`downloads.ts:198-202, 259`). Acceptable, but there are two writers. |

`useQueueSelection` (`queueSelection.ts:12-59`) is clean, but it runs O(N) work on **every progress event**: `selected = items.filter(...)` runs each render (`:15`), and the pruning effect builds a new `Set` of every visible id each time `items` changes (`:17-26`). `items` changes on every event (§3).

### 2.2 The `useEngine` data flow (`downloads.ts:139-268`)

- **Snapshot:** `refresh()` (`:164-182`) runs `GET /api/v1/downloads`, merges WebSocket changes buffered during the fetch (good: it avoids losing updates in flight), then calls `setJobs([...merged.values()])`. It runs at mount (`:257`), on every socket open (`:222`), **and every 5 s unconditionally** (`:258`).
- **Live messages:** `socket.onmessage` (`:226-247`):
  - `download.removed` → `setJobs(list => list.filter(...))`, an O(N) pass.
  - `download.progress` → `setJobs(list => list.some(...) ? list.map(...) : [updated, ...list])`, **two O(N) passes and a new array per message**. Unchanged jobs keep their identity (good), but the array identity always changes.
  - `stats.update` (sent by `broadcastStats`, `websocket/progress.ts:32-43`) is ignored. That is fine, because the backend never calls it.
- **System poll:** `/health`, `/system/info`, `/system/config` and `/system/tor/status` every 30 s (`:183-208, 259`).
- **Answer to "does every progress event replace the jobs array and re-render the entire list?":** **Yes.**
  - Every message produces a new `jobs` array.
  - That invalidates `items` (`useMemo` keyed on `jobs`, `App.tsx:239-257`).
  - `App` re-renders every row inline, with no `memo` boundary.
  - The re-render reaches `ActivityCards` (when open), `MediaStudio` (once visited, even while hidden) and `TransferPane`.
  - React 19 may coalesce several messages that land before its scheduler runs. Nothing guarantees it, so the worst case is **one full render per message**.

### 2.3 How often events arrive (backend evidence)

| Source | Cadence | Evidence |
|---|---|---|
| Concurrency | 5 transfers by default (`MAX_CONCURRENT`) | `download-manager.ts:64, 298-313` |
| yt-dlp (video) | up to 2.5 progress lines/s per transfer (`--progress-delta 0.4`), each one an `update()` | `transfer.ts:121-125, 175-190` |
| aria2 (HTTP segmented, torrents) | about 1 readout line/s per transfer (`--summary-interval=1`, `--show-console-readout=true`), each parsed into an `update()` | `transfer.ts:216-241, 247-252, 283` |
| curl (single connection) | 1/s (`setInterval` 1000) | `transfer.ts:356-366` |
| FFmpeg export (Media Studio) | every `progress=` block, about 2/s with FFmpeg's default stats period | `media-studio.ts:309, 331` |
| State transitions | queued, downloading, filename discovered, completed, thumbnail ready, and so on | `download-manager.ts:420, 455, 469, 584, 617, 661, 685, 765…` |

**Each update:**
- Copies the 60-sample `speedHistory` and `uploadHistory` arrays (`download-manager.ts:508-517`).
- Serializes the **entire `Download` object**, including both histories and `userAgent`, `referer`, `proxy` and `cookiesFromBrowser` (`websocket/progress.ts:18-30`). That is roughly 1.5–3 KB per message.
- Marks the state dirty (`download-manager.ts:1022-1025`).

There is **no server-side throttling or coalescing**. Five concurrent video downloads produce about 12 messages/s. A mix of five aria2/curl transfers produces about 5/s. Media Studio exports add about 2/s each.

---

## 3. Rendering cost at 1,000 and 10,000 transfers

### 3.1 Work done for every progress message (current code)

N is the total number of jobs and V is the number of visible items.

| Work | Cost | Evidence |
|---|---|---|
| `setJobs` updater (`some` + `map`) | 2N | `downloads.ts:241-245` |
| Filter `items`: builds `(filename + ' ' + url).toLowerCase()` for **every** job even when the query is empty, plus `kind()` regexes when a type filter is set | N string allocations | `App.tsx:241-248` |
| Sort `items` with `localeCompare` on ISO timestamps (no cached `Intl.Collator`) | V log V slow comparisons | `App.tsx:249-257` |
| `detailJob` lookups | up to 2V | `App.tsx:260` |
| `useQueueSelection`: `selected` filter plus the pruning effect's `Set` | 2V | `queueSelection.ts:15-26` |
| `torRequests`, `networkReading` (two filters and three reduces), `visibleActions` (three filters) | about 8N | `App.tsx:483-494`, `downloads.ts:87-97` |
| `viewCounts`: 6 views × filter | 6N | `App.tsx:498-500` |
| `typeCounts`: **`kind()` called twice per job**, up to five regexes each | up to 10N regex tests | `App.tsx:502`, `downloads.ts:106-114` |
| Each row: `rowNote()` → `diagnosis()` regexes (error rows), `diagnosis()` again ×2 in `title`s, `host(job.url)` (**`new URL()` per row**), `sizePair` → `size()` ×3, building **all six cell subtrees even for hidden columns**, about 8 closures per row | V × (URL parse + ~40 element allocations) | `App.tsx:81-89, 846-1043`, specifically `885` (`host`), `854-970` (`cells`) |
| `FileIcon` / `FilePreview` per row → `kind()` again | V regex sets | `FilePreview.tsx:17-24, 26-36` |
| Graphs panel (when open): 3 filters, `weeklyDownloads` (one `new Date()` per completed job), `networkReading` | about 5N plus N date parses | `Activity.tsx:326-342, 188-202` |
| Media Studio (after the first visit, **even when hidden**): `eligible` filter with `kind()`, `<select>` with one `<option>` per completed audio/video job | N regex sets plus up to N options | `MediaStudio.tsx:89-92, 338-358`, `App.tsx:1141-1155` |
| React reconciliation | V rows × about 30–40 elements | `App.tsx:846-1043` |

**DOM size** (counted from the JSX):
- A downloading row with all columns and icons is about 28–42 elements, including the lucide SVG children.
- 1,000 rows come to about 30–40k elements. 10,000 rows come to about **300–400k elements**, before layout, style recalculation and memory are considered.
- `loading="lazy"` only helps thumbnails (`FilePreview.tsx:47`). Thumbnails are off by default.

### 3.2 Estimated impact (unmeasured, so treat these as orders of magnitude)

| Queue size | JS derivation per message | Reconcile/commit per message | At 5–12 messages/s | 5 s snapshot poll |
|---|---|---|---|---|
| 1,000 | about 1–3 ms | about 10–30 ms | 5–35% of the main thread. Visible jank while scrolling and typing. | about 1–2 MB of JSON: parse plus a full re-render about 20–60 ms every 5 s |
| 10,000 | about 10–30 ms | about 100–400 ms | **Saturated (>100%)**. Input lag, frozen scrolling, and dropped toasts and menus. | about **10–20 MB** of JSON, because completed jobs keep their 60-sample `speedHistory` forever. Parse plus re-render about 0.3–1 s every 5 s. |

Backend at 10k:
- `flushState()` runs every second while anything is dirty, which is every second whenever any transfer is active.
- It writes `JSON.stringify(getAll(), null, 2)` for all records, including both histories (`download-manager.ts:207, 262-284`). Expect several MB per second of serialization and disk writes.
- `getAll()` also re-sorts with `new Date()` per comparison (`:971-975`), and it runs on every `GET /downloads` and every flush.

### 3.3 Recommendations: event batching and a job store

1. **Batch in the client.** Collect messages into a `Map<id, Job|null>` and flush **once per frame, or every 100–250 ms**, into one `setJobs` (or `store.apply(batch)`). Use `setTimeout` as a fallback, because `requestAnimationFrame` is throttled when the window is hidden. The map is bounded by the number of jobs, so it cannot grow without limit.
   ```ts
   const pending = new Map<string, Job | null>(); let timer = 0;
   const flush = () => { timer = 0; const batch = new Map(pending); pending.clear(); store.apply(batch); };
   socket.onmessage = (e) => { /* parse */ pending.set(id, job ?? null); timer ||= window.setTimeout(flush, 120); };
   ```
2. **Job store with selective subscription.** Keep `Map<string, Job>`, an ordered id list and a `version`. Rows and the inspector read their own job through `useSyncExternalStore(store.subscribe, () => store.get(id))`. The list only re-renders when **membership or sort keys** change. Progress-only updates re-render only the affected rows plus the cheap summary.
3. **Stop the 5 s full refresh while the socket is open.**
   - Refresh on (re)connect and when the window becomes visible again.
   - Otherwise fall back to every 30–60 s.
   - During refresh, **keep the previous object when it is unchanged** (compare an `updatedAt` or revision field from the engine, or do a shallow compare), so memoized rows survive.
   - Longer term, add `GET /downloads?since=<rev>` or a `download.batch` socket frame.
4. **One summary pass.** A single `summarize(jobs)` in `useMemo` should produce view counts, type counts, actionable counts per verb, network totals, Tor requests, overview metrics and weekly history buckets. That replaces about 25N separate passes. Cache `kind(job)` in a `WeakMap<Job,Category>`. Cache the lowercased search haystack the same way. Skip filtering when `query === ''`.
5. **Cheaper ordering.**
   - Compare `createdAt` with `<` instead of `localeCompare`.
   - Use one module-level `Intl.Collator` for names.
   - Re-sort only when membership or a sort key changes. Progress updates do not change createdAt, name or size order (size changes only on discovery and completion).
6. **Do not render hidden workspaces.**
   - Pass `MediaStudio` only what it needs: a memoized `eligible` list keyed on the completed-media signature, and the latest export job by id. Alternatively, subscribe it to the store.
   - Give it a searchable picker instead of an unbounded `<select>` (`MediaStudio.tsx:338-358`).
   - Feed `GraphsPanel` the summary object instead of `jobs`.
7. **Backend side** (pairs with 1–3):
   - Coalesce broadcasts per job, at most every 250 ms, plus immediate status transitions.
   - Send `{type:'download.batch', data:[…]}`.
   - Send **only the newest history sample** and let the client append, or omit the histories from list frames entirely and fetch them for the inspected job.
   - Strip `cookiesFromBrowser`, `userAgent`, `referer` and `proxy` from broadcast payloads.
   - Make `flushState` throttle to about every 5 s for progress-only changes, flush immediately on status changes, and stop pretty-printing.

### 3.4 Recommendations: virtualization compatible with the CSS-grid table

The current CSS already makes **fixed-height windowing** easy:
- `.job-row { height: var(--queue-row-height) }`, and `box-sizing: border-box` is global (`index.css`). The row stride is therefore exactly `layout.rowHeight`.
- The grid tracks come from a custom property on the scroll container (`QueueTable.tsx:48`, `--queue-tracks`). `.row { grid-template-columns: var(--queue-tracks) }` inherits it, so rows work regardless of where they sit in the DOM.
- The header is a sticky 28 px row (`App.css` `.table-head`), and `scroll-padding-top: 28px` is already set.
- The only variable-height mode is the `compact` layout under 640 px, which the desktop window cannot reach (§5-7).

Recommended approach: write it in-house (about 50 lines, no dependency). Use TanStack Virtual only if variable heights are ever needed.

```tsx
// QueueTable: header row, top spacer, visible rows, bottom spacer, inside .queue-scroll
const { start, end } = useWindow(scrollRef, items.length, layout.rowHeight, { header: 28, overscan: 10 });
<div style={{ height: start * rowHeight }} aria-hidden />
{items.slice(start, end).map((job, i) => <QueueRow key={job.id} id={job.id} index={start + i} … />)}
<div style={{ height: (items.length - end) * rowHeight }} aria-hidden />
```
- `useWindow` listens to `scroll` (passive) and uses a `ResizeObserver` on the scroll element. It keeps `{start,end}` in state and returns the same object when nothing changed.
- **The keyboard code must become index-based.** Today it queries a row's `.file-cell` and calls `scrollIntoView` (`App.tsx:453-459`, `173-179`). Those rows will not exist when off-screen. Add `scrollToIndex(i)` (set `scrollTop` to `i*rowHeight - header`, clamped), then focus after commit.
- Selection, range selection and ⌘A are already based on the `items` array (`queueSelection.ts:31-49`), so they keep working.
- Add `role="grid"`, `aria-rowcount={items.length + 1}` and `aria-rowindex` on each row, so assistive technology still knows the list size (see §4).
- **Use one delegated handler** (click, double-click, context menu, keydown) on `.queue-scroll` that resolves the job through `data-job` (already present at `App.tsx:979`). This removes about 8 closures per row and keeps `QueueRow` props stable for `memo`.
- `useLayoutEffect` already resets the scroll position on view and filter changes (`App.tsx:154-156`). Keep it.

### 3.5 How to measure

Demo mode (`95f0c47`) is the right harness: `?demo=1000` and `?demo=10000` (`demo.ts:224-229`). It understates the real cost, though. It emits **one batched array per second** for all downloading jobs (`demo.ts:239-262`), while the engine sends **one message per job per update**. Add a `&storm=1` option that sends per-job updates at engine cadence (5 jobs × 2.5–10/s) through the same `setJobs` path, so the per-message cost is exercised.

Measure each of these before and after the changes:
- React Profiler commit time per update
- Performance panel main-thread busy % over 30 s
- Input latency while typing in search
- `document.querySelectorAll('*').length`
- JS heap size

---

## 4. Accessibility

| # | Issue | Evidence | Recommendation |
|---|---|---|---|
| A1 | The queue has **no table semantics**. Rows are plain `div`s inside a `role="region"`. There is no `grid`, `row`, `columnheader` or `gridcell`, so screen readers hear a flat list of buttons with no column association. | `QueueTable.tsx:40-50`, `App.tsx:970-1042` | Use `role="grid"` with `aria-multiselectable`, `role="row"` with `aria-selected` and `aria-rowindex`, `role="columnheader"` on the header cells and `gridcell` on the cells. This is required anyway once rows are virtualized. |
| A2 | **Tab order explodes.** Each row adds 2–4 tab stops (the name button plus 1–3 icon buttons), so 10k rows mean 20–40k tab stops. Arrow keys work only through a window-level handler. | `App.tsx:875-914, 1006-1041, 440-460` | Use a roving `tabIndex`: only the current row's cell is tabbable, Left/Right moves into the row actions, and Tab leaves the grid. |
| A3 | **Focus is lost after inspecting.** Activating a row with the keyboard moves focus into the inspector (`App.tsx:173-179`, `e.detail === 0` at `879`). Arrow keys are then ignored inside `.transfer-pane` (`436`). Esc closes the pane and focuses the **dock button**, not the row (`180-183`). | `App.tsx:173-183, 427-433` | Return focus to the row that opened the pane. Consider *not* moving focus on Enter; announce the change instead. |
| A4 | **No live announcements** for completion, failure or engine disconnects. The toast (`role="status"`) appears only for the user's own actions. "Engine offline" is plain text. | `App.tsx:1201-1205, 1287` | Add one polite live region, throttled (for example "Blender.dmg completed", "2 transfers failed"), plus an assertive notice when the engine goes offline. |
| A5 | Tabs are built as `aria-pressed` toggle groups: inspector Activity/Details, Appearance and layout tabs, chart tabs and Media Studio tools. Media Studio puts `aria-label` on a role-less `div`, which is ignored. | `TransferPane.tsx:277-283`, `LayoutDialog.tsx:140-146`, `Activity.tsx:393-400`, `MediaStudio.tsx:285-300` | Use `tablist`/`tab`/`tabpanel` with arrow-key movement, or keep the toggle buttons but label the panels. |
| A6 | The progress bar has no `progressbar` role. The visible "53%" text helps, but the bar itself is unlabeled. | `App.tsx:941-947` | Add `role="progressbar"` with `aria-valuenow`, or hide the bar from assistive technology and rely on the text. |
| A7 | `aria-label` on generic `span`s is prohibited in ARIA 1.2 and ignored by many readers. The speed cell is labeled "Transfer speed" on **every** row, and the status bar rates are labeled the same way. | `App.tsx:947, 1234, 1240` | Use visually hidden text instead. |
| A8 | The dock button's `aria-label="Expand activity pane"` replaces its visible content (the filename and status). | `App.tsx:1108-1135` | Drop the `aria-label` or include the filename in it. |
| A9 | **Contrast.** `--faint` text fails WCAG AA 4.5:1 in every theme: Obsidian 3.07:1, Graphite 3.18:1, Light **2.53:1**. It is used for the ⌘K hint and the "—" placeholder in empty cells. Control borders (`--line`) are about 1.28:1 against the background in all themes, below the 3:1 non-text minimum (WCAG 1.4.11), for dialog inputs and selects. | `index.css:67, 99, 131`; `App.css:127, 741, 1303-1312` | Raise `--faint` to at least 4.5:1, or use it only for decoration. Give form controls a `--line-strong`-class border that reaches 3:1. |
| A10 | Small text: 18 rules at 11 px or below (table header 11 px, kbd 10.5 px). | `App.css` | Keep it at or above 11 px. Make sure the list font slider (`listFontRange` 11–17) scales the header too. |
| A11 | **Clicking the modal backdrop closes it** (see bug §5-1). That is a focus and data hazard for keyboard and switch users. | `Dialogs.tsx:41-47` | Close on backdrop only for read-only dialogs. |
| A12 | Every dialog uses the fixed `id="modal-heading"`. If two ever coexist, the ids collide. | `Dialogs.tsx:36, 51` | Use `useId()`. |
| A13 | Missing keyboard paths: no ⌘, (Settings), no ⌘1/⌘2 to switch workspaces, no Space to pause or resume the focused row, no Enter/⌘O to open, no ⌘⌫ to remove the focused row (Delete works **only** in selection mode, `App.tsx:471`), no Shift+Arrow range selection. | `App.tsx:201-222, 421-480` | Add them together with a native menu bar (see the inventory). |
| A14 | Done well: global `:focus-visible` ring (`index.css`); `ResizeHandle` is a focusable `separator` with value and arrow, Shift, Home, End and Enter support (`ResizeHandle.tsx:35-79`); `TransferMenu` is a `menu`/`menuitem` with arrows, Home/End, Esc/Tab and focus restore (`TransferMenu.tsx:21-66`); `prefers-reduced-motion` disables transitions (`index.css`); there are `forced-colors` affordances for the resize handles. | | Keep. |

---

## 5. Correctness bugs

Severity: **H** = data loss or a broken feature, **M** = user-visible wrong behavior, **L** = minor or edge case.

| # | Sev | Location | Bug | Suggested fix |
|---|---|---|---|---|
| 1 | M | `Dialogs.tsx:41-47` | Clicking the backdrop calls `onClose()` on **every** dialog, including New download and Engine settings, and throws away pasted links. A text-selection drag that starts in the textarea and ends outside the dialog also closes it, because the browser dispatches `click` to the `<dialog>` with outside coordinates. | Close on backdrop only when the pointerdown *also* started on the backdrop, and never for forms with unsaved input. |
| 2 | M | `App.tsx:352-359` vs `TransferPane.tsx:223-250` | Two actions named **"Download again"** do different things. The context menu calls `POST /:id/retry`, which on a completed job **resets the existing record** (clears `outputPath`, `completedAt` and the thumbnail; `download-manager.ts:929-955`). The history entry is lost and the old file stays on disk, unreferenced. The inspector button creates a **new** record with `force:true`. | Pick one behavior. A new record with `force` is safer. Route the menu through the same function. |
| 3 | L | `TransferPane.tsx:229-241` | "Download again" for a signed-in source cannot reuse the browser session. The engine deletes the session cookies on completion (`download-manager.ts:583`), so the repeat download is likely to get a 403. | Say so in the UI, or offer "Send again from the browser". |
| 4 | M | `App.tsx:260, 1091-1092` | With no explicit selection, the inspector follows `items.find(isActive) ?? items[0]`. When that job finishes, the pane switches to another job, and the `key={detailJob.id}` remount loses the log scroll position and polling state. | Pin `detail` to the first job shown, or show "No transfer selected". |
| 5 | M | `App.tsx:151, 223-235, 422` and `api.ts:30-41` | A single global `busy` blocks all row buttons, batch actions and queue shortcuts while **any** request is in flight. A second action is dropped silently (`if (busy) return false`). `request()` has **no timeout**, so if the engine hangs, the queue stays disabled indefinitely. | Track pending ids, add `AbortSignal.timeout(15000)` (inspect excepted), and show feedback when an action is ignored. |
| 6 | M | `queueSelection.ts:17-26` | Selected ids that a search or filter hides are **removed from the selection permanently**. Clearing the search does not bring them back. If the visible list becomes empty (for example while typing a query), selection mode exits entirely (`:21`). | Keep hidden selections, scope bulk actions to the visible ones explicitly, and do not exit selection mode on an empty result. |
| 7 | L | `App.tsx:107-108`, `LayoutDialog.tsx` "Stack metrics on small screens", `App.tsx:642` (`compact={viewport.width <= 640}`) vs `desktop/src-tauri/tauri.conf.json` `minWidth: 900` | The narrow and compact paths, and the **setting that controls them, can never take effect** in the desktop window, whose minimum width is 900 px and which has no zoom hotkeys. That is a non-functional control. | Remove the setting, or tie it to a real breakpoint such as a narrow inspector split. |
| 8 | L | `MediaStudio.tsx:163-171` | The playback URL is built with `folder + '/'` and `split('/')`. Windows backslash paths never match, so preview playback is silently unavailable on Windows. | Get a relative path from the engine, or normalize separators. |
| 9 | L | `api.ts:20-27, 30-41` | `request()` always calls `res.json()`. A non-JSON body (an empty 204 or an HTML 502) surfaces as "Unexpected end of JSON input". `importTorrent` reads `data.error \|\| data.message`, the opposite order to `request()`, so Fastify framework errors show their generic name (for example "Payload Too Large"). | Share one response parser that accepts either envelope and falls back to the status text. |
| 10 | L | `Dialogs.tsx:449-451` | The Settings dialog shows MB limits as large K values: `limitBps 524288000` appears as `512000K`. The upload-limit validator rejects decimals such as `1.5M` (`routes/system.ts:131`), but the download limit accepts them (`download-manager.ts:637`). | Format the limit in the largest whole unit and align both validators. |
| 11 | L | `Dialogs.tsx:240-256` | "Review each link" keeps the remaining links only in dialog state. Cancelling midway discards them silently. | Warn before closing, or add the rest automatically. |
| 12 | L | `App.tsx:228, 357, 363, 379, 404, 1013`, `Dialogs.tsx:577`, `TransferPane.tsx:227` | Ids are concatenated into URL paths without `encodeURIComponent`, unlike `TransferPane.tsx:107`. The ids are UUIDs today, so this is latent. | Encode consistently through a helper (`api.downloads.pause(id)`). |
| 13 | L | `App.css:1303-1305` | A selector list ends with a bare `select {`, so the dialog input styling (`width:100%`, padding, border) **leaks to every `<select>` in the app** and has to be overridden elsewhere. | Scope it as `.modal select`. |
| 14 | L | `backend/src/index.ts:74` vs `desktop/src-tauri/tauri.conf.json` (2.3.5) | `/health` reports `version: '2.3.0'`. The extension manifest and the root `package.json` also say 2.3.0. | Use one version source. |

Found outside the frontend (affect the feature matrix; details in `FEATURE_INVENTORY.md`):

| # | Sev | Location | Bug |
|---|---|---|---|
| 15 | **H** | `backend/src/cli/commands/torrents.ts:5`, `cli/commands/status.ts:253` vs `routes/torrents.ts:6-9, 28` | The CLI posts `{ url }` to `/api/v1/torrents/add`, but the route requires `magnet`. `addSchema.parse` throws, so the request fails with a 500. **`kelex torrent <url>` always fails.** The dashboard's `t` hotkey swallows the error. |
| 16 | **H** | `cli/commands/downloads.ts:191-193`, `:145` → `routes/downloads.ts:258-263, 215-223` → `download-manager.ts:889` (`files = 'all'` default) | `kelex remove <id>` and `kelex clear <status>` **delete files from disk by default**, while the desktop dialog promises "Files on disk are kept by default" (`Dialogs.tsx:402`). This is a data-loss risk. |
| 17 | M | `cli/commands/youtube.ts:80` | The CLI prints a hard-coded "Available Qualities: 1080p · 720p · 480p · audio (mp3) · best" regardless of the source. The `youtube download` command exposes no quality or format options (`cli/index.ts:163-170`). |

---

## 6. API contract consistency (`frontend/src/api.ts` and call sites vs `backend/src/routes`)

### 6.1 Every call the frontend makes

| Frontend call | Route | Status |
|---|---|---|
| `GET /downloads` (`downloads.ts:168`) | `routes/downloads.ts:42` | OK. It also returns `stats`, which the UI ignores. It returns **all** jobs with no paging. |
| `POST /downloads` (`Dialogs.tsx:162`, `TransferPane.tsx:229`) | `:109-156` | OK. The response shape **varies**: a single `Download` (201), `{duplicate, download}` (200), or `{success,count,skippedDuplicates,downloads}` for a batch. The client handles all three (`Dialogs.tsx:182`). |
| `POST /downloads/inspect` (`Dialogs.tsx:117`) | `:55-92` | OK. Errors are 400 or 422 with `{error}`. |
| `POST /downloads/batch` (`App.tsx:280`) | `:170-212` | OK. The client chunks by 250 to match `max(250)`. |
| `POST /downloads/pause-all`, `/resume-all` (`App.tsx:753-758`) | `:165, 232` | OK. |
| `POST /downloads/:id/{pause,resume,retry}` (`App.tsx:379, 1013`) | `:237-270` | OK. An unknown id returns **400** "Cannot pause download" (via `httpErrors.badRequest`), not 404. |
| `POST /downloads/:id/prioritize` (`App.tsx:363`) | `:158-163` | OK (409 on a state error). |
| `GET /downloads/:id/logs` (`App.tsx:404`, `TransferPane.tsx:106`) | `:226-230` | OK. |
| `PATCH /downloads/:id/limits` (`Dialogs.tsx:577`) | `:46-53` | OK. Sends bytes/s integers or `null`. |
| `POST /torrents/import?filename=` with `application/x-bittorrent` (`api.ts:20-27`) | `routes/torrents.ts:15-26` | OK. |
| `GET /health` (`downloads.ts:184`) | `index.ts:75-76` | OK. The version is wrong (§5-14). |
| `GET /system/info`, `/system/config`, `/system/tor/status` (`downloads.ts:193-207`) | `routes/system.ts:45, 90, 85` | OK. `/system/config` also exposes `port`, `host`, `nodeEnv` and `defaultBrowser`, which are unused. |
| `POST /system/speed-limit` (`Dialogs.tsx:461`) | `routes/system.ts:128-142` | OK. `limit` is **required** even when only `uploadLimit` or `highThroughput` changes. |
| `POST /system/extractor/update` (`Dialogs.tsx:499`) | `routes/system.ts:43` | OK. |
| `GET /convert/formats`, `POST /convert/source`, `POST /convert/source/download`, `GET /convert/source/:id/frame`, `DELETE /convert/source/:id`, `POST /convert` (`MediaStudio.tsx`) | `routes/converter.ts:66-140` | OK. |
| `GET /files/stream/*` (`MediaStudio.tsx:164`), `GET /files/thumbnail/:id` (`FilePreview.tsx:33`) | `routes/files.ts:77, 114` | OK. |
| WebSocket `/ws/progress` (`downloads.ts:218`) | `index.ts:59-61`, `websocket/progress.ts` | OK. `stats.update` is defined but never sent. |
| Tauri `backend_url`, `reveal_download`, `show_extension` | `desktop/src-tauri/src/main.rs:49, 271, 293` | OK. |

No frontend call targets a missing route.

### 6.2 Contract inconsistencies to fix

1. **Two error envelopes.**
   - Custom `{error}`: inspect, batch, limits, torrent import, and the RSS/settings handlers.
   - Fastify-sensible `{statusCode, error:'Bad Request', message}`: pause, resume, retry, cancel, speed-limit, convert, prioritize.
   - Clients read them in different orders: `api.ts:39` uses `message||error`, `api.ts:25` uses `error||message`, and `extension/engine.js:56` uses `message||error`.
   - Standardize on `{error: {code, message}}`.
2. **Status codes.** Unknown ids return 400 from pause, resume and retry but 404 from cancel and DELETE. Invalid state returns 409 from prioritize but 400 elsewhere.
3. **Units.**
   - `speed` and `uploadSpeed` are **MiB/s floats** (`transfer.ts:188, 229, 239, 360`).
   - `size` and `downloaded` are bytes.
   - Torrent limits are bytes/s integers.
   - The global limit is a **string** in requests (`"500K"`, with **M** as the default unit when none is given, `download-manager.ts:642`) and `limitBps` in responses.
   - `uploadLimit` is a string `"1K"`/`"0"`.
   - Recommend bytes/s numbers everywhere and formatting only at the edges.
4. **`eta` carries two meanings.** It holds both a phase (`'Queued'`, `'Connecting'`, `'Paused'`, `'Retrying'`, `'Done'`, `'Interrupted'`, `'Encoding'`, `'—'`) and an estimate (`'466s'`, `'7m46s'`). The UI branches on the string (`App.tsx:921-925`, `downloads.ts:73-86`), and the inspector shows the raw value (`TransferPane.tsx:346`). Split it into `phase` and a numeric `etaSeconds`.
5. **Type drift.**
   - Backend `Download.speedHistory: number[]` is required; the frontend has it optional.
   - The frontend `Job` lacks `priority`, `seedTime`, `detectMedia`, `mediaTemplate`, `discoverFilename` and `mediaTitle`.
   - There is no shared type package. Generate the frontend types from the zod schemas, or move `Download` to a shared `types` module.
6. **Payload weight.** The list and socket frames carry 120 history samples plus browser context (`userAgent`, `referer`, `proxy`, `cookiesFromBrowser`) for every job (§3.3-7).
7. **No paging or deltas.** `GET /downloads` is all-or-nothing. Add `?since=` or revision fields before 10k-scale work.

### 6.3 Noticed in passing (for the security audit; not verified in depth)

- `routes/youtube.ts:16-27`: the `url` query value goes straight to `yt-dlp` arguments **without `--`**, so a value starting with `-` is parsed as an option. The search route prefixes `ytsearch10:`, which makes it safe. `transfer.ts` correctly uses `'--'`.
- `routes/converter.ts:118-135` with `media-studio.ts:58`: `POST /convert` accepts an arbitrary `inputPath`, so any allowed origin can transcode any local file into `~/kelex-downloads/converted`.
- `index.ts:29-41`: allowed origins include **any** `http://localhost:*` page, which means any local development server can drive the engine.
- `routes/files.ts:77-112`: `/files/stream/*` uses `stat`, which follows symlinks. A symlink inside the download directory can expose files outside it.
- `services/credentials.ts`: site passwords are stored in plaintext JSON, and `source-info.ts:58` passes them as `yt-dlp` argv values, visible in `ps`.
- `desktop/src-tauri/tauri.conf.json`: `"csp": null`.

---

## 7. Test coverage gaps (frontend)

- The only frontend test is `frontend/test/layout-model.test.ts` (layout migration).
- `queueSelection`, `downloads.ts` (`kind`, `remaining`, `diagnosis`, `networkReading`), the `useEngine` merge and buffer logic, the context-menu builder and the `AddDownload` payload builder are all pure enough for Node tests once extracted (§1.2).
- Recommended first tests:
  - `useEngine` merge: a socket update arriving during a refresh survives.
  - Batching flush ordering.
  - Selection pruning (§5-6).
  - `menuActions` eligibility per status.
  - Windowing range math.
