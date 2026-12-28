// Weapon slots. Pure data and lookups; the rules that change state live in game.ts.
import { WEAPON_ORDER } from './config.ts';
import type { FirearmKind, GameState, HeldKind } from './types.ts';

export type Slot = 'primary' | 'secondary' | 'knife' | 'temporary';
export const SLOT: Record<HeldKind, Slot> = {
  shotgun: 'primary', smg: 'primary', pistol: 'secondary', revolver: 'secondary', knife: 'knife', machinegun: 'temporary',
};
/** Number keys 1..4. */
export const SLOT_KEYS: Slot[] = ['primary', 'secondary', 'knife', 'temporary'];
/** Wheel order. */
const HELD_ORDER: HeldKind[] = ['shotgun', 'smg', 'pistol', 'revolver', 'knife', 'machinegun'];

export const isFirearm = (kind: string): kind is FirearmKind => (WEAPON_ORDER as string[]).includes(kind);

export function hasAmmo(s: GameState, kind: HeldKind): boolean {
  if (kind === 'knife') return true;
  const a = s.arsenal[kind];
  return !!a && a.mag + a.reserve > 0;
}

/** Can be switched to. The pistol may be drawn empty, because it trickles emergency rounds. */
export const selectable = (s: GameState, kind: HeldKind): boolean =>
  hasAmmo(s, kind) || (kind === 'pistol' && !!s.arsenal.pistol);

export const heldList = (s: GameState): HeldKind[] => HELD_ORDER.filter((k) => selectable(s, k));

/** The gun that rewards and ammo boxes favour, even while the knife or machine gun is out. */
export function ammoKind(s: GameState): FirearmKind | undefined {
  return [s.weapon, s.previousWeapon, ...WEAPON_ORDER]
    .find((k): k is FirearmKind => isFirearm(k) && k !== 'machinegun' && !!s.arsenal[k]);
}
