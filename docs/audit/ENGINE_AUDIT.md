# KELEX download engine audit

- **Scope:** `backend/src`: `services/download-manager.ts`, `services/transfer.ts`, `services/source-info.ts`, `routes/downloads.ts`, `routes/torrents.ts`, `websocket/progress.ts`, `utils/dependencies.ts`, plus how the CLI (`backend/src/cli`) uses them.
- **Branch:** `feat/kelex-next` @ `90ce289`. This was a read-only audit: no source files were changed.
- **Date:** 2026-12-24.
- **Line numbers:** all file:line references are to commit `90ce289`. Another agent committed `9b5ac67` ("rename the product to FLUX") while the audit ran. That commit is a mechanical rename: `KELEX*` output markers became `FLUX*`, `.kelex` paths now come from `utils/brand.ts`, and env access goes through `env()`.
  - It doesn't change the behaviour behind any finding.
  - References in `services/transfer.ts` are about 13 lines lower at that HEAD (after line 11).
  - References in `services/download-manager.ts` move by up to 3 lines (after line 847).
- **Tools on the audit machine:** aria2 1.37.0, curl 8.7.1, Node v22.23.1, yt-dlp and ffmpeg from Homebrew.

## How the evidence was gathered

Each finding is labelled with how it was checked:

- **Code**: confirmed by reading the code at the cited file:line.
- **Verified**: reproduced against a private engine instance (`backend/dist/index.js`). Each instance ran on a random loopback port with a temporary `DOWNLOAD_DIR` and `HOME`. A temporary `aria2.conf` disabled DHT, PEX and LPD. Sources were loopback HTTP servers.
- **Unverified**: inferred, but not confirmed.

The experiments never touched `~/kelex-downloads`, the engine on port 3101, or any non-loopback host. Every process they started was stopped afterwards. The scripts were `scratchpad/exp/engine-exp.mjs`, `bw-exp.mjs` and `aria-ctl.mjs` in the session scratchpad; they are temporary and may be gone.

**Existing test suite.** `npm --prefix backend run build && node --test backend/test/*.test.mjs` gave **13 tests, 13 pass, 0 fail** (about 44 s):

| Test | Time |
|---|---|
| Media Studio | 3.5 s |
| Torrents: file, URL and magnet, plus pause → engine restart → resume | 41.5 s |
| Transfers: 10 subtests | 43.7 s |

---

## Summary

The engine is a set of separate child processes managed by `DownloadManager`:

- **aria2c** handles segmented HTTP and BitTorrent.
- **curl** handles single-connection HTTP, plus a native `fetch` fallback.
- **yt-dlp** handles media pages and HLS/DASH.

Every transfer gets its own process. Progress comes from parsing each tool's console output. The whole job object is broadcast over WebSocket and the whole history is written to `state.json`.

**What works well:**

- Pause and resume of segmented HTTP and of torrents, including across an engine restart (verified by the tests).
- Atomic tmp-then-rename state writes.
- Cookies are kept out of state snapshots.
- Collision-safe final names via `link()` with an `EEXIST` retry loop.
- `--` before URLs on every tool command line.
- curl is restricted to http/https, including on redirects.
- yt-dlp runs with `--ignore-config`.
- Engine retries are bounded: 3 tries with 2/4/8 s backoff.

**Where it falls short:**

1. **Data safety.**
   - "Clear" and "remove" delete files from disk by default for the CLI and the legacy API.
   - An unreadable `state.json` is silently replaced, losing all history.
   - Killing the engine leaves aria2c running as an orphan.
2. **Scheduling.**
   - Dead magnets and seeding torrents hold queue slots indefinitely.
   - After a restart the queue order flips to newest-first, and active transfers come back paused.
3. **Bandwidth semantics.**
   - There is no global speed cap: the limit is applied per transfer.
   - Limit changes don't reach transfers that are already running.
4. **Truthfulness of telemetry.**
   - About half of the speed-history samples are stale duplicates.
   - The curl path reports no size, progress or ETA until it finishes.
   - "Leechers" are derived from connected peers, not from the swarm.
5. **Security hygiene.**
   - No macOS quarantine attribute is set on downloaded files.
   - Unicode bidi and zero-width characters survive in filenames.
   - The user's own `aria2.conf` and `.curlrc` are loaded.
   - Site passwords are passed on the command line.

Moving aria2 to a single RPC-controlled daemon would fix the biggest group of problems: global and live limits, truthful piece maps, file selection, peers, and orphan control.

---

## Findings by area

Severity: **H** = high, **M** = medium, **L** = low.

### 1. Data safety and persistent state

#### F1 (H) "Clear" and "remove" delete downloaded files from disk by default (Verified)

**Evidence:**
- `remove(id, files = 'all')` calls `removeFiles(download, partials=false)` for completed jobs, which runs `unlink(target)`: `download-manager.ts:889-913`, `:871-886`.
- `clearByStatus` calls `remove(d.id)` with the default `'all'`: `download-manager.ts:1015-1020`.
- The routes that reach this are `POST /downloads/clear` (`routes/downloads.ts:215-223`) and `DELETE /downloads/:id` (`routes/downloads.ts:258-263`).
- The CLI describes these commands as harmless:
  - `kelex clear <status>` is "Clear all downloads with a status": `cli/index.ts:316-321`, `repl.ts:74`.
  - `kelex rm <id>` is "Remove download entry": `repl.ts:96`, `cli/index.ts:136-142`, `cli/commands/downloads.ts:191-194`.

**Failure scenario:** `kelex clear completed` permanently deletes every completed file in the download folder, with no confirmation.

**Reproduction:** `POST /downloads/clear {status:"completed"}` returned `200 {cleared:1}`. The file existed before the call and was gone after it.

