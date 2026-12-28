import type { Sfx } from './types.ts';

let ctx: AudioContext | null = null;
let master: GainNode; // user volume
let input: AudioNode;
let noise: AudioBuffer;
let volume = 1, musicVolume = 0.7;

// Music: source -> filter -> mood gain -> user gain -> speakers. Kept away from the SFX distortion.
let song: AudioBuffer | null = null;
let songState: 'unknown' | 'loading' | 'ready' | 'missing' = 'unknown';
let source: AudioBufferSourceNode | null = null;
let filter: BiquadFilterNode, moodGain: GainNode, musicGain: GainNode;
let mood: Mood = 'stop';
export type Mood = 'stop' | 'play' | 'danger' | 'pause' | 'dead';
export const musicStatus = () => songState;

/** Browsers only allow audio after a user gesture, so call this from one. */
export function unlockAudio(): void {
  if (!ctx) {
    try { ctx = new AudioContext(); } catch { return; } // no audio device: play silently
    master = ctx.createGain();
    // Staircase distortion = poor man's 4-bit DAC, for that crunch.
    const crush = ctx.createWaveShaper();
    crush.curve = Float32Array.from({ length: 1025 }, (_, i) => Math.round((i / 512 - 1) * 10) / 10);
    const level = ctx.createGain();
    level.gain.value = 0.35;
    crush.connect(master).connect(level).connect(ctx.destination);
    input = crush;
    noise = ctx.createBuffer(1, ctx.sampleRate / 2, ctx.sampleRate);
    const d = noise.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = 20000;
    moodGain = ctx.createGain();
    musicGain = ctx.createGain();
    filter.connect(moodGain).connect(musicGain).connect(ctx.destination);
    setVolumes(volume, musicVolume);
    void loadSong();
  }
  void ctx.resume();
}

export function setVolumes(sfx: number, music: number): void {
  volume = sfx;
  musicVolume = music;
  if (!ctx) return;
  master.gain.value = sfx;
  musicGain.gain.value = music * 0.6;
}

/** Looks for a locally supplied track; see music/README.md. Missing or broken files just mean silence. */
async function loadSong(): Promise<void> {
  songState = 'loading';
  for (const ext of ['mp3', 'ogg']) {
    try {
      const res = await fetch(`music/freedom-dive.${ext}`);
      // The dev server answers unknown paths with index.html, so check what came back.
      if (!res.ok || res.headers.get('content-type')?.includes('html')) continue;
      song = await ctx!.decodeAudioData(await res.arrayBuffer());
      songState = 'ready';
      const want = mood;
      mood = 'stop';
      setMood(want);
      return;
    } catch { /* unreadable: try the next one */ }
  }
  songState = 'missing';
}

function startSong(at: number): void {
  source = ctx!.createBufferSource();
  source.buffer = song;
  source.loop = true;
  // Skip encoder padding and silence at both ends, so the loop has no gap.
  const d = song!.getChannelData(0), loud = (v: number) => Math.abs(v) > 0.004;
  const first = d.findIndex(loud), last = d.findLastIndex(loud);
  source.loopStart = Math.max(0, first) / song!.sampleRate;
  source.loopEnd = (last > first ? last : d.length) / song!.sampleRate;
  source.connect(filter);
  source.start(at, source.loopStart);
}

/** Moves the music between game situations; safe to call every frame. */
export function setMood(next: Mood): void {
  if (next === mood) return;
  const before = mood;
  mood = next;
  if (!ctx || !song) return;
  const now = ctx.currentTime;
  const glide = (p: AudioParam, to: number, secs: number) => {
    p.cancelScheduledValues(now);
    p.setValueAtTime(p.value, now);
    p.linearRampToValueAtTime(to, now + secs);
  };
  if (next === 'stop' || (next === 'play' && (before === 'stop' || before === 'dead'))) {
    source?.stop();
    source = null;
    if (next === 'stop') return;
    moodGain.gain.cancelScheduledValues(now);
    moodGain.gain.setValueAtTime(0, now);
  }
  if (!source) startSong(now);
  const [level, cutoff, rate, secs] = {
    play: [1, 20000, 1, before === 'stop' || before === 'dead' ? 2 : 0.4],
    danger: [1.15, 20000, 1.08, 0.5],
    pause: [0.35, 420, 1, 0.25],
    dead: [0.5, 260, 0.55, 1.8], // tape-stop into a muffled dirge
  }[next];
  glide(moodGain.gain, level, secs);
  glide(filter.frequency, cutoff, secs);
  glide(source!.playbackRate, rate, secs);
}

