# Architecture

The desktop shell starts or reuses the local FLUX Engine. The webview, FLUX Capture and the CLI share its queue through authenticated loopback HTTP. The webview uses a WebSocket for live progress and pairing.

```
┌───────────────────────┐   invoke    ┌──────────────────────────┐
│ FLUX Desktop (Tauri 2)│────────────▶│ React UI (frontend/)     │
│ desktop/src-tauri     │  engine URL │ WKWebView on macOS       │
│ starts the sidecar    │  + token    └────────────┬─────────────┘
└──────────┬────────────┘                          │ HTTP + WS, Bearer token
           │ spawns flux-engine                    ▼
           │                         ┌──────────────────────────────┐
           └────────────────────────▶│ FLUX Engine (backend/)       │
                                     │ Fastify 5 on 127.0.0.1:3001  │
┌───────────────────────┐  paired    │ aria2c · yt-dlp · curl ·     │
│ FLUX Capture          │───────────▶│ FFmpeg child processes       │
│ extension/ (MV3)      │  token     └──────────────────────────────┘
└───────────────────────┘                          ▲
┌───────────────────────┐  token from ~/.flux      │
│ flx CLI               │──────────────────────────┘
│ backend/src/cli       │
└───────────────────────┘
```

## Engine (`backend/`)

- **Entry:** `src/index.ts` builds the Fastify app, registers the hooks in this order: Host and Origin check (`utils/access.ts`), CORS, then token check (`utils/auth.ts`). It also registers the routes and the `/ws/progress` WebSocket.
- **Routes** (all under `/api/v1`):
  - `downloads`: list (without speed histories, which only `GET /downloads/:id` and progress messages carry), create, inspect, batch, pause and resume (single and all), retry, cancel, prioritize, logs, clear, delete.
  - `torrents`: import a `.torrent`, add a magnet, search.
  - `convert`: Media Studio sources (with metadata), frames at a chosen width, the audio waveform (decoded once per source by FFmpeg, `utils/peaks.ts`), exports and their quality table. Cancelling a conversion stops its FFmpeg (`downloadManager.onCancel`).
  - `files`: list, stream, thumbnail, delete (confined to the download folder through real paths).
  - `system`: info, config, health, Tor status, storage breakdown, settings (`POST /system/settings`), speed limits (`/system/speed-limit`, kept for the CLI and older interfaces), extractor update.
  - `rss` and `settings` (site credentials): CLI-only for now.
  - `pair`, `clients` and `auth/ticket`: extension pairing and media tickets.
