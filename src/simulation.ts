// Turns rendered frames into fixed simulation steps, so a run plays the same at any frame rate.
import { STEP } from './config.ts';
import { update } from './game.ts';
import type { GameState, Input } from './types.ts';

export { STEP };

const MAX_FRAME = 0.05; // slower frames slow the game down instead of skipping ahead
const IDLE: Input = {
  forward: 0, strafe: 0, turn: 0, pitch: 0, fire: false, jump: false, slide: false, reload: false, cycle: 0, digit: 0,
};

export interface Clock {
  /** Seconds not simulated yet, always less than one step. */
  left: number;
  /** Look and presses from frames too short to hold a step. */
  waiting: Input;
}
/** One per run. */
export const newClock = (): Clock => ({ left: 0, waiting: IDLE });

/** Simulate one rendered frame. Looking and one-frame presses land on its first step. */
export function advance(s: GameState, clock: Clock, input: Input, frameTime: number): void {
  const w = clock.waiting;
  const first: Input = {
    forward: input.forward, strafe: input.strafe, turn: w.turn + input.turn, pitch: w.pitch + input.pitch,
    fire: w.fire || input.fire, jump: w.jump || input.jump, slide: w.slide || input.slide, reload: w.reload || input.reload,
    cycle: input.cycle || w.cycle, digit: input.digit || w.digit,
    use: w.use || input.use, drop: w.drop || input.drop, inspect: w.inspect || input.inspect, knife: w.knife || input.knife,
  };
  const time = clock.left + Math.max(0, Math.min(MAX_FRAME, frameTime));
  const steps = Math.floor(time / STEP + 1e-6);
  clock.left = Math.max(0, time - steps * STEP);
  clock.waiting = steps ? IDLE : first;
  const { forward, strafe, fire, jump, slide } = input;
  for (let i = 0; i < steps; i++) update(s, i ? { ...IDLE, forward, strafe, fire, jump, slide } : first, STEP);
}
