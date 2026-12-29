# KELEX → FLUX rebrand: verification

> This is the pre-release branding audit. See [project status](../PROJECT_STATUS.md) and the [published release](https://github.com/0xakikp/flux/releases/tag/v3.0.0) for current packaging and verification.

**Checked on 2026-12-24** against `feat/kelex-next` at `b63018f`, plus the fixes listed at the end (same branch). This replaces the first pass of the same day (at `333f3ef`).

How it was checked:

- **GitHub:** the public REST API and the web redirect, without credentials (`curl`, no `gh`). No repository setting was read through an account or changed.
- **CLI and engines:** a scratch `HOME` and `DOWNLOAD_DIR`, `FLUX_ISOLATED=1`, port 3621. The engine's `Data folders` line named only scratch folders (`isolated: true`). Upgrade behaviour was checked with synthetic Kelex homes in tests.
- **Artwork:** every icon and installer image was decoded (`iconutil` for the `.icns`, the `.ico` directory read entry by entry, `sips` for the bitmaps) and rendered on contact sheets with Quick Look's thumbnailer (`qlmanage -t`) in a scratch folder, then looked at.
- **Not done:** no app, DMG or installer was built, no app was launched, and no input was sent to the desktop. Info.plist values are derived from `tauri.conf.json` and Tauri's documented rules (tauri-utils 2.11.0, tauri-codegen 2.8.0), not read from a built bundle.
- No real FLUX or Kelex data, keychain or browser profile was opened.

## Summary

| # | Item | Verdict | In one line |
| --- | --- | --- | --- |
| 1 | GitHub repository name | **Verified** | `0xakikp/flux`, public; the old name redirects (API 301 and web 301) |
| 2 | Git remote | **Verified** | `origin git@github.com:0xakikp/flux.git`; branches track `origin` |
| 3a | Application icon | **Verified** | Every size in `.icns`, `.ico` and the PNGs shows the Lanes mark; no Kelex image is left |
| 3b | Wordmark | **Verified** | `brand.tsx`, the popup and the lockups use the canonical paths from `brand/source` |
| 4 | Desktop application | **Verified**, display name open | FLUX everywhere in the configuration and menus; bundle name "FLUX Desktop" is an owner decision; identifier kept on purpose and documented |
| 5 | Browser extension | **Verified** | "FLUX Capture" 3.0.0, FLUX icons, no Kelex in any visible string; ID not fixed (owner decision) |
| 6 | CLI and compatibility aliases | **Verified after a fix** | All five names work; `KELEX_*` and `.kelex` work; a CLI-started engine went to port 3001 (fixed) |
| 7 | Installer | **Partial** | DMG and NSIS art is FLUX but not wired in; the installer publisher would read `kelex` |
| 8 | README and package metadata | **Verified**, with gaps | FLUX names and URLs everywhere; root lockfile had a stale `flux` bin (fixed); no LICENSE file |
| 9 | Upgrade behaviour | **Verified in tests**; packaged upgrade not run | A whole Kelex 2.3 home keeps working in place; storage keys and identifier unchanged |
| 10 | CLI naming | **Documented** | [`CLI_NAMING.md`](../CLI_NAMING.md) |
| 11 | Docs | **Updated** | This page, `CLI_NAMING.md`, the brand documents, feature matrix and known issues |

## GitHub repository

| Check | How | Evidence | Verdict |
| --- | --- | --- | --- |
| Name and visibility | `curl https://api.github.com/repos/0xakikp/flux` | HTTP 200: `full_name` `0xakikp/flux`, `visibility` public, repository id 1254605950, default branch `main`, description "FLUX — Control the flow. A desktop app for downloads, torrents, media processing and local automation." | Verified |
| Old name redirects | `curl https://api.github.com/repos/0xakikp/kelex-download-engine`, then the `Location` | HTTP 301 to `/repositories/1254605950`, which is `0xakikp/flux`; `https://github.com/0xakikp/kelex-download-engine` answers 301 to `https://github.com/0xakikp/flux` | Verified |
| Published branches | `GET /repos/0xakikp/flux/branches` | `feat/kelex-next` at `b63018f`, `main` at `359679e` | Verified |
| Licence shown by GitHub | Same API answer; `raw.githubusercontent.com/…/main/LICENSE` | `license: null`; no LICENSE file (404). The README says "MIT" | Gap: owner decision |
| Homepage, topics, social preview | Same API answer | No homepage, no topics. The social preview image cannot be read through the API (`brand/export/social-preview.png` is ready; the owner said not to upload it yet) | Not verified |

## Git remote

| Check | How | Evidence | Verdict |
| --- | --- | --- | --- |
| Remote URL | `git remote -v` | `origin git@github.com:0xakikp/flux.git` for fetch and push | Verified |
| Tracking | `git branch -vv`, `git config --get-regexp '^branch\.'` | `feat/kelex-next` → `origin/feat/kelex-next`, `main` → `origin/main` | Verified |
| Names that still say Kelex | Same | The branch `feat/kelex-next` and the local folder `kelex-download-engine`. Both are process names, not product names: `AGENTS.md` fixes the branch, and renaming the folder changes the unpacked extension's ID ([`design/EXTENSION_IDENTITY.md`](../design/EXTENSION_IDENTITY.md)) | Intentional; owner decision |

## Application icon and wordmark

| Check | How | Evidence | Verdict |
| --- | --- | --- | --- |
| No Kelex artwork left | Compared every tracked image with its blob in `359679e` (Kelex 2.3.5) | All 13 images from 2.3.5 that remain were replaced (desktop icons, extension icons, favicon); 4 were deleted (`frontend/public/icons.svg`, `frontend/src/assets/hero.png`, `react.svg`, `vite.svg`). None is unchanged | Verified |
| macOS icon | `iconutil -c iconset icon.icns`, rendered | 10 images: 16, 32, 128, 256, 512 at 1× and 2×; all the dark tile with the white outer lane and Flux Blue inner lane | Verified |
| Windows icon | Read the `.ico` directory, extracted each entry, rendered | 7 PNG entries: 16, 24, 32, 48, 64, 128, 256; all the Lanes mark | Verified |
| PNG set | `sips`, rendered | `32x32.png` 32², `128x128.png` 128², `128x128@2x.png` 256², `icon.png` 512², `source.svg`; all the mark. `tauri.conf.json` lists 32, 128, 128@2x, `icon.icns` and `icon.ico` | Verified |
| Tray images | Same | `trayTemplate.png` 18², `@2x` 36² (black, for macOS tinting), `tray-32.png` (white). The app has no tray yet | Assets only |
| Extension icons | Same | `icon16`, `icon32`, `icon48`, `icon128`, `icon512` and `icon.svg`; all the small-tile mark | Verified |
| Favicon | Rendered `frontend/public/favicon.svg` | The small-tile mark | Verified |
| Wordmark in the app | Compared `frontend/src/brand.tsx` with `brand/source/wordmark.svg` and `symbol.svg` | The six letter paths and both lane paths are identical | Verified |
| Same mark elsewhere | Searched for the outer lane's path | Present in `frontend/index.html` (startup), `extension/popup.html` (mark and wordmark), `extension/review.html`, the desktop `source.svg`, `extension/icons/icon.svg` and the favicon | Verified |
| Lockups and social preview | Rendered `lockup-dark.svg`, `lockup-light.svg`, `wordmark-black.svg`, `brand/export/social-preview.png` | "FLUX" in the path wordmark beside the mark; the preview adds "Control the flow." | Verified |
| About screen | Read `frontend/src/About.tsx` | Title "About FLUX", `FluxMark` and `FluxWordmark`, "Control the flow.", the build's version, the engine's component versions, a link to `github.com/0xakikp/flux`, "Formerly Kelex". Direction D's About (`explore/DialogsD.tsx`) says the same | Verified in source; not looked at in the app this pass |

## Desktop application

| Check | How | Evidence | Verdict |
| --- | --- | --- | --- |
| `productName` | `tauri.conf.json` | `"FLUX Desktop"` → `FLUX Desktop.app`. `FLUX.app` would be the same file as f.lux's `Flux.app` on a case-insensitive volume | Verified |
| `mainBinaryName` | Same | Not set, so the executable is Cargo's binary, `flux-desktop` (`Contents/MacOS/flux-desktop`, the path `desktop/test/engine-lifecycle.test.mjs` runs). The sidecar is `flux-engine` | Verified |
| Window title | Same | `"FLUX"` (hidden by the overlay title bar) | Verified |
| Identifier | Same | `com.kelex.downloadengine`, kept on purpose for upgrades. Documented in [`BRAND_MIGRATION.md`](../BRAND_MIGRATION.md#why-the-bundle-identifier-stays), [`DESIGN_DECISIONS.md`](../DESIGN_DECISIONS.md) D-09, `ARCHITECTURE.md`, `FEATURE_MATRIX.md` and the README's log path | Verified |
| Info.plist the configuration produces | Tauri's rules for `productName`, `identifier`, `version` and `category`; there is no `Info.plist` override in `src-tauri` | `CFBundleName` and `CFBundleDisplayName` "FLUX Desktop", `CFBundleIdentifier` `com.kelex.downloadengine`, `CFBundleExecutable` `flux-desktop`, `CFBundleShortVersionString` and `CFBundleVersion` 3.0.0, `CFBundleIconFile` from `icon.icns`, category Utility. Debug builds embed `CFBundleName` "FLUX Desktop" and no identifier | Verified from configuration; no bundle built |
| Bold app menu, Dock, Cmd-Tab | Same | Show "FLUX Desktop" (the bundle name), while the menu items say FLUX. `bundle.macOS.bundleName: "FLUX"` would set only `CFBundleName` and keep the file name | **Owner decision**, not changed |
| Menu labels | `desktop/src-tauri/src/menu.rs` | App submenu "FLUX": "About FLUX", "Settings…", "Browser Extension…", "Hide FLUX", "Quit FLUX"; View has "FLUX Command…"; Help has "FLUX on GitHub" (`https://github.com/0xakikp/flux`) and "Report an Issue" (`…/flux/issues`). The menu event is `flux-menu` | Verified |
| Shell messages | `main.rs` | Every user-facing string says FLUX or FLUX Engine; "Kelex" appears only in comments and the compatibility paths | Verified |
| Cargo metadata | `Cargo.toml` | `flux-desktop` 3.0.0, "FLUX desktop app"; no `authors`, `license` or `repository` | Verified (see installer publisher) |
| Keychain service name | `vault.rs` | `FLUX site login` (debug builds: "… (development build)"); behind the `keychain` feature, not in release builds | Verified |
| Installed app on this machine | `/Applications` listing and one `Info.plist` only; nothing launched | No `FLUX Desktop.app` is installed, so no built bundle was compared. An app named `Kelex.app` need not be Kelex 2.x, since any app can use the name; the upgrade steps now say to check its identifier before moving it to the Trash | Finding; doc fixed |

## Browser extension

| Check | How | Evidence | Verdict |
| --- | --- | --- | --- |
| Manifest | `extension/manifest.json` | `name` "FLUX Capture", `description` "Send files, videos and detected streams from Brave, Chrome or Edge to FLUX.", `version` 3.0.0, `action.default_title` "FLUX Capture", icons 16, 32, 48, 128 (and 16, 32 for the action). No `short_name`, which is optional: Chrome uses `name`, which is 12 characters | Verified |
| Popup | `popup.html` | `<title>FLUX Capture</title>`, mark and wordmark (canonical paths), "FLUX is not running", "Connect to FLUX", "Download with FLUX", "FLUX Capture <version>" | Verified |
| Review page | `review.html` | `<title>New download · FLUX</title>`, the mark | Verified |
| Other visible strings | Searched every extension file | Context menus "Download with FLUX" and "Send page to FLUX" (ids `flux-link`, `flux-page`); notifications default to "FLUX". "Kelex" appears only in two comments and the handshake check that accepts `service: "kelex"` | Verified |
| Upgrade from the Kelex-named extension | `background.js`, `engine.js` | Old menu items are removed and recreated; engines answering `kelex` or `flux` are accepted (`extension-handoff.test.mjs`) | Verified |
| Fixed extension ID | — | Not fixed; [`design/EXTENSION_IDENTITY.md`](../design/EXTENSION_IDENTITY.md) | Owner decision |

The extension was not run in a browser in this pass; [`EXTENSION.md`](EXTENSION.md) records the last scratch-Chrome run.

## CLI and compatibility aliases

All runs used a scratch `HOME` and `DOWNLOAD_DIR`, `FLUX_ISOLATED=1`, and an engine on port 3621 started for the purpose.

| Check | How | Evidence | Verdict |
| --- | --- | --- | --- |
| `bin` entries | Every `package.json` and lockfile | Engine: `flx`, `fluxctrl`, `kelex`, `kelex-cli`, `kelexd-cli`. Root: `flx`, `fluxctrl`, `kelex` (2.x's root had only `kelex`). No bare `flux` anywhere, after the lockfile fix | Verified |
| Version | `<name> --version` for all five | `3.0.0` each | Verified |
| Help | `--help` | `flx` → `Usage: flx [options] [command]`; `fluxctrl` → `Usage: fluxctrl …`; the three `kelex` names → `Usage: flx …`. The root `./kelex` wrapper script (from 2.x) runs the same CLI | Verified |
| Rename notice | The same commands under a pseudo-terminal (`script`) | `Kelex is now FLUX. 'kelex' still works; the new command is 'flx'.` for `kelex`, `kelex-cli` and `kelexd-cli`; nothing for `flx` or `fluxctrl`; nothing when not on a terminal | Verified |
| Commands against the engine | `flx config`, `flx list` | Backend URL `http://127.0.0.1:3621`, the scratch download folder, "No downloads in queue. Add one with: flx download <url>" | Verified |
| `KELEX_PORT` alone | `kelex config` with only `KELEX_PORT=3621` | Backend URL on 3621 | Verified |
| `FLUX_PORT` beats `KELEX_PORT` | `FLUX_PORT=3621 KELEX_PORT=3999 flx config` | 3621 | Verified |
| `KELEX_TOKEN` alone | `kelex-cli list` with an empty `HOME` and only `KELEX_TOKEN` | Listed the queue | Verified |
| Wrong token | `KELEX_TOKEN=deadbeef` | Refused: "Port 3621 is answered by a program that could not prove it is your FLUX Engine, so nothing was sent." | Verified |
| Legacy PID file | Wrote the PID of a scratch `sleep` to `backend/.kelex-backend.pid`, ran `kelex server stop` | The process stopped and the file was removed | Verified |
| **Port of an engine the CLI starts** | Ran the CLI with no engine running and `child_process.spawn` replaced by a recorder (nothing started) | **Before the fix:** `FLUX_PORT=3621 flx list` and `KELEX_PORT=3621 kelex list` would start the engine with `FLUX_PORT=3001` (the `--port` option's default overwrote it, and the 3.0 engine reads `FLUX_PORT` first) and then wait on 3621; `--port 3621` was ignored for connecting. **After:** `FLUX_PORT` and `PORT` both 3621 in all three cases | **Fixed**; test 8 in `brand-migration.test.mjs` failed before |
| Environment fallback | `backend/src/utils/brand.ts` `env()`, `utils/settings.ts`, `main.rs`, the CLI client | `FLUX_<name>` then `KELEX_<name>` for every variable 2.x read (`DEFAULT_BROWSER`, `DESKTOP_PIPE`, `HOST`, `MAX_RETRIES`, `MAX_UPLOAD`, `PORT`, `SEED_TIME`, `TOR_DEFAULT`, `TOR_PROXY`) and the new ones; `VITE_FLUX_*` then `VITE_KELEX_*` in the interface. The engine reads `FLUX_PORT` then `PORT`; 2.x's engine read only `PORT` | Verified (tests 4 and 6, `settings.test.mjs`, `transfers.test.mjs`) |
| Folder resolution | `brand.ts`, mirrored in `main.rs` | Download folder: `FLUX_DOWNLOAD_DIR`, `DOWNLOAD_DIR`, an existing `~/kelex-downloads` (if `~/flux-downloads` does not exist), else `~/flux-downloads`. State: `<downloads>/.flux`, or an existing `.kelex` used in place. Tools and token: `~/.flux`, or `~/.kelex` if only it exists | Verified (tests 1–3, 6); the shell's mirror is read, not unit-tested |

## Installer

Read from the configuration only; no DMG or installer was built.

| Check | How | Evidence | Verdict |
| --- | --- | --- | --- |
| Targets and names | `bundle.targets: "all"`, `productName` | `FLUX Desktop_3.0.0_<arch>.dmg` and `FLUX Desktop.app`; on Windows `FLUX Desktop_3.0.0_x64-setup.exe` (NSIS) and an MSI; on Linux a `flux-desktop` deb and rpm and an AppImage | FLUX |
| DMG look | `bundle.macOS` | Only `signingIdentity` and `entitlements`; no `dmg` block, so the DMG has Tauri's default window and no background | Art **not used** |
| NSIS look | `bundle.windows` | Not set, so no header or sidebar image | Art **not used** |
| The art itself | Rendered `installer/dmg-background.png` (660 × 400, `@2x` 1320 × 800), `nsis-header.bmp` (150 × 57) and `nsis-sidebar.bmp` (164 × 314) | FLUX mark and wordmark; the DMG art has an arrow for the app at (180, 210) and Applications at (480, 210), per `brand/scripts/geometry.mjs`. Tauri's default positions are (180, 170) and (480, 170) | FLUX |
| Publisher | `bundle.publisher`, Cargo `authors` | Neither is set. Tauri then takes the identifier's second part, so a Windows installer's Manufacturer and a Debian package's Maintainer would read **`kelex`** | **Leftover; owner decision** (the publisher's name) |
| Copyright | `bundle.copyright` | Not set | Owner decision |
| Windows upgrade | `productName` | It names the install folder, the Start menu folder and the default MSI upgrade code, all of which changed with the rename. No Windows build has been made | Not verified |

To wire the art in, once someone can open a built DMG:

```json
"macOS": {
  "signingIdentity": "-",
  "entitlements": "Entitlements.plist",
  "dmg": {
    "background": "installer/dmg-background.png",
    "windowSize": { "width": 660, "height": 400 },
    "appPosition": { "x": 180, "y": 210 },
    "applicationFolderPosition": { "x": 480, "y": 210 }
  }
},
"windows": { "nsis": { "headerImage": "installer/nsis-header.bmp", "sidebarImage": "installer/nsis-sidebar.bmp" } }
```

## README and package metadata

| Check | How | Evidence | Verdict |
| --- | --- | --- | --- |
| README | Read in full | FLUX lockup, "Control the flow.", `flx`, FLUX Capture, `0xakikp/flux` links; "Kelex" only where it explains the rename, the kept log path, the old folders and variables. Now links [`CLI_NAMING.md`](../CLI_NAMING.md) | Verified |
| Package names | Every `package.json` and `package-lock.json` | `flux-app`, `flux-engine`, `flux-desktop`, `flux-frontend`, all private, all 3.0.0, lockfile names match | Verified |
| Descriptions, repository, author | Same | Root and engine: FLUX descriptions, `https://github.com/0xakikp/flux.git`, author `0xakikp`, root homepage `https://github.com/0xakikp/flux`. Desktop and interface packages have no repository or author (private) | Verified |
| Root lockfile `bin` | `package-lock.json` | Declared `flux` and `kelex` while `package.json` declares `flx`, `fluxctrl`, `kelex` | **Fixed** (regenerated with `npm install --package-lock-only`; only the `bin` map changed) |
| Cargo | `Cargo.toml` | `flux-desktop`, "FLUX desktop app" | Verified |
| LICENSE and NOTICE | Searched the tree | No LICENSE or NOTICE file; the README ends "MIT — House of Aki Kp", and GitHub detects no licence. `extension/fonts/OFL.txt` covers the bundled Geist fonts | **Gap; owner decision** |
| Doc titles | First line of every Markdown file | All FLUX or neutral, except history documents that keep the name they reviewed: `SECURITY_REVIEW.md` ("KELEX Security Review"), `audit/ENGINE_AUDIT.md`, `audit/FEATURE_INVENTORY.md`, `audit/FRONTEND_AUDIT.md`. `frontend/README.md` is Vite's template text | Intentional; the template is unclear |

### Every remaining "kelex"

`git grep -i kelex` found 62 tracked files at `b63018f`. Each hit falls in one of these groups.

| Group | Where | Class |
| --- | --- | --- |
| Bundle identifier `com.kelex.downloadengine` and its log path | `tauri.conf.json`, README, docs | Intentional compatibility |
| Folders `~/kelex-downloads`, `.kelex`, `~/.kelex`, partial prefix `.kelex-`, `.kelex-backend.pid` | `utils/brand.ts`, `utils/isolation.ts`, `cli/client.ts`, `main.rs`, `dev_profile.rs`, `install.sh`, `uninstall.sh`, tests | Intentional compatibility |
| `KELEX_*` and `VITE_KELEX_*` variables | `brand.ts`, `settings.ts`, `isolation.ts`, `main.rs`, `dev_profile.rs`, `frontend/src/api.ts`, `demo.ts`, `scripts/run-tests.mjs`, tests | Intentional compatibility |
| Storage keys `kelex.workspace.v1`, `kelex.workspace.v2`, `kelex.activityPane`, `kelex.queue.columns.v1`, `kelex.theme` | `layout-model.ts`, `theme.ts`, `index.html`, tests | Intentional compatibility |
| `/health` `service: "kelex"` and the clients that accept it | `backend/src/index.ts`, `extension/engine.js`, `main.rs`, `uninstall.sh` | Intentional compatibility (planned to change after one release) |
| CLI names `kelex`, `kelex-cli`, `kelexd-cli`, the rename notice, the root `./kelex` script | `package.json`, `backend/package.json`, lockfiles, `cli/index.ts`, `install.sh`, `uninstall.sh` | Intentional compatibility |
| Docker volume `/opt/kelex-downloads` | `backend/Dockerfile` (commented: existing mounts keep their data) | Intentional compatibility |
| "Formerly Kelex" | `About.tsx`, `explore/DialogsD.tsx` | Intentional |
| History and records | `SECURITY_REVIEW.md`, `docs/audit/*`, `INCIDENT_2026-12-24.md`, `BRAND_*`, `KNOWN_ISSUES.md` (fixed items), `verification/*`, `RELEASE_CHECKLIST.md` (upgrade from 2.3.5), `FEATURE_MATRIX.md`, `TEST_REPORT.md` | Intentional |
| Branch `feat/kelex-next`, review folder `design/review/kelex-next/` | `AGENTS.md`, handoff, status, roadmap, matrix | Process names; owner decision |
| Root lockfile `bin` with a bare `flux` | `package-lock.json` | **Leftover, fixed** |
| Installer publisher derived from the identifier | (implicit: `bundle.publisher` unset) | **Leftover, owner decision** |
| `VITE_KELEX_API` in the development snippet | `AGENTS.md`, `SESSION_HANDOFF.md` | Works (fallback); `VITE_FLUX_API` is the current name. Unclear, left for the owner (`AGENTS.md` is the binding rules file) |

No user-visible string in the app, the extension or the CLI says Kelex outside "Formerly Kelex" and the CLI's rename notice.

## Upgrade behaviour

| Check | How | Evidence | Verdict |
| --- | --- | --- | --- |
| A whole Kelex 2.3 home works in place | New test 6 in `brand-migration.test.mjs`: synthetic `~/.kelex/bin` and `~/kelex-downloads/.kelex` (2.3.5 state shape without a version, a completed and a paused video transfer, a `.kelex-` partial file, credentials), engine started with only `HOME` and plain `PORT` | Download folder `~/kelex-downloads`; token created in `~/.kelex/engine-token` (0600); queue, limits and credentials listed; `kelex list` with only `KELEX_PORT` shows both transfers; `KELEX_MAX_RETRIES` fixes its setting; no `~/.flux`, `~/flux-downloads` or `~/kelex-downloads/.flux` created; partial file untouched. Fails if `toolsHome()` or `stateDir()` stop honouring `.kelex` (checked by breaking each in the build) | Verified |
| Stored settings kept | Same test: a setting saved through FLUX, then a restart | Written into `.kelex/state.json` beside the 2.x fields (`speedLimitBps` kept), read back after the restart | Verified |
| Older state files | `settings.test.mjs` | A version 1 file keeps its queue and limits and gains defaults | Verified (existing) |
| Workspace layout and theme | `frontend/test/layout-model.test.ts`, `theme.ts`, `index.html` | `flux.workspace.v2` falls back to `kelex.workspace.v2`, migrates `kelex.workspace.v1` keeping every customised value, and the pre-2.x keys; theme `flux.theme` then `kelex.theme`; old keys are left for a rollback | Verified (existing) |
| WebKit localStorage | Identifier in `tauri.conf.json`; WebKit keys storage by identifier (`~/Library/WebKit/<identifier>`, measured for test identifiers in [`NATIVE_DESKTOP.md`](NATIVE_DESKTOP.md)) | The identifier is unchanged, so the installed app's storage location is unchanged | Verified from configuration; a packaged upgrade was not run |
| Keychain service | `vault.rs`, [`design/CREDENTIAL_STORE.md`](../design/CREDENTIAL_STORE.md) | The service name `FLUX site login` does not depend on the identifier. Kelex 2.x kept no Keychain items (site logins were in `.kelex/credentials.json`, which stays in place), so nothing needs carrying over. Item access follows the code signature, which is ad hoc until Developer ID signing | Verified; not applicable to 2.x data |
| Extension handshake | `extension-handoff.test.mjs`; `brand-migration.test.mjs` test 5 | `kelex` and `flux` accepted, other services refused; `/health` still says `service: "kelex"` | Verified (existing) |
| Packaged upgrade over Kelex 2.3.5 | — | Not run; it needs a build and a person ([`RELEASE_CHECKLIST.md`](../RELEASE_CHECKLIST.md)) | Not verified |

## Fixed in this pass

1. **CLI-started engine on the wrong port** (`backend/src/cli/client.ts`, `cli/index.ts`). The `--port` option's default (`3001`) overwrote `FLUX_PORT` before every command, and the 3.0 engine reads `FLUX_PORT` before `PORT`. With no engine running, `FLUX_PORT=… flx` or `KELEX_PORT=… kelex` started the engine on 3001 (the installed app's port) and then waited on the other port. Kelex 2.x engines read only `PORT`, so this was a regression of the rename. `--port` and `--host` also never took effect. The options no longer have defaults, they now apply, and the engine gets the port under both names. Test 8 failed on the old build.
2. **Stale `flux` command in the root lockfile.** Regenerated; test 7 now fails if any manifest, lockfile or the installer's default list gains a bare `flux`.
3. **Docs:** `BRAND_IDENTITY.md` said `flux` is linked whenever no other `flux` exists (it is opt-in); `BRAND_AVAILABILITY.md` dated npm's `flx` to 2022 (last published 2014) and missed two third-party Homebrew taps with a `flx`; `BRAND_MIGRATION.md` said `state.json` is written as version 3 (it is 5) and told users to trash `Kelex.app` without checking which app it is.

## Owner decisions

1. Bundle display name: "FLUX Desktop" (now) or `bundleName: "FLUX"` for the menu, Dock and Cmd-Tab.
2. Installer publisher and copyright (`bundle.publisher`, `bundle.copyright`); until then installers say `kelex`.
3. Wire the DMG and NSIS art (snippet above) and check a built DMG on a machine where Finder windows may open.
4. Add a LICENSE file matching the README's "MIT", or change the README.
5. The extension ID, the local folder name and the branch name.
6. Windows upgrade path (MSI upgrade code) before any Windows release.
