import { PIRATE_DIALOGUE_SECONDS, PIRATE_DROP_CHANCE } from './pirate.ts';
import { unlockPirateGold } from './knives.ts';
import {
  calmJonkler, JONKLER_DEATH, JONKLER_INTRO, JONKLER_LINES, JONKLER_SPAWN, jonklerLoot, newJonkler, nextJonkler, updateJonkler, type Jonkler,
} from './jonkler.ts';
import { lowAt, newHazards, rayHazard, triggerCompactors, updateHazards, type HazardHooks } from './hazards.ts';
import { newArena, refill, updateSandbox, wander, type Sandbox } from './sandbox.ts';
// Pure simulation: no DOM, audio or rendering. Sounds are queued as names in s.sfx.
import type {
  Ammo, ChallengeKind, Corpse, Enemy, EnemyKind, EscalationKind, FirearmKind, GameMap, GameState, HeldKind, Input, ModeKind, Pickup, PickupKind, PowerKind, Shot,
} from './types.ts';
import {
  ACCURACY, BLAST, COMBAT, COURSE, ENEMIES, ESCALATE, INSPECT_TIME, JONKLER, KNIFE, MODES, MOVE, RAGE, RAISE_TIME, SHOT_HEIGHT, SIDESTEP, SLAM,
  STEP, USE_REACH, WALL_HEIGHT, WEAPONS, WEAPON_ORDER,
} from './config.ts';
import { ammoKind, hasAmmo, heldList, isFirearm, selectable, SLOT, SLOT_KEYS } from './inventory.ts';
import { addHazards, castRay, clearPath, computeFlow, isWall, makeMap, moveCircle, randomSeed } from './map.ts';
import { hitTop, movePlayer } from './movement.ts';
import { BOSS_STAGES, failChallenge, invalidate, newCourse, tickChallenge, updateChallenge } from './challenge.ts';
import { ESCALATIONS, nextEscalation } from './survival.ts';
import { betweenWith, newStreams, pickWith } from './rng.ts';
import { newPrompts, say, updateApprovals, type Prompts } from './approvals.ts';
import { COMBO_LINES, DEATH_LINES, DIALOGUE, EVENTS, PANIC_LINES, PIRATE_DIALOGUE } from './content.ts';

const SPEED_RISE = 6; // speedMul units per second
const SPEED_FALL = 0.4;
const BOOST_TIME = 6;
const MAX_BOOSTS = Math.floor((COMBAT.maxSpeedMul - 1) / COMBAT.boost + 1e-9);
const PRESS_BUFFER = 0.2; // a click this early still fires once the gun is ready
const MAX_BLOOM = 0.12;
const AIM_SLACK = 0.06;
const COMBO_TIME = 4;
const COMBO_DECAY_TIME = 1.2; // per step once the combo window has lapsed
const COMBO_BANNERS: Record<number, string> = {
  2: 'WORKFLOW PROTECTED!',
  3: 'WORKFLOW PROTECTED!',
  5: 'DEEP FOCUS MODE!',
  7: 'CONTEXT WINDOW LIBERATED!',
  9: 'MAXIMUM PRODUCTIVITY!',
};
const MAX_MULTIPLIER = 9;
const POWER_TIME = 8;
const PICKUP_LIFE = 20;
const HARD_CAP = 30; // swarms and summons may exceed the level cap, never this
const MAX_PARTICLES = 500;
const MAX_BUBBLES = 4;
const SHOT_RADIUS = 0.12;

// The legendary 'dangerous' power-up (a fictional in-game joke).
export const DANGER_SPEED_MUL = 3;
export const DANGER_TIME = 15;
const DANGER_RISE = 12;
const DANGER_FALL = 2; // until back under the normal cap
const DANGER_SCORE = 5;

type Attack = 'melee' | 'leap' | 'shot' | 'summon' | 'slam';

/** Per-enemy state the renderer does not need. */
interface Brain {
  attack: Attack;
  /** Leap velocity. */
  vx: number; vy: number; vz: number;
  leaping: boolean;
  /** Knockback velocity. */
  kx: number; ky: number;
  /** Seconds until a leap, shot or summon is allowed. */
  special: number;
  /** Seconds until a Sonnet may hop aside again. */
  dodge: number;
  /** Set on the Jonkler only; he uses this instead of `attack` and `special`. */
  boss?: Jonkler;
}

interface Hidden {
  /** BFS distance from the player's cell, -1 = unreachable; `cut` aims where the player is heading. */
  flow: Int32Array;
  cell: number;
  cut: Int32Array;
  cutCell: number;
  freeze: number;
  spawnIn: number;
  eventIn: number;
  chatIn: number;
  pirateUntil: number;
  /** Ordinary kills until the Jonkler is due. */
  jonklerIn: number;
  agentSpawned: boolean;
  /** Escalations not seen yet, and whether the next event is one. */
  bag: EscalationKind[];
  escalate: boolean;
  /** MERGE CONFLICT: the two branches, and seconds left for the second once the first is gone. */
  branches: Enemy[];
  mergeIn: number;
  /** Boss rush: subagents still to be placed, and the pause before the next stage. */
  queue: EnemyKind[];
  rest: number;
  /** Kills since the combo last lapsed. */
  chain: number;
  nextId: number;
  recent: string[];
  /** MAXIMUM PRODUCTIVITY has been announced this game. */
  maxed: boolean;
  prompts: Prompts;
  wasFiring: boolean;
  press: number;
  bloom: number;
  /** View kick still to be recovered. */
  climb: number;
  emergency: number;
  respawns: { item: Pickup; left: number }[];
  brains: WeakMap<Enemy, Brain>;
  /** The encounters stream, looked up on every roll. */
  rand: () => number;
}

const hidden = new WeakMap<GameState, Hidden>();

/** Cosmetic randomness only. Anything that changes play draws from s.rng. */
const pick = <T>(list: readonly T[]): T => pickWith(Math.random, list);
const between = (a: number, b: number) => betweenWith(Math.random, a, b);
const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));
const hasPower = (s: GameState, kind: PowerKind) => s.powers.some((p) => p.kind === kind);

export function newGame(opts: {
  mode: ModeKind; seed: string; reduced: boolean; sandbox?: true | Sandbox; challenge?: ChallengeKind;
}): GameState {
  const arena = opts.sandbox ? newArena(opts.sandbox === true ? undefined : opts.sandbox) : null;
  const map = arena?.map ?? makeMap(opts.seed || randomSeed(), !!opts.challenge);
  const hazards = arena?.hazards ?? newHazards(map, addHazards(map));
  const rng = newStreams(map.seed);
  const course = opts.challenge && !arena ? newCourse(opts.challenge, map, hazards, rng) : null;
  const s: GameState = {
    challenge: course?.challenge ?? null, event: null, rng, attack: null, hitMarker: null,
    stats: { shots: 0, hits: 0, knifeKills: 0, bestCombo: 0, topSpeed: 0, tokens: 0 },
    mode: opts.mode, map, hazards, sandbox: arena?.sandbox ?? null,
    player: {
      x: map.start.x, y: map.start.y, z: 0, vx: 0, vy: 0, vz: 0, angle: map.start.angle, pitch: 0,
      grounded: true, sliding: false, eye: MOVE.eye, landing: 0, hp: COMBAT.playerHp, maxHp: COMBAT.playerHp,
      speedMul: 1, speed: 0, walked: 0,
    },
    enemies: [], shots: [], particles: [], corpses: [], blast: null, rings: [], popups: [], pickups: [], powers: [], boosts: [], feed: [],
    banner: null,
    arsenal: { pistol: { mag: WEAPONS.pistol.mag, reserve: WEAPONS.pistol.reserve } },
    weapon: 'pistol', previousWeapon: 'pistol', reload: null, raising: 0, inspect: 0, cone: 0,
    approval: null, ignored: 0,
    score: 0, kills: 0, multiplier: 1, comboTime: 0, time: 0, level: 1,
    recoil: 0, flash: 0, shotCooldown: 0, shake: 0, pain: 0, surge: null,
    over: false, deathLine: '', reduced: opts.reduced, sfx: [],
  };
  const sites = Math.round(map.items.length * Math.min(1, 0.7 * MODES[opts.mode].supplies));
  s.pickups = map.items.slice(0, sites).map((item) => ({ ...item, age: 0, fixed: true }));
  const h: Hidden = {
    flow: new Int32Array(map.w * map.h), cell: -1, cut: new Int32Array(map.w * map.h), cutCell: -1,
    freeze: 0, spawnIn: 0.4, eventIn: betweenWith(rng.hazards, 20, 30), chatIn: 1, pirateUntil: 0, jonklerIn: JONKLER.firstKills, agentSpawned: false, nextId: 1, recent: [], maxed: false,
    prompts: newPrompts(s), wasFiring: false, press: 0, bloom: 0, climb: 0, emergency: 0,
    respawns: [], brains: new WeakMap(), rand: () => s.rng.encounters(),
    bag: [], escalate: true, branches: [], mergeIn: 0, queue: [], rest: 0, chain: 0,
  };
  hidden.set(s, h);
  for (const { kind, x, y, required } of course?.guards ?? []) {
    const e = addEnemy(s, h, kind, x, y);
    if (e) Object.assign(e, { required, asleep: true });
  }
  if (course) s.pickups.push(...course.tokens);
  if (course?.challenge.objective === 'boss') h.queue = [...BOSS_STAGES[0]];
  return s;
}

