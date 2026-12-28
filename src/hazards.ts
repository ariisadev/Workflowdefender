// Ceilings that are too low, and ceilings that come down. Compactor idea by Kedr.
import type { Enemy, EnemyKind, GameMap, Player } from './types.ts';
import { ENEMIES, MOVE, WALL_HEIGHT } from './config.ts';
import type { HazardSite } from './map.ts';

export type CompactorState = 'open' | 'warning' | 'closing' | 'closed' | 'reopening';
export type HazardSound = 'compactor-warning' | 'compactor-slam' | 'compactor-open' | 'crush' | 'launch' | 'shred';

/** Fits a sliding player, but no standing player and no subagent. */
export const LOW_CLEARANCE = 0.46;
export const COMPACTOR = {
  /** Seconds per state. An open one waits for the player, `rest` seconds at least. */
  warning: 0.9, closing: 1, closed: 0.8, reopening: 1.1, rest: 1.2,
  /** Underside while open: leaves the machine visible under the ceiling. */
  open: WALL_HEIGHT - 0.12,
  /** The player triggers it from this many cells around the footprint. */
  reach: 0.6,
  damage: 30,
  /** Kills this many seconds apart count as one compaction. */
  streak: 4,
};
const TALLEST = Math.max(...Object.values(ENEMIES).map((k) => k.height));
const PAPER_LIFE = 12, MAX_PAPERS = 30;
const NEXT: Record<CompactorState, CompactorState> = {
  open: 'warning', warning: 'closing', closing: 'closed', closed: 'reopening', reopening: 'open',
};

/** A block filling its footprint from `bottom` up to the ceiling. Drawn and collided with as exactly that. */
export interface Slab extends HazardSite {
  bottom: number;
  state: CompactorState;
  /** Seconds in this state. */
  age: number;
}
/** What is left of a crushed subagent. */
export interface Paper { x: number; y: number; kind: EnemyKind; age: number; }

export interface Hazards {
  slabs: Slab[];
  /** Slab index per map cell, -1 = none. */
  slabAt: Int16Array;
  /** Floor decoration per map cell, see TILE. */
  tiles: Uint8Array;
  /** For flow fields, spawning and enemy steering: low passages are walls, compactors never are. */
  nav: GameMap;
  /** For moving bodies: also walls off the compactors that are too far down right now. */
  playerMap: GameMap;
  enemyMap: GameMap;
  papers: Paper[];
  streak: number;
  streakLeft: number;
  crushed: number;
}

export interface HazardHooks {
  /** Remove the enemy and award it like any other purge. */
  kill: (e: Enemy) => void;
  hurtPlayer: (damage: number) => void;
  /** Second and later environmental kill in a row: announce SUCCESSFUL CONTEXT COMPACTION. */
  compaction: (kills: number) => void;
  sound: (name: HazardSound) => void;
}

export const TILE = { compactor: 1, low: 2, pad: 3, beltRight: 4, beltLeft: 5, beltDown: 6, beltUp: 7, shredder: 8 };

export function newHazards(map: GameMap, sites: HazardSite[]): Hazards {
  const hz: Hazards = {
    slabs: sites.map((site) => ({ ...site, bottom: site.kind === 'low' ? LOW_CLEARANCE : COMPACTOR.open, state: 'open', age: 0 })),
    slabAt: new Int16Array(map.w * map.h).fill(-1), tiles: new Uint8Array(map.w * map.h),
    nav: { ...map, walls: [...map.walls] }, playerMap: { ...map, walls: [...map.walls] },
    enemyMap: { ...map, walls: [...map.walls] }, papers: [], streak: 0, streakLeft: 0, crushed: 0,
  };
  hz.slabs.forEach((s, i) => {
    for (let y = s.y; y < s.y + s.h; y++) for (let x = s.x; x < s.x + s.w; x++) {
      const cell = y * map.w + x;
      hz.slabAt[cell] = i;
      hz.tiles[cell] = TILE[s.kind];
      if (s.kind === 'low') hz.nav.walls[cell] = hz.enemyMap.walls[cell] = true;
    }
  });
  return hz;
}

/** movePlayer's `lowAt`: is the ceiling here too low to stand under? */
export const lowAt = (hz: Hazards) => (x: number, y: number): boolean => {
  const i = hz.slabAt[Math.floor(y) * hz.nav.w + Math.floor(x)];
  return i >= 0 && hz.slabs[i].bottom < MOVE.height;
};

