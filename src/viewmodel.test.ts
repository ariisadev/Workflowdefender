import assert from 'node:assert/strict';
import { test } from 'node:test';
import { KNIFE, WEAPON_ORDER, WEAPONS } from './config.ts';
import { GUN_ANGLES, GUN_MOVES, GUN_REST, gunPose } from './gunAnim.ts';
import { actionOf, blender, current, sample } from './viewmodel.ts';

const close = (a: number, b: number, what?: string) => assert.ok(Math.abs(a - b) < 1e-9, `${what}: ${a} != ${b}`);

test('a faster swing still plays from its start to its end', () => {
  for (const total of [KNIFE.delay, KNIFE.delay * 0.55, KNIFE.delay * 0.5]) {
    close(actionOf({ age: 0, total, count: 1 }).t, 0);
    close(actionOf({ age: total / 2, total, count: 1 }).t, 0.5);
    close(actionOf({ age: 9, total, count: 1 }).t, 1);
  }
  assert.equal(actionOf(null).t, 1, 'no swing after a weapon switch');
});

test('equip beats attack beats inspect', () => {
  assert.equal(current(1, { n: 1, t: 0.5 }, 1)[0], 'equip');
  assert.equal(current(0, { n: 1, t: 0.5 }, 1)[0], 'attack');
  assert.equal(current(0, { n: 1, t: 1 }, 1)[0], 'inspect');
  assert.equal(current(0, { n: 1, t: 1 }, 0)[0], 'idle');
});

test('cutting an animation off eases from what was on screen, the short way round', () => {
  const blend = blender();
  blend('a', 0, { x: 10, spin: Math.PI * 2 - 0.1 }, ['spin']);
  const first = blend('b', 1, { x: 0, spin: 0 }, ['spin']);
  close(first.x, 10, 'starts where it was');
  close(first.spin, -0.1, 'does not unwind a whole turn');
  close(blend('b', 2, { x: 0, spin: 0 }, ['spin']).x, 0, 'and arrives');
});

test('keys are hit exactly and clamp outside 0..1', () => {
  const keys: [number, { x?: number }][] = [[0, { x: 2 }], [0.5, { x: 6 }], [1, {}]];
  for (const [t, x] of [[-1, 2], [0, 2], [0.5, 6], [1, 0], [2, 0]]) close(sample({ x: 0 }, keys, t).x, x, `${t}`);
});

test('gun animations end where they began, and only reloadable guns have a reload', () => {
  for (const kind of WEAPON_ORDER) {
    const moves = GUN_MOVES[kind];
    assert.equal(!!moves.reload, WEAPONS[kind].reload > 0, `${kind} reload`);
    for (const anim of ['equip', 'fire', 'inspect', 'reload'] as const) {
      if (!moves[anim]) continue;
      const end = gunPose(kind, anim, 1);
      // Shell loading loops, so it returns to its own first frame instead of to idle. A hand holding the new shell aside.
      const home = anim === 'reload' && WEAPONS[kind].perShell ? { ...gunPose(kind, anim, 0), shell: 0 } : GUN_REST;
      for (const key of Object.keys(GUN_REST) as (keyof typeof GUN_REST)[]) {
        const d = end[key] - home[key];
        close((GUN_ANGLES as readonly string[]).includes(key) ? Math.sin(d / 2) : d, 0, `${kind} ${anim} ${key}`);
      }
    }
  }
});
