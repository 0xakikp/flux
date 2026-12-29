# Feature matrix

Every capability the owner asked for, and what the code actually does. Audited on 2026-12-24 against `feat/kelex-next` at `333f3ef`, and updated the same day for the credential store, the total download limit, the extension verification, the design directions, network recovery and Direction D (merged up to `c61ad04`). Updated on 2026-12-25 for the release candidate (`4fe300e`): network privacy, the per-transfer direct connection for torrents, FLUX Command and the shared action registry, and the packaged-app runs. The requirements are the five owner briefs: the original autonomous programme, the FLUX rebrand, the consolidation and verification brief, the design refinement brief, and Direction D: Adaptive Flow.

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
- **Test file** (`*.test.*`): from the suite run for this audit. The first audit ran 83 tests; the latest run passed all 253 with a scratch `HOME` on 2026-12-25 ([`TEST_REPORT.md`](TEST_REPORT.md)).
- **Audit run**: exercised for this audit against a scratch engine on port 3601, with a local fixture server on port 3699.
- **Browser**: a headless-Chrome check against an isolated engine, recorded in [`TEST_REPORT.md`](TEST_REPORT.md). It shows the web layer, not the packaged app.
- **Scratch app**: a packaged scratch build with a scratch identifier (`com.flux.nativetest` and `com.flux.dreviewtest` on 2026-12-24; `com.flux.rctest` and `com.flux.probetest` for the release candidate on 2026-12-25).
- **Code**: read, but not exercised.

## Summary

| Status | Rows |
|---|---:|
| Verified | 172 |
| Not verified | 24 |
| Partial | 63 |
| Missing | 63 |
| Deferred | 9 |
| **Total** | **331** |

