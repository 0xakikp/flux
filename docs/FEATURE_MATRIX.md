# Feature matrix

What FLUX does today, on which surface, and how it is verified. Updated 2026-12-24 on `feat/kelex-next`. The detailed baseline (with code references) is [`audit/FEATURE_INVENTORY.md`](audit/FEATURE_INVENTORY.md).

**Legend:** ✅ works and is covered by an automated test or a recorded manual check · ◐ partial (the note says what is missing) · — not on this surface · ○ planned, not started.

## Transfers

| Capability | Desktop | CLI `flx` | Extension | Verified by |
|---|---|---|---|---|
| Add HTTP(S) file links, several at once | ✅ | ✅ | ✅ | `transfers.test.mjs` |
| Add video pages (yt-dlp) | ✅ | ✅ | ✅ | `transfers.test.mjs` with local HLS and DASH fixtures; real sites not tested |
| Add magnet links | ✅ | ✅ | ✅ | `torrents.test.mjs` (local tracker and seed) |
| Import a `.torrent` file | ✅ | — | — | `torrents.test.mjs` |
| Preview a source before adding (name, size, qualities) | ✅ | ◐ `info` | ✅ | `transfers.test.mjs` (inspect) |
| Choose quality, audio only, container | ✅ | ✅ `youtube download -q -f` | ◐ quality and MP3 | `cli-qualities.test.mjs`; desktop manual |
| Review pasted links one by one | ✅ | — | — | Manual (2026-12-24) |
| Pause, resume, retry | ✅ | ✅ | ✅ (paired) | `transfers.test.mjs` |
| Pause all, resume all | ✅ | — | — | Manual |
| Bulk actions on a selection | ✅ | — | — | Manual (2026-12-24) |
| Download next (move to front) | ✅ | — | — | Manual |
| Download again (adds a new record) | ✅ | — | — | Manual |
| Remove, keeping files (default everywhere) | ✅ | ✅ | — | `security.test.mjs` |
| Remove and delete files | ✅ opt-in | ✅ `--delete-files` | — | `security.test.mjs` |
| Per-torrent download and upload limits | ✅ | — | — | `torrents.test.mjs` |
| Global speed and upload limit, bandwidth mode | ✅ | ◐ speed only | — | `rate.test.*`, `torrents.test.mjs` |
| Tor routing (`socks5h`; refused for torrents) | ✅ | ✅ | — | `security.test.mjs` (torrent refusal); the `socks5h` default is not covered by a test |
| Tor for new downloads by default (an explicit choice wins; torrents never take it) | ✅ | ✅ (engine default) | ✅ (engine default) | `settings.test.mjs` at the engine; New download checked in the browser |
| Transfers at once and automatic retries, changed while running | ✅ | — | — | `settings.test.mjs` (a raised limit starts a queued transfer at once) |
| Engine log per transfer | ✅ | ✅ | — | Manual |
| Recover after a restart (active transfers come back paused) | ✅ | ✅ | — | `torrents.test.mjs` restarts the engine and checks a paused torrent and its limits survive; recovery of transfers that were active at a crash is not covered by a test |

## Engine and safety

| Capability | Status | Verified by |
|---|---|---|
| Loopback only; Host and Origin checks | ✅ | `security.test.mjs` |
| Token on every request; engine proves itself before clients send it | ✅ | `security.test.mjs`, `extension-handoff.test.mjs`, Rust unit test |
| Extension pairing with a code; disconnect browsers | ✅ | `extension-handoff.test.mjs`; UI checked manually |
| File routes confined to the download folder (links included) | ✅ | `security.test.mjs` |
| Durable, owner-only state with a backup copy | ✅ | `security.test.mjs` |
| Queue order kept across restarts; seeding torrents free their slot; torrents that receive nothing stop after 10 minutes | ✅ | `queue.test.mjs` (synthetic version 2 and 3 state files, a trackerless torrent, a trackerless magnet) |
| Light on large queues: lists without speed histories; progress saved every 15 s, other changes within a second | ✅ | `state.test.mjs`, `transfers.test.mjs`; measured in [`PERFORMANCE_REPORT.md`](PERFORMANCE_REPORT.md) |
| Settings saved in the engine state (version 2); version 1 files upgrade in place; an environment variable fixes a setting | ✅ | `settings.test.mjs` (synthetic version 1 fixture, restart, 409 for fixed settings) |
| macOS quarantine attribute on downloaded files | ◐ | Code only (`utils/quarantine.ts`); not covered by a test |
| Existing KELEX folders, variables and preferences keep working | ✅ | `brand-migration.test.mjs`, `layout-model.test.ts` |
| Tools stop with a cancelled transfer and with the engine, even when it is killed | ✅ macOS; Linux runs the same code, untested; ◐ Windows (aria2 only) | `processes.test.mjs` (SIGKILL with aria2c, curl and yt-dlp running), `security.test.mjs` (aria2) |
| Desktop window: Content Security Policy; only the Tauri APIs the window uses | ◐ the packaged app loads and reaches its engine; media and title bar tried only in Chrome | Production build checked in Chrome with the same policy (no violations; injected script and styles blocked); scratch app build's engine log; `cargo build` checks the permission names |
| Site passwords in the macOS Keychain | ○ (owner-only file today) | |

