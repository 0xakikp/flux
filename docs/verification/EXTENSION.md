# FLUX Capture verification

The browser extension was loaded in a real Chrome, connected to a FLUX engine, and driven through every flow it offers, on 2026-12-24. This records how, what passed, what was fixed and what was not tried.

## Environment

| | |
|---|---|
| Browser | Google Chrome 159.0.8154.113, `--headless=new`, a new profile in a scratch folder, `--use-mock-keychain` so Chrome never reads the macOS Keychain |
| Extension | A scratch copy of `extension/` from this branch, loaded with the DevTools command `Extensions.loadUnpacked` (stable Chrome ignores `--load-extension`) |
| Engine | This branch's `backend/dist`, `NODE_ENV=production`, with `HOME` and `DOWNLOAD_DIR` in the scratch folder, its own `FLUX_TOKEN`, on port 3401 and later 3402 |
| Sources | A local fixture site on `127.0.0.1:3499`, also reached as `localhost:3499` to have a second cookie host. It serves file links, a video page with an MP4, an MP3 and an HLS stream made with FFmpeg, a synthetic session cookie, a file that needs that cookie, and a missing file |
| Platform | macOS only. Brave, Edge and Firefox were not tried, nor Windows or Linux |

The scratch copy differs from the repository in three ways, all outside the repository:

- The engine ports are 3401 and 3402 instead of 3001 and 3002, because the owner's own FLUX was running on 3001.
- `test-hooks.js` records the context-menu items, the context-menu click listener and the notifications, so the real handlers can be called.
- `test-popup-hooks.js` makes `popup.html?tab=<id>`, opened in a tab, act as the popup of that tab. This is only for full-size screenshots.

**Isolation.** Every page, popup and service worker was attached through the DevTools protocol, and every request it made was logged.
- Requests to ports 3001, 3002 and 5173 were blocked and checked for, and there were none.
- The only hosts contacted were the scratch engine (3401 and 3402), the fixture site, and Chrome's own `chrome://` and built-in extension pages.
- No personal browser profile, cookie or account was used.

**Driving.** The popup is Chrome's real action popup, opened with `chrome.action.openPopup()`. Clicks and typing are trusted input events sent through DevTools.
- Context-menu clicks call the extension's real `onClicked` listener with the same `info` object Chrome passes, because headless Chrome has no native menu to click.
- Pairing is approved or denied through the engine's API, as the desktop app does.

**Screenshots.** Headless Chrome draws an extension popup on its first, shorter surface, which repeats the top of the popup below about 290 px.
- Settled states (connected, transfers, media, settings, disconnected) are therefore taken from the same `popup.html`, opened in a background tab at the popup's width of 368 px and its content height.
- Transient states (the pairing code, a denied pairing) are taken from the real popup.
- Recordings are DevTools screencasts encoded with FFmpeg.

## Results

38 checks: 35 verified, 1 partial, 2 not implemented.

| Area | Check | Result |
|---|---|---|
| Branding | Manifest name and toolbar title "FLUX Capture", version 3.0.0 | Verified |
| Branding | Context menu items "Download with FLUX" and "Send page to FLUX" | Verified |
| Branding | Icons at 16, 32, 48 and 128 px show the FLUX mark. The `chrome://extensions` entry shows the name, icon and description | Verified |
| Branding | Notifications use the FLUX icon ("Download queued", "Downloads queued") | Verified |
| Themes | Light appearance (`prefers-color-scheme: light`) | **Not implemented.** The popup and review window are dark only |
| States | No engine: the footer reads "Open FLUX" and Transfers says "Open the FLUX desktop app, then try again." | Verified |
| States | The engine returns, on the other port (3402): the popup reconnects within one poll (0.5 s after the engine answered), still paired | Verified |
| Desktop handoff | Connect shows a code, and the engine's pending request shows the same code and the name "FLUX Capture (Chrome)" | Verified |
| Desktop handoff | Approving in FLUX connects the popup | Verified |
| Permission handling | Denying in FLUX shows "FLUX did not allow this connection." | Verified |
| Permission handling | Disconnecting the extension in FLUX makes it ask to connect again | Verified |
| Link capture | A link pasted in the popup is queued | Verified |
| Link capture | "Download with FLUX" on a link queues it with the page as referrer | Verified |
| Link capture | With "Capture file links" on, a plain click on a `.zip` link, and a link with a `download` attribute, go to FLUX and not to Chrome | Verified |
| Link capture | Links that are not files are left to the browser | Verified |
| Link capture | With the engine down, a captured click falls back to Chrome's own download, and a PDF opens in Chrome's viewer | Verified |
| Batch capture | A selection holding two links queues both | Verified **after the fix below** |
| Batch capture | A pasted list of three links queues all three | Verified **after the fix below** |
| Batch capture | Collect every link on a page | Not implemented, and not offered |
| Media detection | A video, an audio file and an HLS stream on a page are listed, and the badge shows 3 | Verified |
| Media detection | The player button "Download with FLUX" appears over the video and opens the review window | Verified |
| Download review | Detected MP4: title and "Original file", Add download queues it | Verified |
| Download review | HLS stream inspected by yt-dlp offers "Best available" | Verified |
| Transfer status | Recent transfers show saved, downloading (with progress), failed (with the reason) and Retry | Verified |
| Transfer status | Pause and Resume from the popup change the transfer in the engine | Verified |
| Cookie consent | Off (the default): no cookies leave the browser, and the protected file fails with 403 | Verified |
| Cookie consent | Turning it on requests Chrome's optional cookies permission | **Partial.** Headless Chrome granted the request without showing its dialog, so the dialog was not seen |
| Cookie consent | On: only the link's own host's cookie is sent. The other host's cookie of the same name is not, and the engine uses it (the fixture saw it, and the download completed) | Verified |
| Cookie consent | A link on another host gets that host's cookies, never the page's | Verified |
| Cookie consent | Turning it off stops sharing and gives the cookies permission back | Verified **after the fix below** |
| Download interception | Downloads not started by clicking a link: typed addresses, redirects, script-started downloads, Save As | **Not implemented.** There is no `chrome.downloads` listener; only clicks on file links are captured |

