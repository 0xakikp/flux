# Test report

Latest full run: 2026-12-24, branch `feat/kelex-next` at the commit that adds this file.

**Environment:** macOS 26.5.2 on Apple M1 Max · Node 22.23.1 · aria2 1.37.0 · yt-dlp 2026.07.04 · FFmpeg 9.0.1 · Rust 1.95.0 · Chrome 159 (headless, for interface measurements).

Every run used a temporary `HOME`, temporary download folders, random loopback ports and local fixture servers. The owner's own folders were listed before and after the run and were unchanged.

## Automated suite: 83 passed, 0 failed, 0 skipped

`HOME=$(mktemp -d) npm test` (about 42 s):

| File | Tests | Covers |
|---|---|---|
| `backend/test/security.test.mjs` | 12 | Loopback Host and Origin checks, the remote-listen refusal, path confinement through links, Media Studio source checks, damaged state recovery, removal keeps files, private state, torrents refuse Tor, opt-in extraction, token on every request, owner-only token file, extension pairing and revocation (a paired extension cannot read config or change settings) |
| `backend/test/transfers.test.mjs` | 11 | Real queue transfers from local fixtures: duplicates, pause and resume of partial files (and lists without speed histories, records with them), parallel byte ranges, single-connection fallback, retry after recovery, batch actions, certificate rejection, server filenames, HLS and DASH inspection and muxing, MP3 extraction, YouTube link normalization |
| `backend/test/torrents.test.mjs` | 1 | `.torrent` file, torrent URL and magnet against a local tracker and seed, peers and seeds, upload limits, a paused torrent and its limits surviving an engine restart |
| `backend/test/media-studio.test.mjs` | 1 | Export, trim, frames, names and sources |
| `backend/test/settings.test.mjs` | 4 | Environment variables fix settings (FLUX_ over KELEX_, unprefixed `MAX_CONCURRENT`); a synthetic version 1 state keeps its queue and limits and gains defaults; invalid and partly invalid changes are refused whole; settings survive a restart; a fixed setting answers 409 and keeps the stored choice; raising transfers at once starts a queued transfer at once; an explicit Tor choice wins and torrents skip the Tor default |
| `backend/test/processes.test.mjs` | 3 | The watchdog stops the groups it holds when its input ends, ignores signals and malformed lines, and never touches an unlisted group; cancelling a video transfer stops yt-dlp; SIGKILL on the engine while aria2c, curl and yt-dlp run leaves none of them running (this part fails with process groups turned off); an engine whose output backs up and whose pipes then all break, as when the desktop app is killed, exits (fails 3 of 3 with the previous buffered log writer) |
| `backend/test/queue.test.mjs` | 3 | A version 2 state resumes oldest first, a version 3 state in its saved order, and "Download next" survives a restart; a seeding torrent (a trackerless torrent whose file is already there) leaves the only slot to the next transfer; a trackerless magnet stops after the timeout with a clear message and no automatic retry. All three fail on the previous build |
| `backend/test/state.test.mjs` | 1 | While a transfer moves, progress alone does not rewrite `state.json`; a pause is saved within a second with the latest progress (fails if progress is saved every second) |
| `backend/test/brand-migration.test.mjs` | 5 | KELEX folders used in place, `.flux` for new folders, default folder choice, `FLUX_` over `KELEX_` variables, health compatibility |
| `backend/test/rate.test.mjs` | 3 | Engine and app parse limits identically; decimals for upload limits; aria2 notation |
| `backend/test/version.test.mjs` | 1 | One version across packages |
| `backend/test/cli-qualities.test.mjs` | 2 | The CLI lists only qualities the source reports; `--quality` validation |
| `desktop/test/extension-handoff.test.mjs` | 5 | The extension sends nothing to an engine that cannot prove the token, trusts only FLUX or KELEX engines, asks to pair, saves and forgets tokens |
| `frontend/test/layout-model.test.ts` | 8 | Layout preferences: fresh defaults, v1 migration that keeps customized values, corrupt values, KELEX keys |
| `frontend/test/rate.test.ts` | 3 | Limit formatting round trip and parsing |
| `frontend/test/announce.test.ts` | 1 | Wording of screen reader announcements |
| `frontend/test/match.test.ts` | 4 | FLUX Command ranking: prefix, word start, substring, every word; punctuation and regex characters |
| `frontend/test/openable.test.ts` | 2 | The app and the shell refuse the same file types; what Open is offered for |
| `frontend/test/nativeMenu.test.ts` | 3 | The menu bar's ids match the app's, FLUX Command's, the themes and densities; items disabled when they would do nothing or a dialog is open; check marks |
| `frontend/test/tabs.test.ts` | 2 | Tab keys wrap, Home and End; panels labelled by their tab |
| `frontend/test/capture.test.ts` | 3 | Links from a URI list (comments and repeats dropped) or from text (sentence punctuation cut, brackets kept when the link opens them, other schemes ignored); `.torrent` names; which drags are offered |
| `frontend/test/history.test.ts` | 2 | A list refresh keeps known speed histories, never replaces one the engine sent, and keeps the same object when there is nothing to add |
| `frontend/test/rangeSelection.test.ts` | 3 | Shift+arrow ranges grow, shrink, flip at the anchor and keep earlier selections |

## Other checks

| Check | Result |
|---|---|
| `cargo test --offline` (desktop shell) | 2 passed: the engine proof matches the engine's HMAC; programs are refused by name and by executable bit |
| `cargo build --offline` (desktop shell) | Clean; it also checks that every permission in `capabilities/default.json` exists |
| Engine `tsc --noEmit` | Clean |
| Interface `tsc -b --noEmit`, `oxlint src`, `vite build` | Clean |
| `npm audit` (engine production dependencies, interface, root) | 0 vulnerabilities (as of `362b9f4`) |

