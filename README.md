# Kelex Download Engine

A download manager for macOS, Windows, and Linux, available as a native desktop app (Tauri) and from the command line. Download anything — HTTP, HTTPS, YouTube, torrents, magnets.

## Features

- **Desktop app** — Native Tauri app with the full Kelex UI; the download engine runs inside it, no browser needed
- **HTTP/HTTPS downloads** — Multi-threaded with resume support
- **YouTube downloads** — Format selection, audio/video extraction
- **Torrents & magnets** — Open a local .torrent file, paste a .torrent URL or paste a magnet link. Kelex uses aria2c.
- **Media Studio** — Convert video and audio, cut an audio clip, or crop and reposition a video for portrait, square and landscape exports.
- **Live dashboard** — `kelex` opens a real-time dashboard (active downloads, bandwidth graph, torrent seeds/leechers)
- **Styled CLI** — ASCII banner, gradient headers, boxed panels, progress bars, emojis
- **Browser Extension** — 1-click downloads & right-click context menu integration for Brave, Chrome, and Edge
- **Browser cookies** — Use `--cookies-from-browser chrome|firefox|safari|edge|brave` for private/protected downloads
- **Tor routing** — `--tor` per download, `KELEX_TOR_DEFAULT` global, and optional Tor retry for explicit geographic restrictions
- **RSS auto-downloader** — Feeds + regex rules auto-queue matching torrents (`kelex rss ...`)
- **Per-site credentials** — Stored username/password auto-applied to yt-dlp downloads (`kelex creds ...`)
- **Duplicate detection** — Same URL or magnet infohash is skipped unless `--force`
- **Auto-retry + alternate YouTube client** — `KELEX_MAX_RETRIES`, android player client fallback
- **Per-download logs** — `kelex logs <id>` shows backend output for a download
- **One-click open** — Open downloaded files or their folders straight from the terminal
- **Exact errors** — Full backend error messages, with `--debug` for stack traces
- **Clipboard monitoring** — Auto-detects URLs and adds to queue
- **Native notifications** — OS-level alerts when downloads complete
- **Deep links** — `kelex://<url>` protocol support
- **File browser** — Browse, download, delete completed files

## Tech Stack

| Layer | Technology |
|-------|-----------|
| Desktop app | Tauri 2 (Rust) + React, engine bundled as a sidecar |
| Backend | Fastify + TypeScript + yt-dlp + aria2c + ffmpeg |
| CLI | Node.js + Commander + Chalk + Ora |
| Real-time | WebSocket progress feed |

## Desktop App

The desktop app lives in [`desktop/`](desktop/). It bundles the React UI from [`frontend/`](frontend/) and ships the backend as a standalone sidecar executable, so end users do not need Node.js installed. On launch it starts the engine on `http://127.0.0.1:3001` (or reuses one that is already running, e.g. from the CLI) and stops it when the app quits. The browser extension and the `kelex` CLI talk to the same engine while the app is open.

