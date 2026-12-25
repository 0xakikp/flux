# Roadmap

Ordered by what most improves FLUX for the person using it, then by risk. Status as of 2026-12-25. Feature work has stopped for the independent audit of the release candidate. Nothing here is promised for a date.

## Done on `feat/kelex-next`

- FLUX brand, four themes, density presets, About dialog, one version (3.0.0).
- KELEX → FLUX compatibility: variables, folders, preferences, CLI names, extension handshake.
- Local-only engine, token authentication, engine proof, extension pairing, safe file routes, durable state.
- Queue performance: memoized rows, windowing, batched updates, request deadlines.
- Interface fixes from the audit: dialogs, selection, "Download again", inspector, limits, contrast.
- FLUX Command (⌘K palette) and the missing shortcuts: ⌘F, ⌘,, ⌘1/⌘2, Space, ⌘⌫.
- Accessible queue: grid semantics, one tab stop, focus return, announcements.
- macOS menu bar, Shift+arrow ranges, and ⌘O / Open for finished files (never programs). The menu bar and window controls were checked in a scratch build; Open still waits for a person at the window.
- Real tabs (audit A5). A VoiceOver pass is left for the owner, since it takes over the machine's speech and keyboard.
- Settings workspace (⌘,): Transfers, Speed, Privacy, Browser, Appearance. Transfers at once, retries and the Tor default are now saved settings that apply at once; environment variables still fix them. The download folder stays a startup choice.
- Tools stop with a cancelled transfer and with the engine, even when it is killed: process groups and a watchdog (tested on macOS; Linux runs the same code, untested; Windows not yet).
- Lighter engine traffic: lists without speed histories, progress saved every 15 s instead of every second (measured in [`PERFORMANCE_REPORT.md`](PERFORMANCE_REPORT.md)).
- Queue order kept across restarts; seeding torrents free their slot; torrents that receive nothing for 10 minutes stop.
- FLUX Capture on the window: drop links or a `.torrent` file on Downloads to open New download filled in.
- Development runs cannot reach real FLUX data: services start only from the engine's `start()`, `FLUX_ISOLATED=1`, and a guard in every test file.
- Credential store with file, Keychain (through the app, behind `--features keychain`) and test backends, and a journalled, verified migration tested with stand-ins.
- An optional total download limit shared by all web downloads (`totalLimit`, off by default), measured in [`PERFORMANCE_REPORT.md`](PERFORMANCE_REPORT.md).
- FLUX Capture verified in a scratch Chrome; three fixes (multi-link selections, colours, cookie permission).
- Native check of a scratch build: 24 of 44 checks verified ([`verification/NATIVE_DESKTOP.md`](verification/NATIVE_DESKTOP.md)). Debug builds run on a development profile of their own.
- Resilient transfers: after their retries, transfers wait for a lost network (up to 30 minutes by default) and continue from their partial file through their own route, checked on the bytes; resume at launch is a setting, off by default. A web link that turns into a torrent is saved, not started, when the transfer has a proxy or Tor, and every media stream keeps its route ([`design/NETWORK_RECOVERY.md`](design/NETWORK_RECOVERY.md)).
- Direction D · Adaptive Flow is the production interface (D-24): Flow and Table of one state, D's sidebar, Pulse, the adaptive inspector, and D's Settings, dialogs and Media Studio. Layout version 3 with a migration that keeps stored preferences; A, B and C archived outside the app ([`design/DIRECTION_D.md`](design/DIRECTION_D.md)).
- One transfer action registry for rows, the inspector, menus, the macOS menu and FLUX Command (D-26); FLUX Command rebuilt as a keyboard-first, contextual field.
- Network privacy: routes are enforced and never bypassed; feed checks, the torrent search, source lookups and extractor updates follow the Tor default; logins reach tools on standard input; state version 6 keeps proxy logins in the credential store ([`NETWORK_PRIVACY.md`](NETWORK_PRIVACY.md)). A direct connection for a torrent is chosen and confirmed per transfer in FLUX.
- Media Studio as an editor: waveform timeline, frame-accurate trim, crop, 11 presets checked with ffprobe, export Stop and Retry; checked in the packaged macOS app.
- FLUX Capture in D's language, dark and light, with a pairing stepper; 54 of 55 checks in a scratch Chrome.
- Release candidate verified on 2026-12-25: 253 of 253 tests, two packaged scratch builds (Studio, 21 security checks, crash restart, quit), final captures and recordings, and a manual checklist for what needs a person ([`TEST_REPORT.md`](TEST_REPORT.md)).

## Next

1. **The independent audit and the owner's decisions** ([`audit/INDEPENDENT_AUDIT_HANDOFF.md`](audit/INDEPENDENT_AUDIT_HANDOFF.md), [`PROJECT_STATUS.md`](PROJECT_STATUS.md#decisions-waiting-for-the-owner)). Fix what the audit confirms before anything new.
2. **Engine control through aria2 RPC, for torrents.** A total limit for web downloads (aria2, curl, yt-dlp) is done behind a setting ([`design/GLOBAL_BANDWIDTH.md`](design/GLOBAL_BANDWIDTH.md)); torrents count toward it but are not yet held to a share. The design for that is in the same document: each torrent's aria2 with `--enable-rpc` on a random loopback port and secret, and the engine setting each one's limit live with `aria2.changeOption`. Caveats measured on 2026-12-24: aria2's BitTorrent limiter overshoots for about 2 s after a change (1.65, 4.93 and 9.57 MiB/s in the first 2 s at 1, 2 and 4 MiB/s), and with RPC aria2 keeps running after its download finishes, so the engine has to watch it over RPC and stop it itself.
3. **Site passwords in the Keychain.** Implemented behind `--features keychain` ([`design/CREDENTIAL_STORE.md`](design/CREDENTIAL_STORE.md)). Remaining: the owner's trial on a separate macOS account, a site-logins interface, and Windows and Linux stores. (The queue already loads after the credential store.)

## Later

- **Resilient transfers:** pause the queue below a free-space floor; have a yt-dlp stream that drops part-way wait for the network instead of failing.

- **FLUX Capture:** opt-in clipboard detection; the extension's transfer list gains open and reveal.
- **FLUX Pulse:** per-transfer connections and peers from aria2; disk write rate; a quieter Graphs panel.
- **FLUX Flow:** RSS feeds and rules in the desktop app; schedules and quiet hours. Rules never run downloaded files.
- **FLUX Lens:** deeper source inspection (redirect chain, server, content type, signed-URL expiry) before a download starts.
- **Desktop integration:** completion notifications, a menu-bar item, `magnet:` and `.torrent` handling, launch at login. Each is opt-in.
- **A fixed extension ID** once distribution is decided ([`design/EXTENSION_IDENTITY.md`](design/EXTENSION_IDENTITY.md)), then pinned IDs in the engine and possibly Native Messaging; narrower extension permissions.
- **FLUX Capture:** optional `chrome.downloads` hand-off for downloads not started by a link click; the failure reasons the app now gives.
- **Brand leftovers:** use the existing DMG and NSIS art; a menu-bar (tray) item.
- **Windows and Linux builds**, tested on those systems before any claim of support.
- **Release engineering:** Developer ID signing and notarization (needs the owner's paid Apple account), update channel.

## Not planned

- Telemetry or analytics of any kind without a separate opt-in design.
- Remote access to the engine by default.
- Bypassing DRM, paywalls or site sign-ins.
