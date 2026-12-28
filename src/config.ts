// Every balancing number lives here. Units: map cells, seconds, radians.
import type { EnemyKind, FirearmKind, ModeKind, PickupKind } from './types.ts';

export const WALL_HEIGHT = 1.6;
/** Raise this whenever a change to maps, balance or simulation makes old speedrun times unfair. */
export const GAME_VERSION = '6';
/** Seconds per simulation step. Same as the movement substep, so nothing depends on the frame rate. */
export const STEP = 1 / 240;

export const MOVE = {
  /** Player radius and standing camera height. */
  radius: 0.25,
  eye: 0.55,
  slideEye: 0.28,
  /** Combat hitbox above the feet: what projectiles can hit. Sliding shrinks it at once. */
  height: 0.65,
  slideHeight: 0.38,
  /** Ground run speed at speedMul 1. */
  runSpeed: 4.6,
  groundAccel: 11,
  friction: 7,
  /** Quake-style air control: small wish speed, big acceleration = strafe jumping. */
  airAccel: 14,
  airWishSpeed: 0.9,
  gravity: 9.5,
  jumpSpeed: 3.1,
  /** A jump pressed this long before landing still counts, and then no friction is applied. */
  jumpBuffer: 0.12,
  /** Holding jump keeps hopping, but only a fresh, well-timed press gains hopBonus. */
  autoHop: true,
  hopBonus: 1.03,
  /** Share of the speed above a run that a held-jump landing loses. */
  heldHopLoss: 0.15,
  /** Hard limits as multiples of runSpeed, without and with the legendary power-up. */
  maxHopSpeed: 1.9,
  maxDangerSpeed: 4.6,
  slideFriction: 0.8,
  /** Entry kick, never pushing past slideBoostCap x run speed; faster entries keep their speed. */
  slideBoost: 1.08,
  slideBoostCap: 1.3,
  /** Speed (x run speed) you can always manage while forced to stay low. */
  crawlSpeed: 0.5,
  slideMinSpeed: 0.9,
  /** Radians per second a slide can be steered, at no cost in speed. */
  slideSteer: 1.8,
  slideCooldown: 0.8,
  maxPitch: 0.75,
};

export interface WeaponStats {
  name: string;
  mag: number;
  /** Reserve on pickup, and the most that can be carried. */
  reserve: number;
  maxReserve: number;
  damage: number;
  pellets: number;
  /** Cone half-angle, and how much each shot adds until it settles. */
  spread: number;
  bloom: number;
  /** Seconds between shots; auto = keeps firing while held. */
  delay: number;
  auto: boolean;
  reload: number;
  /** Shotgun-style: loads one shell per `reload` seconds and can be interrupted by firing. */
  perShell: boolean;
  /** Damage multiplier for the head. */
  crit: number;
  /** How many enemies one bullet passes through. */
  pierce: number;
  /** Damage falls off to `floor` (default 25%) between these distances. */
  falloff: [number, number];
  floor?: number;
  /** Pushes enemies back, cells per second. */
  knockback: number;
  /** Visual kick 0..1 and upward view kick in radians. */
  kick: number;
  climb: number;
}

export const WEAPONS: Record<FirearmKind, WeaponStats> = {
  pistol: {
    name: 'PISTOL', mag: 12, reserve: 48, maxReserve: 96, damage: 24, pellets: 1, spread: 0.006, bloom: 0.012,
    delay: 0.19, auto: false, reload: 1.1, perShell: false, crit: 1.75, pierce: 0, falloff: [14, 28], knockback: 1, kick: 0.6, climb: 0.008,
  },
  shotgun: {
    name: 'SHOTGUN', mag: 6, reserve: 12, maxReserve: 36, damage: 15, pellets: 9, spread: 0.085, bloom: 0,
    delay: 0.8, auto: false, reload: 0.42, perShell: true, crit: 1.25, pierce: 0, falloff: [2, 6], floor: 0.1, knockback: 6, kick: 1, climb: 0.065,
  },
  smg: {
    name: 'SMG', mag: 30, reserve: 60, maxReserve: 180, damage: 13, pellets: 1, spread: 0.018, bloom: 0.009,
    delay: 0.07, auto: true, reload: 1.5, perShell: false, crit: 1.4, pierce: 0, falloff: [7, 18], knockback: 0.6, kick: 0.4, climb: 0.006,
  },
  revolver: {
    name: 'REVOLVER', mag: 6, reserve: 12, maxReserve: 36, damage: 80, pellets: 1, spread: 0, bloom: 0.05,
    delay: 0.55, auto: false, reload: 2, perShell: false, crit: 2.5, pierce: 2, falloff: [40, 60], knockback: 4, kick: 1, climb: 0.06,
  },
  machinegun: {
    name: 'MACHINE GUN', mag: 100, reserve: 0, maxReserve: 0, damage: 26, pellets: 1, spread: 0.03, bloom: 0.004,
    delay: 0.05, auto: true, reload: 0, perShell: false, crit: 1.25, pierce: 1, falloff: [14, 30], knockback: 2, kick: 0.55, climb: 0.005,
  },
};
/** Score per extra subagent purged by the same shotgun blast, and seconds its smoke and recoil last. */
export const BLAST = { multiBonus: 250, time: 0.8, recoilRecovery: 3, shake: 0.65, flash: 0.11, corpseTime: 0.9, maxCorpses: 20 };
/** Firearms only; the knife is always carried and lives in KNIFE. */
export const WEAPON_ORDER: FirearmKind[] = ['pistol', 'shotgun', 'smg', 'revolver', 'machinegun'];
export const RAISE_TIME = 0.28;
export const INSPECT_TIME = 1.8;
/** How close a gun on the floor must be for E. */
export const USE_REACH = 1;

