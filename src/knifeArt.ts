// Procedural knives, drawn at low resolution so they stay chunky. Drop-in art replaces them, see sprites/README.md.
import { knifePose, type KnifeAnim, type KnifeModel, type KnifeSkin, type Loadout } from './knives.ts';
import { isCustom, sprite } from './sprites.ts';
import { hsl, makeCanvas } from './text.ts';

type Ctx = CanvasRenderingContext2D;
type Points = [number, number][];

const SIZE = 64; // knives point left, grip to the right of the centre

interface Shape { blade: Points; handle: Points; ring?: [number, number]; guard?: Points; }

const SHAPES: Record<KnifeModel, Shape> = {
  default: {
    blade: [[2, 34], [10, 27], [36, 26], [36, 37], [14, 38]],
    guard: [[36, 23], [40, 23], [40, 40], [36, 40]],
    handle: [[40, 27], [60, 28], [61, 36], [40, 37]],
  },
  butterfly: {
    blade: [[2, 30], [20, 26], [34, 28], [34, 35], [16, 36]],
    handle: [[34, 28], [62, 26], [63, 31], [34, 32]], // the second handle swings open, see draw
  },
  karambit: {
    blade: [[5, 52], [8, 36], [20, 26], [36, 24], [37, 33], [24, 36], [15, 41]],
    handle: [[36, 24], [50, 29], [54, 37], [46, 40], [37, 33]],
    ring: [54, 40],
  },
  bayonet: {
    blade: [[0, 32], [9, 28], [40, 28], [40, 35], [8, 35]],
    guard: [[40, 20], [43, 20], [43, 40], [40, 40]],
    handle: [[43, 28], [62, 28], [62, 35], [43, 35]],
  },
  m9: {
    blade: [[1, 34], [12, 24], [18, 27], [22, 23], [26, 27], [30, 23], [34, 27], [40, 25], [40, 40], [12, 40]],
    guard: [[40, 20], [44, 20], [44, 44], [40, 44]],
    handle: [[44, 27], [63, 26], [63, 39], [44, 38]],
  },
  flip: {
    blade: [[6, 36], [14, 27], [34, 26], [36, 36], [18, 39]],
    handle: [[34, 26], [56, 29], [60, 36], [52, 40], [34, 36]],
  },
  daggers: {
    blade: [[4, 32], [24, 22], [32, 28], [32, 36], [24, 42]],
    guard: [[32, 26], [36, 26], [36, 38], [32, 38]],
    handle: [[36, 29], [46, 29], [46, 21], [52, 21], [52, 43], [46, 43], [46, 35], [36, 35]],
  },
  talon: {
    blade: [[4, 46], [10, 30], [24, 22], [38, 24], [38, 34], [28, 34], [18, 36], [11, 40]],
    handle: [[38, 24], [52, 24], [60, 30], [58, 36], [46, 34], [38, 34]],
    ring: [58, 27],
  },
};

const [skinCanvas, sg] = makeCanvas(SIZE, SIZE);

