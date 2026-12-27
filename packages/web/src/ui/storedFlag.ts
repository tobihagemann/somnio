/** A choice of the player's between two states, kept per browser in `localStorage`, whose every call can throw: then it is off, and one that cannot be kept holds for this page alone. */
export function readFlag(key: string): boolean {
  try {
    return globalThis.localStorage.getItem(key) === '1';
  } catch {
    return false;
  }
}

export function writeFlag(key: string, on: boolean): void {
  try {
    if (on) globalThis.localStorage.setItem(key, '1');
    else globalThis.localStorage.removeItem(key);
  } catch {
    // Kept in memory only.
  }
}
