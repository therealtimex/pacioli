/**
 * Issue 239 round 4: the drivers page (/why), the cash flow page's "From
 * profit to cash" tab, the profit and loss's Change column and the
 * budget's variance links, against the views' real answers
 * (ui/tests/fixtures/view/why239-*.json, pinned by
 * agent-tools/tests/testExplainChange239.spec.ts on its company B).
 *
 * Product/UX's answer to the sketch: the sentence in the page's language,
 * built from the answer (the tool's own en and vi word for word, Polish
 * with no English); every narrowing an address, Back to the statement it
 * came from; five drivers, the rest in place, past twenty a count and the
 * CSV; "show the drivers anyway"; nothing moved said; bars on steps only;
 * the B03 link only in Vietnam; Change only with Compare on.
 */
import fs from 'fs';
import path from 'path';
import test from 'tape';
import { translate } from '../src/lib/i18n';
import {
  allNodes,
  forgetCompiled,
  mountPage,
  settle,
  textOf,
  waitFor,
} from './sfc';
import type { TestNode } from './sfc';
import { globalsNow, takeBack } from './takeBack';
import type { GlobalsBefore } from './takeBack';
import * as focusHeading from '../src/lib/focusHeading';
import {
  barWidth,
  bridgeSentence,
  changeOf,
  changeSentence,
  plSubject,
  ruleSentence,
  whyBack,
} from '../src/lib/why';
import { redirectFor, VIEWER_PAGES } from '../src/lib/credentials';
import { amt, day } from '../src/lib/format';

const pages = path.resolve(__dirname, '../src/pages');
const WHY = path.join(pages, 'Why.vue');
const CF = path.join(pages, 'CashFlow.vue');
const PL = path.join(pages, 'ProfitAndLoss.vue');
const BUDGETS = path.join(pages, 'Budgets.vue');
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;
const fixture = (file: string): Any =>
  JSON.parse(
    fs.readFileSync(path.join(__dirname, 'fixtures/view', file), 'utf8')
  );
const PARTY = () => fixture('why239-revenue-party.json');
const ITEM = () => fixture('why239-revenue-item.json');
const OPEX = () => fixture('why239-opex.json');
const BRIDGE = () => fixture('why239-bridge.json');
const PL_COMPARE = () => fixture('why239-pl-compare.json');
const PL_MONTHLY = () => fixture('why239-pl-compare-monthly.json');
const OPEX_BUDGET = () => fixture('why239-opex-budget.json');
const flat = (n: TestNode | null | undefined) =>
  n ? textOf(n).replace(/\s+/g, ' ').trim() : '';
const hrefOf = (n: TestNode | null | undefined) =>
  decodeURIComponent(String(n?.props?.href ?? '').replace(/\+/g, ' '));
/** A link's query, read from its raw href (`back` stays one value). */
const rawOf = (n: TestNode | null | undefined) => String(n?.props?.href ?? '');
const query = (href: string) =>
  Object.fromEntries(new URLSearchParams(href.split('?')[1] ?? ''));
/** Page text collapses spaces (a no-break space too). */
const spaced = (s: string) => s.replace(/\s+/g, ' ').trim();

let session: typeof import('../src/lib/session') | null = null;
let before: GlobalsBefore | null = null;
function signIn(lang: 'en' | 'vi' | 'pl', role = 'owner') {
  if (!session) {
    before = globalsNow();
    if (typeof navigator === 'undefined')
      Object.defineProperty(globalThis, 'navigator', {
        configurable: true,
        value: { language: 'en' },
      });
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    session =
      require('../src/lib/session') as typeof import('../src/lib/session');
    before.lang = session.session.lang;
  }
  Object.assign(session.session, {
    role,
    name: 'Lan Sample',
    cashier: null,
    lang,
    companyView: null,
    company: { id: 'b', name: 'B Wholesale (synthetic)', currency: 'USD' },
  });
}

function stubApi(
  answer: (view: string, q: Record<string, unknown>) => unknown
) {
  const calls: [string, Record<string, unknown>][] = [];
  const api = new Proxy(
    {},
    {
      get: (_t, name) => {
        if (name === 'then') return undefined;
        return (...args: unknown[]) => {
          const view = String(args[1] ?? '');
          const q = (args[2] ?? {}) as Record<string, unknown>;
          calls.push([view, JSON.parse(JSON.stringify(q))]);
          if (view === 'dimensions')
            return Promise.resolve({ costCenters: [], projects: [] });
          const a = answer(view, q);
          return a === undefined
            ? Promise.reject(new Error(`unexpected view ${view}`))
            : Promise.resolve(a);
        };
      },
    }
  );
  return { api, calls };
}
const mocks = (api: object) => ({
  'lib/useApi': {
    api,
    token: () => 'synthetic-token',
    handleError: (e: unknown) => String(e),
  },
  'lib/focusHeading': {
    ...focusHeading,
    focusAfter: async () => true,
    focusAfterIfStill: async () => true,
  },
});
/** A Select changed as a browser would: its change event. */
function choose(n: TestNode | null, value: string) {
  const onChange = n?.props.onChange;
  for (const f of Array.isArray(onChange) ? onChange : [onChange])
    if (typeof f === 'function')
      (f as (e: unknown) => unknown)({ target: { value } });
}

test('setup: the pages compile afresh, bound to the stand-ins', (t) => {
  forgetCompiled();
  t.end();
});

/* -------------------------------------------------------- the words */

