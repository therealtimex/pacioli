/**
 * Task ga7 (G3 area 8, issue 164): the stock pages on the Report template
 * (docs/design.md, Page templates; plan team/task/ga7/plan.md, piece 2).
 *
 * - PageHeader's one h1, no back link; StateBlock while it reads, and a
 *   failure in words with Try again;
 * - Stock balance and Stock ledger: one FilterBar form, applied together;
 *   Clear empties the address; the valuation method a note;
 * - Stock ledger: 50 lines a page, the range sentence as the Pager's
 *   count, a new filter from page 1;
 * - Stock tie: As at applies on change; doesn't tie: an attention right
 *   above the figures;
 * - Stock trace: before a lookup, the empty state asks for one and the bar
 *   is open; movements 50 a page; a serial that disagrees, an attention;
 * - Received not billed: the page's sums disagreeing is the one stop,
 *   first under the header; no tie, an attention above the figures;
 *   receipts 25 a page with their count.
 *
 * Piece 3, the List template (Month end, Fixed assets, Schedules):
 * - PageHeader with Refresh; Month end's lock read is the page's
 *   StateBlock (failed: Try again reads it again); its check a StateBlock
 *   of its own, not ready an attention, a left-out account an attention;
 *   the history 25 a page with its count;
 * - Fixed assets and Schedules: As at on change; doesn't tie, an
 *   attention right above the register or the schedules; cards while the
 *   content is under 52 rem.
 *
 * All names and figures are made up (shared rule 9). No server.
 */
import path from 'path';
import test from 'tape';
import { ApiError } from '../src/lib/api';
import { translate } from '../src/lib/i18n';
import * as focusHeading from '../src/lib/focusHeading';
import * as listPage from '../src/lib/listPage';
import { day, when, wholeParts } from '../src/lib/format';
import {
  allNodes,
  forgetCompiled,
  mountPage,
  settle,
  textOf,
  waitFor,
} from './sfc';
import type { TestNode } from './sfc';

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
    role: 'approver',
    name: 'Chu Mau (synthetic)',
    cashier: null,
    lang: 'en',
    companyView: null,
    company: { id: 'sample', name: 'Sample Stock Co.', currency: 'USD' },
  });
}

/** An API that holds, fails, or answers a view by its name; calls recorded. */
function stubApi(
  mode:
    | 'hold'
    | 'fail'
    | ((view: string, q: Record<string, unknown>, method: string) => unknown)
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
          calls.push([view, q]);
          if (mode === 'hold') return new Promise(() => undefined);
          if (mode === 'fail')
            return Promise.reject(
              new ApiError(503, 'UNAVAILABLE', 'The server is busy.')
            );
          try {
            return Promise.resolve(mode(view, q, String(name)));
          } catch (err) {
            return Promise.reject(err);
          }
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
    handleError: (e: unknown) =>
      e instanceof ApiError ? `${e.code}: ${e.message}` : String(e),
  },
  'lib/focusHeading': {
    ...focusHeading,
    focusAfter: async () => true,
    focusAfterIfStill: async () => true,
  },
  // Where a page sends focus to a filter field: recorded, then done.
  'lib/listPage': {
    ...listPage,
    focusFirstFilter: (id: string) => {
      filterFocus.push(id);
      listPage.focusFirstFilter(id);
    },
  },
});
const filterFocus: string[] = [];

test('setup: the pages and their parts compile afresh, bound to the stand-ins', (t) => {
  forgetCompiled();
  t.end();
});

const flat = (n: TestNode | null | undefined) =>
  n ? textOf(n).replace(/\s+/g, ' ').trim() : '';
/**
 * Task ga8 (issue 169, Product/UX ga8 ask 1): a value kept whole is one
 * nowrap span (WholeText) holding exactly it, and no word joiner is left
 * in the text a owner might copy.
 */
const wholeIn = (n: TestNode | null | undefined, value: string) =>
  !!n &&
  !/\u2060/.test(textOf(n)) &&
  allNodes(n).some(
    (x) => classesOf(x).includes('whitespace-nowrap') && flat(x) === value
  );
const h1s = (root: TestNode) => allNodes(root).filter((n) => n.tag === 'h1');
const stateOf = (root: TestNode) =>
  allNodes(root)
    .filter((n) => n.props.class === 'ui-state')
    .map((n) => String(n.props['data-state']));
const levelOf = (n: TestNode | null | undefined) =>
  n ? String(n.props['data-level'] ?? '') : '';
const classesOf = (n: TestNode | null | undefined) =>
  String(n?.props.class ?? '')
    .split(/\s+/)
    .filter(Boolean);
async function submit(form: TestNode | null) {
  if (!form) throw new Error('no form');
  await (form.props.onSubmit as (e: unknown) => unknown)({
    preventDefault() {},
  });
  await settle(6);
}
async function type(node: TestNode | null | undefined, value: string) {
  if (!node || typeof node.props.onInput !== 'function')
    throw new Error('no input');
  (node.props.onInput as (e: unknown) => void)({ target: { value } });
  await settle(6);
}
async function click(node: TestNode | null | undefined) {
  const f = node?.props.onClick;
  if (typeof f !== 'function') throw new Error('nothing to click');
  await (f as (e: unknown) => unknown)({ preventDefault() {} });
  await settle(6);
}

/* ------------------------------------------------------------ the views */

