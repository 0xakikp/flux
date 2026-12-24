// Run with: node --test frontend/test/*.test.ts
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { minutesLabel, networkWaitChoices, sectionKeywords } from '../src/settingsModel.ts';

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
