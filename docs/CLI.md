# FLUX command line

`flx` shares the desktop app’s local queue. Run it without arguments for the interactive dashboard, or use a subcommand in scripts. The desktop installer provides the app and engine. Build and link the terminal client from the v3.0.0 source checkout if you use the CLI on its own.

## Install from source

Use the Node.js version listed in [`.node-version`](../.node-version) and install the [transfer tools](INSTALLING.md#the-tools-flux-drives). From the repository root:

```sh
npm ci --prefix backend
npm run build
npm link
flx --help
```

`npm link` links the command to this checkout. You can also invoke `node backend/dist/cli/index.js` directly. `fluxctrl` and `kelex` are compatibility aliases. The optional [`install.sh`](../install.sh) also installs dependencies, links older aliases and opens browser extension setup. [Naming and compatibility](CLI_NAMING.md)

## Common commands

| Command | Action |
| --- | --- |
| `flx` | Open the interactive dashboard |
| `flx download "https://example.com/file.zip"` | Queue a file URL |
| `flx download "<video-url>" --cookies-from-browser chrome` | Queue a video using the named browser’s site session |
| `flx torrent "<magnet-or-torrent-url>"` | Queue a torrent |
| `flx list`, `flx active`, `flx watch` | Read the queue or watch progress |
| `flx info <id>`, `flx logs <id>` | Inspect a transfer and its log |
| `flx pause <id>`, `flx resume <id>`, `flx retry <id>` | Change a transfer’s state |
| `flx limit 5M --total` | Set one limit for concurrent web transfers |
| `flx rss add-feed <name> <url>` | Add an RSS feed |
| `flx clients list`, `flx clients approve <code>` | List browsers and approve a matching pairing code |
| `flx server start`, `flx server stop` | Start or stop the local engine |

Run `flx <command> --help` for its options. Downloads wait for a usable network when their route is unavailable. With Tor as the default, a torrent requires the explicit per-transfer choice `flx torrent "<magnet-or-torrent-url>" --direct`. [Network privacy](NETWORK_PRIVACY.md)

`flx remove <id>` and `flx clear <status>` remove entries and keep files by default. Add `--delete-files` only when you intend to delete the files too.

## Configuration

| Variable | Default or behavior |
| --- | --- |
| `FLUX_DOWNLOAD_DIR` or `DOWNLOAD_DIR` | `~/flux-downloads` for new installations. An existing `~/kelex-downloads` is used in place |
| `FLUX_PORT` | `3001` for the CLI. Set this to the engine’s port if you use a different one |
| `FLUX_MAX_CONCURRENT`, `FLUX_MAX_RETRIES` | `5` simultaneous transfers and `3` automatic retries. An environment override fixes the setting |
| `FLUX_TOR_DEFAULT`, `FLUX_TOR_PROXY` | Tor off by default. The default proxy is `socks5h://127.0.0.1:9050` |
| `FLUX_TOTAL_LIMIT` | Off. When enabled, web transfers share the download limit |
| `FLUX_SEED_TIME`, `FLUX_TORRENT_TIMEOUT` | Seed for `0` minutes after completion and stop an idle torrent after `10` minutes by default |
| `FLUX_MAX_UPLOAD` | `1K` starting torrent upload limit. A saved setting replaces it |
| `FLUX_AUTO_EXTRACT` | Off. Enable it to extract supported archives after downloading |
| `FLUX_DEFAULT_BROWSER` | Default browser for site cookies when configured |

Supported `FLUX_*` environment variables keep their legacy `KELEX_*` aliases. [Migration and stored data](BRAND_MIGRATION.md)
