import assert from 'node:assert/strict';
import test from 'node:test';
import { BOSS_STAGES, CHALLENGE_ORDER, challengeSeed, CHALLENGES, invalidate, objectiveTarget } from './challenge.ts';
import { COURSE, ENEMIES, ESCALATE, KNIFE, MODE_ORDER, STEP, WEAPONS } from './config.ts';
import { activatePower, newGame, update } from './game.ts';
import { newHazards } from './hazards.ts';
import { clearPath, computeFlow } from './map.ts';
import { STREAMS, newStreams } from './rng.ts';
import { advance, newClock } from './simulation.ts';
import { ESCALATIONS, nextEscalation } from './survival.ts';
import type { ChallengeKind, Enemy, EnemyKind, Escalation, EscalationKind, GameState, Input, ModeKind } from './types.ts';

const still: Input = {
  forward: 0, strafe: 0, turn: 0, pitch: 0, fire: false, jump: false, slide: false, reload: false, cycle: 0, digit: 0,
};
const start = (challenge: ChallengeKind, mode: ModeKind = 'acceptEdits', seed = challengeSeed(challenge), reduced = true) =>
  newGame({ mode, seed, reduced, challenge });

/** Everything that matters to play: no particles, dialogue, hues or sounds. */
const outcome = (s: GameState) => JSON.stringify([
  s.player, s.enemies.map(({ id, kind, x, y, z, hp, windup, cooldown, aim, enraged }) => [id, kind, x, y, z, hp, windup, cooldown, aim, enraged]),
  s.shots.map(({ x, y, z, vx, vy }) => [x, y, z, vx, vy]),
  s.pickups.filter((k) => k.kind !== 'pirate').map(({ kind, x, y, age }) => [kind, x, y, age]),
  s.arsenal, s.weapon, s.score, s.kills, s.ignored, s.approval?.question.text, s.time, s.challenge, s.event, s.stats, s.over,
]);

/** Walks the corridors to its goal and shoots what it sees. Knows nothing the rules do not allow. */
function bot(s: GameState): Input {
  const p = s.player, w = s.map.w;
  const dist = (o: { x: number; y: number }) => Math.hypot(o.x - p.x, o.y - p.y);
  const [foe] = s.enemies.filter((e) => dist(e) < 9 && clearPath(s.map, p.x, p.y, e.x, e.y)).sort((a, b) => dist(a) - dist(b));
  const goal = objectiveTarget(s) ?? s.enemies.filter((e) => e.required).sort((a, b) => dist(a) - dist(b))[0] ?? s.map.start;
  const flow = new Int32Array(s.map.walls.length);
  computeFlow(s.hazards.nav, flow, Math.floor(goal.y) * w + Math.floor(goal.x));
  const cell = Math.floor(p.y) * w + Math.floor(p.x);
  const next = [cell + 1, cell - 1, cell + w, cell - w].filter((c) => flow[c] >= 0).sort((a, b) => flow[a] - flow[b])[0] ?? cell;
  const to = flow[cell] <= 0 ? goal : { x: (next % w) + 0.5, y: Math.floor(next / w) + 0.5 };
  const wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));
  const face = wrap(Math.atan2((foe ?? to).y - p.y, (foe ?? to).x - p.x) - p.angle);
  const head = Math.atan2(to.y - p.y, to.x - p.x) - p.angle - face;
  const near = foe?.required && dist(foe) < 2.5; // do not run into what has to be shot
  const aim = foe ? Math.atan2(foe.z + ENEMIES[foe.kind].height * 0.7 - p.z - p.eye, Math.max(0.3, dist(foe))) - p.pitch : -p.pitch;
  return {
    ...still, turn: face, pitch: aim, forward: near ? -1 : Math.cos(head), strafe: near ? 0.5 : Math.sin(head),
    fire: !!foe && s.challenge!.ticks % 12 < 6, digit: s.approval && s.approval.age > 0.5 ? 1 : 0,
  };
}

