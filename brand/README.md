# FLUX brand assets

**FLUX — Control the flow.**

Everything visual about FLUX comes from one geometry file. Edit the numbers there, regenerate, and every icon, lockup and installer image follows.

```
node brand/scripts/geometry.mjs   # writes brand/source/*.svg (canonical vectors)
node brand/scripts/generate.mjs   # rasterizes them into the app, extension, installers and exports
```

`generate.mjs` needs Google Chrome (or `CHROME=/path/to/chromium`) to rasterize and macOS `iconutil` for the `.icns`. It has no npm dependencies. Commit the regenerated files together with the geometry change.

## The mark: Lanes

Two concentric channels turn the same corner. Read together they form an F; read as shapes they are two streams moving in step. Hence "Control the flow".

- 64-unit grid, stroke 9, lane pitch 15, both bends centred on (40.5, 40).
- Outlined paths, not strokes, so every renderer draws it identically.
- Works in one colour. The two-tone version (inner lane in Flux Blue) is used for the app icon and lockups on brand surfaces.
- Minimum size: 16 px using `app-icon-small.svg` (flat tile, larger mark). The mark alone works from 14 px.
- Clear space: one lane width (9/64 of the mark's height) on every side.

## The wordmark

Geometric capitals on a 40-unit cap height with a stroke of 7. F and L share the symbol's bend (outer radius 16), U is a full round, X is cut flat at cap height and baseline. Letters are paths, not a font, so the wordmark never changes with installed fonts. Write the name as **FLUX** in running text.

## Colour

| Token | Hex | Use |
| --- | --- | --- |
| Ink | `#0B0B0D` | Black variant, mark on light surfaces |
| Paper | `#FFFFFF` | White variant, mark on dark surfaces |
| Graphite | `#16161A` | Small icon tile |
| Flux Blue | `#7AA5FF` | Inner lane on dark surfaces; UI accent in dark themes |
| Flux Blue Deep | `#2A62D8` | Inner lane on light surfaces; UI accent in the Light theme |

## Files

`brand/source/`: canonical SVGs, all written by `geometry.mjs`.

| File | What it is |
| --- | --- |
| `symbol.svg` | Mark in `currentColor`, for embedding |
| `symbol-black.svg`, `symbol-white.svg` | One-colour marks |
| `symbol-dark.svg`, `symbol-light.svg` | Two-tone marks for dark and light surfaces |
| `wordmark*.svg` | Wordmark: `currentColor`, black, white |
| `lockup*.svg` | Horizontal lockup (mark at 1.6× cap height): `currentColor`, black, white, dark, light |
| `app-icon-macos.svg` | macOS icon: 1024 canvas, 824 continuous-curvature squircle, Apple padding and shadow |
| `app-icon-tile.svg` | Full-bleed tile for Windows and Linux |
| `app-icon-small.svg` | Flat tile tuned for 16–48 px (favicon, extension, small Windows sizes) |
| `tray-template.svg` | macOS menu bar template image (black + alpha; macOS tints it) |
| `tray-white.svg` | Windows/Linux tray glyph |
| `installer-*.svg` | DMG window background, NSIS header and sidebar |
| `social-preview.svg` | GitHub social preview (1280 × 640) |

Generated outputs:

| Path | From |
| --- | --- |
| `desktop/src-tauri/icons/icon.icns` | macOS icon (16–1024, small tile at 16 and 32) |
| `desktop/src-tauri/icons/icon.ico` | Windows icon (16–256; small tile up to 48, full tile above) |
| `desktop/src-tauri/icons/{32x32,128x128,128x128@2x,icon}.png` | Linux and fallback PNGs |
| `desktop/src-tauri/icons/tray/` | Menu bar template (18/36) and tray glyph (32) |
| `desktop/src-tauri/installer/` | DMG background (1× and 2×), NSIS header and sidebar BMPs |
| `extension/icons/icon{16,32,48,128,512}.png`, `icon.svg` | Browser extension |
| `frontend/public/favicon.svg` | Web UI favicon |
| `brand/export/` | 1024 icon PNG and the social preview, for listings and the README |

## Concepts

`brand/concepts/` keeps every direction explored, for review:

- `1-conduit` – an F drawn as a single bent channel, with the middle arm as a detached "packet". Strong, but blocky; close to pixel-grid F marks.
- `2-streamline` – three forward-leaning bars. Reads as an F and as speed, but generic (sports and logistics brands use it).
- `3-coil` – one continuous folded channel. Reads as the digit 2.
- `4-aperture` – a band passing through a ring (physical flux through a surface). Muddy below 32 px.
- `5-split` – a square cut on the diagonal with one half carried forward.
- `conduit-refinements/` – six refinements; `f-lanes` led to the chosen direction.
- `lanes/` – concentric variants. `g3-wide-bend` is the selected mark; `g4-round-caps` and `g5-three-lanes` were dropped because they drift towards Wi-Fi and RSS iconography.
- `wordmark-alt-detached-arm.svg` – a wordmark whose F echoes the symbol's detached lane. Dropped because the F looked broken at text sizes.

The selected direction is provisional. Swapping it means changing `lanes` in `geometry.mjs` and regenerating.
