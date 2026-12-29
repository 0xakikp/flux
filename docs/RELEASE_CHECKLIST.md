# Release checklist

For the owner before a FLUX release. Only the owner merges into `main`, tags or publishes. Tick every line or write down why it does not apply.

- [ ] Resolve or explicitly accept the known personal file in old public history before publication.
- [ ] Confirm the draft targets the reviewed source commit and its checksums match the downloaded assets.
- [ ] Confirm the signing status stated in the draft. Builds without the release updater key use manual updates.

## Code

- [ ] `feat/kelex-next` is reviewed and merged into `main` by the owner.
- [ ] `HOME=$(mktemp -d) npm test` passes with no skipped tests.
- [ ] `npm run test:desktop` passes against the built app (it starts the executable directly, so run it at a machine nobody is using, or launch with `open -g` as in [`verification/NATIVE_DESKTOP.md`](verification/NATIVE_DESKTOP.md)).
- [ ] The checks that need a person are done: [`verification/MANUAL_CHECKLIST.md`](verification/MANUAL_CHECKLIST.md).
- [ ] `cargo test --offline` and `cargo fmt --check` pass in `desktop/src-tauri`.
- [ ] `npm audit` is clean in `backend` (production dependencies), `frontend` and the root.
- [ ] The version is the same in every package (`version.test.mjs` checks this).
- [ ] [`KNOWN_ISSUES.md`](KNOWN_ISSUES.md) is current, and nothing marked "Planned" is described as done anywhere else.

## Upgrade from an existing install

On a test account or a machine with a copy of real data, never the only copy:

- [ ] Install over KELEX 2.3.5. The queue, completed history, credentials and RSS rules are still there.
- [ ] Customized layout (row height, columns, widths, thumbnails, graphs) is unchanged.
- [ ] The browser extension asks to connect once, then works.
- [ ] `kelex` and `flx` both reach the engine.
- [ ] Rolling back to 2.3.5 still opens the queue (see [`BRAND_MIGRATION.md`](BRAND_MIGRATION.md)).

## Fresh install

- [ ] First launch creates `~/flux-downloads` and `~/.flux` with owner-only permissions.
- [ ] Add a file link, a video page, a magnet and a `.torrent` file. Each completes and can be revealed in Finder.
- [ ] Pause and resume a large file; it continues from where it stopped.
- [ ] Quit FLUX during a transfer. No aria2c, yt-dlp, curl or ffmpeg process is left running.
- [ ] Pair the extension, send a link, disconnect the browser.

## Security

- [ ] The engine refuses requests without a token, from other origins and on non-loopback Host headers.
- [ ] Another program on port 3001 does not receive the token (impostor test in `engine-lifecycle.test.mjs`).
- [ ] No secrets, personal paths, download history or logs in the diff since the last release.
- [ ] The total download limit (`totalLimit`) is off by default, and every open finding on its gate in [`KNOWN_ISSUES.md`](KNOWN_ISSUES.md) is fixed or listed in the release notes.

## Interface

- [ ] Every theme at 900 × 600, 1280 × 800, 1440 × 900 and 1920 × 1080: nothing clipped or overlapping.
- [ ] Keyboard only: add, select, pause, resume, remove and open settings without the mouse.
- [ ] VoiceOver reads the transfer name and status for a row.
- [ ] The release build holds only Direction D (approved, D-24): no direction switch, explorations or review styles. In `frontend/dist`, `grep -lE 'review-switch|DirectionSwitcher|data-direction' assets/*.js` lists nothing, and the only `.woff2` files are D's bundled Geist and Geist Mono.

## Package

- [ ] Build on a clean checkout with `npm run app:build`.
- [ ] The DMG opens, and the app launches from /Applications on a machine that never had FLUX.
- [ ] Signing and notarization status is stated in the release notes (ad-hoc signed builds need the "Open anyway" step).
- [ ] Release notes list only changes that are in the build, and say which platforms were tested.
