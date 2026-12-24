# Total download limit

**Status (2026-12-24):** implemented behind a setting that is off by default. With it on, one download limit is shared by every web download (aria2, curl and yt-dlp), and running transfers follow a change at once. Torrents count toward the total but are not held to a share of it: each is still limited on its own. Off, FLUX behaves exactly as before: the limit applies to each transfer when it starts or resumes.

Code: `backend/src/services/bandwidth.ts` (the gate), `transfer.ts` (tool options), `download-manager.ts` (leases, torrent reservation, messages), `utils/settings.ts` (`totalLimit`), `routes/system.ts`, `cli/commands/limit.ts`, `frontend/src/SettingsPage.tsx`. Tests: `backend/test/bandwidth.test.mjs`.

## The problem

Each tool takes a rate when it starts: `aria2c --max-download-limit`, `curl --limit-rate`, `yt-dlp --limit-rate`. Before this change the engine passed the same limit to every transfer, so three transfers at "5M" could receive 15 MB/s, and a new limit reached running transfers only when they were paused and resumed. The CLI wording was corrected to say so in `a914c96`. A genuine total needs one place that sees every transfer's bytes and can slow any of them down while it runs.

## Options considered

| Option | What it covers | Why it was or was not chosen |
| --- | --- | --- |
| **A. Coordinated per-tool limits.** A scheduler splits the total and sets each tool's own limit, again whenever transfers start or finish. | aria2 live (through RPC); curl and yt-dlp only when they start | curl and yt-dlp cannot change their rate while running. Rebalancing them means restarting them, and for yt-dlp a restart repeats extraction (seconds, and on YouTube a fresh signature challenge). Between restarts the shares can add up to more than the total, for example when a new transfer starts and the running curl transfers cannot be slowed. Live control of aria2 needs `--enable-rpc`, which changes its lifecycle (below). Not reliable across types. |
| **B. One shared aria2 daemon** with `max-overall-download-limit`. | aria2 transfers (HTTP and BitTorrent) only | Precise for what it covers, but curl and yt-dlp are outside it. It also rewrites the engine's aria2 handling: progress by RPC polling instead of console lines; `load-cookies` is a global aria2 option, so per-transfer browser sessions would need rewriting as headers; and one daemon crash stops every transfer. Large risk for partial coverage. |
| **C. A loopback throttling gate (chosen).** Every web transfer's tool uses a small HTTP proxy inside the engine. The proxy meters the bytes coming in and holds connections back when a transfer is over its share. | Every HTTP and HTTPS transfer of every tool, including transfers that use Tor or their own proxy | One mechanism for all tools. Changes apply instantly, and unused bandwidth moves between transfers. HTTPS stays end to end (CONNECT tunnels). BitTorrent peer traffic does not use HTTP proxies, so torrents need something else. |
| D. Operating-system shaping (pf/dummynet, Network Link Conditioner) | Everything | Needs administrator rights and changes system settings, which FLUX must not do. |
| E. A socket shim injected into the tools (`DYLD_INSERT_LIBRARIES`) | Everything the shim hooks | Blocked by System Integrity Protection and the hardened runtime on macOS, and fragile across tool versions. |

## Design

### The gate

