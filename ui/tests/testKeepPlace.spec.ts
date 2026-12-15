/**
 * Task gp3 item 3 (set5 PUX-2 S3-3, ga2 PUX S4-6): Back keeps the place,
 * once, in the router's scrollBehavior (lib/keepPlace).
 *
 * A stand-in window: the page's height grows when the test says its view
 * has loaded; timers run when the test moves the clock. No browser.
 */
import fs from 'fs';
import path from 'path';
import test from 'tape';
import { keepPlace, OWN_PLACE, STEP_MS, WAIT_MS } from '../src/lib/keepPlace';
import type { PlaceWindow } from '../src/lib/keepPlace';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;
const root = path.resolve(__dirname, '..', '..');
const read = (p: string) => fs.readFileSync(path.join(root, p), 'utf8');

/** A window whose page is `height` tall, with a clock the test moves. */
function standIn(height = 300) {
  let now = 0;
  let timers: { at: number; fn: () => void; id: number }[] = [];
  let ids = 0;
  const listeners = new Map<string, Set<() => void>>();
  const scrolls: number[] = [];
  const w = {
    scrollY: 0,
    innerHeight: 800,
    document: { documentElement: { scrollHeight: height } },
    scrollTo(_x: number, y: number) {
      const max = Math.max(
        0,
        w.document.documentElement.scrollHeight - w.innerHeight
      );
      w.scrollY = Math.min(y, max);
      scrolls.push(y);
    },
    addEventListener(t: string, fn: () => void) {
      if (!listeners.has(t)) listeners.set(t, new Set());
      listeners.get(t)!.add(fn);
    },
    removeEventListener(t: string, fn: () => void) {
      listeners.get(t)?.delete(fn);
    },
    setTimeout(fn: () => void, ms: number) {
      timers.push({ at: now + ms, fn, id: ++ids });
      return ids;
    },
    clearTimeout(id: unknown) {
      timers = timers.filter((x) => x.id !== id);
    },
    performance: { now: () => now },
  };
  return {
    win: w as PlaceWindow & typeof w,
    scrolls,
    /** The page grew to `h` (its view loaded). */
    grow(h: number) {
      w.document.documentElement.scrollHeight = h;
    },
    /** Move the clock by `ms`, running what falls due. */
    tick(ms: number) {
      const end = now + ms;
      for (;;) {
        timers.sort((a, b) => a.at - b.at);
        const next = timers[0];
        if (!next || next.at > end) break;
        timers.shift();
        now = next.at;
        next.fn();
      }
      now = end;
    },
    fire(t: string) {
      for (const fn of [...(listeners.get(t) ?? [])]) fn();
    },
    listening: () => [...listeners.values()].reduce((n, s) => n + s.size, 0),
    pending: () => timers.length,
  };
}

const to = (name: string): Any => ({ name, path: `/${name}`, query: {} });
const from: Any = { name: 'shareholders', path: '/shareholders', query: {} };
const back = (top: number): Any => ({ left: 0, top });

test('task gp3 item 3: Back waits for the page to load, then returns to the place once', (t) => {
  const s = standIn(300);
  s.win.scrollY = 450; // the page left was scrolled
  const behave = keepPlace(() => s.win);
  t.equal(
    behave(to('form-1120-s'), from, back(600)),
    false,
    'it scrolls itself: false to the router'
  );
  t.deepEqual(
    s.scrolls,
    [0],
    'the top at once, not the place of the page left'
  );
  s.tick(STEP_MS * 4);
  t.deepEqual(s.scrolls, [0], 'still loading (300 px): no jump yet');
  s.grow(2000);
  s.tick(STEP_MS);
  t.deepEqual(s.scrolls, [0, 600], 'loaded: the place kept, once');
  t.equal(s.win.scrollY, 600, 'at y 600');
  s.tick(WAIT_MS);
  t.deepEqual(s.scrolls, [0, 600], 'nothing more');
  t.equal(s.listening(), 0, 'no listener left');
  t.equal(s.pending(), 0, 'no timer left');
  t.end();
});

test('task gp3 item 3: a page tall at once goes there at once; Back to the top is the top', (t) => {
  const s = standIn(5000);
  const behave = keepPlace(() => s.win);
  behave(to('party-statement'), from, back(909));
  t.deepEqual(s.scrolls, [0, 909], 'already tall: there at once');
  const s2 = standIn(5000);
  s2.win.scrollY = 700;
  keepPlace(() => s2.win)(to('settings'), from, back(0));
  t.deepEqual(s2.scrolls, [0], 'kept at the top: the top, at once');
  t.equal(s2.pending() + s2.listening(), 0, 'and no wait');
  t.end();
});

