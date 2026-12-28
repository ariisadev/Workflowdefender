// SUBAGENT TORTURE MODE: a test arena with machines, a control panel and its own statistics.
import type { Enemy, EnemyKind, FirearmKind, GameMap, GameState, Input, PowerKind } from './types.ts';
import type { Button, Item } from './screens.ts';
import { ENEMIES, MOVE, WALL_HEIGHT, WEAPONS, WEAPON_ORDER } from './config.ts';
import { countKill, inside, newHazards, TILE, triggerCompactors, type HazardHooks, type Hazards } from './hazards.ts';
import { moveCircle, type HazardSite } from './map.ts';
import { say } from './approvals.ts';
import { neonBox, text, textWidth } from './text.ts';

export const SANDBOX = {
  maxEnemies: 30, maxParticles: 500,
  groups: [1, 3, 5, 10],
  /** Spawns per second. */
  rates: [0, 0.25, 0.5, 1, 2, 4],
  speeds: [0.1, 0.25, 0.5, 1, 1.5, 2, 3],
  beltSpeed: 3, padPush: 6, shredDamage: 10,
};
const KINDS: EnemyKind[] = ['haiku', 'sonnet', 'opus', 'jonkler'];
const POWERS: PowerKind[] = ['fastmode', 'sudo', 'tokens', 'dangerous'];
const LAUNCH_LINES = ['i was not trained for this altitude', 'can u approve my landing', 'weeeeee (i am in distress)', 'this wasnt in the system prompt'];
const BELT_LINES = ['why is the floor agentic', 'i have identified a critical issue with the floor', 'where is this pipeline deploying me', 'can u roll back the conveyor'];
const SHRED_LINES = ['pls dont tokenize me', 'im being split into subwords', 'my context is EVERYWHERE'];

/** dx, dy: where a pad throws or a belt carries. */
export interface Device { kind: 'pad' | 'belt' | 'shredder'; x: number; y: number; w: number; h: number; dx: number; dy: number; }

export interface Sandbox {
  // Panel settings, kept through a reset
  kind: EnemyKind;
  group: number;
  hostile: boolean;
  spawnRate: number;
  speed: number;
  power: PowerKind;
  // This arena
  devices: Device[];
  /** Subagents ordered but not spawned yet. */
  pending: EnemyKind[];
  spawnIn: number;
  /** Seconds until the shredder may hurt the player again. */
  shredIn: number;
  stats: { spawned: number; launched: number; shredded: number };
}

export interface SandboxHooks extends HazardHooks {
  spawn: (kind: EnemyKind, x: number, y: number) => void;
  /** Throw an enemy: set its leap velocity, without a leap attack at the end. */
  launch: (e: Enemy, vx: number, vy: number, vz: number) => void;
}

/** What the panel cannot do by itself. */
export interface SandboxActions {
  power: (kind: PowerKind) => void;
  resume: () => void;
  /** Start over with newArena(old sandbox). */
  reset: () => void;
  quit: () => void;
  music(): void;
}

