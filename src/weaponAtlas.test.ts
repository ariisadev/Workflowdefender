import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { test } from 'node:test';
import { frameAt, parseAtlas, type Atlas } from './weaponAtlas.ts';

const root = new URL('./weapons/', import.meta.url);
const manifest = (name: string) => JSON.parse(readFileSync(new URL(`${name}/atlas.json`, root), 'utf8'));
/** [width, height, colour type] from the PNG header; 6 is RGBA. */
const header = (url: URL) => {
  const b = readFileSync(url);
  return [b.readUInt32BE(16), b.readUInt32BE(20), b[25]];
};

test('every committed atlas is valid and its sheets match the manifest, with alpha', () => {
  const names = readdirSync(root);
  assert.deepEqual(names.sort(), ['butterfly', 'pistol']);
  for (const name of names) {
    const a = parseAtlas(manifest(name))!;
    assert.ok(a, name);
    for (const [clip, c] of Object.entries(a.clips)) {
      const w = a.columns * c.box[2], h = Math.ceil(c.frames / a.columns) * c.box[3];
      assert.deepEqual(header(new URL(`${name}/${c.file}`, root)), [w, h, 6], `${name}/${clip}`);
      if (c.mask) assert.deepEqual(header(new URL(`${name}/${c.mask}`, root)), [w >> 1, h >> 1, 6], `${name}/${clip} mask`);
    }
  }
  const has = (name: string, clips: string) => assert.deepEqual(Object.keys(manifest(name).clips).sort(), clips.split(' '));
  has('pistol', 'attack equip idle inspect reload');
  has('butterfly', 'attack attack2 equip idle inspect');
});

test('clips run start to end on the game clock and missing ones idle', () => {
  const a = parseAtlas(manifest('butterfly')) as Atlas;
  assert.deepEqual(frameAt(a, 'attack', 0, 0, 0), ['attack', 0]);
  assert.deepEqual(frameAt(a, 'attack', 1, 2, 0), ['attack', a.clips.attack.frames - 1]);
  assert.equal(frameAt(a, 'attack', 0.5, 1, 0)[0], 'attack2', 'swings alternate');
  assert.equal(frameAt(a, 'reload', 0.5, 0, 0)[0], 'idle', 'a knife has no reload');
  assert.deepEqual(frameAt(a, 'idle', 1, 0, 7.5), ['idle', Math.floor(0.5 * a.clips.idle.frames)]);
});

test('a broken or hostile local manifest is refused', () => {
  const good = manifest('pistol');
  for (const bad of [null, {}, { ...good, version: 2 }, { ...good, frame: [0, 10] }, { ...good, clips: {} },
    { ...good, clips: { idle: { frames: 1e9, file: 'idle.png' } } },
    { ...good, clips: { idle: { ...good.clips.idle, file: '../../secret.png' } } },
    { ...good, clips: { idle: { ...good.clips.idle, box: [0, 0, 9999, 2] } } }]) assert.equal(parseAtlas(bad), null);
});
