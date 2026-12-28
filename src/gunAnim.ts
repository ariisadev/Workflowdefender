// Authored firearm animation. Timing comes from the game; these only say what moves when.
import type { WeaponKind } from './types.ts';
import { sample, type Key } from './viewmodel.ts';

/** Offsets from the idle hold; all zero is at rest. Distances in cm, angles in radians. */
export type GunPose = {
  x: number; y: number; z: number;
  /** Muzzle up, muzzle right, top rolled towards the player's right. */
  pitch: number; yaw: number; roll: number;
  /** Mechanisms, 0 = at rest, 1 = fully worked. */
  slide: number; mag: number; cyl: number; pump: number; hammer: number;
  /** Rotary barrels or cylinder, radians. */
  spin: number;
  /** The support hand, away from where it normally holds. */
  lx: number; ly: number; lz: number;
  /** 0 = none; otherwise how visible the round in the support hand is. */
  shell: number;
};

export const GUN_REST: GunPose = {
  x: 0, y: 0, z: 0, pitch: 0, yaw: 0, roll: 0, slide: 0, mag: 0, cyl: 0, pump: 0, hammer: 0, spin: 0, lx: 0, ly: 0, lz: 0, shell: 0,
};
export const GUN_ANGLES = ['pitch', 'yaw', 'roll', 'spin'] as const;

type Track = Key<GunPose>[];
interface Moves { equip: Track; fire: Track; inspect: Track; reload?: Track }

/** Show the left flank, roll it over to the right one, bring it back. */
const look = (yaw: number, roll: number, extra: Partial<GunPose> = {}): Track => [
  [0, {}],
  [0.2, { x: -6, y: 4, yaw: -yaw, roll: -roll, pitch: 0.15, ...extra }, 'out'],
  [0.42, { x: -6.5, y: 4.5, yaw: -yaw - 0.1, roll: -roll + 0.15, pitch: 0.2, ...extra }],
  [0.62, { x: -5, y: 4, yaw: yaw * 0.25, roll: roll * 1.3, pitch: 0.3, ...extra }],
  [0.82, { x: -5, y: 4, yaw: yaw * 0.3, roll: roll * 1.2, pitch: 0.25 }],
  [1, {}],
];

/** Drop the magazine, fetch a fresh one, slap it home, work the action. */
const magSwap = (roll: number, lift = 0): Track => ([
  [0, {}],
  [0.14, { x: -3, y: 5, pitch: 0.25, roll, lx: 4, ly: -4 }, 'out'],
  [0.3, { x: -3, y: 5, pitch: 0.3, roll, mag: 1, ly: -11, lx: 2 }, 'in'],
  [0.46, { x: -3, y: 5, pitch: 0.3, roll, mag: 1, ly: -12 }],
  [0.62, { x: -3, y: 5, pitch: 0.25, roll, mag: 0.45, ly: -7 }, 'out'],
  [0.69, { x: -3, y: 5.8, pitch: 0.34, roll, mag: 0, ly: -0.5 }, 'in'],
  [0.82, { x: -2, y: 2, pitch: 0.1, roll: roll * 0.3, slide: 1, lz: -5, ly: 5 }, 'out'],
  [0.9, { x: -1, y: 1, lz: -2, ly: 2 }, 'in'],
  [1, {}],
] as Track).map(([t, p, ease]) => [t, t > 0 && t < 0.8 ? { ...p, y: (p.y ?? 0) + lift } : p, ease]);

const SHELL_LOAD: Partial<GunPose> = { x: -4, y: 6, pitch: 0.2, roll: -0.75, lx: -4 };

