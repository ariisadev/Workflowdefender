import assert from 'node:assert/strict';
import { test } from 'node:test';

const store = new Map<string, string>();
Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: {
  getItem: (k: string) => store.get(k) ?? null,
  setItem: (k: string, v: string) => void store.set(k, v),
} });
const knives = await import('./knives.ts');
const { KNIFE_MODELS, KNIFE_SKINS, knifePose } = knives;

test('the choice persists; junk and the locked skin fall back to defaults', () => {
  assert.deepEqual(knives.loadLoadout(), { model: 'default', skin: 'steel' });
  knives.equip({ model: 'karambit', skin: 'fade' });
  assert.deepEqual(knives.loadLoadout(), { model: 'karambit', skin: 'fade' });
  for (const junk of ['{', '{"model":"nuke","skin":7}', '{"skin":"pirate"}']) {
    store.set('perish-knife', junk);
    assert.deepEqual(knives.loadLoadout(), { model: 'default', skin: 'steel' }, junk);
  }
});

test('pirate gold stays hidden until unlocked, then stays unlocked', () => {
  assert.equal(knives.availableSkins().length, KNIFE_SKINS.length - 1);
  knives.unlockPirateGold();
  assert.ok(knives.availableSkins().some((s) => s.id === 'pirate'));
  knives.equip({ model: 'talon', skin: 'pirate' });
  assert.equal(knives.loadLoadout().skin, 'pirate');
  assert.ok([...store.values()].includes('1'), 'written to storage');
});

test('knives are cosmetic only, and each moves its own way', () => {
  for (const item of [...KNIFE_MODELS, ...KNIFE_SKINS]) {
    assert.ok(Object.keys(item).every((k) => ['id', 'name', 'short'].includes(k)), `${item.id} carries stats`);
  }
  for (const anim of ['equip', 'attack', 'inspect'] as const) {
    const seen = new Set(KNIFE_MODELS.map((m) => JSON.stringify([0.2, 0.45, 0.7].map((t) => knifePose(m.id, anim, t)))));
    assert.equal(seen.size, KNIFE_MODELS.length, anim);
    for (const m of KNIFE_MODELS) { // every variant and both daggers end at rest, so nothing snaps
      for (const n of [0, 1]) for (const side of [0, 1]) atRest(knifePose(m.id, anim, 1, n, side), `${m.id} ${anim}`);
    }
  }
});

test('attacks start from the rest pose and strike early, and daggers alternate hands', () => {
  for (const { id } of KNIFE_MODELS) {
    for (const n of [0, 1]) {
      atRest(knifePose(id, 'attack', 0, n, id === 'daggers' ? n : 0), `${id} start`);
      const hit = knifePose(id, 'attack', 0.22, n, id === 'daggers' ? n : 0);
      assert.ok(Math.hypot(hit.x, hit.y) > 0.3, `${id} has struck by 0.22`);
    }
  }
  atRest(knifePose('daggers', 'attack', 0.3, 0, 1), 'the other hand stays home');
});

/** All zero, allowing whole turns on the angles. */
function atRest(p: ReturnType<typeof knifePose>, what: string): void {
  for (const v of [p.x, p.y, p.fold]) assert.ok(Math.abs(v) < 1e-9, what);
  for (const a of [p.rot, p.spin, p.turn, p.bite]) assert.ok(Math.abs(Math.sin(a)) < 1e-9 && Math.cos(a) > 0.999, what);
}
