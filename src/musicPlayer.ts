// Browser side of the music: two <audio> decks, imported files in IndexedDB, and dev-only discovery of music/.
// Nothing here touches the DOM until initMusic(), so node tests can import it.
import { isAudioFile, Jukebox, ORDERS, publicTracks, trackInfo, type Deck, type Scene, type Track, type TrackMetadata } from './music.ts';

const PREFS = 'perish-music';
export let jukebox: Jukebox;
let context: AudioContext | null = null;
let analyser: AnalyserNode | null = null;
let bins = new Uint8Array(0);
let saved = '';

// shortcut: <audio> looping leaves a short gap on MP3 padding; decode into buffers if a seamless loop matters.
class AudioDeck implements Deck {
  url: string | null = null;
  private el = new Audio();
  private filter: BiquadFilterNode | null = null;
  private cutoff = 20000;
  private pending = false;

  constructor() {
    this.el.crossOrigin = 'anonymous';
    this.el.preservesPitch = false; // so the death screen still sounds like a tape stopping
  }
  connect(ctx: AudioContext, out: AudioNode): void {
    this.filter = ctx.createBiquadFilter();
    this.filter.type = 'lowpass';
    this.filter.frequency.value = this.cutoff;
    ctx.createMediaElementSource(this.el).connect(this.filter).connect(out);
  }
  load(url: string | null): void {
    this.url = url;
    this.el.pause();
    if (url) this.el.src = url;
    else this.el.removeAttribute('src');
    this.el.load();
  }
  play(): void {
    if (this.pending || !this.url || this.failed) return;
    this.pending = true;
    this.el.play().catch(() => {}).finally(() => { this.pending = false; });
  }
  pause(): void { this.el.pause(); }
  get time() { return this.el.currentTime; }
  set time(t: number) { this.el.currentTime = t; }
  get duration() { return this.el.duration; }
  get paused() { return this.el.paused; }
  get ended() { return this.el.ended; }
  get failed() { return this.url !== null && this.el.error !== null; }
  get volume() { return this.el.volume; }
  set volume(v: number) { this.el.volume = v; }
  get rate() { return this.el.playbackRate; }
  set rate(r: number) { if (Math.abs(r - this.el.playbackRate) > 0.004) this.el.playbackRate = r; }
  muffle(hz: number, secs: number): void {
    if (!this.filter || hz === this.cutoff) return;
    this.cutoff = hz;
    this.filter.frequency.setTargetAtTime(hz, context!.currentTime, secs / 3);
  }
}

const decks: AudioDeck[] = [];

/** Called once, from the first user gesture. */
export function connectMusic(ctx: AudioContext): void {
  if (!decks.length) return;
  context = ctx;
  analyser = ctx.createAnalyser();
  analyser.fftSize = 128;
  analyser.connect(ctx.destination);
  bins = new Uint8Array(analyser.frequencyBinCount);
  for (const d of decks) d.connect(ctx, analyser);
}

/** 0..255 per frequency band, for the visualizer. */
export function spectrum(): Uint8Array {
  analyser?.getByteFrequencyData(bins);
  return bins;
}

// ---------- storage ----------

interface Stored { id: string; file: string; blob: Blob; meta?: TrackMetadata; }