const span = (s: HazardSite, ox: number, oy: number, dx: number, dy: number): [number, number] | null => {
  let near = -Infinity, far = Infinity;
  for (const [o, d, lo, hi] of [[ox, dx, s.x, s.x + s.w], [oy, dy, s.y, s.y + s.h]]) {
    if (Math.abs(d) < 1e-9) { if (o < lo || o > hi) return null; continue; }
    const a = (lo - o) / d, b = (hi - o) / d;
    near = Math.max(near, Math.min(a, b));
    far = Math.min(far, Math.max(a, b));
  }
  return far > Math.max(0, near) ? [near, far] : null;
};

/** Distance at which a bullet or shot hits a slab's side or underside, or Infinity. slope = rise per cell. */
export function rayHazard(hz: Hazards, ox: number, oy: number, z: number, dx: number, dy: number, slope = 0): number {
  let best = Infinity;
  for (const s of hz.slabs) {
    const hit = span(s, ox, oy, dx, dy);
    if (!hit) continue;
    const near = Math.max(0, hit[0]);
    if (z + slope * near >= s.bottom) best = Math.min(best, near);
    else if (z + slope * hit[1] >= s.bottom) best = Math.min(best, (s.bottom - z) / slope);
  }
  return best;
}

export const inside = (r: { x: number; y: number; w: number; h: number }, x: number, y: number, by = 0): boolean =>
  x >= r.x - by && x < r.x + r.w + by && y >= r.y - by && y < r.y + r.h + by;

/** Start the warning on every open compactor (sandbox button). */
export function triggerCompactors(hz: Hazards): void {
  for (const s of hz.slabs) if (s.kind === 'compactor' && s.state === 'open') { s.state = 'warning'; s.age = 0; }
}

/** Call once per environmental kill, whatever the machine. */
export function countKill(hz: Hazards, hooks: HazardHooks): void {
  hz.streak = hz.streakLeft > 0 ? hz.streak + 1 : 1;
  hz.streakLeft = COMPACTOR.streak;
  if (hz.streak > 1) hooks.compaction(hz.streak);
}

function compactorBottom(s: Slab): number {
  if (s.state === 'closed') return 0;
  if (s.state === 'reopening') return COMPACTOR.open * (s.age / COMPACTOR.reopening);
  if (s.state !== 'closing') return COMPACTOR.open;
  // Drops, hangs at sliding height for a last chance, then slams.
  const t = s.age / COMPACTOR.closing;
  if (t < 0.4) return COMPACTOR.open + (LOW_CLEARANCE - COMPACTOR.open) * (t / 0.4);
  return t < 0.75 ? LOW_CLEARANCE : LOW_CLEARANCE * (1 - (t - 0.75) / 0.25);
}

/** Run after the player and the enemies have moved. `enemies` may shrink through hooks.kill. */
export function updateHazards(hz: Hazards, p: Player, enemies: Enemy[], dt: number, hooks: HazardHooks): void {
  if ((hz.streakLeft -= dt) <= 0) { hz.streakLeft = 0; hz.streak = 0; }
  for (const q of hz.papers) q.age += dt;
  hz.papers = hz.papers.filter((q) => q.age < PAPER_LIFE);

  for (const s of hz.slabs) {
    if (s.kind === 'low') continue;
    const sound = (name: HazardSound) => { if (inside(s, p.x, p.y, 12)) hooks.sound(name); };
    s.age += dt;
    if (s.state === 'open') {
      if (s.age >= COMPACTOR.rest && inside(s, p.x, p.y, COMPACTOR.reach)) { s.state = 'warning'; s.age = 0; sound('compactor-warning'); }
    } else {
      const length = COMPACTOR[s.state];
      if (s.age >= length) {
        s.age -= length; // carried over, so timing does not depend on the frame rate
        s.state = NEXT[s.state];
        if (s.state === 'closed') sound('compactor-slam');
        else if (s.state === 'reopening') sound('compactor-open');
      }
    }
    s.bottom = compactorBottom(s);
    for (let y = s.y; y < s.y + s.h; y++) for (let x = s.x; x < s.x + s.w; x++) {
      hz.playerMap.walls[y * hz.nav.w + x] = s.bottom < MOVE.slideHeight;
      hz.enemyMap.walls[y * hz.nav.w + x] = s.bottom < TALLEST;
    }

    const falling = s.state === 'closing' || s.state === 'closed';
    if (falling) for (const e of [...enemies]) {
      if (!inside(s, e.x, e.y) || s.bottom >= e.z + ENEMIES[e.kind].height) continue;
      hz.papers.push({ x: e.x, y: e.y, kind: e.kind, age: 0 });
      if (hz.papers.length > MAX_PAPERS) hz.papers.shift();
      hz.crushed++;
      sound('crush');
      hooks.kill(e);
      countKill(hz, hooks);
    }
    if (!inside(s, p.x, p.y)) continue;
    // A jump is pressed back down first; only a slab too low even for a slide hurts.
    const height = p.sliding ? MOVE.slideHeight : MOVE.height;
    if (p.z > 0 && p.z + height > s.bottom) {
      p.z = Math.max(0, s.bottom - height);
      p.vz = Math.min(0, p.vz);
    }
    if (falling && s.bottom < MOVE.slideHeight) {
      spitOut(s, p);
      hooks.hurtPlayer(COMPACTOR.damage);
    }
  }
}