// ---------- effects ----------

function burst(s: GameState, x: number, y: number, z: number, count: number, hue: number, spread: number, force: number, splatter = false): void {
  for (let i = 0; i < count; i++) {
    const a = Math.random() * Math.PI * 2, v = between(0.2, 1) * force;
    const life = between(0.4, 1.3);
    s.particles.push({
      x, y, z,
      vx: Math.cos(a) * v, vy: Math.sin(a) * v, vz: between(-0.3, 1.2) * force,
      life, maxLife: life, splatter,
      size: between(0.02, 0.07),
      hue: (hue + between(-spread, spread) + 360) % 360,
    });
  }
  if (s.particles.length > MAX_PARTICLES) s.particles.splice(0, s.particles.length - MAX_PARTICLES);
}

/** False if the power-up warning (the only banner with a sub) or a held banner still owns the screen. */
function announce(s: GameState, text: string): boolean {
  if ((s.banner?.sub || s.banner?.hold) && s.banner.age < 2) return false;
  s.banner = { text, age: 0 };
  return true;
}

const bubbles = (s: GameState) => s.enemies.filter((e) => e.lineTime > 0).length;

function speak(s: GameState, h: Hidden, e: Enemy): void {
  const lines = e.kind === 'jonkler' ? JONKLER_LINES : hasPower(s, 'dangerous') ? PANIC_LINES : s.time < h.pirateUntil ? PIRATE_DIALOGUE : DIALOGUE;
  let line = pick(lines);
  for (let i = 0; i < 10 && h.recent.includes(line); i++) line = pick(lines);
  h.recent.push(line);
  if (h.recent.length > Math.min(12, lines.length - 1)) h.recent.shift();
  say(s, e, line);
}

// ---------- spawning ----------

const findJonkler = (s: GameState) => s.enemies.find((e) => e.kind === 'jonkler');

function addEnemy(s: GameState, h: Hidden, kind: EnemyKind, x: number, y: number): Enemy | undefined {
  if (kind === 'jonkler' && findJonkler(s)) return; // one at a time, whoever asks
  const hue = (ENEMIES[kind].hue + between(-25, 25) + 360) % 360;
  const e: Enemy = {
    id: h.nextId++, kind, x, y, z: 0, hp: ENEMIES[kind].hp * MODES[s.mode].enemyHp,
    line: '', lineTime: 0, hue, hurt: 0, cooldown: 0, windup: 0, enraged: false, stunned: 0,
  };
  s.enemies.push(e);
  if (kind === 'jonkler') {
    s.banner = { text: JONKLER_SPAWN, age: 0, hold: true };
    s.sfx.push('jonkler-spawn');
    say(s, e, JONKLER_INTRO);
    return e;
  }
  if (bubbles(s) < MAX_BUBBLES && Math.random() < 0.4) speak(s, h, e);
  return e;
}

/** Reachable, far away, and not in plain sight nearby. */
function spawn(s: GameState, h: Hidden, kind?: EnemyKind): Enemy | undefined {
  const { map, player: p } = s, rand = s.rng.encounters;
  const cells: [number, number, number][] = [];
  h.flow.forEach((d, i) => {
    const x = (i % map.w) + 0.5, y = Math.floor(i / map.w) + 0.5;
    const far = Math.hypot(x - p.x, y - p.y);
    if (d >= 0 && far >= COMBAT.spawnDist) cells.push([x, y, far]);
  });
  for (let i = 0; i < 30 && cells.length; i++) {
    const [x, y, far] = pickWith(rand, cells);
    if (far < COMBAT.spawnSightDist && clearPath(map, p.x, p.y, x, y)) continue;
    const roll = rand();
    const opus = Math.min(0.2, 0.05 * (s.level - 1));
    const sonnet = Math.min(0.4, 0.22 + 0.04 * (s.level - 1));
    const enemy = addEnemy(s, h, kind ?? (roll < opus ? 'opus' : roll < opus + sonnet ? 'sonnet' : 'haiku'), x, y);
    if (enemy && !kind && rand() < RAGE.spawnChance) {
      enemy.enraged = true;
      enemy.hp *= 1 + (RAGE.hp - 1) * MODES[s.mode].ragePenalty;
    }
    return enemy;
  }
}

const active = (s: GameState, kind: EscalationKind) => s.event?.phase === 'active' && s.event.kind === kind;

const aliveCap = (s: GameState) => Math.min(COMBAT.aliveMax,
  Math.round((COMBAT.aliveStart + COMBAT.alivePerLevel * (s.level - 1)) * MODES[s.mode].spawn));

function director(s: GameState, h: Hidden, dt: number): void {
  if (h.jonklerIn <= 0 && s.enemies.length < HARD_CAP) {
    spawn(s, h, 'jonkler'); // finds no spot now and then: tried again next frame
    if (findJonkler(s)) h.jonklerIn = nextJonkler(s.rng.encounters);
  }
  if (s.level >= 10 && !h.agentSpawned && s.enemies.length < HARD_CAP) {
    const agent = spawn(s, h, 'agent');
    if (agent) {
      h.agentSpawned = true;
      announce(s, 'A FULL AGENT HAS JOINED THE WORKFLOW');
      say(s, agent, 'i supervise the subagents. quick question');
    }
  }
  if ((h.spawnIn -= dt) > 0) return;
  const spawnRate = MODES[s.mode].spawn;
  let wanted = s.time < 1 ? 2 : 1;
  if (s.mode === 'dontAsk' || s.mode === 'unrestricted') {
    h.spawnIn = COMBAT.waveEvery * (s.mode === 'unrestricted' ? 0.7 : 1);
    wanted = COMBAT.waveSize + Math.floor(1.5 * (s.level - 1));
  } else {
    h.spawnIn = Math.max(COMBAT.spawnFloor, COMBAT.spawnEvery - COMBAT.spawnFaster * (s.level - 1)) / spawnRate;
  }
  const danger = hasPower(s, 'dangerous');
  if (danger) {
    h.spawnIn *= 0.65;
    wanted += 2;
  }
  const overflow = active(s, 'overflow');
  if (overflow) h.spawnIn *= ESCALATE.overflow.spawnEvery;
  const cap = Math.min(HARD_CAP, aliveCap(s) + (danger ? 5 : 0) + (overflow ? ESCALATE.overflow.extraAlive : 0));
  for (let i = 0; i < wanted && s.enemies.length < cap; i++) spawn(s, h);
}

/** Boss rush: one stage at a time, with a breather in between. */
function bossStages(s: GameState, h: Hidden, dt: number): void {
  const c = s.challenge!;
  if (h.rest > 0) { h.rest -= dt; return; }
  if (h.queue.length) {
    const e = spawn(s, h, h.queue[0]); // finds no spot now and then: tried again next step
    if (e) { e.required = true; h.queue.shift(); }
  } else if (!s.enemies.some((e) => e.required) && c.progress < c.target) {
    c.progress++;
    h.queue = [...BOSS_STAGES[c.progress] ?? []];
    h.rest = COURSE.rest;
  }
}

// ---------- purging ----------

function dropLoot(s: GameState, e: Enemy, melee: boolean): void {
  const supplies = MODES[s.mode].supplies, rand = s.rng.drops;
  const drop = (kind: PickupKind) => s.pickups.push({ kind, x: e.x, y: e.y, age: 0, fixed: false });
  if (e.kind === 'jonkler') jonklerLoot(s).forEach((kind, i, all) => { // a small circle, inside where he stood
    const a = (i / all.length) * Math.PI * 2;
    s.pickups.push({ kind, x: e.x + Math.cos(a) * 0.3, y: e.y + Math.sin(a) * 0.3, age: 0, fixed: false });
  });
  // Changes nothing but looks, and must not be farmable by replaying a lucky seed: not a seeded roll.
  if (!s.sandbox && Math.random() < PIRATE_DROP_CHANCE) drop('pirate');
  if (e.kind === 'jonkler') return; // ordinary loot is for ordinary subagents
  if (active(s, 'tokenShortage')) { if (melee) drop('ammo'); }
  else if (s.level >= 2 && rand() < COMBAT.dropDangerous) drop('dangerous');
  else if (e.kind === 'opus' && rand() < COMBAT.dropWeapon * supplies) drop(pickWith(rand, WEAPON_ORDER.slice(1)));
  else if (rand() < COMBAT.dropPower * supplies) {
    const roll = rand();
    drop(roll < 0.5 ? 'tokens' : roll < 0.8 ? 'fastmode' : 'sudo');
  } else if (e.kind === 'opus' || rand() < COMBAT.dropAmmo * supplies) drop('ammo');
}

