# Network outage recovery, resume at launch, and torrents behind a route

**Status (2026-12-24):** implemented. A transfer that loses its network now waits for it, with bounded retry, instead of failing after about 15 seconds. Transfers that were running when FLUX quit can resume at launch (off by default). A web download that goes through a proxy or Tor is never turned into BitTorrent, and a media download through one never hands a stream to a tool that would leave it.

Code:
- `backend/src/utils/network-failure.ts`: the classification.
- `backend/src/services/download-manager.ts`: the waiting state, backoff, bound, queue place and resume at launch.
- `backend/src/services/bandwidth.ts`: the gate's failure reason.
- `backend/src/services/transfer.ts`: aria2 options, torrent detection.
- `backend/src/utils/settings.ts`: `networkWait`, `resumeOnLaunch`.
- `frontend/src/transferStatus.ts`, `diagnosis.ts`, `SettingsPage.tsx`, `settingsModel.ts`.

Tests:
- `backend/test/network.test.mjs`
- `backend/test/launch.test.mjs`
- `backend/test/torrent-route.test.mjs`
- `backend/test/media-route.test.mjs`, `resume-integrity.test.mjs`
- `frontend/test/transferStatus.test.ts`, `settingsModel.test.ts`, `diagnosis.test.ts`

## The problem

The engine retried a failed transfer `maxRetries` times (3 by default, 2, 4 and 8 seconds apart), then marked it failed. Nothing resumed it when the network came back, so an outage longer than about 15 seconds failed every running transfer. Each then needed Retry. This was seen in the packaged app ([`../verification/NATIVE_DESKTOP.md`](../verification/NATIVE_DESKTOP.md)).

## Which failures count

`networkFailure(message)` reads the message the engine already keeps (`error`): curl's `curl: (N)` line, aria2's `errorCode=` lines, yt-dlp's `ERROR:` line, and Node's `connect ECONNREFUSED` style errors. It returns one of six kinds, or nothing:

| Kind | Examples |
| --- | --- |
| `refused` | curl 7 (`Couldn't connect to server`), aria2 `cause: Connection refused`, yt-dlp `[Errno 61] Connection refused`, `ECONNREFUSED` |
| `reset` | curl 18, 52, 55 and 56, `Connection reset`, `Empty reply from server`, yt-dlp `Connection aborted` / `Remote end closed connection`, aria2 errorCode 6 |
| `timeout` | curl 28 (`timed out`, `Operation too slow`), aria2 errorCode 2, yt-dlp `Read timed out`, the gate's `Timed out reaching the source` |
| `dns` | curl 6, aria2 errorCode 19, yt-dlp `Failed to resolve` / `nodename nor servname`, `ENOTFOUND`, `EAI_AGAIN` |
| `unreachable` | `Network is unreachable`, `No route to host`, `ENETUNREACH`, `EHOSTUNREACH` |
| `proxy` | curl 5 (`Could not resolve proxy`), curl 97 with SOCKS reply 1, 3, 4, 5 or 6, yt-dlp `Unable to connect to proxy` / `Socks5Error`, the gate's `SOCKS proxy could not connect (code N)` |

These are never network failures, checked first, even when the message also mentions a connection:
- **HTTP 4xx**, from the source or a proxy. Examples: `returned error: 404`, `CONNECT tunnel failed, response 407`, yt-dlp `HTTP Error 403`, `Tunnel connection failed: 407`.
- **Logins:** `authentication`, `authorization`, aria2 errorCode 24, SOCKS reply 2.
- **Certificates.**
- **Disk errors:** `ENOSPC`, curl 23, aria2 errorCode 9 and 15–17, `EACCES`, `EROFS`.

HTTP 5xx answers are not network failures either: the source answered. The one exception is a proxy's `CONNECT … response 502` (curl 56), which means the proxy could not reach the source.

**Through the total download limit,** a tool sees only the gate's `502 Bad Gateway`. The gate now records why it could not reach the source (or the transfer's own proxy) on the transfer's lease (`GateLease.failure()`). When a tool's error mentions 502, the engine appends that reason before classifying, for example `curl: (22) The requested URL returned error: 502 (connect ECONNREFUSED 127.0.0.1:8080)`. The gate's own refusal by an HTTP proxy now carries the status line (`The proxy refused the connection (HTTP/1.1 407 …)`), so a login refusal is still not a network failure.

## States

A transfer's `status` keeps its existing values, so the extension, the CLI and older windows keep working. The wait is a separate field on the job:

| Field | Meaning |
| --- | --- |
| `waiting: 'network'` | Set while the transfer waits for its network. |
| `waitingSince` | ISO time the wait began. |
| `waitingUntil` | ISO time FLUX gives up if the network is still down. |
| `nextAttemptAt` | ISO time of the next check; absent while a check runs. |
| `error` | The last failure, kept during the wait; cleared when data arrives. |

How a transfer moves through these:

