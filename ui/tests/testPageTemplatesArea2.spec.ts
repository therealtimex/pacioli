/**
 * Task ga2 (G3 area 2, issue 144): the sales and purchases lists, Overdue,
 * a party's statement, contacts and a lead's page on their templates
 * (docs/design.md, Page templates).
 *
 * - A statement pages by 50, as the Report template's ledger: each page
 *   after the first opens with Brought forward, the view's running balance
 *   on the line before it; each page before the last ends with Carried
 *   forward, the view's balance on its own last line; the last page ends
 *   with the view's closing balance (lead's OK on Q1). Nothing is added up
 *   in the page.
 * - A period with nothing in it says so; one with a balance keeps its table.
 * - A lead's page is a place to go back to, named by the lead.
 *
 * Synthetic only: no server, the API stubbed.
 */
import path from 'path';
import test from 'tape';
import { ApiError } from '../src/lib/api';
import { translate } from '../src/lib/i18n';
import { allNodes, forgetCompiled, mountPage, textOf, waitFor } from './sfc';
import type { TestNode } from './sfc';
import {
  STATEMENT_PAGE_SIZE,
  statementIsEmpty,
  statementPage,
} from '../src/lib/statement';
import type { StatementLine } from '../src/lib/statement';
import { PAGE_WIDTHS } from '../src/lib/nav';

/** n synthetic lines, each +10.00 on an opening of 5.00. */
function lines(n: number): StatementLine[] {
  return Array.from({ length: n }, (_, i) => ({
    date: '2026-11-01',
    schemaName: 'SalesInvoice',
    name: `SINV-${1001 + i}`,
    kind: 'Invoice',
    against: null,
    amount: '10.00',
    balance: `${5 + 10 * (i + 1)}.00`,
    foreign: null,
  }));
}

test('task ga2 (Q1): a statement pages by 50, each page carried and brought forward at the view’s own balances', (t) => {
  t.equal(STATEMENT_PAGE_SIZE, 50, '50 lines a page (the Report template)');
  const all = lines(120);
  const s = { opening: '5.00', closing: '1205.00', lines: all };
  const p1 = statementPage(s, 1);
  const p2 = statementPage(s, 2);
  const p3 = statementPage(s, 3);
  t.deepEqual(
    [
      p1.opening,
      p1.broughtForward,
      p1.lines.length,
      p1.carriedForward,
      p1.closing,
    ],
    ['5.00', null, 50, all[49].balance, null],
    'page 1: the opening balance, 50 lines, carried forward at line 50’s balance'
  );
  t.deepEqual(
    [
      p2.opening,
      p2.broughtForward,
      p2.start,
      p2.lines[0].name,
      p2.carriedForward,
      p2.closing,
    ],
    [null, all[49].balance, 50, 'SINV-1051', all[99].balance, null],
    'page 2: brought forward at the balance of the line before it, carried forward at its own last'
  );
  t.deepEqual(
    [p3.broughtForward, p3.lines.length, p3.carriedForward, p3.closing],
    [all[99].balance, 20, null, '1205.00'],
    'the last page: brought forward, its 20 lines, then the view’s closing balance'
  );
  t.equal(
    p2.broughtForward,
    p1.carriedForward,
    'each page’s brought forward is the page before’s carried forward'
  );
  t.deepEqual(
    [
      statementPage(s, 9).start,
      statementPage(s, 0).start,
      statementPage(s, NaN).start,
    ],
    [100, 0, 0],
    'a page past the end is the last; junk is page 1'
  );
  t.end();
});

test('task ga2 (Q1): one page or none: opening, the lines, closing, nothing carried', (t) => {
  const one = statementPage(
    { opening: '5.00', closing: '35.00', lines: lines(3) },
    1
  );
  t.deepEqual(
    [
      one.opening,
      one.broughtForward,
      one.lines.length,
      one.carriedForward,
      one.closing,
    ],
    ['5.00', null, 3, null, '35.00']
  );
  const exactly = statementPage(
    { opening: '5.00', closing: '505.00', lines: lines(50) },
    1
  );
  t.deepEqual(
    [exactly.carriedForward, exactly.closing],
    [null, '505.00'],
    '50 lines exactly: one page, ending at the closing balance'
  );
  const none = statementPage(
    { opening: '7.00', closing: '7.00', lines: [] },
    1
  );
  t.deepEqual(
    [none.opening, none.lines.length, none.closing],
    ['7.00', 0, '7.00'],
    'no lines: the opening and closing balances'
  );
  t.end();
});

test('task ga2: a period with nothing in it is empty; a balance with no lines is not', (t) => {
  t.deepEqual(
    [
      statementIsEmpty({ opening: '0.00', closing: '0.00', lines: [] }),
      statementIsEmpty({ opening: '0.00', closing: '0.00' }),
      statementIsEmpty({ opening: '7.00', closing: '7.00', lines: [] }),
      statementIsEmpty({ opening: '0.00', closing: '0.00', lines: lines(1) }),
    ],
    [true, true, false, false]
  );
  t.end();
});

