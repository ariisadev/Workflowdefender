import { CHALLENGES, objectiveTarget } from './challenge.ts';
import { formatRunTime } from './runRecords.ts';
import type { GameState, PowerKind } from './types.ts';
import { ENEMIES, HYPER_SPEED, MODES, MOVE, WEAPONS } from './config.ts';
import { useTarget } from './game.ts';
import { hasAmmo, SLOT, SLOT_KEYS } from './inventory.ts';
import { KNIFE_MODELS, KNIFE_SKINS, loadout } from './knives.ts';
import { hsl, neonBox, rainbow, text, textWidth, wrap } from './text.ts';
import { DANGER_TIME } from './game.ts';
import { isCustom, sprite } from './sprites.ts';

type Ctx = CanvasRenderingContext2D;
/** Clickable area; `id` is a menu row, or the answer number of an approval prompt. */
export interface Button { x: number; y: number; w: number; h: number; id: number; }
export interface Item { label: string; act?: () => void; adjust?: (dir: number) => void; }

const POWER: Record<PowerKind, [string, number, number]> = {
  fastmode: ['FAST MODE', 50, 8],
  sudo: ['SUDO', 345, 8],
  tokens: ['TOKENS', 110, 1],
  dangerous: ['', 45, 10], // has its own big indicator
};

/** Button id of the on-screen "[E] take" prompt, so touch players can use it. */
export const USE_BUTTON = 10;

/** Returns the tappable answers of an open approval prompt, and the pick-up prompt. */
export const TOUCH_ACTIONS = ['slide', 'reload', 'knife', 'inspect', 'drop'] as const;
export const TOUCH_BUTTON = 20;