/** Out of the nearer end, clear of the slab and the side walls: both ends are open by placement. */
function spitOut(s: Slab, p: Player): void {
  const r = MOVE.radius + 0.01;
  const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));
  const x = s.axis === 'x';
  const dir = (x ? p.x < s.x + s.w / 2 : p.y < s.y + s.h / 2) ? -1 : 1;
  p.x = x ? (dir < 0 ? s.x - r : s.x + s.w + r) : clamp(p.x, s.x + r, s.x + s.w - r);
  p.y = x ? clamp(p.y, s.y + r, s.y + s.h - r) : (dir < 0 ? s.y - r : s.y + s.h + r);
  p.vx = x ? dir * 3 : 0;
  p.vy = x ? 0 : dir * 3;
}

// ---------- drawing (no DOM needed to import this) ----------

const abgr = (r: number, g: number, b: number, light: number) =>
  ((255 << 24) | ((b * light) << 16) | ((g * light) << 8) | (r * light)) >>> 0;

/** Floor pixel for a TILE at world position wx, wy, in the renderer's packed ABGR. light is 0..1. */
export function floorTexel(tile: number, wx: number, wy: number, time: number, light: number): number {
  const fx = wx - Math.floor(wx), fy = wy - Math.floor(wy);
  if (tile === TILE.compactor) return ((wx + wy) * 3 & 1) ? abgr(255, 200, 0, light) : abgr(30, 24, 30, light);
  if (tile === TILE.low) return ((wx + wy) * 3 & 1) ? abgr(0, 210, 255, light * 0.7) : abgr(10, 30, 50, light);
  if (tile === TILE.pad) {
    const ring = Math.max(Math.abs(fx - 0.5), Math.abs(fy - 0.5));
    return (ring * 6 + time * 2 & 1) ? abgr(120, 255, 80, light) : abgr(20, 70, 30, light);
  }
  if (tile === TILE.shredder) {
    const teeth = Math.abs(((wx * 4 + time * 3) % 1) - 0.5) * 0.5;
    return (wy * 4) % 1 < 0.25 + teeth ? abgr(255, 40, 90, light) : abgr(24, 8, 16, light);
  }
  // Chevrons that run with the belt
  const down = tile === TILE.beltDown || tile === TILE.beltUp;
  const along = (down ? wy : wx) * (tile === TILE.beltLeft || tile === TILE.beltUp ? -1 : 1);
  const v = (along - time * 3 + Math.abs((down ? fx : fy) - 0.5)) * 2;
  return v - Math.floor(v) < 0.35 ? abgr(255, 140, 20, light) : abgr(50, 46, 66, light);
}

export interface HazardView {
  /** Canvas size, camera and wall depths, all straight from renderWorld. */
  W: number; H: number; x: number; y: number; cos: number; sin: number;
  plane: number; focal: number; horizon: number; eye: number; zbuf: Float32Array;
  calm: boolean;
  /** Draws a crushed subagent: its sprite, `height` cells tall and `stretch` times wider than its shape. */
  paper: (kind: EnemyKind, x: number, y: number, z: number, height: number, stretch: number) => void;
}

