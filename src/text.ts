// Built-in 5x7 bitmap font (plus one descender row), thickened to bold. No font files, no anti-aliasing.
type Ctx = CanvasRenderingContext2D;
type Paint = string | number;

// ASCII 32..126, five hex column bytes per glyph, lowest bit = top row.
const FONT =
  '0000000000 00005F0000 0007000700 147F147F14 242A7F2A12 2313086462 3649562050 0000070300 001C224100 0041221C00 ' +
  '2A1C7F1C2A 08083E0808 0080703000 0808080808 0000606000 2010080402 3E5149453E 00427F4000 7249494946 2141494D33 ' +
  '1814127F10 2745454539 3C4A494931 4121110907 3649494936 464949291E 0036360000 0080763600 0008142241 1414141414 ' +
  '0041221408 0201590906 3E415D594E 7C1211127C 7F49494936 3E41414122 7F4141413E 7F49494941 7F09090901 3E41415173 ' +
  '7F0808087F 00417F4100 2040413F01 7F08142241 7F40404040 7F021C027F 7F0408107F 3E4141413E 7F09090906 3E4151215E ' +
  '7F09192946 2649494932 03017F0103 3F4040403F 1F2040201F 3F4038403F 6314081463 0304780403 6159494D43 007F414100 ' +
  '0204081020 0041417F00 0402010204 4040404040 0003070800 2054547840 7F28444438 3844444428 384444287F 3854545418 ' +
  '00087E0902 18A4A49C78 7F08040478 00447D4000 4080847D00 7F10284400 00417F4000 7C04780478 7C08040478 3844444438 ' +
  'FC18242418 18242418FC 7C08040408 4854545424 04043F4424 3C4040207C 1C2040201C 3C4030403C 4428102844 4C9090907C ' +
  '4464544C44 0008364100 0000770000 0041360800 0201020402';

// Thickening would fill these in, so they get their own six columns.
const WIDE: Record<string, string> = {
  M: '7F060C0C067F', W: '3F603030603F', m: '7C04787C0478', w: '3C603838603C',
  '#': '147F14147F14', '%': '231308646200', '@': '3E415D594E00', '&': '364956205000', '•': '00183C3C1800',
};

const columns = (hex: string) => (hex.match(/../g) ?? []).map((b) => parseInt(b, 16));
const GLYPHS = new Map<string, number[]>();
FONT.split(' ').forEach((hex, i) => {
  const c = columns(hex);
  GLYPHS.set(String.fromCharCode(32 + i), [0, 1, 2, 3, 4, 5].map((x) => (c[x] ?? 0) | (c[x - 1] ?? 0)));
});
for (const [ch, hex] of Object.entries(WIDE)) GLYPHS.set(ch, columns(hex));

const ADVANCE = 7;
const cache = new Map<string, HTMLCanvasElement>();
export const textWidth = (s: string, scale = 1) => s.length * ADVANCE * scale;
export const hsl = (h: number, l = 62, s = 100) => `hsl(${((h % 360) + 360) % 360} ${s}% ${l}%)`;

export function makeCanvas(w: number, h: number): [HTMLCanvasElement, Ctx] {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const g = c.getContext('2d')!;
  g.imageSmoothingEnabled = false;
  return [c, g];
}

function glyph(ch: string, paint: Paint): HTMLCanvasElement {
  const key = `${ch}|${paint}`;
  const hit = cache.get(key);
  if (hit) return hit;
  const [c, g] = makeCanvas(6, 8);
  if (typeof paint === 'number') {
    const grad = g.createLinearGradient(0, 0, 6, 0);
    grad.addColorStop(0, hsl(paint));
    grad.addColorStop(1, hsl(paint + 15));
    g.fillStyle = grad;
  } else g.fillStyle = paint;
  (GLYPHS.get(ch) ?? GLYPHS.get('?')!).forEach((bits, x) => {
    for (let y = 0; y < 8; y++) if (bits & (1 << y)) g.fillRect(x, y, 1, 1);
  });
  cache.set(key, c);
  return c;
}

/**
 * paint: a CSS colour, a hue number, or 'rainbow' (animated by `hue`).
 * scale is a whole number: 1 = 7px capitals. y is the top of the capitals.
 */
export function text(
  g: Ctx, s: string, x: number, y: number, scale: number, paint: Paint,
  align: 'left' | 'center' | 'right' = 'left', hue = 0, shadow = true,
): void {
  const adv = ADVANCE * scale, w = s.length * adv;
  let px = Math.round(align === 'center' ? x - w / 2 : align === 'right' ? x - w : x);
  const py = Math.round(y);
  for (let i = 0; i < s.length; i++, px += adv) {
    if (s[i] === ' ') continue;
    // Hues are quantised to 15 degree steps to keep the glyph cache small.
    const h = paint === 'rainbow' ? hue + i * 15 : paint;
    const p = typeof h === 'number' ? ((Math.round(h / 15) * 15) % 360 + 360) % 360 : h;
    if (shadow) g.drawImage(glyph(s[i], '#000'), px + scale, py + scale, 6 * scale, 8 * scale);
    g.drawImage(glyph(s[i], p), px, py, 6 * scale, 8 * scale);
  }
}

/** Break a sentence into lines of at most `max` characters. */
export function wrap(s: string, max: number): string[] {
  const lines = [''];
  for (const word of s.split(' ')) {
    const last = lines[lines.length - 1];
    if (last && last.length + word.length + 1 > max) lines.push(word);
    else lines[lines.length - 1] = last ? `${last} ${word}` : word;
  }
  return lines;
}

export function rainbow(g: Ctx, x: number, w: number, hue: number, y = 0, h = 0): CanvasGradient {
  const grad = g.createLinearGradient(x, y, x + w, y + h);
  for (let i = 0; i <= 6; i++) grad.addColorStop(i / 6, hsl(hue + i * 50));
  return grad;
}

/** Black box with a neon border; a number is a solid hue, 'rainbow' is a gradient. */
export function neonBox(
  g: Ctx, x: number, y: number, w: number, h: number, paint: number | 'rainbow', hue = 0, fill = '#05020ce8',
): void {
  x = Math.round(x); y = Math.round(y); w = Math.round(w); h = Math.round(h);
  g.fillStyle = fill;
  g.fillRect(x, y, w, h);
  g.strokeStyle = paint === 'rainbow' ? rainbow(g, x, w, hue, y, h) : hsl(paint);
  g.lineWidth = 1;
  g.strokeRect(x + 0.5, y + 0.5, w - 1, h - 1);
}
