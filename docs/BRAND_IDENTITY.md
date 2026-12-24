# FLUX brand identity

**FLUX — Control the flow.**

FLUX is a desktop app for moving data and media: downloads, torrents, media processing, browser capture and local automation. It was called Kelex until version 3.0. This document is the reference for how the name, the mark and the voice are used. Asset sources and generation steps are in [`brand/README.md`](../brand/README.md). Naming risks found before release are in [`BRAND_AVAILABILITY.md`](BRAND_AVAILABILITY.md), and the technical rename is in [`BRAND_MIGRATION.md`](BRAND_MIGRATION.md).

Status: provisional identity, chosen autonomously on 2026-12-24 for the owner's review. Every explored alternative is kept in `brand/concepts/`.

## Positioning

FLUX is a control surface for everything that arrives on your machine, not "another download manager". It:

- fetches from HTTP, streaming sites and BitTorrent with one honest queue;
- shapes media once it has arrived (trim, convert, extract audio) in Media Studio;
- captures from the browser without copying links around;
- automates the boring parts locally, with no cloud account.

Tone: calm, exact and quiet. The interface says what is happening in plain words and shows only numbers the engine actually measures. We do not claim speed we cannot prove ("up to 10× faster" is never acceptable).

The product sits with the owner's other applications (IGNIS, ORBIT, ATLAS, Glyph, ANSU, FORGE) through shared principles: quiet chrome, honest state, colour only for meaning, and native-feeling motion. Its own mark and accent keep it distinct.

## Names

| Surface | Name | Notes |
| --- | --- | --- |
| Product, in running text | **FLUX** | Always capitals. Never "Flux", "flux" or "F.L.U.X.". |
| Desktop app bundle, installer, store listing | **FLUX Desktop** | `FLUX.app` would collide with f.lux's `Flux.app` on case-insensitive macOS volumes. The window and in-app title stay "FLUX". |
| Command-line tool | **`flx`** (long alias `fluxctrl`) | `flux` is Flux CD's command for Kubernetes clusters; see "Command line" below. |
| Browser extension | **FLUX Capture** | Store listing: "FLUX Capture — send downloads and media to FLUX Desktop". |

### Feature names

Use a feature name where it helps people find or understand something. Do not prefix every button, setting or screen with FLUX.

| Name | What it is | Where the name appears |
| --- | --- | --- |
| FLUX Engine | The local download and transfer service (aria2, yt-dlp, curl, FFmpeg behind one queue) | About dialog, CLI, docs, error messages about the engine |
| Media Studio (FLUX Media Studio in external copy) | Trim, convert, extract and export media | Workspace tab "Media Studio" |
| FLUX Pulse | Live transfer readings: throughput, connections, disk | Status bar readings and the graphs panel; docs |
| FLUX Capture | Browser extension and every other way sources come in (paste, drop, torrent files) | Extension name; "New download" stays "New download" in the app |
| FLUX Flow | Local rules and automation (RSS rules today, more later) | Settings section and docs when shipped |
| FLUX Command | The ⌘K / Ctrl+K command palette | Palette placeholder and docs |
| FLUX Lens | Source inspection: what a link really is before you download it | Inspector section and docs |

"FLUX Studio" is deliberately not used, because FLUX Inc. ships a product with that name. See `BRAND_AVAILABILITY.md` §5.2.

## The mark: Lanes

Two concentric channels turn the same corner. Read together they make an F; read as shapes they are two streams moving in step, which is what FLUX does with many transfers at once.