/** Plays to the end and returns the inputs. `safe` keeps the bot alive: these tests are about rules, not its skill. */
function play(s: GameState, safe = true, limit = 240): Input[] {
  const log: Input[] = [];
  while (!s.over && log.length < limit / STEP) {
    if (safe) s.player.hp = s.player.maxHp;
    const input = bot(s);
    log.push(input);
    update(s, input, STEP);
    s.sfx.length = 0;
  }
  return log;
}

test('streams are repeatable, independent and named apart', () => {
  const a = newStreams('X'), b = newStreams('X');
  for (let i = 0; i < 100; i++) a.drops(); // using one must not shift the others
  for (const name of STREAMS) if (name !== 'drops') assert.equal(a[name](), b[name]());
  assert.equal(new Set(STREAMS.map((name) => newStreams('X')[name]())).size, STREAMS.length);
  assert.notEqual(newStreams('X').drops(), newStreams('Y').drops());
});

test('every category can be finished on its own course, with all splits in order', () => {
  for (const kind of CHALLENGE_ORDER) {
    const s = start(kind, 'acceptEdits', challengeSeed(kind, new Date('2026-12-28T23:59:00Z')));
    play(s);
    const c = s.challenge!;
    assert.equal(c.status, 'complete', `${kind}: ${c.progress}/${c.target}`);
    assert.equal(c.invalid, null);
    assert.equal(c.progress, c.target);
    assert.deepEqual(c.splits.map((q) => q.label), c.checkpoints);
    c.splits.forEach((q, i) => assert.ok(q.timeMs > 0 && q.timeMs >= (c.splits[i - 1]?.timeMs ?? 0)));
    assert.equal(c.splits.at(-1)!.timeMs, c.timeMs);
    const { timeMs } = c;
    update(s, still, STEP);
    assert.equal(c.timeMs, timeMs, 'the clock stops at the finish');
  }
});

test('replaying the inputs gives the same run, whatever the cosmetics do', () => {
  for (const kind of CHALLENGE_ORDER) for (const mode of ['acceptEdits', 'plan'] as const) {
    const seed = kind === 'daily' ? 'DAILY-2026-12-28' : challengeSeed(kind);
    const a = start(kind, mode, seed), log = play(a, false, 60);
    const b = start(kind, mode, seed, false); // full effects: far more cosmetic rolls
    log.forEach((input, i) => {
      if (i % 3 === 0) Math.random();
      if (i % 5 === 0) b.sfx.length = 0;
      update(b, input, STEP);
    });
    assert.equal(outcome(b), outcome(a), `${kind} ${mode}`);
  }
});

test('survival replays too, through waves, events and drops', () => {
  const run = (reduced: boolean) => {
    const s = newGame({ mode: 'dontAsk', seed: 'REPLAY', reduced });
    const rand = newStreams('PLAYER').spread;
    let input = still;
    for (let i = 0; i < 90 / STEP; i++) {
      if (i % 40 === 0) input = { ...still, forward: 1, strafe: rand() - 0.5, turn: (rand() - 0.5) * 0.05, fire: rand() < 0.7, jump: rand() < 0.3, knife: rand() < 0.05 };
      s.player.hp = 100;
      update(s, input, STEP);
      s.sfx.length = 0;
    }
    assert.ok(s.kills > 5 && s.level > 4);
    return outcome(s);
  };
  assert.equal(run(true), run(false));
});

test('the frame rate changes neither the outcome nor the time', () => {
  const run = (hz: number) => {
    const s = start('any'), clock = newClock();
    for (let i = 0; i < hz * 4; i++) {
      const second = Math.floor(i / hz), first = i % hz === 0;
      advance(s, clock, { ...still, forward: 1, turn: first ? 0.7 : 0, fire: second % 2 === 0, jump: second === 2, inspect: first }, 1 / hz);
    }
    assert.equal(s.challenge!.ticks, 4 / STEP);
    return outcome(s);
  };
  const base = run(60);
  for (const hz of [30, 120, 240]) assert.equal(run(hz), base, `${hz} Hz`);
});

