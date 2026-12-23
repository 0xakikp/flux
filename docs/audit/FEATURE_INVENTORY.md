# KELEX feature inventory: baseline matrix

- **Baseline:** commit `7e922ae` on `feat/kelex-next` (2026-12-24). Backend, CLI and desktop entries describe the **committed** files. Large uncommitted edits to `backend/`, `desktop/` and the CLI (apparently a rebrand) were in progress while this was written; they are not reflected here.
- **Sources:** `frontend/src/*`, `desktop/src-tauri/{src/main.rs,tauri.conf.json}`, `backend/src/{index.ts,routes/*,websocket/*,services/*,cli/*}`, `extension/*`.
- **Status legend:** ✅ works as described · ⚠️ works with a caveat (see Gaps) · ❌ broken · — not offered on that surface.
- Everything is described from source reading. Nothing was run.

---

## 1. Desktop app (Tauri 2 + React)

### 1.1 Shell, top bar and status bar (`App.tsx`)

| Feature | What it does | Where | Status / gaps |
|---|---|---|---|
| Workspace switch | Toggles Downloads and Media Studio. Media Studio mounts on first visit and stays mounted. | `App.tsx:543-555`, `1139-1155` | ✅ No keyboard shortcut (⌘1/⌘2). |
| Search | Filters by filename and URL, case-insensitive. ⌘K / Ctrl K focuses it and switches to Downloads. Clear (×) button. Esc blurs and focuses the current view tab. | `App.tsx:557-593`, `205-209` | ✅ Downloads only. No search inside Media Studio's picker. |
| New download button | Opens the New download dialog. Also ⌘N / Ctrl N. | `App.tsx:594-603`, `210-213` | ✅ |
| Appearance and layout button | Opens the layout dialog (§1.7.6). | `App.tsx:604-611` | ✅ |
| Browser extension button | Opens the install instructions (§1.7.4). | `App.tsx:612-618` | ✅ |
| Settings button | Opens Engine settings (§1.7.3). | `App.tsx:618-621` | ✅ No ⌘, shortcut. |
| macOS overlay title bar | Transparent title bar with drag regions on the top bar, and traffic lights at (12, 21). | `App.tsx:534-541`, `tauri.conf.json` | ✅ macOS only. |
| Legacy engine notice | Banner shown when the connected engine is older (no `sourceInspection` in `/health`). | `App.tsx:627-632`, `downloads.ts:184-191` | ✅ |
| Status bar: engine state | Dot plus "Engine online / offline / connecting". | `App.tsx:1202-1205` | ✅ Not announced to assistive technology. |
| Status bar: Tor | "Tor reachable/offline/unknown · N requested". Clicking opens Settings. Can be hidden. | `App.tsx:1206-1220` | ✅ This is a TCP probe of the configured SOCKS port, not a real Tor check. |
| Status bar: download folder | Shows the download directory. Can be hidden. | `App.tsx:1221-1226` | ✅ Read-only. Cannot be changed anywhere in the UI. |
| Status bar: "Demo data" badge | Visible in demo mode only. | `App.tsx:1227-1231` | ✅ dev |
| Status bar: total ↓ / ↑ speed | Sum of active download speeds, plus torrent upload when torrents are active. | `App.tsx:1233-1244`, `downloads.ts:87-97` | ✅ |
| Status bar: free disk | Free space plus a usage track for the download volume. Can be hidden. | `App.tsx:1245-1261` | ✅ |
| Status bar: Graphs toggle | Shows or hides the graphs panel (§1.5). | `App.tsx:1262-1274` | ✅ Downloads only. |
| Toast | Transient message (4.5 s) with a dismiss button. | `App.tsx:184-188`, `1286-1293` | ✅ |
| Boot error screen | Shown when engine discovery fails at launch. "Try again" button. | `main.tsx:17-30` | ✅ |
| Themes | System (follows macOS: Obsidian or Light), Obsidian, Graphite, Light. Stored under `flux.theme`, falling back to the legacy `kelex.theme`. | `theme.ts`, `index.css` | ✅ New in `7e922ae`. `--faint` text fails AA contrast (see the audit, A9). |
| Demo mode (dev builds only) | `?demo`, `?demo=1000`, `?demo=empty`, `?demo=offline`, `&live=0`. In-memory queue. Actions work against it. | `demo.ts` | ✅ Emits batched updates, not per-job ones (see audit §3.5). |

### 1.2 Downloads: queue toolbar, filters and selection

| Feature | What it does | Where | Status / gaps |
|---|---|---|---|
| View tabs | All, Active (downloading, converting, seeding), Queued, Paused, Completed, Failed, each with a count. Failed is highlighted when non-zero. Counts follow the file-type filter. | `App.tsx:646-660`, `downloads.ts:53-64` | ✅ No Seeding or Converting view of its own. |
| View picker (select) | The same views as a `<select>`, for narrow layouts (CSS-controlled). | `App.tsx:659-673` | ⚠️ Effectively unreachable at the desktop minimum width. |
| File-type picker | All types, Videos, Audio, Images, Documents, Archives, Torrents, Other files, each with a count. | `App.tsx:674-686`, `downloads.ts:54-55, 106-114` | ✅ The classification is extension-based (`kind()`). |
| Bulk actions (normal mode) | "Pause all / Resume all" (whole queue via `/pause-all`, `/resume-all`) or "Pause visible / Resume visible" (batch over visible eligible items), plus "Retry failed". | `App.tsx:737-767` | ✅ |
| Filter and sort panel | Status (All statuses + 7 statuses), Sort (Newest first, Oldest first, File name, Largest first). Esc closes it. | `App.tsx:768-805` (toggle), `780-805` (panel) | ✅ Sort direction is fixed per option. No sort by clicking a column header. |
| Selection mode | "Select" button in the Name header. Per-row checkboxes. "Select all visible" checkbox (with indeterminate state). ⌘/Ctrl-click toggles. Shift-click extends a range. ⌘A / Ctrl A selects all. Esc leaves. | `App.tsx:815-845`, `501-512`, `463-470`; `queueSelection.ts` | ⚠️ Searching drops hidden selections (audit §5-6). |
| Selection toolbar | "N selected", then Pause / Resume / Retry (each counting eligible items), Copy links, Remove, Done. | `App.tsx:687-735` | ✅ |
| Batch engine calls | Chunks of 250 ids to `/downloads/batch`. Reports "N paused · M skipped · reason". | `App.tsx:271-309` | ✅ |

