# Feature matrix

Every capability the owner asked for, and what the code actually does. Audited on 2026-12-24 against `feat/kelex-next` at `333f3ef`, and updated the same day for the credential store, the total download limit, the extension verification and the design directions (merged up to `9322454`). The requirements are the four owner briefs: the original autonomous programme, the FLUX rebrand, the consolidation and verification brief, and the design refinement brief.

The code was read for every row. A row counts as verified only when a passing test or a recorded run exercised it. A plan, a design note or a document is never counted as a feature.

## Legend

| Status | Meaning |
|---|---|
| **Verified** | Implemented and verified: a passing automated test, or a recorded run against an isolated engine, exercised it. |
| **Not verified** | Implemented but not verified: the code exists, but nothing has exercised it on the surface that matters. Often this is the packaged desktop app or a real browser. |
| **Partial** | Partially implemented. The note says what is missing. |
| **Missing** | Not implemented. |
| **Deferred** | Not implemented on purpose, for the technical or ownership reason given. |

The Evidence column gives the proof for each row:
- **Test file** (`*.test.*`): from the suite run for this audit. All 83 tests passed with a scratch `HOME` on 2026-12-24.
- **Audit run**: exercised for this audit against a scratch engine on port 3601, with a local fixture server on port 3699.
- **Browser**: a headless-Chrome check against an isolated engine, recorded in [`TEST_REPORT.md`](TEST_REPORT.md). It shows the web layer, not the packaged app.
- **Scratch app**: the packaged scratch build (`com.flux.rctest`).
- **Code**: read, but not exercised.

## Summary

| Status | Rows |
|---|---:|
| Verified | 130 |
| Not verified | 31 |
| Partial | 66 |
| Missing | 72 |
| Deferred | 11 |
| **Total** | **310** |

The biggest gaps, by the owner's own priorities:

- **Not yet verified in the packaged app:** drags, file pickers, playback, Open and Reveal. They need a person at the window. The native window and menus were verified in a scratch build ([`verification/NATIVE_DESKTOP.md`](verification/NATIVE_DESKTOP.md)).
- **Not built:**
  - FLUX Flow in the app;
  - scheduling;
  - checksums;
  - named bandwidth profiles;
  - a global speed limit for torrents (web downloads can share one total, behind a setting);
  - torrent file selection;
  - notifications and a tray;
  - a right-docked inspector in the current design (the review directions have one);
  - the Media Studio waveform, presets and batch export.
- **Design directions:** built for review (A, B, C); the owner has not chosen one, so the current design is unchanged.

---

## 1. Design system and visual work

| Capability | Status | Evidence and notes |
|---|---|---|
| Three distinct, working design directions kept for review (Phase 02) | Verified | Directions A, B and C run on the real components in review builds only (`frontend/src/explore/`, `bbaae05`). Browser: 160 shots at three sizes and three themes against a scratch engine, plus recordings, on the offline board `design/review/kelex-next/explore/index.html`. Not yet seen in the packaged window; none chosen. |
| Themes: Obsidian, Graphite, Light, System, each complete | Verified | Token sets in `index.css`. 90 review shots: 7 views × 3 themes × 4 sizes, plus System with macOS dark and light (`screens/rc`, browser). |
| Semantic tokens for colour, type, spacing, radius, elevation and motion | Verified | `index.css`, [`DESIGN_SYSTEM.md`](DESIGN_SYSTEM.md). No hex values in `.tsx` components (grep). |
| Typography evaluated: Inter, Geist, system, JetBrains Mono | Partial | Compared side by side in the review directions: system (A), Inter (B), Geist and Geist Mono (C), packaged from Fontsource (OFL) for review builds only. JetBrains Mono not tried; no choice made. |
| Tabular numerals for speeds, sizes, percentages | Verified | 14 `tabular-nums` rules; visible in the review shots. |
| Density: Compact, Balanced, Relaxed; Balanced for new installs | Verified | `layout-model.test.ts` ("fresh install gets balanced density"). |
| Customised rows, columns, thumbnails and charts kept across upgrades | Verified | `layout-model.test.ts`, tests 50–56. |
| Motion tokens and reduced motion | Partial | `--ease` and `--dur*` tokens, a reduced-motion rule and a 0.4 s progress-width transition exist. There are no state, panel, dialog or completion transitions, and no keyframes outside the startup mark. |
| Screenshots at 900×600, 1280×800, 1440×900, 1920×1080 | Verified | `screens/rc`, taken in headless Chrome, not in the native window. |
| Screenshots of sidebar expanded and collapsed | Deferred | The sidebar was removed at the owner's request ("i dont like the left sidebar approach"). |
| Interaction recordings (video or GIF) | Missing | None in the review package. |
| Screenshots of notifications | Missing | FLUX has no notifications. |

## 2. Downloads workspace

