# FLUX: preliminary brand availability review

**Date:** 2026-12-24
**Status:** **Preliminary. Not legal advice.**
**Scope:** The name "FLUX" (tagline "Control the flow.") for a desktop app (Tauri; macOS first, Windows and Linux later) that covers downloads, torrents, media processing (FFmpeg-based Media Studio), a browser extension and local automation.
**Repository:** `github.com/0xakikp/flux`

> This document records a desk review of public web pages, package registries and public trademark records as they appeared on 2026-12-24. It is not a trademark clearance opinion. Several sources are third-party aggregators that can lag the official registers. **Before any public or commercial release, a qualified trademark professional must run a full clearance search** covering US, EU, UK and any other target markets, registered and common-law marks, and Nice classes 9 and 42 (and possibly 38, for data transmission). Nothing was registered, bought, signed up for or contacted during this review, and no domain ownership is assumed.

---

## 0. Summary

| Area | Risk | One-line reason |
|---|---|---|
| Same-category products already called Flux | **High** | At least two active download managers with torrents, media capture and browser extensions already use "Flux" / "FluxDown", one of them on the same Tauri + Rust + yt-dlp + FFmpeg stack. |
| CLI executable `flux` | **High (do not use as primary)** | FluxCD's `flux` is installed about 145k times a year via its Homebrew tap and is packaged for Chocolatey, winget, Arch, Nix, Scoop and others. InfluxData and Fantom also ship a `flux` binary on Homebrew. |
| macOS app bundle `FLUX.app` | **High (technical)** | f.lux installs as `/Applications/Flux.app`. The default macOS volume is case-insensitive, so `FLUX.app` would clash with it. |
| Trademarks (US) | **Medium–High** | Live FLUX registrations exist in class 9 for software covering *queuing/workflow* (FLUX Corporation) and *automating data movements* (MarkLogic). Black Forest Labs has an allowed class 9 application covering *downloadable software for editing images and videos*. |
| Domains | **Medium** | No bare or obvious "flux" domain is available or owned. flux.app, flux.dev, flux.ai, getflux.app and fluxapp.io all resolve to unrelated businesses. |
| Store listings | **Medium** | "Flux" and "Flux - Download Manager" are already used on Chrome/Firefox stores. The Mac App Store has several "Flux" apps, including an RSS reader and three IPTV players. |
| Tagline "Control the flow." | **Low** | The only US record found for the exact phrase is abandoned. The live WIPO record is for medical implants (class 5). |

**CLI recommendation (detail in §2):** ship **`flx`** as the primary executable, with **`fluxctrl`** as an optional long alias. Keep `kelex` as a deprecated compatibility alias for a transition period. Do **not** put a bare `flux` on `PATH` by default.

---

## 1. Existing products and companies named FLUX (or very close)

Overlap risk is judged against *this* product: a desktop download, torrent and media-processing app with a browser extension and local automation.

### 1a. Same category: download managers, torrent clients, media tools

