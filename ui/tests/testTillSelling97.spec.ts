/**
 * #97: the till's selling half, on synthetic data only: a live total from
 * the first item (the last pricing wins, Sale waits for it), the phone's
 * pay bar, quick cash amounts from the till's notes and the change, the
 * other methods one tap away with the rest, the count by note or by total
 * (and a total read as "Counted as a total" wherever a count is shown),
 * and the owner line once, with "Add a cashier".
 */
import fs from 'fs';
import path from 'path';
import test from 'tape';
// Loaded with the file, before any test mounts a page: the real helper.
import * as focusHeading from '../src/lib/focusHeading';
import type { Lang } from '../src/lib/i18n';
import { countBody, countLines, countTyped, quickCash } from '../src/lib/till';
import { toUnits } from '../src/lib/money';
import { amt } from '../src/lib/format';
import { allNodes, mountPage, mountSfc, settle, textOf } from './sfc';
import type { TestNode } from './sfc';

const pages = path.resolve(__dirname, '../src/pages');
const components = path.resolve(__dirname, '../src/components/till');
const VND = [
  '500000',
  '200000',
  '100000',
  '50000',
  '20000',
  '10000',
  '5000',
  '2000',
  '1000',
  '500',
  '200',
];
const USD = ['100', '50', '20', '10', '5', '1', '0.25', '0.10', '0.05', '0.01'];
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
  denominations: VND,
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
const pricedAt = (grandTotal: string) => ({
  priced: {
    lines: [],
    netTotal: grandTotal,
    discountTotal: '0',
    taxTotal: '0',
    coupon: null,
    loyalty: null,
    grandTotal,
  },
});
const same = (a: string[], b: string[]) =>
  a.length === b.length && a.every((x, i) => toUnits(x) === toUnits(b[i]));
/** An amount as the page reads (page.text collapses spaces, NBSP too). */
const A = (v: string) => amt(v, 'VND').replace(/\s+/g, ' ').trim();
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((yes) => {
    resolve = yes;
  });
  return { promise, resolve };
}

// Each spec file runs alone in its tape process (#55): the real session.
if (typeof navigator === 'undefined')
  Object.defineProperty(globalThis, 'navigator', {
    configurable: true,
    value: { language: 'en' },
  });
// eslint-disable-next-line @typescript-eslint/no-var-requires
const shared =
  require('../src/lib/session') as typeof import('../src/lib/session');