/** Shared by every knife model and skin: cosmetics never change these. */
export const KNIFE = {
  damage: 55, delay: 0.45,
  /** From the player to the enemy's edge, and the half-angle of the swing. */
  range: 0.9, arc: 0.7,
  knockback: 3, kick: 0.5,
  /** Extra damage share at 2x run speed, in proportion from 1x. */
  momentum: 0.6,
  /** Health for a melee kill. */
  heal: 8,
};

/** Extra cone half-angle (radians) from moving. Deliberately small. */
export const ACCURACY = { run: 0.01, air: 0.018, slide: 0.006 };

/** Flying question heights: jump the low one, slide under the high one. */
export const SHOT_HEIGHT = { low: 0.3, high: 0.52 };

export interface EnemyStats {
  hp: number; speed: number; damage: number; radius: number;
  /** Hittable height; the head is the top 35%. Also the sprite height. */
  height: number;
  value: number; hue: number;
}
export const ENEMIES: Record<EnemyKind, EnemyStats> = {
  haiku: { hp: 24, speed: 3.6, damage: 8, radius: 0.22, height: 0.62, value: 100, hue: 170 },
  sonnet: { hp: 55, speed: 2.7, damage: 12, radius: 0.28, height: 0.8, value: 180, hue: 270 },
  opus: { hp: 170, speed: 1.9, damage: 26, radius: 0.36, height: 1.05, value: 500, hue: 25 },
  agent: { hp: 300, speed: 2.8, damage: 30, radius: 0.36, height: 1.12, value: 1500, hue: 215 },
  jonkler: { hp: 650, speed: 4.2, damage: 35, radius: 0.36, height: 1.05, value: 5000, hue: 120 },
};

/** The rare miniboss. Health, speed, damage and score are in ENEMIES; MODES scales them as for everyone. */
export const JONKLER = {
  /** Ordinary kills before the first one, then a random number between each. */
  firstKills: 40, killsBetween: [55, 85] as const,
  /** Seconds before his first attack, then between attacks (divided by aggression). */
  firstAttack: 2, attackEvery: [1.2, 2.4] as const,
  /** Warnings and openings in real seconds: no mode ever shortens them. */
  windup: { lunge: 0.6, volley: 0.75, summon: 1.1 },
  recover: { lunge: 0.9, volley: 0.45, summon: 0.6 },
  /** A flat dash of speed x time cells at where the player stood when it began. */
  lunge: { speed: 13, time: 0.45, range: 5.5, reach: 0.1 },
  /** gap: radians between shots. */
  volley: { shots: 5, gap: 0.2, speed: 7, damage: 12, range: [2.5, 12] as const },
  burst: { speed: 1.9, time: 0.35 },
  /** Preferred distance from the player, and seconds between changes of direction. */
  ring: [2.8, 5.2] as const, turnEvery: [0.3, 1] as const,
  fakeEvery: [7, 12] as const,
  /** Share of weapon knockback he feels. */
  knockback: 0.15,
  drops: ['tokens', 'tokens', 'ammo', 'ammo'] as readonly PickupKind[],
  /** Legendary chance, times the mode's supplies. Ordinary kills: COMBAT.dropDangerous. */
  dropDangerous: 0.15,
};

/** Opus pounds the floor: jump, or stay out of reach. */
export const SLAM = { windup: 0.8, reach: 3, damage: 0.7, every: [4, 6] as const };
/** Sonnet hops aside when shot, this often at most (seconds) and this fast. */
export const SIDESTEP = { every: 2.5, speed: 7 };

/** Survival escalations: seconds of warning, and the numbers behind each effect. */
export const ESCALATE = {
  warning: 3,
  overflow: { spawnEvery: 0.55, extraAlive: 6, score: 2 },
  rateLimit: { enemies: 0.5, fireDelay: 1.4 },
  mergeConflict: { window: 5, score: 500 },
  swarm: { count: 7, hp: 0.5 },
  reset: { heal: 25, freeze: 2 },
};

