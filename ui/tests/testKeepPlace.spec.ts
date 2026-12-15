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
import {
  keepPlace,
  MARKS_KEPT,
  OWN_PLACE,
  STEP_MS,
  WAIT_MS,
} from '../src/lib/keepPlace';
import type { FocusDocument, PlaceWindow } from '../src/lib/keepPlace';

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

test('task hm6 (PRODUCTUX-2 S3-2): a page that draws 12 s after Back still gets its place and focus', (t) => {
  const links = [{ tag: 'a', text: 'Month end', href: '#/month-end' }] as const;
  const left = page([...links]);
  left.els[0].focus();
  const s = standIn(300);
  let doc: FocusDocument = left.doc;
  const behave = keepPlace(
    () => s.win,
    () => doc
  );
  behave.leaving(at('/month-end'), at('/'));
  behave(at('/month-end'), at('/'), null);
  const backPage = page([...links]);
  doc = backPage.doc;
  behave(at('/'), at('/month-end'), back(551));
  s.tick(12_000);
  t.deepEqual(s.scrolls.slice(-1), [0], 'still loading at 12 s: still waiting');
  s.grow(3000);
  s.tick(STEP_MS * 2);
  t.deepEqual(
    [s.win.scrollY, backPage.els[0].focused],
    [551, [{ preventScroll: true }]],
    'drawn at 12 s: the place and the link, as after a quick page'
  );
  t.ok(WAIT_MS >= 12_000, `the wait is long enough (${WAIT_MS} ms)`);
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
    /const place = keepPlace\(\);/.test(src) &&
      /scrollBehavior: place,/.test(src),
    'router.ts: scrollBehavior: keepPlace()'
  );
  const guards = [...src.matchAll(/router\.beforeEach\(([^\n]*)/g)].map(
    (m) => m[1]
  );
  t.equal(
    guards[0],
    '(to, from) => place.leaving(to, from));',
    'task hm6 item 2: the first guard remembers the link left from'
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
  t.ok(
    /focus is on the link or button the owner left from, taken without scrolling/.test(
      read('docs/design.md')
    ),
    'task hm6 item 2: and where focus goes'
  );
  t.end();
});

/* ---------------- task hm6 item 2: the first Tab after Back ---------------- */

/** A stand-in element: tag, words, attributes, parent; focus is recorded. */
interface El {
  tagName: string;
  textContent: string;
  parent: El | null;
  attrs: Record<string, string>;
  focused: { preventScroll?: boolean }[];
  getAttribute(n: string): string | null;
  closest(sel: string): El | null;
  focus(o?: { preventScroll?: boolean }): void;
}

/** A selector of the few forms keepPlace uses ("a[href], button", "main h1"). */
function matches(el: El, sel: string): boolean {
  return sel.split(',').some((one) => {
    const parts = one.trim().split(/\s+/);
    const last = parts.pop()!;
    const tag = last.replace('[href]', '');
    if (el.tagName.toLowerCase() !== tag) return false;
    if (last.endsWith('[href]') && el.attrs.href === undefined) return false;
    if (!parts.length) return true;
    for (let p = el.parent; p; p = p.parent)
      if (matches(p, parts.join(' '))) return true;
    return false;
  });
}

/** A page: a header link, then `main` with an h1 and the given controls. */
function page(
  controls: { tag: 'a' | 'button'; text: string; href?: string }[]
) {
  const all: El[] = [];
  const make = (tagName: string, parent: El | null, text = '', attrs = {}) => {
    const el: El = {
      tagName: tagName.toUpperCase(),
      textContent: text,
      parent,
      attrs,
      focused: [],
      getAttribute: (n) => el.attrs[n] ?? null,
      closest: (sel) => {
        for (let x: El | null = el; x; x = x.parent)
          if (matches(x, sel)) return x;
        return null;
      },
      focus: (o) => {
        el.focused.push(o ?? {});
        doc.activeElement = el;
      },
    };
    all.push(el);
    return el;
  };
  const body = make('body', null);
  const doc = {
    activeElement: body as unknown,
    body: body as unknown,
    clicks: [] as ((e: unknown) => void)[],
    keys: [] as ((e: unknown) => void)[],
    querySelectorAll: (sel: string) => all.filter((e) => matches(e, sel)),
    addEventListener(type: string, fn: (e: unknown) => void) {
      if (type === 'click') doc.clicks.push(fn);
      if (type === 'keydown') doc.keys.push(fn);
    },
  };
  const header = make('header', body);
  const menuLink = make('a', header, 'Reports', { href: '#/reports' });
  const main = make('main', body);
  const h1 = make('h1', main, 'Title');
  const els = controls.map((c) =>
    make(c.tag, main, c.text, c.href === undefined ? {} : { href: c.href })
  );
  return {
    doc: doc as FocusDocument & typeof doc,
    body,
    menuLink,
    h1,
    els,
    click(el: El) {
      for (const fn of doc.clicks) fn({ target: el });
    },
    key() {
      for (const fn of doc.keys) fn({ key: 'Tab' });
    },
  };
}

const at = (path: string): Any => ({
  name: path.slice(1) || 'home',
  path,
  fullPath: path,
  query: {},
});

/**
 * Leave `fromPage` (at /a) for /b, then come Back to /a, which shows
 * `backPage`. Returns the stand-ins so a test can read focus.
 */
function leaveAndBack(
  fromPage: ReturnType<typeof page>,
  backPage: ReturnType<typeof page>,
  before?: (s: ReturnType<typeof standIn>) => void
) {
  const s = standIn(3000);
  let doc: FocusDocument = fromPage.doc;
  const behave = keepPlace(
    () => s.win,
    () => doc
  );
  behave.leaving(at('/b'), at('/a'));
  behave(at('/b'), at('/a'), null);
  doc = backPage.doc;
  before?.(s);
  behave(at('/a'), at('/b'), back(400));
  return { s, behave };
}

test('task hm6 item 2: Back gives focus to the link the owner left from, without scrolling', (t) => {
  const links = [
    { tag: 'a', text: 'SINV-1001', href: '#/doc/SINV-1001' },
    { tag: 'a', text: 'SINV-1002', href: '#/doc/SINV-1002' },
  ] as const;
  const left = page([...links]);
  left.els[1].focus(); // the owner pressed Enter on SINV-1002
  const backPage = page([...links]);
  backPage.h1.focus(); // App.vue's heading focus, before the page settles
  const { s } = leaveAndBack(left, backPage);
  t.deepEqual(backPage.els[1].focused, [], 'not before the page has drawn');
  s.tick(0);
  t.deepEqual(
    backPage.els[1].focused,
    [{ preventScroll: true }],
    'SINV-1002 has focus, taken without scrolling'
  );
  t.equal(
    backPage.doc.activeElement,
    backPage.els[1],
    'so Tab goes on from it'
  );
  t.deepEqual(
    s.scrolls,
    [0, 0, 400],
    'the place is kept as before (a new visit: the top; Back: the top, then 400)'
  );
  t.end();
});

test('task hm6 item 2: a link the page draws later; a button by its words; the second of two alike', (t) => {
  {
    const left = page([{ tag: 'a', text: 'Open', href: '#/x' }]);
    left.els[0].focus();
    const later = page([]);
    const { s } = leaveAndBack(left, later);
    s.tick(STEP_MS * 3);
    const drawn = page([{ tag: 'a', text: 'Open', href: '#/x' }]);
    // the view loaded: the same document gains the link
    later.doc.querySelectorAll = drawn.doc.querySelectorAll;
    s.tick(STEP_MS);
    t.deepEqual(
      drawn.els[0].focused,
      [{ preventScroll: true }],
      'focused once the page has it'
    );
  }
  {
    const two = [
      { tag: 'button', text: 'Download CSV' },
      { tag: 'button', text: 'Download CSV' },
    ] as const;
    const left = page([...two]);
    left.els[1].focus();
    const backPage = page([...two]);
    leaveAndBack(left, backPage).s.tick(0);
    t.deepEqual(
      [backPage.els[0].focused.length, backPage.els[1].focused.length],
      [0, 1],
      'a button by its words, the second of two'
    );
  }
  {
    const two = [
      { tag: 'a', text: 'Open', href: '#/a/1' },
      { tag: 'a', text: 'Open', href: '#/a/2' },
    ] as const;
    const left = page([...two]);
    left.els[1].focus();
    const backPage = page([...two].reverse());
    leaveAndBack(left, backPage).s.tick(0);
    t.deepEqual(
      [backPage.els[0].focused.length, backPage.els[1].focused.length],
      [1, 0],
      'a link by its address, wherever it now is'
    );
  }
  t.end();
});

test('task hm6 item 2: a click is enough (Safari doesn’t focus the link it clicks)', (t) => {
  const links = [{ tag: 'a', text: 'Ledger', href: '#/ledger' }] as const;
  const left = page([...links]);
  const s0 = standIn(3000);
  let doc: FocusDocument = left.doc;
  const behave = keepPlace(
    () => s0.win,
    () => doc
  );
  behave(at('/a'), at('/z'), null); // the first page: it starts listening
  left.click(left.els[0]);
  t.equal(left.doc.activeElement, left.body, 'focus stayed on the body');
  behave.leaving(at('/b'), at('/a'));
  behave(at('/b'), at('/a'), null);
  const backPage = page([...links]);
  doc = backPage.doc;
  behave(at('/a'), at('/b'), back(0));
  s0.tick(0);
  t.deepEqual(
    backPage.els[0].focused,
    [{ preventScroll: true }],
    'the clicked link has focus again, even at the top of the page'
  );
  t.end();
});

test('task hm6 item 2: a click followed by keys is old news (verdict v1 S4-6)', (t) => {
  const links = [
    { tag: 'button', text: 'Show the figures' },
    { tag: 'a', text: 'Ledger', href: '#/ledger' },
  ] as const;
  const left = page([...links]);
  const s0 = standIn(3000);
  let doc: FocusDocument = left.doc;
  const behave = keepPlace(
    () => s0.win,
    () => doc
  );
  behave(at('/a'), at('/z'), null); // the first page: it starts listening
  left.click(left.els[0]); // a button that doesn't leave the page
  left.key(); // then on by keyboard, to the menu
  left.menuLink.focus();
  behave.leaving(at('/reports'), at('/a'));
  behave(at('/reports'), at('/a'), null);
  const backPage = page([...links]);
  doc = backPage.doc;
  behave(at('/a'), at('/reports'), back(0));
  s0.tick(0);
  t.deepEqual(
    [backPage.els[0].focused, backPage.els[1].focused],
    [[], []],
    'left from the menu: nothing on the page is marked'
  );

  // Enter on a link: the key comes first, then its click (Safari).
  const enter = page([...links]);
  const s1 = standIn(3000);
  let doc1: FocusDocument = enter.doc;
  const behave1 = keepPlace(
    () => s1.win,
    () => doc1
  );
  behave1(at('/c'), at('/z'), null);
  enter.key();
  enter.click(enter.els[1]);
  behave1.leaving(at('/ledger'), at('/c'));
  behave1(at('/ledger'), at('/c'), null);
  const backC = page([...links]);
  doc1 = backC.doc;
  behave1(at('/c'), at('/ledger'), back(0));
  s1.tick(0);
  t.deepEqual(
    backC.els[1].focused,
    [{ preventScroll: true }],
    'opened with Enter (focus stayed on the body): still marked'
  );
  t.end();
});

test('task hm6 item 2: it never takes focus the owner or the page has put elsewhere', (t) => {
  const links = [{ tag: 'a', text: 'Open', href: '#/x' }] as const;
  for (const input of ['keydown', 'mousedown', 'wheel', 'touchstart']) {
    const left = page([...links]);
    left.els[0].focus();
    const backPage = page([...links]);
    const { s } = leaveAndBack(left, backPage);
    s.fire(input);
    s.tick(WAIT_MS);
    t.deepEqual(backPage.els[0].focused, [], `${input} first: left alone`);
    t.equal(s.listening() + s.pending(), 0, `${input}: nothing left behind`);
  }
  {
    const left = page([...links]);
    left.els[0].focus();
    const backPage = page([...links, { tag: 'button', text: 'Scan' }]);
    backPage.els[1].focus(); // the page put focus on purpose (the till's scan)
    leaveAndBack(left, backPage).s.tick(0);
    t.deepEqual(backPage.els[0].focused, [], 'focus the page placed stays');
  }
  {
    const left = page([...links]);
    left.els[0].focus();
    const gone = page([{ tag: 'a', text: 'Open', href: '#/y' }]);
    gone.h1.focus();
    const { s } = leaveAndBack(left, gone);
    s.tick(WAIT_MS);
    t.equal(
      gone.doc.activeElement,
      gone.h1,
      'the link is gone: the heading keeps it'
    );
    t.equal(s.pending() + s.listening(), 0, 'and the wait ends');
  }
  {
    const left = page([...links]);
    left.menuLink.focus(); // left by the menu: not the page's own
    const backPage = page([...links]);
    leaveAndBack(left, backPage).s.tick(0);
    t.deepEqual(
      backPage.els[0].focused,
      [],
      'the menu’s link isn’t remembered'
    );
  }
  t.end();
});

test('task hm6 item 2: only on Back to another page, and only that page’s link', (t) => {
  const links = [{ tag: 'a', text: 'Open', href: '#/x' }] as const;
  {
    // /a (Open focused) → /b, Back to /a, then ?page=2, then Back to /a:
    // the same page, so focus stays where it is, even with a mark for /a.
    const s = standIn(3000);
    const p = page([...links]);
    p.els[0].focus();
    const behave = keepPlace(
      () => s.win,
      () => p.doc
    );
    behave.leaving(at('/b'), at('/a'));
    const paged: Any = { ...at('/a'), fullPath: '/a?page=2' };
    p.doc.activeElement = p.body;
    behave(at('/a'), paged, back(300));
    s.tick(WAIT_MS);
    t.deepEqual(
      p.els[0].focused.length,
      1,
      'Back within the same page: focus isn’t moved'
    );
  }
  {
    const s = standIn(3000);
    const left = page([...links]);
    left.els[0].focus();
    const behave = keepPlace(
      () => s.win,
      () => left.doc
    );
    const filter: Any = { ...at('/a'), fullPath: '/a?page=2' };
    behave.leaving(filter, at('/a'));
    behave(at('/a'), filter, back(300));
    left.doc.activeElement = left.body;
    s.tick(WAIT_MS);
    t.deepEqual(
      left.els[0].focused.length,
      1,
      'a filter (the same page): nothing remembered or moved'
    );
  }
  {
    const s = standIn(3000);
    let doc: FocusDocument = page([]).doc;
    const behave = keepPlace(
      () => s.win,
      () => doc
    );
    const first = page([...links]);
    first.els[0].focus();
    doc = first.doc;
    behave.leaving(at('/b'), at('/a'));
    const plain = page([...links]);
    doc = plain.doc; // left /a again, this time from nowhere in the page
    behave.leaving(at('/c'), at('/a'));
    const backPage = page([...links]);
    doc = backPage.doc;
    behave(at('/a'), at('/c'), back(0));
    s.tick(0);
    t.deepEqual(
      backPage.els[0].focused,
      [],
      'the newest leaving of /a counts: nothing to focus'
    );
  }
  {
    const s = standIn(3000);
    let doc: FocusDocument = page([]).doc;
    const behave = keepPlace(
      () => s.win,
      () => doc
    );
    for (let i = 0; i <= MARKS_KEPT; i++) {
      const p = page([...links]);
      p.els[0].focus();
      doc = p.doc;
      behave.leaving(at('/next'), at(`/p${i}`));
    }
    const p0 = page([...links]);
    doc = p0.doc;
    behave(at('/p0'), at('/next'), back(0));
    s.tick(0);
    const p1 = page([...links]);
    doc = p1.doc;
    behave(at('/p1'), at('/next'), back(0));
    s.tick(0);
    t.deepEqual(
      [p0.els[0].focused.length, p1.els[0].focused.length],
      [0, 1],
      `${MARKS_KEPT} pages kept: the oldest goes first`
    );
  }
  t.end();
});
