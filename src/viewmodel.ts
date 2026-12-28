// First-person animation: keyframes, interruption blending and timing. Pure, so it runs under node.
import { INSPECT_TIME, KNIFE, RAISE_TIME } from './config.ts';
import type { GameState } from './types.ts';

export type Anim = 'equip' | 'attack' | 'inspect';
/** Seconds per knife animation, shared by the game and the inventory preview. */
export const KNIFE_TIME: Record<Anim, number> = { equip: RAISE_TIME, attack: KNIFE.delay, inspect: INSPECT_TIME };

export type Channels = Record<string, number>;
export type Ease = 'io' | 'in' | 'out' | 'lin';
/** [time 0..1, channels that differ from rest, easing into this key] */
export type Key<C extends Channels> = [number, Partial<C>, Ease?];

const EASE: Record<Ease, (t: number) => number> = {
  io: (t) => t * t * (3 - 2 * t),
  in: (t) => t * t,
  out: (t) => 1 - (1 - t) * (1 - t),
  lin: (t) => t,
};

/** Sample authored keys. A channel missing from a key is at rest there. */
export function sample<C extends Channels>(rest: C, keys: Key<C>[], t: number): C {
  t = Math.max(0, Math.min(1, t));
  let i = 1;
  while (i < keys.length - 1 && keys[i][0] < t) i++;
  const [t0, a] = keys[i - 1], [t1, b, ease = 'io'] = keys[i];
  const f = EASE[ease](t1 > t0 ? Math.max(0, Math.min(1, (t - t0) / (t1 - t0))) : 1);
  const out: Channels = {};
  for (const k in rest) {
    const from = a[k] ?? rest[k];
    out[k] = from + ((b[k] ?? rest[k]) - from) * f;
  }
  return out as C;
}

const BLEND_TIME = 0.09;
const TAU = Math.PI * 2;

/** Eases out of whatever was on screen when an animation is cut off, so nothing snaps. */
export function blender() {
  let id = '', since = 0, from: Channels | null = null, last: Channels | null = null;
  return <C extends Channels>(next: string, now: number, target: C, angles: readonly string[] = []): C => {
    if (next !== id) {
      from = last;
      since = now;
      id = next;
    }
    const f = from ? EASE.out(Math.max(0, Math.min(1, (now - since) / BLEND_TIME))) : 1;
    const out: Channels = { ...target };
    if (from && f < 1) {
      for (const k in out) {
        let d = out[k] - (from[k] ?? out[k]);
        if (angles.includes(k)) d -= TAU * Math.round(d / TAU); // shortest way round, never unwind a spin
        out[k] -= d * (1 - f);
      }
    }
    return (last = out) as C;
  };
}

export interface Action {
  /** 0..1 through the swing or shot; 1 once it is over. */
  t: number;
  /** Counts swings, so moves can alternate. */
  n: number;
}

/** The game's record of the latest swing or shot carries its real length, so power-ups never skip its start. */
export const actionOf = (attack: GameState['attack']): Action =>
  attack ? { n: attack.count, t: Math.min(1, attack.age / attack.total) } : { n: 0, t: 1 };

/** Which animation is showing: equipping wins, then a swing or shot, then an inspect. */
export function current(raising: number, action: Action, inspect: number): [Anim | 'idle', number] {
  if (raising > 0) return ['equip', 1 - raising];
  if (action.t < 1) return ['attack', action.t];
  if (inspect > 0) return ['inspect', 1 - inspect];
  return ['idle', 1];
}
