import assert from 'node:assert/strict';
import test from 'node:test';
import { MOVE, WALL_HEIGHT } from './config.ts';
import { isWall, makeMap } from './map.ts';
import { movePlayer } from './movement.ts';
import type { GameMap, Input, Player, Sfx } from './types.ts';

const dt = 1 / 240;
const idle: Input = { forward: 0, strafe: 0, turn: 0, pitch: 0, fire: false, jump: false, slide: false, reload: false, cycle: 0, digit: 0 };

function player(x = 100.5, y = 100.5): Player {
  return {
    x, y, z: 0, vx: 0, vy: 0, vz: 0, angle: 0, pitch: 0, grounded: true, sliding: false,
    eye: MOVE.eye, landing: 0, hp: 100, maxHp: 100, speedMul: 1, speed: 0, walked: 0,
  };
}

function emptyMap(w = 220): GameMap {
  return {
    w, h: w, seed: 'TEST', start: { x: 1.5, y: 1.5, angle: 0 }, items: [],
    walls: Array.from({ length: w * w }, (_, i) => i % w === 0 || i % w === w - 1 || i < w || i >= w * (w - 1)),
  };
}

test('jump follows a ballistic arc, lands once and settles the camera', () => {
  const map = emptyMap();
  const p = player();
  const opts = { danger: false, sfx: [] as Sfx[] };
  movePlayer(map, p, { ...idle, jump: true }, dt, opts);
  assert.equal(p.grounded, false);
  let apex = p.z;
  let flight = dt;
  while (!p.grounded && flight < 2) {
    movePlayer(map, p, idle, dt, opts);
    apex = Math.max(apex, p.z);
    assert.ok(p.z + p.eye <= WALL_HEIGHT);
    flight += dt;
  }
  assert.ok(Math.abs(apex - MOVE.jumpSpeed ** 2 / (2 * MOVE.gravity)) < 0.01);
  assert.ok(Math.abs(flight - 2 * MOVE.jumpSpeed / MOVE.gravity) < dt + 1e-9);
  assert.equal(p.z, 0);
  assert.equal(p.vz, 0);
  assert.ok(p.landing >= 0.4 && p.landing <= 1);
  assert.deepEqual(opts.sfx, ['jump', 'land']);
  movePlayer(map, p, idle, 0.25, opts);
  assert.ok(p.landing < 1e-9);
});

test('an upward collision clamps the head and a tiny drop is silent', () => {
  const map = emptyMap();
  const p = player();
  const opts = { danger: false, sfx: [] as Sfx[] };
  Object.assign(p, { z: WALL_HEIGHT - MOVE.eye - 0.01, vz: 10, grounded: false });
  movePlayer(map, p, idle, dt, opts);
  assert.equal(p.z + p.eye, WALL_HEIGHT);
  assert.equal(p.vz, 0);
  Object.assign(p, { z: 0.001, vz: 0, grounded: false });
  movePlayer(map, p, idle, 0.02, opts);
  assert.ok(p.grounded);
  assert.deepEqual(opts.sfx, []);
});

test('straight-line auto-hops and timed hops stay at ordinary running speed', () => {
  const map = emptyMap();
  const opts = { danger: false, sfx: [] as Sfx[] };
  for (const held of [true, false]) {
    const p = player();
    for (let i = 0; i < 480; i++) movePlayer(map, p, { ...idle, forward: 1 }, dt, opts);
    for (let i = 0; i < 2500; i++) {
      const jump = held || i === 0 || (!p.grounded && p.vz < 0 && p.z < 0.15);
      movePlayer(map, p, { ...idle, forward: 1, jump }, dt, opts);
      assert.ok(p.speed <= 1.15);
    }
    assert.ok(p.speed > 0.95);
  }
});

test('a fresh buffered jump preserves momentum and gains speed over a held jump', () => {
  const map = emptyMap();
  const fresh = player(), held = player();
  const opts = { danger: false, sfx: [] as Sfx[] };
  for (const p of [fresh, held]) {
    movePlayer(map, p, { ...idle, jump: true }, dt, opts);
    p.vx = 1.5 * MOVE.runSpeed;
  }
  for (let i = 0; i < 170; i++) {
    movePlayer(map, fresh, { ...idle, jump: fresh.vz < 0 && fresh.z < 0.2 }, dt, opts);
    movePlayer(map, held, { ...idle, jump: true }, dt, opts);
  }
  assert.ok(held.speed < 1.45 && held.speed > 1.35, 'holding the key bleeds some of the excess');
  assert.ok(fresh.speed > 1.5);
  assert.ok(fresh.z > 0.1 && held.z > 0.1);
});

