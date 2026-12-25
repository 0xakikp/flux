# Manual checklist for the native app

These checks need a person at the window: drag and drop from Finder and from a browser, the system file pickers, playback with sound, Open and Show in Finder, window behaviour, the keyboard, and Chrome's permission dialog. Automated runs cannot do them without posting input into your session. [`NATIVE_DESKTOP.md`](NATIVE_DESKTOP.md) and [`EXTENSION.md`](EXTENSION.md) record what was verified without you, and how.

It takes about 20 minutes. Write the result in the last column (✓, ✗ with what you saw, or – for skipped).

## Before you start

**Run a debug build, not your installed FLUX.** A debug build starts on its own development profile:
- `HOME` and `DOWNLOAD_DIR` are in `desktop/.dev-profile`;
- the engine uses port 3311;
- the WebView has a profile of its own.

It cannot reach your queue, settings or downloads, and it refuses to start if the profile folder is inside them.

```bash
cd ~/kelex-download-engine
npm run tauri dev          # builds the engine sidecar, starts Vite on 5173, opens the app
```

Quit your installed FLUX first if it is running. The two would not share data, but two FLUX windows are easy to confuse.

**Make the test files** in a folder of your choice, here `~/flux-check`. They are synthetic, and everything is served from your own machine:

```bash
mkdir -p ~/flux-check && cd ~/flux-check
ffmpeg -f lavfi -i testsrc2=duration=20:size=1280x720:rate=30 -f lavfi -i sine=frequency=440:duration=20 \
  -c:v libx264 -pix_fmt yuv420p -c:a aac -shortest clip.mp4
head -c 200000000 /dev/urandom > big.bin
printf '#!/bin/sh\necho hi\n' > script.sh && chmod +x script.sh
printf '<a href="big.bin">big.bin</a> · <a href="clip.mp4">clip.mp4</a>\n' > index.html
python3 -m http.server 3398 --bind 127.0.0.1     # leave it running; stop it with Ctrl-C at the end
```

For the torrent drop, have any `.torrent` file at hand. A Linux distribution's torrent will do. Nothing connects until you press Add, and you will press Cancel.

In the debug app, open **Settings › Speed** and set a download limit of about 1 MB/s. `big.bin` then takes a few minutes, long enough to pause, hide and close the window on a running transfer. This changes only the development profile's settings.

## 1. Drag and drop

| # | Do | Expect | Result |
|---|---|---|---|
| 1.1 | Drag the `.torrent` file from Finder onto the Downloads window | A drop outline while you hover. New download opens with the torrent's name and files. Press Cancel | |
| 1.2 | Drag `clip.mp4` from Finder onto Downloads | Nothing is added. A notice says FLUX adds links and `.torrent` files and points to Media Studio | |
| 1.3 | In your browser, open `http://127.0.0.1:3398` and drag the `big.bin` link onto Downloads | New download opens with that address in it. Press Add; the transfer starts | |
| 1.4 | Switch to Media Studio (⌘2) and drag `clip.mp4` from Finder onto it | The clip loads: picture, duration, frame rate and the waveform | |

## 2. File pickers

| # | Do | Expect | Result |
|---|---|---|---|
| 2.1 | New download (⌘N) › Open a .torrent file | The macOS open panel appears. It may list every file type: the WebView ignores the type filter. Choose the `.torrent`, then Cancel the dialog | |
| 2.2 | Media Studio › Open file | The open panel appears. Choose `clip.mp4`; it loads as in 1.4 | |
| 2.3 | Cancel either panel | Nothing changes, and no error is shown | |

## 3. Media Studio playback and export

| # | Do | Expect | Result |
|---|---|---|---|
| 3.1 | Press Space with `clip.mp4` loaded | It plays with a 440 Hz tone. The clock and playhead move smoothly. Space again pauses | |
| 3.2 | ← and →, then ⇧← and ⇧→ | One frame back and forward, then one second | |
| 3.3 | Go to 0:05 and press I; go to 0:12 and press O | The trim runs from 5 s to 12 s. Home and End jump to its ends | |
| 3.4 | Pick a preset (for example MP4 · H.264) and press ⌘↩ | The export shows its progress, then a finished state with the file's size. Its Open as source button loads it: it plays, and it is 7 s long | |
| 3.5 | Start another export and press its Stop button | It stops within a few seconds. No partial file is left next to the outputs | |
| 3.6 | Click the Play button, then press Space | Playback toggles once. The button is not pressed a second time | |
| 3.7 | Look at the canvas and the waveform at full window size and at 900×600 | Both are sharp, not blurry, and nothing overlaps | |

