import { floorTexel, hazardThings } from './hazards.ts';
import type { Enemy, GameState, WeaponKind } from './types.ts';
import { drawHeldKnife, skinTexture } from './knifeArt.ts';
import { knifePoses, loadout } from './knives.ts';
import { drawGun } from './gunArt.ts';
import { GUN_ANGLES, gunPose } from './gunAnim.ts';
import { actionOf, blender, current, type Action } from './viewmodel.ts';
import { drawWeaponSprite } from './weaponAtlas.ts';
import { FAKE_LABEL } from './jonkler.ts';
import { castRay } from './map.ts';
import { isCustom, sprite, type SpriteName } from './sprites.ts';
import { BLAST, ENEMIES, HYPER_SPEED, WALL_HEIGHT } from './config.ts';
import { flatten, hires } from './hires.ts';
import { hsl, makeCanvas, neonBox, rainbow, text, textWidth } from './text.ts';

type Ctx = CanvasRenderingContext2D;

// Packed ABGR colours by [hue 0..255][shade 0..31]
const SHADES = 32;
function palette(sat: number, light: number): Uint32Array {
  const out = new Uint32Array(256 * SHADES);
  for (let h = 0; h < 256; h++) {
    const f = (n: number) => {
      const k = (n + (h / 256) * 12) % 12;
      return light - sat * Math.min(light, 1 - light) * Math.max(-1, Math.min(k - 3, 9 - k, 1));
    };
    for (let s = 0; s < SHADES; s++) {
      const m = (s / (SHADES - 1)) * 255;
      const base = [8, 3, 18]; // fog colour
      const [r, g, b] = [f(0), f(8), f(4)].map((v, i) => Math.min(255, base[i] + v * m) | 0);
      out[h * SHADES + s] = (255 << 24) | (b << 16) | (g << 8) | r;
    }
  }
  return out;
}
const MORTAR = palette(1, 0.58);
const BRICK = palette(0.17, 0.38); // dark gray, faintly lit by the mortar
const FLOOR = palette(0.65, 0.17);
// HYPER and the legendary power-up soak the bricks and floor in colour.
const BRICK_HYPER = palette(0.55, 0.36);
const FLOOR_HYPER = palette(0.9, 0.24);
const VOID = (255 << 24) | (18 << 16) | (3 << 8) | 8;

// Brick surface brightness, 4 bricks x 8 rows of 32x16 texels: tone, bevel, grain, cracks and chips.
const TEX = new Float32Array(128 * 128);
for (let by = 0; by < 8; by++) {
  for (let bx = 0; bx < 4; bx++) {
    const tone = 0.62 + Math.random() * 0.26;
    const at = (x: number, y: number) => (by * 16 + y) * 128 + bx * 32 + x;
    for (let y = 0; y < 16; y++) {
      for (let x = 0; x < 32; x++) {
        const bevel = y < 4 ? 0.14 : y > 13 || x > 29 ? -0.2 : 0;
        TEX[at(x, y)] = tone + bevel + (Math.random() - 0.5) * 0.2 - (Math.random() < 0.035 ? 0.25 : 0);
      }
    }
    if (Math.random() < 0.6) {
      let x = 4 + Math.random() * 24;
      for (let y = 2; y < 15; y++, x += Math.random() * 3 - 1.5) TEX[at(Math.max(0, Math.min(31, x | 0)), y)] -= 0.34;
    }
  }
}

const BRICK_ROWS = 6, BRICKS_PER_CELL = 2.5;

let frame: ImageData;
let pixels: Uint32Array;
let zbuf: Float32Array;
let wallU: Float32Array;
let wallSide: Uint8Array;

export function resizeRenderer(w: number, h: number): void {
  frame = new ImageData(w, h);
  pixels = new Uint32Array(frame.data.buffer);
  zbuf = new Float32Array(w);
  wallU = new Float32Array(w);
  wallSide = new Uint8Array(w);
}

// Eased environment state, so speed jitter never makes the world flicker.
const env = { last: 0, phase: 0, fast: 0, combo: 0, slide: 0 };

const frac = (v: number) => v - Math.floor(v);

/** Built-in pixel art, enlarged hard-edged first so smooth scaling keeps its blocks crisp instead of blurring them. */
const crisped = new WeakMap<HTMLCanvasElement | HTMLImageElement, HTMLCanvasElement>();
function crisp(img: HTMLCanvasElement | HTMLImageElement): HTMLCanvasElement | HTMLImageElement {
  if (img.width >= 128) return img;
  let big = crisped.get(img);
  if (!big) {
    const [c, g] = makeCanvas(img.width * 8, img.height * 8);
    g.drawImage(img, 0, 0, c.width, c.height);
    crisped.set(img, (big = c));
  }
  return big;
}