test('a strafing jump script earns the cap over several hops', () => {
  const map = emptyMap();
  const p = player();
  const opts = { danger: false, sfx: [] as Sfx[] };
  p.vx = MOVE.runSpeed;
  let hops = 0;
  let crossedDoubleSpeed = false;
  let capped = false;
  for (let i = 0; i < 2400; i++) {
    const speed = Math.hypot(p.vx, p.vy);
    const projection = MOVE.airWishSpeed * (1 - MOVE.airAccel * dt);
    const angle = Math.atan2(p.vy, p.vx) - Math.asin(projection / speed);
    const jump = i === 0 || (!p.grounded && p.vz < 0 && p.z < 0.2);
    movePlayer(map, p, { ...idle, strafe: 1, turn: angle - p.angle, jump }, dt, opts);
    if (opts.sfx.includes('jump')) hops++;
    opts.sfx.length = 0;
    crossedDoubleSpeed ||= p.speed > 1.6;
    if (p.speed >= MOVE.maxHopSpeed - 1e-9) {
      capped = true;
      break;
    }
  }
  assert.ok(crossedDoubleSpeed);
  assert.ok(capped);
  assert.ok(hops >= 3 && hops <= 9, `Reached cap in ${hops} hops`);
});

test('slide boosts speed, lowers the eye, and can be jumped out of', () => {
  const map = emptyMap();
  const p = player();
  const opts = { danger: false, sfx: [] as Sfx[] };
  p.vx = MOVE.runSpeed;
  movePlayer(map, p, { ...idle, slide: true }, 0.08, opts);
  assert.ok(p.sliding && p.eye < MOVE.eye && p.eye > MOVE.slideEye && p.speed > 1);
  const slidingSpeed = p.speed;
  movePlayer(map, p, { ...idle, slide: true, jump: true }, dt, opts);
  assert.equal(p.sliding, false);
  assert.equal(p.grounded, false);
  assert.equal(p.speed, slidingSpeed);
  movePlayer(map, p, { ...idle, slide: true }, 0.7, opts);
  assert.ok(p.grounded && !p.sliding);
  assert.deepEqual(opts.sfx, ['slide', 'jump', 'land']);
});

test('a glancing hit removes normal velocity but keeps tangential velocity', () => {
  const map = emptyMap(20);
  const p = player(1 + MOVE.radius, 4);
  Object.assign(p, { vx: -6, vy: 4, z: 0.3, vz: 0, grounded: false });
  movePlayer(map, p, idle, dt, { danger: true, sfx: [] });
  assert.equal(p.x, 1 + MOVE.radius);
  assert.equal(p.vx, 0);
  assert.equal(p.vy, 4);
});

test('long seeded runs at danger speed stay clear of walls', () => {
  const map = makeMap('COLLISIONS');
  const { x, y } = map.start;
  const p = player(x, y);
  p.speedMul = MOVE.maxDangerSpeed;
  const opts = { danger: true, sfx: [] as Sfx[] };
  let rng = 44455;
  const random = () => ((rng = (Math.imul(rng, 1664525) + 1013904223) >>> 0) / 4294967296);
  let maxSpeed = 0;
  let heading = map.start.angle;
  for (let i = 0; i < 15000; i++) {
    if (i % 30 === 0) heading += (random() - 0.5) * 2.4;
    movePlayer(map, p, { ...idle, forward: 1, strafe: random() - 0.5, turn: heading - p.angle,
      slide: random() < 0.1, jump: random() < 0.1 }, 1 / 60, opts);
    for (let wy = Math.floor(p.y - MOVE.radius); wy <= p.y + MOVE.radius; wy++) {
      for (let wx = Math.floor(p.x - MOVE.radius); wx <= p.x + MOVE.radius; wx++) {
        if (!isWall(map, wx, wy)) continue;
        const dx = p.x - Math.max(wx, Math.min(p.x, wx + 1));
        const dy = p.y - Math.max(wy, Math.min(p.y, wy + 1));
        assert.ok(Math.hypot(dx, dy) >= MOVE.radius - 1e-6);
      }
    }
    maxSpeed = Math.max(maxSpeed, p.speed);
    assert.ok(p.speed <= MOVE.maxDangerSpeed + 1e-9);
  }
  assert.ok(maxSpeed > MOVE.maxDangerSpeed - 0.1);
});