export function drawHud(g: Ctx, s: GameState, touch = false): Button[] {
  const W = g.canvas.width, H = g.canvas.height, hue = s.time * (s.reduced ? 15 : 60);

  // Upper left
  text(g, 'SCORE', 8, 10, 1, '#fff');
  text(g, String(s.score), 48, 8, 2, 'rainbow', 'left', hue);
  text(g, `x${s.multiplier} (${s.kills} purged)`, 8, 27, 1, hue + 180);
  const hp = Math.max(0, s.player.hp / s.player.maxHp);
  bar(g, 8, 38, 104, hp, hue);
  text(g, `USAGE LEFT ${Math.ceil(hp * 100)}%`, 8, 46, 1, hp < 0.3 ? '#ff4d6d' : '#d9d0f5');

  // Slide cooldown: fills back up, and says so when ready.
  const cool = (s.player.slideCooldown ?? 0) / MOVE.slideCooldown;
  const slideColor = s.player.sliding ? '#ffe14d' : cool > 0 ? '#6a6090' : '#7dffb2';
  text(g, 'SLIDE', 8, 57, 1, slideColor);
  g.fillStyle = '#000a';
  g.fillRect(47, 57, 67, 7);
  g.fillStyle = slideColor;
  g.fillRect(48, 58, Math.round(65 * (1 - cool)), 5);

  // Upper right
  const sp = s.player.speed, stage = sp >= HYPER_SPEED ? 'HYPER' : sp >= 1.15 ? 'ACCEL' : 'SPD';
  text(g, `${stage} ${sp.toFixed(1)}x`, W - 6, 10, 1, hue + 90, 'right');
  bar(g, W - 102, 22, 94, Math.min(1, sp / MOVE.maxHopSpeed), hue + 120);
  let y = 32;
  if (stage !== 'SPD') {
    neonBox(g, W - 103, y, 96, 58, stage === 'HYPER' ? 'rainbow' : 18, hue, '#05020cd0');
    if (isCustom('acceleration-logo')) {
      const img = sprite('acceleration-logo'), k = Math.min(90 / img.width, 40 / img.height);
      g.drawImage(img, W - 55 - (img.width * k) / 2, y + 24 - (img.height * k) / 2, img.width * k, img.height * k);
    } else burst(g, W - 55, y + 24, 19, s.time * (s.reduced ? 0.5 : 2), stage === 'HYPER' && !s.reduced ? hue : null);
    text(g, stage === 'HYPER' ? 'HYPER MODE!!' : 'ACCELERATING', W - 54, y + 47, 1, '#fff', 'center');
    y += 62;
  }
  for (const p of s.powers) {
    if (p.kind === 'dangerous') continue;
    const [name, col, max] = POWER[p.kind];
    neonBox(g, W - 103, y, 96, 20, col);
    g.drawImage(sprite(`pickup-${p.kind}`), W - 101, y + 2, 16, 16);
    text(g, name, W - 81, y + 4, 1, col);
    g.fillStyle = hsl(col);
    g.fillRect(W - 81, y + 14, 70 * Math.min(1, p.time / max), 2);
    y += 23;
  }

  // Lower left, newest on top
  s.feed.slice(0, 3).forEach((f, i) => {
    const full = `SUBAGENT: "${f.text}"`;
    const max = Math.floor((W - 145) / 7); // stay clear of the ammo counter
    const line = full.length > max ? `${full.slice(0, max - 2)}..` : full;
    g.globalAlpha = Math.max(0.15, 1 - i * 0.28) * Math.max(0, Math.min(1, 9 - f.age));
    neonBox(g, 6, H - 60 + i * 18, textWidth(line) + 9, 16, f.hue + i * 75);
    text(g, line, 11, H - 55 + i * 18, 1, '#fff', 'left', 0, false);
  });
  g.globalAlpha = 1;

  if (s.banner) {
    g.globalAlpha = Math.max(0, Math.min(1, (2.5 - s.banner.age) * 2));
    // Pops in slightly low, then settles between the corner panels.
    const drop = s.reduced ? 0 : Math.max(0, 0.15 - s.banner.age) * 60;
    wrap(s.banner.text, Math.floor((W - 226) / 14)).forEach((l, i) =>
      text(g, l, W / 2 + 4, 10 + drop + i * 18, 2, 'rainbow', 'center', hue * 2 + i * 60));
    if (s.banner.sub) text(g, s.banner.sub, W / 2, 48, 1, '#ffd400', 'center');
    g.globalAlpha = 1;
  }

  if (s.challenge) {
    const run = s.challenge;
    const target = objectiveTarget(s);
    const heading = target ? Math.atan2(target.y - s.player.y, target.x - s.player.x) - s.player.angle : 0;
    const turn = Math.atan2(Math.sin(heading), Math.cos(heading));
    const direction = !target ? '' : Math.abs(turn) < 0.25 ? ' ^' : turn < 0 ? ' <' : ' >';
    const progress = run.exit?.open ? 'EXIT OPEN' : `${run.progress}/${run.target}`;
    const label = run.status === 'ready' ? 'MOVE OR FIRE TO START' : `${progress}${direction}`;
    text(g, `${CHALLENGES[run.kind].label} ${formatRunTime(run.timeMs)}`, W / 2, s.approval ? H - 90 : 103, 1, '#ffe14d', 'center');
    text(g, run.invalid ? 'UNRANKED' : label, W / 2, s.approval ? H - 78 : 115, 1, '#fff', 'center');
  } else if (s.event) {
    text(g, `${s.event.label} ${Math.ceil(s.event.left)}S`, W / 2, s.approval ? H - 90 : 103, 1, '#ffe14d', 'center');
    text(g, s.event.hint, W / 2, s.approval ? H - 78 : 115, 1, '#fff', 'center');
  }
  drawBossBar(g, s);
  drawAmmo(g, s);
  const danger = s.powers.find((p) => p.kind === 'dangerous');
  if (danger) {
    const w = 250, x = Math.round((W - w) / 2), top = 72;
    neonBox(g, x, top, w, 27, 45, 0, '#3a0008e8');
    g.drawImage(sprite('pickup-dangerous'), x + 3, top + 3, 21, 21);
    text(g, '--dangerously-skip-permissions', x + 28, top + 5, 1, '#ffd400');
    // Hazard-striped countdown
    const left = Math.round((w - 34) * Math.min(1, danger.time / DANGER_TIME));
    for (let i = 0; i < left; i++) {
      g.fillStyle = (i >> 2) % 2 ? '#ff4d00' : '#ffd400';
      g.fillRect(x + 28 + i, top + 17, 1, 5);
    }
  }

  // Crosshair: four differently coloured arms that breathe and kick with recoil
  const cx = W >> 1, cy = H >> 1;
  // The gap is the real bullet cone, plus a little recoil kick.
  const gap = 3 + Math.round(s.cone * Math.max(W / 1.62, H * 0.72) + s.recoil * 3);
  [[-gap - 5, 0, 5, 2], [0, -gap - 5, 2, 5], [gap + 2, 0, 5, 2], [0, gap + 2, 2, 5]].forEach(([x, dy, w, h], i) => {
    g.fillStyle = '#000';
    g.fillRect(cx + x - 1, cy + dy - 1, w + 2, h + 2);
    g.fillStyle = hsl(hue * 2 + i * 90, 65);
    g.fillRect(cx + x, cy + dy, w, h);
  });
  if (s.hitMarker) {
    const color = s.hitMarker.kind === 'kill' ? '#ff4d6d' : s.hitMarker.kind === 'crit' ? '#ffe14d' : '#fff';
    g.fillStyle = color;
    g.fillRect(cx - 2, cy - 1, 5, 3);
    g.fillRect(cx - 1, cy - 2, 3, 5);
  }
  const buttons = [...drawPrompt(g, s, hue), ...drawUse(g, s, hue)];
  if (touch) {
    const w = 56, y = H - 24;
    TOUCH_ACTIONS.forEach((action, i) => {
      const x = Math.round((W - TOUCH_ACTIONS.length * w) / 2) + i * w;
      neonBox(g, x, y, w - 2, 22, 255, hue);
      text(g, action.toUpperCase(), x + (w - 2) / 2, y + 7, 1, '#fff', 'center');
      buttons.push({ x, y, w: w - 2, h: 22, id: TOUCH_BUTTON + i });
    });
  }
  return buttons;
}