The desktop UI is not affected: it uses `/downloads/batch`, which keeps files unless they are listed in `deleteFileIds` (`App.tsx:279`).

**Fix:**
- Make `keep` the default for `DELETE` and `/clear`.
- Require an explicit `?files=completed|all` to delete files.
- Add a `--delete-files` flag plus a confirmation prompt to the CLI, and correct the help text.

#### F2 (H) An unreadable `state.json` is silently replaced, losing all history (Verified)

**Evidence:**
- If `JSON.parse` fails, `loadState` logs the error and still sets `loaded = true`: `download-manager.ts:249-255`.
- The next `flushState` overwrites `state.json` with the in-memory list: `download-manager.ts:262-284`.
- There is no backup copy and no quarantine of the bad file.
- `writeFile` and `rename` run without an `fsync` (`:276-277`), so a power loss or kernel panic can leave a truncated file. On APFS a durable write needs `F_FULLFSYNC`.

**Failure scenario:** a power loss leaves a truncated `state.json`. On the next launch every queued, paused and completed entry, with its settings, is gone. The loss becomes permanent at the first save.

**Reproduction:** I truncated a valid `state.json` and started the engine. After adding one job, `state.json` held only the new job, and `.kelex/` contained only `state.json`.

**Fix:**
- On a parse failure, rename the bad file to `state.json.corrupt-<ts>`, load `state.json.bak`, and show a warning in the UI.
- Write tmp → `fsync(fd)` → rename, then keep a `.bak` copy of the previous good file.
- Validate each entry and drop malformed ones instead of failing the whole file.

#### F3 (H) Killing or crashing the engine leaves aria2c running (Verified for aria2c; curl and yt-dlp unverified)

**Evidence:**
- Children are spawned without a process group or a stop-with-parent option. They are only killed through the AbortSignal: `transfer.ts:59-63`.
- Shutdown handling exists only for SIGINT, SIGTERM and stdin EOF: `index.ts:97-117`. There is no crash handler.
- Graceful shutdown waits at most 1.8 s for children to exit (`download-manager.ts:957-965`). The desktop shell then sends SIGKILL to the sidecar after 3 s (`desktop/src-tauri/src/main.rs:36-45`).
- On restart, interrupted jobs load as `paused` (`download-manager.ts:235-240`). The user can resume while the orphan is still writing.

**Failure scenario:** the engine crashes or is SIGKILLed during a download. aria2c keeps downloading. After relaunch the job shows "Paused". Resuming starts a second aria2c on the same file and the same `.aria2` control file. Two writers on one file is a corruption risk (unverified).

**Reproduction:** after SIGKILLing the engine, `pgrep` found 1 orphan aria2c. It was still pulling about 1.3 MB/s from the source 3 s later.

**Fix:**
- Pass `--stop-with-process=<engine pid>` to every aria2c invocation. This is a one-line, low-risk change.
- Spawn curl and yt-dlp in their own process group and kill the group on abort.
- On startup, refuse to resume a job whose `.aria2` file is being modified, or keep a per-job PID file and check whether that process is still alive.

#### F4 (M) `state.json` write amplification (Verified)

**Evidence:**
- Every `broadcast()` marks the state dirty (`download-manager.ts:1022-1025`), and every progress tick broadcasts (`:508-517`).
- A 1 s interval then rewrites the whole history as pretty-printed JSON (`:207`, `:262-277`). That includes every job's 60-sample `speedHistory` and `uploadHistory`.

**Measured:**
- About 800 bytes per job.
- With 3,000 history entries: `state.json` is 6.8 MB, rewritten 7 times in 6 s while a single transfer was active. That is about 6.8 MB/s, or about 24 GB per hour, of SSD writes for one download.

**Fix:**
- Persist on state transitions immediately, and persist progress at most every 5-10 s.
- Write compact JSON.
- Keep `speedHistory` out of persisted state.
- Longer term, split live state from history, using SQLite or append-only JSONL.

#### F5 (L) Other items in this area (Code)

- **No single-instance lock** on `DOWNLOAD_DIR/.kelex`. Two engines on different ports would share one state file and the same partial files, and the last writer wins. The CLI starts its own engine if `/health` fails on its port (`cli/client.ts:48-82`), and the desktop shell can use port+1 (`main.rs:167-176`).
- **Browser cookies are kept in memory only** (`download-manager.ts:137`, `:368-371`). After a restart, resuming a cookie-gated download fails with 403 and is retried 3 times before ending in `error`. This is by design (cookies stay out of snapshots, which is tested), but it is not explained to the user.
- **Per-job logs are in memory only** (`:143`), so they are lost on restart.
- **Credentials are exposed.** Site credentials are passed to yt-dlp as `--username/--password` arguments (`source-info.ts:57-58`), which are visible to other local users through `ps`. They are also stored in plaintext in `DOWNLOAD_DIR/.kelex/credentials.json` (`credentials.ts:6-8`). Proxy credentials are passed on the command line too (`transfer.ts:276`).

### 2. HTTP/HTTPS, parallel connections, ranges and redirects

#### F6 (M) When aria2 fails, the curl fallback restarts from byte 0, and the job stays degraded (Verified)

**Evidence:**
- Any aria2 error that isn't an abort falls through to `singleConnection` (`transfer.ts:383-395`).
- curl writes to a separate `.part` file starting at 0 (`:317`, `:354`, `:368`). It cannot use aria2's out-of-order partial file.
- Later attempts see the `.part` file and go straight to single-connection curl (`:386`).
- Separately, once `retries > 0`, every later attempt drops to 4 connections with 20 MiB splits and forces IPv4 (`transfer.ts:269-271`, `download-manager.ts:506`). yt-dlp drops to 1 fragment at a time (`transfer.ts:144`).
- The retry count is never reset, not even after a successful resume. Only a manual `retry()` resets it (`download-manager.ts:951`).

