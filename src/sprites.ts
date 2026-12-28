// Drop-in art: put a PNG/WebP/GIF with one of the names below into src/sprites/ and it replaces the
// placeholder automatically. See src/sprites/README.md.
import type { EnemyKind, PickupKind, WeaponKind } from './types.ts';
import { WEAPON_ORDER } from './config.ts';
import type { KnifeModel, KnifeSkin } from './knives.ts';
import { makeCanvas, text } from './text.ts';

export type SpriteName =
  | 'subagent-portrait' | 'subagent-normal' | 'subagent-panic' | EnemyKind | `${EnemyKind}-close` | `${EnemyKind}-enraged` | `pickup-${PickupKind}`
  | `weapon-${WeaponKind}` | `weapon-${WeaponKind}-fire` | 'shot'
  | `knife-${KnifeModel}` | `knife-${KnifeModel}-${KnifeSkin}` | `skin-${KnifeSkin}`
  | 'acceleration-logo';

const files = import.meta.glob('./sprites/*.{png,webp,gif}', {
  eager: true, query: '?url', import: 'default',
}) as Record<string, string>;

const sprites = new Map<SpriteName, HTMLCanvasElement | HTMLImageElement>();
const custom = new Set<SpriteName>();

export const sprite = (name: SpriteName) => sprites.get(name)!;
export const isCustom = (name: SpriteName) => custom.has(name);

function outline(src: HTMLCanvasElement): HTMLCanvasElement {
  const [c, g] = makeCanvas(src.width + 2, src.height + 2);
  for (const [x, y] of [[0, 1], [2, 1], [1, 0], [1, 2]]) g.drawImage(src, x, y);
  g.globalCompositeOperation = 'source-in';
  g.fillStyle = '#08040f';
  g.fillRect(0, 0, c.width, c.height);
  g.globalCompositeOperation = 'source-over';
  g.drawImage(src, 1, 1);
  return c;
}

/** Placeholder subagent: a little office drone with a CRT for a head. */
function drone(shell: string, shade: string, shirt: string, letter: string, mood: 'calm' | 'panic' | 'rage') {
  const panic = mood === 'panic';
  const [c, g] = makeCanvas(32, 48);
  const r = (col: string, x: number, y: number, w: number, h: number) => {
    g.fillStyle = col;
    g.fillRect(x, y, w, h);
  };
  r('#ffe14d', 15, 0, 2, 2); r(shade, 15, 2, 2, 3); // antenna
  r(shell, 3, 5, 26, 19); r(shade, 3, 21, 26, 3); r(shade, 27, 5, 2, 19); // monitor
  r('#120824', 6, 8, 20, 12);
  if (panic) {
    r('#fff', 8, 9, 6, 6); r('#fff', 18, 9, 6, 6);
    r('#120824', 10, 11, 2, 2); r('#120824', 20, 11, 2, 2);
    r('#ff3b5c', 13, 16, 6, 4);
  } else if (mood === 'rage') {
    r('#ff2020', 8, 11, 6, 3); r('#ff2020', 18, 11, 6, 3); // eyes under a heavy V-shaped brow
    r('#ff2020', 7, 9, 3, 1); r('#ff2020', 10, 10, 3, 1); r('#ff2020', 22, 9, 3, 1); r('#ff2020', 19, 10, 3, 1);
    r('#fff', 10, 16, 12, 3); for (let i = 0; i < 6; i++) r('#ff2020', 11 + i * 2, 16, 1, 3); // gritted teeth
  } else {
    r('#7dffb2', 9, 11, 4, 2); r('#7dffb2', 19, 11, 4, 2);
    r('#7dffb2', 10, 10, 2, 1); r('#7dffb2', 20, 10, 2, 1);
    r('#ff5fa8', 12, 16, 8, 1); r('#ff5fa8', 11, 15, 1, 1); r('#ff5fa8', 20, 15, 1, 1);
  }
  r(shade, 14, 24, 4, 2);
  r(shirt, 8, 26, 16, 13); r('#0005', 8, 37, 16, 2);
  r(shirt, 5, 26, 3, 5); r(shirt, 24, 26, 3, 5);
  if (mood !== 'calm') { r(shell, 3, 18, 3, 9); r(shell, 26, 18, 3, 9); } // arms up
  else { r(shell, 5, 31, 3, 6); r(shell, 24, 27, 5, 3); r(shell, 27, 23, 2, 5); }
  text(g, letter, 16.5, 29, 1, '#fff', 'center', 0, false);
  r('#2b2350', 10, 39, 5, 7); r('#2b2350', 17, 39, 5, 7);
  r('#f4f0ff', 9, 45, 6, 3); r('#f4f0ff', 17, 45, 6, 3);
  return outline(c);
}

