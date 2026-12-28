import assert from 'node:assert/strict';
import test from 'node:test';
import { COMBAT, ENEMIES, JONKLER, MODE_ORDER, MODES, MOVE } from './config.ts';
import { newGame, update } from './game.ts';
import { newHazards } from './hazards.ts';
import { FAKE_LABEL, JONKLER_DEATH, JONKLER_SPAWN, newJonkler, nextJonkler, updateJonkler, type Jonkler } from './jonkler.ts';
import { isWall } from './map.ts';
import { STREAMS } from './rng.ts';
import type { Enemy, EnemyKind, GameState, Input, ModeKind } from './types.ts';

const still: Input = { forward: 0, strafe: 0, turn: 0, pitch: 0, fire: false, jump: false, slide: false, reload: false, cycle: 0, digit: 0 };
const DT = 1 / 60;
const boss = (s: GameState) => s.enemies.find((e) => e.kind === 'jonkler');
const enemy = (kind: EnemyKind, x: number, y: number, hp = ENEMIES[kind].hp): Enemy => ({
  id: 9000 + Math.floor(Math.random() * 1e6), kind, x, y, z: 0, hp, line: '', lineTime: 0, hue: 0, hurt: 0, cooldown: 0, windup: 0,
  enraged: false, stunned: 0,
});

/** Every random roll, seeded or cosmetic, returns `value` while `f` runs. */
function rigged<T>(s: GameState, value: number, f: () => T): T {
  const real = Math.random, streams = { ...s.rng };
  Math.random = () => value;
  for (const name of STREAMS) s.rng[name] = Math.random;
  try { return f(); } finally { Math.random = real; Object.assign(s.rng, streams); }
}

/** Open room, player on the left. Too small for the director to spawn anything. */
function room(mode: ModeKind = 'acceptEdits'): GameState {
  const s = newGame({ mode, seed: 'TEST', reduced: true });
  const walls = Array.from({ length: 81 }, (_, i) => i % 9 === 0 || i % 9 === 8 || i < 9 || i >= 72);
  s.map = { ...s.map, w: 9, h: 9, walls, items: [] };
  s.hazards = newHazards(s.map, []);
  s.pickups = [];
  Object.assign(s.player, { x: 2.5, y: 4.5, angle: 0 });
  return s;
}

/** One ordinary kill, through the real weapon code. */
function kill(s: GameState, kind: EnemyKind = 'haiku') {
  const p = s.player;
  const e = enemy(kind, p.x + Math.cos(p.angle) * 0.6, p.y + Math.sin(p.angle) * 0.6, 1);
  const kills = s.kills;
  s.enemies.unshift(e);
  Object.assign(s, { weapon: 'knife', shotCooldown: 0, raising: 0, reload: null });
  p.hp = p.maxHp;
  update(s, { ...still, fire: true }, DT);
  assert.ok(s.kills > kills, 'the test failed to kill');
  return e;
}

/** Clears everyone but the boss first, so only `kill` scores kills. */
function killsUntilBoss(s: GameState): number {
  for (let n = 0; n <= JONKLER.killsBetween[1]; n++) {
    s.enemies = [];
    for (let i = 0; i < 10 && !boss(s); i++) { s.player.hp = 100; update(s, still, DT); }
    if (boss(s)) return n;
    s.enemies = [];
    kill(s);
    if (boss(s)) return n + 1;
  }
  throw new Error('he never came');
}

test('he comes after the first kill threshold, then within the rarer recurring window', () => {
  for (const mode of MODE_ORDER) {
    const s = newGame({ mode, seed: 'TEST', reduced: true });
    s.sfx.length = 0;
    assert.equal(killsUntilBoss(s), JONKLER.firstKills, mode);
    assert.equal(s.banner?.text, JONKLER_SPAWN);
    assert.equal(s.sfx.filter((n) => n === 'jonkler-spawn').length, 1);
    const e = boss(s)!;
    assert.equal(e.hp, 650 * MODES[mode].enemyHp);
    assert.ok(!isWall(s.map, e.x, e.y) && Math.hypot(e.x - s.player.x, e.y - s.player.y) > COMBAT.spawnDist - 0.5);
    for (let i = 0; i < 3; i++) {
      const n = killsUntilBoss(s);
      assert.ok(n >= JONKLER.killsBetween[0] && n <= JONKLER.killsBetween[1], `${mode}: ${n}`);
    }
  }
  const seen = new Set(Array.from({ length: 5000 }, nextJonkler));
  assert.deepEqual([Math.min(...seen), Math.max(...seen), seen.size], [55, 85, 31]);
});