**Failure scenario:** a 10 GB download hits a transient outage at 90%, for example a 503 or a proxy reset. The engine throws away 9 GB of segmented progress and re-downloads from scratch over one connection.

**Reproduction:** aria2 had received 3.16 MB of a 24 MB file when the source started returning 503. Logs showed `Segmented transfer failed. Trying a single connection. Exception: [HttpSkipResponseCommand.cc:229] errorCode=29 ... status=503`. curl then sent a GET with no Range header and downloaded all 24 MB again. The final file was intact.

**Fix:**
- Fall back to curl only for errors that mean segmentation is incompatible: SOCKS proxies, servers that refuse ranges, or 403 only on ranged requests.
- For network errors and 5xx responses, retry aria2 with its control file.
- Reset the downgrades after a successful attempt or after measured progress.

#### F7 (M) Segmented transfers depend on a curl HEAD probe succeeding (Code; the HEAD-405 path was verified)

**Evidence:**
- `discoverFilename` is true for any HTTP job added without a filename (`download-manager.ts:382`).
- The engine then runs a curl HEAD with `--fail --max-time 8 --max-redirs 6` (`source-info.ts:92-126`, `download-manager.ts:460-471`).
- aria2 is used only when `!discoverFilename` (`transfer.ts:386`). If the probe fails, the job stays on single-connection curl.

**Failure scenarios:**
- Servers that reject HEAD with 405 or 403 get one connection, as do GET-presigned S3/CloudFront URLs (HEAD returns 403 on these, unverified) and slow origins that take more than 8 s.
- If the HEAD response lacks `Content-Disposition` but the GET response has one, the name comes from the URL path (for example `download.php`). It is never re-checked against the GET response.

**Reproduction:** a `HEAD → 405` source ran as a 1-connection curl transfer.

**Fix:**
- Fall back to a ranged GET (`Range: bytes=0-0`) when HEAD fails.
- Let aria2 discover the name itself; aria2 honours `Content-Disposition` when `-o` is omitted.
- Raise the 8 s cap.

#### F8 (L) Redirect handling (Code)

**What's covered:**
- curl paths restrict redirects to http/https (`transfer.ts:324-327`, `source-info.ts:103-106`).
- The HEAD probe caps redirects at 6.
- Cookie jars are host-only (`source-info.ts:32-37`), so cookies aren't sent to other hosts after a redirect.

**What's missing:**
- aria2 has no equivalent protocol restriction, and its redirect limit is not configured. Whether aria2 follows a redirect to `ftp://` or `sftp://` is unverified.
- HTTPS → HTTP downgrades are allowed on every path.

**Fix:** reject `https`→`http` downgrades by default, and keep the HEAD probe's final URL as the input to aria2.

#### F9 (L) Native `fetch` fallback (used only without curl) (Code)

**Evidence:** it can't resume (`createWriteStream` truncates the file) and ignores existing `.part` data: `transfer.ts:290-314`.

**Fix:** low priority, because curl ships with macOS.

### 3. Resume, interruption recovery and restart semantics

#### F10 (M) After a restart, the queue runs newest-first and active jobs come back paused (Verified)

**Evidence:**
- `flushState` persists `getAll()`, which is sorted newest first (`download-manager.ts:270`, `:971-975`).
- `loadState` pushes queued IDs in file order (`:241-243`). `sortQueue` is a stable sort on priority only (`:437-445`).
- Interrupted `downloading` and `seeding` jobs load as `paused` (`:235-240`), and graceful shutdown also pauses them (`:959`).

**Failure scenario:** the user queues A, B, C and D with A active, then quits. On relaunch A is paused and D starts first. FIFO order inverts on every restart.

**Reproduction:** with `MAX_CONCURRENT=1`, after the restart the statuses were D `downloading`, C and B `queued`, A `paused`.

**Fix:**
- Persist an explicit queue order, or sort by `createdAt` ascending within each priority.
- Record that a job was paused by shutdown or crash (as opposed to by the user) and re-queue those jobs first, as an option.

#### F11 (L) What resume does and doesn't preserve (Verified, partly)

- **aria2 control file:** aria2 creates `<file>.aria2` immediately, at 0.5 s.
- **After SIGKILL:** aria2's default 16 MiB disk cache and its 60 s auto-save interval mean up to 60 s of progress is re-downloaded. This is safe: the control file was present and the resume was byte-identical.
- **Resume without a control file:** with `--continue=true` (`transfer.ts:247`), aria2 trusts the existing file length as sequential data. Kelex only deletes `.aria2` together with the data file (`download-manager.ts:871`, `transfer.ts:379`), so I found no path that triggers this.
- **Torrent from an HTTP `.torrent` URL:** each resume downloads the metainfo again (`--follow-torrent=mem`, `transfer.ts:264`, `:281`). Resume fails if that URL has expired.
- **Fix:** save the metainfo next to imported torrents.

#### F12 (L) `cancel()` has no status guard (Code)

**Evidence:** `download-manager.ts:825-836`.

**Failure scenarios:**
- Cancelling a `completed` job flips it to `error: Cancelled by user` while the file is complete.
- Cancelling a `convert` job marks it as an error, but the Media Studio export keeps running and later overwrites the status.

**Fix:** allow cancel only for `queued`, `downloading` or `seeding`.

### 4. Queue scheduling and concurrency

#### F13 (M) Dead magnets and seeding torrents hold concurrency slots indefinitely (Verified)