function purge(s: GameState, h: Hidden, e: Enemy, melee = false): void {
  s.enemies.splice(s.enemies.indexOf(e), 1);
  if (s.sandbox && !s.reduced) {
    burst(s, e.x, e.y, e.z + ENEMIES[e.kind].height * 0.45, 10, 0, 9, 1.4, true);
  }
  const stepped = s.comboTime > 0;
  s.multiplier = stepped ? Math.min(MAX_MULTIPLIER, s.multiplier + 1) : 1;
  s.comboTime = COMBO_TIME;
  h.chain = stepped ? h.chain + 1 : 1;
  s.stats.bestCombo = Math.max(s.stats.bestCombo, h.chain);
  if (melee) s.stats.knifeKills++;
  s.hitMarker = { kind: 'kill', age: 0 };
  const m = s.multiplier;
  const danger = hasPower(s, 'dangerous');
  const points = Math.round(ENEMIES[e.kind].value * m * (danger ? DANGER_SCORE : 1)
    * (active(s, 'overflow') ? ESCALATE.overflow.score : 1) * MODES[s.mode].score);
  s.score += points;
  s.kills++;
  // The count to the next Jonkler starts once the last one is gone.
  if (e.kind === 'jonkler') s.banner = { text: JONKLER_DEATH, age: 0, hold: true };
  else if (!findJonkler(s)) h.jonklerIn--;
  if (stepped) {
    const fixed = m === MAX_MULTIPLIER && h.maxed ? undefined : COMBO_BANNERS[m];
    if (announce(s, `${m}X ${fixed ?? pick(COMBO_LINES)}`) && m === MAX_MULTIPLIER) h.maxed = true;
  }
  // Kills made in the air or on a slide are worth two boosts.
  s.boosts.push(BOOST_TIME);
  if (!s.player.grounded || s.player.sliding) s.boosts.push(BOOST_TIME);
  s.boosts.splice(0, Math.max(0, s.boosts.length - MAX_BOOSTS));
  const z = e.z + ENEMIES[e.kind].height / 2;
  const count = s.reduced ? 18 : Math.round((50 + 7.5 * (m - 1)) * (danger ? 1.5 : 1));
  burst(s, e.x, e.y, z, count, e.hue, 180, 1.8 + 0.15 * (m - 1));
  s.shake = Math.max(s.shake, 0.3 + 0.025 * (m - 1));
  s.rings.push({ x: e.x, y: e.y, age: 0 });
  if (m >= 5 || (danger && !s.reduced)) s.rings.push({ x: e.x, y: e.y, age: -0.12 });
  s.popups.push({ x: e.x, y: e.y, z: e.z + ENEMIES[e.kind].height, text: `+${points}`, age: 0 });
  s.sfx.push('purge');
  if (melee && s.player.hp < s.player.maxHp) {
    s.player.hp = Math.min(s.player.maxHp, s.player.hp + KNIFE.heal);
    s.popups.push({ x: e.x, y: e.y, z: e.z + ENEMIES[e.kind].height + 0.2, text: `+${KNIFE.heal} HP`, age: 0 });
  }
  dropLoot(s, e, melee);
  if (active(s, 'toolLoop') && (e.kind === 'sonnet' || e.kind === 'opus')) addEnemy(s, h, 'haiku', e.x, e.y);
}

// ---------- weapons ----------

/** Share of a weapon's knockback this enemy feels. */
const push = (e: Enemy) => e.kind === 'jonkler' ? JONKLER.knockback : e.kind === 'opus' ? 1 / 3 : 1;

/** Damage, a shove and the reaction to it. Returns true if that was the end. */
function wound(s: GameState, h: Hidden, e: Enemy, damage: number, dx: number, dy: number, shove: number, kind: 'hit' | 'crit'): boolean {
  const b = brain(h, e);
  e.hp -= damage;
  e.hurt = 0.12;
  e.asleep = false;
  b.kx += dx * shove * push(e);
  b.ky += dy * shove * push(e);
  if (s.hitMarker?.age !== 0 || s.hitMarker.kind === 'hit') s.hitMarker = { kind, age: 0 }; // the best of a blast
  if (e.kind === 'haiku' && e.windup > 0) { // a hit knocks a Haiku out of its attack
    e.windup = 0;
    b.special = Math.max(b.special, 1);
  } else if (e.kind === 'sonnet' && b.dodge <= 0 && e.windup <= 0 && e.stunned <= 0 && e.hp > 0) {
    const side = s.rng.encounters() < 0.5 ? -1 : 1;
    b.dodge = SIDESTEP.every;
    b.kx -= dy * side * SIDESTEP.speed;
    b.ky += dx * side * SIDESTEP.speed;
  }
  return e.hp <= 0;
}

/** Bring `kind` up, playing its equip animation. */
function draw(s: GameState, kind: HeldKind): void {
  s.weapon = kind;
  s.reload = null;
  s.raising = 1;
  s.inspect = 0;
  s.attack = null;
  s.sfx.push('switch');
}

function switchTo(s: GameState, kind: HeldKind): void {
  if (kind === s.weapon || (kind !== 'knife' && !s.arsenal[kind])) return;
  if (s.weapon !== 'machinegun') s.previousWeapon = s.weapon;
  draw(s, kind);
}

function startReload(s: GameState): void {
  if (s.weapon === 'knife') return;
  const w = WEAPONS[s.weapon], a = s.arsenal[s.weapon]!;
  if (s.reload || !w.reload || a.mag >= w.mag || !a.reserve || hasPower(s, 'dangerous')) return;
  s.reload = { left: w.reload, total: w.reload };
  s.sfx.push('reload');
}

function tickReload(s: GameState, dt: number): void {
  if (!s.reload || s.weapon === 'knife' || (s.reload.left -= dt) > 0) return;
  const w = WEAPONS[s.weapon], a = s.arsenal[s.weapon]!;
  const n = Math.min(w.perShell ? 1 : w.mag - a.mag, a.reserve);
  a.mag += n;
  a.reserve -= n;
  if (w.perShell && a.mag < w.mag && a.reserve) {
    s.reload.left += w.reload;
    s.sfx.push('shell');
  } else {
    s.reload = null;
    s.sfx.push('reloaded');
  }
}

/** One bullet or pellet: a true 3D ray against enemy cylinders, walls, floor and ceiling. Returns true if it hit anyone. */
function fireRay(s: GameState, h: Hidden, kind: FirearmKind, yaw: number, pitch: number, struck: Set<Enemy>): boolean {
  const { map, player: p } = s;
  const w = WEAPONS[kind];
  const sudo = hasPower(s, 'sudo');
  const dx = Math.cos(yaw), dy = Math.sin(yaw), slope = Math.tan(pitch), eye = p.z + p.eye;
  const flat = slope < 0 ? eye / -slope : slope > 0 ? (WALL_HEIGHT - eye) / slope : Infinity;
  const stop = Math.min(castRay(map, p.x, p.y, dx, dy).dist, rayHazard(s.hazards, p.x, p.y, eye, dx, dy, slope), Math.max(0, flat));

  const hits: { e: Enemy; t: number; head: boolean }[] = [];
  for (const e of s.enemies) {
    const k = ENEMIES[e.kind], radius = k.radius + AIM_SLACK;
    const along = (e.x - p.x) * dx + (e.y - p.y) * dy;
    const off = Math.abs((e.x - p.x) * dy - (e.y - p.y) * dx);
    if (off >= radius) continue;
    const half = Math.sqrt(radius * radius - off * off);
    const t = Math.max(0, along - half), exit = Math.min(stop, along + half);
    if (exit < t) continue;
    const a = eye + slope * t, b = eye + slope * exit;
    const low = e.z - AIM_SLACK, high = e.z + k.height + AIM_SLACK;
    if (Math.max(a, b) < low || Math.min(a, b) > high) continue;
    hits.push({ e, t, head: clamp(a, low, high) >= e.z + k.height * 0.65 });
  }
  hits.sort((a, b) => a.t - b.t);

  if (!hits.length) {
    const d = Math.max(0, stop - 0.03);
    // Heavier rounds knock more out of the wall.
    const count = s.reduced || w.pellets > 1 || hasPower(s, 'dangerous') ? 2 : 3 + Math.round(w.damage / 8);
    burst(s, p.x + dx * d, p.y + dy * d, clamp(eye + slope * d, 0, WALL_HEIGHT), count, 45, 15, 0.7);
    return false;
  }
  const scatter = w.pellets > 1;
  let left = sudo ? Infinity : 1 + w.pierce;
  for (const { e, t, head } of hits) {
    const [near, far] = w.falloff;
    const falloff = 1 - (1 - (w.floor ?? 0.25)) * clamp((t - near) / (far - near), 0, 1);
    const damage = sudo ? 9999 : w.damage * (hasPower(s, 'dangerous') ? 1.65 : 1) * falloff * (head ? w.crit : 1);
    // Every pellet shoves, so a fuller, closer hit throws further.
    const dead = wound(s, h, e, damage, dx, dy, (w.knockback / Math.sqrt(w.pellets)) * (scatter ? falloff : 1), head ? 'crit' : 'hit');
    struck.add(e);
    const sound = head ? 'crit' : 'hit';
    if (!s.sfx.includes(sound)) s.sfx.push(sound);
    if (!dead) burst(s, e.x, e.y, clamp(eye + slope * t, e.z, e.z + ENEMIES[e.kind].height), s.reduced ? 3 : scatter ? 4 : 9, e.hue, 20, scatter ? 1.6 : 1);
    // A pellet that finds its target already finished carries on to whoever stands behind.
    if (!(scatter && dead) && --left <= 0) break;
  }
  return true;
}

