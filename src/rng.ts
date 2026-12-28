// Seeded random numbers. Every gameplay system owns a stream, so an extra roll in one never shifts another.
// Particles, dialogue and other cosmetics use Math.random and must never touch these.

/** 0..1, the same sequence for the same seed. */
export function stream(seed: string): () => number {
  let state = 2166136261;
  for (const char of seed) state = Math.imul(state ^ char.charCodeAt(0), 16777619);
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let n = Math.imul(state ^ (state >>> 15), state | 1);
    n ^= n + Math.imul(n ^ (n >>> 7), n | 61);
    return ((n ^ (n >>> 14)) >>> 0) / 4294967296;
  };
}

/** 'hazards' decides survival events. Compactor sites come from the map seed and need no stream. */
export const STREAMS = ['encounters', 'drops', 'spread', 'prompts', 'hazards', 'objectives'] as const;
export type Streams = Record<typeof STREAMS[number], () => number>;

export const newStreams = (seed: string): Streams =>
  Object.fromEntries(STREAMS.map((name) => [name, stream(`${seed}#${name}`)])) as Streams;

export const pickWith = <T>(rand: () => number, list: readonly T[]): T => list[(rand() * list.length) | 0];
export const betweenWith = (rand: () => number, a: number, b: number): number => a + rand() * (b - a);
