/**
 * Waits for a page's own pause (a price asked 300 ms after the last change)
 * without guessing how long it takes. A fixed wait a little above the page's
 * delay looks too early when the machine stops for a moment (v0.4.46 on a
 * Mac: 360 ms against 300, issue 329's push).
 *
 * While started, the timers set with a delay between `from` and `to` are
 * counted, page's and other's alike; a test's own steps and `settle` are
 * shorter. `past()` ends when none is waiting any more, so it also ends at
 * once when the page asks nothing: a test that says "nothing is asked" adds
 * a fixed wait well above the page's delay.
 */
import { settle } from './sfc';

const LIMIT_MS = 10_000;

export function pageTimers({ from = 200, to = 2000 } = {}) {
  const waiting = new Set<unknown>();
  let real: { set: typeof setTimeout; clear: typeof clearTimeout } | null =
    null;
  return {
    /** From now on; again is nothing. Take it back with `stop`. */
    start() {
      if (real) return;
      const own = {
        set: globalThis.setTimeout,
        clear: globalThis.clearTimeout,
      };
      real = own;
      const set = (fn: (...a: unknown[]) => void, ms = 0, ...a: unknown[]) => {
        if (ms < from || ms > to) return own.set(fn, ms, ...a);
        const id: unknown = own.set(() => {
          waiting.delete(id);
          fn(...a);
        }, ms);
        waiting.add(id);
        return id;
      };
      globalThis.setTimeout = Object.assign(set, own.set) as never;
      globalThis.clearTimeout = ((id: never) => {
        waiting.delete(id);
        own.clear(id);
      }) as typeof clearTimeout;
    },
    stop() {
      if (!real) return;
      globalThis.setTimeout = real.set;
      globalThis.clearTimeout = real.clear;
      real = null;
      waiting.clear();
    },
    /**
     * Every pause is over and what it asked is answered. The page sets its
     * timer a moment after the change, so it settles before each look.
     */
    async past(rounds = 6) {
      if (!real) throw new Error('pageTimers: start() before the page acts');
      const end = Date.now() + LIMIT_MS;
      await settle(rounds);
      while (waiting.size) {
        if (Date.now() > end)
          throw new Error(`pageTimers: still waiting after ${LIMIT_MS} ms`);
        await new Promise((r) => real?.set(r, 5));
        if (!waiting.size) await settle(rounds);
      }
    },
  };
}
