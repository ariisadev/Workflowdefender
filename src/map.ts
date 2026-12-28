import type { GameMap, PickupKind } from './types.ts';

export const isWall = (m: GameMap, x: number, y: number): boolean =>
  x < 0 || y < 0 || x >= m.w || y >= m.h || m.walls[(y | 0) * m.w + (x | 0)];

/** Distance along a unit ray to the first wall (DDA). side 0 = hit an x-facing wall. */
export function castRay(m: GameMap, ox: number, oy: number, dx: number, dy: number) {
  let mx = Math.floor(ox), my = Math.floor(oy);
  const ddx = Math.abs(1 / dx), ddy = Math.abs(1 / dy);
  const sx = dx < 0 ? -1 : 1, sy = dy < 0 ? -1 : 1;
  let tx = (dx < 0 ? ox - mx : mx + 1 - ox) * ddx;
  let ty = (dy < 0 ? oy - my : my + 1 - oy) * ddy;
  if (Number.isNaN(tx)) tx = Infinity;
  if (Number.isNaN(ty)) ty = Infinity;
  for (;;) {
    let side: 0 | 1, dist: number;
    if (tx < ty) { dist = tx; tx += ddx; mx += sx; side = 0; }
    else { dist = ty; ty += ddy; my += sy; side = 1; }
    if (isWall(m, mx, my)) return { dist, side };
  }
}

const wallNeighbors = [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [1, -1], [-1, 1], [-1, -1]];
const collisionStep = 0.1;

/** Move a circle, sliding along walls. Report contacts in resolution order. */
export function moveCircle(
  m: GameMap, o: { x: number; y: number }, dx: number, dy: number, r: number,
  onContact?: (nx: number, ny: number) => void,
): boolean {
  const steps = Math.max(1, Math.ceil(Math.hypot(dx, dy) / collisionStep));
  let touched = false;
  for (let i = 0; i < steps; i++) {
    o.x += dx / steps;
    o.y += dy / steps;
    const cx = Math.floor(o.x), cy = Math.floor(o.y);
    // Edge neighbours first, so a flat wall made of several cells does not snag on their seams.
    for (const [ox, oy] of wallNeighbors) {
      const wx = cx + ox, wy = cy + oy;
      if (!isWall(m, wx, wy)) continue;
      const ex = o.x - Math.max(wx, Math.min(o.x, wx + 1));
      const ey = o.y - Math.max(wy, Math.min(o.y, wy + 1));
      const d = Math.hypot(ex, ey);
      if (d > 0 && d < r) {
        const nx = ex / d, ny = ey / d;
        o.x += nx * (r - d);
        o.y += ny * (r - d);
        onContact?.(nx, ny);
        touched = true;
      }
    }
  }
  return touched;
}

/** True if a strip of half-width r between two points is free of walls. */
export function clearPath(m: GameMap, ax: number, ay: number, bx: number, by: number, r = 0): boolean {
  const d = Math.hypot(bx - ax, by - ay);
  if (d < 1e-6) return true;
  const dx = (bx - ax) / d, dy = (by - ay) / d;
  return (r ? [-r, r] : [0]).every((off) => castRay(m, ax - dy * off, ay + dx * off, dx, dy).dist >= d);
}

export function normalizeSeed(text: string): string {
  return text.trim().toUpperCase().replace(/[^A-Z0-9-]/g, '').slice(0, 16);
}

export function randomSeed(): string {
  const alphabet = '23456789ABCDEFGHJKLMNPQRSTUVWXYZ';
  return 'YOLO-' + Array.from(crypto.getRandomValues(new Uint8Array(4)), (n) => alphabet[n % alphabet.length]).join('');
}

function seedRandom(seed: string) {
  let state = 2166136261;
  for (const char of seed) state = Math.imul(state ^ char.charCodeAt(0), 16777619);
  return (min: number, max: number) => {
    state = (state + 0x6d2b79f5) | 0;
    let n = Math.imul(state ^ (state >>> 15), state | 1);
    n ^= n + Math.imul(n ^ (n >>> 7), n | 61);
    return min + Math.floor(((n ^ (n >>> 14)) >>> 0) / 4294967296 * (max - min + 1));
  };
}