| Capability | Status | Evidence and notes |
|---|---|---|
| Native-style title bar: overlay, traffic lights, drag region | Verified | In a scratch build, the window dragged by its top bar, zoomed on double-click, resized to its 900×600 minimum, and minimised and restored with the traffic lights. The mark sits 3–4 px from the zoom button ([`verification/NATIVE_DESKTOP.md`](verification/NATIVE_DESKTOP.md)). |
| Collapsible navigation sidebar | Deferred | Removed at the owner's request; the views and type filters moved into the toolbar. Direction B of the design brief revisits it as an option. |
| Transfer categories: state views with counts, file types | Verified | `downloads.ts` categories by extension and type; views in the review shots (browser). |
| Search | Verified | Browser: selection plus search ("2 selected · 10 hidden"). |
| Filters: status, file type, sort | Not verified | Filter menu in `App.tsx`; not recorded in a check. |
| Saved filters | Missing | |
| Column order, visibility and widths saved and migrated | Verified | `layout-model.test.ts` (customised columns and widths kept). |
| Resize columns by dragging; reorder in Appearance and layout | Not verified | `ResizeHandle.tsx`, `OrderList` in `LayoutDialog.tsx`. There is no drag-reorder in the header. |
| Optional thumbnails | Not verified | The setting persists (`layout-model.test.ts`). Rendering is not in the review shots, because thumbnails are off by default. |
| Sort by newest, oldest, name, size, and by column header | Verified | `sortModel.ts`, `sort-model.test.ts`; header clicks with `aria-sort`, a second click reverses, column drag and Alt+arrow moves (`layout-model.test.ts`). Browser: headless-Chrome probe against a scratch engine. |
| Clear active, paused, queued, failed and completed states | Verified | `transfers.test.mjs` statuses; review shots. |
| Batch operations on a selection | Verified | `transfers.test.mjs` ("batch actions respect selected IDs…"); browser selection check. |
| Keyboard and mouse multi-selection | Verified | `rangeSelection.test.ts`; browser (Shift+arrows, ⌘A). |
| Drag links and `.torrent` files onto Downloads | Not verified | Works in the browser with synthetic drops (`capture.test.ts`, TEST_REPORT). Real drags from Finder or a browser into the packaged app have not been tried. |
| Right-click transfer menu | Not verified | `QueueRow.tsx` `onContextMenu` and `TransferMenu.tsx`; not recorded. |
| Optional inspector | Verified | Browser: inspector view in the review shots; Esc returns focus to the row. |
| Full-width mode | Not verified | The `fullWidth` layout option lifts the 1,450 px cap. There is no focus mode that hides the rest of the window. |
| Empty and offline states | Partial | "No downloads yet" and the engine-offline state exist (`?demo=empty`, `?demo=offline`), but neither is in the review shots. There is no distinct loading or recovery screen. |
| Thousands of transfers stay responsive | Verified | [`PERFORMANCE_REPORT.md`](PERFORMANCE_REPORT.md): 10,015 rows, 24 rows in the DOM, first rows in 133 ms; browser check at 1,015 rows. |

## 3. Inspector and transfer visualization

| Capability | Status | Evidence and notes |
|---|---|---|
| Inspector docked at the bottom | Verified | Browser and review shots. |
| Inspector docked on the right | Partial | In the review directions only (browser shots); the current design still docks at the bottom. |
| Compact collapsed inspector | Partial | A one-line inspector in the review directions only (browser shots). In the current design, collapsing hides it completely. |
| Inspector hidden completely, remembered | Verified | `layout-model.test.ts` ("collapsed pane honoured"). |
| Details section: source, type, size, speed, ETA, route | Verified | Browser. |
| Activity section: live speed history | Verified | Browser ("Peak 871.2 KB/s · Last 60 readings"), `history.test.ts`. |
| Engine log section | Verified | The review shots show aria2's real log. |
| Files section (torrent and media files) | Missing | |
| Connections section | Partial | A connection count and peer counts appear in Details. There is no per-connection view. |
| Integrity section | Missing | There are no checksums to show. |
| Only the sections that apply to the selected transfer | Partial | Detail rows change for torrents. The two tabs, Activity and Details, are always shown. |
| Torrent peer, file and seeding information | Partial | Shows connected peers and seeds, estimated leechers, upload speed and limits. No file list, tracker status or ratio. |
| Media format, resolution, codec | Partial | Shows the selected stream and output format, but not the resolution or codec of a finished file. |
| HTTP source, connection, resume and integrity information | Partial | Shows host, connection count and route. No resume capability or integrity. |
| Segmented transfer map from real engine data | Missing | Needs piece data from aria2 RPC. Nothing is drawn without it. |
| Connection activity indicators | Partial | The status-bar arrows light while data moves. There is no per-transfer indicator. |
| Smooth progress transitions | Not verified | A 0.4 s width transition on the progress bar (`App.css:750`). |
| Completion transition | Missing | |

## 4. Signature experiences

### FLUX Pulse

