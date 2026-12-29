# Performance report

Measured on 2026-12-24, with the release-candidate runs added on 2026-12-25. Every number below comes from a run of the scripts in `scripts/perf/`; none is estimated. Anyone can repeat them.

**Machine:** Apple M1 Max, macOS 26.5.2, Node 22.23.1, Chrome 159 headless at 1280 × 800 (device scale 1). The desktop app uses WKWebView, not Chrome, so absolute times in the app will differ. The before and after comparison is like for like.

## Progress glide (2026-12-29)

The comparison uses production bundles with demo data enabled, from `6ce3421` and the updated 3.0.0 candidate. Both show Adaptive Flow and move synthetic transfers once per second. The Table candidate build predates the final corrections to the stopped-export filter and selection focus. The candidate slides the fill with a transform inside the clipped track. Only tracks in view animate. A headless Chrome check confirmed the one-second transition in both presentations, and confirmed that Reduce Motion disables it.

Build both source trees with `VITE_FLUX_DEMO=1` and run the same queue benchmark against their output directories:

```bash
FLUX_PERF_PRESENTATION=table node scripts/perf/queue.mjs 3 /tmp/flux-before /tmp/flux-after
FLUX_PERF_PRESENTATION=flow node scripts/perf/queue.mjs 1 /tmp/flux-before /tmp/flux-after
```

Table figures are the median of three runs. Flow figures are from one run. Each run includes ten seconds of progress ticks on the shared development Mac.

| Presentation | Transfers | Style and layout ms/s, before → after | Layouts/s, before → after | Script ms/s, before → after |
|---|---:|---:|---:|---:|
| Table | 115 | 25.4 → 2.2 | 60.5 → 2.3 | 3.7 → 4.6 |
| Table | 1,015 | 13.2 → 1.7 | 60.2 → 2.7 | 5.1 → 4.8 |
| Table | 10,015 | 14.1 → 1.6 | 60.3 → 3.2 | 27.0 → 9.3 |
| Flow | 115 | 18.3 → 2.3 | 60.4 → 1.7 | 3.2 → 4.4 |
| Flow | 1,015 | 19.4 → 2.2 | 60.2 → 1.7 | 5.7 → 6.2 |
| Flow | 10,015 | 22.2 → 1.9 | 60.7 → 2.2 | 30.4 → 16.4 |

The empty queues recorded zero layouts per second in both builds. Chrome recorded no long tasks during the progress windows. The demo uses a timer to deliver updates and measures rendering independently of engine message batching.

### Progress over WebSocket

An isolated loopback run of the recovered performance review's `live.mjs` used the same engine for both frontend builds. Five slow HTTP fixture transfers moved over synthetic history. Each number is from one ten-second measurement, in Flow with Reduce Motion enabled. Chrome recorded no long tasks during the measurement windows.

| Completed records | Progress messages/s, before → after | Message batches/s, before → after | Script ms/s, before → after |
|---:|---:|---:|---:|
| 15 | 5.0 → 5.0 | 1.9 → 1.0 | 3.2 → 2.7 |
| 10,000 | 4.5 → 4.5 | 1.6 → 1.1 | 28.3 → 7.8 |

The candidate spent less time in script at 10,000 records. It still costs more to update the large queue, and the different batch counts limit how much of the improvement can be assigned to work per batch.

## Engine release benchmark (2026-12-29)

The isolated `scripts/perf/engine.mjs` run used synthetic completed queues and a slow loopback file. Each list value is the median of 11 requests. Durable-write values are medians of seven writes and include the parent directory sync where supported.

| Records | Startup to first list (ms) | List median (ms) | List payload (MiB) | Durable-write median (ms) |
|---:|---:|---:|---:|---:|
| 0 | 270 | 2.0 | 0.00 | 10.0 |
| 100 | 244 | 1.9 | 0.04 | 10.0 |
| 1,000 | 250 | 3.9 | 0.35 | 15.0 |
| 10,000 | 327 | 19.7 | 3.54 | 66.5 |

