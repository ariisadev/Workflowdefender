import { newPrompts, updateApprovals } from './approvals.ts';
import { newHazards } from './hazards.ts';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { activatePower, DANGER_SPEED_MUL, newGame, update } from './game.ts';
import { isWall } from './map.ts';
import { COMBAT, ENEMIES, MODES, MODE_ORDER, WEAPONS } from './config.ts';
import type { Enemy, EnemyKind, GameState, Input, ModeKind, WeaponKind } from './types.ts';

const still: Input = {
  forward: 0, strafe: 0, turn: 0, pitch: 0, fire: false, jump: false, slide: false, reload: false, cycle: 0, digit: 0,
};
const fire: Input = { ...still, fire: true };
const DT = 1 / 60;

const game = (mode: ModeKind = 'acceptEdits') => newGame({ mode, seed: 'TEST', reduced: false });
const run = (s: GameState, seconds: number, input: Input = still) => {
  for (let i = 0; i < Math.round(seconds / DT); i++) update(s, input, DT);
};
/** Click once, after whatever delay the last shot left. */
const click = (s: GameState) => { run(s, 1); update(s, fire, DT); };

/** 9x9 open room with the player on the left. Too small for anything to spawn. */
function room(): GameState {
  const s = game();
  const walls = Array.from({ length: 81 }, (_, i) => i % 9 === 0 || i % 9 === 8 || i < 9 || i >= 72);
  s.map = { ...s.map, w: 9, h: 9, walls, items: [] };
  s.hazards = newHazards(s.map, []);
  s.pickups = [];
  Object.assign(s.player, { x: 2.5, y: 4.5, angle: 0 });
  return s;
}
let ids = 1000;
const enemy = (kind: EnemyKind, x: number, y: number, hp = ENEMIES[kind].hp): Enemy => ({
  id: ids++, kind, x, y, z: 0, hp, line: '', lineTime: 0, hue: 0, hurt: 0, cooldown: 0, windup: 0,
  enraged: false, stunned: 0,
});
/** Stands still, so aim tests do not depend on enemy movement. */
const dummy = (kind: EnemyKind, x: number, y: number, hp?: number) => ({ ...enemy(kind, x, y, hp), stunned: 999 });
const give = (s: GameState, kind: WeaponKind, mag = WEAPONS[kind].mag, reserve = WEAPONS[kind].reserve) => {
  s.arsenal[kind] = { mag, reserve };
  s.weapon = kind;
};
const ask = (s: GameState, e: Enemy, left = 10) => {
  s.approval = { enemyId: e.id, question: { text: '?', options: ['a', 'b', 'no'] }, left, limit: 10, age: 0 };
};

function checkSane(s: GameState) {
  for (const o of [s.player, ...s.enemies, ...s.shots]) {
    assert.ok([o.x, o.y, o.z].every(Number.isFinite), 'position is not finite');
    assert.ok(!isWall(s.map, o.x, o.y), `inside a wall at ${o.x},${o.y}`);
  }
}

test('five minutes of random play in every mode: nobody in walls, nothing NaN', () => {
  for (const mode of MODE_ORDER) {
    const s = game(mode);
    let input = still, fastest = 0;
    for (let i = 0; i < 60 * 300; i++) {
      if (i % 20 === 0) {
        input = {
          forward: Math.random() < 0.7 ? 1 : -1, strafe: Math.floor(Math.random() * 3) - 1,
          turn: (Math.random() - 0.5) * 0.2, pitch: (Math.random() - 0.5) * 0.02,
          fire: Math.random() < 0.6, jump: Math.random() < 0.4, slide: Math.random() < 0.2,
          reload: Math.random() < 0.05, cycle: Math.random() < 0.05 ? 1 : 0,
          digit: Math.random() < 0.05 ? 1 + Math.floor(Math.random() * 4) : 0,
          use: Math.random() < 0.3, drop: Math.random() < 0.02, inspect: Math.random() < 0.02, knife: Math.random() < 0.03,
        };
      }
      s.player.hp = 100; // stay alive, so the late game gets exercised
      if (i % 1800 === 900) activatePower(s, 'dangerous');
      if (i % 2400 === 0) give(s, i % 4800 ? 'shotgun' : 'machinegun');
      update(s, input, i % 97 === 0 ? 1 : DT);
      s.sfx.length = 0;
      checkSane(s);
      fastest = Math.max(fastest, s.player.speedMul);
      assert.ok(s.particles.length <= 500 && s.enemies.length <= 30 && s.shots.length <= COMBAT.maxShots);
      assert.ok([s.score, s.player.speed, s.player.pitch, s.time].every(Number.isFinite));
      for (const a of Object.values(s.arsenal)) assert.ok(a.mag >= 0 && a.reserve >= 0 && Number.isInteger(a.mag));
    }
    assert.equal(fastest, DANGER_SPEED_MUL);
  }
});

