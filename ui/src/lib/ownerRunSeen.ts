/**
 * #97 item 6: whether the owner has seen the till's owner line ("Anyone at
 * this screen can approve") for a company on this device, so it shows once.
 * A preference of the device, kept in localStorage as the sidebar's is
 * (lib/sidebar.ts): a flag per company id, never the token, nothing the
 * till types or sends (the till files keep no browser storage). Unreadable
 * storage: shown.
 */
export const OWNER_RUN_KEY = 'pacioli.ui.ownerRunSeen';

type Store = Pick<Storage, 'getItem' | 'setItem'> | null;

function browserStorage(): Store {
  try {
    return window.localStorage ?? null;
  } catch {
    return null;
  }
}

const keyOf = (company: string | null | undefined) =>
  `${OWNER_RUN_KEY}.${company || 'company'}`;

export function ownerRunSeen(
  company: string | null | undefined,
  storage: Store = browserStorage()
): boolean {
  try {
    return storage?.getItem(keyOf(company)) === 'seen';
  } catch {
    return false;
  }
}

export function storeOwnerRunSeen(
  company: string | null | undefined,
  storage: Store = browserStorage()
): void {
  try {
    storage?.setItem(keyOf(company), 'seen');
  } catch {
    /* not remembered; hidden on this page */
  }
}
