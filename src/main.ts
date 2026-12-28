import { CHALLENGES, CHALLENGE_ORDER, challengeSeed, invalidate } from './challenge.ts';
import { advance, newClock } from './simulation.ts';
import { formatRunTime, recordRun, routeKey, RUN_RECORDS_KEY, type RunRecords } from './runRecords.ts';
import { drawSandboxPanel, isSurvivalBest, sandboxItems, sandboxKey, sandboxSteps, type Sandbox } from './sandbox.ts';
import type { ChallengeKind, GameState, Input, ModeKind } from './types.ts';
import { activatePower, newGame, update } from './game.ts';
import { normalizeSeed, randomSeed } from './map.ts';
import { GAME_VERSION, MODE_ORDER, MODES } from './config.ts';
import { present, renderWorld, resizeRenderer } from './render.ts';
import { drawDeath, drawHud, drawMenu, drawPage, TOUCH_ACTIONS, TOUCH_BUTTON, USE_BUTTON, type Button, type Item } from './screens.ts';
import { drawKnives, knifeItems, openKnives } from './knifeScreen.ts';
import { loadSprites } from './sprites.ts';
import { resizeHires } from './hires.ts';
import { play, playEffect, setVolumes, unlockAudio } from './audio.ts';
import { initMusic, jukebox, updateMusic } from './musicPlayer.ts';
import { drawMusic, musicItems, openMusic } from './musicMenu.ts';
import { makeCanvas } from './text.ts';

const MOUSE_SENS = 0.0023, KEY_TURN = 2.7, TOUCH_LOOK = 0.007;

const screen = document.querySelector<HTMLCanvasElement>('#screen')!;
const out = screen.getContext('2d')!;
const [buffer, g] = makeCanvas(480, 270);

type Page = 'main' | 'seed' | 'settings' | 'controls' | 'credits' | 'knives' | 'music' | 'speedrun' | 'records';
let mode: 'menu' | 'play' | 'pause' | 'dead' = 'menu';
let page: Page = 'main';
let selected = 0;
let state: GameState | null = null;
let buttons: Button[] = [];
let diedAt = 0;
let isBest = false;
let resumedAt = 0;
let clock = newClock();
let recordPage = 0;
let lostCourseTime = 0;
let blockStartJump = false;
let category: ChallengeKind = 'any';
let records: RunRecords = {};
let previousBest: NonNullable<ReturnType<typeof recordRun>>['best'] = null;
const route = (s: GameState) => ({ version: String(GAME_VERSION), category: s.challenge!.kind, mode: s.mode, seed: s.map.seed });


// Settings survive reloads; storage may be blocked, in which case defaults are fine.
const settings = {
  reduced: matchMedia('(prefers-reduced-motion: reduce)').matches,
  sfx: 1, music: 0.7, musicMuted: false, sens: 1,
  mode: 'acceptEdits' as ModeKind,
  seed: '', // empty = a new random map every run
};
let best: Partial<Record<ModeKind, number>> = {};
function loadObject<T extends object>(key: string, fallback: T): T {
  try {
    const value: unknown = JSON.parse(localStorage.getItem(key) ?? 'null');
    if (value && typeof value === 'object' && !Array.isArray(value)) return value as T;
  } catch { /* use the current value */ }
  return fallback;
}
Object.assign(settings, loadObject('perish-settings', {}));
records = loadObject(RUN_RECORDS_KEY, records);
best = loadObject('perish-best-modes', best);
if (!(settings.mode in MODES)) settings.mode = 'acceptEdits';
function save(): void {
  try { localStorage.setItem('perish-settings', JSON.stringify(settings)); } catch { /* not persisted */ }
}
function persist(key: string, value: object): void {
  try { localStorage.setItem(key, JSON.stringify(value)); } catch { /* not persisted */ }
}