test('an idle player dies quickly', () => {
  for (const mode of MODE_ORDER) {
    for (let i = 0; i < 4; i++) {
      const s = newGame({ mode, seed: `IDLE-${i}`, reduced: false });
      while (!s.over && s.time < 90) update(s, still, DT);
      assert.ok(s.over && s.time < (mode === 'bypass' ? 60 : 40), `${mode}: survived ${s.time.toFixed(1)}s`);
      assert.ok(s.deathLine);
    }
  }
});

test('enemies spawn far from the player', () => {
  for (const mode of MODE_ORDER) {
    const s = game(mode), seen = new Set<number>();
    for (let i = 0; i < 60 * 14; i++) {
      s.player.hp = 100;
      update(s, still, DT);
      for (const e of s.enemies) {
        if (seen.has(e.id)) continue;
        seen.add(e.id);
        assert.ok(Math.hypot(e.x - s.player.x, e.y - s.player.y) > COMBAT.spawnDist - 0.5);
      }
    }
    assert.ok(seen.size > 2);
  }
});

test('random firing, reloading and switching never creates or loses ammo', () => {
  const s = room(), kinds: WeaponKind[] = ['pistol', 'shotgun', 'smg', 'revolver'];
  for (const k of kinds) give(s, k, WEAPONS[k].mag, 400);
  const fired: Record<string, number> = {};
  for (let i = 0; i < 60 * 60; i++) {
    update(s, {
      ...still, fire: Math.random() < 0.5, reload: Math.random() < 0.03,
      cycle: Math.random() < 0.02 ? 1 : 0,
    }, DT);
    for (const n of s.sfx) if (n.startsWith('fire-')) fired[n.slice(5)] = (fired[n.slice(5)] ?? 0) + 1;
    s.sfx.length = 0;
  }
  for (const k of kinds) {
    assert.ok(fired[k] > 0, `${k} never fired`);
    assert.equal(s.arsenal[k]!.mag + s.arsenal[k]!.reserve + fired[k], WEAPONS[k].mag + 400, k);
  }
});

test('reload completes; switching cancels it; empty auto-reloads', () => {
  const s = room();
  give(s, 'pistol', 2, 20);
  update(s, { ...still, reload: true }, DT);
  assert.ok(s.reload && s.sfx.includes('reload'));
  run(s, 1.2);
  assert.deepEqual(s.arsenal.pistol, { mag: 12, reserve: 10 });
  assert.ok(s.sfx.includes('reloaded'));
  s.arsenal.smg = { mag: 1, reserve: 9 };
  s.arsenal.pistol!.mag = 5;
  update(s, { ...still, reload: true }, DT);
  update(s, { ...still, cycle: -1 }, DT); // wheel order: primary, secondary, knife
  assert.equal(s.weapon, 'smg');
  assert.equal(s.reload, null);
  assert.equal(s.arsenal.pistol!.mag, 5);
  run(s, 1, fire);
  assert.ok(s.reload, 'firing an empty gun starts a reload');
});

test('the shotgun loads shell by shell and firing interrupts', () => {
  const s = room();
  give(s, 'shotgun', 1, 5);
  update(s, { ...still, reload: true }, DT);
  run(s, 0.5);
  assert.equal(s.arsenal.shotgun!.mag, 2);
  assert.ok(s.reload);
  update(s, fire, DT);
  assert.equal(s.reload, null);
  assert.deepEqual(s.arsenal.shotgun, { mag: 1, reserve: 4 });
  update(s, { ...still, reload: true }, DT);
  run(s, 3);
  assert.deepEqual(s.arsenal.shotgun, { mag: 5, reserve: 0 });
  assert.equal(s.reload, null);
});

test('a click just before the gun is ready is not dropped', () => {
  const s = room();
  update(s, fire, DT);
  run(s, 0.05);
  update(s, fire, DT);
  run(s, 0.2);
  assert.equal(s.arsenal.pistol!.mag, 10);
});

test('the machine gun falls back to the previous weapon and is removed', () => {
  const s = room();
  give(s, 'smg');
  give(s, 'machinegun', 3, 0);
  s.previousWeapon = 'smg';
  run(s, 1, fire);
  assert.equal(s.weapon, 'smg');
  assert.equal(s.arsenal.machinegun, undefined);
});