const money = (n: number) => n.toFixed(2);
const balanceView = (rows = 3) => ({
  asOf: '2026-06-30',
  valuationMethod: 'FIFO',
  rows: Array.from({ length: rows }, (_, i) => ({
    item: `Synthetic Widget ${i + 1}`,
    location: 'Main Store (synthetic)',
    quantity: 10 + i,
    value: money(100 + i),
  })),
  total: money(rows * 100 + (rows * (rows - 1)) / 2),
});
const ledgerView = (n: number, q: Record<string, unknown>) => ({
  fromDate: (q.fromDate as string) ?? null,
  toDate: (q.toDate as string) ?? '2026-06-30',
  count: n,
  entries: Array.from({ length: n }, (_, i) => ({
    date: '2026-06-01',
    item: 'Synthetic Widget 1',
    location: 'Main Store (synthetic)',
    quantity: 1,
    valueChange: '10.00',
    balanceQuantity: i + 1,
    balanceValue: money(10 * (i + 1)),
    referenceType: 'PurchaseReceipt',
    referenceName: `PR-SYN-${String(i + 1).padStart(4, '0')}`,
    // Issue 221: one purchase invoice's discount on goods still in stock.
    ...(i === 101
      ? {
          quantity: 0,
          valueChange: '-1.00',
          referenceType: 'PurchaseInvoice',
          referenceName: 'PI-SYN-0001',
          what: 'discountInStock',
        }
      : {}),
    // Issue 323: one debit note's units still in stock.
    ...(i === 102
      ? {
          quantity: 0,
          valueChange: '0.00',
          referenceType: 'PurchaseInvoice',
          referenceName: 'PI-SYN-0002',
          what: 'notedInStock',
        }
      : {}),
  })),
});
const tieView = (ties: boolean) => ({
  asOf: '2026-06-30',
  stockValue: '1000.00',
  ledger: ties ? '1000.00' : '990.00',
  accounts: [
    { account: '1561 Stock (synthetic)', balance: ties ? '1000.00' : '990.00' },
  ],
  difference: ties ? '0.00' : '10.00',
  ties,
});
const movement = (i: number) => ({
  date: '2026-05-01',
  referenceType: 'Shipment',
  referenceName: `SHP-SYN-${String(i + 1).padStart(4, '0')}`,
  location: 'Main Store (synthetic)',
  quantity: -1,
  value: '-10.00',
});
const batchView = (moves: number) => ({
  batch: 'LOT-SYN-1',
  item: 'Synthetic Widget 1',
  expiryDate: null,
  manufactureDate: null,
  asOf: '2026-06-30',
  locations: [
    { location: 'Main Store (synthetic)', quantity: 5, value: '50.00' },
  ],
  quantity: 5,
  value: '50.00',
  movements: Array.from({ length: moves }, (_, i) => movement(i)),
});
const serialView = (consistent: boolean) => ({
  serialNumber: 'SN-SYN-1',
  item: 'Synthetic Widget 1',
  status: 'Active',
  inStock: true,
  location: 'Main Store (synthetic)',
  consistent,
  asOf: '2026-06-30',
  movements: [movement(0)],
});
const receipt = (i: number) => ({
  receipt: `PR-SYN-${String(i + 1).padStart(4, '0')}`,
  receipts: [`PR-SYN-${String(i + 1).padStart(4, '0')}`],
  corrected: '0.00',
  correctedBy: [],
  date: '2026-06-01',
  lastDate: '2026-06-01',
  party: 'Synthetic Supplier',
  invoices: [],
  received: '10.00',
  billed: '0.00',
  open: '10.00',
  priceDifferences: [],
  // Issue 221: the first three have an old invoice's discount still here;
  // the second's correction is drafted, the third's can't post as it stands.
  ...(i < 3
    ? {
        discountsNotCleared: [
          {
            invoice: `PINV-SYN-${i + 1}`,
            discount: '1.00',
            draft: i ? `JV-SYN-${i}` : null,
            stale: i === 2,
          },
        ],
      }
    : {}),
});
/** Received not billed: `n` receipts of 10.00 open; balance as given. */
const rnbView = (n: number, balance: string, ties: boolean) => ({
  asOf: '2026-06-30',
  account: '3388 Received not billed (synthetic)',
  receipts: Array.from({ length: n }, (_, i) => receipt(i)),
  unattributed: [],
  balance,
  ties,
});

/* ------------------------------------------------------------ the pages */

const STOCK: { file: string; route: string; title: string }[] = [
  {
    file: 'StockBalance.vue',
    route: '/stock/balance',
    title: 'stock.balance.title',
  },
  {
    file: 'StockLedger.vue',
    route: '/stock/ledger',
    title: 'stock.ledger.title',
  },
  { file: 'StockTie.vue', route: '/stock/tie', title: 'stock.tie.title' },
  {
    file: 'StockTrace.vue',
    route: '/stock/trace?batch=LOT-SYN-1',
    title: 'stock.trace.title',
  },
  {
    file: 'ReceivedNotBilled.vue',
    route: '/stock/received-not-billed',
    title: 'rnb.title',
  },
];

test('task ga7: each stock page’s title is PageHeader’s one h1, no back link, StateBlock loading while it reads', async (t) => {
  signIn();
  for (const p of STOCK) {
    const { api } = stubApi('hold');
    const m = await mountPage(path.join(pages, p.file), {
      route: p.route,
      mocks: mocks(api),
    });
    try {
      t.deepEqual(
        [
          flat(h1s(m.root)[0]),
          h1s(m.root).length,
          !!m.one('page-back'),
          stateOf(m.root).includes('loading'),
        ],
        [en(p.title), 1, false, true],
        `${p.file}: "${en(p.title)}", no back link, loading`
      );
    } finally {
      m.unmount();
    }
  }
});

test('task ga7: a failed read is StateBlock’s error, in words without the code, and Try again reads again', async (t) => {
  signIn();
  for (const p of STOCK) {
    const { api, calls } = stubApi('fail');
    const m = await mountPage(path.join(pages, p.file), {
      route: p.route,
      mocks: mocks(api),
    });
    try {
      await waitFor(() => stateOf(m.root).includes('error'));
      const text = flat(m.root);
      const reads = calls.length;
      const retry = allNodes(m.root).find(
        (n) => n.props['data-test'] === 'state-retry'
      );
      await click(retry);
      t.deepEqual(
        [
          text.includes('The server is busy.'),
          text.includes('UNAVAILABLE'),
          calls.length > reads,
        ],
        [true, false, true],
        `${p.file}: the failure in words, no code; Try again reads again`
      );
    } finally {
      m.unmount();
    }
  }
});

test('task ga7: Stock balance: one FilterBar form; Clear empties the address; the method is a note; empty with a filter offers Clear', async (t) => {
  signIn();
  let rows = 3;
  const s = stubApi((v) =>
    v === 'stock-balance' ? { stockBalance: balanceView(rows) } : {}
  );
  const m = await mountPage(path.join(pages, 'StockBalance.vue'), {
    route: '/stock/balance?item=Synthetic%20Widget%201',
    mocks: mocks(s.api),
  });
  try {
    await waitFor(() => stateOf(m.root).includes('ready'));
    const bar = m.one('filter-bar');
    t.ok(
      bar && allNodes(bar).some((n) => n.props['data-test'] === 'stock-apply'),
      'Apply is in the FilterBar'
    );
    t.equal(levelOf(m.one('stock-method')), 'note', 'the method is a note');
    t.ok(m.before('stock-method', 'stock-balance-table'), 'above the table');
    rows = 0;
    await m.push('/stock/balance?item=Nothing%20here');
    await waitFor(() => stateOf(m.root).includes('empty'));
    t.ok(
      m.one('stock-none') && m.one('stock-empty-clear'),
      'empty, with Clear'
    );
    await click(m.one('stock-empty-clear'));
    await waitFor(() => Object.keys(m.route().query).length === 0);
    t.deepEqual(m.route().query, {}, 'Clear: no filter, today');
  } finally {
    m.unmount();
  }
});