/** Placeholder miniboss: a lanky CRT drone with wild green hair, a purple suit and far too much grin. */
function jonkler(close: boolean, enraged = false) {
  return draw(36, 52, (r) => {
    for (const [x, y, h] of [[4, 5, 9], [8, 2, 8], [13, 0, 9], [18, 3, 6], [22, 0, 9], [27, 4, 7]]) r('#3ddc4a', x, y, 5, h);
    r('#1f8a35', 4, 9, 28, 4);
    r('#e9e4f5', 6, 11, 24, 17); r('#b8b0d0', 27, 11, 3, 17);
    const eye = enraged ? '#ff2020' : '#1a0626', lid = close ? 6 : 4;
    r('#7b2cbf', 9, 13, 6, lid + 1); r('#7b2cbf', 21, 13, 6, lid + 1);
    r('#fff', 10, 14, 4, lid - 1); r('#fff', 22, 14, 4, lid - 1);
    r(eye, 11, 15, 2, 2); r(eye, 23, 15, 2, 2);
    // The grin runs past the edges of the face, and gapes when close.
    const top = close ? 19 : 21, open = close ? 8 : 4;
    r('#d0103a', 4, top - 2, 3, 3); r('#d0103a', 29, top - 2, 3, 3);
    r('#d0103a', 6, top, 24, open + 2); r('#fff', 8, top + 1, 20, open);
    if (close) r('#1a0626', 9, top + 3, 18, 3);
    for (let x = 11; x < 27; x += 3) r('#d0103a', x, top + 1, 1, close ? 2 : open);
    r('#7b2cbf', 8, 31, 20, 13); r('#54188a', 8, 41, 20, 3);
    r('#e9e4f5', 15, 31, 6, 6); r('#3ddc4a', 17, 32, 2, 9); // shirt and tie
    const arm = close ? 22 : 33;
    r('#7b2cbf', 3, arm, 5, 11); r('#7b2cbf', 28, arm, 5, 11);
    r('#fff', 3, close ? arm - 3 : arm + 11, 5, 3); r('#fff', 28, close ? arm - 3 : arm + 11, 5, 3); // gloves
    r('#54188a', 11, 44, 5, 6); r('#54188a', 20, 44, 5, 6);
    r('#1f8a35', 8, 49, 8, 3); r('#1f8a35', 20, 49, 8, 3);
  });
}

function pickup(col: string, label: string) {
  const [c, g] = makeCanvas(18, 18);
  g.fillStyle = col;
  g.fillRect(0, 0, 18, 18);
  g.fillStyle = '#0a0414';
  g.fillRect(2, 2, 14, 14);
  text(g, label, 9.5, 6, 1, col, 'center', 0, false);
  return c;
}

function ammoBox() {
  return draw(22, 18, (r) => {
    r('#3f7d3a', 0, 5, 22, 13); r('#7fd070', 0, 5, 22, 2); r('#2a5527', 0, 15, 22, 3);
    for (let i = 0; i < 4; i++) { r('#ffd27a', 2 + i * 5, 0, 3, 6); r('#fff0c0', 2 + i * 5, 0, 1, 6); }
    r('#f4f0ff', 5, 9, 12, 1); r('#f4f0ff', 5, 12, 8, 1);
  });
}

/** Enemy projectile: an angry question. */
function question() {
  const [c, g] = makeCanvas(14, 14);
  g.fillStyle = '#ff2f6e';
  g.fillRect(1, 1, 12, 12);
  g.fillStyle = '#ffe14d';
  g.fillRect(2, 2, 10, 10);
  text(g, '?', 7.5, 4, 1, '#3a0008', 'center', 0, false);
  return outline(c);
}

/** Red-tinted copy, for custom art without its own -enraged file. */
function tint(img: HTMLImageElement, color = '#ff4030'): HTMLCanvasElement {
  const [c, g] = makeCanvas(img.width, img.height);
  g.drawImage(img, 0, 0);
  g.globalCompositeOperation = 'multiply';
  g.fillStyle = color;
  g.fillRect(0, 0, c.width, c.height);
  g.globalCompositeOperation = 'destination-in';
  g.drawImage(img, 0, 0);
  return c;
}

/** Legendary pickup: hazard-striped tile with a skull-ish warning face. */
function hazard() {
  const [c, g] = makeCanvas(24, 24);
  for (let y = 0; y < 24; y++) {
    for (let x = 0; x < 24; x++) {
      g.fillStyle = (x + y) % 8 < 4 ? '#ffd400' : '#1a0a00';
      g.fillRect(x, y, 1, 1);
    }
  }
  g.fillStyle = '#c8102e';
  g.fillRect(4, 4, 16, 16);
  g.fillStyle = '#fff';
  g.fillRect(7, 6, 10, 8);
  g.fillRect(9, 14, 6, 3);
  g.fillStyle = '#1a0a00';
  for (const [x, y, w, h] of [[8, 9, 3, 3], [13, 9, 3, 3], [10, 15, 1, 2], [13, 15, 1, 2]]) g.fillRect(x, y, w, h);
  return outline(c);
}