test('no softlock: an empty pistol gets emergency rounds', () => {
  const s = room();
  give(s, 'pistol', 0, 0);
  run(s, 10);
  assert.equal(s.arsenal.pistol!.mag, COMBAT.emergencyRounds);
  click(s);
  assert.equal(s.arsenal.pistol!.mag, COMBAT.emergencyRounds - 1);
});

test('aim uses pitch, jump height and the head', () => {
  const shot = (pitch: number, z = 0) => {
    const s = room();
    s.enemies.push(dummy('sonnet', 6, 4.5));
    Object.assign(s.player, { pitch, z, grounded: z === 0 });
    update(s, fire, DT);
    return { damage: Math.round(ENEMIES.sonnet.hp - (s.enemies[0]?.hp ?? 0)), sfx: s.sfx };
  };
  const head = Math.round(WEAPONS.pistol.damage * WEAPONS.pistol.crit);
  assert.equal(shot(0.03).damage, head);
  assert.ok(shot(0.03).sfx.includes('crit'));
  assert.equal(shot(-0.09).damage, WEAPONS.pistol.damage);
  assert.equal(shot(0.3).damage, 0, 'over its head');
  assert.equal(shot(-0.5).damage, 0, 'into the floor');
  assert.equal(shot(0, 0.6).damage, 0, 'level shot from a jump');
  assert.equal(shot(-0.23, 0.6).damage, WEAPONS.pistol.damage);
});

test('walls block shots and the revolver pierces', () => {
  const s = room();
  for (const y of [3, 4, 5]) s.map.walls[y * 9 + 4] = true;
  s.enemies.push(dummy('haiku', 6.5, 4.5));
  update(s, fire, DT);
  assert.equal(s.enemies.length, 1);

  const t = room();
  give(t, 'revolver');
  t.enemies.push(dummy('haiku', 4.5, 4.5), dummy('haiku', 5.5, 4.5), dummy('haiku', 6.5, 4.5), dummy('haiku', 7.3, 4.5));
  update(t, fire, DT);
  assert.equal(t.enemies.length, 1);
  assert.equal(t.kills, 3);
});

test('a kill scores and boosts; the combo decays one step at a time', () => {
  const s = room();
  s.enemies.push(dummy('haiku', 6, 4.5));
  update(s, fire, DT);
  assert.equal(s.score, ENEMIES.haiku.value);
  assert.ok(s.particles.length >= 50 && s.popups[0].text === '+100');
  run(s, 0.3);
  assert.ok(s.player.speedMul > 1 && s.player.speedMul <= COMBAT.maxSpeedMul);
  Object.assign(s, { multiplier: 4, comboTime: 0.01 });
  update(s, still, DT);
  assert.equal(s.multiplier, 3);
  assert.ok(s.comboTime > 1);
  run(s, 3);
  assert.equal(s.multiplier, 1);
});

test('answering a prompt pays; digits never switch weapons around it', () => {
  const s = room();
  give(s, 'smg');
  s.weapon = 'pistol';
  const e = enemy('sonnet', 7, 4.5);
  e.stunned = 0;
  s.enemies.push(e);
  for (let i = 0; i < 60 * 80 && !s.approval; i++) {
    s.player.hp = 100;
    update(s, still, DT);
  }
  assert.ok(s.approval && s.sfx.includes('ask'));
  update(s, { ...still, digit: 3 }, DT);
  assert.ok(s.approval, 'a key held as the prompt opens is ignored');
  assert.equal(s.weapon, 'pistol');
  run(s, 0.5);
  const score = s.score, reserve = s.arsenal.pistol!.reserve;
  update(s, { ...still, digit: 1 }, DT);
  assert.equal(s.approval, null);
  assert.ok(s.score > score && s.arsenal.pistol!.reserve > reserve && s.sfx.includes('answer'));
  assert.equal(e.enraged, false);
  update(s, { ...still, digit: 3 }, DT);
  assert.equal(s.weapon, 'pistol', 'switched right after answering');
  run(s, 0.5);
  update(s, { ...still, digit: 1 }, DT);
  assert.equal(s.weapon, 'smg');
});