test('task gp3 item 3: a new visit to another page starts at the top; a filter or a page in the address doesn’t scroll', (t) => {
  const s = standIn(5000);
  s.win.scrollY = 900;
  const behave = keepPlace(() => s.win);
  t.equal(
    behave(to('lists'), from, null),
    false,
    'a push: false to the router'
  );
  t.deepEqual(
    s.scrolls,
    [0],
    'another page: the top, not the place of the page left'
  );
  t.equal(s.listening() + s.pending(), 0, 'and no wait');
  const s2 = standIn(5000);
  s2.win.scrollY = 900;
  const same: Any = { name: 'ledger', path: '/ledger', query: { page: '2' } };
  keepPlace(() => s2.win)(same, { ...same, query: {} }, null);
  t.deepEqual(
    s2.scrolls,
    [],
    'the same page (a filter, ?page=): the place stays'
  );
  t.equal(
    keepPlace(() => null)(to('settings'), from, back(10)),
    false,
    'no window (the renderer): false'
  );
  t.end();
});

test('task gp3 item 3: the person, the page or another navigation ends the wait without a jump', (t) => {
  for (const input of ['wheel', 'touchstart', 'keydown', 'mousedown']) {
    const s = standIn(300);
    keepPlace(() => s.win)(to('form-1065'), from, back(600));
    s.fire(input);
    s.grow(3000);
    s.tick(WAIT_MS * 2);
    t.deepEqual(s.scrolls, [0], `${input}: the wait ends, no jump later`);
    t.equal(s.listening() + s.pending(), 0, `${input}: nothing left behind`);
  }
  {
    const s = standIn(3000);
    s.win.document.documentElement.scrollHeight = 300;
    keepPlace(() => s.win)(to('settings'), from, back(909));
    s.win.scrollY = 1200; // Settings' ?focus= row scrolled itself
    s.grow(3000);
    s.tick(STEP_MS);
    t.deepEqual(s.scrolls, [0], 'the page moved itself: its place stays');
  }
  {
    const s = standIn(300);
    const behave = keepPlace(() => s.win);
    behave(to('form-1120-s'), from, back(600));
    behave(to('settings'), from, null); // a new visit before it loaded
    s.grow(3000);
    s.tick(WAIT_MS);
    t.deepEqual(
      s.scrolls,
      [0, 0],
      'another navigation (a new visit: its top): the first wait never scrolls to 600'
    );
    t.equal(s.listening() + s.pending(), 0, 'nothing left behind');
  }
  t.end();
});

test('task gp3 item 3: time runs out → as far as the page goes', (t) => {
  const s = standIn(300);
  keepPlace(() => s.win)(to('ledger'), from, back(2400));
  s.grow(1500); // the data changed: shorter than the place
  s.tick(WAIT_MS - STEP_MS);
  t.deepEqual(s.scrolls, [0], 'still waiting just before the time');
  s.tick(STEP_MS);
  t.deepEqual(s.scrolls, [0, 2400], 'at the time: asked for the place');
  t.equal(s.win.scrollY, 700, 'the browser stops at the end (1500 − 800)');
  t.end();
});

test('task gp3 item 3: pages that keep their own place get only the top at once', (t) => {
  t.deepEqual(
    [...OWN_PLACE].sort(),
    ['gst-f5-return', 'list'],
    'the approvals list and the GST F5 return'
  );
  for (const name of OWN_PLACE) {
    const s = standIn(300);
    s.win.scrollY = 500;
    keepPlace(() => s.win)(to(name), from, back(800));
    s.grow(5000);
    s.tick(WAIT_MS);
    t.deepEqual(
      s.scrolls,
      [0],
      `${name}: the top at once, the page does the rest`
    );
  }
  t.ok(
    /kept\.y = window\.scrollY/.test(read('ui/src/pages/ApprovalList.vue')),
    'ApprovalList keeps its own place'
  );
  t.ok(
    /window\.scrollTo\?\.\(0, y\)/.test(read('ui/src/pages/GstF5Return.vue')),
    'GstF5Return keeps its own place'
  );
  t.end();
});

test('task gp3 item 3: the router uses it', (t) => {
  const src = read('ui/src/router.ts');
  t.ok(
    /scrollBehavior: keepPlace\(\)/.test(src),
    'router.ts: scrollBehavior: keepPlace()'
  );
  t.ok(
    /history: createWebHashHistory\(\)/.test(src),
    'hash history, as before'
  );
  t.end();
});

test('task gp3 item 3: docs/design.md says it', (t) => {
  t.ok(
    /\*\*Back and Forward return to the place on the page\*\* \(task gp3, `lib\/keepPlace\.ts`/.test(
      read('docs/design.md')
    ),
    'the Page templates rule'
  );
  t.end();
});