The table is generated as `results.json` in the evidence folder, with the measured detail for every row.

## Bugs found and fixed

1. **Several links became one broken download.**
   - **Symptom:** selecting text that held two links, or pasting a list into the popup's link field, queued a single download.
     - Its address was the whole text with the spaces encoded, and it was named after the last link.
     - It then failed with a 404. The fixture log shows the request for `/files/photos-2026.zip%20http://127.0.0.1:3499/files/field-notes.txt`.
   - **Cause:** the text was passed to `new URL()` as one link. Text fields also turn a pasted list's line breaks into spaces.
   - **Fix:**
     - `linksIn()` in `links.js` finds each web, media and magnet link once, and drops surrounding brackets and punctuation (a link keeps a bracket it opened itself, as in `/wiki/Flux_(physics)`).
     - `sendLinks()` in `background.js` locates the engine once and queues each link directly, as a batch added in FLUX does, then reports "2 downloads added · 1 already in your queue · …".
     - The context menu and the popup use it whenever there is more than one link. A selection with one link inside other words now queues that link.
   - **Tests:** three new tests in `desktop/test/extension-handoff.test.mjs` load the real `background.js`. They fail on the previous code and pass now.
2. **Lavender from the old Kelex palette.** The rebrand changed the popup's accent to FLUX blue but missed four values, so hovering the main button turned it lavender:
   - the main button's hover colour (`#d4c5ff`);
   - its text colour (`#140e20`);
   - the selected Settings icon's background (`#1d1925`);
   - the player button's focus ring (`#c1acff`).

   They now use the app's accent values.
3. **The cookies permission outlived the setting.** Turning off "Share site session" stopped sharing but kept Chrome's optional cookies permission. It is now removed when the setting is turned off.

## Not verified, and why

- **Chrome's permission dialog for cookies:** headless Chrome grants the request without a dialog.
- **The toolbar icon and badge as drawn by Chrome:** headless Chrome has no toolbar. The badge text was read with `chrome.action.getBadgeText`, and the icon files were rendered.
- **The native right-click menu:** it cannot be clicked headless. The extension's listener was called with the same arguments instead.
- **Site access set to "On click" in Chrome's extension settings,** which withholds host permissions.
- **Other environments:** Brave, Edge, Firefox, Windows and Linux. The extension's own pairing between two browsers was not tried either.

## Observations for the design work

- A failed transfer shows the engine's raw reason, "curl: (22) The requested URL returned error: 404".
- The progress bar's filled part is hard to see on the dark track.
- The review window is a fixed 400 × 405 window, so the review of a plain file is mostly empty space.
- With more than one medium detected, the main button reads "Download from page".
- `chrome://extensions` marks the unpacked extension "Chrome can't verify where this extension comes from" and lists it under Safety check. This is expected for an unpacked extension and changes only with a store listing (see SECURITY_REVIEW F-16).
- After the extension is disconnected in FLUX, its old token stays in extension storage until a new pairing replaces it. This is deliberate: a program that cannot prove it holds the token, perhaps an impostor on the port, must not be able to make the extension forget it. The engine rejects the old token either way.

## Evidence

All in `design/review/extension/`, which git ignores:

- **Popup screenshots, each as `-dark` and `-light`:**
  - `connected`, `disconnected`, `disconnected-transfers`, `engine-unavailable-transfers`;
  - `connect`, `pair-code`, `pair-denied`, `revoked`;
  - `transfers`, `batch-paste`, `media-found`;
  - `settings`, `settings-cookies-on`.

  The light images are identical to the dark ones, because there is no light theme.
- **Review window:** `review-*.png` and `review-stream-*.png`.
- **Pages:** the player button on a page (`player-button.png`), the icons (`icons.png`) and the extension entry (`chrome-extensions.png`).
- **Recordings:** `pairing.mp4`, `transfers-pause-resume.mp4`, `media-review.mp4`, `review-add.mp4`, `player-button.mp4`, `reconnect.mp4` and `cookie-consent.mp4`.
- **Request logs:** `requests-extension.jsonl` (every request, with challenge values removed) and `request-hosts.json`.
- **`results.json`:** every check with its measured detail.
- **`tools/`:** the scripts. `launch.mjs` starts Chrome with an extension, `make-unpacked.sh` makes the scratch copy, `fixture.mjs` is the fixture site and `verify.mjs` runs every check.
