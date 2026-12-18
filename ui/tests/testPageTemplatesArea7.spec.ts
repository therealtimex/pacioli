/**
 * Task ga6 (G3 area 7, issue 163), piece 1: Agent activity and the Lists
 * pages on their templates (docs/design.md, Page templates).
 *
 * - Each page's title is PageHeader's one h1, there while it reads; a read
 *   that fails is StateBlock's error in words, and Try again reads again.
 * - A price list and a customer's loyalty points are records: titled from
 *   the address, back to where they were opened from, and places to come
 *   back to, named by the record (Product/UX ga6 Q1).
 * - Agent activity keeps "Older activity" (no total to page by): focus
 *   stays on it while there are more, and moves to the first row it added
 *   once it goes (Product/UX ga6 S4-1).
 * - Pricing pages by 25 and "Show disabled" is a filter: Clear drops it
 *   and the page.
 * - The notices' levels: attention at the item, note for a fact.
 *
 * Synthetic only: no server, the API stubbed.
 */
import path from 'path';
import test from 'tape';
import { ApiError } from '../src/lib/api';
import { translate } from '../src/lib/i18n';
import { allNodes, forgetCompiled, mountPage, textOf, waitFor } from './sfc';
import type { TestNode } from './sfc';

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
          try {
            return Promise.resolve(mode(view, q));
          } catch (e) {
            return Promise.reject(e);
          }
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
const levelOf = (n: TestNode | null | undefined) =>
  n ? String(n.props['data-level'] ?? '') : '';

const LIST = 'Bán lẻ 2026 (sample)';
const PARTY = 'Roy Sample';

/** Each page, its address and props, and its title from the address. */
const PAGES: {
  file: string;
  route: string;
  props?: Record<string, unknown>;
  title: () => string;
  /** A list page: Refresh in the header. */
  refresh: boolean;
}[] = [
  {
    file: 'Activity.vue',
    route: '/activity',
    title: () => en('activity.title'),
    refresh: true,
  },
  {
    file: 'CsvImports.vue',
    route: '/csv-imports',
    title: () => en('csvImports.title'),
    refresh: true,
  },
  {
    file: 'TaxTemplates.vue',
    route: '/tax-templates',
    title: () => en('tax.title'),
    refresh: true,
  },
  {
    file: 'Dimensions.vue',
    route: '/dimensions',
    title: () => en('dims.title'),
    refresh: true,
  },
  {
    file: 'GroupAccounts.vue',
    route: '/group-accounts',
    title: () => en('groupRefs.title'),
    refresh: true,
  },
  {
    file: 'PricesUnits.vue',
    route: '/prices',
    title: () => en('prices.title'),
    refresh: true,
  },
  {
    file: 'PricesUnits.vue',
    route: '/prices?tab=units',
    title: () => en('prices.title'),
    refresh: true,
  },
  {
    file: 'PriceListDetail.vue',
    route: `/prices/${encodeURIComponent(LIST)}`,
    props: { name: LIST },
    title: () => LIST,
    refresh: false,
  },
  {
    file: 'Pricing.vue',
    route: '/pricing',
    title: () => en('pricing.title'),
    refresh: true,
  },
  {
    file: 'Pricing.vue',
    route: '/pricing?tab=coupons',
    title: () => en('pricing.title'),
    refresh: true,
  },
  {
    file: 'Loyalty.vue',
    route: '/loyalty',
    title: () => en('loyalty.title'),
    refresh: true,
  },
  {
    file: 'CustomerLoyalty.vue',
    route: `/loyalty/customer/${encodeURIComponent(PARTY)}`,
    props: { party: PARTY },
    title: () => en('loyalty.customerTitle', { party: PARTY }),
    refresh: false,
  },
];

test('task ga6: each page’s title is PageHeader’s one h1, StateBlock loading while it reads; the lists have Refresh', async (t) => {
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
          m.byTest('refresh').length,
        ],
        [p.title(), 1, true, p.refresh ? 1 : 0],
        `${p.route}: "${p.title()}" while loading`
      );
    } finally {
      m.unmount();
    }
  }
});

test('task ga6: a failed read is StateBlock’s error, in words without the code, and Try again reads again', async (t) => {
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
        `${p.route}: the title stays, the failure in words, Try again reads again`
      );
    } finally {
      m.unmount();
    }
  }
});

