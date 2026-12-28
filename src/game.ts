// Pure simulation: no DOM, audio or rendering. Sounds are queued as names in s.sfx.
import type {
  Enemy, EnemyKind, GameMap, GameState, Input, ModeKind, Pickup, PickupKind, PowerKind, Shot, WeaponKind,
} from './types.ts';
import { COMBAT, ENEMIES, MODES, MOVE, RAGE, RAISE_TIME, WALL_HEIGHT, WEAPONS, WEAPON_ORDER } from './config.ts';
import { castRay, clearPath, isWall, makeMap, moveCircle, randomSeed } from './map.ts';
import { movePlayer } from './movement.ts';
import { newPrompts, say, updateApprovals, type Prompts } from './approvals.ts';
import { COMBO_LINES, DEATH_LINES, DIALOGUE, EVENTS, PANIC_LINES } from './content.ts';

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
const SHOT_Z = 0.3; // low enough to jump over

// The legendary 'dangerous' power-up (a fictional in-game joke).
export const DANGER_SPEED_MUL = 3;
const DANGER_TIME = 10;
const DANGER_SHOT_DELAY = 0.033; // ~30 shots/s whatever the refresh rate
const DANGER_RISE = 12;
const DANGER_FALL = 2; // until back under the normal cap
const DANGER_SCORE = 5;
const DANGER_REACH = 2.2;
const DANGER_CHAIN_DELAY = 0.12;

type Attack = 'melee' | 'leap' | 'shot' | 'summon';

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
  nextId: number;
  recent: string[];
  /** MAXIMUM PRODUCTIVITY has been announced this game. */
  maxed: boolean;
  chainIn: number;
  prompts: Prompts;
  wasFiring: boolean;
  press: number;
  bloom: number;
  /** View kick still to be recovered. */
  climb: number;
  emergency: number;
  respawns: { item: Pickup; left: number }[];
  brains: WeakMap<Enemy, Brain>;
}

const hidden = new WeakMap<GameState, Hidden>();

const pick = <T>(list: readonly T[]): T => list[(Math.random() * list.length) | 0];
const between = (a: number, b: number) => a + Math.random() * (b - a);
const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));
const hasPower = (s: GameState, kind: PowerKind) => s.powers.some((p) => p.kind === kind);

export function newGame(opts: { mode: ModeKind; seed: string; reduced: boolean }): GameState {
  const map = makeMap(opts.seed || randomSeed());
  const s: GameState = {
    mode: opts.mode, map,
    player: {
      x: map.start.x, y: map.start.y, z: 0, vx: 0, vy: 0, vz: 0, angle: map.start.angle, pitch: 0,
      grounded: true, sliding: false, eye: MOVE.eye, landing: 0, hp: COMBAT.playerHp, maxHp: COMBAT.playerHp,
      speedMul: 1, speed: 0, walked: 0,
    },
    enemies: [], shots: [], particles: [], rings: [], popups: [], pickups: [], powers: [], boosts: [], feed: [],
    banner: null,
    arsenal: { pistol: { mag: WEAPONS.pistol.mag, reserve: WEAPONS.pistol.reserve } },
    weapon: 'pistol', previousWeapon: 'pistol', reload: null, raising: 0,
    approval: null, ignored: 0,
    score: 0, kills: 0, multiplier: 1, comboTime: 0, time: 0, level: 1,
    recoil: 0, flash: 0, shotCooldown: 0, shake: 0, pain: 0, surge: null,
    over: false, deathLine: '', reduced: opts.reduced, sfx: [],
  };
  const sites = Math.round(map.items.length * Math.min(1, 0.7 * MODES[opts.mode].supplies));
  s.pickups = map.items.slice(0, sites).map((item) => ({ ...item, age: 0, fixed: true }));
  hidden.set(s, {
    flow: new Int32Array(map.w * map.h), cell: -1, cut: new Int32Array(map.w * map.h), cutCell: -1,
    freeze: 0, spawnIn: 0.4, eventIn: between(20, 30), chatIn: 1, nextId: 1, recent: [], maxed: false,
    chainIn: 0, prompts: newPrompts(s), wasFiring: false, press: 0, bloom: 0, climb: 0, emergency: 0,
    respawns: [], brains: new WeakMap(),
  });
  return s;
}

// ---------- effects ----------