test('task ga2: a lead’s page is 72 rem (the Document template)', (t) => {
  t.equal(PAGE_WIDTHS.lead, '72');
  t.end();
});

test('task ga2: a contact opened from a lead’s page goes back to the lead, by its name', async (t) => {
  if (typeof navigator === 'undefined')
    Object.defineProperty(globalThis, 'navigator', {
      configurable: true,
      value: { language: 'en' },
    });
  const { createMemoryHistory, createRouter } = await import('vue-router');
  const { openedFrom } = await import('../src/lib/backLink');
  const page = { render: () => null };
  const router = createRouter({
    history: createMemoryHistory(),
    routes: [
      { path: '/leads/:name', name: 'lead', component: page },
      { path: '/contacts', name: 'contacts', component: page },
    ],
  });
  const lead = 'Nguyễn Thị Lan (sample lead)';
  await router.push({ name: 'contacts', query: { party: 'Lan Sample' } });
  // The app's hash history keeps the previous address as `back`; the
  // tests' memory history keeps no state, so it is set as the hash history
  // would (as task ga1's spec does).
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  (router.options.history as any).state = {
    back: `/leads/${encodeURIComponent(lead)}`,
  };
  const back = openedFrom(router, router.currentRoute.value.fullPath);
  t.deepEqual(
    back && [router.resolve(back.to).name, back.label],
    ['lead', lead],
    'back to the lead’s page, named by the lead'
  );
  t.end();
});

// ------------------------------------------------------------ the pages
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;
const pages = path.resolve(__dirname, '../src/pages');
const en = (k: string, p?: Record<string, string | number>) =>
  translate('en', k, p);

let session: typeof import('../src/lib/session') | null = null;
function signIn() {
  if (!session) {
    if (typeof navigator === 'undefined')
      Object.defineProperty(globalThis, 'navigator', {
        configurable: true,
        value: { language: 'en' },
      });
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    session =
      require('../src/lib/session') as typeof import('../src/lib/session');
  }
  Object.assign(session.session, {
    role: 'owner',
    name: 'Lan Sample',
    cashier: null,
    lang: 'en',
    companyView: null,
    company: { id: 'sample', name: 'Sample Roasters', currency: 'USD' },
  });
}

/**
 * An API whose every call waits forever (`hold`), fails (`fail`), or (a
 * function) answers a view by its name; every call is recorded.
 */
function stubApi(
  mode:
    | 'hold'
    | 'fail'
    | ((view: string, q: Record<string, unknown>) => unknown)
) {
  const calls: [string, string, Record<string, unknown>][] = [];
  const api = new Proxy(
    {},
    {
      get: (_t, name) => {
        if (name === 'then') return undefined;
        return (...args: unknown[]) => {
          const view = String(args[1] ?? '');
          const q = (args[2] ?? {}) as Record<string, unknown>;
          calls.push([String(name), view, q]);
          if (mode === 'hold') return new Promise(() => undefined);
          if (mode === 'fail')
            return Promise.reject(
              new ApiError(503, 'UNAVAILABLE', 'The server is busy.')
            );
          return Promise.resolve(mode(view, q));
        };
      },
    }
  );
  return { api, calls };
}
// eslint-disable-next-line @typescript-eslint/no-var-requires
const realFocus =
  require('../src/lib/focusHeading') as typeof import('../src/lib/focusHeading');
const focusAsked: unknown[][] = [];
const focusMock = () => ({
  'lib/focusHeading': {
    ...realFocus,
    focusAfter: async (...args: unknown[]) => {
      focusAsked.push(['after', ...args]);
      return true;
    },
    focusAfterIfStill: async (...args: unknown[]) => {
      focusAsked.push(['ifStill', ...args]);
      return true;
    },
  },
});

test('setup: the pages and their parts compile afresh, bound to the focus stand-in', (t) => {
  forgetCompiled();
  t.end();
});

const mocks = (api: object) => ({
  'lib/useApi': {
    api,
    token: () => 'synthetic-token',
    handleError: (e: unknown) =>
      e instanceof ApiError ? `${e.code}: ${e.message}` : String(e),
  },
  ...focusMock(),
});

const h1Of = (root: TestNode) =>
  textOf(allNodes(root).find((n) => n.tag === 'h1') ?? root)
    .replace(/\s+/g, ' ')
    .trim();
const stateOf = (root: TestNode) =>
  allNodes(root)
    .filter((n) => n.props.class === 'ui-state')
    .map((n) => String(n.props['data-state']));
const flat = (n: TestNode | null | undefined) =>
  n ? textOf(n).replace(/\s+/g, ' ').trim() : '';