**Evidence:**
- `--bt-stop-timeout` is not set (`transfer.ts:260-267`). A magnet with no peers waits forever.
- A seeding aria2c process stays in `attempts`, so it counts toward `MAX_CONCURRENT` (`download-manager.ts:300`, `transfer.ts:220-222`).

**Failure scenario:** five dead magnets, or five torrents seeding with `seedTime`, block every other download.

**Reproduction:** with `MAX_CONCURRENT=1`, a magnet with no peers stayed `downloading` with 0 B. An HTTP job queued behind it stayed `queued` for more than 12 s, and completed only once the magnet was paused.

**Fix:**
- Set `--bt-stop-timeout` to a configurable value (for example 10-30 min), and give metadata-only waits a clear state such as "Waiting for peers".
- Run seeding outside the download slots, either as a separate seeding pool or with `--bt-detach-seed-only` under an RPC daemon.

#### F14 (L) Scheduler details (Code)

- `MAX_CONCURRENT` comes only from the environment at startup and is not adjustable at runtime (`download-manager.ts:64`).
- Start latency is up to 1 s, because `create()` doesn't call `processQueue` (`:294-296`).
- `prioritize()` permanently sets the priority to `highest` (`:678-687`).
- Convert jobs bypass the queue entirely (`injectDownload`, `:995-1000`).

### 5. Retry strategy, timeouts and errors

#### F15 (L) Retries are bounded; the classification is coarse (Code)

**What's bounded:**
- Engine retries: `KELEX_MAX_RETRIES` (default 3) with `min(30 s, 2 s·2^(n-1))` backoff (`download-manager.ts:152`, `:600-611`, `:621-629`).
- Tool-level retries: aria2 `--max-tries=2 --retry-wait=2`, yt-dlp `--retries 2 --fragment-retries 3`.
- Timeouts: aria2 connect 12 s, idle 25 s; curl connect 12 s, stall after 30 s below 1 B/s; HEAD probe 8 s; `videoInfo` 50 s.

**What's coarse:**
- The `permanent` regex (`:19-20`) treats 400, 401, 404 and 410 as permanent. It misses 403 and 451 and retries them.
- aria2 has no `--lowest-speed-limit`, so a connection that trickles a few bytes per second never times out.
- Torrent metadata waits have no timeout at all (see F13).

#### F16 (M) Error reporting quality (Verified, partly)

**Evidence:**
- The diagnostic is the last raw tool line that matches `errorCode=|ERROR:|curl: (n)` (`transfer.ts:72-74`). The user sees text like `Exception: [AbstractOptionHandler.cc:69] errorCode=28 ...`.
- aria2 exit codes are never mapped to readable messages.
- For segmented HTTP, aria2's actual reason appears only in the logs. The visible error comes from the curl fallback (F6).
- `POST /torrents/add` with a bad body returns a raw ZodError JSON as a 500 (see F27).

**Fix:**
- Map aria2 `errorCode` values (3 not found, 9 disk full, 13 file exists, 19 DNS, 24 auth, 28 bad option, 29 overloaded) and curl exit codes (6, 7, 22, 23, 28, 35, 60) to short messages.
- Keep the raw line in the log.

#### F17 (L) aria2 console output floods the per-job log (Verified)

**Evidence:**
- `--summary-interval=1` combined with the console readout makes aria2 print, every second, a standalone readout line followed by a 5-line summary block. Each block contains the full local path.
- `run()` logs every non-`KELEX` line (`transfer.ts:71`, `:250-252`), and the log buffer holds 200 lines (`download-manager.ts:133`).

**Measured:** a 7 s download produced 48 log lines, 24 of them readout or summary noise. The buffer holds only about 30-35 s of history, so earlier errors and notices get pushed out.

**Fix:** keep progress lines out of the log (parse them only), or set `--summary-interval=0` and rely on the readout.

### 6. Bandwidth limits

#### F18 (M) There is no global download cap, and limit changes don't reach running transfers (Verified)

**Evidence:**
- `speedLimitBps` is passed to every transfer as its own cap: `download-manager.ts:503`, `transfer.ts:153` (yt-dlp `--limit-rate`), `:275` (aria2 `--max-download-limit`), `:339` (curl `--limit-rate`).
- `setSpeedLimit` only saves the value (`download-manager.ts:631-654`). `setTorrentLimits` likewise only updates fields (`:656-663`).
- The desktop UI labels this honestly: "Speed limit per transfer… Applies when a transfer starts or resumes" (`frontend/src/Dialogs.tsx`).
- The CLI does not. It says "Set global download speed limit" (`cli/index.ts:278`), and the engine replies "Speed limit set to 5M".

**Reproduction:**
- A 200K limit with 3 transfers gave **528 KiB/s aggregate**, about 176 KiB/s per job. The same source ran at 6,272 KiB/s with no limit.
- At 100K, setting the limit to `off` mid-transfer gave **99 → 99 KiB/s**: no change.

**Fix:**
- In the short term, correct the CLI and API wording, and restart running transfers on a limit change (pause, then resume from the control file).
- In the proper fix, use the aria2 RPC daemon's `max-overall-download-limit` and per-download `changeOption`. Curl and yt-dlp jobs would get a share of a global token budget.

#### F19 (L) Upload limit, seeding policy and limit parsing (Code)

**Torrents leech-only by default:**
- The default upload cap is `1K`, that is 1 KiB/s (`download-manager.ts:150`, `transfer.ts:263`).
- `--seed-time=0` by default stops seeding immediately (`transfer.ts:262`). With `--seed-time` given explicitly, aria2's default `--seed-ratio` no longer applies.
- This is poor swarm citizenship, and tit-for-tat choking likely slows downloads (unverified).