- **Geometry:** 64-unit grid, stroke 9, lane pitch 15, both bends centred on one point. The canonical paths are in `brand/scripts/geometry.mjs`.
- **Colour:** the outer lane takes the foreground colour and the inner lane takes Flux Blue. In one colour, both lanes share the foreground.
- **Minimum size:** 14 px for the bare mark, 16 px for the app tile (use `app-icon-small.svg` below 64 px).
- **Clear space:** one lane width (about 14% of the mark's height) on every side.
- **Do not:** rotate it, outline it, add gradients or glows, put it in a circle, add arrows, or animate the lanes apart.

### Why this mark

| Concept | Verdict |
| --- | --- |
| Conduit (bent channel F with a detached packet) | Strong, but blocky; close to pixel-grid F marks |
| Streamline (three forward-leaning bars) | Generic "fast F", common in sport and logistics |
| Coil (one folded channel) | Reads as the digit 2 |
| Aperture (band through a ring) | Meaningful (flux through a surface) but illegible below 32 px |
| Split (square cut and shifted) | Clear, but a common tech trope |
| **Lanes, wide bend** | **Selected.** Legible at 16 px, works in one colour, carries the idea of parallel flow, and does not resemble f.lux, Flux CD, Black Forest Labs or common download icons |

The four-lane and round-capped variants were rejected because they read as Wi-Fi or RSS glyphs.

## Wordmark

Geometric capitals on a 40-unit cap height with stroke 7. F and L share the mark's bend, U is a full round, and X is cut flat. The letters are drawn as paths, never set in a font. The horizontal lockup sets the mark at 1.6× the cap height with a gap of 0.75× the cap height.

## Colour

| Role | Dark surfaces | Light surfaces |
| --- | --- | --- |
| Foreground (mark, wordmark) | `#F4F4F6` | `#0B0B0D` |
| Flux Blue (inner lane, UI accent) | `#7AA5FF` | `#2A62D8` |
| App tile | `#2B2B31` → `#0E0E11` (vertical) | Same tile; the app icon is always dark |

The app icon is dark in every context: a light icon on a light Dock disappears, and the dark tile keeps the inner lane's blue visible. Stay clear of Kubernetes blue `#326CE5` (Flux CD) and warm sunset palettes (f.lux).

## Motion

Motion comes from the mark: things move *along* a lane, not around it. All motion respects `prefers-reduced-motion`. Nothing animates to fill time.

| Moment | Motion |
| --- | --- |
| Startup | The mark appears only if the engine takes longer than 350 ms. Its inner lane breathes (opacity 1 → 0.35 → 1, 1.4 s). React replaces it on first render; there is no artificial delay. |
| Theme change | Colours cross-fade; nothing moves. |
| Press, hover | 120 ms colour change (`--dur-fast`). |
| Panels, dialogs | 180–280 ms ease-out (`--dur`, `--dur-slow`); exits are shorter than entries. |
| Progress | Bars reflect engine readings as they arrive. Stalled transfers stay still. |
| Completion | The bar settles from the accent to the neutral "done" colour. No confetti or bounce. |

## Voice

- Sentence case for every label, button and heading ("New download", not "New Download").
- State in plain words: Queued, Connecting, Downloading, Paused, Seeding, Converting, Failed, Completed.
- Errors say what happened and what to do: "The source could not be found. Check the link or try again later."
- No exclamation marks, no "Oops", no marketing superlatives inside the app.

## Command line

The CLI installs as **`flx`**, with **`fluxctrl`** as a longer alias. `kelex`, `kelex-cli` and `kelexd-cli` keep working as deprecated aliases. A bare `flux` is never linked by default, because Flux CD's `flux` manages Kubernetes clusters and a mix-up there could be destructive; `FLUX_LINK_FLUX=1 ./install.sh` adds it, and only when no other `flux` command exists. The reasons and the evidence are in [`CLI_NAMING.md`](CLI_NAMING.md).

## Where the identity appears

| Surface | Asset |
| --- | --- |
| macOS app and Dock | `desktop/src-tauri/icons/icon.icns` |
| Windows | `icon.ico`, NSIS header and sidebar |
| Linux | `icons/*.png` |
| DMG window | `desktop/src-tauri/installer/dmg-background*.png` |
| Menu bar and tray | `desktop/src-tauri/icons/tray/` (template image on macOS) |
| Title bar | `FluxMark` and `FluxWordmark` in `frontend/src/brand.tsx` |
| Startup | Inline mark in `frontend/index.html` |
| About | `frontend/src/About.tsx`: lockup, tagline, version and the engine's real component versions |
| Browser extension | `extension/icons/`, name "FLUX Capture" |
| CLI | Block-letter FLUX banner and "Control the flow." in `backend/src/cli/intro.ts` |
| GitHub | README lockup (dark and light) and `brand/export/social-preview.png` (upload it in the repository settings; GitHub has no API for this) |