/**
 * The tool's vi says "so với tháng trước" (the previous month); the page
 * names the month in every language (en "on October", vi "so với tháng
 * 10", pl "względem października"), as the en always did.
 */
const monthNamed = (vi: string) =>
  vi.replace('so với tháng trước', 'so với tháng 10');

test('issue 239 r4: the sentences are the tools’ own, word for word, in en and vi (the month named)', (t) => {
  for (const [file, a] of [
    ['party', PARTY()],
    ['item', ITEM()],
    ['opex', OPEX()],
  ] as const) {
    const c = a.change;
    t.equal(changeSentence(c, 'en'), c.sentence.en, `${file}: en`);
    t.equal(changeSentence(c, 'vi'), monthNamed(c.sentence.vi), `${file}: vi`);
    t.equal(
      ruleSentence(c, 'en'),
      c.worthExplaining.sentence.en,
      `${file}: the rule, en`
    );
    t.equal(
      ruleSentence(c, 'vi'),
      c.worthExplaining.sentence.vi,
      `${file}: the rule, vi`
    );
  }
  const b = BRIDGE().cashBridge;
  t.equal(bridgeSentence(b, 'en'), b.sentence.en, 'the bridge: en');
  t.equal(bridgeSentence(b, 'vi'), b.sentence.vi, 'the bridge: vi');
  const english =
    /\b(rose|fell|favourable|the rest|from more sold|Profit was|customers owe|stock fell|on October)\b/;
  t.deepEqual(
    [
      changeSentence(PARTY().change, 'pl'),
      changeSentence(ITEM().change, 'pl'),
      changeSentence(OPEX().change, 'pl'),
      bridgeSentence(b, 'pl'),
    ].filter((s) => english.test(s)),
    [],
    'Polish: no English word (S3-2)'
  );
  t.equal(
    changeSentence(ITEM().change, 'pl'),
    'Przychody: wzrost o 6500 (22,4%, korzystnie) względem października: Gift box (nowe) 4500; Beans bag +3100 (2000 z większej sprzedaży, 1100 z wyższej ceny); Cold brew case −1500 (1500 z mniejszej sprzedaży); reszta +400.',
    'the item sentence in Polish, with its marks (6500 ungrouped, 22,4%) and the month named'
  );
  t.end();
});

test('verifier v54 S4-2: a comparison that starts mid-month is the previous period, not a month named', (t) => {
  const c = PARTY().change;
  const whole = changeSentence(c, 'en');
  t.ok(whole.includes('on October'), 'October 1–31: the month named');
  c.against = { ...c.against, fromDate: '2026-10-05', toDate: '2026-10-31' };
  const mid = changeSentence(c, 'en');
  t.deepEqual(
    [
      mid.includes(translate('en', 'why.against.previousPeriod')),
      mid.includes('October'),
    ],
    [true, false],
    'October 5–31: "on the previous period"'
  );
  c.against = { ...c.against, fromDate: '2026-10-01', toDate: '2026-10-30' };
  t.notOk(
    changeSentence(c, 'en').includes('October'),
    'October 1–30: not a whole month either'
  );
  t.end();
});

test('issue 239 r4: lib/why on its own: bars, the change, a P&L row’s subject, the way back', (t) => {
  const steps = BRIDGE().cashBridge.steps;
  t.deepEqual(
    steps.map((s: Any) => barWidth(s.amount, steps)),
    ['100%', '57.4%', '23.8%', '0%'],
    'a share of the largest step (35,500): 20,400 and 8,450, the subtotal 0'
  );
  t.equal(
    barWidth('5', [{ kind: 'subtotal', amount: '9' } as Any]),
    '0%',
    'no step: no bar'
  );
  t.deepEqual(
    [
      changeOf('35100.00', '29000.00'),
      changeOf('', '120'),
      changeOf('', ''),
      changeOf('0.1', '0.3'),
    ],
    ['6100.00', '-120.00', null, '-0.20'],
    'current − comparative, exact; a missing side is 0; neither is none'
  );
  t.deepEqual(
    [
      plSubject({ kind: 'net', label: 'pl.netProfit' }),
      plSubject({ kind: 'total', label: 'pl.totalIncome' }),
      plSubject({ kind: 'total', label: 'pl.totalExpense' }),
      plSubject({ kind: 'total', label: 'pl.other' }),
      plSubject({ kind: 'account', label: 'Sales', account: 'Sales' }),
    ],
    ['netProfit', 'totalIncome', 'totalExpense', null, 'Sales'],
    'the net row, the two totals, an account; any other total none'
  );
  t.deepEqual(
    [
      whyBack({ via: 'pl', back: 'from=2026-11-01&compare=previousPeriod' }).to,
      whyBack({ via: 'elsewhere', back: 'x=1' }).to,
      whyBack({}).via,
    ],
    [
      { path: '/pl', query: { from: '2026-11-01', compare: 'previousPeriod' } },
      { path: '/reports', query: {} },
      null,
    ],
    'back to the statement with its query; an unknown origin is Reports'
  );
  t.end();
});

/* ------------------------------------------------------ the drivers page */

const FROM_PL =
  '/why?subject=totalIncome&from=2026-11-01&to=2026-11-30&dimension=party&via=pl&back=' +
  encodeURIComponent('from=2026-11-01&to=2026-11-30&compare=previousPeriod');