## Interface

| Capability | Status | Notes |
|---|---|---|
| Themes: System, Obsidian, Graphite, Light | ✅ | |
| Density presets with custom row height and list font | ✅ | `layout-model.test.ts` |
| Resizable, reorderable, hideable columns | ✅ | |
| Large queues (windowing, memoized rows, batched updates) | ✅ | [`PERFORMANCE_REPORT.md`](PERFORMANCE_REPORT.md) |
| Inspector: activity graph, details, log | ✅ | |
| Graphs panel | ✅ | Off by default |
| Media Studio: convert, cut audio, reframe video | ✅ | `media-studio.test.mjs` |
| Keyboard: ⌘K palette, ⌘N, ⌘F search, ⌘, settings, ⌘1/⌘2, arrows, Space pause/resume, ⌘⌫ remove, ⌘A, Esc | ✅ | Checked in the browser, 2026-12-24 |
| Keyboard: Shift+arrows extend a selection, ⌘O opens a finished file | ✅ | Shift+arrows checked in the browser and `rangeSelection.test.ts`; ⌘O is desktop-only, see below |
| Screen reader grid semantics, one tab stop, announcements | ✅ | Checked in the DOM (roles, indexes, tab stops, live region), `announce.test.ts`; not yet tried with VoiceOver |
| Real tabs with arrow keys (inspector, Appearance and layout, Graphs, Media Studio) | ✅ | Checked in the browser, `tabs.test.ts`; not yet tried with VoiceOver |
| Settings workspace: Transfers, Speed, Privacy, Browser, Appearance; each section in FLUX Command | ✅ | Checked in the browser against the engine and in demo, 2026-12-24; read-only rows for fixed settings; older engines fall back to the speed-limit route |

## Programme features

Names from [`BRAND_IDENTITY.md`](BRAND_IDENTITY.md). Each is listed only for what exists.

| Feature | Meaning | Status |
|---|---|---|
| FLUX Engine | The local engine | ✅ |
| FLUX Capture | Browser extension and every other intake | ◐ extension, paste, `.torrent` import and dropping links or a `.torrent` file on Downloads work (`capture.test.ts`; checked in the browser); opt-in clipboard detection is not built |
| FLUX Pulse | Live transfer readings | ◐ status bar readings, inspector graph and Graphs panel; no connections or disk-throughput readings yet |
| FLUX Command | ⌘K command palette | ✅ actions, workspaces, views, themes, densities and transfers by name (`match.test.ts`; checked in the browser) |
| FLUX Flow | Local rules and automation | ◐ RSS feeds and rules in the CLI only; no desktop UI |
| FLUX Lens | Source inspection before download | ◐ the New download preview (name, size, qualities); nothing deeper yet |
| Media Studio | Local media tools | ✅ |

## Native desktop

| Capability | Status |
|---|---|
| Sidecar engine with proof check and reuse; the engine stops when the app is killed | ✅ (`engine-lifecycle.test.mjs`, run against a scratch build: 3 of 3; `processes.test.mjs` for the broken-pipe exit) |
| Reveal in Finder | ✅ |
| Open a finished file; programs, scripts and installers refused | ◐ built, the refusal unit-tested in Rust and TypeScript; not yet used in the running app |
| macOS menu bar with every action, enabled only when it applies | ◐ built, its ids and rules unit-tested; not yet clicked through in the running app |
| Tray icon, completion notifications | ○ |
| `magnet:` and `.torrent` associations | ○ (must not be registered during development testing) |
| Launch at login, auto-update | ○ |

## Platforms

| Platform | Status |
|---|---|
| macOS, Apple silicon | Built and run |
| macOS, Intel | Not tested |
| Windows | Configured, never built or run |
| Linux | Configured, never built or run |
