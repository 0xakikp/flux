# Session handoff

**Last updated 2026-12-29 · FLUX 3.0.0 release preparation.**

## Current release work

- `feat/kelex-next` resumes from `6ce3421`. The recovery checkpoint preserved the original 64 modified and 19 untracked files without changing the index. The previous GitHub draft was built from `d2769b0`; its assets predate the resumed changes.
- Reconciled the engine, interface, performance, desktop packaging and extension findings from the interrupted review. [Known issues](KNOWN_ISSUES.md), [security](SECURITY_REVIEW.md), [performance](PERFORMANCE_REPORT.md) and the [test report](TEST_REPORT.md) record the fixes and verification.
- The signing configuration for GitHub has no updater key. Use the draft's checked installers for this build. [Release setup](RELEASING.md#update-packages-fluxs-own-key) covers signed updates for a later build.
- The release workflow builds the exact revision on `release-candidate/3.0.0`. Its assembly step requires a matching source commit on each accepted platform artifact. The source revision is linked in the draft notes.
- Keep publishing blocked until the owner resolves or explicitly accepts the personal file in published history and approves publication. The local remediation plan is in the ignored review folder. The [manual checklist](verification/MANUAL_CHECKLIST.md) covers the remaining hands-on checks.

## What the consolidation and release-candidate work did (2026-12-24 to 2026-12-25)

1. **Direction D became the only interface** (D-24, `20297cc`). Its components are under plain names (`Flow.tsx`, `Sidebar.tsx`, `Pulse.tsx`, `Inspector.tsx`, `MediaStudio.tsx`, `StudioTimeline.tsx`, `SettingsPage.tsx`, `NewDownload.tsx`), and their styles are the production styles.
   - Stored layouts move to version 3 under `flux.workspace.v3` (`layout-model.ts`, with migrations from v1 and v2 and the old review keys). Fresh installs open in Flow, upgrades in Table.
   - Directions A, B and C are archived in `design/archive/directions-2026-12-24/`, and the review switch is gone.
2. **Network privacy** (`c3f642f`, [`NETWORK_PRIVACY.md`](NETWORK_PRIVACY.md)).
   - An operation that cannot keep its route is refused with the reason, never sent directly.
   - Feed checks, the torrent search, source lookups and extractor updates go through curl on the operation's route (`services/routed-fetch.ts`).
   - aria2, curl and yt-dlp get addresses, referers and logins on standard input (`services/tool-options.ts`).
   - Output is redacted (`utils/redact.ts`).
   - State version 6 moves proxy logins into the credential store, and `rss.json` is version 2.
3. **Direct connections for torrents, per transfer** (`0324b8f`).
   - With Tor on, New download explains that peers and trackers would see the public IP address, and keeps Add disabled until "Connect directly for this torrent" is chosen. It then asks for confirmation. The Tor setting never changes.
   - The inspector names the route.
   - A paired browser that asks for a direct connection gets 403 (`torrent-direct.test.mjs`).
4. **One transfer action registry** (`fa0f18e`, reconciled in `a7678b1`). `actionModel.ts` holds the ids, labels, order, groups, enabled rules and shortcuts (from `menuAccelerators`); `transferActions.ts` holds the per-job facts and icons.
   - The Flow and Table rows, the inspector, `TransferMenu.tsx`, the macOS menu and FLUX Command (`commands.tsx`, `commandModel.ts`, `CommandPalette.tsx`) all read from it (D-26).
   - FLUX Command was rebuilt as a keyboard-first, contextual field (`10c8c61`).
5. **Media Studio refinement** (`cc2fe21`): every preset exported on lavfi fixtures and checked with ffprobe, a Stop that ends FFmpeg's process group, and stated error states.
6. **Visual refinement** (`e098a73`): one icon grid with one stroke per size (`icons.test.ts`), sidebar hierarchy, docks that can be interrupted, contrast fixes, and the Pulse chart without colour literals.
7. **FLUX Capture**: a connect stepper in the popup, the engine's refusals kept on screen, and pairing captured on the desktop side (`e79cfdc`, `5fda93f`).
8. **Release-candidate verification** (2026-12-25).
   - **Suite.** The full suite ran again after each merge. One run had a real failure (240 of 241, the icon grid), which was fixed before counting.
   - **Packaged app.** Two packaged scratch builds ran with `open -g` on a scratch home: Media Studio end to end, 21 security checks, an engine restart after SIGKILL, and quit stopping the engine.
   - **Bugs found.** That run found two bugs, both fixed: no first frame in WebKit (`4fe300e`), and an interrupted `play()` switching to frames (`b4348eb`).
   - **Extension.** Its checks were rerun on the final code (54 of 55, 1 partial).
   - **Benchmarks.** Repeated (Table like for like, and Flow). The release candidate's per-frame layout comes from D's progress glide.
   - **Captures.** Final screens (35: 33 captures and 2 stills from a recording) and recordings (4) against a scratch engine.
   - **Manual checklist** written ([`verification/MANUAL_CHECKLIST.md`](verification/MANUAL_CHECKLIST.md)).

## Engine fixes from the 2026-12-25 reviews