for (const lang of ['en', 'vi', 'pl'] as const) {
  test(`issue 239 r4: why revenue changed, by customer, in ${lang}`, async (t) => {
    signIn(lang);
    const tr = (k: string, p: Record<string, string | number> = {}) =>
      translate(lang, k, p);
    const a = PARTY();
    const { api, calls } = stubApi((v) => (v === 'why' ? a : undefined));
    const m = await mountPage(WHY, { route: FROM_PL, mocks: mocks(api) });
    try {
      await waitFor(() => m.byTest('why-driver').length > 0);
      t.deepEqual(
        calls[0],
        [
          'why',
          {
            subject: 'totalIncome',
            from: '2026-11-01',
            to: '2026-11-30',
            dimension: 'party',
            top: '20',
          },
        ],
        'the address is the question; twenty read, five shown'
      );
      t.equal(
        flat(allNodes(m.root).find((n) => n.tag === 'h1')),
        tr('why.title', { subject: tr('why.subject.totalIncome') }),
        'the title names the figure'
      );
      t.equal(
        m.text('why-sentence'),
        spaced(
          lang === 'pl'
            ? changeSentence(a.change, 'pl')
            : lang === 'vi'
            ? monthNamed(a.change.sentence.vi)
            : a.change.sentence[lang]
        ),
        'the sentence in the page’s language'
      );
      t.deepEqual(
        [
          flat(m.one('page-back')).includes(tr('pl.title')),
          hrefOf(m.one('page-back')),
        ],
        [true, '/pl?from=2026-11-01&to=2026-11-30&compare=previousPeriod'],
        'Back: to the profit and loss, its period and Compare'
      );
      t.deepEqual(
        m.byTest('why-crumb').map((n) => flat(n).replace(/^›\s*/, '')),
        [tr('why.subject.totalIncome'), tr('why.dimension.party')],
        'the trail: Revenue › customer or supplier'
      );
      t.deepEqual(
        m.byTest('why-driver').map((n) => n.props['data-key']),
        ['T', 'Q', 'P', 'S', ''],
        'five drivers at first, the largest change first (no party last of them)'
      );
      t.equal(
        m.text('why-rest'),
        tr('why.rest', { count: 1 }),
        'the rest: one more'
      );
      await m.click('why-rest');
      t.deepEqual(
        [
          m.byTest('why-driver').length,
          m.one('why-rest')?.props['aria-expanded'],
        ],
        [6, true],
        'it opens in place'
      );
      t.equal(
        m.text('why-rest'),
        tr('why.restLess'),
        'open, its words say it closes (Product/UX S4-4)'
      );
      t.deepEqual(
        [
          String(m.one('why-table')?.props.class).split(' '),
          String(m.one('why-frame')?.props.class).includes('box-hug'),
        ],
        [['tbl', 'tbl-cards', 'tbl-cards-wide', 'w-full'], true],
        'cards below 640 px, the 560 panel included (S2-1); the box hugs the table (S3-1)'
      );
      const noParty = m
        .byTest('why-driver')
        .find((n) => n.props['data-key'] === '')!;
      t.ok(
        allNodes(noParty)
          .filter((n) => n.tag === 'td' && flat(n) === '')
          .every((n) => String(n.props.class).split(' ').includes('cell-none')),
        'an empty cell is no label in a card (S4-3)'
      );
      const narrow = m.byTest('why-narrow');
      t.deepEqual(
        query(rawOf(narrow[0])),
        {
          subject: 'totalIncome',
          from: '2026-11-01',
          to: '2026-11-30',
          via: 'pl',
          back: 'from=2026-11-01&to=2026-11-30&compare=previousPeriod',
          party: 'T',
          dimension: 'document',
        },
        '▸ a customer: their documents, the way back kept'
      );
      t.equal(narrow.length, 5, 'no party has nothing to narrow to');
      t.equal(
        narrow[0].props['aria-label'],
        tr('why.narrow', { label: 'T' }),
        'its name says where it goes'
      );
      t.equal(
        m.text('why-ups-downs'),
        tr('why.upsDowns', {
          ups: amt(a.change.ups),
          downs: amt(a.change.downs),
        }),
        'over every driver: the ups and the downs'
      );
    } finally {
      m.unmount();
    }
  });
}

test('issue 239 r4: Split by is the view’s dimensions; a choice is the address', async (t) => {
  signIn('en');
  const a = PARTY();
  const { api } = stubApi((v) => (v === 'why' ? a : undefined));
  const m = await mountPage(WHY, { route: FROM_PL, mocks: mocks(api) });
  try {
    await waitFor(() => !!m.one('why-split'));
    t.deepEqual(
      allNodes(m.one('why-split')!)
        .filter((n) => n.tag === 'option')
        .map((n) => n.props.value),
      ['account', 'party', 'document', 'item'],
      'what revenue can be split by'
    );
    choose(m.one('why-split'), 'item');
    await waitFor(() => m.route().query.dimension === 'item');
    t.equal(m.route().query.via, 'pl', 'the way back kept');
    choose(m.one('why-split'), 'account');
    await waitFor(() => m.route().query.dimension === undefined);
    t.pass('account is the default: no dimension in the address');
  } finally {
    m.unmount();
  }
});