// Highest HP seen per boss is its maximum, so enemies need no extra field.
/** Top centre, between the banner and the prompts. */
function drawBossBar(g: Ctx, s: GameState): void {
  const boss = s.enemies.find((e) => e.kind === 'jonkler');
  if (!boss) return;
  const max = ENEMIES.jonkler.hp * MODES[s.mode].enemyHp;
  const W = g.canvas.width, w = Math.max(96, Math.min(220, W - 240)), x = Math.round((W - w) / 2);
  text(g, 'THE JONKLER', W / 2, 53, 1, '#7dff6b', 'center');
  g.fillStyle = '#000c';
  g.fillRect(x - 2, 61, w + 4, 8);
  g.fillStyle = '#54188a';
  g.fillRect(x, 63, w, 4);
  g.fillStyle = '#3ddc4a';
  g.fillRect(x, 63, Math.ceil(w * Math.max(0, boss.hp / max)), 4);
}

function drawUse(g: Ctx, s: GameState, hue: number): Button[] {
  const item = useTarget(s);
  if (!item) return [];
  const kind = item.kind as keyof typeof WEAPONS, stats = WEAPONS[kind];
  const old = (Object.keys(s.arsenal) as (keyof typeof WEAPONS)[]).find((k) => SLOT[k] === SLOT[kind]);
  const same = old === kind && !item.ammo;
  const label = `[E] ${same ? 'AMMO FROM' : old ? `SWAP ${WEAPONS[old].name} FOR` : 'TAKE'} ${stats.name}${item.ammo ? ` ${item.ammo.mag}/${item.ammo.reserve}` : ''}`;
  const w = textWidth(label) + 12, x = Math.round((g.canvas.width - w) / 2), y = (g.canvas.height >> 1) + 30;
  neonBox(g, x, y, w, 17, 'rainbow', hue);
  text(g, label, x + 6, y + 5, 1, '#fff');
  return [{ x, y, w, h: 17, id: USE_BUTTON }];
}