test('an ignored prompt enrages a killable enemy; killing the requester is free', () => {
  const s = room();
  const e = dummy('sonnet', 6, 4.5);
  s.enemies.push(e);
  ask(s, e, 2.5);
  run(s, 2.6);
  assert.ok(e.enraged && e.hp > ENEMIES.sonnet.hp && s.ignored === 1 && s.approval === null);
  assert.ok(s.sfx.includes('askwarn') && s.sfx.includes('enrage'));
  for (let i = 0; i < 8 && s.enemies.length; i++) click(s);
  assert.equal(s.enemies.length, 0);

  const other = dummy('haiku', 6, 4.5);
  s.enemies.push(other);
  ask(s, other);
  click(s);
  assert.equal(s.approval, null);
  assert.equal(s.ignored, 1);
});

test('dangerous: invulnerable, free ammo, 5x score, prompts frozen, then normal', () => {
  const s = room();
  const far = dummy('haiku', 7.3, 1.5);
  s.enemies.push(far);
  ask(s, far, 5);
  activatePower(s, 'dangerous');
  assert.equal(s.banner?.text, 'PERMISSION CHECKS DISABLED');
  assert.ok(s.surge && s.sfx.includes('dangerous'));
  for (let i = 0; i < 3; i++) s.enemies.push(enemy('opus', 3, 4.5));
  update(s, still, DT);
  assert.equal(s.popups.length, 0);
  run(s, 1);
  assert.equal(s.enemies.length, 4);
  assert.equal(s.player.hp, 100);
  assert.equal(s.approval?.left, 5);
  run(s, 1, fire);
  assert.equal(s.arsenal.pistol!.mag, WEAPONS.pistol.mag);
  assert.equal(s.popups[0]?.text, '+2500');
  run(s, 15);
  assert.equal(s.powers.length, 0);
  assert.ok(s.player.speedMul <= COMBAT.maxSpeedMul);
});

test('melee and shots can be jumped', () => {
  const hit = (z: number) => {
    const s = room();
    s.enemies.push(dummy('haiku', 7, 1.5));
    s.shots.push({ x: 3.2, y: 4.5, z: 0.3, vx: -6, vy: 0, vz: 0, age: 0, damage: 10, hue: 0 });
    for (let i = 0; i < 12; i++) {
      Object.assign(s.player, { z, vz: 0, grounded: z === 0 });
      update(s, still, DT);
    }
    return s.player.hp < 100;
  };
  assert.ok(hit(0));
  assert.ok(!hit(0.45));
});

test('Pirate Token pickup announces discovery and queues its sound', () => {
  const s = room();
  s.pickups.push({ kind: 'pirate', x: s.player.x, y: s.player.y, age: 0, fixed: false });
  update(s, still, DT);
  assert.equal(s.pickups.some((item) => item.kind === 'pirate'), false);
  assert.equal(s.banner?.text, 'ARRR, YOUR TOKENS BE MINE.');
  assert.ok(s.sfx.includes('pirate'));
});

/** One blast, stationary targets, standing still. */
function blast(targets: Enemy[], mode: ModeKind = 'acceptEdits') {
  const s = room();
  s.mode = mode;
  give(s, 'shotgun');
  s.enemies.push(...targets);
  update(s, fire, DT);
  return s;
}

test('a point-blank blast purges a haiku or sonnet in every mode, even enraged, but not an opus', () => {
  for (const mode of MODE_ORDER) {
    for (let i = 0; i < 25; i++) {
      for (const kind of ['haiku', 'sonnet'] as const) {
        const s = blast([dummy(kind, 3.5, 4.5, ENEMIES[kind].hp * 1.25 * 1.6)], mode);
        assert.equal(s.enemies.length, 0, `${kind} ${mode}`);
        assert.equal(s.corpses.length, 1);
      }
      const opus = blast([dummy('opus', 3.5, 4.5)], mode).enemies[0];
      assert.ok(opus && opus.hp < ENEMIES.opus.hp * 0.4, 'opus takes a heavy hit and survives');
    }
  }
});

test('shotgun damage falls off hard with distance', () => {
  const dealt = (x: number) => {
    const s = room(); // one seeded stream, twenty different patterns
    s.enemies.push(dummy('opus', x, 4.5, 1e6));
    for (let i = 0; i < 20; i++) {
      give(s, 'shotgun');
      click(s);
      run(s, 0.5);
      Object.assign(s.enemies[0], { x, y: 4.5 });
      s.player.pitch = 0;
    }
    const total = 1e6 - s.enemies[0].hp;
    return total / 20;
  };
  assert.ok(dealt(7.5) < dealt(5.5) && dealt(5.5) < dealt(3.5));
  assert.ok(dealt(7.5) < dealt(3.5) * 0.5);
});

