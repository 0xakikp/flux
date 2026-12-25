# Licensing: evaluation for the owner's decision

FLUX has no licence yet, so its code is "all rights reserved" even though the repository is public. This page evaluates the MIT licence against what FLUX ships, so the owner can decide. No `LICENSE` file and no `license` field has been added.

## What a FLUX build ships

`scripts/release-tools/notices.mjs` lists every third-party component in a build and writes `THIRD_PARTY_NOTICES.txt`. The release workflow puts that file in every app, and `package.mjs` checks it is there. On macOS (Apple silicon) the build holds 422 components:

| Component | Licences | What they require of FLUX |
|---|---|---|
| Node.js runtime inside the engine | MIT; Node's LICENSE also covers what Node bundles (OpenSSL Apache-2.0, ICU, V8 BSD-3-Clause, libuv MIT and others) | Ship Node's LICENSE: done |
| Engine npm packages (149) | MIT 133, ISC 9, BSD-3-Clause 6, MIT or CC0 1 | Ship their notices: done |
| Interface npm packages (5) | MIT, ISC, Apache-2.0 or MIT | The same: done |
| Rust crates in the app (~270 per platform) | Mostly MIT or Apache-2.0. Also Unicode-3.0, Zlib, ISC, BSD-3-Clause, CDLA-Permissive-2.0, MPL-2.0 (5 crates, such as `selectors` and `cssparser`); some are dual-licensed with an LGPL option, where MIT is used | Ship their notices: done. For MPL-2.0, the source of those files must stay available. FLUX uses them unmodified from crates.io, which publishes their source, and the notices name them |
| Geist and Geist Mono fonts (interface and extension) | SIL Open Font License 1.1 | Ship the OFL text: done (`frontend/src/fonts/OFL.txt`, `extension/fonts/OFL.txt`). Don't sell the fonts on their own, and rename them if modified (they are not) |

Nothing that FLUX ships is under the GPL.

## What FLUX uses but does not ship

| Tool | Licence | How FLUX uses it |
|---|---|---|
| aria2 | GPL-2.0-or-later, with an OpenSSL exception | Runs the copy installed on the system as a separate program |
| FFmpeg, ffprobe | LGPL-2.1-or-later, or GPL, depending on how it was built | The same |
| curl | curl licence (MIT-like) | The same |
| yt-dlp | Unlicense | Runs the system copy, or downloads the official release from GitHub when the person asks (Settings › Video extractor) |

FLUX starts these as separate programs and talks to them through their command lines and output. It does not link them or ship them, so their licences place no conditions on FLUX's own licence. **If a future version bundles aria2 or a GPL build of FFmpeg**, every release would need their licence texts and an offer of their source code. That would be a separate decision.

## MIT for FLUX

MIT works with everything above:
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
