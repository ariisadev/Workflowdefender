const KEY = 'workflow-defender:pirate-token';

export const PIRATE_DROP_CHANCE = 1 / 1200;
export const PIRATE_DIALOGUE_SECONDS = 18;

export function pirateDiscovered(storage?: Pick<Storage, 'getItem'>): boolean {
  try {
    return (storage ?? localStorage).getItem(KEY) === '1';
  } catch {
    return false;
  }
}

export function recordPirateDiscovery(storage?: Pick<Storage, 'setItem'>): void {
  try {
    (storage ?? localStorage).setItem(KEY, '1');
  } catch {
    // The token still works for the current run if storage is unavailable.
  }
}