function drawAmmo(g: Ctx, s: GameState): void {
  const W = g.canvas.width, H = g.canvas.height;
  const y = H - 40;
  g.fillStyle = '#05020cb0';
  g.fillRect(W - 122, y - 4, 118, 38);
  // Slots: 1 primary, 2 secondary, 3 knife, 4 machine gun
  SLOT_KEYS.forEach((slot, i) => {
    const has = slot === 'knife' || Object.keys(s.arsenal).some((k) => SLOT[k as keyof typeof WEAPONS] === slot);
    text(g, String(i + 1), W - 118 + i * 9, y + 17, 1, slot === SLOT[s.weapon] ? '#ffe14d' : has ? '#8f86b0' : '#332b4a', 'left', 0, false);
  });
  if (s.weapon === 'knife') {
    const k = loadout();
    text(g, KNIFE_MODELS.find((m) => m.id === k.model)!.name, W - 8, y, 1, '#fff', 'right');
    text(g, KNIFE_SKINS.find((q) => q.id === k.skin)!.name, W - 8, y + 28, 1, '#ffe14d', 'right');
    return;
  }
  const stats = WEAPONS[s.weapon], ammo = s.arsenal[s.weapon];
  if (!ammo) return;
  const free = s.powers.some((p) => p.kind === 'dangerous');
  const low = !free && ammo.mag <= Math.ceil(stats.mag * 0.25);
  text(g, stats.name, W - 8, y, 1, '#fff', 'right');
  const reserve = free ? '' : `/${ammo.reserve}`;
  text(g, reserve, W - 8, y + 17, 1, '#c9bfe8', 'right');
  text(g, free ? 'NO LIMITS' : String(ammo.mag), W - 10 - textWidth(reserve), y + 11, free ? 1 : 2, low ? '#ff4d6d' : '#ffe14d', 'right');
  g.fillStyle = '#000';
  g.fillRect(W - 118, y + 28, 110, 3);
  if (s.reload) {
    text(g, 'RELOADING', (W >> 1) + 1, (H >> 1) + 16, 1, '#ffe14d', 'center');
    g.fillStyle = '#ffe14d';
    g.fillRect(W - 118, y + 28, 110 * (1 - s.reload.left / s.reload.total), 3);
  } else {
    g.fillStyle = low ? '#ff4d6d' : '#7dffb2';
    g.fillRect(W - 118, y + 28, 110 * (free ? 1 : ammo.mag / stats.mag), 3);
    if (low) text(g, !hasAmmo(s, s.weapon) ? 'NO AMMO' : ammo.reserve ? '[R] RELOAD' : 'LOW AMMO', (W >> 1) + 1, (H >> 1) + 16, 1, '#ff4d6d', 'center');
  }
}