test('issue 239 r4: by product: Volume and Price, the totals, new in words, the convention once', async (t) => {
  signIn('en');
  const a = ITEM();
  const { api } = stubApi((v) => (v === 'why' ? a : undefined));
  const m = await mountPage(WHY, {
    route:
      '/why?subject=totalIncome&from=2026-11-01&to=2026-11-30&dimension=item',
    mocks: mocks(api),
  });
  try {
    await waitFor(() => !!m.one('why-pv-total'));
    const heads = allNodes(m.one('why-table')!)
      .filter((n) => n.tag === 'th')
      .map(flat);
    t.deepEqual(
      heads.slice(-2),
      ['Volume', 'Price'],
      'two more columns on revenue by product'
    );
    const beans = m
      .byTest('why-driver')
      .find((n) => n.props['data-key'] === 'Beans bag')!;
    t.deepEqual(
      allNodes(beans)
        .filter((n) => n.tag === 'td')
        .slice(-2)
        .map(flat),
      ['2,000.00', '1,100.00'],
      'Beans bag: 2,000 from volume, 1,100 from price'
    );
    t.ok(
      m.text('why-pv-new').includes('4,500.00'),
      'new products in words: 4,500'
    );
    t.equal(m.byTest('why-pv-gone').length, 0, 'nothing gone: no line');
    const gift = m
      .byTest('why-driver')
      .find((n) => n.props['data-key'] === 'Gift box')!;
    t.deepEqual(
      ['why-volume', 'why-price'].map((k) => {
        const td = allNodes(gift).find((n) => n.props['data-test'] === k)!;
        return [flat(td), String(td.props.class).includes('cell-none')];
      }),
      [
        ['', true],
        ['', true],
      ],
      'a new product: no volume or price, all of it is new (Product/UX S4-2)'
    );
    t.ok(
      String(
        allNodes(m.one('why-pv-total')!).find((n) => n.tag === 'dl')?.props
          .class
      ).includes('grid-cols-2'),
      'the totals: each figure beside its label (S4-1)'
    );
    t.equal(m.byTest('why-pv-note').length, 1, 'the convention once');
    t.ok(
      m
        .byTest('why-driver')
        .some((n) => flat(n).includes('not from item lines')),
      'the remainder in words'
    );
  } finally {
    m.unmount();
  }
});

test('issue 239 r4: not worth explaining: the sentence; the drivers on asking', async (t) => {
  signIn('en');
  const a = OPEX();
  const { api } = stubApi((v) => (v === 'why' ? a : undefined));
  const m = await mountPage(WHY, {
    route: `/why?subject=${encodeURIComponent(
      'Operating Expenses (synthetic)'
    )}&from=2026-11-01&to=2026-11-30`,
    mocks: mocks(api),
  });
  try {
    await waitFor(() => !!m.one('why-not-worth'));
    t.deepEqual(
      [m.text('why-sentence'), m.byTest('why-drivers-heading').length],
      [a.change.sentence.en, 0],
      'the sentence alone'
    );
    t.ok(
      m.text('why-rule').includes(a.change.worthExplaining.sentence.en),
      'the rule, behind ⓘ'
    );
    await m.click('why-not-worth');
    t.deepEqual(
      [
        m.byTest('why-drivers-heading').length,
        m.byTest('why-not-worth').length,
        m.byTest('why-driver').length > 0,
      ],
      [1, 0, true],
      'Show the drivers anyway: the drivers, under their heading'
    );
    t.deepEqual(
      m.byTest('why-split').length
        ? allNodes(m.one('why-split')!)
            .filter((n) => n.tag === 'option')
            .map((n) => n.props.value)
        : [],
      ['account', 'party', 'costCenter', 'document', 'item'],
      'operating expenses split by cost centre too'
    );
  } finally {
    m.unmount();
  }
});

test('issue 239 r4: nothing moved: its own line and a status', async (t) => {
  signIn('en');
  const a = PARTY();
  a.change.drivers = [];
  a.change.rest = { amount: '0.00', count: 0, ups: '0.00', downs: '0.00' };
  const { api } = stubApi((v) => (v === 'why' ? a : undefined));
  const m = await mountPage(WHY, {
    route:
      '/why?subject=totalIncome&from=2026-11-01&to=2026-11-30&party=Z&dimension=document',
    mocks: mocks(api),
  });
  try {
    await waitFor(() => !!m.one('why-empty'));
    t.deepEqual(
      [
        m.text('why-empty'),
        m.one('why-empty-status')?.props.role,
        m.text('why-empty-status'),
        m.byTest('why-table').length,
      ],
      [
        translate('en', 'why.empty'),
        'status',
        translate('en', 'why.emptyStatus'),
        0,
      ],
      'said, and announced; no table of nothing'
    );
    t.deepEqual(
      m.byTest('why-crumb').map((n) => flat(n).replace(/^›\s*/, '')),
      ['Revenue', 'Z', 'documents'],
      'the trail: Revenue › Z › documents'
    );
    const up = query(
      hrefOf(allNodes(m.byTest('why-crumb')[0]).find((n) => n.tag === 'a'))
    );
    t.deepEqual(
      [up.subject, up.party, up.dimension],
      ['totalIncome', undefined, 'party'],
      'Revenue on the trail: without the party, back to the split by customer (Product/UX S4-5)'
    );
  } finally {
    m.unmount();
  }
});

