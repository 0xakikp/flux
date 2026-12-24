# Performance report

Measured on 2026-12-24. Every number below comes from a run of the scripts in `scripts/perf/`; none is estimated. Anyone can repeat them.

**Machine:** Apple M1 Max, macOS 26.5.2, Node 22.23.1, Chrome 159 headless at 1280 × 800 (device scale 1). The desktop app uses WKWebView, not Chrome, so absolute times in the app will differ. The before and after comparison is like for like.

## Interface: the Downloads queue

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

## Engine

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
