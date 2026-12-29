# Licensing and third-party notices

The public repository and the v3.0.0 source tag have no project-wide `LICENSE` file. The license evaluation below records options for the owner’s decision.

FLUX desktop installers ship `THIRD_PARTY_NOTICES.txt`. The [3.0.0 packaging run](https://github.com/0xakikp/flux/actions/runs/52441376980) checked the notices, and the published Apple silicon DMG contains the file at `FLUX Desktop.app/Contents/Resources/THIRD_PARTY_NOTICES.txt`. It includes the bundled Node.js runtime, npm and Rust dependencies, and Geist fonts. These notices cover third-party components.

## What a FLUX build ships

`scripts/release-tools/notices.mjs` generates the notices for the runtime, production npm dependencies, bundled fonts and Rust crates. The release workflow checks that the installers include the generated file.

| Component | Information in the packaged notices |
| --- | --- |
| Node.js 22.24.0 in FLUX Engine | Node.js license and notices for dependencies it bundles |
| Engine and interface npm packages | Per-package license identifiers and texts |
| Rust crates | Per-crate licenses and source URLs, including MPL-2.0 components such as `cssparser` and `selectors` |
| Geist and Geist Mono fonts | SIL Open Font License 1.1 |

## What FLUX uses but does not ship

| Tool | Licence | How FLUX uses it |
|---|---|---|
| aria2 | GPL-2.0-or-later, with an OpenSSL exception | Runs the copy installed on the system as a separate program |
| FFmpeg, ffprobe | LGPL-2.1-or-later, or GPL, depending on how it was built | The same |
| curl | curl licence (MIT-like) | The same |
| yt-dlp | Unlicense | Runs the system copy or fetches the official release from GitHub when needed. Updates are available from Settings › Transfers › Video extractor |

FLUX invokes these tools as separate processes. If a future release bundles any of them, review that package’s distribution and source obligations before shipping it.

## MIT for FLUX

The pre-release evaluation considered MIT for the project’s own source:
- the permissive licences ask only for notices, which FLUX now ships;
- MPL-2.0 is file-level and allows a larger work under any licence;
- the fonts' OFL allows bundling.

| Option | For | Against |
|---|---|---|
| **MIT** (recommended) | Short and widely understood. It matches most of FLUX's dependencies, and others can reuse the code with little friction | No explicit patent grant, and anyone may ship closed versions |
| Apache-2.0 | Explicit patent grant and patent-retaliation clause | Longer. A NOTICE file convention to follow |
| GPL-3.0 | Keeps derivatives open | Discourages reuse. It would not conflict with any dependency, but it is a bigger commitment |

### If the owner chooses MIT

1. Add `LICENSE` with the MIT text and `Copyright (c) 2026 <name>`. Use the name the owner wants to appear: the handle `0xakikp` is what `package.json` and the installers name today.
2. Add `"license": "MIT"` to `package.json`, `backend/`, `frontend/` and `desktop/package.json`; `license = "MIT"` to `desktop/src-tauri/Cargo.toml`; `"license": "MIT"` to `bundle` in `tauri.conf.json` (the Linux package and Windows installer show it); and a line to the README.
3. Earlier commits (Kelex) stay as they were published. Adding a licence now licenses the code from that commit on. The owner, as the copyright holder, can also license the earlier code by saying so in the README.

## Names

"FLUX" is a common word and the name of other software (see [`BRAND_AVAILABILITY.md`](BRAND_AVAILABILITY.md)). A licence does not grant or protect a name.