test('issue 239 r4: past twenty: how many more, and the CSV of all', async (t) => {
  signIn('en');
  const a = PARTY();
  const one = a.change.drivers[0];
  a.change.drivers = Array.from({ length: 20 }, (_, i) => ({
    ...one,
    key: `C${i}`,
    label: `C${i}`,
  }));
  a.change.rest = { amount: '50.00', count: 25, ups: '50.00', downs: '0.00' };
  const { api, calls } = stubApi((v, q) =>
    v === 'why'
      ? q.format === 'csv'
        ? { change: { csv: 'key\n' } }
        : a
      : undefined
  );
  const m = await mountPage(WHY, { route: FROM_PL, mocks: mocks(api) });
  try {
    await waitFor(() => !!m.one('why-rest'));
    t.equal(
      m.text('why-rest'),
      translate('en', 'why.rest', { count: 40 }),
      'the rest: 15 read and 25 past them'
    );
    await m.click('why-rest');
    t.deepEqual(
      [
        m.byTest('why-driver').length,
        m
          .text('why-more')
          .startsWith(translate('en', 'why.more', { count: 25 })),
      ],
      [20, true],
      'twenty in place, then how many more'
    );
    t.ok(
      calls.every(([, q]) => q.top === '20'),
      'the page reads twenty; the CSV (format csv, no top) has them all'
    );
  } finally {
    m.unmount();
  }
});

test('issue 239 r4: by document: ▸ opens the document; an account that is a group narrows the subject', async (t) => {
  signIn('en', 'viewer');
  const a = PARTY();
  a.change.dimension = 'document';
  a.change.drivers = [
    {
      ...a.change.drivers[0],
      key: 'SINV-1001',
      label: 'SINV-1001',
      referenceType: 'SalesInvoice',
      referenceName: 'SINV-1001',
    },
  ];
  const { api } = stubApi((v) => (v === 'why' ? a : undefined));
  const m = await mountPage(WHY, {
    route:
      '/why?subject=totalIncome&from=2026-11-01&to=2026-11-30&dimension=document',
    mocks: mocks(api),
  });
  try {
    await waitFor(() => m.byTest('why-narrow').length === 1);
    t.deepEqual(
      [hrefOf(m.one('why-narrow')), flat(m.one('why-narrow'))],
      ['/doc/SalesInvoice/SINV-1001', '▸ Sales invoice SINV-1001'],
      'a viewer opens the invoice (its type in words)'
    );
  } finally {
    m.unmount();
  }
  signIn('en');
  const g = PARTY();
  g.change.dimension = 'account';
  g.change.drivers = [
    { ...g.change.drivers[0], key: 'Sales group', label: 'Sales group' },
    { ...g.change.drivers[1], key: 'Sales', label: 'Sales' },
  ];
  g.groups = ['Sales group'];
  const { api: api2 } = stubApi((v) => (v === 'why' ? g : undefined));
  const n = await mountPage(WHY, {
    route: '/why?subject=totalIncome&from=2026-11-01&to=2026-11-30',
    mocks: mocks(api2),
  });
  try {
    await waitFor(() => n.byTest('why-narrow').length === 2);
    t.equal(
      n.byTest('why-trail').length,
      0,
      'one subject: no trail yet (Product/UX S4-5)'
    );
    const [group, leaf] = n.byTest('why-narrow').map((x) => rawOf(x));
    t.deepEqual(
      [
        query(group).subject,
        query(group).dimension,
        new URLSearchParams(group.split('?')[1]).getAll('trail'),
      ],
      ['Sales group', 'account', ['totalIncome']],
      'a group: its accounts, Revenue on the trail'
    );
    t.deepEqual(
      [query(leaf).subject, query(leaf).dimension],
      ['Sales', 'document'],
      'an account: its documents'
    );
    await n.push(group.replace(/^/, ''));
    await waitFor(() => n.byTest('why-crumb').length === 2);
    t.deepEqual(
      n.byTest('why-crumb').map((x) => flat(x).replace(/^›\s*/, '')),
      ['Revenue', 'Sales group'],
      'the trail: Revenue › Sales group'
    );
  } finally {
    n.unmount();
  }
});

test('issue 239 r4: a step’s drivers: this period’s cash effect, compared with nothing (Product/UX S3-2)', async (t) => {
  signIn('en');
  const a = PARTY();
  a.change.subject = {
    ...a.change.subject,
    key: 'step:receivables',
    kind: 'step',
  };
  a.change.drivers = a.change.drivers.map((d: object) => ({
    ...d,
    current: null,
    base: null,
    percent: null,
  }));
  const { api } = stubApi((v) => (v === 'why' ? a : undefined));
  const m = await mountPage(WHY, {
    route:
      '/why?subject=step%3Areceivables&from=2026-11-01&to=2026-11-30&base=previousPeriod&dimension=party&via=cf',
    mocks: mocks(api),
  });
  try {
    await waitFor(() => m.byTest('why-driver').length > 0);
    t.deepEqual(
      allNodes(m.one('why-table')!)
        .filter((n) => n.tag === 'th')
        .map(flat),
      [
        translate('en', 'why.dimension.party'),
        translate('en', 'why.col.change'),
      ],
      'no Now, Before or %: the customer and the change'
    );
    t.equal(
      m.text('why-range'),
      spaced(
        translate('en', 'why.range', {
          from: day('2026-11-01'),
          to: day('2026-11-30'),
        })
      ),
      'and no "against the previous period"'
    );
  } finally {
    m.unmount();
  }
});

