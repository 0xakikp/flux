# Manual checklist for a release build

These checks need a person at the window: drag and drop, the system file pickers, playback with sound, Open and Show in Finder, the window, the keyboard, sleep, and Chrome's permission dialog. Automated runs cannot do them without posting input into your session. [`NATIVE_DESKTOP.md`](NATIVE_DESKTOP.md) and [`EXTENSION.md`](EXTENSION.md) record what was verified without you.

It takes about 25 minutes. For each row, do what it says. Mark **✓** if what you see matches "Pass if", or **✗** with a note of what you saw. Anything else counts as a fail. Use **–** for a row you skip.

## Before you start

You test the release's own Apple silicon disk image, isolated from your FLUX. [`scripts/release-tools/try-isolated.sh`](../../scripts/release-tools/try-isolated.sh) does the following:
- copies the app out of the disk image and names the copy "FLUX Try" (`com.flux.trytest`), so its WebKit data, caches and window state are its own;
- keeps its queue, settings, logins and downloads in `~/flux-try`;
- runs its engine on port 3321.

Release builds do not use the Keychain, so the copy cannot see your logins. You can keep your FLUX running.

1. Download `FLUX-3.0.0-macOS-AppleSilicon.dmg` and `SHA256SUMS.txt` from the draft release, into the same folder.
2. In Terminal, check the download and start the copy:

   ```bash
   cd ~/Downloads && shasum -a 256 -c SHA256SUMS.txt --ignore-missing
   cd ~/kelex-download-engine
   scripts/release-tools/try-isolated.sh start ~/Downloads/FLUX-3.0.0-macOS-AppleSilicon.dmg
   ```

   **Pass if:**
   - `shasum` prints `FLUX-3.0.0-macOS-AppleSilicon.dmg: OK`;
   - the script prints `Release build: com.kelex.downloadengine 3.0.0`;
   - its `Engine:` line includes `"version":"3.0.0"`;
   - its `Folders:` line names only folders inside `~/flux-try`, with `"isolated":true`.

   Then a window titled FLUX opens.
3. **Make the test files.** They are synthetic, and everything is served from this Mac:

   ```bash
   mkdir -p ~/flux-check && cd ~/flux-check
   ffmpeg -f lavfi -i testsrc2=duration=20:size=1280x720:rate=30 -f lavfi -i sine=frequency=440:duration=20 \
     -c:v libx264 -pix_fmt yuv420p -c:a aac -shortest clip.mp4
   head -c 200000000 /dev/urandom > big.bin
   printf '#!/bin/sh\necho hi\n' > script.sh && chmod +x script.sh
   printf '<a href="big.bin">big.bin</a> · <a href="clip.mp4">clip.mp4</a>\n' > index.html
   python3 -m http.server 3398 --bind 127.0.0.1     # leave it running; Ctrl-C at the end
   ```

   Have any `.torrent` file at hand; a Linux distribution's will do. You will press Cancel, so nothing connects.
4. In FLUX Try, open **Settings › Speed** and set a download limit of 1 MB/s. `big.bin` then takes about three minutes, long enough for the window and sleep checks. This changes only FLUX Try's settings.

## 1. Basics

| # | Do | Pass if | Result |
|---|---|---|---|
| 1.1 | Open **FLUX › About FLUX** | It shows FLUX 3.0.0 and FLUX Engine 3.0.0. aria2, yt-dlp and FFmpeg each show a version, or "Not installed" if this Mac doesn't have them | |
| 1.2 | In About, choose **Source on GitHub** | Your browser opens `github.com/0xakikp/flux` | |
| 1.3 | Look in About and the FLUX menu for updates | Neither offers to check for updates. This build has no update key yet, and a control that cannot work would be a bug | |
| 1.4 | Copy `http://127.0.0.1:3398/big.bin`, press ⌘N, paste it with ⌘V, then press Add | The link is pasted into the field, and the transfer starts at about 1 MB/s | |

## 2. Drag and drop