Requirements to build: Node.js 20+, Rust (stable) and the [Tauri prerequisites](https://v2.tauri.app/start/prerequisites/) for your OS. `yt-dlp`, `aria2c` and FFmpeg (including `ffprobe`) must be installed on the machine that runs the app.

```bash
cd desktop && npm install && cd ..
npm run app:dev     # run the app in development (hot-reloading UI)
npm run app:build   # build installers → desktop/src-tauri/target/release/bundle/
```

Paste a video link in **New download** to see its title and source-reported qualities. Brave opens the same choice before adding a video. Click a transfer to open its live **Activity** pane, or right-click a row for transfer controls, quality selection and the activity log. **Settings → Bandwidth mode** defaults to **Maximize throughput**, with up to 16 HTTP range connections or eight media fragments in parallel on supported direct transfers. A configured speed limit still applies.

Open **Media Studio** in the top bar to choose a local file or a finished download. **Convert** offers the output formats supported by your FFmpeg installation. **Audio cutter** lets you enter start and end times in seconds, audition the selection and save it as MP3 or another audio format. **Reframe** provides a frame scrubber, draggable crop preview, zoom and position controls. Exports appear in Downloads and save to the `converted` subfolder with a unique name. **Shorts & Reels** opens link inspection for YouTube Shorts and Instagram Reels.

A running torrent shows connected seeders, estimated leechers, connections and transfer rates. The leecher estimate subtracts connected seeders from connections and can include web seeds. Right-click its row and choose **Torrent limits** for separate upload and download caps, or set defaults in **Settings**. New limits take effect on start or resume.

Use **Customize layout** in the top bar to choose and order charts and queue columns, change row height and text size, toggle previews, pick footer indicators, and set the workspace width and side margins. On narrow screens you can stack the transfer metrics or scroll the columns horizontally. Drag the dividers between desktop charts, queue headings, or the speed graph and log. Drag below the charts or above the activity pane to adjust height. Focus a divider and use the arrow keys for precise changes. Double-click a divider to reset its group, or choose **Restore defaults** in the layout dialog to reset the workspace. Preferences are saved on this device.

**Downloads** opens with a single line of network, transfer, weekly completion and storage readings. Choose **Graphs** to expand the resizable charts. The adjacent options button controls which readings and graphs appear. Kelex remembers the graph mode between launches. The title bar switches workspaces and searches transfers. Use the status tabs above the file list to filter the queue. On smaller screens, choose **History** beside **Overview** to see the daily chart. The bottom status bar shows engine connectivity, Tor proxy reachability, the download folder and free disk space. Use **New download** for one link or a batch. Choose **Video page or stream** to explicitly run the media extractor. The activity pane opens by default and follows the selected file. **Activity** shows the session’s engine log and recorded speed readings. **Details** shows the source, save location and file actions. Press Escape or click the down chevron to collapse the pane. Click its bottom strip or a filename to reopen it. Kelex remembers the pane preference between launches. **Settings** controls the bandwidth limit applied when a transfer starts or resumes.

Use the **Queued** and **Paused** views to find waiting transfers. **Retry failed** retries the failures visible in the current view. Click **Select** beside **File name** to show the queue checkboxes. **Select all** applies to the current search and filters. Shift-click selects a range. Use **Pause**, **Resume**, **Retry**, **Copy links** or **Remove** on the selection. Removing entries keeps downloaded and partial files by default. The confirmation dialog can also delete completed files. Cmd/Ctrl+A selects the visible rows directly, **Done** or Escape exits selection, and Delete opens the removal dialog.

During an upgrade, the desktop app can display a queue that is still running on the Kelex 2.0 engine. After transfers finish, close the earlier app or run `kelex server stop` for a CLI-managed engine. The open window reconnects and the bundled engine loads the saved queue. An engine launched by the desktop app shuts down when its parent process exits.

Engine logs are written to `~/Library/Logs/com.kelex.downloadengine/engine.log` on macOS (the app log directory on other platforms).

## Quick Start (1-Click Setup)

```bash
# ⚡ 1-Click Installer (Builds backend, links kelex CLI, auto-loads browser extension)
./install.sh

# Start Kelex CLI dashboard
kelex
```

### Manual Install

```bash
npm install && cd backend && npm install && cd ..
npm run build
npm link
kelex extension install
```

## Usage

### Dashboard + command shell (default)

```bash
./kelex
```

Running `kelex` with no arguments opens a split-screen view:

- **Top half:** live dashboard with downloads, stats, and bandwidth graph.
- **Bottom half:** boxed command prompt where you can type commands.

```text
Live Dashboard
📁 ~/kelex-downloads
⬇️ Active 1  ⏸ Paused 0  ⏳ Queued 0  ✅ Completed 0  ❌ Failed 0  📦 Total 1
⚡ 12.5 MB/s ▂▄▆█▇▅▃▁▁▁▁▁▁▁▁▁▁▁▁▁▁▁▁▁▁▁▁▁
⬇️ example_video.mp4
   ████████████████░░░░░░░░░░░░ 53.2%  11.3 MB/s  1.2 GB
   DOWNLOADING · abc123 · 🌱 8 / 🧲 3

Type commands below · Ctrl+C to exit
╭────────────────────────────────────────────────────────────────────────────╮
│ kelex ❯                                                                    │
╰────────────────────────────────────────────────────────────────────────────╯
```

Type commands and press Enter:

```text
kelex ❯ download "https://example.com/file.zip"
kelex ❯ list
kelex ❯ pause <id>
kelex ❯ quit
```

### Dedicated interactive shell

```bash
./kelex repl
```

Enter a full-screen, boxed, colorful REPL with command history (↑/↓) when you want more space for command output.

### Full-screen dashboard

```bash
./kelex status
```

Opens the live dashboard across the whole terminal. Press `Ctrl+C` to exit.

### One-shot commands

```bash
./kelex download "https://example.com/file.zip"
./kelex list
./kelex status
./kelex stats
./kelex --debug download "not-a-valid-url"

# Private/protected downloads (YouTube, members-only, etc.)
./kelex download "https://youtube.com/watch?v=..." --cookies-from-browser chrome
./kelex youtube download "https://youtube.com/watch?v=..." --cookies-from-browser firefox

# Route a download through a proxy or Tor
./kelex download "https://example.com/file.zip" --proxy "socks5://127.0.0.1:9050"
./kelex download "https://example.com/file.zip" --tor

# Force-add a duplicate URL / override torrent seed time
./kelex download "https://example.com/file.zip" --force
./kelex torrent "magnet:?xt=..." --seed-time 60

# Open downloaded files / folders
./kelex open <id>
./kelex open-dir [id]
```

## Available commands

```text
kelex                         # Open live dashboard (default)
kelex repl                    # Open interactive command shell
kelex download <url>          # Add a new download
kelex list                    # List all downloads (shows download directory)
kelex active                  # List active downloads
kelex status                  # Live status dashboard
kelex info <id>               # Show download details and saved path
kelex config                  # Show configuration and download directory
kelex open <id>               # Open a downloaded file in the default app
kelex open-dir [id]           # Open the download directory (or a download's folder)
kelex pause <id>              # Pause a download
kelex resume <id>             # Resume a download
kelex cancel / stop <id>      # Cancel / stop a download
kelex retry <id>              # Retry a failed download
kelex remove / rm / delete    # Remove / delete a download
kelex youtube info <url>      # Show YouTube video info
kelex youtube search <query>  # Search YouTube
kelex youtube download <url>  # Add a YouTube download
kelex torrent <url>           # Add a torrent or magnet link
kelex logs <id>               # Show backend logs for a download
kelex clear <status>          # Bulk-remove downloads by status (completed, error, ...)
kelex tor                     # Show Tor SOCKS5 status
kelex storage                 # Show disk usage breakdown (video/audio/image/other)
kelex rss feeds               # List RSS auto-downloader feeds
kelex rss add-feed <name> <url> [--interval <mins>]
kelex rss remove-feed <id>
kelex rss check <feedId>      # Force an immediate feed check
kelex rss rules               # List RSS matching rules
kelex rss add-rule <pattern> [--feed <feedId>]
kelex rss remove-rule <id>
kelex creds list              # List per-site credentials (passwords never shown)
kelex creds set <domain> <username> <password>
kelex creds remove <domain>
kelex files                   # List downloaded files
kelex file-delete <name>      # Delete a downloaded file
kelex stats                   # Show download statistics
kelex watch                   # Watch live progress
kelex server start            # Start backend server
kelex server stop             # Stop backend server
kelex help                    # Show help
```

## Global install

After building, run:

```bash
npm link
```

Then you can use `kelex` from anywhere.

## Options

```text
-p, --port <port>    Backend port (default: 3001)
-h, --host <host>    Backend host (default: 127.0.0.1)
-d, --debug          Show debug output and stack traces
-V, --version        Show version
```

Kelex can refresh its managed copy of yt-dlp after a YouTube extractor failure. **Settings → Video extractor → Check for updates** checks the official release and verifies its checksum before installing it.

## Pause, resume, and crash recovery

Kelex persists the full download queue to disk (`~/kelex-downloads/.kelex/state.json`). This means:

- **Pause / resume** works even if the app is closed or crashes.
- Downloads that were active when the backend stopped are restored as **paused** and can be resumed.
- HTTP range support and aria2c control files allow partial downloads to resume. BitTorrent resumes available pieces. Magnet links need a peer with the metadata on first use, and payload transfers need a seed or peers with the remaining pieces. To open a local torrent, use **New download → Download type → Torrent file from device**.
- YouTube downloads resume from the partial file when possible.

```bash
./kelex pause <id>
./kelex resume <id>
./kelex retry <id>      # retry a failed download from its last progress
```

## Stop and delete

```bash
./kelex cancel <id>     # stop a running download (keeps partial file for retry)
./kelex stop <id>       # alias for cancel
./kelex remove <id>     # remove the download record and delete the file
./kelex rm <id>         # alias for remove
./kelex delete <id>     # alias for remove
```

## Backend server

The CLI automatically starts the backend on first use and keeps it running across commands. You can also manage it manually:

```bash
npm run start   # Start backend server
npm run dev     # Start backend in watch mode
npm run cli -- server stop
```

The backend API runs on `http://localhost:3001` by default.

## Browser extension for Brave, Chrome and Edge

The popup has two top views. **This tab** sends the current video, detected streams or an attachment to Kelex. **Transfers** shows actual progress, errors and retry controls. Hover over a supported player for **Download with Kelex**. You can enable **Capture file links** in extension settings. Ordinary file links fall back to the browser if the desktop engine cannot accept them. Browser-generated blob downloads and form submissions use the browser. Session sharing is optional.

Open **Browser extension → Show extension folder** in Kelex, or use the repository’s [extension folder](extension/). In Brave, visit `brave://extensions`, enable **Developer mode**, click **Load unpacked** and select that folder. Chrome and Edge offer the same controls on their Extensions page. Reload the extension there after updating an unpacked copy.

- Right-click a link and choose **Download with Kelex**, send the current tab from the popup, or paste a URL.
- Play a video to populate **Detected on this page**, then choose the download button beside a file or an HLS/DASH manifest. The desktop engine downloads and assembles supported streams.
- Enable **Share site session** when a source needs your signed-in session. Kelex requests cookie permission at that point. It sends cookies applicable to the selected URL to the local engine and scopes the transfer jar to that host. Browser session cookies stay out of saved queue records. After restarting Kelex, resend the link if the source requires the session again.
- The extension connects to the updated engine on loopback port 3001 or 3002. The browser and engine each need a working connection to the download source. Expiring media links may need to be captured again.

## API Endpoints

| Method | Endpoint | Description |
|--------|----------|-------------|
| GET | `/health` | Health check |
| POST | `/api/v1/downloads` | Start download (accepts `proxy`, `seedTime`, `force`; returns `{duplicate:true}` if already queued) |
| GET | `/api/v1/downloads` | List all downloads |
| GET | `/api/v1/downloads/stats` | Download statistics |
| POST | `/api/v1/downloads/:id/pause` | Pause download |
| POST | `/api/v1/downloads/:id/resume` | Resume download |
| POST | `/api/v1/downloads/:id/cancel` | Cancel download |
| POST | `/api/v1/downloads/:id/retry` | Retry failed download |
| GET | `/api/v1/downloads/:id/logs` | Rolling per-download log buffer (last 200 lines) |
| POST | `/api/v1/downloads/batch` | Apply pause, resume, retry or remove to selected IDs. Use `deleteFileIds` to explicitly delete completed files when removing them. |
| POST | `/api/v1/downloads/clear` | Bulk-remove downloads by status `{ "status": "completed" }` |
| DELETE | `/api/v1/downloads/:id` | Remove download |
| POST | `/api/v1/torrents/add` | Add magnet/torrent |
| POST | `/api/v1/torrents/import?filename=example.torrent` | Import a local torrent as an application/x-bittorrent body, up to 8 MiB |
| GET | `/api/v1/youtube/info?url=` | YouTube video info |
| GET | `/api/v1/youtube/search?q=` | YouTube search |
| POST | `/api/v1/convert` | Convert video/audio |
| GET/POST/PATCH/DELETE | `/api/v1/rss/feeds[/:id]` | RSS auto-downloader feeds |
| POST | `/api/v1/rss/feeds/:id/check` | Force an immediate feed check |
| GET/POST/PATCH/DELETE | `/api/v1/rss/rules[/:id]` | RSS regex matching rules |
| GET/POST/DELETE | `/api/v1/settings/credentials[/:domain]` | Per-site credentials (passwords never returned) |
| GET | `/api/v1/files/` | List downloaded files (includes category folders) |
| GET | `/api/v1/files/download/:name` | Download a file |
| GET | `/api/v1/files/stream/:path` | Stream a file inline with HTTP Range support |
| GET | `/api/v1/files/thumbnail/:id` | Auto-extracted video thumbnail (JPEG) |
| GET | `/api/v1/system/storage/breakdown` | Disk usage bucketed by video/audio/image/other |
| GET | `/api/v1/system/tor/status` | Tor SOCKS5 availability probe |
| DELETE | `/api/v1/files/:name` | Delete a file |
| WS | `/ws/progress` | Real-time progress |

## Debugging

Run any command with `--debug` to see:

- Backend startup logs
- HTTP requests and responses
- Full stack traces on errors

```bash
./kelex --debug download "https://example.com/file.zip"
```

## Environment Variables

| Variable | Default | Description |
|----------|---------|-------------|
| Variable | Default | Description |
|----------|---------|-------------|
| `PORT` | `3001` | Backend API port |
| `DOWNLOAD_DIR` | `~/kelex-downloads` | Download storage path |
| `NODE_ENV` | `development` | Runtime environment |
| `KELEX_DEFAULT_BROWSER` | — | Default browser for `--cookies-from-browser` (e.g. `chrome`, `firefox`, `safari`, `edge`, `brave`) |
| `MAX_CONCURRENT` | `5` | Maximum simultaneous downloads |
| `KELEX_MAX_RETRIES` | `3` | Auto-retry attempts per failed download |
| `KELEX_SEED_TIME` | `0` | Torrent seeding time in minutes (`0` = stop immediately) |
| `KELEX_MAX_UPLOAD` | `1K` | Torrent upload limit (aria2c format, e.g. `500K`, `2M`) |
| `KELEX_TOR_PROXY` | `socks5://127.0.0.1:9050` | Tor SOCKS5 address used for `useTor` downloads and smart Tor retry |
| `KELEX_TOR_DEFAULT` | — | Set to `true` to route every download through Tor by default |

New download options (POST `/api/v1/downloads` body): `proxy` (SOCKS5/HTTP proxy per download, e.g. `socks5://127.0.0.1:9050`), `useTor` (route via Tor), `seedTime` (per-download seeding override), `force` (bypass duplicate detection).

**Connection recovery.** File downloads first use aria2 and can fall back to a single connection with curl. The fallback keeps its partial file separate from aria2’s segmented output. Kelex retries transient failures with increasing delays and tries IPv4 on direct video retries. A certificate validation failure stops the transfer. For explicit geographic restrictions, Kelex can retry through a reachable Tor proxy. Tor status is available at `GET /api/v1/system/tor/status`.

**Transfer regression tests.** With aria2c, curl, yt-dlp, ffmpeg, ffprobe and OpenSSL installed, run `npm run build` and `node --test backend/test/*.test.mjs` from the repository root. The tests create temporary loopback sources, a local torrent seed and isolated download directories.

## License

MIT — House of Aki Kp
