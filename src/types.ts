import type { Hazards, HazardSound } from './hazards.ts';
import type { Sandbox } from './sandbox.ts';
// Shared contract. World units are map cells; angles are radians, 0 = +x, y grows "down" the grid.
// Heights (z) go from 0 (floor) to WALL_HEIGHT (ceiling, see config.ts).

export type EnemyKind = 'haiku' | 'sonnet' | 'opus' | 'jonkler';
/** 'dangerous' is the legendary `--dangerously-skip-permissions` pickup. Purely an in-game joke. */
export type PowerKind = 'fastmode' | 'sudo' | 'tokens' | 'dangerous';
export type FirearmKind = 'pistol' | 'shotgun' | 'smg' | 'revolver' | 'machinegun';
export type WeaponKind = FirearmKind;
/** What is in the player's hand. */
export type HeldKind = FirearmKind | 'knife';
export type PickupKind = PowerKind | 'pirate' | 'ammo' | WeaponKind;
/** Game difficulty, themed on coding-agent permission modes. */
export type ModeKind = 'bypass' | 'acceptEdits' | 'default' | 'plan' | 'dontAsk';

export type Sfx = HazardSound | 'pirate'
  | `fire-${WeaponKind}` | 'empty' | 'reload' | 'reloaded' | 'switch'
  | 'jump' | 'land' | 'slide' | 'swing' | 'stab' | 'drop'
  | 'hit' | 'crit' | 'purge' | 'hurt' | 'pickup' | 'ammo' | 'weapon' | 'dangerous'
  | 'enemyshot' | 'enrage' | 'ask' | 'askwarn' | 'answer'
  | 'jonkler-spawn' | 'event' | 'levelup' | 'death' | 'chatter';

export interface MapItem { kind: PickupKind; x: number; y: number; }

export interface GameMap {
  w: number;
  h: number;
  /** Row-major, true = wall. The outer border is always wall. */
  walls: boolean[];
  seed: string;
  start: { x: number; y: number; angle: number };
  /** Pickup sites, most important first, so sparse modes can use only the first N. */
  items: MapItem[];
}

export interface Player {
  x: number; y: number;
  /** Height of the feet above the floor. */
  z: number;
  vx: number; vy: number; vz: number;
  angle: number;
  /** Up is positive, clamped to MOVE.maxPitch. */
  pitch: number;
  grounded: boolean;
  sliding: boolean;
  /** Seconds until the next slide is allowed. */
  slideCooldown?: number;
  /** Camera height above the feet, eased down while sliding. */
  eye: number;
  /** 1..0 after touching down, stronger falls start higher. Camera dip. */
  landing: number;
  hp: number; maxHp: number;
  /** Buff multiplier from purges and power-ups (raises the run speed limit). */
  speedMul: number;
  /** Actual horizontal speed / MOVE.runSpeed. This is what the HUD shows. */
  speed: number;
  /** Distance walked on the ground, drives weapon bob. */
  walked: number;
}

export interface Enemy {
  id: number;
  kind: EnemyKind;
  x: number; y: number;
  /** Feet height, > 0 while leaping. */
  z: number;
  hp: number;
  /** Speech bubble. Empty string = silent. */
  line: string;
  /** Seconds the bubble stays visible. */
  lineTime: number;
  /** 0..360 bubble border colour. */
  hue: number;
  /** Seconds of hit flash left. */
  hurt: number;
  /** Seconds until this enemy may attack again. */
  cooldown: number;
  /** > 0 while telegraphing an attack (leap, shot, summon): seconds left. */
  windup: number;
  enraged: boolean;
  /** Seconds left of being too sad to move, after a rude answer. */
  stunned: number;
  /** Height of the shot being wound up, so it can be read and dodged. */
  aim?: 'low' | 'high';
}

/** Enemy projectile: a flying question. */
export interface Shot {
  x: number; y: number; z: number;
  vx: number; vy: number; vz: number;
  age: number; damage: number; hue: number;
}

export interface Particle {
  x: number; y: number; z: number;
  vx: number; vy: number; vz: number;
  /** Seconds left, and the starting value for fades. */
  life: number; maxLife: number;
  /** World units, about 0.02..0.08. */
  size: number;
  hue: number;
}

