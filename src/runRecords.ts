import type { ModeKind } from './types.ts';

export interface RunRoute {
  version: string;
  category: string;
  mode: ModeKind;
  seed: string;
}

export interface RunResult extends RunRoute {
  status: 'complete' | 'failed';
  valid: boolean;
  ms: number;
  splits: number[];
}

export interface RunRecord {
  route: RunRoute;
  attempts: number;
  failures: number;
  best: { ms: number; splits: number[] } | null;
}

export type RunRecords = Record<string, RunRecord>;
export const RUN_RECORDS_KEY = 'perish-speedrun-records';

export function routeKey(route: RunRoute): string {
  return JSON.stringify([route.version, route.category, route.mode, route.seed]);
}

export function recordRun(records: RunRecords, result: RunResult): RunRecord | null {
  if (!result.valid || !Number.isSafeInteger(result.ms) || result.ms < 0) return null;
  const { version, category, mode, seed } = result;
  const route = { version, category, mode, seed };
  const key = routeKey(route);
  const record = records[key] ??= { route, attempts: 0, failures: 0, best: null };
  record.attempts++;
  if (result.status === 'failed') record.failures++;
  else if (!record.best || result.ms < record.best.ms) {
    record.best = { ms: result.ms, splits: [...result.splits] };
  }
  return record;
}

export function formatRunTime(ms: number): string {
  const minutes = Math.floor(ms / 60_000);
  const seconds = Math.floor(ms / 1000) % 60;
  return `${minutes}:${String(seconds).padStart(2, '0')}.${String(ms % 1000).padStart(3, '0')}`;
}
