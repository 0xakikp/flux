// Run with: node --test frontend/test/*.test.ts
// What the queue's controls derive from the transfers: the row menu that is still open, the
// transfer the menu bar, ⌘O and FLUX Command act on, Flow's groups and "Retry all", and the counts.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import type { Job } from '../src/downloads.ts';
import { cachedKind, currentTransfer, dayBounds, openMenuFor, pulseCounts, pulseHistory, queueCounts } from '../src/queueModel.ts';
import { groupOf, retryAllTargets } from '../src/flowGroups.ts';
import { transferChoices, type ChoiceFacts } from '../src/actionModel.ts';
import { menuState, type MenuFacts } from '../src/menuModel.ts';

const read = (path: string) => readFileSync(new URL(path, import.meta.url), 'utf8');
let next = 0;
const job = (over: Partial<Job>): Job =>
  ({
    id: 'j' + ++next,
    filename: 'file.zip',
    url: 'https://example.test/file.zip',
    type: 'http',
    status: 'completed',
    progress: 100,
    size: 1,
    downloaded: 1,
    speed: 0,
    connections: 0,
    eta: '',
    createdAt: '',
    category: 'Archives',
    outputPath: '/dl/file.zip',
    ...over,
  }) as Job;
// A Media Studio export the person stopped, as the engine stores it.
const stopped = job({ type: 'convert', status: 'error', error: 'Cancelled by user', filename: 'long.webm', url: 'long.mp4', outputPath: undefined });
const failedExport = job({ type: 'convert', status: 'error', error: 'FFmpeg exited with code 1', filename: 'bad.webm', url: 'bad.mp4', outputPath: undefined });
const failed = (over: Partial<Job> = {}) => job({ status: 'error', error: 'HTTP 404', outputPath: undefined, ...over });

test('a row menu closes with its transfer, so the queue keys work again', () => {
  const a = job({});
  const menu = { id: a.id, x: 10, y: 20 };
  assert.equal(openMenuFor(menu, [a]), menu);
  // Removed by another window, the CLI or a bulk action while its menu was open.
  assert.equal(openMenuFor(menu, []), null);
  assert.equal(openMenuFor(menu, [job({})]), null);
  assert.equal(openMenuFor(null, [a]), null);
});

test('only a transfer someone chose is current; the inspector fallback is not, while it is closed', () => {
  const shown = job({});
  // The inspector closed and nothing picked: File › Open, Show in Finder and ⌘O have nothing to act on.
  assert.equal(currentTransfer({ selected: null, shown, picked: '', inspecting: false }), undefined);
  // The inspector shows it, or it was picked in the list (a click, the arrow keys).
  assert.equal(currentTransfer({ selected: null, shown, picked: '', inspecting: true }), shown);
  assert.equal(currentTransfer({ selected: null, shown, picked: shown.id, inspecting: false }), shown);
  // A pick the list no longer shows does not make the fallback current.
  assert.equal(currentTransfer({ selected: null, shown, picked: 'gone', inspecting: false }), undefined);
  // A selection: the one shown when it is selected, else the first selected.
  const [a, b] = [job({}), job({})];
  assert.equal(currentTransfer({ selected: [a, b], shown: b, picked: '', inspecting: false }), b);
  assert.equal(currentTransfer({ selected: [a, b], shown, picked: '', inspecting: true }), a);
  // Selecting with nothing selected yet: as without a selection.
  assert.equal(currentTransfer({ selected: [], shown, picked: '', inspecting: false }), undefined);
});

test("the menu bar's Open and Show in Finder follow the current transfer and the row menu's rules", () => {
  const facts = (j: Job): ChoiceFacts => ({ status: j.status, type: j.type, url: j.url, outputPath: j.outputPath, error: j.error, media: false });
  const offers = (current: Job | undefined, targets: Job[] = current ? [current] : []) => {
    const choices = current ? transferChoices(current, targets, facts, { desktop: true, mac: true }) : [];
    const on = (id: string) => choices.some((choice) => choice.id === id && choice.enabled);
    return { open: on('open'), reveal: on('reveal') };
  };
  const base: MenuFacts = {
    blocked: false, workspace: 'Downloads', theme: 'graphite', density: 'balanced', presentation: 'flow', graphs: false,
    pane: false, transfers: 1, pausable: false, resumable: false, failed: 0, open: false, reveal: false,
  };
  const done = job({});
  const none = currentTransfer({ selected: null, shown: done, picked: '', inspecting: false });
  assert.deepEqual(offers(none), { open: false, reveal: false });
  assert.equal(menuState({ ...base, ...offers(none) }).enabled.open, false);
  assert.equal(menuState({ ...base, ...offers(none) }).enabled.reveal, false);
  const picked = currentTransfer({ selected: null, shown: done, picked: done.id, inspecting: false });
  assert.deepEqual(offers(picked), { open: true, reveal: true });
  assert.equal(menuState({ ...base, ...offers(picked) }).enabled.open, true);
  // Several selected: the row menu offers neither for a selection, so the menu bar does not either.
  assert.deepEqual(offers(done, [done, job({})]), { open: false, reveal: false });
  // App.tsx reads these from the current transfer, never from the inspector's fallback.
  const app = read('../src/App.tsx');
  const menuBlock = app.slice(app.indexOf('useNativeMenu('), app.indexOf('const emptyState'));
  assert.ok(menuBlock.length > 0 && !menuBlock.includes('detailJob'), 'the menu bar acts on `current`');
  assert.match(app, /jobs\.find\(\(j\) => j\.id === id\) \?\? current;/, '⌘O falls back to the current transfer');
});