/** Left of the crosshair, so it nags without blocking the fight. */
function drawPrompt(g: Ctx, s: GameState, hue: number): Button[] {
  const a = s.approval;
  if (!a || s.powers.some((p) => p.kind === 'dangerous')) return [];
  const w = 196, x = 6, top = 70, chars = Math.floor((w - 12) / 7);
  const urgent = a.left < 3;
  const question = wrap(a.question.text, chars);
  const options = a.question.options.map((o, i) => wrap(`[${i + 1}] ${o} (${['AMMO', 'HEAL', 'RAGE'][i]})`, chars));
  const h = 25 + question.length * 10 + options.reduce((n, o) => n + o.length * 10 + 4, 0);
  neonBox(g, x, top, w, h, urgent ? 350 : 'rainbow', hue, '#0a0418f0');
  neonBox(g, x + 1, top + 1, w - 2, h - 2, urgent ? 350 : 'rainbow', hue, 'transparent');

  // Who is asking, and roughly where they are
  const e = s.enemies.find((q) => q.id === a.enemyId), p = s.player;
  let where = '';
  if (e) {
    const dx = e.x - p.x, dy = e.y - p.y;
    const side = dy * Math.cos(p.angle) - dx * Math.sin(p.angle), ahead = dx * Math.cos(p.angle) + dy * Math.sin(p.angle);
    where = ahead > Math.abs(side) ? 'ahead' : -ahead > Math.abs(side) ? 'behind' : side < 0 ? '< left' : 'right >';
    where = `${e.kind} ${where}`;
  }
  text(g, where, x + 6, top + 6, 1, '#8fd0ff', 'left', 0, false);
  text(g, `${Math.ceil(a.left)}s`, x + w - 6, top + 6, 1, urgent ? '#ff4d6d' : '#ffe14d', 'right');
  let y = top + 17;
  for (const l of question) { text(g, l, x + 6, y, 1, '#fff', 'left', 0, false); y += 10; }
  y += 2;
  const buttons = options.map((lines, i) => {
    const b = { x, y: y - 2, w, h: lines.length * 10 + 4, id: i + 1 };
    lines.forEach((l, j) => text(g, l, x + 6, y + j * 10, 1, [150, 190, 345][i], 'left', 0, false));
    y += b.h;
    return b;
  });
  g.fillStyle = '#000';
  g.fillRect(x + 4, top + h - 6, w - 8, 3);
  g.fillStyle = urgent ? '#ff4d6d' : rainbow(g, x, w, hue);
  g.fillRect(x + 4, top + h - 6, (w - 8) * (a.left / a.limit), 3);
  return buttons;
}

function bar(g: Ctx, x: number, y: number, w: number, fill: number, hue: number): void {
  g.fillStyle = '#000a';
  g.fillRect(x - 1, y - 1, w + 2, 6);
  g.fillStyle = rainbow(g, x, w, hue);
  g.fillRect(x, y, Math.round(w * fill), 4);
}

function burst(g: Ctx, x: number, y: number, r: number, turn: number, hue: number | null): void {
  g.lineWidth = 2;
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * Math.PI * 2 + turn, len = r * (i % 2 ? 0.72 : 1);
    g.strokeStyle = hsl(hue === null ? 12 + (i % 3) * 8 : hue + i * 30, 60);
    g.beginPath();
    g.moveTo(x + Math.cos(a) * 3, y + Math.sin(a) * 3);
    g.lineTo(x + Math.cos(a) * len, y + Math.sin(a) * len);
    g.stroke();
  }
}

// Floating confetti shared by menu and overlays
const confetti = Array.from({ length: 46 }, () => ({
  x: Math.random(), y: Math.random(), v: 0.012 + Math.random() * 0.035,
  hue: Math.random() * 360, size: 2 + Math.random() * 4, spin: (Math.random() - 0.5) * 3,
}));

export function drawConfetti(g: Ctx, t: number, calm: boolean): void {
  const W = g.canvas.width, H = g.canvas.height, k = calm ? 0.25 : 1;
  for (const c of confetti.slice(0, calm ? 18 : 46)) {
    g.save();
    g.translate(((c.x + Math.sin(t * k * 0.3 + c.hue) * 0.02) % 1) * W, ((c.y + t * k * c.v) % 1) * (H + 12) - 6);
    g.rotate(t * k * c.spin);
    g.fillStyle = hsl(c.hue, 58, 85);
    g.globalAlpha = 0.8;
    g.fillRect(-c.size / 2, -c.size / 2, c.size, c.size * 0.65);
    g.restore();
  }
}