function resize(): void {
  const aspect = innerWidth / innerHeight;
  // 270 lines tall on landscape, at least 360 columns wide on portrait.
  const W = Math.min(1080, Math.max(360, Math.round(270 * aspect)));
  const H = Math.round(W / aspect);
  buffer.width = W;
  buffer.height = H;
  // Match the display, up to 4x (1080 lines), for the smooth art; everything else stays 1x underneath.
  const sharp = resizeHires(W, H, Math.max(1, Math.min(4, (innerHeight * devicePixelRatio) / H)));
  screen.width = sharp.width;
  screen.height = sharp.height;
  g.imageSmoothingEnabled = out.imageSmoothingEnabled = false;
  resizeRenderer(W, H);
}
addEventListener('resize', resize);

// ---------- game flow ----------
function lockPointer(retry = true): void {
  // Right after Esc, browsers refuse to lock again for about a second. Play on unlocked and retry once.
  const failed = () => {
    if (retry) setTimeout(() => { if (mode === 'play' && !document.pointerLockElement) lockPointer(false); }, 1300);
  };
  (screen.requestPointerLock() as Promise<void> | undefined)?.catch(failed);
}

function begin(seed: string, sandbox?: true | Sandbox, challenge?: ChallengeKind): void {
  state = newGame({ mode: sandbox ? 'bypass' : settings.mode, seed, reduced: settings.reduced, sandbox, challenge });
  clock = newClock();
  lostCourseTime = 0;
  blockStartJump = false;
  previousBest = null;
  jukebox.newRun();
  resume();
}
const newRun = () => begin(settings.seed || randomSeed());
const courseSeed = () => category === 'daily' ? challengeSeed(category) : settings.seed || challengeSeed(category);
const restart = () => {
  if (!state) return;
  abandonChallenge();
  begin(state.map.seed, undefined, state.challenge?.kind);
};
function finishChallenge(s: GameState, status: 'complete' | 'failed'): void {
  const challenge = s.challenge!;
  records = loadObject(RUN_RECORDS_KEY, records);
  const key = routeKey(route(s));
  previousBest = records[key]?.best ?? null;
  isBest = status === 'complete' && !challenge.invalid && (!previousBest || challenge.timeMs < previousBest.ms);
  if (recordRun(records, { ...route(s), status, valid: !challenge.invalid, ms: challenge.timeMs, splits: challenge.splits.map((split) => split.timeMs) })) persist(RUN_RECORDS_KEY, records);
}
function abandonChallenge(): void {
  if (state?.challenge?.status === 'running') finishChallenge(state, 'failed');
}


function resume(): void {
  clearInput();
  mode = 'play';
  page = 'main';
  resumedAt = performance.now(); // the click that started the run is not a shot
  if (performance.now() > touchedAt + 1000) lockPointer();
}

function toMenu(): void {
  abandonChallenge();
  mode = 'menu';
  state = null;
  jukebox.stop();
  open('main');
  document.exitPointerLock();
}

function pause(): void {
  if (mode !== 'play') return;
  mode = 'pause';
  open('main');
  clearInput();
  if (document.pointerLockElement) document.exitPointerLock();
}

function open(p: Page): void {
  page = p;
  selected = 0;
}

// ---------- menus ----------
const step = (v: number, dir: number, by: number, lo: number, hi: number) =>
  Math.round(Math.max(lo, Math.min(hi, v + dir * by)) * 100) / 100;
const percent = (v: number) => (v ? `${Math.round(v * 100)}%` : 'OFF');

function showMusic(): void {
  openMusic();
  open('music');
}

const sandboxActions = {
  power: (kind: Parameters<typeof activatePower>[1]) => { if (state) activatePower(state, kind); },
  resume,
  reset: () => begin('', state?.sandbox ?? true),
  quit: toMenu,
  music: showMusic,
};

