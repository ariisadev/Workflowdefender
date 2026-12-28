import assert from 'node:assert/strict';
import { test } from 'node:test';
import { COMBAT, ENEMIES, KNIFE, SHOT_HEIGHT, USE_REACH } from './config.ts';
import { newGame, update, useTarget } from './game.ts';
import type { Enemy, FirearmKind, GameState, Input } from './types.ts';

const still: Input = {
  forward: 0, strafe: 0, turn: 0, pitch: 0, fire: false, jump: false, slide: false, reload: false, cycle: 0, digit: 0,
};
const DT = 1 / 60;
const run = (s: GameState, seconds: number, input: Input = still) => {
  for (let i = 0; i < Math.round(seconds / DT); i++) update(s, input, DT);
};
const press = (s: GameState, keys: Partial<Input>) => update(s, { ...still, ...keys }, DT);

/** Small open room, so nothing spawns. */
function room(): GameState {
  const s = newGame({ mode: 'acceptEdits', seed: 'TEST', reduced: false });
  const walls = Array.from({ length: 81 }, (_, i) => i % 9 === 0 || i % 9 === 8 || i < 9 || i >= 72);
  s.map = { ...s.map, w: 9, h: 9, walls, items: [] };
  s.pickups = [];
  Object.assign(s.player, { x: 2.5, y: 4.5, angle: 0 });
  return s;
}
const floor = (s: GameState, kind: FirearmKind, fixed = true) => s.pickups.push({ kind, x: 2.8, y: 4.5, age: 0, fixed });
const dummy = (x: number, hp = ENEMIES.sonnet.hp): Enemy => ({
  id: x * 1000, kind: 'sonnet', x, y: 4.5, z: 0, hp, line: '', lineTime: 0, hue: 0, hurt: 0, cooldown: 0, windup: 0,
  enraged: false, stunned: 999,
});

test('guns need E; ammo and health are automatic', () => {
  const s = room();
  floor(s, 'smg');
  s.pickups.push({ kind: 'ammo', x: 2.5, y: 4.5, age: 0, fixed: false });
  const reserve = s.arsenal.pistol!.reserve;
  run(s, 0.2);
  assert.equal(s.arsenal.smg, undefined);
  assert.ok(s.arsenal.pistol!.reserve > reserve);
  assert.equal(useTarget(s)?.kind, 'smg');
  press(s, { use: true });
  assert.equal(s.weapon, 'smg');
  assert.equal(s.pickups.length, 0);
});

test('exchanging and dropping keep exactly the ammo that was in the gun', () => {
  const s = room();
  floor(s, 'smg');
  press(s, { use: true });
  Object.assign(s.arsenal.smg!, { mag: 7, reserve: 11 });
  floor(s, 'shotgun');
  press(s, { use: true }); // one primary at a time
  assert.equal(s.weapon, 'shotgun');
  assert.equal(s.arsenal.smg, undefined);
  assert.deepEqual(s.pickups[0].ammo, { mag: 7, reserve: 11 });
  s.arsenal.shotgun!.mag = 2;
  press(s, { use: true });
  assert.deepEqual(s.arsenal.smg, { mag: 7, reserve: 11 });
  assert.equal(s.pickups[0].ammo!.mag, 2);

  s.pickups = [];
  run(s, 0.5);
  press(s, { drop: true });
  assert.equal(s.weapon, 'pistol');
  run(s, 60); // dropped guns do not expire
  const dropped = s.pickups.find((k) => k.kind === 'smg')!;
  assert.deepEqual(dropped.ammo, { mag: 7, reserve: 11 });
  assert.ok(Math.hypot(dropped.x - s.player.x, dropped.y - s.player.y) <= USE_REACH);
});

test('the pistol can be dropped, leaving a knife; the knife cannot', () => {
  const s = room();
  press(s, { drop: true });
  assert.equal(s.weapon, 'knife');
  assert.deepEqual(s.arsenal, {});
  press(s, { drop: true });
  press(s, { digit: 2 });
  assert.equal(s.weapon, 'knife');
  run(s, 3, { ...still, fire: true, reload: true });
  assert.equal(s.pickups.length, 1);
});

test('melee kills, has short reach, and heals', () => {
  const s = room();
  s.player.hp = 50;
  press(s, { digit: 3 });
  run(s, 0.4);
  s.enemies.push(dummy(5));
  press(s, { fire: true });
  assert.equal(s.enemies[0].hp, ENEMIES.sonnet.hp, 'out of reach');
  run(s, 0.6);
  s.enemies = [dummy(3.4)];
  press(s, { fire: true });
  assert.equal(s.kills, 1);
  assert.equal(s.player.hp, 50 + KNIFE.heal);
});

test('number keys answer an open prompt instead of switching; wheel and V still switch', () => {
  const s = room();
  const e = dummy(7);
  s.enemies.push(e);
  s.approval = { enemyId: e.id, question: { text: '?', options: ['a', 'b', 'no'] }, left: 9, limit: 10, age: 0 };
  press(s, { knife: true });
  assert.equal(s.weapon, 'knife');
  assert.ok(s.approval);
  press(s, { digit: 2 });
  assert.equal(s.approval, null);
  assert.equal(s.weapon, 'knife');
});

test('moving widens the cone only a little', () => {
  const s = room();
  run(s, 0.1);
  const standing = s.cone;
  run(s, 0.3, { ...still, strafe: 1 });
  assert.ok(s.cone > standing && s.cone < standing + 0.02);
});

test('sliding ducks a high shot but not a low one, and is not invulnerability', () => {
  const hit = (z: number, sliding: boolean, jump = 0) => {
    const s = room();
    s.shots.push({ x: 3.4, y: 4.5, z, vx: -6, vy: 0, vz: 0, age: 0, damage: 10, hue: 0 });
    for (let i = 0; i < 12; i++) {
      // Pin the pose: the eye is still at standing height, only the hitbox matters.
      Object.assign(s.player, { x: 2.5, vx: sliding ? 4.6 : 0, sliding, z: jump, vz: 0, grounded: !jump, slideCooldown: 0 });
      update(s, { ...still, slide: sliding }, DT);
    }
    return s.player.hp < COMBAT.playerHp;
  };
  assert.ok(hit(SHOT_HEIGHT.high, false));
  assert.ok(!hit(SHOT_HEIGHT.high, true));
  assert.ok(hit(SHOT_HEIGHT.low, true));
  assert.ok(!hit(SHOT_HEIGHT.low, false, 0.45));
  assert.ok(hit(SHOT_HEIGHT.high, false, 0.45), 'jumping does not clear a high shot');
});
