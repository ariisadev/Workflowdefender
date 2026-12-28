import { pirateDiscovered, recordPirateDiscovery } from './pirate.ts';
import { sample, type Anim, type Key } from './viewmodel.ts';

// Knife cosmetics, their animations and the saved loadout. No stats live here: every knife fights with KNIFE.
export const KNIFE_MODELS = [
  { id: 'default', name: 'DEFAULT KNIFE', short: 'DEFAULT' },
  { id: 'butterfly', name: 'BUTTERFLY', short: 'BFLY' },
  { id: 'karambit', name: 'KARAMBIT', short: 'KARAM' },
  { id: 'bayonet', name: 'BAYONET', short: 'BAYO' },
  { id: 'm9', name: 'M9 BAYONET', short: 'M9' },
  { id: 'flip', name: 'FLIP KNIFE', short: 'FLIP' },
  { id: 'daggers', name: 'SHADOW DAGGERS', short: 'DAGGER' },
  { id: 'talon', name: 'TALON KNIFE', short: 'TALON' },
] as const;

export const KNIFE_SKINS = [
  { id: 'steel', name: 'DEFAULT STEEL' },
  { id: 'fade', name: 'RAINBOW FADE' },
  { id: 'crimson', name: 'CRIMSON WEB' },
  { id: 'blackout', name: 'BLACKOUT' },
  { id: 'blue', name: 'BLUE STEEL' },
  { id: 'ultraviolet', name: 'ULTRAVIOLET' },
  { id: 'damascus', name: 'DAMASCUS' },
  { id: 'marble', name: 'MARBLE FADE' },
  { id: 'neon', name: 'NEON GLITCH' },
  { id: 'rgb', name: 'RGB OVERLOAD' },
  { id: 'overflow', name: 'CONTEXT OVERFLOW' },
  { id: 'pirate', name: 'PIRATE GOLD' }, // secret: only listed once unlocked
] as const;

export type KnifeModel = (typeof KNIFE_MODELS)[number]['id'];
export type KnifeSkin = (typeof KNIFE_SKINS)[number]['id'];
export interface Loadout { model: KnifeModel; skin: KnifeSkin; }

const LOADOUT_KEY = 'perish-knife';

// Storage may be blocked or missing; the choice then lasts for this visit only.
const read = (key: string): string | null => {
  try { return localStorage.getItem(key); } catch { return null; }
};
const write = (key: string, value: string): void => {
  try { localStorage.setItem(key, value); } catch { /* not persisted */ }
};

let equipped: Loadout | null = null;
let pirate = false;

export const isPirateGoldUnlocked = (): boolean => pirate || pirateDiscovered();

export function unlockPirateGold(): void {
  pirate = true;
  recordPirateDiscovery();
}

export const availableSkins = () => KNIFE_SKINS.filter((s) => s.id !== 'pirate' || isPirateGoldUnlocked());

/** Anything unknown or still locked falls back to the default. */
function valid(raw: unknown): Loadout {
  const v = (raw ?? {}) as Partial<Loadout>;
  return {
    model: KNIFE_MODELS.find((m) => m.id === v.model)?.id ?? 'default',
    skin: availableSkins().find((s) => s.id === v.skin)?.id ?? 'steel',
  };
}

export function loadLoadout(): Loadout {
  let raw: unknown = null;
  try { raw = JSON.parse(read(LOADOUT_KEY) ?? 'null'); } catch { /* corrupt: default */ }
  return (equipped = valid(raw));
}

/** The equipped knife, cached: the renderer asks every frame. */
export const loadout = (): Loadout => equipped ?? loadLoadout();

export function equip(choice: Loadout): void {
  equipped = valid(choice);
  write(LOADOUT_KEY, JSON.stringify(equipped));
}

// ---------- animation ----------

export type KnifeAnim = Anim;

/** Offsets from the resting hold; all zero is at rest. Angles are radians, clockwise. */
export type Pose = {
  /** The hand, in knife lengths: +x right, +y down. */
  x: number; y: number;
  /** Wrist rotation; hand and knife together. */
  rot: number;
  /** The knife alone, about its pivot (the finger ring where there is one). */
  spin: number;
  /** About the blade's long axis: PI shows the other side. */
  turn: number;
  /** Folding knives: blade angle away from open, PI = closed. */
  fold: number;
  /** Butterfly: the loose handle's angle away from the gripped one. */
  bite: number;
};

const REST: Pose = { x: 0, y: 0, rot: 0, spin: 0, turn: 0, fold: 0, bite: 0 };
const PI = Math.PI, TAU = PI * 2;
type Track = Key<Pose>[];
/** Attacks list their variants; successive swings cycle through them. */
interface Moves { equip: Track; attack: Track[]; inspect: Track; }