**Limit parsing:**
- A number with no unit, such as `"500"`, or `"500B"`, is parsed as **500 MiB/s**, because the default unit is `M` (`download-manager.ts:637-647`).
- `seedTime` is unvalidated (`routes/downloads.ts:31`): a negative value makes aria2 reject the option.

### 7. Filename handling

#### F20 (M) Sanitizer gaps (Verified)

Evidence: `safeName`, `source-info.ts:17-28`.

| Problem | Example |
|---|---|
| Truncation at 190 bytes drops the extension | A 200-character name ending `.pdf` loses `.pdf`, which breaks file type, category and opening the file. |
| U+202E RLO is kept | `invoice\u202Efdp.exe` displays as `invoiceexe.pdf` (spoofing). |
| Zero-width U+200B is kept | |
| DEL `\x7f` is kept | |

`responseFilename` (`:77-90`) has its own gaps:

| Problem | Result |
|---|---|
| `filename*=ISO-8859-1''…` is ignored | Falls back to the URL basename. |
| A quoted-pair (`"a\"b.pdf"`) is mis-parsed | Returns `a_`. |

**What already works (Verified):**
- `../` cannot escape the folder: `../../etc/passwd` becomes `_.._etc_passwd`.
- Names are NFC-normalized.
- Collisions are case-insensitive, and the final name is reserved atomically (`download-manager.ts:547-570`).

**Fix:**
- Truncate the stem and keep the extension.
- Strip `\p{Cc}`, `\p{Cf}` (bidi controls U+202A-202E and U+2066-2069, zero-width characters) and C1 controls.
- Implement RFC 6266 and RFC 8187 parsing.
- Optionally reject Windows reserved names, which matters for cross-platform use.

#### F21 (L) Name reservation is only checked at start (Code)

**Evidence:** `availableName` runs once, when the transfer starts (`download-manager.ts:487-495`). At the end, curl's `rename(partial, t.path)` silently overwrites anything created at that path in the meantime (`transfer.ts:378`).

On APFS, comparing NFC names against an existing NFD-named file can miss a collision (unverified).

**Fix:** finalize with `link`/`EXCL`, as the staged-video path already does.

### 8. Duplicate detection

#### F22 (L) Duplicate detection is exact and narrow (Code)

**Evidence:** `download-manager.ts:177-200`.

- Only exact URL strings match. Trailing slashes, fragments, query order and http vs https all count as different URLs.
- Magnet info-hashes are compared as raw strings, so base32 and hex forms of the same hash don't match.
- A `.torrent` URL is never matched against a magnet for the same torrent.
- Completed and errored entries are never treated as duplicates, so re-adding a finished URL silently creates `name (2).ext`.

**Fix:**
- Normalize URLs.
- Decode btih values to hex.
- Offer "already downloaded" handling for completed entries.

### 9. Large files and disk space

#### F23 (M) No disk-space preflight, and "disk full" is retried as transient (Code)

**Evidence:**
- aria2 runs with `--file-allocation=none` (`transfer.ts:249`), and no `statfs` check is done before starting. `statfs` is used only in `/system/info`.
- aria2 `errorCode=9` falls back to curl. curl's `(23) Failure writing output` doesn't match the `permanent` regex, so the job is retried with backoff (`download-manager.ts:19-20`, `:600-603`).

**Failure scenario:** a 50 GB file on a disk with 10 GB free fails late and is retried 3 times. The user sees "Failure writing output to destination", and other queued jobs keep starting into the full disk.

**Fix:**
- Before starting, check `statfs(dir)` against `size - downloaded` plus a margin.
- Classify ENOSPC, aria2 code 9 and curl 23 as `Disk full`, and pause the queue.

I found no other defects specific to large files. Byte counters are JS numbers, which stay exact up to 2^53 bytes.

#### F24 (M) Every completed archive is extracted automatically (Code)

**Evidence:** `tryExtractArchive` runs unconditionally for every `.zip` or `.gz` (`download-manager.ts:103-130`, `:586`).

**Problems:**
- It has no opt-in, no size or expansion-ratio limit, no timeout and no UI state.
- It creates `<name>_extracted` before extracting, and leaves the empty folder behind if extraction fails (for example a plain `.gz`).
- It extracts again on every re-download.
- `remove()` never deletes the extracted folder.
- A zip bomb can fill the disk.

**Fix:** make extraction an opt-in setting with limits, report the result on the job, and clean up on failure.

### 10. Integrity and checksums

#### F25 (M) HTTP downloads are never integrity-checked (Code)

**Evidence:**
- No `--checksum` is passed to aria2, and the API has no checksum field (`transfer.ts:246-279`, `models/download.ts`).
- A curl resume with `--continue-at -` doesn't validate `ETag` or `Last-Modified` (`transfer.ts:319-368`). If the remote file changes between attempts, the result is spliced from two versions and still marked `completed`.
- aria2 does reject a total-length mismatch against its control file (aria2 behaviour, unverified here).
- Torrents do get piece verification: `--check-integrity=true` (`transfer.ts:265`).

**Fix:**
- Add an optional `checksum` input (`sha-256=…`, passed to aria2 `--checksum`, or a hash computed after a curl transfer).
- Use curl `--etag-save`/`--etag-compare` or `If-Range` on resume.
- Check the final size against `Content-Length`.
- Surface torrent hash-check progress via `verifiedLength` once RPC is in place.

### 11. Security and environment

#### F26 (H) Downloaded files get no macOS quarantine attribute (Verified in a CLI context; bundle unverified)

**Evidence:**
- No code sets `com.apple.quarantine` (I grepped `backend/src` and `desktop/src-tauri`).
- The bundle config (`tauri.conf.json` `bundle.macOS`) has no `LSFileQuarantineEnabled` Info.plist entry.
- aria2 and curl downloads made from a Node child process carry only `com.apple.provenance`.