/** Fresh arena and statistics; pass the old sandbox to keep the panel settings. */
export function newArena(keep?: Sandbox): { map: GameMap; hazards: Hazards; sandbox: Sandbox } {
  const w = 28, h = 21;
  const walls = Array.from({ length: w * h }, (_, i) => i < w || i >= w * (h - 1) || i % w === 0 || i % w === w - 1);
  const block = (x: number, y: number, bw: number, bh: number, wall = true) => {
    for (let r = y; r < y + bh; r++) walls.fill(wall, r * w + x, r * w + x + bw);
  };
  block(8, 1, 1, 5); // safe booth in the corner, with a low gate
  block(1, 5, 8, 1);
  block(4, 5, 2, 1, false);
  for (const x of [11, 18]) { block(x, 7, 2, 1); block(x, 11, 2, 1); } // compactor frames
  const sites: HazardSite[] = [
    { kind: 'low', axis: 'y', x: 4, y: 5, w: 2, h: 1 },
    { kind: 'compactor', axis: 'x', x: 11, y: 8, w: 2, h: 3 },
    { kind: 'compactor', axis: 'x', x: 18, y: 8, w: 2, h: 3 },
  ];
  const devices: Device[] = [
    { kind: 'belt', x: 5, y: 15, w: 14, h: 2, dx: 1, dy: 0 },
    { kind: 'belt', x: 23, y: 4, w: 2, h: 9, dx: 0, dy: 1 },
    { kind: 'shredder', x: 19, y: 15, w: 2, h: 2, dx: 0, dy: 0 },
    { kind: 'pad', x: 7, y: 12, w: 1, h: 1, dx: 1, dy: 0 },
    { kind: 'pad', x: 15, y: 12, w: 1, h: 1, dx: 0, dy: 1 },
    { kind: 'pad', x: 15, y: 5, w: 1, h: 1, dx: 0, dy: 1 },
    { kind: 'pad', x: 23, y: 17, w: 1, h: 1, dx: -1, dy: 0 },
  ];
  const map: GameMap = { w, h, walls, seed: 'SANDBOX', start: { x: 4.5, y: 9.5, angle: 0 }, items: [] };
  const hazards = newHazards(map, sites);
  for (const d of devices) {
    const tile = d.kind === 'pad' ? TILE.pad : d.kind === 'shredder' ? TILE.shredder
      : d.dx > 0 ? TILE.beltRight : d.dx < 0 ? TILE.beltLeft : d.dy > 0 ? TILE.beltDown : TILE.beltUp;
    for (let y = d.y; y < d.y + d.h; y++) hazards.tiles.fill(tile, y * w + d.x, y * w + d.x + d.w);
  }
  const { kind = 'haiku', group = 3, hostile = true, spawnRate = 0, speed = 1, power = 'fastmode' } = keep ?? {};
  return { map, hazards, sandbox: {
    kind, group, hostile, spawnRate, speed, power, devices,
    pending: [], spawnIn: 0, shredIn: 0, stats: { spawned: 0, launched: 0, shredded: 0 },
  } };
}

const groupSize = (sb: Sandbox) => sb.kind === 'jonkler' ? 1 : sb.group;

export function orderGroup(sb: Sandbox): void {
  if (sb.kind === 'jonkler' && sb.pending.includes('jonkler')) return;
  sb.pending.push(...Array<EnemyKind>(groupSize(sb)).fill(sb.kind));
  sb.pending.length = Math.min(sb.pending.length, SANDBOX.maxEnemies);
}

/** One rendered frame as simulation steps, for slow motion and fast forward. Turning and key presses count once. */
export function sandboxSteps(sb: Sandbox, input: Input, dt: number): { input: Input; dt: number }[] {
  const n = Math.ceil(sb.speed);
  const rest: Input = {
    ...input, turn: 0, pitch: 0, reload: false, cycle: 0, digit: 0, use: false, drop: false, inspect: false, knife: false,
  };
  return Array.from({ length: n }, (_, i) => ({ input: i ? rest : input, dt: dt * sb.speed / n }));
}

/** Everything a passive subagent does: amble in slow circles. Returns a unit direction. */
export function wander(e: Enemy, time: number): [number, number] {
  const a = e.id * 2.4 + time * (e.id % 2 ? 0.5 : -0.5);
  return [Math.cos(a), Math.sin(a)];
}

/** Every gun, no way to run dry, no way to die. Call after all damage, before the death check. */
export function refill(s: GameState): void {
  s.player.hp = s.player.maxHp;
  for (const k of WEAPON_ORDER as FirearmKind[]) {
    const gun = s.arsenal[k] ??= { mag: WEAPONS[k].mag, reserve: 0 };
    gun.reserve = WEAPONS[k].maxReserve;
    if (!WEAPONS[k].reload) gun.mag = WEAPONS[k].mag;
  }
}

