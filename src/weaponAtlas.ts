// Pre-rendered weapon sprite sheets (tools/weapons/render.py). A weapon without a loaded atlas returns null,
// and the caller draws what it drew before.
import type { KnifeSkin } from './knives.ts';
import { makeCanvas } from './text.ts';

type Ctx = CanvasRenderingContext2D;

export interface Clip {
  frames: number;
  file: string;
  mask?: string;
  /** [left, top, width, height] of the frame that the sheet keeps; the rest is transparent. */
  box: [number, number, number, number];
  muzzle?: [number, number][];
}
export interface Atlas {
  frame: [number, number];
  columns: number;
  /** Where a frame sits on the 270-line view: x from the screen centre, y from the top. */
  window: { x: number; y: number; w: number; h: number };
  clips: Record<string, Clip>;
}

/** Seconds per idle loop. */
const IDLE_TIME = 1;
const MAX_SHEET = 8192;

const int = (n: unknown, max: number): n is number => Number.isInteger(n) && (n as number) > 0 && (n as number) <= max;

/** Local manifests are hand-made input: anything off means "no atlas", never a broken frame. */
export function parseAtlas(raw: unknown): Atlas | null {
  const a = raw as Atlas & { version?: number };
  if (!a || a.version !== 1 || !Array.isArray(a.frame) || !int(a.frame[0], 1024) || !int(a.frame[1], 1024)
    || !int(a.columns, 16) || !a.window || ![a.window.x, a.window.y, a.window.w, a.window.h].every(Number.isFinite) || a.window.w <= 0 || a.window.h <= 0
    || !a.clips?.idle) return null;
  const file = (f: unknown) => typeof f === 'string' && /^[\w-]+(\.mask)?\.png$/.test(f);
  const [fw, fh] = a.frame;
  const inside = (b: Clip['box']) => Array.isArray(b) && int(b[2], fw) && int(b[3], fh)
    && [b[0], b[1]].every((n) => Number.isInteger(n) && n >= 0) && b[0] + b[2] <= fw && b[1] + b[3] <= fh;
  const ok = Object.values(a.clips).every((c) => c && int(c.frames, 240) && inside(c.box) && file(c.file) && (c.mask === undefined || file(c.mask))
    && Math.ceil(c.frames / a.columns) * c.box[3] <= MAX_SHEET && a.columns * c.box[2] <= MAX_SHEET
    && (c.muzzle === undefined || (Array.isArray(c.muzzle) && c.muzzle.length === c.frames && c.muzzle.every((p) => Array.isArray(p) && p.length === 2 && p.every(Number.isFinite)))));
  return ok ? a : null;
}

/** Which clip and frame show `anim` at progress t. A clip the atlas lacks falls back to idle. */
export function frameAt(atlas: Atlas, anim: string, t: number, n: number, time: number): [name: string, index: number] {
  if (anim === 'idle' && atlas.clips.idle.frames > 1 && time % 7 >= IDLE_TIME) return ['idle', 0];
  let name = anim === 'attack' && n % 2 && atlas.clips.attack2 ? 'attack2' : anim;
  if (name !== 'idle' && atlas.clips[name]) {
    const last = atlas.clips[name].frames - 1;
    return [name, Math.round(Math.max(0, Math.min(1, t)) * last)];
  }
  name = 'idle';
  return [name, Math.floor((time % 7 / IDLE_TIME % 1) * atlas.clips.idle.frames)];
}

interface Loaded { atlas: Atlas; images: Map<string, HTMLImageElement> }
const cache = new Map<string, Loaded | null>();

function image(url: string, width: number, height: number): Promise<HTMLImageElement> {
  const img = new Image();
  img.src = url;
  return img.decode().then(() => {
    if (img.naturalWidth !== width || img.naturalHeight !== height) throw new Error(`${url}: not ${width}x${height}`);
    return img;
  });
}

async function fetchAtlas(manifest: unknown, url: (file: string) => string | undefined): Promise<Loaded> {
  const atlas = parseAtlas(manifest);
  if (!atlas) throw new Error('bad atlas.json');
  const images = new Map<string, HTMLImageElement>();
  await Promise.all(Object.values(atlas.clips).flatMap((c) => {
    const w = atlas.columns * c.box[2], h = Math.ceil(c.frames / atlas.columns) * c.box[3];
    return [[c.file, 1], ...(c.mask ? [[c.mask, 2]] : [])].map(async ([file, shrink]) => {
      const src = url(file as string);
      if (!src) throw new Error(`missing ${file}`);
      images.set(file as string, await image(src, Math.floor(w / +shrink), Math.floor(h / +shrink)));
    });
  }));
  return { atlas, images };
}