| Capability | Status | Evidence and notes |
|---|---|---|
| Current download and upload throughput | Verified | Status bar, fed by engine readings; review shots. |
| Active transfer count | Verified | View counts in the toolbar; review shots. |
| Queue state and remaining work | Partial | Counts per view only. No remaining bytes or time for the whole queue. |
| Network activity | Verified | Network chart in the Graphs panel; review shots. |
| Engine health | Verified | Status-bar engine state, and the offline state. |
| Disk availability | Verified | Status-bar free space. Audit run: `/system/info` reported the disk total and free space. |
| Expandable detailed view | Verified | Graphs panel (network, overview, history, storage); review shots. |
| A compact Pulse surface of its own | Partial | Built in the review directions only: a status-bar line (A), a sidebar meter (B) and a strip that folds away when idle (C), from the engine's own total rate. The current design still spreads the readings across the status bar and the Graphs panel. |

### FLUX Capture

| Capability | Status | Evidence and notes |
|---|---|---|
| Pasted URLs, several at once | Verified | `transfers.test.mjs` batch creation; browser (review each link). |
| Magnet links | Verified | `torrents.test.mjs` (local tracker and seed). |
| `.torrent` files | Verified | `torrents.test.mjs`, `capture.test.ts`. |
| Dragged files and links | Not verified | See section 2: works in the browser, not tried in the app. |
| Browser extension handoff | Verified | `extension-handoff.test.mjs` (tests 39–42). |
| Media URLs: video pages, HLS, DASH | Verified | `transfers.test.mjs` with local HLS and DASH fixtures. Real sites have not been tested. |
| Batch imports | Partial | Several links per paste, and URI lists from drops. No import from a file. |
| Inspect before adding | Verified | `transfers.test.mjs` (inspect HLS and DASH; preview filename). |
| Opt-in clipboard detection | Missing | |

### FLUX Command

| Capability | Status | Evidence and notes |
|---|---|---|
| ⌘K palette with keyboard-first navigation | Verified | Browser check; `match.test.ts`. |
| Add, search, workspaces, pause and resume all, retry failed, settings sections, themes, densities | Verified | Browser ("fedora", "theme light", "settings privacy"); `commands.tsx`. |
| Per-transfer actions: show, pause, resume, retry, show in folder | Verified | Browser (↵ shows and focuses the row). |
| Change bandwidth profiles | Missing | There are no profiles, and no speed-limit command. |
| Open finished files | Partial | The palette offers Show in folder, not Open. |
| Destructive commands keep their confirmation | Verified | The palette has no remove command, and ⌘⌫ opens the Remove dialog (browser). |

### FLUX Flow

| Capability | Status | Evidence and notes |
|---|---|---|
| RSS feeds and title rules that queue matching items (engine and CLI) | Verified | Audit run:<br>• a local feed held two items; the rule "weekly report" queued the matching one, and it completed;<br>• a second check queued nothing;<br>• `flx rss rules` listed the rule.<br>There is no automated test. |
| Flow in the desktop app | Missing | Engine and CLI only. |
| Download and categorize | Missing | Categories are used for display only; nothing moves files. |
| Download and verify a checksum | Missing | |
| Download and extract an archive safely | Partial | Opt-in through `FLUX_AUTO_EXTRACT` only, and archives containing links are refused. `security.test.mjs` covers the off default; the on path has no test. |
| Download media and convert | Partial | Audio-only and MP3 extraction can be chosen when adding (`transfers.test.mjs`), and Convert runs per transfer. There is no automatic rule. |
| Download and organise into a destination folder | Missing | There is no per-transfer destination. |
| Schedule transfers for a set time | Missing | |
| Bandwidth rules | Missing | |
| Notify when a batch completes | Missing | |
| Never runs downloaded files | Verified | `openable` tests refuse programs, scripts and installers (tests 64–65); extraction is off by default (`security.test.mjs`). |

### FLUX Lens

| Capability | Status | Evidence and notes |
|---|---|---|
| Filename | Verified | `transfers.test.mjs` ("preview and save the server filename…"). |
| Source domain | Partial | Shown in the inspector, not in the preview. |
| Estimated size | Not verified | Content-Length in `fileInfo`. |
| Media formats and resolution | Verified | `transfers.test.mjs` (inspect HLS and DASH, select a real rendition). |
| Codec | Missing | |
| Resume capability | Missing | Accept-Ranges is not reported. |
| Login requirement | Missing | |
| Available checksums | Missing | |
| Duplicate detection | Partial | Detected when adding (`transfers.test.mjs` duplicate), but not shown in the preview. |
| Destination | Missing | |
| Warnings | Partial | A failed preview explains why. There are no other warnings, such as for executable files. |

## 5. Download engine