test('frames shorter than a step lose no look or key presses', () => {
  const s = start('any'), clock = newClock(), angle = s.player.angle;
  advance(s, clock, { ...still, turn: 0.1, fire: true, inspect: true }, STEP / 4);
  assert.equal(s.challenge!.ticks, 0);
  advance(s, clock, { ...still, turn: 0.2 }, STEP);
  assert.equal(s.challenge!.ticks, 1);
  assert.ok(Math.abs(s.player.angle - angle - 0.3) < 1e-9);
  assert.equal(s.inspect, 1);
  assert.equal(s.arsenal.pistol!.mag, WEAPONS.pistol.mag);
});

test('the clock waits for the first move but not for looking, and counts simulation time', () => {
  const s = start('any'), before = s.enemies.map((e) => e.x);
  for (let i = 0; i < 240; i++) update(s, { ...still, turn: 0.01 }, STEP);
  assert.equal(s.challenge!.status, 'ready');
  assert.equal(s.challenge!.timeMs + s.time, 0);
  assert.deepEqual(s.enemies.map((e) => e.x), before);
  update(s, { ...still, strafe: 1 }, STEP);
  assert.equal(s.challenge!.status, 'running');
  for (let i = 1; i < 60; i++) update(s, still, STEP);
  assert.equal(s.challenge!.timeMs, 250);
});

test('death fails the attempt', () => {
  const s = start('any');
  update(s, { ...still, forward: 1 }, STEP);
  s.player.hp = 0;
  update(s, still, STEP);
  assert.ok(s.over && s.deathLine);
  assert.equal(s.challenge!.status, 'failed');
});

test('debug tools and odd time steps invalidate; ordinary power-ups and sandboxes do not leak in', () => {
  const debug = start('any');
  activatePower(debug, 'dangerous');
  assert.equal(debug.challenge!.invalid, 'debug power-up');
  invalidate(debug, 'later');
  assert.equal(debug.challenge!.invalid, 'debug power-up', 'the first reason sticks');

  const uneven = start('any');
  update(uneven, { ...still, forward: 1 }, 1 / 60);
  assert.ok(uneven.challenge!.invalid);

  const fair = start('any');
  fair.pickups.push({ kind: 'sudo', x: fair.player.x, y: fair.player.y, age: 0, fixed: false });
  update(fair, { ...still, forward: 1 }, STEP);
  assert.equal(fair.powers.length, 1);
  assert.equal(fair.challenge!.invalid, null);

  assert.equal(newGame({ mode: 'bypass', seed: 'A', reduced: true, challenge: 'any', sandbox: true }).challenge, null);
  assert.equal(newGame({ mode: 'bypass', seed: 'A', reduced: true }).challenge, null);
});

test('100 seeds: the exit, every token and every required subagent can be walked to with all hazards shut', () => {
  for (let i = 0; i < 100; i++) for (const kind of ['purge', 'tokens', 'jonkler'] as const) {
    const s = start(kind, 'default', `COURSE-${i}`), { w } = s.map, c = s.challenge!;
    const grid = { ...s.map, walls: [...s.hazards.nav.walls] };
    for (const q of s.hazards.slabs) for (let y = q.y; y < q.y + q.h; y++) grid.walls.fill(true, y * w + q.x, y * w + q.x + q.w);
    const flow = new Int32Array(grid.walls.length);
    computeFlow(grid, flow, Math.floor(s.map.start.y) * w + Math.floor(s.map.start.x));
    const steps = (o: { x: number; y: number }) => flow[Math.floor(o.y) * w + Math.floor(o.x)];
    for (const o of [...s.enemies, ...s.pickups, ...(c.exit ? [c.exit] : [])]) assert.ok(steps(o) >= 0, `${kind} ${s.map.seed}`);
    for (const e of s.enemies) assert.ok(steps(e) >= COURSE.spawnSteps);
    if (c.exit) assert.ok(steps(c.exit) >= 18, `${s.map.seed}: exit ${steps(c.exit)} steps away`);
    if (kind === 'purge') assert.equal(s.enemies.filter((e) => e.required).length, c.target);
    if (kind === 'tokens') assert.equal(s.pickups.filter((k) => k.objective).length, COURSE.tokens.placed);
    if (kind === 'jonkler') assert.deepEqual(s.enemies.filter((e) => e.required).map((e) => e.kind), ['jonkler']);
  }
});