/** Committed renders, plus on the dev server only, your own under local-assets/ (git-ignored, never built). */
async function load(name: string): Promise<Loaded> {
  if (import.meta.env.DEV) {
    const dir = `/local-assets/weapons/${name}`;
    try {
      return await fetchAtlas(await (await fetch(`${dir}/atlas.json`)).json(), (f) => `${dir}/${f}`);
    } catch { /* none, or broken: use the committed one */ }
  }
  const manifests = import.meta.glob('./weapons/*/atlas.json', { eager: true, import: 'default' });
  const files = import.meta.glob('./weapons/*/*.png', { eager: true, query: '?url', import: 'default' }) as Record<string, string>;
  return fetchAtlas(manifests[`./weapons/${name}/atlas.json`], (f) => files[`./weapons/${name}/${f}`]);
}

function get(name: string): Loaded | null {
  if (!cache.has(name)) {
    cache.set(name, null);
    load(name).then((l) => cache.set(name, l), () => { /* no atlas for this weapon */ });
  }
  return cache.get(name)!;
}

let tinted: [HTMLCanvasElement, Ctx], finish: [HTMLCanvasElement, Ctx];

export interface SpriteRequest {
  /** Weapon kind or knife model. */
  name: string;
  skin?: KnifeSkin;
  /** Finish to paint through the mask sheet; passed in so this module stays free of the art code. */
  texture?: CanvasImageSource | null;
  anim: string;
  t: number;
  n: number;
  /** Seconds, for the idle loop and animated finishes. */
  time: number;
}

/** Draws one frame for a 270-line view scaled by `scale`, centred on cx with its floor at `bottom`. */
export function drawWeaponSprite(g: Ctx, q: SpriteRequest, cx: number, bottom: number, scale: number): { muzzle: [number, number] | null } | null {
  // A local `<name>-<skin>` render wins; otherwise the finish is painted through the mask sheet.
  const own = import.meta.env.DEV && q.skin ? get(`${q.name}-${q.skin}`) : null;
  const loaded = own ?? get(q.name);
  if (!loaded) return null;
  const { atlas, images } = loaded;
  const [name, i] = frameAt(atlas, q.anim, q.t, q.n, q.time);
  const clip = atlas.clips[name], [bx, by, fw, fh] = clip.box;
  const sx = (i % atlas.columns) * fw, sy = Math.floor(i / atlas.columns) * fh;
  let source: CanvasImageSource = images.get(clip.file)!, x = sx, y = sy;
  const texture = !own && clip.mask ? q.texture : null;
  if (texture) {
    if (!tinted || tinted[0].width !== fw || tinted[0].height !== fh) [tinted, finish] = [makeCanvas(fw, fh), makeCanvas(fw, fh)];
    const [fc, f] = finish, [tc, c] = tinted;
    f.globalCompositeOperation = 'copy';
    f.drawImage(images.get(clip.mask!)!, sx / 2, sy / 2, fw / 2, fh / 2, 0, 0, fw, fh);
    f.globalCompositeOperation = 'source-in';
    f.drawImage(texture, 0, 0, fw, fh);
    c.globalCompositeOperation = 'copy';
    c.drawImage(source, sx, sy, fw, fh, 0, 0, fw, fh);
    c.globalCompositeOperation = 'multiply';
    c.drawImage(fc, 0, 0);
    [source, x, y] = [tc, 0, 0];
  }
  const w = atlas.window;
  g.imageSmoothingEnabled = true;
  g.imageSmoothingQuality = 'high';
  const k = (w.w / atlas.frame[0]) * scale; // screen pixels per sheet pixel
  g.drawImage(source, x, y, fw, fh, cx + w.x * scale + bx * k, bottom - (270 - w.y) * scale + by * k, fw * k, fh * k);
  const m = clip.muzzle?.[i];
  return { muzzle: m ? [cx + m[0] * scale, bottom - (270 - m[1]) * scale] : null };
}