| Capability | Status | Evidence and notes |
|---|---|---|
| HTTP and HTTPS | Verified | `transfers.test.mjs`; an untrusted certificate is rejected. |
| Parallel connections and range requests | Verified | `transfers.test.mjs` ("bandwidth profile uses parallel byte ranges…"). |
| Falls back to one connection when ranges are refused | Verified | `transfers.test.mjs` test 5. |
| Resume a paused transfer from its partial file | Verified | `transfers.test.mjs` test 3. |
| Recovery of transfers that were active at a crash | Verified | `launch.test.mjs`: a version 4 state file keeps every preference and comes back paused by default; with `resumeOnLaunch` on, transfers resume in saved order within the concurrency limit; a crash-left file resumes oldest first. |
| Duplicate detection | Verified | `transfers.test.mjs` test 1. |
| Redirects | Verified | `transfers.test.mjs` (`/redirect` 302). |
| Filenames: signed URLs, attachments, duplicate names | Verified | `transfers.test.mjs` tests 1, 9, 10. |
| Large files (over 4 GB) | Not verified | No test. |
| Queue: concurrency, order, Download next | Verified | `queue.test.mjs`, `settings.test.mjs`. |
| Automatic retry with bounded backoff (2 s doubling, at most 30 s) | Verified | `transfers.test.mjs` ("retry a failed link after the source recovers"). |
| Network timeouts | Verified | `network.test.mjs`: the failure classifier (timeouts, refused, reset, DNS, unreachable, proxy), and an outage with recovery. |
| Waiting for network with bounded retry | Verified | `network.test.mjs`: after its retries a transfer waits without holding a slot, keeps its place, resumes from the partial file when the source returns, never bypasses its proxy or Tor, and fails at the `networkWait` limit. Interface: `transferStatus.test.ts`; seen against a scratch engine (a refused port). |
| Persistent, durable, owner-only state | Verified | `security.test.mjs`, `state.test.mjs`. |
| Engine restart recovery | Verified | `queue.test.mjs`, `torrents.test.mjs`. |
| Disk space | Partial | Free space is reported. There is no check before a transfer starts, and no full-disk message. |
| Integrity | Partial | aria2 `--check-integrity` for torrents. No checksums for HTTP or media. |
| Clear error reporting | Verified | `torrents.test.mjs` ("…stops with a clear message"); the inspector diagnosis. |
| WebSocket efficiency | Verified | Lists no longer carry histories (measured in PERFORMANCE_REPORT). Per-frame batching is not measured. |
| Resource use measured | Partial | Engine memory measured from 0 to 10,000 records. Idle and active CPU are not measured. |
| Adaptive connection management | Partial | Only the single-connection fallback. |
| Global limit across all transfers | Partial | Optional `totalLimit` (off by default): web downloads (aria2, curl, yt-dlp) share one total through a loopback gate (`bandwidth.test.mjs`, measured in PERFORMANCE_REPORT). Torrents count toward it but are not held to a share. The findings of an independent security review of the gate are fixed, with tests. |
| Per-transfer limits | Partial | Torrents have their own limits (`torrents.test.mjs`). HTTP and media transfers take the engine-wide value, applied to each one. |
| Per-host connection limits | Missing | Connections are counted per transfer (aria2 `-x`/`-s`). |
| Priorities | Partial | The engine stores five priority levels, but the app offers only Download next. |
| Scheduled downloads | Missing | |
| Bandwidth profiles | Partial | One fast-mode switch (`highThroughput`, parallel ranges), with no named profiles. |
| Mirror URLs with integrity validation | Missing | |
| SHA-256 and other checksums | Missing | |
| Safe archive extraction | Partial | See FLUX Flow. |
| Destination rules | Missing | |
| Download groups and collections | Missing | |
| Recovery after sleep and wake | Missing | No dedicated handling: transfers rely on timeouts and retries, and this was never tested across a real sleep. |
| Improvements benchmarked against a baseline | Verified | PERFORMANCE_REPORT before-and-after tables. No speed claims are made. |

## 6. Torrents

| Capability | Status | Evidence and notes |
|---|---|---|
| Magnet metadata loading | Verified | `torrents.test.mjs` (magnet with a real local seed). |
| File selection and selective download | Missing | |
| Download and upload limits per torrent | Verified | `torrents.test.mjs`. |
| Seeding policy: seed time and upload limit; seeding frees its slot | Partial | `--seed-time` and the upload limit; `queue.test.mjs` (seeding frees its slot). There is no stop-after-ratio rule. |
| Ratio limit | Missing | |
| Peer information: connected peers, seeds, estimated leechers | Not verified | Parsed from aria2 and labelled as connected or estimated in Details. Not checked against a live swarm. |
| Tracker status | Missing | |
| Priorities | Partial | Queue order and Download next only. |
| Resume after restart | Verified | `torrents.test.mjs` (restart keeps a paused torrent and its limits). |
| Clear diagnostics for dead torrents | Verified | `torrents.test.mjs` / `queue.test.mjs` (stops after 10 minutes with a clear message). |
| Storage management | Partial | Storage breakdown chart. No torrent-specific tools. |
| Tor refused for torrents | Verified | `security.test.mjs` test 25. |

## 7. Media Studio