/** Launch the sprite with the force its pellets built up, plus confetti. */
function knockOut(s: GameState, h: Hidden, e: Enemy): void {
  const b = brain(h, e), style = pick(['spin', 'flatten', 'fly'] as const);
  const calm = s.reduced;
  s.corpses.push({
    kind: e.kind, x: e.x, y: e.y, z: e.z, hue: e.hue, enraged: e.enraged, style, age: 0,
    vx: b.kx * 0.6, vy: b.ky * 0.6, vz: style === 'flatten' || calm ? 0 : between(2, 3.2),
    angle: 0, spin: calm || style === 'flatten' ? 0 : (Math.random() < 0.5 ? -1 : 1) * (style === 'spin' ? between(14, 20) : 5),
  });
  s.corpses.splice(0, Math.max(0, s.corpses.length - BLAST.maxCorpses));
  burst(s, e.x, e.y, e.z + ENEMIES[e.kind].height * 0.7, calm ? 6 : 35, e.hue, 180, 3);
}

function multiKill(s: GameState, dead: Enemy[]): void {
  const bonus = Math.round(BLAST.multiBonus * (dead.length - 1) * MODES[s.mode].score * (hasPower(s, 'dangerous') ? DANGER_SCORE : 1));
  s.score += bonus;
  const e = dead[0];
  s.popups.push({ x: e.x, y: e.y, z: ENEMIES[e.kind].height + 0.25, text: `MULTI +${bonus}`, age: 0 });
  announce(s, `${dead.length} IN ONE BLAST! +${bonus}`);
  s.sfx.push('multikill');
}

/** Lets the viewmodel follow the attack that just set s.shotCooldown. */
function strikeTimer(s: GameState): void {
  s.attack = { age: 0, total: s.shotCooldown, count: (s.attack?.count ?? 0) + 1 };
}

/** One swing at the nearest subagent in front, within reach and not behind a wall. */
function stab(s: GameState, h: Hidden): void {
  const p = s.player;
  s.shotCooldown = KNIFE.delay * (hasPower(s, 'dangerous') ? 0.5 : hasPower(s, 'fastmode') ? 0.55 : 1);
  s.recoil = KNIFE.kick;
  strikeTimer(s);
  s.sfx.push('swing');
  const dist = (e: Enemy) => Math.hypot(e.x - p.x, e.y - p.y) - ENEMIES[e.kind].radius;
  const [e] = s.enemies.filter((e) => {
    const off = Math.atan2(e.y - p.y, e.x - p.x) - p.angle;
    return dist(e) <= KNIFE.range && Math.abs(Math.atan2(Math.sin(off), Math.cos(off))) <= KNIFE.arc
      && p.z < e.z + ENEMIES[e.kind].height && clearPath(s.map, p.x, p.y, e.x, e.y);
  }).sort((a, b) => dist(a) - dist(b));
  if (!e) return;
  // Running in at speed hits harder.
  const damage = hasPower(s, 'sudo') ? 9999 : KNIFE.damage * (1 + KNIFE.momentum * clamp(p.speed - 1, 0, 1));
  const dead = wound(s, h, e, damage, Math.cos(p.angle), Math.sin(p.angle), KNIFE.knockback, 'hit');
  s.sfx.push('stab');
  if (dead) {
    knockOut(s, h, e);
    purge(s, h, e, true);
  } else burst(s, e.x, e.y, e.z + ENEMIES[e.kind].height / 2, s.reduced ? 3 : 9, e.hue, 20, 1);
}

function shoot(s: GameState, h: Hidden, kind: FirearmKind): void {
  const w = WEAPONS[kind], p = s.player;
  const danger = hasPower(s, 'dangerous');
  if (!danger) s.arsenal[kind]!.mag--;
  s.shotCooldown = w.delay * (danger ? 0.5 : hasPower(s, 'fastmode') ? 0.55 : 1)
    * (active(s, 'rateLimit') && !danger ? ESCALATE.rateLimit.fireDelay : 1);
  strikeTimer(s);
  s.recoil = w.kick;
  s.flash = 0.06;
  s.sfx.push(`fire-${kind}`);
  const cone = s.cone, rand = s.rng.spread;
  let hit = false;
  const struck = new Set<Enemy>();
  for (let i = 0; i < w.pellets; i++) {
    const r = Math.sqrt(rand()) * cone, a = rand() * Math.PI * 2;
    if (fireRay(s, h, kind, p.angle + r * Math.cos(a), p.pitch + r * Math.sin(a), struck)) hit = true;
  }
  // Purged only after the whole blast, so every pellet counts towards the force.
  const dead = [...struck].filter((e) => e.hp <= 0);
  for (const e of dead) {
    knockOut(s, h, e);
    purge(s, h, e);
  }
  if (kind === 'shotgun') {
    s.blast = { age: 0, kills: dead.length };
    s.flash = BLAST.flash;
    s.shake = Math.max(s.shake, BLAST.shake);
    if (dead.length > 1) multiKill(s, dead);
  }
  s.stats.shots++;
  if (hit) s.stats.hits++;
  h.bloom = Math.min(MAX_BLOOM, h.bloom + w.bloom);
  const before = p.pitch;
  p.pitch = Math.min(MOVE.maxPitch, p.pitch + w.climb);
  h.climb += (p.pitch - before) * 0.6;
}

