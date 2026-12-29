# KELEX Security Review

- **Date:** 2026-12-24
- **Revision reviewed:** `feat/kelex-next` @ `90ce289` (desktop 2.3.5, extension 2.3.0, backend package 2.3.0)
- **Type:** Read-only design and code review with limited black-box checks. No source files were modified.
- **Line numbers** refer to commit `90ce289`. During the review, another agent left an uncommitted FLUX rebrand in the working tree: `backend/src/utils/brand.ts`, `FLUX_*`/`KELEX_*` env aliases, a `.flux` state dir next to the legacy `.kelex`, and renamed tool markers. I read that diff. It changes **no** finding: state, including credentials, still lives inside the download folder (`brand.ts` `stateDir()`), and Origin/Host/auth handling is unchanged. Line numbers in the working tree may differ by a few lines.


## Release review (2026-12-29)

- **Process credentials and shutdown.** The watchdog shell now receives the same sanitized environment as the tools it supervises. The real-process regression checks yt-dlp, FFmpeg, aria2c, curl and their supervisor. Desktop engine logs are owner-only, rotated and redacted. Job and request logs drop URL queries and session headers.
- **FFmpeg.** Browser sessions and FLUX-managed site logins use yt-dlp's native HLS and DASH downloader. Live and unsupported inputs are refused. On POSIX the guard confines FFmpeg to local postprocessing and stops invocations carrying credentials. A refused guard's arguments can be visible briefly. Signed addresses or headers independently supplied by an extractor can still appear when the transfer uses no FLUX-supplied session or login. Windows refuses session media that require FFmpeg.
- **State and process ownership.** A second engine cannot acquire a live state folder. Concurrent writes use unique temporary files and serialize by destination. Replacement and backup writes are atomic. The parent directory is synced where supported. Unreadable state blocks writes and is surfaced in health instead of being replaced by an empty queue.
- **Routing.** Automated destinations and redirects are screened. Missing yt-dlp is installed through the operation's route, including Tor when required. FLUX Capture uses the selected loopback origin, rejects redirects and checks approvals before replacing tokens.
- **App updates.** The updater requires a configured signing key and a signature bound to the newer advertised version. It uses HTTPS and the selected route, and rechecks routing before fetching a package. The 3.0.0 release configuration uses manual updates. Security tests use synthetic signing fixtures and local proxy requests.

## Remediation status (FLUX 3.0 development, 2026-12-24, updated 2026-12-25)

The review predates the FLUX rename and keeps the names it reviewed. Fixes are on `feat/kelex-next`, with tests in `backend/test/security.test.mjs`, `desktop/test/extension-handoff.test.mjs` and the desktop shell's unit test.