| Capability | Status | Evidence and notes |
|---|---|---|
| Convert, trim audio, reframe video and export (existing features kept) | Verified | `media-studio.test.mjs`. |
| 14 export formats (MP4, MOV, MKV, WebM, AVI, TS, MP3, M4A, AAC, WAV, FLAC, OGG, Opus, AIFF) | Verified | `media-studio.test.mjs`. |
| Choose a source from Downloads | Verified | Browser (CSP check opened an engine-streamed video, ready state 4). |
| Drop a file to import | Not verified | `onDrop` in `MediaStudio.tsx`. |
| Video preview | Verified | Browser; not tried in the packaged app. |
| Audio playback | Not verified | |
| Frame scrubbing | Verified | Engine frames (`media-studio.test.mjs`); range slider in the UI. |
| Timeline | Partial | Start and end fields for the audio cutter. No timeline. |
| Waveform from real audio | Missing | |
| Trim handles | Partial | Numeric start and end only. |
| Crop and reposition with aspect presets (9:16, square and others) | Verified | `media-studio.test.mjs` (reframe); drag and zoom in the UI. |
| Resolution and quality settings | Not verified | `quality` and `resolution` in the export schema. |
| Output size estimate | Missing | |
| Export progress | Partial | The export runs as a transfer in Downloads. The studio shows only Encoding, Saved or Export failed. |
| Export history | Partial | Exports appear in Downloads. There is no history in the studio. |
| Batch conversion | Missing | |
| Reusable export presets | Missing | |
| Video compression | Partial | Quality levels and resolution only. No compression to a target size. |
| Audio extraction | Verified | `media-studio.test.mjs` audio exports. |
| Video to GIF | Missing | |
| Image conversion | Missing | |
| Metadata inspection | Partial | ffprobe reads duration and dimensions. There is no metadata view. |
| Metadata removal | Missing | |
| Thumbnail generation | Partial | Preview frames and the engine's thumbnail route. No thumbnail export. |
| Several clips from one source | Missing | |
| Audio normalisation | Missing | |
| Subtitles | Missing | |
| Hardware acceleration | Missing | Software encoders only (libx264, libvpx-vp9). VideoToolbox was not evaluated. |

## 8. Browser extension (FLUX Capture)

Extension rows were checked on 2026-12-24 in a scratch Chrome profile against a scratch engine ([`verification/EXTENSION.md`](verification/EXTENSION.md)).

| Capability | Status | Evidence and notes |
|---|---|---|
| Redesign in the FLUX design system | Verified | Scratch Chrome 159 (`verification/EXTENSION.md`); leftover Kelex colours fixed in `b2e2278`. |
| Light and dark themes | Missing | The popup is dark only (`color-scheme: dark`). |
| FLUX branding and icons | Verified | Name, menus, icons and notifications in a scratch Chrome (`verification/EXTENSION.md`). |
| Link capture (context menu on links, images, video, audio, selection, page) | Verified | Paste, context menu, file-link click, `<a download>` and fallback to Chrome when the engine is down (`verification/EXTENSION.md`). |
| Media detection (`webRequest` sniffing, page players) | Verified | MP4, MP3 and HLS, badge and player button, against a local fixture site (`verification/EXTENSION.md`). |
| Review links before sending | Verified | Review window for a file and for HLS through yt-dlp (`verification/EXTENSION.md`). |
| Format selection | Partial | Quality and MP3 only. |
| Batch link selection | Verified | A selection or a pasted list queues every link (fixed in `b2e2278`; `extension-handoff.test.mjs`). Collecting every link on a page is not offered. |
| Desktop handoff only to a proven, paired engine | Verified | `extension-handoff.test.mjs` tests 39–42. |
| Engine discovery (3001, then 3002; answers `flux` or `kelex`) | Verified | `extension-handoff.test.mjs` test 40. |
| Engine unavailable state and reconnection | Verified | Scratch Chrome: engine down, then reconnected on the second port within 0.5 s. |
| Transfer status in the popup | Verified | Pause, resume and retry from the popup (`verification/EXTENSION.md`). |
| Cookies shared only after an opt-in and a permission grant | Partial | Scratch Chrome with a synthetic cookie: off sends none; on sends only the link's own host's cookie; off again gives the permission back (fixed in `b2e2278`). Chrome's permission dialog itself was not seen (headless grants it). |
| Permissions explained and kept narrow | Partial | Cookies are optional. Host access to all sites, plus `tabs`, `webRequest`, `webNavigation` and `notifications`, remain (F-16 open). |
| Per-site preferences and capture rules | Missing | |
| Opt-in download interception | Missing | No `downloads` permission. |
| Fallback to the browser's own download | Missing | |
| Fixed extension ID | Deferred | A key fixes the ID permanently; that is the owner's decision (F-16). |

## 9. Desktop integration

