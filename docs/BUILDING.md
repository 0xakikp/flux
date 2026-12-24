# Building FLUX

How to build and check every part of FLUX from a clean checkout. For where the work stands, see [`SESSION_HANDOFF.md`](SESSION_HANDOFF.md). For the rules that apply to every run (scratch homes, ports, the owner's data), see [`../AGENTS.md`](../AGENTS.md).

## Requirements

| Tool | Version | Used for |
|---|---|---|
| Node.js | 22.18 or later (the engine itself runs on 20+) | Engine, interface, CLI, tests (`node --test` strips TypeScript types from 22.18) |
| Rust | stable, with the [Tauri 2 prerequisites](https://v2.tauri.app/start/prerequisites/) | Desktop shell |
| aria2c, curl, yt-dlp, FFmpeg with ffprobe | any current release; measurements in this repository used yt-dlp 2026.07.04 and FFmpeg 9.0.1 | Transfers and media |

Install the Node dependencies once per package:

```bash
npm install && (cd backend && npm install) && (cd frontend && npm install) && (cd desktop && npm install)
```

`./install.sh` does the same, installs the native tools with Homebrew or apt, links the `flx` CLI and its aliases into `~/.local/bin` (it never shadows an existing command, see [`CLI_NAMING.md`](CLI_NAMING.md)), and opens the extension folder. Use the commands below when you only want to build.

## Engine and CLI

```bash
cd backend
npx tsc --noEmit     # typecheck
npm run build        # dist/index.js (engine) and dist/cli/index.js (flx)
```

Run it only with a scratch home (see AGENTS.md):

```bash
S=$(mktemp -d)
HOME=$S/home DOWNLOAD_DIR=$S/downloads FLUX_ISOLATED=1 FLUX_PORT=3101 PORT=3101 node dist/index.js
```

The engine logs a `Data folders` line at startup. Check it names folders inside `$S`.

## Interface

```bash
cd frontend
npx tsc -b --noEmit && npx oxlint src && npx vite build   # dist/, bundled into the app
```

For work in a browser, run Vite against an isolated engine with the same token and an allowed origin (AGENTS.md shows the full command), or open the dev server with `?demo`, `?demo=1000`, `?demo=empty` or `?demo=offline` without an engine. Demo data is not in production builds.

## Desktop app

```bash
npm run app:dev      # debug build on its own development profile (desktop/.dev-profile), engine on 3311
npm run app:build    # release build: desktop/src-tauri/target/release/bundle/
```

`tauri build` first runs `npm run prepare:app`. That builds `frontend/dist` and the engine sidecar, a Node single-executable application in `desktop/src-tauri/binaries/flux-engine-<target triple>`. Debug builds are isolated on their own: see the "Debug builds" rule in AGENTS.md and `desktop/src-tauri/src/dev_profile.rs`.

**Test builds of the packaged app** must not share the release bundle identifier, because macOS keeps WebKit and cache data by bundle id in the real home whatever `HOME` says:

```bash
cd desktop
CARGO_TARGET_DIR=$S/target npx tauri build --bundles app \
  --config '{"identifier":"com.flux.<name>test","productName":"FLUX <Name> Test"}'
```

Launch it in the background with a scratch home, `open -g -n <app> --env HOME=$S/home --env DOWNLOAD_DIR=$S/downloads --env FLUX_ISOLATED=1 --env FLUX_TOKEN=… --env PORT=3211 --env FLUX_PORT=3211`. Afterwards delete `~/Library/WebKit/<id>`, `~/Library/Caches/<id>`, `$TMPDIR/<id>` and the scratch target. [`verification/NATIVE_DESKTOP.md`](verification/NATIVE_DESKTOP.md) lists what a packaged app writes. A test build overwrites `frontend/dist`; run `cd frontend && npx vite build` again before a release build.

Release builds are ad-hoc signed (`signingIdentity: "-"`). There is no Developer ID signing or notarization, so a downloaded build needs the "Open anyway" step in System Settings.

## Browser extension

`extension/` is loaded unpacked: `chrome://extensions`, Developer mode, Load unpacked, choose the folder. It has no build step and no dependencies. `flx extension install` opens the folder and the extensions page.

## Tests

| What | Command |
|---|---|
| Engine, CLI, extension and interface tests (builds the engine first, runs in a scratch home with its own temporary folder) | `npm test` |
| Desktop lifecycle (needs a built app) | `npm run test:desktop` |
| Rust shell | `cd desktop/src-tauri && cargo fmt --check && CARGO_TARGET_DIR=$S/target cargo test --offline` |
| Rust shell with the Keychain backend compiled in (uses its own Keychain service name in debug builds) | add `--features keychain` |
| Performance | `node scripts/perf/engine.mjs`, `node scripts/perf/queue.mjs` (see [`PERFORMANCE_REPORT.md`](PERFORMANCE_REPORT.md)) |

[`TEST_REPORT.md`](TEST_REPORT.md) has the latest counts and what each file covers, and [`RELEASE_CHECKLIST.md`](RELEASE_CHECKLIST.md) the owner's steps before a release.