### 1.3 Downloads: the queue table

| Feature | What it does | Where | Status / gaps |
|---|---|---|---|
| Columns | Name, Size (received / total), Progress (bar + %), Status (dot + label, with "Retrying" for scheduled retries), Speed (↓, plus ↑ for torrents), Time left (ETA formatted as `1h 2m` / `7m 46s` / `42s`). | `App.tsx:854-970`; `layout-model.ts:10-17` | ✅ |
| Name cell | File-type icon or thumbnail, filename (tooltip shows the host), a note (error diagnosis, torrent "seeds · est. leechers · connections", or "Media Studio" for exports), and a compact stats line. | `App.tsx:855-916`, `81-89` | ✅ |
| Column order, visibility and width | Order and visibility are set in the layout dialog. Widths come from draggable dividers (keyboard: arrows, Shift for larger steps, Home/End, Enter or double-click to reset). | `QueueTable.tsx`, `ResizeHandle.tsx`, `layout.ts:47-104` | ✅ Name cannot be hidden. |
| Row actions | Pause / Resume / Retry, Show in folder (completed, desktop), More actions (…). Visible on hover, focus, inspection or selection. | `App.tsx:1006-1041`, `App.css` `.row-actions` | ✅ |
| Row click | Inspect in the pane. When the pane is closed, this reopens it. | `App.tsx:980-984`, `873-881` | ✅ |
| Row double-click | Reveal the completed file in Finder / Explorer / file manager. | `App.tsx:985-989` | ✅ Desktop only. |
| Context menu | Right-click, the ContextMenu key or Shift+F10 opens the transfer menu (§1.3.1). | `App.tsx:990-1003` | ✅ |
| Empty states | "Your queue is ready" → "Add a download". "No matching transfers" → "Clear filters". "No <type> yet". "No <view> transfers". | `App.tsx:1045-1087` | ✅ |
| Thumbnails | Engine-generated JPEG thumbnails for completed videos and images (FFmpeg), optional. | `FilePreview.tsx`, `routes/files.ts:114-120`, `download-manager.ts:693-777` | ✅ Off by default. |
| Virtualization | — | — | ❌ Not implemented. Every row renders (audit §3). |

#### 1.3.1 Transfer context menu (`App.tsx:327-419`, `TransferMenu.tsx`)

| Item | Shown when | Action |
|---|---|---|
| Show activity / Show details | single target | Opens the inspector on that tab. |
| Review download… / Choose quality… | single target, type `http` / `youtube` | Opens New download prefilled with the URL (YouTube mode for videos). |
| Open in Media Studio | single target, completed, Audio or Videos | Switches to Media Studio with that file loaded. |
| Torrent limits… | single target, torrent or magnet | Opens the Torrent limits dialog. |
| Download again | single target, completed, not an export | `POST /:id/retry`. ⚠️ Resets the existing record; behaves differently from the inspector's button (audit §5-2). |
| Download next | single target, queued | `POST /:id/prioritize` (moves it to the front, priority `highest`). |
| Show in folder | single target, completed, desktop | Tauri `reveal_download`. |
| Pause / Resume / Retry (N) | any eligible target. With a multi-selection, the menu applies to the selection. | Single call or batch. |
| Copy source link(s) | always | Clipboard. |
| Copy file path | single target, completed, has a path | Clipboard. |
| Copy error | single target, has an error | Clipboard. |
| Copy activity log | single target | Fetches `/logs`, then clipboard. |
| Remove… / Remove selected… | any target not currently converting | Opens the Remove dialog. |

Keyboard: ↑/↓, Home/End, Esc or Tab close it, and focus returns to the trigger (`TransferMenu.tsx:48-66`). There is no typeahead.

### 1.4 Inspector pane and dock (`TransferPane.tsx`, `App.tsx:1089-1137`)

| Feature | What it does | Status / gaps |
|---|---|---|
| Collapsed dock | "Details · filename · status" bar. Click to expand. | ✅ |
| Header | Icon, filename, status, Activity/Details toggle, collapse button (Esc). | ✅ |
| Resizing | Pane height via the top handle (108 px to 52% of the window). The speed/log split via the middle handle (18–72%). | ✅ Persisted. |
| Activity tab: speed history | Sparkline of the last 60 down and up samples, with the current rates, the peak and the reading count. Shows a "Received" progress block when there are no samples. | ✅ |
| Activity tab: engine log | Last 200 engine lines for the job. Polls every 1.5 s while running. Follows the tail unless scrolled up. Shows completion time when no log exists. | ✅ The log lives in memory on the engine, so it is lost when the engine restarts. |
| Details tab | Error diagnosis; image or video preview for completed items; a grid with Source, Type, Selected stream, Output format, Transferred, Speed, ETA (raw engine value), Connections and Route (Direct/Proxy/Tor); torrent fields (Connected seeds, Download limit, Upload limit, Connected peers/servers, Estimated leechers, Upload speed); read-only Source URL (or Magnet link) and Save location. | ✅ The ETA is unformatted. |
| Details actions | Remove; Download again (new record with `force:true`, except imported torrents, which retry); Show in folder. | ⚠️ Browser session cookies are not re-sent on Download again. |
| Auto-follow | With nothing selected, the pane shows the first active item. | ⚠️ It switches unexpectedly (audit §5-4). |