test('movement is consistent at 60, 144 and 240 Hz and clamps pitch both ways', () => {
  const map = emptyMap();
  const simulate = (hz: number) => {
    const p = player();
    const opts = { danger: false, sfx: [] as Sfx[] };
    for (let i = 0; i < hz * 6; i++) {
      const phase = Math.floor(i / hz);
      movePlayer(map, p, { ...idle, forward: 1, strafe: phase < 4 ? 1 : 0, turn: (phase < 4 ? 0.55 : -0.5) / hz,
        jump: phase >= 1 && phase < 4, slide: phase === 5, pitch: (phase < 3 ? 3 : -3) / hz }, 1 / hz, opts);
      assert.ok(Math.abs(p.pitch) <= MOVE.maxPitch);
      if (i === hz * 3 - 1) assert.equal(p.pitch, MOVE.maxPitch);
    }
    assert.equal(p.pitch, -MOVE.maxPitch);
    return p;
  };

  const a = simulate(240);
  for (const hz of [60, 144]) {
    const b = simulate(hz);
    assert.ok(Math.hypot(a.x - b.x, a.y - b.y) < Math.hypot(a.x - 100.5, a.y - 100.5) * 0.05);
    assert.ok(Math.abs(a.speed - b.speed) < a.speed * 0.05);
    assert.ok(Math.abs(a.walked - b.walked) < a.walked * 0.05);
    assert.ok(Math.abs(a.angle - b.angle) < 1e-10);
  }
});

test('the normal hop cap is below 2x', () => {
  assert.ok(MOVE.maxHopSpeed >= 1.8 && MOVE.maxHopSpeed <= 2);
});

test('sliding keeps fast entries, barely boosts slow ones, and cools down', () => {
  const map = emptyMap();
  const speedAfterEntry = (entry: number) => {
    const p = player();
    p.vx = entry * MOVE.runSpeed;
    movePlayer(map, p, { ...idle, slide: true }, dt, { danger: false, sfx: [] });
    assert.ok(p.sliding);
    return Math.hypot(p.vx, p.vy) / MOVE.runSpeed;
  };
  assert.ok(Math.abs(speedAfterEntry(1) - MOVE.slideBoost) < 0.02);
  assert.ok(Math.abs(speedAfterEntry(1.7) - 1.7) < 0.02, 'momentum is preserved, not multiplied');

  const p = player();
  p.vx = MOVE.runSpeed;
  const opts = { danger: false, sfx: [] as Sfx[] };
  movePlayer(map, p, { ...idle, slide: true }, 0.1, opts);
  movePlayer(map, p, idle, dt, opts);
  assert.ok(p.slideCooldown! > MOVE.slideCooldown - 0.02);
  p.vx = MOVE.runSpeed;
  movePlayer(map, p, { ...idle, slide: true }, dt, opts);
  assert.equal(p.sliding, false, 'still cooling down');
  movePlayer(map, p, idle, MOVE.slideCooldown, opts);
  p.vx = MOVE.runSpeed;
  movePlayer(map, p, { ...idle, slide: true }, dt, opts);
  assert.ok(p.sliding);
});

test('low passages: walking and jumping are stopped, a slide gets through and never gets stuck', () => {
  const map = emptyMap();
  const lowAt = (x: number) => x >= 103 && x < 107;
  for (const hz of [30, 60, 144, 240]) {
    const opts = { danger: false, sfx: [] as Sfx[], lowAt };
    const walker = player();
    for (let i = 0; i < hz * 2; i++) movePlayer(map, walker, { ...idle, forward: 1, jump: i % hz === 0 }, 1 / hz, opts);
    assert.ok(walker.x + MOVE.radius <= 103 + 1e-6, `${hz}Hz walker at ${walker.x}`);

    const p = player(101.5);
    p.vx = MOVE.runSpeed;
    // Let go of everything but "forward" halfway: the ceiling keeps the player down.
    for (let i = 0; i < hz * 5 && p.x < 108; i++) {
      movePlayer(map, p, { ...idle, forward: 1, slide: p.x < 104, jump: p.x > 104 && p.x < 106 }, 1 / hz, opts);
      if (lowAt(p.x)) assert.ok(p.sliding && p.z === 0);
    }
    assert.ok(p.x >= 108, `${hz}Hz slider stuck at ${p.x}`);
    movePlayer(map, p, idle, 0.5, opts);
    assert.ok(!p.sliding);
  }
});

test('a slide can be steered around a corner without losing extra speed', () => {
  const map = emptyMap();
  const slide = (strafe: number) => {
    const p = player();
    p.vx = 1.4 * MOVE.runSpeed;
    movePlayer(map, p, { ...idle, strafe, slide: true }, 0.4, { danger: false, sfx: [] });
    assert.ok(p.sliding);
    return p;
  };
  const straight = slide(0), carved = slide(1);
  assert.equal(straight.vy, 0);
  assert.ok(Math.abs(Math.atan2(carved.vy, carved.vx) - MOVE.slideSteer * 0.4) < 0.02);
  assert.ok(Math.abs(carved.speed - straight.speed) < 1e-9);
});