function envelope(vol: number, at: number, len: number): GainNode {
  const g = ctx!.createGain();
  g.gain.setValueAtTime(vol, at);
  g.gain.exponentialRampToValueAtTime(0.001, at + len);
  g.connect(input);
  return g;
}

function tone(type: OscillatorType, from: number, to: number, len: number, vol: number, delay = 0): void {
  const at = ctx!.currentTime + delay;
  const o = ctx!.createOscillator();
  o.type = type;
  o.frequency.setValueAtTime(from, at);
  o.frequency.exponentialRampToValueAtTime(to, at + len);
  o.connect(envelope(vol, at, len));
  o.start(at);
  o.stop(at + len);
}

function hiss(len: number, vol: number, cutoff: number): void {
  const at = ctx!.currentTime;
  const s = ctx!.createBufferSource();
  s.buffer = noise;
  const f = ctx!.createBiquadFilter();
  f.type = 'lowpass';
  f.frequency.setValueAtTime(cutoff, at);
  f.frequency.exponentialRampToValueAtTime(80, at + len);
  s.connect(f).connect(envelope(vol, at, len));
  s.start(at);
  s.stop(at + len);
}

const arp = (notes: number[], step: number, vol = 0.3) =>
  notes.forEach((n, i) => tone('square', n, n, step * 1.6, vol, i * step));

const sounds: Record<Sfx, () => void> = {
  pirate: () => playEffect('pirate'),
  // Original cackle: hiccuping "heh"s that climb, then tumble down into a wheeze.
  'jonkler-spawn': () => {
    [420, 470, 540, 620, 760, 640, 520, 430, 350].forEach((f, i) => {
      const at = i * 0.12 + (i > 3 ? 0.08 : 0);
      tone('sawtooth', f * 1.25, f * 0.8, 0.09, 0.45, at);
      tone('square', f * 0.5, f * 0.35, 0.09, 0.25, at);
    });
    tone('sawtooth', 300, 90, 0.5, 0.3, 1.2);
  },
  'compactor-warning': () => playEffect('compactor-warn'),
  'compactor-slam': () => playEffect('compactor-close'),
  'compactor-open': () => playEffect('compactor-reopen'),
  crush: () => hiss(0.18, 0.6, 950),
  launch: () => tone('triangle', 120, 600, 0.22, 0.4),
  shred: () => hiss(0.24, 0.6, 2200),
  'fire-pistol': () => { tone('square', 900, 110, 0.12, 0.3); hiss(0.1, 0.5, 5000); },
  'fire-shotgun': () => { hiss(0.38, 1, 3200); tone('sawtooth', 220, 32, 0.3, 0.7); tone('square', 700, 420, 0.05, 0.2, 0.32); tone('square', 420, 700, 0.05, 0.2, 0.44); },
  'fire-smg': () => { tone('square', 1300, 260, 0.05, 0.22); hiss(0.05, 0.45, 7000); },
  'fire-revolver': () => { tone('sawtooth', 1500, 45, 0.28, 0.55); hiss(0.3, 0.9, 6000); tone('triangle', 95, 38, 0.4, 0.8); },
  'fire-machinegun': () => { tone('sawtooth', 420, 70, 0.07, 0.4); hiss(0.07, 0.6, 4200); },
  empty: () => tone('square', 240, 200, 0.03, 0.3),
  reload: () => { tone('square', 380, 190, 0.05, 0.25); hiss(0.06, 0.3, 3000); },
  reloaded: () => { tone('square', 520, 780, 0.05, 0.28); hiss(0.05, 0.4, 6000); },
  switch: () => { tone('square', 300, 480, 0.04, 0.2); },
  jump: () => tone('triangle', 190, 360, 0.1, 0.3),
  land: () => { tone('sine', 110, 50, 0.1, 0.5); hiss(0.06, 0.25, 700); },
  slide: () => { hiss(0.4, 0.45, 1800); tone('sawtooth', 180, 80, 0.35, 0.18); }, // gravel scrape under the hiss
  swing: () => { hiss(0.12, 0.3, 6500); tone('triangle', 700, 240, 0.1, 0.18); },
  stab: () => { tone('square', 180, 60, 0.09, 0.4); hiss(0.07, 0.5, 1500); },
  drop: () => { tone('square', 260, 90, 0.09, 0.3); hiss(0.1, 0.35, 900); },
  crit: () => { tone('square', 1400, 2300, 0.08, 0.35); tone('square', 320, 160, 0.07, 0.35); },
  ammo: () => { tone('square', 500, 500, 0.04, 0.25); tone('square', 750, 750, 0.05, 0.25, 0.05); },
  weapon: () => { arp([330, 494, 659, 988], 0.06, 0.3); hiss(0.12, 0.4, 4000); },
  enemyshot: () => tone('sawtooth', 640, 980, 0.12, 0.18),
  // Modem handshake gone wrong
  enrage: () => {
    for (let i = 0; i < 7; i++) tone('sawtooth', i % 2 ? 180 : 95, i % 2 ? 60 : 240, 0.09, 0.5, i * 0.07);
    tone('square', 1900, 90, 0.6, 0.25, 0.1);
  },
  ask: () => { // needy two-tone "bee-boop?" with a robotic warble
    tone('square', 880, 880, 0.09, 0.4); tone('square', 660, 660, 0.09, 0.4, 0.11);
    for (let i = 0; i < 4; i++) tone('sawtooth', 990 + i * 70, 1040 + i * 70, 0.035, 0.25, 0.24 + i * 0.04);
  },
  askwarn: () => { tone('square', 1175, 1175, 0.06, 0.45); tone('square', 1175, 1175, 0.06, 0.45, 0.1); },
  answer: () => arp([784, 1175], 0.06, 0.3),
  hit: () => tone('square', 320, 190, 0.06, 0.35),
  purge: () => {
    const k = 1 + Math.random() * 0.4;
    hiss(0.35, 0.8, 2600);
    tone('square', 160, 38, 0.22, 0.5);
    arp([523 * k, 659 * k, 784 * k, 1047 * k], 0.045, 0.22);
  },
  hurt: () => { tone('sawtooth', 200, 60, 0.25, 0.5); hiss(0.15, 0.4, 900); },
  pickup: () => arp([660, 880, 1320], 0.06),
  event: () => arp([440, 440, 587, 440], 0.09, 0.25),
  dangerous: () => {
    tone('sawtooth', 70, 900, 0.9, 0.5);
    arp([262, 370, 523, 740, 1047, 1480, 2093], 0.08, 0.3);
    hiss(0.45, 0.6, 7000);
  },
  levelup: () => arp([392, 523, 659, 784, 1047], 0.07),
  death: () => { tone('sawtooth', 440, 40, 1.1, 0.5); arp([330, 262, 208, 165], 0.18); },
  chatter: () => {
    const base = 500 + Math.random() * 500;
    for (let i = 0; i < 4; i++) {
      const f = base * (0.8 + Math.random() * 0.5);
      tone('triangle', f, f * 0.9, 0.045, 0.16, i * 0.05);
    }
  },
};