export function makeMap(seed: string): GameMap {
  seed = normalizeSeed(seed);
  const rand = seedRandom(seed);
  const size = 41;
  const walls = new Array<boolean>(size * size).fill(true);
  const at = (x: number, y: number) => y * size + x;
  const carve = (left: number, top: number, right: number, bottom: number) => {
    for (let y = Math.max(1, top); y <= Math.min(size - 2, bottom); y++)
      for (let x = Math.max(1, left); x <= Math.min(size - 2, right); x++) walls[at(x, y)] = false;
  };
  const rooms = Array.from({ length: 9 }, (_, i) => ({
    x: 7 + (i % 3) * 13 + rand(-1, 1), y: 7 + Math.floor(i / 3) * 13 + rand(-1, 1),
    width: rand(7, 10), height: rand(7, 10), priority: rand(0, 9999),
  }));
  const junctions = new Set([...rooms].sort((a, b) => a.priority - b.priority).slice(0, rand(1, 2)));
  const startRooms = rooms.filter((room, i) => i !== 4 && !junctions.has(room));
  const origin = startRooms[rand(0, startRooms.length - 1)];
  const map: GameMap = { w: size, h: size, walls, seed, start: { x: origin.x + 0.5, y: origin.y + 0.5, angle: 0 }, items: [] };

  for (const room of rooms) {
    const { x, y, width, height } = room;
    if (junctions.has(room)) {
      carve(x - 1, y - 1, x + 1, y + 1);
      continue;
    }
    const left = x - (width >> 1), top = y - (height >> 1);
    carve(left, top, left + width - 1, top + height - 1);
  }

  const edges: { a: number; b: number; priority: number }[] = [];
  for (let i = 0; i < rooms.length; i++) {
    if (i % 3 !== 2) edges.push({ a: i, b: i + 1, priority: rand(0, 9999) });
    if (i < 6) edges.push({ a: i, b: i + 3, priority: rand(0, 9999) });
  }
  edges.sort((a, b) => a.priority - b.priority);
  const groups = rooms.map((_, i) => i);
  let extra = rand(2, 3);
  for (const { a, b } of edges) {
    if (groups[a] === groups[b]) {
      if (extra === 0) continue;
      extra--;
    } else {
      const from = groups[b], to = groups[a];
      for (let i = 0; i < groups.length; i++) if (groups[i] === from) groups[i] = to;
    }

    const left = rooms[a], right = rooms[b];
    // Run across the entire bend at corridor width, including its inside corner.
    const inset = rand(1, 2);
    const straight = !junctions.has(left) && !junctions.has(right) && rand(0, 1) === 0;
    if (b - a === 1 && straight) {
      const y = (left.y + right.y) >> 1;
      carve(left.x, y - 1, right.x, y + inset - 1);
    } else if (b - a === 3 && straight) {
      const x = (left.x + right.x) >> 1;
      carve(x - 1, left.y, x + inset - 1, right.y);
    } else if (b - a === 1) {
      const x = ((left.x + right.x) >> 1) + rand(-1, 1);
      carve(left.x, left.y - 1, x + inset - 1, left.y + inset - 1);
      carve(x - 1, Math.min(left.y, right.y) - 1, x + inset - 1, Math.max(left.y, right.y) + inset - 1);
      carve(x - 1, right.y - 1, right.x, right.y + inset - 1);
    } else {
      const y = ((left.y + right.y) >> 1) + rand(-1, 1);
      carve(left.x - 1, left.y, left.x + inset - 1, y + inset - 1);
      carve(Math.min(left.x, right.x) - 1, y - 1, Math.max(left.x, right.x) + inset - 1, y + inset - 1);
      carve(right.x - 1, y - 1, right.x + inset - 1, right.y);
    }
  }

  const alcoves: number[] = [];
  for (const i of [rand(0, 2), rand(6, 8)]) {
    const { x, y } = rooms[i];
    const end = i < 3 ? 1 : size - 2;
    const side = x + rand(-1, 1);
    carve(side - 1, Math.min(y, end), side, Math.max(y, end));
    alcoves.push(at(side, end));
  }

  for (const room of rooms) {
    if (room !== origin && !junctions.has(room) && room.width >= 8 && room.height >= 8)
      walls[at(room.x + rand(-1, 1), room.y + rand(-1, 1))] = true;
  }

  const distance = new Int32Array(walls.length).fill(-1);
  const queue = [at(origin.x, origin.y)];
  distance[queue[0]] = 0;
  const neighbors = [1, -1, size, -size];
  for (let i = 0; i < queue.length; i++) {
    const cell = queue[i];
    for (const offset of neighbors) {
      const next = cell + offset;
      if (walls[next] || distance[next] !== -1) continue;
      distance[next] = distance[cell] + 1;
      queue.push(next);
    }
  }
  for (let i = 0; i < walls.length; i++) if (distance[i] < 0) walls[i] = true;

  let longest = 0;
  for (let i = 0; i < 360; i++) {
    const angle = i * Math.PI / 180;
    const { dist } = castRay(map, map.start.x, map.start.y, Math.cos(angle), Math.sin(angle));
    if (dist > longest) {
      longest = dist;
      map.start.angle = angle;
    }
  }

  const sites = queue.filter((cell) => neighbors.filter((offset) => walls[cell + offset]).length <= 2)
    .map((cell) => ({
      cell, x: (cell % size) + 0.5, y: Math.floor(cell / size) + 0.5, walk: distance[cell],
      priority: rand(0, 999) / 1000,
    }));
  const weapons = (['shotgun', 'smg', 'revolver'] as const).map((kind) => ({ kind, order: rand(0, 999) }))
    .sort((a, b) => a.order - b.order).map(({ kind }) => kind);
  const place = (kind: PickupKind, score: (site: typeof sites[number]) => number = () => 0) => {
    let best: typeof sites[number] | undefined;
    let bestScore = -Infinity;
    for (const site of sites) {
      const fromStart = Math.hypot(site.x - map.start.x, site.y - map.start.y);
      if (fromStart < 3) continue;
      let gap = Infinity, sameKind = Infinity;
      for (const item of map.items) {
        const d = Math.hypot(site.x - item.x, site.y - item.y);
        gap = Math.min(gap, d);
        if (item.kind === kind) sameKind = Math.min(sameKind, d);
      }
      if (gap < 3) continue;
      const value = score(site) + Math.min(gap, 12) + Math.min(sameKind, 16) + site.priority;
      if (value > bestScore) {
        best = site;
        bestScore = value;
      }
    }
    if (best) map.items.push({ kind, x: best.x, y: best.y });
  };

  place(weapons[0], ({ walk }) => walk >= 4 && walk <= 10 ? -Math.abs(7 - walk) : -Infinity);
  place('ammo', ({ walk }) => -Math.abs(9 - walk) * 2);
  place(weapons[1], ({ walk }) => -Math.abs(18 - walk));
  place('tokens', ({ walk }) => -Math.abs(13 - walk));
  place('ammo', ({ walk }) => -Math.abs(23 - walk));
  place(weapons[2], ({ walk }) => -Math.abs(28 - walk));
  place('fastmode', ({ walk }) => -Math.abs(19 - walk));
  place('ammo');
  place('machinegun', ({ x, y, walk }) => rooms.some((room) => !junctions.has(room)
    && Math.abs(x - room.x - 0.5) <= 2 && Math.abs(y - room.y - 0.5) <= 2) ? walk * 3 : -Infinity);
  place('sudo');
  for (const alcove of alcoves) place('tokens', ({ cell }) => cell === alcove ? 30 : 0);
  for (const kind of ['ammo', 'tokens', 'ammo', 'fastmode', 'ammo', weapons[0], 'ammo', 'tokens',
    'ammo', 'tokens', 'ammo', weapons[1], 'ammo', 'tokens', 'ammo', 'ammo', 'tokens', 'ammo'] as const) place(kind);
  return map;
}