const INTRO_TIME = 4;
const arrived = new WeakMap<Enemy, number>();

/** Washes the world green and purple for a few seconds after a Jonkler shows up. Fades, never flashes. */
function introTint(g: Ctx, s: GameState): void {
  const boss = s.enemies.find((e) => e.kind === 'jonkler');
  if (!boss) return;
  if (!arrived.has(boss)) arrived.set(boss, s.time);
  const age = s.time - arrived.get(boss)!;
  if (age >= INTRO_TIME) return;
  const W = g.canvas.width, H = g.canvas.height;
  const wash = g.createLinearGradient(0, 0, W, H);
  wash.addColorStop(0, '#20e040');
  wash.addColorStop(1, '#9020e0');
  g.globalCompositeOperation = 'color';
  g.globalAlpha = Math.min(1, age * 3, INTRO_TIME - age) * (s.reduced ? 0.4 : 0.75);
  g.fillStyle = wash;
  g.fillRect(0, 0, W, H);
  g.globalAlpha = 1;
  g.globalCompositeOperation = 'source-over';
}

export function renderWorld(g: Ctx, s: GameState): void {
  const W = frame.width, H = frame.height, p = s.player;
  const calm = s.reduced;
  const dangerous = s.powers.some((w) => w.kind === 'dangerous');
  const dt = Math.max(0, Math.min(0.1, s.time - env.last));
  env.last = s.time;
  env.fast += (Math.max(0, p.speed - 1) - env.fast) * Math.min(1, dt * 5);
  env.combo += ((s.multiplier - 1) / 8 - env.combo) * Math.min(1, dt * 3);
  env.slide += ((p.sliding ? 1 : 0) - env.slide) * Math.min(1, dt * 12);
  const speed = env.fast, combo = env.combo;
  env.phase += dt * (calm ? 6 : 24 + Math.min(speed, 3) * 26 + combo * 30 + (dangerous ? 60 : 0));
  const hyper = !calm && (dangerous || speed > HYPER_SPEED - 1);
  const halfFov = 0.68 + (calm ? 0 : Math.min(speed, 2.5) * 0.06 + env.slide * 0.07); // zoomies widen the view
  const tan = Math.tan(halfFov);
  // Portrait screens would get a letterbox-thin view, so never let the focal length drop below height.
  const focal = Math.max(W / 2 / tan, H * 0.72);
  const plane = W / 2 / focal;
  const cos = Math.cos(p.angle), sin = Math.sin(p.angle);
  const wobble = calm ? 0 : Math.sin(p.walked * 4) * 1.5 + (Math.random() - 0.5) * s.shake * 10;
  // Looking up and down shears the picture, which keeps walls vertical and the raycaster simple.
  const horizon = Math.round(H / 2 + Math.tan(p.pitch) * focal + wobble);
  const eye = Math.max(0.12, Math.min(WALL_HEIGHT - 0.08, p.z + p.eye - (calm ? 0 : p.landing * 0.12)));
  const time = env.phase;
  const surge = s.surge && s.surge.age < 2 ? s.surge : null;
  const surgeAt = surge ? surge.age * 15 : -99;
  const brick = hyper ? BRICK_HYPER : BRICK, floor = hyper ? FLOOR_HYPER : FLOOR;
  const waves = calm ? 6 : 14 + speed * 9 + combo * 14;

  // Floor and ceiling grid
  const hueBaseFor = (dy: number) => (dy > 0 ? 0 : 110) + time * 0.7;
  pixels.fill(VOID);
  for (let y = 0; y < H; y++) {
    const dy = y - horizon + 0.5;
    const height = dy > 0 ? eye : WALL_HEIGHT - eye;
    const dist = (height * focal) / Math.abs(dy);
    if (dist > 14) continue;
    // Widen each line to about one screen pixel so far lines stay solid instead of shimmering.
    const across = dist / focal, along = (dist * dist) / (height * focal);
    const halfX = Math.max(0.02, 0.75 * (across * Math.abs(sin) + along * Math.abs(cos)));
    const halfY = Math.max(0.02, 0.75 * (across * Math.abs(cos) + along * Math.abs(sin)));
    // Power-up shockwave rolling outwards over the floor and ceiling
    const lit = Math.abs(dist - surgeAt) < 1.3 ? (calm ? 3 : 9) : 0;
    const shade = Math.max(0, 1 - dist / 14);
    const strong = Math.min(31, (shade * ((dy > 0 ? 20 : 15) + combo * 7) + lit) | 0);
    const fadeX = (strong * Math.max(0, 1 - halfX * 2.4)) | 0, fadeY = (strong * 0.6 * Math.max(0, 1 - halfY * 2.4)) | 0;
    const ambient = Math.min(31, (Math.max(0, 1 - dist / 9) * (dy > 0 ? 20 : 11) + lit) | 0);
    const ground = (hueBaseFor(dy) + dist * 9) & 255;
    const hueBase = hueBaseFor(dy);
    let wx = p.x + dist * (cos + sin * plane), wy = p.y + dist * (sin - cos * plane);
    const stepX = (-2 * sin * plane * dist) / W, stepY = (2 * cos * plane * dist) / W;
    for (let x = 0, i = y * W; x < W; x++, i++, wx += stepX, wy += stepY) {
      if (fadeX && Math.abs(frac(wx * 1.5) - 0.5) > 0.5 - halfX) {
        pixels[i] = MORTAR[((hueBase + wx * 22) & 255) * SHADES + fadeX];
      } else if (fadeY && Math.abs(frac(wy * 1.5) - 0.5) > 0.5 - halfY) {
        pixels[i] = MORTAR[((hueBase + wy * 22 + 90) & 255) * SHADES + fadeY];
      } else {
        const tile = dy > 0 ? s.hazards.tiles[(wy | 0) * s.map.w + (wx | 0)] : 0;
        pixels[i] = tile ? floorTexel(tile, wx, wy, s.time, ambient / 31) : floor[ground * SHADES + ambient];
      }
    }
  }

  // Walls: cast first so brick joints can be widened to at least one pixel.
  for (let x = 0; x < W; x++) {
    const cam = ((x + 0.5) / W) * 2 - 1;
    const rx = cos - sin * plane * cam, ry = sin + cos * plane * cam;
    const hit = castRay(s.map, p.x, p.y, rx, ry);
    zbuf[x] = Math.max(hit.dist, 0.02);
    wallSide[x] = hit.side;
    wallU[x] = hit.side ? p.x + rx * hit.dist : p.y + ry * hit.dist;
  }
  for (let x = 0; x < W; x++) {
    const d = zbuf[x], unit = focal / d, tall = unit * WALL_HEIGHT, u = wallU[x] * BRICKS_PER_CELL;
    const next = x + 1 < W ? x + 1 : x - 1;
    let du = Math.abs(wallU[next] - wallU[x]) * BRICKS_PER_CELL;
    if (wallSide[next] !== wallSide[x] || du > 1) du = BRICKS_PER_CELL / focal * d;
    const joint = Math.min(0.5, Math.max(0.035, du * 0.75));
    const bed = Math.min(0.5, Math.max(0.075, (BRICK_ROWS / unit) * 0.8));
    // Purge and power-up shockwaves brighten the wall as they pass.
    const cam = ((x + 0.5) / W) * 2 - 1;
    const hx = p.x + (cos - sin * plane * cam) * d, hy = p.y + (sin + cos * plane * cam) * d;
    let glow = surge && Math.abs(Math.hypot(hx - surge.x, hy - surge.y) - surgeAt) < 1.5 ? 0.5 : 0;
    for (const r of s.rings) {
      if (r.age > 0 && Math.abs(Math.hypot(hx - r.x, hy - r.y) - r.age * 9) < 0.7) glow = Math.max(glow, 0.35 * (1 - r.age));
    }
    if (calm) glow *= 0.4;
    const light = Math.min(1, Math.max(0.1, 1 - d / 20) * (wallSide[x] ? 0.82 : 1) + glow);
    const lineShade = (light * Math.min(31, 25 + combo * 6 + speed * 3)) | 0, fillLight = Math.max(0, light - d * 0.028) * 31;
    const top = horizon - (WALL_HEIGHT - eye) * unit;
    const y0 = Math.max(0, Math.ceil(top)), y1 = Math.min(H, Math.ceil(top + tall));
    const evenJoint = frac(u) < joint, oddJoint = frac(u + 0.5) < joint;
    // Two crossing waves travel along the walls on top of the steady cycle.
    const hueBase = time + wallU[x] * 13 + (wallSide[x] ? 90 : 0) + glow * 120
      + Math.sin(wallU[x] * 0.7 - time * 0.045) * waves + Math.sin(wallU[x] * 1.9 + time * 0.07) * waves * 0.4;
    for (let y = y0, i = y0 * W + x; y < y1; y++, i += W) {
      const v = ((y + 0.5 - top) / unit) * BRICK_ROWS;
      const row = v | 0;
      const line = v - row < bed || (row & 1 ? oddJoint : evenJoint);
      const hue = (hueBase + v * 5) & 255;
      if (line) pixels[i] = MORTAR[hue * SHADES + lineShade];
      else {
        const tx = ((row & 1 ? u + 0.5 : u) * 32) & 127, ty = (v * 16) & 127;
        pixels[i] = brick[hue * SHADES + Math.min(31, (TEX[ty * 128 + tx] * fillLight) | 0)];
      }
    }
  }
  g.putImageData(frame, 0, 0);
  introTint(g, s);

  // Things in the world, far to near
  const project = (x: number, y: number) => {
    const dx = x - p.x, dy = y - p.y;
    const depth = dx * cos + dy * sin;
    return { depth, sx: W / 2 + ((dy * cos - dx * sin) * focal) / depth };
  };
  const screenY = (z: number, depth: number) => horizon + ((eye - z) * focal) / depth;
  const visible = (sx: number, depth: number) =>
    depth > 0.1 && sx >= 0 && sx < W && zbuf[sx | 0] > depth;

  const drawBillboard = (
    out: Ctx, img: HTMLCanvasElement | HTMLImageElement, sx: number, depth: number, z: number, height: number, stretch = 1,
  ) => {
    const h = (height * focal) / depth, w = (h * img.width * stretch) / img.height;
    const left = sx - w / 2, top = screenY(z + height, depth);
    const end = Math.min(W, Math.ceil(left + w));
    // Draw contiguous runs of columns that are in front of the walls.
    for (let x = Math.max(0, Math.floor(left)); x < end; x++) {
      if (zbuf[x] <= depth) continue;
      const from = x;
      while (x < end && zbuf[x] > depth) x++;
      const a = Math.max(from, left), b = Math.min(x, left + w);
      if (b > a) {
        out.drawImage(img, ((a - left) / w) * img.width, 0, ((b - a) / w) * img.width, img.height, a, top, b - a, h);
      }
    }
  };

  /** Subagents go on the sharp layer; only the part of the low-res one under them has to move below. */
  const drawActor = (
    img: HTMLCanvasElement | HTMLImageElement, sx: number, depth: number, z: number, height: number, stretch = 1, lit = false,
  ) => {
    const h = (height * focal) / depth, w = (h * img.width * stretch) / img.height;
    const out = hires(g, sx - w / 2 - 1, screenY(z + height, depth) - 1, w + 2, h + 2);
    drawBillboard(out, img, sx, depth, z, height, stretch);
    if (lit) {
      out.globalCompositeOperation = 'lighter';
      drawBillboard(out, img, sx, depth, z, height, stretch);
      out.globalCompositeOperation = 'source-over';
    }
  };

  const things: { depth: number; draw: () => void }[] = [];
  const bubbles: { e: Enemy; sx: number; sy: number; depth: number }[] = [];
  for (const corpse of s.corpses) {
    const { sx, depth } = project(corpse.x, corpse.y);
    if (depth < 0.15) continue;
    const squash = corpse.style === 'flatten' ? Math.min(1, corpse.age / 0.2) : 0;
    const img = crisp(sprite(corpse.enraged ? `${corpse.kind}-enraged` : corpse.kind));
    const h = ENEMIES[corpse.kind].height * (1 - 0.86 * squash) * focal / depth;
    const w = h * img.width / img.height * (1 + 8 * squash);
    const y = screenY(corpse.z, depth) - h / 2;
    const radius = Math.hypot(w, h) / 2 + 1;
    const first = Math.max(0, Math.floor(sx - radius));
    const last = Math.min(W, Math.ceil(sx + radius));
    if (first >= last) continue;
    things.push({ depth, draw: () => {
      const out = hires(g, sx - radius, y - radius, radius * 2, radius * 2);
      out.save();
      out.beginPath();
      for (let x = first; x < last;) {
        if (zbuf[x] <= depth) { x++; continue; }
        const start = x++;
        while (x < last && zbuf[x] > depth) x++;
        out.rect(start, y - radius, x - start, radius * 2);
      }
      out.clip();
      out.globalAlpha = Math.min(1, (BLAST.corpseTime - corpse.age) / 0.25);
      out.translate(sx, y);
      out.rotate(corpse.angle);
      out.drawImage(img, -w / 2, -h / 2, w, h);
      out.restore();
    } });
  }

  for (const e of s.enemies) {
    const { depth, sx } = project(e.x, e.y);
    if (depth < 0.15) continue;
    const height = ENEMIES[e.kind].height * (e.enraged ? 1.12 : 1);
    // Winding up for an attack: crouch and tremble, so it can be read and dodged.
    const tremble = e.windup > 0 ? Math.sin(s.time * 60) * 0.025 * focal / depth : 0;
    const hop = e.z + (calm || e.windup > 0 || e.stunned > 0 ? 0 : Math.abs(Math.sin(s.time * 7 + e.id)) * 0.04);
    const asking = s.approval?.enemyId === e.id;
    things.push({ depth, draw: () => {
      const img = crisp(sprite(e.enraged ? `${e.kind}-enraged` : e.hurt > 0 || e.windup > 0 || depth < 1.6 ? `${e.kind}-close` : e.kind));
      const tall = e.windup > 0 ? height * 0.9 : height;
      drawActor(img, sx + tremble, depth, hop, tall, 1, e.hurt > 0);
      if (!visible(sx, depth)) return;
      // A shot wind-up says how to dodge it: the high one flies over a slide.
      const dodge = e.aim === 'high' ? 'SLIDE!' : e.aim === 'low' ? 'JUMP!' : '!';
      const mark = asking ? '?' : e.windup > 0 ? dodge : e.stunned > 0 ? ':(' : '';
      const size = Math.max(1, Math.min(4, Math.round(focal / depth / 45)));
      if (mark) text(g, mark, sx, screenY(hop + height, depth) - 9 * size, size, asking ? 'rainbow' : e.windup > 0 ? '#ff3040' : '#8fd0ff', 'center', s.time * 200);
    } });
    if (e.line && e.lineTime > 0 && visible(sx, depth)) {
      bubbles.push({ e, sx, sy: screenY(hop + height, depth) - (asking || e.windup > 0 || e.stunned > 0 ? 14 : 0), depth });
    }
  }
  for (const k of s.pickups) {
    const { depth, sx } = project(k.x, k.y);
    if (depth < 0.15) continue;
    const z = 0.12 + (calm ? 0 : Math.sin(k.age * 4) * 0.05);
    const gun = k.kind in WEAPON_LOOK;
    const size = k.kind === 'dangerous' ? 0.4 : gun ? 0.3 : 0.26;
    things.push({ depth, draw: () => {
      if (gun && visible(sx, depth)) { // light pillar, so weapons can be spotted from across a room
        g.fillStyle = hsl(s.time * 60, 60);
        g.globalAlpha = 0.22;
        const w = (0.16 * focal) / depth;
        g.fillRect(sx - w / 2, screenY(WALL_HEIGHT, depth), w, (WALL_HEIGHT * focal) / depth);
        g.globalAlpha = 1;
      }
      drawBillboard(g, sprite(`pickup-${k.kind}` as SpriteName), sx, depth, z, size);
    } });
  }
  for (const q of s.shots) {
    const { depth, sx } = project(q.x, q.y);
    if (depth > 0.15) things.push({ depth, draw: () => drawBillboard(g, sprite('shot'), sx, depth, q.z - 0.1, 0.2) });
  }
  for (const r of s.rings) {
    const { depth, sx } = project(r.x, r.y);
    const fade = 1 - r.age / 0.7;
    if (r.age < 0 || fade <= 0 || !visible(sx, depth)) continue;
    things.push({ depth, draw: () => {
      const radius = ((0.12 + r.age * 1.1) * focal) / depth;
      g.lineWidth = Math.max(1, radius * 0.06);
      g.globalAlpha = fade * (calm ? 0.35 : 0.75);
      for (let i = 0; i < 5; i++) {
        g.strokeStyle = hsl(i * 68 + s.time * 90);
        g.beginPath();
        g.arc(sx, screenY(0.45, depth), radius * (1 - i * 0.065), 0, 7);
        g.stroke();
      }
      g.globalAlpha = 1;
    } });
  }
  for (const q of s.particles) {
    const { depth, sx } = project(q.x, q.y);
    if (!visible(sx, depth) || (q.splatter && calm)) continue;
    things.push({ depth, draw: () => {
      const size = Math.min(16, Math.max(1.5, (q.size * focal) / depth));
      const a = q.hue + q.life * 4;
      g.fillStyle = q.splatter ? `hsl(${q.hue} 70% 33%)` : hsl(q.hue, 60);
      g.globalAlpha = Math.min(1, (q.life / q.maxLife) * 2.5);
      const c = Math.cos(a) * size / 2, d = Math.sin(a) * size / 2, sy = screenY(q.z, depth);
      g.beginPath();
      if (q.splatter) g.ellipse(sx, sy, size * 0.45, size * 0.68, a, 0, Math.PI * 2);
      else {
        g.moveTo(sx - c, sy - d);
        g.lineTo(sx + d * 0.7, sy - c * 0.7);
        g.lineTo(sx + c, sy + d);
        g.lineTo(sx - d * 0.7, sy + c * 0.7);
      }
      g.fill();
      g.globalAlpha = 1;
    } });
  }
  things.push(...hazardThings(g, {
    W, H, x: p.x, y: p.y, cos, sin, plane, focal, horizon, eye, zbuf, calm,
    paper: (kind, x, y, z, height, stretch) => {
      const { sx, depth } = project(x, y);
      if (depth > 0.1) drawActor(crisp(sprite(kind)), sx, depth, z, height, stretch);
    },
  }, s.hazards));
  things.sort((a, b) => b.depth - a.depth);
  for (const t of things) t.draw();

  bubbles.sort((a, b) => b.depth - a.depth);
  for (const { e, sx, sy, depth } of bubbles) {
    const w = textWidth(e.line) + 9;
    const y = Math.max(58, sy - 20);
    // Keep high bubbles clear of the upper-right panel.
    const right = y < 135 && W > 420 ? W - 106 : W - 2;
    const x = Math.max(2, Math.min(right - w, sx - w / 2));
    g.globalAlpha = Math.min(1, e.lineTime * 2) * (depth > 7 ? 0.55 : 1);
    const fake = e.line.startsWith(FAKE_LABEL); // green on purple: never looks like a real prompt
    neonBox(g, x, y, w, 16, fake ? 110 : e.hue, 0, fake ? '#2a0650f0' : undefined);
    text(g, e.line, x + 5, y + 5, 1, fake ? '#7dff6b' : '#fff', 'left', 0, false);
  }
  for (const o of s.popups) {
    const { depth, sx } = project(o.x, o.y);
    if (depth < 0.1 || sx < 0 || sx > W) continue;
    g.globalAlpha = Math.max(0, Math.min(1, 2.4 - o.age * 2));
    text(g, o.text, sx, screenY(o.z, depth) - o.age * 24, 2, 'rainbow', 'center', s.time * 200);
  }
  g.globalAlpha = 1;

  const energy = speed * 0.8 + combo * 0.5 + (dangerous ? 1 : 0);
  if (!calm && energy > 0.1) speedLines(g, W, H, energy);
  if (dangerous) { // steady rainbow edge, no flashing
    g.strokeStyle = rainbow(g, 0, W, time, 0, H);
    g.globalAlpha = calm ? 0.35 : 0.7;
    g.lineWidth = 6;
    g.strokeRect(3, 3, W - 6, H - 6);
    g.globalAlpha = 1;
  }
  viewmodel(g, s, W, H);
  if (s.pain > 0) {
    const v = g.createRadialGradient(W / 2, H / 2, H * 0.3, W / 2, H / 2, W * 0.6);
    v.addColorStop(0, '#ff003c00');
    v.addColorStop(1, `rgb(255 0 60 / ${s.pain * (calm ? 0.35 : 0.6)})`);
    g.fillStyle = v;
    g.fillRect(0, 0, W, H);
  }
}