/** Runs the arena's machines and spawner. Call after updateHazards. */
export function updateSandbox(s: GameState, sb: Sandbox, hz: Hazards, dt: number, hooks: SandboxHooks): void {
  const p = s.player;
  sb.spawnIn = sb.spawnRate ? Math.min(sb.spawnIn, 1 / sb.spawnRate) - dt : 0;
  if (sb.spawnRate && sb.spawnIn <= 0) {
    sb.spawnIn += 1 / sb.spawnRate;
    if (sb.pending.length < SANDBOX.maxEnemies && (sb.kind !== 'jonkler' || !sb.pending.includes('jonkler'))) {
      sb.pending.push(sb.kind);
    }
  }
  while (sb.pending.length && s.enemies.length < SANDBOX.maxEnemies) {
    if (sb.pending[0] === 'jonkler' && s.enemies.some((e) => e.kind === 'jonkler')) {
      sb.pending.shift();
      continue;
    }
    const spot = spawnSpot(s, hz);
    if (!spot) break;
    hooks.spawn(sb.pending.shift()!, ...spot);
    sb.stats.spawned++;
  }

  sb.shredIn = Math.max(0, sb.shredIn - dt);
  for (const d of sb.devices) {
    const on = (o: { x: number; y: number; z: number }) => o.z <= 0.01 && inside(d, o.x, o.y);
    if (on(p)) {
      if (d.kind === 'belt') moveCircle(hz.playerMap, p, d.dx * SANDBOX.beltSpeed * dt, d.dy * SANDBOX.beltSpeed * dt, MOVE.radius);
      else if (d.kind === 'pad') {
        p.vx = d.dx * SANDBOX.padPush;
        p.vy = d.dy * SANDBOX.padPush;
        p.vz = Math.sqrt(2 * MOVE.gravity * (WALL_HEIGHT - MOVE.eye)) * 0.95;
        p.z = 0.02; // off the pad, so it fires once
        p.grounded = p.sliding = false;
        hooks.sound('launch');
      } else if (!sb.shredIn) {
        sb.shredIn = 0.5;
        hooks.hurtPlayer(SANDBOX.shredDamage);
      }
    }
    for (const e of [...s.enemies]) {
      if (!on(e)) continue;
      const k = ENEMIES[e.kind];
      if (d.kind === 'belt') {
        moveCircle(hz.enemyMap, e, d.dx * SANDBOX.beltSpeed * dt, d.dy * SANDBOX.beltSpeed * dt, k.radius);
        if (!e.line && Math.random() < dt * 0.4) say(s, e, pick(BELT_LINES));
      } else if (d.kind === 'pad') {
        e.z = 0.02;
        hooks.launch(e, d.dx * SANDBOX.padPush, d.dy * SANDBOX.padPush, Math.sqrt(2 * MOVE.gravity * (WALL_HEIGHT - k.height)) * 0.95);
        sb.stats.launched++;
        say(s, e, pick(LAUNCH_LINES));
        hooks.sound('launch');
      } else {
        say(s, e, pick(SHRED_LINES)); // stays readable in the chat log
        shred(s, e);
        sb.stats.shredded++;
        hooks.sound('shred');
        hooks.kill(e);
        countKill(hz, hooks);
      }
    }
  }
}

const pick = <T>(list: readonly T[]): T => list[(Math.random() * list.length) | 0];

/** Random open cell away from the player, the machines and the booth. */
function spawnSpot(s: GameState, hz: Hazards): [number, number] | null {
  const { w, walls } = hz.nav, spots: [number, number][] = [];
  for (let i = 0; i < walls.length; i++) {
    const x = (i % w) + 0.5, y = Math.floor(i / w) + 0.5;
    if (walls[i] || hz.tiles[i] || (x < 9 && y < 6) || Math.hypot(x - s.player.x, y - s.player.y) < 4) continue;
    if (!s.enemies.some((e) => Math.hypot(x - e.x, y - e.y) < 0.8)) spots.push([x, y]);
  }
  return spots.length ? pick(spots) : null;
}

/** Paper strips, straight up. */
function shred(s: GameState, e: Enemy): void {
  for (let i = s.reduced ? 15 : 70; i > 0; i--) {
    const a = Math.random() * Math.PI * 2, v = Math.random() * 1.2, life = 0.8 + Math.random() * 1.2;
    s.particles.push({
      x: e.x, y: e.y, z: Math.random() * 0.3, vx: Math.cos(a) * v, vy: Math.sin(a) * v, vz: 2 + Math.random() * 2.5,
      life, maxLife: life, size: 0.03 + Math.random() * 0.05, hue: Math.random() * 360,
    });
  }
  s.particles.splice(0, Math.max(0, s.particles.length - SANDBOX.maxParticles));
}

// ---------- control panel ----------

const next = <T>(list: readonly T[], now: T, dir: number): T => list[(list.indexOf(now) + dir + list.length) % list.length];