test('fixed courses have a slide shortcut; the daily follows the UTC date and not the mode', () => {
  for (const kind of CHALLENGE_ORDER) if (kind !== 'daily')
    assert.ok(start(kind).hazards.slabs.some((q) => q.kind === 'low'), `${CHALLENGES[kind].seed} has none`);
  assert.equal(challengeSeed('daily', new Date('2026-12-28T23:30:00-05:00')), 'DAILY-2026-12-29');
  assert.equal(start('daily').map.seed, challengeSeed('daily'), 'the whole date survives normalizing');
  const days = Array.from({ length: 40 }, (_, i) => challengeSeed('daily', new Date(Date.UTC(2027, 0, 1 + i))));
  const objectives = days.map((seed) => new Set(MODE_ORDER.map((mode) => start('daily', mode, seed).challenge!.objective)));
  assert.ok(objectives.every((q) => q.size === 1));
  assert.equal(new Set(objectives.map((q) => [...q][0])).size, 5);
});

test('the exit stays shut until the objective is met; the compass does not give the Jonkler away', () => {
  const s = start('purge'), c = s.challenge!;
  update(s, { ...still, forward: 1 }, STEP);
  Object.assign(s.player, { x: c.exit!.x, y: c.exit!.y });
  update(s, still, STEP);
  assert.equal(c.status, 'running');
  assert.ok(objectiveTarget(s) !== c.exit);
  s.enemies = [];
  update(s, still, STEP);
  assert.equal(c.status, 'complete');

  const hunt = start('jonkler');
  assert.equal(objectiveTarget(hunt), null);
  hunt.enemies.find((e) => e.kind === 'jonkler')!.asleep = false;
  assert.ok(objectiveTarget(hunt));
});

test('boss rush sends each stage only after the last one is gone', () => {
  const s = start('boss'), seen: string[][] = [];
  update(s, { ...still, inspect: true }, STEP);
  for (let i = 0; i < 40 / STEP && !s.over; i++) {
    s.player.hp = 100;
    update(s, still, STEP);
    const alive = s.enemies.filter((e) => e.required).map((e) => e.kind);
    if (alive.length === BOSS_STAGES[s.challenge!.progress]?.length) { seen.push(alive); s.enemies = []; }
  }
  assert.deepEqual(seen, BOSS_STAGES);
  assert.equal(s.challenge!.status, 'complete');
});

// ---------- combat and survival ----------

/** Open 11x11 room, too small for the director. */
function room(mode: ModeKind = 'acceptEdits'): GameState {
  const s = newGame({ mode, seed: 'TEST', reduced: true }), n = 11;
  s.map = { ...s.map, w: n, h: n, items: [], walls: Array.from({ length: n * n }, (_, i) => i < n || i >= n * (n - 1) || i % n === 0 || i % n === n - 1) };
  s.hazards = newHazards(s.map, []);
  s.pickups = [];
  Object.assign(s.player, { x: 2.5, y: 5.5, angle: 0 });
  return s;
}
let ids = 5000;
const add = (s: GameState, kind: EnemyKind, x: number, y: number, extra = {}) => {
  const e: Enemy = { id: ids++, kind, x, y, z: 0, hp: ENEMIES[kind].hp, line: '', lineTime: 0, hue: 0, hurt: 0, cooldown: 0, windup: 0, enraged: false, stunned: 0, ...extra };
  s.enemies.push(e);
  return e;
};
const run = (s: GameState, seconds: number, input = still) => { for (let i = 0; i < Math.round(seconds / STEP); i++) update(s, input, STEP); };