test('task ga7: Stock ledger: 50 lines a page, the range as the Pager’s count, cards while the content is narrow; a new filter from page 1', async (t) => {
  signIn();
  const s = stubApi((v, q) =>
    v === 'stock-ledger'
      ? { stockLedger: ledgerView(120, q) }
      : v === 'stock-balance'
      ? { stockBalance: balanceView() }
      : {}
  );
  const m = await mountPage(path.join(pages, 'StockLedger.vue'), {
    route: '/stock/ledger?fromDate=2026-06-01&toDate=2026-06-30&page=3',
    mocks: mocks(s.api),
  });
  try {
    await waitFor(() => m.byTest('stock-entry').length > 0);
    const count = flat(m.one('pager-count'));
    t.deepEqual(
      [
        m.byTest('stock-entry').length,
        flat(m.byTest('stock-entry')[0]).includes('PR-SYN-0101'),
        count.includes(flat(m.one('stock-range'))),
        count.includes('101'),
        classesOf(m.one('stock-ledger-table')).includes('tbl-cards-content'),
      ],
      [20, true, true, true, true],
      'page 3 of 120: lines 101–120; the range sentence in the count'
    );
    t.deepEqual(
      m.byTest('stock-entry-what').map((w) => flat(w).trim()),
      [
        "The purchase invoice's discount on goods still in stock",
        'A debit note for goods still in stock: they keep their value',
      ],
      "issues 221, 323: a purchase invoice's row of no quantity says what it is"
    );
    await submit(m.one('stock-form'));
    await waitFor(() => m.route().query.page === undefined);
    t.equal(m.route().query.fromDate, '2026-06-01', 'Apply keeps the filters');
    t.equal(m.route().query.page, undefined, 'and starts at page 1');
  } finally {
    m.unmount();
  }
});

test('task ga7: Stock tie: As at applies on change; doesn’t tie, an attention right above the figures; ties, an ok Alert', async (t) => {
  signIn();
  let ties = false;
  const s = stubApi((v) =>
    v === 'stock-value-tie' ? { stockValueTie: tieView(ties) } : {}
  );
  const m = await mountPage(path.join(pages, 'StockTie.vue'), {
    route: '/stock/tie?asOf=2026-06-30',
    mocks: mocks(s.api),
  });
  try {
    await waitFor(() => stateOf(m.root).includes('ready'));
    t.deepEqual(
      [
        levelOf(m.one('stock-no-tie')),
        m.before('stock-no-tie', 'stock-tie-figures'),
        m.where('data-level', 'stop').length,
      ],
      ['attention', true, 0],
      'no tie: an attention above the figures, no stop'
    );
    ties = true;
    const date = allNodes(m.root).find(
      (n) => n.props['data-test'] === 'bar-date'
    );
    const reads = s.calls.length;
    await type(date, '2026-05');
    t.equal(s.calls.length, reads, 'half a date: no read');
    await type(date, '2026-05-31');
    await waitFor(() => !!m.one('stock-ties'));
    t.deepEqual(
      [
        m.route().query.asOf,
        s.calls[s.calls.length - 1][1].asOf,
        !!m.one('stock-no-tie'),
      ],
      ['2026-05-31', '2026-05-31', false],
      'a whole date: into the address, read as at it; it ties'
    );
  } finally {
    m.unmount();
  }
});

test('task ga7: Stock trace: before a lookup, the empty state asks and the bar is open; movements 50 a page; a serial that disagrees is an attention', async (t) => {
  signIn();
  const s = stubApi((v) =>
    v === 'batch'
      ? { batch: batchView(60) }
      : v === 'serial'
      ? { serial: serialView(false) }
      : {}
  );
  const m = await mountPage(path.join(pages, 'StockTrace.vue'), {
    route: '/stock/trace',
    mocks: mocks(s.api),
  });
  try {
    await settle(6);
    t.deepEqual(
      [
        stateOf(m.root),
        flat(m.one('trace-ask')),
        m.one('filters-fields')?.props['data-open'],
        s.calls.length,
      ],
      [['empty'], en('stock.trace.ask'), true, 0],
      'nothing asked: the empty state asks, the bar open, nothing read'
    );
    await m.push('/stock/trace?batch=LOT-SYN-1');
    await waitFor(() => m.byTest('trace-movement').length > 0);
    t.deepEqual(
      [
        m.byTest('trace-movement').length,
        flat(m.one('pager-count')).includes('60'),
      ],
      [50, true],
      '60 movements: 50 on the first page'
    );
    await m.push('/stock/trace?batch=LOT-SYN-1&page=2');
    await waitFor(() => m.byTest('trace-movement').length === 10);
    t.ok(
      flat(m.byTest('trace-movement')[0]).includes('SHP-SYN-0051'),
      'page 2: from the 51st'
    );
    await m.push('/stock/trace?serial=SN-SYN-1');
    await waitFor(() => !!m.one('trace-inconsistent'));
    t.equal(
      levelOf(m.one('trace-inconsistent')),
      'attention',
      'a serial that disagrees: an attention in its card'
    );
  } finally {
    m.unmount();
  }
});

