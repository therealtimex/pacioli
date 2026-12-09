/**
 * #76 (S2-4, lead's answer to the task 76 PLAN: A): the name sign-in offers,
 * so the owner isn't asked for it at every sign-in. It is the last approver
 * name used on this device, kept in localStorage under SIGNIN_NAME_KEY as
 * the theme and the sidebar are (lib/theme.ts, lib/sidebar.ts).
 *
 * Never the key, and nothing taken from it: the name is what the person
 * typed, stored after the server accepted their key. A cashier's name comes
 * from the server and is not kept here.
 *
 * #95 (named approver and viewer keys, GET /api/approvals/whoami) will
 * carry its own name from the server: its pages should use that name for a
 * named key, and keep this one for the owner's key. This file is the one
 * place that decides the remembered name.
 */
export const SIGNIN_NAME_KEY = 'pacioli.ui.signinName';

type Store = Pick<Storage, 'getItem' | 'setItem'> | null;

function browserStorage(): Store {
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

/** The last name used on this device, '' when none (or unreadable). */
export function rememberedName(storage: Store = browserStorage()): string {
  try {
    return (storage?.getItem(SIGNIN_NAME_KEY) ?? '').trim();
  } catch {
    return '';
  }
}

/** Keep `name` for the next sign-in; an empty name keeps the last one. */
export function rememberName(
  name: string,
  storage: Store = browserStorage()
): void {
  const v = name.trim();
  if (!v) return;
  try {
    storage?.setItem(SIGNIN_NAME_KEY, v.slice(0, 200));
  } catch {
    /* not remembered: asked again next time */
  }
}
