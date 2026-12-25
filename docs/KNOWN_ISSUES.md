# Known issues

Open problems in FLUX 3.0 development builds, newest first. Each links to the audit that found it. Fixed items are listed at the end.

## Engine

| Issue | Impact | Status |
| --- | --- | --- |
| Site passwords are still in an owner-only plaintext file unless the app is built with `--features keychain`, which has not been tried on a real keychain | Readable by anything running as your account | Keychain path implemented and tested with stand-ins ([`design/CREDENTIAL_STORE.md`](design/CREDENTIAL_STORE.md)); owner trial on a separate macOS account pending |
| Pairing trusts the engine that answers when the extension pairs | A program squatting on port 3001 while FLUX is closed could pose as FLUX during pairing | Pair while FLUX is open; allow only codes you started |
| A yt-dlp stream that drops part-way ends with "fragment N not found", which does not say why | Such a video fails instead of waiting for the network | Found 2026-12-24 while building network recovery ([`design/NETWORK_RECOVERY.md`](design/NETWORK_RECOVERY.md)). Open |
| A video that yt-dlp hands to FFmpeg has its media address on FFmpeg's command line, and `-headers` and `-cookies` when the site uses them | Another account on the same Mac could read a signed address or a site cookie with `ps` while FFmpeg runs. Proxy logins are not there ([`NETWORK_PRIVACY.md`](NETWORK_PRIVACY.md)) | yt-dlp builds FFmpeg's command line. Open |
| FFmpeg and yt-dlp's JavaScript runtime get the gate's per-transfer login in their environment (`http_proxy`), which is how yt-dlp passes them its proxy | The same account can read it with `ps -E` while the transfer runs; it opens only the engine's loopback gate for that transfer, and never the person's own proxy login | Accepted ([`NETWORK_PRIVACY.md`](NETWORK_PRIVACY.md)) |
| `HTTP_PROXY`, `HTTPS_PROXY` and `ALL_PROXY` in the engine's environment are not a FLUX route: the total-limit gate ignores them, FFmpeg ignores a SOCKS `ALL_PROXY`, and a feed check or search without a FLUX route follows them through curl | A person who relies on these variables instead of Tor or a per-download proxy is not fully covered | Use Tor or a per-download proxy. Open |
| Local-only tools (thumbnails, Media Studio, archive extraction, `xattr`, version checks) still inherit the engine's environment | A `FLUX_TOKEN` set in the shell reaches them; network tools no longer get it | Open |
| A state file that could not be parsed is kept as `state.json.corrupt-<time>`; one from before state version 6 can still hold proxy logins | Owner-only (0600), inside the state folder | Open: remove logins from the copy, or remove old copies |
| On a network that drops packets silently, a check for the network can hold a transfer slot for up to about 40 s | Other transfers wait for that slot meanwhile | Open: a shorter connect timeout for checks |
| The CLI shows a transfer waiting for the network as "Retrying" | `flx ls` does not say the engine is waiting for the network | Open |
| Download limits apply per transfer unless "Download limit applies to: All web downloads together" (`totalLimit`, off by default) is on. With it on, file and video downloads share one total and follow a change at once, but torrents only count toward it: each is still limited on its own, so several torrents together can exceed the total. Transfers through an HTTPS proxy or SOCKS4 are limited on their own (logged). With it off, a change reaches a running transfer only when it is paused and resumed | Settings, `flx limit` and the engine's reply say which applies | Web downloads: done ([`design/GLOBAL_BANDWIDTH.md`](design/GLOBAL_BANDWIDTH.md)). Torrents: planned (needs aria2 RPC) |
| When the disk fills, every running transfer fails with a write error; the engine does not check free space before starting or pause the queue when it runs out | Transfers fail one after another; each needs Retry once space is freed (the row now says the file could not be written) | Seen in a review run on 2026-12-24. Planned: pause the queue below a free-space floor and say why |

## Desktop and interface