test('task ga6 (Q1): a price list and a customer’s points are places to come back to, named by the record', async (t) => {
  signIn();
  const { createMemoryHistory, createRouter } = await import('vue-router');
  const { openedFrom } = await import('../src/lib/backLink');
  const page = { render: () => null };
  const router = createRouter({
    history: createMemoryHistory(),
    routes: [
      { path: '/prices/:name', name: 'price-list', component: page },
      {
        path: '/loyalty/customer/:party',
        name: 'customer-loyalty',
        component: page,
      },
      { path: '/items', name: 'items', component: page },
      { path: '/doc/:name', name: 'invoice', component: page },
    ],
  });
  const backFrom = async (previous: string) => {
    await router.push({ name: 'items' });
    // The app's hash history keeps the previous address as `back`; the
    // tests' memory history keeps none, so it is set as the hash history
    // would (as tasks ga1 and ga2's specs do).
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    (router.options.history as any).state = { back: previous };
    const b = openedFrom(router, router.currentRoute.value.fullPath);
    return b && [router.resolve(b.to).name, b.label];
  };
  t.deepEqual(
    [
      await backFrom(`/prices/${encodeURIComponent(LIST)}`),
      await backFrom(`/loyalty/customer/${encodeURIComponent(PARTY)}`),
    ],
    [
      ['price-list', LIST],
      ['customer-loyalty', en('loyalty.customerTitle', { party: PARTY })],
    ],
    'an item opened from a price list goes back to it by its name; an invoice opened from a customer’s points, to "Loyalty points: <customer>"'
  );
  t.end();
});

test('task ga6 (Q1): a price list’s header: its name, Enabled, its "for" line; back to Prices & units; an old link is not found', async (t) => {
  signIn();
  const rates = Array.from({ length: 30 }, (_, i) => ({
    item: `Sample item ${i + 1}`,
    unit: 'Unit',
    rate: '10.00',
  }));
  const { api } = stubApi(() => ({
    priceList: { name: LIST, enabled: true, for: 'Sales', prices: rates },
  }));
  const m = await mountPage(path.join(pages, 'PriceListDetail.vue'), {
    route: `/prices/${encodeURIComponent(LIST)}?page=2`,
    props: { name: LIST },
    mocks: mocks(api),
  });
  try {
    await waitFor(() => m.byTest('price-list-rates').length > 0);
    const rows = allNodes(m.one('price-list-rates')!).filter(
      (n) => n.tag === 'tr' && n.children.some((c) => c.tag === 'td')
    );
    t.deepEqual(
      [
        h1Of(m.root),
        flat(m.one('price-list-status')),
        flat(m.one('page-back')),
        flat(
          allNodes(m.root).find((n) => n.props.class === 'ui-page-header-intro')
        ),
        rows.length,
        m.text('pager-count'),
      ],
      [
        LIST,
        en('prices.enabled'),
        `← ${en('prices.title')}`,
        en('prices.for.Sales'),
        5,
        `${en('prices.rateCount.other', { count: 30 })} · Showing 26–30`,
      ],
      'the record’s header; page 2 of the rates: 5 of 30'
    );
  } finally {
    m.unmount();
  }
  const gone = await mountPage(path.join(pages, 'PriceListDetail.vue'), {
    route: '/prices/Old',
    props: { name: 'Old' },
    mocks: mocks(
      stubApi(() => {
        throw new ApiError(404, 'NOT_FOUND', 'No such price list.');
      }).api
    ),
  });
  try {
    await waitFor(() => stateOf(gone.root).includes('empty'));
    t.deepEqual(
      [h1Of(gone.root), flat(gone.one('not-found'))],
      ['Old', en('page.notFound')],
      'an old link: the name from the address, and not found'
    );
  } finally {
    gone.unmount();
  }
});

/** n synthetic agent actions, newest first. */
const actionsOf = (n: number, from = 0) =>
  Array.from({ length: n }, (_, i) => ({
    idempotencyKey: `sample-${from + i}`,
    tool: 'create_sales_invoice',
    status: 'completed',
    agentId: 'sample-agent',
    reason: 'A sample sale.',
    error: null,
    referenceType: 'SalesInvoice',
    referenceName: `SINV-${1000 + from + i}`,
    attempts: 1,
    created: '2026-11-30T03:00:00.000Z',
    completedAt: '2026-11-30T03:00:01.000Z',
  }));