/** Each page, its address and props, and its title from the address. */
const PAGES: {
  file: string;
  route: string;
  props?: Record<string, unknown>;
  title: () => string;
}[] = [
  { file: 'Quotes.vue', route: '/quotes', title: () => en('quotes.title') },
  { file: 'Orders.vue', route: '/orders', title: () => en('orders.title') },
  { file: 'EInvoices.vue', route: '/einvoices', title: () => en('einv.title') },
  { file: 'Overdue.vue', route: '/overdue', title: () => en('overdue.title') },
  {
    file: 'PartyStatement.vue',
    route: `/statement?party=${encodeURIComponent('Sample Customer')}`,
    title: () => en('statement.titleOf', { party: 'Sample Customer' }),
  },
  {
    file: 'Contacts.vue',
    route: '/contacts',
    title: () => en('contacts.title'),
  },
  {
    file: 'Contacts.vue',
    route: '/contacts?tab=leads',
    title: () => en('contacts.title'),
  },
  {
    file: 'LeadDetail.vue',
    route: `/leads/${encodeURIComponent('Lan Sample (lead)')}`,
    props: { name: 'Lan Sample (lead)' },
    title: () => 'Lan Sample (lead)',
  },
];

test('task ga2: each page’s title is PageHeader’s one h1, StateBlock loading while it reads', async (t) => {
  signIn();
  for (const p of PAGES) {
    const { api } = stubApi('hold');
    const m = await mountPage(path.join(pages, p.file), {
      route: p.route,
      props: p.props,
      mocks: mocks(api),
    });
    try {
      t.deepEqual(
        [
          h1Of(m.root),
          allNodes(m.root).filter((n) => n.tag === 'h1').length,
          stateOf(m.root).includes('loading'),
        ],
        [p.title(), 1, true],
        `${p.file}: "${p.title()}" while loading`
      );
    } finally {
      m.unmount();
    }
  }
});

test('task ga2: a failed read is StateBlock’s error, in words without the code, and Try again reads again', async (t) => {
  signIn();
  for (const p of PAGES) {
    const { api, calls } = stubApi('fail');
    const m = await mountPage(path.join(pages, p.file), {
      route: p.route,
      props: p.props,
      mocks: mocks(api),
    });
    try {
      await waitFor(() => stateOf(m.root).includes('error'));
      const before = calls.length;
      const words = flat(
        allNodes(m.root).find((n) => n.props['data-state'] === 'error')
      );
      await m.click('state-retry');
      await waitFor(() => calls.length > before);
      t.deepEqual(
        [
          h1Of(m.root),
          words.includes('The server is busy.'),
          words.includes('UNAVAILABLE'),
          calls.length > before,
        ],
        [p.title(), true, false, true],
        `${p.file}: the title stays, the failure in words, Try again reads again`
      );
    } finally {
      m.unmount();
    }
  }
});

/** n synthetic quotes, newest first. */
const quotesOf = (n: number) =>
  Array.from({ length: n }, (_, i) => ({
    name: `SQUOT-${2000 - i}`,
    date: '2026-11-20',
    party: `Sample Customer ${i}`,
    grandTotal: '100.00',
    invoices: [],
    orderedAs: null,
    orderedAsStatus: null,
    orderedMore: 0,
  }));
/** n synthetic orders. */
const ordersOf = (n: number) =>
  Array.from({ length: n }, (_, i) => ({
    name: `PO-${3000 - i}`,
    date: '2026-11-20',
    party: `Sample Supplier ${i}`,
    expectedDate: null,
    status: 'draft',
    state: null,
    grandTotal: '100.00',
    currency: null,
    lines: [],
  }));

test('task ga2: Quotes and Orders show 25 a page, the page in the address; a new tab starts at page 1', async (t) => {
  signIn();
  const { api, calls } = stubApi((view) =>
    view === 'quotes'
      ? { quotes: { quotes: quotesOf(30), truncated: false } }
      : { orders: { orders: ordersOf(27), truncated: false } }
  );
  const q = await mountPage(path.join(pages, 'Quotes.vue'), {
    route: '/quotes?show=open&page=2',
    mocks: mocks(api),
  });
  try {
    await waitFor(() => q.where('data-quote', 'SQUOT-1974').length > 0);
    const reads = calls.length;
    t.deepEqual(
      [
        allNodes(q.root).filter((n) => n.props['data-quote']).length,
        q.where('data-quote', 'SQUOT-2000').length,
        q.text('pager-count'),
      ],
      [5, 0, `${en('quotes.count.other', { count: 30 })} · Showing 26–30`],
      'page 2 of 30 quotes: the last 5, the count and the range'
    );
    // A new page looks the list up a turn later (lib/listPage toPageTop):
    // the stub document records what is looked for.
    const doc = (globalThis as Any).document;
    const lookup = doc.querySelector;
    const looked: string[] = [];
    doc.querySelector = (sel: string) => {
      looked.push(sel);
      return null;
    };
    try {
      await q.push('/quotes?show=open');
      await new Promise((r) => setTimeout(r, 5));
    } finally {
      doc.querySelector = lookup;
    }
    t.deepEqual(
      [
        allNodes(q.root).filter((n) => n.props['data-quote']).length,
        calls.length,
        looked.includes('#quotes-panel'),
      ],
      [25, reads, true],
      'page 1: 25 rows, not read again, focus to the list'
    );
    await q.push('/quotes?show=open&page=2');
    await q.clickWhere('data-filter', 'invoiced');
    t.equal(
      q.route().query.page,
      undefined,
      'a new tab drops the page (page 1)'
    );
  } finally {
    q.unmount();
  }
  const o = await mountPage(path.join(pages, 'Orders.vue'), {
    route: '/orders?side=purchase&show=all&page=2',
    mocks: mocks(api),
  });
  try {
    await waitFor(() => o.where('data-order', 'PO-2974').length > 0);
    const prev = o.one('pager-prev');
    const href = String(
      allNodes(prev!).find((n) => n.props.href)?.props.href ?? ''
    );
    t.deepEqual(
      [
        allNodes(o.root).filter((n) => n.props['data-order']).length,
        o.text('pager-count'),
        href.includes('side=purchase') && href.includes('show=all'),
        href.includes('page='),
      ],
      [
        2,
        `${en('orders.count.other', { count: 27 })} · Showing 26–27`,
        true,
        false,
      ],
      'orders page 2: 2 rows; Previous keeps the side and filter, page 1 has no page'
    );
  } finally {
    o.unmount();
  }
});