function items(): Item[] {
  if (mode === 'pause' && page === 'main' && state?.sandbox) {
    return sandboxItems(state, state.sandbox, state.hazards, sandboxActions);
  }
  const back: Item = { label: 'BACK', act: () => { save(); open('main'); } };
  const music: Item = { label: 'MUSIC', act: showMusic };
  const settingsItem: Item = { label: 'SETTINGS', act: () => open('settings') };
  const controls: Item = { label: 'CONTROLS', act: () => open('controls') };
  const quit: Item = { label: 'QUIT TO MENU [E]', act: toMenu };
  if (page === 'settings') {
    const volumes = () => { setVolumes(settings.sfx); play(['pickup']); };
    return [
      { label: jukebox.ready && !jukebox.tracks.length ? 'MUSIC: NO FILE' : `MUSIC: ${percent(settings.musicMuted ? 0 : settings.music)}`, adjust: (d) => {
        settings.music = step(settings.music, d, 0.1, 0, 1);
        settings.musicMuted = false;
        volumes();
      } },
      { label: `SOUND: ${percent(settings.sfx)}`, adjust: (d) => { settings.sfx = step(settings.sfx, d, 0.1, 0, 1); volumes(); } },
      { label: `MOUSE SPEED: ${percent(settings.sens)}`, adjust: (d) => { settings.sens = step(settings.sens, d, 0.1, 0.2, 3); } },
      { label: `EFFECTS: ${settings.reduced ? 'REDUCED' : 'FULL'}`, adjust: () => {
        settings.reduced = !settings.reduced;
        if (state) state.reduced = settings.reduced;
      } },
      back,
    ];
  }
  if (page === 'records') return [
    { label: `PAGE ${recordPage + 1}/${Math.max(1, Math.ceil(Object.keys(records).length / 4))}`, adjust: (d) => {
      recordPage = Math.max(0, Math.min(Math.ceil(Object.keys(records).length / 4) - 1, recordPage + d));
    } },
    back,
  ];
  if (page === 'speedrun') return [
    { label: CHALLENGES[category].label, adjust: (d) => {
      category = CHALLENGE_ORDER[(CHALLENGE_ORDER.indexOf(category) + d + CHALLENGE_ORDER.length) % CHALLENGE_ORDER.length];
    } },
    { label: 'START COURSE', act: () => begin(courseSeed(), undefined, category) },
    { label: 'COPY SEED', act: () => { void navigator.clipboard?.writeText(courseSeed()).catch(() => {}); } },
    back,
  ];
  if (page === 'knives') return knifeItems(() => open('main'));
  if (page === 'music') return musicItems(settings, save, () => open('main'));
  if (page !== 'main') return [back];
  if (mode === 'pause') {
    return [{ label: 'PROCEED', act: resume }, { label: 'RESTART THIS MAP', act: restart }, music, settingsItem, controls, quit];
  }
  if (mode === 'dead') {
    if (state?.challenge) return [{ label: 'RETRY [F2]', act: restart }, { label: 'COPY SEED', act: () => { if (state) void navigator.clipboard?.writeText(state.map.seed).catch(() => {}); } }, quit];
    return [
      { label: settings.seed ? 'RETRY' : 'RETRY (NEW MAP)', act: newRun },
      { label: 'RETRY THIS MAP', act: restart },
      quit,
    ];
  }
  return [
    { label: 'PLAY', act: newRun },
    { label: 'SPEEDRUN', act: () => open('speedrun') },
    { label: 'RECORDS', act: () => { records = loadObject(RUN_RECORDS_KEY, records); recordPage = 0; open('records'); } },
    { label: `MODE: ${MODES[settings.mode].label}`, adjust: (d) => {
      const n = MODE_ORDER.length;
      settings.mode = MODE_ORDER[(MODE_ORDER.indexOf(settings.mode) + d + n) % n];
      save();
    } },
    { label: 'KNIFE INVENTORY', act: () => { openKnives(); open('knives'); } },
    { label: `SEED: ${settings.seed || 'RANDOM'}`, act: () => open('seed') },
    music,
    settingsItem,
    controls,
    { label: 'SANDBOX', act: () => begin('', true) },
    { label: 'CREDITS', act: () => open('credits') },
  ];
}

