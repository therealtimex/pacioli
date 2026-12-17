/**
 * Task vn12 piece 7 (issues 112, 116): on an owner's Home the income,
 * expenses and net profit cards say this month's figure and open the
 * owner's own book, with Profit and loss under them; every other company's
 * Home is as it was. Rendered (#58 style), synthetic data only.
 */
import path from 'path';
import test from 'tape';
import { ownerBooks } from '../src/lib/ownerBooks';
import { allNodes, mountPage, settle, textOf } from './sfc';
import type { TestNode } from './sfc';

const root = path.resolve(__dirname, '..', '..');
const charts = path.join(root, 'ui/src/components/HomeCharts.vue');
const flat = (n: TestNode | null | undefined) =>
  n ? textOf(n).replace(/\s+/g, ' ').trim() : '';
const book = (id: string, kind: string, kept: boolean) => ({
  id,
  applies: true,
  kept,
  reads: { kind } as never,
});
const MICRO = (...kept: string[]) =>
  [
    ['VN-S1-DNSN', 'revenue'],
    ['VN-S2a-DNSN', 'revenue'],
    ['VN-S2b-DNSN', 'costs'],
    ['VN-S2c-DNSN', 'stock'],
    ['VN-S3a-DNSN', 'revenue'],
  ].map(([id, kind]) => book(id, kind, kept.includes(id)));

const pl = {
  fromDate: '2026-01-01',
  toDate: '2026-02-28',
  periodicity: 'monthly',
  currency: 'VND',
  periods: [
    { label: '2026-01', fromDate: '2026-01-01', toDate: '2026-01-31' },
    { label: '2026-02', fromDate: '2026-02-01', toDate: '2026-02-28' },
  ],
  comparative: null,
  income: { accounts: [], total: { amounts: ['700', '300'], total: '1000' } },
  expense: { accounts: [], total: { amounts: ['150', '350'], total: '500' } },
  netProfit: { amounts: ['550', '-50'], total: '500' },
};

async function home(
  type: string,
  answer: unknown,
  role: 'approver' | 'viewer' = 'approver'
) {
  const ses = await import('../src/lib/session');
  ses.signIn('approver-sample', 'Sample Owner');
  ses.session.lang = 'en';
  ses.session.role = role;
  ses.session.company = {
    id: 'sample',
    name: 'Sample (sample)',
    currency: 'VND',
  } as never;
  ses.session.companyView = {
    companyName: 'Sample (sample)',
    currency: 'VND',
    currencyDecimals: 0,
    country: 'Vietnam',
    organizationType: type,
  } as never;
  const asked: string[] = [];
  const api = await import('../src/lib/api');
  const page = await mountPage(charts, {
    route: '/',
    props: {
      fiscalYearStart: '2000-01-01',
      fiscalYearEnd: '2999-12-31',
      currency: 'VND',
      bankAccounts: [],
      cash: { amount: '90', accounts: 1 },
    },
    mocks: {
      'lib/useApi': {
        token: () => 'approver-sample',
        handleError: (e: unknown) => String(e),
        api: {
          ...(api as object),
          view: async (_t: string, route: string) => {
            asked.push(route);
            if (route === 'profit-and-loss') return { profitAndLoss: pl };
            if (answer instanceof Error) throw answer;
            return { accountingBooks: { books: answer } };
          },
        },
      },
    },
  });
  await settle();
  const cards = page.byTest('figure').map((c) => {
    const a = allNodes(c).find((n) => n.tag === 'a');
    const month = allNodes(c).find(
      (n) => n.props['data-test'] === 'figure-month'
    );
    return [
      String(c.props['data-figure']),
      flat(month),
      a ? `${flat(a)} ${String(a.props.href)}` : '',
    ];
  });
  const line = flat(page.byTest('figures-books')[0]);
  page.unmount();
  return { cards, line, asked: asked.includes('accounting-books') };
}

