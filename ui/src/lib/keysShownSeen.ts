/**
 * Up to when this browser's owner has read, on Home, that a company's keys were
 * shown at a web address (server/keyRelease.ts, SHOWN_DAYS). A preference of
 * the device, as ownerRunSeen.ts keeps its own: one time, never a key.
 * Companies goes on saying it. Unreadable storage: shown.
 */
export const KEYS_SHOWN_KEY = 'pacioli.ui.keysShownSeen';

type Store = Pick<Storage, 'getItem' | 'setItem'> | null;

function browserStorage(): Store {
  try {
    return window.localStorage ?? null;
  } catch {
    return null;
  }
}

export function keysShownSeen(storage: Store = browserStorage()): string {
  try {
    return storage?.getItem(KEYS_SHOWN_KEY) ?? '';
  } catch {
    return '';
  }
}

export function storeKeysShownSeen(
  at: string,
  storage: Store = browserStorage()
): void {
  try {
    storage?.setItem(KEYS_SHOWN_KEY, at);
  } catch {
    /* not remembered; hidden on this page */
  }
}
