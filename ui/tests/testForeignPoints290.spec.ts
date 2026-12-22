/**
 * Issue 290: the loyalty pages name the sales in another currency whose points
 * differ from the program's rule. Synthetic only: no server, the API stubbed.
 */
import path from 'path';
import test from 'tape';
import { formatAmount, formatNumber } from '../src/lib/money';
import { translate } from '../src/lib/i18n';
import type { Lang } from '../src/lib/i18n';
import { forgetCompiled, mountPage, textOf, waitFor } from './sfc';
import type { TestNode } from './sfc';

const pages = path.resolve(__dirname, '../src/pages');
/** One kind of space: Polish groups digits with a no-break one. */
const spaced = (text: string) => text.replace(/\s+/g, ' ').trim();
const flat = (n: TestNode | null | undefined) => (n ? spaced(textOf(n)) : '');

function signIn(lang: Lang) {
  if (typeof navigator === 'undefined')
    Object.defineProperty(globalThis, 'navigator', {
      configurable: true,
      value: { language: 'en' },
    });
  // eslint-disable-next-line @typescript-eslint/no-var-requires
  const { session } =
    require('../src/lib/session') as typeof import('../src/lib/session');
  Object.assign(session, {
    role: 'owner',
    name: 'Lan Sample',
    cashier: null,
    lang,
    companyView: null,
    company: { id: 'sample', name: 'Sample Roasters', currency: 'USD' },
  });
}

const sale = (n: number, more: object = {}) => ({
  party: 'Sample Buyer',
  invoice: `SINV-10${String(n).padStart(2, '0')}`,
  currency: 'VND',
  total: '762000.00',
  booksTotal: '30.00',
  points: 1524000,
  byRule: 30,
  difference: 1523970,
  ...more,
});
const program = {
  name: 'Sample Club',
  enabled: true,
  fromDate: '2026-01-01',
  toDate: '2026-12-31',
  tiers: [{ name: 'Base', pointsPerUnit: 1, minimumSpent: '0.00' }],
  pointValue: '0.01',
  expiryDays: 0,
  expenseAccount: 'Sample expense',
  maximumUse: null,
  used: 0,
  customers: 1,
};
const loyalty = (foreignSales?: object[], foreignUsed = 0) => ({
  party: 'Sample Buyer',
  program: 'Sample Club',
  points: 1524000,
  asOf: '2026-12-22',
  redeemable: 1524000,
  uncovered: [],
  ...(foreignSales ? { foreignSales, foreignUsed } : {}),
  entries: [
    {
      invoice: 'SINV-1001',
      date: '2026-09-01',
      points: 1524000,
      program: 'Sample Club',
      tier: 'Base',
      expiryDate: null,
      lastDay: null,
      redeemable: true,
      invoiceTotal: '30.00',
      invoiceOwnTotal: { currency: 'VND', total: '762000.00' },
    },
  ],
});

async function open(
  file: string,
  answer: (view: string) => unknown,
  props: Record<string, unknown> = {},
  route = '/loyalty'
) {
  const m = await mountPage(path.join(pages, file), {
    route,
    props,
    mocks: {
      'lib/useApi': {
        api: {
          view: async (_token: string, view: string) => {
            if (view === 'loyalty-programs')
              return { loyaltyPrograms: { loyaltyPrograms: [program] } };
            return answer(view);
          },
        },
        token: () => 'synthetic-token',
        handleError: (e: unknown) => String(e),
      },
    },
  });
  return m;
}
const customerPage = async (foreignSales?: object[], used?: number) => {
  const m = await open(
    'CustomerLoyalty.vue',
    () => ({ customerLoyalty: loyalty(foreignSales, used) }),
    { party: 'Sample Buyer' }
  );
  await waitFor(() => m.byTest('loyalty-entry').length > 0);
  return m;
};

test('issue 290: setup', (t) => {
  forgetCompiled();
  t.end();
});