test('task ga2: Quotes’ "showing the newest" is a note, not a box', async (t) => {
  signIn();
  const { api } = stubApi(() => ({
    quotes: { quotes: quotesOf(3), truncated: true },
  }));
  const q = await mountPage(path.join(pages, 'Quotes.vue'), {
    route: '/quotes',
    mocks: mocks(api),
  });
  try {
    await waitFor(() => q.byTest('quotes-truncated').length > 0);
    const n = q.one('quotes-truncated');
    t.deepEqual(
      [n?.props['data-level'], flat(n)],
      ['note', en('quotes.truncated', { count: 3 })]
    );
  } finally {
    q.unmount();
  }
});

test('task ga2: E-invoices: off is StateBlock’s empty state; no provider is the one stop; the settings a note', async (t) => {
  signIn();
  const { EINV_LIST, EINV_LIST_OFF } = await import(
    '../gallery/sample/einvoices'
  );
  const off = await mountPage(path.join(pages, 'EInvoices.vue'), {
    route: '/einvoices',
    mocks: mocks(stubApi(() => ({ einvoices: EINV_LIST_OFF })).api),
  });
  try {
    await waitFor(() => off.byTest('einvoices-off').length > 0);
    t.deepEqual(
      [stateOf(off.root), off.text('einvoices-off')],
      [['empty'], en('einv.off')],
      'off: StateBlock empty, the same words'
    );
  } finally {
    off.unmount();
  }
  const noProvider = {
    ...EINV_LIST,
    einvoicing: { ...EINV_LIST.einvoicing, providerInstalled: false },
  };
  const m = await mountPage(path.join(pages, 'EInvoices.vue'), {
    route: '/einvoices',
    mocks: mocks(stubApi(() => ({ einvoices: noProvider })).api),
  });
  try {
    await waitFor(() => m.byTest('einvoices-settings').length > 0);
    t.deepEqual(
      [
        m.one('einvoices-no-provider')?.props['data-level'],
        m.before('einvoices-no-provider', 'einvoices-settings'),
        m.one('einvoices-settings')?.props['data-level'],
      ],
      ['stop', true, 'note'],
      'no provider: a stop above the list; the settings line a note'
    );
  } finally {
    m.unmount();
  }
});

test('task ga2: E-invoices: 25 a page; FilterBar’s Clear drops State, From, To and the page; the count links and State agree', async (t) => {
  signIn();
  const { EINV_LIST } = await import('../gallery/sample/einvoices');
  const base = (EINV_LIST.invoices ?? [])[0];
  const invoices = Array.from({ length: 30 }, (_, i) => ({
    ...base,
    invoice: `SINV-${4000 + i}`,
  }));
  const { api, calls } = stubApi(() => ({
    einvoices: { ...EINV_LIST, invoices, total: 30, truncated: false },
  }));
  const state = String(base.state);
  const m = await mountPage(path.join(pages, 'EInvoices.vue'), {
    route: `/einvoices?state=${state}&from=2026-11-01&page=2`,
    mocks: mocks(api),
  });
  try {
    await waitFor(() => m.byTest('einvoice-row').length > 0);
    const current = allNodes(m.root).find(
      (n) =>
        n.props['data-test'] === 'einvoice-count' &&
        n.props['aria-current'] === 'true'
    );
    t.deepEqual(
      [
        m.byTest('einvoice-row').length,
        m.text('pager-count'),
        m.one('einvoices-state')?.props.value,
        current?.props['data-state'],
      ],
      [5, '26–30 of 30', state, state],
      'page 2: 5 rows; the State select and the current count read the same address'
    );
    const reads = calls.length;
    await m.click('filters-clear');
    t.deepEqual(
      [m.route().query, calls.length > reads],
      [{}, true],
      'Clear filters: no state, dates or page; read again'
    );
  } finally {
    m.unmount();
  }
});