function speedLines(g: Ctx, W: number, H: number, speed: number): void {
  g.globalAlpha = Math.min(0.5, speed * 0.3);
  g.lineWidth = 1;
  for (let i = 0; i < speed * 9; i++) {
    const a = Math.random() * 6.283, r = W * (0.3 + Math.random() * 0.2), len = 20 + speed * 22;
    g.strokeStyle = hsl(Math.random() * 360, 75);
    g.beginPath();
    g.moveTo(W / 2 + Math.cos(a) * r, H / 2 + Math.sin(a) * r * 0.7);
    g.lineTo(W / 2 + Math.cos(a) * (r + len), H / 2 + Math.sin(a) * (r + len) * 0.7);
    g.stroke();
  }
  g.globalAlpha = 1;
}

/** Muzzle flash per weapon: size in pixels at 270 lines, number of blocks, hue (null = random). */
const WEAPON_LOOK: Record<WeaponKind, { flash: number; blocks: number; hue: number | null }> = {
  pistol: { flash: 20, blocks: 5, hue: null },
  shotgun: { flash: 60, blocks: 9, hue: 35 },
  smg: { flash: 14, blocks: 4, hue: 190 },
  revolver: { flash: 32, blocks: 6, hue: 300 },
  machinegun: { flash: 28, blocks: 7, hue: 45 },
};
/** Per-run animation memory: what the hands were last doing, for timing and smooth interruptions. */
const hands = new WeakMap<GameState, ReturnType<typeof newHands>>();
const newHands = () => ({ knife: [blender(), blender()], gun: blender() });

