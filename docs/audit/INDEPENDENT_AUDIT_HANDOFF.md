# Independent audit handoff

Instructions for an independent auditor (Codex, Astra or a person) reviewing the FLUX 3.0 release candidate before the owner decides whether to merge it into `main`. The work was written by Claude agents. Audit it without taking their reports on trust: rerun what is claimed, and read the code behind each claim.

## What to audit

- **Repository:** `github.com/0xakikp/flux` (public; renamed from `kelex-download-engine`, which redirects).
- **Branch:** `feat/kelex-next`. The commit under review is the branch head the owner hands over (2026-12-25). Its last code change is `4fe300e`; the commits on top (`d06eea8` and a count correction) change only the engine's development dependencies and the documentation, and the owner's handoff names the head's hash. Check it with `git log -1`. `main` (`359679e`) holds the last reviewed release and must not be changed.
- **Product:** a macOS desktop download manager (Tauri 2 shell, React 19 interface, Fastify 5 engine driving aria2c, curl, yt-dlp and FFmpeg), a CLI (`flx`) and a Chrome MV3 extension (FLUX Capture). Windows and Linux builds exist in configuration only and were never run.
- **Scope:** everything on the branch since `main` (`git diff main...feat/kelex-next`). Earlier audits are in this folder ([`ENGINE_AUDIT.md`](ENGINE_AUDIT.md), [`FRONTEND_AUDIT.md`](FRONTEND_AUDIT.md), [`FEATURE_INVENTORY.md`](FEATURE_INVENTORY.md)) and in [`../SECURITY_REVIEW.md`](../SECURITY_REVIEW.md). Do not report an item those already list as open unless you find it worse than stated.

## Rules for the audit

The owner uses this Mac and runs FLUX on it with real data. These rules are not optional.

1. **Never touch real data.** Run every engine, test, CLI command and app with a scratch `HOME` and `DOWNLOAD_DIR`, and with `FLUX_ISOLATED=1`. Never open, list or `stat` `~/kelex-downloads`, `~/.kelex`, `~/flux-downloads` or `~/.flux`. Prove isolation from the scratch side: the engine logs a `"Data folders"` line at startup. See [`../INCIDENT_2026-12-24.md`](../INCIDENT_2026-12-24.md).
2. **Ports:** not 3001, 3002 or 5173. Set `FLUX_PORT` and `PORT` together.
3. **No Keychain, no real credentials, no browser profiles, cookies or accounts.** Credential tests use stand-ins. The extension is tested only in a scratch Chrome profile loaded over DevTools.
4. **No input into the owner's desktop session**: no synthetic mouse or keyboard events, no AppleScript UI scripting, and no raising, moving or focusing windows. Launch packaged test apps with `open -g -n` and capture only their own window (`screencapture -l <window id>`). Input inside headless Chrome with a scratch profile is fine. Anything that needs a real click or drag is on the owner's list ([`../verification/MANUAL_CHECKLIST.md`](../verification/MANUAL_CHECKLIST.md)).
5. **Test apps get a scratch identifier**, never `com.kelex.downloadengine`. Build with `--config '{"identifier":"com.flux.<name>test","productName":"FLUX <Name> Test"}'` and a scratch `CARGO_TARGET_DIR`. `HOME` does not isolate WebKit or AppKit, so delete `~/Library/WebKit/<id>`, `~/Library/Caches/<id>`, `$(getconf DARWIN_USER_TEMP_DIR)<id>` and `$(getconf DARWIN_USER_CACHE_DIR)<id>` afterwards. Never install anything into `/Applications`.
6. **Leave `desktop/src-tauri/target` alone.** It is shared with the owner's builds (about 12 GB). Keep at least 10 GB of disk free; delete your own scratch output when done.
7. **Network:** only loopback fixtures or clearly public test content. No downloads from sites that need an account, and no attempts to get around DRM, paywalls or access controls.
8. **Read-only on the repository:** do not push, merge, tag, release, force-push or change repository settings. Put findings in a report; fixes are the owner's call.
9. **Stop only the processes you started**, by their own PID or task.

## Already known

