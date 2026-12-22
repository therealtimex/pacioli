/**
 * Issue 290: the loyalty pages name the sales in another currency whose points
 * differ from the program's rule. Synthetic only: no server, the API stubbed.
 */
import path from 'path';
import test from 'tape';
import { formatAmount, formatNumber } from '../src/lib/money';
import { ApiError } from '../src/lib/apiError';
import { translate } from '../src/lib/i18n';
import type { Lang } from '../src/lib/i18n';
import { forgetCompiled, mountPage, textOf, waitFor } from './sfc';
import type { TestNode } from './sfc';

const pages = path.resolve(__dirname, '../src/pages');
/** One kind of space: Polish groups digits with a no-break one. */
const spaced = (text: string) => text.replace(/\s+/g, ' ').trim();
const flat = (n: TestNode | null | undefined) => (n ? spaced(textOf(n)) : '');

function signIn(lang: Lang, credential = 'owner') {
  if (typeof navigator === 'undefined')
    Object.defineProperty(globalThis, 'navigator', {
      configurable: true,
      value: { language: 'en' },
    });
  // eslint-disable-next-line @typescript-eslint/no-var-requires
  const { session } =
    require('../src/lib/session') as typeof import('../src/lib/session');
  Object.assign(session, {
    role: 'approver',
    credential,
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
  used: 0,
  correction: null as object | null,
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
  route = '/loyalty',
  correct?: (body: object) => unknown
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
          correctLoyaltyPoints: async (_token: string, body: object) =>
            correct?.(body),
        },
        token: () => 'synthetic-token',
        handleError: (e: unknown) => String(e),
      },
    },
  });
  return m;
}
const entry = (invoice: string, more: object = {}) => ({
  ...loyalty().entries[0],
  invoice,
  ...more,
});
const customerPage = async (
  foreignSales?: object[],
  used?: number,
  entries = [entry('SINV-1001')],
  route?: string,
  correct?: (body: object) => unknown
) => {
  const m = await open(
    'CustomerLoyalty.vue',
    () => ({ customerLoyalty: { ...loyalty(foreignSales, used), entries } }),
    { party: 'Sample Buyer' },
    route,
    correct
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
      175970,
      [
        entry('SINV-1001'),
        entry('SINV-1002'),
        entry('SINV-1002', { points: -508000, takenBack: true }),
        entry('SINV-1003'),
        entry('SINV-1009'),
      ]
    );
    try {
      t.deepEqual(
        m
          .byTest('loyalty-entry')
          .map((_, i) => i)
          .map((i) => {
            const row = m.byTest('loyalty-entry')[i];
            return m
              .byTest('loyalty-entry-foreign')
              .filter((x) => flat(row).includes(flat(x)))
              .map(flat)[0];
          }),
        [
          points,
          say('left', { points: n(1016000), right: n(20) }),
          undefined,
          say('unknown'),
          undefined,
        ].map((x) => x && spaced(x)),
        'each beside what it earned'
      );
      t.deepEqual(
        m.byTest('loyalty-foreign-sale').map(flat),
        [spaced(`SINV-1004 ${amount} ${say('none', { right: n(30) })}`)],
        'one that earned none, in the notice'
      );
      const all = flat(m.one('loyalty-foreign'));
      t.ok(all.startsWith(say('title')), 'its title');
      t.ok(
        all.includes(spaced(say('why'))) &&
          all.includes(spaced(say('accountant'))) &&
          all.endsWith(say('only')),
        'why, the accountant, and only these'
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
    Array.from({ length: 27 }, (_, i) =>
      sale(i + 1, { points: 0, reason: 'EARNED_NONE' })
    )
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

test('issue 290: only these sales', async (t) => {
  signIn('en');
  const m = await customerPage(
    [sale(1), sale(9)],
    0,
    [
      ...Array.from({ length: 30 }, (_, i) => entry(`SINV-20${i + 10}`)),
      entry('SINV-1001'),
      entry('SINV-1009'),
    ],
    '/loyalty?only=foreign'
  );
  t.deepEqual(
    m.byTest('loyalty-entry').map((e) => /SINV-\d+/.exec(flat(e))![0]),
    ['SINV-1001', 'SINV-1009'],
    'without paging to them'
  );
  t.equal(flat(m.one('loyalty-foreign-only')), 'Show all entries');
  m.unmount();
  t.end();
});

test('issue 290: the owner corrects one', async (t) => {
  const correction = {
    points: -1015980,
    entries: [
      { invoice: 'SINV-1001', points: -1523970 },
      { invoice: 'SINV-1002', points: 507990 },
    ],
    lastDay: '2027-06-27',
  };
  const wrong = sale(1, { used: 100, returned: true, points: 1016000 });
  const none = sale(4, {
    points: 0,
    byRule: 720,
    reason: 'EARNED_NONE',
    correction: {
      points: 720,
      entries: [{ invoice: 'SINV-1004', points: 720 }],
      lastDay: '2020-01-01',
    },
  });
  const sent: object[] = [];
  let answer: () => unknown = () => ({
    sale: 'SINV-1001',
    left: 20,
    actionId: 'APA-0007',
  });
  const correct = (body: object) => {
    sent.push(body);
    return answer();
  };
  const page = (sales: object[]) =>
    customerPage(sales, 0, undefined, undefined, correct);
  const type = (m: Awaited<ReturnType<typeof page>>, value: string) =>
    (m.one('points-correct-reason')!.props.onInput as (e: object) => void)({
      target: { value },
    });

  signIn('en', 'APC-0001');
  const named = await page([{ ...wrong, correction }]);
  t.equal(named.byTest('loyalty-correct').length, 0, 'no named approver');
  t.ok(flat(named.one('loyalty-entry-foreign')).includes('Only the owner'));
  named.unmount();

  signIn('en');
  const nothing = await page([wrong]);
  t.ok(
    flat(nothing.one('loyalty-entry-foreign')).endsWith(
      'The points above the rule were used on posted sales and stay.'
    ),
    'and why there is no button'
  );
  t.equal(nothing.byTest('loyalty-correct').length, 0, 'nothing to correct');
  nothing.unmount();

  const shown = [{ ...wrong, correction }];
  const m = await page(shown);
  await m.click('loyalty-correct');
  t.deepEqual(m.byTest('points-correct-line').map(flat), [
    'This sale has 1,016,000 points left now. The correction is −1,015,980, and then it has 20.',
    '100 points above the rule stay: posted sales have used them.',
    'It is entered on SINV-1001, SINV-1002, so later returns and cancellations stay right.',
  ]);
  await m.click('points-correct-send');
  t.deepEqual(sent, [], 'not without a reason');
  type(m, ' counted in VND ');
  answer = () => {
    shown[0] = { ...wrong, correction: { ...correction, points: -9 } };
    throw new ApiError(409, 'CONFLICT', 'not as shown', {
      reason: 'POINTS_CHANGED',
    });
  };
  await m.click('points-correct-send');
  await waitFor(() => m.byTest('points-correct-error').length > 0);
  t.ok(
    flat(m.one('points-correct-error')).startsWith('The points have changed')
  );
  await waitFor(() =>
    flat(m.byTest('points-correct-line')[0]).includes('correction is −9,')
  );
  t.ok(
    flat(m.byTest('points-correct-line')[0]).includes('correction is −9,'),
    'the new number, the reason kept'
  );
  answer = () => ({ sale: 'SINV-1001', left: 20, actionId: 'APA-0007' });
  await m.click('points-correct-send');
  await waitFor(() => m.byTest('loyalty-corrected').length > 0);
  t.deepEqual(sent[1], {
    sale: 'SINV-1001',
    points: -9,
    approverId: 'Lan Sample',
    approverKind: 'human',
    reason: 'counted in VND',
  });
  t.ok(
    flat(m.one('loyalty-corrected')).startsWith(
      'Corrected: SINV-1001 now has 20 points left. Recorded as APA-0007.'
    )
  );
  m.unmount();

  const gone = [{ ...wrong, correction: correction as object | null }];
  const g = await page(gone);
  await g.click('loyalty-correct');
  type(g, 'counted in VND');
  answer = () => {
    gone.pop();
    throw new ApiError(409, 'CONFLICT', 'nothing', {
      reason: 'POINTS_CHANGED',
    });
  };
  await g.click('points-correct-send');
  await waitFor(() => g.byTest('loyalty-corrected').length > 0);
  t.equal(
    flat(g.one('loyalty-corrected')),
    'There is nothing to correct on SINV-1001 any more.'
  );
  g.unmount();
  answer = () => ({ sale: 'SINV-1004', left: 720, actionId: 'APA-0008' });

  sent.length = 0;
  const e = await page([none]);
  await e.click('loyalty-correct');
  t.ok(
    e
      .byTest('points-correct-line')
      .map(flat)
      .some((x) => x.endsWith('The customer can’t use them any more.')),
    'points that have expired: said first'
  );
  type(e, 'checked');
  await e.click('points-correct-send');
  t.deepEqual(sent, [], 'not before the owner says its currency was why');
  (e.one('points-correct-why')!.props.onChange as (x: object) => void)({
    target: { checked: true },
  });
  await e.click('points-correct-send');
  t.equal((sent[0] as { currencyWasWhy?: boolean }).currencyWasWhy, true);
  e.unmount();
  t.end();
});

test('issue 290: a correction among the entries', async (t) => {
  signIn('en');
  const correction = {
    sale: 'SINV-1001',
    total: -1015980,
    by: 'Lan Sample',
    reason: 'counted in VND',
  };
  const m = await customerPage([], 0, [
    entry('SINV-1001'),
    entry('SINV-1001', { points: -1523970, correction }),
    entry('SINV-1002', { points: 507990, correction }),
    entry('SINV-1003', {
      points: -9,
      correction: { ...correction, total: -9 },
    }),
  ]);
  t.deepEqual(m.byTest('loyalty-entry-state').map(flat), [
    'Redeemable',
    'Correction',
    'Correction',
    'Correction',
  ]);
  t.deepEqual(m.byTest('loyalty-entry-correction').map(flat), [
    'Correction of SINV-1001, part of one correction: −1,015,980 in all',
    'Correction of SINV-1002, part of one correction: −1,015,980 in all',
  ]);
  m.unmount();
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
