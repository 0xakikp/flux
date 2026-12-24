# Known issues

Open problems in FLUX 3.0 development builds, newest first. Each links to the audit that found it. Fixed items are listed at the end.

## Engine

| Issue | Impact | Status |
| --- | --- | --- |
| Site passwords for video sites are stored unencrypted, in an owner-only file | Readable by anything running as your account | Planned: Keychain storage |
| Pairing trusts the engine that answers when the extension pairs | A program squatting on port 3001 while FLUX is closed could pose as FLUX during pairing | Pair while FLUX is open; allow only codes you started |
| Speed limits apply per transfer; changes do not reach running transfers | Limits behave differently from what the CLI describes | Planned (needs aria2 RPC) |

## Desktop and interface

| Issue | Impact | Status |
| --- | --- | --- |
| The download folder can be changed only at startup, with `FLUX_DOWNLOAD_DIR` | Settings shows the folder but cannot move it | Planned (the queue's state lives in that folder and would have to move with it) |
| Media Studio preview paths assume `/` | Preview fails on Windows | Planned |
| Not yet tried with VoiceOver | The semantics are checked in the DOM only | Planned |
| The Content Security Policy and the narrower window permissions are only partly tried in the packaged app | A scratch build loaded its page and reached its engine (requests and the progress socket). Media, thumbnails, the title bar and menu events were checked only in Chrome; a missed source or permission would show as a blank image or video, or a title bar that does not drag | Planned (release candidate, by hand) |
| The macOS menu bar and Open have not been used in the running app | They compile, and their rules are unit-tested; clicking through them waits for a scratch build that does not touch the installed app | Planned (release candidate) |
| "Download again" for a signed-in source cannot reuse the browser session | The repeat may be refused by the site | Planned |
| The hidden Media Studio and the Graphs panel still re-render on progress updates | Extra work while downloading | Planned |

## Platforms

- macOS (Apple silicon) is the only platform tested at runtime. Windows and Linux bundles are configured but have not been built or run.
- On Windows, tools are not yet grouped with the engine: if the engine is killed, curl, yt-dlp or FFmpeg can keep running (aria2 still exits). macOS and Linux stop them; only macOS was tested.
- Open on Windows passes the file to `explorer.exe`, which may misread a name that contains a comma. Untested, like the rest of Windows.
- Release builds are ad-hoc signed. Developer ID signing and notarization need a paid Apple account, which is the owner's decision.

## Engine API hardening

The engine listens on loopback only, answers only requests addressed to this machine, and requires a token on every request. The remediation status of each finding is in [`SECURITY_REVIEW.md`](SECURITY_REVIEW.md).

## Fixed in 3.0 development

- Every test run left a few temporary folders behind: a folder was removed before its engine stopped, and the engine saved its state into it on the way out. Engine tests now take folders from `backend/test/scratch.mjs`, which removes them after every engine in the file has stopped.
- If the desktop app was killed or crashed while its engine still had log lines to write, the engine could stay running forever with its port closed, retrying the write to the app that was gone. Log lines are now written at once, and the engine exits.
- Dead magnets and seeding torrents held queue slots indefinitely. A torrent that receives nothing for 10 minutes now stops with a clear message, and seeding no longer counts toward transfers at once.
- After a restart the queue resumed newest first and forgot "Download next". Its order is now saved.
- Every list request carried each transfer's speed history, over half of its bytes, and the whole state file was rewritten every second while anything moved (241.5 MB in 30 s at 10,000 records). Lists now leave the history out, and progress alone is saved every 15 s (16.1 MB in the same test).
- Killing or crashing the engine left curl, yt-dlp and the FFmpeg they start running, and cancelling a video could leave FFmpeg behind. Each tool now runs in a process group of its own, a cancel stops the whole group, and a watchdog stops every remaining group when the engine ends in any way.
- With `FLUX_TOR_DEFAULT` on, a download could not opt out of Tor and every torrent was refused. An explicit choice now wins, torrents do not take the default, and the default can be set in Settings.
- Transfers at once, automatic retries and the Tor default could be set only with environment variables, before the engine started. They are now in Settings, apply at once and are kept across restarts.
- The inspector, Appearance and layout, Graphs panel and Media Studio tabs were toggle buttons that screen readers did not announce as tabs. They are now tab lists with labelled panels and arrow-key movement.
- `flx remove`, `flx rm` and `flx clear` deleted downloaded files. They now keep them unless `--delete-files` is given, and the API's default is to keep files too.
- A damaged `state.json` was overwritten, losing the queue. Writes are now atomic, the last good copy is kept as `state.json.bak`, and an unreadable file is set aside as `state.json.corrupt-<time>`.
- Right after startup the API answered before saved history had loaded, so existing transfers briefly looked missing.
- aria2 kept running after the engine was killed, and read personal `aria2.conf` and `.curlrc` files.
- Downloaded files had no macOS quarantine attribute.
- Archives were unpacked automatically, including links that pointed outside the download folder. Extraction is now opt-in and refuses archives with links. File routes no longer follow links out of the folder.
- "Route through Tor" resolved names outside Tor, and torrents could be marked as Tor-routed although peer traffic was not. Tor now uses `socks5h`, and torrents refuse Tor with a clear message.
- `flx torrent` sent the wrong field and always failed.
- Rejected links (for example a torrent with Tor on) returned a server error instead of a clear message.
- Vulnerable dependency versions (`npm audit` is clean for the engine and the interface).
- Any program or account on the machine could control the engine, and clients trusted whatever answered on port 3001. Every request now needs a token, clients verify the engine before sending it, and the extension pairs with a code.
- Site passwords were passed to yt-dlp on the command line.
- Stopping the engine could hang while a refused WebSocket connection stayed open.
- The queue re-rendered every row on every progress message and drew every row. Rows are now memoized, long queues render only the visible window, and progress messages are merged per frame ([`PERFORMANCE_REPORT.md`](PERFORMANCE_REPORT.md)).
- One in-flight request disabled every row's actions, and a hung engine kept them disabled. Pending state is per transfer, and requests time out.
- Clicking outside New download, Engine settings or Torrent limits closed them and lost the input. Only read-only dialogs close that way now, and links waiting for review are never dropped silently.
- A search or filter removed hidden transfers from the selection for good.
- The two "Download again" actions behaved differently. Both now add a new record.
- The inspector jumped to another transfer when the one it showed finished.
- Some text was below 4.5:1 contrast, and form field borders were below 3:1.
- The queue had no grid semantics, every row added tab stops, closing the inspector lost the row, and completions and failures were never announced.

Sources: [`audit/ENGINE_AUDIT.md`](audit/ENGINE_AUDIT.md), [`audit/FRONTEND_AUDIT.md`](audit/FRONTEND_AUDIT.md), [`audit/FEATURE_INVENTORY.md`](audit/FEATURE_INVENTORY.md) and [`SECURITY_REVIEW.md`](SECURITY_REVIEW.md).
