# Roadmap

Ordered by what most improves FLUX for the person using it, then by risk. Status as of 2026-12-24. Nothing here is promised for a date.

## Done on `feat/kelex-next`

- FLUX brand, four themes, density presets, About dialog, one version (3.0.0).
- KELEX → FLUX compatibility: variables, folders, preferences, CLI names, extension handshake.
- Local-only engine, token authentication, engine proof, extension pairing, safe file routes, durable state.
- Queue performance: memoized rows, windowing, batched updates, request deadlines.
- Interface fixes from the audit: dialogs, selection, "Download again", inspector, limits, contrast.

## Next

1. **FLUX Command (⌘K palette).** One searchable list of actions and transfers: add, pause, resume, open, reveal, switch workspace, change theme, open settings. Replaces the search-focus shortcut; search stays one keystroke away.
2. **Keyboard and native menus.** ⌘, settings, ⌘1/⌘2 workspaces, Space to pause or resume, Enter to open, ⌘⌫ to remove, Shift+arrows to extend a selection, and a macOS menu bar that lists them.
3. **Accessible queue.** Grid roles, roving focus (one tab stop for the list), live announcements for completions and failures, focus returned to the row after the inspector closes.
4. **Settings workspace.** Replace the Engine settings dialog with a full page: transfers, bandwidth, Tor and proxy, browser extension, appearance, advanced (concurrency, retries and the download folder, which are environment-only today).
5. **Engine control through aria2 RPC.** A real global speed limit that applies to running transfers, ordered restart, and seeding or dead magnets that no longer hold queue slots.
6. **Process groups** so yt-dlp, curl and FFmpeg stop with the engine.
7. **Site passwords in the Keychain** (with migration from the current owner-only file).
8. **Lighter engine traffic.** Leave the speed history out of list responses and socket messages (56 % of the bytes at 10,000 records) and send it only for the inspected transfer; save only changed records instead of the whole state file each second ([`PERFORMANCE_REPORT.md`](PERFORMANCE_REPORT.md)).

## Later

- **FLUX Capture:** drop links and `.torrent` files on the window; opt-in clipboard detection; the extension's transfer list gains open and reveal.
- **FLUX Pulse:** per-transfer connections and peers from aria2; disk write rate; a quieter Graphs panel.
- **FLUX Flow:** RSS feeds and rules in the desktop app; schedules and quiet hours. Rules never run downloaded files.
- **FLUX Lens:** deeper source inspection (redirect chain, server, content type, signed-URL expiry) before a download starts.
- **Desktop integration:** completion notifications, a menu-bar item, `magnet:` and `.torrent` handling, launch at login. Each is opt-in.
- **Content Security Policy** for the webview, and a fixed extension ID.
- **Windows and Linux builds**, tested on those systems before any claim of support.
- **Release engineering:** Developer ID signing and notarization (needs the owner's paid Apple account), update channel.

## Not planned

- Telemetry or analytics of any kind without a separate opt-in design.
- Remote access to the engine by default.
- Bypassing DRM, paywalls or site sign-ins.
