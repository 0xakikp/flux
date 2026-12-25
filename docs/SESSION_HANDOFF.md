# Session handoff

**Last updated 2026-12-25 (release candidate; feature work stopped).** Read [`AGENTS.md`](../AGENTS.md) for the rules, then this file, then [`PROJECT_STATUS.md`](PROJECT_STATUS.md).

## State

- **Branch.** `feat/kelex-next` is pushed. `main` is untouched at `359679e`; only the owner merges. No tag or release was made.
- **Release candidate.** The head of `feat/kelex-next` on 2026-12-25. Its last code change is `4fe300e`; the commits on top (`d06eea8` and one count correction) update only the engine's development dependencies (`npm audit fix`) and the documentation.
- **Tests.** 253 of 253 pass on that tree (`npm test`, scratch home, 64 s, 0 skipped). The desktop shell passes 15 of 15 with and without `--features keychain`. The typechecks, `oxlint`, `cargo fmt`, `vite build` and `npm audit` are clean ([`TEST_REPORT.md`](TEST_REPORT.md)).
- **Feature work has stopped.** The candidate is handed over for independent verification ([`audit/INDEPENDENT_AUDIT_HANDOFF.md`](audit/INDEPENDENT_AUDIT_HANDOFF.md)). Add nothing new until the audit's findings and the owner's decisions are in.
- **Local review package** (git-ignored): `design/review/kelex-next/rc/` with its `README.md`, and the ZIP beside it, `design/review/kelex-next/flux-rc-review-2026-12-25.zip`. A scratch build of the release-candidate app is in `design/review/kelex-next/rc/build/FLUX RC Test.app`:
  - identifier `com.flux.rctest`, ad-hoc signed;
  - it is not installed;
  - its interface bundle hash matches a build of the final code;
  - run it only on a scratch home, as `tools/release-candidate/run-probe.sh` does.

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

## Pick up here

1. **Wait for the independent audit.** Fix only what it confirms, each with a test that fails first, and record the rest in [`KNOWN_ISSUES.md`](KNOWN_ISSUES.md).
2. **The owner's decisions**, listed in [`PROJECT_STATUS.md`](PROJECT_STATUS.md#decisions-waiting-for-the-owner). The first is a personal file still in `main`'s published history (committed in `7ca4d2c`): removing it needs a history rewrite, which only the owner can choose.
3. **The owner's click-through** of the debug build, from [`verification/MANUAL_CHECKLIST.md`](verification/MANUAL_CHECKLIST.md): drags from Finder and a browser, file pickers, Open and Show in Finder, Hide, Close Window, row keyboard, full screen, ⌘N focus, playback at the front, and Chrome's cookie dialog.
4. **After that, from [`ROADMAP.md`](ROADMAP.md):**
   - a free-space floor that pauses the queue;
   - aria2 RPC so torrents share the total limit;
   - the Keychain trial on a separate account;
   - Windows job objects for tool cleanup.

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
