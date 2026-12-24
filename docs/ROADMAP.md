# Roadmap

Ordered by what most improves FLUX for the person using it, then by risk. Status as of 2026-12-24. Nothing here is promised for a date.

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
- Three design directions (A, B, C) on the real components, in review builds only, with an offline comparison board. Waiting for the owner's choice.
- Native check of a scratch build: 24 of 44 checks verified ([`verification/NATIVE_DESKTOP.md`](verification/NATIVE_DESKTOP.md)). Debug builds run on a development profile of their own.
- Resilient transfers: after their retries, transfers wait for a lost network (up to 30 minutes by default) and continue from their partial file through their own route, checked on the bytes; resume at launch is a setting, off by default. A web link that turns into a torrent is saved, not started, when the transfer has a proxy or Tor, and every media stream keeps its route ([`design/NETWORK_RECOVERY.md`](design/NETWORK_RECOVERY.md)).
- Direction D (Adaptive Flow), in review builds only: B's sidebar, C's Pulse and Flow, A's table, with its own Media Studio editor, Settings and dialogs, and a redesigned FLUX Capture in dark and light ([`design/DIRECTION_D.md`](design/DIRECTION_D.md)). Waiting for the owner's choice with A, B and C.

## Next

1. **The owner chooses a design direction** (or parts of several). Then consolidate it into the production design with a migration that keeps every stored preference, and retire the other directions and the review switch. FLUX Capture already has D's redesign with dark and light themes; restyle it again only if another direction is chosen.
2. **Engine control through aria2 RPC, for torrents.** A total limit for web downloads (aria2, curl, yt-dlp) is done behind a setting ([`design/GLOBAL_BANDWIDTH.md`](design/GLOBAL_BANDWIDTH.md)); torrents count toward it but are not yet held to a share. The design for that is in the same document: each torrent's aria2 with `--enable-rpc` on a random loopback port and secret, and the engine setting each one's limit live with `aria2.changeOption`. Caveats measured on 2026-12-24: aria2's BitTorrent limiter overshoots for about 2 s after a change (1.65, 4.93 and 9.57 MiB/s in the first 2 s at 1, 2 and 4 MiB/s), and with RPC aria2 keeps running after its download finishes, so the engine has to watch it over RPC and stop it itself.
3. **Site passwords in the Keychain.** Implemented behind `--features keychain` ([`design/CREDENTIAL_STORE.md`](design/CREDENTIAL_STORE.md)). Remaining: the owner's trial on a separate macOS account, `downloadManager.ready` waiting for the credential store, a site-logins interface, and Windows and Linux stores.

## Later

- **Resilient transfers:** pause the queue below a free-space floor; route RSS checks and the torrent search through Tor when it is the default (an owner decision); have a yt-dlp stream that drops part-way wait for the network instead of failing.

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
