<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="brand/source/lockup-dark.svg">
    <img src="brand/source/lockup-light.svg" alt="FLUX" height="64">
  </picture>
</p>

<p align="center"><strong>Control the flow.</strong><br>Downloads, torrents, media processing and browser capture in one calm desktop app.</p>

---

FLUX is a desktop app for macOS (Windows and Linux builds are configured but not yet validated). One local engine handles HTTP and HTTPS files, video pages and streams, and BitTorrent. Media Studio reshapes what arrives. A browser extension and a terminal client feed the same queue.

FLUX was called **Kelex** until version 3.0. Existing installations upgrade in place; see [docs/BRAND_MIGRATION.md](docs/BRAND_MIGRATION.md).

## What it does

- **One queue for every source.** Direct files use aria2 with segmented, resumable transfers, falling back to curl. Video pages and HLS/DASH streams use yt-dlp. Torrents and magnet links use aria2's BitTorrent support.
- **Honest readings.** Speed, size, connections, seeds and peers come from the engine. Anything estimated is labelled as an estimate.
- **Media Studio.** Convert video and audio to the formats your FFmpeg supports, cut audio clips, and reframe video for portrait, square or landscape exports.
- **FLUX Capture**, the browser extension for Brave, Chrome and Edge. Send links, pages and detected streams to the app; site sessions are shared only when you opt in for a download.
- **Appearance.** Obsidian (true black), Graphite and Light themes, a System option, and Compact, Balanced and Relaxed density.
- **Terminal client.** A live dashboard and one-shot commands (`flx`).
- **RSS rules, per-site credentials, Tor routing, duplicate detection** and per-transfer logs.

## Install and run