test('only one lives at a time, and kills made meanwhile do not queue another', () => {
  const s = newGame({ mode: 'acceptEdits', seed: 'TEST', reduced: true });
  killsUntilBoss(s);
  const e = boss(s)!;
  e.stunned = 1e6;
  for (let i = 0; i < 60; i++) {
    s.enemies = [e];
    kill(s);
    assert.equal(s.enemies.filter((q) => q.kind === 'jonkler').length, 1);
  }
  const n = killsUntilBoss(s);
  assert.ok(n >= JONKLER.killsBetween[0], `came back after ${n}`);
});

test('sandbox: spawns on demand, one at a time, never by himself, and leaves no records', () => {
  const s = newGame({ mode: 'bypass', seed: 'TEST', reduced: true, sandbox: true });
  for (let i = 0; i < 60; i++) { s.enemies = []; kill(s); }
  assert.equal(boss(s), undefined);
  s.enemies = [];
  s.sandbox!.pending.push('jonkler', 'jonkler', 'jonkler');
  update(s, still, DT);
  assert.equal(s.enemies.filter((e) => e.kind === 'jonkler').length, 1);
  assert.equal(s.sandbox!.pending.length, 0);
  assert.ok(s.sfx.includes('jonkler-spawn'));
  assert.equal(s.approval, null);

  s.sandbox!.hostile = false;
  for (let i = 0; i < 60 * 20 && boss(s); i++) { // he may stroll into the shredder
    update(s, still, DT);
    assert.ok(!boss(s)?.windup && !s.shots.length, 'passive means passive');
  }
});

/** The state machine alone, with him already warning of `attack`. */
function duel(attack: Jonkler['attack'], x = 6.5) {
  const s = room(), e = enemy('jonkler', x, 4.5), b = newJonkler();
  s.enemies.push(e);
  Object.assign(b, { state: 'windup', attack, left: JONKLER.windup[attack] });
  const log = { hits: 0, summons: 0 };
  const tick = (rate = 1) => updateJonkler(s, e, b, DT, {
    rate, speed: 4.2, sight: true, waypoint: null, canSummon: true,
    summon: () => { log.summons++; }, hurtPlayer: () => { log.hits++; },
  });
  return { s, e, b, log, tick };
}

test('a lunge warns at full length in any mode, hits once, and leaves him open', () => {
  const { e, b, log, tick } = duel('lunge');
  let warned = 0;
  while (b.state === 'windup') { tick(5); warned += DT; assert.equal(e.x, 6.5); }
  assert.ok(warned >= JONKLER.windup.lunge - DT);
  while (b.state === 'lunge') tick();
  assert.equal(log.hits, 1);
  assert.equal(b.state, 'recover');
  const at = e.x;
  let open = 0;
  while (b.state === 'recover') { tick(5); open += DT; }
  assert.ok(open >= JONKLER.recover.lunge - DT && e.x === at && log.hits === 1);
});

test('a lunge can be sidestepped or jumped', () => {
  const side = duel('lunge');
  while (side.b.state !== 'recover') {
    if (side.b.state === 'lunge') side.s.player.y += MOVE.runSpeed * DT; // only reacts once he moves
    side.tick();
  }
  assert.equal(side.log.hits, 0);
  // Through the whole game: a real jump as he launches, with body collision and landing.
  for (const x of [5, 6, 7]) for (const jumps of [true, false]) {
    const s = room();
    s.enemies.push(enemy('jonkler', x, 4.5));
    const e = boss(s)!;
    rigged(s, 0.5, () => {
      for (let i = 0; i < 600 && !(e.windup > 0 && e.aim === 'low'); i++) { Object.assign(e, { x, y: 4.5 }); update(s, still, DT); }
      assert.ok(e.windup > 0, 'no attack came');
      const hop = JONKLER.lunge.speed; // jump when he is about to arrive
      let launched = false;
      for (let i = 0; i < 90; i++) {
        const d = Math.hypot(e.x - s.player.x, e.y - s.player.y);
        launched ||= e.windup > 0 && e.windup < Math.max(DT, 0.2 - (d - 0.7) / hop);
        update(s, { ...still, jump: jumps && launched && i < 60 && s.player.grounded && s.player.z === 0 && e.windup <= 0.2 }, DT);
        if (launched && s.player.grounded && e.windup === 0 && i > 60) break;
      }
    });
    assert.equal(s.player.hp === 100, jumps, `from ${x}, jumps: ${jumps}`);
  }
});