/** n synthetic parties overdue, one invoice each. */
const overdueOf = (n: number) => ({
  asOf: '2026-12-13',
  side: 'receivable',
  minDaysOverdue: 1,
  count: n,
  parties: Array.from({ length: n }, (_, i) => ({
    party: `Sample Customer ${i}`,
    total: '10.00',
    items: [
      {
        schemaName: 'SalesInvoice',
        name: `SINV-${5000 + i}`,
        date: '2026-11-01',
        dueDate: '2026-11-01',
        daysOverdue: 42,
        outstanding: '10.00',
      },
    ],
  })),
});

test('task ga2: Overdue: 25 parties a page without reading again; Apply and a new side start at page 1; Clear goes back to today and 1 day', async (t) => {
  signIn();
  const { api, calls } = stubApi(() => ({ overdue: overdueOf(30) }));
  const m = await mountPage(path.join(pages, 'Overdue.vue'), {
    route: '/overdue?asOf=2026-11-30&min=5&page=2',
    mocks: mocks(api),
  });
  try {
    await waitFor(() => m.byTest('overdue-party').length > 0);
    t.deepEqual(
      [
        m.byTest('overdue-party').length,
        m.text('pager-count'),
        m.text('filters-toggle').includes('2'),
        m.before('overdue-summary', 'overdue-party'),
      ],
      [5, '26–30 of 30', true, true],
      'page 2: 5 parties; two filters set (from the address); the summary first'
    );
    const reads = calls.length;
    await m.push('/overdue?asOf=2026-11-30&min=5');
    t.deepEqual(
      [m.byTest('overdue-party').length, calls.length],
      [25, reads],
      'page 1: 25 parties, not read again'
    );
    await m.push('/overdue?asOf=2026-11-30&min=5&page=2');
    const form = m.one('overdue-form');
    await (form!.props.onSubmit as (e: unknown) => unknown)({
      preventDefault() {},
    });
    await waitFor(() => m.route().query.page === undefined);
    t.equal(m.route().query.page, undefined, 'Enter / Apply: page 1');
    await m.push('/overdue?asOf=2026-11-30&min=5&page=2');
    await m.clickWhere('data-side', 'payable');
    t.deepEqual(
      [m.route().query.side, m.route().query.page],
      ['payable', undefined],
      'a new side: page 1'
    );
    await m.click('filters-clear');
    t.deepEqual(
      [m.route().query.asOf, m.route().query.min, m.route().query.side],
      [undefined, undefined, 'payable'],
      'Clear: today and 1 day, the side kept'
    );
  } finally {
    m.unmount();
  }
});

/** A statement of n lines, each +10.00 on an opening of 5.00. */
const statementOf = (n: number, opening = '5.00') => ({
  party: 'Sample Customer',
  side: 'receivable',
  currency: 'USD',
  fromDate: '2026-01-01',
  toDate: '2026-12-31',
  opening,
  lines: lines(n),
  closing: n ? `${5 + 10 * n}.00` : opening,
  ageing: {
    asOf: '2026-12-31',
    buckets: {
      notDue: n ? `${5 + 10 * n}.00` : opening,
      '1-30': '0.00',
      '31-60': '0.00',
      '61-90': '0.00',
      over90: '0.00',
    },
    onAccount: '0.00',
    total: n ? `${5 + 10 * n}.00` : opening,
    difference: '0.00',
    items: [],
  },
});
const statementApi = (view: ReturnType<typeof statementOf>) =>
  stubApi((name) =>
    name === 'contacts'
      ? { contacts: { party: { role: 'Customer' } } }
      : { partyStatement: view }
  );
const rowBalance = (
  m: { one: (id: string) => TestNode | null },
  id: string
) => {
  const row = m.one(id);
  if (!row) return null;
  const cells = allNodes(row).filter((n) => n.props.role === 'cell');
  return flat(cells[cells.length - 1]);
};

