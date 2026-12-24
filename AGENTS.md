# Working on FLUX

Rules for coding agents and contributors. Read [`docs/SESSION_HANDOFF.md`](docs/SESSION_HANDOFF.md) first for where the work stands, and [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md) for how the pieces fit.

## Never touch the owner's real data

The owner runs FLUX on this machine. Their queue, files and settings live in `~/kelex-downloads/.kelex` and `~/.kelex` (or `~/flux-downloads/.flux` and `~/.flux`).

- Run every engine, test, CLI command and one-off `import` of engine code with a **scratch `HOME` and `DOWNLOAD_DIR`**, and set `FLUX_ISOLATED=1`: the engine then refuses to start if a folder it would use is real FLUX data.
- Never open the owner's folders, not even to list or `stat` them to check a run. Prove isolation from the scratch side: decoy homes, and the `"Data folders"` line the engine logs at startup. See [`docs/INCIDENT_2026-12-24.md`](docs/INCIDENT_2026-12-24.md).
- Engine services start only from `backend/src/index.ts` (`start()`). Keep file and network work out of constructors and module scope, so importing a module never touches anyone's data.
- Use ports other than 3001 and 3002 (the app's), set with `FLUX_PORT` and `PORT` together. The CLI reads only `FLUX_PORT`.
- Do not stop processes you did not start, do not replace the installed app, and do not register login items or file associations.
- Use only local fixtures or clearly public test content as download sources. Never use the owner's browser profiles, cookies or accounts.
- **Debug builds of the desktop app are isolated on their own.** `npm run tauri dev`, `cd desktop && npm run dev` and `cargo run` start on a development profile (`desktop/.dev-profile`, or `FLUX_DEV_HOME`): the app and its engine get `HOME` and `DOWNLOAD_DIR` inside it, `FLUX_ISOLATED=1`, engine port 3311 (a `PORT` of 3000–3002 is refused; `FLUX_PORT` follows it) and a WebView profile of their own. A profile at or inside the account's home or FLUX folders is refused. Release builds are unchanged. See `desktop/src-tauri/src/dev_profile.rs`. Tokens, vault sockets and download folders from the shell are removed, and links or another letter case cannot reach the real folders. A `--features keychain` debug build uses its own Keychain service name.
- **`HOME` does not isolate a macOS app.** WebKit and AppKit resolve `~/Library` from the user database, so a packaged test app writes `~/Library/WebKit/<bundle id>`, `~/Library/Caches/<bundle id>` and `$TMPDIR/<bundle id>` in the real home whatever `HOME` says. Build test apps with a scratch identifier (`--config '{"identifier":"com.flux.<name>test"}'`), never `com.kelex.downloadengine`, and delete those folders afterwards. [`docs/verification/NATIVE_DESKTOP.md`](docs/verification/NATIVE_DESKTOP.md) lists the paths measured.

```bash
S=$(mktemp -d)
export FLUX_TOKEN=$(openssl rand -hex 32)
(cd backend && HOME=$S/home DOWNLOAD_DIR=$S/downloads FLUX_ISOLATED=1 FLUX_PORT=3101 PORT=3101 \
  FLUX_ALLOWED_ORIGINS=http://localhost:5199 npx tsx src/index.ts) &
(cd frontend && VITE_FLUX_TOKEN=$FLUX_TOKEN VITE_KELEX_API=http://127.0.0.1:3101 npx vite --port 5199)
```

For interface work without an engine, open the dev server with `?demo`, `?demo=1000`, `?demo=empty` or `?demo=offline`.

## Commands

| Task | Command |
|---|---|
| All tests (builds the engine first; runs in a scratch home) | `npm test` |
| Desktop lifecycle test (needs a built app) | `npm run test:desktop` |
| Engine typecheck and build | `cd backend && npx tsc --noEmit && npm run build` |
| Interface typecheck, lint, build | `cd frontend && npx tsc -b --noEmit && npx oxlint src && npx vite build` |
| Rust shell | `cd desktop/src-tauri && cargo fmt --check && cargo test --offline` |

In a git worktree whose `node_modules` are symlinks to another checkout, `npm test`'s engine build stops with TS2742; build with `cd backend && npx tsc --preserveSymlinks`, then run `node scripts/run-tests.mjs`. Node 22.18 or later is needed for the TypeScript tests (`node --test` strips types). Every engine and desktop test file starts with `import './isolation-guard.mjs'` (the guard refuses the real home), and a test checks that.

## Rules of the codebase

- **Security controls are not negotiable.** Do not loosen the Host and Origin checks, the token, the engine proof, path confinement or file permissions to make something work. [`docs/SECURITY_REVIEW.md`](docs/SECURITY_REVIEW.md) explains each one.
- **Routes are never bypassed.** With Tor or a proxy required, an operation that cannot keep its route is refused with the reason, never sent directly. A direct connection for a torrent is chosen and confirmed for that one transfer in FLUX itself, never by a paired browser and never by the engine on its own. Proxy logins reach tools only on standard input. See [`docs/NETWORK_PRIVACY.md`](docs/NETWORK_PRIVACY.md).
- **Keep the KELEX compatibility layer.** `FLUX_*` variables fall back to `KELEX_*`, and existing `.kelex` folders, the bundle ID and stored preferences are used in place. Any change to stored data needs a versioned migration and a test against a synthetic fixture.
- **Never invent numbers.** Speeds, progress and statistics come from aria2, yt-dlp, curl or FFmpeg. Performance claims need a measurement in [`docs/PERFORMANCE_REPORT.md`](docs/PERFORMANCE_REPORT.md).
- **No telemetry**, no network calls the user did not ask for, and no automatic execution of downloaded files.
- **Interface:** Direction D · Adaptive Flow is the approved production design (D-24). Refine it; do not redesign it or add design explorations to the app. Colour values live only in `frontend/src/index.css` (tokens everywhere else). The sidebar is D's own (shown, rail or hidden); add no other navigation chrome. No cards around regions, monochrome icons, 11 px minimum text, and keep Obsidian pure black. See [`docs/design/DIRECTION_D.md`](docs/design/DIRECTION_D.md), [`docs/DESIGN_SYSTEM.md`](docs/DESIGN_SYSTEM.md) and [`docs/DESIGN_DECISIONS.md`](docs/DESIGN_DECISIONS.md).
- **No placeholder controls.** A button that does nothing, or a setting that cannot take effect, is a bug.
- **Do not disable or weaken tests** to get a green run. Record a real failure in [`docs/KNOWN_ISSUES.md`](docs/KNOWN_ISSUES.md).

## Git

- Work on `feat/kelex-next`. `main` holds the last reviewed release; only the owner merges into it.
- Never force-push or rewrite pushed history.
- Before every commit, scan the diff for tokens, keys, personal paths, real download history and logs. The repository is public.
- Do not commit screenshots in bulk, builds, binaries or review packages. Review material goes in the git-ignored `design/review/`.
- No releases, tags or repository setting changes without the owner.

## When you finish

Update [`docs/SESSION_HANDOFF.md`](docs/SESSION_HANDOFF.md) and [`docs/PROJECT_STATUS.md`](docs/PROJECT_STATUS.md), move fixed items in [`docs/KNOWN_ISSUES.md`](docs/KNOWN_ISSUES.md), and stop only the processes you started.
