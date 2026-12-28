// Speedrun categories: the course, the objective, the timer and the splits. No DOM and no storage.
import { COURSE, ENEMIES, MODES, STEP } from './config.ts';
import { TILE, type Hazards } from './hazards.ts';
import { computeFlow } from './map.ts';
import { pickWith, type Streams } from './rng.ts';
import type { Challenge, ChallengeKind, EnemyKind, GameMap, GameState, Pickup } from './types.ts';

export const CHALLENGE_ORDER: ChallengeKind[] = ['any', 'purge', 'tokens', 'boss', 'jonkler', 'daily'];
/** `seed` is the course everyone races on; any other seed works too. The daily takes its seed from the date. */
export const CHALLENGES: Record<ChallengeKind, { label: string; blurb: string; seed: string }> = {
  any: { label: 'ANY%', blurb: 'reach the exit. manners optional', seed: 'SPRINT-603' },
  purge: { label: '100% PURGE', blurb: 'every subagent, then the exit', seed: 'PURGE-338' },
  tokens: { label: 'TOKEN RUSH', blurb: `grab ${COURSE.tokens.target} of ${COURSE.tokens.placed} tokens, then the exit`, seed: 'TOKENS-28' },
  boss: { label: 'BOSS RUSH', blurb: 'three meetings that could have been emails', seed: 'BOSS-5' },
  jonkler: { label: 'JONKLER HUNT', blurb: 'he is in here somewhere. find him', seed: 'JONKLER-2' },
  daily: { label: 'DAILY SEED', blurb: 'one course a day, the same for everyone', seed: '' },
};

/** The daily changes at midnight UTC. */
export const challengeSeed = (kind: ChallengeKind, date = new Date()): string =>
  kind === 'daily' ? `DAILY-${date.toISOString().slice(0, 10)}` : CHALLENGES[kind].seed;

type Objective = Challenge['objective'];
const OBJECTIVES: Objective[] = ['any', 'purge', 'tokens', 'boss', 'jonkler'];
const GUARDS: Record<Objective, EnemyKind[]> = {
  any: ['haiku', 'haiku', 'haiku', 'haiku', 'haiku', 'sonnet', 'sonnet', 'sonnet', 'opus'],
  purge: ['haiku', 'haiku', 'haiku', 'haiku', 'haiku', 'haiku', 'haiku', 'sonnet', 'sonnet', 'sonnet', 'sonnet', 'opus', 'opus'],
  tokens: ['haiku', 'haiku', 'haiku', 'haiku', 'haiku', 'sonnet', 'sonnet', 'sonnet', 'opus'],
  boss: [],
  jonkler: ['haiku', 'haiku', 'haiku', 'haiku', 'sonnet', 'sonnet'],
};
export const BOSS_STAGES: EnemyKind[][] = [['opus', 'sonnet', 'sonnet'], ['opus', 'opus', 'opus'], ['jonkler']];
const SPLITS: Record<Objective, string[]> = {
  any: ['HALFWAY', 'FINISH'],
  purge: ['25%', '50%', '75%', 'ALL PURGED', 'FINISH'],
  tokens: ['25%', '50%', '75%', 'EXIT OPEN', 'FINISH'],
  boss: ['ARCHITECT', 'COMMITTEE', 'FINISH'],
  jonkler: ['FOUND', 'HALF HEALTH', 'FINISH'],
};

export interface Course {
  challenge: Challenge;
  /** Asleep at the start. */
  guards: { kind: EnemyKind; x: number; y: number; required: boolean }[];
  tokens: Pickup[];
}

/** Steps to the exit per cell, for the halfway split. */
const toExit = new WeakMap<Challenge, { flow: Int32Array; from: number }>();

