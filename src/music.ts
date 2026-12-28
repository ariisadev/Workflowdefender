// Which music should be sounding: library, playback order and the Jonkler handover. No browser APIs here.

export interface Track {
  id: string; url: string;
  /** File name without extension. */
  name: string;
  title: string; artist: string;
  duration?: number;
  gainDb?: number;
  broken?: boolean;
  imported?: boolean;
  encounterDefault?: boolean;
}

/** One audio element. `muffle` is the lowpass cutoff used by the pause and death screens. */
export interface Deck {
  readonly url: string | null;
  load(url: string | null): void;
  play(): void;
  pause(): void;
  time: number;
  readonly duration: number;
  readonly paused: boolean;
  readonly ended: boolean;
  readonly failed: boolean;
  volume: number;
  rate: number;
  muffle(hz: number, secs: number): void;
}

export interface Scene {
  situation: 'menu' | 'play' | 'pause' | 'dead';
  /** The legendary power-up is running. */
  danger: boolean;
  /** Id of the living Jonkler. */
  boss: number | null;
  /** The MUSIC page is open, so previews take over. */
  browsing: boolean;
  /** 0..1, already zero when music is muted. */
  volume: number;
}

export const ORDERS = ['loop', 'sequential', 'shuffle'] as const;
export type Order = (typeof ORDERS)[number];

export const isAudioFile = (file: string) => /\.(mp3|ogg|wav)$/i.test(file);

const PHONK: [string, string] = ['Jonkler: Why So Serious (Aggressive Joker Phonk Remix)', 'GavinZBeats'];
const KNOWN: Record<string, [string, string]> = {
  'freedom-dive': ['FREEDOM DiVE', 'xi'],
  'freedom-dive-extended': ['FREEDOM DiVE (Extended)', 'xi'],
  'flamewall': ['Flamewall', 'Camellia'],
  'universal-collapse': ['Universal Collapse', 'DM DOKURO'],
  'oshama-scramble': ['Oshama Scramble!', 't+pazolite'],
  'oshama-scramble-uncut-edition': ['Oshama Scramble! (Uncut Edition)', 't+pazolite'],
  'the-cyber-grind': ['The Cyber Grind', 'Meganeko'],
  'sonic-blaster': ['Sonic Blaster', 'F-777'],
  'exit-this-earths-atomosphere': ["Exit This Earth's Atomosphere", 'Camellia'],
  'why-so-serious': ['Why So Serious?', 'Hans Zimmer & James Newton Howard'],
  'why-so-serious-phonk': PHONK,
  'jonkler-why-so-serious-agressive-joker-phonk-remix': PHONK,
  'jonkler-why-so-serious-aggressive-joker-phonk-remix': PHONK,
};
// The bitmap font is ASCII only.
const plain = (s: string) => s.normalize('NFKD').replace(/\p{M}/gu, '').replace(/[\u2012-\u2015]/g, '-').replace(/[^ -~]/g, '?');