// Damage lands on the press, so every attack reaches its strike by t = 0.2 and spends the rest recovering.
const slash: Track = [[0, {}], [0.18, { x: -0.55, y: -0.12, rot: -1.1, spin: -0.35 }, 'out'], [0.36, { x: -0.75, y: 0.18, rot: -1.45, spin: -0.4 }, 'out'], [1, {}]];
const backslash: Track = [[0, {}], [0.08, { x: 0.12, y: -0.1, rot: 0.35 }, 'out'], [0.22, { x: -0.7, y: -0.3, rot: -0.5, turn: PI }, 'out'], [0.45, { x: -0.35, y: -0.38, rot: 0.2, turn: PI }], [1, {}]];
const thrust: Track = [[0, {}], [0.1, { x: 0.16, y: 0.12, rot: 0.1 }, 'out'], [0.22, { x: -0.6, y: -0.48, rot: -0.15 }, 'out'], [0.45, { x: -0.5, y: -0.4 }], [1, {}]];
const claw: Track = [[0, {}], [0.16, { x: -0.3, y: -0.5, rot: -0.5, spin: -0.5 }, 'out'], [0.34, { x: -0.8, y: 0.05, rot: -1.6, spin: 0.4 }, 'out'], [0.55, { x: -0.5, y: 0.2, rot: -0.9 }], [1, {}]];
const hook: Track = [[0, {}], [0.18, { x: -0.6, y: 0.1, rot: 0.9, turn: PI }, 'out'], [0.36, { x: -0.75, y: -0.4, rot: 1.4, turn: PI }, 'out'], [1, {}]];
/** Present one face, roll the wrist, present the other, put it away. */
const bothSides: Track = [[0, {}], [0.18, { x: -0.55, y: -0.3, rot: 0.75 }, 'out'], [0.38, { x: -0.6, y: -0.32, rot: 0.85, spin: 0.1 }],
  [0.55, { x: -0.55, y: -0.32, rot: 0.45, turn: PI }], [0.78, { x: -0.6, y: -0.34, rot: 0.3, turn: PI, spin: -0.1 }], [1, {}]];