### 1.5 Graphs panel (`Activity.tsx`, `ChartPicker.tsx`)

| Card | What it does | Status / gaps |
|---|---|---|
| Network activity | Live 60 s trace of total ↓ (and ↑ for torrents), or reported connections (Speed/Connections switch), plus peak and freeze/resume. Sampled every second in the client. | ✅ History resets when the panel is closed (it mounts only while open). |
| Transfer overview | Active, Completed and Failed counts. Each is a button that opens that view. Stacked meter including queued/paused. | ✅ |
| History | Completed downloads per day for the last 7 days (excluding exports). | ✅ Computed from `completedAt` in memory. No longer ranges. |
| Storage | Free space, % used, total for the download volume. | ✅ The `/system/storage/breakdown` data (by media type) is not shown here. |
| Panel controls | Close; chart picker (show or hide each card, Show all, Hide all); dividers between cards; chart-height handle; becomes tabs when the cards don't fit. | ✅ |

### 1.6 Media Studio (`MediaStudio.tsx`; engine in `routes/converter.ts`, `services/media-studio.ts`)

| Feature | What it does | Status / gaps |
|---|---|---|
| Shorts & Reels | Opens New download in video mode, titled "Download a Short or Reel". | ✅ It is the same downloader, with a different title. |
| Tools | Convert, Audio cutter, Reframe. | ✅ |
| Source: choose or drop a file | Uploads the whole file to the engine's temp folder (`POST /convert/source`, octet-stream), then probes it with ffprobe. | ⚠️ Large files are copied in full with no progress shown. The desktop app could pass a path instead. |
| Source: from downloads | Picker listing completed audio and video downloads (`POST /convert/source/download`). | ⚠️ Unbounded `<select>` with no search. |
| Source info | Duration, dimensions, video and audio codec. | ✅ |
| Preview | Video player (via `/files/stream/*` for files inside the download folder; blob URL for uploads), audio player, or a still frame (`GET /convert/source/:id/frame?at=`). | ⚠️ No playback for files outside the download folder, or on Windows paths. |
| Convert | Choose an output format and quality. | ✅ |
| Audio cutter | Start and End in seconds; selection length; "Play selection" auditions the range. Audio formats only. | ⚠️ Numbers only. No waveform or scrubbing handles. |
| Reframe | Aspect ratio (9:16, 4:5, 1:1, 16:9, 4:3, 3:2, 2:3), Zoom 1–4×, horizontal and vertical position (sliders or drag the crop frame), preview-frame scrubber, output size readout, Reset framing. Video formats only. | ✅ |
| Output formats | Built from the FFmpeg encoder catalog. Video: mp4, mov, mkv, webm, avi, ts. Audio: mp3, m4a, aac, wav, flac, ogg, opus, aiff. Filtered by tool and by the streams the source has. | ✅ Needs FFmpeg with the right encoders. |
| Quality | Standard, High or Compact. Lossless (fixed) for wav, flac and aiff. | ✅ |
| Destination | `<downloadDir>/converted` (fixed). | ⚠️ Not configurable. |
| Export | `POST /convert` creates a `convert` job that appears in the Downloads queue with progress. A result link ("Encoding / Saved / Export failed · name") jumps to it. | ✅ Exports cannot be paused (by design). An interrupted export is marked failed on restart. |
| Layout | Resizable source/settings split (persisted). Full-width and side-margin options in the layout dialog. | ✅ |

### 1.7 Dialogs (`Dialogs.tsx`, `LayoutDialog.tsx`)

All dialogs use the native `<dialog>` element. Esc closes them. ⚠️ A backdrop click also closes them, including forms (audit §5-1).

#### 1.7.1 New download (`AddDownload`, `Dialogs.tsx:71-374`)
- **Download links:** textarea, one link per line (HTTP, HTTPS or magnet). "Review each link before adding" steps through multiple links one at a time.
- **Download type:**
  - Detect automatically
  - Video page or stream (yt-dlp)
  - Direct file
  - Torrent link
  - Torrent file from device (≤ 8 MB, via `/torrents/import`; disabled on older engines)
- **Live source inspection:** single HTTP(S) link, 300 ms debounce, `POST /downloads/inspect`. Shows the title, plus duration (video) or size (file). On failure, "Check again" appears and the submit button reads "Add with automatic detection".
- **Video quality:** Best available, the per-format list from the source, or Audio only.
- **Media output:** Original / MP4 / MKV / WEBM, or for audio MP3 / M4A / FLAC / WAV.
- **Route through Tor:** checkbox with the live Tor status. Submitting is blocked while Tor is offline.
- **Results:** "Added", "Already in your queue" (duplicate detection), or "N added · M already queued" for multi-link batches.
- **Gaps:**
  - No filename override.
  - No destination or category choice.
  - No priority.
  - No proxy or cookies-from-browser setting.
  - No start-paused or scheduling option.
  - No seed-time option for torrents.
  - All of these exist in the API (see §2.1).

#### 1.7.2 Remove transfers (`RemoveTransfers`, `Dialogs.tsx:376-438`)
- Shows the count, and warns when active downloads will stop.
- Checkbox "Also permanently delete N completed files from disk". It is off by default.
- Partial transfers' temporary files are never removed from this dialog. The engine's `keep` mode is used unless deletion is ticked, and deletion applies to completed files only.