const normalized = (s: string) => plain(s.replace(/['’]/g, '')).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');

export interface TrackMetadata { title?: unknown; artist?: unknown; gainDb?: unknown; encounter?: unknown; }
export function trackInfo(file: string, meta: TrackMetadata = {}): Pick<Track, 'name' | 'title' | 'artist' | 'gainDb'> {
  const name = file.replace(/\.[^.]*$/, '');
  const [, byArtist, byTitle] = /^(.+?) - (.+)$/.exec(name) ?? [];
  const key = normalized(name);
  const known = Object.hasOwn(KNOWN, key) ? KNOWN[key] : undefined;
  const [title, artist] = known ?? [byTitle ?? name, byArtist ?? 'UNKNOWN ARTIST'];
  const or = (v: unknown, fallback: string) => plain(typeof v === 'string' && v.trim() ? v.trim() : fallback);
  const { gainDb } = meta;
  return { name, title: or(meta.title, title), artist: or(meta.artist, artist),
    ...(typeof gainDb === 'number' && Number.isFinite(gainDb) ? { gainDb: Math.max(-40, Math.min(4, gainDb)) } : {}),
  };
}

/** An opted-in public catalogue lists filenames relative to its own directory. */
export function publicTracks(manifest: unknown, manifestUrl: URL): Track[] {
  if (!['https:', 'http:'].includes(manifestUrl.protocol) || manifestUrl.username || manifestUrl.password) return [];
  if (!manifest || typeof manifest !== 'object' || Array.isArray(manifest)) return [];
  const folder = new URL('.', manifestUrl);
  return Object.entries(manifest).flatMap(([file, metadata]) => {
    if (!isAudioFile(file) || /[\\/\u0000-\u001f]/.test(file)) return [];
    const meta = metadata && typeof metadata === 'object' && !Array.isArray(metadata) ? metadata as TrackMetadata : {};
    return [{ id: `public:${file}`, url: new URL(encodeURIComponent(file), folder).href,
      ...trackInfo(file, meta), ...(meta.encounter === true ? { encounterDefault: true } : {}) }];
  });
}

const trackKey = ({ title, artist }: Pick<Track, 'title' | 'artist'>) =>
  JSON.stringify([plain(title).toLowerCase().replace(/[^a-z0-9]/g, ''), plain(artist).toLowerCase().replace(/[^a-z0-9+]/g, '')]);

const FADE = 0.7;
// [level, lowpass Hz, playback rate, seconds to get there]
const MOODS = {
  play: [1, 20000, 1, 0.4],
  danger: [1.15, 20000, 1.08, 0.5],
  pause: [0.35, 420, 1, 0.25],
  dead: [0.5, 260, 0.55, 1.8], // tape-stop into a muffled dirge
} as const;

export class Jukebox {
  main: Deck;
  boss: Deck;
  tracks: Track[] = [];
  /** True once the library has been read, so a saved choice is not thrown away too early. */
  ready = false;
  current = '';
  order: Order = 'loop';
  /** Jonkler track id. undefined: prefer the film cue when present, then the bundled boss track. '': none. */
  encounter: string | undefined;
  /** Seconds into the encounter track where it starts and loops back to. */
  start = 0;
  /** The play/pause button. null: play during runs, stay quiet on the title menu. */
  private want: boolean | null = null;
  private history: string[] = [];
  private lastFree = '';
  private bossId: number | null = null;
  private fallbackDone = false;
  private situation: Scene['situation'] = 'menu';
  private fade = [0, 0];
  private level = 1;
  private speed = 1;
  private shake = 0;

  constructor(main: Deck, boss: Deck) {
    this.main = main;
    this.boss = boss;
  }

  get playing(): boolean {
    return this.want ?? this.situation !== 'menu';
  }

  track(id: string): Track | undefined {
    return this.tracks.find((t) => t.id === id);
  }

  encounterTrack(): Track | undefined {
    if (this.encounter === '') return undefined;
    return this.track(this.encounter ?? '')
      ?? this.tracks.find((t) => t.name.toLowerCase() === 'why-so-serious' && !t.broken)
      ?? this.tracks.find((t) => t.encounterDefault && !t.broken);
  }

  /** What ordinary gameplay may play: everything that works except the encounter track. */
  playlist(): Track[] {
    const reserved = this.encounterTrack();
    return this.tracks.filter((t) => t !== reserved && !t.broken);
  }

  hasTrack(track: Pick<Track, 'title' | 'artist'>): boolean {
    const key = trackKey(track);
    return this.tracks.some((entry) => trackKey(entry) === key);
  }

  add(track: Track): boolean {
    if (this.track(track.id) || this.hasTrack(track)) return false;
    this.tracks.push(track);
    this.tracks.sort((a, b) => a.title.localeCompare(b.title));
    return true;
  }

  remove(id: string): void {
    this.tracks = this.tracks.filter((t) => t.id !== id);
    this.history = this.history.filter((h) => h !== id);
    if (this.encounter === id) this.encounter = undefined;
    if (this.current === id) this.current = this.playlist()[0]?.id ?? '';
  }

  toggle(): void {
    this.want = !this.playing;
  }

  /** Previous (-1) or next (+1). `browsing` includes the reserved encounter track, for previews. */
  skip(dir: number, browsing = false): void {
    const list = browsing ? this.tracks.filter((t) => !t.broken) : this.playlist();
    if (!list.length) return;
    if (this.order === 'shuffle' && dir < 0) {
      const back = this.history.pop();
      if (back && list.some((t) => t.id === back)) { this.current = back; return; }
    }
    const i = list.findIndex((t) => t.id === this.current);
    let n = (i + dir + list.length) % list.length;
    if (this.order === 'shuffle' && list.length > 1) {
      const from = Math.max(0, i);
      n = (from + 1 + Math.floor(Math.random() * (list.length - 1))) % list.length;
      this.history.push(this.current);
    }
    this.current = list[n].id;
  }

  /** A new or restarted run. A preview started on the title menu carries straight on. */
  newRun(): void {
    const carry = this.situation === 'menu' && this.want === true;
    this.want = null;
    this.bossId = null;
    if (carry) return;
    this.main.pause();
    this.main.time = 0;
    this.boss.pause();
    this.fade = [0, 0];
  }

  /** Back to the title menu. */
  stop(): void {
    this.want = null;
  }

  /** The Jonkler's entrance: a moment of seasick pitch. */
  wobble(): void {
    this.shake = 1.2;
  }

  private offset(): number {
    const d = this.boss.duration;
    return Number.isFinite(d) ? Math.max(0, Math.min(this.start, d - 1)) : this.start;
  }

  /** Moves the decks on by one frame. Returns 'fallback' when the Jonkler arrives and has no music. */
  update(dt: number, scene: Scene): 'fallback' | null {
    this.situation = scene.situation;
    const { main, boss } = this;

    const playingNow = this.track(this.current);
    if (main.failed && playingNow && main.url === playingNow.url) playingNow.broken = true;
    let reserved = this.encounterTrack();
    if (boss.failed && reserved && boss.url === reserved.url) {
      reserved.broken = true;
      reserved = this.encounterTrack();
    }

    if (this.ready) {
      const t = this.track(this.current);
      if (!t || t.broken || (!scene.browsing && t === reserved)) {
        const free = this.playlist();
        this.current = (free.find((q) => q.id === this.lastFree) ?? free[0])?.id ?? '';
      }
      if (this.current && this.current !== reserved?.id) this.lastFree = this.current;
    }

    const bossUrl = reserved && !reserved.broken ? reserved.url : null;
    const fighting = scene.boss !== null && !scene.browsing;
    if (main.ended && this.playing && !(fighting && bossUrl)) {
      if (this.order !== 'loop') this.skip(1, scene.browsing);
      main.time = 0;
    }
    const url = this.track(this.current)?.url ?? null;
    if (main.url !== url) {
      main.load(url);
      this.fade[0] = 0;
    }

    let rewind = scene.boss !== null && scene.boss !== this.bossId;
    if (scene.boss !== this.bossId) this.fallbackDone = false;
    this.bossId = scene.boss;
    if (boss.url !== bossUrl) {
      boss.load(bossUrl);
      this.fade[1] = 0;
      rewind = true;
    }
    if (bossUrl && (rewind || (fighting && boss.ended))) boss.time = this.offset();

    const active = !this.playing ? null : fighting && bossUrl ? boss : url ? main : null;

    const mood = scene.browsing || scene.situation === 'menu' ? MOODS.play
      : scene.situation === 'pause' ? MOODS.pause
        : scene.situation === 'dead' ? MOODS.dead
          : scene.danger ? MOODS.danger : MOODS.play;
    const [level, cutoff, speed, secs] = mood;
    const ease = Math.min(1, (dt * 3) / secs);
    this.level += (level - this.level) * ease;
    this.speed += (speed - this.speed) * ease;
    this.shake = Math.max(0, this.shake - dt);
    const rate = this.speed * (1 + (this.shake ? 0.2 * Math.sin(this.shake * 16) : 0));

    [main, boss].forEach((deck, i) => {
      // The incoming deck waits for the outgoing one to reach silence, so they never overlap.
      const other = i ? main : boss;
      const on = deck === active && other.paused;
      this.fade[i] = Math.max(0, Math.min(1, this.fade[i] + (on ? dt : -dt) / FADE));
      const gainDb = (i ? reserved : this.track(this.current))?.gainDb ?? 0;
      deck.volume = Math.min(1, scene.volume * 0.6 * this.level * this.fade[i] * 10 ** (gainDb / 20));
      deck.rate = rate;
      deck.muffle(cutoff, secs);
      if (on) {
        if (deck.paused) deck.play();
      } else if (!this.fade[i] && !deck.paused) deck.pause();
    });

    if (fighting && !bossUrl && this.ready && !this.fallbackDone) {
      this.fallbackDone = true;
      return 'fallback';
    }
    return null;
  }
}