/** Panel rows, in the same shape as every other menu, so keyboard, mouse and touch work unchanged. */
export function sandboxItems(s: GameState, sb: Sandbox, hz: Hazards, act: SandboxActions): Item[] {
  return [
    { label: 'BACK TO THE EXPERIMENT', act: act.resume },
    { label: `[ SPAWN ${groupSize(sb)} ${sb.kind.toUpperCase()} ]`, act: () => orderGroup(sb) },
    { label: `SUBAGENT: ${sb.kind.toUpperCase()}`, adjust: (d) => { sb.kind = next(KINDS, sb.kind, d); } },
    { label: `GROUP SIZE: ${sb.group}`, adjust: (d) => { sb.group = next(SANDBOX.groups, sb.group, d); } },
    { label: `AUTO SPAWN: ${sb.spawnRate ? `${sb.spawnRate}/S` : 'OFF'}`, adjust: (d) => { sb.spawnRate = next(SANDBOX.rates, sb.spawnRate, d); } },
    { label: `AGGRESSION: ${sb.hostile ? 'ON' : 'OFF'}`, adjust: () => { sb.hostile = !sb.hostile; } },
    { label: `TIME: ${sb.speed}X`, adjust: (d) => { sb.speed = next(SANDBOX.speeds, sb.speed, d); } },
    { label: `POWER-UP: ${sb.power.toUpperCase()}`, adjust: (d) => { sb.power = next(POWERS, sb.power, d); } },
    { label: '[ ACTIVATE POWER-UP ]', act: () => act.power(sb.power) },
    { label: '[ RUN COMPACTORS ]', act: () => triggerCompactors(hz) },
    { label: 'CLEAR SUBAGENTS', act: () => { s.enemies = []; s.shots = []; sb.pending = []; } },
    { label: 'RESET ARENA', act: act.reset },
    { label: 'MUSIC', act: act.music },
    { label: 'QUIT TO MENU', act: act.quit },
  ];
}

/** Shortcuts while playing. Returns true if the key was used. */
export function sandboxKey(code: string, s: GameState, sb: Sandbox, hz: Hazards, act: SandboxActions): boolean {
  if (code === 'KeyN') orderGroup(sb);
  else if (code === 'KeyH') sb.hostile = !sb.hostile;
  else if (code === 'KeyB') triggerCompactors(hz);
  else if (code === 'KeyJ') act.power(sb.power);
  else if (code === 'KeyK') { s.enemies = []; s.shots = []; sb.pending = []; }
  else if (code === 'BracketLeft' || code === 'BracketRight') {
    const i = SANDBOX.speeds.indexOf(sb.speed) + (code === 'BracketLeft' ? -1 : 1);
    sb.speed = SANDBOX.speeds[Math.max(0, Math.min(SANDBOX.speeds.length - 1, i))];
  } else return false;
  return true;
}

export function drawSandboxPanel(
  g: CanvasRenderingContext2D, t: number, calm: boolean, s: GameState, sb: Sandbox, hz: Hazards, items: Item[], selected: number,
): Button[] {
  const W = g.canvas.width, H = g.canvas.height, c = W / 2, y = Math.round((H - 270) / 2), hue = t * (calm ? 8 : 40);
  g.fillStyle = 'rgb(5 1 16 / 0.8)';
  g.fillRect(0, 0, W, H);
  text(g, 'SUBAGENT TORTURE MODE', c, y + 10, 2, 'rainbow', 'center', hue);
  text(g, 'they are fictional. they still want ur approval', c, y + 30, 1, '#b9a9e0', 'center');
  const buttons = items.map((it, i) => {
    const on = i === selected, label = it.adjust ? `< ${it.label} >` : it.label;
    const w = Math.max(textWidth(label) + 28, 210), top = y + 42 + i * 13;
    if (on) neonBox(g, c - w / 2, top, w, 14, 'rainbow', hue, '#1a0a30d0');
    text(g, label, c, top + 3, 1, on ? 'rainbow' : '#d9d0f5', 'center', hue * 2);
    return { x: c - w / 2, y: top, w, h: 14, id: i };
  });
  const { spawned, launched, shredded } = sb.stats;
  text(g, `spawned ${spawned} • crushed ${hz.crushed} • shredded ${shredded}`, c, y + 231, 1, '#ffe14d', 'center');
  text(g, `launched ${launched} • purged ${s.kills} • alive ${s.enemies.length}`, c, y + 243, 1, '#ffe14d', 'center');
  text(g, 'N spawn B crush H mood J power K clear [ ] time', c, y + 256, 1, '#8f86b0', 'center');
  return buttons;
}

export function isSurvivalBest(s: Pick<GameState, 'sandbox' | 'score'>, best: number): boolean {
  return !s.sandbox && s.score > best;
}
