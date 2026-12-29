# FLUX Capture verification

The browser extension was checked four times, each time loaded in a real Chrome, connected to a FLUX engine and driven through every flow it offers:

- the **independent review's fixes** on 2026-12-25 (seven findings, X-F1 to X-F7), recorded first below;
- a **release-candidate rerun** on 2026-12-25;
- the **pairing stepper and refusals** on 2026-12-25, with FLUX's side of pairing;
- the **Direction D redesign** of the popup and review window on 2026-12-24;
- the **first pass** on 2026-12-24, on the design before it. That record is kept as it was, under [First pass](#first-pass-before-the-redesign).

## Release verification (2026-12-29)

All 29 extension handoff tests passed. FLUX Capture confines API requests to the chosen loopback engine origin, rejects redirects, omits ambient browser credentials, and validates pairing approvals before saving a replacement token. In a fresh headless Chrome 159 profile, the extension completed the desktop pairing approval, verified the engine, read authenticated stats and captured a local fixture with matching bytes. The engine reported scratch-only data folders. Brave, Edge, store installation and Chrome's optional cookie-permission prompt still need hands-on checks.

## Review fixes (2026-12-25)

An independent review of FLUX Capture at `c49e5f9` found seven problems, none critical or high. Each was checked against the code, fixed, and given a regression test in `desktop/test/extension-handoff.test.mjs` that fails on the code before the fix. The fixes were then run in a scratch headless Chrome 159 against a scratch engine. The engine and its limits are unchanged.

### What changed

| Finding | Before | Now |
|---|---|---|
| X-F1 · An impostor could take over a paired extension | With FLUX closed and a program answering on its port without the proof, the popup said "Not connected" and offered Connect. One click paired with that program, which approves at once, and the saved pairing was overwritten. The next link went to it with the token, referer, user agent and cookies. | A saved pairing and an engine that cannot prove it is a state of its own (`EngineUnproven`). The popup stays on This tab and says "FLUX did not prove itself": something at that address answers as FLUX but cannot prove it is the FLUX this browser is paired with, nothing was sent, and the pairing was kept. The header reads "Not verified". Retry now looks again, and the popup reconnects by itself when the real FLUX answers. Pair again is the only way to pair with what answers, and the saved pairing is replaced only once that request is allowed. Connect to FLUX no longer pairs over a saved pairing. |
| X-F2 · Invalid cookies or a long referer lost the whole link | A nameless cookie (`Set-Cookie: justavalue`), a name with a space, or a page address over 4,096 characters made the engine refuse the link ("Invalid download options."), and a captured click fell back to the browser without a word. | Each part the engine would refuse is left out and the link is still sent: cookies that fail the engine's own rules, cookies past the 200th, a user agent it would not take, and a same-origin referer over 4,096 characters, which becomes the page's origin. The engine's checks are unchanged. |
| X-F3 · SameSite=Strict cookies went with cross-site links | A link from a page on another site carried the target's Strict cookies. | A Strict cookie goes only when the page is on the link's own host, or inside the cookie's own `Domain` (which the browser never lets be a public suffix), with the same scheme. A pasted link has no page behind it and is treated like an address typed into the browser. Without the public suffix list, a host-only Strict cookie is left out when the page is on a sibling host of the same site, which the browser would have sent. |
| X-F4 · A click FLUX refused was replayed in the browser | Clicking a `.torrent` link with the Tor default on started a browser download, and FLUX's reason was lost. | The service worker passes the refusal back with FLUX's words and shows them in a notification ("FLUX did not add this"). The page does not hand such a click to the browser. A click still falls back to the browser when FLUX is not running or does not prove itself, as before. |
| X-F5 · Another origin's `<a download>` name was used | A link to `report.csv` on another origin with `download="invoice.pdf"` was saved as `invoice.pdf`. | The name is sent only for a link on the page's own origin, as the browser does, and the service worker checks the same. |
| X-F6 · Raw errors and no timeouts while pairing | "Failed to fetch" appeared when FLUX stopped during pairing, and a responder that never answered left "Connecting…" up for good. | Pairing requests time out after 8 s and say "FLUX did not answer in time", "FLUX stopped answering" or "FLUX gave an answer FLUX Capture could not read", each with what to do. Link requests use the same words. |
| X-F7 · Page renderers could read the token | The content script, which runs in the page's renderer, could read `chrome.storage.local` and so the pairing token. | The service worker sets `chrome.storage.local` to trusted contexts (`setAccessLevel`, when the browser offers it). The content script gets its two settings (link capture, player button) from the service worker, and changes reach open tabs by message. |

A browser disconnected in FLUX now reads the same way: FLUX no longer knows the pairing, so it cannot prove it either, and the warning names that case ("If you disconnected this browser in FLUX, choose Pair again"). Before, the popup went straight to Connect to FLUX; the extra step is the price of telling the user rather than trusting the answer.

The popup's new notice uses the existing notice and button styles; no colour, permission or dependency was added.

### The Origin binding covers POSTs only

Extension tokens are bound to the origin that paired them, but the engine can check that only when a request carries an `Origin` header (`backend/src/utils/auth.ts`, `identify`). Chrome sends one with the extension's POSTs and none with its GETs, which the review verified in Chrome 159. So a capture token used without an `Origin` header passes for the two GET routes a capture token may use, `/downloads` and `/downloads/stats`: whoever holds a stolen token can read the queue from another extension or from a local process. A local process could send any `Origin` it liked anyway, so the binding never stopped one; the token is the control, and content scripts can no longer read it (X-F7). Requiring an `Origin` would refuse the extension's own GETs, so this is documented, not changed.

### Live check

Scratch headless Chrome 159 with a throwaway profile, the extension copied with its ports moved to 3641 and 3642, a scratch engine on 3641 (`FLUX_ISOLATED=1`, whose "Data folders" line named only scratch paths), a loopback fixture on 3643, and a stand-in impostor and a never-answering responder on 3641 when the engine was stopped. Requests to 3001, 3002 and 5173 were blocked and none was attempted.

| Check | Result |
|---|---|
| Pairing with a responder that never answers: "FLUX did not answer in time…" after 8.1 s, Connect offered again | Verified |
| FLUX stopped while the code waited: "FLUX stopped answering…" | Verified |
| A content script reads `chrome.storage.local` and `chrome.storage.session`: "Access to storage is not allowed from this context." | Verified |
| A click on a file link is captured, with the setting delivered by message; turning capture off reaches the open page without a reload | Verified |
| A `.torrent` click under the Tor default: no browser download, no job, the fixture never asked, a notification with FLUX's sentence | Verified |
| With nothing on FLUX's port, the same kind of click falls back to the browser | Verified |
| Cross-origin `download="invoice.pdf"` saved as `report.csv`; same-origin `download="named.csv"` kept | Verified |
| A site holding a nameless cookie and one named `a b`: the link is added, and only `sid` reaches the site | Verified |
| A link from a page whose address is over 5,000 characters: added, with the origin as the referer | Verified |
| Strict and Lax cookies on `localhost`: from a `127.0.0.1` page only `lx` reaches the site; from a `localhost` page `st` and `lx` | Verified |
| Paired, FLUX stopped, the impostor on its port: This tab stays, "Not verified" and the warning; the saved client id is unchanged; Connect's request refuses; a link is refused with "FLUX did not prove itself…"; the impostor received four health checks, none with a token | Verified |
| The real FLUX back on its port: "Connected to FLUX.", the same client id, nothing to redo | Verified |
| Pair again chosen with the impostor answering: it pairs, as the user chose (the only path that replaces a pairing) | Verified |

Evidence, git-ignored: `design/review/kelex-next/rc/extension-fixes/` (`live-results.json`, `f1-unproven.png` and the driver in `tools/`).

### Not verified

- Whether Chrome keeps the storage access level across a browser restart before the service worker runs again. The service worker sets it each time it starts, and it starts with the first page request any tab makes.
- Brave and Edge, and browsers without `setAccessLevel` on `storage.local` (the call is skipped there, and content scripts keep their default access).
- The first pairing still trusts what answers when the user pairs (KNOWN_ISSUES). A code typed into the extension from FLUX, with the token released under a MAC keyed by that code, would close it; that needs changes in the engine and the app.

## Release candidate rerun (2026-12-25)

The full check was run once more against the release candidate, after every merge. The engine and the extension are unchanged since `e576a20`, and the interface differs only in Media Studio, the Tor default's note and unused styles. The run used the same driver (`design/review/kelex-next/rc/extension/tools/verify.mjs`), a fresh scratch Chrome profile with `--use-mock-keychain`, and scratch engines on 3721 and 3722 with the fixture site on 3723.

- **Results:** 55 checks, 54 verified, 1 partial. The partial is the same as before: headless Chrome grants the optional `cookies` permission without showing its dialog. That dialog is in [`MANUAL_CHECKLIST.md`](MANUAL_CHECKLIST.md).
- **Isolation:** no Content Security Policy violation. Requests went only to the scratch engines, the fixture site and Chrome's own pages. Both engines logged `Data folders` inside the run's scratch home.
- **Evidence:** `design/review/kelex-next/rc/extension/` (`results.json`, `request-hosts.json`, the popup and review states in dark and light, and the capture, pairing, reconnection, and pause-and-resume recordings). FLUX's side of pairing is in `desktop/` there; those screens have not changed since they were captured.

## Pairing stepper and refusals (2026-12-25)

The third check came after the connect flow was rebuilt on both sides and the popup was given a place for the engine's refusals. It ran on the extension branch (from `feat/kelex-next` at `20297cc`), and again with the same results after `feat/kelex-next` at `092bd54` had been merged into it, which brought the per-transfer direct choice for torrents into the engine. Everything else in the extension is as in the Direction D redesign below, and its checks were run again.

### What changed

- **One stepper on both sides.** The popup's connect view and FLUX's "Set up browser capture" dialog show the same three steps.
  - In the popup: open FLUX, choose Connect to FLUX, compare the code and allow it.
  - In FLUX: the extensions page with Developer mode, Load unpacked (with Show extension folder in the desktop app), then connect.
  - Each step reads as done (a green check), current (ink), waiting, or failed (a coral ring). The steps follow the engine: FLUX found, request sent, request pending, allowed, denied or expired.
- **The code sits in the last step**, under "Code to compare", with "Expires in m:ss" counted down from the engine's `expiresAt`. A denied or expired code is struck through ("Not allowed in FLUX", "Expired") and Try again asks for a new one. While the request is being made, the button reads "Connecting…" and is disabled.
- **FLUX's side is live.** The setup dialog's third step waits for the extension's request, then shows its code, countdown, origin, and Allow and Deny in place. Once allowed it names the browser as connected. "Connect a browser?" opens on its own when the dialog is closed, with focus on Allow. An expired request offers Dismiss, which takes focus. Connected browsers are listed with Disconnect in the dialog and in Settings › Browser.
- **Refusals stay on screen.** When FLUX declines a link in its own words, the popup shows them in a notice until dismissed: "FLUX did not add this torrent", "FLUX did not add this link" or "Some links were not added". This replaces a toast that disappeared after a few seconds. A torrent under the Tor default is one such refusal. The context menu's notification is titled "FLUX did not add this" and carries the same words. The extension offers no way round a refusal and no direct-connection choice: a route is chosen in FLUX only. The notice is used for any 4xx answer the engine gives with a message (401 still means pair again). This branch's engine answers such a torrent with 400; the 409 that `RouteRefusal` gets on other routes is handled the same way.
- **Light coral is `#c4372f`**, the app's value (it was `#d4443f`).

Pairing itself is unchanged: the token, its capture scope, the engine proof, the origin check and the two-minute expiry are the engine's. No permission, dependency or build step was added. The tracked extension files went from 234,456 to 239,564 bytes (22 files). Without fonts and icons they went from 104,523 to 109,631 bytes, an increase of 5,108 bytes.

### Environment

| | |
|---|---|
| Browser | Google Chrome 159.0.8154.113, `--headless=new`, a new throwaway profile in a scratch folder, deleted afterwards |
| Engine | This branch's `backend/dist` on 3721 and then 3722 (for the reconnection check), `FLUX_ISOLATED=1`, `HOME` and `DOWNLOAD_DIR` in the scratch folder. Its "Data folders" log line named only scratch paths |
| Sources | The fixture site on 3723 (`127.0.0.1` and `localhost`), with the media and HLS streams of the redesign check |
| Interface | For FLUX's side of pairing: the interface from Vite on 5721 against a scratch engine on 3721, in headless Chrome with its own scratch profile, Obsidian and Light |

The harness is a copy of the redesign check's `verify.mjs` with the ports moved and four steps added: the connecting state, the Tor-default refusal, contrast and the stepper's states. The refusal check turns the Tor default on in the scratch engine before it sends any magnet and turns it off again afterwards. The magnet names a made-up hash, so nothing could connect. `torDefault` was never `false` while a magnet was sent, and no direct choice was sent from the browser.

### Results

55 checks: 54 verified, 1 partial.

| Area | Check | Result |
|---|---|---|
| Branding | Manifest name, action title, permissions unchanged | Verified |
| Branding | Context menu titles | Verified |
| Branding | chrome://extensions entry | Verified |
| Connection recovery | Engine offline: notice, backoff and countdown | Verified |
| Connection recovery | Retry now looks for FLUX at once | Verified |
| States | Offline, this tab | Verified |
| States | Offline, transfers | Verified |
| Isolation | Engine data folders are scratch only | Verified |
| Pairing | Not paired: connect view with the stepper (FLUX found, so step 1 is done) | Verified |
| Pairing | Connecting: the button waits, step 2 is current | Verified |
| Pairing | Code matches FLUX, expiry counts down from the engine's time | Verified |
| Pairing | Denied in FLUX | Verified |
| Pairing | Approving in FLUX connects the popup | Verified |
| Media detection | No media detected on this page | Verified |
| States | Settings, connected | Verified |
| Link capture | Paste a link in the popup | Verified |
| Link capture | Context menu "Download with FLUX" on a link | Verified |
| Batch capture | Context menu on a selection with two links | Verified |
| Batch capture | Paste several links into the popup | Verified |
| Transfer status | Header rate and row figures equal the engine's readings | Verified |
| Transfer status | Grouped transfers (lifecycle groups) | Verified |
| Transfer status | Header sparkline from the engine's total rate | Verified |
| Transfer status | Rows: in motion, attention, finished | Verified |
| Transfer status | Pause and Resume from the popup | Verified |
| Errors | A failed transfer reads as a diagnosis, with the engine message kept and Retry | Verified |
| Media detection | Video, audio and two HLS streams on a page | Verified |
| Media detection | Media found | Verified |
| Download review | Review of a detected file | Verified |
| Download review | Add download from the review window | Verified |
| Errors | Review of a source that cannot be read | Verified |
| Download review | Reading a source: no choices until FLUX answers | Verified |
| Download review | Cancel closes the review window without adding | Verified |
| Download review | HLS stream inspected by yt-dlp, a version chosen, added | Verified |
| Recording | Capture flow recording | Verified |
| Media detection | Player button over a video | Verified |
| Link capture | Capture file links: an ordinary click on a .zip link | Verified |
| Link capture | Capture file links: <a download> link | Verified |
| Link capture | Non-file links are left to the browser | Verified |
| Link capture | Engine unavailable: the click falls back to the browser | Verified |
| Connection recovery | The engine returns (on 3722): the popup reconnects on its next try | Verified |
| Pairing | Disconnected in FLUX: the extension asks to connect again | Verified |
| Cookie consent | Share site session off: no cookies leave the browser | Verified |
| Cookie consent | Turning on Share site session requests the optional cookies permission | **Partial** |
| Cookie consent | With consent: only the link's own host's cookie | Verified |
| Cookie consent | Turning it off stops sharing and gives the permission back | Verified |
| Themes | Appearance choice: System, Dark, Light | Verified |
| Site access | Site access "On click": FLUX still reachable, page detection waits for access | Verified |
| Tor default | A magnet from the popup under the Tor default: the engine refuses, the popup shows its words | Verified |
| Tor default | Dismiss clears the notice | Verified |
| Tor default | Context menu on a magnet under the Tor default: the notification carries the engine's message | Verified |
| Themes | Light coral is the app's #c4372f; text reaches 4.5:1 on the popup's surfaces in both themes | Verified |
| Pairing | An unanswered request expires | Verified |
| Isolation | Hosts contacted | Verified |
| Identity | Fonts come from the package only | Verified |
| Identity | Every captured state: 11 px minimum, named controls, Geist, the theme's canvas | Verified |

FLUX's side of pairing, against the scratch engine (`pairing.mjs`, in both themes):

| Check | Result |
|---|---|
| Setup dialog before a request: steps current, waiting, waiting; "Open FLUX Capture and choose Connect to FLUX…" | Verified |
| A request arrives: steps done, done, current; the code equals the engine's; "Expires in 1:59"; no second dialog over the setup dialog | Verified |
| Allow: steps done, done, done; "FLUX Capture (Chrome) is connected"; the browser listed | Verified |
| "Connect a browser?" with the setup dialog closed: name, code, "Expires in 1:59", focus on Allow | Verified |
| Deny: the engine reports the request `denied` | Verified |
| Disconnect: the list is empty ("None yet. Choose Connect to FLUX in the extension.") | Verified |
| Expiry: "Expired", the code struck through, Dismiss closes the dialog | Verified |
| Expiry: focus moves to Dismiss when the request expires | Verified |

Contrast was measured in the popup itself as WCAG ratios of `--coral` on each surface (`contrast.json`). Light `#c4372f`: canvas 5.34, chrome 4.94, surface 4.86, hover 4.57. Dark `#f2766b`: 7.58, 7.18, 6.91, 6.51.

### Not verified, and why

As in the redesign check (below), and:

- **A direct choice from a paired browser.** The extension cannot make one. The engine refuses `useTor: false` from a paired browser with 403 ("…can be chosen only in FLUX itself"); `torrent-direct.test.mjs` covers that. The harness did not send one, so that no torrent could start.
- **The Connecting state as it happens.** It lasts only as long as one local request. It was captured by rendering that state of the popup, with the button and step 2 checked.
- **Disconnect in Settings › Browser.** It uses the same list as the setup dialog, where Disconnect was checked.

### Evidence

All in `design/review/kelex-next/rc/extension/`, which git ignores:

- every state of the redesign check, plus `connecting`, `torrent-refused` and the stepper's states, each as `-dark` and `-light`;
- `desktop/`: `setup-waiting`, `setup-request`, `setup-connected` and `pair-prompt` (each also `-light`), and `pair-expired`;
- the recordings (`capture-flow.mp4`, `pairing.mp4`, `transfers-pause-resume.mp4`, `reconnect.mp4`);
- `results.json`, `contrast.json`, `requests-extension.jsonl` and `request-hosts.json`.

## Direction D redesign

The popup and the review window were rebuilt in Direction D · Adaptive Flow, the identity then in `frontend/src/explore/d.css` (now `frontend/src/index.css`). Layout and interaction changed, not only colours. The manifest, permissions, pairing, token handling, engine proof and cookie consent are unchanged.

### What changed, by state

- **Header.** It shows the FLUX mark, the wordmark and the engine state: Connecting…, Connected, Not connected or Offline.
  - While something downloads, a live rate figure in Geist Mono and a small sparkline appear, both built from the engine's own `totalSpeed`.
  - The sparkline is hidden until three readings exist, and readings more than 4 s apart start a new line, so a gap is never drawn as a speed.
- **Views.** A pill switch selects This tab or Transfers.
  - The Transfers pill counts the active transfers and carries a coral dot when one has failed.
  - Settings is a round icon button in the header.
- **Not paired.** A connect view shows the mark, three numbered steps naming FLUX's own "Connect a browser?" prompt, and an ink "Connect to FLUX" button.
  - Waiting shows the code in mono, an amber breathing dot and "Waiting for FLUX · expires in m:ss", counted down from the engine's `expiresAt`.
  - A denied request reads "FLUX did not allow this connection." An expired one reads "The request expired before it was allowed." Both offer Try again.
- **Offline, with recovery.** The page or transfers view is replaced by a notice. Its title says what is wrong: "FLUX is not running", "FLUX did not answer" or "FLUX needs an update".
  - The extension retries with backoff (1, 2, 4, 8, then every 10 s) and shows "Next try in N s".
  - "Retry now" looks at once ("Looking for FLUX…").
  - A toast reads "Connected to FLUX." when the engine answers again.
- **This tab.** It shows the page's host and title, then an ink "Send page to FLUX" button (or "Download video" and similar when one medium is primary).
  - Below that, "DETECTED ON THIS PAGE · N" lists each medium with a monochrome kind tile, its name, its kind, size and format (Video · 611.5 KB · MP4, Stream · HLS), and a round download button.
  - With nothing detected it reads "Nothing yet. Play a video or audio and FLUX lists what the page loads." When the user has set site access to On click, a different line explains that the extension cannot see the site's media.
  - The add-link field is a pill with a round send button, and still takes a list of links.
- **Transfers.** Jobs are grouped as in the app: IN MOTION, NEEDS ATTENTION, UP NEXT and FINISHED, each with a count and capped ("N more in FLUX").
  - In-motion rows sit on a raised surface and end in the 2 px ink lane, which turns amber when paused.
  - Live figures (rate, received of total, time left) are in Geist Mono and come from the engine's job fields.
  - Failures show a short diagnosis in coral, for example "The source could not be found", with the engine's raw reason as the tooltip. Retry is an ink pill; Pause and Resume are round icon buttons.
  - Rows are updated in place, so focus and hover survive each poll.
  - Polling runs every 1 s while something moves and every 2.5 s otherwise.
- **Settings.** Three switches (player button, capture file links, share site cookies) keep the existing consent flow: turning cookies on asks Chrome, and turning it off gives the permission back.
  - An Appearance control offers System, Dark and Light. It is stored in the extension's own `localStorage` and followed live by open popups and review windows.
  - The Connection row shows the engine address. The version is shown at the foot.
- **Download review.** A header reads "New download" with the source host.
  - The sheet shows the kind and the name, then facts: Size, Type and Saved as for files, Length for media.
  - While the engine inspects, it reads "Reading source…" with a moving lane, and Add download is disabled.
  - Media offer radio choices: Best available, each quality the engine found, and "Audio only · MP3" when there is audio.
  - A failed inspection shows the reason, Check again, and "Add anyway".
  - The window sizes itself to its content (280 to 620 px tall). Escape closes it.
- **Player button.** It is a dark translucent pill with a download glyph. It reads Download with FLUX, Adding…, Added to FLUX, Already in FLUX, Choose a version in FLUX, or "Could not add · Retry".
- **Themes.** Dark and light are both complete, follow `prefers-color-scheme`, and can be forced from Settings. Colour is used only for state: ink for actions, green for done, amber for waiting, coral for failure.
- **Type.** Geist (latin and latin-ext) and Geist Mono (latin) are bundled in `extension/fonts/` under the SIL Open Font License (`OFL.txt`). Nothing is loaded from the network. No text is smaller than 11 px.
- **Badge.** The media-count badge is ink (`#141418`) with white text instead of the old blue.

The first pass's design observations are addressed:

- the raw curl reason is now a diagnosis;
- the progress lane is ink on a raised surface;
- the review window fits its content;
- the generic button reads "Send page to FLUX".

### Environment

As in the first pass (below), with these differences:

| | |
|---|---|
| Browser | Google Chrome 159.0.8154.113, `--headless=new`, a new throwaway profile in a scratch folder, deleted afterwards |
| Engine | This branch's `backend/dist` on 3401 and 3402, `FLUX_ISOLATED=1`, `HOME` and `DOWNLOAD_DIR` in the scratch folder. Its "Data folders" log line named only scratch paths |
| Sources | The fixture site on 3499, plus a two-variant HLS stream (360p and 240p, with audio) and a route that answers after 6 s, so the "Reading source…" state can be seen |
| Themes | Each state was captured twice, with `Emulation.setEmulatedMedia` set to `prefers-color-scheme: dark` and `light` |
| Site access | Set to On click with `chrome.developerPrivate.updateExtensionConfiguration`, as the extension's details page does |

The harness is `verify.mjs`, a copy of the first pass's tools extended to the new states. Every number the popup shows was compared with the engine's own responses, read from the DevTools network log.

### Results

50 checks: 49 verified, 1 partial.

| Area | Check | Result |
|---|---|---|
| Branding | Manifest name, action title, permissions unchanged | Verified |
| Branding | Context menu titles | Verified |
| Branding | `chrome://extensions` entry | Verified |
| Connection recovery | Engine offline: notice, backoff and countdown | Verified |
| Connection recovery | Retry now looks for FLUX at once | Verified |
| States | Offline, this tab | Verified |
| States | Offline, transfers | Verified |
| Isolation | Engine data folders are scratch only | Verified |
| Pairing | Not paired: connect view with steps | Verified |
| Pairing | Code matches FLUX, expiry counts down from the engine's time | Verified |
| Pairing | Denied in FLUX | Verified |
| Pairing | Approving in FLUX connects the popup | Verified |
| Media detection | No media detected on this page | Verified |
| States | Settings, connected | Verified |
| Link capture | Paste a link in the popup | Verified |
| Link capture | Context menu "Download with FLUX" on a link | Verified |
| Batch capture | Context menu on a selection with two links | Verified |
| Batch capture | Paste several links into the popup | Verified |
| Transfer status | Header rate and row figures equal the engine's readings | Verified |
| Transfer status | Grouped transfers (lifecycle groups) | Verified |
| Transfer status | Header sparkline from the engine's total rate | Verified |
| Transfer status | Rows: in motion, attention, finished | Verified |
| Transfer status | Pause and Resume from the popup | Verified |
| Errors | A failed transfer reads as a diagnosis, with the engine message kept and Retry | Verified |
| Media detection | Video, audio and two HLS streams on a page | Verified |
| Media detection | Media found | Verified |
| Download review | Review of a detected file | Verified |
| Download review | Add download from the review window | Verified |
| Errors | Review of a source that cannot be read | Verified |
| Download review | Reading a source: no choices until FLUX answers | Verified |
| Download review | Cancel closes the review window without adding | Verified |
| Download review | HLS stream inspected by yt-dlp, a version chosen, added | Verified |
| Recording | Capture flow recording | Verified |
| Media detection | Player button over a video | Verified |
| Link capture | Capture file links: an ordinary click on a .zip link | Verified |
| Link capture | Capture file links: `<a download>` link | Verified |
| Link capture | Non-file links are left to the browser | Verified |
| Link capture | Engine unavailable: the click falls back to the browser | Verified |
| Connection recovery | The engine returns (on 3402): the popup reconnects on its next try | Verified |
| Pairing | Disconnected in FLUX: the extension asks to connect again | Verified |
| Cookie consent | Share site session off: no cookies leave the browser | Verified |
| Cookie consent | Turning on Share site session requests the optional cookies permission | **Partial** |
| Cookie consent | With consent: only the link's own host's cookie | Verified |
| Cookie consent | Turning it off stops sharing and gives the permission back | Verified |
| Themes | Appearance choice: System, Dark, Light | Verified |
| Site access | Site access "On click": FLUX still reachable, page detection waits for access | Verified |
| Pairing | An unanswered request expires | Verified |
| Isolation | Hosts contacted | Verified |
| Identity | Fonts come from the package only | Verified |
| Identity | Every captured state: 11 px minimum, named controls, Geist, the theme's canvas | Verified |

The partial check is the same as in the first pass: headless Chrome granted the optional cookies permission without showing its dialog.

The table is generated as `results.json` in the evidence folder, with the measured detail for every row. Some of those measurements:

- **Figures.** In each of five polls, the header rate and every row's rate, received size and time left matched the engine's `/stats` and `/downloads` responses, read from the DevTools network log.
  - The header showed 1 MB/s for rows of 578.2, 192.9 and 289.4 KB/s. That total is 1.04 MiB/s, which the app rounds the same way.
  - The sparkline drew 13 readings, with the label "Total download rate reported by FLUX: 1 MB/s. The line shows its last 13 readings while this popup was open."
- **Offline backoff.** The countdown restarted at 2, 4, 8 and then 10 s. Retry now showed "Looking for FLUX…" and tried at once.
- **Reconnect.** The engine came back on the other port (3402) while the countdown read 4 s, and the popup reconnected 3.6 s later, still paired, with the toast "Connected to FLUX."
  - The first pass's fixed 2.5 s poll reconnected within 0.5 s. Backoff trades that speed for fewer requests while FLUX is closed: at most one every 10 s.
- **Pairing.** The code matched the engine's pending request, and the expiry read 1:59 against the engine's 119 s. An unanswered request showed it had expired after 121 s.
- **HLS review.** The two-variant stream offered Best available, 360p, 240p and Audio only · MP3. Choosing 360p queued the job with `sourceFormat` 700, the engine's own value.
- **Pause.** The paused transfer moved to UP NEXT, read "Paused" in amber, and offered Resume, which set it downloading again.
- **Review window.** Opened at 400 × 405, it fitted its height to 339 for a plain file.
- **Themes.** All 18 captured states were checked in both themes:
  - no text is smaller than 11 px;
  - every control has a name;
  - Geist is loaded;
  - the canvas is the theme's.
- **Appearance choice.** Choosing Light changed the open popup, an already open review window and a new popup. Dark held under a light system, and System followed it.
- **Site access On click.** FLUX stayed reachable and no content script ran on the page. The popup showed the no-access message instead of "Nothing yet".
- **Isolation.**
  - No requests went to 3001, 3002 or 5173.
  - The hosts contacted were the scratch engines (3401, 3402), the fixture (`127.0.0.1:3499`, `localhost:3499`), `chrome://` pages, `data:` URLs, the extension itself and Chrome's built-in component extension `fignfifoniblkonapihmkfakmlgkbkcf`.
  - Fonts were loaded only from `extension/fonts/`.

`npm test` passes with the new tests in `desktop/test/extension-handoff.test.mjs`, which cover the presentation logic in `present.js` and the theme preference in `theme.js`. They also check that every page, script, style and font the extension loads is local and that the manifest's permissions are unchanged.

### Not verified, and why

- **Chrome's permission dialog for cookies.** Headless Chrome grants the request without showing a dialog.
- **The toolbar icon and the badge as Chrome draws them.** Headless Chrome has no toolbar. The badge text was read with `chrome.action.getBadgeText`; its new colour was not seen.
- **The native right-click menu.** The extension's listener was called with Chrome's own arguments instead.
- **Granting access with a toolbar click under On click.** There is no toolbar headless. The withheld state and its message were verified.
- **The review window's width.** Headless Chrome lays out popup windows 1280 px wide whatever size is asked, so only the height fit was measured. Its screenshots are taken at 400 px.
- **Other environments.** Brave, Edge, Firefox, Windows and Linux were not tried. Brave is installed on this machine, but it is the owner's own browser and was not used.
- **A store-installed build.** Only the unpacked extension was tried.

### Evidence

All in `design/review/kelex-next/d/extension/`, which git ignores:

- **Popup and review states, each as `-dark` and `-light`:**
  - `connect`, `pair-code`, `pair-denied`, `pair-expired`, `revoked`;
  - `offline-page`, `offline-transfers`;
  - `media-found`, `media-none`, `siteaccess-onclick`;
  - `transfers`, `transfers-paused`;
  - `settings`, `settings-cookies-on`;
  - `review-file`, `review-stream`, `review-reading`, `review-failed`.

  Also `settings-theme-light-forced.png` (Light chosen under a dark system).
- **Pages:** `player-button.png` and `player-button-hover.png` (the player pill over the fixture video), and `chrome-extensions.png`.
- **Capture flow recording:** `capture-flow.mp4` (14.6 s) and the same flow as 44 numbered frames in `capture-flow-frames/`. It runs from the page and its detected media, through the review window reading the stream, a version being chosen and the download added, to the transfer in the popup.
- **Other recordings:** `pairing.mp4`, `transfers-pause-resume.mp4` and `reconnect.mp4`.
- **Request logs:** `requests-extension.jsonl` (every request, with challenge values removed) and `request-hosts.json`.
- **`results.json`:** every check with its measured detail.
- **`tools/`:** the harness.
  - `verify.mjs` runs every check. `smoke.mjs` takes a quick look at the offline popup.
  - `launch.mjs` starts Chrome with the extension, and `make-unpacked.sh` makes the scratch copy.
  - `fixture.mjs` is the fixture site; its `media/` folder holds the files and HLS streams.
  - `gen-table.mjs` prints the table above.

## First pass (before the redesign)

### Environment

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

### Results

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

### Bugs found and fixed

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

### Not verified, and why

- **Chrome's permission dialog for cookies:** headless Chrome grants the request without a dialog.
- **The toolbar icon and badge as drawn by Chrome:** headless Chrome has no toolbar. The badge text was read with `chrome.action.getBadgeText`, and the icon files were rendered.
- **The native right-click menu:** it cannot be clicked headless. The extension's listener was called with the same arguments instead.
- **Site access set to "On click" in Chrome's extension settings,** which withholds host permissions.
- **Other environments:** Brave, Edge, Firefox, Windows and Linux. The extension's own pairing between two browsers was not tried either.

### Observations for the design work

- A failed transfer shows the engine's raw reason, "curl: (22) The requested URL returned error: 404".
- The progress bar's filled part is hard to see on the dark track.
- The review window is a fixed 400 × 405 window, so the review of a plain file is mostly empty space.
- With more than one medium detected, the main button reads "Download from page".
- `chrome://extensions` marks the unpacked extension "Chrome can't verify where this extension comes from" and lists it under Safety check. This is expected for an unpacked extension and changes only with a store listing (see SECURITY_REVIEW F-16).
- After the extension is disconnected in FLUX, its old token stays in extension storage until a new pairing replaces it. This is deliberate: a program that cannot prove it holds the token, perhaps an impostor on the port, must not be able to make the extension forget it. The engine rejects the old token either way.

### Evidence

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