const PAGES: Record<Exclude<Page, 'main' | 'knives' | 'music'>, () => [string, string[]]> = {
  speedrun: () => ['SPEEDRUN', [CHALLENGES[category].blurb, `SEED ${courseSeed()} / ${MODES[settings.mode].label}`, 'F2 quick restart']],
  records: () => ['RECORDS', Object.values(records).reverse().slice(recordPage * 4, recordPage * 4 + 4).flatMap(({ route, best: pb, attempts, failures }) => [
    `${route.category.toUpperCase()} / ${route.mode.toUpperCase()} / V${route.version}`,
    `${route.seed} ${pb ? formatRunTime(pb.ms) : '--'} (${attempts - failures}/${attempts})`,
  ])],
  seed: () => ['CUSTOM SEED', ['same seed = same map. type or paste one.', 'letters, numbers and dashes. empty = random', '', `> ${settings.seed}_`]],
  settings: () => ['SETTINGS', ['up / down to pick, left / right to change']],
  controls: () => ['CONTROLS', [
    'WASD move • MOUSE look • CLICK fire', 'SPACE jump • SHIFT or C slide • R reload', 'E take gun • G drop • T inspect • V knife',
    '1 primary 2 pistol 3 knife 4 MG • Q/WHEEL', '1-3 answer prompts while one is open', 'ESC or P pause • M mute',
    'HOP: tap SPACE as u land, strafe and turn', 'SLIDE under high shots, JUMP low ones', '',
    'touch: left - move, right - look + fire', 'second finger - jump, tap top - pause',
  ]],
  credits: () => ['CREDITS', [
    'CONTEXT COMPACTOR IDEA: KEDR',
    'a game about u vs ur own subagents', '', 'renderer, menus, noise: opus', 'violence: sonnet', 'whining: haiku and user-chan',
    'maps and hopping: gpt', '', 'music (bring ur own file):', 'xi - FREEDOM DiVE', '', 'no subagents were asked for permission',
  ]],
};

function activate(i: number, dir = 1): void {
  const it = items()[i];
  if (!it || (mode === 'dead' && performance.now() - diedAt < 700)) return; // ignore panic-clicks right after dying
  selected = i;
  play(['switch']);
  if (it.act) it.act();
  else it.adjust!(dir);
  if (page === 'settings') save();
}

function menuKey(e: KeyboardEvent): void {
  const list = items(), n = list.length;
  if (page === 'seed') {
    if (e.code === 'Backspace') settings.seed = settings.seed.slice(0, -1);
    else if (e.key.length === 1) settings.seed = normalizeSeed(settings.seed + e.key);
  }
  if (e.code === 'ArrowUp' || (e.code === 'KeyW' && page !== 'seed')) selected = (selected + n - 1) % n;
  else if (e.code === 'ArrowDown' || (e.code === 'KeyS' && page !== 'seed')) selected = (selected + 1) % n;
  else if ((page === 'knives' || page === 'music') && !list[selected].adjust && (e.code === 'ArrowLeft' || e.code === 'KeyA')) selected = (selected + n - 1) % n;
  else if ((page === 'knives' || page === 'music') && !list[selected].adjust && (e.code === 'ArrowRight' || e.code === 'KeyD')) selected = (selected + 1) % n;
  else if (e.code === 'ArrowLeft' && list[selected].adjust) activate(selected, -1);
  else if (e.code === 'ArrowRight' && list[selected].adjust) activate(selected, 1);
  else if (e.repeat) return;
  else if (e.code === 'Enter' || (e.code === 'Space' && page !== 'seed')) activate(selected);
  else if (e.code === 'Escape' && page !== 'main') { save(); open('main'); }
  // Not right after dying: E is also the pick-up key.
  else if (e.code === 'KeyE' && mode !== 'menu' && page === 'main' && !(mode === 'dead' && performance.now() - diedAt < 700)) toMenu();
}

// ---------- input ----------
const keys = new Set<string>();
let mouseTurn = 0, mousePitch = 0, mouseFire = false;
let tapped = false; // a click shorter than one frame still fires
let hopped = false, reload = false, digit = 0, cycle = 0; // one-frame presses
let touchSlide = false;
let use = false, drop = false, inspect = false, knife = false;
let wheelAt = 0;
let stick: { id: number; x: number; y: number; dx: number; dy: number } | null = null;
let look: { id: number; x: number; y: number } | null = null;
let touchedAt = -Infinity; // touches also emit fake mouse events

