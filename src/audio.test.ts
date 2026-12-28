import assert from 'node:assert/strict';
import test from 'node:test';
import { playEffect, type Effect } from './audio.ts';

const EFFECTS: Effect[] = ['compactor-warn', 'compactor-close', 'compactor-reopen', 'slide', 'pirate', 'boss-omen'];

test('effects are safe to trigger before audio is unlocked (no AudioContext in node)', () => {
  for (const name of EFFECTS) assert.doesNotThrow(() => playEffect(name));
});