/** Slabs and paper subagents, for the renderer's depth-sorted list. */
export function hazardThings(g: CanvasRenderingContext2D, v: HazardView, hz: Hazards): { depth: number; draw: () => void }[] {
  const things: { depth: number; draw: () => void }[] = [];
  const depthOf = (x: number, y: number) => (x - v.x) * v.cos + (y - v.y) * v.sin;
  for (const s of hz.slabs) {
    // One block per cell, so sorting against sprites stays right for wide slabs.
    for (let y = s.y; y < s.y + s.h; y++) for (let x = s.x; x < s.x + s.w; x++) {
      const depth = depthOf(x + 0.5, y + 0.5);
      if (depth > -1 && depth < 22) things.push({ depth, draw: () => drawBlock(g, v, s, x, y) });
    }
  }
  for (const q of hz.papers) {
    const depth = depthOf(q.x, q.y);
    if (depth < 0.15) continue;
    // Flutters down flat, and curls away at the end.
    const flat = q.age < 0.4 ? 0.5 - q.age : 0.1, end = Math.min(1, PAPER_LIFE - q.age);
    things.push({ depth, draw: () => v.paper(q.kind, q.x, q.y, 0.01, ENEMIES[q.kind].height * flat * end, 1.7 / flat) });
  }
  return things;
}

function drawBlock(g: CanvasRenderingContext2D, v: HazardView, s: Slab, x: number, y: number): void {
  const cell = { ...s, x, y, w: 1, h: 1 };
  const alarm = s.state === 'warning' || s.state === 'closing';
  const lamp = s.kind === 'low' ? '#00d2ff' : !alarm ? '#4a1018' : v.calm || (s.age * 5 & 1) === 0 ? '#ff2040' : '#7a0c1c';
  for (let sx = 0; sx < v.W; sx++) {
    const cam = ((sx + 0.5) / v.W) * 2 - 1;
    const rx = v.cos - v.sin * v.plane * cam, ry = v.sin + v.cos * v.plane * cam;
    const hit = span(cell, v.x, v.y, rx, ry);
    if (!hit || hit[0] >= v.zbuf[sx]) continue;
    const near = Math.max(0.02, hit[0]), far = Math.max(near, Math.min(hit[1], v.zbuf[sx]));
    const sy = (z: number, d: number) => v.horizon + ((v.eye - z) * v.focal) / d;
    const light = Math.max(0.12, 1 - near / 20);
    const bar = (z1: number, z0: number, fill: string) => {
      const top = sy(z1, near);
      g.fillStyle = fill;
      g.fillRect(sx, top, 1, Math.ceil(sy(z0, near) - top));
    };
    const grey = (n: number) => `rgb(${n * light} ${n * light * 0.94} ${n * light * 1.15})`;
    if (s.bottom > v.eye) { // underside
      const top = sy(s.bottom, near);
      g.fillStyle = grey(38);
      g.fillRect(sx, top, 1, Math.ceil(sy(s.bottom, far) - top));
    }
    if (hit[0] <= 0) continue; // the camera is under it
    const hx = v.x + rx * near, hy = v.y + ry * near;
    const side = Math.min(Math.abs(hx - x), Math.abs(hx - x - 1)) < Math.min(Math.abs(hy - y), Math.abs(hy - y - 1));
    const u = side ? hy : hx, f = u - Math.floor(u);
    bar(WALL_HEIGHT, s.bottom, grey(f < 0.04 || f > 0.96 ? 60 : f > 0.2 && f < 0.3 || f > 0.7 && f < 0.8 ? 165 : 110));
    // Diagonal hazard stripes along the bottom edge, in three steps
    const edge = Math.min(0.12, WALL_HEIGHT - s.bottom), paint = s.kind === 'low' ? [0, 190, 235] : [255, 200, 0];
    for (let i = 0; i < 3; i++) {
      const on = (u * 6 + i * 0.33) & 1;
      bar(s.bottom + edge * (i + 1) / 3, s.bottom + edge * i / 3, on ? `rgb(${paint.map((c) => c * light).join(' ')})` : '#120c14');
    }
    if (f > 0.42 && f < 0.58) bar(Math.min(WALL_HEIGHT, s.bottom + 0.24), s.bottom + edge, lamp);
  }
}
