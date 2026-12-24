/**
 * ui r151 (verifier-2 r108 S4-1): a spec that signs the shared session in
 * and puts `window`, its stores or `navigator` on globalThis takes them
 * back at its end, as r149's cleanup tests do. Otherwise a Vietnamese
 * company stays signed in for the next file (testNavSections then shows
 * /einvoices). The spec's `ses()` calls `globalsNow()` before it adds
 * anything and records the language once the session module loads.
 * Its last test calls `takeBack`.
 */
import type test from 'tape';

type Session = typeof import('../src/lib/session');

export interface GlobalsBefore {
  navigator: boolean;
  window: boolean;
  localStorage: boolean;
  sessionStorage: boolean;
  /** The session's language when the spec first loaded it. */
  lang: string | null;
}

/** What takeBack reads and removes on globalThis (task tl1: typed, not any). */
interface Globals {
  window?: { localStorage?: unknown; sessionStorage?: unknown };
  navigator?: unknown;
}
const g = () => globalThis as unknown as Globals;

/** What is on globalThis now, before the spec adds its own. */
export function globalsNow(): GlobalsBefore {
  return {
    navigator: typeof navigator !== 'undefined',
    window: !!g().window,
    localStorage: !!g().window?.localStorage,
    sessionStorage: !!g().window?.sessionStorage,
    lang: null,
  };
}

/**
 * `globalsNow` for a spec that asks while it is loaded and puts a window up
 * only in its tests. Another file of the shard can have its own up at that
 * moment; the harness (tests/harness/isolate.ts) takes it away before this
 * spec's tests, so it isn't one to find again after them.
 */
export function globalsAtLoad(): GlobalsBefore {
  return {
    ...globalsNow(),
    window: false,
    localStorage: false,
    sessionStorage: false,
  };
}

/** Signed out, the language and the globals as before: the spec's last test. */
export function takeBack(
  t: test.Test,
  before: GlobalsBefore | null,
  shared: Session | null
) {
  if (shared) {
    shared.signOut();
    if (before?.lang) shared.session.lang = before.lang as never;
    t.deepEqual(
      [
        shared.session.token,
        shared.session.company,
        shared.session.companyView,
      ],
      [null, null, null],
      'signed out: no token, company or view'
    );
  }
  if (before) {
    const w = g().window;
    if (!before.window) delete g().window;
    else if (w) {
      if (!before.localStorage) delete w.localStorage;
      if (!before.sessionStorage) delete w.sessionStorage;
    }
    if (!before.navigator) delete g().navigator;
    t.deepEqual(
      [
        !!g().window,
        typeof navigator !== 'undefined',
        !!g().window?.localStorage,
        !!g().window?.sessionStorage,
      ],
      [
        before.window,
        before.navigator,
        before.window && before.localStorage,
        before.window && before.sessionStorage,
      ],
      'window, navigator and the stores: as before this spec'
    );
  }
  t.end();
}