function viewmodel(g: Ctx, s: GameState, W: number, H: number): void {
  let memory = hands.get(s);
  if (!memory) hands.set(s, (memory = newHands()));
  const action = actionOf(s.attack);
  const p = s.player, bob = s.reduced ? 0 : 1, sway = p.walked * 2;
  // Walking sway, jump and landing inertia, and the slide cant, shared by every weapon. In 270-line pixels.
  const move = {
    x: (Math.cos(sway) * 5 - (p.sliding ? 14 : 0)) * bob,
    y: (Math.abs(Math.sin(sway)) * 6 + p.landing * 12 - Math.max(-12, Math.min(12, p.vz * 4))) * bob,
    roll: (p.sliding ? -0.2 : 0) * bob,
  };
  const scale = Math.min(H, W * 0.8) / 270; // portrait screens shrink the hands instead of stretching them
  if (!isCustom(s.weapon === 'knife' ? `knife-${loadout().model}` : `weapon-${s.weapon}`) && rendered(g, s, action, W, H, scale, move)) return;
  if (s.weapon === 'knife') knife(hires(g), s, memory, action, W, H, scale, move);
  else if (isCustom(`weapon-${s.weapon}`)) customWeapon(g, s, s.weapon, W, H, move);
  else weapon(g, s, s.weapon, memory, action, W, H, scale, move);
}