function clearInput(): void {
  keys.clear();
  mouseTurn = mousePitch = digit = cycle = 0;
  touchSlide = false;
  mouseFire = tapped = hopped = reload = use = drop = inspect = knife = false;
  stick = look = null;
}

function toggleMute(): void {
  const on = settings.sfx > 0 || (settings.music > 0 && !settings.musicMuted);
  settings.sfx = on ? 0 : 1;
  settings.musicMuted = on;
  if (!on && !settings.music) settings.music = 0.7;
  setVolumes(settings.sfx);
  save();
}

addEventListener('keydown', (e) => {
  if (e.ctrlKey || e.metaKey || e.altKey) return;
  if (/^(Arrow|Space|Tab|Backspace)/.test(e.code)) e.preventDefault();
  unlockAudio();
  if (e.code === 'KeyM' && !e.repeat && page !== 'seed') return toggleMute();
  if (e.code === 'F2' && !e.repeat && state?.challenge) return restart();
  if (mode !== 'play') {
    menuKey(e);
    if (e.code === 'Space' && state?.challenge?.status === 'ready') blockStartJump = true;
    return;
  }
  if (e.code === 'Space' && blockStartJump) return;
  if (e.code === 'Escape' || e.code === 'KeyP') return pause();
  if (state?.sandbox && !e.repeat) {
    if (e.code === 'Tab') return pause();
    if (sandboxKey(e.code, state, state.sandbox, state.hazards, sandboxActions)) return;
  }
  keys.add(e.code); // repeats too, so keys held through a resume keep working
  if (e.repeat) return;
  if (e.code === 'Space') hopped = true;
  else if (e.code === 'KeyR') reload = true;
  else if (e.code === 'KeyQ') cycle = 1;
  else if (e.code === 'KeyE') use = true;
  else if (e.code === 'KeyG') drop = true;
  else if (e.code === 'KeyT') inspect = true;
  else if (e.code === 'KeyV') knife = true;
  else if (/^(Digit|Numpad)[1-4]$/.test(e.code)) digit = Number(e.code.slice(-1));
  else if (import.meta.env.DEV && e.code === 'F9') activatePower(state!, 'dangerous'); // debug only
});
addEventListener('keyup', (e) => {
  keys.delete(e.code);
  if (e.code === 'Space') blockStartJump = false;
});
addEventListener('paste', (e) => {
  if (mode === 'menu' && page === 'seed') settings.seed = normalizeSeed(e.clipboardData?.getData('text') ?? '');
});
addEventListener('blur', () => { pause(); clearInput(); });
document.addEventListener('visibilitychange', () => { if (document.hidden) pause(); });
document.addEventListener('pointerlockchange', () => { if (!document.pointerLockElement) pause(); });
addEventListener('contextmenu', (e) => e.preventDefault());
addEventListener('wheel', (e) => {
  if (mode !== 'play' || performance.now() < wheelAt + 90 || !e.deltaY) return; // one notch, one weapon
  wheelAt = performance.now();
  cycle = Math.sign(e.deltaY);
});

const hit = (e: PointerEvent) => {
  const x = (e.clientX / innerWidth) * buffer.width, y = (e.clientY / innerHeight) * buffer.height;
  return buttons.find((q) => x >= q.x && x < q.x + q.w && y >= q.y && y < q.y + q.h);
};