test('task ga6: Agent activity with nothing yet says what will show here', async (t) => {
  signIn();
  const { api } = stubApi((view) =>
    view === 'agent-actions' ? { actions: [], nextBefore: null } : null
  );
  const m = await mountPage(path.join(pages, 'Activity.vue'), {
    route: '/activity',
    mocks: mocks(api),
  });
  try {
    await waitFor(() => stateOf(m.root).includes('empty'));
    const block = flat(m.one('state-block'));
    t.deepEqual(
      [
        block.startsWith(en('activity.empty')),
        block.endsWith(en('activity.emptyHelp')),
        m.byTest('activity-table').length,
      ],
      [true, true, 0],
      'the empty state, not an empty table'
    );
  } finally {
    m.unmount();
  }
});

test('task ga6 (Product/UX S4-1): "Older activity" keeps focus while there are more, then moves it to the first row it added', async (t) => {
  signIn();
  const answers = [
    { actions: actionsOf(50), nextBefore: 'c1' },
    { actions: actionsOf(50, 50), nextBefore: 'c2' },
    { actions: actionsOf(3, 100), nextBefore: null },
  ];
  const { api, calls } = stubApi((view) =>
    view === 'agent-actions' ? answers.shift() : null
  );
  const m = await mountPage(path.join(pages, 'Activity.vue'), {
    route: '/activity',
    mocks: mocks(api),
  });
  try {
    await waitFor(() => m.byTest('activity-row').length === 50);
    focusAsked.length = 0;
    await m.click('more');
    await waitFor(() => m.byTest('activity-row').length === 100);
    await waitFor(() => focusAsked.length > 0);
    const first = focusAsked.splice(0);
    await m.click('more');
    await waitFor(() => m.byTest('activity-row').length === 103);
    await waitFor(() => focusAsked.length > 0);
    const second = focusAsked.splice(0);
    const befores = calls
      .filter(([, v]) => v === 'agent-actions')
      .map(([, , q]) => q.before);
    t.deepEqual(
      [first, second, m.byTest('more').length, befores],
      [
        [['ifStill', '[data-test="more"]', '[data-test="more"]']],
        [
          [
            'ifStill',
            '[data-test="activity-row"][data-index="100"]',
            '[data-test="more"]',
          ],
        ],
        0,
        [undefined, 'c1', 'c2'],
      ],
      'more to read: focus back on the button; none: on row 101, the first added; each read from the cursor'
    );
  } finally {
    m.unmount();
  }
});

const rulesOf = (n: number) =>
  Array.from({ length: n }, (_, i) => ({
    name: `PRLE-${1000 + i}`,
    title: `Sample rule ${i + 1}`,
    enabled: true,
    items: [{ item: 'Sample item', unit: null }],
    discount: { kind: 'percentage', value: '10' },
    priority: 1,
    couponOnly: false,
    minQuantity: null,
    maxQuantity: null,
    minAmount: null,
    maxAmount: null,
    validFrom: null,
    validTo: null,
  }));

test('task ga6: Pricing shows 25 a page; "Show disabled" is a filter, and Clear drops it and the page', async (t) => {
  signIn();
  const { api, calls } = stubApi((view) =>
    view === 'pricing-rules'
      ? { pricingRules: { count: 30, pricingRules: rulesOf(30) } }
      : { couponCodes: { count: 0, couponCodes: [] } }
  );
  const m = await mountPage(path.join(pages, 'Pricing.vue'), {
    route: '/pricing?disabled=1&page=2',
    mocks: mocks(api),
  });
  try {
    await waitFor(() => m.byTest('rule-row').length > 0);
    t.deepEqual(
      [
        m.byTest('rule-row').length,
        m.byTest('filters-clear').length,
        calls.find(([, v]) => v === 'pricing-rules')?.[2].includeDisabled,
      ],
      [5, 1, 'true'],
      'page 2: 5 rules of 30; Show disabled set, so Clear shows'
    );
    const reads = calls.length;
    await m.click('filters-clear');
    await waitFor(() => calls.length > reads);
    t.deepEqual(
      [m.route().query, calls[calls.length - 1][2].includeDisabled],
      [{}, undefined],
      'Clear: no disabled, no page; read again without them'
    );
  } finally {
    m.unmount();
  }
});