| ID | Status | What changed |
|---|---|---|
| F-01 | Fixed | Every request needs a token. The desktop app and CLI read the engine token from `~/.flux/engine-token` (0600). The extension pairs: the user allows a code in FLUX, and the extension gets its own token, limited to sending links and pausing, resuming or retrying transfers. Media, thumbnails and the progress socket accept a 12-hour signed ticket instead, for those routes only. Connected browsers can be disconnected in the app or with `flx clients remove`. |
| F-02 | Fixed | Requests whose `Host` is not loopback get 403. |
| F-03 | Fixed | Extraction is opt-in (`FLUX_AUTO_EXTRACT`) and refuses archives that contain links. File routes resolve real paths and stay inside the download folder. |
| F-04 | Fixed | Exports accept only known source ids. |
| F-05 | Fixed | Browser origins: the app, `chrome-extension://` and `moz-extension://` origins, and `FLUX_ALLOWED_ORIGINS`. Extension tokens are bound to the origin that paired, for requests that carry an `Origin`. Chrome sends none with the extension's GETs, so for the two GET routes a capture token may use (`/downloads`, `/downloads/stats`) the binding does not apply: a stolen capture token can read the queue from another extension or a local process (verified in Chrome 159, 2026-12-25). A local process could send any `Origin` anyway; the token is the control, and content scripts can no longer read it (F-16). Requiring an `Origin` would refuse the extension's own GETs, so this is documented, not changed ([`verification/EXTENSION.md`](verification/EXTENSION.md#the-origin-binding-covers-posts-only)). `/files/download` is removed. |
| F-06 | Fixed | The desktop shell, CLI and extension send a token only to an engine that answers a random challenge with an HMAC of that token bound to the port they dialled. A squatter can neither answer nor relay the proof from another port. Residual: a first pairing trusts the engine that answers when the user pairs, so pair while FLUX is open, and allow only codes you started. Once paired, the extension never pairs with an engine that cannot prove the saved pairing on that engine's say: the popup says FLUX did not prove itself, keeps the pairing and sends nothing, and only the user's Pair again replaces it, once the new request is allowed (2026-12-25; before, the popup asked to connect again and one click paired with a program posing as FLUX). |
| F-07 | Partly fixed | Credential, RSS and state files are written atomically with mode 0600 in a 0700 folder. aria2, curl and yt-dlp get site and proxy logins on standard input, never on argv, in their environment or in a file; proxy logins are kept in the credential store, not in `state.json` (state version 6; [`NETWORK_PRIVACY.md`](NETWORK_PRIVACY.md)). A credential-store abstraction and a journalled, verified migration to the Keychain through the desktop app (a peer-checked Unix socket in a 0700 folder; secrets never on argv) are implemented and tested with stand-ins (`credentials.test.mjs`, the vault's Rust tests); they are built only with `--features keychain` until tried on a real keychain ([`design/CREDENTIAL_STORE.md`](design/CREDENTIAL_STORE.md)). The CLI no longer needs the password on the command line, and `--debug` hides it. Open: the plaintext file remains the default. |
| F-08 | Fixed | Tor uses `socks5h`. Torrents refuse Tor and proxies, and the app hides the option for them. While Tor is the default for new downloads, a torrent, magnet or `.torrent` file is refused unless that download chooses a direct connection (`useTor: false`, `flx torrent --direct`), and a torrent saved with a route by an older version is stopped when it starts (`settings.test.mjs`, `security.test.mjs`). RSS checks, the torrent search, source lookups and extractor updates follow the Tor default too, and are refused rather than sent directly when Tor cannot be used (`network-routing.test.mjs`; [`NETWORK_PRIVACY.md`](NETWORK_PRIVACY.md)). The direct choice for one torrent is made and confirmed in FLUX itself, after a warning that peers and trackers see the public IP address; the Tor setting does not change, and a retry or Download again keeps the transfer's own route. A paired browser or any token without full control that asks for a direct connection while Tor is on gets 403 (`torrent-direct.test.mjs`). |
| F-09 | Fixed | Finished and seeding downloads get `com.apple.quarantine`. |
| F-10 | Fixed | `npm audit` reports no vulnerabilities for the engine, the interface or the root package, development dependencies included (2026-12-25, after `npm audit fix` updated four development-only packages under `eslint` and `tsx`). `@fastify/static` and `uuid` were removed, and zod updated to 4. |
| F-11 | Fixed | The packaged app has a Content Security Policy: only its own scripts and styles, and network access only to itself and the loopback engine. The window may use only menu events, the window theme, and dragging and zooming by the title bar, plus FLUX's own commands. Checked against the production build in Chrome. In scratch builds of the release candidate (2026-12-25) the page loaded, reached its engine, played a video from the engine's file route and a dropped file from its `blob:` address, and showed thumbnails under the policy ([`verification/NATIVE_DESKTOP.md`](verification/NATIVE_DESKTOP.md#release-candidate-2026-12-25)). |
| F-12 | Partly fixed | Updating the extractor needs a full-control token, so only the app and CLI can trigger it. Signature verification is open. |
| F-13 | Partly fixed | Request logs record paths without query strings. Proxy logins are no longer in API answers, socket messages or `state.json`: a job keeps the proxy address and a key to the credential store (state version 6, with a migration). Engine log lines, job logs, stored errors, API error replies, crash output and the CLI's `--debug` output remove URL logins, proxy and gate logins and Basic credentials; feed and item URLs are logged without their query (`credential-leaks.test.mjs`, `state-v6.test.mjs`, `privacy-units.test.mjs`). Since 2026-12-25 job logs keep each URL's host and path but not its login, query string or fragment, and every log removes `Authorization` and `Proxy-Authorization` values of any scheme (Bearer included), `Cookie` and `Set-Cookie` values, in header, JSON and escaped forms, and FFmpeg's `-cookies` option (`release-review-units.test.mjs`, `release-review-engine.test.mjs`). Open: the desktop app creates `engine.log` with default permissions and does not rotate it, and full source URLs and referers stay in state and payloads, which the interface shows. |
| F-14 | Fixed for automated sources | FLUX's own requests (feeds, the torrent search, extractor updates) allow only `http` and `https`, also on redirects, and follow at most 5 redirects (3 for the GitHub API). Since 2026-12-25 they, and every download a feed adds, connect only where an automated source may (`utils/destinations.ts`): never to loopback, link-local (169.254.169.254 included), unspecified, multicast or reserved addresses, written in any form (IPv4-mapped IPv6, NAT64, numeric IPv4, `localhost`), and to RFC 1918, CGNAT and ULA addresses only when the feed the person entered is itself on one. The feed's own origin (scheme, host and port as entered) stays allowed, so an indexer on this Mac keeps working; another port or host on this Mac does not. Redirects are followed one at a time and each is checked. A name is resolved before connecting, every address it has must pass, and the connection goes to the checked addresses (curl's `resolve`, the gate's own connect), so a second lookup cannot change them. A feed item that fails the check is not added. One that is added runs through the engine's loopback gate, which checks every connection it makes (its name probe, redirects, a `.torrent` and that torrent's HTTP trackers), and its video takes only streams a proxy can carry. Through Tor (`socks5h`) or an HTTP proxy nothing is resolved here: names go to the route as they are, and only literal addresses and `localhost` are checked. A `socks5://` route, which resolves locally anyway, is checked after resolving. Refusals name the address and the reason, and are not retried (`feed-destinations.test.mjs`; [`NETWORK_PRIVACY.md`](NETWORK_PRIVACY.md#where-flux-connects-on-its-own)). Open: a download the person adds still follows redirects anywhere; a feed torrent's peers, DHT and UDP trackers are not checked; feed items queued before this change carry no limit. |
| F-15 | Partly fixed | A feed body is limited to 8 MB, a search answer to 4 MB, the extractor's release answer to 4 MB and its binary to the size GitHub declares, on every route. Open: upload size, a regex time budget and extraction limits. |
| F-16 | Open | A fixed extension ID (`key`) and narrower permissions are planned. Tokens are already bound to the pairing origin. Reviewed in [`design/EXTENSION_IDENTITY.md`](design/EXTENSION_IDENTITY.md): fixing the ID is the owner's decision, after choosing store distribution or a self-held key. Verified 2026-12-24 in a scratch Chrome: cookies are sent only after the optional `cookies` permission is granted and "Share site session" is on, only for the link's own host, and turning the setting off now gives the permission back. A revoked token stays in extension storage until replaced, by design: an engine that cannot prove the token must not be able to wipe it. Since 2026-12-25 the service worker restricts `chrome.storage.local` to the extension's own pages and itself (`setAccessLevel`, where the browser has it), so a content script, and a compromised page renderer, can no longer read the pairing token; content scripts get their two settings from the service worker ([`verification/EXTENSION.md`](verification/EXTENSION.md#review-fixes-2026-12-25)). |
| F-17 | Open | Signing and notarization need a paid Apple account, which is the owner's decision. |
| F-18 | Fixed | The engine refuses a non-loopback `HOST` unless `FLUX_ALLOW_REMOTE=1` is set, and tokens are still required. |
| New | Control | Open (desktop app) accepts only paths inside the download folder after resolving links, and refuses programs, scripts, installers and shortcuts by name, and any executable file, so FLUX never starts downloaded code. The interface hides Open for the same names. |
| New | Control | Settings (`POST /system/settings`) need a full-control token, so a paired extension cannot change Tor, limits or concurrency (`security.test.mjs`). Unknown keys and out-of-range values are refused, and a request is applied whole or not at all. A setting fixed by an environment variable cannot be changed through the API (409). |
| New | Control | The total download limit (`totalLimit`, off by default) runs aria2, curl and yt-dlp through a gate in the engine. The gate listens on loopback only, checks a per-transfer login with `timingSafeEqual` before any outbound connection (407 otherwise), and keeps logins in memory (tools get them on standard input). It never intercepts HTTPS. It relays one plain-HTTP request per connection, passing the declared body and closing on any further byte. It refuses pipelined requests (400) and chunked request bodies (411), and sends `Connection: close`, so a server cannot receive a request or cookies meant for another host. With the total on, aria2's `all-proxy` covers `ftp://` redirects, and torrent and Metalink responses are saved rather than followed. A transfer's own HTTP proxy gets plain HTTP as proxy requests with its login, and tunnels as CONNECT. SOCKS fields over 255 bytes are refused, and reaching a source has a 120 s limit. Gated aria2 starts without `*_proxy` variables, which would override its configuration file. The gate closes every connection when it stops, including refused ones left open. A media download over Tor, SOCKS or HTTPS goes through the gate even with the total off (unmetered), because FFmpeg, which yt-dlp hands live streams to, takes only `http://` proxies and otherwise went straight to the source; streams that cannot use a proxy (RTMP, RTSP, MMS) are not picked with a route (`media-route.test.mjs`; [`design/NETWORK_RECOVERY.md`](design/NETWORK_RECOVERY.md)). A media download whose proxy needs a login also goes through the gate, so the person's login never reaches yt-dlp's helpers. Measured with `ps`: yt-dlp gives FFmpeg its proxy in the environment, not on the command line, so FFmpeg and yt-dlp's JavaScript runtime hold only the gate's one-transfer login (readable by the same account while the transfer runs). Session cookies go in a 0700 per-engine folder that the next engine removes if a SIGKILL left it, as it removes older engines' `flux-gate-*`, `flux-login-*` and `flux-session-*` folders (`credential-leaks.test.mjs`). An independent review found the defects closed here (`bandwidth.test.mjs`; [`design/GLOBAL_BANDWIDTH.md`](design/GLOBAL_BANDWIDTH.md)). |
| New | Control | Media Studio waveforms and thumbnails (`GET /convert/source/:id/waveform`, `width` on the frame route) read only sources the engine registered (an upload in its own 0700 temporary folder, or a completed download's output), never a path from the request. FFmpeg gets an argument array through `spawnTool`, never a shell. `points` (16–4000) and `width` (64–960) must be whole numbers in range (400 otherwise). Each source is decoded once, however many requests or sizes arrive, the decode is limited to 120 s and stopped when the engine closes, and the source's files stay until the decode ends. Stopping an export (`POST /downloads/:id/cancel`) stops FFmpeg's process group and removes the partial output (`studio-media.test.mjs`). |
| New | Fixed | Tool command lines, which every account on the Mac can read with `ps`, carried proxy logins (`aria2c --all-proxy=http://user:pass@…`, `curl --proxy …`, `yt-dlp --proxy …` for a plain HTTP proxy) and every source address, which can hold a passkey, a signed token or a login. aria2, curl and yt-dlp now get the address, the referer and every proxy option on standard input (`--input-file=-`, `--config -`, `--config-locations -`), and aria2 is never given a SOCKS or HTTPS proxy, which it would speak to as plain HTTP. Checked with stand-in tools that record their arguments, environment and input, and with the real tools read by `ps` through local proxies that require a login (`credential-leaks.test.mjs`; [`NETWORK_PRIVACY.md`](NETWORK_PRIVACY.md)). |
| New | Fixed | Every tool inherited the engine's environment, including `FLUX_TOKEN` and the vault socket when set. They are removed for network tools (`toolEnv`, `privacy-units.test.mjs`). Local-only tools (thumbnails, Media Studio, archive extraction, `xattr`, version checks) now start through `spawnTool` and `execTool` too, which remove them from the inherited environment and from one a caller passes (`release-review-units.test.mjs`). The data-folder lock's `ps` check is the one exception. |
| New | Fixed | RSS feed checks, the torrent search and source lookups went directly even with Tor as the default. They now take the route of the operation (the feed's or search's own choice, else the Tor default), through curl with `socks5h`, and are refused with the reason and the setting when Tor is down, the proxy cannot be used or curl is missing; nothing falls back to a direct connection (`network-routing.test.mjs`, `routed-fetch.test.mjs`). |
| New | Mitigated | FLUX-supplied browser sessions and site logins use yt-dlp's native downloader and guarded local FFmpeg processing. Residual exposure is documented in the [release review](#release-review-2026-12-29). |
| F-19 | Partly fixed | `trustProxy` is off, CORS credentials are off, and aria2 and curl ignore personal config files. Since 2026-12-25 file names from servers and feeds lose bidi controls (U+202A–202E, U+2066–2069, U+200E, U+200F, U+061C) and other invisible format characters, so `invoice<U+202E>fdp.exe` cannot pass for a PDF; ZWJ and ZWNJ stay only between two non-ASCII characters, where scripts and emoji need them. `flx extension` (finding browsers, copying the folder to the clipboard, opening it) and the health check's tool lookup use argument arrays, never a shell (`release-review-units.test.mjs`). |


### Live checks against the packaged release candidate (2026-12-25)

These were run against two scratch builds of the release candidate (`com.flux.rctest` and `com.flux.probetest`). Each was launched with `open -g -n` on a scratch home, with `FLUX_ISOLATED=1` and port 3211, and with no `FLUX_TOKEN`, so the engine made its own token file as an installed app does. A scratch script, `secprobe.sh`, sent the requests with curl. It gave curl the token through a 0600 header file, never on a command line. Both builds passed 21 of 21:

| Area | Check | Expected | Both builds |
|---|---|---|---|
| Token | No token; a wrong token | 401 | Pass |
| Host | A foreign `Host`; `localhost` with the token | 403; 200 | Pass |
| Origin | A foreign web `Origin`; an unpaired `chrome-extension://` origin without a token | 403; 401 | Pass |
| Token | The health answer does not carry the token | absent | Pass |
| Paths | A link out of the download folder; `../` traversal | 403 | Pass |
| Studio | An export from a path instead of a source id | 400 | Pass |
| Routes | Tor for a magnet | 400 | Pass |
| Settings | Values out of range | 400, nothing applied | Pass |
| Files | `~/.flux/engine-token` 0600 in a 0700 folder; the state folder 0700; `state.json` 0600 | modes as given | Pass |
| Credentials | While a transfer from a link with a secret query runs: the secret on no process's command line (`ps -axww`), the engine token on none | none | Pass |
| Logs | The engine log holds neither the secret query nor the token | none | Pass |

In the same runs:
- **Engine isolation.** Each engine logged `Data folders` with only the run's scratch paths and `isolated: true`.
- **Process lifecycle.** An engine killed with SIGKILL was started again by the app, with a new PID. Quitting the app (SIGTERM) stopped its engine, and no process of the run was left.
- **macOS folders.** What the identifier created in `~/Library` and the per-user temporary and cache folders was deleted afterwards and checked absent.

Evidence: `design/review/kelex-next/rc/native/{probe,rc-app}/security.txt`, `engine-restart.txt`, `quit.txt` and `data-folders.json` (git-ignored). The engine-level versions of these checks run in `npm test` (`security.test.mjs`, `credential-leaks.test.mjs`, `network-routing.test.mjs`, `torrent-direct.test.mjs`, `isolation.test.mjs`).

---

## 1. Scope and method

**In scope**

| Component | Files |
|---|---|
| Tauri shell | `desktop/src-tauri/src/main.rs`, `tauri.conf.json`, `capabilities/default.json`, `Entitlements.plist`, `desktop/scripts/build-sidecar.mjs`, the built bundle in `desktop/src-tauri/target/release/bundle/macos/Kelex.app` |
| Engine (Node/Fastify sidecar) | `backend/src/index.ts`, `routes/*`, `services/*`, `websocket/progress.ts`, `utils/*` |
| CLI | `backend/src/cli/*` |
| Frontend | `frontend/src/*` (sinks, API client, Tauri IPC use) |
| Browser extension | `extension/manifest.json`, `background.js`, `engine.js`, `links.js`, `player.js`, `popup.js`, `review.js` |
| Dependencies | `npm audit --omit=dev` in `backend/`, `frontend/`, `desktop/` |

**Method**

1. Manual review of every request handler, every subprocess invocation (aria2c, yt-dlp, curl, ffmpeg/ffprobe, unzip, tar, open), every filesystem write, and every trust decision (Origin, Host, engine discovery).
2. Black-box checks against the test engine on `127.0.0.1:3101`. Only `GET`, `OPTIONS` and WebSocket upgrade handshakes were sent, and response bodies were not printed. Results are quoted in the findings.
3. Archive behaviour test: a zip and a tar.gz containing symlinks were built and extracted in an isolated scratch directory with the same system `unzip`/`tar` commands the engine uses. The directory was deleted afterwards.
4. Inspection of the built macOS bundle with `codesign -dv`, `codesign -d --entitlements` and `spctl -a`.
5. `npm audit --omit=dev --json` (read-only, no fixes applied).

**Not done / limits**

- No `POST`/`PATCH`/`DELETE` requests were sent to the running engine, so state-changing exploit chains were confirmed from code only.
- `cargo audit` is not installed, so Rust crates were **not** audited (unverified).
- Browser-side behaviour (DNS rebinding under Chrome's Local Network Access prompts, Safari/Firefox) was not exercised in a real browser (unverified).
- No real browser profiles, cookies, keychains or `~/kelex-downloads` were accessed.

---

## 2. Architecture and threat model

```
 Browser (any site) ──(content scripts, webRequest)──► Kelex extension ──HTTP──┐
                                                                              ▼
 Kelex.app (Tauri, tauri://localhost) ──invoke backend_url──► Rust shell ──spawn──► kelex-backend (Node SEA)
          │                                                                     listens 127.0.0.1:3001 (or 3002)
          └──────── fetch / WebSocket ──────────────────────────────────────────► /api/v1/*, /ws/progress
 kelex CLI ───────────────────── HTTP ───────────────────────────────────────────►      │
                                                                                         ├─ aria2c / curl / yt-dlp (network)
                                                                                         ├─ ffmpeg / ffprobe (local media)
                                                                                         ├─ unzip / tar (auto-extract)
                                                                                         └─ ~/kelex-downloads (+ .kelex/ state, credentials)
```

**Assets:** files in the user's home directory, downloaded files, saved site credentials (`.kelex/credentials.json`), browser session cookies (forwarded by the extension or read by yt-dlp through `--cookies-from-browser`), download history and URLs (which often contain signed tokens), the user's IP address and privacy when "Route through Tor" is selected, and the integrity of the executables Kelex runs.

**Who can reach the engine today (verified on `:3101`)**

| Actor | Can reach? | Evidence |
|---|---|---|
| Any local process of the same user (malware, scripts, `npm postinstall`) | **Full read/write**. No token. | `index.ts:37-41` only checks `Origin` *if present*; `curl` without Origin returns 200 |
| **Other OS users on the same Mac** (loopback is shared) | **Full read/write** | same, no authentication of any kind |
| Sandboxed apps (App Store apps with `network.client`) | **Full read/write**: a sandbox escape primitive | same |
| Any browser extension (any ID, zero host permissions) | **Full read/write with CORS** | `Origin: chrome-extension://zzzz…` → 200, ACAO reflected, `credentials: true` |
| Any web page served from any loopback port (dev servers, Jupyter, other apps' local UIs) | **Full read/write with CORS** | `Origin: http://localhost:8888` → 200; preflight allows POST/DELETE |
| A public website, direct cross-origin | Blocked for CORS and POST (Origin check). Can still fire no-cors GETs (`<img>`, `<video>`) | `Origin: https://evil.example` → 403 |
| A public website via **DNS rebinding** | **Read access to every GET route** (same-origin GETs carry no Origin) | `Host: rebind.attacker.example:3101`, no Origin → 200 on `/downloads`, `/files`, `/settings/credentials`, `/system/config` |
| LAN hosts | Not by default (binds `127.0.0.1`). **Full access** if `HOST`/`--host` is set to a non-loopback address | `index.ts:21`, `cli/index.ts:58`, `cli/client.ts:67` |
| Malicious content (web pages, RSS feeds, torrents, archives, media files) | Indirect: chooses URLs, filenames, archive contents and media parsed by ffmpeg | see F-03, F-14 |
| A process squatting port 3001/3002 before Kelex starts | **Gets traffic from the desktop UI, extension and CLI** (cookies, credentials, URLs) | F-06 |

---

## 3. Findings summary

| ID | Severity | Title |
|---|---|---|
| F-01 | **High** | Engine API has no authentication: any local process, any OS user, any extension or loopback page has full control |
| F-02 | **High** | DNS rebinding: no `Host` header validation, so any website can read every GET endpoint |
| F-03 | **High** | Auto-extraction restores symlinks that escape the folder, and file routes follow symlinks, giving arbitrary file read |
| F-04 | Medium | `POST /api/v1/convert` accepts an arbitrary filesystem `inputPath` (file oracle plus copy of any media file) |
| F-05 | Medium | Origin allowlist too broad (any loopback port, any extension ID). `/files/download` serves HTML from a trusted origin |
| F-06 | Medium | Desktop, extension and CLI trust any process answering on 3001/3002 (engine impersonation) |
| F-07 | Medium | Site credentials stored in plaintext, default file mode, inside the download folder, passed on argv |
| F-08 | Medium | "Route through Tor" leaks DNS (`socks5://`) and does not proxy BitTorrent traffic |
| F-09 | Medium | Downloaded and extracted files get no `com.apple.quarantine`, bypassing the Gatekeeper first-launch check |
| F-10 | Medium | Vulnerable production dependencies (fastify, @fastify/static, ws, zod, fast-uri, …) |
| F-11 | Low | Tauri CSP disabled (`csp: null`); capabilities broader than used |
| F-12 | Low | yt-dlp self-update: unsigned, automatic and triggerable by any API caller |
| F-13 | Low | Sensitive data in logs, state files and WebSocket broadcasts |
| F-14 | Low | SSRF / local-network requests driven by untrusted content (RSS, redirects, torrents) |
| F-15 | Low | Resource exhaustion (unbounded uploads, RSS bodies, zip bombs, ReDoS) |
| F-16 | Low | Extension permissions broader than needed; unpacked extension has no fixed ID |
| F-17 | Low | Packaging: ad-hoc signature, not notarized, no release integrity; sidecar Node from the build machine |
| F-18 | Low | `HOST`/`--host` can expose the unauthenticated API to the LAN |
| F-19 | Info | Miscellaneous hardening (trustProxy, CORS credentials, filename spoofing, CLI shell use, tool config files) |
| F-20 | Info | Positive controls observed (keep these) |

---

## 4. Findings

### F-01: Engine API has no authentication (High)

**Evidence**
- `backend/src/index.ts:37-41`: the only access control is `if (request.headers.origin && !localClient(origin)) 403`. A request **without** an `Origin` header is always accepted.
- `backend/src/index.ts:42-46`: CORS reflects any "local" origin with `credentials: true`.
- No token, cookie, or peer-credential check exists anywhere in `backend/src/routes/*` or `websocket/progress.ts:11-16`.
- Verified on `:3101`: `GET /api/v1/downloads`, `/api/v1/files`, `/api/v1/settings/credentials`, `/api/v1/system/config` without Origin all return **200**. A WebSocket upgrade without Origin returns **101**.

**What an unauthenticated caller can do (all confirmed from code)**
- Queue arbitrary downloads (`routes/downloads.ts:109-156`) with an attacker-chosen `proxy` (`downloads.ts:29`, `download-manager.ts:411`), `referer`, `userAgent`, `type`, and `cookiesFromBrowser` (`downloads.ts:21`).
- **Ride the user's browser sessions.** `cookiesFromBrowser: "firefox"` (or `chrome[:profile]`) makes yt-dlp load the user's browser cookie store (`source-info.ts:54-56`, `download-manager.ts:405-407`). Firefox cookies are read silently; Chrome triggers a Keychain prompt attributed to Kelex. The fetched private media lands in the download folder and can be read back via `GET /api/v1/files/stream/*` (`files.ts:77-112`). `POST /downloads/inspect` (`downloads.ts:55-92`) returns titles and formats of private content directly.
- Use stored site credentials: they are attached to any matching host (`source-info.ts:57-58`).
- Read any downloaded file (`files.ts:77-133`), list absolute paths (`files.ts:58-64`), and read per-download logs (`downloads.ts:226-230`).
- Delete downloaded files (`files.ts:135-146`, `downloads.ts:215-223` → `download-manager.ts:1015-1020` deletes files on disk).
- Copy arbitrary media from anywhere on disk into the download folder (F-04), and read arbitrary files through the symlink chain (F-03).
- Trigger downloading and executing a new yt-dlp binary (`system.ts:43`, F-12). Trigger outbound searches to `apibay.org` (`torrent-search.ts:11`).

**Exploit scenarios**
1. *Cross-user on a shared Mac:* user B runs `curl -X POST 127.0.0.1:3001/api/v1/downloads -d '{"url":"https://b.example/x.zip"}'` against user A's engine. Via F-03 this yields read access to A's home directory. Loopback ports are not isolated per user.
2. *Sandbox escape:* a sandboxed app with only `com.apple.security.network.client` can reach `127.0.0.1:3001` and use Kelex (unsandboxed) to read and write in the user's home.
3. *Malicious or compromised extension* with no host permissions: its pages get CORS-approved full control (F-05).

**Recommended fix**
- Generate a 256-bit random token per engine launch. The Rust shell passes it to the sidecar via env or stdin (`main.rs:206-214`) and returns it to the UI with `backend_url`. Require `Authorization: Bearer <token>` in a global `onRequest` hook for **every** route, including `/ws/progress` (pass it as a `Sec-WebSocket-Protocol` value or in the first message; do not rely on cookies).
- CLI: the engine writes `{port, token}` to a `0600` file in the app data directory (for example `~/Library/Application Support/com.kelex.downloadengine/engine.json`), and the CLI reads it.
- Extension: pair via **Chrome Native Messaging** (the browser verifies the host manifest path and `allowed_origins`, which gives strong identity), or a one-time pairing code shown in the desktop UI and stored in `chrome.storage.local`.
- Keep `/health` unauthenticated but with no sensitive fields.

**Effort:** M–L (touches the engine, Rust shell, UI client, CLI and extension). The engine and UI part alone is S–M.

---

### F-02: DNS rebinding: no Host header validation (High)

**Evidence**
- No `Host` check anywhere (`backend/src/index.ts:24-46`).
- Same-origin `GET` requests from a page do not carry an `Origin` header, so the Origin hook (`index.ts:38`) never fires for them.
- Verified on `:3101`: `Host: rebind.attacker.example:3101`, no Origin, returns **200** for `/api/v1/health`, `/api/v1/downloads`, `/api/v1/files`, `/api/v1/settings/credentials` and `/api/v1/system/config`. The same request *with* `Origin: http://rebind.attacker.example:3101` returns 403, so rebinding gives **read-only** access (POST carries Origin and is blocked).

**Exploit scenario:** the victim visits `http://rebind.attacker.example:3001/`. The attacker's DNS flips the name to `127.0.0.1`. The page then `fetch()`es `/api/v1/downloads` (all URLs incl. signed tokens, referers, proxy credentials, absolute `outputPath`s), `/api/v1/files` (file list), `/api/v1/system/config` (home path and username), `/api/v1/settings/credentials` (domains and usernames), and **file contents** via `/api/v1/files/stream/<name>`. Combined with F-03 this becomes arbitrary file read of the home directory. Chrome/Edge/Brave with Local Network Access (v142+) should show a permission prompt for the rebound request. Safari and Firefox have no equivalent protection (browser behaviour **unverified**).

**Recommended fix:** in the global `onRequest` hook, reject any request whose `Host` is not exactly `127.0.0.1:<port>`, `localhost:<port>` or `[::1]:<port>` (respond 421 or 403). This is a few lines of code and closes the issue even before F-01 is fixed. The F-01 token also defeats rebinding.

**Effort:** S.

---

### F-03: Auto-extraction restores escaping symlinks, and file routes follow them (High, as a chain)

**Evidence**
- Every completed `.zip`/`.gz` is extracted automatically, without consent, by `tryExtractArchive` (`download-manager.ts:103-130`, called at `:586`) using `unzip -nq` and `tar -xzf`.
- **Tested:** macOS `UnZip 6.00 (Apple)` and `bsdtar 3.5.3` both recreate symlink entries with targets outside the extraction directory (`hostlink -> /etc/hosts`, `relup -> ../../../../etc`). `../` *paths* are stripped, but symlink *entries* are restored verbatim.
- `safePath` is purely lexical (`files.ts:18-22`: `resolve()` + prefix check). `GET /files/stream/*` then calls `stat()`/`createReadStream()`, which **follow symlinks** (`files.ts:82-111`). `GET /files/download/*` uses `reply.sendFile` (`files.ts:129`), which also follows them. The listing uses `lstat` and hides symlinks (`files.ts:52-56`), so the user never sees them.
- By contrast, thumbnails (`download-manager.ts:718-719`) and removal (`:841-852`) correctly use `realpath` checks.

**Exploit scenario:** the victim downloads `invoice.zip` (a pasted link, an extension link capture, or an RSS rule). It contains `k -> ../../../.ssh/id_ed25519`, a relative target, so no username is needed. Kelex extracts it to `~/kelex-downloads/Documents/invoice_extracted/k`. The attacker learns the exact zip name from `GET /api/v1/files` and then reads `GET /api/v1/files/stream/Documents/invoice_extracted/k`, receiving the private key. The reader can be any local principal (F-01) or a rebinding website (F-02). End-to-end streaming was **not executed** (read-only constraint). Each step was confirmed individually.

**Secondary impacts:** zip bombs fill the disk without user action, and extracted executables carry no quarantine (F-09).

**Recommended fix**
1. Make extraction opt-in, as an explicit user action or a setting that is off by default.
2. When extracting, refuse symlink and hard-link entries, enforce total-size and ratio limits, and extract into a fresh directory. A JS library such as `yauzl` gives entry-level control. If system tools are kept, walk the result afterwards and delete any symlink whose `realpath` leaves the extraction directory.
3. Make all file routes symlink-safe: `realpath(target)` must start with `realpath(DOWNLOAD_DIR) + sep`, or open with `O_NOFOLLOW` and refuse symlinks (`lstat().isSymbolicLink()`).

**Effort:** S for items 1 and 3, M for item 2.

---

### F-04: Media Studio export accepts an arbitrary filesystem path (Medium)

**Evidence**
- `media-studio.ts:58`: `inputPath: z.string().min(1).optional()`.
- `routes/converter.ts:124-135`: `const path = s?.path || resolve(options.inputPath!)`, then `probe(path)` and `startExport()`.
- The error text is returned to the caller (`converter.ts:137-138`). `probe()` throws the raw `stat` error (`media-studio.ts:98`, e.g. `ENOENT: no such file or directory, stat '/Users/x/…'`) or `"FFprobe could not read this media file."`, so the endpoint works as a **file-existence oracle** for any path.
- For any readable media file (Voice Memos, `~/Movies`, Photos library originals, …) the export lands in `~/kelex-downloads/converted/` (`media-studio.ts:15, 225-246`), where `GET /files/stream/converted/<name>` serves it.
- No client uses `inputPath` (searched `frontend/src`, `backend/src/cli`). It is dead attack surface.

**Exploit scenario:** a local principal (F-01) probes paths, then exports `~/Library/…/Recordings/xyz.m4a` to `converted/xyz.mp3` and downloads it.

**Recommended fix:** remove `inputPath` from `exportSchema`. If it is ever needed, require `realpath(inputPath)` inside `DOWNLOAD_DIR`. Return generic error messages instead of raw `fs` errors.

**Effort:** S.

---

### F-05: Origin allowlist is too broad, and HTML is served from a trusted origin (Medium)

**Evidence**
- `index.ts:29-35`: any `chrome-extension:`/`moz-extension:` origin (any ID), any `http(s)://localhost|127.0.0.1|[::1]` on **any port**, and `tauri.localhost` are trusted.
- Verified: preflight from `http://localhost:8888` and from `chrome-extension://zzzz…` returns `access-control-allow-origin: <origin>` and `access-control-allow-credentials: true`, with POST/PATCH/DELETE allowed.
- `files.ts:122-133`: `GET /api/v1/files/download/*` serves files through `@fastify/static`'s `sendFile`, which sets `Content-Type` from the extension (`.html` → `text/html`) and has no `Content-Disposition: attachment`, `nosniff` or CSP `sandbox`. The route has no client (`grep` found none).

**Exploit scenarios**
1. Any page on any local web server (a dev server, Jupyter, another app's local UI, or anything that can be XSS'd there) can drive the whole API with CORS.
2. Any installed extension, including ones with no host permissions, gets full control.
3. *Stored XSS (unverified):* an attacker-supplied `.html`/`.svg` saved by Kelex, when opened as `http://127.0.0.1:3001/api/v1/files/download/General/x.html`, executes with origin `http://127.0.0.1:3001`. That origin passes `localClient`, so the script has full API control.

**Recommended fix:** use an exact allowlist: `tauri://localhost`, `http://tauri.localhost`, the Kelex extension ID(s) (fix the ID with a `key` in `manifest.json`, see F-16), and `http://localhost:5173` **only** in development builds. Remove `credentials: true` (no cookies are used). Delete the unused `/files/download/*` route, or serve it with `Content-Disposition: attachment`, `X-Content-Type-Options: nosniff` and `Content-Security-Policy: sandbox`. This also lets you drop `@fastify/static` (F-10).

**Effort:** S.

---

### F-06: Engine impersonation (port squatting) (Medium)

**Evidence**
- Desktop: `main.rs:88-118, 159-173` connects the UI to **any** service on 3001/3002 whose `/api/v1/health` says `service: "kelex"`, or which looks like a 2.0 engine. It never checks that it started the process or that the peer knows a secret.
- Extension: `engine.js:4-30` sends every URL, referer, User-Agent and, when enabled, **all cookies for the target URL** (`background.js:39-50`) to whatever answers `service: "kelex"` on 3001/3002.
- CLI: `cli/client.ts:34-52` accepts any HTTP 200 on `/health`.

**Exploit scenario:** a low-privilege process, or another OS user, binds `127.0.0.1:3001` before Kelex launches (for example at login). The desktop UI connects to it, so site passwords typed in Settings (`POST /settings/credentials`) go to the impostor. The extension sends session cookies for every link the user sends to Kelex. The impostor can also feed the UI forged data and paths. `reveal_download` is path-restricted (`main.rs:271-291`), which limits damage.

**Recommended fix:** the desktop shell should always spawn its own sidecar on an ephemeral port (`PORT=0`, with the engine reporting the bound port on stdout) with the F-01 token, and connect only to that child. If reusing a CLI-started engine is required, authenticate it with a challenge and response using the secret in the `0600` engine file. The extension should obtain the token through Native Messaging or pairing and send it on every request. The engine should prove possession of the token, for example with an HMAC over a nonce, before the extension sends cookies.

**Effort:** M.

---

### F-07: Credential storage and handling (Medium)

**Evidence**
- `services/credentials.ts:6-8`: stored at `~/kelex-downloads/.kelex/credentials.json`, inside the **download folder**.
- `credentials.ts:47`: `writeFile(tmp, JSON.stringify(data))` with **no `mode`**, so the file is created `0666 & ~umask`, typically **0644**. `mkdir(STATE_DIR)` uses the default 0755. Compare `state.json`, which correctly uses `0o600` (`download-manager.ts:276`).
- Passwords are stored in plaintext. No Keychain, Credential Manager or libsecret is used.
- `source-info.ts:58`: passwords are passed to yt-dlp as `--username <u> --password <p>` on the **command line**. Any user can read them from `/proc/<pid>/cmdline` on Linux. On macOS, other users' process arguments are not readable without root, but same-user tools and crash or diagnostic reports can capture them.
- `cli/index.ts:411-417`: `kelex creds set <domain> <username> <password>` puts the password in shell history. `cli/client.ts:111` debug-logs request bodies, including the password, when `--debug` is used.
- Credential matching (`credentials.ts:74-87`) sends a parent-domain credential to every subdomain. This is by design but undocumented.

**Exploit scenarios:** other local users read the 0644 file (macOS homes are often group-readable by `staff`; a custom `DOWNLOAD_DIR` on an external or shared volume is world-readable). Cloud sync or folder sharing of `~/kelex-downloads` uploads the credentials and the full download history.

**Recommended fix:** store secrets in the OS keychain (a Tauri command or a keyring crate; the engine requests them per job over the authenticated channel). At minimum, write with `mode: 0o600`, create directories with `0o700`, and move all state (`state.json`, `rss.json`, `credentials.json`, thumbnails, torrents) to the app data directory with a one-time migration that preserves user data. Pass credentials to yt-dlp through a temporary `0600` netrc file (`--netrc-location`) in a `mkdtemp` directory, deleted afterwards, the same way cookies are handled today. Prompt for the password in the CLI (hidden input or stdin) instead of a positional argument, and redact bodies in debug logs.

**Effort:** M (S for file modes and argv).

---

### F-08: "Route through Tor" leaks DNS and does not proxy BitTorrent (Medium, privacy)

**Evidence**
- Default proxy `socks5://127.0.0.1:9050` (`download-manager.ts:153`). curl treats `socks5://` as *resolve locally* (`socks5h://` resolves through the proxy). yt-dlp follows the same convention. Kelex passes it to curl (`transfer.ts:338`, `source-info.ts:110`) and yt-dlp (`source-info.ts:51`), so **every hostname is resolved by the system resolver outside Tor** (documented tool semantics; traffic not captured).
- For SOCKS proxies, aria2 is skipped for HTTP (`transfer.ts:386`), but **torrents/magnets always use aria2** (`transfer.ts:385`). aria2 does not support SOCKS proxies, and `--all-proxy` (`transfer.ts:276`) only covers HTTP/FTP. BitTorrent peer connections, DHT and UDP trackers go **direct**, exposing the real IP. Exact aria2 handling of a `socks5://` value is **unverified**.
- The UI offers "Route through Tor" for torrent links (`frontend/src/Dialogs.tsx:273, 342-346`, shown for every mode except `local`). `KELEX_TOR_DEFAULT` applies it to everything (`download-manager.ts:154, 410-411`).

**Exploit scenario:** a user who relies on the Tor option for a magnet link is fully visible to the swarm and to the DNS resolver.

**Recommended fix:** normalise `socks5://` to `socks5h://` for curl and yt-dlp. Refuse, or clearly block with an explanation, Tor routing for `torrent`/`magnet` jobs, and hide the checkbox for those modes. Add a test that asserts the proxy URL passed to each tool.

**Effort:** S.

---

### F-09: No quarantine attribute on downloaded or extracted files (Medium)

**Evidence:** no `com.apple.quarantine` / `xattr` handling anywhere (`grep` over `backend/src`, `desktop/src-tauri`). `Info.plist` of the built bundle has no `LSFileQuarantineEnabled`. aria2c, curl, yt-dlp and unzip all write files without quarantine.

**Exploit scenario:** a user downloads `Tool.dmg` or a zipped `.app` with Kelex (auto-extracted per F-03) and opens it. Gatekeeper's first-launch notarization check and its "downloaded from the Internet" prompt do not run, unlike a browser download.

**Recommended fix:** on completion, set `com.apple.quarantine` (`0083;<hex epoch>;Kelex;<UUID>`) on the saved file and on everything produced by extraction, using `xattr -w` via `execFile`, or N-API/Rust. On Windows, write a `Zone.Identifier` alternate data stream (Mark-of-the-Web).

**Effort:** S.

---

### F-10: Vulnerable production dependencies (Medium)

**Evidence:** `npm audit --omit=dev` (2026-12-24):

| Package (installed) | Severity | Reachability in Kelex |
|---|---|---|
| `fastify` 5.8.5 | high (7 advisories incl. X-Forwarded spoofing under `trustProxy`, validation bypasses, HTTP/2 DoS) | Partly. `trustProxy: true` (`index.ts:26`), but `request.ip`/`hostname` are not used for decisions. Validation is done with zod, not Fastify schemas |
| `@fastify/static` 8.3.0 | high (4: route-guard bypass, path traversal in listing) | Low. `serve: false`, and only `sendFile` is used behind `safePath`, in an unused route (F-05) |
| `ws` 8.21.0 | high (pong memory DoS) | Yes, by any client allowed on `/ws/progress` |
| `zod` 3.25.76 | high (memory exhaustion on large constrained collections) | Yes, request bodies from any local caller (fix is in 4.x, a major upgrade) |
| `fast-uri` 3.1.2 | high (host confusion / SSRF in normalisation) | Low (used by ajv internally) |
| `find-my-way` | high (HTTP/2 DDoS) | No (HTTP/1 only) |
| `cross-spawn` 7.0.6 via `glob`→`foreground-child` | critical (Windows command injection) | Not at runtime (glob CLI path); Windows only |
| `brace-expansion`, `minimatch`, `glob`, `semver`, `fast-copy`, `uuid` 10.0.0 | moderate/high DoS | Low |

`frontend` and `desktop`: 0 production vulnerabilities. Rust (`Cargo.lock`): **not audited**, because `cargo-audit` is unavailable.

**Recommended fix:** `npm audit fix` for the non-major updates (fastify, ws, fast-uri, find-my-way, semver, fast-copy, brace-expansion). Remove `@fastify/static` together with the unused route (this removes the glob/minimatch/cross-spawn chain). Replace `uuid` with `crypto.randomUUID()`. Plan the zod 4 migration. Add `npm audit --omit=dev` and `cargo audit` to CI, and enable Dependabot/Renovate.

**Effort:** S (M for zod 4).

---

### F-11: Tauri CSP disabled; capabilities broader than used (Low)

**Evidence:** `tauri.conf.json:29-31` sets `"csp": null`. `capabilities/default.json:6` grants `core:default` (app, event, image, menu, path, resources, tray, webview, window defaults) although the frontend only uses `invoke` for the custom commands `backend_url`, `reveal_download` and `show_extension` (`frontend/src/api.ts:12-14, 41-42`, `Dialogs.tsx:551-552`). No XSS sink was found (React only, no `dangerouslySetInnerHTML`/`innerHTML`; checked `frontend/src`), so this is defense-in-depth.

**Impact if an XSS appears:** script in the privileged webview can use all `core:default` APIs and the custom commands, and can reach the engine with its trusted origin.

**Recommended fix:** set a CSP, for example
`default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob: http://127.0.0.1:*; media-src 'self' blob: http://127.0.0.1:*; connect-src 'self' ipc: http://ipc.localhost http://127.0.0.1:* ws://127.0.0.1:*; object-src 'none'; frame-ancestors 'none'`.
Narrow the capability to `core:window:allow-start-dragging` plus only the `core:*` permissions actually used. Optionally add an app manifest in `build.rs` to scope the custom commands.

**Effort:** S.

**Status (2026-12-24): fixed.** `tauri.conf.json` sets

`default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' data: blob: http://127.0.0.1:*; media-src 'self' blob: http://127.0.0.1:*; connect-src 'self' ipc: http://ipc.localhost http://127.0.0.1:* ws://127.0.0.1:*; font-src 'self'; object-src 'none'; base-uri 'none'; frame-src 'none'`

Tauri adds a hash and a nonce for the page's inline `<script>` and `<style>` when it bundles the app, so those keep working and nothing else inline runs. `'unsafe-inline'` was left out of `style-src` because the nonce would make browsers ignore it anyway. React sets `style` props through the CSSOM, which the policy does not restrict. `frame-ancestors` was left out: the page is never framed. In `tauri dev` the window loads the Vite server directly, so the policy applies only to built apps.

`capabilities/default.json` replaces `core:default` with `core:event:allow-listen` and `core:event:allow-unlisten` (menu events), `core:window:allow-set-theme`, `core:window:allow-start-dragging` and `core:window:allow-internal-toggle-maximize` (the title bar). The app's own commands (`engine_connection`, `reveal_download`, `open_download`, `show_extension`, `menu_state`) are registered in `main.rs`. They stay open to the only window; an app manifest would add nothing while there is one window.

Checked against the production build, served with this policy and the hashes Tauri adds, in Chrome: downloads list, inspector, Details, Graphs, Media Studio with engine-streamed video (ready state 4), Settings, a blob video and the engine socket raised no violation. An injected inline script, an injected `<style>`, a `style` attribute and an image from another host were blocked. In a scratch build of the app the page ran under the policy, asked for its engine through IPC and reached it (requests and the progress socket, from the engine log). Media, thumbnails and the title bar are not yet tried in the app; see [`KNOWN_ISSUES.md`](KNOWN_ISSUES.md).

---

### F-12: Extractor self-update integrity and consent (Low)

**Evidence:** `utils/dependencies.ts:62-111` downloads `yt-dlp` from GitHub Releases and verifies it against the `digest` returned by the **same** GitHub API. This is integrity against transport corruption, not authenticity. It then executes the binary (`:104`) and installs it to `~/.kelex/bin`, which is preferred over the system copy (`:49-60`). The update runs **automatically** on YouTube extractor errors (`transfer.ts:198-209`) and can be triggered by any API caller (`system.ts:43`). Signature files (`SHA2-256SUMS.sig`) are not checked.

**Recommended fix:** verify yt-dlp's GPG-signed `SHA2-256SUMS` against a pinned public key, or prefer the package-manager copy. Ask the user before installing new executable code, and gate `/system/extractor/update` behind the F-01 token. Keep the atomic staging, which is good.

**Effort:** M.

---

### F-13: Sensitive data in logs, state and broadcasts (Low)

**Evidence**
- `index.ts:25` sets `logger: true`, so Fastify logs every request URL including the query string (`/convert/source?name=<file>`, `/torrents/search?q=<query>`, `/files/stream/<path>`). The desktop shell appends stdout and stderr to `~/Library/Logs/com.kelex.downloadengine/engine.log` with default permissions and **no rotation** (`main.rs:151-157, 195-203`).
- `services/rss.ts:296, 326` log full feed URLs and item links. Private-tracker feeds embed passkeys.
- `state.json` (mode 0600, good) stores full URLs, same-origin full page `referer`s (`extension/background.js:35`) and `proxy` strings with possible `user:pass@`, **inside the download folder** (`download-manager.ts:65-70`). `rss.json` is written without a mode (`rss.ts:148`).
- `websocket/progress.ts:18-30` broadcasts the full `Download` object (URL, proxy, referer, outputPath) to every connected client.

**Recommended fix:** disable request logging in production (`disableRequestLogging: true`), or use a serializer that strips query strings. Redact URL query strings and userinfo before logging. Rotate and size-cap `engine.log` and create it with `0600`. Move state to the app data directory (F-07). Strip `proxy` credentials from API and WebSocket payloads.

**Effort:** S.

**Status (2026-12-24):** proxy credentials are out of API and WebSocket payloads and out of `state.json` (state version 6 keeps them in the credential store). Logs, job logs, stored errors, error replies and crash output are redacted, and RSS logs drop the query. Open: `engine.log` permissions and rotation (desktop app). Per channel, with tests: [`NETWORK_PRIVACY.md`](NETWORK_PRIVACY.md#leak-audit).

---

### F-14: SSRF and local-network requests driven by untrusted content (Low)

**Evidence**
- Downloads and inspection accept any http(s) destination, including loopback, RFC1918 and link-local (`downloads.ts:57, 115-122`, `download-manager.ts:346-348`). Redirects are followed by curl (`transfer.ts:320`, no `--max-redirs`, so curl's default of 50 applies; `source-info.ts:98-100` caps at 6), aria2 and yt-dlp. `--proto-redir =http,https` is set (good).
- RSS item links chosen by a remote feed are auto-queued (`rss.ts:319-323`). Torrent trackers and web seeds are contacted by aria2.
- `POST /downloads/inspect` returns status, type, size and filename of internal URLs (`source-info.ts:92-126`).

**Exploit scenario:** a feed item or a public redirect points to `http://192.168.1.1/…?action=…`, and Kelex issues the GET from inside the LAN, bypassing browser Local Network Access protections (GET-CSRF against routers and IoT devices).

**Recommended fix:** for automated sources (RSS, redirects from public hosts, torrent metadata), block loopback, private, link-local and metadata ranges by default, checking after DNS resolution. Allow local destinations only when the user typed them. Add `--max-redirs 10` to curl.

**Effort:** M.

---

### F-15: Resource exhaustion (Low)

**Evidence**
- `converter.ts:65, 76`: the custom `application/octet-stream` parser hands Fastify the raw stream, so `bodyLimit` is not enforced and uploads to `tmpdir()` are unbounded.
- `rss.ts:261-268`: `res.text()` reads the feed body with no size cap.
- User-supplied RSS regexes run on remote titles (`rss.ts:250`; `routes/rss.ts:31-38` only checks syntax), which allows ReDoS.
- Zip bombs via automatic extraction (F-03).

**Recommended fix:** cap the upload size (stream with a byte counter and abort), cap the feed size (for example 5 MB), use RE2 or a regex time budget, and add extraction size limits.

**Effort:** S–M.

---

### F-16: Extension permissions and identity (Low)

**Evidence (`extension/manifest.json`)**
- `permissions` includes `tabs` (`:23`), which is redundant given `host_permissions` for `http://*/*` and `https://*/*` (`:27-30`).
- `webRequest` with `responseHeaders` on all URLs (`background.js:315-324`): every media response URL (often with signed tokens) is kept in `chrome.storage.session`.
- Static content scripts in **all frames of all sites** (`manifest.json:34-47`), even when link capture is off (the default) and the player button is disabled.
- There is no `key` field, so the unpacked extension's ID depends on its install path. The engine therefore cannot pin an ID and accepts all extensions (F-05).

**Positive:** cookie forwarding is opt-in (`optional_permissions: ["cookies"]`, toggle off by default, `popup.js:233-248`) and limited to cookies for the exact target URL (`background.js:43`). Message handlers check `sender.id` and restrict privileged actions to extension pages (`background.js:350, 376-378`). Content scripts require `isTrusted` clicks (`player.js:40, 129`). The popup renders with `textContent`.

**Recommended fix:** drop `tabs`. Register content scripts dynamically with `chrome.scripting.registerContentScripts` only when capture or the player button is enabled. Consider `optional_host_permissions` plus `activeTab` for users who want only the context menu. Add a stable `key` and pin the resulting ID in the engine's allowlist. Before forwarding cookies, show which site's session will be shared the first time per site.

**Effort:** M.

---

### F-17: Packaging and release integrity (Low; Medium once distributed publicly)

**Evidence**
- `tauri.conf.json:36`: `"signingIdentity": "-"` gives an ad-hoc signature. Verified on the built bundle: `Signature=adhoc`, `TeamIdentifier=not set`, `flags=0x10002(adhoc,runtime)` for both `Kelex.app` and `Contents/MacOS/kelex-backend`, and `spctl -a` reports **rejected**. Users must bypass Gatekeeper to run it, which trains unsafe habits, and the app's identity cannot be verified.
- No updater and no published checksums or signatures.
- `desktop/scripts/build-sidecar.mjs:50` copies whatever `node` runs the build (`process.execPath`, currently **v22.23.1**), so the sidecar runtime is not pinned or verified. Whether the SEA honours `NODE_OPTIONS` from the GUI environment is **unverified** (same-user impact only).
- **Positive:** hardened runtime is enabled. The only entitlement is `com.apple.security.cs.allow-jit` (`Entitlements.plist:6-7`). There is no `disable-library-validation`.

**Recommended fix:** use Developer ID signing and notarization (`notarytool`), and publish SHA-256 sums plus a signature (minisign or Sigstore) for each artifact. If an updater is added, use `tauri-plugin-updater` with a pinned public key. Pin the Node version used for the SEA (for example `.nvmrc` plus a checksum-verified download in CI) and track Node security releases.

**Effort:** M (requires an Apple Developer account, so it costs money: **deferred to the owner**).

---

### F-18: Non-loopback binding (Low)

**Evidence:** `index.ts:21` uses `HOST = process.env.HOST || '127.0.0.1'`. The CLI exposes `-h, --host <host>` (`cli/index.ts:58`) and forwards it as `HOST` to the spawned engine (`cli/client.ts:13, 67`). With `--host 0.0.0.0`, every LAN host gets the unauthenticated API (non-browser clients send no Origin).

**Recommended fix:** refuse non-loopback `HOST` values unless an explicit `KELEX_ALLOW_REMOTE=1` is set **and** token auth (F-01) is enabled. Print a warning on startup.

**Effort:** S.

---

### F-19: Miscellaneous hardening (Info)

- `index.ts:26`: `trustProxy: true` is unnecessary for a loopback service. Set it to `false`.
- `index.ts:45`: `credentials: true` is unnecessary. Remove it.
- `source-info.ts:17-28`: `safeName` does not strip bidi controls (U+202E "RLO"), zero-width characters or Windows reserved names (`CON`, `NUL`), so `invoice‮fdp.exe` displays as `invoiceexe.pdf`. Strip `\p{Cf}` and handle reserved names.
- `cli/commands/extension.ts:68, 71, 119`: `execSync` with interpolated paths in a shell (`echo -n "${path}" | pbcopy`, `open ${dir}`). Inside double quotes `$()` still expands. Use `spawn('pbcopy')` with stdin, and `spawn('open', [dir])`.
- `cli/client.ts:83-98`: `stopBackend` signals the PID stored in a file without checking that the process is still Kelex (PID reuse).
- `transfer.ts:246-279, 368` and `source-info.ts:114`: aria2c is run without `--no-conf` and curl without `-q`, so `~/.aria2/aria2.conf` and `~/.curlrc` can alter behaviour (e.g. `on-download-complete` hooks, `enable-rpc`). yt-dlp correctly uses `--ignore-config` (`source-info.ts:50`).
- `curl` is resolved from `PATH`, and the desktop prepends user-writable directories (`~/.local/bin`, `~/.kelex/bin`, `main.rs:128-149`). Resolve tools to absolute trusted paths.
- File routes send no `X-Content-Type-Options: nosniff` or `Cache-Control: no-store` headers. Any website can probe for file existence and media duration via a no-cors `<video src="http://127.0.0.1:3001/api/v1/files/stream/…">` (F-02 Host check plus F-01 token fix this).

---

### F-20: Positive controls observed (Info)

- **No shell injection found.** Every engine subprocess uses `spawn`/`execFile` with argument arrays. URLs are placed after `--` for aria2c (`transfer.ts:281`), yt-dlp (`transfer.ts:193`, `source-info.ts:153`) and curl (`transfer.ts:368`, `source-info.ts:114`). Option values are passed as separate argv elements or `--opt=value`. `sourceFormat` (`downloads.ts:18`), `userAgent` (`:13`), `referer` (`:22`), cookies (`:23-28`), codecs and resolutions (`media-studio.ts:61-72`) are validated.
- **Path traversal blocked** on `/files/*`. Tested `..%2f..%2fetc%2fpasswd`, `%2e%2e/…`, `.kelex/state.json`, `.kelex%2fcredentials.json` and `Videos/..%2f.kelex%2fstate.json`, all **403**. Dot-components are rejected (`files.ts:21`).
- FFmpeg inputs are restricted with `-protocol_whitelist file[,pipe]` and a demuxer `-format_whitelist` that excludes HLS and concat (`media-studio.ts:17-22`, `download-manager.ts:732-735`), preventing the classic playlist-based SSRF and local-file-read tricks.
- Session cookies live in memory only, are written to `0600` files in a private `mkdtemp` directory, and are deleted after each attempt (`source-info.ts:30-47`, `download-manager.ts:613`). Legacy persisted cookie strings are migrated out of `state.json` (`download-manager.ts:222-229`).
- Category and torrent folder names are sanitised (`download-manager.ts:372, 475`). Imported `.torrent` files use UUID names and `wx` + `0600` (`:316-319`).
- Tauri `reveal_download` canonicalises and confines paths to the download root, and only reveals in Finder (`main.rs:271-291`). Sidecar lifetime is tied to a stdin pipe (`index.ts:114-117`, `main.rs:30-46`).
- WebSocket upgrades pass through the Origin hook (verified: foreign Origin returns 403).

---

## 5. Prioritized remediation plan

| Priority | Item | Findings | Effort |
|---|---|---|---|
| **P0** (before any wider distribution) | Add a `Host` header allowlist in the global `onRequest` hook | F-02 | S |
| P0 | Tighten the Origin allowlist to exact origins; drop `credentials: true`; delete `/files/download/*` and `@fastify/static` | F-05, F-10 | S |
| P0 | Remove `inputPath` from Media Studio exports; return generic errors | F-04 | S |
| P0 | Disable auto-extraction by default; make `/files/stream` symlink-safe (`realpath` confinement or `O_NOFOLLOW`) | F-03 | S |
| P0 | Credentials and state files `0600`, directories `0700`; credentials to yt-dlp via a temporary netrc instead of argv | F-07 | S |
| **P1** | Per-launch bearer token for HTTP and WS; token file for the CLI; extension pairing (Native Messaging preferred) | F-01, F-06 | M–L |
| P1 | Desktop spawns its own sidecar on an ephemeral port and connects only to it | F-06 | M |
| P1 | Tor: `socks5h://`; block Tor for torrent/magnet jobs in UI and engine | F-08 | S |
| P1 | Set the quarantine xattr (or Mark-of-the-Web on Windows) on downloads and extracted files | F-09 | S |
| P1 | `npm audit fix` (non-major), replace `uuid`, plan zod 4; add `npm audit` and `cargo audit` to CI | F-10 | S–M |
| P1 | Move `.kelex` state and credentials to the app data directory with a safe migration; Keychain-backed secrets | F-07, F-13 | M |
| **P2** | Tauri CSP and minimal capabilities | F-11 | S |
| P2 | Signed yt-dlp verification; user consent for auto-update | F-12 | M |
| P2 | Logging hygiene: no request logging in production, redaction, rotation | F-13 | S |
| P2 | SSRF guard for automated sources; curl `--max-redirs` | F-14 | M |
| P2 | Upload, feed and extraction size limits; safe regex | F-15 | S–M |
| P2 | Extension: drop `tabs`, dynamic content scripts, stable `key` | F-16 | M |
| P2 | Refuse non-loopback `HOST` without auth | F-18 | S |
| P3 | Misc hardening (trustProxy, safeName bidi, CLI shell use, `--no-conf`/`-q`, absolute tool paths, nosniff) | F-19 | S |
| Owner decision | Developer ID signing, notarization and signed releases (costs money; requires an Apple account) | F-17 | M |

**Suggested regression tests** (to land with the fixes):
- `Host: evil.example` gets 421/403.
- A request without a token gets 401.
- `Origin: http://localhost:8888` gets 403.
- `chrome-extension://<other-id>` gets 403.
- A symlink inside `DOWNLOAD_DIR` pointing outside gets 403 from `/files/stream`.
- `inputPath` is rejected.
- `useTor` on a magnet job is rejected.
- `credentials.json` has mode `0600`.
- The proxy argument passed to curl and yt-dlp starts with `socks5h://`.