screen.addEventListener('pointerdown', (e) => {
  const touch = e.pointerType === 'touch';
  if (touch) touchedAt = performance.now();
  unlockAudio();
  if (mode !== 'play') {
    const b = e.button === 0 ? hit(e) : undefined;
    // Clicking the left arrow of a "< value >" row steps backwards.
    if (b) activate(b.id, (e.clientX / innerWidth) * buffer.width < b.x + b.w * 0.4 ? -1 : 1);
    return;
  }
  if (!touch) {
    if (!document.pointerLockElement) lockPointer(false);
    return;
  }
  const answer = hit(e);
  const action = answer && TOUCH_ACTIONS[answer.id - TOUCH_BUTTON];
  if (action === 'slide') touchSlide = true;
  else if (action === 'reload') reload = true;
  else if (action === 'knife') knife = true;
  else if (action === 'inspect') inspect = true;
  else if (action === 'drop') drop = true;
  else if (answer?.id === USE_BUTTON) use = true;
  else if (answer) digit = answer.id;
  else if (e.clientY < innerHeight * 0.07) pause();
  else if (e.clientX < innerWidth / 2 && !stick) stick = { id: e.pointerId, x: e.clientX, y: e.clientY, dx: 0, dy: 0 };
  else if (e.clientX >= innerWidth / 2 && !look) { look = { id: e.pointerId, x: e.clientX, y: e.clientY }; tapped = true; }
  else hopped = true;
});
// Mouse events, because pointerdown/up only report the first and last of several held buttons.
addEventListener('mousedown', (e) => {
  if (mode === 'play' && e.button === 0 && performance.now() > Math.max(touchedAt + 1000, resumedAt + 100)) mouseFire = tapped = true;
});
addEventListener('mouseup', (e) => { if (e.button === 0) mouseFire = false; });
addEventListener('pointermove', (e) => {
  if (mode !== 'play') {
    const b = hit(e);
    if (b && e.pointerType !== 'touch') selected = b.id;
    return;
  }
  if (e.pointerType !== 'touch') {
    mouseTurn += e.movementX * MOUSE_SENS * settings.sens;
    mousePitch -= e.movementY * MOUSE_SENS * settings.sens;
  } else if (stick?.id === e.pointerId) {
    const limit = (v: number) => Math.max(-1, Math.min(1, v / 45));
    stick.dx = limit(e.clientX - stick.x);
    stick.dy = limit(e.clientY - stick.y);
  } else if (look?.id === e.pointerId) {
    mouseTurn += (e.clientX - look.x) * TOUCH_LOOK * settings.sens;
    mousePitch -= (e.clientY - look.y) * TOUCH_LOOK * settings.sens;
    look.x = e.clientX;
    look.y = e.clientY;
  }
});
for (const type of ['pointerup', 'pointercancel'] as const) {
  addEventListener(type, (e) => {
    if (stick?.id === e.pointerId) stick = null;
    else if (look?.id === e.pointerId) look = null;
  });
}

function readInput(dt: number): Input {
  const axis = (plus: string, minus: string) => Number(keys.has(plus)) - Number(keys.has(minus));
  const input: Input = {
    forward: stick ? -stick.dy : axis('KeyW', 'KeyS'),
    strafe: stick ? stick.dx : axis('KeyD', 'KeyA'),
    turn: mouseTurn + axis('ArrowRight', 'ArrowLeft') * KEY_TURN * dt,
    pitch: mousePitch + axis('ArrowUp', 'ArrowDown') * KEY_TURN * 0.6 * dt,
    fire: tapped || mouseFire || keys.has('KeyF') || look !== null,
    jump: hopped || keys.has('Space'),
    slide: touchSlide || keys.has('ShiftLeft') || keys.has('ShiftRight') || keys.has('KeyC'),
    reload, cycle, digit, use, drop, inspect, knife,
  };
  mouseTurn = mousePitch = digit = cycle = 0;
  touchSlide = tapped = hopped = reload = use = drop = inspect = knife = false;
  return input;
}