/** Effects with no Sfx name, for Codex to trigger directly via playEffect(). */
export type Effect = 'compactor-warn' | 'compactor-close' | 'compactor-reopen' | 'slide' | 'pirate';

const effects: Record<Effect, () => void> = {
  // Blinking warning: three flat beeps.
  'compactor-warn': () => { for (let i = 0; i < 3; i++) tone('square', 1100, 1100, 0.08, 0.3, i * 0.3); },
  // Heavy press: a low crunch with a hiss of steam.
  'compactor-close': () => { tone('sawtooth', 150, 35, 0.55, 0.7); hiss(0.45, 0.8, 1500); tone('square', 90, 30, 0.35, 0.6, 0.08); },
  // Hydraulic release: a rising whine and a sigh.
  'compactor-reopen': () => { tone('sawtooth', 60, 140, 0.5, 0.35); hiss(0.5, 0.3, 2200); },
  slide: () => sounds.slide(),
  // Short original shanty: rising square arpeggio, then a falling sawtooth "arr".
  pirate: () => { arp([262, 330, 392, 523], 0.09, 0.3); tone('sawtooth', 220, 110, 0.3, 0.35, 0.4); },
};

/** Plays a named effect now. Silent until unlockAudio() has run, like everything else here. */
export function playEffect(name: Effect): void {
  if (ctx && volume > 0) effects[name]();
}

/** A second of seasick pitch. Uses detune, so it cannot fight the mood's playbackRate. */
function distortMusic(): void {
  if (!ctx || !source) return;
  const now = ctx.currentTime;
  source.detune.cancelScheduledValues(now);
  source.detune.setValueAtTime(0, now);
  [-500, 300, -700, 200, -350, 0].forEach((cents, i) => source!.detune.linearRampToValueAtTime(cents, now + (i + 1) * 0.2));
}

export function play(list: Sfx[]): void {
  if (list.includes('jonkler-spawn')) distortMusic(); // music has its own volume, so muted SFX still distorts
  if (ctx && volume > 0) for (const s of new Set(list)) sounds[s]();
}
