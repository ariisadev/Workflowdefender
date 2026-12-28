import assert from 'node:assert/strict';
import { readFileSync, statSync } from 'node:fs';
import test from 'node:test';
import { isAudioFile, Jukebox, publicTracks, trackInfo, type Deck, type Scene, type Track } from './music.ts';

class FakeDeck implements Deck {
  url: string | null = null;
  time = 0; duration = 200; paused = true; ended = false; failed = false; volume = 0; rate = 1; cutoff = 20000;
  loads = 0;
  load(url: string | null) { this.url = url; this.time = 0; this.paused = true; this.ended = false; this.loads++; }
  play() { this.paused = false; this.ended = false; }
  pause() { this.paused = true; }
  muffle(hz: number) { this.cutoff = hz; }
}

const track = (name: string): Track => ({ id: name, url: `u/${name}`, ...trackInfo(`${name}.mp3`) });
function setup(names = ['freedom-dive', 'why-so-serious', 'why-so-serious-phonk']) {
  const main = new FakeDeck(), boss = new FakeDeck(), box = new Jukebox(main, boss);
  for (const n of names) box.add(track(n));
  box.ready = true;
  const scene: Scene = { situation: 'play', danger: false, boss: null, browsing: false, volume: 1 };
  /** Runs frames, checking on every one that the two decks never sound together. */
  const run = (seconds: number, change: Partial<Scene> = {}) => {
    Object.assign(scene, change);
    const events: string[] = [];
    for (let i = 0; i < Math.ceil(seconds * 60); i++) {
      const e = box.update(1 / 60, scene);
      if (e) events.push(e);
      for (const d of [main, boss]) if (!d.paused) d.time += 1 / 60;
      assert.ok(main.paused || boss.paused, 'decks overlap');
    }
    return events;
  };
  return { main, boss, box, scene, run };
}

test('track names come from known files, "Artist - Title" names, or metadata', () => {
  assert.deepEqual(trackInfo('why-so-serious-phonk.mp3'), { name: 'why-so-serious-phonk', title: 'Jonkler: Why So Serious (Aggressive Joker Phonk Remix)', artist: 'GavinZBeats' });
  assert.equal(trackInfo('xi - Blue Zenith.ogg').artist, 'xi');
  assert.equal(trackInfo('xi - Blue Zenith.ogg').title, 'Blue Zenith');
  assert.equal(trackInfo('a.wav', { title: 'Café — ünï', artist: 'B' }).title, 'Cafe - uni');
  assert.ok(isAudioFile('A.MP3') && isAudioFile('b.ogg') && isAudioFile('c.wav'));
  assert.ok(!isAudioFile('d.flac') && !isAudioFile('tracks.json'));
});

test('a run plays the gameplay track; the title menu is silent until previewed', () => {
  const { main, run, box } = setup();
  run(1, { situation: 'menu' });
  assert.ok(main.paused);
  box.toggle();
  run(1);
  assert.ok(!main.paused && box.playing);
  const at = main.time, loads = main.loads;
  box.newRun(); // previewing into a run must not restart it
  run(1, { situation: 'play' });
  assert.ok(main.time > at && main.loads === loads);
  run(1, { situation: 'pause' });
  run(1, { situation: 'play' });
  assert.ok(main.time > at + 2);
});

test('the Jonkler fades in his own track and the gameplay position survives', () => {
  const { main, boss, run, box } = setup();
  box.start = 30;
  run(5);
  run(3, { boss: 7 });
  assert.ok(main.paused && !boss.paused);
  assert.equal(boss.url, 'u/why-so-serious');
  assert.ok(boss.time >= 30);
  const saved = main.time;
  assert.ok(saved < 6);
  run(3, { boss: null });
  assert.ok(boss.paused && !main.paused);
  assert.ok(main.time > saved && main.time < saved + 3);
  run(2, { boss: 9 }); // the next encounter starts from the configured point again
  assert.ok(boss.time >= 30 && boss.time < 32);
});

test('flapping encounters never overlap the decks', () => {
  const { run } = setup();
  run(2);
  for (let i = 0; i < 20; i++) run(0.1 + (i % 5) * 0.2, { boss: i % 2 ? null : i });
});

test('the encounter track loops back to the start offset', () => {
  const { boss, run, box } = setup();
  box.start = 45;
  run(3, { boss: 1 });
  Object.assign(boss, { ended: true, paused: true });
  run(1);
  assert.ok(!boss.paused && boss.time >= 45 && boss.time < 47);
});