test('attack timing starts at zero and carries the real delay, whatever the power-up', () => {
  for (const [power, factor] of [[null, 1], ['fastmode', 0.55], ['dangerous', 0.5]] as const) {
    for (const weapon of ['knife', 'pistol'] as const) {
      const s = room();
      s.weapon = weapon;
      if (power) activatePower(s, power);
      update(s, { ...still, fire: true }, STEP);
      assert.deepEqual(s.attack, { age: 0, total: (weapon === 'knife' ? KNIFE.delay : WEAPONS.pistol.delay) * factor, count: 1 });
      run(s, s.attack!.total + 2 * STEP);
      assert.equal(s.shotCooldown, 0);
      assert.ok(s.attack!.age >= s.attack!.total);
      update(s, { ...still, fire: true }, STEP);
      assert.equal(s.attack!.count, 2);
      assert.equal(s.attack!.age, 0);
      update(s, { ...still, knife: true }, STEP);
      assert.equal(s.attack, null);
    }
  }
});

test('an Opus slam is announced, and jumping or distance beats it', () => {
  const slam = (x: number, z: number) => {
    const s = room();
    const e = add(s, 'opus', x, 5.5);
    let warned = 0;
    for (let i = 0; i < 8 / STEP && !s.sfx.includes('compactor-slam'); i++) {
      if (e.windup > 0) { warned += STEP; assert.equal(e.aim, 'low'); }
      Object.assign(s.player, { x: e.windup > 0 && x > 6 ? 1.5 : 2.5, z, vz: 0, grounded: z === 0 });
      e.x = x;
      update(s, still, STEP);
    }
    assert.ok(warned > 0.6, 'no warning');
    return 100 - s.player.hp;
  };
  assert.ok(slam(5, 0) > 0);
  assert.equal(slam(5, 0.45), 0);
});

test('hits interrupt a Haiku and make a Sonnet hop aside', () => {
  const s = room();
  const haiku = add(s, 'haiku', 6.5, 5.5, { hp: 500, windup: 0.3 });
  update(s, { ...still, fire: true }, STEP);
  assert.ok(haiku.hp < 500 && haiku.windup === 0);
  assert.equal(s.stats.shots, 1);
  assert.equal(s.stats.hits, 1);
  assert.ok(s.hitMarker);

  const t = room(), sonnet = add(t, 'sonnet', 6.5, 5.5, { hp: 500, cooldown: 9 });
  update(t, { ...still, fire: true }, STEP);
  run(t, 0.15);
  assert.ok(Math.abs(sonnet.y - 5.5) > 0.25);
});

test('a fast knife run hits harder, and slide kills pay two boosts', () => {
  const stab = (speed: number) => {
    const s = room();
    s.weapon = 'knife';
    s.player.vx = speed * 4.6;
    const e = add(s, 'opus', 3.4, 5.5, { stunned: 9 });
    update(s, { ...still, fire: true, jump: true }, STEP);
    return ENEMIES.opus.hp - e.hp;
  };
  assert.equal(stab(0), KNIFE.damage);
  assert.ok(stab(1.7) > KNIFE.damage * 1.3 && stab(1.7) < KNIFE.damage * (1 + KNIFE.momentum));
  const kill = (sliding: boolean) => {
    const s = room();
    if (sliding) s.player.vx = 5;
    add(s, 'haiku', 6.5, 5.5, { hp: 1, stunned: 9 });
    update(s, { ...still, fire: true, slide: sliding }, STEP);
    assert.equal(s.kills, 1);
    return s.boosts.length;
  };
  assert.deepEqual([kill(false), kill(true)], [1, 2]);
});

/** A survival game with `kind` already past its warning. */
function during(kind: EscalationKind, s = room()): GameState {
  const { label, hint } = ESCALATIONS[kind];
  s.event = { kind, label, hint, phase: 'warning', left: STEP / 2, total: ESCALATE.warning } satisfies Escalation;
  update(s, still, STEP);
  return s;
}