/** Expanding rainbow shockwave where a subagent was purged. Negative age = not yet visible. */
export interface Ring { x: number; y: number; age: number; }
/** Floating "+180" style world text. */
export interface Popup { x: number; y: number; z: number; text: string; age: number; }
export interface Pickup extends MapItem { age: number; /** Placed by the map: never expires. */ fixed: boolean;
  /** Set on guns the player dropped: exactly what was in them. These never expire either. */
  ammo?: Ammo;
}
export interface ActivePower { kind: PowerKind; time: number; }
/** Lower-left chat log entry, newest first. */
export interface FeedLine { text: string; hue: number; age: number; }
export interface Banner { text: string; age: number; /** Smaller second line. */ sub?: string;
  /** Too important for ordinary banners to replace at once. */ hold?: boolean; }

export interface Ammo { mag: number; reserve: number; }
export interface Reload { /** Seconds left. */ left: number; total: number; }

/** Written by hand in content.ts. The third option is always the rude one. */
export interface Question { text: string; options: [string, string, string]; }
export interface Approval {
  enemyId: number;
  question: Question;
  /** Seconds left, out of `limit`. */
  left: number;
  limit: number;
  age: number;
}

export interface GameState {
  hazards: Hazards;
  sandbox: Sandbox | null;
  mode: ModeKind;
  map: GameMap;
  player: Player;
  enemies: Enemy[];
  shots: Shot[];
  particles: Particle[];
  rings: Ring[];
  popups: Popup[];
  pickups: Pickup[];
  powers: ActivePower[];
  /** Remaining seconds of each stacked purge speed boost. */
  boosts: number[];
  feed: FeedLine[];
  /** Big rainbow top-centre text, e.g. "3X WORKFLOW PROTECTED!". */
  banner: Banner | null;

  /** Owned weapons. The pistol is always present. */
  arsenal: Partial<Record<WeaponKind, Ammo>>;
  weapon: HeldKind;
  /** Where to return when the machine gun runs dry. */
  previousWeapon: HeldKind;
  /** 1..0 while looking the weapon over. */
  inspect: number;
  /** Current bullet cone half-angle, for the crosshair. */
  cone: number;
  reload: Reload | null;
  /** 1..0 while a freshly drawn weapon is being raised; no firing until 0. */
  raising: number;

  approval: Approval | null;
  /** How many prompts expired unanswered this run. */
  ignored: number;

  score: number;
  kills: number;
  multiplier: number;
  /** Seconds before the multiplier drops one step. */
  comboTime: number;
  time: number;
  /** Difficulty level, starts at 1. */
  level: number;
  /** Weapon recoil 1..0 and muzzle flash seconds. */
  recoil: number;
  flash: number;
  /** Seconds until the next shot is allowed. */
  shotCooldown: number;
  /** Screen shake 1..0. */
  shake: number;
  /** Red damage vignette 1..0. */
  pain: number;
  /** Seconds since a major power-up went off; drives the environment shockwave. null = none. */
  surge: { x: number; y: number; age: number } | null;
  over: boolean;
  /** Set when over: joke for the death screen. */
  deathLine: string;
  /** Fewer particles when true. */
  reduced: boolean;
  /** Sound events since last frame; main drains this. */
  sfx: Sfx[];
}

export interface Input {
  /** -1..1 */
  forward: number;
  strafe: number;
  /** Radians to turn / look up this frame. */
  turn: number;
  pitch: number;
  /** Held. */
  fire: boolean;
  jump: boolean;
  slide: boolean;
  /** True only on the frame the key went down. */
  reload: boolean;
  /** Mouse wheel or Q: -1, 0, 1. */
  cycle: number;
  /** Number key pressed this frame, or 0. Answers a prompt if one is open, else picks a slot:
   *  1 primary, 2 secondary, 3 knife, 4 machine gun. */
  digit: number;
  /** One-frame presses: E pick up / exchange, G drop, T inspect, V knife. */
  use?: boolean;
  drop?: boolean;
  inspect?: boolean;
  knife?: boolean;
}

export type EventEffect = 'swarm' | 'freeze' | 'heal' | 'speed' | 'chatter';
export interface RandomEvent { text: string; effect: EventEffect; }