| # | Do | Pass if | Result |
|---|---|---|---|
| 2.1 | Drag the `.torrent` file from Finder onto the Downloads window | A drop outline shows while you hover. New download opens with the torrent's name and files. Press Cancel | |
| 2.2 | Drag `clip.mp4` from Finder onto Downloads | Nothing is added. A notice says FLUX adds links and `.torrent` files, and points to Media Studio | |
| 2.3 | In your browser, open `http://127.0.0.1:3398` and drag the `clip.mp4` link onto Downloads | New download opens with that address. Press Add; it finishes within a few seconds | |
| 2.4 | Switch to Media Studio (⌘2) and drag `clip.mp4` from Finder onto it | The clip loads with its picture, duration, frame rate and waveform | |

## 3. File pickers

| # | Do | Pass if | Result |
|---|---|---|---|
| 3.1 | New download (⌘N) › Open a .torrent file; choose the file, then Cancel the dialog | The macOS open panel appears (it may list every file type), and Cancel leaves everything as it was | |
| 3.2 | Media Studio › Open file › `clip.mp4` | It loads as in 2.4 | |
| 3.3 | Open either panel and press Cancel | Nothing changes, and no error appears | |

## 4. Media Studio

| # | Do | Pass if | Result |
|---|---|---|---|
| 4.1 | Press Space with `clip.mp4` loaded | It plays with a 440 Hz tone, the clock and playhead move smoothly, and Space pauses it | |
| 4.2 | ← and →, then ⇧← and ⇧→ | It steps one frame back and forward, then one second | |
| 4.3 | At 0:05 press I; at 0:12 press O | The trim runs from 5 to 12 s, and Home and End jump to its ends | |
| 4.4 | Choose MP4 · H.264 and press ⌘↩ | The export shows progress, then a finished state with its size. Open as source plays a 7-second file | |
| 4.5 | Start another export and press its Stop button | It stops within a few seconds and shows as stopped, not failed. No partial file is left in `~/flux-try/downloads` | |
| 4.6 | Click the Play button, then press Space | Playback toggles once, not twice | |
| 4.7 | Look at the canvas and the waveform at full size and at 900×600 | Both are sharp, and nothing overlaps | |

## 5. Open, Show in Finder and the row menu

| # | Do | Pass if | Result |
|---|---|---|---|
| 5.1 | Right-click the finished `clip.mp4` row; then select a row and press ⇧F10 | Both times a menu opens at the row, with Open and Show in Finder among its actions | |
| 5.2 | Choose Show in Finder, then try ⌥⌘R on the row | Both show the file in `~/flux-try/downloads` in Finder | |
| 5.3 | Select the row and press ⌘O | The clip opens in your default player | |
| 5.4 | Download `http://127.0.0.1:3398/script.sh`. Look for Open in the File menu, the row menu and the inspector, then press ⌘O | Open is never offered, only Show in Finder. ⌘O does nothing, and the script never runs | |

## 6. Window, Dock and quitting

Keep `big.bin` running for this section. If it already finished, remove it and add it again.

