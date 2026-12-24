# Native desktop verification

This page records what the packaged FLUX desktop app does on macOS when run as a real `.app`, not as the interface in a browser. The tests were run on 2026-12-24 on the owner's Mac (macOS 26.5, Apple silicon, two displays). The owner was using the Mac at the same time, so every step was set up to avoid disturbing them or their data. Some checks need a person at the window. They are listed as not verified, with the scripts that would run them.

The evidence is in `design/review/native/`, which git ignores. It holds window captures, one recording and the scratch run's engine log. Each row below names its file.

## Method

- **Build.** The app was built from the branch with `npx tauri build --bundles app --config '{"identifier":"com.flux.nativetest","productName":"FLUX Native Test"}'`, with `CARGO_TARGET_DIR` in a scratch folder. The scratch identifier keeps every macOS location the app touches apart from the installed FLUX (`com.kelex.downloadengine`). Nothing was installed or registered.
- **Isolation.** Each run started the app's executable directly with these settings:
  - `HOME` and `DOWNLOAD_DIR` in a scratch folder;
  - `FLUX_TOKEN` set;
  - `FLUX_ISOLATED=1`;
  - `PORT=3201`.

  Downloads came from a fixture server on `127.0.0.1:3299`. Its files were made with FFmpeg and `/dev/urandom`, and `/slow/` paths throttled each connection.
- **Driving the app.** A small Swift tool used the Accessibility API. It pressed menu items and in-page buttons (`AXPress`), read and set window frames, and sent keys to the app's process only (`CGEventPostToPid`).
  - Real mouse gestures (title-bar drag, double-click, resize) were posted in one batch. They ran only while the owner had been idle for at least two minutes, and only over the test window.
  - After that batch, the rule changed: no input is posted to the owner's session at all. That rule is why the drag-and-drop, playback and remaining keyboard checks are not verified.
- **Capture.** Only the test app's window was captured (`screencapture -l <window>`). The recording is made from those captures. The owner's screen was never captured.

## Results

**Status counts:** 24 Verified, 17 Not verified, 3 Failed. Of the three failures:
- the FLUX Command list is fixed and checked in the app;
- the ⌘N focus is fixed in code only;
- the network outage is open.

Status key:
- **Verified:** observed in the packaged app.
- **Not verified:** not observed; the reason is given.
- **Failed:** observed, and wrong.

### Window