test('escalations come in a shuffled bag, warn first, and end', () => {
  const rand = newStreams('BAG').hazards, bag: EscalationKind[] = [];
  const kinds = Array.from({ length: 8 }, () => nextEscalation(bag, rand, true).kind);
  assert.equal(new Set(kinds).size, 8);
  bag.length = 0;
  assert.ok(Array.from({ length: 7 }, () => nextEscalation(bag, rand, false).kind).every((k) => k !== 'compaction'));

  const s = newGame({ mode: 'bypass', seed: 'EVENTS', reduced: true }), seen: string[] = [];
  for (let i = 0; i < 400 / STEP; i++) {
    s.player.hp = 100;
    update(s, still, STEP);
    s.sfx.length = 0;
    if (s.event && seen.at(-1) !== `${s.event.kind} ${s.event.phase}`) seen.push(`${s.event.kind} ${s.event.phase}`);
  }
  assert.ok(seen.length >= 8, seen.join());
  seen.forEach((name, i) => assert.ok(name.endsWith(i % 2 ? 'active' : 'warning'), seen.join()));
});

test('each escalation changes the rules it says it does', () => {
  const kill = (s: GameState, kind: EnemyKind, melee = false) => {
    s.enemies = s.enemies.filter((e) => e.required);
    Object.assign(s, { weapon: melee ? 'knife' : 'pistol', shotCooldown: 0, raising: 0, multiplier: 1, comboTime: 0 });
    add(s, kind, 3.3, 5.5, { hp: 1, stunned: 9 });
    const score = s.score;
    update(s, { ...still, fire: true }, STEP);
    update(s, still, STEP);
    return s.score - score;
  };
  assert.equal(kill(during('overflow'), 'haiku'), ENEMIES.haiku.value * ESCALATE.overflow.score);

  const throttled = during('rateLimit');
  update(throttled, { ...still, fire: true }, STEP);
  assert.equal(throttled.attack!.total, WEAPONS.pistol.delay * ESCALATE.rateLimit.fireDelay);

  for (const melee of [true, false]) {
    const s = during('tokenShortage');
    for (let i = 0; i < 30; i++) kill(s, 'opus', melee);
    assert.equal(s.pickups.some((k) => k.kind !== 'pirate') || s.arsenal.pistol!.reserve > WEAPONS.pistol.reserve, melee);
  }

  const loop = during('toolLoop');
  kill(loop, 'sonnet');
  assert.deepEqual(loop.enemies.map((e) => e.kind), ['haiku']);

  const reset = room();
  reset.arsenal.pistol!.mag = 1;
  reset.player.hp = 50;
  during('usageReset', reset);
  assert.equal(reset.arsenal.pistol!.mag, WEAPONS.pistol.mag);
  assert.equal(reset.player.hp, 50 + ESCALATE.reset.heal);

  const real = () => newGame({ mode: 'acceptEdits', seed: 'EVENTS', reduced: true });
  const swarm = during('agentSwarm', real());
  assert.ok(swarm.enemies.filter((e) => e.kind === 'haiku' && e.hp === ENEMIES.haiku.hp * ESCALATE.swarm.hp).length >= 5);
  const press = during('compaction', real());
  assert.ok(press.hazards.slabs.some((q) => q.kind === 'compactor'));
  assert.ok(press.hazards.slabs.every((q) => q.kind === 'low' || q.state !== 'open'));

  for (const both of [true, false]) {
    const s = during('mergeConflict', real());
    const branches = s.enemies.filter((e) => e.kind === 'sonnet').slice(-2);
    assert.equal(branches.length, 2);
    s.enemies = both ? [] : [branches[1]];
    for (let i = 0; i < (ESCALATE.mergeConflict.window + 0.1) / STEP; i++) { s.player.hp = 100; branches[1].stunned = 9; update(s, still, STEP); }
    assert.equal(s.event, null);
    assert.equal(branches[1].enraged, !both);
    assert.equal(s.score > 0, both);
  }
});