test('issue 239 r4: after each narrowing, focus goes to the drivers’ heading (Product/UX S3-3)', async (t) => {
  signIn('en');
  const a = PARTY();
  const { api } = stubApi((v) => (v === 'why' ? a : undefined));
  const moved: [string, string][] = [];
  const m = await mountPage(WHY, {
    route: FROM_PL,
    mocks: {
      ...mocks(api),
      'lib/focusHeading': {
        ...focusHeading,
        focusAfter: async () => true,
        focusAfterIfStill: async (sel: string, from: string) => {
          moved.push([sel, from]);
          return true;
        },
      },
    },
  });
  try {
    await waitFor(() => m.byTest('why-narrow').length > 0);
    t.deepEqual(moved, [], 'the first read leaves focus to the page');
    await m.push(rawOf(m.byTest('why-narrow')[0]));
    await waitFor(() => moved.length > 0);
    t.deepEqual(
      moved,
      [['#why-drivers', '[data-test="why"]']],
      '▸ a customer: focus to the drivers’ heading, while it is still lost on the page'
    );
  } finally {
    m.unmount();
  }
});

test('verifier v54 S3-2: against the budget, ▸ an account goes to its cost centres, the budget kept; a party has no ▸', async (t) => {
  signIn('en');
  const a = OPEX_BUDGET();
  const subject = a.change.subject.key;
  const { api } = stubApi((v) => (v === 'why' ? a : undefined));
  const m = await mountPage(WHY, {
    route: `/why?subject=${encodeURIComponent(
      subject
    )}&from=2026-11-01&to=2026-11-30&base=budget&budget=${encodeURIComponent(
      'B 2026'
    )}&via=budgets`,
    mocks: mocks(api),
  });
  try {
    // A 50 change on 8,500 is not worth explaining: the drivers on asking.
    await waitFor(() => !!m.one('why-not-worth'));
    await m.click('why-not-worth');
    await waitFor(() => m.byTest('why-narrow').length > 0);
    t.deepEqual(
      query(rawOf(m.byTest('why-narrow')[0])),
      {
        subject: a.change.drivers[0].key,
        from: '2026-11-01',
        to: '2026-11-30',
        base: 'budget',
        budget: 'B 2026',
        via: 'budgets',
        dimension: 'costCenter',
      },
      'its cost centres, against the same budget (a budget has no documents)'
    );
  } finally {
    m.unmount();
  }
  const p = OPEX_BUDGET();
  p.change.dimension = 'party';
  const { api: api2 } = stubApi((v) => (v === 'why' ? p : undefined));
  const n = await mountPage(WHY, {
    route: `/why?subject=${encodeURIComponent(
      subject
    )}&from=2026-11-01&to=2026-11-30&base=budget&budget=${encodeURIComponent(
      'B 2026'
    )}&dimension=party`,
    mocks: mocks(api2),
  });
  try {
    await waitFor(() => !!n.one('why-not-worth'));
    await n.click('why-not-worth');
    await waitFor(() => n.byTest('why-driver').length > 0);
    t.equal(
      n.byTest('why-narrow').length,
      0,
      'a party against the budget: nothing to narrow to'
    );
  } finally {
    n.unmount();
  }
});

/* ------------------------------------------------------ the cash bridge */

const BRIDGE_ROUTE =
  '/cf?view=bridge&from=2026-11-01&to=2026-11-30&compare=previousYear';

for (const lang of ['en', 'vi', 'pl'] as const) {
  test(`issue 239 r4: From profit to cash, in ${lang}`, async (t) => {
    signIn(lang);
    const tr = (k: string, p: Record<string, string | number> = {}) =>
      translate(lang, k, p);
    const a = BRIDGE();
    const { api, calls } = stubApi((v) =>
      v === 'cash-bridge' ? a : undefined
    );
    const m = await mountPage(CF, { route: BRIDGE_ROUTE, mocks: mocks(api) });
    try {
      await waitFor(() => !!m.one('bridge-sentence'));
      t.deepEqual(
        String(m.one('bridge-frame')?.props.class)
          .split(' ')
          .filter((c) => c.startsWith('box-hug')),
        ['box-hug', 'box-hug-sm'],
        'the box hugs the table (Product/UX S3-1), from 480 px, where it stops being cards (verifier v54 S4-4)'
      );
      t.deepEqual(
        calls.map(([v]) => v).filter(Boolean),
        ['cash-bridge'],
        'the bridge only: the statement is not read on this tab'
      );
      t.deepEqual(
        calls[0][1],
        { from: '2026-11-01', to: '2026-11-30' },
        'its dates'
      );
      t.equal(
        m.text('bridge-sentence'),
        spaced(
          lang === 'pl'
            ? bridgeSentence(a.cashBridge, 'pl')
            : a.cashBridge.sentence[lang]
        ),
        'the sentence in the page’s language'
      );
      t.deepEqual(
        [m.byTest('bar-compare').length, m.byTest('bar-columns').length],
        [0, 0],
        'no Compare and no Columns here'
      );
      t.equal(
        m.route().query.compare,
        'previousYear',
        'Compare kept in the address'
      );
      t.deepEqual(
        m.byTest('bridge-row').map((n) => n.props['data-kind']),
        ['start', 'step', 'step', 'step', 'subtotal', 'end'],
        'profit, the steps, the operating subtotal, the change in cash'
      );
      const bars = m.byTest('bridge-bar');
      t.deepEqual(
        [
          bars.length,
          bars.every((b) => b.props['aria-hidden'] === 'true'),
          allNodes(bars[0])
            .map((n) => (n.props.style as Any)?.width)
            .filter(Boolean),
        ],
        [3, true, ['100%']],
        'a decorative bar on each step only, its width a share of the largest'
      );
      const why = m.byTest('bridge-why');
      t.equal(why.length, 3, 'each step has why?');
      t.deepEqual(
        query(rawOf(why[0])),
        {
          subject: 'step:receivables',
          from: '2026-11-01',
          to: '2026-11-30',
          base: 'previousPeriod',
          via: 'cf',
          back: 'view=bridge&from=2026-11-01&to=2026-11-30&compare=previousYear',
        },
        'against the previous period, always; Back returns to this tab'
      );
      t.equal(
        why[0].props['aria-label'],
        tr('why.stepLinkLabel', {
          step: tr('cf.line.receivables'),
          amount: amt(a.cashBridge.steps[0].amount),
        }),
        'its name: the step and its figure'
      );
      t.equal(m.byTest('bridge-b03').length, 0, 'no B03 outside Vietnam');
    } finally {
      m.unmount();
    }
  });
}