#### 1.7.3 Engine settings (`Settings`, `Dialogs.tsx:440-526`)
- **Download folder:** read-only. ⚠️ It can only be changed with the `DOWNLOAD_DIR` environment variable.
- **Speed limit per transfer:** `500K`, `2M` or `off`. A bare number means MB.
- **Torrent upload limit per transfer:** `1K` by default; `off` maps to `0`.
- **Bandwidth mode:** Maximize throughput (up to 16 connections or 8 fragments) or Balanced.
- **Video extractor:** "Check for updates" (`POST /system/extractor/update`).
- **Tor proxy:** status (read-only).
- **Gaps:** no setting for concurrency (`MAX_CONCURRENT`), retries, Tor proxy address, default browser for cookies, seed time, notifications, launch at login, or update checks. They are all environment variables only (§2.3).

#### 1.7.4 Browser extension (`Integration`, `Dialogs.tsx:528-568`)
- Three install steps: Developer mode, Load unpacked, then use it.
- "Show extension folder" reveals the bundled `extension/` resource (desktop).
- ⚠️ Chromium only. No store listing.

#### 1.7.5 Torrent limits (`TorrentLimits`, `Dialogs.tsx:570-588`)
- Download and upload limits in KiB/s. Blank uses the engine default; 0 means unlimited.
- They apply on the next start or resume (`PATCH /downloads/:id/limits`).

#### 1.7.6 Appearance and layout (`LayoutDialog.tsx`)

| Tab | Settings |
|---|---|
| Appearance | Theme: System, Obsidian, Graphite or Light. |
| Queue | Density (Compact 30/12.5, Balanced 38/13, Relaxed 46/13.5, or "Custom"). Column show/hide and order (Name required). Row height 26–74 px. List text size 11–17 px. Thumbnails instead of file icons. **Stack metrics on small screens** ⚠️ has no effect at the desktop's 900 px minimum width. |
| Charts | Chart order and visibility. Show graphs panel. Chart height 108–240 px. |
| Activity | Show details pane. Pane height. Transfer speed share 18–72%. |
| Status bar | Tor status, Download folder, Free disk space. |
| Window | Media Studio uses the full window width. Media Studio side margins. |
| Footer | Restore defaults (layout only; the theme is kept). Done. |

### 1.8 Keyboard and mouse

| Input | Context | Effect | Where |
|---|---|---|---|
| ⌘K / Ctrl K | anywhere (no dialog open) | Focus search, switch to Downloads | `App.tsx:205-209` |
| ⌘N / Ctrl N | anywhere (no dialog open) | New download | `App.tsx:210-213` |
| Esc | filters open | Close the filters | `App.tsx:214-216` |
| Esc | pane open | Close the pane (focus moves to the dock) | `App.tsx:424-432` |
| Esc | selection mode | Leave selection mode | `App.tsx:468-470` |
| Esc | search field | Blur and focus the view tab | `App.tsx:565-576` |
| ↑ / ↓ | queue or body focus | Move the inspected row | `App.tsx:440-460` |
| ⌘A / Ctrl A | queue | Select all visible | `App.tsx:461-467` |
| Delete / Backspace | selection mode with items selected | Remove dialog | `App.tsx:471-474` ⚠️ Does nothing without a selection. |
| ContextMenu key / Shift+F10 | row | Context menu | `App.tsx:995-1002` |
| Enter / Space | row name | Inspect (focus moves into the pane) | `App.tsx:879` |
| Arrows, Shift+Arrows, Home/End, Enter, double-click | resize handles | Resize or reset | `ResizeHandle.tsx:46-78` |
| ↑/↓, Home/End, Esc/Tab | context menu | Navigate or close | `TransferMenu.tsx:48-66` |
| Click / ⌘-click / Shift-click / double-click / right-click | row | Inspect / toggle / range / reveal / menu | `App.tsx:973-1003`, `501-512` |
| Drag | crop frame | Move the crop | `MediaStudio.tsx:406-422` |
| Drop a file | Media Studio source card | Open it as the source | `MediaStudio.tsx:317-331` |
| — | — | **Missing:** ⌘, (Settings), ⌘1/⌘2 (workspaces), Space (pause/resume), ⌘⌫ (remove focused), ⌘O / Enter (open file), ⌘R (reveal), ⌘F, Shift+↑/↓ range, typeahead, dropping links or `.torrent` files onto the Downloads window. | |

### 1.9 Native desktop (`desktop/src-tauri`)

| Feature | What it does | Status / gaps |
|---|---|---|
| Engine lifecycle | `backend_url` reuses an existing Kelex engine on `PORT` (3001) or `PORT+1` (for example one started by the CLI). Otherwise it starts the bundled Node sidecar on the first free port, logs to `<app log dir>/engine.log`, and stops it on exit (stdin pipe). It recognizes legacy 2.0 engines. | ✅ `main.rs:49-252` |
| Reveal in folder | `reveal_download`: `open -R` / `explorer /select,` / `xdg-open`, restricted to the download directory. | ✅ `main.rs:253-291` |
| Show extension folder | `show_extension` reveals the bundled `extension/` resource (or the checkout in debug builds). | ✅ `main.rs:293-312` |
| Window | 1280×820 by default, minimum 900×600, overlay title bar, hidden title, dark window theme, black background, OS-level drag-drop disabled (HTML5 drag and drop works). | ✅ `tauri.conf.json` |
| Dock icon | Set at runtime from `icon.icns` (macOS). | ✅ `main.rs:314-326` |
| Native menu bar | None defined. Only Tauri's default macOS menu (to be verified at runtime). | ⚠️ No app menu items (New Download, Settings, View toggles, Window, Help). |
| Not present | Tray or menu-bar item, dock menu, system notifications on completion, `magnet:` / `.torrent` file associations or deep links, global shortcuts, launch at login, auto-update, clipboard link detection, power management (prevent sleep while downloading), scheduler. | — |
| Security config | `"csp": null`. Capabilities: `core:default` and `core:window:allow-start-dragging` only. | ⚠️ |