function updateWeapons(s: GameState, h: Hidden, input: Input, dt: number): void {
  const p = s.player;
  const pressed = input.fire && !h.wasFiring;
  h.wasFiring = input.fire;
  h.press = pressed ? PRESS_BUFFER : Math.max(0, h.press - dt);
  h.bloom *= Math.exp(-6 * dt);
  // Recover part of the view kick, unless the player already pulled down.
  if (input.pitch < 0) h.climb = Math.max(0, h.climb + input.pitch);
  const back = h.climb * Math.min(1, 8 * dt);
  h.climb -= back;
  p.pitch -= back;
  s.shotCooldown = Math.max(0, s.shotCooldown - dt);
  s.raising = Math.max(0, s.raising - dt / RAISE_TIME);

  // Number keys belong to an open prompt, and are dead for a moment around one. Wheel, Q and V never are.
  if (!s.approval && h.prompts.lock <= 0 && input.digit) {
    const slot = SLOT_KEYS[input.digit - 1];
    const kind = heldList(s).find((k) => SLOT[k] === slot);
    if (kind) switchTo(s, kind);
  }
  if (input.cycle) {
    const owned = heldList(s);
    const i = owned.indexOf(s.weapon);
    switchTo(s, owned[(i + Math.sign(input.cycle) + owned.length) % owned.length]);
  }
  if (input.knife) switchTo(s, s.weapon !== 'knife' ? 'knife' : selectable(s, s.previousWeapon) ? s.previousWeapon : heldList(s)[0]);
  if (!s.sandbox && input.drop) dropWeapon(s);
  if (input.use) useWeapon(s, h);

  const pistol = s.arsenal.pistol;
  if (pistol && !pistol.reserve && pistol.mag < COMBAT.emergencyRounds) {
    if ((h.emergency += dt) >= COMBAT.emergencyEvery) {
      h.emergency = 0;
      pistol.mag++;
    }
  } else h.emergency = 0;

  const danger = hasPower(s, 'dangerous');
  if (danger) s.reload = null;
  else if (!hasAmmo(s, s.weapon)) {
    const dry = s.weapon;
    const next = [...WEAPON_ORDER].reverse().find((k) => hasAmmo(s, k)) ?? (s.arsenal.pistol ? 'pistol' : 'knife');
    if (dry === 'machinegun') {
      switchTo(s, selectable(s, s.previousWeapon) ? s.previousWeapon : next);
      delete s.arsenal.machinegun;
    } else switchTo(s, next);
  }

  s.inspect = Math.max(0, s.inspect - dt / INSPECT_TIME);
  if (input.inspect) {
    h.press = 0;
    if (!s.reload && s.raising <= 0) {
      s.inspect = 1;
      s.attack = null;
    }
  } else if (pressed) s.inspect = 0;
  if (input.reload) startReload(s);
  if (s.reload) s.inspect = 0;
  tickReload(s, dt);

  const held = s.weapon;
  const speed = Math.hypot(p.vx, p.vy) / MOVE.runSpeed;
  s.cone = held === 'knife' ? 0 : WEAPONS[held].spread + h.bloom + (!p.grounded ? ACCURACY.air
    : p.sliding ? ACCURACY.slide : ACCURACY.run * clamp((speed - 0.3) / 0.7, 0, 1));

  if (input.inspect || s.inspect > 0) return;

  if (held === 'knife') {
    h.press = 0;
    if ((input.fire || pressed) && s.shotCooldown <= 0 && s.raising <= 0) stab(s, h);
    return;
  }
  const w = WEAPONS[held], a = s.arsenal[held]!;
  const wants = w.auto || danger ? input.fire || h.press > 0 : h.press > 0;
  if (!wants || s.shotCooldown > 0 || s.raising > 0) return;
  if (s.reload) {
    if (!w.perShell || !a.mag || h.press <= 0) return;
    s.reload = null; // a fresh press interrupts shell loading
  }
  h.press = 0;
  if (a.mag > 0 || danger) shoot(s, h, held);
  else if (a.reserve) startReload(s);
  else {
    s.sfx.push('empty');
    s.shotCooldown = w.delay;
  }
}

// ---------- picking up and dropping ----------

/** The floor gun E would take: the closest one in reach and in sight. */
export function useTarget(s: GameState): Pickup | undefined {
  const p = s.player;
  const dist = (k: Pickup) => Math.hypot(k.x - p.x, k.y - p.y);
  return s.pickups.filter((k) => isFirearm(k.kind) && dist(k) <= USE_REACH && clearPath(s.map, p.x, p.y, k.x, k.y))
    .sort((a, b) => dist(a) - dist(b))[0];
}

function freshAmmo(s: GameState, kind: FirearmKind): Ammo {
  const w = WEAPONS[kind];
  return { mag: w.mag, reserve: Math.min(w.maxReserve, Math.round(w.reserve * MODES[s.mode].supplies)) };
}

/** Put a carried gun on the floor, ammo and all. */
function leave(s: GameState, kind: FirearmKind, x: number, y: number): void {
  s.pickups.push({ kind, x, y, age: 0, fixed: false, ammo: { ...s.arsenal[kind]! } });
  delete s.arsenal[kind];
  s.sfx.push('drop');
}

function dropWeapon(s: GameState): void {
  const kind = s.weapon, p = s.player;
  if (kind === 'knife' || !s.arsenal[kind]) return;
  const x = p.x + Math.cos(p.angle) * 0.6, y = p.y + Math.sin(p.angle) * 0.6;
  const clear = clearPath(s.map, p.x, p.y, x, y, 0.1) && !isWall(s.map, x, y);
  leave(s, kind, clear ? x : p.x, clear ? y : p.y);
  draw(s, heldList(s).find((k) => k !== 'knife') ?? 'knife');
}

function useWeapon(s: GameState, h: Hidden): void {
  const item = useTarget(s);
  if (!item) return;
  const kind = item.kind as FirearmKind;
  const old = WEAPON_ORDER.find((k) => s.arsenal[k] && SLOT[k] === SLOT[kind]);
  if (old === kind && !item.ammo) { // same gun from the map: it is only ammo to you
    if (!take(s, kind)) return;
  } else {
    if (old) leave(s, old, item.x, item.y);
    s.arsenal[kind] = item.ammo ? { ...item.ammo } : freshAmmo(s, kind);
    if (s.weapon !== 'machinegun' && s.weapon !== old) s.previousWeapon = s.weapon;
    draw(s, kind);
    s.sfx.push('weapon');
  }
  s.pickups.splice(s.pickups.indexOf(item), 1);
  if (item.fixed) h.respawns.push({ item, left: MODES[s.mode].respawn });
}

// ---------- pickups ----------

/** Adds reserve ammo, scaled by the mode. Returns false if there was no room. */
function addReserve(s: GameState, kind: FirearmKind, rounds: number): boolean {
  const a = s.arsenal[kind], max = WEAPONS[kind].maxReserve;
  if (!a || a.reserve >= max) return false;
  a.reserve = Math.min(max, a.reserve + Math.max(1, Math.round(rounds * MODES[s.mode].supplies)));
  return true;
}

/** For tools outside the simulation (sandbox panel, debug keys): a speedrun does not survive it. */
export function activatePower(s: GameState, kind: PowerKind): void {
  invalidate(s, 'debug power-up');
  grantPower(s, kind);
}

function grantPower(s: GameState, kind: PowerKind): void {
  const p = s.player;
  if (kind === 'tokens') {
    p.hp = Math.min(p.maxHp, p.hp + 25);
    s.sfx.push('pickup');
    return;
  }
  s.powers = s.powers.filter((w) => w.kind !== kind);
  s.powers.push({ kind, time: kind === 'dangerous' ? DANGER_TIME : POWER_TIME });
  s.surge = { x: p.x, y: p.y, age: 0 };
  if (kind !== 'dangerous') {
    s.sfx.push('pickup');
    return;
  }
  s.sfx.push('dangerous');
  s.reload = null;
  s.banner = { text: 'PERMISSION CHECKS DISABLED', sub: 'what could possibly go wrong?', age: 0 };
  for (const e of s.enemies) if (e.lineTime > 0) e.line = pick(PANIC_LINES);
}

/** Returns false if the item would be wasted, so it stays on the floor. */
function take(s: GameState, kind: PickupKind): boolean {
  if (kind === 'pirate') {
    unlockPirateGold();
    hidden.get(s)!.pirateUntil = s.time + PIRATE_DIALOGUE_SECONDS;
    for (const e of s.enemies) if (e.lineTime > 0) e.line = pick(PIRATE_DIALOGUE);
    announce(s, 'ARRR, YOUR TOKENS BE MINE.');
    s.sfx.push('pirate');
    return true;
  }
  if (kind === 'tokens' && s.player.hp >= s.player.maxHp) return false;
  if (kind === 'tokens' || kind === 'fastmode' || kind === 'sudo' || kind === 'dangerous') {
    grantPower(s, kind);
    if (kind === 'tokens') s.stats.tokens++;
    return true;
  }
  if (kind === 'ammo') {
    const main = ammoKind(s);
    let used = false;
    for (const k of WEAPON_ORDER) used = addReserve(s, k, WEAPONS[k].mag * (k === main ? 2 : 0.75)) || used;
    if (used) s.sfx.push('ammo');
    return used;
  }
  const w = WEAPONS[kind], owned = s.arsenal[kind];
  if (!owned) return false; // new guns are taken deliberately, with E
  if (kind === 'machinegun') {
    if (owned.mag >= w.mag) return false;
    owned.mag = w.mag;
  } else if (!addReserve(s, kind, w.reserve)) return false;
  s.sfx.push('weapon');
  return true;
}

function updatePickups(s: GameState, h: Hidden, dt: number): void {
  const p = s.player;
  s.powers = s.powers.filter((w) => (w.time -= dt) > 0);
  h.respawns = h.respawns.filter((r) => {
    if ((r.left -= dt) > 0) return true;
    s.pickups.push({ ...r.item, age: 0 });
    return false;
  });
  s.pickups = s.pickups.filter((item) => {
    item.age += dt;
    const near = Math.hypot(item.x - p.x, item.y - p.y) <= MOVE.radius + 0.3;
    if (item.objective) {
      if (!near) return true;
      s.challenge!.progress++;
      s.stats.tokens++;
      s.sfx.push('pickup');
      s.popups.push({ x: item.x, y: item.y, z: 0.6, text: `${s.challenge!.progress}/${s.challenge!.target}`, age: 0 });
      return false;
    }
    if (!near || item.ammo || !take(s, item.kind)) return item.fixed || !!item.ammo || item.age < PICKUP_LIFE;
    if (item.fixed) h.respawns.push({ item, left: MODES[s.mode].respawn });
    return false;
  });
}

