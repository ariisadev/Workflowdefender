import assert from 'node:assert/strict';
import test from 'node:test';
import { MOVE, WEAPON_ORDER, WEAPONS } from './config.ts';
import { lowAt, updateHazards } from './hazards.ts';
import { isWall } from './map.ts';
import { newGame } from './game.ts';
import { movePlayer } from './movement.ts';
import {
  isSurvivalBest, newArena, orderGroup, refill, SANDBOX, sandboxItems, sandboxKey, sandboxSteps, updateSandbox, wander, type Device,
} from './sandbox.ts';
import type { Enemy, EnemyKind, Input } from './types.ts';

const still: Input = { forward: 0, strafe: 0, turn: 0, pitch: 0, fire: false, jump: false, slide: false, reload: false, cycle: 0, digit: 0 };

function arena() {
  const { map, hazards: hz, sandbox: sb } = newArena();
  const s = newGame({ mode: 'bypass', seed: 'TEST', reduced: false });
  s.map = map;
  s.pickups = [];
  Object.assign(s.player, { x: map.start.x, y: map.start.y });
  const log = { launches: [] as number[][], compactions: 0, damage: 0 };
  let id = 1;
  const spawn = (kind: EnemyKind, x: number, y: number): Enemy => {
    const e: Enemy = { id: id++, kind, x, y, z: 0, hp: 1, line: '', lineTime: 0, hue: 0, hurt: 0, cooldown: 0, windup: 0, enraged: false, stunned: 0 };
    s.enemies.push(e);
    return e;
  };
  const hooks = {
    kill: (e: Enemy) => { s.enemies.splice(s.enemies.indexOf(e), 1); },
    hurtPlayer: (n: number) => { log.damage += n; },
    compaction: () => { log.compactions++; }, sound: () => {}, spawn,
    launch: (_: Enemy, ...v: number[]) => { log.launches.push(v); },
  };
  const tick = (seconds: number, dt = 1 / 60) => {
    for (let i = 0; i < seconds / dt; i++) { updateHazards(hz, s.player, s.enemies, dt, hooks); updateSandbox(s, sb, hz, dt, hooks); }
  };
  const device = (kind: Device['kind']) => sb.devices.find((d) => d.kind === kind)!;
  return { s, sb, hz, log, spawn, tick, device };
}

test('group and automatic spawning use open floor and stay bounded', () => {
  const { s, sb, hz, tick } = arena();
  sb.kind = 'sonnet';
  sb.group = 5;
  orderGroup(sb);
  tick(0.1);
  assert.equal(s.enemies.length, 5);
  assert.equal(sb.stats.spawned, 5);
  for (const e of s.enemies) {
    assert.equal(e.kind, 'sonnet');
    assert.ok(!isWall(hz.nav, e.x, e.y) && Math.hypot(e.x - s.player.x, e.y - s.player.y) >= 4);
  }
  sb.spawnRate = 4;
  tick(2);
  assert.ok(Math.abs(s.enemies.length - 13) <= 1);
  for (let i = 0; i < 20; i++) orderGroup(sb);
  tick(5);
  assert.equal(s.enemies.length, SANDBOX.maxEnemies);
  assert.ok(sb.pending.length <= SANDBOX.maxEnemies);
});

test('belts feed the shredder, which makes confetti and leaves the score alone', () => {
  const { s, sb, spawn, tick, device, log } = arena();
  const belt = device('belt');
  spawn('haiku', belt.x + 0.5, belt.y + 0.6);
  spawn('opus', belt.x + 1.5, belt.y + 1.4);
  const score = s.score;
  tick(6);
  assert.equal(s.enemies.length, 0);
  assert.equal(sb.stats.shredded, 2);
  assert.equal(log.compactions, 1);
  assert.ok(s.particles.length > 50 && s.particles.length <= SANDBOX.maxParticles);
  assert.equal(s.score, score); // only the game awards points, on its own terms
});

test('pads throw subagents and the player without putting anyone through the ceiling', () => {
  const { s, sb, hz, spawn, tick, device, log } = arena();
  const pad = device('pad');
  spawn('opus', pad.x + 0.5, pad.y + 0.5);
  tick(0.001);
  assert.equal(sb.stats.launched, 1);
  assert.equal(log.launches[0][0], SANDBOX.padPush);

  s.enemies = [];
  Object.assign(s.player, { x: pad.x + 0.5, y: pad.y + 0.5 });
  tick(0.001);
  assert.ok(!s.player.grounded && s.player.vz > MOVE.jumpSpeed);
  let top = 0;
  for (let i = 0; i < 120; i++) {
    movePlayer(hz.playerMap, s.player, still, 1 / 60, { danger: false, sfx: [], lowAt: lowAt(hz) });
    top = Math.max(top, s.player.z);
    assert.ok(!isWall(hz.playerMap, s.player.x, s.player.y));
  }
  assert.ok(top > 0.8 && s.player.grounded && s.player.x > pad.x + 2);
});