## Desktop app (scratch build, 2026-12-24)

Built with `npx tauri build --bundles app --config '{"identifier":"com.flux.rctest","productName":"FLUX RC Test"}'` inside `desktop/src-tauri/target`, so it shares neither the name nor the WebKit data of the installed app, which was not touched. Every run had its own `HOME`, port and download folder.

| Check | Result |
|---|---|
| `npm run test:desktop` with `FLUX_DESKTOP_EXECUTABLE` pointing at the scratch build | 3 of 3 passed: an impostor on the port gets only a health check, the app starts its own engine on the next port, the engine accepts its token, and killing the app (SIGKILL) stops the engine |
| The app terminated (SIGTERM) 4 times right after its engine started | No engine left running. Before the log writer fix, 1 of 3 tries left the engine running, its port closed, stuck at exit |
| The window under the Content Security Policy | The page ran, asked for its engine through IPC and reached it: the engine log shows the list, configuration, ticket, clients and Tor status requests answered, and the progress socket opened. The window was not driven by hand, so media, thumbnails, drags and the menu bar are still untried in the app |

The lifecycle test first failed on its own setup: it gave the app a `HOME` that did not exist, and without one the window never asks for its engine. It now creates the folder, as every real account has one.

## Manual checks (2026-12-24)

Done against an isolated dev engine on port 3101 with a scratch download folder, in headless Chrome at 1280 × 800:

- Queue with 12 synthetic transfers loads with the token; arrow keys move the current row.
- 1,015-row demo queue: rows correct at top, middle and bottom; about 35 rows in the DOM at any scroll position.
- Pairing prompt shows the code; allowing it lists the browser under Browser extension, with Disconnect.
- Engine settings shows limits in whole units; form field borders visible.
- New download: "Review each link" and the leave prompt (keep reviewing, discard, add without review); an outside click does not close it.
- Selection: 12 selected, a search shows "2 selected · 10 hidden", no results keeps selection mode, clearing the search restores 12.
- Accessibility on a 1,015-row demo queue: `role="grid"` with `aria-rowcount` 1016, 7 column headers and 7 cells per row; row indexes correct in the middle of the windowed list; one row's controls are the only tab stops in the body; Esc returns focus to the inspected row; the live region read "backup-00808.mkv finished."
- FLUX Command on a 1,015-row demo queue: ⌘K opens it with focus in the field; "fedora" finds the transfer and ↵ shows and focuses its row; "theme light" switches the theme. Space paused a focused download, ⌘⌫ opened Remove for one transfer, ⌘, opened Engine settings, ⌘2 opened Media Studio.
- Tabs: the inspector, Appearance and layout, Media Studio and (at 640 px, where charts become tabs) the Graphs panel each expose a `tablist` with one tab stop; → ← wrap, Home returns to the first tab, the shown panel is a `tabpanel` labelled by the selected tab, and the selected look is unchanged.
- Settings, against the dev engine: ⌘, opens the page and the gear shows it as current. Changing Transfers at once to 2, Automatic retries to 6 and turning on Tor for new downloads each announced the save, and `/system/config` then read `2 6 true`. A typed 750K limit saved on Enter, "fast" showed the alert, Escape put the old value back without saving. With `FLUX_MAX_CONCURRENT=4` the row showed 4, disabled, naming the variable. Against an engine from before this change, only the speed settings were offered and saving went through `/system/speed-limit`. Every control has an accessible name; at 900 × 600 nothing overflows. In demo, New download's Tor box starts checked once the default is on, and "settings privacy" in FLUX Command opens the Privacy tab.
- Speed history after the list change, against the dev engine: the list carries no histories; opening a finished transfer drew its 60-reading graph ("Peak 871.2 KB/s · Last 60 readings") from one read of its record (two in development, where React runs effects twice).
- Drops on Downloads, against the dev engine (synthetic drag events with a real `DataTransfer`): the hint shows while dragging; dropped text opened New download with its two links; a dropped trackerless `.torrent` opened it in torrent mode showing "Dropped: sample.torrent", and Add download imported it ("Torrent added to the queue."); a dropped `.mp4` showed the Media Studio sentence; a drop on the search field was left to the field. Real drags from Finder and a browser into the desktop app are not yet tried.
- Content Security Policy, against a production build served with the shipped policy and the hashes Tauri adds for inline blocks: the queue (13 rows), inspector, Details, Graphs (11 charts), Settings and Media Studio, with an engine-streamed video at ready state 4, raised no violation. Injected inline script, `<style>` element and `style` attribute, and an image from another host, were blocked. The packaged app is not yet tried.
- Shift+arrows on the demo queue: three Shift+↓ from the second row selected rows 2–4 with selection mode on ("3 selected"); Shift+↑ shrank the range one row at a time back to the anchor; a plain ↓ moved the current row and kept the selection.

## Not run, and why

| Test | Reason |
|---|---|
| Extension popup in a real browser | Testing in the owner's browser would touch their profile; covered only by `extension-handoff.test.mjs` with fake storage |
| Windows and Linux | Not available; nothing is claimed for them |
| Real video sites | Tests use local fixtures only, by design |
| VoiceOver | Not done yet; grid roles, tab stops and the live region were checked in the DOM |
| macOS menu bar and Open in the running app | Needs a scratch build with its own identifier, so the test cannot touch the installed app's data; the menu compiles, every accelerator is one the menu library parses, and the rules are unit-tested |

## Coverage gaps

- macOS quarantine attribute and the `socks5h` Tor default: code only, no test.
- Transfers that were active when the engine crashed coming back paused (only a restart with a paused torrent is covered).
- Interface components have no rendering tests; interface behaviour is checked manually and through the layout and rate unit tests.