test('one blast through two subagents pays a multi-kill bonus, and the corpses fly and expire', () => {
  const one = blast([dummy('haiku', 3.5, 4.5)]);
  const two = blast([dummy('haiku', 3.5, 4.5), dummy('haiku', 4.2, 4.5)]);
  assert.equal(two.enemies.length, 0);
  assert.equal(two.blast?.kills, 2);
  assert.ok(two.sfx.includes('multikill') && !one.sfx.includes('multikill'));
  assert.ok(two.score > one.score * 3, 'combo and bonus');
  const [c] = two.corpses, x = c.x;
  run(two, 0.3);
  assert.ok(c.x > x, 'thrown away from the player');
  run(two, 1);
  assert.equal(two.corpses.length, 0);
  assert.equal(two.blast, null);
});

test('inspect clears a buffered shot, suppresses a held attack, and yields to a fresh press', () => {
  const s = room();
  const mag = s.arsenal.pistol!.mag;
  s.shotCooldown = DT * 2;
  update(s, fire, DT);
  update(s, { ...fire, inspect: true }, DT);
  update(s, fire, DT);
  assert.equal(s.arsenal.pistol!.mag, mag);
  assert.ok(s.inspect > 0);
  update(s, still, DT);
  update(s, fire, DT);
  assert.equal(s.inspect, 0);
  assert.equal(s.arsenal.pistol!.mag, mag - 1);
});

test('approval pop-ups use a seeded deadline between 1.5 and 2.5 seconds', () => {
  for (const roll of [0, 0.5, 0.99]) {
    const s = room(), p = newPrompts(s);
    s.rng.prompts = () => roll;
    s.enemies.push({ ...dummy('haiku', 4, 4), stunned: 0 });
    p.nextIn = 0;
    updateApprovals(s, p, 0, DT, false);
    const limit = 1.5 + roll;
    assert.equal(s.approval?.left, limit);
    updateApprovals(s, p, 0, limit - 0.01, false);
    assert.ok(s.approval);
    updateApprovals(s, p, 0, 0.02, false);
    assert.equal(s.approval, null);
    assert.equal(s.enemies[0].enraged, true);
  }
});

test('ordinary survival waves can spawn red enemies without a missed prompt', () => {
  const s = game('bypass');
  s.rng.encounters = () => 0;
  run(s, 1);
  assert.ok(s.enemies.some((enemy) => enemy.enraged));
  assert.equal(s.ignored, 0);
});

test('prompt option two heals and option three spawns an enraged responder', () => {
  const s = room(), requester = enemy('haiku', 4, 4), mad = enemy('sonnet', 5, 4);
  s.enemies.push(requester);
  const p = newPrompts(s);
  s.player.hp = 50;
  for (const choice of [2, 3]) {
    p.nextIn = 0;
    updateApprovals(s, p, 0, DT, false);
    updateApprovals(s, p, choice, 0.5, false, () => { s.enemies.push(mad); return mad; });
  }
  assert.equal(s.player.hp, 60);
  assert.equal(mad.enraged, true);
  assert.equal(requester.enraged, false);
  assert.equal(s.ignored, 0);
});

test('level ten introduces one full agent in survival', () => {
  const s = game('unrestricted');
  s.time = MODES.unrestricted.levelTime * 9;
  run(s, 1);
  assert.equal(s.level, 10);
  assert.equal(s.enemies.filter((enemy) => enemy.kind === 'agent').length, 1);
  s.enemies = s.enemies.filter((enemy) => enemy.kind !== 'agent');
  run(s, 1);
  assert.equal(s.enemies.some((enemy) => enemy.kind === 'agent'), false);
});

test('every weapon creates one cartoon knockout on a kill', () => {
  for (const weapon of ['pistol', 'shotgun', 'smg', 'revolver', 'machinegun', 'knife'] as const) {
    const s = room();
    if (weapon === 'knife') s.weapon = weapon;
    else give(s, weapon);
    s.enemies.push(dummy('haiku', 3.2, 4.5, 1));
    update(s, fire, DT);
    assert.equal(s.corpses.length, 1, weapon);
    assert.ok(s.corpses[0].vx > 0, weapon);
    assert.ok(!s.particles.some((particle) => particle.splatter));
  }
});

test('mild splatter is sandbox only and respects reduced effects', () => {
  for (const reduced of [false, true]) {
    const s = room();
    s.sandbox = newGame({ mode: 'bypass', seed: 'TEST', reduced, sandbox: true }).sandbox;
    s.reduced = reduced;
    s.enemies.push(dummy('haiku', 3.2, 4.5, 1));
    update(s, fire, DT);
    assert.equal(s.particles.filter((particle) => particle.splatter).length, reduced ? 0 : 10);
  }
});