test('issues 459 and 460: Received not billed: goods receipts of one bill are one row; one that is corrected names by what; two items that even out are said', async (t) => {
  signIn();
  const [a, b, c] = [3, 4, 5].map((i) => receipt(i));
  const difference = (item: string, by: string) => ({
    ...{ item, invoice: 'PINV-SYN-9', quantity: 5, receiptRate: '8.00' },
    ...{ invoiceRate: '9.00', difference: by },
  });
  const v = {
    ...rnbView(0, '10.00', true),
    receipts: [
      {
        ...{ ...a, receipts: [a.receipt, 'PR-SYN-0099'] },
        ...{ date: '2026-05-04', lastDate: '2026-06-20' },
      },
      {
        ...{ ...b, received: '10.00', billed: '12.00', open: '0.00' },
        corrected: '2.00',
        correctedBy: [
          { referenceType: 'JournalEntry', referenceName: 'JV-SYN-7' },
        ],
      },
      {
        ...{ ...c, billed: '10.00', open: '0.00' },
        priceDifferences: [difference('A', '5.00'), difference('B', '-5.00')],
      },
      { ...receipt(6), billed: '10.00', open: '0.00', vatLeft: '1.00' },
      { ...receipt(7), vatLeft: '2.00' },
    ],
  };
  const s = stubApi((x) =>
    x === 'received-not-billed' ? { receivedNotBilled: v } : {}
  );
  const m = await mountPage(path.join(pages, 'ReceivedNotBilled.vue'), {
    route: '/stock/received-not-billed?asOf=2026-06-30',
    mocks: mocks(s.api),
  });
  try {
    await waitFor(() => m.byTest('rnb-receipt').length > 0);
    const rows = m.byTest('rnb-receipt').map(flat);
    t.equal(rows.length, 5);
    t.ok(rows[0].includes(`${a.receipt}, PR-SYN-0099`), rows[0]);
    t.ok(rows[0].includes('2026-05-04 – 2026-06-20'), 'from the first day on');
    t.notOk(rows[1].includes('–'), 'one goods receipt, one day');
    t.ok(
      flat(m.one('pager-count')).includes(
        en('rnb.receiptCount.other', { count: 6 })
      ),
      'six goods receipts in five rows'
    );
    const by = m.byTest('rnb-corrected').map(flat);
    t.equal(by.length, 1);
    t.ok(/Corrected by JV-SYN-7: \D*2\.00 in all/.test(by[0]), by[0]);
    t.equal(m.byTest('rnb-price-difference').length, 2);
    t.deepEqual(m.byTest('rnb-evens-out').map(flat), [en('rnb.evensOut')]);
    const vat = m.byTest('rnb-vat-left').map(flat);
    t.equal(vat.length, 2);
    t.ok(/1\.00 of VAT on these bills/.test(vat[0]), vat[0]);
    t.deepEqual(
      m.byTest('rnb-vat-evens-out').map(flat),
      [en('rnb.vatEvensOut')],
      'only where the sum is 0'
    );
  } finally {
    m.unmount();
  }
});

test('task ga7: Received not billed: the page’s sums disagreeing is the one stop, first under the header; no tie, an attention above the figures; 25 receipts a page with their count', async (t) => {
  signIn();
  // 30 receipts of 10.00 open = 300.00; the balance says 250.00, and the
  // view says it ties: the page's own sums disagree.
  const s = stubApi((v) =>
    v === 'received-not-billed'
      ? { receivedNotBilled: rnbView(30, '250.00', true) }
      : {}
  );
  const m = await mountPage(path.join(pages, 'ReceivedNotBilled.vue'), {
    route: '/stock/received-not-billed?asOf=2026-06-30',
    mocks: mocks(s.api),
  });
  try {
    await waitFor(() => m.byTest('rnb-receipt').length > 0);
    t.deepEqual(
      [
        m.where('data-level', 'stop').length,
        levelOf(m.one('rnb-disagree')),
        m.before('rnb-disagree', 'statement-bar'),
        m.byTest('rnb-receipt').length,
        flat(m.one('pager-count')).includes(
          en('rnb.receiptCount.other', { count: 30 })
        ),
      ],
      [1, 'stop', true, 25, true],
      'one stop, first; 25 of 30 receipts; "30 receipts"'
    );
    const left = m.byTest('rnb-discount-not-cleared').map(flat);
    t.deepEqual(
      [
        m.byTest('rnb-discounts-not-cleared').length,
        left.length,
        left[0].includes('PINV-SYN-1') &&
          left[0].includes('draft its correction'),
        left[1].includes('JV-SYN-1') &&
          left[1].includes('waiting for approval'),
        left[2].includes('JV-SYN-2') &&
          left[2].includes("can't post") &&
          left[2].includes('draft it again') &&
          !left[2].includes('waiting for approval'),
        // Product/UX S3-1: each drafted correction is a link.
        m.byTest('rnb-correction-link').map(flat),
      ],
      [3, 3, true, true, true, ['JV-SYN-1', 'JV-SYN-2']],
      `issue 221: an old invoice's discount still on the account, and its draft: ${left.join(
        ' | '
      )}`
    );
  } finally {
    m.unmount();
  }
  const s2 = stubApi((v) =>
    v === 'received-not-billed'
      ? { receivedNotBilled: rnbView(1, '5.00', false) }
      : {}
  );
  const m2 = await mountPage(path.join(pages, 'ReceivedNotBilled.vue'), {
    route: '/stock/received-not-billed?asOf=2026-06-30',
    mocks: mocks(s2.api),
  });
  try {
    await waitFor(() => !!m2.one('rnb-no-tie'));
    t.deepEqual(
      [
        levelOf(m2.one('rnb-no-tie')),
        m2.before('rnb-no-tie', 'rnb-figures'),
        m2.where('data-level', 'stop').length,
        flat(m2.one('pager-count')),
      ],
      ['attention', true, 0, en('rnb.receiptCount.one', { count: 1 })],
      'no tie (and the sums agree): an attention above the figures, no stop; "1 receipt"'
    );
  } finally {
    m2.unmount();
  }
});

test('task ga7: the stock tie is a statement’s 48 rem; the stock ledger stays full', async (t) => {
  const { PAGE_WIDTHS } = await import('../src/lib/nav');
  t.deepEqual(
    [
      PAGE_WIDTHS['stock-tie'],
      PAGE_WIDTHS['stock-ledger'],
      PAGE_WIDTHS['stock-balance'],
    ],
    ['48', 'full', '72'],
    'stock tie 48, stock ledger full, stock balance 72'
  );
  t.end();
});

/* ------------------------------------------ Product/UX ga7 ask 2 S4s */

test('task ga7 (Product/UX ask 2 S4-1), task ga8: a day in a sentence stays whole: an ISO day is one whole part; the slash and dot days never break, so need none', (t) => {
  signIn();
  for (const lang of ['en', 'vi', 'pl']) {
    const d = day('2026-06-30', lang);
    t.deepEqual(
      wholeParts(d)
        .filter((p) => p.whole)
        .map((p) => p.text),
      d.includes('-') ? [d] : [],
      `${lang}: ${d}`
    );
  }
  t.deepEqual(wholeParts(''), [], 'nothing for nothing');
  t.end();
});