### 1.10 Persisted preferences (desktop `localStorage`)

| Key | Content | Where |
|---|---|---|
| `kelex.workspace.v2` | The whole layout object (charts, columns, hidden lists, weights, heights, density, thumbnails, stackMetrics, fullWidth, padding, paneOpen, speedWidth, studioShare, status bar toggles, `version: 2`). | `layout-model.ts:43-78`, `layout.ts:13-30` |
| `kelex.workspace.v1` | Legacy layout, migrated by keeping only customized values. | `layout-model.ts:79-134` |
| `kelex.activityPane`, `kelex.queue.columns.v1` | Pre-v1 legacy keys (read only). | `layout-model.ts:192-205` |
| `flux.theme` (legacy `kelex.theme`) | Theme id. | `theme.ts:11-20` |

---

## 2. Engine API (`backend/src`, Fastify on 127.0.0.1:3001)

All routes sit under `/api/v1` unless noted. Origins are restricted to extensions, Tauri and localhost (`index.ts:29-46`). "UI", "CLI" and "Ext" mark which clients call each route.

### 2.1 Downloads (`routes/downloads.ts`)

| Method and path | Purpose | UI | CLI | Ext |
|---|---|---|---|---|
| `GET /downloads` | All jobs (sorted newest first) plus `stats` | ✅ (5 s poll) | list, retry, dashboards | ✅ popup Transfers |
| `GET /downloads/stats` | Counts and total speed | — | stats, status | ✅ popup footer |
| `GET /downloads/active` | Downloading jobs only | — | active | — |
| `GET /downloads/:id` | One job | — | info, open | — |
| `POST /downloads` | Create. Body: `url` (one or many, whitespace-separated), `type`, `filename`, `priority`, `category`, `sourceFormat`, `quality`, `format`, `cookiesFromBrowser`, `browserCookies[]`, `referer`, `userAgent`, `proxy`, `useTor`, `seedTime`, `expectMedia`, `force`. Duplicate detection unless `force`. | ✅ | download, youtube | ✅ |
| `POST /downloads/inspect` | Preview of title, size, duration and qualities (yt-dlp or a HEAD-style probe) | ✅ | — | ✅ review page |
| `POST /downloads/batch` | `{action: pause\|resume\|retry\|remove, ids[≤250], deleteFileIds[]}` | ✅ | — | — |
| `POST /downloads/pause-all`, `/resume-all` | Whole queue | ✅ | — | — |
| `POST /downloads/clear` | Remove every job with a given status (**deletes files**) | — | clear ⚠️ | — |
| `POST /downloads/:id/pause`, `/resume`, `/retry` | State changes | ✅ | ✅ | ✅ popup buttons |
| `POST /downloads/:id/cancel` | Stop and mark failed ("Cancelled by user") | — | cancel/stop | — |
| `POST /downloads/:id/prioritize` | Move to the front (priority `highest`) | ✅ | — | — |
| `PATCH /downloads/:id/limits` | Per-torrent `download` and `upload` limits in bytes/s, or null | ✅ | — | — |
| `GET /downloads/:id/logs` | Last 200 log lines | ✅ | logs | — |
| `DELETE /downloads/:id` | Remove (**default deletes files**, `files='all'`) | — | remove/rm/delete ⚠️ | — |
| `POST /downloads/:id/convert` | Legacy blocking conversion (`mp3`, `720p`, `1080p`, or any profile) | — | convert | — |

### 2.2 Other routes

| Method and path | Purpose | UI | CLI | Ext |
|---|---|---|---|---|
| `GET /health`, `GET /api/v1/health` | `{status, service:'kelex', version:'2.3.0', queueBatch, torrentImport, browserHandoff, sourceInspection}` | ✅ | ✅ (auto-start probe) | ✅ discovery |
| `GET /system/info` | Platform, Node version, uptime, memory, CPU, disk | ✅ | status | — |
| `GET /system/config` | downloadDir, uploadLimit, limitBps, highThroughput, port, host, nodeEnv, defaultBrowser | ✅ | config, open-dir, dashboards | — |
| `GET /system/health` | Whether aria2c, yt-dlp and ffmpeg are on PATH (`which`) | — | — | — |
| `GET /system/storage/breakdown` | Bytes and count by video, audio, image, other | — | storage | — |
| `GET /system/tor/status` | TCP probe of the SOCKS proxy | ✅ | tor | — |
| `POST /system/speed-limit` | `{limit (required), uploadLimit?, highThroughput?}` | ✅ | limit | — |
| `POST /system/extractor/update` | Update yt-dlp | ✅ | — | — |
| `POST /torrents/import?filename=` | `.torrent` upload (≤ 8 MB) → magnet job | ✅ | — | — |
| `POST /torrents/add` | `{magnet, filename?}` | — | torrent ❌ (sends `url`) | — |
| `GET /torrents/search?q=` | Public torrent search (apibay) | — | search | — |
| `GET /youtube/info?url=` | yt-dlp metadata and formats | — | youtube info, youtube download | — |
| `GET /youtube/search?q=` | yt-dlp `ytsearch10` | — | youtube search | — |
| `POST /youtube/download` | `{url, quality?, format?, cookiesFromBrowser?}` | — | youtube download | — |
| `GET /convert/formats` | Encoders available for each profile | ✅ | — | — |
| `POST /convert/source?name=` | Upload a media file (octet-stream) | ✅ | — | — |
| `POST /convert/source/download` | `{id}` of a completed job | ✅ | — | — |
| `GET /convert/source/:id/frame?at=` | JPEG frame | ✅ | — | — |
| `DELETE /convert/source/:id` | Release a source | ✅ | — | — |
| `POST /convert` | Start an export: `{sourceId \| inputPath, outputFormat, quality, videoCodec, audioCodec, resolution, start, end, crop}` | ✅ | — | — |
| `GET /files` | Recursive listing of the download folder | — | files | — |
| `GET /files/stream/*` | Range-capable streaming | ✅ (studio) | — | — |
| `GET /files/download/*` | Send a file | — | — | — |
| `GET /files/thumbnail/:id` | Generated thumbnail | ✅ | — | — |
| `DELETE /files/*` | Delete a file | — | file-delete | — |
| `GET/POST /rss/feeds`, `PATCH/DELETE /rss/feeds/:id`, `POST /rss/feeds/:id/check` | RSS feeds (polled automatically) | — | rss feeds/add-feed/remove-feed/check | — |
| `GET/POST /rss/rules`, `PATCH/DELETE /rss/rules/:id` | Regex auto-download rules | — | rss rules/add-rule/remove-rule | — |
| `GET/POST /settings/credentials`, `DELETE /settings/credentials/:domain` | Site logins (passed to yt-dlp) | — | creds list/set/remove | — |
| WS `/ws/progress` | `download.progress` (full job, plus `created`), `download.removed`; `stats.update` is defined but never sent | ✅ | watch | — |