/** Fill the whole canvas with one finish. */
function paint(skin: KnifeSkin, t: number): void {
  const g = sg;
  const fill = (stops: string[], slant = 20) => {
    const grad = g.createLinearGradient(0, 0, SIZE, slant);
    stops.forEach((c, i) => grad.addColorStop(i / (stops.length - 1), c));
    g.fillStyle = grad;
    g.fillRect(0, 0, SIZE, SIZE);
  };
  const stroke = (color: string, width: number, points: Points) => {
    g.strokeStyle = color;
    g.lineWidth = width;
    g.beginPath();
    points.forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y)));
    g.stroke();
  };
  const block = (color: string, x: number, y: number, w: number, h: number) => { g.fillStyle = color; g.fillRect(x, y, w, h); };
  /** Repeatable scatter, so finishes do not boil between frames. */
  const rand = (i: number, n: number) => ((Math.sin(i * 91.7 + n * 13.3) * 43758.5) % 1 + 1) % 1;
  switch (skin) {
    case 'steel': fill(['#f4f6ff', '#9aa0b4', '#e2e6f4', '#6d7388']); break;
    case 'blue': fill(['#bfe0ff', '#2d5fb0', '#6ea6ee', '#12275a']); break;
    case 'blackout': fill(['#3a3a44', '#0c0c12', '#24242c']); break;
    case 'fade': fill(['#ffe14d', '#ff4db8', '#7a4dff', '#2fd0ff'], 8); break;
    case 'ultraviolet': fill(['#c77dff', '#5a0fa8', '#22003f', '#9d2bff']); break;
    case 'crimson':
      fill(['#d81e3a', '#6e0614']);
      for (let i = 0; i < 9; i++) stroke('#170004', 1, [[30, 32], [30 + Math.cos(i * 0.7) * 48, 32 + Math.sin(i * 0.7) * 48]]);
      for (let r = 7; r < 44; r += 8) stroke('#170004', 1, Array.from({ length: 10 }, (_, i): [number, number] => [30 + Math.cos(i * 0.7) * r, 32 + Math.sin(i * 0.7) * r]));
      break;
    case 'damascus':
      fill(['#c9ccd6', '#8b8f9c']);
      for (let i = -2; i < 18; i++) stroke('#43464f', 1, Array.from({ length: 17 }, (_, x): [number, number] => [x * 4, i * 4 + Math.sin(x * 0.9 + i) * 3]));
      break;
    case 'marble':
      fill(['#1438c8', '#c8102e', '#ffb300', '#1438c8'], 40);
      for (let i = 0; i < 8; i++) stroke(i % 2 ? '#ffffffa0' : '#10002080', 1 + rand(i, 1) * 3, Array.from({ length: 9 }, (_, x): [number, number] => [x * 8, rand(i, 2) * SIZE + Math.sin(x + i * 2) * 8]));
      break;
    case 'neon':
      block('#5a1a9a', 0, 0, SIZE, SIZE);
      for (let i = 0; i < 70; i++) {
        const tick = Math.floor(t * 6);
        block(['#00ffe1', '#ff2bd0', '#b6ff00'][i % 3], (rand(i, tick) * SIZE) | 0, (rand(i, 3) * SIZE) | 0, 4 + rand(i, 4) * 16, 2);
      }
      break;
    case 'rgb':
      for (let x = 0; x < SIZE; x += 2) block(hsl(x * 8 + t * 220, 55), x, 0, 2, SIZE);
      break;
    case 'overflow': // token soup spilling past the edge
      block('#12662e', 0, 0, SIZE, SIZE);
      for (let i = 0; i < 90; i++) {
        const y = (rand(i, 5) * SIZE + t * (6 + rand(i, 6) * 14)) % SIZE;
        block(i % 7 ? '#8dffb0' : '#ff4d6d', ((rand(i, 7) * SIZE) | 0) & ~1, y | 0, 2, 3 + rand(i, 8) * 4);
      }
      break;
    case 'pirate':
      fill(['#fff1a8', '#d99a14', '#ffe066', '#8a5a00']);
      for (let i = 0; i < 6; i++) { // little doubloons
        g.strokeStyle = '#6b4300';
        g.beginPath();
        g.arc(8 + i * 10, 24 + (i % 3) * 8, 3, 0, 7);
        g.stroke();
      }
      break;
  }
}

function path(g: Ctx, points: Points): void {
  g.beginPath();
  points.forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y)));
  g.closePath();
}

/** Outlined polygon; a canvas is used as its texture. */
function solid(g: Ctx, points: Points, fill: string | HTMLCanvasElement | HTMLImageElement): void {
  path(g, points);
  g.strokeStyle = '#08040f';
  g.lineWidth = 3;
  g.stroke();
  if (typeof fill === 'string') {
    g.fillStyle = fill;
    g.fill();
  } else {
    g.save();
    g.clip();
    g.drawImage(fill, 0, 0, SIZE, SIZE);
    g.restore();
  }
}

const [knifeCanvas, kg] = makeCanvas(SIZE, SIZE);