function burst(s: GameState, x: number, y: number, z: number, count: number, hue: number, spread: number, force: number): void {
  for (let i = 0; i < count; i++) {
    const a = Math.random() * Math.PI * 2, v = between(0.2, 1) * force;
    const life = between(0.4, 1.3);
    s.particles.push({
      x, y, z,
      vx: Math.cos(a) * v, vy: Math.sin(a) * v, vz: between(-0.3, 1.2) * force,
      life, maxLife: life,
      size: between(0.02, 0.07),
      hue: (hue + between(-spread, spread) + 360) % 360,
    });
  }
  if (s.particles.length > MAX_PARTICLES) s.particles.splice(0, s.particles.length - MAX_PARTICLES);
}

/** False if the power-up warning (the only banner with a sub) still owns the screen. */
function announce(s: GameState, text: string): boolean {
  if (s.banner?.sub && s.banner.age < 2) return false;
  s.banner = { text, age: 0 };
  return true;
}

const bubbles = (s: GameState) => s.enemies.filter((e) => e.lineTime > 0).length;

function speak(s: GameState, h: Hidden, e: Enemy): void {
  const lines = hasPower(s, 'dangerous') ? PANIC_LINES : DIALOGUE;
  let line = pick(lines);
  for (let i = 0; i < 10 && h.recent.includes(line); i++) line = pick(lines);
  h.recent.push(line);
  if (h.recent.length > Math.min(12, lines.length - 1)) h.recent.shift();
  say(s, e, line);
}

// ---------- spawning ----------

function addEnemy(s: GameState, h: Hidden, kind: EnemyKind, x: number, y: number): void {
  const hue = (ENEMIES[kind].hue + between(-25, 25) + 360) % 360;
  const e: Enemy = {
    id: h.nextId++, kind, x, y, z: 0, hp: ENEMIES[kind].hp * MODES[s.mode].enemyHp,
    line: '', lineTime: 0, hue, hurt: 0, cooldown: 0, windup: 0, enraged: false, stunned: 0,
  };
  s.enemies.push(e);
  if (bubbles(s) < MAX_BUBBLES && Math.random() < 0.4) speak(s, h, e);
}

/** Reachable, far away, and not in plain sight nearby. */
function spawn(s: GameState, h: Hidden): void {
  const { map, player: p } = s;
  const cells: [number, number, number][] = [];
  h.flow.forEach((d, i) => {
    const x = (i % map.w) + 0.5, y = Math.floor(i / map.w) + 0.5;
    const far = Math.hypot(x - p.x, y - p.y);
    if (d >= 0 && far >= COMBAT.spawnDist) cells.push([x, y, far]);
  });
  for (let i = 0; i < 30 && cells.length; i++) {
    const [x, y, far] = pick(cells);
    if (far < COMBAT.spawnSightDist && clearPath(map, p.x, p.y, x, y)) continue;
    const roll = Math.random();
    const opus = Math.min(0.2, 0.05 * (s.level - 1));
    const sonnet = Math.min(0.4, 0.22 + 0.04 * (s.level - 1));
    addEnemy(s, h, roll < opus ? 'opus' : roll < opus + sonnet ? 'sonnet' : 'haiku', x, y);
    return;
  }
}

const aliveCap = (s: GameState) => Math.min(COMBAT.aliveMax,
  Math.round((COMBAT.aliveStart + COMBAT.alivePerLevel * (s.level - 1)) * MODES[s.mode].spawn));

function director(s: GameState, h: Hidden, dt: number): void {
  if ((h.spawnIn -= dt) > 0) return;
  const spawnRate = MODES[s.mode].spawn;
  let wanted = s.time < 1 ? 2 : 1;
  if (s.mode === 'dontAsk') {
    h.spawnIn = COMBAT.waveEvery;
    wanted = COMBAT.waveSize + Math.floor(1.5 * (s.level - 1));
  } else {
    h.spawnIn = Math.max(COMBAT.spawnFloor, COMBAT.spawnEvery - COMBAT.spawnFaster * (s.level - 1)) / spawnRate;
  }
  for (let i = 0; i < wanted && s.enemies.length < aliveCap(s); i++) spawn(s, h);
}

// ---------- purging ----------