### 2.3 Engine settings that exist only as environment variables

| Variable | Default | Effect |
|---|---|---|
| `DOWNLOAD_DIR` | `~/kelex-downloads` | Download root. State lives in `.kelex/` inside it. Exports go to `converted/`. |
| `MAX_CONCURRENT` | 5 | Parallel transfers. |
| `KELEX_MAX_RETRIES` | 3 | Automatic retries with backoff (2 s → 30 s). |
| `KELEX_TOR_PROXY` | `socks5://127.0.0.1:9050` | Tor or SOCKS proxy. |
| `KELEX_TOR_DEFAULT` | off | Route every new job through Tor. |
| `KELEX_DEFAULT_BROWSER` | — | Browser yt-dlp reads cookies from. |
| `KELEX_MAX_UPLOAD` | `1K` | Default torrent upload cap. |
| `KELEX_SEED_TIME` | 0 | Minutes to seed after completion. |
| `PORT`, `HOST` | 3001, 127.0.0.1 | Listener. The desktop also tries `PORT+1`. |
| `LOG_LEVEL`, `NODE_ENV`, `KELEX_DESKTOP_PIPE` | | Logging and desktop lifecycle. |
| `VITE_KELEX_API`, `VITE_KELEX_DEMO` (frontend build) | | Override the API base; enable demo mode in production builds. |

Automatic engine behaviors with no UI toggle:
- Duplicate detection: same URL and options, or same magnet info-hash.
- Retries with backoff. IPv4 fallback after timeouts.
- Automatic Tor retry for geo-restricted sources when Tor is reachable.
- yt-dlp self-update and retry on YouTube extraction errors.
- Detection of an "HTML media page" behind a link, then a switch to the video extractor.
- Archive auto-extraction.
- Thumbnail generation.
- Paused recovery of interrupted transfers on restart.
- Unique-name reservation.

---

## 3. CLI (`backend/src/cli`, binary `kelex`)

Global options: `-p/--port`, `-h/--host`, `-d/--debug`. Most commands auto-start the engine (`ensureBackend`), and its PID is written to `.kelex-backend.pid`.

| Command (aliases) | Options | API used | Status / gaps |
|---|---|---|---|
| *(no args)* | | | Animated banner, then the interactive dashboard shell. |
| `download <url>` (`dl`) | `-t/--type`, `-n/--filename`, `--cookies-from-browser`, `--proxy`, `--tor`, `--seed-time <min>`, `--force` | `POST /downloads` | ✅ |
| `list` (`ls`) | | `GET /downloads`, `/system/config` | ✅ |
| `active` | | `GET /downloads/active` | ✅ |
| `pause <id>` / `resume <id>` | | `/:id/pause`, `/:id/resume` | ✅ Full id required. |
| `cancel <id>` (`stop`) | | `/:id/cancel` | ✅ |
| `retry <id\|all\|failed>` | | `/:id/retry` | ✅ Accepts a prefix or filename match. |
| `remove <id>` (`rm`, `delete`) | | `DELETE /downloads/:id` | ⚠️ **Deletes files by default.** |
| `youtube info <url>` | | `GET /youtube/info` | ✅ |
| `youtube search <query…>` | | `GET /youtube/search` | ✅ |
| `youtube download <url>` (`dl`) | `--cookies-from-browser` | `/youtube/info` then `POST /youtube/download` | ⚠️ No quality or format flags. Prints a hard-coded quality list. |
| `torrent <url>` | | `POST /torrents/add` | ❌ Sends `{url}`, but the route requires `magnet`. |
| `files` | | `GET /files` | ✅ |
| `file-delete <name>` | | `DELETE /files/<name>` | ✅ Destructive, with no confirmation. |
| `stats` | | `GET /downloads/stats` | ✅ |
| `info <id>` | | `GET /downloads/:id` | ✅ |
| `config` | | `GET /system/config` | ✅ |
| `open <id>` | | `GET /downloads/:id`, then `open` / `xdg-open` | ✅ |
| `open-dir [id]` (`od`) | | `GET /downloads/:id` or `/system/config` | ✅ |
| `status` (`s`) | hotkeys: `a` add URL, `y` YouTube, `t` torrent ❌, `p` pause/resume by id, `r` retry failed, `q`/Esc/Ctrl-C quit | polls `GET /downloads`, `/stats`, `/system/info` | ⚠️ Errors are swallowed. |
| `cli` (`shell`, `repl`, `dashboard`) | Enter runs a command, Esc, Backspace, Ctrl-C/Ctrl-D quit, Ctrl-L clears | REPL command set (below) | ✅ |
| `watch` | | WS `/ws/progress` | ✅ |
| `extension install [browser]` (`open`) | `brave`, `chrome`, `edge` | — (launches the browser with the extension loaded) | ✅ macOS and Linux paths. |
| `limit <speed>` | `5M`, `500K`, `off` | `POST /system/speed-limit` | ✅ |
| `theme [name]` | `cyber`, `dracula`, `matrix`, `nord`, `sunset` | — | ✅ Terminal colors only. |
| `search <query>` | | `GET /torrents/search` | ✅ |
| `convert <id> [format]` | `mp3` (default), `720p`, `1080p`, any profile | `POST /downloads/:id/convert` | ✅ Blocks until done. |
| `logs <id>` | | `GET /downloads/:id/logs` | ✅ |
| `clear <status>` | one of 7 statuses | `POST /downloads/clear` | ⚠️ **Deletes files.** |
| `tor` | | `GET /system/tor/status` | ✅ |
| `storage` | | `GET /system/storage/breakdown` | ✅ |
| `rss feeds` / `add-feed <name> <url>` (`--interval`, `--disabled`) / `remove-feed <id>` / `check <feedId>` / `rules` / `add-rule <pattern>` (`--feed`, `--disabled`) / `remove-rule <id>` | | `/rss/*` | ✅ No UI equivalent. |
| `creds list` / `set <domain> <user> <password>` / `remove <domain>` (`rm`) | | `/settings/credentials*` | ⚠️ The password is passed as an argv value (visible in shell history and `ps`). |
| `server start` / `server stop` | | — | ✅ |

