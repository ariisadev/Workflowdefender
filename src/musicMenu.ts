// The MUSIC page, opened from the main and pause menus.
import { ORDERS } from './music.ts';
import { importTracks, jukebox, removeTrack, spectrum } from './musicPlayer.ts';
import { drawConfetti, type Button, type Item } from './screens.ts';
import { hsl, neonBox, rainbow, text, textWidth, wrap } from './text.ts';

type Ctx = CanvasRenderingContext2D;
export interface MusicSettings { music: number; musicMuted: boolean; }

let message = '';
/** Id awaiting a second press of REMOVE. */
let doomed = '';
let picker: HTMLInputElement | null = null;

export function openMusic(): void {
  message = doomed = '';
}

function pickFiles(): void {
  if (!picker) {
    picker = document.createElement('input');
    picker.type = 'file';
    picker.multiple = true;
    picker.accept = '.mp3,.ogg,.wav,.json,audio/mpeg,audio/ogg,audio/wav';
    picker.onchange = async () => {
      message = 'IMPORTING...';
      message = await importTracks([...picker!.files!]);
      picker!.value = ''; // so the same file can be picked again after removing it
    };
  }
  // A touch only counts as a gesture once the finger lifts.
  if (navigator.userActivation?.isActive === false) addEventListener('pointerup', () => picker!.click(), { once: true });
  else picker.click();
}

const short = (s: string, max: number) => (s.length > max ? `${s.slice(0, max - 2)}..` : s);
const clock = (s: number) => (Number.isFinite(s) ? `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}` : '-:--');

/** Rows in the order `drawMusic` lays them out: three transport buttons, then a column. */
export function musicItems(settings: MusicSettings, save: () => void, back: () => void): Item[] {
  const boss = jukebox.encounterTrack();
  const current = jukebox.track(jukebox.current);
  const skip = (dir: number) => () => { doomed = ''; jukebox.skip(dir, true); };
  return [
    { label: '<<', act: skip(-1) },
    { label: jukebox.playing ? 'PAUSE' : 'PLAY', act: () => jukebox.toggle() },
    { label: '>>', act: skip(1) },
    { label: `PLAYBACK: ${jukebox.order === 'loop' ? 'LOOP ONE' : jukebox.order.toUpperCase()}`, adjust: (d) => {
      jukebox.order = ORDERS[(ORDERS.indexOf(jukebox.order) + d + ORDERS.length) % ORDERS.length];
    } },
    { label: `MUSIC VOLUME: ${Math.round(settings.music * 100)}%`, adjust: (d) => {
      settings.music = Math.round(Math.max(0, Math.min(1, settings.music + d * 0.1)) * 10) / 10;
      settings.musicMuted = false;
      save();
    } },
    { label: `MUTE MUSIC: ${settings.musicMuted ? 'ON' : 'OFF'}`, act: () => { settings.musicMuted = !settings.musicMuted; save(); } },
    { label: `JONKLER: ${boss ? short(boss.title, 28) : 'NO TRACK'}`, adjust: (d) => {
      const ids = ['', ...jukebox.tracks.map((t) => t.id)];
      jukebox.encounter = ids[(ids.indexOf(boss?.id ?? '') + d + ids.length) % ids.length];
    } },
    { label: `JONKLER STARTS AT ${clock(jukebox.start)}`, adjust: (d) => {
      const end = boss?.duration ?? Infinity;
      jukebox.start = Math.max(0, Math.min(end - 1, jukebox.start + d * 5));
      if (boss && boss.id === jukebox.current) jukebox.main.time = jukebox.start; // hear where that is
    } },
    { label: 'IMPORT FILES', act: pickFiles },
    { label: doomed && doomed === current?.id ? 'PRESS AGAIN TO REMOVE' : 'REMOVE THIS TRACK', act: async () => {
      if (!current) return;
      if (current.imported && doomed !== current.id) { doomed = current.id; return; }
      doomed = '';
      message = await removeTrack(current.id);
    } },
    { label: 'BACK', act: back },
  ];
}

