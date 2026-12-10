/**
 * ui r154: a ui spec's browser globals. Its own `navigator`, set while it
 * loads, is its setup; the `window` with a store its test adds, and leaves,
 * is a leak the harness takes back.
 */
import test from 'tape';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const g = globalThis as any;
Object.defineProperty(globalThis, 'navigator', {
  configurable: true,
  value: { language: 'pl' },
});

test('browserFirst: its own load-time navigator', (t) => {
  t.equal(g.navigator?.language, 'pl', 'its own load-time navigator');
  // tape loads every file before any test runs: browserSecond's own
  // load-time location is not this file's.
  t.equal(
    g.location,
    undefined,
    'no load-time global of a file loaded after it'
  );
  const stored = new Map<string, string>();
  g.window = {
    localStorage: {
      getItem: (k: string) => stored.get(k) ?? null,
      setItem: (k: string, v: string) => void stored.set(k, v),
    },
  };
  g.window.localStorage.setItem('pacioli.ui.signinName', 'Sample (leaky)');
  t.end();
});
