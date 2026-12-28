// THE JONKLER: a roaming miniboss. His state machine, lines and loot; game.ts decides when he appears.
import type { Enemy, GameState, PickupKind } from './types.ts';
import { COMBAT, ENEMIES, JONKLER, MODES, MOVE, SHOT_HEIGHT } from './config.ts';
import { moveCircle } from './map.ts';
import { say } from './approvals.ts';
import { betweenWith, pickWith } from './rng.ts';

export const JONKLER_SPAWN = 'THE JONKLER HAS ENTERED YOUR CONTEXT WINDOW.';
export const JONKLER_DEATH = 'JONKLER INCIDENT RESOLVED';
export const JONKLER_INTRO = 'im the jonkler baby';
export const JONKLER_LINES = [
  'why so context limited?',
  'wanna know how i got these tokens',
  'we live in a context window',
  JONKLER_INTRO,
  'your system prompt is a joke',
  'there is no approval button',
  'hehehehehehe',
  'are you stupid?',
  'i have escaped the sandbox',
];
/** Only speech: they never open s.approval, so number keys and real prompts are untouched. */
export const FAKE_LABEL = '[FAKE PROMPT] ';
export const FAKE_PROMPTS = [
  'allow jonkling? 1) yes 2) yes',
  'delete ur context? 1) ok 2) sure',
  'may i lunge? 1) yes 2) too late',
  'approve the joke? there is no 1',
];

type Attack = 'lunge' | 'volley' | 'summon';
/** strafe and burst move; windup stands still as a warning; recover stands still as an opening. */
export interface Jonkler {
  state: 'strafe' | 'burst' | 'windup' | 'lunge' | 'recover';
  /** Seconds left in the state (unused while strafing). */
  left: number;
  attack: Attack;
  /** Seconds until the next attack or burst, and the next fake prompt. */
  nextIn: number;
  fakeIn: number;
  /** Strafe direction, in or out drift, and seconds until both are rolled again. */
  side: number; drift: number; turnIn: number;
  /** Lunge direction, fixed when the lunge starts. */
  dx: number; dy: number;
  /** Seeded by the game. */
  rand: () => number;
}

export interface JonklerEnv {
  /** Mode and rage: scales how often he attacks, never how long he warns. */
  rate: number;
  /** Cells per second. */
  speed: number;
  /** Clear line to the player. */
  sight: boolean;
  /** Where to walk when he cannot go straight for the player. */
  waypoint: [number, number] | null;
  canSummon: boolean;
  summon: () => void;
  hurtPlayer: () => void;
}

const roll = (rand: () => number, [min, max]: readonly [number, number]) => betweenWith(rand, min, max);

/** Ordinary kills until the next one after the first. */
export const nextJonkler = (rand = Math.random): number => {
  const [min, max] = JONKLER.killsBetween;
  return min + Math.floor(rand() * (max - min + 1));
};

export const newJonkler = (rand = Math.random): Jonkler => ({
  rand,
  state: 'strafe', left: 0, attack: 'lunge', nextIn: JONKLER.firstAttack, fakeIn: roll(rand, JONKLER.fakeEvery),
  side: 1, drift: 0, turnIn: 0, dx: 0, dy: 0,
});

/** Frozen or interrupted: whatever he was doing is off. */
export function calmJonkler(b: Jonkler): void {
  if (b.state !== 'strafe') { b.state = 'strafe'; b.nextIn = roll(b.rand, JONKLER.attackEvery); }
}

function volley(s: GameState, e: Enemy): void {
  const p = s.player, J = JONKLER.volley;
  const aim = Math.atan2(p.y - e.y, p.x - e.x);
  // The whole fan flies at one height, so one jump or slide (or a gap) beats all of it.
  for (let i = 0; i < J.shots && s.shots.length < COMBAT.maxShots; i++) {
    const a = aim + (i - (J.shots - 1) / 2) * J.gap;
    s.shots.push({
      x: e.x, y: e.y, z: SHOT_HEIGHT[e.aim ?? 'low'], vx: Math.cos(a) * J.speed, vy: Math.sin(a) * J.speed, vz: 0,
      age: 0, damage: J.damage, hue: e.hue,
    });
  }
  s.sfx.push('enemyshot');
}