| Capability | Status | Evidence and notes |
|---|---|---|
| Native window: resizing, minimum 900 × 600 | Not verified | `tauri.conf.json`. |
| Traffic lights | Not verified | Overlay title bar, at position (12, 21). |
| Native file pickers | Not verified | HTML file inputs in New download and Media Studio, which open WebKit's system panel. |
| Drag and drop in the packaged app | Not verified | `dragDropEnabled: false`, so HTML5 drops reach the page. |
| macOS menu bar | Verified | `menu.rs`; ids and enable rules unit-tested. In a scratch build the menus, their enabled state and the items pressed acted as labelled. Help, Services and Cut/Copy/Paste were deliberately not pressed ([`verification/NATIVE_DESKTOP.md`](verification/NATIVE_DESKTOP.md)). |
| Tray or menu bar icon | Missing | Tray artwork exists (`brand/source/tray-*.svg`), but there is no tray code. |
| Keep downloading with the window closed | Missing | There is no background mode and no Dock reopen handler. |
| Native notifications | Missing | |
| Dock progress | Missing | The Dock icon is set, but shows no progress. |
| Reveal in Finder | Not verified | `reveal_download` command; not clicked in the packaged app. |
| Open a finished file; programs, scripts and installers refused | Not verified | The refusal is verified by `openable` tests 64–65 and a Rust unit test. Opening a file has not been tried in the app. |
| In-page shortcuts: ⌘K ⌘N ⌘F ⌘, ⌘1 ⌘2 Space ⌘⌫ ⌘A Esc Shift+arrows | Verified | Browser. |
| Menu shortcuts in the packaged app | Not verified | |
| `magnet:` and `.torrent` associations | Deferred | Must not be registered on the owner's Mac during testing. |
| Sleep and wake recovery | Missing | |
| Engine stops when the app quits or is killed | Verified | `engine-lifecycle.test.mjs` 3 of 3 on the scratch app; `processes.test.mjs`. |
| Sidecar engine reused after a proof check | Verified | `engine-lifecycle.test.mjs`. |
| Close window, quit app and stop engine are distinct | Missing | |
| Launch at login | Deferred | Must not register login items during testing. |
| Auto-update | Deferred | Needs signing and a release channel: owner decisions (F-17). |

## 10. Settings

| Capability | Status | Evidence and notes |
|---|---|---|
| Settings workspace: Transfers, Speed, Privacy, Browser, Appearance | Verified | Browser check against the engine, recorded in TEST_REPORT. |
| All suggested categories | Partial | 5 of the 14 suggested categories exist. Missing: General, Workspace (it lives in the Appearance and layout dialog), Torrents, Media Studio, Automation, Notifications, Advanced, and About (a dialog). |
| Searchable settings | Partial | Each section opens from FLUX Command. There is no search field in Settings. |
| Settings fixed by a variable shown read-only | Verified | `settings.test.mjs`; browser. |
| Preferences kept through upgrades with versioned migrations | Verified | `layout-model.test.ts`; `settings.test.mjs` (version 1 to version 2); `brand-migration.test.mjs`. |

## 11. Future-facing capabilities

| Capability | Status | Evidence and notes |
|---|---|---|
| Local organisation suggestions | Missing | |
| Smart recovery | Partial | `diagnosis()` explains errors, with Retry and Retry failed; the engine retries over IPv4. No guided recovery. |
| Transfer planning | Missing | |
| Network profiles (performance, background, balanced, metered, overnight) | Missing | |
| Local automation without programming | Partial | RSS rules only (see FLUX Flow). |
| Optional AI features | Missing | Not evaluated. Nothing depends on AI. |
| Remote control design | Missing | No trust model is documented. `FLUX_ALLOW_REMOTE=1` is a plain-HTTP escape hatch, not a remote-control feature. |

## 12. Architecture

| Capability | Status | Evidence and notes |
|---|---|---|
| Large files split into components | Partial | Queue, inspector, settings, palette and Media Studio are separate components. `App.tsx` still has 1,473 lines and `App.css` 2,224. |
| One canonical transfer model | Partial | The engine has `models/download.ts`; the interface keeps its own `Job` type (`downloads.ts`). |
| CLI compatibility: `flx`, `fluxctrl`, `kelex`, `kelex-cli`, `kelexd-cli` | Verified | `backend/package.json` bin; `cli-qualities.test.mjs`. |
| Dependency health | Verified | `npm audit` clean for the engine and the interface (F-10, 2026-12-24). |

## 13. Security and privacy

Status per finding in [`SECURITY_REVIEW.md`](SECURITY_REVIEW.md).