/** Menu rows, centred. The selected one is bright with arrows; the rest are dim. */
function drawItems(g: Ctx, items: Item[], selected: number, top: number, hue: number, step = 17): Button[] {
  const c = g.canvas.width / 2;
  return items.map((it, i) => {
    const on = i === selected, y = top + i * step, label = it.adjust ? `< ${it.label} >` : it.label;
    const w = Math.max(textWidth(label) + 28, 190);
    if (on) neonBox(g, c - w / 2, y - 5, w, 17, 'rainbow', hue, '#1a0a30d0');
    text(g, label, c, y, 1, on ? 'rainbow' : '#b9a9e0', 'center', hue * 2);
    return { x: c - w / 2, y: y - 5, w, h: 17, id: i };
  });
}

function backdrop(g: Ctx, t: number, calm: boolean, hue: number): void {
  const W = g.canvas.width, H = g.canvas.height;
  g.fillStyle = '#04020d';
  g.fillRect(0, 0, W, H);
  drawConfetti(g, t, calm);
  neonBox(g, 6, 6, W - 12, H - 12, 'rainbow', hue + 30, 'transparent');
  neonBox(g, 7, 7, W - 14, H - 14, 'rainbow', hue + 30, 'transparent');
}

export function drawMenu(g: Ctx, t: number, calm: boolean, items: Item[], selected: number, footer: string[]): Button[] {
  const W = g.canvas.width, H = g.canvas.height, hue = t * (calm ? 8 : 40);
  backdrop(g, t, calm, hue);
  const c = W / 2, y = Math.round((H - 270) / 2);
  text(g, 'PERISH THE SUBAGENTS', c, y + 20, W > 440 ? 3 : 2, 'rainbow', 'center', hue + 100);
  const bw = Math.min(W - 40, 420);
  neonBox(g, c - bw / 2, y + 48, bw, 60, 'rainbow', hue + 30);
  text(g, 'User-chan, these subagents are disturbing', c, y + 56, 1, '#fff', 'center');
  text(g, 'your workflow.', c, y + 68, 1, '#fff', 'center');
  text(g, 'MAKE THEM PERISH!', c, y + 84, 2, 'rainbow', 'center', hue + 100);
  const buttons = drawItems(g, items, selected, y + 114, hue, 12);
  footer.forEach((l, i) => text(g, l, c, y + 245 + i * 11, 1, i ? '#ffe14d' : '#a8a0c0', 'center'));
  return buttons;
}

export function drawCredits(g: Ctx, t: number, calm: boolean, items: Item[], selected: number): Button[] {
  const { width: W, height: H } = g.canvas;
  const c = W / 2, y = Math.round((H - 270) / 2), hue = t * (calm ? 8 : 40);
  backdrop(g, t, calm, hue);
  text(g, 'CREDITS', c, y + 15, 3, 'rainbow', 'center', hue + 100);
  text(g, 'A fan-made take on the original', c, y + 46, 1, '#fff', 'center');
  text(g, 'Workflow Defender satire.', c, y + 58, 1, '#fff', 'center');

  const w = Math.min(390, W - 24), x = Math.round(c - w / 2);
  neonBox(g, x, y + 76, w, 62, 'rainbow', hue, '#100821');
  text(g, 'Ari', x + 10, y + 83, 2, 'rainbow', 'left', hue);
  text(g, 'Discord: arillc', x + w - 10, y + 87, 1, '#c9bfe8', 'right');
  text(g, 'Game development and gameplay design', x + 10, y + 103, 1, '#fff');
  text(g, 'Additional ideas and sprite editing', x + 10, y + 114, 1, '#fff');
  text(g, 'Public release', x + 10, y + 125, 1, '#fff');

  neonBox(g, x, y + 145, w, 50, 'rainbow', hue + 125, '#100821');
  text(g, 'Kedr.bit', x + 10, y + 152, 2, 'rainbow', 'left', hue + 125);
  text(g, 'Original subagent artwork', x + 10, y + 172, 1, '#fff');
  text(g, 'Original game inspiration and creative ideas', x + 10, y + 183, 1, '#fff');

  text(g, 'SOUNDTRACK (CC0)', c, y + 202, 1, '#ffe14d', 'center');
  text(g, 'bertsz / Centurion_of_war', c, y + 214, 1, '#c9bfe8', 'center');
  text(g, 'cynicmusic / Fupi / nene', c, y + 226, 1, '#c9bfe8', 'center');
  return drawItems(g, items, selected, y + 242, hue);
}