// ---------- enemies ----------

function brain(h: Hidden, e: Enemy): Brain {
  let b = h.brains.get(e);
  if (!b) {
    b = { attack: 'melee', vx: 0, vy: 0, vz: 0, leaping: false, kx: 0, ky: 0, special: betweenWith(h.rand, 0.5, 2), dodge: 0 };
    if (e.kind === 'jonkler') b.boss = newJonkler(h.rand);
    h.brains.set(e, b);
  }
  return b;
}

function hurtPlayer(s: GameState, e: { enraged: boolean } | null, base: number): void {
  if (hasPower(s, 'dangerous')) return;
  const mode = MODES[s.mode];
  const ramp = Math.min(COMBAT.damageCap, COMBAT.damageStart + COMBAT.damagePerLevel * (s.level - 1));
  const rage = e?.enraged ? 1 + (RAGE.damage - 1) * mode.ragePenalty : 1;
  s.player.hp = Math.max(0, s.player.hp - Math.ceil(base * mode.enemyDamage * ramp * rage));
  s.shake = 1;
  s.pain = 1;
  s.sfx.push('hurt');
}

const aggression = (s: GameState) => {
  const mode = MODES[s.mode];
  return mode.aggression * (1 + s.ignored * RAGE.perIgnored * mode.ragePenalty);
};

/** Heading down a flow field towards its source. */
function downhill(map: GameMap, flow: Int32Array, x: number, y: number): [number, number] | null {
  const c = Math.floor(y) * map.w + Math.floor(x);
  let best = c;
  for (const n of [c + 1, c - 1, c + map.w, c - map.w])
    if (flow[n] >= 0 && (flow[best] < 0 || flow[n] < flow[best])) best = n;
  return best === c ? null : [(best % map.w) + 0.5, Math.floor(best / map.w) + 0.5];
}

function fireShot(s: GameState, e: Enemy): void {
  if (s.shots.length >= COMBAT.maxShots) return;
  const p = s.player;
  const speed = COMBAT.shotSpeed * Math.min(1.5, aggression(s));
  // Lead the target only partly, so changing direction dodges it.
  const t = (Math.hypot(p.x - e.x, p.y - e.y) / speed) * 0.6;
  const dx = p.x + p.vx * t - e.x, dy = p.y + p.vy * t - e.y, d = Math.hypot(dx, dy) || 1;
  s.shots.push({
    x: e.x, y: e.y, z: SHOT_HEIGHT[e.aim ?? 'low'], vx: (dx / d) * speed, vy: (dy / d) * speed, vz: 0,
    age: 0, damage: ENEMIES[e.kind].damage * (e.enraged ? 1 + (RAGE.damage - 1) * MODES[s.mode].ragePenalty : 1), hue: e.hue,
  });
  s.sfx.push('enemyshot');
}