test('task ga6: the notices’ levels: attention at the item, note for a fact', async (t) => {
  signIn();
  const groups = await mountPage(path.join(pages, 'GroupAccounts.vue'), {
    route: '/group-accounts',
    mocks: mocks(
      stubApi(() => ({
        groupAccountReferences: {
          references: [
            {
              schemaName: 'Item',
              name: 'Sample item',
              fieldname: 'incomeAccount',
              account: 'Sample Income Group',
              fix: 'update_item',
            },
          ],
          entriesOnGroups: 1,
          entries: [
            {
              account: 'Sample Income Group',
              referenceType: 'JournalEntry',
              referenceName: 'JV-1001',
              debit: '0.00',
              credit: '10.00',
            },
          ],
        },
      })).api
    ),
  });
  let groupLevels: string[] = [];
  try {
    await waitFor(() => m2(groups, 'group-refs-some'));
    groupLevels = [
      levelOf(groups.one('group-refs-some')),
      levelOf(groups.one('group-entries-count')),
    ];
  } finally {
    groups.unmount();
  }
  const dims = await mountPage(path.join(pages, 'Dimensions.vue'), {
    route: '/dimensions',
    mocks: mocks(
      stubApi((view) => {
        if (view === 'profit-and-loss')
          throw new ApiError(503, 'UNAVAILABLE', 'The figures are busy.');
        return {
          costCenters: [
            {
              name: 'Sample Centre',
              parent: null,
              isGroup: false,
              disabled: false,
            },
          ],
          projects: [],
        };
      }).api
    ),
  });
  let dimsSaid: unknown[] = [];
  try {
    await waitFor(() => m2(dims, 'dims-cc-error'));
    dimsSaid = [
      levelOf(dims.one('dims-cc-error')),
      flat(dims.one('dims-cc-error')).includes('The figures are busy.'),
      dims.byTest('dims-cc-retry').length,
      dims.byTest('dims-cost-center').length,
    ];
  } finally {
    dims.unmount();
  }
  t.deepEqual(
    [groupLevels, dimsSaid],
    [
      ['attention', 'attention'],
      ['attention', true, 1, 1],
    ],
    'group accounts: each count an attention above its table; cost centres: the figures failing an attention with Try again, the tree still shown'
  );
});

/** Whether a page shows a test id yet (for waitFor). */
const m2 = (m: { byTest(id: string): unknown[] }, id: string) =>
  m.byTest(id).length > 0;

const loyaltyOf = (n: number) => ({
  party: PARTY,
  program: 'Sample program',
  points: n * 10,
  asOf: '2026-11-30',
  redeemable: n * 10 - 10,
  uncovered: [],
  entries: Array.from({ length: n }, (_, i) => ({
    invoice: `SINV-${2000 + i}`,
    date: '2026-11-01',
    points: 10,
    tier: null,
    expiryDate: null,
    lastDay: null,
    invoiceTotal: '100.00',
    redeemedValue: null,
  })),
});

test('task ga6 (Q1, S4-2): a customer’s points: the program in the header, the contact its action, As of a filter, not redeemable an attention, the entries 25 a page as cards when narrow', async (t) => {
  signIn();
  const { api, calls } = stubApi((view) =>
    view === 'loyalty-programs'
      ? { loyaltyPrograms: { loyaltyPrograms: [] } }
      : { customerLoyalty: loyaltyOf(30) }
  );
  const m = await mountPage(path.join(pages, 'CustomerLoyalty.vue'), {
    route: `/loyalty/customer/${encodeURIComponent(
      PARTY
    )}?asOf=2026-11-30&page=2`,
    props: { party: PARTY },
    mocks: mocks(api),
  });
  try {
    await waitFor(() => m.byTest('loyalty-entry').length > 0);
    const table = m.one('loyalty-entries');
    t.deepEqual(
      [
        h1Of(m.root),
        flat(m.one('loyalty-program-name')),
        flat(m.one('loyalty-contact')),
        flat(m.one('page-back')),
        levelOf(m.one('loyalty-not-redeemable')),
        m.byTest('loyalty-entry').length,
        String(table?.props.class ?? '').includes('tbl-cards-content'),
        m.byTest('filters-clear').length,
      ],
      [
        en('loyalty.customerTitle', { party: PARTY }),
        `${en('loyalty.program')}: Sample program`,
        en('loyalty.contact'),
        `← ${en('loyalty.title')}`,
        'attention',
        5,
        true,
        1,
      ],
      'the header, the notice, page 2 of the entries, As of set'
    );
    const reads = calls.length;
    await m.click('filters-clear');
    await waitFor(() => calls.length > reads);
    t.deepEqual(
      [m.route().query, calls[calls.length - 1][2].asOf],
      [{}, undefined],
      'Clear: today again (the server’s default), from page 1'
    );
  } finally {
    m.unmount();
  }
});

