// Procedural knives in 64-unit coordinates, rendered at 4x. Drop-in art replaces them, see sprites/README.md.
import type { KnifeModel, KnifeSkin, Loadout, Pose } from './knives.ts';
import { capsule, sleeve } from './mesh.ts';
import { isCustom, sprite } from './sprites.ts';
import { hsl, makeCanvas } from './text.ts';

type Ctx = CanvasRenderingContext2D;
type Points = [number, number][];

const SIZE = 64; // knives point left, grip to the right of the centre
const DETAIL = 4; // canvas pixels per unit

/** SVG path data. `edge` is the sharpened side of the blade, `grind` the line where its bevel starts. */
interface Shape {
  blade: string; edge: string; grind: string; handle: string; guard?: string;
  /** Where a folding blade turns. */
  pivot: number;
  ring?: [number, number];
  /** Cut through the metal. */
  holes?: string;
  /** Dark recesses: fullers, liners, grip grooves. */
  grooves?: string;
  pins: [number, number][];
}

const SHAPES: Record<KnifeModel, Shape> = {
  default: { // tanto-pointed field knife
    blade: 'M3 36 L11 27.5 Q13 26 16 26 L37 26 L37 37.5 L13 38 Z',
    edge: 'M3 36 L13 38 L37 37.5', grind: 'M37 34 L13.5 34.5 L7 31.5',
    grooves: 'M18 29 L34 29', guard: 'M36 22.5 Q38 21.5 40 22.5 L40.5 41.5 Q38 42.5 36 41.5 Z',
    handle: 'M40 27 Q45 29 50 27.5 Q55 26 61 27.5 Q63 32 61 37 Q55 39 50 37 Q45 35.5 40 37.5 Z',
    pivot: 37, pins: [[44, 32], [57, 32]],
  },
  butterfly: {
    blade: 'M2 30 Q9 26.5 19 27 L35 28 L35 35.5 L17 36 Q7 35 2 30 Z',
    edge: 'M2 30 Q7 35 17 36 L35 35.5', grind: 'M35 33 L16 33 Q9 32.5 5 30.5',
    grooves: 'M17 30 L31 30.5',
    handle: 'M33 27.5 L59 25.5 Q63 25.5 63 28.5 Q63 31 59 31 L33 32 Z',
    holes: 'M39 29.8 L43 29.5 M46 29.3 L50 29 M53 28.8 L57 28.5',
    pivot: 35, pins: [[35.5, 30], [60, 28.3]],
  },
  karambit: { // claw blade and finger ring
    blade: 'M5 53 C3 36 17 23 37 23.5 L38 33.5 C27 33 19 38 15 43 C12 47 9 51 5 53 Z',
    edge: 'M38 33.5 C27 33 19 38 15 43 C12 47 9 51 5 53', grind: 'M37 30.5 C26 29.5 16 36 10 46',
    grooves: 'M14 36 C19 29 27 27 34 26.5',
    handle: 'M37 23.5 C47 23 55 30 57 37 L49 43 Q48 38 45 37 Q44 34 41 34 Q40 33 38 33.5 Z',
    pivot: 38, ring: [54, 43], pins: [[41, 28.5], [50, 35]],
  },
  bayonet: { // long clip point, straight crossguard with muzzle ring
    blade: 'M1 32.5 Q6 30.5 11 27.5 L41 27.5 L41 36 L10 36 Q4 35.5 1 32.5 Z',
    edge: 'M1 32.5 Q4 35.5 10 36 L41 36', grind: 'M41 33.5 L10 33.5 L4 32.8',
    grooves: 'M13 30.5 L37 30.5',
    guard: 'M39.5 19 Q42 15.5 44.5 19 Q46 22 43.5 24 L43.5 41 L40 41 L40 24 Q38 22 39.5 19 Z',
    handle: 'M43 27.5 L59 27.5 Q63 28 63 31.5 Q63 35.5 59 36 L43 36 Z',
    pivot: 41, pins: [[47, 31.7], [59, 31.7]],
  },
  m9: { // broad clip point, sawback and wire-cutter slot
    blade: 'M1 33 Q7 31.5 13 24.5 L18 24.5 L20 27 L22 24.5 L24 27 L26 24.5 L28 27 L30 24.5 L32 27 L34 25 L41 25 L41 40 L14 40 Q5 39 1 33 Z',
    edge: 'M1 33 Q5 39 14 40 L41 40', grind: 'M41 36.5 L13 36.5 L5 34',
    holes: 'M11.5 32 L17 32', grooves: 'M22 31 L36 31',
    guard: 'M40 20 Q42 18.5 44 20 L44.5 44 Q42 45.5 40 44 Z',
    handle: 'M44 26.5 L58 26 L59 24.5 L62.5 25 L63 39.5 L59 40 L58 38.5 L44 38 Z',
    pivot: 41, pins: [[60.5, 32.2]],
  },
  flip: { // drop-point folder
    blade: 'M6 35.5 C10 29 18 25.5 26 26 L36 27 L36 36 L22 38.5 C14 39 9 38 6 35.5 Z',
    edge: 'M6 35.5 C9 38 14 39 22 38.5 L36 36', grind: 'M36 33 L21 35 C14 36 10 36 8 35',
    grooves: 'M17 30 Q21 28.5 26 29',
    handle: 'M34 26.5 Q46 25 55 29 Q62 32 60 37 Q58 41 52 40.5 Q43 36 34 36.5 Z',
    pivot: 36, pins: [[37.5, 31.5], [55, 35.5]],
  },
  daggers: { // push dagger: leaf blade, T grip across the fist
    blade: 'M3 32 Q14 23 25 22 Q30 26 33 29 L33 35 Q30 38 25 42 Q14 41 3 32 Z',
    edge: 'M3 32 Q14 41 25 42 Q30 38 33 35', grind: 'M32 33 Q22 38.5 9 33',
    grooves: 'M8 32 L30 32',
    handle: 'M33 29 L45 29 L45 22 Q48.5 18.5 52 22 Q53.5 32 52 42 Q48.5 45.5 45 42 L45 35 L33 35 Z',
    pivot: 33, pins: [[48.5, 24], [48.5, 40]],
  },
  talon: { // hawkbill with ring
    blade: 'M4 47 C5 31 20 20 39 23.5 L39 34 C30 33.5 25 33 19 36 C13 39 8 42 4 47 Z',
    edge: 'M39 34 C30 33.5 25 33 19 36 C13 39 8 42 4 47', grind: 'M38 31 C27 29.5 16 33 9 41',
    grooves: 'M15 32 C21 26 29 25 36 26.5',
    handle: 'M38 23.5 Q49 21.5 56 26 Q60 31 57 36 Q52 38 48 34.5 Q44 33 38 34 Z',
    pivot: 39, ring: [56, 27], pins: [[42, 28.5], [50, 29]],
  },
};

