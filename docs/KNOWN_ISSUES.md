# Known issues

Open problems in FLUX 3.0 development builds, newest first. Each links to the audit that found it. Fixed items are listed at the end.

## Engine

| Issue | Impact | Status |
| --- | --- | --- |
| Killing the engine can leave yt-dlp, curl or FFmpeg running (aria2 now exits with the engine) | A transfer can continue after a crash | Planned: process groups |
| Site passwords for video sites are stored unencrypted (owner-only file) and passed to yt-dlp as arguments | Other local users can see them in `ps` | Planned: Keychain storage and a private config file |
| Dead magnets and seeding torrents hold queue slots indefinitely | Other transfers wait | Planned |
| After a restart the queue resumes newest-first | Surprising order | Planned |
| Speed limits apply per transfer; changes do not reach running transfers | Limits behave differently from what the CLI describes | Planned (needs aria2 RPC) |

## Desktop and interface

| Issue | Impact | Status |
| --- | --- | --- |
| Every progress message re-renders the whole queue, and the list is not virtualized | Slows down with thousands of transfers | Planned (performance phase) |
| Clicking outside a dialog closes it, including New download with pasted links | Lost input | Planned |
| One in-flight request disables the whole queue's actions | Clicks are ignored while a request runs | Planned |
| The two "Download again" actions behave differently | Confusing history | Planned |
| Media Studio preview paths assume `/` | Preview fails on Windows | Planned |
| Some faint text is below 4.5:1 contrast | Readability | Planned (design system) |

## Platforms

- macOS (Apple silicon) is the only platform tested at runtime. Windows and Linux bundles are configured but have not been built or run.
- Release builds are ad-hoc signed. Developer ID signing and notarization need a paid Apple account, which is the owner's decision.

## Engine API hardening

The engine listens on loopback only, answers only requests addressed to this machine, and accepts browser requests only from FLUX's own origins. Authentication of local clients (the app, the CLI and the extension) is in progress. The full security review will be published with that change.

## Fixed in 3.0 development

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

Sources: [`audit/ENGINE_AUDIT.md`](audit/ENGINE_AUDIT.md), [`audit/FRONTEND_AUDIT.md`](audit/FRONTEND_AUDIT.md), [`audit/FEATURE_INVENTORY.md`](audit/FEATURE_INVENTORY.md) and the security review.
