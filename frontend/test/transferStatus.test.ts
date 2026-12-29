// Run with: node --test frontend/test/*.test.ts
import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { Job } from '../src/downloads.ts';
import {
  routeLabel,
  isActive,
  isStoppedExport,
  isWaiting,
  matchesStatus,
  matchesView,
  statusLabel,
  views,
  waitingDetail,
  waitingNote,
} from '../src/transferStatus.ts';

const job = (fields: Partial<Job>) => ({ id: 'a', status: 'downloading', eta: '', ...fields }) as Job;
const now = Date.parse('2026-12-24T10:00:00Z');
const waiting = job({
  status: 'queued',
  eta: 'Retrying',
  waiting: 'network',
  waitingSince: '2026-12-24T09:58:00Z',
  waitingUntil: '2026-12-24T10:28:00Z',
  nextAttemptAt: '2026-12-24T10:00:20Z',
  error: "curl: (7) Failed to connect to example.com port 443 after 3 ms: Couldn't connect to server",
});
const counts = (jobs: Job[]) => Object.fromEntries(views.map((v) => [v, jobs.filter((j) => matchesView(j, v)).length]));

test('a transfer waiting for its network counts under Active, not Queued, and is not moving data', () => {
  const checking = { ...waiting, status: 'downloading' as const, nextAttemptAt: undefined };
  for (const j of [waiting, checking]) {
    assert.equal(isWaiting(j), true);
    assert.equal(isActive(j), false, 'no data moves while it waits, even during a check');
    assert.equal(matchesView(j, 'Active'), true);
    assert.equal(matchesView(j, 'Queued'), false);
  }
  const list = [
    waiting,
    checking,
    job({ status: 'downloading' }),
    job({ status: 'seeding' }),
    job({ status: 'queued', eta: 'Queued' }),
    job({ status: 'queued', eta: 'Retrying' }),
    job({ status: 'paused' }),
    job({ status: 'error' }),
    job({ status: 'completed' }),
  ];
  assert.deepEqual(counts(list), {
    'All transfers': 9,
    Active: 4,
    Queued: 2,
    Paused: 1,
    Completed: 1,
    Failed: 1,
  });
  assert.equal(list.filter(isActive).length, 2);
});

test('rows say what a waiting transfer is doing, with a countdown to the next try', () => {
  assert.equal(statusLabel(waiting), 'Waiting for network');
  assert.equal(statusLabel(job({ status: 'queued', eta: 'Retrying' })), 'Retrying');
  assert.equal(statusLabel(job({ status: 'queued', eta: 'Queued' })), 'Queued');
  assert.equal(statusLabel(job({ status: 'error' })), 'Failed');
  assert.equal(waitingNote(waiting, now), 'Waiting for network · next try in 20 s');
  assert.equal(waitingNote({ ...waiting, nextAttemptAt: '2026-12-24T10:01:00Z' }, now), 'Waiting for network · next try in 1 min');
  assert.equal(waitingNote({ ...waiting, nextAttemptAt: '2026-12-24T09:59:59Z' }, now), 'Waiting for network · trying again shortly');
  assert.equal(waitingNote({ ...waiting, status: 'downloading', nextAttemptAt: undefined }, now), 'Waiting for network · trying now');
  assert.equal(waitingNote(job({ status: 'queued' }), now), '');
});

test('the inspector says since when, through which route, and when FLUX gives up', () => {
  const time = (ms: number) => new Date(ms).toISOString().slice(11, 16);
  assert.equal(
    waitingDetail(waiting, time),
    'The source has not been reachable since 09:58. FLUX tries again from time to time and carries on from where it stopped. If the network is still down at 10:28, the transfer fails.',
  );
  assert.match(waitingDetail({ ...waiting, useTor: true, proxy: 'socks5h://127.0.0.1:9050' }, time), /tries again through Tor from time/);
  assert.match(waitingDetail({ ...waiting, proxy: 'http://proxy.example:8080' }, time), /tries again through its proxy from time/);
  assert.equal(waitingDetail(job({ status: 'queued' }), time), '');
});

test('the inspector names the route a transfer was given, and says what a direct torrent exposes', () => {
  assert.equal(routeLabel({ useTor: true, proxy: 'socks5h://127.0.0.1:9050', type: 'http' }), 'Tor');
  assert.equal(routeLabel({ proxy: 'socks5://10.0.0.2:1080', type: 'youtube' }), 'SOCKS5 proxy · 10.0.0.2:1080');
  assert.equal(routeLabel({ proxy: 'http://proxy.example:3128', type: 'http' }), 'HTTP proxy · proxy.example:3128');
  // The engine sends an address it could not read as ***@host; it is shown as it came.
  assert.equal(routeLabel({ proxy: '***@proxy.example', type: 'http' }), 'Proxy · ***@proxy.example');
  assert.equal(routeLabel({ useTor: false, type: 'magnet' }), 'Direct · peers and trackers see your IP address');
  assert.equal(routeLabel({ type: 'torrent' }), 'Direct · peers and trackers see your IP address');
  assert.equal(routeLabel({ useTor: false, type: 'http' }), 'Direct');
});

test('an export the person stopped is not a failure: not in Failed, and labelled Stopped', () => {
  const stopped = job({ type: 'convert', status: 'error', error: 'Cancelled by user' });
  assert.equal(isStoppedExport(stopped), true);
  assert.equal(matchesView(stopped, 'Failed'), false);
  assert.equal(matchesView(stopped, 'All transfers'), true);
  assert.equal(matchesStatus(stopped, 'error'), false);
  assert.equal(matchesStatus(stopped, 'any'), true);
  assert.equal(statusLabel(stopped), 'Stopped');
  // An export that failed on its own is a failure; so is a download cancelled with `flx cancel`,
  // which keeps its Retry.
  for (const failed of [
    job({ type: 'convert', status: 'error', error: 'FFmpeg exited with code 1' }),
    job({ type: 'http', status: 'error', error: 'Cancelled by user' }),
  ]) {
    assert.equal(isStoppedExport(failed), false);
    assert.equal(matchesView(failed, 'Failed'), true);
    assert.equal(matchesStatus(failed, 'error'), true);
    assert.equal(statusLabel(failed), 'Failed');
  }
});