Counted from the rows below on 2026-12-25 for the release candidate (`4fe300e`), by each row's Status cell; the platform table at the end is not counted. The 2026-12-24 summary (327 rows) had not been recounted after that day's last changes: its rows already held 168 verified, 28 not verified, 63 missing and 9 deferred. Four rows moved from not verified to verified on 2026-12-25, from the packaged-app runs (a Studio drop, the window's minimum size, the traffic lights) and the progress glide's measurement. Rows that once said "review builds only" now describe the release.

The biggest gaps, by the owner's own priorities:

- **Not yet verified in the packaged app:** drags from Finder and a browser, file pickers, Open and Reveal. They need a person at the window ([`verification/MANUAL_CHECKLIST.md`](verification/MANUAL_CHECKLIST.md)). The native window and menus, and Media Studio's playback, trim, export, Stop and Retry, were verified in scratch builds ([`verification/NATIVE_DESKTOP.md`](verification/NATIVE_DESKTOP.md)).
- **Not built:**
  - FLUX Flow in the app;
  - scheduling;
  - checksums;
  - named bandwidth profiles;
  - a global speed limit for torrents (web downloads can share one total, behind a setting);
  - torrent file selection;
  - notifications and a tray;
  - batch export, and export presets people can save, in Media Studio.
- **Design:** Direction D is the only interface (D-24). Directions A, B and C are archived in `design/archive/directions-2026-12-24/`. The consolidated app ran as a packaged scratch build on 2026-12-25.

---

## 1. Design system and visual work

| Capability | Status | Evidence and notes |
|---|---|---|
| Three distinct, working design directions kept for review (Phase 02) | Verified | Directions A, B and C ran on the real components in review builds (`bbaae05`). Browser: 160 shots at three sizes and three themes against a scratch engine, plus recordings, on the offline board `design/review/kelex-next/explore/index.html`. The owner chose D, drawn from all three (D-24); A, B and C are archived in `design/archive/directions-2026-12-24/` (last live in `b63018f`). |
| Themes: Obsidian, Graphite, Light, System, each complete | Verified | Token sets in `index.css`. 90 review shots: 7 views × 3 themes × 4 sizes, plus System with macOS dark and light (`screens/rc`, browser). |
| Semantic tokens for colour, type, spacing, radius, elevation and motion | Verified | `index.css`, [`DESIGN_SYSTEM.md`](DESIGN_SYSTEM.md). No colour literals anywhere in `frontend/src` outside `index.css` (grep). |
| Typography evaluated: Inter, Geist, system, JetBrains Mono | Partial | Compared side by side in the review directions: system (A), Inter (B), Geist and Geist Mono (C). D uses Geist and Geist Mono, bundled as woff2 subsets with the OFL (`frontend/src/fonts/`), so nothing is fetched from the network. JetBrains Mono not tried. |
| Tabular numerals for speeds, sizes, percentages | Verified | 25 `tabular-nums` rules and the `.num` class (counts in the sidebar, Pulse and Flow); visible in the review shots. |
| Density: Compact, Balanced, Relaxed; Balanced for new installs | Verified | `layout-model.test.ts` ("fresh install gets balanced density"). |
| Customised rows, columns, thumbnails and charts kept across upgrades | Verified | `layout-model.test.ts`, tests 50–56. |
| Motion tokens and reduced motion | Verified | `--m-*` tokens (90–240 ms) and a reduced-motion rule. The inspector's dock, the sidebar's modes, the Flow and Table switch and the folds are CSS transitions that reverse part-way (D-27); measured mid-transition in headless Chrome and recorded reversed (`design/review/kelex-next/rc/visual/interrupted-transitions*.mp4`, local). |
| Screenshots at 900×600, 1280×800, 1440×900, 1920×1080 | Verified | `screens/rc`, taken in headless Chrome, not in the native window. |
| Screenshots of sidebar expanded and collapsed | Verified | D-24 brought the sidebar back. Expanded at 1280 px and a rail at 900 px in every theme, and a rail at 1280 px with the inspector open (`design/review/kelex-next/rc/visual/after/`, local, browser). The hidden mode was measured (width 0, `inert`) but not captured on its own. |
| Interaction recordings (video or GIF) | Verified | Recordings of D in `design/review/kelex-next/d/` and of reversed transitions in `rc/visual/` (local, headless Chrome against a scratch engine). |
| Screenshots of notifications | Missing | FLUX has no notifications. |

## 2. Downloads workspace

| Capability | Status | Evidence and notes |
|---|---|---|
| Native-style title bar: overlay, traffic lights, drag region | Verified | In a scratch build, the window dragged by its top bar, zoomed on double-click, resized to its 900×600 minimum, and minimised and restored with the traffic lights. The mark sits 3–4 px from the zoom button ([`verification/NATIVE_DESKTOP.md`](verification/NATIVE_DESKTOP.md)). |
| Collapsible navigation sidebar | Verified | Direction D's sidebar: views and file types, expanded, a rail or hidden, adapting to the window (D-24, which supersedes D-02). Browser captures (section 19, and `design/review/kelex-next/rc/consolidation/`). |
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
| Empty and offline states | Partial | "No downloads yet" is in the review shots of every design, taken against a second, empty scratch engine. A transfer that waits for its network shows a countdown in its row and inspector (`transferStatus.test.ts`; recordings of D). The engine-offline state (`?demo=offline`) is not in the shots, and there is no separate loading screen. |
| Thousands of transfers stay responsive | Verified | [`PERFORMANCE_REPORT.md`](PERFORMANCE_REPORT.md): 10,015 rows, 24 rows in the DOM, first rows in 133 ms; browser check at 1,015 rows. |

## 3. Inspector and transfer visualization

| Capability | Status | Evidence and notes |
|---|---|---|
| Inspector docked at the bottom | Verified | Browser and review shots. |
| Inspector docked on the right | Verified | The default for new installations (D-24); under 1000 px it moves to the bottom until the window widens. Upgrades keep it at the bottom, where the activity pane was (D-25). Browser captures. |
| Compact collapsed inspector | Verified | One line that still names the selection, from the inspector's own button or Appearance and layout › Inspector › One line. Browser captures. |
| Inspector hidden completely, remembered | Verified | `layout-model.test.ts` ("collapsed pane honoured"). |
| Details section: source, type, size, speed, ETA, route | Verified | Browser. |
| Activity section: live speed history | Verified | A canvas chart at the display's pixel ratio of the last 60 real readings (`LiveChart.tsx`), with waiting and offline states. Browser ("Peak 116.4 KB/s · last 60 readings"), `history.test.ts`, `chart.test.ts`. |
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
| Smooth progress transitions | Verified | Bars glide to each reading over 1 s with a transform that runs on the compositor (`transition: transform 1s linear`, `Flow.css`, `progressGlide.ts`), only while on screen; measured in [`PERFORMANCE_REPORT.md`](PERFORMANCE_REPORT.md#progress-glide-on-the-compositor-2026-12-25). Reduce motion turns it off. |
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
| A compact Pulse surface of its own | Verified | The Pulse strip: the engine's total rate, the last 90 seconds as a line, counts and a Monitor that opens the activity charts; it folds away when nothing moves or the engine is offline. Each direction tried one (a status-bar line in A, a sidebar meter in B, a strip in C); D kept the strip. |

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
| ⌘K command field with keyboard-first navigation | Verified | Rebuilt on 2026-12-25: groups with headers, ranking, per-group caps and Show all; ↑ ↓, PageUp/PageDown, Home/End, Tab between groups, Escape clears, then leaves a scope, then closes; Backspace on an empty field leaves a scope; focus trapped and returned; combobox, listbox and `aria-activedescendant` with a polite result count. 25 checks in headless Chrome with CDP keys ([`design/DIRECTION_D.md`](design/DIRECTION_D.md#flux-command)); `command-model.test.ts`, `match.test.ts`. |
| Add, search, workspaces, pause and resume all, retry failed, settings sections and single settings, views, Flow/Table, inspector dock, sidebar, themes, densities | Verified | Browser: a single setting opens Settings with focus on its control ("transfers at once"); a pasted link offers Add as a download, which opens New download without adding it; `commands.tsx`. |
| Selection and transfer actions: pause, resume, retry, open, show in Finder, copy link, download again, Media Studio, remove | Verified | The row menu's choices from the one action model (D-26: `actionModel.ts`; `actionModel.test.ts`, `command-model.test.ts`). Transfers are found by name, address and status with their live state, progress and speed; ↵ shows the transfer in Flow or Table with the inspector, ⌘↵ runs its main action (browser). |
| Change bandwidth profiles | Missing | There are no profiles, and no speed-limit command. |
| Open finished files | Partial | Open is offered in the desktop app for a finished file, as in the context menu (`command-model.test.ts`). The desktop app was not built in this pass, so it was not seen there. |
| Destructive commands keep their confirmation | Verified | Remove… in the Selection group opens the Remove dialog ("Remove 1 transfer?"), and Escape leaves the queue unchanged (browser). |
| Keyboard shortcuts view | Verified | `?` in the command field lists the shortcuts from the menu's own accelerators (`menuAccelerators`, checked against `menu.rs` by `command-model.test.ts`) and the queue's keys (browser). |

### FLUX Flow

| Capability | Status | Evidence and notes |
|---|---|---|
| RSS feeds and title rules that queue matching items (engine and CLI) | Verified | Audit run:<br>• a local feed held two items; the rule "weekly report" queued the matching one, and it completed;<br>• a second check queued nothing;<br>• `flx rss rules` listed the rule.<br>`network-routing.test.mjs`: scheduled and manual checks go through Tor by the default or the feed's own choice (or directly by that choice), queue their items on the same route, are refused with the reason when Tor is down, and a version 1 `rss.json` loads and is saved as version 2. |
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
| Tor refused for torrents | Verified | `security.test.mjs` (Tor refused); `settings.test.mjs`: with Tor as the default, a magnet without a route choice, with Tor or with a proxy is refused with the reason, and one that chooses a direct connection (`useTor: false`) is added. New download asks for that choice for the one torrent and a confirmation, with Add disabled until both (`newDownloadModel.test.ts`; checked in headless Chrome against an isolated engine, Obsidian and Light: nothing sent before the confirmation, aria2 given no proxy, the Tor setting unchanged). Retries keep the route, and a paired browser cannot choose direct (`torrent-direct.test.mjs`). The inspector names the route (`transferStatus.test.ts`). |
| Torrent search through the route | Verified | `network-routing.test.mjs`: through Tor by the default or `useTor=true` (names resolved by Tor), directly with `useTor=false`, and refused (502) when Tor is down. Only from the API and `flx search`. |

## 7. Media Studio

| Capability | Status | Evidence and notes |
|---|---|---|
| Convert, trim audio, reframe video and export (existing features kept) | Verified | `media-studio.test.mjs`. |
| 14 export formats (MP4, MOV, MKV, WebM, AVI, TS, MP3, M4A, AAC, WAV, FLAC, OGG, Opus, AIFF) | Verified | `media-studio.test.mjs`. |
| Choose a source from Downloads | Verified | Browser (CSP check opened an engine-streamed video, ready state 4). |
| Drop a file to import | Verified | Scratch app (2026-12-25): a `drop` carrying a `File` on the stage loaded it from its `blob:` address and played it ([`verification/NATIVE_DESKTOP.md`](verification/NATIVE_DESKTOP.md#release-candidate-2026-12-25)). A real drag from Finder is in the manual checklist. |
| Video preview | Verified | Browser, and the scratch app: the engine-streamed clip loaded to ready state 4 with its first frame shown before Play, and played 2.9 s in 3 s with no dropped frames ([`verification/NATIVE_DESKTOP.md`](verification/NATIVE_DESKTOP.md#release-candidate-2026-12-25)). |
| Audio playback | Verified | Browser: an AAC source plays through the Studio's audio element, with the canvas waveform as the timeline (`rc/studio/after/`). Scratch app: the video's audio track loaded and played unmuted; WebKit does not report decoded audio, and it was not checked by ear. |
| Frame scrubbing | Verified | Engine frames (`media-studio.test.mjs`); range slider in the UI. |
| Timeline | Verified | A ruler, a filmstrip from the engine's frames, the waveform, trim handles and a playhead (`StudioTimeline.tsx`). The ruler's labels never meet or run past the end at any width, with minor ticks where there is room (`studio-model.test.ts`); the transport folds to icons under 640 px. There is no zoom. Browser captures at 900, 1280 and 1440 px in `design/review/kelex-next/rc/studio/after/`. |
| Waveform from real audio | Verified | The engine route `GET /convert/source/:id/waveform` (peak and RMS per bucket from one FFmpeg decode) is verified by `studio-media.test.mjs`. Media Studio draws it on a canvas at the device pixel ratio from two cached layers, redrawn in an animation frame; no long tasks while dragging a handle or the split ([`PERFORMANCE_REPORT.md`](PERFORMANCE_REPORT.md)). |
| Trim handles | Verified | Frame-accurate: trim points are boundaries of the source's frames at ffprobe's exact rate (hundredths for audio). I and O at the playhead, Start and End typed as seconds or m:ss, handles with 24 px targets that snap to the playhead, never cross and keep a 0.1 s minimum. Every preset's export is within one frame of a 90-frame trim at 30000/1001 (`studio-presets.test.mjs`, `studio-model.test.ts`; browser run in `rc/studio/work/`). |
| Crop and reposition with aspect presets (9:16, square and others) | Verified | `media-studio.test.mjs` (reframe); drag and zoom in the UI. |
| Resolution and quality settings | Not verified | `quality` and `resolution` in the export schema. |
| Output size estimate | Missing | |
| Export progress | Verified | FFmpeg's progress (`out_time` over the clip's length), the time taken and the bytes written, with Stop, which ends FFmpeg's process group and removes the partial file; a stopped, failed or interrupted export offers Retry (`studio-media.test.mjs`, `studio-presets.test.mjs`; browser recording `rc/studio/work/studio-trim-export-cancel.mp4`). The export also runs as a transfer in Downloads. In the scratch app: an MP4 export of a trim, Stop on a WebM export (partial file removed) and Retry, checked with ffprobe ([`verification/NATIVE_DESKTOP.md`](verification/NATIVE_DESKTOP.md#release-candidate-2026-12-25)). |
| Export history | Partial | Exports appear in Downloads, and Media Studio lists the engine's conversions with Show in Downloads and Open as source. |
| Batch conversion | Missing | |
| Reusable export presets | Partial | Media Studio offers presets that fit the source and tool, each a real format, quality and size. Each of the 11 is exported in `studio-presets.test.mjs` and checked with ffprobe: container, codecs, picture size, crop ratio and length. They are fixed; people cannot save their own. |
| Video compression | Partial | Quality levels and resolution only. No compression to a target size. |
| Audio extraction | Verified | `media-studio.test.mjs` audio exports. |
| Video to GIF | Missing | |
| Image conversion | Missing | |
| Metadata inspection | Partial | ffprobe now reads size, container, bit rate, frame rate, sample rate and channels as well as duration and dimensions (`studio-media.test.mjs`); Media Studio shows them under the file name. There is no metadata editor. |
| Metadata removal | Missing | |
| Thumbnail generation | Partial | Preview frames and the engine's thumbnail route. No thumbnail export. |
| Several clips from one source | Missing | |
| Audio normalisation | Missing | |
| Subtitles | Missing | |
| Hardware acceleration | Missing | Software encoders only (libx264, libvpx-vp9). VideoToolbox was not evaluated. |

## 8. Browser extension (FLUX Capture)

Extension rows were checked on 2026-12-24 in a scratch Chrome profile against a scratch engine, and again on 2026-12-25 after the pairing stepper and refusal notice (55 checks: 54 verified, 1 partial) ([`verification/EXTENSION.md`](verification/EXTENSION.md)).

| Capability | Status | Evidence and notes |
|---|---|---|
| Redesign in the FLUX design system | Verified | Direction D redesign of the popup and review window: lifecycle groups, state sentences with the diagnosis, a live rate line, detected media (`extension-handoff.test.mjs`, 16 tests); 50 checks in a scratch Chrome 159, 49 verified and 1 partial ([`verification/EXTENSION.md`](verification/EXTENSION.md)). No remote loads and no new permissions. |
| Light and dark themes | Verified | The redesigned popup and review window follow the system theme or a chosen Appearance (System, Dark, Light). 18 states captured in both themes in a scratch Chrome ([`verification/EXTENSION.md`](verification/EXTENSION.md)). |
| FLUX branding and icons | Verified | Name, menus, icons and notifications in a scratch Chrome (`verification/EXTENSION.md`). |
| Link capture (context menu on links, images, video, audio, selection, page) | Verified | Paste, context menu, file-link click, `<a download>` and fallback to Chrome when the engine is down (`verification/EXTENSION.md`). |
| Media detection (`webRequest` sniffing, page players) | Verified | MP4, MP3 and HLS, badge and player button, against a local fixture site (`verification/EXTENSION.md`). |
| Review links before sending | Verified | Review window for a file and for HLS through yt-dlp (`verification/EXTENSION.md`). |
| Format selection | Partial | Quality and MP3 only. |
| Batch link selection | Verified | A selection or a pasted list queues every link (fixed in `b2e2278`; `extension-handoff.test.mjs`). Collecting every link on a page is not offered. |
| Desktop handoff only to a proven, paired engine | Verified | `extension-handoff.test.mjs` tests 39–42. |
| Pairing: connect stepper in the popup and in FLUX's setup dialog, code and expiry from the engine, Allow, Deny, expiry, Disconnect | Verified | Scratch Chrome and the interface against a scratch engine, both themes ([`verification/EXTENSION.md`](verification/EXTENSION.md#pairing-stepper-and-refusals-2026-12-25)). Disconnect was exercised in the setup dialog; Settings › Browser uses the same list. |
| Links FLUX refuses (a torrent under the Tor default) | Verified | The popup keeps FLUX's own words in a notice until dismissed, and the context menu's notification carries them. The extension offers no direct-connection choice. |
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
| Native window: resizing, minimum 900 × 600 | Verified | Scratch app (2026-12-24): a corner drag resized it exactly, and it stopped at 900 × 600 ([`verification/NATIVE_DESKTOP.md`](verification/NATIVE_DESKTOP.md)). |
| Traffic lights | Verified | Scratch app: overlay title bar; the buttons sit 1–1.5 px above the top bar's centre line (in [`KNOWN_ISSUES.md`](KNOWN_ISSUES.md)). |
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
| Engine stops when the app quits or is killed | Verified | `engine-lifecycle.test.mjs` 3 of 3 on the scratch app (2026-12-24); `processes.test.mjs`. Release candidate (2026-12-25): SIGTERM to the app stopped its engine, and an engine killed with SIGKILL was restarted by the app, in two scratch builds ([`verification/NATIVE_DESKTOP.md`](verification/NATIVE_DESKTOP.md#release-candidate-2026-12-25)). |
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
| CLI compatibility: `flx`, `fluxctrl`, `kelex`, `kelex-cli`, `kelexd-cli` | Verified | `backend/package.json` bin; all five run against an isolated engine on 2026-12-24 ([`verification/REBRAND.md`](verification/REBRAND.md)); `brand-migration.test.mjs` tests 6–8 (`kelex` with `KELEX_PORT` on a Kelex 2.3 home, the port of an engine the CLI starts, no bare `flux`). |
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
| F-07 Credential storage | Partial | Owner-only file; site and proxy logins reach aria2, curl and yt-dlp on standard input, never on argv (`credential-leaks.test.mjs`); proxy logins in the store, not `state.json` (`state-v6.test.mjs`). Keychain path through the app and a journalled migration, tested with stand-ins (`credentials.test.mjs`); built only with `--features keychain`, not yet tried on a real keychain. |
| F-08 Tor: `socks5h`; torrents refused | Verified | `security.test.mjs`, `settings.test.mjs` (torrents refused under the Tor default unless direct is chosen); `network-routing.test.mjs` (feeds and search through Tor with names resolved by Tor); `state-v6.test.mjs` (a job saved with the old `socks5://` default moves to the `socks5h://127.0.0.1:9050` default). |
| F-09 Quarantine attribute on downloads | Not verified | `utils/quarantine.ts`. |
| F-10 Dependency vulnerabilities | Verified | `npm audit`. |
| F-11 Content Security Policy and minimal window permissions | Verified | Chrome against the production build with the shipped policy; the scratch app reached its engine. |
| F-12 Extractor update | Partial | It needs a full-control token. Signature checks are open. |
| F-13 Sensitive data in logs and broadcasts | Partial | Query strings are kept out of request logs. Proxy logins are out of API answers, socket messages and `state.json`; logs, job logs, errors, error replies and crash output are redacted (`credential-leaks.test.mjs`, `state-v6.test.mjs`, `privacy-units.test.mjs`). Open: `engine.log` mode and rotation; source URLs and referers stay in payloads. |
| F-14 SSRF from untrusted content | Partial | FLUX's own requests allow only http and https, also on redirects, and at most 5 redirects (`routed-fetch.test.mjs`). No block on local and private addresses. |
| F-15 Resource exhaustion | Partial | Feed bodies are limited to 8 MB and search answers to 4 MB on every route; `routed-fetch.test.mjs` checks that the size, time and redirect limits hold through a route and without one. Uploads, regex time and extraction are not limited. |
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
| CLI named `flux` | Deferred | `flux` collides with the Flux CD CLI (and InfluxData's and Fantom's), so `flx` and `fluxctrl` were chosen and `kelex` kept. Evidence and what a change would take: [`CLI_NAMING.md`](CLI_NAMING.md). |
| `KELEX_*` variables still work | Verified | `brand-migration.test.mjs` test 4. |
| Existing folders, storage keys, extension handshake and state kept | Verified | `brand-migration.test.mjs` tests 1–6, `layout-model.test.ts` test 56, `extension-handoff.test.mjs` test 40. |
| Bundle ID `com.kelex.downloadengine` kept | Deferred | Changing it would orphan macOS permissions and WebKit storage. It is kept until a tested migration exists. |
| Brand availability review | Verified | [`BRAND_AVAILABILITY.md`](BRAND_AVAILABILITY.md). |
| Rebrand in the review board (old branding, concepts, applied identity) | Partial | The concepts are in `brand/concepts` but not in the review board. |

## 17. Deliverables and process

| Capability | Status | Evidence and notes |
|---|---|---|
| AGENTS.md, CLAUDE.md and the 14 docs, plus the brand docs | Verified | All present. |
| Offline review board with baseline, alternatives, selected design, before and after, recordings, features, architecture, performance, security, tests, limitations and decisions | Partial | `design/review/kelex-next/d/index.html` and its ZIP: the current design and A–D side by side or in place at three sizes and themes, recordings, the Studio, Settings, extension and packaged-app captures, and the feature matrix, test report, known issues and verification notes as pages. No design is selected yet, so there is no before-and-after of a chosen design. |
| ZIP in Downloads | Verified | `flux-review-2026-12-24.zip`, made by the main session (SESSION_HANDOFF). |
| Locally runnable macOS release candidate | Verified | Scratch build `FLUX RC Test.app` (ad-hoc signed), lifecycle test 3 of 3. |
| Dedicated branch, pushed checkpoints, no force push, `main` untouched | Verified | `origin/feat/kelex-next` = `333f3ef` at the start of this audit; `main` = `359679e`. |

## 18. Briefs in progress (2026-12-24)

The main session and its forks are working on these. Each row gives the state at the time of this audit.

| Capability | Status | Evidence and notes |
|---|---|---|
| Isolation incident: root cause, safeguards, regression tests | Verified | `891c53f`: `isolation.test.mjs` (6 tests), the guard in every test file, `scripts/run-tests.mjs`; [`INCIDENT_2026-12-24.md`](INCIDENT_2026-12-24.md). |
| Isolated paths for test and development builds, checked where macOS really writes them | Verified | Debug builds run on a development profile (`desktop/src-tauri/src/dev_profile.rs`, 9 `cargo test` cases); test apps use scratch identifiers, and the paths macOS writes despite `HOME` are measured and deleted after each run ([`verification/NATIVE_DESKTOP.md`](verification/NATIVE_DESKTOP.md)). |
| Native verification of the packaged app (the list in brief task 2) | Partial | A scratch build passed 24 of 44 checks; the rest need a person at the window ([`verification/NATIVE_DESKTOP.md`](verification/NATIVE_DESKTOP.md)). Direction D was also run as a packaged review app on isolated data, including a network outage and its recovery. |
| Extension verification in an isolated Chromium | Verified | 38 checks: 35 verified, 1 partial, 2 not implemented ([`verification/EXTENSION.md`](verification/EXTENSION.md)). |
| Global bandwidth limit behind a reversible flag | Partial | `totalLimit`, off by default, for web downloads; torrents not yet held to a share ([`design/GLOBAL_BANDWIDTH.md`](design/GLOBAL_BANDWIDTH.md)). |
| Credential migration against a mock credential store | Verified | `credentials.test.mjs` (11 tests, including SIGKILL mid-move); [`design/CREDENTIAL_STORE.md`](design/CREDENTIAL_STORE.md). |
| Final quality pass with independent reviewers | Partial | Independent reviews of the directions (`98e3788`), the total limit (`7c34c22`), isolation and debug builds, and Direction D (nine findings, all fixed and checked in `c44c7e4`). There has been no review of the branch as a whole before a merge. |
| Design directions A (Refined Precision), B (Adaptive Workspace), C (FLUX Flow), with a comparison board including the baseline | Verified | Browser shots and recordings on the offline board (`design/review/kelex-next/explore/`). D was drawn from them and adopted (D-24); they are archived in `design/archive/directions-2026-12-24/`. |
| Inspector content that adapts to completed, active and failed transfers | Verified | Direction D's inspector shows what fits the state: progress, rate and time left while a transfer moves, the diagnosis and Retry when it failed, and size, folder and Open when it finished. Browser captures in `rc/consolidation/`. |
| Row content that depends on state, with stable alignment | Verified | Flow groups rows by lifecycle with content for each group, and Table's contextual cells put a finished time, the waiting reason and Retry in the Progress cell; names line up across groups (D-24). Browser captures. |

## 19. Direction D, Adaptive Flow

The brief "FLUX — Direction D: Adaptive Flow". The owner adopted D as the only interface on 2026-12-24 (D-24), and it now runs in every build ([`design/DIRECTION_D.md`](design/DIRECTION_D.md)). Review captures are in `design/review/kelex-next/d/`, and those of the consolidated app in `design/review/kelex-next/rc/consolidation/` (local, git-ignored).

| Capability | Status | Evidence and notes |
|---|---|---|
| B's collapsible sidebar, C's Pulse and Flow groups and A's table in one design | Verified | Browser: 68 captures of D at 900, 1280 and 1440 px in Obsidian, Graphite and Light against a scratch engine, beside 160 of the current design and A–C. |
| Flow and Table read one state: view, search, filters, sort and selection carry across a switch | Verified | Recording `d-modes.mp4`; a review probe found Flow empty after a switch (0 rows), fixed in `c44c7e4` (14 rows). |
| Table: sortable and movable columns, densities, multi-select | Verified | `sort-model.test.ts` (8), `layout-model.test.ts` (a moved column); header sort and column drag in `d-modes.mp4`; a drag that loses the button is cancelled (`c44c7e4`). Resizing uses the shared handle (see section 2). |
| Sidebar expanded, rail and hidden, adapting to the window | Verified | Captures `sidebar-rail` and `sidebar-hidden`; recording `d-adaptive.mp4`; the title-bar button opens it on the first press (`c44c7e4`). |
| Pulse: the engine's total rate, a Monitor with the activity charts, folded when idle or offline | Verified | Captures `monitor` and `empty`; the rate stays on one line in WebKit (`75da8c5`). |
| Inspector right, bottom, one line or hidden | Verified | Captures `dock-bottom` and `dock-collapsed`; docking below leaves the sidebar open (`c44c7e4`). |
| Waiting for the network shown with its countdown, in Flow, Table and the inspector | Verified | `transferStatus.test.ts`, `sort-model.test.ts`; recordings `d-recovery-flow.mp4` and `d-recovery-table.mp4` against a source that was stopped and restarted (the file's sha256 matched). |
| Media Studio as an editor: timeline, waveform, trim, crop, presets, export summary, export queue with Stop | Verified | `studio-model.test.ts` (10), `studio-media.test.mjs` (3); captures in `d/studio/`. The summary sits beside Export (`c61ad04`), and the split between source and inspector can be dragged and is stored (`studioShare`). |
| Settings: section navigation, groups, search, settings fixed by a variable named, Saved beside the row | Verified | `settingsModel.test.ts`; 19 of 19 interactions against a scratch engine (values survive a reload); captures in `d/settings/`. |
| New download in three stages; Remove, Torrent limits, Appearance and layout and About rebuilt | Verified | `newDownloadModel.test.ts`, `dialogModel.test.ts`; New download inspected a fixture link and added it with ⌘↵; captures in `d/settings/`. |
| FLUX Command, the extension setup and pairing in D | Verified | Rebuilt on 2026-12-25: a contextual command field, a live setup stepper and the pairing decision ([`design/DIRECTION_D.md`](design/DIRECTION_D.md#flux-command), [`verification/EXTENSION.md`](verification/EXTENSION.md#pairing-stepper-and-refusals-2026-12-25)). |
| Browser extension redesign, dark and light | Verified | See section 8. |
| D as a packaged desktop app on isolated data | Verified | Review builds `com.flux.dreviewtest` (Flow at 1280 × 820, Table at 1080 × 760) with scratch `HOME`, download folder and port; captured window-only, with an outage and recovery ([`verification/NATIVE_DESKTOP.md`](verification/NATIVE_DESKTOP.md)).. These were review builds, before the consolidation. |
| D in release builds | Partial | D is the only interface (D-24): the review switch, its build variables, `?direction=` and the A, B and C code are gone, and the release bundle has no review strings (grep of `frontend/dist`). Browser-checked against scratch engines; the consolidated app has not yet been run as a packaged app. |
| Workspace layout version 3: new installations open in Flow, upgrades in Table with every customization kept | Verified | `layout-model.test.ts` (15 tests, 6 for version 3, on synthetic version 1, version 2, pre-version 1 and review-build fixtures); in the browser a stored version 2 layout opened in Table with its columns, row size and dock, and an empty profile opened in Flow (D-25). |
| Flow and Table from FLUX Command and the macOS View menu | Partial | Presentation: Flow and Presentation: Table in FLUX Command, checked by the stored choice; as Flow and as Table in the View menu (`nativeMenu.test.ts`, `cargo test`). The menu has not yet been seen in a packaged app. |

## Platforms

| Platform | Status |
|---|---|
| macOS, Apple silicon | Built and run (scratch app) |
| macOS, Intel | Not tested |
| Windows | Configured, never built or run |
| Linux | Configured, never built or run |