type Hands = ReturnType<typeof newHands>;
interface Move { x: number; y: number; roll: number }

/** The pre-rendered sprites, on the same clocks as the drawn art. False until (or unless) there is an atlas. */
function rendered(g: Ctx, s: GameState, action: Action, W: number, H: number, scale: number, move: Move): boolean {
  const worn = s.weapon === 'knife' ? loadout() : null;
  if (worn && isCustom(`knife-${worn.model}-${worn.skin}`)) return false;
  let [anim, t]: [string, number] = current(s.raising, action, s.inspect);
  if (s.reload && s.raising <= 0) [anim, t] = ['reload', 1 - s.reload.left / s.reload.total];
  const sharp = hires(g);
  sharp.save();
  sharp.translate(W / 2 + move.x * scale, H + move.y * scale);
  sharp.rotate(move.roll);
  const drawn = drawWeaponSprite(sharp, { name: worn?.model ?? s.weapon, skin: worn?.skin, texture: worn && skinTexture(worn.skin, s.reduced ? 0 : s.time), anim, t, n: action.n, time: s.reduced ? 0 : s.time }, 0, 0, scale);
  if (drawn?.muzzle && s.weapon !== 'knife') muzzle(sharp, s, s.weapon, ...drawn.muzzle, scale * 0.8);
  sharp.restore();
  return !!drawn;
}

