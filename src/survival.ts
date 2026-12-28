// Survival escalations: what they are called and how long they last. game.ts carries out the effects.
import { ESCALATE } from './config.ts';
import { pickWith } from './rng.ts';
import type { Escalation, EscalationKind } from './types.ts';

export const ESCALATIONS: Record<EscalationKind, { label: string; hint: string; time: number }> = {
  overflow: { label: 'CONTEXT WINDOW OVERFLOW', hint: 'more subagents, double points', time: 12 },
  rateLimit: { label: 'RATE LIMIT EXCEEDED', hint: 'guns and agents throttled. the knife is not', time: 12 },
  mergeConflict: { label: 'MERGE CONFLICT', hint: 'purge both branches within 5 seconds', time: 25 },
  tokenShortage: { label: 'TOKEN SHORTAGE', hint: 'only knife kills drop ammo', time: 15 },
  toolLoop: { label: 'INFINITE TOOL LOOP', hint: 'big agents retry once as a haiku', time: 14 },
  agentSwarm: { label: 'AGENT SWARM', hint: 'many, fast, fragile', time: 8 },
  compaction: { label: 'CONTEXT COMPACTION', hint: 'every compactor is running. use them', time: 12 },
  usageReset: { label: 'USAGE RESET', hint: 'magazines full, health restored', time: 3 },
};

/** Draws without repeats until every kind has been seen. `bag` is refilled in place. */
export function nextEscalation(bag: EscalationKind[], rand: () => number, compactors: boolean): Escalation {
  if (!bag.length) bag.push(...(Object.keys(ESCALATIONS) as EscalationKind[]).filter((k) => compactors || k !== 'compaction'));
  const kind = pickWith(rand, bag);
  bag.splice(bag.indexOf(kind), 1);
  const { label, hint } = ESCALATIONS[kind];
  return { kind, label, hint, phase: 'warning', left: ESCALATE.warning, total: ESCALATE.warning };
}