**Failure scenario:** the browser extension hands a download to Kelex. The browser would have quarantined that file; Kelex does not. Downloaded `.app`, `.dmg` and `.pkg` files then skip Gatekeeper's first-launch check.

**Fix:**
- On completion, write `com.apple.quarantine` with the Kelex agent name, through a Tauri command or `xattr -w`.
- Optionally write `kMDItemWhereFroms`; it records the source URL, so offer it as a privacy setting.
- Verify the result in the signed bundle.

#### F27 (M) Torrent proxy and Tor handling (Verified, partly)

**Evidence:**
- `useTor`, or `KELEX_TOR_DEFAULT`, sets `proxy=socks5://…` for every job type (`download-manager.ts:410-411`).
- aria2 receives that value as `--all-proxy=` (`transfer.ts:276`).
- aria2 1.37 rejects SOCKS outright: `errorCode=28 … '--all-proxy' … unrecognized proxy format` (Verified).

**Consequences:**
- With Tor on by default, every torrent and magnet fails with that cryptic error after 3 retries.
- With an HTTP proxy, aria2 applies the proxy only to http, https and ftp, per its help tags. Peer connections and UDP trackers go direct, so a user who thinks torrents are proxied leaks their IP (from aria2's docs; unverified empirically).

**Fix:**
- Never pass a SOCKS proxy to aria2.
- Block Tor for torrents with an explicit message ("BitTorrent traffic cannot go through Tor"), or require the user to acknowledge it.

#### F28 (M) Tool configuration is inherited from the user's environment (Code)

**Evidence:**
- aria2 runs without `--no-conf` for downloads (`transfer.ts:246-259`), unlike the import path (`download-manager.ts:322`).
- curl runs without `-q` as its first argument (`transfer.ts:319`, `source-info.ts:93`), so `~/.curlrc` is read.
- The torrent test depends on this: it injects `listen-port` and disables DHT through `$HOME/.aria2/aria2.conf` (`test/torrents.test.mjs:118-124`).

**Failure scenario:**
- A user `aria2.conf` with `daemon=true` makes aria2c exit 0 immediately.
- `on-download-complete=` hooks, `dir=`, `allow-overwrite=true`, `input-file` or `enable-rpc` change engine behaviour.
- A `.curlrc` with `-k` or `proxy` silently changes security.

**Fix:** pass `--no-conf` and `-q`, and feed test and advanced options through an engine-owned config file or an environment variable.

#### F29 (L) Validation gaps on the create endpoint (Code)

**Evidence:** `routes/downloads.ts:10-33`.

- `proxy`, `quality`, `format` and `seedTime` are free-form. They reach tools only as single argv elements, so there is no injection.
- `cookiesFromBrowser` accepts `browser:<any profile path>` and passes it to yt-dlp.
- The routes are guarded by the Origin check (`index.ts:29-41`).

### 12. Telemetry truthfulness (progress, speed, peers)

#### F30 (M) Speed history mixes sample rates, and half of aria2's samples are stale (Verified)

**Evidence:**
- `speedHistory` is appended once per *update*, not once per second (`download-manager.ts:510`).
- aria2 prints each second's readout twice: a standalone line, which repeats the previous second's numbers, and the line inside the summary block. `readAriaProgress` fires on both (`transfer.ts:216-242`).
- yt-dlp can update every 0.4 s (`transfer.ts:122-123`). curl updates every 1 s (`:356`).

**Measured:** 35 samples after about 19 s, of which **18 were consecutive duplicates**. A "60-sample" sparkline therefore covers about 30 s for aria2, about 24 s for yt-dlp, and 60 s for curl. In the aria2 log excerpt, identical `3948544B/16777216B` lines appear 1 s apart.

**Fix:**
- Sample speed in the manager on a fixed 1 s clock, independent of the tool.
- Ignore readouts whose byte count hasn't changed since the last sample.

#### F31 (M) The curl path reports no size, progress or ETA until it finishes (Verified)

**Evidence:**
- `singleConnection` updates only `speed` and `downloaded` (`transfer.ts:353-366`).
- `eta` stays at `Connecting` (set at `download-manager.ts:449`).
- `size` stays 0 unless the HEAD probe supplied it, so progress stays 0.

**Reproduction:** a 4 MB curl transfer reported only `eta: "Connecting"`, `size: 0` and `progress: 0` the whole time, then jumped straight to 100%.

**Fix:** read `Content-Length` with `-w '%header{content-length}'` or a `--dump-header` file, and compute ETA from it.

#### F32 (L) Peer, seed and "leecher" numbers (Code and test)

**What each number really is:**
- `peers` is aria2 `CN` (active connections) and `seeds` is aria2 `SD` (connected seeders). Both are real: the test asserts `seeds ≥ 1` against a local seed.
- `leechers = CN − SD` (`transfer.ts:231-237`) is *connected non-seed peers*, not a swarm count.
- The UI labels it "est. leechers" and "Estimated leechers" (`App.tsx:84-85`, `TransferPane.tsx:353`), which reads as a swarm estimate.

**What's missing:**
- No tracker status is collected.
- No swarm totals (scrape data) are available.
- `SD` is absent while seeding, so `seeds` becomes undefined.

**Fix:** relabel the value as "Connected peers (non-seed)", and never show swarm or tracker figures (see the capabilities section).

#### F33 (L) yt-dlp progress can go backwards (Code)

**Evidence:** `size` is the sum of the per-format totals seen *so far* (`transfer.ts:178-187`).

**Failure scenario:** when the audio stream starts after the video, the total grows and the progress bar drops back. HLS `total_bytes_estimate` also fluctuates.

**Fix:**
- Show a per-stream phase ("Video 1/2"), or request `%(info.filesize_approx)` for every requested format up front.
- Use fragment index and count for HLS and DASH.

### 13. WebSocket broadcast frequency, payload and resource use

#### F34 (M) Every tick broadcasts the full job object, with no coalescing or backpressure (Verified)

**Evidence:** `broadcastProgress` serializes the whole `Download` on every tick (`websocket/progress.ts:18-30`). That includes `url`, which may be a long signed URL, and both 60-element history arrays.

**Measured:**
- About 2 messages per second per aria2 job (2.16/s measured).
- 650 B per message early in a transfer, growing to **1.3 KB** once the speed history is full.
- yt-dlp can reach 2.5 messages/s (code). Every message also marks the state dirty (F4).

**Other problems:**
- There is no `bufferedAmount` check, so a stalled client accumulates memory.
- There is no ping or heartbeat.
- `broadcastStats` is dead code (`progress.ts:32-43`).
- The desktop client re-maps its entire job list on every message (`frontend/src/downloads.ts:237-244`), and re-fetches the full list every 5 s (`:258`).
- The CLI dashboard polls the full list every 1 s (`cli/commands/dashboard-shell.ts:352-371`). With 3,000 entries that list is **4.8 MB** (35 ms to serve) per poll.

**Fix:**
- Coalesce updates to at most 2-4 Hz across all jobs.
- Send deltas (`{id, downloaded, speed, eta, …}`) and send history only on request.
- Batch multiple jobs into one frame.
- Drop clients whose `bufferedAmount` exceeds a threshold.
- Paginate `GET /downloads`, or add `?status=active`.

#### F35 (L) Resource use at idle and with many jobs (Verified)

**Measured, with 3,000 completed entries:**
- Idle CPU: 0.05 s over 10 s, about 0.5%. The two 1 s timers are cheap when nothing changes.
- RSS: 84-110 MB.

**Code risks:**
- `getStats()` sorts the full list and filters it six times per call (`download-manager.ts:981-992`).
- Logs of up to 200 lines are retained in memory for every job, completed ones included (`:143`, `:160-167`). With 1,000 aria2 jobs that is about 24 MB (estimate).

---

### 14. CLI usage of the engine

#### F36 (M) `kelex torrent add` is broken (Verified)

**Evidence:** the CLI posts `{ url }` (`cli/commands/torrents.ts:5`), but the route parses `{ magnet }` with `addSchema.parse` and has no error handler (`routes/torrents.ts:6-9`, `:28`).

**Reproduction:** the request returns **HTTP 500** with a raw ZodError JSON body.

**Fix:** send `{ magnet: url }`, use `safeParse` in the route, and return a 400.

#### F37 (M) The CLI forces `type`, which disables the engine's media detection (Code)

**Evidence:**
- The CLI's own `inferType` recognizes only youtube.com and youtu.be, magnets and `.torrent` (`cli/commands/downloads.ts:196-201`).
- It always sends `type` (`:109-110`).
- With an explicit `type: 'http'`, the engine skips its own `inferType` (Vimeo, `.m3u8`/`.mpd` and so on, `download-manager.ts:352-355`) and sets `detectMedia` to false (`:378-379`).

**Failure scenario:** `kelex add https://vimeo.com/…` or `kelex add …/master.m3u8` saves an HTML page or a playlist file instead of the video.

**Fix:** omit `type` unless the user passes one explicitly.

#### F38 (L) Other CLI issues (Code)

- `stopBackend` sends SIGTERM to the PID in `.kelex-backend.pid` without checking that the process is a Kelex engine (`cli/client.ts:84-102`). A stale PID file could kill an unrelated process.
- `watch` clears and redraws the whole screen on every WebSocket message (`cli/commands/watch.ts:49-56`).
- The CLI `Download` type is missing several engine fields (`cli/types.ts`).

---

## Capabilities available but unused

This list is meant to guide truthful chunk, segment and peer visualization. Anything marked **not available** must not be drawn or estimated in the UI.

### aria2 (1.37), via JSON-RPC

The app currently parses console output. All of the following need `--enable-rpc --rpc-listen-all=false --rpc-secret=<random> --rpc-listen-port=<random> --stop-with-process=<pid> --no-conf`.

| Data or control | RPC source | Gives the UI |
|---|---|---|
| Per-piece completion | `tellStatus.bitfield` (hex), `numPieces`, `pieceLength` | A **truthful piece map** for both HTTP segmented downloads and torrents. |
| Exact byte counters | `totalLength`, `completedLength`, `uploadLength`, `downloadSpeed`, `uploadSpeed` | Replaces the integer-% console parse. |
| Hash-check progress | `verifiedLength`, `verifyIntegrityPending` | "Checking pieces" state on torrent resume. |
| Per-file progress | `getFiles` (`path`, `length`, `completedLength`, `selected`) | Multi-file torrent file tree with real progress. |
| File selection | `--select-file`, `changeOption({select-file})` on paused jobs; `--show-files` is already run at import (`download-manager.ts:322`) but its file list is discarded | Choose files in a torrent. |
| Peer list | `getPeers` (`ip`, `port`, `bitfield`, `amChoking`, `peerChoking`, `downloadSpeed`, `uploadSpeed`, `seeder`) | Real peer table and per-peer availability. |
| Connected seeders and connections | `numSeeders`, `connections`, `seeder` | Same numbers as today, but structured. |
| HTTP connections | `getServers` (per-connection `currentUri`, `downloadSpeed`) | Per-connection speed. **No byte offsets.** |
| Errors | `errorCode`, `errorMessage` | Structured errors (F16). |
| Global stats | `getGlobalStat` | Aggregate speed and active/waiting counts. |
| Live limits | `changeOption` (`max-download-limit`, `max-upload-limit`, `bt-max-peers`) on active downloads; `changeGlobalOption` (`max-overall-download-limit`, `max-overall-upload-limit`, `max-concurrent-downloads`) | Fixes F18: live limits and a real global cap. |
| Events | `onDownloadStart`, `onDownloadPause`, `onDownloadComplete`, `onDownloadError`, `onBtDownloadComplete` | Push updates instead of console polling. |
| Seeding and stall policy | `--seed-ratio`, `--bt-stop-timeout`, `--bt-detach-seed-only` | Fixes F13 and F19. |
| Torrent metadata | `bittorrent.info.name`, `announceList`, `comment`, `creationDate`, `mode`; `infoHash` | Detail pane. |
| Trackers | `--bt-tracker`, `--bt-exclude-tracker` | Add or exclude trackers. |
| Integrity | `--checksum=sha-256=…` | HTTP verification (F25). |
| Offline piece map | The documented `.aria2` control-file format, which contains the bitfield | Piece map for paused jobs without RPC. |

**Not available from aria2, even through RPC** (based on the aria2 RPC documentation; check against a live daemon before building UI):

- Per-tracker announce status, last announce result, or tracker errors.
- Swarm totals (scrape seeders and leechers).
- Byte ranges currently assigned to each HTTP connection.

The UI should show "connected" counts only, and a piece map rather than per-connection segments.

### yt-dlp progress template fields not requested

| Field | Use |
|---|---|
| `progress.fragment_index`, `progress.fragment_count` | Truthful HLS/DASH fragment progress. |
| `progress.elapsed`, `progress.status` | Elapsed time and phase. |
| `info.filesize_approx` | Planned size per format, which avoids F33. |
| `info.vcodec`, `info.acodec`, `info.resolution`, `info.fps`, `info.tbr` | Stream details. |
| A `post_process` hook with the processor name | Distinguish merge from extract-audio from recode. |

### curl `--write-out` fields not used

| Field | Use |
|---|---|
| `%header{content-length}` | Total size (fixes F31). |
| `%{http_code}`, `%{num_redirects}`, `%{remote_ip}`, `%{speed_download}`, `%{size_download}` | Response details and transfer stats. |
| `%header{etag}`, `%header{last-modified}` | Validation for safe resume. |
| `%{json}` | All of the above as one structured record. |
| `--etag-save` / `--etag-compare` | Safe resume (F25). |

---

## Recommended engine roadmap

Ordered by value relative to risk. Steps 1-6 are small and low-risk, and could land in one checkpoint.

1. **Stop accidental deletion (F1).**
   - Make `keep` the default for `DELETE` and `/clear`.
   - Add an explicit `files=` parameter, and update the CLI help and add a confirmation.
2. **Make state durable (F2).**
   - Write with `fsync`, keep a `.bak`, and on a parse failure set the bad file aside, load the backup and warn.
   - Add a test that loads a corrupt `state.json`.
3. **Stop orphaned processes (F3).**
   - Pass `--stop-with-process=${process.pid}` to aria2c.
   - Use process groups for curl and yt-dlp.
   - Add a test that SIGKILLs the engine and checks that no child survives.
4. **Fix the CLI (F36, F37).** Send `{magnet}` from `torrent add`, have the route return a 400, and stop forcing `type`.
5. **Fix scheduling (F10, F13).**
   - Keep FIFO order across restarts.
   - Add a configurable `--bt-stop-timeout` and a "waiting for peers" state.
   - Stop seeding jobs from counting toward `MAX_CONCURRENT`.
6. **Harden the environment and files (F26, F28, F20, F27).**
   - Set quarantine on completed files.
   - Pass `--no-conf` to aria2 and `-q` to curl, and move the test configuration into an engine-owned conf file.
   - Strip bidi, zero-width and control characters from filenames, and keep the extension when truncating.
   - Block SOCKS and Tor for BitTorrent with a clear message.
7. **Make telemetry honest and cheap (F30, F31, F34, F4, F17).**
   - Sample speed on a fixed 1 s clock and drop duplicate readouts.
   - Use `Content-Length` and an ETA on the curl path.
   - Send WebSocket deltas at 2-4 Hz with backpressure.
   - Persist progress every 5-10 s as compact JSON with no histories.
   - Keep progress lines out of logs.
8. **Make fallback and retries smarter (F6, F7, F23, F15).**
   - Fall back to curl only for incompatibility errors.
   - Reset downgrades after progress.
   - Use a ranged GET when HEAD fails.
   - Check free disk space before starting, and treat disk full as permanent and pause the queue.
   - Map error codes to readable messages.
9. **Run aria2 as a single RPC daemon (F18, piece maps, file selection, peers, live limits, global cap, events).** This is medium risk and the largest change.
   - Put the RPC client behind an interface, keeping the current console path as a fallback for one release.
   - Bind to loopback only, with a random secret and `--stop-with-process`.
   - Migrate existing jobs through their control files. aria2 resumes from `.aria2` via `addUri` with the same `dir` and `out`.
   - Extend the torrent test to cover `getFiles`, `bitfield` and `changeOption`.
10. **Integrity and the rest (F25, F24, F22, F5).**
    - Accept optional checksums, and validate ETags on curl resume.
    - Make archive extraction opt-in with limits.
    - Normalize URLs and info-hashes for duplicate detection.
    - Pass credentials through a temporary `0600` netrc or config file instead of argv, and move them to the Keychain.
    - Add a single-instance lock on `DOWNLOAD_DIR/.kelex`.
