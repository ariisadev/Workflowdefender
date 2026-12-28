import assert from 'node:assert/strict';
import test from 'node:test';
import { formatRunTime, recordRun, routeKey, type RunRecords, type RunResult } from './runRecords.ts';

test('speedrun records isolate routes and reject invalid attempts', () => {
  const records: RunRecords = {};
  const run: RunResult = { version: '1', category: 'any', mode: 'bypass', seed: 'A', status: 'complete', valid: true, ms: 3100, splits: [1000] };
  assert.equal(recordRun(records, { ...run, valid: false }), null);
  assert.deepEqual(records, {});
  recordRun(records, run);
  recordRun(records, { ...run, status: 'failed', ms: 1500 });
  recordRun(records, { ...run, ms: 4200 });
  recordRun(records, { ...run, mode: 'default', ms: 1800 });
  recordRun(records, { ...run, seed: 'B', ms: 1950 });
  const a = records[routeKey(run)];
  assert.deepEqual([a.attempts, a.failures, a.best?.ms], [3, 1, 3100]);
  assert.equal(Object.keys(records).length, 3);
  assert.equal(formatRunTime(62_010), '1:02.010');
});