async function db<T>(mode: IDBTransactionMode, run: (store: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const open = indexedDB.open(PREFS, 1);
  open.onupgradeneeded = () => { open.result.createObjectStore('tracks', { keyPath: 'id' }); };
  const base = await new Promise<IDBDatabase>((res, rej) => {
    open.onsuccess = () => res(open.result);
    open.onerror = () => rej(open.error);
  });
  try {
    return await new Promise<T>((res, rej) => {
      const tx = base.transaction('tracks', mode), request = run(tx.objectStore('tracks'));
      tx.oncomplete = () => res(request.result);
      tx.onabort = tx.onerror = () => rej(tx.error);
    });
  } finally {
    base.close();
  }
}

/** Duration in seconds, null if the browser cannot play it, undefined if it did not say in time. */
function probe(url: string): Promise<number | null | undefined> {
  return new Promise((res) => {
    const a = new Audio();
    const done = (d: number | null | undefined) => { clearTimeout(timer); a.onloadedmetadata = a.onerror = null; a.removeAttribute('src'); res(d); };
    const timer = setTimeout(done, 10_000, undefined);
    a.onloadedmetadata = () => done(Number.isFinite(a.duration) ? a.duration : undefined);
    a.onerror = () => done(null);
    a.crossOrigin = 'anonymous';
    a.preload = 'metadata';
    a.src = url;
  });
}

async function measure(t: Track): Promise<void> {
  const d = await probe(t.url);
  if (d === null) t.broken = true;
  else t.duration = d;
}

/** Files in the local music/ folder, listed by the dev server only (see vite.config.ts). */
async function discover(): Promise<Track[]> {
  try {
    const list: ({ file: string } & TrackMetadata)[] = await (await fetch('__music')).json();
    return list.map((f) => ({ id: `file:${f.file}`, url: `music/${encodeURIComponent(f.file)}`, ...trackInfo(f.file, f) }));
  } catch {
    return [];
  }
}

async function discoverPublic(): Promise<Track[]> {
  const configured = import.meta.env.VITE_SOUNDTRACK_MANIFEST_URL || `${import.meta.env.BASE_URL}soundtrack/tracks.json`;
  try {
    const url = new URL(configured, location.href);
    if (!['https:', 'http:'].includes(url.protocol) || url.username || url.password) return [];
    const response = await fetch(url, { credentials: 'omit', signal: AbortSignal.timeout(5000) });
    return response.ok ? publicTracks(await response.json(), new URL(response.url || url.href)) : [];
  } catch {
    return [];
  }
}

async function library(): Promise<void> {
  let stored: Stored[] = [];
  try { stored = await db<Stored[]>('readonly', (s) => s.getAll()); } catch { /* storage blocked: imports last the session */ }
  const tracks: Track[] = stored.map((s) => ({ id: s.id, url: URL.createObjectURL(s.blob), imported: true, ...trackInfo(s.file, s.meta) }));
  const [local, published] = await Promise.all([import.meta.env.DEV ? discover() : [], discoverPublic()]);
  tracks.push(...local, ...published);
  // Keep the user’s selected copy if both the browser and the dev folder have it.
  const preferred = (track: Track) => Number(track.id === jukebox.current || track.id === jukebox.encounter);
  tracks.sort((a, b) => preferred(b) - preferred(a));
  for (const t of tracks) {
    if (!jukebox.add(t) && t.imported) URL.revokeObjectURL(t.url);
  }
  jukebox.ready = true;
  await Promise.all(jukebox.tracks.map(measure));
}

export function initMusic(): void {
  decks.push(new AudioDeck(), new AudioDeck());
  jukebox = new Jukebox(decks[0], decks[1]);
  try {
    const p = JSON.parse(localStorage.getItem(PREFS) ?? '{}');
    if (typeof p.track === 'string') jukebox.current = p.track;
    if (ORDERS.includes(p.order)) jukebox.order = p.order;
    if (typeof p.encounter === 'string') jukebox.encounter = p.encounter;
    if (Number.isFinite(p.start) && p.start >= 0) jukebox.start = p.start;
  } catch { /* defaults */ }
  void library();
}

export function updateMusic(dt: number, scene: Scene): 'fallback' | null {
  const event = jukebox.update(dt, scene);
  const prefs = JSON.stringify({ track: jukebox.current, order: jukebox.order, encounter: jukebox.encounter, start: jukebox.start });
  if (jukebox.ready && prefs !== saved) {
    saved = prefs;
    try { localStorage.setItem(PREFS, prefs); } catch { /* not persisted */ }
  }
  return event;
}

/** Keeps the chosen files. Returns a line to show the player. */
export async function importTracks(files: Iterable<File>): Promise<string> {
  const batch = [...files];
  const sidecar = batch.find((file) => file.name === 'tracks.json');
  let metadata: Record<string, TrackMetadata> = {};
  let added = 0, problem = '';
  if (sidecar) {
    try {
      const parsed: unknown = JSON.parse(await sidecar.text());
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) throw new Error('Invalid metadata');
      metadata = parsed as Record<string, TrackMetadata>;
    } catch { problem = 'COULD NOT READ TRACKS.JSON'; }
  }
  for (const file of batch) {
    if (file === sidecar) continue;
    const entry = Object.hasOwn(metadata, file.name) ? metadata[file.name] : undefined;
    const info = trackInfo(file.name, entry ?? {});
    const { title, artist, gainDb } = info;
    const meta = { title, artist, gainDb };
    if (jukebox.hasTrack(info) || jukebox.tracks.some((t) => t.imported && t.name.toLowerCase() === info.name.toLowerCase())) {
      problem = 'ALREADY ADDED';
      continue;
    }
    const url = URL.createObjectURL(file);
    const duration = isAudioFile(file.name) ? await probe(url) : null;
    if (duration === null) {
      URL.revokeObjectURL(url);
      problem = 'UNSUPPORTED FILE (MP3, OGG, WAV)';
      continue;
    }
    const id = `user:${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
    if (!jukebox.add({ id, url, duration, imported: true, ...info })) {
      URL.revokeObjectURL(url);
      problem = 'ALREADY ADDED';
      continue;
    }
    added++;
    try {
      await db('readwrite', (s) => s.put({ id, file: file.name, blob: file, meta } satisfies Stored));
    } catch {
      problem = 'NOT SAVED: STORAGE FULL OR BLOCKED';
    }
  }
  return [added ? `ADDED ${added}` : '', problem].filter(Boolean).join(' • ');
}

export async function removeTrack(id: string): Promise<string> {
  const t = jukebox.track(id);
  if (!t?.imported) return 'ONLY IMPORTED TRACKS CAN BE REMOVED';
  try {
    await db('readwrite', (s) => s.delete(id));
  } catch {
    return 'COULD NOT REMOVE FROM STORAGE';
  }
  jukebox.remove(id);
  URL.revokeObjectURL(t.url);
  return 'REMOVED';
}