With one transfer active over 10,000 completed records, the 30-second sample recorded two replacements of the 8.05 MiB state file. This is a steady-transfer measurement. The earlier churn run finished 60 small transfers in the same interval and covers a different workload.

## Release candidate (2026-12-25)

The same scripts were run again on the release-candidate code (`4fe300e` and its interface, which `4fe300e` does not change). The machine was shared with other work (load average 11–17), so small differences between runs are noise.

### Interface, like for like in Table

**Method.** Two `VITE_FLUX_DEMO=1` builds: **before** is `b63018f` (2026-12-24, before Direction D became the only interface), **after** is the release candidate. A fresh install opens in Flow, but the old build has only the table. To compare the same thing, a scratch copy of `scripts/perf/queue.mjs` stored `{"version":3,"presentation":"table"}` under `flux.workspace.v3` before the page loaded, and it counted `.flow-row` as well as `.job-row`. That copy changes nothing else. Three runs of each; the median, with the range in brackets. Demo mode adds 15 fixed rows to the number asked for.

| Transfers | Build | First rows | Long tasks while loading | DOM elements | JS heap | Script while moving | Style and layout while moving | Search | Jump to middle |
|---:|---|---:|---:|---:|---:|---:|---:|---:|---:|
| 115 | before | 114 ms (103–114) | 58 ms | 3,971 | 5.1 MB | 3.2 ms/s | 10.9 ms/s | 10 ms | 12 ms |
| 115 | after | 142 ms (140–146) | 87 ms | 3,755 | 5.2 MB | 4.0 ms/s | 29.0 ms/s | 12 ms | 14 ms |
| 1,015 | before | 114 ms (113–119) | 65 ms | 1,042 | 8.4 MB | 4.0 ms/s | 6.2 ms/s | 29 ms | 14 ms |
| 1,015 | after | 136 ms (134–153) | 86 ms | 1,128 | 5.8 MB | 4.9 ms/s | 15.9 ms/s | 30 ms | 17 ms |
| 10,015 | before | 144 ms (139–151) | 76 ms | 1,042 | 25.4 MB | 16.1 ms/s | 6.3 ms/s | 36 ms | 20 ms |
| 10,015 | after | 186 ms (174–187) | 104 ms | 1,128 | 12.2 MB | 23.4 ms/s | 16.0 ms/s | 38 ms | 20 ms |

Neither build had a long task during the ten progress ticks, at any size. With no transfers both show the empty state in 85–92 ms.

**What the numbers say.**