Each has a test that fails on the code before it (mutation runs). Details are in [`KNOWN_ISSUES.md`](KNOWN_ISSUES.md#fixed-in-30-development) and [`SECURITY_REVIEW.md`](SECURITY_REVIEW.md) F-13, F-14, F-19.

- **F-14, automated sources.** Feed checks, their redirects, the torrent search and extractor updates, and every connection a feed item makes, are checked against where an automated source may connect (`utils/destinations.ts`, enforced in `routed-fetch.ts` and the gate). A feed item runs through the gate from its first request. Under Tor nothing is resolved locally. A download the person adds is unchanged and still reaches loopback and LAN addresses ([`NETWORK_PRIVACY.md`](NETWORK_PRIVACY.md#where-flux-connects-on-its-own); `feed-destinations.test.mjs`). Jobs carry an optional `automated` field, additive in state version 6, so the version was not raised.
- **Sleep and wake.** Network waits and retries use `utils/clock.ts` (a monotonic clock that leaves out sleep) and `services/network-wait.ts`. Waiting transfers are checked within 5 s of waking.
- **aria2 progress** comes from the summary once a second (`--show-console-readout=false --summary-interval=1`). With `--summary-interval=0` aria2 does not flush its readout over a pipe, so progress arrives only at exit: do not switch to it.
- **Logs.** `redactLogLine` (job logs: host and path only) and Bearer, `Cookie` and `Set-Cookie` removal in `redactText`.
- **Smaller ones.** `safeName` removes bidi and format characters; `flx extension` and the health check use no shell; feed videos take only proxy-carried streams.
- **Not changed.** Perf F2, the state-file rewrites during churn, is recorded in `KNOWN_ISSUES.md` with the reason.

## Practical notes

- **Isolated development.** See the snippet in `AGENTS.md`. The interface needs `VITE_FLUX_TOKEN` (the engine's `FLUX_TOKEN`) and `VITE_KELEX_API` pointing at the test port, and the engine needs `FLUX_ALLOWED_ORIGINS` for the interface's origin. `?demo=1000` exercises windowing without an engine; production builds need `VITE_FLUX_DEMO=1` for demo mode.
- **Release-candidate tools** are kept in `design/review/kelex-next/rc/tools/release-candidate/` (local). Their paths point at this session's scratch folder; change them before reuse.
  - `build.sh` builds the scratch apps with a scratch `CARGO_TARGET_DIR`. `PROBE_ONLY=1` builds only the probe app, which has `probe.js` injected into a scratch copy of `dist`.
  - `run-probe.sh <app> <id> <out>` is the packaged-app run:
    - it refuses any identifier but `com.flux.*test`;
    - it launches with `open -g -n` on a scratch home and port 3211;
    - it runs `secprobe.sh`;
    - it kills the engine to see it restart, then quits the app and removes the identifier's `~/Library` folders.
  - `server.mjs` is the fixture and report server on 3299.
  - `capture.mjs`, `record.mjs` and `static.mjs` make the final captures and recordings against a scratch engine. They seed `localStorage` with `Page.addScriptToEvaluateOnNewDocument`; setting it after load is overwritten by the running page.
  - `queue-table.mjs` is `scripts/perf/queue.mjs` with the stored layout set to Table. `diag.mjs` hides regions or transitions to find per-frame costs.
- **Performance.** `scripts/perf/queue.mjs` opens builds in their default view, which is Flow for the release candidate. Its `renderedRows` counts only `.job-row`.
- **Extension checks.** These run in a scratch Chrome. Run `design/review/kelex-next/rc/extension/tools/make-unpacked.sh <repo>`, then `node …/verify.mjs <repo>`, with ports 3721–3723 free. Never load the extension into the owner's browser profile.
- **Never post input to the owner's desktop session.** No synthetic mouse or keyboard events, no raising, moving or focusing windows, no `AXPress`, no waiting for the owner to go idle.
  - Read the app through its engine API and window-only captures.
  - Inside a scratch test app's own page, DOM events are fine (the probe).
  - In headless Chrome with a scratch profile, CDP input is fine.
  - `npm run test:desktop` starts the executable directly, and its window can take focus; run it only where that is acceptable.
- **Test apps.** Build them with a scratch identifier and `--bundles app`, and never install them. Afterwards delete `~/Library/WebKit/<id>`, `~/Library/Caches/<id>` and the identifier's folders in `DARWIN_USER_TEMP_DIR` and `DARWIN_USER_CACHE_DIR` ([`verification/NATIVE_DESKTOP.md`](verification/NATIVE_DESKTOP.md)).
- **Disk and shared folders.** Keep at least 10 GB free. `desktop/src-tauri/target` is shared with the owner's builds (about 12 GB): leave it, and use a scratch `CARGO_TARGET_DIR`. `git stash` is shared too; do not use a bare `git stash`.
- **Code conventions.**
  - A new menu item needs its id in `menu.rs` and `menuModel.ts`, and an entry in the action registry or FLUX Command; `nativeMenu.test.ts` fails otherwise.
  - A new engine setting goes in `utils/settings.ts` and in `Config` in `frontend/src/downloads.ts`, with a test against a synthetic state file.
  - A change to stored data needs a versioned migration.
