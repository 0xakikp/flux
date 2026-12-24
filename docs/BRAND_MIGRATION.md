# Kelex → FLUX migration

FLUX 3.0 is the product formerly called Kelex. This document records every identifier the rename touched, which ones were deliberately kept, and how an existing installation upgrades without losing anything.

**Rule:** anything stored on disk, read from the environment, checked across a process boundary, or registered with the operating system keeps working under its old name. New installs get the FLUX names; existing installs keep what they already have. Nothing is moved or renamed on disk during an upgrade.

The resolution rules live in one place, [`backend/src/utils/brand.ts`](../backend/src/utils/brand.ts), mirrored in `desktop/src-tauri/src/main.rs` for the desktop shell.

## What changed and what was kept

### Data on disk

| Item | New install | Existing install | Why |
| --- | --- | --- | --- |
| Download folder | `~/flux-downloads` | `~/kelex-downloads` is kept and used when it exists and `~/flux-downloads` does not | Moving a folder that holds partial downloads and torrents is not safe to automate |
| Engine state (queue, history, settings, credentials, RSS, torrents, thumbnails) | `<downloads>/.flux` | An existing `<downloads>/.kelex` is used in place, never moved | Same; the folder also holds credentials |
| Hidden partial media files | `.kelex-<id>.*` | unchanged | Paused media transfers from 2.x resume from these files |
| Helper tools (updated yt-dlp) | `~/.flux/bin` | `~/.kelex/bin` when only it exists; the desktop shell puts both on `PATH` | Avoids re-downloading tools |
| CLI process file | `backend/.flux-backend.pid` | `.kelex-backend.pid` is still honoured by `flx server stop` and the uninstaller | Lets the CLI stop an engine started before the update |
| Temporary folders | `flux-media-*`, `flux-session-*`, `.flux-export-*` | n/a | Short-lived, safe to rename |

Folder and file listings, disk-usage scans and file deletion skip both `.flux` and `.kelex`.

### Environment

Every `KELEX_*` variable has a `FLUX_*` equivalent. `FLUX_*` wins, and `KELEX_*` still works on its own: `PORT`, `HOST`, `DEFAULT_BROWSER`, `TOR_DEFAULT`, `TOR_PROXY`, `MAX_UPLOAD`, `MAX_RETRIES`, `MAX_CONCURRENT`, `SEED_TIME`, `DESKTOP_PIPE`. `FLUX_DOWNLOAD_DIR` is preferred over `DOWNLOAD_DIR`, and `FLUX_MAX_CONCURRENT` over the unprefixed `MAX_CONCURRENT`; both older names still work. In the web UI, `VITE_FLUX_API` and `VITE_FLUX_DEMO` are preferred over their `VITE_KELEX_*` forms.

### Process boundaries

| Item | Value | Why |
| --- | --- | --- |
| `/health` `service` | `"kelex"` (unchanged), plus a new `"product": "flux"` | Browser extensions installed before the update check `service === "kelex"`. Changing it would disconnect them silently. |
| Desktop shell and extension handshake | Accept `"flux"` or `"kelex"`, reject anything else | Ready for the wire value to change in a later release |
| Sidecar binary | `flux-engine-<target>` | Built and shipped with the app; never referenced across versions |
| yt-dlp and curl output markers | `FLUX_*` | Produced and consumed inside one engine process |
| Extension context-menu ids | `flux-link`, `flux-page` | Menus are recreated on install; `removeAll()` clears the old Kelex items first |

**Planned:** once FLUX Capture 3.x has been out for one release, `/health` will report `service: "flux"` and keep `kelex` as an accepted alias in clients only.

### Operating system