The REPL and dashboard shell accept: `download/dl`, `limit`, `theme`, `search`, `convert`, `extension`, `list/ls`, `active`, `pause`, `resume`, `cancel/stop`, `retry`, `remove/rm/delete`, `youtube …`, `torrent` (❌), `files`, `file …`, `stats`, `status/s`, `info`, `config`, `open`, `open-dir/od`, `watch`, `logs`, `tor`, `storage`, `rss …`, `creds …`, `clear`, `help/?`, `quit/exit` (`cli/repl.ts:118-346`).

---

## 4. Browser extension (`extension/`, Manifest V3, Chromium)

| Part | Feature | Where | Status / gaps |
|---|---|---|---|
| Discovery | Probes `127.0.0.1:3001` and `3002` `/api/v1/health` (timeout 1.5 s). Prefers engines that support `browserHandoff`. For legacy engines it strips `userAgent` and `expectMedia`. Request timeouts: 12 s, or 65 s for inspect. | `engine.js` | ✅ The port list is hard-coded. |
| Context menu: "Download with Kelex" | On a link, image, video, audio or selected text. Sends the URL with page context. | `background.js:3-10, 114-133` | ✅ |
| Context menu: "Send page to Kelex" | On a page. Sends the page as a media page (`expectMedia`). | same | ✅ |
| Context for sends | `userAgent`; `referer` (same origin: full URL; otherwise origin, never HTTPS→HTTP); optional `browserCookies` for the target URL from the tab's cookie store. | `background.js:12-53` | ✅ Cookies only with "Share site session" on and the optional `cookies` permission granted. |
| Review window | Video-like sources (YouTube, `.m3u8`/`.mpd`, sniffed VIDEO/AUDIO/STREAM, known video hosts) open a 400×405 popup. It inspects the source and offers "Best available", the per-format list and "Audio only · MP3", plus Check again, Cancel and Add download. Drafts live in `storage.session` and are cleared when the window closes. | `background.js:55-112`, `review.html`, `review.js` | ✅ No output format choice beyond MP3 for audio, no filename edit, no Tor option. |
| Notifications | "Download queued" / "Already in your queue" / "Unable to add download". | `background.js:126-141` | ✅ |
| Media sniffer | `webRequest.onHeadersReceived` on main frames, subframes, XHR, media and other requests. Classifies VIDEO, AUDIO, STREAM (`.m3u8`/`.mpd`/mpegurl/dash) and FILE (`Content-Disposition: attachment`). Skips googlevideo, `.ts`/`.m4s` segments, 3xx responses and engine ports. Keeps up to 50 entries per tab with size and filename. Badge count per tab. Cleared on navigation. Persisted in `storage.session`. | `background.js:142-346` | ✅ |
| Popup: This tab | Tab title and host. Primary button ("Download video / stream / audio / file / from page"). "Detected on this page" list with a Download button per item. "Add a link" field. | `popup.html:26-57`, `popup.js:91-122, 215-268` | ✅ |
| Popup: Transfers | The 12 most recent jobs with status, size and % (progress bar). Pause / Resume / Retry buttons. | `popup.html:58-62`, `popup.js:123-181` | ⚠️ No remove, open or reveal. Polls every 2.5 s. |
| Popup: Settings | Video download button (default on), Capture file links (default off), Share site session (default off; asks for the `cookies` permission). | `popup.html:63-78`, `popup.js:232-254` | ✅ |
| Popup footer | Engine status pill ("Connected", "Engine <version>" for legacy, "Open Kelex") and "N active · speed". | `popup.js:182-205` | ✅ |
| Player overlay | "↓ Download with Kelex" button at the top-right of a hovered or focused `<video>` (≥ 180×96, non-DRM). Shows "Adding… / Queued in Kelex / Already queued / Choose quality in Kelex / Could not add · Retry". Lives in a closed shadow root. | `player.js:1-124` | ✅ Hidden for DRM (`mediaKeys`) players. |
| File-link capture | When enabled, plain left-clicks on file links (by extension or `[download]`) are sent to Kelex. If Kelex is unavailable, the original download is replayed in the browser. | `player.js:126-166`, `links.js:20-28` | ✅ |
| Permissions | `activeTab`, `contextMenus`, `storage`, `notifications`, `tabs`, `webRequest`, `webNavigation`; host access to all `http(s)://*/*`; optional `cookies`. Content scripts on all frames. | `manifest.json` | ⚠️ Broad. Version `2.3.0` while the app is 2.3.5. No Firefox build, even though the backend allows `moz-extension:`. No `commands` (keyboard shortcuts) and no options page. |