test('task ga7 (Product/UX ask 2 S4-1, S4-2): the tie’s date stays whole; under the RNB stop no tie verdict contradicts the figures', async (t) => {
  signIn();
  const s = stubApi((v) =>
    v === 'stock-value-tie' ? { stockValueTie: tieView(false) } : {}
  );
  const m = await mountPage(path.join(pages, 'StockTie.vue'), {
    route: '/stock/tie?asOf=2026-06-30',
    mocks: mocks(s.api),
  });
  try {
    await waitFor(() => !!m.one('stock-no-tie'));
    t.ok(
      wholeIn(m.one('stock-no-tie'), day('2026-06-30')),
      'the attention’s date: whole'
    );
  } finally {
    m.unmount();
  }
  // 3 receipts of 10.00 open = 30.00. The view says it ties while the
  // sums are 5.00 apart, or says no tie while they agree: both the stop.
  for (const ties of [true, false]) {
    const s2 = stubApi((v) =>
      v === 'received-not-billed'
        ? { receivedNotBilled: rnbView(3, ties ? '25.00' : '30.00', ties) }
        : {}
    );
    const m2 = await mountPage(path.join(pages, 'ReceivedNotBilled.vue'), {
      route: '/stock/received-not-billed?asOf=2026-06-30',
      mocks: mocks(s2.api),
    });
    try {
      await waitFor(() => !!m2.one('rnb-figures'));
      t.deepEqual(
        [
          !!m2.one('rnb-disagree'),
          !!m2.one('rnb-ties'),
          !!m2.one('rnb-no-tie'),
        ],
        [true, false, false],
        `the stop (the view says ${
          ties ? 'it ties' : 'no tie'
        }): no tie verdict under it`
      );
    } finally {
      m2.unmount();
    }
  }
});

test('task ga7 (Product/UX ask 2 S4-1, S4-3, S4-4): Find with nothing typed goes to the name; a document number stays whole; no "Expires:" without a date in batch cards', async (t) => {
  signIn();
  const s = stubApi((v) =>
    v === 'batch'
      ? { batch: batchView(2) }
      : v === 'item-batches'
      ? {
          itemBatches: {
            item: 'Synthetic Widget 1',
            batches: [
              batchView(0),
              { ...batchView(0), batch: 'LOT-SYN-2', expiryDate: '2027-01-31' },
            ],
          },
        }
      : v === 'item-serials'
      ? {
          itemSerials: {
            item: 'Synthetic Widget 1',
            inStock: 0,
            serialNumbers: [],
          },
        }
      : {}
  );
  const m = await mountPage(path.join(pages, 'StockTrace.vue'), {
    route: '/stock/trace',
    mocks: mocks(s.api),
  });
  try {
    await settle(6);
    filterFocus.length = 0;
    const form = m.one('trace-form')!;
    await (form.props.onSubmit as (e: unknown) => unknown)({
      preventDefault() {},
    });
    await settle(4);
    t.deepEqual(
      [filterFocus, s.calls.length],
      [['trace-value'], 0],
      'Find, nothing typed: focus to the name field; nothing read'
    );
    await m.push('/stock/trace?batch=LOT-SYN-1');
    await waitFor(() => m.byTest('trace-movement').length > 0);
    const ids = allNodes(m.byTest('trace-movement')[0]).filter((n) =>
      classesOf(n).includes('id')
    );
    t.deepEqual(
      ids.map((n) => [flat(n), classesOf(n).includes('whitespace-nowrap')]),
      [['SHP-SYN-0001', true]],
      'the document number: whole'
    );
    await m.push('/stock/trace?item=Synthetic%20Widget%201');
    await waitFor(() => m.byTest('trace-item-batch').length === 2);
    const expiry = (row: TestNode) =>
      allNodes(row).find(
        (n) =>
          n.tag === 'td' && n.props['data-label'] === en('stock.trace.expires')
      )!;
    t.deepEqual(
      m
        .byTest('trace-item-batch')
        .map((r) => classesOf(expiry(r)).includes('cell-none')),
      [true, false],
      'no expiry date: the cell (and its label) left out of the card; a date kept'
    );
  } finally {
    m.unmount();
  }
});

/* ------------------------------------------ Product/UX ga7 ask 3 S3-1, S4-1 */

test('task ga7 (Product/UX ask 3 S3-1, S4-1): Schedules keeps each month whole and its no-tie date; Fixed assets’ no-tie date whole', async (t) => {
  signIn();
  const s = stubApi((v) => (v === 'allocations' ? allocations(false) : {}));
  const m = await mountPage(path.join(pages, 'Schedules.vue'), {
    route: '/schedules',
    mocks: mocks(s.api),
  });
  try {
    await waitFor(() => !!m.one('schedules-table'));
    t.deepEqual(
      [
        flat(m.one('schedule-from')),
        classesOf(m.one('schedule-from')).includes('whitespace-nowrap'),
        flat(m.one('schedule-to')),
        classesOf(m.one('schedule-to')).includes('whitespace-nowrap'),
        wholeIn(m.one('schedules-no-tie'), day('2026-06-30')),
      ],
      ['2026-01', true, '2026-12', true, true],
      'each month in a nowrap span; the attention’s date whole'
    );
  } finally {
    m.unmount();
  }
  const s2 = stubApi((v) => (v === 'fixed-assets' ? register(false) : {}));
  const m2 = await mountPage(path.join(pages, 'FixedAssets.vue'), {
    route: '/assets',
    mocks: mocks(s2.api),
  });
  try {
    await waitFor(() => !!m2.one('assets-no-tie'));
    t.ok(
      wholeIn(m2.one('assets-no-tie'), day('2026-06-30')),
      'Fixed assets: the attention’s date whole'
    );
  } finally {
    m2.unmount();
  }
});

test('issue 282: with every source cancelled, Schedules still shows an account that does not tie', async (t) => {
  signIn();
  for (const ties of [false, true]) {
    const none = {
      allocations: {
        ...allocations(ties).allocations,
        schedules: [],
        ledger: ties
          ? []
          : [
              {
                account: '242 Prepaid (synthetic)',
                ledger: '-200.00',
                remaining: '0.00',
              },
            ],
      },
    };
    const s = stubApi((v) => (v === 'allocations' ? none : {}));
    const m = await mountPage(path.join(pages, 'Schedules.vue'), {
      route: '/schedules',
      mocks: mocks(s.api),
    });
    try {
      await waitFor(
        () => !!(m.one('schedules-none') ?? m.one('schedules-tie'))
      );
      t.deepEqual(
        [
          !!m.one('schedules-none'),
          !!m.one('schedules-no-tie'),
          m.byTest('tie-row').map((r) => r.props['data-ties']),
          !!m.one('schedules-table'),
        ],
        ties ? [true, false, [], false] : [false, true, ['no'], false],
        ties
          ? 'nothing to compare: that there are none'
          : 'the notice and the account, and no empty table'
      );
    } finally {
      m.unmount();
    }
  }
});