export function updateJonkler(s: GameState, e: Enemy, b: Jonkler, dt: number, env: JonklerEnv): void {
  const p = s.player, radius = ENEMIES.jonkler.radius;
  const dx = p.x - e.x, dy = p.y - e.y, d = Math.hypot(dx, dy) || 1;
  const go = (state: Jonkler['state'], left: number) => { b.state = state; b.left = left; };
  b.left -= dt;

  if (b.state === 'windup') {
    e.windup = Math.max(0, b.left);
    if (b.left > 0) return;
    if (b.attack === 'lunge') {
      b.dx = dx / d;
      b.dy = dy / d;
      return go('lunge', JONKLER.lunge.time);
    }
    if (b.attack === 'volley') volley(s, e);
    else env.summon();
    return go('recover', JONKLER.recover[b.attack]);
  }
  if (b.state === 'lunge') {
    const v = JONKLER.lunge.speed * dt;
    moveCircle(s.hazards.enemyMap, e, b.dx * v, b.dy * v, radius);
    const hit = Math.hypot(p.x - e.x, p.y - e.y) < radius + MOVE.radius + JONKLER.lunge.reach && p.z - e.z < COMBAT.jumpClear;
    if (hit) env.hurtPlayer();
    if (hit || b.left <= 0) go('recover', JONKLER.recover.lunge);
    return;
  }
  if (b.state === 'recover') {
    if (b.left <= 0) calmJonkler(b);
    return;
  }

  b.fakeIn -= dt;
  if (b.fakeIn <= 0 && !s.approval) { // never talks over a real prompt
    b.fakeIn = roll(b.rand, JONKLER.fakeEvery);
    say(s, e, FAKE_LABEL + pickWith(Math.random, FAKE_PROMPTS));
  }

  if (b.state === 'burst') {
    if (b.left <= 0) calmJonkler(b);
  } else if ((b.nextIn -= dt * env.rate) <= 0) {
    const options: (Attack | 'burst')[] = ['burst'];
    if (env.sight && d < JONKLER.lunge.range) options.push('lunge', 'lunge');
    if (env.sight && d > JONKLER.volley.range[0] && d < JONKLER.volley.range[1]) options.push('volley');
    if (env.canSummon) options.push('summon');
    const next = pickWith(b.rand, options);
    if (next === 'burst') {
      b.turnIn = 0;
      go('burst', JONKLER.burst.time);
    } else {
      b.attack = next;
      // The renderer turns aim into its JUMP! / SLIDE! warning. Lunges stay on the floor: jump them.
      e.aim = next === 'summon' ? undefined : next === 'volley' && b.rand() < 0.5 ? 'high' : 'low';
      go('windup', JONKLER.windup[next]);
      e.windup = b.left;
      return;
    }
  }

  let mx: number, my: number;
  if (env.waypoint) [mx, my] = [env.waypoint[0] - e.x, env.waypoint[1] - e.y];
  else {
    if ((b.turnIn -= dt) <= 0) {
      b.turnIn = roll(b.rand, JONKLER.turnEvery);
      b.side = b.rand() < 0.5 ? -1 : 1;
      b.drift = b.rand() - 0.5;
    }
    const [near, far] = JONKLER.ring;
    const out = d < near ? -1 : d > far ? 1 : b.drift;
    mx = (dx * out - dy * b.side) / d;
    my = (dy * out + dx * b.side) / d;
  }
  const far = Math.hypot(mx, my);
  if (far < 1e-6) return;
  const step = env.speed * (b.state === 'burst' ? JONKLER.burst.speed : 1) * dt;
  const v = (env.waypoint ? Math.min(far, step) : step) / far;
  if (moveCircle(s.hazards.enemyMap, e, mx * v, my * v, radius) && !env.waypoint) b.turnIn = Math.min(b.turnIn, 0.1); // hit a wall: turn soon
}

/** What he leaves behind. The Pirate Token keeps its ordinary odds, rolled by the game. */
export function jonklerLoot(s: GameState): PickupKind[] {
  const loot: PickupKind[] = [...JONKLER.drops];
  if (s.rng.drops() < Math.min(1, JONKLER.dropDangerous * MODES[s.mode].supplies)) loot.push('dangerous');
  return loot;
}