| Issue | Impact | Status |
| --- | --- | --- |
| The consolidated Direction D interface (D-24) has not been run in a packaged app | Checked in the browser against scratch engines; the packaged review builds of D were run before consolidation ([`verification/NATIVE_DESKTOP.md`](verification/NATIVE_DESKTOP.md#direction-d-review-builds)) | Next scratch build with a scratch identifier |
| `AGENTS.md` still lists "no sidebar" among the interface rules, which D-24 replaced (D-02 is superseded) | Contributors following `AGENTS.md` may treat D's sidebar as a rule break | Owner: update `AGENTS.md` (agents do not change it on their own) |
| The macOS app menu, Dock and Cmd-Tab say "FLUX Desktop" (the bundle name) | Name differs from "About FLUX" | Owner decision: `CFBundleName` ([`verification/REBRAND.md`](verification/REBRAND.md)) |
| DMG and Windows installer art exists but is not used by the build | Installers have the default look | Set `bundle.macOS.dmg` (the art expects the app at 180, 210 and Applications at 480, 210) and `bundle.windows.nsis` images, then check a built DMG ([`verification/REBRAND.md`](verification/REBRAND.md#installer)) |
| `bundle.publisher` and `bundle.copyright` are not set, and Cargo has no `authors` | Tauri takes the publisher from the identifier, so a Windows installer's Manufacturer and a Debian package's Maintainer would read `kelex` | Owner decision: the publisher name ([`verification/REBRAND.md`](verification/REBRAND.md#installer)) |
| The download folder can be changed only at startup, with `FLUX_DOWNLOAD_DIR` | Settings shows the folder but cannot move it | Planned (the queue's state lives in that folder and would have to move with it) |
| Media Studio preview paths assume `/` | Preview fails on Windows | Planned |
| The Studio waveform is decoded in one FFmpeg run limited to 120 s; an hour of AAC took 2.9–7.1 s on a loaded machine ([`PERFORMANCE_REPORT.md`](PERFORMANCE_REPORT.md)) | A source many hours long may show "Reading the audio took longer than 120 s, so there is no waveform." instead of one; trimming and exports still work | Open: decode in pieces, or raise the limit with the duration |
| The Studio's levels are peak and rms of 8 kHz audio per bucket, not true-peak or loudness | The waveform is a picture; D shows no dB figures for that reason | Accepted; loudness needs FFmpeg's `ebur128` |
| The Studio steps and snaps by the video's average frame rate (`avg_frame_rate`) from 0 | On a variable-frame-rate recording (some phone videos) a step can land between two frames, and a trim can be a frame off | Open: step by the stream's frame times (`ffprobe -show_frames`) |
| The Studio's frame count for the whole file is the container's length times the frame rate | When the audio runs past the last frame it counts one frame more than the video has (180 for a 179-frame clip) | Open: read the stream's frame count |
| The disk check before an export uses an estimate (PCM exactly, anything compressed at twice the source's bit rate) | An unusual export could still fill the disk; FFmpeg's "No space left on device" is then reported as a full disk and nothing is saved | Accepted |
| Audio exports keep the source's container tags (an MP3 from an MP4 carries `major_brand=isom`) | Cosmetic: players ignore it | Open: `-map_metadata` choices |
| The Studio's timeline has no zoom | On a long source a pixel is many frames; precise trims use the arrow keys, I and O, or typed times | Accepted for 3.0 |
| Not yet tried with VoiceOver | The semantics are checked in the DOM only | Planned |
| The Content Security Policy and the narrower window permissions are only partly tried in the packaged app | A scratch build loaded its page, reached its engine, and ran the menus, FLUX Command, dialogs and window controls under the policy. Media Studio playback, thumbnails and drops were not tried there; a missed source or permission would show as a blank image or video | Owner click-through ([`verification/NATIVE_DESKTOP.md`](verification/NATIVE_DESKTOP.md)) |
| Parts of the packaged app need a person at the window | A scratch build verified the menu bar, window controls, minimise, an engine crash, sleep and relaunch. Not yet tried: Open, Show in Finder, Hide, Close Window, drag and drop from Finder and a browser, file pickers, Media Studio drop and playback, keyboard on rows, full screen once settled. 17 of 44 checks ([`verification/NATIVE_DESKTOP.md`](verification/NATIVE_DESKTOP.md)) | Owner click-through of a scratch build; the rerun scripts post real input |
| The FLUX mark starts 3–4 px after the zoom button, and the traffic lights sit 1–1.5 px above the top bar's centre line | Tight, slightly uneven title bar | Planned (measured in [`verification/NATIVE_DESKTOP.md`](verification/NATIVE_DESKTOP.md)) |
| File pickers offer every file type | The `accept` list is ignored by the WebView (wry) | Planned |
| No system notifications, no tray or menu bar item | Completion is an in-app toast only | Not started |
| The "New download" focus fix (link field, not Close) is in code but has not been run in the packaged app | ⌘N may still focus Close in the app | Check in the next scratch build |
| `tauri dev --release` and `cargo run --release` start without the development profile | A release-profile build run from a terminal uses the real home, like the installed app | Use plain `tauri dev`; for release builds use a scratch identifier and a scratch `HOME`, as in `AGENTS.md` |
| With Tor as the default for new downloads, New download cannot add a torrent or magnet link: it sends no route choice, and the engine refuses such torrents unless the download chooses a direct connection | The engine's message names the setting; the CLI's `--direct` works | Interface change needed: offer "Connect directly" for torrents and send `useTor: false` (`useAddDownload.ts`, and `useTor=false` on `/torrents/import` in `api.ts`) ([`NETWORK_PRIVACY.md`](NETWORK_PRIVACY.md#interface-changes-needed-not-made-here)) |
| "Download again" for a transfer whose proxy needs a login sends only the proxy address, so the repeat gets 407 from the proxy | The person enters the proxy again | Interface change needed: send the job's `proxyCredential` with `proxy` (`downloads.ts`); the engine accepts it from the app (`state-v6.test.mjs`) |
| Settings › Privacy says "Torrents never use Tor" for the Tor default, and does not say that feed checks, the torrent search, source lookups and the extractor update follow it too | The note is incomplete | Interface text change needed |
| "Download again" for a signed-in source cannot reuse the browser session | The repeat may be refused by the site | Planned |

## Browser extension

| Issue | Impact | Status |
| --- | --- | --- |
| Only clicks on file links are captured; typed, redirected or script-started downloads go to Chrome | Partial capture | Not planned yet (needs `chrome.downloads`) |
| Chrome's cookie-permission dialog was not seen in automated testing | Consent prompt untested by hand | Manual check |
| FLUX Capture sends no route choice, so with Tor as the default for new downloads its torrent and magnet links are refused | Such links are added in FLUX, where a direct connection is chosen and confirmed for that torrent | By design: a paired browser cannot opt out of the Tor default (`torrent-direct.test.mjs`). The popup keeps FLUX's refusal on screen until dismissed, and the context menu's notification carries it ([`verification/EXTENSION.md`](verification/EXTENSION.md#pairing-stepper-and-refusals-2026-12-25)) |
| The extension ID is not fixed | `chrome://extensions` flags the unpacked extension; moving the folder changes its ID | Owner decision ([`design/EXTENSION_IDENTITY.md`](design/EXTENSION_IDENTITY.md)) |

## Platforms

- macOS (Apple silicon) is the only platform tested at runtime. Windows and Linux bundles are configured but have not been built or run.
- On Windows, tools are not yet grouped with the engine: if the engine is killed, curl, yt-dlp or FFmpeg can keep running (aria2 still exits). macOS and Linux stop them; only macOS was tested.
- Open on Windows passes the file to `explorer.exe`, which may misread a name that contains a comma. Untested, like the rest of Windows.
- Release builds are ad-hoc signed. Developer ID signing and notarization need a paid Apple account, which is the owner's decision.

## Engine API hardening

The engine listens on loopback only, answers only requests addressed to this machine, and requires a token on every request. The remediation status of each finding is in [`SECURITY_REVIEW.md`](SECURITY_REVIEW.md).

## Fixed in 3.0 development

- In the macOS app, Media Studio showed an empty stage for a newly opened video until Play was pressed: WebKit stops at the metadata when `preload` is `metadata` and decodes no picture, where Chrome decodes the first frame on its own. The player now seeks once its metadata arrives, which makes WebKit decode the frame. Found and checked in a scratch build of the app (`readyState` 1 before, 4 after, 2026-12-25).
- Media Studio treated any refused `play()` as a codec the window cannot play and switched to FFmpeg's frames for good. Pressing Space and then a frame step while playback still waited for data (just after a seek) did it to an ordinary H.264 MP4. Now only `NotSupportedError` does; an interrupted play (`AbortError`) or one not yet allowed (`NotAllowedError`) leaves the player in place (`cannotPlay` in `studioModel.ts`, `studio-model.test.ts`; reproduced in headless Chrome before the fix, 2026-12-25).
- A refused request showed Fastify's status name ("Not Found", "Bad Request") instead of the engine's sentence wherever the engine used its HTTP errors, for example "The engine no longer has this source open…". Both request helpers now read the sentence first (`refusal.ts`, `refusal.test.ts`).
- The RSS routes answered before `rss.json` had been read at startup. The feed list looked empty for a moment, and a feed added then would have been saved over the file with only itself. Seen once, as a failure of `network-routing.test.mjs` under load. The routes now wait for the file to load, and no save runs before it.
- In demonstration builds the amber "Demo data" badge reached 3.49:1 on Light's status bar. It now mixes a little text colour into the amber and passes 4.5:1; the contrast audit of 21 rendered states found no text under 4.5:1 (2026-12-25).
- Docked at the bottom in a 900 × 600 window, the inspector's Activity and Details buttons were clipped, and a finished or failed transfer's actions sat below the fold. Activity and Details now sit in the dock's head, and the name and every action share the first column (2026-12-25).
- FLUX Capture's Light theme kept coral `#d4443f` for failure text after the app moved to `#c4372f` (4.47:1 on white, less on tinted surfaces). It now uses `#c4372f`: 5.34:1 on the light canvas and 4.57:1 on the hover surface, the lowest; dark coral is 6.51:1 or more ([`verification/EXTENSION.md`](verification/EXTENSION.md#pairing-stepper-and-refusals-2026-12-25)).
- When the CLI had to start the engine, it started it on port 3001 whatever `FLUX_PORT` or `KELEX_PORT` said: the `--port` option's default overwrote `FLUX_PORT`, which the 3.0 engine reads before `PORT`. The CLI then waited on the other port and timed out (Kelex 2.x engines read only `PORT`, so `KELEX_PORT` used to work). `--port` and `--host` never took effect. The CLI now hands the engine its port under both names, and the options apply (`brand-migration.test.mjs`, which failed before the fix).
- The root `package-lock.json` still declared a bare `flux` command after `package.json` had dropped it. It now matches (`flx`, `fluxctrl`, `kelex`), and a test keeps every manifest, lockfile and the installer free of a bare `flux` ([`CLI_NAMING.md`](CLI_NAMING.md)).
- RSS feed checks (scheduled and manual) and the public torrent search went directly, also with Tor as the default for new downloads. They now go through Tor (`socks5h`, names resolved by Tor) by the feed's or search's own choice or the default, with size, time and redirect limits on every route, and are refused with the reason and the setting when Tor cannot be used. Source lookups in New download, `/youtube/info`, `/youtube/search` and the extractor update follow the same route (`network-routing.test.mjs`; [`NETWORK_PRIVACY.md`](NETWORK_PRIVACY.md)).
- With Tor as the default for new downloads, a torrent or magnet link was added directly without saying so. It is now refused with the reason unless that download chooses a direct connection (`useTor: false`, `flx torrent --direct`, `flx download --direct`) (`settings.test.mjs`).
- Proxy logins were on aria2's, curl's and yt-dlp's command lines and source addresses on all of them; with a SOCKS or HTTPS route, or the total limit, FFmpeg was said to carry the gate's login on its command line. Every login and address now reaches the tools on standard input, and a media download with a proxy login goes through the gate. Measured with `ps`: FFmpeg's command line has no login (`credential-leaks.test.mjs`).
- Proxy logins were stored in `state.json` and sent in API answers and socket messages. State version 6 keeps them in the credential store, moves them out of older files, and shows only the proxy address (`state-v6.test.mjs`).
- Option folders (`flux-gate-*`, `flux-session-*`) stayed in the temporary folder after a SIGKILL. Gate and site logins no longer go in files; session cookies go in a 0700 per-engine folder, and the next engine removes any left by a stopped engine, and older engines' folders after a day (`credential-leaks.test.mjs`).
- Transfers that resumed at startup could start before saved site logins had loaded. The queue now loads after the credential store (`state-v6.test.mjs`).
- Four design directions (A, B, C and D) existed side by side in review builds, and the release bundle carried their components as dead code (D's Settings and dialogs alone about 27 KB). The owner chose D (D-24): it is the only interface, A, B and C are archived outside the app (`design/archive/directions-2026-12-24/`), and the review switch, its build variables and `?direction=` are gone. The release bundle went from 397.0 KB of JavaScript and 52.1 KB of CSS (without D) to 368.5 KB and 103.1 KB with D, plus a 33.1 KB Media Studio chunk loaded on first use and 146.9 KB of bundled fonts (11 woff2 subsets); the last review build of D was 976 KB in all, the release build is now 696 KB.
- The direction stylesheets defined their own colour tokens with hex and `rgb()` values. D's tokens are now in `index.css` for every theme, which is the only file with colour values.
- Direction D's Media Studio kept its inspector at a fixed width, so the shipped layout's draggable split did not apply. The split is back, stored as before (`studioShare`); left alone, the inspector keeps its own width.
- Measured in the rendered app, some of D's text fell under 4.5:1: the sidebar's group labels and Pulse's label used `--faint`, a chosen row in motion dropped to 4.1:1 in Graphite and Light, and Light's coral reached 4.14:1 on the chrome surface. All now reach 4.5:1 ([`DESIGN_SYSTEM.md`](DESIGN_SYSTEM.md)).
- A network outage longer than about 15 s failed transfers. They now wait for the network after their retries, try again with backoff (5, 10, 20, 40 s, then every minute) through their own route, and give up after 30 minutes (Settings › Transfers, `networkWait`). While waiting they hold no slot and keep their place. Rows and the inspector say "Waiting for network" with the time of the next try ([`design/NETWORK_RECOVERY.md`](design/NETWORK_RECOVERY.md)).
- Transfers that were running when FLUX quit came back paused, with no choice. Resuming them at launch is now a setting (`resumeOnLaunch`, off by default, so nothing reaches the network until the person resumes).
- With a proxy or Tor, a web link that served a torrent or Metalink file was followed by aria2, and its peers or mirrors did not use the route. Such files are now saved, not started, and the transfer says why. Without a route, aria2 follows them as before, unless the total limit is on.
- The table could be sorted only from the filter menu. Column titles now sort (D-22), and columns move by dragging their title or with Alt and an arrow (D-23).
- A media download over Tor, or a SOCKS or HTTPS proxy, could fetch a live stream straight from the source: yt-dlp hands such streams to FFmpeg, which uses only `http://` proxies. These downloads now go through the engine's gate, which chains to the route without holding them back. Streams that cannot use a proxy (RTMP, RTSP, MMS) are not picked with a route, and a route the gate cannot carry stops the download before anything is sent (`media-route.test.mjs`).
- FLUX Capture had no light theme and showed curl's raw message for a failed transfer. The Direction D redesign has complete dark and light themes (System, Dark or Light in its settings) and a short diagnosis, with the raw text as a tooltip ([`verification/EXTENSION.md`](verification/EXTENSION.md)).
- In Direction D's Media Studio the export summary was the last section of the scrolling settings, so at 1440 × 900 it sat half hidden under the Export button. It now sits directly above the button and stays in view (`c61ad04`).
- Direction D's review found that Flow showed no rows after a switch from Table, the sidebar needed two presses to open in a narrow window, the D table hid a waiting transfer's countdown, and a column drag continued after the button was released outside the window; all are fixed and checked with probes (`c44c7e4`).
- Every `npm test` left about 3 MB of the tests' own temporary folders (credentials, queue, brand migration, media and torrent fixtures) in the system's temporary folder, because the runner redirected `HOME` but not `TMPDIR`. The runner now gives the tests a `TMPDIR` inside its scratch folder, which it removes; a run left nothing behind.
- `credentials.test.mjs` failed with `EADDRINUSE` when `TMPDIR` was longer than about 50 characters: its vault socket path passed macOS's 104-byte limit. Under a long `TMPDIR` the test's socket now goes in a short private folder of its own, removed afterwards; checked with an 82-character `TMPDIR` (11 of 11).
- An interrupted `npm test` left its scratch home behind. The runner now removes it on Ctrl-C, and a later run removes one left by a killed run.
- Stopping a Media Studio export (cancelling a `convert` job) marked it "Cancelled by user" while FFmpeg kept encoding; the file was still published and the job then turned completed. Cancel now stops FFmpeg's process group, removes the partial output, and answers 404 for an export that has already finished (`studio-media.test.mjs`).
- An independent review of the design directions (then in review builds only) found, and this branch fixed:
  - Pulse joined readings across a pause in sampling and kept showing a rate while the engine was offline.
  - The inspector offered Retry on failed conversions, which the engine refuses, and "Dock on the right" did nothing under 1000 px.
  - In C, folding the inspected row's group left the list without a tab stop, the arrow keys stepped into folded rows, FLUX Command scrolled to the wrong place, the "just finished" mark never cleared, and a torrent with no peer report read "0 peers".
- In the desktop app, FLUX Command opened with an empty list: WebKit collapsed its `flex: 1` list, which Chrome sized from its content. Found by the native check of a scratch build.
- Debug builds of the desktop app (`npm run tauri dev`) ran on the owner's real home, engine token, port 3001 and download folder. They now run on a development profile of their own ([`INCIDENT_2026-12-24.md`](INCIDENT_2026-12-24.md)).
- A second independent review found:
  - Debug builds still honoured the shell's `PORT` (3001 included), `FLUX_PORT`, `FLUX_TOKEN` and `KELEX_TOKEN`, so they could reach the installed engine and the real queue.
  - A link to the home folder, or the home folder spelt in another letter case, passed both the app's and the engine's checks.
  - A `--features keychain` debug build shared the installed app's Keychain items.
  - Proxy variables in the engine's environment overrode aria2's gate settings.
  - A refused gate connection left open could stop the engine from shutting down.
  All are fixed, each with a test.
- A file that could not be written (a full disk or a read-only folder) showed curl's or aria2's write error; the row now says so.
- An independent review of the total-limit gate found it relayed later requests on a kept-alive plain-HTTP connection unchecked, let aria2 follow `ftp://` redirects around it, tunnelled plain HTTP through HTTP proxies with CONNECT (refused by proxies that allow CONNECT only to 443), accepted SOCKS fields over 255 bytes, let a silent proxy hold a slot, and did not stop at shutdown. All are fixed, with a test each that fails on the old build.
- A transfer refused by its server showed curl's message ("curl: (7) Failed to connect…") in its row; it now says the server refused the connection. Torrent rows said "1 seeds".
- In FLUX Capture, a selection or pasted list of several links became one broken download; the popup kept Kelex lavender on hover and focus; and turning off "Share site session" kept Chrome's cookies permission.
- `flx creds set` no longer needs the password on the command line, and `--debug` no longer prints passwords or tokens.
- Development runs could touch the owner's real FLUX data: importing engine modules loaded saved state at import time, and nothing stopped a run that used the real home. Services now start only from the engine's `start()`, `FLUX_ISOLATED=1` refuses real data folders, and every test file refuses the real home ([`INCIDENT_2026-12-24.md`](INCIDENT_2026-12-24.md)).
- Every test run left a few temporary folders behind: a folder was removed before its engine stopped, and the engine saved its state into it on the way out. Engine tests now take folders from `backend/test/scratch.mjs`, which removes them after every engine in the file has stopped.
- If the desktop app was killed or crashed while its engine still had log lines to write, the engine could stay running forever with its port closed, retrying the write to the app that was gone. Log lines are now written at once, and the engine exits.
- Dead magnets and seeding torrents held queue slots indefinitely. A torrent that receives nothing for 10 minutes now stops with a clear message, and seeding no longer counts toward transfers at once.
- After a restart the queue resumed newest first and forgot "Download next". Its order is now saved.
- Every list request carried each transfer's speed history, over half of its bytes, and the whole state file was rewritten every second while anything moved (241.5 MB in 30 s at 10,000 records). Lists now leave the history out, and progress alone is saved every 15 s (16.1 MB in the same test).
- Killing or crashing the engine left curl, yt-dlp and the FFmpeg they start running, and cancelling a video could leave FFmpeg behind. Each tool now runs in a process group of its own, a cancel stops the whole group, and a watchdog stops every remaining group when the engine ends in any way.
- With `FLUX_TOR_DEFAULT` on, a download could not opt out of Tor and every torrent was refused. An explicit choice now wins, torrents do not take the default, and the default can be set in Settings.
- Transfers at once, automatic retries and the Tor default could be set only with environment variables, before the engine started. They are now in Settings, apply at once and are kept across restarts.
- The inspector, Appearance and layout, Graphs panel and Media Studio tabs were toggle buttons that screen readers did not announce as tabs. They are now tab lists with labelled panels and arrow-key movement.
- `flx remove`, `flx rm` and `flx clear` deleted downloaded files. They now keep them unless `--delete-files` is given, and the API's default is to keep files too.
- A damaged `state.json` was overwritten, losing the queue. Writes are now atomic, the last good copy is kept as `state.json.bak`, and an unreadable file is set aside as `state.json.corrupt-<time>`.
- Right after startup the API answered before saved history had loaded, so existing transfers briefly looked missing.
- aria2 kept running after the engine was killed, and read personal `aria2.conf` and `.curlrc` files.
- Downloaded files had no macOS quarantine attribute.
- Archives were unpacked automatically, including links that pointed outside the download folder. Extraction is now opt-in and refuses archives with links. File routes no longer follow links out of the folder.
- "Route through Tor" resolved names outside Tor, and torrents could be marked as Tor-routed although peer traffic was not. Tor now uses `socks5h`, and torrents refuse Tor with a clear message.
- `flx torrent` sent the wrong field and always failed.
- Rejected links (for example a torrent with Tor on) returned a server error instead of a clear message.
- Vulnerable dependency versions (`npm audit` is clean for the engine and the interface).
- Any program or account on the machine could control the engine, and clients trusted whatever answered on port 3001. Every request now needs a token, clients verify the engine before sending it, and the extension pairs with a code.
- Site passwords were passed to yt-dlp on the command line.
- Stopping the engine could hang while a refused WebSocket connection stayed open.
- The queue re-rendered every row on every progress message and drew every row. Rows are now memoized, long queues render only the visible window, and progress messages are merged per frame ([`PERFORMANCE_REPORT.md`](PERFORMANCE_REPORT.md)).
- One in-flight request disabled every row's actions, and a hung engine kept them disabled. Pending state is per transfer, and requests time out.
- Clicking outside New download, Engine settings or Torrent limits closed them and lost the input. Only read-only dialogs close that way now, and links waiting for review are never dropped silently.
- A search or filter removed hidden transfers from the selection for good.
- The two "Download again" actions behaved differently. Both now add a new record.
- The inspector jumped to another transfer when the one it showed finished.
- Some text was below 4.5:1 contrast, and form field borders were below 3:1.
- The queue had no grid semantics, every row added tab stops, closing the inspector lost the row, and completions and failures were never announced.

Sources: [`audit/ENGINE_AUDIT.md`](audit/ENGINE_AUDIT.md), [`audit/FRONTEND_AUDIT.md`](audit/FRONTEND_AUDIT.md), [`audit/FEATURE_INVENTORY.md`](audit/FEATURE_INVENTORY.md) and [`SECURITY_REVIEW.md`](SECURITY_REVIEW.md).
