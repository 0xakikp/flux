# KELEX → FLUX rebrand: verification

Checked on 2026-12-24 against `feat/kelex-next` at `333f3ef` plus this branch. Each row says how it was checked. "Not run" means the item was inspected in configuration or code only. No real user data, keychain or browser profile was used. Engines and the CLI ran with temporary homes on port 3701.

## Summary

The rename is complete everywhere a user sees a name, apart from four gaps:
- the bold macOS app menu title, Dock and Cmd-Tab show **"FLUX Desktop"** (the bundle name);
- the DMG and Windows installer art is in the repository but not used by the build;
- the menu bar and tray icon exist only as assets;
- the extension's ID is not fixed (see `docs/design/EXTENSION_IDENTITY.md`).

The legacy identifiers are deliberate and all still work.

## Repository

| Check | Result | Evidence |
| --- | --- | --- |
| Repository name | **Renamed** | `gh repo view 0xakikp/flux` → `0xakikp/flux`, public, description "FLUX — Control the flow. …" |
| Old URL | Redirects | `gh api repos/0xakikp/kelex-download-engine` answers with `full_name: 0xakikp/flux` |
| Git remote | Updated | `origin  git@github.com:0xakikp/flux.git` (fetch and push) |
| Package `repository` fields | Updated | root and `backend/package.json` point to `https://github.com/0xakikp/flux.git` |
| Local folder | Still `kelex-download-engine` | Kept on purpose: renaming it changes the unpacked extension's ID (re-pairing) and breaks running development processes. Owner decision. |

## Application

| Check | Result | Evidence |
| --- | --- | --- |
| Window title | FLUX | `tauri.conf.json` window `title: "FLUX"` (hidden by the overlay title bar) |
| Bundle name | `FLUX Desktop.app` | `productName: "FLUX Desktop"`. `FLUX.app` would clash with f.lux's `Flux.app` on case-insensitive volumes (BRAND_MIGRATION.md). |
| Menu bar | Items say FLUX | `menu.rs`: "About FLUX", "Hide FLUX", "Quit FLUX"; the app submenu is titled "FLUX" |
| **Bold app-menu title, Dock, Cmd-Tab** | **"FLUX Desktop"** (from configuration; not run) | macOS shows the bundle's `CFBundleName` there, not the submenu title, and Tauri sets it to `productName`. An `Info.plist` with `CFBundleName`/`CFBundleDisplayName` set to `FLUX` would show "FLUX" while the file stays `FLUX Desktop.app`. Not changed, because it is a naming decision: it makes FLUX and f.lux look alike in Spotlight. |
| About screen | FLUX | `About.tsx`: "About FLUX", version from the build, "FLUX Engine" version, link to `github.com/0xakikp/flux`, "Formerly Kelex" |
| Startup identity | FLUX | `index.html`: `<title>FLUX</title>`, theme chosen before first paint (`flux.theme`, falling back to `kelex.theme`), the FLUX mark as the boot image, and the window `backgroundColor: #000000` so there is no flash |
| App icons | FLUX Lanes mark | `desktop/src-tauri/icons/` (png, icns, ico) regenerated in `b3883cd`; viewed `128x128.png` |
| Dock icon in development builds | FLUX | `set_dock_icon()` in `main.rs` |
| Menu bar or tray icon | **Assets only** | `icons/tray/trayTemplate*.png` and `tray-32.png` exist; the app has no tray yet (roadmap) |
| Frontend favicon | FLUX | `frontend/public/favicon.svg` (`b3883cd`) |
| Installer (macOS DMG) | **Default look** | Named `FLUX Desktop_<version>_<arch>.dmg` from `productName`. `installer/dmg-background.png` (+@2x) exists, but `bundle.macOS.dmg` is not set, so the DMG has no background. Not built here: the DMG step opens Finder windows. |
| Installer (Windows NSIS) | **Default look**, not run | `installer/nsis-header.bmp` and `nsis-sidebar.bmp` exist; `bundle.windows.nsis` is not set. No Windows build was made. |
| Package metadata | FLUX | `flux-app`, `flux-engine`, `flux-frontend` and `flux-desktop` (all private, 3.0.0); Cargo `flux-desktop` 3.0.0 "FLUX desktop app"; `tauri.conf.json` 3.0.0, short description "Downloads, torrents, media processing and local automation" |
| User-visible "Kelex" strings | Only where intended | A scan of `frontend/src`, `backend/src`, `extension`, `desktop` and the install scripts, outside comments and `KELEX_` names, found only "Formerly Kelex" (About) and the CLI's rename notice |

