# Releasing FLUX

FLUX is built, checked and drafted on GitHub's runners. Nothing is built on a developer's Mac for a release, and nothing is published automatically: a person reviews every draft and publishes it by hand.

| Workflow | Runs on | Does |
|---|---|---|
| [`ci.yml`](../.github/workflows/ci.yml) | Every push to `main` or `feat/**`, every pull request | Tests (engine, interface, extension; macOS and Linux), typechecks, `oxlint`, `rustfmt`, `clippy` with and without the Keychain store, release-build compile checks for Windows and Linux, `npm audit` and RustSec audits, and dependency review on pull requests. Read-only |
| [`release.yml`](../.github/workflows/release.yml) | A `v*` tag, a push to a `release-candidate/*` branch, or **Run workflow** | Builds every platform, checks every installer, and creates or refreshes a **draft** release from the ones that passed |

## One version

`package.json` at the root holds FLUX's version (semantic versioning). [`scripts/version.mjs`](../scripts/version.mjs) keeps the other 12 places in step:
- the engine, interface and desktop packages and their lock files;
- the engine's `version.ts`, which the CLI and `/health` report;
- `tauri.conf.json`, `Cargo.toml` and `Cargo.lock`;
- the extension manifest. A browser extension takes only numbers, so a pre-release such as `3.1.0-rc.1` is written as `3.1.0` with `version_name` `3.1.0-rc.1`.

```bash
node scripts/version.mjs              # check that all 13 agree
node scripts/version.mjs set 3.0.1    # write a new version everywhere, then npm test and commit
node scripts/version.mjs check v3.0.1 # what the release workflow runs: the tag must name the version
```

## Making a release

1. Set the version with `node scripts/version.mjs set <version>` when it changes. Run the regression suite and commit the result.
2. Build a draft from `release-candidate/<version>` or use **Run workflow** with **draft release** enabled. The workflow records the source commit on each artifact. Apple silicon is required. Failed optional platform checks leave their packages out of the draft.
3. Review the checks, download the Apple silicon DMG, verify `SHA256SUMS.txt`, and follow the [manual checklist](verification/MANUAL_CHECKLIST.md). Verify the release notes and included platforms.
4. Merge the verified source into `main`. Confirm that the draft target and all artifacts match the release revision. Rebuild the draft if the source revision changed.
5. Publish the verified draft with the owner’s approval. GitHub creates the official tag at the draft target if the tag is absent. Verify the public tag, assets and checksums.

A tag push also starts the release workflow. It refuses a tag that disagrees with the package version and protects published assets from replacement. Later documentation-only commits on `main` do not change the existing tag or installer provenance.

## What the checks prove

For every platform, `scripts/release-tools/package.mjs` checks the following. Workflow logs and each platform artifact’s `platform.json` list the source revision and checks that passed.

| Check | Why |
|---|---|
| The production identifier `com.kelex.downloadengine` | Existing Kelex and FLUX installs upgrade in place and keep their data |
| The version in the bundle, the installer name and the engine's `/health` | One version everywhere |
| The shipped engine starts on a scratch home, uses only the scratch folders (`FLUX_ISOLATED=1`) and stops when its desktop pipe closes | The installer carries a working engine |
| No development-profile code in the app binary | Debug-only isolation code (`dev_profile.rs`) is not in a release |
| No paths of the build machine in the app or the engine | `--remap-path-prefix`, and the sidecar's relative script name |
| No demo data in the interface | Demo mode exists only in development builds |
| An update package's signature names this version | `requireSignedVersion` would refuse anything else |
| macOS: architecture, `LSMinimumSystemVersion` 13.1, the code signature verifies, the disk image mounts and holds the app and an Applications link | |
| macOS: `desktop/test/engine-lifecycle.test.mjs` runs on the built app | It starts its own engine, ignores an impostor on the port and stops the engine on quit |
| Linux: the package's version and contents | |

Windows and Linux builds are checked this way only. They have not been tested in daily use, and the release notes say so.

## Signing

Release builds use signing only when its secrets exist. Add them under **Settings › Secrets and variables › Actions**. The workflow never prints them, and only the build step gets them.

### Update packages (FLUX's own key)

FLUX installs only updates signed with this key. Make the key pair once, on your own Mac, and keep the private key somewhere safe: without it, you cannot ship updates to people who already have FLUX.

```bash
cd desktop && npx tauri signer generate -w ~/.tauri/flux-updates.key   # asks for a password
```

| Name | Kind | Value |
|---|---|---|
| `TAURI_SIGNING_PRIVATE_KEY` | Secret | The contents of `~/.tauri/flux-updates.key` |
| `TAURI_SIGNING_PRIVATE_KEY_PASSWORD` | Secret | Its password |
| `FLUX_UPDATER_PUBKEY` | Variable (not secret) | The contents of `~/.tauri/flux-updates.key.pub` |

With all three set, the release build does the following:
- It adds the public key to the app, with `requireSignedVersion` on. About FLUX shows **Check for updates** and an automatic-check option, off by default.
- It signs the update packages: `.app.tar.gz` for macOS, the setup `.exe` for Windows and the AppImage for Linux.
- It writes `latest.json`.

The workflow enables app updates when all three entries are present. Otherwise users download each version from GitHub Releases. A signed build requires a signature bound to the offered version. It checks settings again before installation and asks for a new check if the route changed. Tor uses remote name resolution. An authenticated Tor proxy requires manual updates because its login stays in the engine. Checks and package downloads require HTTPS.

The public 3.0.0 release uses manual updates. The local signed fixtures cover valid packages, altered packages, a mismatched key, a mismatched version and proxy routing. Before turning on production updates, use an isolated signed build and two test versions to check installation and restart on each enabled platform.

### Apple Developer ID and notarization

These need a paid Apple Developer account. FLUX works without them; the release notes and [`INSTALLING.md`](INSTALLING.md) explain the Gatekeeper step.

| Secret | Value |
|---|---|
| `APPLE_CERTIFICATE` | The Developer ID Application certificate, exported as `.p12` and base64-encoded |
| `APPLE_CERTIFICATE_PASSWORD` | The `.p12` password |
| `APPLE_SIGNING_IDENTITY` | For example `Developer ID Application: Name (TEAMID)` |
| `APPLE_ID`, `APPLE_PASSWORD`, `APPLE_TEAM_ID` | For notarization; `APPLE_PASSWORD` is an app-specific password |

With them, Tauri signs with the hardened runtime and the entitlements in `desktop/src-tauri/Entitlements.plist`, and notarizes the app. This path has not run yet, because no certificate exists. Check the first signed build by hand: the bundled engine needs `com.apple.security.cs.allow-jit` under the hardened runtime.

Windows code signing is not set up. SmartScreen warns about the unsigned installer.

## Before publication

- **Resolve the public-history issue.** Publication requires the owner to approve remediation or explicitly accept the known personal file in old history. The plan is outside the repository in the local review package. If history is rewritten, rebuild the draft from the resulting source revision.
- **Decide the licence.** The repository has none yet, so the default is all rights reserved.
- **Add the update key**, if 3.0.0 should be able to update itself.

## Security of the workflows

- The token is read-only everywhere except the job that creates the draft, which has `contents: write`. No job gets `actions`, `packages` or `id-token` permissions.
- Every action is pinned to a commit hash, with its tag in a comment. They are all GitHub's own (`actions/*`). Rust, the tools and the signing come from the runner image, `rustup`, `npm ci` with lock files, and the Tauri CLI.
- Checkouts do not keep the token (`persist-credentials: false`).
- Secrets reach only the step that uses them. An empty secret is unset rather than passed as an empty string.