test('pause and death keep the boss track; browsing music hands over to the preview and back', () => {
  const { main, boss, run } = setup();
  run(1);
  run(3, { boss: 1 });
  run(1, { situation: 'pause' });
  assert.ok(!boss.paused && boss.cutoff < 1000 && boss.volume < 0.3);
  const at = boss.time;
  run(3, { browsing: true });
  assert.ok(boss.paused && !main.paused && main.cutoff === 20000);
  run(3, { browsing: false, situation: 'play' });
  assert.ok(main.paused && !boss.paused && boss.time > at);
  run(3, { situation: 'dead' });
  assert.ok(!boss.paused && boss.rate < 0.6);
});

test('restart rewinds both tracks and returns to gameplay music', () => {
  const { main, boss, run, box } = setup();
  run(8);
  run(3, { boss: 1 });
  box.newRun();
  run(1, { boss: null });
  assert.ok(boss.paused && !main.paused && main.time < 1.1);
});

test('volume, mute and legendary mood apply to whichever deck is sounding', () => {
  const { main, boss, run } = setup();
  run(2, { volume: 0.5 });
  assert.ok(Math.abs(main.volume - 0.3) < 0.01);
  run(2, { danger: true });
  assert.ok(main.rate > 1.07);
  run(3, { boss: 1, volume: 0 });
  assert.equal(boss.volume, 0);
  assert.equal(main.volume, 0);
});

test('a missing or broken encounter track asks for the fallback once and keeps the normal music', () => {
  const none = setup(['freedom-dive']);
  none.run(1);
  assert.deepEqual(none.run(3, { boss: 1 }), ['fallback']);
  assert.ok(!none.main.paused && none.boss.paused);
  const bad = setup();
  bad.box.tracks.find((t) => t.id === 'why-so-serious')!.broken = true;
  assert.deepEqual(bad.run(1, { boss: 1 }), ['fallback']);
  assert.ok(!bad.main.paused);
});

test('the encounter track is reserved from the playlist, and can be reassigned or turned off', () => {
  const { box, run, main } = setup();
  run(1);
  assert.deepEqual(box.playlist().map((t) => t.id), ['freedom-dive', 'why-so-serious-phonk']);
  box.skip(1);
  box.skip(1);
  assert.equal(box.current, 'freedom-dive');
  run(0.1, { browsing: true });
  box.skip(-1, true); // the music page may preview the reserved track
  run(2);
  assert.equal(main.url, 'u/why-so-serious');
  run(1, { browsing: false });
  assert.equal(box.current, 'freedom-dive'); // but it does not stay for ordinary gameplay
  box.encounter = '';
  assert.equal(box.playlist().length, 3);
  box.encounter = 'why-so-serious-phonk';
  assert.equal(box.encounterTrack()?.id, 'why-so-serious-phonk');
});

test('loop repeats, sequential advances, shuffle picks another, and prev retraces', () => {
  const { box, main, run } = setup(['a', 'b', 'c']);
  const finish = () => { Object.assign(main, { ended: true, paused: true }); run(1); };
  run(1);
  box.order = 'loop';
  finish();
  assert.equal(box.current, 'a');
  assert.ok(!main.paused);
  box.order = 'sequential';
  finish();
  assert.equal(box.current, 'b');
  assert.ok(!main.paused && main.url === 'u/b');
  box.order = 'shuffle';
  finish();
  assert.notEqual(box.current, 'b');
  box.skip(-1);
  assert.equal(box.current, 'b');
});

test('play/pause holds the position, and removing tracks falls back safely', () => {
  const { box, main, run } = setup(['a', 'b']);
  run(2);
  box.toggle();
  run(2);
  const at = main.time;
  assert.ok(main.paused && !box.playing);
  box.toggle();
  run(1);
  assert.ok(!main.paused && main.time > at);
  box.encounter = 'b';
  box.remove('a');
  box.remove('b');
  run(1);
  assert.ok(main.paused && main.url === null);
  assert.equal(box.current, '');
  assert.equal(box.encounter, undefined);
});


