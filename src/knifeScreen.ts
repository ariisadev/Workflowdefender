// The knife inventory, opened from the main menu. One 356x262 layout that fits every buffer size.
import { availableSkins, equip, KNIFE_MODELS, KNIFE_SKINS, loadout, type KnifeAnim, type Loadout } from './knives.ts';
import { drawKnife } from './knifeArt.ts';
import { hires } from './hires.ts';
import { drawConfetti, type Button, type Item } from './screens.ts';
import { neonBox, text, textWidth } from './text.ts';

type Ctx = CanvasRenderingContext2D;

/** What is being looked at; nothing is kept until EQUIP. */
let view: Loadout = loadout();
let anim: KnifeAnim = 'equip';
let started = 0;
let now = 0;

const show = (next: KnifeAnim) => { anim = next; started = now; };
const DURATION: Record<KnifeAnim, number> = { equip: 0.6, attack: 0.45, inspect: 1.8 };

export function openKnives(): void {
  view = { ...loadout() };
  show('equip');
}

/** Rows in the same order as the buttons `drawKnives` returns: models, skins, then actions. */
export function knifeItems(back: () => void): Item[] {
  return [
    ...KNIFE_MODELS.map((m): Item => ({ label: m.name, act: () => { view = { ...view, model: m.id }; show('equip'); } })),
    ...availableSkins().map((s): Item => ({ label: s.name, act: () => { view = { ...view, skin: s.id }; show('equip'); } })),
    { label: 'EQUIP', act: () => { equip(view); show('equip'); } },
    { label: 'INSPECT', act: () => show('inspect') },
    { label: 'ATTACK', act: () => show('attack') },
    { label: 'BACK', act: back },
  ];
}

export function drawKnives(g: Ctx, t: number, calm: boolean, selected: number): Button[] {
  now = t;
  const W = g.canvas.width, H = g.canvas.height, hue = t * (calm ? 8 : 40);
  const left = Math.round((W - 356) / 2), top = Math.round((H - 262) / 2);
  g.fillStyle = '#04020d';
  g.fillRect(0, 0, W, H);
  drawConfetti(g, t, calm);
  text(g, 'KNIFE INVENTORY', W / 2, top + 5, 2, 'rainbow', 'center', hue + 100);

  const buttons: Button[] = [];
  const skins = availableSkins(), worn = loadout();
  const card = (x: number, y: number, w: number, h: number, chosen: boolean) => {
    const id = buttons.length;
    buttons.push({ x, y, w, h, id });
    neonBox(g, x, y, w, h, chosen ? 180 : 265, hue, chosen ? '#1c1040f0' : '#0a0518e8');
    if (id === selected) neonBox(g, x + 1, y + 1, w - 2, h - 2, 'rainbow', hue * 3, 'transparent');
  };
  const tick = (x: number, y: number) => text(g, 'E', x, y, 1, '#ffe14d'); // equipped marker
  const time = calm ? 0 : t;
  // Knives go on the sharp layer in one pass, after all the low-res cards and labels.
  const knives: ((sharp: Ctx) => void)[] = [];

  text(g, 'MODEL', left, top + 25, 1, '#a8a0c0');
  KNIFE_MODELS.forEach((m, i) => {
    const x = left + (i % 4) * 56, y = top + 35 + Math.floor(i / 4) * 42;
    card(x, y, 52, 39, m.id === view.model);
    knives.push((k) => drawKnife(k, { model: m.id, skin: view.skin }, x + 26, y + 16, 34, { anim: 'equip', t: 1, time }, 0.25));
    text(g, m.short, x + 26, y + 29, 1, '#e4dcff', 'center');
    if (m.id === worn.model) tick(x + 43, y + 3);
  });
  text(g, 'SKIN', left, top + 122, 1, '#a8a0c0');
  skins.forEach((s, i) => {
    const x = left + (i % 4) * 56, y = top + 132 + Math.floor(i / 4) * 32;
    card(x, y, 52, 29, s.id === view.skin);
    knives.push((k) => drawKnife(k, { model: view.model, skin: s.id }, x + 26, y + 15, 32, { anim: 'equip', t: 1, time }, 0.25));
    if (s.id === worn.skin) tick(x + 43, y + 3);
  });

  const px = left + 228, pw = 128;
  neonBox(g, px, top + 35, pw, 160, 'rainbow', hue);
  const elapsed = (t - started) / DURATION[anim];
  // After the chosen animation the preview idles with a slow turn and replays nothing.
  const idle = elapsed >= 1 && !calm ? Math.sin(t * 1.3) * 0.12 : 0;
  knives.push((k) => {
    k.save();
    k.beginPath();
    k.rect(px + 1, top + 36, pw - 2, 126);
    k.clip();
    drawKnife(k, view, px + pw / 2 + (anim === 'equip' || elapsed >= 1 ? 0 : 14), top + 100, 96,
      { anim, t: Math.min(1, elapsed), time }, 0.35 + idle);
    k.restore();
  });
  const names = [KNIFE_MODELS.find((m) => m.id === view.model)!.name, KNIFE_SKINS.find((s) => s.id === view.skin)!.name];
  names.forEach((n, i) => text(g, n, px + pw / 2, top + 162 + i * 11, 1, i ? '#ffe14d' : '#fff', 'center'));
  const isWorn = view.model === worn.model && view.skin === worn.skin;
  text(g, isWorn ? 'EQUIPPED' : 'PREVIEW', px + pw / 2, top + 184, 1, isWorn ? '#7dffb2' : '#8fd0ff', 'center');

  const action = (label: string, x: number, y: number, w: number) => {
    card(x, y, w, 17, false);
    text(g, label, x + w / 2 - (textWidth(label) % 2), y + 5, 1, buttons.length - 1 === selected ? 'rainbow' : '#e4dcff', 'center', hue);
  };
  action(isWorn ? 'EQUIPPED' : 'EQUIP', px, top + 198, pw);
  action('INSPECT', px, top + 218, 62);
  action('ATTACK', px + 66, top + 218, 62);
  action('BACK', px, top + 240, pw);
  text(g, 'looks only. same stats.', left, top + 245, 1, '#a8a0c0');
  const sharp = hires(g);
  for (const draw of knives) draw(sharp);
  return buttons;
}