| Capability | Status | Evidence and notes |
|---|---|---|
| F-01 Token on every request; extension pairing | Verified | `security.test.mjs` tests 27–29. |
| F-02 Host check against DNS rebinding | Verified | `security.test.mjs` test 18. |
| F-03 Path confinement; extraction opt-in | Verified | `security.test.mjs` tests 21 and 26. |
| F-04 Exports accept known sources only | Verified | `security.test.mjs` test 22. |
| F-05 Origin allowlist | Verified | `security.test.mjs` tests 18–19. |
| F-06 Engine proves itself before clients send a token | Verified | `extension-handoff.test.mjs`; Rust unit test. |
| F-07 Credential storage | Partial | Owner-only file, logins off argv. Keychain path through the app and a journalled migration, tested with stand-ins (`credentials.test.mjs`); built only with `--features keychain`, not yet tried on a real keychain. |
| F-08 Tor: `socks5h`; torrents refused | Verified | `security.test.mjs` test 25. The `socks5h` default itself is not tested. |
| F-09 Quarantine attribute on downloads | Not verified | `utils/quarantine.ts`. |
| F-10 Dependency vulnerabilities | Verified | `npm audit`. |
| F-11 Content Security Policy and minimal window permissions | Verified | Chrome against the production build with the shipped policy; the scratch app reached its engine. |
| F-12 Extractor update | Partial | It needs a full-control token. Signature checks are open. |
| F-13 Sensitive data in logs and broadcasts | Partial | Query strings are kept out of logs. Proxy and browser context still appear in payloads. |
| F-14 SSRF from untrusted content | Missing | |
| F-15 Resource exhaustion | Missing | |
| F-16 Extension permissions and ID | Partial | Tokens are bound to the origin. The ID and permission scope are open. |
| F-17 Signing and notarization | Deferred | Needs a paid Apple account: the owner's decision. |
| F-18 Refuses to listen beyond loopback unless asked | Verified | `security.test.mjs` test 20. |
| F-19 Proxy trust, CORS credentials, personal tool configs | Partial | |
| No telemetry or analytics | Verified | grep of every package and source tree: no analytics, telemetry or crash-reporting code. |
| Never commits personal data | Verified | Secret scan before every commit (session records); `design/review/` is git-ignored. |

## 14. Performance

| Capability | Status | Evidence and notes |
|---|---|---|
| Queues of 0, 115, 1,015 and 10,015 transfers | Verified | PERFORMANCE_REPORT (`scripts/perf/queue.mjs`). |
| Input response during transfers | Verified | PERFORMANCE_REPORT, "Responding to input". |
| Engine list time, payload and memory at 0 to 10,000 records | Verified | PERFORMANCE_REPORT (`scripts/perf/engine.mjs`). |
| State writes while transfers move | Verified | PERFORMANCE_REPORT (before and after). |
| Cold and warm start of the desktop app | Missing | |
| Idle CPU and memory | Missing | |
| CPU and memory during transfers | Missing | |
| WebSocket event processing | Missing | The measurement does not exercise per-frame batching. |
| Media preview, chart rendering | Missing | |
| Transfer throughput | Missing | No benchmark, and no speed claims. |
| Sidecar start | Partial | Engine start to first list measured at 244–406 ms. The packaged sidecar was not measured. |
| App bundle size | Missing | |

## 15. Testing

| Capability | Status | Evidence and notes |
|---|---|---|
| Unit tests | Verified | 11 frontend test files and 11 Rust unit tests. |
| Backend API and integration tests | Verified | `backend/test/*`. |
| Transfer lifecycle tests | Verified | `transfers.test.mjs`, `torrents.test.mjs`, `queue.test.mjs`. |
| Extension handoff tests | Verified | `extension-handoff.test.mjs`. |
| Media processing tests | Verified | `media-studio.test.mjs`. |
| Desktop lifecycle test | Verified | `engine-lifecycle.test.mjs`, run against the scratch app. |
| Migration tests with synthetic fixtures | Verified | `brand-migration`, `settings`, `queue`, `layout-model`. |
| Security regression tests | Verified | `security.test.mjs`. |
| Interface rendering and interaction tests | Missing | Only manual browser checks. |
| Accessibility checks | Partial | Manual DOM checks (grid roles, tab stops, live region). No automated check, and no VoiceOver run. |
| Performance tests | Partial | `scripts/perf/*` run by hand; not part of `npm test`. |
| Failures: server error and recovery, invalid URL, redirects, damaged state, invalid settings, engine restart | Verified | `transfers.test.mjs`, `security.test.mjs`, `settings.test.mjs`, `queue.test.mjs`. |
| Failures: disk full, invalid torrent, missing tools, damaged partial file, WebSocket disconnect, failed conversion, permission errors | Missing | No tests. |
| Simulated, browser, native and real-engine results kept apart | Verified | TEST_REPORT sections. |
| No Windows or Linux claims | Verified | Never built there, and recorded as such. |

## 16. Rebrand

