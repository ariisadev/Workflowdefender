import assert from 'node:assert/strict';
import test from 'node:test';
import { ENEMIES, MOVE, WALL_HEIGHT } from './config.ts';
import { COMPACTOR, floorTexel, LOW_CLEARANCE, lowAt, newHazards, rayHazard, TILE, triggerCompactors, updateHazards, type Hazards } from './hazards.ts';
import { addHazards, isWall, makeMap, type HazardSite } from './map.ts';
import { hitTop, movePlayer } from './movement.ts';
import type { Enemy, EnemyKind, GameMap, Input, Player } from './types.ts';

const still: Input = { forward: 0, strafe: 0, turn: 0, pitch: 0, fire: false, jump: false, slide: false, reload: false, cycle: 0, digit: 0 };
const player = (x: number, y: number): Player => ({
  x, y, z: 0, vx: 0, vy: 0, vz: 0, angle: 0, pitch: 0, grounded: true, sliding: false,
  eye: MOVE.eye, landing: 0, hp: 100, maxHp: 100, speedMul: 1, speed: 0, walked: 0,
});
const enemy = (kind: EnemyKind, x: number, y: number): Enemy => ({
  id: 1, kind, x, y, z: 0, hp: 1, line: '', lineTime: 0, hue: 0, hurt: 0, cooldown: 0, windup: 0, enraged: false, stunned: 0,
});

/** An east-west corridor, two cells wide (y 3..4), with one hazard two cells deep at x 9..10. */
function corridor(kind: HazardSite['kind']) {
  const w = 20, h = 8;
  const map: GameMap = {
    w, h, seed: 'T', start: { x: 2, y: 4, angle: 0 }, items: [],
    walls: Array.from({ length: w * h }, (_, i) => i % w === 0 || i % w === w - 1 || i < 3 * w || i >= 5 * w),
  };
  const hz = newHazards(map, [{ kind, axis: 'x', x: 9, y: 3, w: 2, h: 2 }]);
  const log = { kills: 0, damage: 0, hits: 0, compactions: [] as number[], sounds: [] as string[] };
  const enemies: Enemy[] = [];
  const hooks = {
    kill: (e: Enemy) => { enemies.splice(enemies.indexOf(e), 1); log.kills++; },
    hurtPlayer: (n: number) => { log.damage += n; log.hits++; },
    compaction: (n: number) => { log.compactions.push(n); },
    sound: (n: string) => { log.sounds.push(n); },
  };
  return { map, hz, log, enemies, hooks, slab: hz.slabs[0] };
}
const move = (hz: Hazards, p: Player, input: Partial<Input>, dt: number) =>
  movePlayer(hz.playerMap, p, { ...still, ...input }, dt, { danger: false, sfx: [], lowAt: lowAt(hz) });

test('every arena stays connected with all hazards shut, and each site is walled in and open at both ends', () => {
  let withLow = 0, withCompactor = 0;
  for (let i = 0; i < 150; i++) {
    const map = makeMap(`HAZARD-${i}`), sites = addHazards(map);
    const again = makeMap(`HAZARD-${i}`);
    assert.deepEqual(addHazards(again), sites);
    assert.deepEqual(again.walls, map.walls);
    if (sites.some((s) => s.kind === 'low')) withLow++;
    if (sites.some((s) => s.kind === 'compactor')) withCompactor++;

    const shut = [...map.walls];
    for (const s of sites) {
      assert.ok(Math.hypot(s.x + s.w / 2 - map.start.x, s.y + s.h / 2 - map.start.y) >= 5, map.seed);
      for (const item of map.items) assert.ok(!(item.x > s.x && item.x < s.x + s.w && item.y > s.y && item.y < s.y + s.h), map.seed);
      for (let y = s.y - 1; y <= s.y + s.h; y++) for (let x = s.x - 1; x <= s.x + s.w; x++) {
        const across = s.axis === 'x' ? y : x, lo = s.axis === 'x' ? s.y : s.x, n = s.axis === 'x' ? s.h : s.w;
        const along = s.axis === 'x' ? x : y, from = s.axis === 'x' ? s.x : s.y, depth = s.axis === 'x' ? s.w : s.h;
        const beside = across < lo || across >= lo + n, beyond = along < from || along >= from + depth;
        if (beside && beyond) continue;
        assert.equal(isWall(map, x, y), beside, map.seed);
        if (!beside && !beyond) shut[y * map.w + x] = true;
      }
    }
    const queue = [Math.floor(map.start.y) * map.w + Math.floor(map.start.x)], seen = new Set(queue);
    for (let k = 0; k < queue.length; k++) for (const n of [queue[k] + 1, queue[k] - 1, queue[k] + map.w, queue[k] - map.w])
      if (!shut[n] && !seen.has(n)) { seen.add(n); queue.push(n); }
    assert.equal(seen.size, shut.filter((wall) => !wall).length, map.seed);
  }
  assert.ok(withLow >= 130, `${withLow} arenas have a low passage`);
  assert.equal(withCompactor, 150);
});