function knife(g: Ctx, s: GameState, memory: Hands, action: Action, W: number, H: number, scale: number, move: Move): void {
  const worn = loadout();
  const [anim, t] = current(s.raising, action, s.inspect);
  // Idle is the end of an equip: the rest pose.
  const poses = knifePoses(worn.model, anim === 'idle' ? 'equip' : anim, t, action.n).map((pose, i) =>
    memory.knife[i](`${worn.model} ${anim} ${anim === 'attack' ? action.n : ''}`, s.time, pose, ['rot', 'spin', 'turn', 'bite', 'fold']));
  g.save();
  g.translate(W / 2 + move.x * scale, H + move.y * scale);
  g.rotate(move.roll);
  drawHeldKnife(g, worn, poses, 0, 0, 270 * scale, s.reduced ? 0 : s.time);
  g.restore();
}

function weapon(g: Ctx, s: GameState, kind: WeaponKind, memory: Hands, action: Action, W: number, H: number, scale: number, move: Move): void {
  let [anim, t] = current(s.raising, action, s.inspect);
  const reload = s.reload && s.raising <= 0;
  if (reload) [anim, t] = ['attack', 1 - s.reload!.left / s.reload!.total];
  const track = reload ? 'reload' : anim === 'attack' ? 'fire' : anim === 'idle' ? 'equip' : anim;
  const pose = memory.gun(`${kind} ${track} ${track === 'fire' ? action.n : ''}`, s.time, gunPose(kind, track, t, action.n), GUN_ANGLES);
  const sharp = hires(g);
  const cam = { f: 270 * scale, cx: W / 2 + move.x * scale, cy: H - 135 * scale + move.y * scale };
  const { muzzle: [mx, my], scale: depth } = drawGun(sharp, cam, kind, { ...pose, roll: pose.roll + move.roll });
  muzzle(sharp, s, kind, mx, my, depth / 4);
}

