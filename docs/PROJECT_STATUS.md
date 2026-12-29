# Project status

**2026-12-29 · branch `feat/kelex-next` · FLUX 3.0.0 draft preparation**

The release branch carries the reconciled engine, frontend, extension and updater changes from the final review. The release workflow packages the same source revision on the release-candidate branch for owner review. `main` remains at `359679e` (Kelex 2.3.5). The 3.0.0 release requires explicit publication approval and a decision about the personal file in public history.

## Where things stand

| Area | State |
|---|---|
| Interface | Direction D · Adaptive Flow is the only interface (D-24). It has Flow and Table views of one state, D's sidebar (shown, rail or hidden), Pulse, an inspector that docks right or at the bottom, and Settings, dialogs and Media Studio in D's language. Directions A, B and C are archived outside the app. Stored layouts move to version 3 with a migration (fresh installs open in Flow, upgrades in Table), and the release bundle carries no review code |
| Transfer actions | One action registry (`actionModel.ts`, `transferActions.ts`) feeds the Flow and Table rows, the inspector, the row menu, the macOS menu and FLUX Command, with the same labels, order, shortcuts and enabled rules (D-26) |
| Network privacy | A transfer's route is never bypassed. With Tor or a proxy required, an operation that cannot keep its route is refused with the reason. Feed checks, the torrent search, source lookups and extractor updates follow the Tor default. A direct connection for a torrent is chosen and confirmed per transfer, in FLUX only, after a warning about the public IP address. Proxy and site logins reach aria2, curl and yt-dlp on standard input, never on a command line. State version 6 keeps proxy logins in the credential store. Feeds, their items and FLUX's other automated requests cannot reach this Mac, link-local addresses or (for a feed that is not itself local) the local network, checked after resolving and on every redirect ([`NETWORK_PRIVACY.md`](NETWORK_PRIVACY.md)) |
| Security | Loopback boundary, token auth, engine proof, extension pairing, file confinement, owner-only files, durable state, and tools that stop with the engine. Content Security Policy and narrow window permissions. 21 live checks pass against two packaged builds ([`SECURITY_REVIEW.md`](SECURITY_REVIEW.md)). `npm audit` is clean everywhere, development dependencies included. Open decisions include extension identity and signing. Authenticated FFmpeg fallback is refused and the desktop log rotates with owner-only permissions |
| Media Studio | An editor: timeline with ruler, filmstrip and waveform, frame-accurate trim, crop, 11 presets checked with ffprobe, an export queue with Stop and Retry. Checked in the macOS app: playback, frame steps, trim, export, Stop, Retry and a dropped file |
| Network recovery | After their retries, transfers wait for a lost network (up to 30 minutes by default, timed while the Mac is awake) and continue from their partial file through their own route, byte-identical. Resume at launch is a setting, off by default |
| Performance | Queue windowing, memoized rows and batched updates; lighter engine lists and fewer state writes. The one-second progress glide uses a transform in visible rows and respects Reduce Motion ([`PERFORMANCE_REPORT.md`](PERFORMANCE_REPORT.md#progress-glide-2026-12-29)) |
| Accessibility | Contrast (no text under 4.5:1 in 21 rendered states), 11 px minimum, grid semantics, one tab stop, focus return, announcements, real tabs, Reduce motion. A VoiceOver pass is open |
| Desktop integration | macOS menu bar, Open (never programs), Show in Finder, window controls, engine restart after a crash, and quit stopping the engine. Debug builds run on a development profile of their own. Still to try by hand: drags from Finder and a browser, file pickers, Open and Show in Finder ([`verification/MANUAL_CHECKLIST.md`](verification/MANUAL_CHECKLIST.md)). Not built: notifications, tray, file associations |
| Browser extension | FLUX Capture in D's language, dark and light, with a pairing stepper and the engine's refusals kept on screen. Live pairing and loopback capture rechecked in an isolated Chrome profile. The cookie-permission dialog still needs a manual pass ([`verification/EXTENSION.md`](verification/EXTENSION.md)) |
| Rebrand | FLUX throughout; KELEX only in the compatibility layer. The repository is `0xakikp/flux` and the old address redirects ([`verification/REBRAND.md`](verification/REBRAND.md)) |
| Features | 331 capabilities audited: 172 verified, 24 implemented but not verified, 63 partial, 63 missing, 9 deferred ([`FEATURE_MATRIX.md`](FEATURE_MATRIX.md)) |
| Platforms | Apple silicon is the local runtime target. GitHub's candidate workflow builds Apple silicon, Intel macOS, Windows x64 and Linux x86-64. Windows and Linux have automated package checks and still need an interactive runtime pass |
| App updates | Manual for builds without a signing key. Signed fixtures cover signature and version checks and proxy routing for builds that enable the updater |

## Verification

- **Automated:** [Final review verification](TEST_REPORT.md) records the regression suites, fixture migrations, dependency audits and isolated runtime checks. Earlier packaged coverage follows.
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
4. **Signing and notarization** (F-17). The Mac release uses ad-hoc signing. Configure Developer ID and notarization for a future release. The app updater requires a separate signing key ([release setup](RELEASING.md#signing)).
5. **Extension identity** (F-16). A fixed extension ID is permanent once browsers pair with it. Decide on store distribution or a self-held key ([`design/EXTENSION_IDENTITY.md`](design/EXTENSION_IDENTITY.md)).
6. **Site passwords in the Keychain** (F-07). Stand-ins cover `--features keychain`. A trial on a separate macOS account is pending ([`design/CREDENTIAL_STORE.md`](design/CREDENTIAL_STORE.md)).
7. **Manual verification.** Follow the [manual checklist](verification/MANUAL_CHECKLIST.md), including the Kelex upgrade and rollback on synthetic or copied data.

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