test('task ga7 (Product/UX ask 3 S4-1): Month end keeps the last change’s time, the close button’s date and the drafts’ numbers whole', async (t) => {
  signIn();
  const at = '2026-12-15T12:43:00Z';
  const s = stubApi((_v, _q, method) =>
    method === 'periodLock'
      ? {
          periodLock: {
            ...lockOf(1).periodLock,
            lastChange: { ...change(0), at },
          },
        }
      : { periodClose: notReady }
  );
  const m = await mountPage(path.join(pages, 'MonthEnd.vue'), {
    route: '/month-end?from=2026-11-01&to=2026-11-30',
    mocks: mocks(s.api),
  });
  try {
    await waitFor(() => !!m.one('check-drafts') && !!m.one('lock-state'));
    const draftNumber = allNodes(m.one('check-drafts')!).find(
      (n) => n.tag === 'span' && flat(n) === 'SINV-SYN-1'
    );
    t.deepEqual(
      [
        flat(m.one('lock-state')).includes(when(at)),
        wholeIn(m.one('lock-state'), when(at).split(' ')[0]),
        wholeIn(m.one('close-send-ask'), day('2026-11-30')),
        classesOf(draftNumber).includes('whitespace-nowrap'),
      ],
      [true, true, true, true],
      'the last change’s time, the close button’s date, the draft’s number: whole'
    );
  } finally {
    m.unmount();
  }
});

test('task ga7, task ga8: only hyphen-joined values are kept whole; a time, a word’s hyphen and a spaced dash still break', (t) => {
  t.deepEqual(
    [
      wholeParts('at 2026-12-15 19:43 (Ho Chi Minh)'),
      wholeParts('SHPM-1002, a-b, 5 - 3'),
    ],
    [
      [
        { text: 'at ', whole: false },
        { text: '2026-12-15', whole: true },
        { text: ' 19:43 (Ho Chi Minh)', whole: false },
      ],
      [
        { text: 'SHPM-1002', whole: true },
        { text: ', a-b, 5 - 3', whole: false },
      ],
    ],
    'the date and the document number whole; the rest as words'
  );
  t.end();
});

/* ------------------------------------------------------------ piece 3 */

const LIST: { file: string; route: string; title: string }[] = [
  {
    file: 'MonthEnd.vue',
    route: '/month-end?from=2026-11-01&to=2026-11-30',
    title: 'close.title',
  },
  { file: 'FixedAssets.vue', route: '/assets', title: 'assets.title' },
  { file: 'Schedules.vue', route: '/schedules', title: 'schedules.title' },
];

test('task ga7: Month end, Fixed assets and Schedules: PageHeader’s one h1 with Refresh, no back link, StateBlock loading', async (t) => {
  signIn();
  for (const p of LIST) {
    const { api } = stubApi('hold');
    const m = await mountPage(path.join(pages, p.file), {
      route: p.route,
      mocks: mocks(api),
    });
    try {
      t.deepEqual(
        [
          flat(h1s(m.root)[0]),
          h1s(m.root).length,
          !!m.one('page-back'),
          flat(m.one('refresh')),
          stateOf(m.root).includes('loading'),
        ],
        [en(p.title), 1, false, en('list.refresh'), true],
        `${p.file}: "${en(p.title)}", Refresh, loading`
      );
    } finally {
      m.unmount();
    }
  }
});

/** One change to the lock, the i-th (oldest first). */
const change = (i: number) => ({
  auditRecord: `AUD-SYN-${String(i + 1).padStart(4, '0')}`,
  at: `2026-0${1 + (i % 9)}-01T08:00:00Z`,
  action: i % 2 ? 'reopen' : 'lock',
  before: null,
  after: '2026-01-31',
  approverKind: 'human',
  approverId: 'owner-synthetic',
  reason: `synthetic change ${i + 1}`,
});
const lockOf = (n: number) => ({
  periodLock: {
    lockDate: '2026-10-31',
    lastChange: null,
    history: Array.from({ length: n }, (_, i) => change(i)),
  },
});
const notReady = {
  fromDate: '2026-11-01',
  toDate: '2026-11-30',
  currency: 'USD',
  ready: false,
  drafts: {
    count: 1,
    documents: [
      {
        schemaName: 'SalesInvoice',
        name: 'SINV-SYN-1',
        date: '2026-11-03',
        party: 'Synthetic Customer',
      },
    ],
  },
  openApprovals: { count: 0, approvals: [], batches: [] },
  unreconciledBankLines: { count: 0, lines: [] },
  trialBalance: { balanced: true, totals: {} },
  lock: { lockDate: '2026-10-31', lastChange: null, periodLocked: false },
  yearEnd: null,
  statementCompleteness: {
    forms: [
      { form: 'VN-B02-DNN', fromDate: '2026-11-01', toDate: '2026-11-30' },
      { form: 'VN-B01a-DNN', asOf: '2026-11-30' },
    ],
    complete: false,
    warnings: [
      {
        form: 'VN-B02-DNN',
        account: '611',
        accountNumber: '611',
        label: '611 - Mua hàng (synthetic)',
        amount: '500.00',
        profitEffect: '500.00',
        words: { local: 'server words', en: 'server words' },
      },
    ],
  },
};

test('task ga7: Month end: a failed lock read is the page’s StateBlock error, and Try again reads it again', async (t) => {
  signIn();
  let fail = true;
  const s = stubApi((view, _q, method) => {
    if (method === 'periodLock') {
      if (fail) throw new ApiError(503, 'UNAVAILABLE', 'The server is busy.');
      return lockOf(0);
    }
    return { periodClose: notReady };
  });
  const m = await mountPage(path.join(pages, 'MonthEnd.vue'), {
    route: '/month-end?from=2026-11-01&to=2026-11-30',
    mocks: mocks(s.api),
  });
  try {
    await waitFor(() => stateOf(m.root).includes('error'));
    t.deepEqual(
      [flat(m.root).includes('UNAVAILABLE'), !!m.one('lock-state')],
      [false, false],
      'the failure in words; no lock card'
    );
    fail = false;
    await click(
      allNodes(m.root).find((n) => n.props['data-test'] === 'state-retry')
    );
    await waitFor(() => !!m.one('lock-state'));
    t.ok(m.one('lock-state'), 'Try again: the lock card');
  } finally {
    m.unmount();
  }
});

