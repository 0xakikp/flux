# Project status

**2026-12-24 · branch `feat/kelex-next` · version 3.0.0 (development, unreleased)**

`main` is at `359679e` (KELEX 2.3.5). Everything below is on `feat/kelex-next` and waits for the owner's review. Nothing has been merged, tagged or released.

## Where things stand

| Area | State |
|---|---|
| Brand (FLUX) | Done: name, mark, icons, themes, About, docs. Existing KELEX installs, folders, variables and the CLI name keep working |
| Security | Done for the high-risk findings: loopback boundary, token auth, engine proof, extension pairing, file confinement, durable state. Tools stop with the engine even when it is killed (macOS). Content Security Policy and minimal window permissions. Development runs cannot reach real FLUX data (`FLUX_ISOLATED=1`, a guard in every test file; [`INCIDENT_2026-12-24.md`](INCIDENT_2026-12-24.md)). Keychain passwords built behind `--features keychain` and tested with stand-ins only. Open: extension ID, tool groups on Windows ([`SECURITY_REVIEW.md`](SECURITY_REVIEW.md)) |
| Downloads workspace | Current design unchanged: one top bar, one toolbar, the queue, a bottom inspector, a status bar. Four alternative directions run in review builds only, waiting for the owner's choice: A Refined Precision, B Adaptive Workspace, C FLUX Flow, and D Adaptive Flow, which combines them with Flow and Table presentations of one state and its own Settings, dialogs and Media Studio ([`design/DIRECTION_D.md`](design/DIRECTION_D.md); local board `design/review/kelex-next/d/index.html`) |
| Media Studio | Current design unchanged. Direction D (review builds only) lays the same state out as an editor: timeline with waveform, filmstrip and trim handles, crop box, presets, export summary and an export queue with Stop. The engine gained waveforms, thumbnail widths, more metadata and a Stop that really stops FFmpeg |
| Network recovery | Done: after their retries, transfers wait for a lost network (up to 30 minutes by default) and continue from their partial file through their own route, checked on the bytes in tests and in packaged D review builds. Resume at launch is a setting, off by default. A proxy or Tor route is kept through retries, a web link that turns into a torrent, and media streams FFmpeg fetches ([`design/NETWORK_RECOVERY.md`](design/NETWORK_RECOVERY.md)) |
| Performance | Queue windowing, memoized rows, batched updates; engine lists without speed histories and progress saved every 15 s. Measured in [`PERFORMANCE_REPORT.md`](PERFORMANCE_REPORT.md) |
| Interface correctness | Audit bugs 1, 2, 4–7 and 9–17 fixed; 3 and 8 open |
| Accessibility | Contrast, minimum text size, queue grid semantics, one tab stop, focus return, announcements and real tabs done. A VoiceOver pass is open (it needs the owner: it takes over speech and the keyboard) |
| Programme features | FLUX Command (⌘K), the Settings workspace (⌘,) and drops on the window (FLUX Capture) done. An optional total download limit for web downloads (off by default; torrents not yet held to a share). Pulse and Flow exist only in the review directions (A–D); deeper Lens not started. 325 capabilities audited: 148 verified, 29 implemented but not verified, 70 partial, 66 missing, 12 deferred ([`FEATURE_MATRIX.md`](FEATURE_MATRIX.md)) |
| Desktop integration | macOS menu bar and Open built. A scratch build verified 24 of 44 native checks: menus, window controls, minimise, engine crash, sleep, relaunch ([`verification/NATIVE_DESKTOP.md`](verification/NATIVE_DESKTOP.md)); two Direction D review builds then recovered from a network outage with a byte-identical file. Drag and drop, pickers, playback and Open need a person at the window. Debug builds run on a development profile of their own. Notifications, tray and associations not started |
| Browser extension | FLUX Capture redesigned in Direction D's language for everyone (dark and light, lifecycle groups, diagnoses, a live rate line) and checked in a scratch Chrome against a scratch engine: 49 of 50 checks, 1 partial (Chrome's cookie-permission dialog). Not implemented: interception beyond link clicks ([`verification/EXTENSION.md`](verification/EXTENSION.md)) |
| Rebrand | Verified end to end ([`verification/REBRAND.md`](verification/REBRAND.md)). Gaps: the bundle name "FLUX Desktop" in the app menu and Dock, unused DMG and installer art, no tray |
| Platforms | macOS Apple silicon only. Windows and Linux never built |

## Verification

185 automated tests pass in a scratch home (`npm test`), plus 15 in the desktop shell with and without `--features keychain` ([`TEST_REPORT.md`](TEST_REPORT.md)). FLUX Capture was checked in a scratch Chrome profile. The design directions were captured against a scratch engine (Direction D: 68 captures, 19 recordings with the other designs, and two packaged review builds).

## Decisions waiting for the owner