1. A transfer fails with a network failure. While it has automatic retries left, it retries as before (2, 4, 8 … seconds).
2. Once its retries are used up, it **waits**: `status: 'queued'`, `eta: 'Retrying'`, `waiting: 'network'`. It is not running, so it holds no slot among transfers at once, and other queued transfers can start.
3. When `nextAttemptAt` comes and a slot is free, the check runs: `status: 'downloading'`, `waiting` still set, `nextAttemptAt` removed.
4. If data arrives (speed above 0) or the transfer completes, the wait ends. The waiting fields and `error` are cleared, and the log says "The network is back."
5. If the check fails with a network failure, the transfer goes back to step 2, with the next backoff step.
6. If the check fails for another reason (a 404, a full disk), the transfer fails with that reason.
7. When the bound is reached, the transfer fails with `Gave up after waiting 30 minutes for the network. Last error: …`.

**Pause** and **remove** act at once in either state: a waiting transfer is queued, so pausing takes it out of the queue; a running check is stopped like any transfer. Pausing clears the wait. Resume starts the transfer fresh, with no wait. **Retry**, **cancel** and **remove** clear the wait too.

**Queue place.** A transfer that comes back to the queue after a failed attempt (a retry or a wait) goes ahead of transfers that have not started, behind others coming back the same way. Priorities still apply. When its check is due it takes the next free slot before transfers queued behind it. Before this change a retry went to the back of the queue. The saved `queue` keeps this order.

**Counts in the interface** (`transferStatus.ts`):
- `isActive` is false for a waiting transfer, even during a check, because no data moves.
- The **Active** view includes waiting transfers, where they were before the network went.
- **Queued** is only what has not started and waits for a slot.

## Backoff and bound

- **Checks:** 5, 10, 20 and 40 seconds after the first wait, then every 60 seconds.
- **The last check** is moved to the moment the wait ends, so the transfer neither fails early nor runs over.
- **A check that comes due while every slot is taken** waits for a slot. It never runs beyond transfers at once.
- **The bound** is `networkWait` minutes (`backend/src/utils/settings.ts`):
  - default 30;
  - the app offers 0 to 1440, as a list: Off, 5, 10, 15 and 30 minutes, 1, 2, 4, 8 and 24 hours;
  - `FLUX_NETWORK_WAIT` or `KELEX_NETWORK_WAIT` fixes it, and may be a fraction (`0.5` is 30 seconds);
  - `0` fails the transfer after its retries, as before.
- **Settings row:** "Wait for the network", under Transfers.
- **Duration of a check.** A refused connection or a failed lookup fails in about a second; aria2's own two tries add about 2 seconds. A network that drops packets can hold a check for up to about 40 seconds: aria2's 12-second connect timeout twice, then curl's 12 seconds.

## The route rule for checks

A check is the transfer itself, started again through its normal path:
- the same tool, options and route: the job's proxy, Tor (`socks5h`, so names resolve inside Tor), or the gate, which chains to that proxy;
- the same source; no other host is contacted;
- it resumes from the partial file (aria2's control file, or curl's `.part` with `--continue-at -`).

FLUX does not probe the network on the side (no ping, no captive-portal URL, no direct TCP connection), so a check can never bypass a route. `network.test.mjs` checks this: with the proxy, and Tor's address, down, the source receives nothing, and every request it receives later carries the proxy's mark.

## Resume at launch

`resumeOnLaunch` (Settings › Transfers › "Resume transfers at launch"; `FLUX_RESUME_ON_LAUNCH` or `KELEX_RESUME_ON_LAUNCH`).

- **Off (default).** Transfers that were running when FLUX quit come back paused, as they always have. This includes transfers that were seeding or waiting for the network. **Why off:** turning it on changes what FLUX does on the network at startup. Downloads and torrent uploads would start without the person seeing it, for example on a metered or captive network, or before a VPN is up. That should be the person's choice. It also matches what everyone's installed copy does today.
- **On.** Those transfers go back to the front of the queue in the order they started, then the queue behind them. `processQueue` starts only as many as transfers at once allows. A transfer the person paused stays paused.

**How the engine knows what was running.** A normal quit pauses every transfer before the state is saved, so the status alone cannot tell. Version 5 state files carry `active`: the ids of transfers running (in start order) or waiting for the network (in queue order), noted before shutdown pauses them. After a crash, transfers saved as `downloading` or `seeding` count as active too.

**A wait does not carry over.** At launch the waiting fields are cleared; FLUX was not checking while it was closed. A transfer that was waiting counts as active, so it comes back paused (off) or queued (on).

## State version 5

`state.json` version 5 adds:
- `settings.networkWait` and `settings.resumeOnLaunch`;
- the top-level `active` list;
- the waiting fields and `note` on transfers.

**Migration.** Files of versions 1 to 4 load as they are:
- the new settings take their defaults (30 minutes, off);
- every stored preference is kept: transfers at once, retries, the Tor default, the total limit, the download and upload limits, the bandwidth mode and the queue order;
- without `active`, only transfers saved as running (left by a crash) count as active.

The file is written back as version 5 on the next save. `launch.test.mjs` checks this against synthetic version 4 and 5 files.