const store = new Map<string, string>();
function mocks(
  lang: Lang,
  api: object,
  role = 'cashier',
  company = 'sample-co'
) {
  Object.assign(shared.session, {
    role,
    name: 'Sample cashier',
    cashier:
      role === 'cashier'
        ? { id: 'sample-login', fullName: 'Sample cashier' }
        : null,
    lang,
    company: { id: company, name: 'Sample shop', currency: 'VND' },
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
function withWindow() {
  const g = globalThis as unknown as { window: unknown };
  const before = g.window;
  g.window = {
    addEventListener() {},
    removeEventListener() {},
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
  const scan = page.where('id', 'till-scan')[0];
  fire(scan, 'onInput', { target: { value: '123456' } });
  await settle();
  fire(scan, 'onKeydown', { key: 'Enter', preventDefault() {} });
  await settle();
}
const tillApi = (
  price: (body: Record<string, unknown>) => Promise<unknown>
) => ({
  view: async (_tk: string, route: string) =>
    route === 'tills'
      ? { tills: [till] }
      : route === 'till-items'
      ? { items: [tea] }
      : { session: openSession },
  till: {
    price: async (_tk: string, _s: string, body: Record<string, unknown>) =>
      price(body),
  },
});
const payOf = (page: Page, method: string) =>
  page.byTest('till-pay').find((n) => n.props['data-method'] === method);

// ------------------------------------------------------------ helpers
test('#97 quick cash: the exact amount, then the next one or two amounts of the till’s notes above it (VND)', (t) => {
  t.ok(
    same(quickCash('345000', VND), ['345000', '400000', '500000']),
    '345,000: 400,000 and one 500,000 note'
  );
  t.ok(
    same(quickCash('45000', VND), ['45000', '50000', '100000']),
    '45,000: the next two notes'
  );
  t.ok(
    same(quickCash('1234000', VND), ['1234000', '1500000']),
    'above the largest note: rounded up to it'
  );
  t.ok(
    same(quickCash('50000', VND), ['50000', '100000', '200000']),
    'a total that is a note: the next two above it'
  );
  t.deepEqual(quickCash('0', VND), [], 'nothing to pay: no quick amounts');
  t.ok(
    same(quickCash('345000', []), ['345000']),
    'a till without notes: the exact amount only'
  );
  t.end();
});

test('#97 quick cash in USD (cents exact)', (t) => {
  t.ok(
    same(quickCash('13.45', USD), ['13.45', '20', '50']),
    '13.45: 20 and 50'
  );
  t.ok(
    same(quickCash('3.20', USD), ['3.20', '4', '5']),
    '3.20: 4 and a 5 note'
  );
  t.end();
});

test('#97 the count by total: one row of the total, counted once; by note unchanged', (t) => {
  t.deepEqual(
    countBody(VND, { by: 'total', total: '3456000' }, 'VND'),
    [{ denomination: '3456000', count: 1 }],
    'a total is one row'
  );
  t.deepEqual(
    countBody(VND, { by: 'total', total: '' }, 'VND'),
    [],
    'no total typed: nothing counted'
  );
  t.deepEqual(
    countBody(VND, { by: 'total', total: '3456000.5' }, 'VND'),
    [],
    'VND has no decimals: not counted'
  );
  t.deepEqual(
    countBody(USD, { by: 'total', total: '245.50' }, 'USD'),
    [{ denomination: '245.50', count: 1 }],
    'USD cents'
  );
  t.deepEqual(
    countBody(
      ['500000', '200000'],
      { by: 'note', '500000': '2', total: '9' },
      'VND'
    ),
    [
      { denomination: '500000', count: 2 },
      { denomination: '200000', count: 0 },
    ],
    'by note: every note, the total ignored'
  );
  t.notOk(countTyped({ by: 'note' }), 'choosing how to count is not counting');
  t.notOk(
    countTyped({ by: 'total', '500000': '3' }),
    'notes typed before switching to total do not count'
  );
  t.ok(countTyped({ by: 'total', total: '1' }), 'a typed total is typed');
  t.ok(countTyped({ '500000': '1' }), 'a typed note is typed');
  t.end();
});

test('#97 a row whose denomination is not one of the till’s reads as a total', (t) => {
  t.deepEqual(
    countLines([{ denomination: '3456000', count: 1 }], VND),
    [{ kind: 'total', amount: '3456000' }],
    'not a note of the till: a total'
  );
  t.deepEqual(
    countLines([{ denomination: '500000.00', count: 1 }], VND),
    [{ kind: 'note', denomination: '500000.00', count: 1 }],
    'a note of the till, written with decimals: a note'
  );
  t.deepEqual(
    countLines([{ denomination: '3456000', count: 1 }], null),
    [{ kind: 'total', amount: '3456000' }],
    'till notes unknown: one row counted once is a total'
  );
  t.deepEqual(
    countLines(
      [
        { denomination: '500000', count: 1 },
        { denomination: '200000', count: 0 },
      ],
      null
    ),
    [
      { kind: 'note', denomination: '500000', count: 1 },
      { kind: 'note', denomination: '200000', count: 0 },
    ],
    'till notes unknown, several rows: notes'
  );
  t.end();
});

// ------------------------------------------------------------ the sale
test('#97 item 1: a live total from the first item, the last pricing wins, Sale waits for it', async (t) => {
  const restore = withWindow();
  const asked: {
    body: Record<string, unknown>;
    d: ReturnType<typeof deferred>;
  }[] = [];
  const page = await mountPage(path.join(pages, 'Till.vue'), {
    route: '/till',
    mocks: mocks(
      'en',
      tillApi((body) => {
        const d = deferred<unknown>();
        asked.push({ body, d });
        return d.promise;
      })
    ),
  });
  try {
    await scanTea(page);
    t.equal(page.byTest('till-cart-line').length, 1, 'one line');
    t.ok(
      payOf(page, 'Cash'),
      'the payment fields show while the sale has lines, before any total'
    );
    await sleep(450);
    t.equal(asked.length, 1, 'priced without Total (F4)');
    t.ok(page.one('till-sell')?.props.disabled, 'Sale waits while pricing');
    asked[0].d.resolve(pricedAt('115000'));
    await settle();
    t.equal(page.text('till-grand-total'), A('115000'), 'the total shows');
    // A second scan: priced again; answers out of order, the last wins.
    await scanTea(page);
    t.ok(
      page.one('till-sell')?.props.disabled,
      'a changed sale: Sale waits for its new total'
    );
    t.equal(
      page.byTest('till-grand-total').length,
      1,
      'the last total stays on screen while it updates'
    );
    t.ok(page.one('till-updating'), 'marked as updating');
    await sleep(450);
    await scanTea(page);
    await sleep(450);
    t.equal(asked.length, 3, 'each change priced once, debounced');
    asked[2].d.resolve(pricedAt('345000'));
    await settle();
    asked[1].d.resolve(pricedAt('230000'));
    await settle();
    t.equal(
      page.text('till-grand-total'),
      A('345000'),
      'a late answer to an earlier cart is dropped'
    );
    t.notOk(page.one('till-updating'), 'up to date');
    fire(payOf(page, 'Cash'), 'onInput', { target: { value: '345000' } });
    await settle();
    t.notOk(
      page.one('till-sell')?.props.disabled,
      'the current total, paid: Sale is on'
    );
  } finally {
    page.unmount();
    restore();
  }
  await settle();
});

test('#97 item 2: on a phone the total and Sale stay in a bar at the bottom', async (t) => {
  const restore = withWindow();
  const page = await mountPage(path.join(pages, 'Till.vue'), {
    route: '/till',
    mocks: mocks(
      'en',
      tillApi(async () => pricedAt('345000'))
    ),
  });
  try {
    t.notOk(page.one('till-paybar'), 'no bar for an empty sale');
    await scanTea(page);
    await sleep(450);
    await settle();
    const bar = page.one('till-paybar');
    t.ok(bar, 'the bar shows while the sale has lines');
    t.ok(
      String(bar?.props.class ?? '').includes('till-paybar'),
      'the sticky bar class (CSS: bottom, under 48rem)'
    );
    t.ok(page.text('till-paybar').includes(A('345000')), 'it shows the total');
    t.ok(page.one('till-paybar-sell'), 'and Sale');
    t.ok(page.one('till-paybar-sell')?.props.disabled, 'Sale off until paid');
    fire(payOf(page, 'Cash'), 'onInput', { target: { value: '345000' } });
    await settle();
    t.notOk(
      page.one('till-paybar-sell')?.props.disabled,
      'paid: Sale on in the bar'
    );
    const css = fs.readFileSync(path.join(pages, 'Till.vue'), 'utf8');
    t.ok(
      /\.till-paybar\s*\{[^}]*position:\s*sticky[^}]*bottom:\s*0/.test(css),
      'sticky at the bottom'
    );
  } finally {
    page.unmount();
    restore();
  }
  await settle();
});

for (const lang of ['en', 'vi', 'pl'] as const) {
  test(`#97 item 3 ${lang}: quick cash amounts from the till's notes fill Cash, with the change`, async (t) => {
    const restore = withWindow();
    const page = await mountPage(path.join(pages, 'Till.vue'), {
      route: '/till',
      mocks: mocks(
        lang,
        tillApi(async () => pricedAt('345000'))
      ),
    });
    try {
      await scanTea(page);
      await sleep(450);
      await settle();
      const quick = page
        .byTest('till-quick')
        .map((n) => String(n.props['data-amount']));
      t.ok(
        same(quick, ['345000', '400000', '500000']),
        `quick amounts ${quick.join(', ')}`
      );
      await page.clickWhere('data-amount', '500000');
      t.equal(
        payOf(page, 'Cash')?.props.value,
        '500000',
        'Cash received is the note'
      );
      const change = { en: 'Change', vi: 'Tiền thối', pl: 'Reszta' }[lang];
      t.ok(page.text('till-change').includes(change), 'the change, in words');
      t.ok(
        page.text('till-change').includes(A('155000')),
        'the right change: 155,000'
      );
      fire(payOf(page, 'Cash'), 'onInput', { target: { value: '350000' } });
      await settle();
      t.ok(page.text('till-change').includes(A('5000')), 'typing stays');
    } finally {
      page.unmount();
      restore();
    }
    await settle();
  });
}

test('#97 item 4: cash first, the other methods one tap away with the rest filled', async (t) => {
  const restore = withWindow();
  const page = await mountPage(path.join(pages, 'Till.vue'), {
    route: '/till',
    mocks: mocks(
      'en',
      tillApi(async () => pricedAt('345000'))
    ),
  });
  try {
    await scanTea(page);
    await sleep(450);
    await settle();
    t.deepEqual(
      page.byTest('till-pay').map((n) => n.props['data-method']),
      ['Cash'],
      'only Cash is a field at first'
    );
    t.deepEqual(
      page.byTest('till-pay-other').map((n) => n.props['data-method']),
      ['Card', 'Transfer'],
      'the other methods one tap away'
    );
    fire(payOf(page, 'Cash'), 'onInput', { target: { value: '100000' } });
    await settle();
    const card = page
      .byTest('till-pay-other')
      .find((n) => n.props['data-method'] === 'Card');
    await (card!.props.onClick as (e: unknown) => unknown)({
      preventDefault() {},
    });
    await settle();
    t.equal(payOf(page, 'Card')?.props.value, '245000', 'Card has the rest');
    t.ok(page.text('till-change').includes(A('0')), 'no change');
    t.notOk(page.one('till-sell')?.props.disabled, 'Sale on');
  } finally {
    page.unmount();
    restore();
  }
  await settle();
});

// ------------------------------------------------------------ the counts
for (const lang of ['en', 'vi', 'pl'] as const) {
  test(`#97 item 5 ${lang}: the opening count by note by default, or by total`, async (t) => {
    const restore = withWindow();
    const opened: Record<string, unknown>[] = [];
    const closedTill = {
      ...till,
      openSession: null,
      lastClose: {
        session: 'TILL-0096',
        closingTotal: '3456000',
        cashOut: '0',
        expected: '3456000',
      },
    };
    const page = await mountPage(path.join(pages, 'Till.vue'), {
      route: '/till',
      mocks: mocks(lang, {
        view: async () => ({ tills: [closedTill] }),
        till: {
          open: async (_tk: string, body: Record<string, unknown>) => {
            opened.push(body);
            return {
              replayed: false,
              session: {
                name: 'TILL-0097',
                openingDifference: '0',
                expectedAtOpen: '3456000',
                expectedFrom: 'TILL-0096',
              },
            };
          },
        },
      }),
    });
    try {
      t.ok(page.where('id', 'till-open-0')[0], 'by note: a field per note');
      t.notOk(
        page.where('id', 'till-open-total-input')[0],
        'no total field by default'
      );
      // The last close's line is an amount, never "1 × …".
      t.equal(
        page.text('till-open-expected'),
        A('3456000'),
        'the last close as an amount'
      );
      t.notOk(textOf(page.root).includes('×'), 'no "× 1" on the Open screen');
      await page.click('till-open-by-total');
      const total = page.where('id', 'till-open-total-input')[0];
      t.ok(total, 'by total: one field');
      t.notOk(page.where('id', 'till-open-0')[0], 'no note fields');
      fire(total, 'onInput', { target: { value: '3456000' } });
      await settle();
      t.equal(
        page.text('till-open-total'),
        A('3456000'),
        'the count is the total'
      );
      t.ok(
        page.one('till-open-difference'),
        'compared with the last close once typed'
      );
      const form = page.one('till-open');
      fire(form ?? undefined, 'onSubmit', { preventDefault() {} });
      await settle();
      t.deepEqual(
        opened[0]?.openingCount,
        [{ denomination: '3456000', count: 1 }],
        'sent as one row of the total, counted once'
      );
    } finally {
      page.unmount();
      restore();
    }
    await settle();
  });
}

test('#97 item 5: the closing count by total, at close', async (t) => {
  const restore = withWindow();
  const previews: Record<string, unknown>[] = [];
  const page = await mountPage(path.join(pages, 'TillClose.vue'), {
    route: '/till/close?session=TILL-0097',
    mocks: mocks('en', {
      view: async (_tk: string, route: string) =>
        route === 'tills' ? { tills: [till] } : { session: openSession },
      till: {
        closePreview: async (
          _tk: string,
          _s: string,
          body: Record<string, unknown>
        ) => {
          previews.push(body);
          return {
            preview: {
              expected: '3456000',
              closingTotal: '3456000',
              difference: '0',
              overShort: null,
              warnings: [],
              section: null,
            },
          };
        },
      },
    }),
  });
  try {
    t.ok(page.where('id', 'till-close-0')[0], 'by note by default');
    await page.click('till-close-by-total');
    fire(page.where('id', 'till-close-total-input')[0], 'onInput', {
      target: { value: '3456000' },
    });
    await settle();
    fire(page.one('till-close-form') ?? undefined, 'onSubmit', {
      preventDefault() {},
    });
    await settle();
    t.deepEqual(
      previews[0]?.closingCount,
      [{ denomination: '3456000', count: 1 }],
      'the closing count as one row of the total'
    );
  } finally {
    page.unmount();
    restore();
  }
  await settle();
});

const section = {
  session: 'TILL-0097',
  till: 'Sample till',
  currency: 'VND',
  cashier: 'Sample cashier',
  cashAccount: 'Cash',
  openedAt: '2026-06-10T10:00:00Z',
  closedAt: '2026-06-10T18:00:00Z',
  sales: { count: 1, total: '345000' },
  returns: { count: 0, total: '0' },
  discounts: '0',
  taxes: '0',
  loyaltyRedeemed: { points: 0, amount: '0' },
  byMethod: [
    {
      method: 'Cash',
      type: 'Cash',
      account: 'Cash',
      taken: '345000',
      refunded: '0',
    },
  ],
  openingCount: [{ denomination: '3111000', count: 1 }],
  openingTotal: '3111000',
  expectedCash: '3456000',
  closingCount: [
    { denomination: '500000', count: 6 },
    { denomination: '200000', count: 2 },
    { denomination: '50000', count: 1 },
    { denomination: '5000', count: 1 },
    { denomination: '1000', count: 1 },
  ],
  closingTotal: '3456000',
  difference: '0',
  overShort: null,
  cashOut: null,
};
for (const lang of ['en', 'vi', 'pl'] as const) {
  test(`#97 lead ${lang}: the till section (approval card, session page, close preview) reads a total as "Counted as a total"`, async (t) => {
    const restore = withWindow();
    mocks(lang, {});
    const words = {
      en: 'Counted as a total: {amount}',
      vi: 'Đếm theo tổng: {amount}',
      pl: 'Policzono jako sumę: {amount}',
    }[lang].replace('{amount}', A('3111000'));
    for (const denominations of [VND, undefined]) {
      const card = mountSfc(path.join(components, 'TillSectionCard.vue'), {
        section,
        source: 'stored',
        denominations,
      });
      try {
        await settle();
        const text = textOf(card.root).replace(/\s+/g, ' ');
        t.ok(
          text.includes(words),
          `${denominations ? 'notes given' : 'notes unknown'}: ${words}`
        );
        t.notOk(text.includes(`${A('3111000')} × 1`), 'never "3,111,000 × 1"');
        t.ok(
          text.includes(`${A('500000')} × 6`),
          'a count by note stays by note'
        );
      } finally {
        card.unmount();
      }
    }
    restore();
  });
}

test('#97 lead: the agent’s till views say how a count by total reads', (t) => {
  const doc = fs.readFileSync(
    path.resolve(__dirname, '../../agent-tools/VIEW.md'),
    'utf8'
  );
  t.ok(
    /a row whose `denomination` isn't one of the till's `denominations` is a count by total/.test(
      doc
    ),
    'VIEW.md: a row not among the till’s denominations is a count by total'
  );
  t.end();
});

// ------------------------------------------------------------ owner line
for (const lang of ['en', 'vi', 'pl'] as const) {
  test(`#97 item 6 ${lang}: the owner line shows once, with "Add a cashier"`, async (t) => {
    const restore = withWindow();
    store.clear();
    try {
      mocks(lang, {}, 'approver');
      const add = {
        en: 'Add a cashier',
        vi: 'Thêm thu ngân',
        pl: 'Dodaj kasjera',
      }[lang];
      const first = await mountPage(path.join(components, 'OwnerRunLine.vue'), {
        route: '/till',
        mocks: mocks(lang, {}, 'approver'),
      });
      t.ok(first.one('till-owner-run'), 'shown the first time');
      const link = first.one('till-owner-add-cashier');
      t.ok(link && textOf(link).includes(add), add);
      t.ok(
        allNodes(first.root).some(
          (n) =>
            n.props['data-test'] === 'till-owner-add-cashier' &&
            String(n.props.href ?? '').includes('/till/cashiers')
        ),
        'it goes to the cashiers page'
      );
      await first.click('till-owner-dismiss');
      t.notOk(first.one('till-owner-run'), 'gone once dismissed');
      first.unmount();
      const again = await mountPage(path.join(components, 'OwnerRunLine.vue'), {
        route: '/till',
        mocks: mocks(lang, {}, 'approver'),
      });
      t.notOk(again.one('till-owner-run'), 'not shown again for this company');
      again.unmount();
      const other = await mountPage(path.join(components, 'OwnerRunLine.vue'), {
        route: '/till',
        mocks: mocks(lang, {}, 'approver', 'other-co'),
      });
      t.ok(
        other.one('till-owner-run'),
        'another company: shown once for it too'
      );
      other.unmount();
      const cashier = await mountPage(
        path.join(components, 'OwnerRunLine.vue'),
        { route: '/till', mocks: mocks(lang, {}, 'cashier') }
      );
      t.notOk(cashier.one('till-owner-run'), 'a cashier never sees it');
      cashier.unmount();
    } finally {
      restore();
    }
    await settle();
  });
}

// Lead (Product/UX's #95 recheck): a named approver's till doesn't say
// "Anyone at this screen" twice: its lead is "Signed in as <name>.", and
// "Add a cashier" is the owner's alone.
for (const lang of ['en', 'vi', 'pl'] as const) {
  test(`#97 lead ${lang}: a named approver's owner line leads with "Signed in as <name>."`, async (t) => {
    const restore = withWindow();
    store.clear();
    try {
      const lead = {
        en: 'Signed in as Sample treasurer.',
        vi: 'Đăng nhập với tên Sample treasurer.',
        pl: 'Zalogowano jako Sample treasurer.',
      }[lang];
      const owner = {
        en: 'Anyone at this screen can approve.',
        vi: 'Bất kỳ ai đứng ở màn hình này đều có thể phê duyệt.',
        pl: 'Każdy przy tym ekranie może zatwierdzać.',
      }[lang];
      const m = mocks(lang, {}, 'approver');
      Object.assign(shared.session, {
        name: 'Sample treasurer',
        credential: 'APC-0001',
      });
      const named = await mountPage(path.join(components, 'OwnerRunLine.vue'), {
        route: '/till',
        mocks: m,
      });
      t.equal(named.text('till-owner-run-lead'), lead, lead);
      t.notOk(
        named.text('till-owner-run').includes(owner),
        'not "Anyone at this screen can approve" as well'
      );
      t.notOk(
        named.one('till-owner-add-cashier'),
        'no "Add a cashier": cashiers are the owner’s'
      );
      t.ok(named.one('till-owner-dismiss'), 'still shown once');
      named.unmount();
      store.clear();
      const m2 = mocks(lang, {}, 'approver');
      Object.assign(shared.session, {
        name: 'Sample owner',
        credential: 'owner',
      });
      const own = await mountPage(path.join(components, 'OwnerRunLine.vue'), {
        route: '/till',
        mocks: m2,
      });
      t.equal(
        own.text('till-owner-run-lead'),
        owner,
        'the owner keeps the bold lead'
      );
      t.ok(own.one('till-owner-add-cashier'), 'and "Add a cashier"');
      own.unmount();
    } finally {
      Object.assign(shared.session, { credential: null });
      restore();
    }
    await settle();
  });
}
