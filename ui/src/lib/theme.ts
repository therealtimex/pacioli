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
import { ref } from 'vue';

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

/**
 * Show `choice` now (data-theme on <html>) and remember it. Issue 247: says
 * whether it was remembered (false: no storage, or it refused), so Settings'
 * This device can say the choice may not last past this page.
 */
export function applyTheme(
  choice: ThemeChoice,
  env: Env = browserEnv()
): boolean {
  if (choice === 'system') env.root.removeAttribute('data-theme');
  else env.root.setAttribute('data-theme', choice);
  if (!env.storage) return false;
  try {
    if (choice === 'system') env.storage.removeItem(THEME_KEY);
    else env.storage.setItem(THEME_KEY, choice);
    return true;
  } catch {
    /* not remembered; still shown */
    return false;
  }
}

/**
 * Issue 247: the choice, shared by every control that shows it (the account
 * menu's switches and Settings' This device), read from storage when first
 * asked for. Set it with pickTheme.
 */
export const themeChoice = ref<ThemeChoice | null>(null);
export function currentTheme(): ThemeChoice {
  if (themeChoice.value === null) themeChoice.value = storedTheme();
  return themeChoice.value;
}
/** Show and remember `c` everywhere; whether it was remembered. */
export function pickTheme(c: ThemeChoice): boolean {
  themeChoice.value = c;
  return applyTheme(c);
}
