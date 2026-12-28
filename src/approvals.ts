// The "may i?" prompts: one at a time, never pausing the game.
import type { Enemy, GameState } from './types.ts';
import { ENEMIES, MODES, RAGE, WEAPONS } from './config.ts';
import { betweenWith, pickWith } from './rng.ts';
import { ammoKind } from './inventory.ts';
import { ANSWER_LINES, QUESTIONS, RAGE_LINES } from './content.ts';

const DIGIT_LOCK = 0.35; // so nobody answers or switches weapon by accident
const BUBBLE_TIME = 2.8;
const ANSWER_POINTS = 150;

export interface Prompts {
  /** Seconds until the next prompt. */
  nextIn: number;
  /** Seconds during which number keys do nothing. */
  lock: number;
  /** Last whole second that got a warning beep. */
  warned: number;
}

/** For lines nobody plays differently because of. */
const pick = <T>(list: readonly T[]): T => pickWith(Math.random, list);

export function say(s: GameState, e: Enemy, line: string): void {
  e.line = line;
  e.lineTime = BUBBLE_TIME;
  s.feed.unshift({ text: line, hue: e.hue, age: 0 });
  if (s.feed.length > 4) s.feed.length = 4;
  if (!s.sfx.includes('chatter')) s.sfx.push('chatter');
}

function nextDelay(s: GameState): number {
  const [min, max] = MODES[s.mode].promptEvery ?? [Infinity, Infinity];
  return min === Infinity ? Infinity : betweenWith(s.rng.prompts, min, max);
}

export const newPrompts = (s: GameState): Prompts => ({ nextIn: nextDelay(s), lock: 0, warned: 0 });

function close(s: GameState, p: Prompts): void {
  s.approval = null;
  p.lock = DIGIT_LOCK;
  p.nextIn = nextDelay(s);
}

function answer(s: GameState, e: Enemy, choice: number, retaliation?: () => Enemy | undefined): void {
  if (choice === 3) {
    const angry = retaliation?.() ?? e;
    enrage(s, angry, false);
    return;
  }
  say(s, e, pick(ANSWER_LINES));
  if (choice === 2) s.player.hp = Math.min(s.player.maxHp, s.player.hp + 10);
  else {
    const kind = ammoKind(s);
    const ammo = kind && s.arsenal[kind];
    if (kind && ammo) ammo.reserve = Math.min(WEAPONS[kind].maxReserve, ammo.reserve + Math.ceil(WEAPONS[kind].mag / 2));
  }
  const points = Math.round(ANSWER_POINTS * MODES[s.mode].score);
  s.score += points;
  s.popups.push({ x: e.x, y: e.y, z: e.z + ENEMIES[e.kind].height, text: `+${points}`, age: 0 });
  s.sfx.push('answer');
}

function enrage(s: GameState, e: Enemy, ignored = true): void {
  e.enraged = true;
  e.hp *= 1 + (RAGE.hp - 1) * MODES[s.mode].ragePenalty;
  if (ignored) s.ignored++;
  say(s, e, pick(RAGE_LINES));
  s.sfx.push('enrage');
}

/** `suspended` freezes the countdowns (the legendary power-up is running). */
export function updateApprovals(s: GameState, p: Prompts, digit: number, dt: number, suspended: boolean, retaliation?: () => Enemy | undefined): void {
  p.lock = Math.max(0, p.lock - dt);
  const open = s.approval;
  if (open) {
    const e = s.enemies.find((q) => q.id === open.enemyId);
    if (!e) return close(s, p); // purged: no penalty
    open.age += dt;
    if (p.lock <= 0 && digit >= 1 && digit <= 3) {
      answer(s, e, digit, retaliation);
      return close(s, p);
    }
    if (suspended) return;
    open.left -= dt;
    if (open.left <= 0) {
      enrage(s, e);
      return close(s, p);
    }
    const second = Math.ceil(open.left);
    if (second <= 3 && second !== p.warned) {
      p.warned = second;
      s.sfx.push('askwarn');
    }
    return;
  }
  if (suspended || (p.nextIn -= dt) > 0) return;
  const distance = (e: Enemy) => Math.hypot(e.x - s.player.x, e.y - s.player.y);
  const near = s.enemies.filter((e) => e.kind !== 'jonkler' && !e.enraged && e.stunned <= 0).sort((a, b) => distance(a) - distance(b));
  if (!near.length) return;
  const e = pickWith(s.rng.prompts, near.slice(0, 3));
  const limit = betweenWith(s.rng.prompts, 1.5, 2.5);
  const question = pickWith(s.rng.prompts, QUESTIONS);
  s.approval = { enemyId: e.id, question, left: limit, limit, age: 0 };
  p.lock = DIGIT_LOCK;
  p.warned = 0;
  say(s, e, question.text);
  s.sfx.push('ask');
}