const importsOf = (n: number) =>
  Array.from({ length: n }, (_, i) => ({
    call: `sample-import-${i}`,
    agentId: 'sample-agent',
    reason: null,
    completedAt: '2026-11-30T03:00:00.000Z',
    mapping: 'Sample mapping',
    documentType: 'Party',
    dryRun: false,
    file: null,
    totals: null,
    documents: [],
  }));

test('task ga6 (verifier v1 S2-1): CSV imports: the count says how many; at the view’s 100, that they are the latest', async (t) => {
  signIn();
  const said: string[] = [];
  for (const n of [30, 100]) {
    const { api } = stubApi(() => ({
      mappings: [],
      fields: {},
      imports: importsOf(n),
      history: null,
    }));
    const m = await mountPage(path.join(pages, 'CsvImports.vue'), {
      route: '/csv-imports',
      mocks: mocks(api),
    });
    try {
      await waitFor(() => m.byTest('csv-import').length > 0);
      said.push(m.text('pager-count').split(' · ')[0]);
    } finally {
      m.unmount();
    }
  }
  t.deepEqual(
    said,
    [
      en('csvImports.importCount.other', { count: 30 }),
      en('csvImports.importCountLatest', { count: 100 }),
    ],
    '30: "30 imports"; 100 (the view’s cap): "The latest 100 imports", never "100 imports"'
  );
});

test('task ga6 (verifier v1 S4): "Older activity" that adds nothing moves focus to the last row', async (t) => {
  signIn();
  const answers = [
    { actions: actionsOf(50), nextBefore: 'c1' },
    { actions: [], nextBefore: null },
  ];
  const { api } = stubApi((view) =>
    view === 'agent-actions' ? answers.shift() : null
  );
  const m = await mountPage(path.join(pages, 'Activity.vue'), {
    route: '/activity',
    mocks: mocks(api),
  });
  try {
    await waitFor(() => m.byTest('activity-row').length === 50);
    focusAsked.length = 0;
    await m.click('more');
    await waitFor(() => focusAsked.length > 0);
    t.deepEqual(
      [focusAsked.splice(0), m.byTest('more').length],
      [
        [
          [
            'ifStill',
            '[data-test="activity-row"][data-index="49"]',
            '[data-test="more"]',
          ],
        ],
        0,
      ],
      'the button goes; focus to row 50, the last'
    );
  } finally {
    m.unmount();
  }
});

test('task ga6 (Product/UX ga6 S4-2): a failed "Older activity" keeps the rows, says so, and puts focus back on the button', async (t) => {
  signIn();
  let n = 0;
  const { api } = stubApi((view) => {
    if (view !== 'agent-actions') return null;
    if (n++ === 0) return { actions: actionsOf(50), nextBefore: 'c1' };
    throw new ApiError(503, 'UNAVAILABLE', 'The server is busy.');
  });
  const m = await mountPage(path.join(pages, 'Activity.vue'), {
    route: '/activity',
    mocks: mocks(api),
  });
  try {
    await waitFor(() => m.byTest('activity-row').length === 50);
    focusAsked.length = 0;
    await m.click('more');
    await waitFor(() => focusAsked.length > 0);
    t.deepEqual(
      [
        focusAsked.splice(0),
        m.byTest('activity-row').length,
        m.byTest('more').length,
        flat(m.root).includes('The server is busy.'),
      ],
      [[['ifStill', '[data-test="more"]', '[data-test="more"]']], 50, 1, true],
      'the 50 rows stay, the failure in words, focus back on Older activity'
    );
  } finally {
    m.unmount();
  }
});

test('task ga6 (Product/UX ga6 S4-1): a date range’s days, each kept whole', async (t) => {
  signIn();
  const { dateRangeDays, day } = await import('../src/lib/format');
  t.deepEqual(
    [
      dateRangeDays('2026-11-15', '2026-12-31'),
      dateRangeDays('2026-11-15', '2026-11-15'),
      dateRangeDays(null, null),
    ],
    [[day('2026-11-15'), day('2026-12-31')], [day('2026-11-15')], []],
    'two days, one when they are the same, none'
  );
});
