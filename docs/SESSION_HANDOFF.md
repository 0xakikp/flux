# Session handoff

**Last updated 2026-12-24 (second session of the day).** Read [`AGENTS.md`](../AGENTS.md) for the rules, then this file, then [`PROJECT_STATUS.md`](PROJECT_STATUS.md).

## State

- Branch `feat/kelex-next`, pushed. `main` is untouched at `359679e`; only the owner merges.
- 185 automated tests pass (`npm test`, which runs in a scratch home), 15 in the desktop shell (`cargo test --offline`, with and without `--features keychain`). Interface typecheck, lint and build are clean.
- Three design directions wait for the owner's choice. Nothing is released.

## What this session did (2026-12-24, second pass)

1. **Isolation incident** ([`INCIDENT_2026-12-24.md`](INCIDENT_2026-12-24.md)): engine services start only from `start()` in `backend/src/index.ts`; `FLUX_ISOLATED=1` refuses real data folders (`utils/isolation.ts`); the engine logs its `Data folders`; `npm test` runs through `scripts/run-tests.mjs` in a scratch home; every test file imports `backend/test/isolation-guard.mjs` first (a test checks this).
2. **Credential store** ([`design/CREDENTIAL_STORE.md`](design/CREDENTIAL_STORE.md)): file, Keychain (through the app's vault, `desktop/src-tauri/src/vault.rs`, behind `--features keychain`) and test backends; a journalled migration with resume and rollback, tested with stand-ins only. No real keychain was touched. Extension identity reviewed ([`design/EXTENSION_IDENTITY.md`](design/EXTENSION_IDENTITY.md)); rebrand verified ([`verification/REBRAND.md`](verification/REBRAND.md)).
3. **Total download limit** ([`design/GLOBAL_BANDWIDTH.md`](design/GLOBAL_BANDWIDTH.md)): `totalLimit`, off by default; a loopback gate meters aria2, curl and yt-dlp together. State version 4. An independent review found three medium defects that apply only with the setting on (FTP redirects in aria2, later requests on a kept-alive plain-HTTP connection, CONNECT to port 80 through HTTP proxies) and three smaller ones; all are fixed with tests that fail on the old build (`0da7065`). Fixing them found that aria2 follows a web download that turns out to be a torrent into BitTorrent: with the total on it is now saved; with it off that is an open owner decision ([`KNOWN_ISSUES.md`](KNOWN_ISSUES.md)).
4. **FLUX Capture verified** in a scratch Chrome ([`verification/EXTENSION.md`](verification/EXTENSION.md)): 35 of 38 checks; three fixes.
5. **Design directions** (`frontend/src/explore/`): A Refined Precision, B Adaptive Workspace, C FLUX Flow, on the real components, shown only in the dev server or a build with `VITE_FLUX_REVIEW=1` (switch at the bottom of the window, or `?direction=a|b|c`). Shared pieces: an adaptive inspector, contextual rows, FLUX Pulse. The release build contains none of it (checked: no review fonts or styles). Offline board with 160 shots and recordings: `design/review/kelex-next/explore/index.html` (git-ignored, local).
6. A refused connection, and a file that cannot be written (full disk, read-only folder), now read as such instead of curl's or aria2's message (`frontend/src/diagnosis.ts`). The disk on this machine filled during a capture run (scratch test downloads); the engine has no free-space floor yet ([`KNOWN_ISSUES.md`](KNOWN_ISSUES.md)).
7. Feature audit: 310 capabilities, 130 verified ([`FEATURE_MATRIX.md`](FEATURE_MATRIX.md)).
8. **Packaged app checked natively** ([`verification/NATIVE_DESKTOP.md`](verification/NATIVE_DESKTOP.md)): 24 of 44 checks verified in a scratch build; FLUX Command's empty list in WebKit and dialog focus fixed; a network outage over about 15 s still fails transfers. **Debug builds are isolated** (`desktop/src-tauri/src/dev_profile.rs`): `npm run tauri dev` now runs on `desktop/.dev-profile` with port 3311, never on the real home. A second independent review then found that the shell's `PORT`, `FLUX_PORT` and token variables, links and another letter case could still reach real data, that a Keychain build shared the real login items, and two gate gaps (proxy variables, a shutdown hang); all are fixed with tests.

## Direction D · Media Studio (review only)

Built in its own branch and merged into `feat/kelex-next` (`cb99993`).

- **One state, two layouts.** `frontend/src/useStudio.ts` holds everything the Studio knew (source, tool, format, quality, crop, trim, scale, busy, errors); `frontend/src/studioModel.ts` holds the pure rules (crop maths matching the engine, export body, presets, labels), tested in `frontend/test/studio-model.test.ts`. `MediaStudio.tsx` renders the shipped layout or, when `direction === 'd'`, `explore/StudioD.tsx` (lazily, and only in review builds: the release bundle does not contain it). The shipped layout sends exactly the same export body as before (a test checks it).
- **D's editor:** an adaptive preview (playable video, or engine frames), a timeline with a ruler, a filmstrip from the engine's frame route, the real waveform, trim handles that are the cutter's start and end, a playhead, Play selection, Start/End here. Crop box with move and corner drags, ratios, zoom and position. Inspector with the applicable tools, contextual presets (each a real format, quality and size), Output (format, quality, size), an export summary (encoder, CRF or bitrate, output size, length, folder) and the export queue from the engine's `convert` jobs with progress, Stop, Show in Downloads and Open as source. In D, the trim also applies to video exports and Size sends `resolution`; both are options the engine already had.
- **Engine additions** (`backend/test/studio-media.test.mjs`): `GET /convert/source/:id/waveform?points=16–4000` (peak and rms per bucket from one FFmpeg decode per source to 8 kHz PCM, argument array, 120 s limit that says so when reached, aborted when the engine closes); `width` on the frame route (64–960); more metadata from ffprobe (size, container, bit rate, frame rate, sample rate, channels); the quality table in `GET /convert/formats`; and cancelling a conversion now stops FFmpeg and removes the partial output.
- Captures (local, git-ignored): `design/review/kelex-next/d/studio/`.

## Direction D: Settings and dialogs (2026-12-24)

D, the Adaptive Flow review candidate, now has its own Settings and dialogs: Settings as section navigation beside the section, with groups, folding explanations, search and named environment variables; New download as three stages (links, what the engine found, options); Remove, Torrent limits, Layout and About rebuilt. They render only in D, in review builds; the release build's CSS is byte-identical to `7205ba1`, and the current design's Settings and dialogs render the same DOM as before (20 screens compared). [`design/DIRECTION_D.md`](design/DIRECTION_D.md#settings-and-dialogs) describes each screen. Shared logic moved out of the components so both designs use it: `settingRows.tsx` (rows and saving), `useAddDownload.ts` (New download's state), `Modal.tsx`, `TabList`'s `vertical`. Captures beside the current design: `design/review/kelex-next/d/settings/` (local, git-ignored, with `captions.json`).

## Earlier work on this branch

1. Engine security: loopback boundary, token auth with engine proof, extension pairing, safe file routes, durable state ([`SECURITY_REVIEW.md`](SECURITY_REVIEW.md)).
2. Queue performance: memoized rows, windowing, per-frame socket batching, per-transfer pending state, request deadlines. Measured before and after ([`PERFORMANCE_REPORT.md`](PERFORMANCE_REPORT.md)).
3. Interface fixes from [`audit/FRONTEND_AUDIT.md`](audit/FRONTEND_AUDIT.md) (status table at the top of that file).
4. One limit parser shared by the engine and the app; the CLI lists real video qualities and takes `--quality` and `--format`.
5. Documentation: architecture, design system and decisions, feature matrix, roadmap, test and performance reports, release checklist.
6. FLUX Command (`CommandPalette.tsx`, `commands.tsx`, `match.ts`) and the shortcuts ⌘F, ⌘,, ⌘1/⌘2, Space and ⌘⌫.
7. Accessible queue: grid roles, one tab stop, focus return, announcements (`announce.ts`).
8. macOS menu bar (`desktop/src-tauri/src/menu.rs`, `nativeMenu.ts`, `menuModel.ts`), Shift+arrow ranges, ⌘O and Open (`openable.ts`, `open_download`), which never opens programs.
9. Real tabs everywhere a set of views switches (`Tabs.tsx`, `tabModel.ts`).
10. Settings workspace (`SettingsPage.tsx`, `settingsModel.ts`, `Settings.css`) in place of the Engine settings dialog. Transfers at once, retries and the Tor default are stored in `state.json` version 2 (`backend/src/utils/settings.ts`, `POST /system/settings`); an environment variable still fixes each one. Each section is in FLUX Command; the menu bar keeps its single Settings… item.
11. Tools in process groups with a watchdog (`backend/src/utils/children.ts`): a cancel stops what a tool started, and a killed engine leaves nothing running (`processes.test.mjs`). Start any new long-running tool with `spawnTool` and stop it with `stopTool`.
12. Lighter engine traffic: `GET /downloads` leaves out speed histories (`listed()` in `models/download.ts`; the inspector reads `GET /downloads/:id`, and `history.ts` keeps known histories across list refreshes), and progress alone is saved every 15 s (`noteProgress()` versus `saveState()` in the download manager). A change that must survive a crash goes through `saveState()`. Measured in `PERFORMANCE_REPORT.md` with `scripts/perf/engine.mjs`.
13. Queue slots and order (`queue.test.mjs`): the order is saved (`state.json` version 3), seeding torrents do not count toward transfers at once, and torrents that receive nothing for `FLUX_TORRENT_TIMEOUT` minutes (default 10) stop through aria2's `--bt-stop-timeout`, which does not affect seeding (checked by hand with a trackerless torrent).
14. Drops on Downloads (`capture.ts`, the drop effect in `App.tsx`, `dropped` in `AddDownload`): links or one `.torrent` file open New download filled in. `dragDropEnabled` is already off in `tauri.conf.json`, so the webview receives drops as ordinary HTML events; a real drag in the desktop app is still to be tried.
15. Content Security Policy and window permissions (F-11): `tauri.conf.json` and `capabilities/default.json`. Checked against the production build in Chrome, and a scratch build of the app loads and reaches its engine; media and the title bar are still to be tried in the app. A new kind of source (an image from another host, say) or a new Tauri API call needs a change there first.
16. The engine exits when the desktop app is killed. pino's buffered writer used to retry its final flush to the broken pipe forever; `utils/logger.ts` now writes each line at once, and the Fastify logger shares that writer (`processes.test.mjs`). The desktop lifecycle test passes against a scratch build; it now creates the `HOME` it gives the app.
17. Media Studio without boxes: its two regions sit side by side with a rule between them, like Settings. The crop guides and the destructive button's text use tokens.
18. Engine tests take scratch folders from `backend/test/scratch.mjs`, which removes them after the file's engines have stopped. Use it in new engine tests.
19. Measured and dropped: holding the hidden Media Studio made no difference ([`PERFORMANCE_REPORT.md`](PERFORMANCE_REPORT.md)). `flx limit` now says the limit is per transfer; the roadmap records why a live global limit needs aria2 RPC.

## Release candidate

`feat/kelex-next` as pushed is the candidate for review. It ships the current design; the directions exist only in review builds. Before any release, the owner works through [`RELEASE_CHECKLIST.md`](RELEASE_CHECKLIST.md). Still open there:

- the design choice (or shipping the current design);
- the click-through of a scratch build for the checks that need a person ([`verification/NATIVE_DESKTOP.md`](verification/NATIVE_DESKTOP.md));
- signing and notarization;
- the gate and torrent decisions in [`PROJECT_STATUS.md`](PROJECT_STATUS.md#decisions-waiting-for-the-owner).

No tag, release or merge was made.

## Pick up here

In order ([`ROADMAP.md`](ROADMAP.md) has the detail):

1. **Design:** wait for the owner's choice on the board. Then consolidate the chosen direction into the production design: move what is kept out of `frontend/src/explore/` into the real components, keep every stored preference (layout, columns, density, theme) with a versioned migration if a stored shape changes, restyle FLUX Capture to match (with a light theme), and delete the review switch and the directions not chosen. Do not pick one before the owner does.
2. **Engine:**
   - Retry network errors until the network returns, instead of failing after about 15 s.
   - Add a free-space floor that pauses the queue.
   - Decide, with the owner, whether web downloads may turn into BitTorrent (`--follow-torrent=false` for all of them).
   - Use aria2 RPC so torrents share the total.
   - Make `downloadManager.ready` wait for `credentialStore.start()`.
   - Windows still needs job objects for tool cleanup.
3. **Owner trials:** the Keychain build on a separate macOS account; a click-through of a scratch build ([`verification/NATIVE_DESKTOP.md`](verification/NATIVE_DESKTOP.md) lists what was and was not checked).

## Practical notes

- The review package is local and git-ignored: `design/review/kelex-next/README.md` explains it, and `screens/rc/index.html` has the current interface at four sizes in every theme. To redo the screenshots, run the dev engine and Vite as in `AGENTS.md`, with transfers from a local fixture server.

- Isolated development: see the `AGENTS.md` snippet. The UI dev server needs `VITE_FLUX_TOKEN` (same as the engine's `FLUX_TOKEN`) and `VITE_KELEX_API` pointing at your test port. The engine needs `FLUX_ALLOWED_ORIGINS` for the Vite origin.
- `?demo=1000` exercises windowing without an engine. Production builds need `VITE_FLUX_DEMO=1` for demo mode.
- `scripts/perf/queue.mjs` and `scripts/perf/engine.mjs` reproduce the performance numbers.
- The extension is tested in a scratch Chrome profile: `design/review/extension/tools/make-unpacked.sh <repo>` makes a copy with scratch ports, then `node design/review/extension/tools/verify.mjs <repo> only=all` reruns every check in about 3 minutes (no engine may be on 3401, 3402 or 3499). Stable Chrome ignores `--load-extension`; the tools load it with `Extensions.loadUnpacked` over DevTools. Never load it into the owner's browser profile.
- Design review: run an isolated engine and Vite as in `AGENTS.md`; the directions switch sits at the bottom of the window. The local board's capture scripts and fixture (FFmpeg media, rate-limited files, a loopback tracker and seed) are described in `design/review/kelex-next/explore/README.md`.
- `desktop/test/engine-lifecycle.test.mjs` needs a built app. Build to a scratch location and do not install it over `/Applications/FLUX Desktop.app`. Build test copies with their own identifier and name (`npx tauri build --bundles app --config '{"identifier":"com.flux.rctest","productName":"FLUX RC Test"}'`) so WebKit keeps their page data apart from the installed app's and Spotlight cannot confuse them. `--bundles app` skips the DMG step, which opens Finder windows. [`verification/NATIVE_DESKTOP.md`](verification/NATIVE_DESKTOP.md) shows which locations such a build still writes in the real `~/Library` (WebKit and AppKit ignore `HOME`); delete them afterwards.
- A new menu item needs its id in `menu.rs` and `menuModel.ts` and a FLUX Command entry (or a case in `App.tsx`); `nativeMenu.test.ts` fails otherwise.
- A new engine setting goes in `utils/settings.ts` (default, range, variables) and in `Config` in `frontend/src/downloads.ts`; `settings.test.mjs` shows how to test it against a synthetic state file. The page hides rows the connected engine does not report, so an older engine still works.
- **Never post input to the owner's desktop session.** That means no synthetic mouse or keyboard events, no raising or moving windows, and no waiting for the owner to go idle. Read the app through the Accessibility API and the engine API instead. Anything that needs a real drag or click is the owner's to run. The native rerun scripts post real input, so only the owner runs them.
- **Watch the disk.** It filled once during this session. Keep test downloads small or slow: the review fixture's `FILLER_RATE=0.25` serves its large files at a quarter of their listed rate. Delete scratch downloads and build output when you are done. `desktop/src-tauri/target` is about 11 GB and is shared with the owner's builds; leave it.
- Debug builds (`npm run tauri dev`) now run on `desktop/.dev-profile`. They still rebuild when `desktop/src-tauri` changes, so do Rust work in a worktree if the owner has one running.
- Brand leftovers: wire the DMG background and NSIS images into `tauri.conf.json`; the tray icon belongs with desktop integration.

## Owner decisions pending

See [`PROJECT_STATUS.md`](PROJECT_STATUS.md#decisions-waiting-for-the-owner).