test('task ga7: Month end: not ready and a left-out account are attentions; the history 25 a page with its count; Refresh reads the lock and the check', async (t) => {
  signIn();
  const s = stubApi((view, _q, method) =>
    method === 'periodLock' ? lockOf(30) : { periodClose: notReady }
  );
  const m = await mountPage(path.join(pages, 'MonthEnd.vue'), {
    route: '/month-end?from=2026-11-01&to=2026-11-30',
    mocks: mocks(s.api),
  });
  try {
    await waitFor(() => !!m.one('check-ready') && !!m.one('lock-history'));
    const rows = () =>
      allNodes(m.one('lock-history')!).filter(
        (n) => n.tag === 'tr' && n.props['data-action']
      );
    t.deepEqual(
      [
        levelOf(m.one('check-ready')),
        m.before('check-ready', 'check-decide'),
        levelOf(m.one('check-left-out')),
        rows().length,
        flat(rows()[0]).includes('synthetic change 30'),
        flat(m.one('pager-count')).includes(
          en('close.historyCount.other', { count: 30 })
        ),
      ],
      ['attention', true, 'attention', 25, true, true],
      'not ready and left out: attentions; 25 of 30 changes, newest first; "30 changes"'
    );
    t.deepEqual(
      [
        wholeIn(m.one('check-ready'), day('2026-11-01')),
        wholeIn(rows()[0], day('2026-01-31')),
      ],
      [true, true],
      'the check’s period and a change’s date: whole (Product/UX ask 2 S4-1)'
    );
    const turned = s.calls.length;
    await m.push('/month-end?from=2026-11-01&to=2026-11-30&page=2');
    await waitFor(() => rows().length === 5);
    t.deepEqual(
      [
        flat(rows()[4]).includes('synthetic change 1'),
        s.calls.length - turned,
        !!m.one('check-ready'),
      ],
      [true, 0, true],
      'page 2: the oldest last; nothing read again, the check kept (verifier v2 must 1)'
    );
    const reads = (method: string) =>
      s.calls.filter((c) =>
        method === 'view' ? c[0] === 'period-close' : c[0] === ''
      ).length;
    const before = [reads(''), reads('view')];
    await click(m.one('refresh'));
    await waitFor(() => reads('view') > before[1]);
    t.deepEqual(
      [
        reads('') > before[0],
        reads('view') > before[1],
        !!m.one('check-ready'),
      ],
      [true, true, true],
      'Refresh: the lock and the check read again, the check kept on the page'
    );
  } finally {
    m.unmount();
  }
});

const register = (ties: boolean) => ({
  fixedAssets: {
    asOf: '2026-06-30',
    assets: [
      {
        asset: 'FA-SYN-1',
        name: 'Synthetic delivery van',
        status: 'Active',
        inServiceDate: '2026-01-01',
        cost: '1000.00',
        residualValue: '0.00',
        usefulLifeMonths: 60,
        firstMonthRule: 'full',
        accumulatedDepreciation: '100.00',
        netBookValue: '900.00',
        scheduledToDate: '100.00',
        disposal: null,
        opening: null,
        accounts: {
          asset: '211 Fixed assets (synthetic)',
          accumulated: '214 Accumulated (synthetic)',
          expense: '642 Depreciation (synthetic)',
        },
      },
    ],
    totals: {
      cost: '1000.00',
      accumulatedDepreciation: '100.00',
      netBookValue: '900.00',
    },
    ledger: {
      assetAccounts: [
        {
          account: '211 Fixed assets (synthetic)',
          ledger: ties ? '1000.00' : '990.00',
          register: '1000.00',
        },
      ],
      accumulatedDepreciationAccounts: [
        {
          account: '214 Accumulated (synthetic)',
          ledger: '-100.00',
          register: '-100.00',
        },
      ],
      ties,
    },
  },
});
const allocations = (ties: boolean) => ({
  allocations: {
    asOf: '2026-06-30',
    schedules: [
      {
        schedule: 'ALLOC-SYN-1',
        kind: 'Prepaid Expense',
        source: null,
        openingDate: null,
        total: '1200.00',
        startMonth: '2026-01',
        months: 12,
        monthly: '100.00',
        balanceAccount: '242 Prepaid (synthetic)',
        targetAccount: '642 Expenses (synthetic)',
        monthsEnded: 6,
        scheduledToDate: '600.00',
        posted: '600.00',
        remaining: '600.00',
      },
    ],
    ledger: [
      {
        account: '242 Prepaid (synthetic)',
        ledger: ties ? '600.00' : '650.00',
        remaining: '600.00',
      },
    ],
    ties,
  },
});

for (const p of [
  {
    file: 'FixedAssets.vue',
    route: '/assets',
    view: 'fixed-assets',
    answer: register,
    noTie: 'assets-no-tie',
    table: 'assets-table',
  },
  {
    file: 'Schedules.vue',
    route: '/schedules',
    view: 'allocations',
    answer: allocations,
    noTie: 'schedules-no-tie',
    table: 'schedules-table',
  },
])
  test(`task ga7: ${p.file}: doesn’t tie, an attention right above it; cards while the content is narrow; As at applies on change`, async (t) => {
    signIn();
    const s = stubApi((view) => (view === p.view ? p.answer(false) : {}));
    const m = await mountPage(path.join(pages, p.file), {
      route: p.route,
      mocks: mocks(s.api),
    });
    try {
      await waitFor(() => !!m.one(p.noTie));
      t.deepEqual(
        [
          levelOf(m.one(p.noTie)),
          m.before(p.noTie, p.table),
          m.where('data-level', 'stop').length,
          classesOf(m.one(p.table)).includes('tbl-cards-content'),
        ],
        ['attention', true, 0, true],
        `${p.file}: an attention above the table, no stop; tbl-cards-content`
      );
      const date = allNodes(m.root).find(
        (n) => n.props['data-test'] === 'bar-date'
      );
      await type(date, '2026-05-31');
      await waitFor(() => m.route().query.asOf === '2026-05-31');
      t.equal(
        s.calls[s.calls.length - 1][1].asOf,
        '2026-05-31',
        `${p.file}: a whole date: into the address, read as at it`
      );
    } finally {
      m.unmount();
    }
  });

// Verifier ga7 v4 must 1: a failed reread is said, with Try again, never
// the old answer as if fresh (Refresh on the three pages; Month end's
// reread after a lock change, which base showed as an error Alert).
const busy = () => new ApiError(503, 'UNAVAILABLE', 'The server is busy.');
const retryIn = (root: TestNode) =>
  allNodes(root).find((n) => n.props['data-test'] === 'state-retry');