| Check | Status | What was seen | Evidence |
|---|---|---|---|
| Drag by the title bar (the top bar's drag region) | Verified | A drag of +100, +50 moved the window exactly that far. Dragging back restored it. | `rec-titlebar-drag-resize.mp4` |
| Double-click the title bar | Verified | The window zoomed from 1280×820 to 1920×984, which fills the display below the menu bar. Restoring with a second double-click was not tested: the second click landed below the moved title bar. | `31-titlebar-double-click-zoom.png` |
| Resize from the corner | Verified | A drag of −200, −150 gave exactly 1080×670. | `32-resized-1080x670.png` |
| Minimum size | Verified | Dragging further stopped at 900×600 (`minWidth`, `minHeight`). | `33-minimum-size.png`, `33b-900x600.png` |
| Traffic-light position | Verified | The buttons sit at x+11, +34 and +57 and y+11, and are 16 px. Their centres are 1–1.5 px above the centre line of the 41 px top bar. The FLUX mark starts 3–4 px after the zoom button, which is tight. | `01-window-downloads.png` |
| Green button | Verified | The window entered full screen (1920×1080) and left it again (1280×820). A capture 1.2 s after entry shows the title-bar strip, with its traffic lights, over the top bar. Whether that strip goes away once the animation ends was not checked (see "Full screen, settled" below). | `35-zoom-button.png` |
| Yellow button | Verified | The window minimised, then restored. | batch 2 log |
| Download while minimised | Verified | `long2.bin` went from 2 % to 14 % in 25 s while minimised, still downloading. | `34-restored-after-minimise.png` |
| Full screen, settled | Not verified | Needs a person at the window. | none |

### Menus

| Check | Status | What was seen | Evidence |
|---|---|---|---|
| Menu bar contents and state | Verified | The menus are FLUX, File, Edit, View, Transfers, Window and Help. Pause All, Resume All and Retry Failed were disabled with nothing to act on. Open and Show in Finder were enabled for a completed transfer. The View check marks matched the interface. | AX menu listing during the run (not kept: the system's Apple menu in it lists the owner's recent items) |
| FLUX › About FLUX | Verified | The real versions were shown: engine 3.0.0, aria2 1.37.0, yt-dlp 2026.07.04, FFmpeg 9.0.1, Node 22.23.1. | `04-menu-about.png`, `04b-about-after-escape.png` |
| FLUX › Settings… | Verified | Settings opened, and the View check marks cleared. | `05-menu-settings.png` |
| FLUX › Browser Extension… | Verified | | `07-menu-browser-extension.png` |
| File › New Download… | Verified | | `08-menu-new-download.png` |
| Edit › Find | Verified | The search field took focus. | `09-menu-find.png` |
| View › Downloads, View › Media Studio | Verified | The check mark moved between them. | `06-menu-downloads-back.png`, `10-menu-media-studio.png` |
| View › FLUX Command… | Failed, then fixed | The palette opened with an empty list in WebKit (fixed, see below). | `11-menu-command.png` (before), `21-palette-cmd-k.png` (after) |
| View › Speed Graphs | Verified | The panel opened, and the check mark updated. | `03-menu-view-speed-graphs.png` |
| Menus while a dialog or the palette is open | Verified | FLUX's own items were disabled. Select All and the system Edit items stayed enabled. | AX menu listing |
| FLUX › Quit FLUX, with a transfer running | Verified | The app, engine, aria2c and its shell all exited, and port 3201 was freed. The engine logged "Shutting down FLUX Engine". | `engine-scratch-run.log` |
| These items: Open, Show in Finder, Close Window, Close All, Inspector, Theme, Density, Appearance and Layout…, the Transfers items, Window › Minimize, Window › Zoom, Hide, Quit and Keep Windows, Toggle Full Screen, Edit › Undo, Edit › Redo | Not verified | Not pressed before input to the owner's session stopped. Cut, Copy and Paste were left alone so the owner's clipboard was never overwritten. | none |
| Help › FLUX on GitHub, Help › Report an Issue | Not verified | Not pressed: they open the owner's browser. | none |
| FLUX › Services | Not verified | Not pressed: these are system services, and they include Keychain. | none |

### Files, drag and drop, media

| Check | Status | What was seen | Evidence |
|---|---|---|---|
| File picker (Media Studio, New download › Torrent file) | Not verified | Needs a person at the window. The panel also lists the owner's folders, so it should not be captured. By the code, wry 0.58 opens an `NSOpenPanel` and ignores the input's `accept` list, so the panel offers every file type. | none |
| Drop a `.torrent` from Finder onto Downloads | Not verified | Needs a person at the window. | none |
| Drop a link from a browser | Not verified | Needs a person at the window. | none |
| Drop a media file onto Downloads, and onto Media Studio | Not verified | Needs a person at the window. | none |
| Video and audio playback in Media Studio | Not verified | Needs a person at the window. | none |
| Show in Finder (⌥⌘R), Open (⌘O) on a PDF, Open refused for a script | Not verified | Needs a person at the window. By the code, `.sh` and executable files are refused before `open` runs. | none |

### Keyboard

| Check | Status | What was seen | Evidence |
|---|---|---|---|
| ⌘K | Verified | The palette opened with its full list (after the fix). | `21-palette-cmd-k.png` |
| Esc in the palette | Verified | The palette closed, and focus went back to the list. | `21b-palette-escape-closes.png` |
| ⌘N | Failed, then fixed in code | The dialog opened with focus on Close, not in the link field. The fix is in `Dialogs.tsx` but has not been run in the app. | `22-cmd-n-new-download.png` |
| ⌘, | Verified | | `23-cmd-comma-settings.png` |
| ⌘2, ⌘1 | Verified | | `24-cmd-2-media-studio.png`, `25-cmd-1-downloads.png` |
| ⌘F | Verified | | `26-cmd-f-search-focused.png` |
| ⌘A, then Esc | Verified | All four rows were selected, and the bulk toolbar appeared. The first Esc closed the inspector, by design, and kept the selection. | `29-cmd-a-select-all.png`, `29b-escape-leaves-selection.png` |
| ↑, ↓, ⇧↓ on rows | Not verified | The test focused the "All" tab instead of a row. | `27-arrow-down.png`, `28-shift-down-extends.png` |
| Space (pause or resume a row) | Not verified | The test could not put focus on a row. | none |
| ⌘⌫ | Not verified | No confirmation appeared, but focus was in the inspector, not on a row. So whether this is a defect is not known. | `30-cmd-backspace-asks.png` |
| ⌥⌘R, ⌘O, ⌘W, ⌘M, ⌘H, ⌃⌘F | Not verified | Needs a person at the window. | none |

### Engine, lifecycle, background

| Check | Status | What was seen | Evidence |
|---|---|---|---|
| Engine crash: `kill -9` of the app's own engine | Verified | The app started a new engine on its own: the log shows a second "Server listening". The interface stayed "Engine online". | `12-engine-killed-3s.png`, `13-engine-killed-15s.png`, `engine-scratch-run.log` |
| Sleep, approximated: SIGSTOP for 60 s, then SIGCONT | Verified | The app, engine, aria2c and fixture server were stopped. After SIGCONT the transfer continued from 7 % to 15 % within 15 s, at about 194 KB/s, with no error. | `14-sleep-before.png`, `15-sleep-after-2s.png`, `16-sleep-after-15s.png` |
| Network outage of 40 s (fixture server stopped) | Failed | The transfer retried after 2, 4 and 8 s and was then marked as an error ("curl: (7) Failed to connect"). It did not resume when the server came back. Retry resumed it from the partial file (20 % → 23 %). Any outage longer than about 15 s, such as Wi-Fi rejoining after a real sleep, therefore needs a manual Retry. | `17-network-down-40s.png`, `18-network-restored.png` |
| Quit and relaunch | Verified | The queue was restored. The transfer that was running came back paused at 32 %; it was not resumed. | `20-relaunch-queue-restored.png` |
| Hidden app (⌘H) keeps downloading | Not verified | Needs a person at the window. | none |
| Close the window (red button, ⌘W) | Not verified | Needs a person at the window. By the code, nothing keeps the app open, so closing the window quits FLUX and stops downloads. | none |
| System notifications, Dock or tray | Not verified | Not implemented. There is no Notification API, notification plugin or tray in the code. Completion is shown as an in-app toast. | none |

### Data isolation

| Check | Status | What was seen | Evidence |
|---|---|---|---|
| Packaged app's data locations, with `HOME` overridden | Verified | See the table below. | measured during the runs |
| Debug build isolation | Verified | See "Debug builds use a development profile" below. | `dev-build-isolated-profile.png` |

### Rerunning the checks that are not verified

The scripts are in the verifying session's scratch folder (`scratchpad/native/tools/`), not in the repository. The session handoff gives their full path.

- `batch3.sh`: drag and drop from the `dragsrc` helper window (a torrent, a browser link and a media file onto Downloads), then a media file onto Media Studio and playback.
- `batch4.sh`:
  - ⌘N focus, and Edit › Undo and Edit › Redo;
  - arrows, Space and ⌘⌫ on rows;
  - Show in Finder, which captures or closes only a Finder window that holds nothing but the scratch folder;
  - Open on a PDF and on a script;
  - Window › Zoom and Window › Minimize;
  - downloading while hidden;
  - the file picker, which is cancelled through AX and not captured;
  - full screen, captured at 1.5, 4.5 and 8.5 s;
  - closing the window with a transfer running.
- `ax.swift` (the helper), `dragsrc.swift` (the drag source), `launch.sh`, `shot.sh` and `rec.sh`.

**These scripts post real keyboard and mouse input and bring the test window to the front.** Run them only with the owner's agreement, at a machine nobody is using. Before running them:
- rebuild the scratch app (its build was deleted);
- recreate the fixture files with `head -c 41943040 /dev/urandom > fixtures/files/long.bin`, and likewise for `big.bin`, `long2.bin` and `long3.bin`.

## Where a packaged app writes (measured)

`HOME` is not enough to isolate a macOS app:
- Tauri's path API and the engine follow `HOME`.
- AppKit and WebKit do not: `NSHomeDirectory()` and `~/Library` resolve from the user database even with `HOME` changed (checked with a Swift probe).

With `HOME` in a scratch folder, the scratch app created:

| Location | What | Follows `HOME`? |
|---|---|---|
| `<HOME>/Library/Logs/com.flux.nativetest/engine.log` | Engine log (Tauri `app_log_dir`) | Yes |
| `<DOWNLOAD_DIR>/.flux/` | Queue, credentials, RSS rules | Yes (`DOWNLOAD_DIR`) |
| `~/Library/WebKit/com.flux.nativetest/WebsiteData/` | Interface storage (local storage, IndexedDB) | **No** |
| `~/Library/Caches/com.flux.nativetest/WebKit/` | WebKit network cache, HSTS, alternative services | **No** |
| `$TMPDIR/com.flux.nativetest/WebKit/` | WebKit media cache | **No** |

None of these existed before the first launch. The runs did not create `~/Library/HTTPStorages/com.flux.nativetest`, `~/Library/Saved Application State/com.flux.nativetest.savedState` or `~/Library/Preferences/com.flux.nativetest.plist`.

The folders outside `HOME` were deleted after the runs. For the installed app, the same places are keyed by `com.kelex.downloadengine`, so any test build must use its own identifier.

**Debug builds** (`npm run tauri dev`) embed an Info.plist without a bundle identifier. WebKit therefore keys their storage by the executable's name: `~/Library/WebKit/flux-desktop/` and `$TMPDIR/flux-desktop/`. Every debug build on the machine shares these; the installed app does not.

Before this change, by the code, debug builds used the owner's real data:
- their engine log went to `~/Library/Logs/com.kelex.downloadengine/`, the installed app's log folder;
- their engine used the owner's real `HOME`, token, port 3001 and download folder.

This was not observed directly, to keep away from the owner's folders. A `tauri dev` running during this work had exactly that environment (`HOME=/Users/…`, `PORT=3001`). Debug builds now run on a development profile instead (below).

## Debug builds use a development profile

The code is in `desktop/src-tauri/src/dev_profile.rs`, which is compiled into debug builds only. Before anything else runs, the app sets these variables for itself and for the engine it starts:

| Variable | Value |
|---|---|
| `HOME` | `<profile>/home` (engine token, tools, Tauri logs) |
| `DOWNLOAD_DIR` | `<profile>/downloads` (`FLUX_DOWNLOAD_DIR` is removed, as it would take precedence) |
| `PORT` | `3311` unless `PORT` is set; the app also tries 3312 |
| `FLUX_ISOLATED` | `1` (the engine refuses the account's real folders) |

It also gives the window a WebView profile derived from the profile folder (`profile_identifier`, a WebKit data store on macOS 14 and later).

The profile folder is `FLUX_DEV_HOME`, or `desktop/.dev-profile` (git-ignored) if that is not set. The app refuses a profile that is the account's home or lies inside its `flux-downloads`, `kelex-downloads`, `.flux` or `.kelex` folder, and exits with a message. It reads the account's home from the user database, not from `HOME`.

**How it was checked.** A debug binary was started with a decoy `HOME` that held fake `kelex-downloads/.kelex/state.json`, `flux-downloads/.flux/state.json` and `.flux/engine-token` files. The result:
- the engine listened on 3311, with `HOME` and `DOWNLOAD_DIR` in the profile;
- the token and the log were written in the profile;
- the decoy folder was unchanged;
- WebKit stored its data in `~/Library/WebKit/<executable>/WebsiteDataStore/<profile uuid>/`;
- the window connected to the engine (`dev-build-isolated-profile.png`).

`cargo test` in `desktop/src-tauri` passes: 8 tests, 6 of them for the profile.

## Bugs found and fixed

1. **Debug builds ran on the owner's real data.** They used the real `HOME`, engine token, port 3001 and download folder, and the installed app's log folder. Fixed by the development profile above. Commit `6fb46a1`.
2. **FLUX Command showed an empty list in the desktop app.** `.palette-list` used `flex: 1`, a 0 basis, inside a column flexbox that has only `max-height`. WebKit collapses such a list to nothing; Chrome sizes it from its content, which is why browser reviews never showed the problem. The list now uses `flex: 1 1 auto` (`frontend/src/App.css`). Checked in the app: `11-menu-command.png` before, `21-palette-cmd-k.png` after.
3. **Dialogs opened with focus on Close.** React runs `autoFocus` while the `<dialog>` is still closed, when nothing in it can take focus. `showModal()` then focuses the first control, which is Close. The modal now focuses its `[data-autofocus]` element after `showModal()`. That element is the link field in New download and Cancel in the delete confirmation. Typecheck and lint pass. **Not yet checked in the app.**

## Open issues found

- **A network outage longer than about 15 s fails transfers.** The engine allows `maxRetries` (3) retries, 2, 4 and 8 s apart, then marks the transfer as an error. Nothing resumes it when the network returns. Worth considering: retry network errors until the network returns, or resume such transfers when it does. Setting the maximum retries to 10 already gives about 3.5 minutes.
- **Relaunch leaves transfers paused.** A transfer that was running when FLUX quit comes back paused.
- **Title bar spacing.** The FLUX mark starts 3–4 px after the zoom button, and the traffic-light centres are 1–1.5 px above the top bar's centre line.
- **App menu name.** The application menu is titled by `productName` ("FLUX Desktop"), while its items say "About FLUX", "Hide FLUX" and "Quit FLUX".
- **File pickers do not filter by type.** They offer every file type, because wry ignores `accept`.
- **No notifications or tray.** There are no system notifications, and no menu bar or tray presence.
- **Full screen, settled state unknown.** Whether the title-bar strip covers the top bar once full screen has settled is not known.
