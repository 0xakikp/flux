// Shared by the popup and the review window: how the engine's readings are shown. Every figure
// here is one the engine reported (aria2, curl, yt-dlp or FFmpeg through FLUX); nothing is
// estimated in the browser. Pure functions, checked in desktop/test/extension-handoff.test.mjs.

function bytes(n) {
  if (!Number.isFinite(n) || n <= 0) return '0 B';
  const units = ['B', 'KB', 'MB', 'GB', 'TB'];
  const i = Math.min(units.length - 1, Math.floor(Math.log2(n) / 10));
  return Number((n / 1024 ** i).toFixed(1)) + ' ' + units[i];
}

/** The engine reports rates in MB/s. */
const rate = (mbPerSecond) => bytes((mbPerSecond || 0) * 1048576) + '/s';

/** aria2 ("7m46s", "1h2m") or yt-dlp ("466s") estimates, as "7m 46s", "1h 2m". Empty when unknown. */
function timeLeft(eta) {
  const parts = /^(?:(\d+)h)?(?:(\d+)m)?(?:(\d+)s)?$/.exec(String(eta || ''));
  if (!parts || !parts[0]) return '';
  let total = +(parts[1] || 0) * 3600 + +(parts[2] || 0) * 60 + +(parts[3] || 0);
  if (!total) return '';
  const h = Math.floor(total / 3600);
  total -= h * 3600;
  const m = Math.floor(total / 60);
  const s = total - m * 60;
  if (h) return h + 'h ' + m + 'm';
  if (m) return m + 'm ' + String(s).padStart(2, '0') + 's';
  return s + 's';
}

const percent = (job) => Math.max(0, Math.min(100, Math.floor(job.progress || 0)));

// The same lifecycle groups as FLUX's Flow view: what each transfer needs from the person.
const groupNames = { motion: 'In motion', attention: 'Needs attention', next: 'Up next', finished: 'Finished' };
function groupOf(job) {
  if (['downloading', 'converting', 'seeding'].includes(job.status)) return 'motion';
  if (job.status === 'error') return 'attention';
  if (job.status === 'completed') return 'finished';
  return 'next';
}
/**
 * The queue in lifecycle groups, newest first inside each (the engine's order). Each group shows
 * at most `limits[group]` transfers and counts the rest, which FLUX itself lists.
 */
function groupJobs(jobs, limits = { motion: 6, attention: 3, next: 3, finished: 4 }) {
  const groups = Object.keys(groupNames).map((group) => ({ group, name: groupNames[group], jobs: [], total: 0, more: 0 }));
  const byName = Object.fromEntries(groups.map((g) => [g.group, g]));
  for (const job of jobs || []) {
    const g = byName[groupOf(job)];
    g.total++;
    if (g.jobs.length < (limits[g.group] ?? Infinity)) g.jobs.push(job);
    else g.more++;
  }
  return groups.filter((g) => g.total > 0);
}

/** A failed transfer's engine message as a short sentence a person can act on (as FLUX shows it). */
function diagnosis(error = '') {
  if (/ENOSPC|No space left|Errno 28|not enough disk space/i.test(error)) return 'The disk is full';
  if (/curl:\s*\(23\)|Failure writing output|Failed to write into|EACCES|EROFS|read-only file system/i.test(error))
    return 'The file could not be written';
  if (/timed?\s*out|timeout|curl:\s*\(28\)/i.test(error)) return 'Connection timed out';
  if (/certificate|SSL|TLS/i.test(error)) return 'The secure connection failed';
  if (/403|401|sign in|forbidden/i.test(error)) return 'The source denied access';
  if (/404|410|not found/i.test(error)) return 'The source could not be found';
  if (/ENOTFOUND|resolve host|name resolution/i.test(error)) return 'The hostname could not be resolved';
  if (/curl:\s*\(7\)|ECONNREFUSED|connection refused|couldn.t connect to server/i.test(error))
    return 'The server refused the connection';
  return error || 'FLUX could not finish this transfer';
}

/** "85.8 MB of 250 MB", or what is known of it. */
function received(job) {
  if (job.size > 0) return bytes(job.downloaded || 0) + ' of ' + bytes(job.size);
  return job.downloaded > 0 ? bytes(job.downloaded) : '';
}