| Capability | Status | Evidence and notes |
|---|---|---|
| Name FLUX and tagline "Control the flow." | Verified | App title, About, README; `version.test.mjs`. |
| Repository renamed to `0xakikp/flux` | Verified | Audit run: `gh repo view` returned `0xakikp/flux` (public, unchanged), and `git remote -v` gives `git@github.com:0xakikp/flux.git`. |
| Local folder renamed | Deferred | Running processes depend on the path, and renaming it means pairing the extension again. The owner's decision. |
| Four or more logo concepts, kept | Verified | `brand/concepts`: 5 concepts, Lanes and Conduit refinements, a wordmark alternative. |
| Wordmark, symbol, lockups; black, white, light and dark | Verified | `brand/source/*.svg`. |
| Canonical SVG and generation script | Not verified | `brand/scripts/generate.mjs`; its outputs are committed. Not re-run in this audit. |
| macOS app icon | Verified | `icon.icns` is bundled in the scratch app (`Contents/Resources`). |
| Windows and Linux icons | Not verified | `icon.ico` and PNGs. Never built on those systems. |
| Extension icons | Not verified | `extension/icons`. |
| Favicon | Not verified | `frontend/public/favicon.svg`. |
| Tray and menu bar icons | Partial | Drawn, but there is no tray. |
| Notification icons | Missing | There are no notifications. |
| CLI banner | Not verified | `cli/intro.ts`. |
| Startup identity: mark fades in, reduced-motion aware | Not verified | `frontend/index.html`. |
| About screen branding | Not verified | `About.tsx`. |
| Installer branding | Partial | DMG and NSIS artwork in `brand/source`, not wired into the bundle config. |
| README branding | Verified | README lockup. |
| Social preview image | Deferred | The owner said not to upload it yet. |
| Motion language derived from the logo | Partial | Only the startup mark. |
| Feature names used where they help | Partial | FLUX Command and FLUX Capture appear in the product. Pulse, Flow and Lens have no surface of their own. |
| CLI named `flux` | Deferred | `flux` collides with the Flux CD CLI, so `flx` and `fluxctrl` were chosen and `kelex` kept. |
| `KELEX_*` variables still work | Verified | `brand-migration.test.mjs` test 4. |
| Existing folders, storage keys, extension handshake and state kept | Verified | `brand-migration.test.mjs` tests 1–5, `layout-model.test.ts` test 56, `extension-handoff.test.mjs` test 40. |
| Bundle ID `com.kelex.downloadengine` kept | Deferred | Changing it would orphan macOS permissions and WebKit storage. It is kept until a tested migration exists. |
| Brand availability review | Verified | [`BRAND_AVAILABILITY.md`](BRAND_AVAILABILITY.md). |
| Rebrand in the review board (old branding, concepts, applied identity) | Partial | The concepts are in `brand/concepts` but not in the review board. |

## 17. Deliverables and process

| Capability | Status | Evidence and notes |
|---|---|---|
| AGENTS.md, CLAUDE.md and the 14 docs, plus the brand docs | Verified | All present. |
| Offline review board with baseline, alternatives, selected design, before and after, recordings, features, architecture, performance, security, tests, limitations and decisions | Partial | `screens/rc/index.html` shows the current design across sizes and themes. It has no alternatives, recordings or before-and-after board; the rest is in the docs. |
| ZIP in Downloads | Verified | `flux-review-2026-12-24.zip`, made by the main session (SESSION_HANDOFF). |
| Locally runnable macOS release candidate | Verified | Scratch build `FLUX RC Test.app` (ad-hoc signed), lifecycle test 3 of 3. |
| Dedicated branch, pushed checkpoints, no force push, `main` untouched | Verified | `origin/feat/kelex-next` = `333f3ef` at the start of this audit; `main` = `359679e`. |

## 18. Briefs in progress (2026-12-24)

The main session and its forks are working on these. Each row gives the state at the time of this audit.

| Capability | Status | Evidence and notes |
|---|---|---|
| Isolation incident: root cause, safeguards, regression tests | Verified | `891c53f`: `isolation.test.mjs` (6 tests), the guard in every test file, `scripts/run-tests.mjs`; [`INCIDENT_2026-12-24.md`](INCIDENT_2026-12-24.md). |
| Isolated paths for test and development builds, checked where macOS really writes them | Missing | In progress. |
| Native verification of the packaged app (the list in brief task 2) | Missing | In progress. |
| Extension verification in an isolated Chromium | Verified | 38 checks: 35 verified, 1 partial, 2 not implemented ([`verification/EXTENSION.md`](verification/EXTENSION.md)). |
| Global bandwidth limit behind a reversible flag | Partial | `totalLimit`, off by default, for web downloads; torrents not yet held to a share ([`design/GLOBAL_BANDWIDTH.md`](design/GLOBAL_BANDWIDTH.md)). |
| Credential migration against a mock credential store | Verified | `credentials.test.mjs` (11 tests, including SIGKILL mid-move); [`design/CREDENTIAL_STORE.md`](design/CREDENTIAL_STORE.md). |
| Final quality pass with independent reviewers | Missing | Pending. |
| Design directions A (Refined Precision), B (Adaptive Workspace), C (FLUX Flow), with a comparison board including the baseline | Verified | Browser shots and recordings on the offline board (`design/review/kelex-next/explore/`). Review builds only; production unchanged until the owner chooses. |
| Inspector content that adapts to completed, active and failed transfers | Partial | Built in the review directions (browser shots). The current design's Details pane does not change layout with the state. |
| Row content that depends on state, with stable alignment | Partial | Built in the review directions (contextual cells in A and B, groups in C); not in the current design. |

## Platforms

| Platform | Status |
|---|---|
| macOS, Apple silicon | Built and run (scratch app) |
| macOS, Intel | Not tested |
| Windows | Configured, never built or run |
| Linux | Configured, never built or run |
