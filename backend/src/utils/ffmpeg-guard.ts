// FFmpeg for yt-dlp when a transfer carries a browser session or a site login.
//
// When yt-dlp hands a stream to FFmpeg (a live stream, or an HLS playlist its own downloader cannot
// read), it gives FFmpeg the stream's address, its cookies (-cookies) and its headers (-headers) on
// FFmpeg's command line, which every account on the Mac can read with ps. For such transfers FLUX
// asks yt-dlp to use its own downloader for HLS and DASH and to leave live streams alone
// (services/transfer.ts). This guard is the last line: yt-dlp gets it as its FFmpeg, and it runs the
// real FFmpeg only for work on local files (joining streams, converting). An FFmpeg run that would
// read from the network, or that is given cookies or a Cookie or Authorization header, exits at once
// with GUARD_REFUSED on standard error instead, so the session never reaches a long-running FFmpeg.
// The refused run's own command line exists only for the moment the check takes.
//
// The guard is a POSIX shell script in this engine's private folder (0700, removed at exit). Nothing
// happens when this module is imported.
import { chmod, mkdir, symlink, writeFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { privateTemp, runDir } from './private-temp.js';

/** What the guard prints on standard error when it refuses a run. */
export const GUARD_REFUSED = 'FLUX_FFMPEG_REFUSED';

const quote = (text: string) => "'" + text.replaceAll("'", "'\\''") + "'";

/** The guard's shell script, which runs `real` for local work only. */
export function guardScript(real: string): string {
  return [
    '#!/bin/sh',
    '# Written by FLUX for one engine run: see backend/src/utils/ffmpeg-guard.ts.',
    'refuse=',
    'next=',
    'argc=$#',
    'while [ "$argc" -gt 0 ]; do',
    '  arg=$1; shift; argc=$((argc - 1))',
    '  case "$next" in',
    '    input) case "$arg" in file:*|pipe:*|/*) ;; *:*) refuse=1 ;; esac ;;',
    '    header) case "$arg" in *[Cc][Oo][Oo][Kk][Ii][Ee]:*|*[Aa][Uu][Tt][Hh][Oo][Rr][Ii][Zz][Aa][Tt][Ii][Oo][Nn]:*) refuse=1 ;; esac ;;',
    '  esac',
    '  next=',
    '  case "$arg" in',
    '    -i) next=input; set -- "$@" -protocol_whitelist file,pipe ;;',
    '    -headers) next=header ;;',
    '    -cookies) refuse=1 ;;',
    '  esac',
    '  set -- "$@" "$arg"',
    'done',
    'if [ -n "$refuse" ]; then',
    '  echo ' + GUARD_REFUSED + ' >&2',
    '  exit 1',
    'fi',
    'exec ' + quote(real) + ' "$@"',
    '',
  ].join('\n');
}

let emptyLocation: Promise<string> | undefined;

/** A private empty directory prevents yt-dlp from discovering FFmpeg on PATH. */
export function disabledFfmpegLocation(): Promise<string> {
  emptyLocation ??= privateTemp('ffmpeg-disabled-').catch((err) => {
    emptyLocation = undefined;
    throw err;
  });
  return emptyLocation;
}

const made = new Map<string, Promise<string>>();
let count = 0;

/**
 * A folder holding the guard as `ffmpeg` and a link to the real `ffprobe`, for yt-dlp's
 * --ffmpeg-location. Made once per engine run for each FFmpeg.
 */
export function ffmpegGuard(real: string, probe: string | null): Promise<string> {
  const key = real + '\n' + (probe ?? '');
  let folder = made.get(key);
  if (!folder) {
    folder = (async () => {
      const dir = join(runDir(), 'ffmpeg-guard-' + count++);
      await mkdir(dir, { mode: 0o700 });
      await writeFile(join(dir, 'ffmpeg'), guardScript(real), { mode: 0o700 });
      await chmod(join(dir, 'ffmpeg'), 0o700);
      const ffprobe = probe ?? join(dirname(real), 'ffprobe');
      if (existsSync(ffprobe)) await symlink(ffprobe, join(dir, 'ffprobe'));
      return dir;
    })();
    folder.catch(() => made.delete(key));
    made.set(key, folder);
  }
  return folder;
}