test('task ga2 (Q1): the statement, 50 lines a page: brought and carried forward at the view’s balances, the Pager before the ageing; the CSV and the read stay whole', async (t) => {
  signIn();
  const { amt } = await import('../src/lib/format');
  const view = statementOf(120);
  const all = view.lines;
  const { api, calls } = statementApi(view);
  const route = (page: number) =>
    `/statement?party=${encodeURIComponent(
      'Sample Customer'
    )}&from=2026-01-01&to=2026-12-31${page > 1 ? `&page=${page}` : ''}`;
  const m = await mountPage(path.join(pages, 'PartyStatement.vue'), {
    route: route(2),
    mocks: mocks(api),
  });
  try {
    await waitFor(() => m.byTest('statement-line').length > 0);
    t.deepEqual(
      [
        m.byTest('statement-line').length,
        m.byTest('statement-opening').length,
        rowBalance(m, 'statement-brought'),
        m.byTest('statement-line')[0].props['data-document'],
        rowBalance(m, 'statement-carried'),
        m.byTest('statement-closing').length,
        m.text('pager-count'),
        m.before('pager', 'statement-ageing'),
      ],
      [
        50,
        0,
        amt(all[49].balance, 'USD'),
        'SINV-1051',
        amt(all[99].balance, 'USD'),
        0,
        '51–100 of 120',
        true,
      ],
      'page 2: brought forward at line 50’s balance, lines 51–100, carried forward at line 100’s; the Pager before the ageing'
    );
    const reads = calls.length;
    await m.push(route(3));
    t.deepEqual(
      [
        rowBalance(m, 'statement-brought'),
        m.byTest('statement-line').length,
        m.byTest('statement-carried').length,
        rowBalance(m, 'statement-closing'),
        calls.length,
      ],
      [amt(all[99].balance, 'USD'), 20, 0, amt(view.closing, 'USD'), reads],
      'the last page: brought forward, 20 lines, the view’s closing balance; nothing read again'
    );
    await m.push(route(1));
    t.deepEqual(
      [
        rowBalance(m, 'statement-opening'),
        m.byTest('statement-brought').length,
        rowBalance(m, 'statement-carried'),
      ],
      [amt('5.00', 'USD'), 0, amt(all[49].balance, 'USD')],
      'page 1: the opening balance, carried forward at line 50’s'
    );
    t.ok(
      calls
        .filter(([, v]) => v === 'party-statement')
        .every(([, , q]) => !('page' in q)),
      'the view is asked for the whole statement, never a page'
    );
  } finally {
    m.unmount();
  }
});

test('task ga2 (Product/UX ga2 S2-1): with no party the field is the page’s own row and StateBlock asks; an empty period says so; Clear keeps the party', async (t) => {
  signIn();
  const none = await mountPage(path.join(pages, 'PartyStatement.vue'), {
    route: '/statement',
    mocks: mocks(statementApi(statementOf(0, '0.00')).api),
  });
  try {
    t.deepEqual(
      [
        none.byTest('statement-party').length,
        none.byTest('filter-bar').length,
        stateOf(none.root),
        none.text('statement-ask'),
        h1Of(none.root),
      ],
      [1, 0, ['empty'], en('statement.ask'), en('statement.title')],
      'no party: its field in view, no FilterBar, StateBlock asks for one'
    );
  } finally {
    none.unmount();
  }
  const empty = await mountPage(path.join(pages, 'PartyStatement.vue'), {
    route: `/statement?party=${encodeURIComponent(
      'Sample Customer'
    )}&from=2026-03-01&to=2026-03-31&page=2`,
    mocks: mocks(statementApi(statementOf(0, '0.00')).api),
  });
  try {
    await waitFor(() => empty.byTest('statement-empty').length > 0);
    t.deepEqual(
      [stateOf(empty.root), empty.byTest('statement-lines').length],
      [['empty'], 0],
      'nothing in the period: StateBlock empty, no table of zeros'
    );
    await empty.click('filters-clear');
    t.deepEqual(
      [
        empty.route().query.party,
        empty.route().query.from,
        empty.route().query.page,
      ],
      ['Sample Customer', undefined, undefined],
      'Clear: this month again, the party kept'
    );
  } finally {
    empty.unmount();
  }
  const balance = await mountPage(path.join(pages, 'PartyStatement.vue'), {
    route: `/statement?party=${encodeURIComponent('Sample Customer')}`,
    mocks: mocks(statementApi(statementOf(0, '7.00')).api),
  });
  try {
    await waitFor(() => balance.byTest('statement-lines').length > 0);
    t.deepEqual(
      [
        stateOf(balance.root),
        balance.byTest('statement-none').length,
        rowBalance(balance, 'statement-closing') !== null,
      ],
      [['ready'], 1, true],
      'a balance and no lines: the table stays (opening, none, closing)'
    );
  } finally {
    balance.unmount();
  }
});

/** n synthetic leads. */
const leadsOf = (n: number) =>
  Array.from({ length: n }, (_, i) => ({
    name: `Sample Lead ${100 + i}`,
    status: 'Open',
    email: null,
    mobile: null,
    customer: i === 0 ? 'Sample Customer' : null,
  }));