const [skinCanvas, sg] = makeCanvas(SIZE * DETAIL, SIZE * DETAIL);
sg.imageSmoothingEnabled = true;

/** Fill the whole canvas with one finish. */
function paint(skin: KnifeSkin, t: number): void {
  const g = sg;
  g.setTransform(DETAIL, 0, 0, DETAIL, 0, 0);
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

/** The finish as a texture, for tinting the rendered knife sprites. Null for plain steel. */
export function skinTexture(skin: KnifeSkin, t: number): HTMLCanvasElement | HTMLImageElement | null {
  if (isCustom(`skin-${skin}`)) return sprite(`skin-${skin}`);
  if (skin === 'steel') return null;
  paint(skin, t);
  return skinCanvas;
}

const OUTLINE = '#08040f';

/** Stroke SVG path data. */
function line(g: Ctx, d: string, color: string, width: number): void {
  g.strokeStyle = color;
  g.lineWidth = width;
  g.stroke(new Path2D(d));
}

/** Outlined shape; a canvas or image is used as its texture, colours as a top-to-bottom gradient. */
function solid(g: Ctx, d: string, fill: string[] | HTMLCanvasElement | HTMLImageElement, inside?: () => void): void {
  const p = new Path2D(d);
  g.strokeStyle = OUTLINE;
  g.lineWidth = 2;
  g.stroke(p);
  g.save();
  g.clip(p);
  if (Array.isArray(fill)) {
    const grad = g.createLinearGradient(0, 22, 0, 42);
    fill.forEach((c, i) => grad.addColorStop(i / (fill.length - 1), c));
    g.fillStyle = grad;
    g.fill(p);
  } else g.drawImage(fill, 0, 0, SIZE, SIZE);
  inside?.();
  g.restore();
}

/** A rivet or screw head. */
function pin(g: Ctx, [x, y]: [number, number]): void {
  for (const [r, color] of [[1.7, OUTLINE], [1.25, '#8d8aa0'], [0.6, '#f1effa']] as const) {
    g.fillStyle = color;
    g.beginPath();
    g.arc(x - (r < 1 ? 0.3 : 0), y - (r < 1 ? 0.3 : 0), r, 0, 7);
    g.fill();
  }
}

const METAL = ['#d9d8e6', '#77758a', '#3c3a4c'];
const GRIP = ['#514a6e', '#2b2440', '#151022'];

/** Pieces that can move against each other: the blade, the gripped handle and the butterfly's loose one. */
type Part = 'all' | 'blade' | 'grip' | 'loose';

const canvases = new Map<Part, [HTMLCanvasElement, Ctx]>();

/** A knife, or one piece of it, on its own canvas in the open position. */
function knifeImage(model: KnifeModel, skin: KnifeSkin, t: number, part: Part = 'all'): HTMLCanvasElement {
  let own = canvases.get(part);
  if (!own) {
    canvases.set(part, (own = makeCanvas(SIZE * DETAIL, SIZE * DETAIL)));
    own[1].imageSmoothingEnabled = true;
    own[1].lineJoin = own[1].lineCap = 'round';
  }
  const [knifeCanvas, g] = own, shape = SHAPES[model];
  const has = (p: Part) => part === 'all' || part === p;
  g.setTransform(DETAIL, 0, 0, DETAIL, 0, 0);
  g.clearRect(0, 0, SIZE, SIZE);
  let texture: HTMLCanvasElement | HTMLImageElement = skinCanvas;
  if (isCustom(`skin-${skin}`)) texture = sprite(`skin-${skin}`);
  else paint(skin, t);
  const skinned = model === 'daggers' || model === 'butterfly'; // handles wear the finish too

  if (has('blade')) {
    solid(g, shape.blade, texture, () => {
      // Ground bevel: a brighter strip between the grind line and the edge, then the honed edge itself.
      line(g, shape.edge, '#ffffff38', 6);
      line(g, shape.grind, '#0000008c', 0.7);
      line(g, shape.edge, '#ffffffd0', 1.1);
      if (shape.grooves) {
        line(g, shape.grooves, '#00000070', 1.6);
        g.translate(0, 0.9);
        line(g, shape.grooves, '#ffffff60', 0.4);
      }
    });
    if (shape.holes && model === 'm9') line(g, shape.holes, OUTLINE, 2.6);
  }
  if (model === 'butterfly' && has('loose')) {
    solid(g, 'M33 32 L59 33 Q63 33 63 35.5 Q63 38.5 59 38.5 L33 36 Z', texture);
    line(g, 'M39 34.5 L43 34.800 M46 35 L50 35.300 M53 35.5 L57 35.800', OUTLINE, 1.6);
    if (part === 'loose') pin(g, shape.pins[0]);
  }
  if (!has('grip')) return knifeCanvas;
  if (shape.guard) solid(g, shape.guard, METAL);
  solid(g, shape.handle, skinned ? texture : GRIP, () => {
    line(g, shape.handle, '#ffffff38', 1.4); // rounded scales
    if (skinned) return;
    // Cross-hatched grip
    for (let x = shape.pivot + 8; x < 58; x += 2.6) {
      line(g, `M${x} 18 l6 28`, '#00000066', 0.6);
      line(g, `M${x + 0.7} 18 l6 28`, '#ffffff1c', 0.4);
    }
  });
  if (shape.holes && model === 'butterfly') line(g, shape.holes, OUTLINE, 1.6);
  for (const p of shape.pins) pin(g, p);
  if (shape.ring) {
    for (const [width, color] of [[5.6, OUTLINE], [3.4, '#77758a'], [1, '#e8e6f5']] as const) {
      g.strokeStyle = color;
      g.lineWidth = width;
      g.beginPath();
      g.arc(shape.ring[0], shape.ring[1], 5, 0, 7);
      g.stroke();
    }
  }
  if (model === 'bayonet') { // muzzle ring on the crossguard
    g.fillStyle = OUTLINE;
    g.beginPath();
    g.arc(42, 20, 1.8, 0, 7);
    g.fill();
  }
  return knifeCanvas;
}

const customArt = (knife: Loadout) =>
  ([`knife-${knife.model}-${knife.skin}`, `knife-${knife.model}`] as const).find(isCustom);

/** Drop-in art is smoothed when large; small pixel art stays crisp. */
function blit(g: Ctx, img: HTMLCanvasElement | HTMLImageElement, own: boolean, x: number, y: number, w: number, h: number): void {
  g.imageSmoothingEnabled = !own || img.width >= 128;
  g.imageSmoothingQuality = 'high';
  g.drawImage(img, x, y, w, h);
}

/** A flat knife `size` pixels long, centred on (x, y), for the inventory cards. */
export function drawKnife(g: Ctx, knife: Loadout, x: number, y: number, size: number, time: number, tilt = 0): void {
  const own = customArt(knife);
  const img = own ? sprite(own) : knifeImage(knife.model, knife.skin, time);
  const h = (size * img.height) / img.width;
  const pair = knife.model === 'daggers';
  for (const side of pair ? [1, -1] : [0]) {
    g.save();
    g.translate(x - (side < 0 ? size * 0.12 : 0), y - side * size * 0.11);
    g.rotate(tilt);
    g.scale(1, side || 1);
    blit(g, img, !!own, -size / 2, -h / 2, size, h);
    g.restore();
  }
}

// ---------- in the hand ----------

interface Grip {
  /** Centre of the fist, in the art's 64-unit space. */
  at: [number, number];
  /** What the knife turns about: the ring, or the middle of the grip. */
  pivot: [number, number];
  /** Resting angle of the handle. */
  tilt: number;
  /** -1 holds it the other way up: the reverse grip. */
  flip: 1 | -1;
}

const held = (x: number, tilt: number, y = 32): Grip => ({ at: [x, y], pivot: [x, y], tilt, flip: 1 });

export const GRIPS: Record<KnifeModel, Grip> = {
  default: held(50, 0.85),
  butterfly: held(49, 0.75, 30),
  karambit: { at: [46, 31], pivot: [54, 43], tilt: 0.45, flip: 1 },
  bayonet: held(52, 0.7),
  m9: held(52, 0.75),
  flip: held(49, 0.85),
  daggers: held(48, 1.2),
  talon: { at: [47, 29], pivot: [56, 27], tilt: -0.35, flip: -1 },
};

const SKIN_TONE = '#d99a78', GLOVE = '#342a52', SLEEVE = '#4a2f7a';

/**
 * A fist holding a knife, the grip at (x, y). `scale` is pixels per art unit. `left` mirrors the whole
 * hand for the second dagger.
 */
function fist(g: Ctx, knife: Loadout, pose: Pose, x: number, y: number, scale: number, time: number, left: boolean): void {
  const grip = GRIPS[knife.model], shape = SHAPES[knife.model], own = customArt(knife);
  g.save();
  g.translate(x, y);
  g.scale(left ? -scale : scale, scale);
  g.rotate(pose.rot);

  // Arm and palm sit behind the knife. The arm follows the wrist only part of the way.
  g.save();
  g.rotate(-pose.rot * 0.65);
  sleeve(g, 3, 9, 16, 30, 6.2, 8, SKIN_TONE);
  sleeve(g, 13, 25, 90, 160, 9.5, 25, SLEEVE);
  capsule(g, 8, 28, 19, 21.5, 3.4, GLOVE); // cuff
  g.restore();
  g.save();
  g.rotate(grip.tilt);
  capsule(g, -5, 4, 7, 4.5, 6.2, GLOVE);
  g.restore();

  g.save();
  g.rotate(grip.tilt);
  const [px, py] = grip.pivot, [ax, ay] = grip.at;
  g.translate(px - ax, (py - ay) * grip.flip);
  g.rotate(pose.spin);
  const c = Math.cos(pose.turn);
  g.scale(1, grip.flip * (Math.abs(c) < 0.12 ? 0.12 : c)); // never quite edge-on: the spine keeps some width
  g.translate(-px, -py);
  const piece = (part: 'all' | 'blade' | 'grip' | 'loose', angle = 0) => {
    const img = own ? sprite(own) : knifeImage(knife.model, knife.skin, time, part);
    const h = (SIZE * img.height) / img.width;
    g.save();
    g.translate(shape.pivot, 32);
    g.rotate(angle);
    g.translate(-shape.pivot, -32);
    blit(g, img, !!own, 0, 32 - h / 2, SIZE, h);
    g.restore();
  };
  if (own) piece('all'); // drop-in art is one piece
  else if (knife.model === 'butterfly') {
    piece('loose', pose.bite);
    piece('blade', pose.fold);
    piece('grip');
  } else if (knife.model === 'flip') {
    piece('blade', pose.fold);
    piece('grip');
  } else piece('all');
  g.restore();

  // Fingers wrap over the handle.
  g.rotate(grip.tilt);
  for (let i = 0; i < 4; i++) {
    const fx = -7 + i * 4.6;
    capsule(g, fx + 0.6, 6.5, fx - 0.4, 1.5, 2.5, GLOVE);
    capsule(g, fx - 0.4, 1.5, fx - 1.2, -3.6, 2.2, SKIN_TONE);
  }
  if (knife.model === 'karambit' || knife.model === 'talon') { // index finger through the ring
    const rx = px - ax, ry = (py - ay) * grip.flip;
    capsule(g, rx - 3, ry + 5, rx, ry, 2.4, SKIN_TONE);
  }
  capsule(g, 8, 4, 1, -2, 2.9, GLOVE); // thumb
  capsule(g, 1, -2, -6, -4.6, 2.4, SKIN_TONE);
  g.restore();
}

/**
 * The held knife (both daggers) for a screen area `h` tall centred on `cx`, with its bottom at `bottom`.
 * Gameplay and the inventory preview both draw through here.
 */
export function drawHeldKnife(g: Ctx, knife: Loadout, poses: Pose[], cx: number, bottom: number, h: number, time: number): void {
  const unit = (h * 0.47) / SIZE, length = SIZE * unit;
  poses.forEach((p, side) => {
    const pair = poses.length > 1;
    const reach = h * (pair ? 0.44 : 0.31), mirror = side ? -1 : 1;
    fist(g, knife, p, cx + mirror * (reach + p.x * length), bottom - h * 0.25 + p.y * length, unit, time, side === 1);
  });
}