## Torrents behind a route

**What happened before.** aria2 follows a web download whose response is a torrent or Metalink file. BitTorrent peer traffic, and its listening ports, do not use HTTP proxies or Tor, so a download sent through a proxy could quietly become a torrent that talks to peers outside that route.

**Now:**
- **A web download with a route** gets `--follow-torrent=false --follow-metalink=false`. A route is the job's own proxy, Tor, or the Tor default, which sets Tor on the job. Through the gate this was already the case.
- **The file is saved, not started.** The job gets a `note`, which also goes in its log, saying in plain words why and what to do: "This link gave a torrent file, not the file itself. FLUX saved it and did not start it, because this download goes through Tor and BitTorrent peer traffic would not. To download what it describes, add the saved file in New download as "Torrent file from device"; that torrent then connects to peers directly, without Tor." The same note, with the reason given as the shared limit, is added when the gate saved such a file.
- **How a saved file is recognised** (`fetchedTorrent()` in `transfer.ts`): a bencoded dictionary with an `info` key, or a `<metalink>` document, in the first 64 KB.
- **Torrents still refuse Tor and SOCKS proxies**, as before.
- **Without a route** there is nothing to bypass, and aria2 still follows such links, as before.
- **curl and yt-dlp** never follow torrents. Tor, whose route is `socks5h`, always uses curl for web downloads.

## Media streams behind a route

**What happened before.** yt-dlp fetches most streams itself, through the job's proxy. Some it hands to other tools: live HLS, and HLS with features its own downloader lacks, go to FFmpeg; RTMP to rtmpdump; RTSP and MMS to others. FFmpeg uses a proxy only when it is `http://`, and the others take none. A media download over Tor (`socks5h`), or over a SOCKS or HTTPS proxy, could therefore fetch a live stream straight from the source. `media-route.test.mjs` showed it on the earlier code: the playlist and every segment of a live stream reached the source without passing through Tor.

**Now:**
- **A media download whose route is not `http://`** (Tor, SOCKS5, HTTPS) goes through the engine's loopback gate, which chains to that route and is an `http://` proxy that FFmpeg uses too. The gate holds nothing back here: the transfer keeps its own speed limit, as without the gate. A web download that turns out to be a media page gets the same when the video extractor takes over.
- **A route the gate cannot chain** (SOCKS4, for example) stops a media download before anything is sent, with a message that says why and which routes work. It is not retried.
- **With any route, only streams that a proxy can carry are picked:** HTTP and HTTPS, HLS, DASH, HDS, Smooth Streaming and MHTML. RTMP, RTSP, MMS and kinds yt-dlp may add later are left out. When nothing else matches, the error says so.
- **yt-dlp is not updated for a transfer with a route.** That update comes from GitHub over a direct connection. The log says so; Check for updates in Settings › Transfers, or a transfer without a route, still updates it.

**Checked (2026-12-24):** `media-route.test.mjs` runs a live HLS stream through a loopback SOCKS5 proxy standing in for Tor, and checks that every request the source receives, FFmpeg's included, came from a connection the proxy opened. `resume-integrity.test.mjs` cuts a SOCKS route mid-transfer: the source receives nothing while it is down, and the transfer continues its partial file through it afterwards.

## Recovery checked on the bytes

`resume-integrity.test.mjs` uses random data, so a segment written at the wrong place cannot match by chance:
- An 8 MiB transfer, which aria2 splits into 1 MiB segments in high-throughput mode, loses its source at 30 % and again at 65 %. It waits each time, continues every segment from where it was, and the saved file matches the source byte for byte. The source sends less than 1.25 times the file's size in all, so nothing started over.
- A 3 MiB transfer over a SOCKS route continues its partial file with a byte-range request once the route is back, and matches.

The same cycle was run in the packaged app: Direction D review builds (Flow and Table) on a scratch home lost a 24 MiB source mid-transfer, showed the wait with its countdown, continued by themselves when the source returned, and finished with the source's sha256. A recheck of the same cycle against a scratch engine, sampling aria2's processes, found one aria2 process handling the file from the recovery to the end, resuming each segment where it stopped ([`verification/NATIVE_DESKTOP.md`](../verification/NATIVE_DESKTOP.md#direction-d-review-builds)).

## Known limits

- RSS feed checks and the torrent search are not downloads and do not wait for the network: a check or search that fails is reported, and the next scheduled check tries again. They take the same route as downloads and are refused rather than sent directly when it cannot be used ([`NETWORK_PRIVACY.md`](../NETWORK_PRIVACY.md)).
- A yt-dlp stream that loses its network part-way can end with `fragment N not found, unable to continue`. That message does not say why, so it is not treated as a network failure.
- During a long outage a check can hold a slot for up to about 40 seconds on a network that drops packets (see Backoff and bound).
- While waiting, the countdown in a row moves only when the row is drawn again. Rows that show `waitingNote()` need a clock.
- The CLI shows a waiting transfer as queued, with "Retrying".