test('an export the person stopped is finished in Flow; a failure still needs attention', () => {
  assert.equal(groupOf(stopped), 'finished');
  assert.equal(groupOf(failedExport), 'attention');
  assert.equal(groupOf(failed()), 'attention');
  // A download cancelled with `flx cancel` keeps its Retry, so it stays in Needs attention.
  assert.equal(groupOf(failed({ error: 'Cancelled by user' })), 'attention');
});

test("Flow's Retry all retries only transfers that offer Retry", () => {
  const [a, b] = [failed(), failed({ type: 'youtube' })];
  const list = [job({ status: 'downloading' }), a, failedExport, stopped, b, job({})];
  assert.deepEqual(retryAllTargets(list), [a, b]);
  // Two stopped exports: nothing to retry, so Flow shows no Retry all (it needs two targets).
  assert.deepEqual(retryAllTargets([stopped, { ...stopped, id: 'other' }]), []);
  assert.deepEqual(retryAllTargets([failedExport, a]), [a]);
  const flow = read('../src/Flow.tsx');
  assert.match(flow, /retryAll\(retryable\)/);
  assert.match(flow, /retryable\.length > 1/);
});

test('every count comes from one pass, with each file type worked out once per transfer', () => {
  let calls = 0;
  const kindOf = cachedKind((j: Job) => {
    calls++;
    return j.filename.endsWith('.mp4') ? 'Videos' : 'Archives';
  });
  const video = job({ filename: 'clip.mp4', status: 'downloading', useTor: true });
  const jobs = [video, job({}), job({ status: 'paused' }), failed(), stopped, job({ type: 'torrent', status: 'downloading', useTor: true })];
  const all = queueCounts(jobs, 'all', kindOf);
  assert.deepEqual(all.views, { 'All transfers': 6, Active: 2, Queued: 0, Paused: 1, Completed: 1, Failed: 1 });
  assert.deepEqual(all.allViews, all.views);
  assert.deepEqual(Object.fromEntries(all.types), { Videos: 1, Archives: 5 });
  // Tor is counted for web downloads only.
  assert.equal(all.torRequests, 1);
  // The views follow the file type; FLUX Command's counts and the types do not.
  const videos = queueCounts(jobs, 'Videos', kindOf);
  assert.deepEqual(videos.views, { 'All transfers': 1, Active: 1, Queued: 0, Paused: 0, Completed: 0, Failed: 0 });
  assert.deepEqual(videos.allViews, all.views);
  // Each transfer object's type was worked out once, over both passes; a new object is worked out again.
  assert.equal(calls, jobs.length);
  queueCounts([...jobs.slice(1), { ...video }], 'all', kindOf);
  assert.equal(calls, jobs.length + 1);
});

test("FLUX Pulse counts in one pass: a stopped export needs no attention; today is the local day", () => {
  const now = new Date(2026, 11, 25, 15, 30);
  const day = dayBounds(now);
  assert.deepEqual(day, [new Date(2026, 11, 25).getTime(), new Date(2026, 11, 26).getTime()]);
  const at = (h: number, d = 25) => new Date(2026, 11, d, h).toISOString();
  const jobs = [
    job({ status: 'downloading' }),
    job({ status: 'queued' }),
    job({ status: 'queued', waiting: 'network' }),
    job({ status: 'paused' }),
    failed(),
    stopped,
    job({ completedAt: at(0) }),
    job({ completedAt: at(23) }),
    job({ completedAt: at(23, 24) }),
    job({ completedAt: at(0, 26) }),
    job({ completedAt: 'not a time' }),
  ];
  assert.deepEqual(pulseCounts(jobs, day), { active: 1, queued: 2, paused: 1, failed: 1, finishedToday: 2 });
});

test('the Pulse history stays the same array while a full window shows nothing moving', () => {
  const idle = Array(4).fill(0);
  assert.equal(pulseHistory(idle, 0, false, 4), idle);
  assert.deepEqual(pulseHistory(idle, 1.5, false, 4), [0, 0, 0, 1.5]);
  // Until the window is full, every second is a reading of its own.
  assert.deepEqual(pulseHistory([0, 0], 0, false, 4), [0, 0, 0]);
  // A reading after a moving one still moves the window.
  assert.deepEqual(pulseHistory([0, 0, 0, 2], 0, false, 4), [0, 0, 2, 0]);
  // After a gap in sampling, the chart starts again.
  assert.deepEqual(pulseHistory(idle, 0, true, 4), [0]);
});