function dropLoot(s: GameState, e: Enemy): void {
  const supplies = MODES[s.mode].supplies;
  const drop = (kind: PickupKind) => s.pickups.push({ kind, x: e.x, y: e.y, age: 0, fixed: false });
  if (s.level >= 2 && Math.random() < COMBAT.dropDangerous) drop('dangerous');
  else if (e.kind === 'opus' && Math.random() < COMBAT.dropWeapon * supplies) drop(pick(WEAPON_ORDER.slice(1)));
  else if (Math.random() < COMBAT.dropPower * supplies) {
    const roll = Math.random();
    drop(roll < 0.5 ? 'tokens' : roll < 0.8 ? 'fastmode' : 'sudo');
  } else if (e.kind === 'opus' || Math.random() < COMBAT.dropAmmo * supplies) drop('ammo');
}

function purge(s: GameState, h: Hidden, e: Enemy): void {
  s.enemies.splice(s.enemies.indexOf(e), 1);
  const stepped = s.comboTime > 0;
  s.multiplier = stepped ? Math.min(MAX_MULTIPLIER, s.multiplier + 1) : 1;
  s.comboTime = COMBO_TIME;
  const m = s.multiplier;
  const danger = hasPower(s, 'dangerous');
  const points = Math.round(ENEMIES[e.kind].value * m * (danger ? DANGER_SCORE : 1) * MODES[s.mode].score);
  s.score += points;
  s.kills++;
  if (stepped) {
    const fixed = m === MAX_MULTIPLIER && h.maxed ? undefined : COMBO_BANNERS[m];
    if (announce(s, `${m}X ${fixed ?? pick(COMBO_LINES)}`) && m === MAX_MULTIPLIER) h.maxed = true;
  }
  s.boosts.push(BOOST_TIME);
  if (s.boosts.length > MAX_BOOSTS) s.boosts.shift();
  const z = e.z + ENEMIES[e.kind].height / 2;
  const count = s.reduced ? 18 : Math.round((50 + 7.5 * (m - 1)) * (danger ? 1.5 : 1));
  burst(s, e.x, e.y, z, count, e.hue, 180, 1.8 + 0.15 * (m - 1));
  s.shake = Math.max(s.shake, 0.3 + 0.025 * (m - 1));
  s.rings.push({ x: e.x, y: e.y, age: 0 });
  if (m >= 5 || (danger && !s.reduced)) s.rings.push({ x: e.x, y: e.y, age: -0.12 });
  s.popups.push({ x: e.x, y: e.y, z: e.z + ENEMIES[e.kind].height, text: `+${points}`, age: 0 });
  s.sfx.push('purge');
  dropLoot(s, e);
}

// ---------- weapons ----------

const hasAmmo = (s: GameState, kind: WeaponKind) => {
  const a = s.arsenal[kind];
  return !!a && a.mag + a.reserve > 0;
};

function switchTo(s: GameState, kind: WeaponKind): void {
  if (kind === s.weapon || !s.arsenal[kind]) return;
  if (s.weapon !== 'machinegun') s.previousWeapon = s.weapon;
  s.weapon = kind;
  s.reload = null;
  s.raising = 1;
  s.sfx.push('switch');
}

function startReload(s: GameState): void {
  const w = WEAPONS[s.weapon], a = s.arsenal[s.weapon]!;
  if (s.reload || !w.reload || a.mag >= w.mag || !a.reserve || hasPower(s, 'dangerous')) return;
  s.reload = { left: w.reload, total: w.reload };
  s.sfx.push('reload');
}

function tickReload(s: GameState, dt: number): void {
  if (!s.reload || (s.reload.left -= dt) > 0) return;
  const w = WEAPONS[s.weapon], a = s.arsenal[s.weapon]!;
  const n = Math.min(w.perShell ? 1 : w.mag - a.mag, a.reserve);
  a.mag += n;
  a.reserve -= n;
  if (w.perShell && a.mag < w.mag && a.reserve) s.reload.left += w.reload;
  else {
    s.reload = null;
    s.sfx.push('reloaded');
  }
}

