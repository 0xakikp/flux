# Why the CLI is `flx`, not `flux`

**Decision:** the FLUX command-line client installs as **`flx`**, with **`fluxctrl`** as a long alias. `kelex`, `kelex-cli` and `kelexd-cli` keep working for scripts written for Kelex 2.x. A bare `flux` is never linked by default. This stays the decision; the rest of this page records why, with the evidence, and what adopting `flux` later would take.

Checked on 2026-12-24 against public registries and project pages, without credentials or accounts. Numbers are what those sources reported that day. The broader naming review, including trademarks and store listings, is [`BRAND_AVAILABILITY.md`](BRAND_AVAILABILITY.md) §2.

## Who already ships a `flux` command

| Owner | What it is | How it installs `flux` | Reach on 2026-12-24 |
| --- | --- | --- | --- |
| **Flux CD** (CNCF) | GitOps continuous delivery for Kubernetes | Homebrew tap `fluxcd/tap/flux` (`bin.install "flux"`), the channel its [installation guide](https://fluxcd.io/flux/installation/) gives as `brew install fluxcd/tap/flux`; also homebrew-core `fluxcd` (`bin.install "bin/flux"`), and 27 package repositories in [Repology](https://repology.org/project/fluxcd/versions) (Alpine, Arch, AUR, Chocolatey, Gentoo, Nix, Scoop and others) | **144,507** installs of `fluxcd/tap/flux` in 365 days, plus 891 of core `fluxcd` ([Homebrew analytics](https://formulae.brew.sh/api/analytics/install/365d.json), 2025-12-24 to 2026-12-24) |
| **InfluxData** | The Flux query language for InfluxDB | homebrew-core formula **`flux`** builds `./cmd/flux` ([formula](https://formulae.brew.sh/formula/flux), [source](https://github.com/Homebrew/homebrew-core/blob/HEAD/Formula/f/flux.rb)) | 3,738 installs in 365 days |
| **Fantom** | The Fantom programming language | homebrew-core `fantom` installs a `flux` binary ([formula](https://formulae.brew.sh/formula/fantom)) | 199 installs in 365 days |
| **Flux Framework** (LLNL) | HPC resource manager | `flux-core` provides the `flux` command (`flux start`, `flux run`; [README](https://github.com/flux-framework/flux-core)); packaged in Spack | Used on HPC clusters |
| npm `flux-cli` | "CLI for pure flux" | `bin: { flux }` ([registry](https://registry.npmjs.org/flux-cli)) | 52 downloads a week |

`flux` **is in homebrew-core**: as InfluxData's formula, and as the binary of `fluxcd` and `fantom`. Homebrew already declares the three mutually exclusive (`conflicts_with "fluxcd", because: "both install flux binaries"`), so a fourth formula installing `flux` would have to conflict with all of them.

Related names that are not commands:

- **npm `flux`** is Facebook's Flux library (4.0.4, published 2023-03-21; the repository is archived as [facebookarchive/flux](https://github.com/facebookarchive/flux)). It has no `bin`, but it is downloaded 1,473,193 times a week (2026-12-16 to 22), so "flux" on npm means that library. The CLI does not need an npm name, and none of FLUX's packages is published.
- **f.lux**, the screen colour app, installs `/Applications/Flux.app` (Homebrew cask `flux-app`, 4,650 installs in 365 days). It puts no `flux` on `PATH` on macOS, and its Linux applet is `fluxgui` ([setup.py](https://github.com/xflux-gui/fluxgui/blob/master/setup.py)). Its conflict with FLUX is the app bundle, not the command: `FLUX.app` and `Flux.app` are the same name on a case-insensitive volume, which is why the app is `FLUX Desktop.app`.
- crates.io `flux` is an InfluxDB client library with no binaries; PyPI `flux` is an "artificial time library".

## Why a bare `flux` is unsafe

1. **Whichever comes first on `PATH` wins, silently.** The people most likely to script FLUX are developers, and Flux CD's CLI is common on their machines. With two `flux` commands, Homebrew's `bin` and `~/.local/bin` decide by order, and the shell's command hash can keep the old answer after an install.
2. **The mix-up can be destructive.** Flux CD's CLI has `flux uninstall` ("removes the Flux components and the toolkit"), `flux delete …` and `flux suspend …`, which act on the current Kubernetes context ([command reference](https://fluxcd.io/flux/cmd/)). A FLUX command answered by that binary, or the reverse, does real damage.
3. **Shell integration would call the wrong program.** Oh My Zsh's `fluxcd` plugin runs `flux completion zsh` in every new shell whenever a `flux` command exists, and binds the result as the completion for `flux` ([plugin](https://github.com/ohmyzsh/ohmyzsh/blob/master/plugins/fluxcd/fluxcd.plugin.zsh)). With FLUX as `flux`, every shell start would run FLUX's CLI, and completions would offer Flux CD's subcommands. Without arguments, FLUX's CLI starts its engine and the dashboard.
4. **Packaging refuses it.** Homebrew's conflicts above; Chocolatey's and Scoop's `flux` packages are Flux CD's ([Repology](https://repology.org/project/fluxcd/versions)).
5. **Support noise.** "flux command not found" and "flux cli" lead to Flux CD's documentation.

## Is `flx` free?

Mostly. It is short, follows from the name, and nothing widely installed uses it:

| Channel | `flx` on 2026-12-24 |
| --- | --- |
| homebrew-core and casks | No formula or cask ([`flx.json`](https://formulae.brew.sh/api/formula/flx.json) answers 404) |
| Third-party Homebrew taps | Two small ones install a `flx` binary: `flexolumens/tap/flx`, "CLI for the Kendryte K230 edge-AI development platform" (28 installs in 365 days), and `itome/tap/flx`, "Flutter DevTools TUI" (1 install) |
| npm | The name is taken by [`flx`](https://registry.npmjs.org/flx), "A fluxionnal execution model": last published 2014-07-21 (0.0.0-4), no `bin`, 24 downloads a week. It does not matter for a command name; a published package would need a scoped name anyway |
| crates.io | [`flx`](https://crates.io/crates/flx), a 2017 string-search library, no binaries |
| PyPI, Repology | Nothing named `flx` |
| Other | Emacs's `flx` fuzzy-matching package (a library, not a command) |

`fluxctrl` was free in Homebrew, npm, crates.io and PyPI. It is one letter from Flux CD's legacy `fluxctl`, so documentation always spells it in full.

Against Flux CD's 144,507 yearly Homebrew installs, the two `flx` taps had 29. The installer never overwrites a command that belongs to another tool, so a machine that already has one of them keeps it, and the installer says so.

## On this machine

`command -v` on 2026-12-24: `flux` absent, `flx` absent, `fluxctrl` absent. Neither name is a shell builtin, alias or function in zsh or bash here. (Only presence was checked; nothing was run.)

## How the names are installed

- `backend/package.json` declares `flx`, `fluxctrl`, `kelex`, `kelex-cli` and `kelexd-cli`; the root `package.json` declares `flx`, `fluxctrl` and `kelex`. None declares `flux`.
- `install.sh` links those five names into `~/.local/bin`, each only if no other command of that name exists (or the existing one already points into this folder). `FLUX_LINK_FLUX=1 ./install.sh` adds `flux` under the same rule. Note that the rule is checked at install time: a `flux` installed later, earlier on `PATH`, will shadow it.
- `uninstall.sh` removes only links that point into this folder, `flux` included.
- Called as `kelex`, `kelex-cli` or `kelexd-cli`, the CLI prints one line on an interactive terminal pointing to `flx`, and its help says `flx`.
- `backend/test/brand-migration.test.mjs` fails if any manifest, lockfile or the installer's default list gains a bare `flux`.

## What adopting `flux` later would take

Only worth doing if the collisions above go away. In order:

1. Add `flux` to `bin` in `backend/package.json` and the root `package.json`, regenerate both lockfiles, and change the naming test on purpose.
2. Decide the installer rule. Keep "never shadow another command" even then, so `flux` would still be skipped on machines with Flux CD, InfluxData's Flux or Fantom.
3. Change the user-facing hints that name `flx`: about 25 lines in `backend/src/cli` (for example "Add one with: flx download <url>"), `routes/clients.ts` and `services/media-studio.ts`, the desktop shell's "Quit it (flx server stop)" in `desktop/src-tauri/src/main.rs`, the `kelex` notice, `install.sh`, and about 50 mentions in the README and `docs/`.
4. Any Homebrew formula or cask would need a token other than `flux` (taken in core) and `conflicts_with` `fluxcd`, `flux` and `fantom`, so Flux CD users could not install both.
5. Ship shell completions that do not clash with Flux CD's `_flux`.
6. Keep `flx`, `fluxctrl` and the `kelex` names working permanently; scripts already use them.

Until all of that is worth it, **`flx` stays**.
