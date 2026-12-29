# Test report

## Final review verification (2026-12-29)

- The final isolated `npm test` run passed all 335 tests in 72 seconds, with zero failures or skips. Coverage includes legacy queue and settings fixtures, credential and layout migrations, routing, durable state, engine locking and process cleanup.
- The Apple Silicon production app built with a scratch identifier. It launched in the background, reported scratch-only data folders and returned 401 for unauthenticated queue access. Quitting stopped the engine and the scratch WebKit and cache data were removed.
- Backend TypeScript and frontend TypeScript, Oxlint and the production Vite bundle passed. The version check found 3.0.0 in all 13 locations.
- Rust formatting, Clippy and 30 tests passed on Apple silicon with and without the Keychain build feature. The vault tests use a stand-in. The updater tests use localhost fixtures for signed packages, route changes and explicit proxy requests.
- All 29 extension handoff tests passed. A fresh headless Chrome profile paired with an isolated engine and downloaded a local fixture with matching bytes. See [extension verification](verification/EXTENSION.md#release-verification-2026-12-29).
- npm advisory checks returned zero advisories for the backend, frontend and desktop lockfiles. The release assembly fixture verified the checksums and rejected a mismatched source revision.
- The first integrated macOS run had one test assertion expecting the old inherited Tor environment variable. The regression now requires removal of both FLUX and KELEX proxy login variables. The pre-resume GitHub CI run failed because the watchdog inherited the engine token. The watchdog now uses the same sanitized environment as the tools it runs.

## Earlier release candidate (2026-12-25)

Full run: 2026-12-25, branch `feat/kelex-next`, on the release candidate: `4fe300e` with the engine's development-dependency update (`npm audit fix`), which the commit carrying this report adds. It follows the merges of the consolidation of Direction D, network privacy, the Media Studio refinement, the visual refinement and FLUX Command.

**Environment:** macOS 26.5.2 on Apple M1 Max · Node 22.23.1 · aria2 1.37.0 · yt-dlp 2026.07.04 · FFmpeg 9.0.1 · Rust 1.95.0 · Chrome 159 (headless, for interface measurements).

Every run used a temporary `HOME`, temporary download folders, random loopback ports and local fixture servers, with `FLUX_ISOLATED=1`. Isolation is proven from the scratch side: `npm test` runs through `scripts/run-tests.mjs` (scratch `HOME` and `DOWNLOAD_DIR`), every test file imports `backend/test/isolation-guard.mjs` first and refuses the real home, and engines log their `Data folders`. The owner's folders are not opened, not even to list them ([`INCIDENT_2026-12-24.md`](INCIDENT_2026-12-24.md)).

## Automated suite: 253 passed, 0 failed, 0 skipped

Latest count: 2026-12-25 on the release candidate (243 tests, one of them with 10 subtests: 253 results). `npm test` builds the engine, then runs everything in a scratch home, with the tests' temporary folders inside it (`TMPDIR`), and removes it afterwards; about 64 s. The desktop lifecycle test (`desktop/test/engine-lifecycle.test.mjs`) needs a built app and runs on its own; see "Packaged app" below.

**Runs on the way to this count, 2026-12-25.** Every run in this list is reported as it came out; none was rerun until it passed.
- 228 of 228 after merging the Media Studio refinement.
- 240 of 241 after merging the visual refinement. `icons.test.ts` failed: two icons from the Studio merge were off the new icon grid. Fixed in `092bd54`; the interface tests then passed (97 of 97).
- 252 of 252 on the FLUX Command branch after it merged `092bd54` (the agent's own run).
- 253 of 253 on `46705cf`, the merged branch, with `cannotPlay` in `studio-model.test.ts` added in `b4348eb`.
- **253 of 253** on the release candidate: `4fe300e` (the WebKit first-frame fix) with the engine's development dependencies updated by `npm audit fix` (esbuild 0.28.2, cross-spawn 7.1.2, js-yaml 4.3.3, brace-expansion 1.1.22). 64 s. The engine and interface typechecks, `oxlint` and `vite build` were clean on the same tree.
- Earlier that day, `network-routing.test.mjs` failed once under load, 1 of 222. That was a real race: the RSS routes answered before `rss.json` had loaded. Fixed in `bc6b6c8`; the file then passed 3 runs of 3 and the suite 222 of 222.

| File | Tests | Covers |
|---|---|---|
| `backend/test/isolation.test.mjs` | 7 | `FLUX_ISOLATED=1` rules (real home, missing or real download folder refused; links, another letter case and a download folder around the real data seen through); an isolated engine without a download folder exits and writes nothing; the `Data folders` line names the scratch paths; importing seven engine modules leaves a decoy KELEX home byte-identical and the process exits by itself (fails on the previous code); every test file imports the guard first; the guard refuses the real home |
| `backend/test/credentials.test.mjs` | 11 | File → secure-store migration: complete move, stop halfway and resume, stop after verify, unreadable file untouched, read-back verification, skipped entries, rollback (file wins), rollback onto an unreadable file; engine with a stand-in vault: move, add and remove in the vault, SIGKILL mid-move, Keychain mode without the app, switching back to the file. No keychain used |
| `backend/test/bandwidth.test.mjs` | 15 | The total-limit gate: proxy variables in the engine's environment cannot divert gated aria2; a refused connection left open does not block shutdown; one request per plain-HTTP connection, `ftp://` redirects kept on the proxy, torrent responses saved rather than followed, plain HTTP through a proxy that allows CONNECT only to 443, SOCKS fields over 255 bytes refused, a silent proxy releasing its slot (each of these six fails on the build before the fix); login check and both request forms, fair shares, live limit changes and the torrent reservation, chaining through SOCKS5 and HTTP CONNECT proxies, a real engine (aria2, aria2 and curl) against the tools' own counters with sha256 checks, untrusted certificates still refused through the gate, state migration from version 3 to 4 on a synthetic file |
| `backend/test/security.test.mjs` | 12 | Loopback Host and Origin checks, the remote-listen refusal, path confinement through links, Media Studio source checks, damaged state recovery, removal keeps files, private state, torrents refuse Tor, opt-in extraction, token on every request, owner-only token file, extension pairing and revocation (a paired extension cannot read config or change settings) |
| `backend/test/transfers.test.mjs` | 11 | Real queue transfers from local fixtures: duplicates, pause and resume of partial files (and lists without speed histories, records with them), parallel byte ranges, single-connection fallback, retry after recovery, batch actions, certificate rejection, server filenames, HLS and DASH inspection and muxing, MP3 extraction, YouTube link normalization |
| `backend/test/torrents.test.mjs` | 1 | `.torrent` file, torrent URL and magnet against a local tracker and seed, peers and seeds, upload limits, a paused torrent and its limits surviving an engine restart |
| `backend/test/media-studio.test.mjs` | 1 | Export, trim, frames, names and sources |
| `backend/test/studio-media.test.mjs` | 3 | Waveform buckets (split chunks, the last bucket, interleaved stereo, folding); a decode stopped by its time limit says so, and one stopped by the engine closing does not; an engine with synthetic media: metadata (size, container, bit rate, frame rate, sample rate, channels), the waveform of silence then a tone, one decode served for every size, 400 for bad `points` or no audio, thumbnail widths, the quality table, `resolution`, a trimmed video export, Stop ending a running export with nothing published, and a finished export that cannot be cancelled |
| `backend/test/settings.test.mjs` | 4 | Environment variables fix settings (FLUX_ over KELEX_, unprefixed `MAX_CONCURRENT`); a synthetic version 1 state keeps its queue and limits and gains defaults; invalid and partly invalid changes are refused whole; settings survive a restart; a fixed setting answers 409 and keeps the stored choice; raising transfers at once starts a queued transfer at once; an explicit Tor choice wins and torrents skip the Tor default |
| `backend/test/launch.test.mjs` | 3 | Resume at launch: a version 4 state keeps its preferences and running transfers come back paused by default; with `resumeOnLaunch` on they resume in saved order within transfers at once; a variable turns it on and a crash-left version 4 file resumes oldest first |
| `backend/test/network.test.mjs` | 5 | Waiting for the network: curl, aria2, yt-dlp and gate messages for a lost network told apart from other failures; a transfer that loses its network waits without its slot, keeps its place and resumes from its partial file; a waiting transfer frees its slot, pauses and is removed at once, and gives up after the wait with a clear message; the checks go through the transfer's own route; with the total limit on, a gate that cannot reach its proxy reads as a lost network |
| `backend/test/resume-integrity.test.mjs` | 2 | Recovery checked on the bytes (random data, sha256): an 8 MiB segmented transfer loses its source twice (at 30% and 65%), waits, and finishes byte-identical with every reconnection a range request and under 1.25× the size sent; a 3 MiB transfer through a SOCKS route loses the route, sends nothing while it is down, then continues with a range request through the route only |
| `backend/test/media-route.test.mjs` | 3 | Media streams keep their route: the yt-dlp format filter keeps only protocols a proxy can carry; a live HLS stream over Tor, which yt-dlp hands to FFmpeg, reaches the source only through the SOCKS proxy (failed before the fix: FFmpeg went direct); a proxy FLUX cannot carry for every media tool (socks4) refuses the job before any request |
| `backend/test/torrent-route.test.mjs` | 1 | A web download through a proxy or Tor that turns out to be a torrent saves the `.torrent` file instead of starting BitTorrent around the route; without a route it still follows |
| `backend/test/processes.test.mjs` | 3 | The watchdog stops the groups it holds when its input ends, ignores signals and malformed lines, and never touches an unlisted group; cancelling a video transfer stops yt-dlp; SIGKILL on the engine while aria2c, curl and yt-dlp run leaves none of them running (this part fails with process groups turned off); an engine whose output backs up and whose pipes then all break, as when the desktop app is killed, exits (fails 3 of 3 with the previous buffered log writer) |
| `backend/test/queue.test.mjs` | 3 | A version 2 state resumes oldest first, a version 3 state in its saved order, and "Download next" survives a restart; a seeding torrent (a trackerless torrent whose file is already there) leaves the only slot to the next transfer; a trackerless magnet stops after the timeout with a clear message and no automatic retry. All three fail on the previous build |
| `backend/test/state.test.mjs` | 1 | While a transfer moves, progress alone does not rewrite `state.json`; a pause is saved within a second with the latest progress (fails if progress is saved every second) |
| `backend/test/brand-migration.test.mjs` | 8 | KELEX folders used in place, `.flux` for new folders, default folder choice, `FLUX_` over `KELEX_` variables, health compatibility |
| `backend/test/rate.test.mjs` | 3 | Engine and app parse limits identically; decimals for upload limits; aria2 notation |
| `backend/test/version.test.mjs` | 1 | One version across packages |
| `backend/test/cli-qualities.test.mjs` | 2 | The CLI lists only qualities the source reports; `--quality` validation |
| `backend/test/credential-leaks.test.mjs` | 3 | Proxy logins reach aria2, curl and yt-dlp only on standard input, and no API answer, socket message, log, state file or temporary file repeats them; after a kill the next engine removes the private temporary folder left behind and older option folders, and nothing of a running engine; the real yt-dlp, FFmpeg, aria2c and curl, read with `ps` through local proxies that need a login, never show it on their command line or in their environment |
| `backend/test/network-routing.test.mjs` | 5 | Feeds are checked through Tor when it is the default, on schedule and on demand, with names resolved by Tor; with Tor required but not running, feed checks, searches, lookups and transfers are refused and nothing connects directly; a Tor address curl cannot use is refused before anything is sent; the torrent search goes through Tor, and a direct choice leaves Tor out; a version 1 `rss.json` keeps its feeds, rules and seen items and is saved as version 2 |
| `backend/test/routed-fetch.test.mjs` | 4 | A routed request keeps its size, time and redirect limits and stays on http and https; a login with quotes, spaces and backslashes reaches the proxy through curl's standard input; without curl a routed request is refused; a route curl cannot use is refused before anything is sent |
| `backend/test/privacy-units.test.mjs` | 8 | Log lines, errors and replies lose logins in URLs, the gate login, Basic credentials and registered secrets; proxy parsing never repeats the address in errors; each tool gets its proxy in its own syntax on standard input, with control characters refused; source addresses go on standard input; tools do not inherit the engine token or the app's login channel; `flx --debug` hides secrets; a crash prints the error without logins; the startup sweep removes only folders of engines that are gone |
| `backend/test/state-v6.test.mjs` | 3 | A version 5 queue moves its proxy logins to the credential store and every proxy keeps working; Download again reuses a stored login only for FLUX itself and only with that job's proxy; when the store cannot save, the logins stay in `state.json` and the jobs keep working |
| `backend/test/torrent-direct.test.mjs` | 3 | With Tor as the default: a torrent with a direct connection chosen for it stays direct through the automatic retry and a manual Retry, the Tor setting is unchanged and later web downloads still take Tor; a web download through Tor retries through Tor every time; a paired browser gets 403 for a direct connection on `/downloads` and `/downloads/inspect` (fails with the guard removed) |
| `backend/test/studio-presets.test.mjs` | 2 | Every Media Studio preset on lavfi fixtures, checked with ffprobe (codec, size, length within a frame of the trim); Stop; export failures read as sentences without paths or logins, and the disk check refuses in time |
| `desktop/test/extension-handoff.test.mjs` | 16 | The extension sends nothing to an engine that cannot prove the token, trusts only FLUX or KELEX engines, asks to pair, saves and forgets tokens; link parsing, batch send, and a multi-link selection through the real `background.js` (these three failed on the previous code); the redesigned popup's readings come from the engine, formatted and never invented; lifecycle groups, state sentences with the diagnosis, the header rate line, the reconnect back-off, detected media, the appearance choice, and no remote loads or new permissions |
| `frontend/test/layout-model.test.ts` | 15 | Layout preferences: fresh defaults, v1 migration that keeps customized values, corrupt values, KELEX keys; a moved column lands next to its target and hidden columns keep their places |
| `frontend/test/rate.test.ts` | 3 | Limit formatting round trip and parsing |
| `frontend/test/announce.test.ts` | 1 | Wording of screen reader announcements |
| `frontend/test/match.test.ts` | 4 | FLUX Command ranking: prefix, word start, substring, every word; punctuation and regex characters |
| `frontend/test/openable.test.ts` | 2 | The app and the shell refuse the same file types; what Open is offered for |
| `frontend/test/nativeMenu.test.ts` | 3 | The menu bar's ids match the app's, FLUX Command's, the themes and densities; items disabled when they would do nothing or a dialog is open; check marks |
| `frontend/test/tabs.test.ts` | 3 | Tab keys wrap, Home and End; a vertical list moves with ↑ and ↓; panels labelled by their tab |
| `frontend/test/capture.test.ts` | 3 | Links from a URI list (comments and repeats dropped) or from text (sentence punctuation cut, brackets kept when the link opens them, other schemes ignored); `.torrent` names; which drags are offered |
| `frontend/test/sort-model.test.ts` | 8 | Column sorting: natural first direction and reversal, names as people read them, unknown values last in both directions, status in lifecycle order, a transfer waiting for its network keeps its place, stable ties, time left only while moving, filter menu values |
| `frontend/test/transferStatus.test.ts` | 4 | A transfer waiting for its network counts under Active and is not moving data; rows show a countdown to the next try; the inspector says since when, through which route and when FLUX gives up |
| `frontend/test/settingsModel.test.ts` | 8 | Network wait steps; FLUX Command finds the network settings; Direction D's Settings: groups in order, search ranking (name, group, explanation), empty search, long explanations fold after their first sentence, the match marked, every section summarised |
| `frontend/test/newDownloadModel.test.ts` | 6 | New download's reading of pasted text: one link per word with what it names, hosts and broken escapes, torrents and magnets told apart, lengths |
| `frontend/test/dialogModel.test.ts` | 3 | Torrent limits say what a typed value means and when they take effect; About copies the versions as plain lines |
| `frontend/test/studio-model.test.ts` | 14 | Media Studio rules shared by both layouts: times, which tools fit a source, the engine's crop maths, framing from a dragged box, trims, sizes and `resolution`, the shipped layout's export body unchanged, D's export body, contextual presets, encoder settings and labels, waveform folding, ruler and thumbnail times, the export queue |
| `frontend/test/history.test.ts` | 2 | A list refresh keeps known speed histories, never replaces one the engine sent, and keeps the same object when there is nothing to add |
| `frontend/test/diagnosis.test.ts` | 2 | Engine messages (404, refused connection, timeout, unresolved host, 403) map to a sentence a person can act on; counts read naturally ("1 seed") |
| `frontend/test/rangeSelection.test.ts` | 3 | Shift+arrow ranges grow, shrink, flip at the anchor and keep earlier selections |
| `frontend/test/actionModel.test.ts` | 6 | One registry of transfer actions: each state's actions in one order, rows show the primary group, platform labels and keys, enabled states, the menu bar matches the model, and no component (rows, inspector, menus, FLUX Command) spells out action labels of its own |
| `frontend/test/command-model.test.ts` | 9 | FLUX Command: shortcuts are the menu bar's accelerators, written per platform; ranking inside and across groups; caps and "Show all"; keys; transfers by name, status and address; links offer Add as a download; a transfer's and a selection's choices match the row menu, with counts |
| `frontend/test/chart.test.ts` | 4 | Live charts: one point per reading, newest at the right, none invented; heights on the scale; a round ceiling above the peak; the curve stays between readings |
| `frontend/test/icons.test.ts` | 3 | Every icon size is on the 12/14/16/20/24 grid, no icon takes a stroke prop, and each step draws a line of about the same weight |
| `frontend/test/pairing-model.test.ts` | 2 | The pairing code counts down to the engine's expiry; the setup steps follow what the engine has seen |
| `frontend/test/refusal.test.ts` | 1 | A refused request shows the engine's sentence, not the HTTP status name |

## Other checks

| Check | Result |
|---|---|
| `cargo test --offline` (desktop shell) | 15 passed, with and without `--features keychain` (2026-12-25 on the release candidate, scratch `CARGO_TARGET_DIR`; the keychain build uses an in-memory stand-in, never the real Keychain; `cargo fmt --check` clean; clippy clean in both on 2026-12-24); release builds checked with and without the feature: the development profile for debug builds (9: the owner's home and FLUX folders refused through links and another letter case, ports 3000–3002 refused, the shell's token and port variables removed, `FLUX_DEV_HOME`); debug builds keep their own Keychain service name; the engine proof matches the engine's HMAC; programs are refused by name and by executable bit; the vault's protocol, malformed requests, and the peer-pid check and 0700 folder on a real socket |
| `cargo build --offline` (desktop shell) | Clean; it also checks that every permission in `capabilities/default.json` exists |
| Engine `tsc --noEmit` | Clean |
| Interface `tsc -b --noEmit`, `oxlint src`, `vite build` | Clean |
| `npm audit` (engine, interface, root; development dependencies included) | 0 vulnerabilities on 2026-12-25. Before `npm audit fix`, the engine's development tools had 4 advisories: `cross-spawn` (critical, Windows only), `js-yaml` and `brace-expansion` (high, denial of service) under `eslint`, and `esbuild` (low) under `tsx`. The fix changed only those development packages, all from the public npm registry; production had none |
| Release bundle, no design exploration code (2026-12-25, `vite build` of the release candidate) | No match for `review-switch`, `DirectionSwitcher`, `data-direction`, the `xa-`/`xb-`/`xc-` class prefixes or `explore/` in `dist`. The one `flux.review` string is `flux.review.direction.d.`, the one-time migration read of the old review layout. No hex colour literal in the JavaScript; its only `rgba(` strings are LiveChart applying an alpha to a token colour read at run time (`LiveChart.tsx`) and the name of Tauri's image method; the pre-paint colours in `index.html` match the `index.css` tokens. The only fonts are the 11 Geist and Geist Mono `.woff2` files |
| Repository and branding (2026-12-25) | `gh repo view`: `0xakikp/flux`, public, default branch `main`; the old `kelex-download-engine` address redirects there. KELEX appears only in the compatibility layer (the `kelex` and `kelex-cli` commands, the health answer's `service`, `kelex.*` storage fallbacks, "Formerly Kelex" in About). The bundle name "FLUX Desktop" and the identifier `com.kelex.downloadengine` are kept on purpose ([`verification/REBRAND.md`](verification/REBRAND.md)) |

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

## Packaged app on macOS (release candidate, 2026-12-25)

Two scratch builds of the release candidate: `com.flux.rctest`, the production interface, and `com.flux.probetest`, the same interface with an in-page probe added to a scratch copy of the bundle. Each was launched with `open -g -n` on a scratch home, with `FLUX_ISOLATED=1` and port 3211. No input was posted to the desktop, and only the test window was captured.

| Check | Result |
|---|---|
| Media Studio in WebKit | Loaded an engine-streamed video (ready state 4, first frame before Play) and played it with sound. It stepped one frame (0.0343 s) and one second, and trimmed with I and O to "0:05.00, frame 150" and "0:12.03, frame 361". It exported a Web MP4 (H.264 and AAC, 7.03 s by ffprobe), stopped a WebM export (the partial file was removed) and retried it (VP9 and Opus, 20.008 s). A dropped file played from its `blob:` address |
| Security, 21 checks in each build | 21 of 21 in both ([`SECURITY_REVIEW.md`](SECURITY_REVIEW.md#live-checks-against-the-packaged-release-candidate-2026-12-25)) |
| Engine killed with SIGKILL | Started again by the app, with a new PID, in both |
| App quit (SIGTERM) | Engine stopped and no process of the run left, in both |
| Isolation | `Data folders` named only scratch paths, with `isolated: true`; the identifier's macOS folders were deleted afterwards and checked absent |
| Release interface | Flow with the inspector, thumbnails and the shared transfer actions rendered. The RC build sent no probe reports, so it carries no probe |

Two bugs were found and fixed in this run: the first frame of a new video in WebKit (`4fe300e`), and an interrupted `play()` switching the Studio to frames (`b4348eb`). `npm run test:desktop` was not rerun on these builds, because it starts the executable directly and its window could take focus on the owner's desktop. `run-probe.sh` repeats its checks with `open -g` instead: a restart after SIGKILL, and the engine stopping with the app. Details: [`verification/NATIVE_DESKTOP.md`](verification/NATIVE_DESKTOP.md#release-candidate-2026-12-25).

## Packaged app on macOS (scratch build, 2026-12-24)

A scratch build (`com.flux.nativetest`, "FLUX Native Test") ran with a scratch `HOME` and download folder, `FLUX_ISOLATED=1` and port 3201, against a local fixture server. It was driven through the Accessibility API, and only its own window was captured. 44 checks: 24 verified, 17 not verified, 3 failed.
- **Failed and fixed:** FLUX Command showed an empty list in WebKit (fix checked in the app); ⌘N focused Close (fixed in code only).
- **Failed then, fixed since:** a 40 s network outage left the transfer failed. Transfers now wait for the network; the D review builds below recovered from an outage in the packaged app.
- **Not verified:** these need a person at the window (drag and drop, file pickers, Media Studio playback, Open, Hide, Close Window).
- **Also measured:** where a packaged app writes when `HOME` is changed. WebKit and AppKit still use the real `~/Library`.

Details and evidence: [`verification/NATIVE_DESKTOP.md`](verification/NATIVE_DESKTOP.md).

## Browser extension (Chrome 159 headless, scratch engine, 2026-12-24)

FLUX Capture was loaded unpacked into fresh scratch profiles (`--use-mock-keychain`, so no keychain was read) as a scratch copy with its ports moved to scratch engines, and driven over DevTools. Every request was logged: only the scratch engines, the local fixture site and Chrome's internal pages were contacted, and nothing reached ports 3001, 3002 or 5173.
- **Direction D redesign:** 50 checks, 49 verified, 1 partial (Chrome's cookie-permission dialog: headless Chrome grants it without one). 18 popup and review states captured in dark and light, and recordings of capture, pairing, pause and resume, and reconnection.
- **First pass, before the redesign:** 38 checks, 35 verified, 1 partial, 2 not implemented then (light theme, now done; interception of downloads not started by a link click, still open).

- **Release candidate (2026-12-25):** the full check rerun against the final engine and extension (unchanged since `e576a20`): 55 checks, 54 verified, 1 partial (the same cookie-permission dialog). No CSP violation. Only the scratch engines (3721, 3722), the fixture site (3723) and Chrome's own pages were contacted, and both engines logged scratch data folders. The desktop side of pairing (the setup stepper and "Connect a browser?") was captured against the merged interface on the same day; it has not changed since. Evidence: `design/review/kelex-next/rc/extension/`.

Method, tables and evidence: [`verification/EXTENSION.md`](verification/EXTENSION.md); captures in the git-ignored `design/review/kelex-next/d/extension/` and `design/review/extension/`.

## Design directions (headless Chrome, scratch engine, 2026-12-24)

The current design and directions A, B and C were captured on the real components against a scratch engine fed by a local fixture server (FFmpeg-made video, audio and images, rate-limited filler files, a 404 and a refused connection) and a loopback tracker with one aria2 seed: 160 screenshots (every direction at 900 × 600, 1280 × 800 and 1440 × 900 in Obsidian, Graphite and Light, and each state in Obsidian and Light) and recordings of real interactions, in the git-ignored `design/review/kelex-next/explore/`. The empty queue used a second, empty scratch engine. A release build was checked to contain none of the review styles or fonts (432 KB, against 852 KB with them).

## Direction D (headless Chrome and packaged review builds, 2026-12-24)

- **Captures:** 68 of D (900 × 600, 1280 × 800 and 1440 × 900 in Obsidian, Graphite and Light, plus D-only states: Table, sorted, the Pulse monitor, sidebar rail and hidden, a folded group) beside 160 of the current design and A–C, all against one scratch engine with local fixtures; the empty queue against a second, empty engine.
- **Recordings:** 19, made from the CDP screencast with real frame timing: inspect, views and workspaces for every design, and for D also Flow and Table (selection kept across a switch, header sort, the monitor), the adaptive layout, and a network outage with recovery in Flow and in Table (the finished file's sha256 matched the source).
- **Settings and dialogs:** 19 of 19 interactions against a scratch engine (a setting saves and survives a reload; settings fixed by `FLUX_MAX_RETRIES=4` and `FLUX_NETWORK_WAIT=15` are read-only and named; New download inspects a fixture link and adds it with ⌘↵). The current design's 20 Settings and dialog screens render the same DOM as before.
- **Media Studio:** the export summary checked at 1440 × 900 and 1100 × 760 in both themes, for Reframe and Audio cutter: it ends where the Export button starts.
- **Packaged app:** two review builds (`com.flux.dreviewtest`, Flow and Table) on a scratch home: D renders in WebKit, a transfer waits through an outage and continues by itself, the file matches the source's sha256, and the engine stops with the app ([`verification/NATIVE_DESKTOP.md`](verification/NATIVE_DESKTOP.md#direction-d-review-builds)).
- **Release build:** no review styles, fonts or Studio chunk. Since D-24 the review components are removed too; see "Release bundle" under Other checks.

## Not run, and why

| Test | Reason |
|---|---|
| Windows and Linux | Not available; nothing is claimed for them |
| Real video sites | Tests use local fixtures only, by design |
| VoiceOver | Not done yet; grid roles, tab stops and the live region were checked in the DOM |
| Open, Show in Finder, drags from Finder and a browser, and file pickers in the packaged app | Need real input at the window, which was not posted to the owner's session. The menu bar and Media Studio were checked ([`verification/NATIVE_DESKTOP.md`](verification/NATIVE_DESKTOP.md)); the rest is in [`verification/MANUAL_CHECKLIST.md`](verification/MANUAL_CHECKLIST.md) |
| `npm run test:desktop` on the release candidate | It starts the app's executable directly, so the window could come to the front on the owner's desktop; its checks were repeated with `open -g` (above) |

## Coverage gaps

- macOS quarantine attribute and the `socks5h` Tor default: code only, no test.
- Resume at launch is tested in the engine (`launch.test.mjs`), not in the packaged app.
- Interface components have no rendering tests; interface behaviour is checked manually and through the layout and rate unit tests.