## 4. Open and Show in Finder

| # | Do | Expect | Result |
|---|---|---|---|
| 4.1 | When `big.bin` finishes, select it and press ⌥⌘R | Finder shows the file in the development profile's downloads folder | |
| 4.2 | Download `clip.mp4` from `http://127.0.0.1:3398/clip.mp4` and press ⌘O on it | It opens in your default player | |
| 4.3 | Download `http://127.0.0.1:3398/script.sh`, then look for Open (File menu, the row's menu, the inspector) and press ⌘O | Open is not offered for it, only Show in Finder. ⌘O does nothing. The script never runs | |

## 5. Window

| # | Do | Expect | Result |
|---|---|---|---|
| 5.1 | Drag the window by its top bar; double-click the top bar | It moves, then zooms. A second double-click restores it | |
| 5.2 | Resize from a corner as small as it goes | It stops at 900×600. Nothing is cut off or overlapping: the sidebar, the list, the inspector with its fold buttons, Settings and Media Studio | |
| 5.3 | Press the green button, wait 10 s, then leave full screen | The traffic lights and the strip above the top bar go away once full screen settles, and come back when you leave it | |
| 5.4 | Minimise with a transfer running, wait 20 s, restore | The transfer kept going | |
| 5.5 | ⌘H with a transfer running, wait 20 s, then click FLUX in the Dock | The transfer kept going | |
| 5.6 | Close the window (red button or ⌘W) with a transfer running | FLUX quits, and its engine stops: `lsof -nP -iTCP:3311 -sTCP:LISTEN` prints nothing. Start it again: the queue comes back, and the transfer is paused (Settings › Resume at launch is off by default) | |

## 6. Keyboard

| # | Do | Expect | Result |
|---|---|---|---|
| 6.1 | ⌘N | New download opens with the cursor in the link field | |
| 6.2 | ⌘, · ⌘1 · ⌘2 · ⌘F | Settings · Downloads · Media Studio · the search field takes the cursor | |
| 6.3 | ⌘K, type a few letters of a transfer's name, ↓, ↩ | FLUX Command opens with the cursor in its field, filters as you type, moves with the arrows and runs the highlighted entry. Esc closes it and the focus goes back where it was | |
| 6.4 | Click a row's name, then ↓, ↑ and ⇧↓ | The selection moves, then grows | |
| 6.5 | Space on a running row | It pauses. Space again resumes it | |
| 6.6 | ⌘A, then Esc | Every row is selected, and the bulk actions appear. Esc first closes the inspector, then clears the selection | |
| 6.7 | ⌘⌫ on a focused row | FLUX asks before removing it. Cancel | |
| 6.8 | Edit › Undo and Edit › Redo while typing in the link field | They act on the text you typed | |

## 7. Extension: Chrome's cookie permission dialog

The extension dials FLUX only on ports 3001 and 3002, so it cannot pair with the debug build on 3311. This check does not need pairing. Use a new Chrome profile (Chrome › Profiles › Add), so your own sign-ins are not involved.

| # | Do | Expect | Result |
|---|---|---|---|
| 7.1 | In the new profile, open `chrome://extensions`, turn on Developer mode, then Load unpacked › the repository's `extension` folder | FLUX Capture is listed, with no errors | |
| 7.2 | Open its popup › Settings › turn on Share site session | Chrome asks for permission to read and change cookies. Deny: the switch goes back to off | |
| 7.3 | Turn it on again and Allow | The switch stays on. On `chrome://extensions` › FLUX Capture › Details, the cookies permission is granted | |
| 7.4 | Turn it off | Details no longer lists the cookies permission | |
| 7.5 | Look at the popup in your system's dark and light appearance | Both are readable, and the switches and focus rings are visible | |

## Afterwards

- Quit the debug app, and stop the file server with Ctrl-C.
- Delete `~/flux-check` if you like. The development profile is `desktop/.dev-profile` (git-ignored). Delete it to start the next debug run fresh.
- Remove the Chrome profile you added for section 7.
- Send me the table, or note any ✗ in [`KNOWN_ISSUES.md`](../KNOWN_ISSUES.md).
