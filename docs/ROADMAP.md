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
- macOS menu bar, Shift+arrow ranges, and ⌘O / Open for finished files (never programs). Still to do: use them in a running scratch build.
- Real tabs (audit A5). A VoiceOver pass is left for the owner, since it takes over the machine's speech and keyboard.
- Settings workspace (⌘,): Transfers, Speed, Privacy, Browser, Appearance. Transfers at once, retries and the Tor default are now saved settings that apply at once; environment variables still fix them. The download folder stays a startup choice.
- Tools stop with a cancelled transfer and with the engine, even when it is killed: process groups and a watchdog (tested on macOS; Linux runs the same code, untested; Windows not yet).

## Next

1. **Engine control through aria2 RPC.** A real global speed limit that applies to running transfers, ordered restart, and seeding or dead magnets that no longer hold queue slots.
2. **Site passwords in the Keychain** (with migration from the current owner-only file).
3. **Lighter engine traffic.** Leave the speed history out of list responses and socket messages (56 % of the bytes at 10,000 records) and send it only for the inspected transfer; save only changed records instead of the whole state file each second ([`PERFORMANCE_REPORT.md`](PERFORMANCE_REPORT.md)).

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
