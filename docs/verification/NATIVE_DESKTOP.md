# Native desktop verification

This page records what the packaged FLUX desktop app does on macOS when run as a real `.app`, not as the interface in a browser. The tests were run on 2026-12-24 and 2026-12-25 on the owner's Mac (macOS 26.5, Apple silicon, two displays). The owner was using the Mac at the same time, so every step was set up to avoid disturbing them or their data. Some checks need a person at the window. They are listed as not verified, with the scripts that would run them.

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
- the network outage is fixed in the engine (transfers wait for the network) and checked again in the Direction D review builds below, which recovered from an outage with a byte-identical file.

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
| Network outage of 40 s (fixture server stopped) | Failed | The transfer retried after 2, 4 and 8 s and was then marked as an error ("curl: (7) Failed to connect"). It did not resume when the server came back. Retry resumed it from the partial file (20 % → 23 %). Any outage longer than about 15 s, such as Wi-Fi rejoining after a real sleep, therefore needs a manual Retry. **Since fixed:** after their retries transfers now wait for the network and continue from the partial file; see [Direction D review builds](#direction-d-review-builds). | `17-network-down-40s.png`, `18-network-restored.png` |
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

## Direction D review builds

Run on 2026-12-24 to see Direction D in the real desktop window, and to check network recovery in the packaged app. Evidence: `design/review/kelex-next/d/native/` (git-ignored).

- **Builds.** Two review builds of `c61ad04` with the scratch identifier `com.flux.dreviewtest` ("FLUX D Review"), `CARGO_TARGET_DIR` in a scratch folder and `--bundles app`:
  - Flow: `VITE_FLUX_REVIEW=1 VITE_FLUX_REVIEW_DIRECTION=d`, the shipped window size (1280 × 820);
  - Table: the same plus `VITE_FLUX_REVIEW_PRESENTATION=table`, and `app.windows[0]` overridden to 1080 × 760 with its other fields kept. macOS opened it at 1074 × 837.
  - Both `Info.plist` files declare no document types and no URL schemes, so nothing was registered.
- **Isolation.** Each run launched the app with `open -g -n` (never brought to the front) and `--env` for a scratch `HOME` and `DOWNLOAD_DIR`, `FLUX_ISOLATED=1`, a random `FLUX_TOKEN` and port 3211. The engine's `Data folders` line named only the run's scratch folders, with `isolated: true` (`d-flow-data-folders.json`, `d-table-data-folders.json`). Before each launch the script refused to start if any macOS folder for the identifier already existed, or if the port was taken.
- **No input.** State was set only through the engine API, and only the app's own window was captured (`screencapture -l`, the window number from a read-only `CGWindowList` lookup). No input was posted, and no window was moved, raised or focused.
- **Sources.** The review fixture on 3199 (FFmpeg-made media and rate-limited files), a refused port (3198), a 404, and a restartable source on 3197 serving 24 MiB of pseudo-random bytes at 520 KB/s, whose control port takes it down and up.

| Check | Flow | Table | Evidence |
|---|---|---|---|
| D renders in WebKit: rail sidebar, Pulse, Flow groups or the table, the inspector | Verified | Verified | `d-flow-transfers.png`, `d-table-transfers.png` |
| The Pulse rate stays on one line (it wrapped in WebKit before `75da8c5`) | Verified | Verified | same |
| A source that goes away: after its retries the transfer shows "Waiting for network" with the next check's countdown, in its row and in Up next (Flow) or the Status column (Table) | Verified | Verified | `d-flow-waiting.png`, `d-table-waiting.png` |
| The source comes back: the transfer continues by itself, without Retry | Verified | Verified | `d-flow-recovery.mp4`, `d-table-recovery.mp4`, `d-*-recovered.png` |
| The resumed file is byte-identical to the source | Verified: sha256 `68af52d5…` both sides | Verified: same | `d-flow-integrity.txt`, `d-table-integrity.txt` |
| After the source returned, the transfer continued with range requests | Verified: 9 GETs, 8 at a later byte, 1 from byte 0 (aria2's first request) | Verified: same | same |
| Quitting the app (SIGTERM to its process) stops its engine | Verified | Verified | the port was free afterwards |

The single request from byte 0 after recovery was checked against a scratch engine on another port, sampling aria2's process IDs every half second. One aria2 process handled the file from recovery to the end, so two writers never shared it. It requested each 1 MiB segment from where it had stopped (409600 = 400 KiB into the first segment, 1409024 = 1 MiB + 352 KiB, and so on), then finished with the same sha256 (`recheck-aria2-processes.txt`).

**What the builds wrote outside the scratch home:** `~/Library/WebKit/com.flux.dreviewtest`, `~/Library/Caches/com.flux.dreviewtest`, and the identifier's folders in the per-user temporary and cache folders (`getconf DARWIN_USER_TEMP_DIR`, `DARWIN_USER_CACHE_DIR`). The script deleted all four after each run. `Application Support`, `Saved Application State`, `Preferences`, `HTTPStorages` and `Logs` for the identifier were checked absent afterwards.

Still not verified in these builds, for the same reason as above (a person at the window): drags, file pickers, playback, Open and Reveal. A relaunch with resume at launch on was not tried in the app.

## Release candidate (2026-12-25)

Run on 2026-12-25 against the release candidate (`4fe300e`), to check the consolidated Direction D interface, Media Studio, security, the engine's lifecycle and isolation in the real WebKit window. Evidence: `design/review/kelex-next/rc/native/` (git-ignored), with `probe/` and `rc-app/` for the two builds.

- **Builds.** Both were built with `npx tauri build --bundles app`, `CARGO_TARGET_DIR` in a scratch folder, and a scratch identifier. Both are ad-hoc signed and declare no document types or URL schemes.
  - **RC app** (`com.flux.rctest`, "FLUX RC Test"): the production interface as `npm run build` makes it.
  - **Probe app** (`com.flux.probetest`): the same interface with one extra script, `probe.js`. It was added to a scratch copy of `frontend/dist`, and the build used `beforeBuildCommand: ""`. The script drives Media Studio from inside the page and posts what it sees to a loopback report server. It never reached the repository or the RC app: the RC app sent no reports.
- **Isolation.** Each app was launched with `open -g -n`, so it never came to the front. Its `--env` set a scratch `HOME` and `DOWNLOAD_DIR`, `FLUX_ISOLATED=1` and port 3211. No `FLUX_TOKEN` was passed, so the release engine made its own token file, as an installed app does. Both engines logged a `Data folders` line naming only the run's scratch folders, with `isolated: true` (`data-folders.json`).
  - Before each launch, the run script refused any identifier other than `com.flux.*test`, refused if any macOS folder for the identifier already existed, and refused if the port was taken.
  - Afterwards it deleted `~/Library/WebKit/<id>`, `~/Library/Caches/<id>`, and the identifier's folders in `DARWIN_USER_TEMP_DIR` and `DARWIN_USER_CACHE_DIR`. It then checked that `HTTPStorages`, `Saved Application State`, `Preferences`, `Application Support` and `Logs` held nothing for either identifier.
- **No input to the desktop.** No mouse or keyboard event was posted to the macOS session, and no window was moved, raised or focused.
  - The probe used DOM events inside the app's own page: `click`, `keydown` and a `drop` carrying a `File`.
  - Only the test window was captured (`screencapture -l`).
  - The RC app was only observed, and set up through its engine's API.
- **Sources.** A loopback fixture server on 3299 served an FFmpeg-made 20 s clip (1280 × 720, 30 fps H.264 with an AAC tone), a second copy for the drop, and throttled files.

### Media Studio in the probe app

| Check | Result | Evidence |
|---|---|---|
| Opening a completed video loads it from the engine's file route (`http://127.0.0.1:3211/api/v1/files/stream/…`) under the app's Content Security Policy | Verified: `readyState` 4, 1280 × 720, 20 s, one audio track, first frame shown before Play | `probe-reports.jsonl` (`source-loaded`) |
| Playback with sound | Verified: unmuted `play()` advanced 2.906 s in 3 s, 54 frames presented, 0 dropped | `studio-play-unmuted.png`, `play-unmuted` |
| Frame step and one-second step | Verified: one frame = 0.0343 s, one second = 1.000 s | `trim` |
| Trim with I and O | Verified: the sliders read "0:05.00, frame 150" and "0:12.03, frame 361" | `trim` |
| Export (Web MP4, ⌘↩) | Verified: "clip - clip.mp4", H.264 1280 × 720 with AAC, 7.03 s (ffprobe) | `studio-export-1.png`, `exports.txt` |
| Cancel an export (Compact WebM of the whole file, Stop) | Verified: "Stopped · the partial file was removed"; no `.flux-export-*` file left | `studio-export-stop.png`, `exports.txt` |
| Retry the stopped export | Verified: clip.webm, VP9 1280 × 720 with Opus, 20.008 s, 9.9 MB | `studio-export-retry.png`, `exports.txt` |
| A file dropped on the stage | Verified: plays from its `blob:tauri://localhost/…` address, `readyState` 4, advanced 2.902 s, 57 frames presented, 0 dropped | `studio-drop-loaded.png`, `drop-loaded`, `drop-play-unmuted` |

The window was behind other windows the whole time, and WebKit paints an occluded window less often. About 18 frames a second were presented, from a 30 fps clip, with none dropped. Smoothness at the front is in the manual checklist. WebKit does not report decoded audio bytes, so sound was checked only as a track that loaded and played unmuted, not by ear.

### Security, lifecycle and the release interface (both apps)

| Check | Probe app | RC app | Evidence |
|---|---|---|---|
| 21 security checks: tokens, Host and Origin, an unpaired extension, symlinks and traversal, arbitrary export paths, Tor for a magnet, settings ranges, the modes of the token, state folder and state file, and no secret query or token on any command line or in the log | 21 / 21 | 21 / 21 | `security.txt` |
| The engine killed with SIGKILL is started again by the app | Verified: PID 37442 → 39465 | Verified: PID 29781 → 30256 | `engine-restart.txt`, `after-engine-restart.png` |
| Quitting the app (SIGTERM) stops its engine, and no process of the run is left | Verified | Verified | `quit.txt` |
| Downloads in D's Flow with the inspector, its preview, and the shared transfer actions (Open, Show in Finder, Copy link, Download again, Open in Media Studio, Remove) | — | Verified | `rc-app/downloads.png` |
| The RC app's bundle holds no probe or review code | — | Verified: no reports reached the server; the bundle checks in [`../TEST_REPORT.md`](../TEST_REPORT.md) | — |

### Found and fixed in this run

- **No first frame in WebKit.** A newly opened video showed an empty stage until Play: WebKit stopped at `readyState` 1 with `preload="metadata"`. The player now seeks once its metadata arrives, and the frame shows (`4fe300e`).
- **An interrupted `play()` switched the Studio to frames.** A refused `play()` (AbortError, NotAllowedError) was treated as a codec the window cannot play. Now only `NotSupportedError` is (`b4348eb`). Found in Chrome while preparing the probe, and checked in the app.

Still not verified in the app, because they need a person at the window: drags from Finder and a browser, file pickers, Open and Show in Finder, Hide and Close Window, row keyboard, full screen, ⌘N focus, and playback at the front. [`MANUAL_CHECKLIST.md`](MANUAL_CHECKLIST.md) covers them, on the debug build's own profile.

## Bugs found and fixed

1. **Debug builds ran on the owner's real data.** They used the real `HOME`, engine token, port 3001 and download folder, and the installed app's log folder. Fixed by the development profile above. Commit `6fb46a1`.
2. **FLUX Command showed an empty list in the desktop app.** `.palette-list` used `flex: 1`, a 0 basis, inside a column flexbox that has only `max-height`. WebKit collapses such a list to nothing; Chrome sizes it from its content, which is why browser reviews never showed the problem. The list now uses `flex: 1 1 auto` (`frontend/src/App.css`). Checked in the app: `11-menu-command.png` before, `21-palette-cmd-k.png` after.
3. **Dialogs opened with focus on Close.** React runs `autoFocus` while the `<dialog>` is still closed, when nothing in it can take focus. `showModal()` then focuses the first control, which is Close. The modal now focuses its `[data-autofocus]` element after `showModal()`. That element is the link field in New download and Cancel in the delete confirmation. Typecheck and lint pass. **Not yet checked in the app.**
4. **No first frame in WebKit; an interrupted `play()` switched the Studio to frames.** See [Release candidate](#release-candidate-2026-12-25). Commits `4fe300e`, `b4348eb`.

## Open issues found

- ~~A network outage longer than about 15 s fails transfers.~~ Fixed: after its retries a transfer waits for the network (5, 10, 20, 40 s, then every minute, up to 30 minutes by default) and continues from its partial file ([`design/NETWORK_RECOVERY.md`](../design/NETWORK_RECOVERY.md)). Checked in the packaged app below.
- **Relaunch leaves transfers paused** by default. Resuming them at launch is now a setting (`resumeOnLaunch`, off by default); a relaunch with it on was tested in the engine (`launch.test.mjs`), not in the packaged app.
- **Title bar spacing.** The FLUX mark starts 3–4 px after the zoom button, and the traffic-light centres are 1–1.5 px above the top bar's centre line.
- **App menu name.** The application menu is titled by `productName` ("FLUX Desktop"), while its items say "About FLUX", "Hide FLUX" and "Quit FLUX".
- **File pickers do not filter by type.** They offer every file type, because wry ignores `accept`.
- **No notifications or tray.** There are no system notifications, and no menu bar or tray presence.
- **Full screen, settled state unknown.** Whether the title-bar strip covers the top bar once full screen has settled is not known.