- The release candidate's table is slower to first paint than the old one by 22–42 ms, with 20–30 ms more long-task time while loading. It uses less heap at 1,000 and 10,000 rows.
- Script time while moving is 0.8–7.3 ms/s higher. That is under 2.5 % of each second at 10,000 rows. The cause was not isolated.
- **Style and layout while moving is 2.5 to 2.7 times the old figure, at every size.** The cause is the progress glide. Direction D eases each bar to its new width over one second (`transition: width 1s linear` in `Flow.css`). Readings arrive about once a second, so some bar is always mid-transition, and a width transition lays the page out on every frame.
  - With the glide alone switched off by a test stylesheet, style and layout fell from 22.0 to 1.4 ms/s at 1,015 transfers, and from 22.7 to 1.2 ms/s at 10,015. Layouts fell from 60 a second to about 3.
  - With **Reduce motion** on, the app turns every transition off (`index.css`), so this cost does not arise.
  - This measurement predates the transform-based glide. [See the December 29 comparison](#progress-glide-2026-12-29).

### Interface, as a fresh install opens it (Flow)

`scripts/perf/queue.mjs` unchanged, three runs, release candidate only (`renderedRows` counts `.job-row`, so it reads 0 here):

| Transfers | First rows | Long tasks while loading | DOM elements | JS heap | Script while moving | Style and layout while moving | Search |
|---:|---:|---:|---:|---:|---:|---:|---:|
| 115 | 92 ms | 0 ms | 918 | 3.3 MB | 3.8 ms/s | 25.3 ms/s | 11 ms |
| 1,015 | 95 ms | 0 ms | 912 | 6.9 MB | 6.2 ms/s | 27.1 ms/s | 13 ms |
| 10,015 | 121 ms | 102 ms | 912 | 14.2 MB | 33.2 ms/s | 26.7 ms/s | 28 ms |

Flow keeps the DOM at about 910 elements whatever the queue size, and it had no long tasks during ticks. Its style and layout time is the same progress glide as above.

### Engine

`node scripts/perf/engine.mjs`, two runs:

| Records | Start to first list | `GET /downloads` (median of 11) | Payload | Durable state write | Engine memory (RSS) |
|---:|---:|---:|---:|---:|---:|
| 0 | 417, 268 ms | 2.6, 2.4 ms | 0 MB | 5.0 ms | 107–108 MB |
| 100 | 290, 242 ms | 2.6 ms | 0.04 MB | 6.3, 6.0 ms | 107–108 MB |
| 1,000 | 276, 247 ms | 5.0, 4.4 ms | 0.35 MB | 12.1, 10.9 ms | 117–122 MB |
| 10,000 | 395, 351 ms | 22.1, 20.3 ms | 3.54 MB | 67.8, 64.7 ms | 165–178 MB |

With one transfer moving for 30 seconds over 10,000 records: 2 state writes and 16.1 MB written, in both runs. These match the 2026-12-24 "after" figures below.

## Interface: the Downloads queue (2026-12-24)

**Method.** Two production builds with demo data enabled (`VITE_FLUX_DEMO=1`): **before** is commit `68354ce`, the last commit before the queue work; **after** is the code as of `8707f6c`. Each build was opened with synthetic queues of 0, 115, 1,015 and 10,015 transfers (demo mode adds 15 fixed rows to the requested count). In those queues about one transfer in eight is downloading, and demo mode advances them once a second. Three runs of each; the table shows the median, with the range in brackets.

```bash
(cd frontend && VITE_FLUX_DEMO=1 npx vite build --outDir /tmp/flux-after)
node scripts/perf/queue.mjs 3 /tmp/flux-before /tmp/flux-after
```

### Opening the queue

| Transfers | Build | First rows on screen | Long tasks while loading | DOM elements | Rows in the DOM | JS heap |
|---:|---|---:|---:|---:|---:|---:|
| 115 | before | 108 ms (102–127) | 60 ms | 3,919 | 115 | 10.0 MB |
| 115 | after | 105 ms (101–118) | 57 ms | 3,919 | 115 | 4.4 MB |
| 1,015 | before | 264 ms (260–266) | 214 ms | 32,681 | 1,015 | 30.1 MB |
| 1,015 | after | 109 ms (107–121) | 62 ms | 1,020 | 24 | 7.8 MB |
| 10,015 | before | 1,952 ms (1,897–1,969) | 3,660 ms | 320,207 | 10,015 | 615.8 MB |
| 10,015 | after | 133 ms (124–142) | 72 ms | 1,020 | 24 | 13.7 MB |

With no transfers, both builds show the empty state in about 80 ms.

### While transfers are moving

Main-thread time per second of wall-clock time during ten progress ticks, and long tasks (over 50 ms) in that window:

| Transfers | Build | Script | Style and layout | Long tasks | Longest |
|---:|---|---:|---:|---:|---:|
| 115 | before | 5.1 ms/s | 9.7 ms/s | 0 | — |
| 115 | after | 2.4 ms/s | 10.3 ms/s | 0 | — |
| 1,015 | before | 31.4 ms/s | 61.7 ms/s | 0 | — |
| 1,015 | after | 2.9 ms/s | 5.8 ms/s | 0 | — |
| 10,015 | before | 297.9 ms/s | 131.3 ms/s | 29 | 258 ms |
| 10,015 | after | 10.3 ms/s | 5.6 ms/s | 0 | — |

At 10,000 transfers the old queue kept the main thread busy for about 43 % of every second and froze it for up to a quarter of a second at a time. The new one uses under 2 %.

### Responding to input

| Transfers | Build | Search keystroke to next frame | Jump to the middle of the list |
|---:|---|---:|---:|
| 1,015 | before | 38 ms | 36 ms |
| 1,015 | after | 32 ms | 14 ms |
| 10,015 | before | 240 ms | 118 ms |
| 10,015 | after | 33 ms | 16 ms |

### What changed

- Rows are memoized and their handlers are stable, so a tick re-renders only rows whose transfer changed.
- Above 120 rows, only the visible rows plus 10 on each side are in the DOM.
- The DOM size no longer grows with the queue: 1,020 elements for both 1,015 and 10,015 transfers.

### Limits of this measurement

- Demo mode replaces the whole list once a second. The real app gets WebSocket messages, which are now merged into one update per animation frame; that batching is **not** exercised here.
- Below 120 rows nothing is windowed, so the 115-row case shows only the effect of memoized rows.
- Searching still filters the whole list on each keystroke (32–33 ms at 1,000 and 10,000 rows). A precomputed search index is not done.

### Hidden Media Studio (2026-12-24, no change made)

While Downloads is shown, Media Studio is hidden but still re-renders on every progress update. Skipping those renders (a `memo` that holds the studio while it stays hidden) was measured with `scripts/perf/queue.mjs`, 3 runs of each build at 1280 × 800:

| Transfers | Script time per second, current | With the studio held while hidden |
|---|---|---|
| 115 | 2.6–2.9 ms | 2.7–3.3 ms |
| 1,015 | 3.4–3.9 ms | 3.3–4.1 ms |
| 10,015 | 15.0–15.7 ms | 15.4–16.2 ms |

The ranges overlap at every size, with no long tasks either way, so the change was not kept. The hidden studio's cost is below what this method can show. The Graphs panel renders nothing while closed; while open it redraws because it shows live speeds.

### Media Studio waveform (2026-12-24)

`GET /convert/source/:id/waveform` decodes the source's audio once with FFmpeg (8 kHz, 16-bit PCM, up to 8 channels) into 4,000 peak and rms buckets, then folds them to the size asked for. Measured on the development Mac (Apple M1 Max, 10 cores, macOS 26.5.2, FFmpeg 9.0.1), shared with other agents' work (load average 19–22), against a scratch engine on loopback. Synthetic pink-noise AAC files (64–130 kb/s, mono, 44.1 kHz); each run is a fresh upload, so the first request always decodes. Time from request to complete reply, 1,200 points, then 600 points from the cache:

| Source | First request (3 runs) | Cached |
|---|---|---|
| 75 s | 90, 105, 91 ms | 1.3–3.0 ms |
| 10 min | 592, 769, 857 ms | 1.1–3.2 ms |
| 1 hour (29.6 MB) | 7,091, 2,914, 4,954 ms | 2.1–2.3 ms |

The hour runs spread from 2.9 to 7.1 s on the shared machine; the cause of the spread was not isolated. Decoding is limited to 120 s (see [`KNOWN_ISSUES.md`](KNOWN_ISSUES.md)); a second request during a decode waits for the same FFmpeg rather than starting another.

**Drawing (2026-12-25).** The interface asks for 1,600 points and draws them on a canvas at the device pixel ratio. The bars are drawn once per size, theme and source into two cached layers (outside and inside the trim); a handle drag only composites them, in the next animation frame. Measured in headless Chrome 2× on the same shared Mac, against a scratch engine, with a `longtask` PerformanceObserver (tasks of 50 ms or more), two runs each:

| Interaction | Long tasks |
|---|---|
| Dragging a trim handle across the waveform of an 8 s audio source (150 pointer moves; the tall canvas fills the timeline) | none, none |
| Moving the split 20 steps (the canvas and the tall waveform resize) | none, none |
| 25 window sizes from 900 × 700 to 1,450 × 850 (the whole app lays out again) | 53 and 52 ms, none |

The two window-resize tasks are the whole app's layout on the first sizes; they were not split further.

## Engine (2026-12-24)

**Method.** Synthetic `state.json` files with 0 to 10,000 completed records, each with a 120-sample speed history as real records have. Each run uses a fresh temporary HOME and download folder.

```bash
npm --prefix backend run build && node scripts/perf/engine.mjs
```

Two runs:

| Records | State file | Start to first list | `GET /downloads` (median of 11) | Payload | Durable state write | Engine memory (RSS) |
|---:|---:|---:|---:|---:|---:|---:|
| 0 | 0 MB | 354 ms | 2.3 ms | 0 MB | 5.0–5.1 ms | 107 MB |
| 100 | 0.08 MB | 244 ms | 2.8–2.9 ms | 0.08 MB | 5.1–5.4 ms | 108–109 MB |
| 1,000 | 0.8 MB | 252–255 ms | 9.6–10.0 ms | 0.8 MB | 10.4–11.0 ms | 130–131 MB |
| 10,000 | 8.05 MB | 403–406 ms | 72–117 ms | 8.05 MB | 63.4–64.7 ms | 283–293 MB |

**What this meant.** The engine rewrote the whole state file at most once a second while anything was active. At 10,000 records that is about 64 ms of work every second, and each full list request sent 8 MB. In these records the 120-sample speed history is 56 % of the bytes (8.4 MB of JSON with it, 3.7 MB without).

### Lighter lists and fewer state writes (2026-12-24)

**What changed.** `GET /downloads` leaves out the speed histories; `GET /downloads/:id` and progress messages still carry them, and the inspector reads the record once for a transfer that is not moving. Progress alone (bytes, speed, peers) is saved at most every 15 seconds; any other change is still saved within a second, and shutdown saves everything. After a crash a resumed transfer measures its partial file again, so older progress in the state file costs nothing.

**Method.** The same script, which now also counts how often `state.json` is replaced during 30 seconds while one transfer moves (a loopback server sends 4 KB every 100 ms), with 10,000 records. "Before" is commit `8bdbe69` built in a scratch worktree; both builds ran on the same machine, one after the other, twice.

| 10,000 records | Before (`8bdbe69`) | After |
|---|---:|---:|
| `GET /downloads` payload | 8.05 MB | 3.54 MB |
| `GET /downloads` median of 11 | 75.7–134.5 ms | 20.3–28.5 ms (four runs) |
| Engine memory (RSS) after the list requests | 290 MB | 176–183 MB |
| State file writes in 30 s with one active transfer | 30 | 2 |
| Bytes written to the state file in those 30 s | 241.5 MB | 16.1 MB |
| One durable write of the 8 MB state file | 75.8–214.1 ms | 67.0–74.9 ms (unchanged: the file is the same) |

The two writes in the "after" window are the transfer's start and its first progress save. The state file itself is unchanged in size and format, so start-up time does not move; both builds share the same durable-write code, so the 214 ms in one "before" run is variation between runs. `state.test.mjs` checks the save rules; `transfers.test.mjs` checks that lists leave the history out and records keep it.

### Total download limit (optional setting, 2026-12-24)

Method: development Mac (10 cores, macOS 26.5), aria2 1.37.0, curl 8.7.1, yt-dlp 2026.07.04, Node 22; engine built from the branch, local fixture on 127.0.0.1, fresh engine and scratch home per run, 3 runs per scenario, per-second figures after a 2–3 s warm-up. The machine was shared with other agents' builds and tests; load average is given per set. "Tools" = sum of the tools' own counters, mean [standard deviation]; "wire" = bytes the fixture sent. MiB/s. Mixes: 1 = aria2; 3 = aria2 + curl + yt-dlp; 6 = 2 of each. Full tables: [`design/GLOBAL_BANDWIDTH.md`](design/GLOBAL_BANDWIDTH.md).

| Limit 8 MiB/s, 10 s windows | Run 1 | Run 2 | Run 3 | Load |
| --- | --- | --- | --- | --- |
| Total on, 1 transfer | 7.87 [0.05] (wire 8.61) | 7.89 [0.02] (8.44) | 7.91 [0.04] (9.19) | 24–25 |
| Total on, 3 transfers | 7.95 [0.05] (8.38) | 8.10 [0.84] (8.39) | 8.22 [0.88] (8.27) | 19–25 |
| Total on, 6 transfers | 7.75 [0.87] (8.18) | 7.96 [1.91] (8.35) | 7.87 [0.99] (8.16) | 24–49 |
| Setting off, 1 transfer | 7.25 [2.57] (7.51) | 7.27 [2.58] (7.34) | 7.38 [2.64] (8.61) | 34–41 |
| Setting off, 3 transfers | 23.43 [2.67] (22.38) | 23.25 [2.63] (23.46) | 23.17 [2.60] (24.31) | 16–20 |

- Shares are even: one 6-transfer run ended at 14, 14, 17, 17, 16 and 16 MiB per transfer.
- Live change, 3 transfers: 8 → 3 MiB/s settled (every later second within 10 %) in 5, 8 and 5 s, with last-5 s means of 3.09, 3.21 and 3.25 (wire 3.22, 3.12, 3.31). 3 → 12 MiB/s settled in 3 s in every run, at 11.95, 11.95 and 11.96 (wire 12.61, 12.53, 12.66). The gate applies a change within 200 ms; the rest is tool reporting and socket buffers.
- Transfers joining and finishing, 6 MiB/s: 2 running gave 5.97, 5.94 and 5.97; 4 running gave 5.80, 5.95 and 6.07 (wire 8.41, 8.78, 7.45 from new-connection bursts); back to 2 gave 5.97, 5.98 and 5.98.
- Cost with no limit, 3 transfers on 2 GiB sources, load 8–11: direct 451, 436 and 457 MiB/s at 0.004–0.005 engine CPU-s/GiB; through the gate 494, 511 and 387 MiB/s at 1.03, 1.12 and 1.10 CPU-s/GiB. That is about 12 % of one core at 1 Gbit/s, and only while the setting is on.
- Not measured: streams yt-dlp hands to FFmpeg. Torrents are not held to a share (see [`KNOWN_ISSUES.md`](KNOWN_ISSUES.md)).

**After the review fixes (`0da7065`), 2026-12-24.** Same harness, limit 8 MiB/s, 10 s windows. The sources were capped at 40–45 MiB because the disk was nearly full, and the machine was shared (load average 8–15). Three runs each; MiB/s for the tools, with the standard deviation in brackets and the wire rate in parentheses:

- 3 transfers (aria2, curl, yt-dlp): 7.94 [0.21] (10.05), 7.99 [0.04] (10.14), 7.92 [0.21] (10.15).
- 6 transfers (2 of each): 7.67 [0.55] (10.48), 7.73 [0.55] (10.55), 7.67 [0.60] (10.45).
- The old build (`4f7fbd7`) and the fixed build were run alternately on the same 40 MiB sources (3 transfers):
  - tools: 7.98 and 7.93 (old) against 7.92 and 7.99 (fixed);
  - wire: 10.14 and 10.00 (old) against 10.14 and 9.99 (fixed).

The wire rate is higher than in the runs above because the sources are smaller, not because of the fix: aria2 replaces connections more often, and each closed connection discards its socket buffers. The no-limit cost runs were not repeated, because their 2 GiB sources would not fit on the disk.