test('the soundtrack names resolve to the requested releases and the upload alias deduplicates', () => {
  const credits = [
    ['why-so-serious-phonk', 'GavinZBeats', 'Jonkler: Why So Serious (Aggressive Joker Phonk Remix)'],
    ['freedom-dive-extended', 'xi', 'FREEDOM DiVE (Extended)'],
    ['flamewall', 'Camellia', 'Flamewall'],
    ['universal-collapse', 'DM DOKURO', 'Universal Collapse'],
    ['oshama-scramble-uncut-edition', 't+pazolite', 'Oshama Scramble! (Uncut Edition)'],
    ['the-cyber-grind', 'Meganeko', 'The Cyber Grind'],
    ['sonic-blaster', 'F-777', 'Sonic Blaster'],
    ['exit-this-earths-atomosphere', 'Camellia', "Exit This Earth's Atomosphere"],
  ];
  const { box } = setup(credits.map(([name]) => name));
  for (const [name, artist, title] of credits) {
    assert.equal(box.track(name)?.artist, artist);
    assert.equal(box.track(name)?.title, title);
  }
  const info = trackInfo('Jonkler- Why So Serious (AGRESSIVE JOKER PHONK REMIX).ogg');
  assert.equal(box.add({ ...info, id: 'alternate-file', url: 'u/copy' }), false);
  assert.equal(box.tracks.length, 8);
});

test('per-track loudness gains apply to both decks without altering the music setting', () => {
  const { box, main, boss, run } = setup();
  box.track('freedom-dive')!.gainDb = -6;
  box.track('why-so-serious')!.gainDb = -3;
  run(2);
  assert.ok(Math.abs(main.volume - 0.6 * 10 ** (-6 / 20)) < 0.001);
  run(3, { boss: 8 });
  assert.ok(Math.abs(boss.volume - 0.6 * 10 ** (-3 / 20)) < 0.001);
  run(1, { volume: 0 });
  assert.equal(boss.volume, 0);
});

test('an ended gameplay track does not restart underneath the encounter', () => {
  const { box, main, boss, run } = setup();
  box.order = 'sequential';
  run(2);
  run(3, { boss: 9 });
  Object.assign(main, { ended: true, paused: true });
  run(2);
  assert.equal(box.current, 'freedom-dive');
  assert.ok(main.paused && !boss.paused);
  run(3, { boss: null });
  assert.equal(box.current, 'why-so-serious-phonk');
  assert.ok(!main.paused && boss.paused);
});


test('a configured public catalogue resolves licensed files next to its manifest', () => {
  const host = new URL('https://audio.example.net/catalogue/tracks.json');
  const list = publicTracks({
    'flamewall.mp3': { gainDb: -3 },
    'F-777 - Sonic Blaster.ogg': {},
    '../private.mp3': {},
    'https://other.example/track.wav': {},
    'misc.txt': {},
  }, host);
  assert.deepEqual(list.map(({ title, url, gainDb }) => [title, url, gainDb]), [
    ['Flamewall', 'https://audio.example.net/catalogue/flamewall.mp3', -3],
    ['Sonic Blaster', 'https://audio.example.net/catalogue/F-777%20-%20Sonic%20Blaster.ogg', undefined],
  ]);
  assert.deepEqual(publicTracks({ 'flamewall.mp3': {} }, new URL('file:///tmp/tracks.json')), []);
});

test('the bundled boss cue is reserved by default and yields to a usable imported film cue', () => {
  const { box, main, boss, run } = setup(['flamewall']);
  const [bundled] = publicTracks({ 'boss-battle.mp3': { title: 'Boss Battle', artist: 'Pro Sensory', encounter: true } },
    new URL('https://workflowdefender.vercel.app/soundtrack/tracks.json'));
  box.add(bundled);
  assert.equal(box.encounterTrack(), bundled);
  assert.deepEqual(box.playlist().map((t) => t.id), ['flamewall']);
  run(2);
  run(3, { boss: 12 });
  assert.equal(boss.url, bundled.url);
  assert.ok(main.paused && !boss.paused);
  const film = track('why-so-serious');
  box.add(film);
  assert.equal(box.encounterTrack(), film);
  film.broken = true;
  assert.equal(box.encounterTrack(), bundled);
  box.encounter = '';
  assert.equal(box.encounterTrack(), undefined);
});


test('the public CC0 catalogue ships measured files and exactly one default encounter cue', () => {
  const folder = new URL('../public/soundtrack/', import.meta.url);
  const manifest: unknown = JSON.parse(readFileSync(new URL('tracks.json', folder), 'utf8'));
  const tracks = publicTracks(manifest, new URL('https://workflowdefender.vercel.app/soundtrack/tracks.json'));
  assert.ok(tracks.length >= 2);
  assert.equal(tracks.filter((track) => track.encounterDefault).length, 1);
  for (const track of tracks) {
    assert.ok(statSync(new URL(encodeURIComponent(`${track.name}.mp3`), folder)).size > 0, track.name);
    assert.ok(Number.isFinite(track.gainDb), track.name);
  }
});