## CLI

| Check | Result | Evidence |
| --- | --- | --- |
| `flx` | Works | `flx --version` → `3.0.0`; `--help` → `Usage: flx …` |
| `fluxctrl` | Works | `--help` → `Usage: fluxctrl …` |
| `kelex`, `kelex-cli`, `kelexd-cli` | Still work | `kelex --version` prints "Kelex is now FLUX. 'kelex' still works; the new command is 'flx'." then `3.0.0`, and the usage says `flx` |
| Bare `flux` | Not installed by default | Flux CD's command; `FLUX_LINK_FLUX=1 ./install.sh` adds it only if no other `flux` exists (`install.sh`, README) |
| Package `bin` | All five names | root `package.json` and `backend/package.json` |

All of these ran against a temporary HOME, which was still empty afterwards.

## Browser extension

| Check | Result | Evidence |
| --- | --- | --- |
| Name and description | FLUX Capture | `manifest.json`: name "FLUX Capture"; "Send files, videos and detected streams from Brave, Chrome or Edge to FLUX."; action title "FLUX Capture"; 3.0.0 |
| Icons | FLUX Lanes mark | `extension/icons/icon{16,32,48,128}.png` (`b3883cd`); viewed `icon128.png` |
| Popup | FLUX | `popup.html`: title "FLUX", brand "FLUX", "Connect to FLUX" |
| Upgrade from the Kelex-named extension | Handled | `background.js` replaces old context-menu items; health keeps `service: "kelex"` for installed extensions (test 5 below) |
| Fixed ID | Not fixed | Owner decision; see `docs/design/EXTENSION_IDENTITY.md` |

## Compatibility and data migration

| Check | Result | Evidence |
| --- | --- | --- |
| `FLUX_*` falls back to `KELEX_*` | Yes | `brand.ts` `env()`, `utils/settings.ts`; `main.rs` reads `FLUX_TOKEN` then `KELEX_TOKEN`. Test: "FLUX_ variables win and KELEX_ variables still work" |
| Existing `~/kelex-downloads` kept | Yes | Test: "the default download folder follows an existing ~/kelex-downloads, else ~/flux-downloads" (temporary homes) |
| Existing `.kelex/` state used in place | Yes | Test: "a Kelex download folder keeps its queue, credentials and RSS rules in place" |
| New installs use `.flux/` | Yes | Test: "a new download folder stores its state in .flux" |
| Bundle ID kept | `com.kelex.downloadengine` | Keeps WebView storage (layout, theme), logs and permissions (BRAND_MIGRATION.md) |
| Stored preferences | Read under both names | `flux.theme`, then `kelex.theme`; `kelex.activityPane` kept |
| Paused partial files | Old prefix kept | `partialPrefix = '.kelex-'` so transfers from 2.x resume |
| Token location | `~/.flux/engine-token`, or `~/.kelex/` | `main.rs` `token_path()` |

These tests passed in the full suite run with a temporary home: 94/94, including the 5 brand-migration tests.

## Gaps to decide or schedule

1. App-menu, Dock and Cmd-Tab name "FLUX Desktop" versus "FLUX" (an `Info.plist` change; owner decision).
2. Set `bundle.macOS.dmg.background` (and window/icon positions) and `bundle.windows.nsis.headerImage` and `sidebarImage` to the existing art, then build and check a DMG and an installer on a machine where Finder windows opening is acceptable.
3. A menu bar icon: the assets are ready; there is no tray feature yet.
4. The extension ID (see the design document).
