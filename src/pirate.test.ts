import assert from 'node:assert/strict';
import test from 'node:test';
import { pirateDiscovered, recordPirateDiscovery } from './pirate.ts';

test('Pirate Token discovery survives reopening the inventory', () => {
  const values = new Map<string, string>();
  const storage = () => ({
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => { values.set(key, value); },
  });
  assert.equal(pirateDiscovered(storage()), false);
  recordPirateDiscovery(storage());
  assert.equal(pirateDiscovered(storage()), true);
});