test('a volley is one readable height, and slides or jumps beat all of it', () => {
  for (const aim of ['low', 'high'] as const) {
    const { s, e, b, tick } = duel('volley');
    e.aim = aim;
    while (b.state === 'windup') tick();
    assert.equal(s.shots.length, JONKLER.volley.shots);
    assert.equal(new Set(s.shots.map((q) => q.z)).size, 1);
    s.enemies = [];
    const shots = s.shots;
    const fly = (dodge: object) => {
      Object.assign(s, { shots: shots.map((q) => ({ ...q })) });
      s.player.hp = 100;
      for (let i = 0; i < 60; i++) { Object.assign(s.player, { z: 0, vz: 0, sliding: false }, dodge); s.enemies = []; update(s, still, DT); }
      return 100 - s.player.hp;
    };
    assert.ok(fly({}) > 0, `${aim} missed a sitting target`);
    if (aim === 'low') assert.equal(fly({ z: 0.45, grounded: false }), 0);
    else assert.ok(MOVE.slideHeight < shots[0].z);
  }
});

test('he summons, bursts, strafes and fakes prompts without opening one', () => {
  const summon = duel('summon');
  while (summon.b.state === 'windup') summon.tick();
  assert.equal(summon.log.summons, 1);

  const { s, e, b, tick } = duel('lunge');
  const states = new Set<string>(), attacks = new Set<string>(), sides = new Set<number>();
  let fakes = 0;
  for (let i = 0; i < 60 * 180; i++) {
    const before = e.line;
    tick();
    if (e.line !== before && e.line.startsWith(FAKE_LABEL)) { fakes++; e.line = ''; }
    s.shots = [];
    states.add(b.state);
    sides.add(b.side);
    if (b.state === 'windup') attacks.add(b.attack);
    assert.ok(!isWall(s.map, e.x, e.y));
  }
  assert.deepEqual([...states].sort(), ['burst', 'lunge', 'recover', 'strafe', 'windup']);
  assert.deepEqual([...attacks].sort(), ['lunge', 'summon', 'volley']);
  assert.equal(sides.size, 2);
  assert.ok(fakes > 5);
  assert.equal(s.approval, null);

  // A real prompt silences the fake ones, and is never his.
  s.approval = { enemyId: 1, question: { text: '?', options: ['a', 'b', 'c'] }, left: 9, limit: 9, age: 0 };
  Object.assign(b, { state: 'strafe', fakeIn: 0, nextIn: 99 });
  tick();
  assert.equal(e.line, '');
  const real = room('plan');
  real.enemies.push(enemy('jonkler', 7, 4.5));
  for (let i = 0; i < 60 * 40; i++) {
    real.player.hp = 100;
    real.enemies = real.enemies.filter((q) => q.kind === 'jonkler');
    update(real, still, DT);
    assert.notEqual(real.approval?.enemyId, boss(real)!.id); // his summons may ask, he may not
  }
});

test('no single hit kills from full health in any mode', () => {
  for (const m of MODE_ORDER) assert.ok(ENEMIES.jonkler.damage * MODES[m].enemyDamage * COMBAT.damageCap < COMBAT.playerHp, m);
});

test('defeat pays 5,000, drops health and ammo, and announces itself', () => {
  const s = room();
  kill(s, 'jonkler');
  assert.equal(s.score, 5000);
  assert.equal(s.banner?.text, JONKLER_DEATH);
  const drops = (value: number) => {
    const t = room();
    // Away from the player's feet, so nothing is picked up at once.
    t.enemies.push(enemy('jonkler', 6.5, 4.5, 1));
    t.enemies[0].stunned = 9;
    rigged(t, value, () => update(t, { ...still, fire: true }, DT));
    return t.pickups.map((k) => k.kind).sort();
  };
  assert.deepEqual(drops(0.5), ['ammo', 'ammo', 'tokens', 'tokens']);
  assert.deepEqual(drops(JONKLER.dropDangerous - 0.01), ['ammo', 'ammo', 'dangerous', 'tokens', 'tokens']);
  assert.ok(JONKLER.dropDangerous > COMBAT.dropDangerous * 10);
  // The next ordinary combo banner may not wipe the announcement.
  const again = kill(s);
  assert.ok(!s.enemies.includes(again));
  assert.equal(s.banner?.text, JONKLER_DEATH);
});
