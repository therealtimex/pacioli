/**
 * Issue 341: at the till, a sale is refused because its total changed after
 * it was shown. That nothing was recorded stays on the page until the sale
 * changes or Sale is pressed again, and the new total is marked as new.
 * In every language, on the real page. Made-up data.
 *
 * Issue 347: Sale waits a second once the new total is shown, and a key held
 * down is one press: a second press must not record a total nobody has read.
 */
import path from 'path';
import test from 'tape';
// Loaded with the file, before any test mounts a page: the real helper.
import * as focusHeading from '../src/lib/focusHeading';
import { ApiError } from '../src/lib/api';
import { amt } from '../src/lib/format';
import { translate } from '../src/lib/i18n';
import type { Lang } from '../src/lib/i18n';
import { mountPage, settle } from './sfc';
import type { TestNode } from './sfc';
import { pageTimers } from './pageTimers';
import { globalsAtLoad, takeBack } from './takeBack';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;
const pages = path.resolve(__dirname, '../src/pages');
const methods = [
  { name: 'Cash', type: 'Cash', account: 'Cash' },
  { name: 'Card', type: 'Bank', account: 'Card clearing' },
  { name: 'Transfer', type: 'Transfer', account: 'Bank' },
];
const till = {
  name: 'Sample till',
  location: null,
  customer: 'Sample walk-in',
  cashAccount: 'Cash',
  currency: 'VND',
  denominations: ['500000', '200000', '100000', '50000', '20000', '10000'],
  methods,
  canChangeRate: false,
  canEditDiscount: false,
  weightBarcode: null,
  cashBalance: '0',
  cashOutAccounts: [],
  openSession: 'TILL-0097',
  waitingSession: null,
  lastClose: null,
};
const openSession = {
  name: 'TILL-0097',
  till: 'Sample till',
  status: 'open',
  cashier: 'Sample cashier',
  cashierLogin: 'sample-login',
  openedAt: '2026-06-10T10:00:00Z',
  currency: 'VND',
  openingCount: [],
  openingTotal: '0',
  ledgerAtOpen: '0',
  openingDifference: null,
  sales: [],
  expected: [],
  batch: null,
};
const tea = {
  item: 'Sample tea',
  itemName: 'Sample tea',
  unit: null,
  rate: '115000',
  available: null,
};
/** With tax, so that no other amount equals the total. */
const pricedAt = (grandTotal: string) => ({
  priced: {
    lines: [],
    netTotal: String(Number(grandTotal) - 10000),
    discountTotal: '0',
    taxTotal: '10000',
    coupon: null,
    loyalty: null,
    grandTotal,
  },
});
/** An amount as the page reads (page.text collapses spaces, NBSP too). */
const A = (v: string) => amt(v, 'VND').replace(/\s+/g, ' ').trim();
const timers = pageTimers();

const before = globalsAtLoad();
if (typeof navigator === 'undefined')
  Object.defineProperty(globalThis, 'navigator', {
    configurable: true,
    value: { language: 'en' },
  });
// eslint-disable-next-line @typescript-eslint/no-var-requires
const shared =
  require('../src/lib/session') as typeof import('../src/lib/session');
before.lang = shared.session.lang;
const store = new Map<string, string>();
function mocks(lang: Lang, api: object) {
  Object.assign(shared.session, {
    role: 'cashier',
    name: 'Sample cashier',
    cashier: { id: 'sample-login', fullName: 'Sample cashier' },
    lang,
    company: { id: 'sample-co', name: 'Sample shop', currency: 'VND' },
    companyView: null,
  });
  return {
    'lib/focusHeading': { ...focusHeading },
    'lib/useApi': {
      api,
      token: () => 'synthetic-token',
      handleError: (e: unknown) => String(e),
    },
  };
}
/** The page's own keys (F8 …), as the window gets them. */
const keyListeners = new Set<(e: unknown) => void>();
function withWindow() {
  const g = globalThis as unknown as { window: unknown };
  const before = g.window;
  g.window = {
    addEventListener: (type: string, fn: (e: unknown) => void) =>
      void (type === 'keydown' && keyListeners.add(fn)),
    removeEventListener: (_type: string, fn: (e: unknown) => void) =>
      void keyListeners.delete(fn),
    localStorage: {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => void store.set(k, v),
      removeItem: (k: string) => void store.delete(k),
    },
  };
  return () => {
    g.window = before;
  };
}
function fire(node: TestNode | undefined, event: string, arg: unknown) {
  const handlers = node?.props[event];
  for (const fn of Array.isArray(handlers) ? handlers : [handlers])
    if (typeof fn === 'function') fn(arg);
}
type Page = Awaited<ReturnType<typeof mountPage>>;
async function scanTea(page: Page) {
  timers.start();
  const scan = page.where('id', 'till-scan')[0];
  fire(scan, 'onInput', { target: { value: '123456' } });
  await settle();
  fire(scan, 'onKeydown', { key: 'Enter', preventDefault() {} });
  await settle();
}
const payOf = (page: Page, method: string) =>
  page.byTest('till-pay').find((n) => n.props['data-method'] === method);

