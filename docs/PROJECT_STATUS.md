# Project status

**2026-12-25 · branch `feat/kelex-next` · version 3.0.0 (release candidate, unreleased)**

`main` is at `359679e` (KELEX 2.3.5). Everything below is on `feat/kelex-next` and waits for the owner's review and an independent audit. Nothing has been merged into `main`, tagged or released. Feature work has stopped. The branch is handed over for verification ([`audit/INDEPENDENT_AUDIT_HANDOFF.md`](audit/INDEPENDENT_AUDIT_HANDOFF.md)).

The release candidate is the head of `feat/kelex-next` on 2026-12-25. Its last code change is `4fe300e`; the commits on top (`d06eea8` and one count correction) update the engine's development dependencies and the documentation only.

## Where things stand

| Area | State |
|---|---|
| Interface | Direction D · Adaptive Flow is the only interface (D-24). It has Flow and Table views of one state, D's sidebar (shown, rail or hidden), Pulse, an inspector that docks right or at the bottom, and Settings, dialogs and Media Studio in D's language. Directions A, B and C are archived outside the app. Stored layouts move to version 3 with a migration (fresh installs open in Flow, upgrades in Table), and the release bundle carries no review code |
| Transfer actions | One action registry (`actionModel.ts`, `transferActions.ts`) feeds the Flow and Table rows, the inspector, the row menu, the macOS menu and FLUX Command, with the same labels, order, shortcuts and enabled rules (D-26) |
| Network privacy | A transfer's route is never bypassed. With Tor or a proxy required, an operation that cannot keep its route is refused with the reason. Feed checks, the torrent search, source lookups and extractor updates follow the Tor default. A direct connection for a torrent is chosen and confirmed per transfer, in FLUX only, after a warning about the public IP address. Proxy and site logins reach aria2, curl and yt-dlp on standard input, never on a command line. State version 6 keeps proxy logins in the credential store ([`NETWORK_PRIVACY.md`](NETWORK_PRIVACY.md)) |
| Security | Loopback boundary, token auth, engine proof, extension pairing, file confinement, owner-only files, durable state, and tools that stop with the engine. Content Security Policy and narrow window permissions. 21 live checks pass against two packaged builds ([`SECURITY_REVIEW.md`](SECURITY_REVIEW.md)). `npm audit` is clean everywhere, development dependencies included. Open: extension ID, signing, FFmpeg's command line for some media, `engine.log` permissions |
| Media Studio | An editor: timeline with ruler, filmstrip and waveform, frame-accurate trim, crop, 11 presets checked with ffprobe, an export queue with Stop and Retry. Checked in the macOS app: playback, frame steps, trim, export, Stop, Retry and a dropped file |
| Network recovery | After their retries, transfers wait for a lost network (up to 30 minutes by default) and continue from their partial file through their own route, byte-identical. Resume at launch is a setting, off by default |
| Performance | Queue windowing, memoized rows and batched updates; lighter engine lists and fewer state writes. The release candidate's Table is 22–42 ms slower to first rows than the build before D, and lays the page out on every frame while transfers move, because of D's one-second progress glide (16–29 ms/s, no long tasks) ([`PERFORMANCE_REPORT.md`](PERFORMANCE_REPORT.md#release-candidate-2026-12-25)) |
| Accessibility | Contrast (no text under 4.5:1 in 21 rendered states), 11 px minimum, grid semantics, one tab stop, focus return, announcements, real tabs, Reduce motion. A VoiceOver pass is open |
| Desktop integration | macOS menu bar, Open (never programs), Show in Finder, window controls, engine restart after a crash, and quit stopping the engine. Debug builds run on a development profile of their own. Still to try by hand: drags from Finder and a browser, file pickers, Open and Show in Finder ([`verification/MANUAL_CHECKLIST.md`](verification/MANUAL_CHECKLIST.md)). Not built: notifications, tray, file associations |
| Browser extension | FLUX Capture in D's language, dark and light, with a pairing stepper and the engine's refusals kept on screen. Rerun against the final code: 55 checks, 54 verified, 1 partial (Chrome's cookie-permission dialog) ([`verification/EXTENSION.md`](verification/EXTENSION.md)) |
| Rebrand | FLUX throughout; KELEX only in the compatibility layer. The repository is `0xakikp/flux` and the old address redirects ([`verification/REBRAND.md`](verification/REBRAND.md)) |
| Features | 331 capabilities audited: 172 verified, 24 implemented but not verified, 63 partial, 63 missing, 9 deferred ([`FEATURE_MATRIX.md`](FEATURE_MATRIX.md)) |
| Platforms | macOS Apple silicon only. Windows and Linux never built or run |

## Verification

- **Automated:** 253 of 253 tests in a scratch home (`npm test`, 64 s), 0 skipped. The desktop shell passes 15 of 15 with and without `--features keychain`. The typechecks, `oxlint`, `cargo fmt` and the builds are clean ([`TEST_REPORT.md`](TEST_REPORT.md)).
- **Packaged app:** two scratch builds of the release candidate ran on a scratch home with `open -g`, and no input reached the desktop ([`verification/NATIVE_DESKTOP.md`](verification/NATIVE_DESKTOP.md#release-candidate-2026-12-25)). The run checked:
  - Media Studio end to end;
  - the 21 security checks;
  - an engine restart after SIGKILL;
  - quit stopping the engine;
  - the macOS folders removed afterwards.
- **Browser and extension:** final captures and recordings against a scratch engine, and the extension's checks rerun in a scratch Chrome.
- **Manual:** the checks that need a person at the window are in [`verification/MANUAL_CHECKLIST.md`](verification/MANUAL_CHECKLIST.md), on the debug build's own profile.

## Decisions waiting for the owner

1. **A personal file in the public history.** `d2d4677` stopped tracking a personal file under `backend/downloads/`, but it was committed in `7ca4d2c`, which is in `main`'s published history. Removing it means rewriting published history (and asking GitHub to drop cached views). That is the owner's call, and agents must not force-push.
2. **Merging.** Review `feat/kelex-next`, read the independent audit, and decide when to merge into `main`.
3. **Licence.** The repository is public but has no `LICENSE` file and no `license` field, so the default is all rights reserved.
4. **Names in the bundle.** The app menu, Dock and Cmd-Tab show "FLUX Desktop" (`productName`, `CFBundleName`), and the identifier stays `com.kelex.downloadengine`, which keeps existing installs and their data. Choose the bundle name. Also set `bundle.publisher` and copyright (a Windows installer would read `kelex` today), and wire in the existing DMG and installer art.
5. **Signing and notarization** (F-17). These need a paid Apple Developer account. Release builds are ad-hoc signed.
6. **Extension identity** (F-16). A fixed extension ID is permanent once browsers pair with it, so decide on store distribution or a self-held key first ([`design/EXTENSION_IDENTITY.md`](design/EXTENSION_IDENTITY.md)).
7. **Site passwords in the Keychain** (F-07). The feature is built behind `--features keychain` and tested with stand-ins only. Try it on a separate macOS account before it becomes the default ([`design/CREDENTIAL_STORE.md`](design/CREDENTIAL_STORE.md)).
8. **FFmpeg's command line.** yt-dlp gives FFmpeg the media address, and for some sites `-headers` and `-cookies`, on its command line, readable with `ps` by the same account while it runs. Accept this, or change how FFmpeg is started.
9. **Private-address blocking** (F-14). FLUX's automated requests (feeds, search) may still reach local and private addresses.
10. **`engine.log`.** The desktop app creates it with default permissions and never rotates it (F-13).
11. **A refused route's status in `POST /downloads`** is 400, while the other routes answer 409. Changing it changes the API.
12. **The progress glide.** Keep D's one-second bar glide, or move it to the compositor to avoid the per-frame layout ([`PERFORMANCE_REPORT.md`](PERFORMANCE_REPORT.md#release-candidate-2026-12-25)).
13. **A web link that serves a torrent, with no route.** FLUX still starts BitTorrent for it; with a proxy or Tor it only saves the file. Say if it should always only save it.
14. **Recovery defaults.** Resume at launch is off, and transfers wait up to 30 minutes for a lost network. Say if either should change.
15. **The social preview** (`brand/export/social-preview.png`) is not uploaded. It is a GitHub setting.
16. **Renaming the local checkout folder** changes the unpacked extension's ID, so a paired browser would need to pair again.

## Commits on this branch since `main`

See `git log main..feat/kelex-next` (146 commits up to `4fe300e`). The consolidation and verification, newest first:

| Commit | Change |
|---|---|
| `4fe300e` | Media Studio shows a new video's first frame in the macOS app (found in the packaged-app run) |
| `5fda93f` | Merge: FLUX Command as a keyboard-first field, the extension's setup and pairing |
| `a7678b1` | Merge: one action model for every transfer surface |
| `b4348eb` | An interrupted `play()` keeps the player; only an undecodable source shows frames |
| `5705220` | The Tor default's note says what else it routes, and what a torrent needs |
| `e098a73` | Merge: the Direction D visual refinement (icon grid, sidebar hierarchy, docks, contrast) |
| `624dd40` | A manual checklist for the checks that need a person at the window |
| `cc2fe21` | Merge: the Media Studio refinement (presets on fixtures, Stop, error states) |
| `0324b8f` | A direct connection for a torrent is chosen and confirmed per transfer |
| `20297cc` | Merge: the Direction D consolidation, one production interface (layout v3) |
| `c3f642f` | Merge: network privacy, with routes enforced, logins off command lines and state version 6 |
| `758a7e4` | Merge: the rebrand verification and the CLI port fix |
