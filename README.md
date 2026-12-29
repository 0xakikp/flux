<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="brand/source/lockup-dark.svg">
    <img src="brand/source/lockup-light.svg" alt="FLUX" height="64">
  </picture>
</p>

<p align="center"><strong>Control the flow.</strong><br>Download files, torrents and web video into one local queue, then edit audio and video in Media Studio.</p>

<p align="center">
  <a href="https://github.com/0xakikp/flux/releases/latest"><img alt="Latest GitHub release" src="https://img.shields.io/github/v/release/0xakikp/flux?label=release"></a>
  <a href="https://github.com/0xakikp/flux/actions/workflows/ci.yml?query=branch%3Amain"><img alt="Continuous integration status on main" src="https://github.com/0xakikp/flux/actions/workflows/ci.yml/badge.svg?branch=main"></a>
  <a href="https://github.com/0xakikp/flux/actions/runs/52441376980"><img alt="Release packaging status for 3.0.0" src="https://github.com/0xakikp/flux/actions/workflows/release.yml/badge.svg?branch=release-candidate%2F3.0.0"></a>
</p>

## Download FLUX 3.0.0

| Platform | Installer |
| --- | --- |
| macOS 13.1+, Apple silicon | [Download DMG](https://github.com/0xakikp/flux/releases/download/v3.0.0/FLUX-3.0.0-macOS-AppleSilicon.dmg) |
| macOS 13.1+, Intel | [Download DMG](https://github.com/0xakikp/flux/releases/download/v3.0.0/FLUX-3.0.0-macOS-Intel.dmg) |
| Windows 10 or 11, x64 | [Download installer](https://github.com/0xakikp/flux/releases/download/v3.0.0/FLUX-3.0.0-Windows-x64-setup.exe) |
| Linux, x86-64 | [Download AppImage](https://github.com/0xakikp/flux/releases/download/v3.0.0/FLUX-3.0.0-Linux-x86_64.AppImage) · [Download Debian package](https://github.com/0xakikp/flux/releases/download/v3.0.0/flux_3.0.0_amd64.deb) |

[Release notes and all assets](https://github.com/0xakikp/flux/releases/tag/v3.0.0) · [SHA-256 checksums](https://github.com/0xakikp/flux/releases/download/v3.0.0/SHA256SUMS.txt) · [Installation guide](docs/INSTALLING.md)

On macOS, open the DMG and drag **FLUX Desktop** to Applications. Verify the checksum before using **System Settings › Privacy & Security › Open Anyway** for the first launch. The Windows and Linux installers passed automated package checks. [Release verification](docs/PROJECT_STATUS.md#release-verification)

The desktop app bundles its engine and Node.js runtime. Install aria2 for accelerated downloads and BitTorrent, yt-dlp for web video, and FFmpeg with ffprobe for Media Studio. [Tool setup by platform](docs/INSTALLING.md#the-tools-flux-drives)

## Downloads

![FLUX Flow view in Obsidian, with a synthetic queue and the transfer inspector open](docs/screenshots/flow.png)

- **One queue.** Manage HTTP and HTTPS downloads, magnets, torrents, and web media. Progress, speeds and peers come from the transfer tools.
- **Flow and Table.** Group transfers by status in Flow or sort them in Table. Inspect a transfer, review its logs, or pause, resume and retry a selection.
- **Media Studio.** Trim audio or video, reframe for portrait, square or landscape, and export using FFmpeg presets.
- **FLUX Capture.** Pair Brave, Chrome or Edge to send links and detected streams. Sharing a site session is opt-in. [Browser extension setup](docs/BROWSER_EXTENSION.md)
- **Local controls.** Use FLUX Command with **⌘K** or **Ctrl+K**, limit bandwidth, set RSS rules, and choose Tor or a proxy for compatible operations. [Network privacy](docs/NETWORK_PRIVACY.md)

<details>
<summary>See the Light theme and Table view</summary>

![FLUX Table view in Light, with a synthetic queue and sortable transfer columns](docs/screenshots/table.png)

</details>

## Terminal and development

Use [`flx`](docs/CLI.md) to add links, inspect the queue, manage RSS rules and pair browsers from the terminal. The CLI installs separately from the desktop app. [Source build and tests](docs/DEVELOPMENT.md) · [Architecture](docs/ARCHITECTURE.md) · [Known issues](docs/KNOWN_ISSUES.md)

Upgrading from Kelex? FLUX preserves the queue and preferences using the existing installation and data identifiers. [Migration guide](docs/BRAND_MIGRATION.md)

## Licensing

The repository has no project-wide `LICENSE` file. The desktop installers include `THIRD_PARTY_NOTICES.txt` for bundled components. [Licensing and notices](docs/LICENSING.md)