test('task ga2: Contacts: the party is the tab’s own row with Clear; Leads: Status in a FilterBar, 25 a page, a new status at page 1', async (t) => {
  signIn();
  const { api, calls } = stubApi((view, q) =>
    view === 'leads'
      ? { leads: { count: 30, truncated: false, leads: leadsOf(30) } }
      : {
          contacts: {
            company: {
              companyName: 'Sample Roasters',
              email: null,
              phone: null,
              address: null,
            },
            party: q.party
              ? {
                  party: q.party,
                  role: 'Customer',
                  email: null,
                  phone: null,
                  address: null,
                }
              : null,
          },
          history: [],
        }
  );
  const c = await mountPage(path.join(pages, 'Contacts.vue'), {
    route: '/contacts?party=Sample%20Customer',
    mocks: mocks(api),
  });
  try {
    await waitFor(() => c.where('data-contact', 'party').length > 0);
    t.deepEqual(
      [c.byTest('party-name').length, c.byTest('filter-bar').length],
      [1, 0],
      'the party field in view, no FilterBar on the Contacts tab'
    );
    await c.click('party-clear');
    t.equal(c.route().query.party, undefined, 'Clear: the company’s alone');
  } finally {
    c.unmount();
  }
  const l = await mountPage(path.join(pages, 'Contacts.vue'), {
    route: '/contacts?tab=leads&status=Open&page=2',
    mocks: mocks(api),
  });
  try {
    await waitFor(() => l.byTest('lead-link').length > 0);
    t.deepEqual(
      [
        l.byTest('lead-link').length,
        l.text('pager-count'),
        calls.filter(([, v]) => v === 'leads').map(([, , q]) => q.status),
      ],
      [
        5,
        `${en('contacts.leadCount.other', { count: 30 })} · Showing 26–30`,
        ['Open'],
      ],
      'page 2 of 30 leads; the status asked of the view'
    );
    await l.click('filters-clear');
    t.deepEqual(
      [l.route().query.status, l.route().query.page, l.route().query.tab],
      [undefined, undefined, 'leads'],
      'Clear: every status, page 1, the tab kept'
    );
  } finally {
    l.unmount();
  }
});

test('task ga2: a lead’s page: its status in the header, back to the leads; a lead that isn’t there is said in words', async (t) => {
  signIn();
  const name = 'Lan Sample (lead)';
  const ok = await mountPage(path.join(pages, 'LeadDetail.vue'), {
    route: `/leads/${encodeURIComponent(name)}`,
    props: { name },
    mocks: mocks(
      stubApi(() => ({
        lead: {
          name,
          status: 'Converted',
          email: null,
          mobile: null,
          address: null,
          customer: 'Lan Sample',
        },
      })).api
    ),
  });
  try {
    await waitFor(() => ok.byTest('lead-status-badge').length > 0);
    const backLink = ok.one('page-back');
    const href = String(
      allNodes(backLink!).find((n) => n.props.href)?.props.href ??
        backLink?.props.href
    );
    t.deepEqual(
      [
        h1Of(ok.root),
        ok.text('lead-status-badge'),
        href.includes('/contacts') && href.includes('tab=leads'),
        flat(backLink).includes(en('contacts.tab.leads')),
      ],
      [name, en('lead.status.Converted'), true, true]
    );
  } finally {
    ok.unmount();
  }
  const gone = await mountPage(path.join(pages, 'LeadDetail.vue'), {
    route: `/leads/${encodeURIComponent(name)}`,
    props: { name },
    mocks: mocks({
      view: () =>
        Promise.reject(new ApiError(404, 'NOT_FOUND', 'No lead named that')),
    }),
  });
  try {
    await waitFor(() => gone.byTest('not-found').length > 0);
    t.deepEqual(
      [
        stateOf(gone.root),
        gone.text('not-found'),
        gone.byTest('state-retry').length,
      ],
      [['empty'], en('page.notFound'), 0]
    );
  } finally {
    gone.unmount();
  }
});

test('task ga2 (Product/UX ga2 ask 2 S2-1): a new page focuses the list without scrolling, then brings its top into view', async (t) => {
  const { toPageTop } = await import('../src/lib/listPage');
  const log: unknown[][] = [];
  const el = (name: string, tagName = 'DIV') => {
    const attrs: Record<string, string> = {};
    return {
      tagName,
      focus: (o?: unknown) => log.push([name, 'focus', o]),
      hasAttribute: (a: string) => a in attrs,
      setAttribute: (a: string, v: string) => {
        attrs[a] = v;
        log.push([name, 'set', a, v]);
      },
      scrollIntoView: (o?: unknown) => log.push([name, 'scroll', o]),
    };
  };
  const doc = (found: Record<string, unknown>) => ({
    querySelector: (sel: string) => found[sel] ?? null,
  });
  const box = el('box');
  const caption = el('caption', 'P');
  t.equal(
    toPageTop('#box', '#caption', doc({ '#box': box, '#caption': caption })),
    true,
    'focused the list'
  );
  t.deepEqual(
    log,
    [
      ['box', 'set', 'tabindex', '-1'],
      ['box', 'focus', { preventScroll: true }],
      ['caption', 'scroll', { block: 'start' }],
    ],
    'the box takes focus without scrolling; the caption above it scrolls to the top'
  );
  log.length = 0;
  toPageTop('#list', '#list', doc({ '#list': el('list') }));
  t.deepEqual(
    log.map((l) => l.slice(0, 2)),
    [
      ['list', 'set'],
      ['list', 'focus'],
      ['list', 'scroll'],
    ],
    'no top of its own: the list itself scrolls to the top'
  );
  t.equal(toPageTop('#gone', '#gone', doc({})), false, 'no list: nothing');
  t.end();
});