test('issue 239 r4: the bridge in Vietnam: how B03 differs, and its link; the tabs switch', async (t) => {
  signIn('vi');
  const a = BRIDGE();
  a.b03Form = 'VN-B03-DNN';
  const { api, calls } = stubApi((v) =>
    v === 'cash-bridge' ? a : v === 'cash-flow' ? { cashFlow: null } : undefined
  );
  const m = await mountPage(CF, {
    route: '/cf?view=bridge&from=2026-11-01&to=2026-11-30',
    mocks: mocks(api),
  });
  try {
    await waitFor(() => !!m.one('bridge-b03'));
    t.ok(
      m.text('bridge-b03').startsWith(translate('vi', 'bridge.vn.note')),
      'the differences, in words'
    );
    t.deepEqual(
      [hrefOf(m.one('bridge-b03-link')), m.text('bridge-b03-link')],
      [
        '/forms?form=VN-B03-DNN&from=2026-11-01&to=2026-11-30',
        translate('vi', 'bridge.vn.link', { form: 'VN-B03-DNN' }),
      ],
      'to the forms page’s B03, the same dates'
    );
    await m.clickWhere('data-view', 'statement');
    await waitFor(() => m.route().query.view === undefined);
    await waitFor(() => calls.some(([v]) => v === 'cash-flow'));
    t.equal(m.byTest('cash-bridge').length, 0, 'the statement tab: no bridge');
  } finally {
    m.unmount();
  }
});

/* ------------------------------------------------- P&L and budgets */

test('issue 239 r4: the P&L’s Change column with Compare; the hint without', async (t) => {
  signIn('en');
  const { api } = stubApi((v) =>
    v === 'profit-and-loss' ? PL_COMPARE() : undefined
  );
  const m = await mountPage(PL, {
    route: '/pl?from=2026-11-01&to=2026-11-30&compare=previousPeriod',
    mocks: mocks(api),
  });
  try {
    await waitFor(() => m.byTest('pl-why').length > 0);
    t.equal(m.byTest('pl-change-head').length, 1, 'a Change column');
    t.equal(m.byTest('pl-compare-hint').length, 0, 'no hint with Compare on');
    t.deepEqual(
      [
        String(m.one('pl-table')?.props.class)
          .split(' ')
          .includes('pl-with-change'),
        m.byTest('pl-change-hidden').length,
      ],
      [true, 0],
      'the table says it has the Change column (its account column narrows below 480 px; S4-6, v54 S4-3); no line saying it is hidden'
    );
    const income = m
      .byTest('pl-row')
      .find((r) => flat(r).startsWith(translate('en', 'pl.totalIncome')))!;
    const link = allNodes(income).find(
      (n) => n.props['data-test'] === 'pl-why'
    )!;
    t.deepEqual(
      [flat(link), query(rawOf(link))],
      [
        '6,500.00',
        {
          subject: 'totalIncome',
          from: '2026-11-01',
          to: '2026-11-30',
          base: 'previousPeriod',
          via: 'pl',
          back: 'from=2026-11-01&to=2026-11-30&compare=previousPeriod',
        },
      ],
      'Total income changed 6,500: what the drivers page explains (why239-revenue-party)'
    );
    t.equal(
      PARTY().change.change,
      '6500.00',
      'the same figure as explain_change'
    );
    t.equal(
      link.props['aria-label'],
      translate('en', 'why.changeLink', {
        subject: translate('en', 'pl.totalIncome'),
        amount: '+6,500',
      }),
      'its name: Why did Total income change: +6,500'
    );
  } finally {
    m.unmount();
  }
  const off = PL_COMPARE();
  off.profitAndLoss.comparative = null;
  const { api: api2 } = stubApi((v) =>
    v === 'profit-and-loss' ? off : undefined
  );
  const n = await mountPage(PL, {
    route: '/pl?from=2026-11-01&to=2026-11-30',
    mocks: mocks(api2),
  });
  try {
    await waitFor(() => !!n.one('pl-compare-hint'));
    t.deepEqual(
      [n.text('pl-compare-hint'), n.byTest('pl-change-head').length],
      [translate('en', 'why.compareHint'), 0],
      'Compare off: the hint, no column'
    );
  } finally {
    n.unmount();
  }
  const { api: api3 } = stubApi((v) =>
    v === 'profit-and-loss' ? PL_COMPARE() : undefined
  );
  const f = await mountPage(PL, {
    route:
      '/pl?from=2026-11-01&to=2026-11-30&compare=previousPeriod&costCenter=North',
    mocks: mocks(api3),
  });
  try {
    await waitFor(() => f.byTest('pl-row').length > 0);
    t.equal(
      f.byTest('pl-change-head').length,
      0,
      'a cost centre filter: no Change (explain_change reads the whole account)'
    );
    t.notOk(
      String(f.one('pl-table')?.props.class)
        .split(' ')
        .includes('pl-with-change'),
      'nor the narrower account column'
    );
    t.equal(
      f.text('pl-change-hidden'),
      translate('en', 'why.changeHidden'),
      'and a quiet line says why (Product/UX S4-7)'
    );
  } finally {
    f.unmount();
  }
});