/** The line under a transfer's name. `state` names the colour of its signal, if any. */
function transferLine(job) {
  const join = (...parts) => parts.filter(Boolean).join(' · ');
  switch (job.status) {
    case 'downloading':
      return { text: join(percent(job) + '%', received(job)) };
    case 'converting':
      return { state: 'live', label: 'Converting', text: join(percent(job) + '%') };
    case 'seeding':
      return { state: 'live', label: 'Seeding', text: join(job.size > 0 ? bytes(job.size) : '') };
    case 'paused':
      return { state: 'wait', label: 'Paused', text: join(job.progress > 0 ? percent(job) + '%' : '', received(job)) };
    case 'queued':
      return { state: 'wait', label: 'Queued', text: join(job.size > 0 ? bytes(job.size) : '') };
    case 'error':
      return { state: 'fail', label: diagnosis(job.error), text: '' };
    case 'completed':
      return { state: 'done', label: 'Saved', text: join(job.size > 0 ? bytes(job.size) : '') };
    default:
      return { text: String(job.status || '') };
  }
}

/** The one action a transfer offers here, as the engine names it, or null. */
function transferAction(job) {
  if (job.type === 'convert') return null;
  return { queued: 'Pause', downloading: 'Pause', seeding: 'Pause', paused: 'Resume', error: 'Retry' }[job.status] || null;
}

// The header's line: one reading of the engine's total rate per poll while the popup is open.
// After a gap (the popup was idle or the engine away) the line starts again, so it never joins
// readings that were not taken one after another.
const SAMPLES = 30;
function pushReading(history, value, now, lastAt, gap = 4000) {
  if (!Number.isFinite(value) || value < 0) return history;
  if (lastAt && now - lastAt > gap) return [value];
  return [...history.slice(1 - SAMPLES), value];
}
/**
 * An SVG path for the readings, newest at the right edge, scaled to the visible peak. The width
 * holds between ten readings and SAMPLES: a popup opened a moment ago draws a short line rather
 * than a speck, and a full line keeps a fixed step per reading.
 */
function sparkline(values, width, height) {
  if (!values.length) return null;
  const peak = Math.max(0.05, ...values) * 1.3;
  const span = Math.min(SAMPLES, Math.max(values.length, 10));
  const step = width / (span - 1);
  const offset = width - step * (values.length - 1);
  const y = (v) => height - 1 - ((height - 3) * v) / peak;
  const points = values.map((v, i) => [offset + i * step, y(v)]);
  const line = points.map(([px, py], i) => (i ? 'L' : 'M') + px.toFixed(1) + ' ' + py.toFixed(1)).join(' ');
  return {
    line,
    area: line + ' L' + width + ' ' + height + ' L' + offset.toFixed(1) + ' ' + height + ' Z',
    x: points.at(-1)[0],
    y: points.at(-1)[1],
  };
}

/** How long to wait before looking for FLUX again after the nth failed attempt (0-based). */
const retryDelay = (attempt) => Math.min(10000, 1000 * 2 ** Math.max(0, attempt));

const mediaKinds = { VIDEO: 'Video', AUDIO: 'Audio', STREAM: 'Stream', FILE: 'File' };
/** A short format name from a response's Content-Type, or '' when it says nothing useful. */
function formatOf(type) {
  const t = String(type || '').toLowerCase();
  if (t.includes('mpegurl')) return 'HLS';
  if (t.includes('dash+xml')) return 'DASH';
  if (t === 'audio/mpeg') return 'MP3';
  const sub = t.split('/')[1] || '';
  const name = { quicktime: 'mov', 'x-matroska': 'mkv', 'x-m4a': 'm4a', 'x-flac': 'flac', 'x-wav': 'wav' }[sub] ?? sub;
  return /^[a-z0-9]{2,5}$/.test(name) ? name.toUpperCase() : '';
}
/** The detail line of a detected medium: kind, size when the response said, and the format. */
function mediaLine(entry) {
  return [mediaKinds[entry.kind] || 'Media', entry.size ? bytes(entry.size) : '', formatOf(entry.type)]
    .filter(Boolean)
    .join(' · ');
}

/** A length in seconds, as yt-dlp reports it, as "3:07" or "1:02:03". Empty when unknown. */
function duration(seconds) {
  const total = Math.round(Number(seconds));
  if (!Number.isFinite(total) || total <= 0) return '';
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = String(total % 60).padStart(2, '0');
  return h ? h + ':' + String(m).padStart(2, '0') + ':' + s : m + ':' + s;
}

/** "4:59" until a pairing code expires, from the engine's own expiry time. */
function countdown(until, now) {
  const left = Math.max(0, Math.ceil((until - now) / 1000));
  return Math.floor(left / 60) + ':' + String(left % 60).padStart(2, '0');
}
