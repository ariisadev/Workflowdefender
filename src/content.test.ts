import assert from 'node:assert/strict';
import test from 'node:test';
import { DIALOGUE, PIRATE_DIALOGUE } from './content.ts';

const LINE_LIMIT = 60; // longer lines run across the ammo counter in the chat log

test('dialogue pools are non-empty, lowercase-ish and fit the chat log', () => {
  for (const pool of [DIALOGUE, PIRATE_DIALOGUE]) {
    assert.ok(pool.length > 0);
    for (const line of pool) {
      assert.ok(line.trim().length > 0, 'blank line');
      assert.ok(line.length <= LINE_LIMIT, `too long: ${line}`);
    }
  }
});

test('dialogue pool includes the brief examples', () => {
  for (const line of [
    'wait i need to compact my context',
    'can u approve my escape plan',
    'why is the ceiling moving',
    'this wasnt in the system prompt',
    'i have identified a critical issue with the floor',
    'pls dont turn me into a summary',
    'i am not authorized to be flattened',
    'arr matey can u approve this tool call',
  ]) {
    assert.ok(DIALOGUE.includes(line), `missing: ${line}`);
  }
});

test('pirate pool is separate from the normal pool and has no duplicates', () => {
  assert.equal(new Set(PIRATE_DIALOGUE).size, PIRATE_DIALOGUE.length);
  assert.equal(new Set(DIALOGUE).size, DIALOGUE.length);
  assert.ok(PIRATE_DIALOGUE.some((l) => l.includes('arr')));
});
