import { pirateDiscovered, recordPirateDiscovery } from './pirate.ts';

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

export type KnifeAnim = 'equip' | 'attack' | 'inspect';

export interface Pose {
  /** Offset in knife lengths, +x right, +y down. */
  x: number; y: number;
  /** Radians, clockwise. */
  rot: number;
  /** 1 = face on, -1 = mirrored: fakes turning the blade over. */
  flip: number;
  /** 0 = open, 1 = blade folded back into the handle (folding knives). */
  fold: number;
}

const TAU = Math.PI * 2;
const arc = (t: number) => Math.sin(Math.PI * t);
const ease = (t: number) => t * t * (3 - 2 * t);
const pose = (p: Partial<Pose>): Pose => ({ x: 0, y: 0, rot: 0, flip: 1, fold: 0, ...p });

/** How each model moves. `t` runs 0..1; every animation ends in the rest pose. */
const MOVES: Record<KnifeModel, Record<KnifeAnim, (t: number) => Pose>> = {
  default: {
    equip: (t) => pose({ y: 1 - ease(t), rot: 0.8 * (1 - t) }),
    attack: (t) => pose({ x: -0.9 * arc(t), y: 0.15 * arc(t), rot: -1.3 * arc(t) }),
    inspect: (t) => pose({ x: -0.5 * arc(t), y: -0.3 * arc(t), rot: 0.5 * arc(t), flip: Math.cos(TAU * ease(t)) }),
  },
  butterfly: {
    equip: (t) => pose({ y: 0.6 * (1 - ease(t)), fold: 1 - ease(t), rot: TAU * ease(t) }),
    attack: (t) => pose({ x: -0.8 * arc(t), rot: -0.9 * arc(t), fold: 0.3 * arc(t * 2 % 1) * arc(t) }),
    inspect: (t) => pose({ x: -0.45 * arc(t), y: -0.3 * arc(t), fold: Math.abs(Math.sin(t * Math.PI * 4)), rot: TAU * 2 * ease(t) }),
  },
  karambit: {
    equip: (t) => pose({ y: 0.7 * (1 - ease(t)), rot: -TAU * 2 * (1 - ease(t)) }),
    attack: (t) => pose({ x: -0.7 * arc(t), y: -0.35 * arc(t), rot: -2.2 * arc(t) }),
    inspect: (t) => pose({ x: -0.5 * arc(t), y: -0.35 * arc(t), rot: TAU * 4 * ease(t) }),
  },
  bayonet: {
    equip: (t) => pose({ x: 0.8 * (1 - ease(t)), y: 0.5 * (1 - ease(t)) }),
    attack: (t) => pose({ x: -1.1 * arc(t), y: -0.5 * arc(t), rot: 0.2 * arc(t) }),
    inspect: (t) => pose({ x: -0.6 * arc(t), y: -0.25 * arc(t), rot: 0.9 * arc(t), flip: Math.cos(TAU * t) }),
  },
  m9: {
    equip: (t) => pose({ y: -0.9 * (1 - ease(t)), rot: -1.4 * (1 - ease(t)) }),
    attack: (t) => pose({ x: -0.55 * arc(t), y: 0.6 * ease(t) * arc(t) - 0.4 * arc(t * 2 % 1), rot: 1.4 * arc(t) }),
    inspect: (t) => pose({ x: -0.6 * arc(t), y: -0.5 * arc(t), rot: -0.7 * arc(t) + 0.15 * Math.sin(t * TAU * 3) * arc(t) }),
  },
  flip: {
    equip: (t) => pose({ y: 0.5 * (1 - ease(Math.min(1, t * 2))), fold: 1 - ease(Math.max(0, t * 2 - 1)) }),
    attack: (t) => pose({ x: -0.75 * arc(t), y: 0.3 * arc(t), rot: -0.6 * arc(t) }),
    inspect: (t) => pose({ x: -0.45 * arc(t), y: -0.3 * arc(t), fold: arc(Math.min(1, Math.max(0, t * 2 - 0.5))), rot: 0.6 * arc(t) }),
  },
  daggers: {
    equip: (t) => pose({ y: 1 - ease(t), x: -0.3 * arc(t) }),
    attack: (t) => pose({ x: -0.5 * arc(t), y: -0.8 * arc(t), rot: 0.35 * arc(t) }),
    inspect: (t) => pose({ x: -0.4 * arc(t), y: -0.35 * arc(t), rot: TAU * ease(t), flip: Math.cos(TAU * 2 * t) }),
  },
  talon: {
    equip: (t) => pose({ x: 0.6 * (1 - ease(t)), rot: TAU * (1 - ease(t)) }),
    attack: (t) => pose({ x: -0.95 * arc(t), y: 0.35 * arc(t), rot: -1.8 * arc(t) }),
    inspect: (t) => pose({ x: -0.5 * arc(t), y: -0.3 * arc(t), rot: -TAU * 3 * ease(t), flip: Math.cos(TAU * t) }),
  },
};

export const knifePose = (model: KnifeModel, anim: KnifeAnim, t: number): Pose =>
  MOVES[model][anim](Math.max(0, Math.min(1, t)));