type Rect = (col: string, x: number, y: number, w: number, h: number) => void;
function draw(w: number, h: number, paint: (r: Rect) => void): HTMLCanvasElement {
  const [c, g] = makeCanvas(w, h);
  paint((col, x, y, rw, rh) => { g.fillStyle = col; g.fillRect(x, y, rw, rh); });
  return outline(c);
}
const smug = (r: Rect, x: number, y: number) => { r('#fff', x, y, 2, 2); r('#fff', x + 5, y, 2, 2); r('#fff', x, y + 4, 7, 1); };

// Grey guns pointing left; the renderer rotates and hue-tints them.
const guns: Record<WeaponKind, () => HTMLCanvasElement> = {
  pistol: () => draw(66, 42, (r) => {
  r('#8d8d9c', 2, 5, 60, 12); r('#f2f2ff', 2, 5, 60, 3); r('#b9b9cc', 2, 8, 60, 2);
  r('#6a6a7a', 0, 3, 5, 16); r('#d8d8ea', 0, 3, 5, 2); // muzzle block
  r('#5a5a6a', 6, 17, 48, 6); r('#76768a', 6, 17, 48, 1);
  for (let i = 0; i < 5; i++) r('#4a4a58', 46 + i * 3, 8, 1, 8); // slide grip
  r('#d8d8ea', 8, 2, 3, 3); r('#d8d8ea', 56, 2, 4, 3); // sights
  r('#5a5a6a', 38, 23, 18, 17); r('#74748a', 38, 23, 3, 17); r('#44444f', 52, 23, 4, 17);
  smug(r, 43, 27);
  r('#5a5a6a', 26, 23, 2, 8); r('#5a5a6a', 26, 30, 12, 2); r('#c8c8dc', 33, 23, 2, 5);
  }),
  shotgun: () => draw(92, 40, (r) => {
    r('#9a9aac', 0, 4, 62, 7); r('#f2f2ff', 0, 4, 62, 2); r('#77778a', 0, 12, 58, 6); r('#a5a5b8', 0, 12, 58, 1); // twin barrels
    r('#3a3a48', 0, 5, 2, 5); r('#3a3a48', 0, 13, 2, 4); r('#e8e8f8', 3, 1, 3, 3);
    r('#c9b79a', 18, 17, 26, 8); for (let i = 0; i < 6; i++) r('#8d7d62', 20 + i * 4, 17, 1, 8); // pump
    r('#8d8d9c', 58, 3, 22, 17); r('#d8d8ea', 58, 3, 22, 2); r('#44444f', 63, 8, 11, 5);
    r('#c9b79a', 76, 8, 16, 14); r('#a08c6c', 72, 18, 14, 20); smug(r, 75, 23);
    r('#5a5a6a', 60, 20, 2, 7); r('#5a5a6a', 60, 26, 13, 2);
  }),
  smg: () => draw(74, 46, (r) => {
    r('#6a6a7a', 0, 8, 16, 6); r('#c8c8dc', 0, 8, 16, 1); r('#33333f', 0, 9, 2, 4);
    r('#8d8d9c', 14, 4, 46, 15); r('#f2f2ff', 14, 4, 46, 2); for (let i = 0; i < 5; i++) r('#3a3a48', 18 + i * 5, 9, 3, 4);
    r('#d8d8ea', 20, 1, 4, 3); r('#d8d8ea', 50, 1, 4, 3); r('#5a5a6a', 60, 6, 14, 4); r('#5a5a6a', 70, 6, 4, 16);
    r('#74748a', 24, 19, 10, 25); r('#b9b9cc', 24, 19, 2, 25); r('#ffffff', 28, 24, 2, 14); // long stick magazine
    r('#5a5a6a', 46, 19, 13, 18); smug(r, 49, 23); r('#5a5a6a', 38, 25, 9, 2);
  }),
  revolver: () => draw(78, 44, (r) => {
    r('#a5a5b8', 0, 6, 46, 9); r('#ffffff', 0, 6, 46, 2); r('#77778a', 6, 15, 38, 4); r('#33333f', 0, 8, 2, 5);
    r('#e8e8f8', 2, 2, 4, 4); r('#8d8d9c', 44, 4, 20, 19); r('#f2f2ff', 44, 4, 20, 2);
    r('#c8c8dc', 42, 8, 16, 13); for (let i = 0; i < 3; i++) r('#5a5a6a', 43, 10 + i * 4, 14, 1); // cylinder
    r('#d8d8ea', 62, 0, 6, 5); r('#b08a5c', 58, 22, 16, 20); r('#d0a878', 58, 22, 3, 20); smug(r, 63, 27);
    r('#5a5a6a', 46, 23, 2, 8); r('#5a5a6a', 46, 30, 12, 2); r('#c8c8dc', 52, 23, 2, 5);
  }),
  machinegun: () => draw(106, 50, (r) => {
    for (let i = 0; i < 4; i++) { r(i % 2 ? '#77778a' : '#b9b9cc', 0, 5 + i * 4, 50, 3); r('#22222c', 0, 5 + i * 4, 2, 3); } // rotary barrels
    r('#5a5a6a', 12, 3, 5, 19); r('#5a5a6a', 34, 3, 5, 19);
    r('#8d8d9c', 48, 0, 50, 25); r('#f2f2ff', 48, 0, 50, 3); r('#ffd400', 54, 8, 24, 6);
    for (let i = 0; i < 4; i++) r('#1a0a00', 56 + i * 6, 8, 3, 6);
    r('#ffd27a', 56, 25, 22, 6); for (let i = 0; i < 6; i++) r('#a06a20', 58 + i * 4, 25, 1, 14); r('#c98435', 56, 31, 22, 8); // belt
    r('#5a5a6a', 82, 25, 14, 22); smug(r, 85, 30);
  }),
};