/** One bullet or pellet: a true 3D ray against enemy cylinders, walls, floor and ceiling. */
function fireRay(s: GameState, h: Hidden, yaw: number, pitch: number): void {
  const { map, player: p } = s;
  const w = WEAPONS[s.weapon];
  const sudo = hasPower(s, 'sudo');
  const dx = Math.cos(yaw), dy = Math.sin(yaw), slope = Math.tan(pitch), eye = p.z + p.eye;
  const flat = slope < 0 ? eye / -slope : slope > 0 ? (WALL_HEIGHT - eye) / slope : Infinity;
  const stop = Math.min(castRay(map, p.x, p.y, dx, dy).dist, Math.max(0, flat));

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
    const count = s.reduced || w.pellets > 1 || hasPower(s, 'dangerous') ? 2 : 7;
    burst(s, p.x + dx * d, p.y + dy * d, clamp(eye + slope * d, 0, WALL_HEIGHT), count, 45, 15, 0.7);
    return;
  }
  for (const { e, t, head } of sudo ? hits : hits.slice(0, 1 + w.pierce)) {
    const [near, far] = w.falloff;
    const falloff = 1 - 0.75 * clamp((t - near) / (far - near), 0, 1);
    e.hp -= sudo ? 9999 : w.damage * falloff * (head ? w.crit : 1);
    e.hurt = 0.12;
    const b = brain(h, e);
    const push = w.knockback / (e.kind === 'opus' ? 3 : 1) / Math.sqrt(w.pellets);
    b.kx += dx * push;
    b.ky += dy * push;
    const sound = head ? 'crit' : 'hit';
    if (!s.sfx.includes(sound)) s.sfx.push(sound);
    if (e.hp <= 0) purge(s, h, e);
    else burst(s, e.x, e.y, clamp(eye + slope * t, e.z, e.z + ENEMIES[e.kind].height), s.reduced || w.pellets > 1 ? 3 : 9, e.hue, 20, 1);
  }
}

function shoot(s: GameState, h: Hidden): void {
  const w = WEAPONS[s.weapon], p = s.player;
  const danger = hasPower(s, 'dangerous');
  if (!danger) s.arsenal[s.weapon]!.mag--;
  s.shotCooldown = danger ? DANGER_SHOT_DELAY : w.delay * (hasPower(s, 'fastmode') ? 0.55 : 1);
  s.recoil = w.kick;
  s.flash = 0.06;
  s.sfx.push(`fire-${s.weapon}`);
  const cone = w.spread + h.bloom;
  for (let i = 0; i < w.pellets; i++) {
    const r = Math.sqrt(Math.random()) * cone, a = Math.random() * Math.PI * 2;
    fireRay(s, h, p.angle + r * Math.cos(a), p.pitch + r * Math.sin(a));
  }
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

  // Number keys belong to an open prompt, and are dead for a moment around one.
  if (!s.approval && h.prompts.lock <= 0 && input.digit) {
    const kind = WEAPON_ORDER[input.digit - 1];
    if (kind && (kind === 'pistol' || hasAmmo(s, kind))) switchTo(s, kind);
  }
  if (input.cycle) {
    const owned = WEAPON_ORDER.filter((k) => k === 'pistol' || hasAmmo(s, k));
    const i = owned.indexOf(s.weapon);
    switchTo(s, owned[(i + Math.sign(input.cycle) + owned.length) % owned.length]);
  }

  const pistol = s.arsenal.pistol!;
  if (!pistol.reserve && pistol.mag < COMBAT.emergencyRounds) {
    if ((h.emergency += dt) >= COMBAT.emergencyEvery) {
      h.emergency = 0;
      pistol.mag++;
    }
  } else h.emergency = 0;

  const danger = hasPower(s, 'dangerous');
  if (danger) s.reload = null;
  else if (!hasAmmo(s, s.weapon)) {
    const dry = s.weapon;
    const next = [...WEAPON_ORDER].reverse().find((k) => hasAmmo(s, k));
    if (dry === 'machinegun') {
      switchTo(s, hasAmmo(s, s.previousWeapon) ? s.previousWeapon : next ?? 'pistol');
      delete s.arsenal.machinegun;
    } else switchTo(s, next ?? 'pistol');
  }

  if (input.reload) startReload(s);
  tickReload(s, dt);

  const w = WEAPONS[s.weapon], a = s.arsenal[s.weapon]!;
  const wants = w.auto || danger ? input.fire || h.press > 0 : h.press > 0;
  if (!wants || s.shotCooldown > 0 || s.raising > 0) return;
  if (s.reload) {
    if (!w.perShell || !a.mag || h.press <= 0) return;
    s.reload = null; // a fresh press interrupts shell loading
  }
  h.press = 0;
  if (a.mag > 0 || danger) shoot(s, h);
  else if (a.reserve) startReload(s);
  else {
    s.sfx.push('empty');
    s.shotCooldown = w.delay;
  }
}

// ---------- pickups ----------

