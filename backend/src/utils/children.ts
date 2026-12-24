// Long-running tools (aria2c, curl, yt-dlp, FFmpeg) must never outlive the engine.
//
// On macOS and Linux each tool starts as the leader of a process group of its own, so stopping it
// also stops whatever it started (yt-dlp starts FFmpeg, and packaged yt-dlp builds run as a
// launcher plus a child). One small watchdog shell per engine reads the ids of running groups from
// a pipe. If the engine ends in any way, SIGKILL and crashes included, the pipe closes, and the
// watchdog stops every group still listed: politely first, then for good two seconds later.
//
// Windows keeps plain child processes for now (see docs/KNOWN_ISSUES.md).
import { spawn, type ChildProcess, type ChildProcessByStdio, type SpawnOptions } from 'node:child_process';
import type { Socket } from 'node:net';
import type { Readable } from 'node:stream';

const groups = process.platform !== 'win32';

// Lines are "+<id>" when a group starts and "-<id>" when it ends; anything else is ignored. The
// shell ignores the signals a terminal or a group kill would send, so only end of input stops it.
export const watchdogScript = `trap '' INT TERM HUP
running=
while IFS= read -r line; do
  id=\${line#?}
  case $id in ''|*[!0-9]*) continue ;; esac
  case $line in
    +*) running="$running $id" ;;
    -*) kept=; for g in $running; do [ "$g" = "$id" ] || kept="$kept $g"; done; running=$kept ;;
  esac
done
[ -n "$running" ] || exit 0
for g in $running; do kill -s TERM -- "-$g" 2>/dev/null; done
sleep 2
for g in $running; do kill -s 0 -- "-$g" 2>/dev/null && kill -s KILL -- "-$g" 2>/dev/null; done
exit 0
`;

const live = new Set<number>();
let watchdog: ChildProcess | undefined;

function tell(line: string) {
  if (!watchdog) {
    try {
      const shell = spawn('/bin/sh', ['-c', watchdogScript], { stdio: ['pipe', 'ignore', 'ignore'], detached: true });
      shell.on('error', () => undefined);
      shell.once('exit', () => {
        if (watchdog === shell) watchdog = undefined;
      });
      shell.stdin!.on('error', () => undefined);
      // Neither the watchdog nor its pipe may keep the engine running.
      shell.unref();
      (shell.stdin as Socket).unref();
      watchdog = shell;
      // A replacement watchdog learns about the groups that are already running.
      for (const id of live) if ('+' + id !== line) shell.stdin!.write('+' + id + '\n');
    } catch {
      return;
    }
  }
  watchdog.stdin!.write(line + '\n');
}

/** Starts a tool, with output piped and no input, in a process group that ends when the engine ends. */
export function spawnTool(
  command: string,
  args: readonly string[],
  options: Omit<SpawnOptions, 'stdio' | 'detached'> = {},
): ChildProcessByStdio<null, Readable, Readable> {
  const child = spawn(command, args, { ...options, stdio: ['ignore', 'pipe', 'pipe'], detached: groups });
  const id = child.pid;
  if (groups && id) {
    live.add(id);
    tell('+' + id);
    child.once('exit', () => {
      live.delete(id);
      tell('-' + id);
    });
  }
  return child;
}

/** Stops a tool and everything it started. */
export function stopTool(child: ChildProcess, signal: NodeJS.Signals = 'SIGTERM') {
  if (child.exitCode !== null || child.signalCode !== null) return;
  if (groups && child.pid && live.has(child.pid)) {
    try {
      process.kill(-child.pid, signal);
      return;
    } catch {
      // The group is already gone; signal the process itself below.
    }
  }
  child.kill(signal);
}