/** Speedrun courses. Subagents sleep until the player is this many steps away, or in sight within `see` cells. */
export const COURSE = {
  wakeSteps: 7, see: 8, spawnSteps: 7,
  tokens: { placed: 10, target: 7 },
  /** Pause between boss rush stages. */
  rest: 1.5,
};

export const RAGE = { spawnChance: 0.12, speed: 1.45, hp: 1.6, damage: 1.5, /** Permanent, per ignored prompt. */ perIgnored: 0.05 };

export interface ModeStats {
  label: string;
  blurb: string;
  /** Seconds between approval prompts, or null for none. */
  promptEvery: [number, number] | null;
  /** Scales enemy speed and attack rate. */
  aggression: number;
  enemyHp: number;
  enemyDamage: number;
  /** Scales spawn rate and the alive cap. */
  spawn: number;
  /** Seconds per difficulty level. */
  levelTime: number;
  /** Scales reserve ammo gained, drop chances and how many map pickups exist. */
  supplies: number;
  /** Seconds until a taken map pickup returns. */
  respawn: number;
  /** Multiplies the RAGE bonus and perIgnored. */
  ragePenalty: number;
  score: number;
}
export const MODES: Record<ModeKind, ModeStats> = {
  bypass: {
    label: 'BYPASS PERMISSIONS', blurb: 'no prompts. extra ammo. subagents are sleepy',
    promptEvery: null, aggression: 0.75, enemyHp: 0.85, enemyDamage: 0.6, spawn: 0.7,
    levelTime: 34, supplies: 1.6, respawn: 16, ragePenalty: 1, score: 0.5,
  },
  acceptEdits: {
    label: 'ACCEPT EDITS', blurb: 'the normal amount of suffering',
    promptEvery: [50, 70], aggression: 1, enemyHp: 1, enemyDamage: 1, spawn: 1,
    levelTime: 27, supplies: 1, respawn: 24, ragePenalty: 1, score: 1,
  },
  default: {
    label: 'DEFAULT', blurb: 'asks before everything. everything.',
    promptEvery: [26, 34], aggression: 1.15, enemyHp: 1, enemyDamage: 1.15, spawn: 1.15,
    levelTime: 24, supplies: 0.75, respawn: 32, ragePenalty: 1.2, score: 1.5,
  },
  plan: {
    label: 'PLAN MODE', blurb: 'constant questions. nothing gets done. u die',
    promptEvery: [15, 22], aggression: 1.3, enemyHp: 1.25, enemyDamage: 1.3, spawn: 1.25,
    levelTime: 22, supplies: 0.55, respawn: 42, ragePenalty: 1.7, score: 2.25,
  },
  dontAsk: {
    label: 'DONT ASK', blurb: 'no questions. only violence. escalating',
    promptEvery: null, aggression: 1.45, enemyHp: 1.05, enemyDamage: 1.35, spawn: 1.7,
    levelTime: 15, supplies: 0.6, respawn: 38, ragePenalty: 1, score: 2.5,
  },
  unrestricted: {
    label: 'UNRESTRICTED', blurb: 'more agents, less ammo, questionable life choices',
    promptEvery: [10, 16], aggression: 1.7, enemyHp: 1.25, enemyDamage: 1.65, spawn: 2,
    levelTime: 13, supplies: 0.42, respawn: 48, ragePenalty: 1.8, score: 3.5,
  },
};
export const MODE_ORDER: ModeKind[] = ['bypass', 'acceptEdits', 'default', 'plan', 'dontAsk', 'unrestricted'];

export const HYPER_SPEED = 1.6; // player.speed from which HYPER mode starts

/** Combat pacing shared by every mode (MODES scales these). */
export const COMBAT = {
  playerHp: 100,
  /** Difficulty by level: enemy damage factor (level 1, per level, cap) and speed. */
  damageStart: 0.65, damagePerLevel: 0.07, damageCap: 1.35,
  hastePerLevel: 0.02, hasteCap: 1.25,
  /** Seconds between spawns: start, shrink per level, floor. Alive cap: start, per level, hard max. */
  spawnEvery: 2.4, spawnFaster: 0.14, spawnFloor: 1,
  aliveStart: 5, alivePerLevel: 1.1, aliveMax: 20,
  spawnDist: 7, spawnSightDist: 11,
  /** dontAsk: seconds between waves and size of the first one. */
  waveEvery: 7, waveSize: 3,
  maxShots: 24, shotSpeed: 6.5,
  /** Melee and leaps miss a player whose feet are this far above the attacker's: jump! */
  jumpClear: 0.3,
  boost: 0.08, maxSpeedMul: 1.5,
  dropAmmo: 0.3, dropPower: 0.09, dropWeapon: 0.3, dropDangerous: 0.0035,
  emergencyEvery: 1.4, emergencyRounds: 4,
};