| # | Do | Pass if | Result |
|---|---|---|---|
| 6.1 | Drag the window by its top bar, then double-click the top bar twice | It moves, zooms, then restores | |
| 6.2 | Resize from a corner as small as it goes | It stops at 900×600, and nothing is cut off or overlapping: the sidebar, the list, the inspector, Settings and Media Studio | |
| 6.3 | Press the green button, wait 10 s, then leave full screen | The traffic lights go away once full screen settles, and come back when you leave it | |
| 6.4 | Close the window (red button or ⌘W), wait 20 s, and run `curl -s localhost:3321/health` | The window goes away, but FLUX Try stays in the Dock, and the engine answers | |
| 6.5 | Click FLUX Try in the Dock | The window comes back, and the transfer has moved on while it was closed | |
| 6.6 | Minimise, wait 20 s, restore. Then press ⌘H, wait 20 s, and click the Dock icon | The transfer kept going both times | |
| 6.7 | Quit with ⌘Q, then run `lsof -nP -iTCP:3321 -sTCP:LISTEN` | FLUX Try quits, and `lsof` prints nothing, because the engine stopped too | |
| 6.8 | Start it again with the same command as in step 2 (it keeps the copy's data) | The queue comes back, and `big.bin` is paused: Resume transfers at launch is off by default. Resume finishes it, and the file is 200,000,000 bytes | |

## 7. Sleep

| # | Do | Pass if | Result |
|---|---|---|---|
| 7.1 | With `big.bin` running (add it again), close the lid for a minute, or choose Apple menu › Sleep. Then wake the Mac | Within a minute of waking, the transfer carries on from where it was. It does not fail, and it does not start over | |

## 8. Keyboard

| # | Do | Pass if | Result |
|---|---|---|---|
| 8.1 | ⌘, · ⌘1 · ⌘2 · ⌘F | They open Settings, Downloads and Media Studio, then put the cursor in the search field | |
| 8.2 | ⌘K, type part of a transfer's name, then ↓ and ↩ | FLUX Command filters as you type and runs the highlighted entry. Esc closes it, and the focus goes back where it was | |
| 8.3 | Click a row's name, then ↓, ↑ and ⇧↓ | The selection moves, then grows | |
| 8.4 | Space on a running row, twice | It pauses, then resumes | |
| 8.5 | ⌘A, then Esc twice | Every row is selected, and the bulk actions appear. The first Esc closes the inspector, and the second clears the selection | |
| 8.6 | ⌘⌫ on a row, then Cancel | FLUX asks before removing it, and Cancel keeps it | |
| 8.7 | Edit › Undo and Edit › Redo while typing in the link field | They act on the text you typed | |

## 9. Extension: Chrome's cookie permission

The extension dials FLUX only on ports 3001 and 3002, so it cannot pair with FLUX Try. This check does not need pairing. Use a new Chrome profile (Chrome › Profiles › Add), so your sign-ins are not involved.

| # | Do | Pass if | Result |
|---|---|---|---|
| 9.1 | Unzip `FLUX-Capture-3.0.0.zip` from the draft. In the new profile, open `chrome://extensions`, turn on Developer mode, then Load unpacked › the unzipped folder | FLUX Capture is listed, with no errors | |
| 9.2 | In the popup, open Settings, turn on Share site session, and Deny | Chrome asks for the cookies permission, and after Deny the switch is off | |
| 9.3 | Turn it on again and Allow | The switch stays on, and FLUX Capture's Details page lists the cookies permission | |
| 9.4 | Turn it off | Details no longer lists it | |
| 9.5 | Look at the popup in dark and in light appearance | Both are readable, and the switches and focus rings are visible | |

## Afterwards

```bash
scripts/release-tools/try-isolated.sh clean   # quits FLUX Try, deletes ~/flux-try and its com.flux.trytest folders
```

- Stop the file server with Ctrl-C, and delete `~/flux-check` if you like.
- Remove the Chrome profile you added for section 9.
- Send me the table, or note any ✗ in [`KNOWN_ISSUES.md`](../KNOWN_ISSUES.md).

## Upgrading your own install (optional, your decision)

Everything above runs on scratch data. The last proof is your own upgrade from Kelex. FLUX uses Kelex's folders in place, with versioned migrations that synthetic fixtures test (`brand-migration.test.mjs`, `state-v6.test.mjs` and the layout migration tests). Only you can run it on your real data. If you do:

1. Quit Kelex, then back up its data. `ditto` keeps the owner-only permissions:

   ```bash
   ditto ~/.kelex ~/kelex-backup/dot-kelex
   ditto ~/kelex-downloads/.kelex ~/kelex-backup/kelex-downloads-dot-kelex
   ```
2. Install FLUX from the disk image ([`INSTALLING.md`](../INSTALLING.md)) and open it. **Pass if:**
   - your history and queue are there;
   - Settings keep your choices;
   - a saved proxy or site login still works;
   - the browser extension pairs again.
3. To go back, quit FLUX, restore the two folders from the backup, and reinstall Kelex.