test('vn12 piece 7: the owner’s book a figure leads to: revenue and expenses when kept, else the revenue book for income only', (t) => {
  t.deepEqual(
    [
      ownerBooks(MICRO('VN-S1-DNSN')),
      ownerBooks(MICRO('VN-S2a-DNSN', 'VN-S2b-DNSN', 'VN-S2c-DNSN')),
      ownerBooks(MICRO('VN-S3a-DNSN')),
      ownerBooks(MICRO('VN-S2b-DNSN', 'VN-S2c-DNSN')),
      ownerBooks(MICRO()),
      ownerBooks([{ ...book('VN-S2b-DNSN', 'costs', true), applies: false }]),
    ],
    [
      { income: 'VN-S1-DNSN', expense: null },
      { income: 'VN-S2b-DNSN', expense: 'VN-S2b-DNSN' },
      { income: 'VN-S3a-DNSN', expense: null },
      { income: 'VN-S2b-DNSN', expense: 'VN-S2b-DNSN' },
      { income: null, expense: null },
      { income: null, expense: null },
    ]
  );
  t.end();
});

test('vn12 piece 7: this month beside the year on three cards, each with its book; none on cash', async (t) => {
  const four = await home('micro', MICRO('VN-S2b-DNSN'));
  const to = 'Open S2b-DNSN /books?book=VN-S2b-DNSN';
  t.deepEqual(four.cards, [
    ['income', 'This month: 300 VND', to],
    ['expense', 'This month: 350 VND', to],
    ['net', 'This month: −50 VND', to],
    ['cash', '', ''],
  ]);
  t.ok(/can differ/.test(four.line), 'the book’s total can differ');
  t.ok(/Profit and loss/.test(four.line), 'and Profit and loss is there');
  t.end();
});

test('vn12 piece 7: no book of expenses: income alone has a link, one line says so', async (t) => {
  const one = await home('micro', MICRO('VN-S1-DNSN'));
  t.deepEqual(
    one.cards.map((c) => c[2]),
    ['Open S1-DNSN /books?book=VN-S1-DNSN', '', '', '']
  );
  t.ok(/no book of expenses/.test(one.line));
  const land = await home('landlord', []);
  t.equal(land.cards[0][2].split(' ').pop(), '/landlord', 'a landlord’s page');
  t.equal(land.asked, false, 'a landlord’s books aren’t asked for');
  t.equal(
    land.line,
    'See what’s in these figures in Profit and loss',
    'nothing is said of a landlord’s books: no rule here tells which'
  );
  t.end();
});

test('vn12 piece 7: no tax status or tax group set: no word that a book isn’t kept, only Profit and loss', async (t) => {
  const HKD = [
    book('VN-S1a-HKD', 'revenue', false),
    book('VN-S2a-HKD', 'revenue', false),
    book('VN-S2c-HKD', 'costs', false),
  ];
  for (const [type, books] of [
    ['household', HKD],
    ['micro', MICRO()],
  ] as const) {
    const h = await home(type, books);
    t.deepEqual(
      [h.cards.map((c) => c[2]).join(''), h.line],
      ['', 'See what’s in these figures in Profit and loss'],
      `${type}: no book opened, none said not to be kept`
    );
    t.equal(h.cards[0][1], 'This month: 300 VND', `${type}: the month stays`);
  }
  const set = await home('household', [
    { ...HKD[0], kept: true },
    HKD[1],
    HKD[2],
  ]);
  t.ok(
    /no book of expenses/.test(set.line),
    'said once a status keeps S1a-HKD'
  );
  t.end();
});

test('vn12 piece 7: the books’ read failing leaves the figures and no line; a viewer and another type see Home as before', async (t) => {
  const failed = await home('micro', new Error('down'));
  t.deepEqual(
    [failed.cards[0][1], failed.cards[0][2], failed.line],
    ['This month: 300 VND', '', '']
  );
  for (const [type, role] of [
    ['tt133', 'approver'],
    ['cooperative', 'approver'],
    ['micro', 'viewer'],
  ] as const) {
    const h = await home(type, MICRO('VN-S2b-DNSN'), role);
    t.deepEqual(
      [
        h.cards
          .map((c) => [c[1], c[2]])
          .flat()
          .join(''),
        h.line,
        h.asked,
      ],
      ['', '', false],
      `${type} ${role}: as before`
    );
  }
  t.end();
});