const changed = (now: string, was: string) =>
  new ApiError(
    409,
    'PRICE_CHANGED',
    `The total is ${now}, not ${was} as shown: price the sale again. Nothing was recorded.`,
    { grandTotal: now }
  );
type Answer = string | Error;
/**
 * The till with a tea in the sale, priced and paid exactly in cash. `prices`
 * and `sales` are the server's answers in turn (the last one repeats).
 */
async function atTheTill(
  lang: Lang,
  prices: Answer[],
  sales: Answer[],
  run: (page: Page, sent: Record<string, unknown>[]) => Promise<void>
) {
  const restore = withWindow();
  const sent: Record<string, unknown>[] = [];
  const take = (from: Answer[]) => (from.length > 1 ? from.shift()! : from[0]);
  const page = await mountPage(path.join(pages, 'Till.vue'), {
    route: '/till',
    mocks: mocks(lang, {
      view: async (_tk: string, route: string) =>
        route === 'tills'
          ? { tills: [till] }
          : route === 'till-items'
          ? { items: [tea] }
          : { session: openSession },
      till: {
        price: async () => {
          const a = take(prices);
          if (typeof a !== 'string') throw a;
          return pricedAt(a);
        },
        sale: async (_tk: string, _s: string, b: Record<string, unknown>) => {
          sent.push(b);
          throw take(sales);
        },
      },
    }),
  });
  try {
    await scanTea(page);
    await priced(page);
    await pay(page, '198000');
    await run(page, sent);
  } finally {
    page.unmount();
    restore();
  }
  await settle();
}
/** The pause before a pricing, and its answer. */
async function priced(page: Page) {
  await timers.past();
  await settle();
  await settle();
  return page;
}
async function sell(page: Page, by = 'till-sell') {
  await page.click(by);
  await settle();
  await settle();
}
const pay = async (page: Page, value: string) => {
  fire(payOf(page, 'Cash'), 'onInput', { target: { value } });
  await settle();
};
const label = (page: Page) => page.text('till-grand-total-label');

for (const lang of ['en', 'vi', 'pl'] as Lang[])
  test(`341 ${lang}: "Nothing was recorded" stays beside the new total`, async (t) => {
    const w = (key: string) => translate(lang, key);
    await atTheTill(
      lang,
      ['198000', '220000'],
      [changed('220000.00', '198000')],
      async (page, sent) => {
        t.equal(
          label(page),
          w('till.receipt.total'),
          'priced: an ordinary total'
        );
        t.notOk(page.one('till-total-changed'), 'and nothing refused');
        await sell(page);
        t.equal(sent.length, 1, 'Sale was sent');
        t.equal(sent[0].expectedGrandTotal, '198000', 'with the total shown');
        await priced(page);
        t.equal(page.text('till-grand-total'), A('220000'), 'the new total');
        t.equal(
          page.text('till-total-changed'),
          w('till.refusal.PRICE_CHANGED'),
          'the message is still there after the new pricing'
        );
        t.notOk(page.one('till-sale-error'), 'said once');
        t.equal(label(page), w('till.total.new'), 'marked as new');
        t.ok(
          page.text('till-total-before').includes(w('till.total.before')) &&
            page.text('till-total-before').includes(A('198000')),
          'with the total before'
        );
        t.ok(
          page.text('till-paybar').includes(w('till.total.new')),
          'the phone’s bar marks it too'
        );
        t.equal(
          page.text('till-paybar-error'),
          w('till.refusal.PRICE_CHANGED'),
          'and says it'
        );
        await pay(page, '220000');
        t.ok(page.one('till-total-changed'), 'typing the payment keeps it');
        await page.click('till-price');
        await priced(page);
        t.ok(page.one('till-total-changed'), 'so does Total (F4)');
        t.equal(label(page), w('till.total.new'), 'still marked');
      }
    );
    t.end();
  });

test('341: changing the sale takes the message and the mark away', async (t) => {
  await atTheTill(
    'en',
    ['198000', '220000', '440000'],
    [changed('220000.00', '198000')],
    async (page) => {
      await sell(page);
      await priced(page);
      t.ok(page.one('till-total-changed'), 'refused');
      await scanTea(page);
      t.notOk(page.one('till-total-changed'), 'another item: gone at once');
      await priced(page);
      t.equal(page.text('till-grand-total'), A('440000'), 'the total then');
      t.equal(label(page), 'Total', 'an ordinary total again');
      t.notOk(page.one('till-total-before'), 'without the one before');
    }
  );
  t.end();
});