test('low passages: running is blocked, sliding fits, and standing up waits until outside', () => {
  assert.ok(MOVE.slideHeight < LOW_CLEARANCE && LOW_CLEARANCE < MOVE.height);
  for (const k of Object.values(ENEMIES)) assert.ok(k.height > LOW_CLEARANCE);
  for (const fps of [20, 60, 144, 240]) {
    const { hz } = corridor('low');
    assert.ok(hz.nav.walls[3 * 20 + 9] && hz.enemyMap.walls[3 * 20 + 9] && !hz.playerMap.walls[3 * 20 + 9]);
    const runner = player(3, 4);
    for (let i = 0; i < fps * 4; i++) move(hz, runner, { forward: 1 }, 1 / fps);
    assert.ok(runner.x < 9 && runner.x > 8.5, `runner at ${runner.x}, ${fps} fps`);

    const slider = player(3, 4);
    let under = 0;
    for (let i = 0; i < fps * 6; i++) {
      // Let go of slide as soon as we are in: the ceiling must keep us down, and crawling must get us out.
      move(hz, slider, { forward: 1, slide: slider.x > 7 && slider.x < 9 }, 1 / fps);
      if (slider.x > 9 && slider.x < 11) { under++; assert.ok(hitTop(slider) < LOW_CLEARANCE); }
    }
    assert.ok(under > 0 && slider.x > 12 && !slider.sliding, `slider at ${slider.x}, ${fps} fps`);
  }
});

test('compactor states keep their timing at any frame rate and reopen by themselves', () => {
  const cycle = COMPACTOR.warning + COMPACTOR.closing + COMPACTOR.closed + COMPACTOR.reopening;
  for (const fps of [20, 60, 144]) {
    const { hz, hooks, slab, log } = corridor('compactor');
    const far = player(2, 4), dt = 1 / fps, seen = ['open'], at: Record<string, number> = {};
    for (let i = 0; i < fps * 3; i++) updateHazards(hz, far, [], dt, hooks);
    assert.equal(slab.state, 'open'); // never starts without the player
    updateHazards(hz, player(8.6, 4), [], dt, hooks);
    for (let i = 0; i < fps * (cycle + 1); i++) {
      if (slab.state !== seen.at(-1)) { seen.push(slab.state); at[slab.state] = i / fps; }
      assert.ok(slab.bottom >= 0 && slab.bottom < WALL_HEIGHT);
      updateHazards(hz, far, [], dt, hooks);
      assert.equal(hz.playerMap.walls[3 * 20 + 9], slab.bottom < MOVE.slideHeight);
    }
    assert.deepEqual(seen, ['open', 'warning', 'closing', 'closed', 'reopening', 'open']);
    assert.ok(Math.abs(at.closed - COMPACTOR.warning - COMPACTOR.closing) <= 2 * dt);
    assert.ok(Math.abs(at.open - cycle) <= 2 * dt);
    assert.deepEqual(log.sounds, ['compactor-warning', 'compactor-slam', 'compactor-open']);
    assert.ok(!hz.enemyMap.walls[3 * 20 + 9] && !hz.nav.walls[3 * 20 + 9]);
  }
});