function muzzle(g: Ctx, s: GameState, kind: WeaponKind, x: number, y: number, scale: number): void {
  if (kind === 'shotgun' && s.blast && !s.reduced) {
    const t = s.blast.age / BLAST.time;
    g.save();
    g.fillStyle = '#c9bad9';
    for (let i = 0; i < 4; i++) {
      const r = (4 + 13 * t + i) * scale;
      g.globalAlpha = 0.16 * (1 - t) * (1 - i * 0.17);
      g.beginPath();
      g.ellipse(x - (10 + i * 8) * t * scale, y - (14 + i * 8) * t * scale, r, r * 0.65, -0.5, 0, Math.PI * 2);
      g.fill();
    }
    g.restore();
  }
  if (s.flash > 0) flash(g, s, kind, x, y, scale);
}

/** A many-pointed star at the muzzle, with a white core. */
function flash(g: Ctx, s: GameState, kind: WeaponKind, x: number, y: number, scale: number): void {
  const look = WEAPON_LOOK[kind];
  g.save();
  g.globalAlpha = s.reduced ? 0.45 : 0.95;
  for (const [size, color] of [[1, hsl(kind === 'pistol' && !s.reduced ? s.time * 960 : look.hue ?? 40, 62)], [0.55, '#fff6c8']] as const) {
    g.fillStyle = color;
    g.beginPath();
    for (let i = 0; i < look.blocks * 2; i++) {
      const a = (i / (look.blocks * 2)) * Math.PI * 2;
      const r = look.flash * scale * size * (i % 2 ? 0.3 : 0.55 + Math.random() * 0.45);
      g.lineTo(x + Math.cos(a) * r, y + Math.sin(a) * r);
    }
    g.fill();
  }
  g.restore();
}