test('341: Clear sale leaves nothing of it for the next customer', async (t) => {
  await atTheTill(
    'en',
    ['198000', '220000'],
    [changed('220000.00', '198000')],
    async (page) => {
      await sell(page);
      await priced(page);
      await page.click('till-clear');
      await settle();
      t.notOk(page.one('till-total-changed'), 'the message is gone');
      await scanTea(page);
      await priced(page);
      t.equal(label(page), 'Total', 'the next sale has an ordinary total');
    }
  );
  t.end();
});

test('341: Sale pressed again answers anew', async (t) => {
  await atTheTill(
    'en',
    ['198000', '220000', '230000'],
    [
      changed('220000.00', '198000'),
      changed('230000.00', '220000'),
      new ApiError(409, 'PAYMENT_MISMATCH', 'other'),
    ],
    async (page, sent) => {
      await sell(page);
      await priced(page);
      await pay(page, '220000');
      await sell(page, 'till-paybar-sell');
      await priced(page);
      t.equal(sent[1]?.expectedGrandTotal, '220000', 'the new total was sent');
      t.ok(
        page.text('till-total-before').includes(A('220000')),
        'refused again: before is the total shown last'
      );
      await pay(page, '230000');
      await sell(page);
      t.equal(sent.length, 3, 'a third time');
      t.notOk(page.one('till-total-changed'), 'this message is gone');
      t.ok(page.one('till-sale-error'), 'the other refusal is said');
      t.equal(label(page), 'Total', 'and the total isn’t new any more');
    }
  );
  t.end();
});

test('341: the new pricing fails: both are said', async (t) => {
  await atTheTill(
    'en',
    ['198000', new Error('no answer')],
    [changed('220000.00', '198000')],
    async (page) => {
      await sell(page);
      await priced(page);
      t.ok(page.one('till-total-changed'), 'nothing was recorded');
      t.match(page.text('till-sale-error'), /no answer/, 'and why no total');
      t.match(
        page.text('till-paybar-error'),
        /Nothing was recorded.*no answer/,
        'both in the phone’s bar'
      );
      t.notOk(page.one('till-total-before'), 'no total, so none marked');
    }
  );
  t.end();
});

test('341: the total is the same again: said, but not marked as new', async (t) => {
  await atTheTill(
    'en',
    ['198000', '198000.00'],
    [changed('220000.00', '198000')],
    async (page) => {
      await sell(page);
      await priced(page);
      t.ok(page.one('till-total-changed'), 'nothing was recorded');
      t.equal(label(page), 'Total', 'not new');
      t.notOk(page.one('till-total-before'), 'no other total before');
    }
  );
  t.end();
});

/** A key as the browser sends it; `on`: the data-test of the focused button. */
async function press(key: string, repeat = false, on = '') {
  let prevented = false;
  const e = {
    key,
    repeat,
    preventDefault: () => (prevented = true),
    target: {
      closest: (sel: string) => (on && sel.includes(`"${on}"`) ? {} : null),
    },
  };
  for (const fn of [...keyListeners]) fn(e);
  await settle();
  await settle();
  return prevented;
}
/**
 * The second Sale waits, taken in hand: it is over when the test says so, not
 * when a busy machine gets to it. Call it once the page's timers are watched.
 */
function readingTime() {
  const own = {
    set: globalThis.setTimeout,
    clear: globalThis.clearTimeout,
  };
  const open = new Map<object, () => void>();
  let begun = 0;
  const set = (fn: () => void, ms?: number, ...a: unknown[]) => {
    if (ms !== 1000) return (own.set as Any)(fn, ms, ...a);
    const id = {};
    begun++;
    open.set(id, fn);
    return id;
  };
  globalThis.setTimeout = Object.assign(set, own.set) as never;
  globalThis.clearTimeout = ((id: never) => {
    if (!open.delete(id)) own.clear(id);
  }) as typeof clearTimeout;
  return {
    waits: () => open.size,
    begun: () => begun,
    async over() {
      const all = [...open.values()];
      open.clear();
      for (const fn of all) fn();
      await settle();
    },
    restore() {
      globalThis.setTimeout = own.set;
      globalThis.clearTimeout = own.clear;
    },
  };
}
type Reading = ReturnType<typeof readingTime>;
/** The till with 500,000 typed for 198,000, refused as Sale is pressed. */
async function refused(
  prices: Answer[],
  run: (
    page: Page,
    sent: Record<string, unknown>[],
    r: Reading
  ) => Promise<void>
) {
  await atTheTill(
    'en',
    prices,
    [
      changed('220000.00', '198000'),
      new ApiError(409, 'PAYMENT_MISMATCH', 'other'),
    ],
    async (page, sent) => {
      await pay(page, '500000');
      const reading = readingTime();
      try {
        await run(page, sent, reading);
      } finally {
        reading.restore();
      }
    }
  );
}
const SALES = ['till-sell', 'till-sell-print', 'till-paybar-sell'];
const on = (page: Page) => SALES.map((id) => !page.one(id)?.props.disabled);

