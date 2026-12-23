# Known issues

Open problems in FLUX 3.0 development builds, newest first. Each links to the audit that found it. Fixed items move to the changelog.

## Engine

| Issue | Impact | Status |
| --- | --- | --- |
| `flx remove`, `flx rm` and `flx clear <status>` delete downloaded files as well as queue entries (the desktop app keeps files by default) | Data loss for CLI users who expect the app's behaviour | Fix planned: keep files unless `--delete-files` is given |
| A corrupt `state.json` is replaced on the next save, losing the queue and history | Data loss after a crash mid-write | Fix planned: atomic writes, a backup and quarantine of unreadable files |
| Killing the engine leaves aria2c processes running; resuming can start a second process on the same file | Duplicate transfers and wasted bandwidth | Fix planned: `--stop-with-process` and process groups |
| Downloaded files carry no macOS quarantine attribute | Gatekeeper's first-launch check is skipped for downloaded apps | Fix planned |
| Dead magnets and seeding torrents hold queue slots indefinitely | Other transfers wait | Planned |
| After a restart the queue resumes newest-first | Surprising order | Planned |
| Speed limits apply per transfer; changes do not reach running transfers | Limits behave differently from what the CLI describes | Planned (needs aria2 RPC) |
| `flx torrent` sends the wrong field and always fails | CLI torrents do not work | Fix planned |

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

The engine listens on loopback only. Hardening of how local clients authenticate to it is in progress; details will be published with the fixes.

Sources: [`audit/ENGINE_AUDIT.md`](audit/ENGINE_AUDIT.md), [`audit/FRONTEND_AUDIT.md`](audit/FRONTEND_AUDIT.md) and the security review.