| Product | What it is | Prominence (observed 2026-12-24) | Overlap | Why |
|---|---|---|---|---|
| **FluxDown** (zerx-lab), [fluxdown.com](https://fluxdown.com/), [GitHub](https://github.com/zerx-lab/FluxDown) | Free, AGPL-3.0, Rust-engine multi-protocol download manager: HTTP/FTP/BitTorrent/eD2K/HLS/DASH, ffmpeg muxing, browser extension, RSS subscriptions, scheduled queues, plugins, REST/aria2 RPC/MCP, CLI `fluxdown`. Desktop builds for macOS, Windows and Linux, plus Docker/NAS, Android and iOS. Optional "FluxCloud" sign-in. | **About 6.8k GitHub stars**; Chrome Web Store [~10,000 users, 4.3★](https://chromewebstore.google.com/detail/meleenglfggcmcajknpeeeiobnpfmahc); Firefox [684 users](https://addons.mozilla.org/firefox/addon/fluxdown); [Homebrew cask `fluxdown`](https://formulae.brew.sh/cask/fluxdown). Created July 2026. | **High** | Nearly identical feature set and audience, with "Flux" as the distinctive part of its name. It is the most visible "Flux" in this category. |
| **Flux / Flux Download Manager** (Hactor00), [GitHub](https://github.com/Hactor00/Flux), [AlternativeTo](https://alternativeto.net/software/flux-download-manager/about/), [SourceForge](https://sourceforge.net/projects/flux-download-manager/) | MIT download manager for Windows and Linux: parallel HTTP, media capture via yt-dlp/FFmpeg, BitTorrent (librqbit/libtorrent), watched torrent folders, Chromium and Firefox extensions. **Stack: Tauri 2 + React + Rust/Tokio + SQLite.** Version 3.0.0; Linux launcher `flux-desktop`. | Small: 25★, created 2026-10-13; Firefox add-on ["Flux - Download Manager"](https://addons.mozilla.org/firefox/addon/flux-download-manager/) with 3 users; Chrome listing ID `iheejmamcoeigoallciifjminjnnnlbj` (details did not load). | **High** | Same name, same category and nearly the same stack. It also used the name first (Oct 2026, before this rename), so it may have prior-use standing. It has already taken the "Flux - Download Manager" store name. |
| **Flux** (Fi3w0), [GitHub](https://github.com/Fi3w0/Flux) | Proprietary native macOS "media workbench": convert, download, edit and compose media using FFmpeg and yt-dlp. | Very small (4★), created July 2026, unsigned builds. | **High (category), Low (prominence)** | Overlaps directly with Media Studio on macOS. |
| **Flux** (SysAdminDoc), [GitHub](https://github.com/SysAdminDoc/Flux) | Python/PyQt6/libtorrent BitTorrent client. | Very small (3★). | **Medium** | Overlaps with the torrent feature; low visibility. |
| Other small "Flux*" download managers on GitHub: [fluxget](https://github.com/msh2050/fluxget), [FluxRelay](https://github.com/1zumiii/FluxRelay) (macOS menu-bar aria2), [Fluxora](https://github.com/RavinduNethsara248/Fluxora) (macOS SwiftUI), [owaisraza40/flux](https://github.com/owaisraza40/flux) (Windows), [FluxFetch](https://github.com/SheedaMusalli/FluxFetch-Download-Manager), [fluxer-download-manager](https://github.com/MihrimatriX/fluxer-download-manager), [Fluxload](https://github.com/7Na7iD7/Fluxload) (Android), FluxDL (yt-dlp GUI) | Hobby-scale download managers. | 1–6★ each ([GitHub search](https://api.github.com/search/repositories?q=flux+download+manager+in:name,description)). | **Low–Medium** | Individually minor, but together they show that "Flux" + "download" is a crowded, low-distinctiveness combination. |
| **TorrentFlux** ([AlternativeTo](https://alternativeto.net/software/torrentflux)) | Legacy web-based BitTorrent manager. | Old, largely dormant. | **Low** | Historic name in the torrent space. |
| **CaptureFlux** ([Chocolatey](https://community.chocolatey.org/packages?q=flux)) | Captures from live video/audio streams. | About 1.7k Chocolatey downloads. | **Low** | Relevant only if the extension is called "FLUX Capture". |

### 1b. Prominent non-category uses of "Flux"

| Product / owner | Category | Prominence | Overlap | Why |
|---|---|---|---|---|
| **f.lux**, F.lux Software LLC, [justgetflux.com](https://justgetflux.com/) | Display colour-temperature utility (macOS, Windows, Linux) | Very high; long-running; [Homebrew cask `flux-app`](https://formulae.brew.sh/cask/flux-app) (about 4.6k installs/yr); Chocolatey `f.lux` packages (about 340k downloads combined); winget `flux.flux` | **Medium** (name), **High** (technical, see §2.4) | Different function, but it is a well-known *desktop utility* pronounced "flux". On macOS it installs as **`/Applications/Flux.app`**, and on Windows the binary is `flux.exe` under `%LOCALAPPDATA%\FluxSoftware\Flux\` ([registry reference](https://samibs.github.io/Registry-Keys-for-Open-Source-Applications-on-Windows/flux/)). It holds a live US mark F.LUX (see §3). |
| **Flux / FluxCD** (CNCF; Linux Foundation), [fluxcd.io](https://fluxcd.io/), [GitHub](https://github.com/fluxcd/flux2) | Kubernetes GitOps; ships the `flux` CLI | Very high among developers (about 8.9k★ on flux2; graduated CNCF project) | **Medium** (name), **High** (CLI) | Different market, but owns the `flux` command name across package managers (§2). The Linux Foundation lists "Flux™" in its [trademark list](https://www.linuxfoundation.org/trademark-list/). |
| **FLUX image/video models**, Black Forest Labs, [bfl.ai](https://bfl.ai/), [GitHub](https://github.com/black-forest-labs/flux) | Generative AI image and video models and apps | Very high (about 26k★; widely embedded in third-party apps) | **Medium** | Uses an all-caps "FLUX" wordmark, like this product. Has pending US FLUX applications that include *downloadable software for creating, editing and customizing images and videos* (§3), which comes close to Media Studio. Many Mac App Store apps use "Flux" because of these models (e.g. ["Flux AI Studio"](https://apps.apple.com/us/app/flux-ai-studio-for-image-video/id6725615977)). |
| **Flux** (flux.ai), [flux.ai](https://www.flux.ai/p) | Browser-based AI hardware/PCB design | High in its niche | **Low** | Different category; occupies flux.ai. |
| **Flux Federation**, served from [flux.app](https://flux.app) → fluxfederation.com | Energy and utility billing software | Medium | **Low** | Occupies flux.app. |
| **Flux** language, InfluxData, [GitHub](https://github.com/influxdata/flux) | Data scripting/query language | Medium | **Low** (name), **Medium** (CLI) | Homebrew core formula `flux` installs a `flux` binary (§2). |
| **MarkLogic Flux** (Progress) | Data-movement developer tooling | Medium (enterprise) | **Medium** | Holds a live US FLUX class 9 registration for software that "automate[s] common data movements" (§3). |
| **FLUX Corporation** (Flux job scheduler) | Workflow, scheduling and queuing software | Low–Medium (enterprise, long-standing) | **Medium** | Holds a live US FLUX class 9 registration covering *queuing and workflow* software (§3). |
| **Flux.jl**, [GitHub](https://github.com/FluxML/Flux.jl) | Julia ML library | Medium (developers) | **Low** | Library; no consumer desktop presence. |
| **Flux** architecture (Facebook, archived), [npm `flux`](https://www.npmjs.com/package/flux) | JS app architecture library | High legacy usage (about 1.47M npm downloads/week) | **Low** | Library with no `bin`; takes the npm name only. |
| **Flux** decentralized cloud / FLUX token (runonflux), [CoinMarketCap](https://coinmarketcap.com/currencies/zel/) | Web3 compute network | Medium | **Low** | Different category; adds crypto connotations in search results. |
| **FLUX Inc.** (flux3dp), [FLUX Studio](https://github.com/flux3dp/flux-studio), Beam Studio | Laser cutter / 3D-printer maker and companion software | Medium (hardware niche) | **Low**, but note that **"FLUX Studio" is already a product name** | Avoid marketing Media Studio as "FLUX Studio". |
| **FLUX::** audio, [flux.audio](https://www.flux.audio/Download) | Pro-audio plugins | Medium (audio niche) | **Low** | Different category. |
| **Fluxer** ([Homebrew cask](https://formulae.brew.sh/cask/fluxer)) | Chat / VoIP desktop client | Low–Medium | **Low** | Takes `fluxer` names. |
| **Fluxion**, [GitHub](https://github.com/FluxionNetwork/fluxion) | Wi-Fi security-auditing / social-engineering tool | About 6k★ | **Low** (but reputational) | Do not use "fluxion" as any product or CLI name. |
| Flux Capacitor | Pop-culture reference (Back to the Future) | n/a | **Low** | Watch for puns in copy; no trademark analysis done. |

---

## 2. Command-line name: is `flux` safe?

### 2.1 Who already ships a `flux` executable

| Channel | Package → binary | Owner | Evidence |
|---|---|---|---|
| Homebrew tap | `fluxcd/tap/flux` → `flux` | FluxCD | **144,611 installs in 365 days** ([Homebrew analytics](https://formulae.brew.sh/api/analytics/install/365d.json); [install docs](https://fluxcd.io/flux/installation)) |
| Homebrew core | `fluxcd` → `flux` | FluxCD | [formulae.brew.sh/formula/fluxcd](https://formulae.brew.sh/formula/fluxcd), which lists conflicts with `flux` and `fantom` |
| Homebrew core | `flux` → `flux` | InfluxData | [formulae.brew.sh/formula/flux](https://formulae.brew.sh/formula/flux) (about 3.7k installs/yr) |
| Homebrew core | `fantom` → `flux` (+ `flux.bat`) | Fantom lang | [formulae.brew.sh/formula/fantom](https://formulae.brew.sh/formula/fantom) |
| Homebrew cask | `flux-app` → `/Applications/Flux.app` | **f.lux** | [formulae.brew.sh/cask/flux-app](https://formulae.brew.sh/cask/flux-app) |
| Chocolatey | `flux` ("Flux CLI", 62.7k downloads); `fluxctl` (Flux v1 legacy CLI, 13.2k) | FluxCD | [community.chocolatey.org/packages?q=flux](https://community.chocolatey.org/packages?q=flux) |
| winget | `FluxCD.Flux`; `flux.flux` (= f.lux) | FluxCD; f.lux | Third-party mirrors: [wingetly](https://wingetly.io/apps/flux-cd/flux), [winstall](https://winstall.app/apps/flux.flux) |
| Arch Linux (extra) | `fluxcd` → `/usr/bin/flux` | FluxCD | [archlinux.org files](https://archlinux.org/packages/extra/x86_64/fluxcd/files/); AUR also has `flux-bin`, `flux-scm` |
| Other distros | `fluxcd` is packaged in Alpine, Gentoo, MacPorts, Manjaro, Nix, Scoop, AUR and others | FluxCD | [Repology: fluxcd](https://repology.org/project/fluxcd/versions) |
| Debian | No package named exactly `flux` (only `fluxbox`, Influx-related and a FluxCD Go library) | n/a | [packages.debian.org search](https://packages.debian.org/search?keywords=flux&searchon=names&suite=all&section=all) |
| npm | `flux` = Facebook Flux (no `bin`, about 1.47M/week). **`flux-cli` ships a `flux` bin.** | Meta (archived); third party | [registry.npmjs.org/flux](https://registry.npmjs.org/flux/latest), [registry.npmjs.org/flux-cli](https://registry.npmjs.org/flux-cli/latest) |
| PyPI | `flux` = "Artificial time library" (getslash) | Third party | [pypi.org/project/flux](https://pypi.org/project/flux/) |
| crates.io | `flux` = InfluxDB client library | Third party | [crates.io/crates/flux](https://crates.io/crates/flux) |

### 2.2 Why a bare `flux` is unsafe as the primary command

1. **Real `PATH` collisions on developer machines.** The people most likely to use FLUX's CLI for automation are developers, and many of them already have FluxCD's `flux` installed. Whichever binary comes first on `PATH` wins without warning.
2. **Collisions can be destructive.** FluxCD's CLI has commands such as `flux delete …`, `flux suspend …` and `flux uninstall`. If a user types a FLUX command and FluxCD's binary answers, the command runs against their Kubernetes context. The reverse also happens: our binary could shadow theirs and break their scripts.
3. **Packaging conflicts.** Homebrew already marks `fluxcd`, `flux` and `fantom` as mutually conflicting because each installs `flux`. A fourth package would be refused or conflict the same way. Chocolatey's package ID `flux` is taken by FluxCD.
4. **Support noise.** Users searching for "flux command not found" or "flux cli" will land on FluxCD docs.

### 2.3 Recommendation

- **Primary executable: `flx`.** It is short, easy to type and clearly derived from the brand. On 2026-12-24 there was no `flx` formula or cask in Homebrew's core and cask repositories and no `flx` in Arch, the AUR or Repology; two small third-party taps do install a `flx` binary (see [`CLI_NAMING.md`](CLI_NAMING.md)). The npm package `flx` is an abandoned package last published in 2014 (the registry shows 2022 as its metadata date), with no `bin` and about 24 downloads/week. The crate `flx` is a 2017 string-search library with no `bin`.
- **Optional long alias: `fluxctrl`** ("FLUX control", echoing *Control the flow*). It was free on Homebrew, npm, PyPI, crates.io and the AUR. The only related GitHub project is [FluxCTRL](https://github.com/FluxCTRL/FluxCTRL) (3★). Note that it is one character away from FluxCD's legacy `fluxctl`, so documentation should always spell it in full.
- **Keep `kelex`** as a deprecated alias for one or two releases so existing scripts and extension handoff keep working. Print a one-line notice that it is deprecated.
- **Make `flux` opt-in only.** For example, `flx alias install flux` should refuse to install if another `flux` is already on `PATH`, and the setting should be documented as at the user's own risk.
- **Names to avoid:** `flux`; `fluxctl` (FluxCD v1); `fx` (popular JSON viewer in Homebrew core); `fluxd` (npm package; also the daemon in [bjarneo/flux](https://github.com/bjarneo/flux)); `fluxer` (chat app cask); `fluxion` (security tool); `fluxdown` (FluxDown); `flux-desktop` (Hactor00/Flux's Linux launcher); `flux-cli` (npm package that ships `flux`).
- **Repo state when reviewed (since resolved: the root package is private, and the commands are `flx`, `fluxctrl` and `kelex`):** root `package.json` set `"name": "flux-app"` with `bin` entries `flux` and `kelex`. The npm name `flux-app` is **already taken** ([registry](https://registry.npmjs.org/flux-app)), and `flux-app` is also **f.lux's Homebrew cask token**. Before any publish, add `"private": true` or use a scoped name (e.g. `@0xakikp/flux`), and replace the `flux` bin with `flx` as recommended above.

### 2.4 App-bundle and process names (related technical conflicts)

- **macOS:** f.lux installs `/Applications/Flux.app`. APFS volumes are case-insensitive by default, so a bundle named `FLUX.app` would collide with it: installing one would overwrite or block the other, and Spotlight and Launchpad would show two apps both called "Flux". **Use a qualified bundle name such as `FLUX Desktop.app`** (Tauri `productName`), even if the in-app and menu-bar title stays "FLUX".
- **Windows:** f.lux's process is `flux.exe`. Use a distinct executable and install-folder name (e.g. `FLUX Desktop\flux-desktop-app.exe` or similar, but not `flux-desktop`, which Hactor00 uses). This keeps Task Manager, firewall prompts and startup entries unambiguous.
- **Homebrew cask token (future):** the token would normally follow the app name. `flux` duplicates a core formula name (Homebrew's cask audits check for token conflicts with core formulae), and `flux-app` is f.lux's. A token such as `flux-desktop-app` or one matching the final bundle name will be needed.

---

## 3. Trademark landscape (US-focused, indicative only)

**Not legal advice.** Records marked *TSDR* were read directly from the USPTO's TSDR status pages on 2026-12-24. Others come from aggregators and need confirming.

| Mark | Owner | Class | Goods/services (abridged) | Status | Relevance to FLUX | Source |
|---|---|---|---|---|---|---|
| **FLUX**, Reg. 2510030 | FLUX Corporation | 9 | "Downloadable computer software for time management, scheduling, **queuing and workflow** purposes" | **Live**, registered 2001-11-20, renewed 2021 | **Medium–High.** Download queues, schedulers and automation rules could be argued to fall within or near "queuing and workflow" software. | [TSDR sn76193577](https://tsdr.uspto.gov/statusview/sn76193577) |
| **FLUX**, Reg. 8180118 | MarkLogic Corporation (Progress) | 9 | "Downloadable computer software development tools … that … **automate common data movements**" | **Live**, registered 2026-03-17 | **Medium.** The "data transfer / movement" positioning in FLUX's brand brief sits close to this. | [TSDR sn98618374](https://tsdr.uspto.gov/statusview/sn98618374) |
| **FLUX**, Serial 99140761 | Black Forest Labs Inc. | 9 | Downloadable mobile apps and AI software for text-to-image/video; "**downloadable computer software for creating, editing, and customizing images and videos**" | Allowed (Notice of Allowance 2025-12-16); second extension to file Statement of Use granted 2026-12-10; **not yet registered** | **Medium–High** for Media Studio (video conversion and editing). Lower for downloads and torrents. | [TSDR sn99140761](https://tsdr.uspto.gov/statusview/sn99140761) |
| **FLUX**, Serial 99140770 | Black Forest Labs Inc. | 42 | Online non-downloadable AI image/video software and SaaS; online software for editing images and videos | Allowed (NOA 2025-12-16); not registered | Medium (if FLUX ever offers hosted or cloud features) | [TSDR sn99140770](https://tsdr.uspto.gov/statusview/sn99140770) |
| FLUX KONTEXT, MARKLOGIC FLUX | BFL; MarkLogic | 9/42 | AI image editing; data tooling | Pending (aggregator data) | Low–Medium | [Justia: BFL owner page](https://trademark.justia.com/owners/black-forest-labs-inc-6269950); [Justia: MARKLOGIC FLUX](https://trademarks.justia.com/986/18/marklogic-98618363.html) |
| **F.LUX**, Reg. 4213492 | F.lux Software LLC | 9 | Software for controlling and improving display-screen quality | **Live**, renewed 2023 | **Medium.** It sounds identical to FLUX ("flux"), and both are desktop utilities, though the goods differ. A second F.LUX registration (Reg. 5475866, light-source control software) is reported by aggregators. | [TSDR sn85533660](https://tsdr.uspto.gov/statusview/sn85533660); [Justia](https://trademark.justia.com/866/44/f-86644758.html) |
| FLUX, Reg. 6065303 | Beamery Inc. | 42 | HR SaaS | **Dead.** Cancelled 2026-12-11 (no §8 declaration). | None (shows how crowded the field is) | [TSDR sn88328250](https://tsdr.uspto.gov/statusview/sn88328250) |
| Other FLUX class 9 records | Flux Power Inc. (Reg. 4137985), MTEK Armor Group (Reg. 6338183), Flux Defense LLC, others | 9 | Mostly hardware/batteries/defence (not verified) | Various | Low | Seen only in aggregator search snippets (Justia/Markinton); not verified on TSDR |
| Flux™ (FluxCD) | Linux Foundation / CNCF | — | Project mark listed with ™ (no ®) | Claimed mark | Low (different goods), but they police project-name use | [LF trademark list](https://www.linuxfoundation.org/trademark-list/), [LF usage guidelines](https://www.linuxfoundation.org/legal/trademark-usage) |
| UK / international | FLUX S.r.l. (IT origin, class 9 lighting-control apps); UK00004351580 "FLUX" class 9 filed 2026-03-09 (goods not visible) | 9 | — | Published | Unknown; needs checking | [UK TM Journal 2026/013](https://www.ipo.gov.uk/t-tmj/tm-journals/2026-013/UK00004351580.html), [UK TM Journal 2026/003](https://www.ipo.gov.uk/tm/t-journal/t-tmj/tm-journals/2026-003/WO0000001893151.html) |
| EUIPO | — | — | No EUIPO records surfaced via web search; **EUIPO eSearch plus was not queried directly** | Unknown | **Gap** | — |
| "CONTROL THE FLOW" (tagline) | US Serial 76041928 (applicant not verified); NVT AG (WIPO 1444270) | 9/42 (US); 5 (WIPO) | US: software/online ordering; WIPO: heart-valve implants | US **abandoned**; WIPO live but medical | Low | [Justia 76041928](https://trademarks.justia.com/760/41/control-the-flow-76041928.html), [TrademarkElite WIPO 1444270](https://www.trademarkelite.com/wipo/trademark/trademark-detail/1444270/Control-the-Flow) |

**Observations (not conclusions):**

- "FLUX" is a **heavily diluted, common-word mark** in software. Existing owners' rights tend to be read narrowly around their goods, and a new standalone "FLUX" word mark would also be hard for this product to register or enforce broadly.
- The records **closest to this product's goods** are FLUX Corporation (queuing/workflow software), MarkLogic (data-movement automation) and Black Forest Labs (downloadable image/video editing software).
- **Unregistered prior use** counts in the US and many other jurisdictions. Hactor00's "Flux" download manager (public since Oct 2026, store listings) and FluxDown (since Jul 2026, about 10k Chrome users) are *earlier users in the identical niche*. A professional should assess this specifically.
- A **composite or logo mark** (e.g. "FLUX Desktop" plus the original symbol) is likely a more realistic filing target than the bare word. This is a question for counsel.

---

## 4. Domains (observed only; nothing purchased or WHOIS-scraped)

Observed with public DNS (`dig`) and an HTTPS GET of the home page on 2026-12-24. Resolution says nothing reliable about registration or sale status, and **this project owns none of these domains**.

| Domain | Resolves? | What it is / shows |
|---|---|---|
| flux.app | Yes | Redirects to **fluxfederation.com** (utility billing software) |
| flux.dev | Yes | Active third-party site (fashion/"18 MONTHS" campaign page) |
| flux.ai | Yes | Flux, AI hardware/PCB design |
| flux.io | Yes | Redirects to a domain-marketplace listing (atom.com) |
| flux.com | Yes | Redirects to a domain-brokerage listing (brandforce.com) |
| flux.co | Yes | Parked (NamePros) |
| flux.so, flux.sh | Yes (A record) | No meaningful content returned |
| getflux.app | Yes | "Flux – Re-Engage Stalled HubSpot Deals" (sales SaaS) |
| tryflux.app | Yes | Vercel-hosted site behind a security checkpoint |
| useflux.app | Yes | Resolves; no readable content (JS app) |
| fluxapp.io | Yes | "FLUX AI App: Photo to Video & AI Image Generator for Android" |
| fluxapp.com | Yes | Redirects to a HugeDomains sale listing |
| fluxhq.app | Yes | "Flux — AI-Assistant Creative Director" |
| fluxhq.dev, fluxmedia.app, getflux.dev | Yes / NS present | In use or registered by third parties (content not assessed) |
| justgetflux.com | Yes | **f.lux** |
| fluxcd.io | Yes | **FluxCD** |
| fluxdown.com | Yes | **FluxDown** download manager |
| getflux.com, flux.download, fluxdownloads.com, fluxdesktop.app, fluxdesktop.com, fluxtransfer.app, flux-studio.app, flux.tools, controltheflow.app | No A/NS records seen | *May* be unregistered, or registered without DNS. Check with a registrar only when the owner decides. |
| controltheflow.com | Yes | Third-party site (Cloudflare-hosted; content not assessed) |

**Takeaway:** every short, obvious "flux" domain checked is taken. A qualified domain (e.g. built on "FLUX Desktop") is more realistic. Until the owner decides, the canonical URL should stay `https://github.com/0xakikp/flux`. Do not put any unowned domain in app metadata, update feeds, extension manifests or docs.

---

## 5. Store and listing names

### 5.1 Observed conflicts

| Store | Existing "Flux" listings relevant to this product | Source |
|---|---|---|
| Chrome Web Store | **FluxDown** (~10k users); **Flux Download Manager** (Hactor00; ID `iheejmamcoeigoallciifjminjnnnlbj`); "Flux" screen recorder (ObjectGraph); "Flux — Screenshare and Screen Recorder"; "Flux" price converter; "FLUX — Calm for ADHD & Anxiety"; "Flux - Intelligent Playback Suite"; "Flux FM Player"; "Flux Clipper"; "Fluxshot" | [FluxDown](https://chromewebstore.google.com/detail/meleenglfggcmcajknpeeeiobnpfmahc), [Flux recorder](https://chromewebstore.google.com/detail/flux/adjobkopcchdjampncacfnhechofekkj), [Flux screenshare](https://chromewebstore.google.com/detail/haigbljfhkpiioejelebgjhbkoekmmmk), [Flux price](https://chromewebstore.google.com/detail/lageadcjahlpmmbepfmehmcmbndpfkkk), [FLUX Calm](https://chromewebstore.google.com/detail/hepabjjilhkjdpmcpbjpliandppbjfdj), [Flux Playback](https://chromewebstore.google.com/detail/flux-intelligent-playback/gooaonglbjcoocihdpekaddbcenpecfj) |
| Firefox Add-ons | **FluxDown** (684 users); **"Flux - Download Manager"** (Hactor00, slug `flux-download-manager`) | [AMO API search](https://addons.mozilla.org/api/v5/addons/search/?q=flux&type=extension) |
| Mac App Store | "Flux : Smart RSS reader"; three IPTV players ("Flux - IPTV Player", "Flux: IPTV Player", "Flux IPTV"); "Flux VPN: Smart Route"; "Flux — Living Art Wallpapers"; "Flux Network Monitor"; "FluxTime"; "Pico Flux: AI Image"; "FLUX Photography". (f.lux is distributed outside the App Store.) | [iTunes Search API](https://itunes.apple.com/search?term=flux&entity=macSoftware&country=us), [Flux Network Monitor](https://apps.apple.com/app/id6780369565) |
| Microsoft Store | "Flux" (puzzle game, `9wzdncrdf863`); **f.lux** (`9n9kdphv91jt`) | [Flux game](https://microsoft.com/en-gb/p/flux-8/9wzdncrdf863), [Windows Report on f.lux](https://windowsreport.com/f-lux-app-windows-store/) |
| Homebrew casks | `flux-app` (= f.lux), `fluxdown`, `fluxer` | [formulae.brew.sh cask API](https://formulae.brew.sh/api/cask.json) |

App Store Connect generally requires app names to be unique, and bare "Flux" is almost certainly taken. Chrome and Firefox allow duplicate names, but a second "Flux … Download Manager" would be confusing and could draw a confusion complaint.

### 5.2 Suggested distinguishing names (provisional, owner to confirm)

| Surface | Suggested name | Notes |
|---|---|---|
| Desktop app (bundle, installer, store title) | **FLUX Desktop** | No product with this exact name turned up in web searches on 2026-12-24. Fixes the `Flux.app` clash with f.lux. Mac App Store: name "FLUX Desktop", subtitle "Downloads, torrents & media" (≤30 chars each). |
| Long-form listing title | **FLUX Desktop — Downloads, Torrents & Media** | Avoid "Download Manager" directly after "Flux", which matches Hactor00's listing. |
| Browser extension | **FLUX Capture** (listing: "FLUX Capture — send downloads & media to FLUX Desktop") | No exact "FLUX Capture" listing found, though several "Flux" *screen-capture* extensions exist ([search](https://chromewebstore.google.com/detail/haigbljfhkpiioejelebgjhbkoekmmmk)). Always pair it with "FLUX Desktop" in the description. |
| Media module | **FLUX Media Studio** (in-app only) | Do **not** use "FLUX Studio": that is FLUX Inc.'s product ([flux3dp/flux-studio](https://github.com/flux3dp/flux-studio)). Avoid generative-AI features or wording under the FLUX name because of BFL's pending marks. |
| CLI | **`flx`** (alias `fluxctrl`) | See §2.3. |
| Package / bundle IDs | Keep existing `com.kelex.downloadengine` until the migration plan in `BRAND_MIGRATION.md` is verified. Any new ID should be qualified (e.g. `…flux.desktop`). | This review does not decide the bundle ID. |

---

## 6. Recommendation

### 6.1 Risk summary

1. **Biggest practical risk: same-niche prior users.** FluxDown (large) and Hactor00's Flux (small, almost the same stack, earlier store listings) already occupy "Flux" for download managers. Expect search-result confusion and store-listing confusion, and possibly a complaint from them or a professional finding of prior common-law rights.
2. **Biggest technical risks: `flux` on `PATH` and `Flux.app`.** Both collide with very widely installed software (FluxCD, f.lux). Both can be avoided cheaply now.
3. **Biggest registered-mark risks:** FLUX Corporation (queuing/workflow software, class 9), MarkLogic (data-movement automation, class 9) and Black Forest Labs (downloadable image/video editing software, class 9, allowed). Clearance counsel should look at these three first.
4. **The name is usable for development** (as the owner has decided), provided public surfaces use a qualified name and an original visual identity.

### 6.2 Positioning and visual distinction

- Always present the product **with a qualifier and a category descriptor** in public surfaces: "FLUX Desktop: downloads, torrents & media". Never use a bare "FLUX" next to "download manager".
- **Lead with what is different:** a premium native-feeling macOS app, Media Studio, local-first automation and privacy. Avoid "fast multi-threaded download manager" phrasing, which is FluxDown's and Hactor00's core message.
- **Visual identity: stay clear of:**
  - **f.lux:** circular badge with a warm amber sky, an orange sun disc and a blue-grey sweeping hill/wave ([icon](https://justgetflux.com/flux-icon-big.png)). Avoid a wave curve inside a circle and warm sunset palettes.
  - **FluxCD:** stacked isometric **diamond/rhombus layers** with an upward arrow, in Kubernetes blue **#326CE5** ([CNCF artwork](https://github.com/cncf/artwork/tree/main/projects/flux)). Avoid stacked rhombi, upward arrows and that blue. The current app-icon accent `#7AA5FF` is distinct, but do not drift toward `#326CE5`.
  - **Black Forest Labs:** all-caps "FLUX" wordmark and model naming like **"FLUX.1 [dev]"** / **"FLUX.2"** ([model license](https://huggingface.co/black-forest-labs/FLUX.2-dev/blob/main/LICENSE.txt)). Do not use dotted version suffixes ("FLUX.3") or bracketed edition tags ("[pro]", "[dev]"). Use a custom wordmark (letter-spacing and geometry), not a plain heavy grotesk "FLUX".
  - **FluxDown / Hactor00 Flux:** compare against their icons before release. Neither README describes its logo, so a visual check is needed.
- The provisional symbol in `brand/source/symbol.svg` (two nested quarter-arc "conduit" bands) does not resemble any of the marks above. At 16 px, check that it does not read as the generic RSS or Wi-Fi glyph (also concentric quarter arcs), especially since FLUX has RSS rules.

### 6.3 Questions the owner must resolve before public release

1. **Clearance:** commission a professional trademark clearance (US, EU, UK and any launch markets; classes 9 and 42, consider 38; registered and common-law), with specific advice on FLUX Corporation Reg. 2510030, MarkLogic Reg. 8180118, BFL Serials 99140761/99140770, F.LUX Reg. 4213492, and the prior-use positions of FluxDown and Hactor00/Flux.
2. **Public name:** ship as bare "FLUX", or as **"FLUX Desktop"** (recommended) with "FLUX" as the short in-app name?
3. **CLI:** confirm `flx` (plus `fluxctrl` alias) and whether an opt-in `flux` alias ships at all.
4. **Bundle and process names:** confirm a macOS `.app` name that avoids `Flux.app`, and a Windows exe and install-folder name. Decide the bundle-ID strategy with `BRAND_MIGRATION.md`.
5. **npm package name:** make the root package `private` or scoped; `flux-app` is taken on npm and is f.lux's Homebrew cask token.
6. **Domain:** decide whether to acquire a qualified domain (none is owned). Until then, keep all URLs on `github.com/0xakikp/flux`.
7. **Store names:** check availability at submission time (App Store Connect name reservation, Chrome/Edge/AMO listing names), using the qualified names in §5.2.
8. **Media Studio scope:** decide whether to avoid any generative-AI image or video features under the FLUX brand, given BFL's FLUX marks.
9. **Trademark filing:** decide whether to file for a composite or logo mark after clearance. No filing has been made, and none should be made without counsel.
10. **Re-check before launch:** this landscape is moving fast (several conflicting projects appeared in Jul–Oct 2026). Repeat this review shortly before any public release.

---

*Method note: sources were web search results, direct page fetches, USPTO TSDR status pages, and public registry APIs (Homebrew, npm, PyPI, crates.io, Arch/AUR, Firefox Add-ons, iTunes Search, GitHub). Some third-party trademark aggregators (Justia, Markinton, TrademarkDir) were partly unreachable or blocked automated access; facts that come only from them are marked as aggregator data. EUIPO, WIPO Global Brand Database and UKIPO were not searched directly.*