/** Adds reserve ammo, scaled by the mode. Returns false if there was no room. */
function addReserve(s: GameState, kind: WeaponKind, rounds: number): boolean {
  const a = s.arsenal[kind], max = WEAPONS[kind].maxReserve;
  if (!a || a.reserve >= max) return false;
  a.reserve = Math.min(max, a.reserve + Math.max(1, Math.round(rounds * MODES[s.mode].supplies)));
  return true;
}

export function activatePower(s: GameState, kind: PowerKind): void {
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
  if (kind === 'tokens' && s.player.hp >= s.player.maxHp) return false;
  if (kind === 'tokens' || kind === 'fastmode' || kind === 'sudo' || kind === 'dangerous') {
    activatePower(s, kind);
    return true;
  }
  if (kind === 'ammo') {
    const main = s.weapon === 'machinegun' ? s.previousWeapon : s.weapon;
    let used = false;
    for (const k of WEAPON_ORDER) used = addReserve(s, k, WEAPONS[k].mag * (k === main ? 2 : 0.75)) || used;
    if (used) s.sfx.push('ammo');
    return used;
  }
  const w = WEAPONS[kind], owned = s.arsenal[kind];
  if (!owned) {
    s.arsenal[kind] = { mag: w.mag, reserve: Math.min(w.maxReserve, Math.round(w.reserve * MODES[s.mode].supplies)) };
    switchTo(s, kind);
  } else if (kind === 'machinegun') {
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
    if (!near || !take(s, item.kind)) return item.fixed || item.age < PICKUP_LIFE;
    if (item.fixed) h.respawns.push({ item, left: MODES[s.mode].respawn });
    return false;
  });
}

// ---------- enemies ----------

function computeFlow(m: GameMap, flow: Int32Array, start: number): void {
  flow.fill(-1);
  flow[start] = 0;
  const queue = [start];
  for (let i = 0; i < queue.length; i++) {
    const c = queue[i];
    // The border is always wall, so these offsets never wrap.
    for (const n of [c + 1, c - 1, c + m.w, c - m.w]) {
      if (flow[n] === -1 && !m.walls[n]) {
        flow[n] = flow[c] + 1;
        queue.push(n);
      }
    }
  }
}



function brain(h: Hidden, e: Enemy): Brain {
  let b = h.brains.get(e);
  if (!b) {
    b = { attack: 'melee', vx: 0, vy: 0, vz: 0, leaping: false, kx: 0, ky: 0, special: between(0.5, 2) };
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
    x: e.x, y: e.y, z: SHOT_Z, vx: (dx / d) * speed, vy: (dy / d) * speed, vz: 0,
    age: 0, damage: ENEMIES[e.kind].damage * (e.enraged ? 1 + (RAGE.damage - 1) * MODES[s.mode].ragePenalty : 1), hue: e.hue,
  });
  s.sfx.push('enemyshot');
}