test('verifier v54 S3-1: no Change with closing entries kept in; by month, the Change is the period’s total less the comparison’s', async (t) => {
  signIn('en');
  const { api } = stubApi((v) =>
    v === 'profit-and-loss' ? PL_COMPARE() : undefined
  );
  const m = await mountPage(PL, {
    route:
      '/pl?from=2026-11-01&to=2026-11-30&compare=previousPeriod&includeClosingEntries=true',
    mocks: mocks(api),
  });
  try {
    await waitFor(() => m.byTest('pl-row').length > 0);
    t.deepEqual(
      [
        m.byTest('pl-change-head').length,
        m.byTest('pl-change').length,
        m.text('pl-change-hidden'),
      ],
      [0, 0, translate('en', 'why.changeHidden')],
      'closing entries kept in: no Change (the drivers read without them), and the line says why'
    );
  } finally {
    m.unmount();
  }
  const d = PL_MONTHLY();
  const { api: api2 } = stubApi((v) =>
    v === 'profit-and-loss' ? d : undefined
  );
  const n = await mountPage(PL, {
    route:
      '/pl?from=2026-10-01&to=2026-11-30&periodicity=monthly&compare=previousPeriod',
    mocks: mocks(api2),
  });
  try {
    await waitFor(() => n.byTest('pl-why').length > 0);
    const pl = d.profitAndLoss;
    const changeIn = (label: string) =>
      flat(
        allNodes(
          n.byTest('pl-row').find((r) => flat(r).startsWith(label))!
        ).find((x) => x.props['data-test'] === 'pl-change')!
      );
    for (const [key, section] of [
      ['pl.totalIncome', pl.income],
      ['pl.totalExpense', pl.expense],
    ] as const)
      t.equal(
        changeIn(translate('en', key)),
        amt(changeOf(section.total.total, section.total.comparative.total)),
        `${translate('en', key)}: October–November less August–September (${
          section.total.total
        } − ${section.total.comparative.total}), not October alone (${
          section.total.amounts[0]
        })`
      );
    t.notEqual(
      pl.income.total.total,
      pl.income.total.amounts[0],
      'the period differs from its first month, so the test tells them apart'
    );
  } finally {
    n.unmount();
  }
});

test('issue 239 r4: a budget’s income and expense variances open why, against the budget', async (t) => {
  signIn('vi');
  const BUDGET = 'Kế hoạch 2026 (synthetic)';
  // Verifier v54 S4-1: one expense row posted on its group: no link there
  // (the drivers page reads the accounts below, not the group's budget).
  const onGroup = fixture('ga3-budget-variance.json');
  const grouped = onGroup.rows.find((r: Any) => r.rootType === 'Expense');
  grouped.postedOnGroup = true;
  const { api } = stubApi((v, q) => {
    if (v === 'budgets')
      return q.name
        ? fixture('ga3-budget-detail.json')
        : fixture('ga3-budgets.json');
    if (v === 'budget-variance') return onGroup;
    if (v === 'project-comparison') return {};
    return undefined;
  });
  const m = await mountPage(BUDGETS, {
    route: `/budgets?budget=${encodeURIComponent(BUDGET)}`,
    mocks: mocks(api),
  });
  try {
    await waitFor(() => m.byTest('budget-why').length > 0);
    const links = m.byTest('budget-why');
    t.deepEqual(
      query(rawOf(links[0])),
      {
        subject: 'Doanh thu và thu nhập',
        from: '2026-01-01',
        to: '2026-12-31',
        base: 'budget',
        budget: BUDGET,
        via: 'budgets',
        back: new URLSearchParams({ budget: BUDGET }).toString(),
      },
      'the budget’s months, by name; Back returns to it'
    );
    const variance = fixture('ga3-budget-variance.json');
    t.ok(
      allNodes(m.root).every(
        (n) =>
          n.props['data-test'] !== 'budget-why' ||
          query(rawOf(n)).subject !== grouped.account
      ),
      'a row posted on its group: no link'
    );
    t.equal(
      links.length + 1,
      variance.rows.filter(
        (r: Any) =>
          !r.postedOnGroup &&
          (r.rootType === 'Income' || r.rootType === 'Expense')
      ).length,
      'income and expense rows only (a balance sheet row has no budget driver)'
    );
  } finally {
    m.unmount();
  }
});

test('issue 239 r4: a viewer opens the drivers page', (t) => {
  t.deepEqual(
    [VIEWER_PAGES.has('why'), redirectFor('viewer', false, 'why')],
    [true, null],
    'read like the statements'
  );
  t.end();
});

// The last test: signed out, the language and the globals as before.
test('issue 239 r4: signed out, the globals as before', async (t) => {
  await settle();
  takeBack(t, before, session);
});