test('task ga2 (Product/UX ga2 ask 2 S3-1): an unknown party is NOT_FOUND on the party field, and nothing else is', (t) => {
  const { isUnknownParty } =
    require('../src/lib/pageState') as typeof import('../src/lib/pageState');
  const notFound = (field: string) =>
    new ApiError(404, 'NOT_FOUND', `${field}: no such thing`, { field });
  t.deepEqual(
    [
      isUnknownParty(notFound('party')),
      isUnknownParty(notFound('invoice')),
      isUnknownParty(
        new ApiError(400, 'VALIDATION_ERROR', 'party: bad', { field: 'party' })
      ),
      isUnknownParty(new Error('party')),
      isUnknownParty(null),
    ],
    [true, false, false, false, false]
  );
  t.end();
});

/** A view that refuses the party as the server does (NOT_FOUND on party). */
const unknownPartyApi = (answer: (view: string) => unknown) =>
  stubApi((view, q) => {
    if (q.party === 'Nobody Here')
      throw new ApiError(
        404,
        'NOT_FOUND',
        'party: Party "Nobody Here" does not exist',
        {
          field: 'party',
          issues: [
            { field: 'party', message: 'Party "Nobody Here" does not exist' },
          ],
        }
      );
    return answer(view);
  });

test('task ga2 (Product/UX ga2 ask 2 S3-1): a name that isn’t a party is said at its field on the statement and Contacts, with no error and no Try again', async (t) => {
  signIn();
  const words = en('statement.partyUnknown', { party: 'Nobody Here' });
  const st = await mountPage(path.join(pages, 'PartyStatement.vue'), {
    route: '/statement?party=Nobody%20Here&from=2026-11-01&to=2026-11-30',
    mocks: mocks(
      unknownPartyApi((view) =>
        view === 'contacts'
          ? { contacts: { party: { role: 'Customer' } } }
          : { partyStatement: statementOf(0, '0.00') }
      ).api
    ),
  });
  try {
    await waitFor(() => st.byTest('field-error').length > 0);
    t.deepEqual(
      [
        flat(st.one('field-error')),
        st.one('statement-party')?.props['aria-invalid'],
        stateOf(st.root),
        st.byTest('state-retry').length,
        textOf(st.root).includes('does not exist'),
      ],
      [words, true, [], 0, false],
      'statement: the words at the party field, the field invalid; no StateBlock, no Try again, not the server’s English'
    );
  } finally {
    st.unmount();
  }
  const ct = await mountPage(path.join(pages, 'Contacts.vue'), {
    route: '/contacts?party=Nobody%20Here',
    mocks: mocks(
      unknownPartyApi(() => ({
        contacts: {
          company: {
            companyName: 'Sample Roasters',
            email: null,
            phone: null,
            address: null,
          },
          party: null,
        },
        history: [],
      })).api
    ),
  });
  try {
    await waitFor(() => ct.byTest('field-error').length > 0);
    t.deepEqual(
      [
        flat(ct.one('field-error')),
        ct.one('party-name')?.props['aria-invalid'],
        stateOf(ct.root),
        ct.byTest('state-retry').length,
        textOf(ct.root).includes('does not exist'),
      ],
      [words, true, [], 0, false],
      'Contacts: the same, at its party field'
    );
    t.equal(
      flat(ct.one('party-clear')),
      en('contacts.companyOnly'),
      'its Clear says what it shows: the company only'
    );
    await ct.click('party-clear');
    await waitFor(() => ct.byTest('field-error').length === 0);
    t.deepEqual(
      [ct.route().query.party, stateOf(ct.root)],
      [undefined, ['ready']],
      'Clear: the company’s contacts again, the words gone'
    );
  } finally {
    ct.unmount();
  }
});

test('task ga2 (Product/UX ga2 ask 2 S3-2): E-invoices: a new filter keeps the bar, the counts and the list shown while it reads', async (t) => {
  signIn();
  const { EINV_LIST } = await import('../gallery/sample/einvoices');
  let reads = 0;
  const { api } = stubApi(() => {
    reads++;
    // The first read answers; the next one (the filter's) never does.
    return reads === 1
      ? { einvoices: { ...EINV_LIST, truncated: false } }
      : new Promise(() => undefined);
  });
  const m = await mountPage(path.join(pages, 'EInvoices.vue'), {
    route: '/einvoices',
    mocks: mocks(api),
  });
  try {
    await waitFor(() => m.byTest('einvoice-row').length > 0);
    const rows = m.byTest('einvoice-row').length;
    await m.push('/einvoices?from=2026-11-01');
    await waitFor(() => reads === 2);
    t.deepEqual(
      [
        stateOf(m.root),
        m.byTest('filter-bar').length,
        m.byTest('einvoice-count').length > 0,
        m.byTest('einvoice-row').length,
      ],
      [['ready'], 1, true, rows],
      'while the filter reads: still ready, the FilterBar, the counts and the rows shown'
    );
  } finally {
    m.unmount();
  }
});

// ------------------------------------------------------------ (new tests above)
test('teardown: the pages compiled here, bound to the focus stand-in, are forgotten', (t) => {
  t.ok(forgetCompiled() > 0, 'compiled SFCs forgotten');
  t.end();
});