export const GUN_MOVES: Record<WeaponKind, Moves> = {
  pistol: {
    equip: [[0, { y: -14, pitch: -0.9 }], [0.6, { y: 0.6, pitch: 0.1, slide: 1, lz: -5, ly: 5 }, 'out'], [1, {}]],
    fire: [[0, {}], [0.12, { z: -2.5, pitch: 0.2, slide: 1, hammer: 1 }, 'out'], [0.45, { z: -1, pitch: 0.08, slide: 0.1 }], [1, {}]],
    inspect: look(1.1, 0.7, { slide: 0.6, lz: -5, ly: 5 }),
    reload: magSwap(-0.5, 3),
  },
  smg: {
    equip: [[0, { x: 12, y: -8, roll: 1.2, yaw: 0.5 }], [0.65, { x: -0.8, roll: -0.12, slide: 1 }, 'out'], [1, {}]],
    fire: [[0, {}], [0.25, { z: -1.4, pitch: 0.045, x: 0.25, slide: 1 }, 'out'], [1, {}]],
    inspect: look(1, 0.8, { mag: 0.25, ly: -5 }),
    reload: magSwap(0.55),
  },
  revolver: {
    equip: [[0, { y: -12, roll: -2.4, pitch: -0.5 }], [0.7, { y: 0.5, roll: 0.2, pitch: 0.12, hammer: 1 }, 'out'], [1, {}]],
    // Heavy: climbs hard, settles slowly.
    fire: [[0, {}], [0.1, { z: -4, y: 1.5, pitch: 0.6 }, 'out'], [0.35, { z: -2.5, y: 1, pitch: 0.4 }], [0.75, { hammer: 1 }], [1, {}]],
    inspect: look(1.1, 0.6, { cyl: 1, spin: Math.PI * 2 }),
    reload: [
      [0, {}],
      [0.12, { x: -4, y: 4, roll: -0.7, pitch: 0.15, lx: 3 }, 'out'],
      [0.22, { x: -4, y: 4, roll: -0.8, pitch: 0.15, cyl: 1 }, 'out'],
      [0.34, { x: -3, y: 6, roll: -0.5, pitch: 1.15, cyl: 1, ly: 4 }],
      [0.46, { x: -4, y: 3, roll: -0.8, pitch: -0.25, cyl: 1, ly: -16 }],
      [0.62, { x: -4, y: 3, roll: -0.8, pitch: -0.25, cyl: 1, shell: 1, ly: -1, lz: -7 }, 'out'],
      [0.72, { x: -4, y: 3, roll: -0.8, pitch: -0.25, cyl: 1, ly: -3, lz: -5, spin: Math.PI }],
      [0.84, { x: -2, y: 3, roll: 0.55, cyl: 0, spin: Math.PI * 2 }, 'in'],
      [1, { spin: Math.PI * 2 }],
    ],
  },
  shotgun: {
    equip: [[0, { x: 10, y: -14, pitch: -0.7, roll: 0.8 }], [0.55, { pitch: 0.08, pump: 1 }, 'out'], [0.8, {}], [1, {}]],
    fire: [[0, {}], [0.08, { z: -5, y: 1, pitch: 0.28 }, 'out'], [0.3, { z: -2, pitch: 0.1 }],
      [0.52, { pitch: -0.05, roll: -0.18, pump: 1 }], [0.72, { pump: 0, z: 0.6 }, 'in'], [1, {}]],
    inspect: look(0.9, 0.8, { pump: 0.8 }),
    // One shell per cycle, so it begins and ends in the loading hold.
    reload: [
      [0, { ...SHELL_LOAD, ly: -13, lz: -14, shell: 1 }],
      [0.45, { ...SHELL_LOAD, ly: -4, lz: -13, shell: 1 }, 'out'],
      [0.68, { ...SHELL_LOAD, y: 6.8, ly: -0.5, lz: -12, shell: 1 }, 'in'],
      [0.74, { ...SHELL_LOAD, y: 6.4, ly: -1.5, lz: -12 }],
      [1, { ...SHELL_LOAD, ly: -13, lz: -14 }],
    ],
  },
  machinegun: {
    equip: [[0, { y: -18, pitch: -0.6, roll: -0.5 }], [0.75, { y: -1, pitch: -0.05, spin: Math.PI * 1.7 }, 'out'], [1, { spin: Math.PI * 2 }]],
    fire: [[0, {}], [0.4, { z: -1.2, y: 0.35, pitch: 0.025, x: -0.3 }, 'out'], [1, {}]],
    inspect: [[0, {}], [0.22, { x: -5, y: 5, yaw: -0.8, roll: -0.5, pitch: 0.3 }, 'out'], [0.45, { x: -5, y: 5, yaw: -0.85, roll: -0.4, pitch: 0.35, spin: Math.PI * 3 }],
      [0.68, { x: -2, y: 3, yaw: 0.2, roll: 0.6, pitch: 0.2, spin: Math.PI * 4, ly: 4 }], [0.84, { x: -2, y: 2, roll: 0.5, spin: Math.PI * 4, ly: 0 }], [1, { spin: Math.PI * 4 }]],
  },
};

export function gunPose(kind: WeaponKind, anim: keyof Moves, t: number, n = 0): GunPose {
  const p = sample(GUN_REST, GUN_MOVES[kind][anim]!, t);
  // Barrels advance a sixth of a turn per shot and stay there.
  if (kind === 'machinegun') p.spin += (Math.PI / 3) * (n + (anim === 'fire' ? Math.min(1, t) - 1 : 0));
  return p;
}