function summon(s: GameState, h: Hidden, e: Enemy): void {
  let n = 0;
  for (const [ox, oy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
    const x = Math.floor(e.x) + ox + 0.5, y = Math.floor(e.y) + oy + 0.5;
    if (n >= 2 || s.enemies.length >= HARD_CAP || isWall(s.hazards.nav, x, y)) continue;
    if (Math.hypot(x - s.player.x, y - s.player.y) < 3) continue;
    addEnemy(s, h, 'haiku', x, y);
    n++;
  }
}

/** Telegraph is over: do the thing. */
function strike(s: GameState, h: Hidden, e: Enemy, b: Brain): void {
  const p = s.player, k = ENEMIES[e.kind];
  const dx = p.x - e.x, dy = p.y - e.y, d = Math.hypot(dx, dy);
  if (b.attack === 'melee') {
    if (d < k.radius + MOVE.radius + 0.4 && p.z - e.z < COMBAT.jumpClear) hurtPlayer(s, e, k.damage);
  } else if (b.attack === 'leap') {
    const air = 0.5;
    const tx = dx + p.vx * air * 0.5, ty = dy + p.vy * air * 0.5;
    const reach = Math.min(1, 6 / (Math.hypot(tx, ty) || 1)); // overshoots are capped
    b.vx = (tx * reach) / air;
    b.vy = (ty * reach) / air;
    b.vz = (MOVE.gravity * air) / 2;
    b.leaping = true;
  } else if (b.attack === 'shot') fireShot(s, e);
  else if (b.attack === 'slam') {
    s.rings.push({ x: e.x, y: e.y, age: 0 });
    s.sfx.push('compactor-slam');
    if (d < SLAM.reach && p.z - e.z < COMBAT.jumpClear && clearPath(s.map, e.x, e.y, p.x, p.y)) hurtPlayer(s, e, k.damage * SLAM.damage);
  }
  else summon(s, h, e);
}

/** Close along the corridors, or in plain view. */
function awake(s: GameState, h: Hidden, e: Enemy): boolean {
  const { map, player: p } = s;
  const steps = h.flow[Math.floor(e.y) * map.w + Math.floor(e.x)];
  return (steps >= 0 && steps <= COURSE.wakeSteps)
    || (Math.hypot(e.x - p.x, e.y - p.y) < COURSE.see && clearPath(map, e.x, e.y, p.x, p.y));
}

function moveEnemy(s: GameState, h: Hidden, e: Enemy, dt: number): void {
  const { map, player: p } = s;
  const k = ENEMIES[e.kind], b = brain(h, e), mode = MODES[s.mode];
  e.hurt = Math.max(0, e.hurt - dt);
  if (e.lineTime > 0 && (e.lineTime -= dt) <= 0) { e.line = ''; e.lineTime = 0; }
  if (b.kx || b.ky) {
    moveCircle(s.hazards.enemyMap, e, b.kx * dt, b.ky * dt, k.radius);
    const drag = Math.exp(-8 * dt);
    b.kx = Math.abs(b.kx) < 0.05 ? 0 : b.kx * drag;
    b.ky = Math.abs(b.ky) < 0.05 ? 0 : b.ky * drag;
  }

  if (e.asleep && (e.enraged || awake(s, h, e))) e.asleep = false;
  const rate = aggression(s) * (active(s, 'rateLimit') ? ESCALATE.rateLimit.enemies : 1) * (e.enraged ? 1 + (RAGE.speed - 1) * mode.ragePenalty : 1);
  e.stunned = Math.max(0, e.stunned - dt);
  const idle = h.freeze > 0 || e.stunned > 0;

  if (b.leaping) {
    if (!idle) moveCircle(s.hazards.enemyMap, e, b.vx * dt, b.vy * dt, k.radius);
    b.vz -= MOVE.gravity * dt;
    e.z = Math.max(0, e.z + b.vz * dt);
    const touching = Math.hypot(p.x - e.x, p.y - e.y) < k.radius + MOVE.radius + 0.15;
    if (!idle && touching && (b.vx || b.vy) && p.z - e.z < COMBAT.jumpClear) {
      hurtPlayer(s, e, k.damage);
      b.vx = b.vy = 0;
    }
    if (e.z <= 0) b.leaping = false;
    return;
  }
  if (idle) {
    e.windup = 0;
    if (b.boss) calmJonkler(b.boss);
    return;
  }

  e.cooldown = Math.max(0, e.cooldown - dt * rate);
  b.special = Math.max(0, b.special - dt * rate);
  b.dodge = Math.max(0, b.dodge - dt);
  if (e.windup > 0 && !b.boss) {
    // Telegraphing: stand still so the player can read it.
    if ((e.windup -= dt * rate) <= 0) {
      e.windup = 0;
      strike(s, h, e, b);
    }
    return;
  }

  const dx = p.x - e.x, dy = p.y - e.y, d = Math.hypot(dx, dy);
  if (e.asleep || (s.sandbox && !s.sandbox.hostile)) {
    if (b.boss) { calmJonkler(b.boss); e.windup = 0; }
    const [dx, dy] = wander(e, s.time);
    moveCircle(s.hazards.enemyMap, e, dx * k.speed * dt * 0.4, dy * k.speed * dt * 0.4, k.radius);
    return;
  }
  const sight = clearPath(map, e.x, e.y, p.x, p.y, k.radius);
  const haste = Math.min(COMBAT.hasteCap, 1 + COMBAT.hastePerLevel * (s.level - 1));
  const steerSight = sight && clearPath(s.hazards.nav, e.x, e.y, p.x, p.y, k.radius);
  if (b.boss) return updateJonkler(s, e, b.boss, dt, {
    rate, speed: k.speed * rate * haste, sight,
    waypoint: steerSight ? null : downhill(s.hazards.nav, h.flow, e.x, e.y),
    canSummon: s.enemies.length < aliveCap(s),
    summon: () => summon(s, h, e), hurtPlayer: () => hurtPlayer(s, e, k.damage),
  });
  const windUp = (attack: Attack, time: number) => { b.attack = attack; e.windup = time; };

  if (d < k.radius + MOVE.radius + 0.2 && e.cooldown <= 0) {
    e.cooldown = 1.1;
    return windUp('melee', e.kind === 'opus' ? 0.45 : 0.22);
  }
  if (b.special <= 0 && sight) {
    if (e.kind === 'haiku' && d > 1.2 && d < 4.5) {
      b.special = betweenWith(h.rand, 2, 3.5);
      return windUp('leap', 0.35);
    }
    if (e.kind === 'sonnet' && d > 2 && d < 12) {
      b.special = betweenWith(h.rand, 2, 3);
      e.aim = h.rand() < 0.5 ? 'high' : 'low';
      return windUp('shot', 0.75);
    }
    if ((e.kind === 'opus' || e.kind === 'agent') && d < SLAM.reach) {
      b.special = betweenWith(h.rand, ...SLAM.every);
      e.aim = 'low'; // the renderer's JUMP! warning
      return windUp('slam', SLAM.windup);
    }
  }
  if ((e.kind === 'opus' || e.kind === 'agent') && b.special <= 0 && d > 3 && s.enemies.length < aliveCap(s)) {
    b.special = betweenWith(h.rand, 8, 12);
    e.aim = undefined;
    return windUp('summon', 1);
  }

  let tx = p.x, ty = p.y, speed = k.speed * rate * haste;
  if (e.kind === 'sonnet' && steerSight && d < 7) {
    // Hold mid range: back off when crowded, otherwise circle.
    const side = e.id % 2 ? 1 : -1, out = d < 4 ? -1 : d > 6 ? 0.6 : 0;
    tx = e.x + (dx / d) * out - (dy / d) * side;
    ty = e.y + (dy / d) * out + (dx / d) * side;
    speed *= 0.75;
  } else if (e.id % 3 === 0 && d > 3 && h.cutCell >= 0) {
    // Cutters head for where the player is going.
    const next = downhill(s.hazards.nav, h.cut, e.x, e.y);
    if (next) [tx, ty] = next;
  } else if (!steerSight) {
    const next = downhill(s.hazards.nav, h.flow, e.x, e.y);
    if (next) [tx, ty] = next;
  } else if (e.kind === 'haiku' && d > 2) {
    // Flank: come in at an angle instead of head on.
    const side = (e.id % 2 ? 1 : -1) * Math.min(2, d * 0.4);
    tx -= (dy / d) * side;
    ty += (dx / d) * side;
  }
  const far = Math.hypot(tx - e.x, ty - e.y);
  const step = Math.min(far, speed * dt);
  if (far > 1e-6) moveCircle(s.hazards.enemyMap, e, ((tx - e.x) / far) * step, ((ty - e.y) / far) * step, k.radius);
}

function moveEnemies(s: GameState, h: Hidden, dt: number): void {
  const { player: p, enemies } = s;
  for (const e of [...enemies]) moveEnemy(s, h, e, dt);
  for (let i = 0; i < enemies.length; i++) {
    const a = enemies[i], ra = ENEMIES[a.kind].radius;
    for (let j = i + 1; j < enemies.length; j++) {
      const b = enemies[j], rb = ENEMIES[b.kind].radius;
      const dx = b.x - a.x, dy = b.y - a.y, d = Math.hypot(dx, dy);
      const overlap = ra + rb - d;
      if (overlap <= 0) continue;
      const nx = d > 1e-6 ? dx / d : Math.cos(a.id), ny = d > 1e-6 ? dy / d : Math.sin(a.id);
      moveCircle(s.hazards.enemyMap, a, (-nx * overlap) / 2, (-ny * overlap) / 2, ra);
      moveCircle(s.hazards.enemyMap, b, (nx * overlap) / 2, (ny * overlap) / 2, rb);
    }
    const dx = a.x - p.x, dy = a.y - p.y, d = Math.hypot(dx, dy);
    const touch = ra + MOVE.radius;
    const under = h.brains.get(a)?.boss?.state === 'lunge'; // a jumped lunge passes below, not stopped by the player
    if (!under && p.z < ENEMIES[a.kind].height && d < touch && d > 1e-6)
      moveCircle(s.hazards.enemyMap, a, (dx / d) * (touch - d), (dy / d) * (touch - d), ra);
  }
}

function moveShots(s: GameState, dt: number): void {
  const p = s.player;
  s.shots = s.shots.filter((q: Shot) => {
    q.age += dt;
    const mx = q.vx * dt, my = q.vy * dt, len = Math.hypot(mx, my);
    const wall = len > 0 ? Math.min(castRay(s.map, q.x, q.y, mx / len, my / len).dist, rayHazard(s.hazards, q.x, q.y, q.z, mx / len, my / len, q.vz * dt / len)) : Infinity;
    const travel = Math.min(len, wall);
    const ux = len > 0 ? mx / len : 0, uy = len > 0 ? my / len : 0;
    // Closest approach along this step, so a fast shot cannot skip past the player.
    const along = clamp((p.x - q.x) * ux + (p.y - q.y) * uy, 0, travel);
    const near = Math.hypot(q.x + ux * along - p.x, q.y + uy * along - p.y) < MOVE.radius + SHOT_RADIUS;
    if (near && p.z < q.z + 0.03 && hitTop(p) > q.z) {
      hurtPlayer(s, null, q.damage);
      return false;
    }
    q.x += ux * travel;
    q.y += uy * travel;
    q.z += q.vz * dt;
    if (wall <= len) {
      burst(s, q.x - ux * 0.05, q.y - uy * 0.05, q.z, s.reduced ? 2 : 6, q.hue, 20, 0.8);
      return false;
    }
    return q.age < 4;
  });
}

// ---------- per frame ----------

function ageEffects(s: GameState, dt: number): void {
  for (const q of s.particles) {
    q.life -= dt;
    q.vz -= 4 * dt;
    q.x += q.vx * dt;
    q.y += q.vy * dt;
    q.z += q.vz * dt;
    if (q.z < 0) {
      q.z = 0;
      q.vz *= -0.5;
      q.vx *= 0.7;
      q.vy *= 0.7;
    }
  }
  s.particles = s.particles.filter((q) => q.life > 0);
  for (const c of s.corpses) {
    c.age += dt;
    moveCircle(s.map, c, c.vx * dt, c.vy * dt, ENEMIES[c.kind].radius);
    c.angle += c.spin * dt;
    c.vz -= MOVE.gravity * dt;
    c.z = Math.max(0, c.z + c.vz * dt);
    if (c.z === 0) { // landed: skid to a stop
      c.vz = 0;
      const drag = Math.exp(-8 * dt);
      c.vx *= drag;
      c.vy *= drag;
      c.spin *= drag;
    }
  }
  s.corpses = s.corpses.filter((c: Corpse) => c.age < BLAST.corpseTime);
  if (s.blast && (s.blast.age += dt) > BLAST.time) s.blast = null;
  for (const r of s.rings) r.age += dt;
  s.rings = s.rings.filter((r) => r.age < 0.8);
  for (const t of s.popups) { t.age += dt; t.z += 0.25 * dt; }
  s.popups = s.popups.filter((t) => t.age < 1.2);
  for (const f of s.feed) f.age += dt;
  if (s.banner && (s.banner.age += dt) > 2.5) s.banner = null;
  if (s.attack) s.attack.age += dt;
  if (s.hitMarker && (s.hitMarker.age += dt) > 0.25) s.hitMarker = null;
  s.recoil = Math.max(0, s.recoil - (s.weapon === 'shotgun' ? BLAST.recoilRecovery : 6) * dt);
  s.flash = Math.max(0, s.flash - dt);
  s.shake = Math.max(0, s.shake - 3 * dt);
  s.pain = Math.max(0, s.pain - 1.5 * dt);
  if (s.surge && (s.surge.age += dt) > 1.5) s.surge = null;
}

function randomEvent(s: GameState, h: Hidden): void {
  const event = pickWith(s.rng.hazards, EVENTS);
  announce(s, event.text);
  s.sfx.push('event');
  switch (event.effect) {
    case 'swarm':
      for (let i = 3 + Math.min(5, s.level >> 1); i > 0 && s.enemies.length < HARD_CAP; i--) spawn(s, h);
      break;
    case 'freeze': h.freeze = 4; break;
    case 'heal': s.player.hp = Math.min(s.player.maxHp, s.player.hp + 30); break;
    case 'speed':
      for (let i = 0; i < 5; i++) s.boosts.push(BOOST_TIME);
      s.boosts.splice(0, Math.max(0, s.boosts.length - MAX_BOOSTS));
      break;
    case 'chatter': for (const e of s.enemies) speak(s, h, e); break;
  }
}

/** Survival escalations: a warning, then a few seconds under different rules. */
function updateEscalation(s: GameState, h: Hidden, dt: number): void {
  const e = s.event;
  if (!e) return;
  e.left -= dt;
  if (e.phase === 'warning') {
    if (e.left > 0) return;
    e.phase = 'active';
    e.left = e.total = ESCALATIONS[e.kind].time;
    if (e.kind === 'agentSwarm') {
      for (let i = 0; i < ESCALATE.swarm.count && s.enemies.length < HARD_CAP; i++) {
        const q = spawn(s, h, 'haiku');
        if (q) q.hp *= ESCALATE.swarm.hp;
      }
    } else if (e.kind === 'mergeConflict') {
      h.branches = [];
      h.mergeIn = ESCALATE.mergeConflict.window;
      for (let i = 0; i < 2 && s.enemies.length < HARD_CAP; i++) {
        const q = spawn(s, h, 'sonnet');
        if (q) h.branches.push(q);
      }
      h.branches.forEach((q, i) => say(s, q, i ? '>>>>>>> incoming change' : '<<<<<<< HEAD'));
    } else if (e.kind === 'usageReset') {
      for (const k of WEAPON_ORDER) if (s.arsenal[k]) s.arsenal[k].mag = WEAPONS[k].mag;
      s.reload = null;
      s.player.hp = Math.min(s.player.maxHp, s.player.hp + ESCALATE.reset.heal);
      h.freeze = Math.max(h.freeze, ESCALATE.reset.freeze);
    }
  }
  if (e.kind === 'compaction') triggerCompactors(s.hazards); // only wakes the open ones, so this keeps them cycling
  if (e.kind === 'mergeConflict') {
    const alive = h.branches.filter((q) => s.enemies.includes(q));
    if (!alive.length) {
      if (h.branches.length) {
        s.score += Math.round(ESCALATE.mergeConflict.score * MODES[s.mode].score);
        announce(s, 'CONFLICT RESOLVED');
      }
      e.left = 0;
    } else if (e.left <= 0 || (alive.length < h.branches.length && (h.mergeIn -= dt) <= 0)) {
      for (const q of alive) q.enraged = true;
      announce(s, 'FORCE PUSHED. THE SURVIVOR IS ANGRY');
      s.sfx.push('enrage');
      e.left = 0;
    }
  }
  if (e.left <= 0) s.event = null;
}

/** Where the player is heading: a few cells along their velocity, stopping at walls. */
function cutCell(s: GameState): number {
  const { map, player: p } = s;
  const v = Math.hypot(p.vx, p.vy);
  if (v < 1) return -1;
  const reach = Math.max(0, Math.min(v * 0.9, 5, castRay(map, p.x, p.y, p.vx / v, p.vy / v).dist - 0.3));
  return Math.floor(p.y + (p.vy / v) * reach) * map.w + Math.floor(p.x + (p.vx / v) * reach);
}

export function update(s: GameState, input: Input, dt: number): void {
  dt = clamp(dt, 0, 0.05);
  const h = hidden.get(s)!, run = s.challenge;
  if (run?.status === 'ready') { // look around for free; the first other input starts the clock
    if (!(input.forward || input.strafe || input.fire || input.jump || input.slide || input.reload || input.cycle || input.digit
      || input.use || input.drop || input.inspect || input.knife)) return movePlayer(s.hazards.playerMap, s.player, input, 0, { danger: false, sfx: s.sfx });
    run.status = 'running';
  }
  ageEffects(s, dt);
  if (s.over) return;
  if (run) {
    if (dt !== STEP) invalidate(s, 'variable time step');
    tickChallenge(run);
  }
  const p = s.player;
  s.time += dt;

  const level = 1 + Math.floor(s.time / MODES[s.mode].levelTime);
  if (!s.sandbox && !run && level > s.level) {
    s.level = level;
    announce(s, `LEVEL ${level}`);
    s.sfx.push('levelup');
  }

  const danger = hasPower(s, 'dangerous');
  s.boosts = s.boosts.map((t) => t - dt).filter((t) => t > 0);
  const target = danger ? DANGER_SPEED_MUL : Math.min(COMBAT.maxSpeedMul, 1 + COMBAT.boost * s.boosts.length);
  p.speedMul = target > p.speedMul
    ? Math.min(target, p.speedMul + (danger ? DANGER_RISE : SPEED_RISE) * dt)
    : Math.max(target, p.speedMul - (p.speedMul > COMBAT.maxSpeedMul ? DANGER_FALL : SPEED_FALL) * dt);
  movePlayer(s.hazards.playerMap, p, input, dt, { danger, sfx: s.sfx, lowAt: lowAt(s.hazards) });
  s.stats.topSpeed = Math.max(s.stats.topSpeed, p.speed);

  const cell = Math.floor(p.y) * s.map.w + Math.floor(p.x);
  if (cell !== h.cell) computeFlow(s.hazards.nav, h.flow, (h.cell = cell));
  const cut = cutCell(s);
  if (cut !== h.cutCell) {
    h.cutCell = cut;
    if (cut >= 0) computeFlow(s.hazards.nav, h.cut, cut);
  }

  updatePickups(s, h, dt);
  updateWeapons(s, h, input, dt);
  if (s.comboTime > 0 && (s.comboTime -= dt) <= 0) {
    s.multiplier = Math.max(1, s.multiplier - 1);
    s.comboTime = s.multiplier > 1 ? COMBO_DECAY_TIME : 0;
  }

  if (run) { if (run.objective === 'boss') bossStages(s, h, dt); }
  else if (!s.sandbox) director(s, h, dt);
  h.freeze = Math.max(0, h.freeze - dt);
  moveEnemies(s, h, dt);
  const hooks: HazardHooks = {
    kill: (e) => purge(s, h, e),
    hurtPlayer: (damage) => hurtPlayer(s, null, damage),
    compaction: () => announce(s, 'SUCCESSFUL CONTEXT COMPACTION'),
    sound: (name) => s.sfx.push(name),
  };
  if (s.hazards.slabs.length) updateHazards(s.hazards, p, s.enemies, dt, hooks);
  if (s.sandbox) updateSandbox(s, s.sandbox, s.hazards, dt, {
    ...hooks,
    spawn: (kind, x, y) => addEnemy(s, h, kind, x, y),
    launch: (e, vx, vy, vz) => { Object.assign(brain(h, e), { vx, vy, vz, leaping: true }); e.windup = 0; },
  });
  moveShots(s, dt);
  if (s.sandbox) refill(s);
  if (p.hp <= 0) {
    s.over = true;
    failChallenge(s);
    s.approval = null;
    s.reload = null;
    s.deathLine = pick(DEATH_LINES);
    s.sfx.push('death');
    return;
  }
  if (run) {
    updateChallenge(s, run);
    if (s.over) return;
  }
  if (!s.sandbox) updateApprovals(s, h.prompts, input.digit, dt, hasPower(s, 'dangerous'), () =>
    s.enemies.length < HARD_CAP ? spawn(s, h, 'sonnet') : undefined);

  h.chatIn -= dt;
  if (h.chatIn <= 0) {
    h.chatIn = between(0.8, 1.8);
    const distance = (e: Enemy) => Math.hypot(e.x - p.x, e.y - p.y);
    const quiet = s.enemies.filter((e) => e.lineTime <= 0).sort((a, b) => distance(a) - distance(b));
    if (quiet.length && bubbles(s) < MAX_BUBBLES) speak(s, h, pick(quiet.slice(0, 5)));
  }

  if (s.sandbox || run) return;
  if (s.event) return updateEscalation(s, h, dt); // the next one waits for this to end
  if ((h.eventIn -= dt) > 0) return;
  h.eventIn = betweenWith(s.rng.hazards, 20, 30);
  // Every other event is an escalation, once the player has found their feet.
  if (s.level >= 2 && h.escalate) {
    s.event = nextEscalation(h.bag, s.rng.hazards, s.hazards.slabs.some((q) => q.kind === 'compactor'));
    s.banner = { text: s.event.label, sub: s.event.hint, age: 0 };
    s.sfx.push('event');
  } else randomEvent(s, h);
  h.escalate = !h.escalate;
}