const looks: [EnemyKind, string, string, string, string][] = [
  ['haiku', '#8ff5e0', '#46a99c', '#1fb6c9', 'H'],
  ['sonnet', '#ffb0e4', '#c0609e', '#8a4dff', 'S'],
  ['agent', '#e3e7ff', '#6172b2', '#394ee8', 'A'],
  ['opus', '#ffd27a', '#c98435', '#e8384f', 'O'],
];

export function loadSprites(): void {
  for (const [kind, shell, shade, shirt, letter] of looks) {
    sprites.set(kind, drone(shell, shade, shirt, letter, 'calm'));
    sprites.set(`${kind}-close`, drone(shell, shade, shirt, letter, 'panic'));
    sprites.set(`${kind}-enraged`, drone('#ff5a4a', '#8a1420', '#3a0610', '!', 'rage'));
  }
  sprites.set('jonkler', jonkler(false));
  sprites.set('jonkler-close', jonkler(true));
  sprites.set('jonkler-enraged', jonkler(true, true));
  sprites.set('subagent-portrait', sprite('sonnet'));
  sprites.set('pickup-tokens', pickup('#7dff6b', '+'));
  sprites.set('pickup-fastmode', pickup('#ffe14d', '>'));
  sprites.set('pickup-sudo', pickup('#ff4d6d', '#'));
  sprites.set('pickup-pirate', pickup('#ffd34d', 'P'));
  sprites.set('pickup-dangerous', hazard());
  sprites.set('pickup-ammo', ammoBox());
  sprites.set('shot', question());
  for (const kind of WEAPON_ORDER) {
    const gun = guns[kind]();
    sprites.set(`weapon-${kind}`, gun);
    sprites.set(`pickup-${kind}`, gun);
  }

  for (const [path, url] of Object.entries(files)) {
    // Phase 1 names: weapon.png and weapon-fire.png are the pistol.
    const name = path.replace(/^.*\/|\.\w+$/g, '').replace(/^weapon(-fire)?$/, 'weapon-pistol$1') as SpriteName;
    const img = new Image();
    img.onload = () => {
      sprites.set(name, img);
      custom.add(name);
      // One picture per thing is enough: derive the variants that were not supplied.
      const derive = (variant: string, make: () => HTMLImageElement | HTMLCanvasElement) => {
        const v = variant as SpriteName;
        if (sprites.has(v) && !custom.has(v)) sprites.set(v, make());
      };
      if (name.startsWith('subagent-') && name !== 'subagent-portrait') {
        for (const [kind, shell] of looks) {
          if (name === 'subagent-normal') derive(kind, () => tint(img, shell));
          if (name === 'subagent-panic') {
            derive(`${kind}-close`, () => tint(img, shell));
            derive(`${kind}-enraged`, () => tint(img));
          }
        }
      }
      derive(`${name}-close`, () => img);
      derive(`${name}-enraged`, () => tint(img));
      if (name.startsWith('weapon-')) derive(name.replace('weapon-', 'pickup-'), () => img);
    };
    img.onerror = () => console.warn(`Could not load sprite ${path}, keeping placeholder.`);
    img.src = url;
  }
}