test('the shredder nags the player but refill keeps them alive and armed', () => {
  const { s, tick, device, log } = arena();
  const d = device('shredder');
  Object.assign(s.player, { x: d.x + 1, y: d.y + 1 });
  tick(1.2);
  assert.equal(log.damage, 3 * SANDBOX.shredDamage);
  s.player.hp = -50;
  s.arsenal = {};
  refill(s);
  assert.equal(s.player.hp, s.player.maxHp);
  for (const k of WEAPON_ORDER) assert.deepEqual(s.arsenal[k], { mag: WEAPONS[k].mag, reserve: WEAPONS[k].maxReserve });
});

test('time scaling splits long frames and counts turning and key presses once', () => {
  const { sb } = arena();
  const input = { ...still, forward: 1, turn: 0.4, digit: 3, drop: true };
  for (const speed of SANDBOX.speeds) {
    sb.speed = speed;
    const steps = sandboxSteps(sb, input, 0.05);
    assert.ok(Math.abs(steps.reduce((t, q) => t + q.dt, 0) - 0.05 * speed) < 1e-9);
    assert.ok(steps.every((q) => q.dt <= 0.05 + 1e-9 && q.input.forward === 1));
    assert.equal(steps.reduce((t, q) => t + q.input.turn, 0), 0.4);
    assert.equal(steps.filter((q) => q.input.digit || q.input.drop).length, 1);
  }
});

test('the panel drives the arena, and a reset keeps settings but not statistics', () => {
  const { s, sb, hz, tick, spawn } = arena();
  const calls: string[] = [];
  const act = {
    power: (k: string) => { calls.push(k); }, resume: () => { calls.push('resume'); },
    reset: () => { calls.push('reset'); }, quit: () => { calls.push('quit'); }, music: () => { calls.push('music'); },
  };
  const row = (name: string) => sandboxItems(s, sb, hz, act).find((i) => i.label.includes(name))!;
  row('SUBAGENT:').adjust!(-2);
  row('GROUP SIZE').adjust!(1);
  row('AGGRESSION').adjust!(1);
  row('POWER-UP:').adjust!(-1);
  assert.deepEqual([sb.kind, sb.group, sb.hostile, sb.power], ['opus', 5, false, 'dangerous']);
  row('[ SPAWN').act!();
  row('ACTIVATE').act!();
  row('RESET').act!();
  row('QUIT').act!();
  assert.deepEqual(calls, ['dangerous', 'reset', 'quit']);
  tick(0.1);
  assert.equal(s.enemies.length, 5);
  assert.ok(sandboxKey('KeyB', s, sb, hz, act));
  assert.ok(hz.slabs.every((q) => q.kind === 'low' || q.state === 'warning'));
  assert.ok(sandboxKey('BracketLeft', s, sb, hz, act) && sb.speed === 0.5);
  assert.equal(sandboxKey('KeyW', s, sb, hz, act), false);
  assert.ok(sandboxKey('KeyK', s, sb, hz, act));
  assert.deepEqual(s.enemies, []);

  const fresh = newArena(sb).sandbox;
  assert.deepEqual([fresh.kind, fresh.group, fresh.speed, fresh.hostile], ['opus', 5, 0.5, false]);
  assert.deepEqual(fresh.stats, { spawned: 0, launched: 0, shredded: 0 });
  assert.ok(Math.abs(Math.hypot(...wander(spawn('haiku', 12, 13), 3)) - 1) < 1e-9);
});

test('sandbox scores cannot become survival records', () => {
  const s = newGame({ mode: 'bypass', seed: 'TEST', reduced: true, sandbox: true });
  s.score = 800;
  assert.equal(isSurvivalBest(s, 100), false);
  assert.equal(isSurvivalBest({ sandbox: null, score: 800 }, 100), true);
});

test('sandbox groups and auto-spawn keep only one living Jonkler', () => {
  const { s, sb, tick } = arena();
  sb.kind = 'jonkler';
  sb.group = 10;
  sb.spawnRate = 4;
  orderGroup(sb);
  orderGroup(sb);
  tick(1);
  assert.deepEqual(s.enemies.map((enemy) => enemy.kind), ['jonkler']);
  assert.equal(sb.stats.spawned, 1);
  s.enemies.length = 0;
  tick(1);
  assert.equal(s.enemies.length, 1);
  assert.equal(sb.stats.spawned, 2);
});