Requirements: Node.js 20+, plus `aria2c`, `yt-dlp` and FFmpeg (with `ffprobe`) on the machine that runs FLUX. Building the desktop app also needs Rust (stable) and the [Tauri prerequisites](https://v2.tauri.app/start/prerequisites/).

```bash
./install.sh          # builds the engine and CLI, links `flx`, opens the extension folder
npm run app:dev       # run the desktop app with a hot-reloading UI
npm run app:build     # build installers into desktop/src-tauri/target/release/bundle/
```

The desktop app bundles the interface from [`frontend/`](frontend/) and ships the engine as a standalone sidecar, so people who only use the app do not need Node.js. On launch it starts the engine on `127.0.0.1:3001`, or reuses one that is already running (for example from the CLI), and stops it when the app quits.

The bundle is named **FLUX Desktop**. A bare `FLUX.app` would collide with f.lux's `Flux.app` on case-insensitive volumes.

## Using the app

- **New download** takes one link or many. Paste a video link to see its title and the qualities the source reports before adding it. Dropping links or a `.torrent` file on Downloads opens it filled in; nothing starts until you add it.
- **The queue** has tabs for All, Active, Queued, Paused, Completed and Failed, with counts, plus a file-type filter and search. Click a row to inspect it; right-click for every action on it.
- **Selection:** ⌘/Ctrl-click and Shift-click select rows, and Shift+↑↓ extends a selection from the keyboard; Pause, Resume, Retry, Copy links and Remove act on the selection. Removing entries keeps downloaded files unless you choose to delete completed ones.
- **Details pane:** live speed history, the engine log, the source, the save location and file actions. In the desktop app, **Open** opens a finished file with its default app. FLUX never opens programs, scripts or installers; it offers **Show in folder** for those instead.
- **Status bar:** engine and Tor state, download folder, total throughput and free disk space. **Graphs** opens resizable charts.
- **Appearance and layout:** theme, density, columns, charts and pane sizes. Saved on this device.
- **Settings (⌘,):** a page with Transfers (transfers at once, automatic retries, the video extractor), Speed (download and upload limits, bandwidth mode), Privacy (Tor for new downloads), Browser (FLUX Capture) and Appearance. Changes apply at once and are kept by the engine. A setting fixed by an environment variable is shown read-only with the variable's name. **About FLUX** shows the version of every installed component.
- **FLUX Command (⌘K):** type to run any action, switch workspace, view or theme, or find a transfer by name. ↵ shows the transfer; ⌘↵ pauses, resumes or retries it.

| Keys | Action |
|---|---|
| ⌘K | Command palette |
| ⌘N | New download |
| ⌘F | Search transfers |
| ⌘, | Settings |
| ⌘1 / ⌘2 | Downloads / Media Studio |
| ↑ ↓ | Move through the queue |
| Shift+↑ ↓ | Extend the selection |
| ⌘O | Open the finished file (desktop app) |
| ⌥⌘R | Show it in Finder (macOS menu bar) |
| Space | Pause, resume or retry the focused transfer |
| ⌘⌫ | Remove the focused transfer (asks first) |
| ⌘A | Select all shown |
| Esc | Close the inspector or leave selection |

On Windows and Linux, use Ctrl instead of ⌘. In the macOS app the menu bar lists these too. Its items are disabled when they would do nothing, for example Open when the current transfer has not finished.

Engine logs are written to `~/Library/Logs/com.kelex.downloadengine/engine.log` on macOS. The identifier is unchanged from Kelex on purpose; see the migration notes.

## Browser extension: FLUX Capture

1. In FLUX, open **Browser extension → Show extension folder**, or use this repository's [`extension/`](extension/) folder.
2. Open `brave://extensions` (or Chrome's or Edge's extensions page), enable **Developer mode**, choose **Load unpacked** and select the folder.
3. Reload the extension there after you update the repository.

Right-click a link and choose **Download with FLUX**, send the current tab from the popup, or play a video and pick a detected stream. **Share site session** sends only the cookies for the selected URL to the local engine, scoped to that host, and never stores them in the queue. The extension talks to the engine on loopback port 3001 or 3002 only.

## Command line

The terminal client is `flx`, with `fluxctrl` as a long alias. `kelex`, `kelex-cli` and `kelexd-cli` keep working for existing scripts. A bare `flux` is **not** installed by default, because Flux CD ships a `flux` command that manages Kubernetes clusters. `FLUX_LINK_FLUX=1 ./install.sh` adds it only if no other `flux` exists. [docs/CLI_NAMING.md](docs/CLI_NAMING.md) explains the choice and the other `flux` commands it avoids.

```bash
flx                                   # live dashboard with a command prompt
flx download "https://example.com/file.zip"
flx download "https://youtube.com/watch?v=…" --cookies-from-browser chrome
flx torrent "magnet:?xt=…" --seed-time 60
flx list                              # also: active, info <id>, logs <id>
flx pause <id>                        # also: resume <id>, retry <id>
flx rss add-feed <name> <url>         # also: rss feeds, rss add-rule <pattern>
flx server stop                       # also: server start
flx --help                            # every command and option
```

`flx remove <id>` and `flx clear <status>` remove queue entries and keep the downloaded files, like the desktop app. Add `--delete-files` to delete the files too. (Before 3.0 the CLI deleted files by default.)

## Pause, resume and recovery

The queue and the engine settings are saved under the download folder (`<downloads>/.flux/state.json`, or `.kelex/` for installations from before 3.0).

- Transfers that were running when the engine stopped come back paused and can be resumed.
- aria2 control files and HTTP ranges resume partial files.
- BitTorrent resumes the pieces it already has.
- Video downloads resume from their partial file where the source allows it.

## Configuration

| Variable | Default | Meaning |
| --- | --- | --- |
| `FLUX_DOWNLOAD_DIR` (or `DOWNLOAD_DIR`) | `~/flux-downloads`; an existing `~/kelex-downloads` is kept | Where files and engine state live |
| `FLUX_PORT` (or `PORT`) | `3001` | Engine port (loopback only) |
| `FLUX_MAX_CONCURRENT` (or `MAX_CONCURRENT`) | `5` | Transfers at once. Fixes the setting |
| `FLUX_MAX_RETRIES` | `3` | Automatic retries per failed transfer. Fixes the setting |
| `FLUX_SEED_TIME` | `0` | Torrent seeding time in minutes. A seeding torrent does not count toward transfers at once |
| `FLUX_TORRENT_TIMEOUT` | `10` | Minutes a torrent may receive nothing before it stops, so a dead magnet frees its slot. `0` waits forever |
| `FLUX_MAX_UPLOAD` | `1K` | Starting torrent upload limit (aria2 format, e.g. `500K`). A limit saved in Settings replaces it |
| `FLUX_TOR_PROXY` | `socks5h://127.0.0.1:9050` | Tor SOCKS address. `socks5h` resolves names through Tor, so lookups do not leak |
| `FLUX_TOTAL_LIMIT` | off | `true` makes the download limit one total shared by all web downloads, which running ones follow at once (`flx limit 5M --total` chooses it too). Torrents count toward it but are each limited on their own. Fixes the setting. See [docs/design/GLOBAL_BANDWIDTH.md](docs/design/GLOBAL_BANDWIDTH.md) |
| `FLUX_TOR_DEFAULT` | off | `true` routes new file and video transfers through Tor. Fixes the setting. Torrents do not take this default, because aria2 cannot send peer traffic through Tor |
| `FLUX_AUTO_EXTRACT` | off | `true` unpacks downloaded archives next to them. Archives that contain links are left packed |
| `FLUX_ALLOWED_ORIGINS` | none | Extra web origins allowed to call the engine, comma-separated (for example a dev server) |
| `FLUX_TOKEN` | none | Use this token instead of `~/.flux/engine-token`. For tests and development; the app reads the file |
| `FLUX_DEFAULT_BROWSER` | none | Default browser for `--cookies-from-browser` |

Every `FLUX_*` variable also accepts its earlier `KELEX_*` name.

## Local safety

- The engine binds to `127.0.0.1` and refuses to start on another address unless `FLUX_ALLOW_REMOTE=1` is set. It answers only requests addressed to this machine, and browser requests only from the desktop app, the extension and `FLUX_ALLOWED_ORIGINS`.
- Every request needs a token. The app and `flx` read it from `~/.flux/engine-token`, which only your account can read. Before sending it, they check that the engine on the port really holds it, so another program listening on 3001 learns nothing.
- The browser extension connects by pairing: choose **Connect to FLUX** in the extension, then allow the request in FLUX (or with `flx clients approve <code>`) when the codes match. A paired extension can add downloads and pause, resume or retry them, nothing else. See and disconnect browsers under **Browser extension** in the app, or with `flx clients`.
- File routes stay inside the download folder, including through symbolic links.
- On macOS, downloaded files get the quarantine attribute browsers set, so Gatekeeper checks a downloaded app before its first launch.
- Engine state (`.flux/`) is private to your user account, written atomically, and backed up. An unreadable state file is kept aside, and the last good copy is loaded instead.
- Site logins reach yt-dlp through a private options file, never the command line.
- aria2 and curl ignore personal `~/.aria2/aria2.conf` and `~/.curlrc` files, and aria2 stops if the engine exits.

## Development

```bash
npm test                              # engine, extension and UI tests (temporary folders, loopback sources only)
cd frontend && npm run dev            # UI in a browser against a running engine
```

For UI work in a browser, give the engine and Vite the same development token and allow the dev origin:

```bash
export FLUX_TOKEN=$(openssl rand -hex 32)
(cd backend && FLUX_ALLOWED_ORIGINS=http://localhost:5173 npm run dev) &
(cd frontend && VITE_FLUX_TOKEN=$FLUX_TOKEN npm run dev)
```

Open the UI with `?demo` for a synthetic queue in development builds (`?demo=1000` for a large one, `?demo=empty`, `?demo=offline`). Demo data never reaches production builds.

The [brand assets](brand/README.md) are generated from one geometry file. Architecture, design and review documents are in [`docs/`](docs/).

## License

MIT — House of Aki Kp