- **Transfers:** `services/download-manager.ts` owns the queue, persistence and concurrency (seeding torrents do not take a slot; torrents that receive nothing for `FLUX_TORRENT_TIMEOUT` minutes stop through aria2's `--bt-stop-timeout`). `services/transfer.ts` turns a job into a child process: aria2c for files and torrents, yt-dlp for media pages, curl as a fallback. aria2 runs with `--no-conf` and `--stop-with-process`; curl with `-q`. `utils/children.ts` starts every long-running tool (transfers, Media Studio exports, yt-dlp lookups) in a process group of its own, so a cancel stops whatever the tool started, and keeps one `/bin/sh` watchdog per engine. The engine writes the group ids to the watchdog's input; when that pipe closes, because the engine ended in any way, the watchdog stops the groups still listed (TERM, then KILL after 2 s). Tools get the source address, the referrer, the route and any login on standard input (aria2 `--input-file=-`, curl `--config -`, yt-dlp `--config-locations -`), never on the command line, and network tools start without the engine's token in their environment.
- **Routes and the engine's own requests:** `download-manager.ts` decides a job's route (its proxy, Tor, or direct; `lookupRoute` for requests that are not downloads) and refuses what cannot keep it (`RouteRefusal`; torrents under Tor or a proxy). Feed checks, the torrent search and extractor updates go through `services/routed-fetch.ts` (curl on standard input, with size, time, redirect and protocol limits). Proxy logins are in the credential store (`flux-proxy:<id>`); log lines, errors and crash output pass `utils/redact.ts`. See [`NETWORK_PRIVACY.md`](NETWORK_PRIVACY.md).
- **State and ownership.** The queue uses `<downloads>/.flux/state.json` or an existing `.kelex/` directory in place. The engine holds an exclusive state-folder lock. Durable writes serialize by destination, write an owner-only temporary file, sync it and atomically replace the destination. A last-known-good backup supports recovery from corrupt JSON. An unreadable state file blocks replacement and is reported in health. Version 6 moves proxy logins into the credential store. Older versions migrate in place, including queue order, limits and restart settings ([migration guide](BRAND_MIGRATION.md)).
- **Settings:** `utils/settings.ts` holds the defaults, ranges and validation. A setting's environment variable fixes it: the effective value is the variable's if set, otherwise the stored one, and `/system/config` reports which are fixed and by which variable. `updateSettings()` validates the whole change before saving any of it and starts queued transfers at once when the limit rises.
- **Brand compatibility:** `utils/brand.ts` reads `FLUX_*` variables with `KELEX_*` fallbacks and finds the state and tools folders under either name. See [`BRAND_MIGRATION.md`](BRAND_MIGRATION.md).
- **Auth:** `~/.flux/engine-token` (0600) or `FLUX_TOKEN`. Clients prove the engine first with `/health?challenge=`; the proof is an HMAC bound to the port the engine actually listens on. Paired extensions are stored as hashes in `~/.flux/clients.json` with the `capture` scope. Media elements that cannot send headers use short-lived tickets. Details in [`SECURITY_REVIEW.md`](SECURITY_REVIEW.md).
- **Live updates:** `websocket/progress.ts` broadcasts `download.progress`, `download.removed` and `pair.request`.

## Desktop shell (`desktop/src-tauri`)

`src/main.rs`:

- Picks port 3001 or 3002. It reuses an engine there only if that engine proves it holds the token. It starts the bundled `flux-engine` sidecar on the first free port when no verified engine is available. Desktop logs are owner-only and rotated. The engine writes each log line at once (`utils/logger.ts`): a buffered writer could keep it from exiting after the app was killed.
- Gives the UI the engine URL and token through the `engine_connection` command. Nothing else in the webview can read the token file.
- Reveals files in Finder, opens finished files (`open_download` refuses programs, scripts and installers, by name or executable bit) and shows the extension folder. Both file commands accept only paths inside the download folder, after resolving links.
- Stops the sidecar it started when the app quits. On macOS, closing the window hides it while transfers continue. The Dock icon restores the window.

`src/menu.rs`: the macOS menu bar. Its items carry FLUX Command ids and reach the interface as `flux-menu` events; the interface reports which items apply and which are checked through `menu_state`.

`tauri.conf.json`: product "FLUX Desktop", window "FLUX", minimum 900 × 600, bundle ID `com.kelex.downloadengine` (kept so existing installs upgrade in place). Its Content Security Policy allows only the app's own scripts and styles, and network access only to the app and `127.0.0.1` (the engine). A new kind of source, such as an image from another host, needs a change there and in [`SECURITY_REVIEW.md`](SECURITY_REVIEW.md) (F-11).

`capabilities/default.json`: the Tauri APIs the window may call: event listen and unlisten (menu events), the window theme, and dragging and zooming by the title bar. A call to another Tauri API fails until its permission is added there.

`src/updates.rs` checks HTTPS release metadata and verifies the package signature and offered version before installation. Builds with an update public key expose the controls in About FLUX. The public 3.0.0 build uses manual updates. [Release signing](RELEASING.md#update-packages-fluxs-own-key)

## Interface (`frontend/`)

React 19 and TypeScript, built by Vite. No router and no state library. The interface has one design, Direction D · Adaptive Flow (D-24); its design note is [`design/DIRECTION_D.md`](design/DIRECTION_D.md).

| Module | Role |
|---|---|
| `main.tsx`, `App.tsx` | Shell: title bar, sidebar, workspaces (Downloads, Media Studio, Settings), toolbar with the Flow and Table switch, queue, inspector, status bar, dialog host, keyboard handling |
| `Sidebar.tsx` | Views and file types with counts; expanded, a rail of icons, or hidden, by choice or by window width |
| `Pulse.tsx`, `pulseStore.ts` | The Pulse strip: the engine's total rate, the last 90 seconds as a line, counts, and the Monitor button for the charts |
| `Flow.tsx`, `flowGroups.ts` | Flow: the queue grouped by what each transfer needs (in motion, needs attention, up next, finished), with folding groups; long queues render only the visible rows |
| `downloads.ts`, `history.ts` | `useEngine()`: snapshot fetch, WebSocket with per-frame batching, system polling. Job types and formatting helpers. A snapshot keeps the speed histories progress messages brought |
| `api.ts` | `request()` with deadlines and one response parser, token and media tickets, `jobPath()` |
| `QueueTable.tsx`, `QueueRow.tsx`, `virtualRows.ts`, `sortModel.ts` | Table: sortable, movable and resizable columns, contextual cells, memoized rows, windowing above 120 rows |
| `queueSelection.ts` | Selection mode, ranges (click and Shift+arrows), hidden selections |
| `CommandPalette.tsx`, `commands.tsx`, `match.ts` | FLUX Command: the palette, its entries and ranking |
| `nativeMenu.ts`, `menuModel.ts` | The macOS menu bar: chosen items in, enabled and checked items out |
| `openable.ts` | Which finished files may be opened (mirrors the shell's list) |
| `capture.ts` | What a drop on Downloads offers: links from a URI list or text, `.torrent` files |
| `announce.ts` | Screen reader announcements for finished and failed transfers |
| `Tabs.tsx`, `tabModel.ts` | Tab lists with labelled panels and arrow keys, used wherever a set of views switches |
| `Inspector.tsx`, `TransferActivity.tsx`, `Activity.tsx`, `ChartPicker.tsx` | The inspector (docked right, at the bottom, or folded to one line) with its Activity (speed history, engine log) and Details sections, and the Graphs panel |
| `MediaStudio.tsx`, `StudioTimeline.tsx`, `pointerDrag.ts`, `useStudio.ts`, `studioModel.ts` | Convert, cut and reframe with FFmpeg through the engine, in its own chunk loaded when Media Studio first opens. `useStudio` holds the state and `studioModel` the pure rules (crop maths, export body, presets) |
| `SettingsPage.tsx`, `settingRows.tsx`, `SettingControls.tsx`, `settingsModel.ts` | The Settings workspace: sections, search, and settings that save when they change (also opened from FLUX Command) |
| `Dialogs.tsx`, `NewDownload.tsx`, `useAddDownload.ts`, `newDownloadModel.ts`, `dialogModel.ts`, `Modal.tsx` | New download, Remove, Torrent limits, the browser extension dialog, and the frame they share |
| `LayoutDialog.tsx`, `About.tsx`, `Pairing.tsx` | Appearance and layout (its theme and density pickers are shared with Settings), About, the pairing prompt and connected browsers |
| `layout-model.ts`, `layout.ts`, `theme.ts` | Versioned layout preferences (version 3, with migrations from version 2, version 1 and the KELEX keys; D-25) and themes |
| `rate.ts` | Speed-limit parsing and formatting, mirrored by `backend/src/utils/rate.ts` |
| `demo.ts` | Synthetic queues for review and measurement; only in development builds or with `VITE_FLUX_DEMO=1` |

**Styles:** `index.css` holds every token for the four themes and is the only file with colour values; `fonts/` holds Geist and Geist Mono (woff2 subsets, with `OFL.txt`), so nothing is loaded from the network. Component stylesheets are imported in a fixed order, because later rules refine earlier ones: `App.css`, `Sidebar.css`, `Pulse.css`, `Flow.css`, `Inspector.css`, `MediaStudio.css`, `Settings.css`, `Dialogs.css` (`Activity.css` comes with `Activity.tsx`). The design explorations that led to D are archived outside the app in `design/archive/directions-2026-12-24/`.

**Data flow:** `useEngine` keeps one `Job[]`. Socket messages go into a map and are applied once per animation frame. The full list is refetched every 30 s while the socket is open, and every 5 s when it is not. `App` derives the visible list (view, type, status, search, sort) with `useMemo`. Rows are memoized, and their handlers go through a stable ref, so a progress update re-renders only the rows whose job object changed.

## Extension (`extension/`)

FLUX Capture is a Manifest V3 extension for Brave, Chrome and Edge. `engine.js` discovers the local engine on ports 3001 and 3002. The pairing code links the browser to the desktop, and later requests verify the engine proof. Requests stay on the chosen loopback origin and reject redirects. `background.js` handles opt-in link capture and detects media. `player.js` adds the video button, and `popup.*` lists detected sources and transfers. [Install and pair FLUX Capture](BROWSER_EXTENSION.md).

## CLI (`backend/src/cli`)

Commander program installed as `flx` (alias `fluxctrl`, legacy `kelex`). `client.ts` reads the token and verifies the engine before any request. Its port default is `FLUX_PORT`, then 3001. `flx server start` starts a detached engine when needed. [CLI setup and commands](CLI.md).

## Tests

`npm test` builds the engine, then runs `node --test` on:

- `backend/test/*.test.mjs`: engines on random loopback ports with temporary HOME and download folders, and local fixture servers.
- `desktop/test/extension-handoff.test.mjs`: the extension's discovery and pairing against fake engines.
- `frontend/test/*.test.ts`: the pure interface modules (layout model, rate parsing, matching, selection ranges, tabs, menu and openable lists).

`desktop/test/engine-lifecycle.test.mjs` needs a built app and runs separately (`npm run test:desktop`). See [`TEST_REPORT.md`](TEST_REPORT.md).