The authors list these as open in [`../KNOWN_ISSUES.md`](../KNOWN_ISSUES.md) and in [`../PROJECT_STATUS.md`](../PROJECT_STATUS.md#decisions-waiting-for-the-owner). Report one only if you find it worse than stated.
- **History.** A personal file is in `main`'s published history (`7ca4d2c`); it is untracked since `d2d4677`.
- **Routes.** `POST /downloads` answers a refused route with 400, where other routes use 409.
- **Credentials and logs:**
  - FFmpeg's command line carries the media address, and for some sites `-headers` and `-cookies`;
  - local-only tools inherit `FLUX_TOKEN` when it is set in the shell;
  - `engine.log` has default permissions and is never rotated;
  - site passwords are in an owner-only plaintext file unless the app is built with `--features keychain`.
- **Interface.** D's one-second progress glide lays the page out on every frame while transfers move. It costs 16–29 ms/s in headless Chrome, with no long tasks.
- **Not tried in the packaged app** (they need a person at the window): drags from Finder and a browser, file pickers, Open, Show in Finder, Hide, Close Window, row keyboard and full screen.
- **Not built:** notifications, tray, file associations, and Windows and Linux.

## Setup

[`../BUILDING.md`](../BUILDING.md) has the requirements: Node 22.18 or later, aria2c, curl, yt-dlp and FFmpeg with ffprobe; Rust stable for the desktop shell.

```bash
git clone https://github.com/0xakikp/flux && cd flux && git checkout feat/kelex-next
(cd backend && npm ci) && (cd frontend && npm ci) && (cd desktop && npm ci) && npm ci
npm test                                   # builds the engine, then runs every test in a scratch HOME
cd frontend && npx tsc -b --noEmit && npx oxlint src && npx vite build
cd ../desktop/src-tauri && cargo fmt --check && cargo test --offline
```

An isolated engine and interface, for anything you want to try by hand:

```bash
S=$(mktemp -d); export FLUX_TOKEN=$(openssl rand -hex 32)
(cd backend && HOME=$S/home DOWNLOAD_DIR=$S/downloads FLUX_ISOLATED=1 FLUX_PORT=3101 PORT=3101 \
  FLUX_ALLOWED_ORIGINS=http://localhost:5199 npx tsx src/index.ts) &
(cd frontend && VITE_FLUX_TOKEN=$FLUX_TOKEN VITE_KELEX_API=http://127.0.0.1:3101 npx vite --port 5199)
```

`?demo`, `?demo=1000`, `?demo=empty` and `?demo=offline` show the interface without an engine.

## What to check, in order of risk

For each item, the claim, where it is implemented and what tests it. Confirm the tests fail when the control is removed (mutation), not only that they pass.

### 1. Engine boundary

- **Claims:**
  - every request needs a bearer token, and paired browsers get a narrower capture scope;
  - a non-loopback `Host` is refused, and only the app, extension origins and `FLUX_ALLOWED_ORIGINS` are allowed;
  - clients send the token only to an engine that proves it knows it (an HMAC bound to the port);
  - file routes resolve real paths inside the download folder;
  - Settings need full control;
  - Open refuses programs, scripts and executables.
- **Code:** `backend/src/index.ts` (hooks), `backend/src/utils/auth.ts`, `utils/access.ts`, `routes/files.ts`, `routes/clients.ts`, `desktop/src-tauri/src/main.rs` (`engine_connection`, `open_download`), `frontend/src/openable.ts`.
- **Tests:** `security.test.mjs`, `launch.test.mjs`, `desktop/test/extension-handoff.test.mjs`, `desktop/test/engine-lifecycle.test.mjs` (impostor on the port), `openable.test.ts`.

### 2. Routes and network privacy

- **Claims:**
  - with Tor or a proxy required, nothing falls back to a direct connection: RSS checks, the torrent search, source lookups and extractor updates are routed or refused with the reason;
  - torrents cannot use Tor. While Tor is the default, a torrent starts only after a direct connection is chosen and confirmed for that transfer in FLUX itself; a paired browser cannot choose it (403), retries keep the transfer's own route, and the global Tor setting is never changed;
  - proxy logins and source addresses reach aria2, curl and yt-dlp only on standard input.
- **Code:** `backend/src/services/routed-fetch.ts`, `routes/downloads.ts` (`directRefusal`), `services/rss.ts`, `services/transfer.ts`, `utils/redact.ts`, `frontend/src/newDownloadModel.ts` (`torrentRoute`), `useAddDownload.ts`, `transferStatus.ts` (`routeLabel`).
- **Tests:** `network-routing.test.mjs`, `routed-fetch.test.mjs`, `torrent-direct.test.mjs`, `torrent-route.test.mjs`, `media-route.test.mjs`, `credential-leaks.test.mjs`, `privacy-units.test.mjs`, `newDownloadModel.test.ts`.
- **Check by hand:** watch `ps -axww -o args=` during a routed transfer with a login, and `grep` the engine log, API errors and `state.json` for the login and for a secret in a source query.
- **Known open:** FFmpeg's argv carries the media URL and any `-headers` and `-cookies` (yt-dlp builds it); `engine.log` permissions and rotation; F-14 private-address blocking ([`../KNOWN_ISSUES.md`](../KNOWN_ISSUES.md)).

### 3. Isolation and data safety

- **Claims:**
  - importing engine modules touches no files;
  - `FLUX_ISOLATED=1` refuses real data folders;
  - debug desktop builds run on `desktop/.dev-profile` (port 3311), refuse a profile inside the real home's FLUX folders, and strip tokens and download folders from the shell.
- **Code:** `backend/src/index.ts` (`start()`), `backend/src/utils/isolation.ts`, `desktop/src-tauri/src/dev_profile.rs`.
- **Tests:** `isolation.test.mjs`, every test's `isolation-guard.mjs` import, `cargo test`.

### 4. Process lifecycle

- **Claims:**
  - tools run in their own process groups, under a watchdog;
  - cancelling stops what a tool started;
  - a killed engine or app leaves nothing running;
  - the app restarts a crashed engine;
  - quitting the app stops the engine.
- **Code:** `backend/src/utils/children.ts`, `utils/logger.ts`, `main.rs`.
- **Tests:** `processes.test.mjs`, `engine-lifecycle.test.mjs`. Evidence of the packaged app is in [`../verification/NATIVE_DESKTOP.md`](../verification/NATIVE_DESKTOP.md).

### 5. Stored data and upgrades

- **Claims:**
  - versioned migrations keep existing data: state v6 (proxy logins move to the credential store), `rss.json` v2, and interface layout v3 (`flux.workspace.v3`; upgrades from v2 keep Table and the bottom dock, fresh installs start in Flow);
  - the KELEX names, folders and preferences still work.
- **Code:** `backend/src/services/download-manager.ts` (state versions), `backend/src/utils/brand.ts`, `frontend/src/layout-model.ts`.
- **Tests:** `state.test.mjs`, `state-v6.test.mjs`, `brand-migration.test.mjs`, `settings.test.mjs`, `layout-model.test.ts`. Write a fixture of your own from an older shape and load it.

### 6. Interface

- **Claims:**
  - Direction D is the only design;
  - the release bundle holds no exploration code (no `DirectionSwitcher`, `data-direction`, `xa-`/`xb-`/`xc-` styles or review switch);
  - colours exist only in `frontend/src/index.css`;
  - one registry of transfer actions feeds rows, the inspector, the row menu, the native menu and FLUX Command;
  - text is at least 11 px, with contrast 4.5:1 or more in every theme;
  - no control does nothing.
- **Code:** `frontend/src/actionModel.ts`, `transferActions.ts`, `commands.tsx`, `commandModel.ts`, `index.css`.
- **Tests:** `actionModel.test.ts`, `command-model.test.ts`, `icons.test.ts`, `nativeMenu.test.ts`.
- **Check by hand:** `grep` the built `frontend/dist`; keyboard-only use in headless Chrome; the contrast audit.

### 7. Media Studio

- **Claims:**
  - every preset produces a valid file of the trimmed length (ffprobe);
  - Stop ends FFmpeg's process group and removes the partial file;
  - error states give a next step;
  - only an undecodable source falls back to FFmpeg frames.
- **Code:** `backend/src/services/media-studio.ts`, `routes/converter.ts`, `frontend/src/useStudio.ts`, `studioModel.ts`, `MediaStudio.tsx`.
- **Tests:** `studio-presets.test.mjs`, `studio-media.test.mjs`, `media-studio.test.mjs`, `studio-model.test.ts`.

### 8. Extension

- **Claims:**
  - pairing needs a code allowed in FLUX;
  - the token is bound to the pairing origin and never sent to an engine that cannot prove it;
  - cookies leave only with the optional permission and the setting on, and only for the link's own host;
  - turning the setting off gives the permission back;
  - refusals are shown in FLUX's words.
- **Code:** `extension/engine.js`, `background.js`, `popup.js`, `manifest.json`.
- **Evidence:** [`../verification/EXTENSION.md`](../verification/EXTENSION.md).

### 9. Numbers

Every speed, progress and statistic must come from aria2, yt-dlp, curl or FFmpeg, never be invented or padded. Every performance claim must have a measurement in [`../PERFORMANCE_REPORT.md`](../PERFORMANCE_REPORT.md), reproducible with `scripts/perf/engine.mjs` and `scripts/perf/queue.mjs`.

## How to report

Write one file, for example `docs/audit/INDEPENDENT_AUDIT_<date>.md`, and hand it to the owner rather than committing to the branch. For each finding give:
- an ID and a severity (Critical, High, Medium, Low, Info);
- `file:line` at the audited commit;
- how you know: **Verified** (reproduced, with the steps), **Code** (read in the code) or **Unverified** (inferred);
- the expected and the actual behaviour;
- a suggested fix.

List separately:
- the claims you confirmed;
- the tests you saw fail when you removed their control;
- anything you could not check, and why.

## Where the evidence is

- **Release candidate package:** the owner has it locally and can hand it over: `design/review/kelex-next/rc/`, and its ZIP `design/review/kelex-next/flux-rc-review-2026-12-25.zip`. It is not in git. It holds:
  - screenshots and recordings;
  - native app evidence and extension evidence;
  - the test, security and performance reports;
  - the feature matrix and known limitations;
  - migration checks and the manual checklist;
  - the scripts that produced them (`tools/release-candidate/`).
- **Packaged-app checks you can rerun:** `tools/release-candidate/run-probe.sh` in that package. It launches a scratch build with `open -g -n` on a scratch home, runs the 21 security checks, kills the engine to see it restart, quits the app, and removes the identifier's macOS folders. It never posts input. Build the app first with a scratch identifier, as in rule 5.
- **Status of every capability:** [`../FEATURE_MATRIX.md`](../FEATURE_MATRIX.md).
- **Last test run, with counts:** [`../TEST_REPORT.md`](../TEST_REPORT.md).
- **Why each security control exists:** [`../SECURITY_REVIEW.md`](../SECURITY_REVIEW.md).
- **Routing, per operation:** [`../NETWORK_PRIVACY.md`](../NETWORK_PRIVACY.md).