// ---------- loop ----------
let last = performance.now();
function tick(now: number): void {
  requestAnimationFrame(tick);
  const elapsed = Math.max(0, (now - last) / 1000);
  const dt = Math.min(0.05, elapsed), t = now / 1000;
  last = now;

  if (state && (mode === 'play' || mode === 'dead')) {
    if (state.challenge?.status === 'running') {
      lostCourseTime += elapsed - dt;
      if (lostCourseTime > 0.1) invalidate(state, 'TOO MUCH SIMULATION TIME LOST');
    }
    const input = readInput(dt);
    if (state.sandbox) {
      for (const step of sandboxSteps(state.sandbox, input, dt)) update(state, step.input, step.dt);
    } else advance(state, clock, input, dt);
    play(state.sfx);
    state.sfx.length = 0;
    if (state.over && mode === 'play') {
      mode = 'dead';
      open('main');
      diedAt = now;
      if (state.challenge) finishChallenge(state, state.challenge.status === 'complete' ? 'complete' : 'failed');
      else {
        isBest = isSurvivalBest(state, best[state.mode] ?? 0);
        if (isBest) {
          best = loadObject('perish-best-modes', best);
          isBest = state.score > (best[state.mode] ?? 0);
          if (isBest) {
            best[state.mode] = state.score;
            persist('perish-best-modes', best);
          }
        }
      }
      document.exitPointerLock(); // cursor back for the buttons
    }
  }
  if (updateMusic(dt, {
    situation: !state ? 'menu' : mode === 'pause' ? 'pause' : mode === 'dead' ? 'dead' : 'play',
    danger: state?.powers.some((p) => p.kind === 'dangerous') ?? false,
    boss: state?.enemies.find((e) => e.kind === 'jonkler')?.id ?? null,
    browsing: page === 'music',
    volume: settings.musicMuted ? 0 : settings.music,
  }) === 'fallback') playEffect('boss-omen');

  const calm = settings.reduced;
  if (state) renderWorld(g, state);
  if (state && mode === 'play') buttons = drawHud(g, state, touchedAt > -Infinity || matchMedia('(pointer: coarse)').matches);
  else if (page === 'knives') buttons = drawKnives(g, t, calm, selected);
  else if (page === 'music') buttons = drawMusic(g, t, calm, items(), selected, state !== null);
  else if (page !== 'main') {
    const [title, lines] = PAGES[page]();
    buttons = drawPage(g, t, calm, title, lines, items(), selected, state !== null);
  } else if (state && mode === 'pause') {
    if (state.sandbox) buttons = drawSandboxPanel(g, t, calm, state, state.sandbox, state.hazards, items(), selected);
    else
    buttons = drawPage(g, t, calm, 'WORKFLOW PAUSED', [
      'the subagents are waiting for approval', '', `${MODES[state.mode].label} • SEED ${state.map.seed}`,
    ], items(), selected, true);
  } else if (state?.challenge) {
    const c = state.challenge;
    const delta = c.status === 'complete' && previousBest ? c.timeMs - previousBest.ms : null;
    buttons = drawPage(g, t, calm, c.status === 'complete' ? 'COURSE COMPLETE' : 'ATTEMPT FAILED', [
      `${CHALLENGES[c.kind].label}  ${formatRunTime(c.timeMs)}  SEED ${state.map.seed}`,
      c.invalid ? `UNRANKED: ${c.invalid}` : isBest ? 'NEW PERSONAL BEST' : delta === null ? '' : `PB DELTA ${delta >= 0 ? '+' : '-'}${formatRunTime(Math.abs(delta))}`,
      ...c.splits.map(({label, timeMs}, i) => {
        const old = previousBest?.splits[i];
        const diff = old === undefined ? null : timeMs - old;
        return `${label}  ${formatRunTime(timeMs)}${diff === null ? '' : `  ${diff >= 0 ? '+' : '-'}${formatRunTime(Math.abs(diff))}`}`;
      }),
    ], items(), selected, true);
  } else if (state) buttons = drawDeath(g, t, calm, state, best[state.mode] ?? 0, isBest, items(), selected);
  else {
    const top = best[settings.mode];
    buttons = drawMenu(g, t, calm, items(), selected, [MODES[settings.mode].blurb, top ? `BEST ${top}` : 'PURGE SUBAGENTS TO BOOST YOUR SPEED!']);
  }
  present(out, g, calm);
}

resize();
loadSprites();
setVolumes(settings.sfx);
initMusic();
screen.focus();
requestAnimationFrame(tick);

// Poke at the running game from the dev console: perish.power('dangerous')
if (import.meta.env.DEV) {
  Object.assign(window, { perish: {
    get state() { if (state) invalidate(state, 'DEV STATE ACCESSED'); return state; },
    get mode() { return mode; },
    get page() { return page; },
    power: (kind: Parameters<typeof activatePower>[1]) => state && activatePower(state, kind),
  } });
}
