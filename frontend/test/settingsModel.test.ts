// Run with: node --test frontend/test/*.test.ts
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  engineSections,
  groupRows,
  highlight,
  minutesLabel,
  networkWaitChoices,
  searchSettings,
  sectionKeywords,
  sectionSummaries,
  settingsSections,
  splitNote,
  type SettingText,
} from '../src/settingsModel.ts';

test('the network wait offers whole steps in range, and always the value that applies', () => {
  assert.deepEqual(networkWaitChoices(30), [0, 5, 10, 15, 30, 60, 120, 240, 480, 1440]);
  assert.deepEqual(networkWaitChoices(30, [0, 60]), [0, 5, 10, 15, 30, 60]);
  // A variable may set a value the list does not offer, such as FLUX_NETWORK_WAIT=0.5.
  assert.deepEqual(networkWaitChoices(0.5, [0, 15]), [0, 0.5, 5, 10, 15]);
  assert.deepEqual(
    [0, 0.5, 1, 5, 30, 60, 90, 120, 1440].map(minutesLabel),
    ['Off', '30 seconds', '1 minute', '5 minutes', '30 minutes', '1 hour', '90 minutes', '2 hours', '24 hours'],
  );
});

test('FLUX Command finds the network settings under Transfers', () => {
  for (const word of ['network', 'offline', 'resume', 'launch']) assert.match(sectionKeywords.Transfers, new RegExp('\\b' + word + '\\b'));
});

// Direction D's Settings (design review): groups, search and folding explanations.
const rows: SettingText[] = [
  { id: 'folder', section: 'Transfers', group: 'Storage', label: 'Download folder', note: 'Chosen when the engine starts.' },
  { id: 'maxConcurrent', section: 'Transfers', group: 'Queue', label: 'Transfers at once', note: 'Downloads beyond this number wait in the queue.' },
  { id: 'networkWait', section: 'Transfers', group: 'Recovery', label: 'Wait for the network', note: 'When the network or a proxy goes away, a transfer waits.' },
  { id: 'maxRetries', section: 'Transfers', group: 'Queue', label: 'Automatic retries', keywords: 'retry' },
  { id: 'uploadLimit', section: 'Speed', group: 'Torrents', label: 'Torrent upload limit per transfer', note: 'How fast each torrent shares with other peers.' },
  { id: 'limit', section: 'Speed', group: 'Download limit', label: 'Download limit per transfer', note: 'Applies when a torrent starts or resumes.' },
];

test('rows gather under their groups in the order the groups first appear', () => {
  assert.deepEqual(
    groupRows(rows.filter((r) => r.section === 'Transfers')).map((g) => [g.name, g.rows.map((r) => r.id)]),
    [
      ['Storage', ['folder']],
      ['Queue', ['maxConcurrent', 'maxRetries']],
      ['Recovery', ['networkWait']],
    ],
  );
  assert.deepEqual(groupRows([]), []);
});

test('search ranks a match in the name above one in the group, above one in the explanation', () => {
  // "upload" is in one name, and in Speed's own search words, so the other Speed rows follow it.
  assert.deepEqual(searchSettings(rows, 'upload').map((r) => r.id), ['uploadLimit', 'limit']);
  // "torrent" is in a name and a group, and in another row's explanation.
  assert.deepEqual(searchSettings(rows, 'peers').map((r) => r.id), ['uploadLimit']);
  assert.deepEqual(searchSettings(rows, 'torrent').map((r) => r.id), ['uploadLimit', 'limit']);
  // "queue" names a group, and is one of Transfers' search words: the group's rows come first.
  assert.deepEqual(searchSettings(rows, 'queue').map((r) => r.id), ['maxConcurrent', 'maxRetries', 'folder', 'networkWait']);
  // Keywords and the section's own search words find rows too; ties keep the page's order.
  assert.equal(searchSettings(rows, 'retry')[0].id, 'maxRetries');
  assert.ok(searchSettings(rows, 'offline').some((r) => r.section === 'Transfers'));
  // Punctuation and case do not matter, as in FLUX Command.
  assert.deepEqual(searchSettings(rows, 'WAIT for').map((r) => r.id), ['networkWait']);
});

test('an empty search finds nothing, so the page shows its sections', () => {
  assert.deepEqual(searchSettings(rows, ''), []);
  assert.deepEqual(searchSettings(rows, '   '), []);
  assert.deepEqual(searchSettings(rows, 'zzz'), []);
});

test('a long explanation folds after its first sentence; a short one stays whole', () => {
  const long =
    'When the network or a proxy goes away, a transfer waits for it after its retries instead of failing. It tries again after 5, 10, 20 and 40 seconds, then every minute, and carries on from where it stopped. It fails if the network is still down after this long.';
  const [first, rest] = splitNote(long);
  assert.equal(first, 'When the network or a proxy goes away, a transfer waits for it after its retries instead of failing.');
  assert.equal(first + ' ' + rest, long);
  assert.deepEqual(splitNote('Short. Two sentences.'), ['Short. Two sentences.', '']);
  // A long note of one sentence, or one whose next sentence starts with a figure, does not fold.
  const one = 'a'.repeat(250) + '.';
  assert.deepEqual(splitNote(one), [one, '']);
  assert.deepEqual(splitNote('Wait 2.5 seconds. ' + 'b'.repeat(200), 10), ['Wait 2.5 seconds. ' + 'b'.repeat(200), '']);
});

test('the match is marked where the query first appears, ignoring case', () => {
  assert.deepEqual(highlight('Torrent upload limit', 'UPLOAD'), ['Torrent ', 'upload', ' limit']);
  assert.deepEqual(highlight('Theme', 'x'), ['Theme', '', '']);
  assert.deepEqual(highlight('Theme', ' '), ['Theme', '', '']);
});

test('every section has a summary, and only engine sections wait for the engine', () => {
  for (const section of settingsSections) assert.ok(sectionSummaries[section].endsWith('.'));
  assert.deepEqual([...engineSections], ['Transfers', 'Speed', 'Privacy']);
});