const MOVES: Record<KnifeModel, Moves> = {
  default: {
    equip: [[0, { y: 0.9, rot: 0.9 }], [0.75, { y: -0.05, rot: -0.1 }, 'out'], [1, {}]],
    attack: [slash, backslash],
    inspect: [[0, {}], [0.22, { x: -0.5, y: -0.3, rot: 0.6 }, 'out'], [0.45, { x: -0.52, y: -0.3, rot: 0.65, turn: PI }],
      [0.68, { x: -0.5, y: -0.28, rot: 0.55, turn: PI }], [0.82, { x: -0.3, y: -0.2, rot: 0.3 }], [1, {}]],
  },
  butterfly: {
    // Comes up closed, then the loose handle swings round while the blade rolls out.
    equip: [[0, { y: 0.45, rot: 0.5, fold: PI, bite: 0 }], [0.3, { y: 0.05, fold: PI }, 'out'],
      [0.6, { fold: PI * 0.5, bite: -PI, rot: -0.2 }, 'lin'], [0.85, { fold: 0, bite: -TAU * 0.9 }, 'lin'], [1, { bite: -TAU }, 'out']],
    attack: [[[0, {}], [0.2, { x: -0.6, y: -0.2, rot: -0.9 }, 'out'], [0.4, { x: -0.65, y: 0.1, rot: -1.2 }], [1, {}]], thrust],
    inspect: [[0, {}], [0.12, { x: -0.45, y: -0.3, rot: 0.35 }, 'out'],
      [0.24, { x: -0.45, y: -0.34, rot: 0.2, bite: -PI }, 'in'], [0.34, { x: -0.45, y: -0.3, rot: 0.3, bite: -PI, fold: PI }],
      [0.46, { x: -0.45, y: -0.32, rot: 0.5, bite: -TAU, fold: PI }, 'out'], [0.56, { x: -0.45, y: -0.36, rot: -0.1, bite: -TAU, fold: PI, turn: PI }],
      [0.68, { x: -0.45, y: -0.3, rot: 0.2, bite: -PI, fold: PI * 0.45, turn: PI }, 'in'], [0.8, { x: -0.45, y: -0.3, rot: 0.45, bite: 0, fold: 0 }, 'out'],
      [1, {}]],
  },
  karambit: {
    equip: [[0, { y: 0.7, rot: 0.4, spin: -TAU }], [0.7, { y: -0.05, spin: -0.5 }, 'lin'], [1, {}, 'out']],
    attack: [claw, hook],
    // Loose on the ring finger: one spin, catch, admire, spin back the other way.
    inspect: [[0, {}], [0.14, { x: -0.5, y: -0.35, rot: 0.3 }, 'out'], [0.34, { x: -0.5, y: -0.35, rot: 0.3, spin: TAU }],
      [0.52, { x: -0.55, y: -0.38, rot: 0.7, spin: TAU + 0.2, turn: PI }], [0.64, { x: -0.55, y: -0.38, rot: 0.7, spin: TAU, turn: PI }],
      [0.86, { x: -0.45, y: -0.3, rot: 0.2, spin: -TAU }], [1, { spin: -TAU }]],
  },
  bayonet: {
    equip: [[0, { x: 0.5, y: 0.8, rot: 0.3, turn: PI }], [0.55, { x: -0.12, y: -0.1, rot: -0.25, turn: PI * 0.5 }, 'out'], [1, {}]],
    attack: [thrust, slash],
    inspect: bothSides,
  },
  m9: {
    equip: [[0, { y: 0.9, rot: -0.9 }], [0.5, { x: -0.1, y: -0.18, rot: 0.3 }, 'out'], [0.75, { y: 0.05, rot: -0.08 }], [1, {}]],
    attack: [[[0, {}], [0.1, { x: 0.1, y: -0.35, rot: 0.6 }, 'out'], [0.24, { x: -0.65, y: 0.2, rot: -1.2 }, 'in'], [0.5, { x: -0.55, y: 0.24, rot: -1.1 }], [1, {}]], thrust],
    inspect: [[0, {}], [0.16, { x: -0.6, y: -0.35, rot: 1.1 }, 'out'], [0.34, { x: -0.62, y: -0.36, rot: 1.2 }],
      [0.5, { x: -0.55, y: -0.4, rot: 0.5, turn: PI }], [0.7, { x: -0.5, y: -0.42, rot: -0.35, turn: PI }],
      [0.82, { x: -0.4, y: -0.3, rot: 0.2 }], [1, {}]],
  },
  flip: {
    equip: [[0, { y: 0.4, rot: 0.4, fold: PI }], [0.4, { y: 0.02, fold: PI }, 'out'], [0.8, { rot: -0.2, fold: -0.08 }, 'in'], [1, {}]],
    // A quick wrist flick, point first.
    attack: [[[0, {}], [0.16, { x: -0.45, y: -0.3, rot: -0.35, spin: -0.5 }, 'out'], [0.3, { x: -0.55, y: -0.22, rot: -0.6, spin: 0.2 }], [1, {}]], slash],
    inspect: [[0, {}], [0.2, { x: -0.45, y: -0.3, rot: 0.5 }, 'out'], [0.38, { x: -0.45, y: -0.3, rot: 0.4, fold: PI * 0.92 }],
      [0.52, { x: -0.45, y: -0.3, rot: 0.7, fold: PI * 0.92, turn: PI }], [0.66, { x: -0.45, y: -0.33, rot: 0.55, fold: 0, turn: PI }, 'in'],
      [0.82, { x: -0.45, y: -0.3, rot: 0.6 }], [1, {}]],
  },
  daggers: { // each hand runs these; see knifePose for how the pair is offset
    equip: [[0, { y: 0.9, rot: 0.6 }], [0.7, { y: -0.1, rot: -0.15 }, 'out'], [1, {}]],
    attack: [[[0, {}], [0.2, { x: -0.35, y: -0.6, rot: 0.15 }, 'out'], [0.45, { x: -0.25, y: -0.4 }], [1, {}]]],
    inspect: [[0, {}], [0.2, { x: -0.25, y: -0.4, rot: 0.6 }, 'out'], [0.4, { x: -0.3, y: -0.42, rot: 0.5, spin: TAU }],
      [0.6, { x: -0.3, y: -0.45, rot: 0.2, spin: TAU, turn: PI }], [0.8, { x: -0.25, y: -0.35, rot: 0.4, spin: TAU, turn: TAU }], [1, { spin: TAU, turn: TAU }]],
  },
  talon: {
    equip: [[0, { x: 0.5, y: 0.6, spin: TAU }], [0.65, { x: -0.05, y: -0.08, spin: 0.3 }, 'out'], [1, {}]],
    attack: [hook, claw],
    // Reverse grip: flip out to a forward hold on the ring, show it, flick back.
    inspect: [[0, {}], [0.18, { x: -0.5, y: -0.3, rot: -0.3 }, 'out'], [0.36, { x: -0.5, y: -0.35, rot: -0.1, spin: -PI }, 'in'],
      [0.55, { x: -0.55, y: -0.36, rot: 0.3, spin: -PI, turn: PI }], [0.7, { x: -0.55, y: -0.36, rot: 0.3, spin: -PI, turn: PI }],
      [0.88, { x: -0.3, y: -0.2, spin: -TAU }, 'out'], [1, { spin: -TAU }]],
  },
};

/** The pose of one hand. `n` counts swings; `side` 1 is the second shadow dagger. */
export function knifePose(model: KnifeModel, anim: KnifeAnim, t: number, n = 0, side = 0): Pose {
  const moves = MOVES[model];
  if (model === 'daggers') {
    // Alternating stabs: the idle hand stays home. The inspect runs a beat behind on the second hand.
    if (anim === 'attack' && n % 2 !== side) return { ...REST };
    if (anim === 'inspect' && side) t = Math.max(0, t * 1.12 - 0.12);
  }
  return sample(REST, anim === 'attack' ? moves.attack[n % moves.attack.length] : moves[anim], t);
}

export const knifePoses = (model: KnifeModel, anim: KnifeAnim, t: number, n = 0): Pose[] =>
  (model === 'daggers' ? [0, 1] : [0]).map((side) => knifePose(model, anim, t, n, side));
