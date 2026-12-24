# Session handoff

**Last updated 2026-12-24.** Read [`AGENTS.md`](../AGENTS.md) for the rules, then this file, then [`PROJECT_STATUS.md`](PROJECT_STATUS.md).

## State

- Branch `feat/kelex-next`, pushed. `main` is untouched at `359679e`; only the owner merges.
- 83 automated tests pass (`HOME=$(mktemp -d) npm test`), 2 in the desktop shell (`cargo test --offline`), and the desktop lifecycle test against a scratch build. Interface typecheck, lint and build are clean.
- The owner has not yet reviewed the branch. Nothing is released.

## What the last session did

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

## Pick up here

In order ([`ROADMAP.md`](ROADMAP.md) has the detail):

1. **Engine:** aria2 RPC for a global limit that reaches running transfers; Keychain. Windows still needs job objects for tool cleanup.
2. **Then:** the extension's fixed ID (F-16) and opt-in clipboard capture. For the clipboard, check how recent macOS versions treat an app that reads the pasteboard without a paste (a system prompt may appear) before choosing an approach.
3. **Release candidate:** in a scratch build (command in [`TEST_REPORT.md`](TEST_REPORT.md#desktop-app-scratch-build-2026-12-24)), click through the menu bar, Open, real drags from Finder and a browser, Media Studio playback and the title bar. These need a person at the window.

## Practical notes

- The review package is local and git-ignored: `design/review/kelex-next/README.md` explains it, and `screens/rc/index.html` has the current interface at four sizes in every theme. To redo the screenshots, run the dev engine and Vite as in `AGENTS.md`, with transfers from a local fixture server.

- Isolated development: see the `AGENTS.md` snippet. The UI dev server needs `VITE_FLUX_TOKEN` (same as the engine's `FLUX_TOKEN`) and `VITE_KELEX_API` pointing at your test port. The engine needs `FLUX_ALLOWED_ORIGINS` for the Vite origin.
- `?demo=1000` exercises windowing without an engine. Production builds need `VITE_FLUX_DEMO=1` for demo mode.
- `scripts/perf/queue.mjs` and `scripts/perf/engine.mjs` reproduce the performance numbers.
- The extension popup has only been tested through `desktop/test/extension-handoff.test.mjs`. Do not load it in the owner's browser profile; use a fresh profile.
- `desktop/test/engine-lifecycle.test.mjs` needs a built app. Build to a scratch location and do not install it over `/Applications/FLUX Desktop.app`. Build test copies with their own identifier and name (`npx tauri build --bundles app --config '{"identifier":"com.flux.rctest","productName":"FLUX RC Test"}'`) so WebKit keeps their page data apart from the installed app's and Spotlight cannot confuse them. `--bundles app` skips the DMG step, which opens Finder windows. Use that build to click through the menu bar and Open, which have not been used in a running app yet.
- A new menu item needs its id in `menu.rs` and `menuModel.ts` and a FLUX Command entry (or a case in `App.tsx`); `nativeMenu.test.ts` fails otherwise.
- A new engine setting goes in `utils/settings.ts` (default, range, variables) and in `Config` in `frontend/src/downloads.ts`; `settings.test.mjs` shows how to test it against a synthetic state file. The page hides rows the connected engine does not report, so an older engine still works.
- Brand leftovers: wire the DMG background and NSIS images into `tauri.conf.json`; the tray icon belongs with desktop integration.

## Owner decisions pending

See [`PROJECT_STATUS.md`](PROJECT_STATUS.md#decisions-waiting-for-the-owner).