test('issue 290: a customer’s sales with other points than the rule’s', async (t) => {
  for (const lang of ['en', 'vi', 'pl'] as Lang[]) {
    signIn(lang);
    const say = (k: string, p?: Record<string, string | number>) =>
      translate(lang, `loyalty.foreign.${k}`, p);
    const n = (v: number) => formatNumber(v, lang);
    const amount = say('amount', {
      total: `${formatAmount('762000.00', 0, lang)} VND`,
      books: `${formatAmount('30.00', 2, lang)} USD`,
    });
    const points = say('points', { points: n(1524000), right: n(30) });
    const m = await customerPage(
      [
        sale(1),
        sale(2, { returned: true, points: 1016000, byRule: 20 }),
        sale(3, { byRule: null, reason: 'PROGRAM_CHANGED' }),
        sale(4, { points: 0, byRule: 30, reason: 'EARNED_NONE' }),
      ],
      175970
    );
    try {
      t.deepEqual(
        m.byTest('loyalty-foreign-sale').map(flat),
        [
          `SINV-1001 ${amount} ${points}`,
          `SINV-1002 ${amount} ${say('left', {
            points: n(1016000),
            right: n(20),
          })}`,
          `SINV-1003 ${amount} ${say('unknown')}`,
          `SINV-1004 ${amount} ${say('none', { right: n(30) })}`,
        ].map(spaced)
      );
      const all = flat(m.one('loyalty-foreign'));
      t.ok(all.startsWith(say('title')), 'its title');
      t.ok(
        all.endsWith(spaced(say('why') + say('accountant'))),
        'why, and the accountant, once'
      );
      t.equal(
        flat(m.one('loyalty-foreign-used')),
        spaced(say('used', { count: n(175970) })),
        'how many are used, once for the customer'
      );
      t.equal(
        flat(m.one('loyalty-entry-own-total')),
        spaced(`${formatAmount('762000.00', 0, lang)} VND`),
        'the entry shows its own total too'
      );
    } finally {
      m.unmount();
    }
  }
  t.end();
});

test('issue 290: many of them, and none', async (t) => {
  signIn('en');
  const m = await customerPage(
    Array.from({ length: 27 }, (_, i) => sale(i + 1))
  );
  try {
    t.equal(m.byTest('loyalty-foreign-sale').length, 5);
    t.equal(m.byTest('loyalty-foreign-used').length, 0, 'none used');
    t.equal(flat(m.one('loyalty-foreign-more')), 'Show more (22 not shown)');
    await m.click('loyalty-foreign-more');
    t.equal(m.byTest('loyalty-foreign-sale').length, 25, 'twenty more');
    await m.click('loyalty-foreign-more');
    t.equal(m.byTest('loyalty-foreign-sale').length, 27, 'and the last two');
    t.equal(m.byTest('loyalty-foreign-more').length, 0);
  } finally {
    m.unmount();
  }
  for (const none of [[], undefined]) {
    const p = await customerPage(none);
    t.equal(p.byTest('loyalty-foreign').length, 0, 'nothing to say');
    p.unmount();
  }
  t.end();
});

test('issue 290: the programs page names the customers', async (t) => {
  signIn('en');
  const customer = { tooMany: 1523970, tooFew: 0, used: 0 };
  const of = (names: string[]) => ({
    foreignSalePoints: {
      count: names.length,
      sales: [],
      customers: names.map((party) => ({ party, ...customer })),
    },
  });
  const m = await open('Loyalty.vue', () => of(['Buyer A', 'Buyer B']));
  try {
    await waitFor(() => m.byTest('loyalty-foreign-customers').length > 0);
    t.equal(
      flat(m.one('loyalty-foreign-customers')),
      [
        translate('en', 'loyalty.foreign.title'),
        'Buyer A',
        'Buyer B',
        '2 customers',
        `${translate('en', 'loyalty.foreign.open')} ${translate(
          'en',
          'loyalty.foreign.why'
        )}`,
      ].join('')
    );
    t.equal(flat(m.one('loyalty-basis')), translate('en', 'loyalty.basis'));
  } finally {
    m.unmount();
  }
  const names = Array.from({ length: 12 }, (_, i) => `Buyer ${i + 1}`);
  const links = async (page: number) => {
    const many = await open(
      'Loyalty.vue',
      () => of([...names].reverse()),
      {},
      `/loyalty?page=${page}`
    );
    await waitFor(() => many.byTest('loyalty-foreign-customers').length > 0);
    const all = flat(many.one('loyalty-foreign-customers'));
    t.equal(many.byTest('pager-nav').length, 1, `${page}: a way to the others`);
    many.unmount();
    return all;
  };
  const shown = (from: number, to: number) =>
    `${names.slice(from, to).join('')}12 customers`;
  t.ok((await links(1)).includes(shown(0, 5)), 'five a page');
  t.ok((await links(2)).includes(shown(5, 10)), 'the next five');
  t.ok((await links(3)).includes(shown(10, 12)), 'each is reachable');
  const none = await open('Loyalty.vue', () => of([]));
  await waitFor(() => none.byTest('loyalty-program').length > 0);
  t.equal(none.byTest('loyalty-foreign-customers').length, 0);
  none.unmount();
  const failed = await open('Loyalty.vue', () => {
    throw new Error('no answer');
  });
  await waitFor(() => failed.byTest('loyalty-foreign-failed').length > 0);
  t.equal(failed.byTest('loyalty-program').length, 1, 'the programs stay');
  failed.unmount();
  t.end();
});