---

## 5. Cross-surface feature matrix

| Capability | Desktop UI | CLI | Extension | API only |
|---|---|---|---|---|
| Add HTTP(S) / video / magnet link | ✅ | ✅ | ✅ | |
| Import a local `.torrent` file | ✅ | — | — | |
| Preview a source before adding (title, qualities) | ✅ | ⚠️ (info) | ✅ | |
| Choose quality / audio-only / output container | ✅ | ⚠️ (`--type` only; youtube has no flags) | ⚠️ (quality / MP3 only) | |
| Custom filename | — | ✅ | ⚠️ (sniffed name) | |
| Category / priority at add time | — | — | — | ✅ |
| Proxy / Tor per job | ⚠️ Tor only | ✅ | — | |
| Browser cookies / session | — | ✅ (`--cookies-from-browser`) | ✅ (`browserCookies`) | |
| Seed time | — | ✅ | — | |
| Pause / resume / retry | ✅ | ✅ | ✅ | |
| Pause all / resume all | ✅ | — | — | |
| Cancel (mark failed) | — | ✅ | — | |
| Bulk actions on a selection | ✅ | — | — | |
| Download next (prioritize) | ✅ | — | — | |
| Remove, keeping files | ✅ (default) | — | — | |
| Remove and delete files | ✅ (opt-in, completed only) | ⚠️ (**default**) | — | |
| Clear by status | — | ✅ (deletes files) | — | |
| Per-torrent limits | ✅ | — | — | |
| Global speed / upload limit, bandwidth mode | ✅ | ⚠️ speed only | — | |
| Concurrency, retries, Tor address, download folder | — | — | — | env only |
| Engine log per job | ✅ | ✅ | — | |
| Speed history / graphs | ✅ | ⚠️ (status dashboard) | — | |
| Storage breakdown by type | — | ✅ | — | |
| File browser / delete file | — | ✅ | — | |
| Reveal / open file | ✅ reveal | ✅ open / open-dir | — | |
| Media conversion | ✅ (Media Studio) | ✅ (convert) | — | |
| Audio cut / reframe | ✅ | — | — | |
| Thumbnails | ✅ | — | — | |
| Torrent search | — | ✅ | — | |
| YouTube search | — | ✅ | — | |
| RSS feeds and rules | — | ✅ | — | |
| Site credentials | — | ✅ | — | |
| Media sniffing / player button / link capture | — | — | ✅ | |
| Themes | ✅ (4) | ✅ (5 terminal) | — (dark only) | |
| Layout customization | ✅ | — | — | |
| Live updates | ✅ WS + poll | ✅ watch / status | ⚠️ 2.5 s poll | |

---

## 6. Gaps and inconsistencies (baseline backlog)

**Broken or unsafe**
1. `kelex torrent` and the dashboard `t` hotkey are broken: they send `{url}` to `/torrents/add`, which requires `magnet` (`cli/commands/torrents.ts:5`, `cli/commands/status.ts:253`, `routes/torrents.ts:6-9`).
2. The CLI `remove` and `clear` commands **delete files by default** (`DELETE /downloads/:id` and `clearByStatus` use `files='all'`). This contradicts the desktop's "kept by default".
3. The two "Download again" actions behave differently (menu = reset in place, inspector = new record).

**Non-functional or misleading controls**
4. "Stack metrics on small screens" and every compact or narrow path can never take effect at the desktop's 900 px minimum width.
5. The CLI `youtube download` prints a hard-coded quality list and has no quality or format flags.

**Engine features with no desktop UI**
6. Missing from the desktop UI:
   - RSS feeds and rules
   - Site credentials
   - Torrent search
   - YouTube search
   - Storage breakdown
   - Downloaded-files browser
   - Cancel
   - Clear by status
   - Custom filename, category and priority at add time
   - Proxy and cookies-from-browser
   - Seed time
   - Concurrency, retries, Tor address and download folder (environment variables only)

**Missing desktop-class behavior**
7. Missing native integration:
   - App menu bar items
   - Tray or menu-bar item
   - Completion notifications
   - `magnet:` and `.torrent` file associations or deep links
   - Dropping links or files onto the Downloads window
   - Clipboard link detection
   - Launch at login
   - Auto-update
   - Scheduler or quiet hours
   - Prevent sleep while downloading
8. Missing keyboard shortcuts: ⌘,, ⌘1/⌘2, Space, ⌘⌫ for the focused row, Enter or ⌘O to open, Shift+Arrow ranges.
9. No list virtualization. There are large-queue performance risks (see `FRONTEND_AUDIT.md` §3).

**Consistency**
10. Version drift: app 2.3.5; engine `/health`, extension and root `package.json` report 2.3.0.
11. Two error envelopes. Speeds in MiB/s floats; limits as strings or bytes. `eta` mixes a phase with an estimate (`FRONTEND_AUDIT.md` §6.2).
12. Only Chromium has an extension. The extension's Transfers view cannot remove, open or reveal.
13. Media Studio:
   - Uploads whole files instead of using local paths.
   - Fixed `converted/` destination.
   - No waveform or scrub handles for cutting.
   - The "From downloads" picker is unbounded.
   - No playback preview on Windows paths.
