/**
 * #71 (ui r94): whether the sidebar is hidden, so the page has the full
 * width. A preference of this device, kept in localStorage under
 * SIDEBAR_KEY as the theme is (lib/theme.ts): never the token, nothing
 * about the company. Unreadable storage: shown.
 */
export const SIDEBAR_KEY = 'pacioli.ui.sidebar';

type Store = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'> | null;

function browserStorage(): Store {
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

/** Hidden only when "hidden" was stored. */
export function storedSidebarHidden(
  storage: Store = browserStorage()
): boolean {
  try {
    return storage?.getItem(SIDEBAR_KEY) === 'hidden';
  } catch {
    return false;
  }
}

/** Remember the choice (shown is the default: nothing stored). */
export function storeSidebarHidden(
  hidden: boolean,
  storage: Store = browserStorage()
): void {
  try {
    if (hidden) storage?.setItem(SIDEBAR_KEY, 'hidden');
    else storage?.removeItem(SIDEBAR_KEY);
  } catch {
    /* not remembered; still applied */
  }
}