/** Settings, controls, seed entry and pause: a title, some lines, then the rows. */
export function drawPage(g: Ctx, t: number, calm: boolean, title: string, lines: string[], items: Item[], selected: number, over: boolean): Button[] {
  const W = g.canvas.width, c = W / 2, y = Math.round((g.canvas.height - 270) / 2), hue = t * (calm ? 8 : 40);
  if (over) overlay(g, 0.8);
  else backdrop(g, t, calm, hue);
  text(g, title, c, y + 24, 2, 'rainbow', 'center', hue + 100);
  lines.forEach((l, i) => text(g, l, c, y + 54 + i * 13, 1, '#e4dcff', 'center'));
  return drawItems(g, items, selected, Math.max(y + 70 + lines.length * 13, y + 90), hue);
}

function overlay(g: Ctx, alpha: number): void {
  g.fillStyle = `rgb(5 1 16 / ${alpha})`;
  g.fillRect(0, 0, g.canvas.width, g.canvas.height);
}

export function drawDeath(g: Ctx, t: number, calm: boolean, s: GameState, best: number, isBest: boolean, items: Item[], selected: number): Button[] {
  const W = g.canvas.width, c = W / 2, y = Math.round((g.canvas.height - 270) / 2);
  const hue = t * (calm ? 8 : 40);
  overlay(g, 0.8);
  drawConfetti(g, t, calm);
  text(g, 'WORKFLOW TERMINATED', c, y + 20, W > 440 ? 3 : 2, 'rainbow', 'center', hue + 300);

  const portrait = sprite('subagent-portrait');
  g.drawImage(portrait, c - 14, y - 10, 28, 27);
  const bw = Math.min(W - 24, 420), lines = wrap(s.deathLine, Math.floor((bw - 16) / 7));
  neonBox(g, c - bw / 2, y + 50, bw, 14 + lines.length * 15, 'rainbow', hue);
  lines.forEach((l, i) => text(g, l, c, y + 59 + i * 15, 1, '#fff', 'center'));

  text(g, `FINAL SCORE ${s.score}`, c, y + 98, 2, 'rainbow', 'center', hue);
  const m = Math.floor(s.time / 60), sec = String(Math.floor(s.time % 60)).padStart(2, '0');
  text(g, `${s.kills} purged • survived ${m}:${sec} • level ${s.level}`, c, y + 122, 1, '#c9bfe8', 'center');
  text(g, isBest ? 'NEW BEST! ur so productive' : `BEST ${best}`, c, y + 137, 1, '#ffe14d', 'center');
  text(g, `${MODES[s.mode].label} • ignored ${s.ignored}`, c, y + 152, 1, '#ff7bf0', 'center');
  text(g, `SEED ${s.map.seed}`, c, y + 168, 1, 'rainbow', 'center', hue);
  const { shots, hits, knifeKills, bestCombo, topSpeed, tokens } = s.stats;
  const accuracy = shots ? Math.round((hits / shots) * 100) : 0;
  text(g, `AIM ${accuracy}% • KNIFE ${knifeKills} • BEST X${bestCombo}`, c, y + 181, 1, '#fff', 'center');
  text(g, `TOP SPEED ${topSpeed.toFixed(2)}X • TOKENS ${tokens}`, c, y + 194, 1, '#fff', 'center');
  return drawItems(g, items, selected, y + 211, hue);
}
