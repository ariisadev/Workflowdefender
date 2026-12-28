import assert from 'node:assert/strict';
import test from 'node:test';
import { castRay, clearPath, computeFlow, isWall, makeMap, moveCircle, normalizeSeed, randomSeed } from './map.ts';

test('seed normalization and deterministic arena layouts', () => {
  assert.equal(normalizeSeed('  yolo-7f3k / @*  '), 'YOLO-7F3K');
  assert.equal(normalizeSeed('0123456789abcdefghijk'), '0123456789ABCDEF');
  assert.match(randomSeed(), /^YOLO-[2-9A-HJ-NP-Z]{4}$/);
  assert.deepEqual(makeMap(' yolo-7f3k '), makeMap('YOLO-7F3K'));

  const a = makeMap('YOLO-7F3K');
  const b = makeMap('YOLO-7F3J');
  assert.ok(a.walls.filter((wall, i) => wall !== b.walls[i]).length > 150);
});

test('150 arenas have broad connected routes, a clear spawn, and spaced pickups', () => {
  for (let seed = 0; seed < 150; seed++) {
    const m = makeMap(`ARENA-${seed.toString(36)}`);
    const { w, h, start, walls, items } = m;
    const at = (x: number, y: number) => Math.floor(y) * w + Math.floor(x);
    const origin = at(start.x, start.y);
    const adjacent = [1, -1, w, -w];
    const distance = new Int32Array(walls.length).fill(-1);
    const open = [origin];
    distance[origin] = 0;

    for (let i = 0; i < open.length; i++) {
      const cell = open[i];
      for (const offset of adjacent) {
        const neighbor = cell + offset;
        if (walls[neighbor] || distance[neighbor] >= 0) continue;
        distance[neighbor] = distance[cell] + 1;
        open.push(neighbor);
      }
    }

    assert.equal(open.length, walls.filter((wall) => !wall).length, m.seed);
    for (let x = 0; x < w; x++) assert.ok(isWall(m, x, 0) && isWall(m, x, h - 1), m.seed);
    for (let y = 0; y < h; y++) assert.ok(isWall(m, 0, y) && isWall(m, w - 1, y), m.seed);
    for (let dy = -2; dy <= 2; dy++)
      for (let dx = -2; dx <= 2; dx++) assert.ok(!isWall(m, start.x + dx, start.y + dy), m.seed);

    const view = (angle: number) => castRay(m, start.x, start.y, Math.cos(angle), Math.sin(angle)).dist;
    for (let i = 0; i < 360; i++) assert.ok(view(start.angle) >= view(i * Math.PI / 180), m.seed);

    const thin = open.filter((cell) => (walls[cell - 1] && walls[cell + 1]) || (walls[cell - w] && walls[cell + w]));
    assert.ok(thin.length <= open.length * 0.02, m.seed);
    assert.ok(items.length >= 26 && items.length <= 32, m.seed);

    for (const [i, item] of items.entries()) {
      const cell = at(item.x, item.y);
      assert.equal(item.x % 1, 0.5, m.seed);
      assert.equal(item.y % 1, 0.5, m.seed);
      assert.ok(distance[cell] > 0, m.seed);
      assert.ok(adjacent.filter((offset) => walls[cell + offset]).length <= 2, m.seed);
      assert.ok(items.slice(0, i).every((other) => Math.hypot(item.x - other.x, item.y - other.y) >= 3), m.seed);
    }

    const count = (kind: string) => items.filter((item) => item.kind === kind).length;
    const machineguns = items.filter((item) => item.kind === 'machinegun');
    assert.equal(machineguns.length, 1, m.seed);
    assert.ok(distance[at(machineguns[0].x, machineguns[0].y)] >= 25, m.seed);
    assert.equal(count('sudo'), 1, m.seed);
    assert.ok(count('fastmode') >= 1 && count('fastmode') <= 2, m.seed);
    assert.ok(count('tokens') >= 4 && count('ammo') >= 10, m.seed);
    assert.equal(count('dangerous'), 0, m.seed);
    const early = items.slice(0, 6);
    for (const kind of ['shotgun', 'smg', 'revolver']) assert.ok(early.some((item) => item.kind === kind), m.seed);
    assert.ok(distance[at(items[0].x, items[0].y)] <= 10, m.seed);
    assert.ok(early.slice(1).filter((item) => ['shotgun', 'smg', 'revolver'].includes(item.kind))
      .every((item) => distance[at(item.x, item.y)] > 10), m.seed);
    assert.ok(early.filter((item) => item.kind === 'ammo').length >= 2, m.seed);
  }
});

test('circle collision reports walls and preserves sliding along them', () => {
  const m = makeMap('GEOMETRY');
  const p = { x: 1.5, y: 1.5 };
  m.walls.fill(false);
  for (let y = 0; y < m.h; y++) m.walls[y * m.w] = true;
  assert.equal(moveCircle(m, p, 0, 0.5, 0.25), false);
  assert.equal(moveCircle(m, p, -2, 2, 0.25), true);
  assert.ok(Math.abs(p.x - 1.25) < 1e-10);
  assert.ok(Math.abs(p.y - 4) < 1e-10);
  assert.equal(clearPath(m, 1.5, 1.5, 1.5, 4), true);
  assert.equal(clearPath(m, 1.5, 1.5, 0.5, 4), false);
  assert.equal(clearPath(m, 1.1, 1.5, 1.1, 4, 0.2), false);
});

test('200 compact maps stay connected, two cells wide and stocked, with rooms that differ', () => {
  const kinds = new Set<string>();
  for (let i = 0; i < 200; i++) {
    const m = makeMap(`COMPACT-${i}`, true), { w, walls } = m;
    assert.ok(w * m.h < 41 * 41 / 2);
    const flow = new Int32Array(walls.length);
    computeFlow(m, flow, Math.floor(m.start.y) * w + Math.floor(m.start.x));
    walls.forEach((wall, c) => {
      assert.equal(flow[c] >= 0, !wall, m.seed);
      assert.ok(wall || !((walls[c - 1] && walls[c + 1]) || (walls[c - w] && walls[c + w])), `${m.seed}: narrow`);
    });
    for (const kind of ['shotgun', 'smg', 'revolver', 'ammo', 'tokens']) assert.ok(m.items.some((k) => k.kind === kind), m.seed);
    assert.ok(m.rooms!.length >= 5 && new Set(m.rooms!.map((r) => r.hue)).size === m.rooms!.length);
    for (const r of [...m.rooms!, ...makeMap(`FULL-${i}`).rooms!]) kinds.add(r.kind);
  }
  assert.deepEqual([...kinds].sort(), ['arena', 'lanes', 'plain', 'ring', 'supply']);
});