export function newCourse(kind: ChallengeKind, map: GameMap, hz: Hazards, rng: Streams): Course {
  const objective = kind === 'daily' ? pickWith(rng.objectives, OBJECTIVES) : kind;
  const { w } = map, origin = Math.floor(map.start.y) * w + Math.floor(map.start.x);
  // hz.nav has the slide-only passages walled off, so everything placed here can be walked to.
  const flow = new Int32Array(w * map.h);
  computeFlow(hz.nav, flow, origin);
  const cells = [...flow.keys()].filter((c) => flow[c] >= COURSE.spawnSteps && !hz.tiles[c])
    .map((c) => ({ x: (c % w) + 0.5, y: Math.floor(c / w) + 0.5, steps: flow[c], cell: c }));
  type Spot = typeof cells[number];

  /** `n` cells far from each other and from `taken`, with a little luck. */
  const spread = (n: number, rand: () => number, taken: { x: number; y: number }[]): Spot[] => {
    const luck = cells.map(() => rand() * 4), found: Spot[] = [];
    while (found.length < n) {
      let best = 0, bestValue = -Infinity;
      cells.forEach((c, i) => {
        const gap = Math.min(...[...taken, ...found].map((o) => Math.hypot(o.x - c.x, o.y - c.y)));
        const value = gap < 1 ? -Infinity : Math.min(gap, 9) + luck[i];
        if (value > bestValue) { best = i; bestValue = value; }
      });
      found.push(cells[best]);
    }
    return found;
  };

  // Far away, and best of all where a slide shortcut saves steps, so that knowing the course pays.
  const sliding = new Int32Array(flow.length);
  computeFlow(map, sliding, origin);
  const value = (q: Spot) => q.steps + 2 * (q.steps - sliding[q.cell]);
  const farthest = cells.reduce((a, b) => (value(b) > value(a) ? b : a));
  const exits = objective === 'any' || objective === 'purge' || objective === 'tokens';
  const kinds = GUARDS[objective];
  const challenge: Challenge = {
    kind, objective, status: 'ready', ticks: 0, timeMs: 0, progress: 0,
    target: objective === 'purge' ? kinds.length : objective === 'tokens' ? COURSE.tokens.target : objective === 'boss' ? BOSS_STAGES.length : 1,
    exit: exits ? { x: farthest.x, y: farthest.y, open: false } : null,
    checkpoints: SPLITS[objective], splits: [], invalid: null,
  };
  if (objective === 'any') openExit(challenge, hz);
  if (exits) {
    const back = new Int32Array(flow.length);
    computeFlow(hz.nav, back, farthest.cell);
    toExit.set(challenge, { flow: back, from: back[origin] });
  }

  const tokens = objective !== 'tokens' ? [] : spread(COURSE.tokens.placed, rng.objectives, [map.start, farthest])
    .map(({ x, y }): Pickup => ({ kind: 'tokens', x, y, age: 0, fixed: true, objective: true }));
  const guards: Course['guards'] = spread(kinds.length, rng.encounters, [map.start])
    .map(({ x, y }, i) => ({ kind: kinds[i], x, y, required: objective === 'purge' }));
  if (objective === 'jonkler') guards.push({ kind: 'jonkler', x: farthest.x, y: farthest.y, required: true });
  return { challenge, guards, tokens };
}

function openExit(c: Challenge, hz: Hazards): void {
  c.exit!.open = true;
  // Reuses the glowing launch pad floor: tiles are decoration, only the sandbox's devices throw anyone.
  hz.tiles[Math.floor(c.exit!.y) * hz.nav.w + Math.floor(c.exit!.x)] = TILE.pad;
}

/** Marks a run as not competitive. The first reason sticks. */
export function invalidate(s: GameState, reason: string): void {
  if (s.challenge) s.challenge.invalid ??= reason;
}

export function failChallenge(s: GameState): void {
  if (s.challenge) s.challenge.status = 'failed';
}

/** One step of the clock. Call before anything moves. */
export function tickChallenge(c: Challenge): void {
  c.ticks++;
  c.timeMs = Math.round(c.ticks * STEP * 1000);
}

/** Progress, splits and the finish. Call once per step, after everything has moved and only while the player lives. */
export function updateChallenge(s: GameState, c: Challenge): void {
  const required = s.enemies.filter((e) => e.required);
  const p = s.player;
  const cell = Math.floor(p.y) * s.map.w + Math.floor(p.x);
  if (c.objective === 'purge') c.progress = c.target - required.length;
  if (c.objective === 'jonkler' && !required.length) c.progress = 1;

  const full = c.progress >= c.target;
  if (c.exit && full && !c.exit.open) {
    openExit(c, s.hazards);
    s.banner = { text: 'EXIT OPEN', age: 0 };
  }
  const done = c.exit ? c.exit.open && cell === Math.floor(c.exit.y) * s.map.w + Math.floor(c.exit.x) : full;

  /** How many splits have been earned by now, not counting the finish. */
  const earned = (): number => {
    if (c.objective === 'purge' || c.objective === 'tokens') return Math.floor((c.progress / c.target) * 4 + 1e-9);
    if (c.objective === 'boss') return c.progress;
    if (c.objective === 'jonkler') {
      const boss = required[0];
      return !boss || boss.hp <= ENEMIES.jonkler.hp * MODES[s.mode].enemyHp / 2 ? 2 : boss.asleep ? 0 : 1;
    }
    const { flow, from } = toExit.get(c)!;
    return flow[cell] >= 0 && flow[cell] <= from / 2 ? 1 : 0;
  };
  const last = c.checkpoints.length - 1;
  const reached = done ? last + 1 : Math.min(last, earned());
  if (reached > c.splits.length) s.sfx.push('levelup');
  while (c.splits.length < reached) c.splits.push({ label: c.checkpoints[c.splits.length], timeMs: c.timeMs });
  if (!done) return;
  c.progress = c.target;
  c.status = 'complete';
  s.over = true;
  s.approval = null;
  s.reload = null;
}

/** Where a compass should point, or null. The Jonkler has to be found without one. */
export function objectiveTarget(s: GameState): { x: number; y: number } | null {
  const c = s.challenge, p = s.player;
  if (!c) return null;
  if (c.exit?.open) return c.exit;
  const left = c.objective === 'tokens' ? s.pickups.filter((k) => k.objective)
    : s.enemies.filter((e) => e.required && (e.kind !== 'jonkler' || !e.asleep));
  return left.sort((a, b) => Math.hypot(a.x - p.x, a.y - p.y) - Math.hypot(b.x - p.x, b.y - p.y))[0] ?? null;
}