/** One knife on its own canvas, at rest orientation. */
function knifeImage(model: KnifeModel, skin: KnifeSkin, t: number, fold: number): HTMLCanvasElement {
  const g = kg, shape = SHAPES[model];
  g.clearRect(0, 0, SIZE, SIZE);
  let texture: HTMLCanvasElement | HTMLImageElement = skinCanvas;
  if (isCustom(`skin-${skin}`)) texture = sprite(`skin-${skin}`);
  else paint(skin, t);

  // The blade turns about the pivot where it meets the handle.
  const pivot = shape.blade.reduce((a, b) => (b[0] > a[0] ? b : a));
  g.save();
  g.translate(pivot[0], 32);
  if (model === 'flip') g.rotate(fold * Math.PI);
  else if (model === 'butterfly') g.rotate(fold * 1.7);
  g.translate(-pivot[0], -32);
  solid(g, shape.blade, texture);
  g.fillStyle = '#ffffff90'; // edge highlight
  const [tip, next] = shape.blade;
  path(g, [tip, next, [(tip[0] + next[0]) / 2 + 3, (tip[1] + next[1]) / 2 + 3]]);
  g.fill();
  g.restore();

  if (shape.guard) solid(g, shape.guard, '#4a4a5c');
  if (model === 'butterfly') {
    g.save();
    g.translate(34, 32);
    g.rotate(-fold * 2.6);
    g.translate(-34, -32);
    solid(g, [[34, 32], [63, 33], [62, 38], [34, 36]], texture);
    g.restore();
  }
  solid(g, shape.handle, model === 'daggers' || model === 'butterfly' ? texture : '#2b2440');
  if (model !== 'daggers' && model !== 'butterfly') { // grip studs
    g.fillStyle = '#c8c2e0';
    const [a, b] = [shape.handle[0], shape.handle[shape.handle.length - 3] ?? shape.handle[1]];
    for (const f of [0.3, 0.7]) g.fillRect(a[0] + (b[0] - a[0]) * f, 31, 2, 2);
  }
  if (shape.ring) {
    for (const [width, color] of [[7, '#08040f'], [3, '#9a96ac']] as const) {
      g.strokeStyle = color;
      g.lineWidth = width;
      g.beginPath();
      g.arc(shape.ring[0], shape.ring[1], 5, 0, 7);
      g.stroke();
    }
  }
  return knifeCanvas;
}

export interface KnifeDraw {
  anim: KnifeAnim;
  /** 0..1 through the animation; 1 is at rest. */
  t: number;
  /** Seconds, for moving finishes. */
  time: number;
}

/** Draw a knife `size` pixels long, centred on (x, y). `tilt` is the resting angle. */
export function drawKnife(g: Ctx, knife: Loadout, x: number, y: number, size: number, d: KnifeDraw, tilt = 0): void {
  const p = knifePose(knife.model, d.anim, d.t);
  const custom = [`knife-${knife.model}-${knife.skin}`, `knife-${knife.model}`] as const;
  const own = custom.find(isCustom);
  const img = own ? sprite(own) : knifeImage(knife.model, knife.skin, d.time, p.fold);
  const h = (size * img.height) / img.width;
  const one = (dx: number, dy: number, mirror: number) => {
    g.save();
    g.translate(x + dx, y + dy);
    g.rotate(tilt + p.rot * mirror);
    g.scale(1, mirror * (Math.abs(p.flip) < 0.08 ? 0.08 : p.flip));
    g.drawImage(img, -size / 2, -h / 2, size, h);
    g.restore();
  };
  if (knife.model !== 'daggers') return one(p.x * size, p.y * size, 1);
  // A pair: the second trails half a stab behind.
  const q = knifePose(knife.model, d.anim, d.anim === 'attack' ? Math.max(0, d.t * 2 - 1) : d.t);
  one(p.x * size, p.y * size - size * 0.1, 1);
  one((q.x - 0.12) * size, q.y * size + size * 0.12, -1);
}