for (const p of [
  {
    file: 'MonthEnd.vue',
    route: '/month-end?from=2026-11-01&to=2026-11-30',
    answer: (_v: string, method: string) =>
      method === 'periodLock' ? lockOf(3) : { periodClose: notReady },
    shown: 'lock-state',
  },
  {
    file: 'FixedAssets.vue',
    route: '/assets',
    answer: (v: string) => (v === 'fixed-assets' ? register(false) : {}),
    shown: 'assets-table',
  },
  {
    file: 'Schedules.vue',
    route: '/schedules',
    answer: (v: string) => (v === 'allocations' ? allocations(false) : {}),
    shown: 'schedules-table',
  },
])
  test(`task ga7: ${p.file}: a failed Refresh is said, in words with Try again, and Try again brings the page back`, async (t) => {
    signIn();
    let fail = false;
    const s = stubApi((view, _q, method) => {
      if (fail) throw busy();
      return p.answer(view, method);
    });
    const m = await mountPage(path.join(pages, p.file), {
      route: p.route,
      mocks: mocks(s.api),
    });
    try {
      await waitFor(() => !!m.one(p.shown));
      fail = true;
      const reads = s.calls.length;
      await click(m.one('refresh'));
      await waitFor(() => stateOf(m.root).includes('error'));
      t.deepEqual(
        [
          s.calls.length > reads,
          !!m.one(p.shown),
          flat(m.root).includes('UNAVAILABLE'),
          !!retryIn(m.root),
        ],
        [true, false, false, true],
        `${p.file}: the failure in words, with Try again, not the old answer`
      );
      fail = false;
      await click(retryIn(m.root));
      await waitFor(() => !!m.one(p.shown));
      t.notOk(stateOf(m.root).includes('error'), `${p.file}: Try again: back`);
    } finally {
      m.unmount();
    }
  });

test('task ga7: Month end: only the check’s reread fails: the lock stays, the check says it with its own Try again', async (t) => {
  signIn();
  let checkFails = false;
  const s = stubApi((_view, _q, method) => {
    if (method === 'periodLock') return lockOf(3);
    if (checkFails) throw busy();
    return { periodClose: notReady };
  });
  const m = await mountPage(path.join(pages, 'MonthEnd.vue'), {
    route: '/month-end?from=2026-11-01&to=2026-11-30',
    mocks: mocks(s.api),
  });
  try {
    await waitFor(() => !!m.one('check-ready'));
    checkFails = true;
    await click(m.one('refresh'));
    await waitFor(() => stateOf(m.root).includes('error'));
    t.deepEqual(
      [
        !!m.one('lock-state'),
        !!m.one('check-ready'),
        flat(m.root).includes('UNAVAILABLE'),
        !!retryIn(m.root),
      ],
      [true, false, false, true],
      'the lock kept; the old check not shown as fresh; words with Try again'
    );
    checkFails = false;
    await click(retryIn(m.root));
    await waitFor(() => !!m.one('check-ready'));
    t.ok(m.one('check-ready'), 'Try again: the check back');
  } finally {
    m.unmount();
  }
});

test('task ga7: Month end: a lock change whose reread fails says so (base’s error Alert), and Try again reads the lock', async (t) => {
  signIn();
  const ready = {
    ...notReady,
    ready: true,
    drafts: { count: 0, documents: [] },
    statementCompleteness: {
      ...notReady.statementCompleteness,
      complete: true,
      warnings: [],
    },
  };
  let lockFails = false;
  const s = stubApi((_view, _q, method) => {
    if (method === 'setPeriodLock') {
      lockFails = true;
      return {
        changed: true,
        action: 'lock',
        before: '2026-10-31',
        after: '2026-11-30',
      };
    }
    if (method === 'periodLock') {
      if (lockFails) throw busy();
      return lockOf(3);
    }
    return { periodClose: ready };
  });
  const m = await mountPage(path.join(pages, 'MonthEnd.vue'), {
    route: '/month-end?from=2026-11-01&to=2026-11-30',
    mocks: mocks(s.api),
  });
  try {
    await waitFor(() => !!m.one('close-send-ask'));
    // The reason box's input: the page's own listener and v-model's.
    const onInput = m.one('close-reason')?.props.onInput;
    for (const f of Array.isArray(onInput) ? onInput : [onInput])
      if (typeof f === 'function')
        (f as (e: unknown) => void)({
          target: { value: 'Synthetic November close' },
        });
    await settle(4);
    await click(m.one('close-send-ask'));
    await waitFor(() => !!m.one('close-send'));
    await click(m.one('close-send'));
    await waitFor(() => stateOf(m.root).includes('error'));
    t.deepEqual(
      [
        lockFails,
        !!m.one('lock-state'),
        flat(m.root).includes('UNAVAILABLE'),
        !!retryIn(m.root),
      ],
      [true, false, false, true],
      'the change made, the reread failed: said in words with Try again, not the old lock'
    );
    lockFails = false;
    await click(retryIn(m.root));
    await waitFor(() => !!m.one('lock-state'));
    t.ok(m.one('lock-state'), 'Try again: the lock card back');
  } finally {
    m.unmount();
  }
});

// Verifier ga7 v2 must 1: the Pager's Next and Prev change only ?page=;
// the list turns its own page, with nothing read again and nothing
// blanked (the verifier's probe, with page 2's first row and its count).
for (const [file, route, view, answer, rowTest, first51] of [
  [
    'StockLedger.vue',
    '/stock/ledger?fromDate=2026-06-01&toDate=2026-06-30',
    'stock-ledger',
    (q: Any) => ({ stockLedger: ledgerView(120, q) }),
    'stock-entry',
    'PR-SYN-0051',
  ],
  [
    'StockTrace.vue',
    '/stock/trace?batch=LOT-SYN-1',
    'batch',
    () => ({ batch: batchView(60) }),
    'trace-movement',
    'SHP-SYN-0051',
  ],
] as const)
  test(`task ga7: ${file}: a page turn reads nothing again and keeps the list and the Pager shown`, async (t) => {
    signIn();
    let hold = false;
    const s = stubApi((v, q) => {
      if (hold) return new Promise(() => undefined);
      if (v === view) return (answer as Any)(q);
      if (v === 'stock-balance') return { stockBalance: balanceView() };
      return {};
    });
    const m = await mountPage(path.join(pages, file), {
      route,
      mocks: mocks(s.api),
    });
    try {
      await waitFor(() => m.byTest(rowTest).length > 0);
      const before = s.calls.length;
      // A read now would never answer: the page would stay blank.
      hold = true;
      await m.push(`${route}&page=2`);
      await settle(6);
      t.deepEqual(
        [
          s.calls.slice(before).map((c) => c[0]),
          stateOf(m.root).includes('ready'),
          flat(m.byTest(rowTest)[0]).includes(first51),
          !!m.one('pager-count'),
        ],
        [[], true, true, true],
        `${file}: page 2 from the 51st, nothing read again, the Pager kept`
      );
      await m.push(`${route}&page=1`);
      await settle(6);
      t.deepEqual(
        [s.calls.length - before, m.byTest(rowTest).length],
        [0, 50],
        `${file}: back to page 1, still nothing read`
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
