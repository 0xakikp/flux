# Project status

[FLUX v3.0.0](https://github.com/0xakikp/flux/releases/tag/v3.0.0) is the current published release. The official tag names `1ebf22bd86b1349e02e083689e083808ab0174c7`. The default branch contains the complete released product and current documentation.

## Product

- **Downloads:** One local queue for HTTP and HTTPS files, supported web media and BitTorrent. Flow and Table share the same selection, inspector and transfer actions.
- **Media Studio:** Trim and reframe media, export through FFmpeg, and follow exports from the same queue.
- **Browser and terminal:** FLUX Capture pairs Brave, Chrome and Edge to the local engine. The `flx` CLI shares the queue and manages feeds, credentials and browser connections.
- **Privacy and compatibility:** Existing Kelex queues and settings migrate in place. The engine enforces the configured route for compatible operations and rejects those it cannot route. [Architecture](ARCHITECTURE.md) · [Migration](BRAND_MIGRATION.md) · [Network privacy](NETWORK_PRIVACY.md)

## Release verification

- [GitHub Actions build 52441376980](https://github.com/0xakikp/flux/actions/runs/52441376980) built and checked the Apple silicon and Intel DMGs, Windows x64 installer, Linux x86-64 packages and FLUX Capture ZIP from the exact tagged commit. All seven published assets matched their recorded SHA-256 digests.
- The published Apple silicon DMG was downloaded, verified and launched in isolation. The packaged engine migrated a synthetic legacy queue and shut down cleanly. macOS lifecycle checks passed on both runners. Windows and Linux received automated build, package and engine checks. Interactive installation and daily-use tests for those platforms remain open.
- The sanitized checkout passed 335 regression tests and 30 Rust tests in each of two configurations. Linux CI, Windows and Linux compile checks, and the dependency audit passed. GitHub’s standalone macOS ARM CI jobs were unavailable due to runner capacity at publication. The owner accepted the equivalent local macOS and package lifecycle checks. [CI run](https://github.com/0xakikp/flux/actions/runs/52441376519) · [Test report](TEST_REPORT.md)
- The macOS app uses ad-hoc signing. The Windows installer is unsigned. This release uses manual updates. [Installation guide](INSTALLING.md) · [Release signing](RELEASING.md#signing)

## Follow-up

See [Known issues](KNOWN_ISSUES.md) for current limitations and the [manual verification checklist](verification/MANUAL_CHECKLIST.md) for hands-on checks. [Security review](SECURITY_REVIEW.md), [performance report](PERFORMANCE_REPORT.md) and [licensing](LICENSING.md) contain detailed evidence and outstanding decisions.
