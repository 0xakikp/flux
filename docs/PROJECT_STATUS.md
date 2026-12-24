# Project status

**2026-12-24 · branch `feat/kelex-next` · version 3.0.0 (development, unreleased)**

`main` is at `359679e` (KELEX 2.3.5). Everything below is on `feat/kelex-next` and waits for the owner's review. Nothing has been merged, tagged or released.

## Where things stand

| Area | State |
|---|---|
| Brand (FLUX) | Done: name, mark, icons, themes, About, docs. Existing KELEX installs, folders, variables and the CLI name keep working |
| Security | Done for the high-risk findings: loopback boundary, token auth, engine proof, extension pairing, file confinement, durable state. Tools stop with the engine even when it is killed (macOS). Content Security Policy and minimal window permissions (the packaged app loads and reaches its engine; media and the title bar not yet tried in it). Open: Keychain passwords, extension ID, tool groups on Windows ([`SECURITY_REVIEW.md`](SECURITY_REVIEW.md)) |
| Downloads workspace | Redesigned: one top bar, one toolbar, the queue, a bottom inspector, a status bar. No sidebar |
| Performance | Queue windowing, memoized rows, batched updates; engine lists without speed histories and progress saved every 15 s. Measured in [`PERFORMANCE_REPORT.md`](PERFORMANCE_REPORT.md) |
| Interface correctness | Audit bugs 1, 2, 4–7 and 9–17 fixed; 3 and 8 open |
| Accessibility | Contrast, minimum text size, queue grid semantics, one tab stop, focus return, announcements and real tabs done. A VoiceOver pass is open (it needs the owner: it takes over speech and the keyboard) |
| Programme features | FLUX Command (⌘K), the Settings workspace (⌘,) and drops on the window (FLUX Capture) done. Flow, deeper Lens and Pulse not started ([`FEATURE_MATRIX.md`](FEATURE_MATRIX.md)) |
| Desktop integration | macOS menu bar and Open built, not yet used in the running app (a scratch build is ready for that). Notifications, tray and associations not started |
| Platforms | macOS Apple silicon only. Windows and Linux never built |

## Verification

83 automated tests pass, plus 2 in the desktop shell, and the desktop lifecycle test passes against a scratch build of the app ([`TEST_REPORT.md`](TEST_REPORT.md)). The extension popup has not been tried in a real browser.

## Decisions waiting for the owner

1. Review `feat/kelex-next` and decide when to merge it into `main`.
2. Upload `brand/export/social-preview.png` as the repository's social preview (a GitHub setting, not done automatically).
3. Developer ID signing and notarization need a paid Apple account.
4. Whether to rename the local checkout folder. It changes the unpacked extension's ID, so a paired browser would need to pair again.
5. Site passwords in the Keychain: migrating them reads and writes the login keychain, so it should be tried on a test account first.
6. A fixed extension ID (`key` in the manifest) is permanent once browsers have paired with it.

## Commits on this branch since `main`

See `git log main..feat/kelex-next`. The recent ones:

| Commit | Change |
|---|---|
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