1. Choose a design direction (or parts of several) on the local board `design/review/kelex-next/d/index.html` (D beside the current design and A–C; also in the review ZIP); nothing is consolidated until then.
2. Review `feat/kelex-next` and decide when to merge it into `main`.
3. Upload `brand/export/social-preview.png` as the repository's social preview (a GitHub setting, not done automatically).
4. Developer ID signing and notarization need a paid Apple account.
5. Whether to rename the local checkout folder. It changes the unpacked extension's ID, so a paired browser would need to pair again.
6. Site passwords in the Keychain: built behind `--features keychain`; migrating reads and writes the login keychain, so try it on a separate macOS account first ([`design/CREDENTIAL_STORE.md`](design/CREDENTIAL_STORE.md)).
7. A fixed extension ID (`key` in the manifest) is permanent once browsers have paired with it; decide store distribution first ([`design/EXTENSION_IDENTITY.md`](design/EXTENSION_IDENTITY.md)).
8. The app menu, Dock and Cmd-Tab show "FLUX Desktop" (the bundle name); renaming the bundle is a naming decision ([`verification/REBRAND.md`](verification/REBRAND.md)).
9. `npm run tauri dev` now always runs on a development profile (`desktop/.dev-profile`, port 3311) and refuses your real queue; use the installed app for your own downloads, or ask for an explicit opt-in.
10. A web link that serves a torrent: with a proxy or Tor, FLUX now saves the `.torrent` file instead of starting BitTorrent around the route; without a route it still starts the torrent. Say if a link without a route should also only save it.
11. Defaults for recovery: resume at launch is a setting, off by default (transfers come back paused), and transfers wait up to 30 minutes for a lost network (Settings › Transfers). Say if either default should change.
12. Whether RSS feed checks and the public torrent search should go through Tor when Tor is the default for new downloads. Today they connect directly ([`KNOWN_ISSUES.md`](KNOWN_ISSUES.md)).

## Commits on this branch since `main`

See `git log main..feat/kelex-next`. The recent ones:

| Commit | Change |
|---|---|
| `c61ad04` | D's Media Studio keeps what Export makes beside the Export button |
| `b12297e` | Merge: Direction D's Settings and dialogs (section navigation, search, named variables; New download in three stages; Remove, Torrent limits, Layout, About) |
| `b372349` | A routed transfer's skipped yt-dlp update points at Settings › Check for updates |
| `cb99993` | Merge: Direction D's Media Studio as an editor, and its engine support (waveform, frame widths, metadata, a Cancel that stops FFmpeg) |
| `d87e941` | Merge: FLUX Capture redesigned, dark and light |
| `c44c7e4` | Fixes from the review of Direction D (Flow after a switch, waiting rows, sidebar pin, column drag) |
| `a1d9a12` | Every media stream keeps its proxy or Tor route (FFmpeg-fetched HLS went direct) |
| `b3919d4` | Merge: network recovery, resume at launch and the torrent route rule (state version 5) |
| `e091ef8` | Merge: native desktop verification of a scratch build; debug builds on a development profile; FLUX Command's list in WebKit; dialog focus |
| `7c34c22` | Merge: the total limit's review findings closed (one request per connection, ftp redirects, torrents saved not followed, proxy requests, SOCKS lengths, handshake limit) |
| `98e3788` | Fixes from an independent review of the directions: Pulse history and offline state, Retry only where possible, keyboard reach in C |
| `5f74570` | A full disk or read-only folder is explained instead of showing curl's write error |
| `dda2be4` | Docked panels stay clear of the list in narrow windows and in C; the Pulse fill fades |
| `4f7fbd7` | Feature audit: every requested capability checked against the code |
| `9322454` | Merge: FLUX Capture verified in a scratch Chrome; multi-link selections, colours and the cookie permission fixed |
| `b816faf` | Merge: optional total download limit shared by web downloads (`totalLimit`, off by default; state version 4) |
| `bbaae05` | Design directions A, B and C for review, behind a review-only switch; the current design is unchanged |
| `741312f` | A refused connection is explained instead of showing curl's message |
| `6f793c9` | Merge: credential store with a tested Keychain migration path; extension identity review; rebrand verification |
| `891c53f` | Development runs can no longer reach real FLUX data (isolation incident) |
| `a914c96` | `flx limit` and the engine describe the download limit as per transfer |
| `746f605` | Hidden Media Studio re-renders measured; no change kept |
| `c934cef` | Tests leave no scratch folders behind |
| `0da9a8e` | The engine exits when the desktop app is killed with log lines pending; the lifecycle test runs against a scratch build |
| `f11c7d2` | Media Studio without boxes around its regions |
| `c1c7db7` | Content Security Policy and only the window permissions used (F-11) |
| `03c23a1` | Drop links or a `.torrent` file on Downloads to open New download filled in |
| `8cf01a5` | Queue order kept across restarts; seeding torrents free their slot; dead torrents stop after 10 minutes |
| `6297395` | Lighter engine traffic: lists without speed histories; progress saved every 15 s |
| `8bdbe69` | Tools stop with a cancelled transfer and with a killed engine (process groups and a watchdog) |
| `f478aea` | Settings workspace; transfers at once, retries and the Tor default become saved settings (state version 2) |
| `43f0fb5` | Real tabs: inspector, Appearance and layout, Graphs, Media Studio |
| `4f34d01` | macOS menu bar, Shift+arrow ranges, ⌘O and Open that never runs programs |
| `e337f8e` | Accessible queue grid, one tab stop, focus return, announcements |
| `d10a561` | FLUX Command palette and shortcuts |
| `8707f6c` | Dialogs keep input, selections survive filters, one "Download again", contrast |
| `ed3726b` | Queue performance |
| `68354ce` | Token authentication, engine proof, extension pairing |
| `362b9f4` | Local-only boundary, safe file routes, durable state, files kept on remove |
| `3b23442`, `9fe5310`, `b3883cd`, `9b5ac67` | FLUX brand and compatibility |
| `7e922ae`, `95f0c47`, `0ace317`, `90ce289` | Themes, demo mode, layout migration, lighter Downloads workspace |
