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

## Next

1. **Native menus and the rest of the keyboard.** A macOS menu bar that lists every shortcut, Shift+arrows to extend a selection, and Enter or ⌘O to open a finished file.
2. **Accessibility follow-up.** Real tabs for the inspector, layout and chart switches (audit A5), and a pass with VoiceOver.
3. **Settings workspace.** Replace the Engine settings dialog with a full page: transfers, bandwidth, Tor and proxy, browser extension, appearance, advanced (concurrency, retries and the download folder, which are environment-only today).
4. **Engine control through aria2 RPC.** A real global speed limit that applies to running transfers, ordered restart, and seeding or dead magnets that no longer hold queue slots.
5. **Process groups** so yt-dlp, curl and FFmpeg stop with the engine.
6. **Site passwords in the Keychain** (with migration from the current owner-only file).
7. **Lighter engine traffic.** Leave the speed history out of list responses and socket messages (56 % of the bytes at 10,000 records) and send it only for the inspected transfer; save only changed records instead of the whole state file each second ([`PERFORMANCE_REPORT.md`](PERFORMANCE_REPORT.md)).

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