function summon(s: GameState, h: Hidden, e: Enemy): void {
  let n = 0;
  for (const [ox, oy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
    const x = Math.floor(e.x) + ox + 0.5, y = Math.floor(e.y) + oy + 0.5;
    if (n >= 2 || s.enemies.length >= HARD_CAP || isWall(s.map, x, y)) continue;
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
  else summon(s, h, e);
}

function moveEnemy(s: GameState, h: Hidden, e: Enemy, dt: number): void {
  const { map, player: p } = s;
  const k = ENEMIES[e.kind], b = brain(h, e), mode = MODES[s.mode];
  e.hurt = Math.max(0, e.hurt - dt);
  if (e.lineTime > 0 && (e.lineTime -= dt) <= 0) { e.line = ''; e.lineTime = 0; }
  if (b.kx || b.ky) {
    moveCircle(map, e, b.kx * dt, b.ky * dt, k.radius);
    const drag = Math.exp(-8 * dt);
    b.kx = Math.abs(b.kx) < 0.05 ? 0 : b.kx * drag;
    b.ky = Math.abs(b.ky) < 0.05 ? 0 : b.ky * drag;
  }

  const rate = aggression(s) * (e.enraged ? 1 + (RAGE.speed - 1) * mode.ragePenalty : 1);
  e.stunned = Math.max(0, e.stunned - dt);
  const idle = h.freeze > 0 || e.stunned > 0;

  if (b.leaping) {
    if (!idle) moveCircle(map, e, b.vx * dt, b.vy * dt, k.radius);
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
  if (idle) { e.windup = 0; return; }

  e.cooldown = Math.max(0, e.cooldown - dt * rate);
  b.special = Math.max(0, b.special - dt * rate);
  if (e.windup > 0) {
    // Telegraphing: stand still so the player can read it.
    if ((e.windup -= dt * rate) <= 0) {
      e.windup = 0;
      strike(s, h, e, b);
    }
    return;
  }

  const dx = p.x - e.x, dy = p.y - e.y, d = Math.hypot(dx, dy);
  const sight = clearPath(map, e.x, e.y, p.x, p.y, k.radius);
  const windUp = (attack: Attack, time: number) => { b.attack = attack; e.windup = time; };

  if (d < k.radius + MOVE.radius + 0.2 && e.cooldown <= 0) {
    e.cooldown = 1.1;
    return windUp('melee', e.kind === 'opus' ? 0.45 : 0.22);
  }
  if (b.special <= 0 && sight) {
    if (e.kind === 'haiku' && d > 1.2 && d < 4.5) {
      b.special = between(2, 3.5);
      return windUp('leap', 0.35);
    }
    if (e.kind === 'sonnet' && d > 2 && d < 12) {
      b.special = between(2, 3);
      return windUp('shot', 0.55);
    }
  }
  if (e.kind === 'opus' && b.special <= 0 && d > 3 && s.enemies.length < aliveCap(s)) {
    b.special = between(8, 12);
    return windUp('summon', 1);
  }

  let tx = p.x, ty = p.y, speed = k.speed * rate * Math.min(COMBAT.hasteCap, 1 + COMBAT.hastePerLevel * (s.level - 1));
  if (e.kind === 'sonnet' && sight && d < 7) {
    // Hold mid range: back off when crowded, otherwise circle.
    const side = e.id % 2 ? 1 : -1, out = d < 4 ? -1 : d > 6 ? 0.6 : 0;
    tx = e.x + (dx / d) * out - (dy / d) * side;
    ty = e.y + (dy / d) * out + (dx / d) * side;
    speed *= 0.75;
  } else if (e.id % 3 === 0 && d > 3 && h.cutCell >= 0) {
    // Cutters head for where the player is going.
    const next = downhill(map, h.cut, e.x, e.y);
    if (next) [tx, ty] = next;
  } else if (!sight) {
    const next = downhill(map, h.flow, e.x, e.y);
    if (next) [tx, ty] = next;
  } else if (e.kind === 'haiku' && d > 2) {
    // Flank: come in at an angle instead of head on.
    const side = (e.id % 2 ? 1 : -1) * Math.min(2, d * 0.4);
    tx -= (dy / d) * side;
    ty += (dx / d) * side;
  }
  const far = Math.hypot(tx - e.x, ty - e.y);
  const step = Math.min(far, speed * dt);
  if (far > 1e-6) moveCircle(map, e, ((tx - e.x) / far) * step, ((ty - e.y) / far) * step, k.radius);
}

function moveEnemies(s: GameState, h: Hidden, dt: number): void {
  const { map, player: p, enemies } = s;
  for (const e of [...enemies]) moveEnemy(s, h, e, dt);
  for (let i = 0; i < enemies.length; i++) {
    const a = enemies[i], ra = ENEMIES[a.kind].radius;
    for (let j = i + 1; j < enemies.length; j++) {
      const b = enemies[j], rb = ENEMIES[b.kind].radius;
      const dx = b.x - a.x, dy = b.y - a.y, d = Math.hypot(dx, dy);
      const overlap = ra + rb - d;
      if (overlap <= 0) continue;
      const nx = d > 1e-6 ? dx / d : Math.cos(a.id), ny = d > 1e-6 ? dy / d : Math.sin(a.id);
      moveCircle(map, a, (-nx * overlap) / 2, (-ny * overlap) / 2, ra);
      moveCircle(map, b, (nx * overlap) / 2, (ny * overlap) / 2, rb);
    }
    const dx = a.x - p.x, dy = a.y - p.y, d = Math.hypot(dx, dy);
    const touch = ra + MOVE.radius;
    if (p.z < ENEMIES[a.kind].height && d < touch && d > 1e-6)
      moveCircle(map, a, (dx / d) * (touch - d), (dy / d) * (touch - d), ra);
  }
}

function moveShots(s: GameState, dt: number): void {
  const p = s.player;
  s.shots = s.shots.filter((q: Shot) => {
    q.age += dt;
    const mx = q.vx * dt, my = q.vy * dt, len = Math.hypot(mx, my);
    const wall = len > 0 ? castRay(s.map, q.x, q.y, mx / len, my / len).dist : Infinity;
    const travel = Math.min(len, wall);
    const ux = len > 0 ? mx / len : 0, uy = len > 0 ? my / len : 0;
    // Closest approach along this step, so a fast shot cannot skip past the player.
    const along = clamp((p.x - q.x) * ux + (p.y - q.y) * uy, 0, travel);
    const near = Math.hypot(q.x + ux * along - p.x, q.y + uy * along - p.y) < MOVE.radius + SHOT_RADIUS;
    if (near && p.z < q.z + 0.03 && p.z + p.eye + 0.1 > q.z) {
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
  for (const r of s.rings) r.age += dt;
  s.rings = s.rings.filter((r) => r.age < 0.8);
  for (const t of s.popups) { t.age += dt; t.z += 0.25 * dt; }
  s.popups = s.popups.filter((t) => t.age < 1.2);
  for (const f of s.feed) f.age += dt;
  if (s.banner && (s.banner.age += dt) > 2.5) s.banner = null;
  s.recoil = Math.max(0, s.recoil - 6 * dt);
  s.flash = Math.max(0, s.flash - dt);
  s.shake = Math.max(0, s.shake - 3 * dt);
  s.pain = Math.max(0, s.pain - 1.5 * dt);
  if (s.surge && (s.surge.age += dt) > 1.5) s.surge = null;
}

/** Purges one nearby visible enemy at a time, so it reads as a chain reaction. */
function chainReaction(s: GameState, h: Hidden, dt: number): void {
  h.chainIn = Math.max(0, h.chainIn - dt);
  if (h.chainIn > 0 || !hasPower(s, 'dangerous')) return;
  const p = s.player;
  const distance = (e: Enemy) => Math.hypot(e.x - p.x, e.y - p.y);
  const [next] = s.enemies
    .filter((e) => distance(e) <= DANGER_REACH && clearPath(s.map, p.x, p.y, e.x, e.y))
    .sort((a, b) => distance(a) - distance(b));
  if (!next) return;
  purge(s, h, next);
  h.chainIn = DANGER_CHAIN_DELAY;
}

function randomEvent(s: GameState, h: Hidden): void {
  const event = pick(EVENTS);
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
  const h = hidden.get(s)!;
  ageEffects(s, dt);
  if (s.over) return;
  const p = s.player;
  s.time += dt;

  const level = 1 + Math.floor(s.time / MODES[s.mode].levelTime);
  if (level > s.level) {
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
  movePlayer(s.map, p, input, dt, { danger, sfx: s.sfx });

  const cell = Math.floor(p.y) * s.map.w + Math.floor(p.x);
  if (cell !== h.cell) computeFlow(s.map, h.flow, (h.cell = cell));
  const cut = cutCell(s);
  if (cut !== h.cutCell) {
    h.cutCell = cut;
    if (cut >= 0) computeFlow(s.map, h.cut, cut);
  }

  updatePickups(s, h, dt);
  updateWeapons(s, h, input, dt);
  if (s.comboTime > 0 && (s.comboTime -= dt) <= 0) {
    s.multiplier = Math.max(1, s.multiplier - 1);
    s.comboTime = s.multiplier > 1 ? COMBO_DECAY_TIME : 0;
  }
  chainReaction(s, h, dt);

  director(s, h, dt);
  h.freeze = Math.max(0, h.freeze - dt);
  moveEnemies(s, h, dt);
  moveShots(s, dt);
  if (p.hp <= 0) {
    s.over = true;
    s.approval = null;
    s.reload = null;
    s.deathLine = pick(DEATH_LINES);
    s.sfx.push('death');
    return;
  }
  updateApprovals(s, h.prompts, input.digit, dt, hasPower(s, 'dangerous'));

  h.chatIn -= dt;
  if (h.chatIn <= 0) {
    h.chatIn = between(0.8, 1.8);
    const distance = (e: Enemy) => Math.hypot(e.x - p.x, e.y - p.y);
    const quiet = s.enemies.filter((e) => e.lineTime <= 0).sort((a, b) => distance(a) - distance(b));
    if (quiet.length && bubbles(s) < MAX_BUBBLES) speak(s, h, pick(quiet.slice(0, 5)));
  }

  h.eventIn -= dt;
  if (h.eventIn <= 0) {
    h.eventIn = between(20, 30);
    randomEvent(s, h);
  }
}