/** Drop-in weapon art is a flat picture: place, kick and dip it as one piece. */
function customWeapon(g: Ctx, s: GameState, kind: WeaponKind, W: number, H: number, move: Move): void {
  const firing = s.flash > 0, name: SpriteName = `weapon-${kind}`;
  const img = firing && isCustom(`${name}-fire`) ? sprite(`${name}-fire`) : sprite(name);
  // Reload: the gun dips out and back; per-shell reloads give one small dip each.
  const reload = s.reload ? Math.sin(Math.PI * Math.min(1, Math.max(0, 1 - s.reload.left / s.reload.total))) : 0;
  const x = W * 0.775 + move.x + s.recoil * 14;
  const y = H * (0.6 + reload * 0.16 + s.raising * 0.4) + move.y + s.recoil * 7;
  const width = H * 0.62;
  const look = s.inspect > 0 ? Math.sin(Math.PI * (1 - s.inspect)) : 0;
  g.save();
  g.translate(x - look * W * 0.12, y - look * H * 0.08);
  g.rotate(0.44 + s.recoil * 0.22 - reload * 0.5 + look * (0.7 + Math.sin(s.inspect * 14) * 0.12) + move.roll);
  g.drawImage(img, 0, 0, width, (img.height * width) / img.width);
  muzzle(g, s, kind, 0, (14 * width) / img.width / 2.5, H / 270);
  g.restore();
}

let red: [HTMLCanvasElement, Ctx], cyan: [HTMLCanvasElement, Ctx], glow: [HTMLCanvasElement, Ctx];

/** Copies the finished frame to the visible canvas with glow and a 1px red/cyan split. */
export function present(out: Ctx, low: Ctx, calm: boolean): void {
  const src = flatten(low);
  const W = src.width, H = src.height, split = W / low.canvas.width;
  out.globalCompositeOperation = 'copy';
  if (calm) out.drawImage(src, 0, 0);
  else {
    if (!red || red[0].width !== W || red[0].height !== H) {
      red = makeCanvas(W, H);
      cyan = makeCanvas(W, H);
    }
    for (const [[, t], col] of [[red, '#f00'], [cyan, '#0ff']] as const) {
      t.globalCompositeOperation = 'copy';
      t.drawImage(src, 0, 0);
      t.globalCompositeOperation = 'multiply';
      t.fillStyle = col;
      t.fillRect(0, 0, W, H);
    }
    out.drawImage(cyan[0], 0, 0);
    out.globalCompositeOperation = 'lighter';
    out.drawImage(red[0], -split, 0);
    out.globalCompositeOperation = 'source-over';
    out.globalAlpha = 0.6; // keep the fringe subtle and small text readable
    out.drawImage(src, 0, 0);
  }
  const gw = low.canvas.width >> 3, gh = low.canvas.height >> 3;
  if (!glow || glow[0].width !== gw || glow[0].height !== gh) glow = makeCanvas(gw, gh);
  glow[1].globalCompositeOperation = 'copy';
  glow[1].imageSmoothingEnabled = true;
  glow[1].drawImage(src, 0, 0, gw, gh);
  out.globalCompositeOperation = 'lighter';
  out.globalAlpha = calm ? 0.18 : 0.38;
  out.imageSmoothingEnabled = true;
  out.drawImage(glow[0], 0, 0, W, H);
  out.imageSmoothingEnabled = false;
  out.globalAlpha = 1;
  out.globalCompositeOperation = 'source-over';
}