| Item | Value | Decision |
| --- | --- | --- |
| Bundle identifier | `com.kelex.downloadengine` (**unchanged**) | See below |
| App bundle name | `FLUX Desktop.app` (was `Kelex.app`) | `FLUX.app` collides with f.lux's `Flux.app` on case-insensitive volumes |
| Window title, menus | "FLUX" | |
| Cargo package and binary | `flux-desktop` | Open question: Hactor00/Flux uses the same Linux launcher name (`BRAND_AVAILABILITY.md` §2.4) |
| Installer publisher (Windows Manufacturer, Debian Maintainer) | Not set, so Tauri uses the identifier's second part: `kelex` | Owner decision: set `bundle.publisher` (see [`verification/REBRAND.md`](verification/REBRAND.md#installer)) |
| Windows installers | Named from `productName`, so the install folder, Start menu entry and default MSI upgrade code differ from a Kelex build's | Not validated: no Windows build has been made. If Kelex was ever installed from an MSI, set `bundle.windows.wix.upgradeCode` to Kelex's before shipping one |

#### Why the bundle identifier stays

On macOS the bundle identifier keys:

- the WebView's storage (workspace layout, theme, column choices) under `~/Library/WebKit/<identifier>`;
- the app's own support and cache folders;
- every privacy permission the user granted (notifications, file access, automation), which macOS ties to the identifier and code signature;
- Launch Services registration, Dock position and login-item state.

Changing it would make FLUX Desktop a different app to macOS: the layout and theme would reset, the user would be asked for permissions again, and "upgrade" would install side by side with Kelex. None of that buys anything the user can see, because the identifier never appears in the interface.

A future identifier change needs, in this order:

1. A shell migration step that copies WebView storage from the old identifier's folder (only if the new one is empty), tested with synthetic profiles.
2. Release notes explaining the one-time permission prompts.
3. A Sparkle or updater-level migration if an auto-updater exists by then.
4. At least one release where both identifiers are handled.

Until that plan is built and tested, the identifier stays `com.kelex.downloadengine`.

### Web UI storage

| Key | New | Read for compatibility |
| --- | --- | --- |
| Workspace layout | `flux.workspace.v2` | `kelex.workspace.v2` (development builds), `kelex.workspace.v1` (2.x, migrated keeping every customised value), `kelex.activityPane` and `kelex.queue.columns.v1` (pre-2.x) |
| Theme | `flux.theme` | `kelex.theme` |

The old keys are left in place, so going back to 2.x keeps its layout.

### Command line

| Command | Status |
| --- | --- |
| `flx` | Primary |
| `fluxctrl` | Long alias |
| `kelex`, `kelex-cli`, `kelexd-cli` | Still work. On an interactive terminal they print one line pointing to `flx`. |
| `flux` | Not linked by default (Flux CD ships a `flux` command that manages Kubernetes clusters). `FLUX_LINK_FLUX=1 ./install.sh` adds it only if no other `flux` exists. |

The installer never overwrites a command that belongs to another tool. The uninstaller removes only links that point into this folder, and stops a process on port 3001 only if it identifies itself as the FLUX Engine. Why the command is `flx`, with the evidence and what adopting `flux` would take: [`CLI_NAMING.md`](CLI_NAMING.md).

`KELEX_PORT` and `KELEX_HOST` still choose the engine the CLI talks to, below `FLUX_PORT`, `FLUX_HOST` and the `--port` and `--host` options. When the CLI has to start the engine, it starts it on that port.

### Packages

npm packages are `flux-app` (root, private), `flux-engine` (private), `flux-desktop` (private) and `flux-frontend` (private). None is published. `flux-app` is taken on npm and is f.lux's Homebrew cask token, so a scoped name is needed if anything is ever published.

## Upgrading an existing Kelex installation