- A `net` server on `127.0.0.1` at a random port. It starts when the first transfer asks for a lease, not when the engine starts. Its socket and timer are `unref`'d, and it ends with the engine.
- **Leases.** Each transfer gets a lease with a random login: user `flux-` plus 18 hex digits, password 48 hex digits (192 bits). Passwords are compared in constant time. Anything without a valid login gets `407` and never reaches the source. A finished transfer's login stops working at once. At most 64 connections per transfer.
- **Requests.**
  - `CONNECT host:port` tunnels carry all HTTPS traffic. They also carry plain HTTP from aria2 (`proxy-method=tunnel`) and curl (`proxytunnel`), unless the transfer's own proxy is an HTTP proxy (below). The gate never sees inside a tunnel.
  - **Plain-HTTP requests in absolute form** (`GET http://…`) come from yt-dlp always, and from aria2 and curl when the transfer's own proxy is an HTTP proxy. **One request per connection is enforced:**
    - The gate passes on the request head and the body its `Content-Length` declares. Any byte after that would be a second request, possibly for another host, so it closes both sides.
    - Two requests sent at once (pipelining) get `400`. A chunked request body gets `411`, because the gate would have to parse it to know where it ends.
    - The response head loses `Connection`, `Keep-Alive` and `Proxy-Connection` and gains `Connection: close`, so tools open a new connection for the next request.
    
    So a server that keeps its connection open never receives a request, or cookies, meant for another host, even from a tool that pools connections by proxy (yt-dlp's urllib3). Requests to the source itself, directly or through SOCKS, are rewritten to origin form without the gate's `Proxy-Authorization`.
  - `ftp://` in absolute form goes only to an HTTP upstream proxy, as it did before the gate; otherwise it gets `501`. aria2 sends a redirect to `ftp://` through the gate, as a tunnel or to the HTTP upstream (see Tools), and curl refuses such a redirect (`--proto-redir =http,https`).
- **Chaining.** A transfer that has its own proxy is reached through it, so names still resolve where they did before:
  - **HTTP proxies:** tunnels by `CONNECT`, and plain HTTP as an ordinary proxy request (absolute form, unchanged), each with the proxy's own login if it has one. Many HTTP proxies allow `CONNECT` only to port 443 (stock Squid does), so tunnelling plain HTTP through them would fail. Without the gate, the tools sent plain HTTP to them as proxy requests too.
  - `socks5` by address, resolved locally as before;
  - `socks5h` by name, resolved by the proxy (Tor, so no lookup leaves it).
  
  SOCKS5 sends names, users and passwords with a one-byte length (RFC 1928, RFC 1929). A SOCKS login over 255 bytes is not chained, and a name over 255 bytes is refused with `502`, rather than sending a corrupted request. An HTTP proxy without a port is taken as port 80, as aria2 and yt-dlp take it; curl alone assumes 1080. HTTPS proxies and SOCKS4 are not chained. Such a transfer runs as before, with its own per-transfer limit, and its log says so.
- **Timeouts.** TCP connections time out after 15 s. Reaching the source through a proxy, handshake included, may take at most 120 s, because Tor answers a SOCKS request only once it has a circuit, and gives up after 2 minutes itself. A tool that disconnects during the handshake frees its connection slot, and the socket to the proxy is closed at once. So is a pending socket when its transfer ends.
- **Holding back.** Each transfer has a token bucket. Its capacity is 100 ms of its share, and at least 32 KiB. Every chunk read from the source spends tokens. When the bucket goes negative, the transfer's source sockets are paused (`socket.pause()`, so TCP flow control slows the sender) and resumed once the debt is repaid. Only downloads are held back.
- **Sharing.** Shares are recomputed every 200 ms, and on every new connection or limit change, by max-min water-filling over the active transfers:
  - a transfer that ran out of budget, or is paused, may use any amount;
  - any other transfer gets 1.5 times what it used, with a floor of 2 % of the limit;
  - anything left over is spread over all active transfers.
  
  The active shares never add up to more than the budget. A transfer whose source is slower than its share therefore gives the difference to the others.
- **Torrents.** Every second the engine adds up what downloading torrents receive, from aria2's own readout, and passes it to `setReserved`. The web downloads' budget is the limit minus that amount, never below the 2 % floor. Their connections stay open.

### Tools

| Tool | Through the gate |
| --- | --- |
| aria2c (web) | `--conf-path=<file>` replaces `--no-conf=true`: an explicit config path still keeps `~/.aria2/aria2.conf` out. The file sets:<br>• `all-proxy`, `all-proxy-user` and `all-proxy-passwd`, which also cover `ftp://`, where a source can redirect a transfer;<br>• `proxy-method=tunnel`, or `get` when the transfer's own proxy is an HTTP proxy;<br>• `follow-torrent=false` and `follow-metalink=false`.<br>No `--all-proxy` and no `--max-download-limit` on the command line. |
| curl | `-q` (still first), then `--config <file>` with `proxy`, `proxy-user`, `noproxy = ""`, and `proxytunnel` unless the transfer's own proxy is an HTTP proxy. No `--limit-rate`. |
| yt-dlp | `--config-locations <file>` holding `--proxy http://user:pass@127.0.0.1:port`. The transfer's own proxy is left to the gate. No `--limit-rate`; fast mode may use 8 fragments, since the gate holds the total. |

**One change while the total is on:** aria2 saves a torrent or Metalink file that a web download fetches, rather than following it. Following it would start transfers the gate cannot see: BitTorrent peers never use an HTTP proxy, and aria2 listens for them on every interface. This was checked on 2026-12-24: with aria2's defaults, a web download served as `application/x-bittorrent`, with no `.torrent` suffix, turned into a BitTorrent download that announced to the tracker and listened for peers. With the total off, the engine follows such files only for a web download without a proxy or Tor (see Known limits).

The files are mode 0600, in a 0700 `mkdtemp` folder that is removed when the transfer call ends, so the login is not visible in `ps`. One exception: if yt-dlp hands a stream to FFmpeg as the downloader, it passes the proxy URL to FFmpeg's `-http_proxy`, so the login appears in FFmpeg's command line while that transfer runs. The login only opens the engine's own loopback gate for that transfer.

### Setting, state, API, CLI and app

- `settings.totalLimit` (boolean, default `false`), saved with the queue. **State version 4**; version 3 and older files load with it off, which is how they behaved. A newer engine's file loads in an older 3.0 engine with the field dropped (it logs that the file came from a newer FLUX).
- `FLUX_TOTAL_LIMIT` (or `KELEX_TOTAL_LIMIT`) fixes it either way; the app then shows it read-only. `0` turns the feature off for an installation.
- `POST /system/settings {"totalLimit": true}`; `/system/config` reports it. `POST /system/speed-limit` (and `limit` in settings) applies to the gate at once. The message says whether the limit is per transfer or total.
- `flx limit 5M --total` or `--each` chooses the scope as well as the value; `flx limit 5M` keeps the current scope. The REPL takes the same flags.
- Settings → Speed: **Download limit applies to: Each transfer / All web downloads together**, and the limit field is labelled **Total download limit** when the total is on. Older engines that do not report the setting show neither.
- A change of scope applies to transfers that start or resume afterwards. A change of the limit itself reaches running transfers that share the total at once.
- With the setting on, every web transfer takes a lease even when no limit is set. That is what lets a limit set later reach transfers already running, but it also means the gate is in the path of every web transfer while the setting is on.

## Coverage

| Transfer | Tool | Counted in the total | Held to a share of it | A new limit reaches it |
| --- | --- | --- | --- | --- |
| HTTP/HTTPS file, segmented | aria2c | Yes | Yes | At once |
| HTTP/HTTPS file, one connection (no usable HEAD, a SOCKS or Tor route, or a curl partial to resume) | curl | Yes | Yes | At once |
| Video and stream pages, HLS and DASH (yt-dlp's own downloader) | yt-dlp | Yes | Yes | At once |
| Streams yt-dlp hands to FFmpeg as the downloader | FFmpeg through yt-dlp | Should be: yt-dlp passes the proxy on. **Not measured** | Not measured | Not measured |
| Transfers through Tor, or through the person's own HTTP or SOCKS5 proxy | curl, yt-dlp or aria2 | Yes, chained | Yes | At once |
| Transfers through an HTTPS proxy or SOCKS4, or a SOCKS login over 255 bytes | as before | No (limited on their own; logged) | No | When it starts |
| A source that redirects to `ftp://` | aria2 | Yes: through the gate, or to the transfer's HTTP proxy (tested) | Yes | At once |
| | curl | Refused (`--proto-redir`) | — | — |
| | yt-dlp | Not tested | Not tested | Not tested |
| A web download whose response is a torrent or Metalink file | aria2 | The file is saved, not followed | Yes | At once |
| Torrents and magnets | aria2 BitTorrent | Yes: web downloads get what they leave | **No.** Each is limited to the limit (or its own torrent limit) on its own, so several torrents together can exceed the total | When it starts |
| File transfers when neither curl nor aria2 is installed | Node `fetch` | Refused with a limit, as before | — | — |
| Small requests before a transfer: the HEAD for the file name, video inspection, extractor updates, thumbnails | curl, yt-dlp, FFmpeg | No | No | — |
| Media Studio exports | FFmpeg, local files | Not network traffic | — | — |

## Torrents: why they are not held to a share yet

A gate cannot see BitTorrent peer traffic, so live control would have to come from aria2 itself:
- an aria2 per torrent, started with `--enable-rpc --rpc-listen-all=false --rpc-secret=<random>` on a random loopback port;
- its share applied with `aria2.changeOption(gid, {"max-download-limit": …})`.

This was tried against a local tracker and seed, with a 96 MiB torrent, aria2 1.37.0, on 2026-12-24 (load average 17 to 27 from other work on the machine):
- `changeOption` takes effect while the torrent runs. The console readout still prints in RPC mode.
- **aria2's BitTorrent limiter is bursty.**

  | Limit | First 2 s after the change | Next 5 s |
  | --- | --- | --- |
  | 1 MiB/s | 1.65 | 1.00 |
  | 2 MiB/s | 4.93 | 1.03 |
  | 4 MiB/s | 9.57 | 2.37 |

  Over each 7-second window that averages 1.19, 2.14 and 4.43 MiB/s. A second run of the same script received nothing, because the seed was still checking its file. So only one run is usable.
- **With RPC on, aria2 does not exit when the torrent completes** (`status: complete`, `seed-time=0`). The engine would have to poll `aria2.tellStatus`, shut aria2 down itself, and map `errorCode` and `errorMessage` onto today's exit-code handling. That includes code 7 for `--bt-stop-timeout`, which frees a dead magnet's slot.

So holding torrents to a share means rewriting the torrent lifecycle (seeding, magnet metadata, stop timeouts, restart), and the result would be accurate only over several seconds. It is designed below and left for a later change.

**Design for later:**
- Torrent transfers in total mode run aria2 with RPC as above, plus `--stop-with-process`. The engine reads the gid from the readout or `tellActive`, polls `tellStatus` once a second, calls `aria2.shutdown` on `complete`, `error` or `removed`, and turns `errorCode`/`errorMessage` into the current errors.
- The gate gains *external flows*. They have no sockets; their rate comes from aria2's readout, and a flow counts as wanting more when it runs at 90 % or more of its share. The allocator treats them like web transfers, and applies their shares with `changeOption` at most once a second, skipping changes under 10 %. That replaces `setReserved`.
- Expect up to about twice the share for a second or two after a change, from aria2's limiter.

## Security

- The gate listens on loopback only, whatever `HOST` is. Without a lease's login it answers `407` and opens nothing.
- **It is not an open proxy for web pages.** A browser page cannot send `CONNECT`, or `Proxy-Authorization` for another origin. A plain request from a page has no login.
- Lease logins are random and short-lived, compared in constant time, and kept off command lines (except in the FFmpeg case above). They grant nothing but the engine's own outbound connections for that one transfer, which the tool could make directly anyway. So the server-side request forgery (SSRF) surface does not change.
- **HTTPS is not intercepted.** Certificates are checked by the tools, end to end, as before (`backend/test/transfers.test.mjs` still checks that an untrusted certificate is refused).
- **Tor:** `socks5h` routes keep names unresolved, so lookups stay inside Tor. A routed transfer's traffic still leaves only through its proxy.
- **One request per plain-HTTP connection**, enforced as described under Requests. A server cannot receive a request meant for another host, or answer one in that host's name.
- **No way around the gate by protocol.** aria2's `all-proxy` covers `ftp://` redirects, and torrents and Metalink files are not followed. Before this was fixed, a redirect to `ftp://` went straight out, skipping both the total and the transfer's own proxy.
- **Stalled proxies** cannot hold connection slots or sockets, because of the handshake timeout and the tracking of pending sockets.
- Folder and file modes: 0700 and 0600 for the option files, which are removed after each transfer. The engine stops the gate when it shuts down.
- **After a crash** (SIGKILL), option folders (`flux-gate-*`) stay in the temporary folder. They are not swept at start, because that folder is shared by every FLUX engine of the account, including one that may be running, so a sweep could remove a live engine's files. A stale file's login is dead: the gate that knew it lived only in the stopped engine's memory, and a new gate makes new random logins.

## Accuracy and known limits

- **Where it is measured.** The gate meters bytes as they leave the kernel's socket buffers. The tool totals below come from the tools' own counters (aria2's readout, curl's file size, yt-dlp's progress) as the engine reports them. The wire totals come from the fixture server's sent bytes.
- **The first burst.** When a connection opens, the kernel accepts data into its receive buffer before the gate reads anything. In the tool experiment, the first second at a 6 MiB/s total showed 26.6 MiB/s sent. After that, each second was 5.6 to 7.4 MiB/s. The burst is bounded by the receive buffers of the connections that open. A user-space proxy cannot shrink it, because Node does not expose `SO_RCVBUF` for TCP sockets.
- **HTTPS overhead.** The gate counts TLS records, so payload totals for HTTPS sit slightly under the limit.
- **Headroom.** A slow transfer keeps 1.5 times its use, so a few percent of the total can go unused next to it: 5.76 of 6 MiB/s in the slow-plus-two-fast test.
- **Upload.** Only downloads are held back. Torrent upload keeps its own limit.
- **Wire versus tools.** Over 10-second windows the fixture sent 2 to 15 % more than the limit, while the tools' own totals stayed within about 3 %. Every new connection gets a kernel-buffer burst before the gate reads from it, and aria2 opens and replaces connections as segments finish. Over longer windows the two converge, because the buffers are finite.
- **CPU.** Relaying costs the engine about 1.1 CPU-seconds per GiB (measured above), but only while the total is on.
- **Starting the gate** costs one loopback listener and a 200 ms timer while any transfer holds a lease.
- **One request per connection.** Through an HTTP upstream proxy, aria2's and curl's plain-HTTP requests each open a new connection to the proxy. With the setting off, they could keep one open.
- **With the total off**, a web download whose response is a torrent file is followed into BitTorrent only when the transfer has no route. With its own proxy or Tor, aria2 saves the file instead and the job says why ([`NETWORK_RECOVERY.md`](NETWORK_RECOVERY.md#torrents-behind-a-route), 2026-12-24).

## Measurements

All on the development Mac (10 cores, macOS 26.5), aria2 1.37.0, curl 8.7.1, yt-dlp 2026.07.04, Node 22. The engine was built from this branch and served by a local fixture on 127.0.0.1. Other agents were building and testing on the machine at the same time, so the load average is given with each set. Each scenario was run three times, each time with a fresh engine and scratch home. The per-second figures are measured after a warm-up of 2 to 3 s.

Mixes: 1 = aria2; 3 = aria2 + curl + yt-dlp; 6 = 2 × aria2 + 2 × curl + 2 × yt-dlp. All transfers were confirmed still downloading at the end of each window.

### Holding the total (limit 8 MiB/s, engine on, 10 s windows)

"Tools" is the sum of the tools' own counters per second, as the engine reports them: mean, then standard deviation in brackets. "Wire" is what the fixture sent. All figures are MiB/s.

| Transfers | Run 1 tools (wire) | Run 2 tools (wire) | Run 3 tools (wire) | Load average |
| --- | --- | --- | --- | --- |
| 1 (aria2) | 7.87 [0.05] (8.61) | 7.89 [0.02] (8.44) | 7.91 [0.04] (9.19) | 24–25 |
| 3 (aria2, curl, yt-dlp) | 7.95 [0.05] (8.38) | 8.10 [0.84] (8.39) | 8.22 [0.88] (8.27) | 19–25 |
| 6 (2 × aria2, 2 × curl, 2 × yt-dlp) | 7.75 [0.87] (8.18) | 7.96 [1.91] (8.35) | 7.87 [0.99] (8.16) | 24–49 |

Every per-transfer share came out even. For example, at the end of one 6-transfer run the transfers had received 14, 14, 17, 17, 16 and 16 MiB.

### Baseline: the same limit per transfer (setting off)

| Transfers | Run 1 | Run 2 | Run 3 | Load average |
| --- | --- | --- | --- | --- |
| 1 (aria2) | 7.25 [2.57] (7.51) | 7.27 [2.58] (7.34) | 7.38 [2.64] (8.61) | 34–41 |
| 3 (aria2, curl, yt-dlp) | 23.43 [2.67] (22.38) | 23.25 [2.63] (23.46) | 23.17 [2.60] (24.31) | 16–20 |

Per transfer, as designed: three transfers receive about three times the limit. aria2's own limiter is uneven second to second; the single-transfer runs had seconds at 0 and seconds above 8.

### Changing the limit while three transfers run (aria2, curl, yt-dlp)

Starting at 8 MiB/s, the limit is lowered to 3 and then raised to 12. "Settled" is the seconds until each later per-second tool total is within 10 % of the new limit.

| Change | Run 1 | Run 2 | Run 3 |
| --- | --- | --- | --- |
| 8 → 3 MiB/s: settled in, then mean of the last 5 s | 5 s; 3.09 [0.22] (wire 3.22) | 8 s; 3.21 [1.14] (wire 3.12) | 5 s; 3.25 [0.47] (wire 3.31) |
| 3 → 12 MiB/s | 3 s; 11.95 [0.02] (wire 12.61) | 3 s; 11.95 [0.03] (wire 12.53) | 3 s; 11.96 [0.00] (wire 12.66) |

The gate applies a change within one allocation (200 ms). The rest of the delay is in the readings. The tools report about once a second, and data already in socket buffers still arrives. In run 2 the per-second tool readings alternated between 2.0 and 4.7 while the wire stayed at 3.1, which looks like reports straddling sample boundaries.

### Transfers joining and finishing (limit 6 MiB/s)

Two long transfers (aria2, curl) run. Then a short aria2 and a short yt-dlp transfer (24 and 25 MiB) join and finish.

| Phase | Run 1 | Run 2 | Run 3 |
| --- | --- | --- | --- |
| 2 running | 5.97 [0.02] | 5.94 [0.04] | 5.97 [0.03] |
| 4 running | 5.80 [0.24] (wire 8.41) | 5.95 [0.31] (wire 8.78) | 6.07 [0.20] (wire 7.45) |
| Back to 2 | 5.97 [0.01] | 5.98 [0.01] | 5.98 [0.00] |

On the wire, a joining transfer's new connections bring a burst. The tools still receive the total.

### Gate-level tests (`backend/test/bandwidth.test.mjs`, client-side counts over 3 s)

- Three transfers, a 4 MiB/s total: 1.33 + 1.33 + 1.33 = 4.00.
- One source capped at 0.5 MiB/s plus two fast ones, a 6 MiB/s total: 0.52 + 2.62 + 2.62. The fast ones each get more than a third.
- Lowered live to 1.5 MiB/s: 1.50.
- 3 of 4 MiB/s reported as taken by torrents: the web transfers get 1.00.
- Engine with aria2, aria2 and curl at a 3 MiB/s total: 3.00.

### Cost with no limit (3 transfers: aria2, aria2, curl; 2 GiB sources)

| | Run 1 | Run 2 | Run 3 |
| --- | --- | --- | --- |
| Direct: MiB/s (engine CPU s per GiB) | 451 (0.005) | 436 (0.005) | 457 (0.004) |
| Through the gate | 494 (1.03) | 511 (1.12) | 387 (1.10) |

Load average was 8 to 11 for these runs. Throughput did not drop measurably (the fixture and disk are the limits here). The gate costs the engine about 1.1 CPU-seconds per GiB relayed: roughly 12 % of one core at 1 Gbit/s (119 MiB/s). This cost applies only while the total is on.

Earlier, separate runs of the same scenarios (load 23 to 48) gave the same picture. A per-transfer baseline in which curl's 64 MiB source finished inside the window was discarded and run again with larger sources.

### After the review fixes (2026-12-24)

The same harness was run on the fixed build, at a limit of 8 MiB/s, with 10 s windows, and the same mixes as above. The disk was nearly full, so sources were capped at 40–45 MiB, against 300–500 MiB above. They were still downloading at the end of every window. Load average 8–15, on a shared machine. Figures are MiB/s, tools [sd] (wire).

| Transfers | Run 1 | Run 2 | Run 3 |
| --- | --- | --- | --- |
| 3 (aria2, curl, yt-dlp) | 7.94 [0.21] (10.05) | 7.99 [0.04] (10.14) | 7.92 [0.21] (10.15) |
| 6 (2 of each) | 7.67 [0.55] (10.48) | 7.73 [0.55] (10.55) | 7.67 [0.60] (10.45) |

The tools still hold the total. With these smaller sources, the source sends about 2 MiB/s more than the tools receive. To find out why, the code from before the fixes (4f7fbd7) and the fixed code were run alternately on the same 40 MiB sources (3 transfers):

| Build | Tools | Wire |
| --- | --- | --- |
| Before the fixes | 7.98, 7.93 | 10.14, 10.00 |
| Fixed | 7.92, 7.99 | 10.14, 9.99 |

The two builds are the same. The extra wire comes from the smaller sources: aria2's segments are shorter, so it closes and opens connections more often, and each closed connection throws away what its socket buffers held. The cost-with-no-limit runs were not repeated, because their 2 GiB sources were over the disk budget.

## Review of the first version (2026-12-24)

An independent review of 3f3d750 raised six points. Each was checked against the code and with a fixture before it was fixed. Every new or changed test below fails on 4f7fbd7 and passes on the fix.

| Finding | Result | Test |
| --- | --- | --- |
| A redirect to `ftp://` skips the gate and the transfer's proxy | Confirmed: with the old options, aria2 connected straight to the ftp listener (2 connections). Fixed with `all-proxy`. Also found and fixed: aria2 followed a web download that was a torrent into BitTorrent | `a redirect to ftp:// goes to the transfer's proxy…`, `a web download of a torrent file saves the file…` |
| A plain-HTTP connection kept open passes later requests to the first host | Confirmed in the code: `client.pipe(upstream)` after the first head. Fixed: one request per connection, enforced | `a plain HTTP connection carries one request…` |
| HTTP proxies always get `CONNECT`, even to port 80 | Confirmed: through a proxy that allows `CONNECT` only to 443, aria2 and then curl got `502` (`curl: (22)`). Fixed: plain HTTP goes as a proxy request. Taking a lease only when a limit is set was not adopted: a limit set later would then not reach running transfers | `plain HTTP downloads work through a proxy that allows CONNECT only to port 443`, updated `a transfer that uses its own proxy…` |
| SOCKS lengths over 255 bytes wrap | Confirmed: `parseUpstream` accepted a 256-byte login. Fixed | `SOCKS names and logins longer than 255 bytes…` |
| No handshake timeout; a stalled upstream keeps its slot and socket | Confirmed: no answer within 5 s, and the slot was kept. Fixed: 120 s limit, pending sockets tracked | `a proxy that never answers…` |
| `stop()` not called at shutdown; option folders survive SIGKILL; port 80 versus curl's 1080 | `stop()` is now called from `shutdown()`. The folders are confirmed but not swept, for the reason given under Security. Ports confirmed by running each tool: curl tried 1080, aria2 and yt-dlp tried 80; 80 is kept | — |

## Turning it on and off

- App: Settings → Speed → Download limit applies to → **All web downloads together** (or **Each transfer**).
- CLI: `flx limit 5M --total`, or `flx limit 5M --each`.
- API: `POST /api/v1/system/settings {"totalLimit": true}`.
- For an installation: `FLUX_TOTAL_LIMIT=1` (or `0` to keep it off whatever is saved).

Turning it off returns to per-transfer limits for transfers that start or resume afterwards. Nothing else is stored, so it is fully reversible.
