/**
 * #71 (ui r94): whether the sidebar is hidden, so the page has the full
 * width. A preference of this device, kept in localStorage under
 * SIDEBAR_KEY as the theme is (lib/theme.ts): never the token, nothing
 * about the company. Unreadable storage: shown.
 */
import { reactive } from 'vue';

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

/**
 * Remember the choice (shown is the default: nothing stored). Issue 247:
 * whether it was remembered (false: no storage, or it refused).
 */
export function storeSidebarHidden(
  hidden: boolean,
  storage: Store = browserStorage()
): boolean {
  if (!storage) return false;
  try {
    if (hidden) storage.setItem(SIDEBAR_KEY, 'hidden');
    else storage.removeItem(SIDEBAR_KEY);
    return true;
  } catch {
    /* not remembered; still applied */
    return false;
  }
}

/**
 * Issue 247: the sidebar as the page shows it now, shared by the shell
 * (App.vue: Hide, Menu) and Settings' This device, so a choice made in
 * either applies at once in both.
 */
export const sidebar = reactive({ hidden: storedSidebarHidden() });

/** Hide or show the sidebar now, and remember it; whether it was remembered. */
export function setSidebarHidden(hidden: boolean): boolean {
  sidebar.hidden = hidden;
  return storeSidebarHidden(hidden);
}
