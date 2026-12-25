# Installing FLUX

FLUX is published on the repository's [Releases page](https://github.com/0xakikp/flux/releases). Every release lists its files, their sizes and their SHA-256 checksums.

## Check the download (optional)

Each release has a `SHA256SUMS.txt`. Put it in the same folder as your download, then run:

```bash
shasum -a 256 -c SHA256SUMS.txt --ignore-missing     # macOS, Linux
```

```powershell
Get-FileHash .\FLUX-3.0.0-Windows-x64-setup.exe      # Windows: compare with the line in SHA256SUMS.txt
```

## macOS

| Your Mac | Download |
|---|---|
| Apple silicon (M1 and later) | `FLUX-<version>-macOS-AppleSilicon.dmg` |
| Intel | `FLUX-<version>-macOS-Intel.dmg` |

FLUX needs macOS 13.1 (Ventura) or later. To install:

1. Open the disk image and drag **FLUX Desktop** to **Applications**.
2. Eject the disk image, then open FLUX Desktop from Applications.

### The first time macOS stops FLUX

Releases are built without an Apple Developer ID, so Apple has not notarized them. The app is signed ad hoc, which proves it was not changed after the build but not who built it. The first time you open it, macOS says it cannot check FLUX Desktop for malicious software. To open it anyway:

1. Choose **Done** (not Move to Trash).
2. Open **System Settings › Privacy & Security** and scroll to the security section. It names FLUX Desktop; choose **Open Anyway**.
3. Confirm with your password or Touch ID, then choose **Open**.

macOS remembers the choice for that copy, so do this once per version. If you checked the download's checksum, you know you have the file the release published. A notarized build would skip this step, and the release notes will say when a release is notarized.

### Moving from Kelex

FLUX is the new name of Kelex, and it keeps Kelex's identifier, so macOS treats it as the same app.

- **Before you install:** quit Kelex, then install FLUX.
- **What carries over:** your queue, history, settings and site logins, read where Kelex kept them (`~/kelex-downloads/.kelex` and `~/.kelex`).
- **Afterwards:** delete `Kelex.app` from Applications. Don't run the two side by side: FLUX does not start while an older engine, such as Kelex's, is still running.
- **The browser extension:** FLUX Capture replaces the Kelex extension. Install it as described below and pair it in FLUX's Settings › Browser.

## Windows

Download `FLUX-<version>-Windows-x64-setup.exe` and run it. FLUX installs for your account only, without administrator rights.

The installer is not code-signed, so Windows SmartScreen may say it "protected your PC". To continue, choose **More info › Run anyway**.

Windows builds are made and checked automatically: the installer is built, the app compiles, and the engine it ships starts and answers. FLUX has not been tested in daily use on Windows. Please report what you find.

## Linux

| Package | For |
|---|---|
| `flux_<version>_amd64.deb` | Debian, Ubuntu and their derivatives: `sudo apt install ./flux_<version>_amd64.deb` |
| `FLUX-<version>-Linux-x86_64.AppImage` | Most other x86-64 distributions: `chmod +x` the file and run it. It needs FUSE 2 (`libfuse2` on Ubuntu 22.04 and later) |

Like the Windows build, the Linux packages are built and checked automatically but have not been tested in daily use.

## The tools FLUX drives

FLUX transfers files with programs you may already have:

| Tool | What needs it |
|---|---|
| curl | Web downloads (FLUX's own fallback works without it, but then not through a proxy) |
| aria2 | Fast multi-connection downloads, and all torrents and magnets |
| yt-dlp | Video and audio from websites. FLUX can install and update its own copy from Settings › Transfers › Video extractor |
| FFmpeg (with ffprobe) | Merging video and audio, conversions, and Media Studio |

About FLUX lists which ones it found. To install them:

```bash
brew install aria2 ffmpeg yt-dlp                       # macOS, with Homebrew
sudo apt install aria2 ffmpeg && pipx install yt-dlp   # Debian, Ubuntu
winget install aria2.aria2 Gyan.FFmpeg yt-dlp.yt-dlp   # Windows (untested)
```

## The browser extension

`FLUX-Capture-<version>.zip` is FLUX Capture, the extension for Brave, Chrome and Edge. It sends links and videos to FLUX.

1. Unzip it to a folder you will keep.
2. Open your browser's extensions page (`chrome://extensions`, `brave://extensions` or `edge://extensions`) and turn on **Developer mode**.
3. Choose **Load unpacked** and select the folder.
4. Open FLUX's **Settings › Browser › Set up** and follow the pairing steps.

## Updates

A FLUX build can check for updates only if it was built with FLUX's release signing key. Such a build offers **FLUX › Check for Updates…** and an automatic-check setting, off until you turn it on.

Before installing, FLUX checks each update package against that key, and it checks that the signature names the version on offer. A package that fails either check is not installed. With "Use Tor for new downloads" on, update checks go through Tor, and never directly instead.

A build without the key has no update controls. Update it by downloading the new version from the Releases page.

## Removing FLUX

Delete the app. Your downloads stay where they are. FLUX's queue, settings and logins are in `~/flux-downloads/.flux` (or `~/kelex-downloads/.kelex` after an upgrade from Kelex) and `~/.flux` (or `~/.kelex`); delete those folders to remove them too.