1. **Desktop app.** Install `FLUX Desktop.app`, then move the old `Kelex.app` to the Trash. First check that it is the Kelex download manager: another app can have the same name, and only this one has the identifier `com.kelex.downloadengine` (`plutil -extract CFBundleIdentifier raw /Applications/Kelex.app/Contents/Info.plist`). FLUX Desktop has the same identifier, so keeping both confuses Launch Services. Your queue, history, layout, theme, credentials and RSS rules carry over: the engine finds `~/kelex-downloads/.kelex`, and the WebView storage is keyed by the unchanged identifier.
2. **Browser extension.** Loaded unpacked from the repository folder, so it updates with the repository: reload it on `chrome://extensions`, open it once and choose **Connect to FLUX**, then allow the code in FLUX. The 3.0 engine requires a token on every request, so an extension that is not reloaded and paired cannot send links.
3. **CLI.** Run `./install.sh` again to add `flx`. Existing `kelex` links keep working. An engine started by an older CLI does not use tokens: stop it (`flx server stop`) so FLUX can start the current one. The app refuses to connect to it and says so.
4. **What the 3.0 engine changes on first start.** Nothing is moved or rewritten. It creates `engine-token` (and `clients.json` once a browser pairs) in `~/.kelex`, or in `~/.flux` on a new install. It makes the state folder and its files owner-only (0700 and 0600), and keeps a `.bak` copy of each state file as the last good version. The first save writes `state.json` as version 5, which adds a `settings` entry holding the defaults, a `queue` entry with the queue's order and an `active` list of running transfers; the queue, history and limits stay as they were (`settings.test.mjs` checks this on a synthetic version 1 file). An older engine ignores those entries and drops them when it next saves, so after a downgrade the settings return to their defaults and the queue to its older order.
5. **Renaming the repository folder.** Not required. If you do rename the local folder (for example to `~/flux`), the unpacked extension gets a new ID (Chrome derives it from the path). Load it again from the new path; its popup settings start fresh. Also re-run `./install.sh`, because the CLI links point to the old path.

## Verification

- `backend/test/brand-migration.test.mjs`, with synthetic fixtures and a temporary `HOME`, covers:
  - an existing `.kelex` folder with a paused transfer, credentials, RSS feeds and settings is used in place, and `.flux` is not created;
  - a fresh folder gets `.flux`;
  - the download-folder rules;
  - `FLUX_*` beats `KELEX_*`, and `KELEX_*` works alone;
  - `/health` reports `service: "kelex"` and `product: "flux"`.
- `desktop/test/extension-handoff.test.mjs` checks that the handshake accepts `flux` and `kelex` and rejects other services.
- `frontend/test/layout-model.test.ts` covers the storage key chain, including keeping customised v1 layouts.
- `backend/test/brand-migration.test.mjs` also covers, since the verification of 2026-12-24 ([`verification/REBRAND.md`](verification/REBRAND.md)):
  - a whole Kelex 2.3 home (`~/.kelex` and `~/kelex-downloads/.kelex`, the 2.3.5 state shape, a paused video's `.kelex-` partial file) started the way 2.x started it: nothing moves, the token goes into `~/.kelex`, the `kelex` command with only `KELEX_PORT` lists the queue, `KELEX_MAX_RETRIES` fixes its setting, and a setting saved by FLUX stays in `.kelex/state.json` across a restart;
  - an engine the CLI starts gets the port the CLI waits on, from `FLUX_PORT`, `KELEX_PORT` or `--port`;
  - no manifest, lockfile or installer default claims a bare `flux`.
- `backend/test/version.test.mjs` keeps every package version in step.
- **Live check on 2026-12-24:** an isolated engine (port 3101, scratch download folder) whose state was written by Kelex 2.3 restarted on FLUX 3.0 code. All 12 transfers (8 completed, 3 paused, 1 failed) were listed afterwards, `.kelex` was used in place, and no `.flux` folder was created.

Verification used synthetic fixtures, scratch folders and a temporary `HOME` only.

## Rolling back

Going back to Kelex 2.3.x needs no data step. FLUX writes to the same `.kelex` folder and leaves the old storage keys in place, and the bundle identifier is unchanged. Install `Kelex.app` again and remove `FLUX Desktop.app`. Kelex ignores `engine-token`, `clients.json` and the `.bak` copies, and the tighter permissions do not affect it. One limit: a transfer *added* under FLUX on a fresh install lives in `.flux`, which 2.x does not read.
