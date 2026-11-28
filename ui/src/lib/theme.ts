/**
 * Dark or light. By default the page follows the device (CSS
 * prefers-color-scheme in theme.css). The Human may pick a mode in the
 * header; that choice is a preference only, kept in localStorage under
 * THEME_KEY and nowhere else: never the token, never anything about the
 * company.
 *
 * RealTimeX does not tell a Local App's page its theme (no query parameter,
 * message or header as of the host checked for Spike 07), so the panel
 * follows the operating system unless the Human picks here
 * (docs/design.md, "Gaps").
 */
export type ThemeChoice = 'system' | 'light' | 'dark';
export const THEMES: readonly ThemeChoice[] = ['system', 'light', 'dark'];
export const THEME_KEY = 'pacioli.ui.theme';

interface Env {
  root: {
    setAttribute(n: string, v: string): void;
    removeAttribute(n: string): void;
  };
  storage: Pick<Storage, 'getItem' | 'setItem' | 'removeItem'> | null;
}

function browserEnv(): Env {
  let storage: Env['storage'] = null;
  try {
    storage = window.localStorage;
  } catch {
    /* private mode or blocked: the choice lasts for this page only */
  }
  return { root: document.documentElement, storage };
}

/** The stored choice; anything else (nothing, junk, unreadable) is "system". */
export function storedTheme(env: Env = browserEnv()): ThemeChoice {
  try {
    const v = env.storage?.getItem(THEME_KEY);
    return v === 'light' || v === 'dark' ? v : 'system';
  } catch {
    return 'system';
  }
}

/** Show `choice` now (data-theme on <html>) and remember it. */
export function applyTheme(choice: ThemeChoice, env: Env = browserEnv()) {
  if (choice === 'system') env.root.removeAttribute('data-theme');
  else env.root.setAttribute('data-theme', choice);
  try {
    if (choice === 'system') env.storage?.removeItem(THEME_KEY);
    else env.storage?.setItem(THEME_KEY, choice);
  } catch {
    /* not remembered; still shown */
  }
}
