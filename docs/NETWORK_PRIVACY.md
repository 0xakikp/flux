# Network privacy: routes and proxy logins

**Status (2026-12-24):** implemented on `feat/kelex-next`. FLUX's own requests (RSS feeds, the torrent search, source lookups, extractor updates) follow the same routing policy as downloads. A request that cannot keep its route is refused with the reason, never sent directly. Proxy logins reach a tool only on its standard input, are stored in the credential store rather than in `state.json`, and are removed from every log line, error, reply and crash report.

Code:
- `backend/src/services/routed-fetch.ts`: the engine's own GET requests, through curl on standard input.
- `backend/src/services/tool-options.ts`: how each tool is given its proxy and login.
- `backend/src/utils/redact.ts`, `backend/src/utils/crash.ts`: redaction.
- `backend/src/utils/private-temp.ts`: the per-engine temporary folder and the startup sweep.
- `backend/src/services/download-manager.ts`: the routing policy (`lookupRoute`, `lookupProxy`, `routeOf`, `torrentRoute`), state version 6.
- `backend/src/services/credentials.ts`: proxy logins in the credential store.
- `backend/src/services/rss.ts`, `torrent-search.ts`, `routes/youtube.ts`, `routes/downloads.ts`, `utils/dependencies.ts`: the routed callers.
- `backend/src/utils/destinations.ts`: where a request FLUX makes on its own may connect (added 2026-12-25), enforced by `routed-fetch.ts` and the gate in `services/bandwidth.ts`.

Tests: `network-routing.test.mjs`, `routed-fetch.test.mjs`, `credential-leaks.test.mjs`, `state-v6.test.mjs`, `privacy-units.test.mjs`, `feed-destinations.test.mjs`, and the changed Tor-default case in `settings.test.mjs`.

## The routing policy

A route is required when one of these says so. There is no other source of a route.