test('subagents under a closing compactor become paper, and several in a row count as a compaction', () => {
  const { hz, hooks, enemies, log } = corridor('compactor');
  enemies.push(enemy('haiku', 9.5, 4), enemy('opus', 10.5, 3.6), enemy('sonnet', 12, 4));
  triggerCompactors(hz);
  for (let i = 0; i < 60; i++) updateHazards(hz, player(2, 4), enemies, 1 / 60, hooks);
  assert.equal(log.kills, 0 + Number(hz.slabs[0].bottom < ENEMIES.opus.height));
  for (let i = 0; i < 60; i++) updateHazards(hz, player(2, 4), enemies, 1 / 60, hooks);
  assert.equal(log.kills, 2);
  assert.equal(hz.crushed, 2);
  assert.deepEqual(log.compactions, [2]);
  assert.deepEqual(hz.papers.map((q) => q.kind).sort(), ['haiku', 'opus']);
  assert.deepEqual(enemies.map((e) => e.kind), ['sonnet']);
  assert.equal(log.damage, 0);
  for (let i = 0; i < 60 * 13; i++) updateHazards(hz, player(2, 4), enemies, 1 / 60, hooks);
  assert.equal(hz.papers.length, 0);
});

test('a caught player is hurt once and thrown clear; a last-moment slide escapes', () => {
  for (const fps of [20, 60, 144]) {
    for (const y of [3.3, 4, 4.7]) {
      const { hz, hooks, log } = corridor('compactor');
      const p = player(9.6, y);
      triggerCompactors(hz);
      for (let i = 0; i < fps * 3; i++) {
        move(hz, p, { jump: i % 30 === 0 }, 1 / fps);
        updateHazards(hz, p, [], 1 / fps, hooks);
        assert.ok(p.y > 3.2 && p.y < 4.8 && p.z >= 0);
        // Out of whatever is solid
        assert.ok(!isWall(hz.playerMap, p.x, p.y), `${p.x},${p.y}`);
      }
      assert.equal(log.hits, 1);
      assert.ok(p.x < 9);
    }

    // Same run-up, different head starts for the machine: some must allow sliding under the hanging slab.
    let escapes = 0;
    for (let lead = 0; lead < 1; lead += 0.05) {
      const { hz, hooks, log, slab } = corridor('compactor');
      const p = player(5, 4);
      triggerCompactors(hz);
      slab.age = lead;
      let slidUnder = false;
      for (let i = 0; i < fps * 2.5; i++) {
        move(hz, p, { forward: 1, slide: p.x > 7 }, 1 / fps);
        updateHazards(hz, p, [], 1 / fps, hooks);
        slidUnder ||= p.x > 9 && p.x < 11 && slab.bottom < MOVE.height;
      }
      if (slidUnder && !log.hits && p.x > 11) escapes++;
    }
    assert.ok(escapes >= 3, `${escapes} escapes at ${fps} fps`);
  }
});

test('shots pass below a slab, and hit its side or underside where it is drawn', () => {
  const { hz } = corridor('low');
  assert.equal(rayHazard(hz, 5, 4, 0.3, 1, 0), Infinity);
  assert.equal(rayHazard(hz, 5, 4, 0.52, 1, 0), 4);
  assert.equal(rayHazard(hz, 5, 4, 0.52, -1, 0), Infinity);
  assert.ok(Math.abs(rayHazard(hz, 9.5, 4, 0.36, 1, 0, 0.1) - 1) < 1e-9);
  assert.equal(rayHazard(hz, 9.5, 4, 0.3, 1, 0, 0.1), Infinity);
});

test('floor texels are opaque packed pixels for every tile', () => {
  for (const tile of Object.values(TILE)) for (const at of [0.1, 3.7, 12.49]) {
    const c = floorTexel(tile, at, at * 1.3, 2, 0.5);
    assert.ok(Number.isInteger(c) && c >>> 24 === 255);
  }
});