test('347: Sale pressed again at once: nothing until the new total has been shown a second', async (t) => {
  await refused(['198000', '220000'], async (page, sent, reading) => {
    t.deepEqual(on(page), [true, true, true], 'paid: Sale is on');
    for (let i = 0; i < 3; i++) await press('F8');
    t.equal(page.text('till-grand-total'), A('220000'), 'the new total shows');
    t.equal(sent.length, 1, 'three presses, one sent');
    t.deepEqual(on(page), [false, false, false], 'each Sale button is off');
    await press('F9');
    fire(payOf(page, 'Cash'), 'onKeydown', {
      key: 'Enter',
      preventDefault() {},
    });
    await settle();
    t.equal(sent.length, 1, 'nor by F9, nor by Enter in the amount');
    t.ok(page.one('till-total-changed'), 'the message stays');
    await reading.over();
    t.deepEqual(on(page), [true, true, true], 'then Sale is on again');
    await press('F8');
    t.equal(sent.length, 2, 'and pressed, it is sent');
    t.equal(sent[1]?.expectedGrandTotal, '220000', 'with the new total');
  });
  t.end();
});

test('347: a key held down is one press', async (t) => {
  await refused(['198000', '220000'], async (page, sent, reading) => {
    await press('F8');
    await reading.over();
    for (const key of ['F8', 'F9'])
      t.ok(await press(key, true), `${key} held: the browser's own is off too`);
    fire(payOf(page, 'Cash'), 'onKeydown', {
      key: 'Enter',
      repeat: true,
      preventDefault() {},
    });
    await settle();
    t.equal(sent.length, 1, 'held past the second, nothing more is sent');
    for (const id of SALES)
      t.ok(await press('Enter', true, id), `Enter held on ${id}: no click`);
    t.notOk(await press('Enter', false, 'till-sell'), 'pressed once: a click');
    t.notOk(
      await press('Enter', true, 'till-price'),
      'other buttons as before'
    );
    fire(payOf(page, 'Cash'), 'onKeydown', {
      key: 'Enter',
      preventDefault() {},
    });
    await settle();
    t.equal(sent.length, 2, 'let go and pressed again: sent');
  });
  t.end();
});

test('347: a new pricing begins the second again; a changed sale ends it', async (t) => {
  await refused(
    ['198000', '220000', '230000', '460000'],
    async (page, sent, reading) => {
      await press('F8');
      t.equal(reading.waits(), 1, 'the second runs');
      await page.click('till-price');
      await settle();
      t.equal(
        page.text('till-grand-total'),
        A('230000'),
        'another total by F4'
      );
      t.equal(reading.waits(), 1, 'one wait …');
      t.equal(reading.begun(), 2, '… begun again for this total');
      t.deepEqual(on(page), [false, false, false], 'Sale is off');
      await scanTea(page);
      t.equal(reading.waits(), 0, 'the cashier changes the sale: no wait');
      await priced(page);
      t.equal(page.text('till-grand-total'), A('460000'), 'its own total');
      t.equal(reading.waits(), 0, 'an ordinary one');
      t.deepEqual(on(page), [true, true, true], 'Sale is on at once');
      t.equal(sent.length, 1, 'nothing sent by all this');
    }
  );
  t.end();
});

test('347: the new pricing fails: the second begins when a total is shown', async (t) => {
  await refused(
    ['198000', new Error('no answer'), '220000'],
    async (page, _sent, reading) => {
      await press('F8');
      t.equal(reading.waits(), 0, 'no total yet, nothing to read');
      t.deepEqual(on(page), [false, false, false], 'Sale is off');
      await page.click('till-price');
      await settle();
      t.equal(
        page.text('till-grand-total'),
        A('220000'),
        'F4 brings the total'
      );
      t.deepEqual(on(page), [false, false, false], 'still off');
      await reading.over();
      t.deepEqual(on(page), [true, true, true], 'on after a second');
    }
  );
  t.end();
});

test('347: an ordinary sale and any other refusal wait for nothing', async (t) => {
  await atTheTill(
    'en',
    ['198000'],
    [new ApiError(409, 'PAYMENT_MISMATCH', 'other')],
    async (page, sent) => {
      const reading = readingTime();
      try {
        await press('F8');
        t.ok(page.one('till-sale-error'), 'refused for another reason');
        t.equal(reading.waits(), 0, 'no wait');
        await press('F8');
        t.equal(sent.length, 2, 'Sale at once again');
      } finally {
        reading.restore();
      }
    }
  );
  t.end();
});

test('cleanup: signed out; the language and the globals as before this spec', (t) => {
  timers.stop();
  takeBack(t, before, shared);
});