| Setting | Where | Applies to |
| --- | --- | --- |
| "Use Tor for new downloads" (`torDefault`; `FLUX_TOR_DEFAULT` or `KELEX_TOR_DEFAULT` fixes it) | Settings › Privacy | Every new download that does not say otherwise, and every request FLUX makes on its own: feed checks, feed items, the torrent search, source lookups (New download, `/youtube/info`, `/youtube/search`), the extractor update in Settings |
| The Tor proxy (`FLUX_TOR_PROXY`, default `socks5h://127.0.0.1:9050`) | Environment | Where Tor is. It can carry a login (Tor's stream isolation); that stays in memory |
| A download's own choice: `useTor: true`, `useTor: false`, or `proxy` | New download, CLI `--tor`, `--direct`, `--proxy`, the API | That download, its retries, resumes and network checks |
| A feed's choice: `useTor` true, false, or unset (follow the default) | API, `flx rss add-feed --tor/--direct`, `flx rss route` | That feed's checks and the downloads it queues |
| A search's choice: `useTor=true` or `false` | API query, `flx search --tor/--direct` | That search |

FLUX has no global proxy setting: a proxy is chosen per download. `HTTP_PROXY`, `HTTPS_PROXY`, `ALL_PROXY` and `NO_PROXY` in the engine's environment are not a FLUX route. When FLUX has no route for a request, curl, aria2 and yt-dlp honour them as they always did for transfers; when FLUX has a route, aria2 starts without them and curl is told `noproxy = ""`, so they can neither override the route nor send a request around it. Two gaps follow from this and are listed in [`KNOWN_ISSUES.md`](KNOWN_ISSUES.md): the total-limit gate does not read them, and FFmpeg ignores a SOCKS `ALL_PROXY`.

### How each operation goes out

"Routed" means through Tor or the proxy, with the limits shown; "refused" means FLUX answers with the reason and the setting, and sends nothing directly.

| Operation | Tool and protocol | With a route | Without one | Evidence |
| --- | --- | --- | --- | --- |
| RSS feed check, scheduled and manual | curl, HTTP(S) | Routed: `socks5h` (names resolved by Tor), 20 s (10 s before, too short for a new Tor circuit), 8 MB (no limit before), 5 redirects (20 before), http and https only. Refused when Tor is down (502, "Check that Tor is running"), when curl cannot use the proxy (409) or when curl is missing (409) | Direct, same limits | `network-routing.test.mjs` 1–5, `routed-fetch.test.mjs` |
| Items a feed queues | as downloads, through the engine's loopback gate | The feed's route, behind the gate | Through the gate, which connects directly | `network-routing.test.mjs` 1, `feed-destinations.test.mjs` |
| Torrent search (apibay.org) | curl, HTTPS | Routed: 20 s, 4 MB, 5 redirects. Refused as above | Direct | `network-routing.test.mjs` 2, 4 |
| Source lookup in New download | curl `--head`; yt-dlp `--dump-single-json` through the gate | Routed; refused (409) if the extractor cannot use the proxy | Direct | `network-routing.test.mjs` 2 |
| `/youtube/info`, `/youtube/search` | yt-dlp through the gate | Routed by the Tor default | Direct | code review |
| Extractor update, automatic (a YouTube transfer failed) | curl, HTTPS to GitHub | Through that transfer's own route (proxy, Tor or its gate) | Direct | code review; before this change it was skipped for routed transfers |
| Extractor update from Settings | curl, HTTPS to GitHub | Through Tor when it is the default; refused (409, or 502 when Tor is down) when Tor cannot be used | Direct | `network-routing.test.mjs` 2 |
| File download | aria2c (no proxy, an HTTP proxy, or the gate when the total limit is on); curl (SOCKS, HTTPS proxy, Tor) | Routed; aria2 never gets a SOCKS or HTTPS proxy, which it would treat as plain HTTP and send the login unencrypted | Direct | `credential-leaks.test.mjs` 3 |
| Filename discovery before a download | curl `--head` | The download's route | Direct | `credential-leaks.test.mjs` 1 |
| Media download | yt-dlp, FFmpeg, yt-dlp's JavaScript runtime | Through the gate for Tor, SOCKS, HTTPS and any proxy with a login; a plain `http://` proxy without a login is passed as it is. Streams that cannot use a proxy (RTMP, RTSP, MMS) are not picked | Direct | `media-route.test.mjs`, `credential-leaks.test.mjs` 3 |
| Retries, resume at launch, network-recovery checks | as the transfer | The route saved with the transfer; its login comes from the credential store, which loads before any transfer starts. A network check is the transfer itself, so it takes the same route | Direct | `state-v6.test.mjs` 1 (a queued job resumes at start through its proxy with the stored login), `network.test.mjs` ("checks go through the transfer's proxy or Tor") |
| Redirects | aria2c, curl, yt-dlp | Through the same proxy; curl allows http and https only, aria2's `all-proxy` covers `ftp://` | Direct | `routed-fetch.test.mjs` 1 |
| Web link that serves a torrent or Metalink file | aria2c | Saved, not followed (`follow-torrent=false`) | Followed | `torrent-route.test.mjs` |
| Torrent, magnet, `.torrent` import | aria2c, BitTorrent | Refused: peer traffic cannot use a proxy or Tor. Under the Tor default a torrent is added only with an explicit direct choice (`useTor: false`, `--direct`, `/torrents/import?useTor=false`); a torrent saved with a route by an older FLUX is stopped at start | Direct | `settings.test.mjs`, `security.test.mjs` |
| Geo-restriction retry | as the transfer | A download without a route and not chosen direct may be retried once through Tor, if Tor is up | — | existing behaviour |
| Thumbnails, Media Studio, quarantine, archive extraction, `aria2c --show-files` | FFmpeg (`-protocol_whitelist file`), ffprobe, xattr, unzip, tar | Not applicable: local files only | — | code review |

Names: Tor routes use `socks5h`, so curl, the gate and (through the gate) yt-dlp and FFmpeg send the name to Tor, which resolves it. `network-routing.test.mjs` uses names that exist only inside the stand-in for Tor (`feed.flux.test`), so a lookup on this machine would fail the test. A proxy given as `socks5://` (without `h`) resolves names locally, as that scheme means; FLUX does not change it.

## Where FLUX connects on its own

A link the person chose (New download, the CLI, a paired browser) goes where it says, redirects included: they chose it, and a NAS or a router's own page is a fair thing to download from. A request FLUX makes without a person choosing that exact address is an automated source: a feed check and its redirects, every item a feed adds and every connection that item makes, the torrent search, and the extractor update's GitHub requests. A feed or an item could otherwise send FLUX to a router, a printer or another service on this Mac, from inside the network, which a browser would block (F-14 in [`SECURITY_REVIEW.md`](SECURITY_REVIEW.md)).

| Destination | Automated sources |
| --- | --- |
| This Mac (127.0.0.0/8, `::1`, `localhost`, `*.localhost`), link-local (169.254.0.0/16, fe80::/10, so the cloud metadata address too), unspecified (0.0.0.0/8, `::`), multicast and reserved (224.0.0.0/4, 240.0.0.0/4, ff00::/8) | Never, except the feed's own origin below |
| The local network: RFC 1918 (10/8, 172.16/12, 192.168/16), CGNAT (100.64/10), ULA (fc00::/7) and site-local (fec0::/10) | Only for a feed that is itself on this Mac or the local network |
| Anything else | Allowed |

- **Every form counts.** IPv4-mapped IPv6 (`::ffff:127.0.0.1`), NAT64 (`64:ff9b::a00:1`), zone ids, and numeric IPv4 (`2130706433`, `0x7f.1`, `127.1`) are read as the address they name.
- **The feed's own origin** (its scheme, host and port as the person entered them) stays allowed, so an indexer on this Mac (Jackett, Prowlarr) keeps working with its own item links. Another port, `localhost` for a feed entered as `127.0.0.1`, or another host on this Mac is refused.
- **Names are checked by what they resolve to**, before connecting: every address must be allowed, and FLUX connects to the addresses it checked (curl's `resolve` option; the gate connects itself), so a name that answers differently a second time (DNS rebinding) cannot move the connection.
- **Redirects** of FLUX's own requests are followed one at a time, each checked, at most 5 (3 for the GitHub API), `http` and `https` only.
- **Feed items** are checked when the feed adds them; one that fails is not added, and the feed check says which and why (409, with the other items added). An item that is added runs through the engine's loopback gate from its first request, the name probe included: redirects, a `.torrent` it fetches and that torrent's HTTP tracker announces are checked there (403 to the tool, the reason in the job's log), and the job ends without retrying. Its video takes only streams a proxy can carry, as with a route: RTMP, RTSP and the rest would connect around the gate. Without the gate (it cannot carry the route) the item does not start.
- **Under Tor or an HTTP proxy nothing is resolved on this Mac.** Names go to the route as they are (`socks5h`, or the proxy), so DNS does not leak; only literal addresses and `localhost` are checked, and a feed's private status is judged from its address as written. A `socks4://` or `socks5://` route, which resolves names on this Mac by definition, is checked after resolving.
- **Saved with the job.** A feed item carries its limits (`automated`, with the feed's private status and origin) in `state.json`, so they hold across a restart. The field is optional and additive in state version 6; a job without it is one the person added.

Limits:
- A download the person adds follows its redirects anywhere, as before.
- A feed torrent's BitTorrent peers, DHT and UDP trackers do not use a proxy, so the gate cannot check them. HTTP trackers and the `.torrent` file are checked.
- Through Tor or an HTTP proxy, a name that resolves to a local address on the route's far side is not seen here.
- Feed items queued by an earlier build carry no `automated` field and run as before.
- Without curl (and with no route), FLUX's own requests use Node's fetch, which checks each hop but cannot hold the connection to the checked addresses. macOS always has `/usr/bin/curl`.

## Proxy logins

### Where a login travels

| From | To | How |
| --- | --- | --- |
| New download, CLI, API | the engine | in the request body (the CLI asks for the password when the address has a user and no password, so it is not in shell history or flx's own command line) |
| engine | credential store | `flux-proxy:<uuid>`, in the owner-only `credentials.json` (0600) or, in a `--features keychain` build, the Keychain. The job keeps the address and the key (`proxyCredential`) |
| engine | aria2c | `aria2c --input-file=-`: the address, `out=`, `referer=`, `all-proxy`, `all-proxy-user`, `all-proxy-passwd` on standard input |
| engine | curl | `curl -q --config -`: `url`, `referer`, `proxy`, `proxy-user`, `noproxy` on standard input |
| engine | yt-dlp | `yt-dlp --config-locations -`: the address, `--referer`, `--proxy` and site logins on standard input. With a login or a non-HTTP route the proxy is the gate, with its own one-transfer login |
| yt-dlp | FFmpeg, its JavaScript runtime | `http_proxy` in their environment (yt-dlp's choice; measured for FFmpeg). They see only the gate's login, never the person's |
| gate | the person's proxy | the gate's own connection, from memory |

### Why standard input

| Mechanism | Who can read it | After a SIGKILL | Used |
| --- | --- | --- | --- |
| Command line | every account on the Mac (`ps -axww`) | gone | never for a login or a source address |
| Environment | the same account and root (`ps -E`) | gone | only the gate's one-transfer login, by yt-dlp's design |
| Option file, 0600 | the same account; backups and indexing | left behind | no longer; older engines' `flux-gate-*`, `flux-login-*` folders are swept |
| Standard input (pipe) | the two processes only | gone | every login and every source address |

Every tool FLUX uses reads its options from standard input: curl's `--config -`, yt-dlp's `--config-locations -` (also with `--ignore-config`; measured with yt-dlp 2026.07.04) and aria2's `--input-file=-` (measured with 1.37.0; per-address options `out`, `referer` and the proxy options apply there, `-o` on the command line does not). In yt-dlp's standard input the address is the last, quoted argument. `--` cannot mark it there: yt-dlp then reads the command line's own options as addresses (measured), so FLUX refuses an address that starts with `-` instead; every address it passes starts with a scheme or `ytsearch`. FFmpeg cannot be given a proxy by FLUX at all: yt-dlp starts it and puts its own proxy in FFmpeg's environment. That is why a media download with a login goes through the gate: an isolated, authenticated proxy bridge on loopback whose login is random per transfer, accepted only while that transfer runs, and opens nothing but that transfer's route. The person's login stays in the engine.

Logins go nowhere else: no option file, no temporary file. A browser session's cookies (the only private file a transfer writes) go in `$TMPDIR/flux-run-<pid>-<random>` (0700), removed when the engine exits; the next engine removes one whose process is gone, and older engines' `flux-gate-`, `flux-login-` and `flux-session-` folders once they are a day old. Folders of a running engine, links and other accounts' folders are never touched.

The engine's API token and the app's login channel (`FLUX_TOKEN`, `FLUX_VAULT_SOCKET`, and the `KELEX_` forms) are removed from every network tool's environment.

### State version 6

`state.json` version 6 stores a job's `proxy` as the address only (`scheme://host:port`) and its login under `proxyCredential`. At load, a login in an older file moves to the credential store; two jobs with the same proxy and login share one key. The job keeps the login until the store has saved it, so a store that cannot save loses nothing: the login stays in `state.json` (and out of the API and the socket), and FLUX tries again at the next start. After the first save, `state.json.bak` is rewritten, since the copy made at load still held the logins. A stored login goes with the last job that names it, and keys no job names are removed at start. Tor jobs store the Tor address; `FLUX_TOR_PROXY` supplies any Tor login. Jobs saved with the old Tor default (`socks5://127.0.0.1:9050`) move to the current Tor address, as before. A malformed proxy keeps nothing before its last `@`.

A version 5 engine given a version 6 file (from reading the code, not tested) keeps every job field, `proxyCredential` included, but sends no proxy login, so a proxy that needs one answers 407 and nothing goes around it. Its Settings would list the stored proxy logins as site logins named `flux-proxy:…`. Back on version 6, the jobs find their logins again.

`rss.json` version 2 adds a feed's optional `useTor`. Version 1 files load unchanged; their feeds follow the Tor default.

Download again keeps a stored login by sending `proxyCredential` with the job's proxy address. Only full-control callers (the app, the CLI) may name one, and only with the address of a job that uses it.

## Leak audit

Synthetic login `fluxtest:not-a-real-secret`. `credential-leaks.test.mjs` looks for the password, its URL-encoded form, `fluxtest:`, its Basic form and the gate login pattern (`flux-<18 hex>:<48 hex>`); the other tests look for the password.

| Channel | Before | Fix | Test |
| --- | --- | --- | --- |
| aria2c command line | `--all-proxy=http://user:pass@…` for a proxy outside the gate; the source address (which can carry a login, a passkey or a signed token) | Proxy, login and address on standard input | `credential-leaks.test.mjs` 1 (stand-in records argv), 3 (real aria2c read with `ps -ww`) |
| curl command line | `--proxy http://user:pass@…`; the address | `--config -` | same, 1 and 3 |
| yt-dlp command line | `--proxy` with the login for a plain HTTP proxy; the address | `--config-locations -`; the gate for any login | same, 1 and 3 |
| FFmpeg command line | Documented as carrying the gate login. Measured: yt-dlp passes the proxy in FFmpeg's environment, not its arguments. FFmpeg's arguments carry `-headers` and the media address | Nothing of the proxy is on it (checked); the media address is yt-dlp's choice and stays (see below) | same, 3 |
| ffprobe | not started with a network source by FLUX | — | — |
| `flx download --proxy` | the password on flx's own command line and in shell history | asks for it when the address has a user and no password; warns when it is inline | manual (`proxyWithLogin`) |
| Tool environment | yt-dlp's environment for FFmpeg and its JavaScript runtime held the person's login when the route was a plain HTTP proxy with a login; every tool inherited `FLUX_TOKEN` | gate for any login; engine secrets removed | `credential-leaks.test.mjs` 1, 3 (`ps -E`); `privacy-units.test.mjs` |
| Engine log (stdout, `engine.log`) | feed and item URLs with passkeys; tool messages | every line passes `redactText` (URL logins, gate logins, Basic credentials, the stored logins); feed and item URLs logged without query | `credential-leaks.test.mjs` 1, `network-routing.test.mjs` 1 |
| Job log (Copy activity log, `flx logs`) | tool output as it came | redacted when kept | `credential-leaks.test.mjs` 1 |
| Stored and shown errors | tool messages could repeat a proxy URL | redacted before they are kept | `credential-leaks.test.mjs` 1 |
| API error replies | any message | every reply with status 400 or above is redacted | `credential-leaks.test.mjs` 1 |
| CLI `--debug` | hid `password` and `token` fields | also URL logins, in requests and replies | `privacy-units.test.mjs` |
| Crash output (what the app copies to `engine.log`) | `console.error(err)` | uncaught exceptions and rejections are printed redacted, exit 1 | `privacy-units.test.mjs` |
| API answers and WebSocket messages | the job's `proxy` with its login | the address only | `credential-leaks.test.mjs` 1 |
| `state.json`, `state.json.bak` | `proxy` with its login | version 6 | `state-v6.test.mjs` 1, `credential-leaks.test.mjs` 1 |
| Temporary files | `flux-gate-*` (gate logins) and `flux-login-*` (site logins) option files, left by a SIGKILL | no login is written; the leftovers are swept | `credential-leaks.test.mjs` 2, `privacy-units.test.mjs` |
| Credential store | — | holds the logins, 0600; proxy logins are not listed as site logins | `credential-leaks.test.mjs` 1, `state-v6.test.mjs` 1 |

What `ps` showed during the real run (`credential-leaks.test.mjs` 3, scratch paths shortened):

```
aria2c --no-conf=true --stop-with-process=<pid> … -d <scratch>/downloads/General -x 4 -s 4 --min-split-size=20M --follow-torrent=false --follow-metalink=false --input-file=-
curl -q --location --fail --silent --show-error --proto =http,https --proto-redir =http,https … --output <scratch>/downloads/General/curl.bin.part --config - --continue-at -
Python …/yt-dlp --ignore-config --no-playlist --config-locations - --no-simulate --newline --progress …
ffmpeg -y -loglevel quiet -hide_banner -headers User-Agent: … -i http://127.0.0.1:<port>/live.m3u8 -c copy -f mpegts file:…
```

FFmpeg's environment held `http_proxy=http://flux-<18 hex>:<48 hex>@127.0.0.1:<gate>`, the gate's login, and no part of the person's.

## Limits that remain

- FFmpeg's command line carries the media address and, for sites that set them, `-headers` and `-cookies` (yt-dlp builds it). Any account can read them with `ps` while FFmpeg runs. A signed media address or a site cookie is exposed that way; proxy logins are not. Fixing it needs yt-dlp to pass them another way.
- FFmpeg and yt-dlp's JavaScript runtime have the gate's login in their environment, readable by the same account (`ps -E`) while the transfer runs. It opens only that transfer's route, through the engine, until the transfer ends.
- The desktop app creates `engine.log` with default permissions and does not rotate it (F-13). The engine keeps logins out of it; the file mode is a Rust change.
- Where FLUX connects on its own: see the limits in the next section.
- A state file that could not be parsed is set aside as `state.json.corrupt-<time>` as it was; an older one can still hold logins.
- Environment proxy variables: see the routing policy above.
- Without curl, a request that needs a route is refused; macOS always has `/usr/bin/curl`.

## In the interface

- **New download: a direct connection for a torrent is a decision for that one transfer.** With Tor on for new downloads, a torrent or magnet link, or a `.torrent` file, shows why Tor cannot carry it: peers and trackers would see the public IP address. Add stays disabled until "Connect directly for this torrent" is chosen. Add then asks for confirmation ("Connect directly?") with Back focused, and nothing is sent before it is confirmed. Only then does FLUX send `useTor: false` (or `&useTor=false` on `/torrents/import`). Changing the link, the type or the file clears the choice. The Tor setting itself never changes (`newDownloadModel.ts` `torrentRoute`, `useAddDownload.ts`, `NewDownload.tsx`). With Tor off, torrents run direct as before, and the dialog says that peers and trackers see the IP address.
- **The inspector names the route a transfer was given:** Tor, the proxy's kind and address (never its login), or Direct. A torrent reads "Direct · peers and trackers see your IP address" (`transferStatus.ts` `routeLabel`).
- **Download again** sends a torrent without a route, so with Tor on the engine refuses it and asks for the choice in New download. With Tor off it runs direct. A proxy download sends its stored login's key (`proxyCredential`), so the same proxy and login are used. An imported `.torrent` is restarted in place, keeping the decision made for that transfer, as Retry does.
- **A paired browser cannot opt out of the Tor default.** With Tor on, `useTor: false` from FLUX Capture (the capture scope) is refused with "A direct connection for this download can be chosen only in FLUX itself" (`routes/downloads.ts`, `torrent-direct.test.mjs`). Its torrent and magnet links are refused with the engine's reason, and the direct choice is made in FLUX.
- **Retries keep the route:** an automatic retry, Retry, resume at launch and network rechecks use the route the transfer was given. A direct torrent stays direct, and a Tor download stays on Tor (`torrent-direct.test.mjs`, `network.test.mjs`).
- Settings › Privacy: the Tor default's note says that feed checks, the torrent search, source lookups and the extractor update go through Tor too and are refused with the reason when it is down, and that a torrent starts only after a direct connection is chosen and confirmed for it in New download. "Check for updates" shows the engine's own sentence when it answers 409 or 502 (`refusal.ts`).
