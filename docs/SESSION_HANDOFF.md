# Session handoff

**Last updated 2026-12-24.** Read [`AGENTS.md`](../AGENTS.md) for the rules, then this file, then [`PROJECT_STATUS.md`](PROJECT_STATUS.md).

## State

- Branch `feat/kelex-next`, pushed. `main` is untouched at `359679e`; only the owner merges.
- 67 automated tests pass (`HOME=$(mktemp -d) npm test`), and 2 in the desktop shell (`cargo test --offline`). Interface typecheck, lint and build are clean.
- The owner has not yet reviewed the branch. Nothing is released.

## What the last session did

1. Engine security: loopback boundary, token auth with engine proof, extension pairing, safe file routes, durable state ([`SECURITY_REVIEW.md`](SECURITY_REVIEW.md)).
2. Queue performance: memoized rows, windowing, per-frame socket batching, per-transfer pending state, request deadlines. Measured before and after ([`PERFORMANCE_REPORT.md`](PERFORMANCE_REPORT.md)).
3. Interface fixes from [`audit/FRONTEND_AUDIT.md`](audit/FRONTEND_AUDIT.md) (status table at the top of that file).
4. One limit parser shared by the engine and the app; the CLI lists real video qualities and takes `--quality` and `--format`.
5. Documentation: architecture, design system and decisions, feature matrix, roadmap, test and performance reports, release checklist.
6. FLUX Command (`CommandPalette.tsx`, `commands.tsx`, `match.ts`) and the shortcuts ⌘F, ⌘,, ⌘1/⌘2, Space and ⌘⌫.
7. Accessible queue: grid roles, one tab stop, focus return, announcements (`announce.ts`).
8. macOS menu bar (`desktop/src-tauri/src/menu.rs`, `nativeMenu.ts`, `menuModel.ts`), Shift+arrow ranges, ⌘O and Open (`openable.ts`, `open_download`), which never opens programs.
9. Real tabs everywhere a set of views switches (`Tabs.tsx`, `tabModel.ts`).

## Pick up here

In order ([`ROADMAP.md`](ROADMAP.md) has the detail):

1. **Settings workspace** to replace the Engine settings dialog. Add its sections to FLUX Command (`commands.tsx`) and the menu bar (`menu.rs`, `menuModel.ts`).
2. **Engine:** lighter list payloads, aria2 RPC, process groups, Keychain.

## Practical notes

- Isolated development: see the `AGENTS.md` snippet. The UI dev server needs `VITE_FLUX_TOKEN` (same as the engine's `FLUX_TOKEN`) and `VITE_KELEX_API` pointing at your test port. The engine needs `FLUX_ALLOWED_ORIGINS` for the Vite origin.
- `?demo=1000` exercises windowing without an engine. Production builds need `VITE_FLUX_DEMO=1` for demo mode.
- `scripts/perf/queue.mjs` and `scripts/perf/engine.mjs` reproduce the performance numbers.
- The extension popup has only been tested through `desktop/test/extension-handoff.test.mjs`. Do not load it in the owner's browser profile; use a fresh profile.
- `desktop/test/engine-lifecycle.test.mjs` needs a built app. Build to a scratch location and do not install it over `/Applications/FLUX Desktop.app`. Build test copies with their own identifier (`TAURI_CONFIG='{"identifier":"…"}'`) so WebKit keeps their page data apart from the installed app's. Use that build to click through the menu bar and Open, which have not been used in a running app yet.
- A new menu item needs its id in `menu.rs` and `menuModel.ts` and a FLUX Command entry (or a case in `App.tsx`); `nativeMenu.test.ts` fails otherwise.
- Brand leftovers: wire the DMG background and NSIS images into `tauri.conf.json`; the tray icon belongs with desktop integration.

## Owner decisions pending

See [`PROJECT_STATUS.md`](PROJECT_STATUS.md#decisions-waiting-for-the-owner).