export function drawMusic(g: Ctx, t: number, calm: boolean, items: Item[], selected: number, over: boolean): Button[] {
  const W = g.canvas.width, H = g.canvas.height, c = W / 2, y = Math.round((H - 270) / 2), hue = t * (calm ? 8 : 40);
  g.fillStyle = over ? 'rgb(5 1 16 / 0.85)' : '#04020d';
  g.fillRect(0, 0, W, H);
  if (!over) drawConfetti(g, t, calm);
  text(g, 'MUSIC', c, y + 10, 2, 'rainbow', 'center', hue + 100);

  // Now playing
  const bw = Math.min(W - 16, 344), x = Math.round(c - bw / 2), inner = bw - 16, chars = Math.floor(inner / 7);
  neonBox(g, x, y + 28, bw, 78, 'rainbow', hue + 30);
  const track = jukebox.track(jukebox.current), deck = jukebox.main;
  const sounding = jukebox.playing && !deck.paused;
  const state = sounding ? '> NOW PLAYING' : jukebox.playing && track ? '> LOADING' : 'PAUSED';
  text(g, state, x + 8, y + 33, 1, sounding ? '#7dffb2' : '#8f86b0');
  const at = jukebox.tracks.indexOf(track!);
  const tag = !track ? '' : track === jukebox.encounterTrack() ? 'JONKLER ONLY ' : track.imported ? 'IMPORTED ' : '';
  text(g, `${tag}${at + 1}/${jukebox.tracks.length}`, x + bw - 8, y + 33, 1, '#ffe14d', 'right');
  const title = wrap(track?.title ?? 'NO TRACKS', chars);
  title.slice(0, 2).forEach((line, i) => text(g, i === 1 && title.length > 2 ? short(line + '..', chars) : line,
    c, y + 45 + i * 10, 1, 'rainbow', 'center', hue * 2));
  text(g, short(track?.artist ?? 'import ur own mp3, ogg or wav', chars), c, y + (title.length > 1 ? 66 : 56), 1, '#c9bfe8', 'center');

  const bands = spectrum(), n = 32, step = inner / n;
  for (let i = 0; i < n; i++) {
    const h = 1 + Math.round(((bands[i] ?? 0) / 255) * (title.length > 1 ? 10 : 17));
    g.fillStyle = hsl(hue * 2 + i * 11);
    g.fillRect(x + 8 + Math.round(i * step), y + 85 - h, Math.max(1, Math.floor(step) - 2), h);
  }
  const total = track?.duration ?? deck.duration, done = track && total ? Math.min(1, deck.time / total) || 0 : 0;
  g.fillStyle = '#000';
  g.fillRect(x + 8, y + 88, inner, 4);
  g.fillStyle = rainbow(g, x, bw, hue);
  g.fillRect(x + 8, y + 88, inner * done, 4);
  text(g, clock(track ? deck.time : NaN), x + 8, y + 96, 1, '#fff');
  text(g, clock(track ? total : NaN), x + bw - 8, y + 96, 1, '#fff', 'right');

  const buttons = items.map((it, i) => {
    const on = i === selected, label = it.adjust ? `< ${it.label} >` : it.label;
    const row = i < 3;
    const w = row ? 70 : Math.max(textWidth(label) + 28, 210);
    const left = row ? c - 113 + i * 78 : c - w / 2, top = row ? y + 110 : y + 127 + (i - 3) * 14;
    if (on) neonBox(g, left, top, w, 14, 'rainbow', hue, '#1a0a30d0');
    else if (row) neonBox(g, left, top, w, 14, 255, hue);
    text(g, label, left + w / 2, top + 3, 1, on ? 'rainbow' : '#d9d0f5', 'center', hue * 2);
    return { x: left, y: top, w, h: 14, id: i };
  });
  text(g, message, c, y + 244, 1, '#ffe14d', 'center');
  return buttons;
}
