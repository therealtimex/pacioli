/**
 * Task ga3 (G3 area 3 part 1, issue 146): the statements and ledgers on the
 * Report template (docs/design.md, Page templates).
 *
 * Piece A, the statements (profit and loss, balance sheet, cash flow,
 * changes in equity, trial balance):
 * - PageHeader's one h1, back to Reports, Download CSV in its actions;
 * - StateBlock while it reads, and a failure in words with Try again;
 * - a statement with up to four figure columns stays a table at every
 *   width (no card classes), the period once in its heading; cards from
 *   five (audit finding 9);
 * - a period with nothing posted says so (profit and loss, trial balance);
 * - one stop when it doesn't balance or tie; "it balances" and "it ties"
 *   are notes.
 *
 * The views' answers are the synthetic rig's (a VN company, two months of
 * agent-tools/scenario.mjs), saved in fixtures/view/ga3-*.json. No server.
 */
import fs from 'fs';
import path from 'path';
import test from 'tape';
import { ApiError } from '../src/lib/api';
import { translate } from '../src/lib/i18n';
import {
  STATEMENT_TABLE_FIGURES,
  reportState,
  statementTableClass,
} from '../src/lib/reportPage';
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
const fixture = (file: string): Any =>
  JSON.parse(
    fs.readFileSync(path.join(__dirname, 'fixtures/view', file), 'utf8')
  );
const en = (k: string, p?: Record<string, string | number>) =>
  translate('en', k, p);

test('task ga3: a statement is a table at every width up to four figure columns, cards from five', (t) => {
  t.equal(STATEMENT_TABLE_FIGURES, 4);
  for (const n of [1, 2, 3, 4])
    t.equal(
      statementTableClass(n),
      'tbl tbl-statement tbl-sticky',
      `${n} figure column(s): a table, its account column sticky`
    );
  for (const n of [5, 13, 26])
    t.equal(
      statementTableClass(n),
      'tbl tbl-statement tbl-cards tbl-cards-wide tbl-sticky',
      `${n} figure columns: cards up to 639 px`
    );
  t.end();
});

test('task ga3: a report’s StateBlock state from its read', (t) => {
  t.deepEqual(
    [
      reportState({ data: null, error: '' }),
      reportState({ data: null, error: 'UNAVAILABLE: busy' }),
      reportState({ data: {}, error: '' }),
      reportState({ data: {}, error: '' }, true),
      reportState({ data: {}, error: 'stale' }),
    ],
    ['loading', 'error', 'ready', 'empty', 'ready']
  );
  t.end();
});

// ------------------------------------------------------------ the pages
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
    company: { id: 'sample', name: 'Sample Reports Co.', currency: 'VND' },
  });
}

/** An API that holds, fails, or answers a view by its name; calls recorded. */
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
          if (view === 'dimensions')
            return Promise.resolve({ costCenters: [], projects: [] });
          if (mode === 'hold') return new Promise(() => undefined);
          if (mode === 'fail')
            return Promise.reject(
              new ApiError(503, 'UNAVAILABLE', 'The server is busy.')
            );
          // Issue 309: the trial balance's section has its own read.
          if (view === 'old-books')
            return Promise.resolve({
              oldBooks: { comparison: null, comparisons: [] },
            });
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
const mocks = (api: object) => ({
  'lib/useApi': {
    api,
    token: () => 'synthetic-token',
    handleError: (e: unknown) =>
      e instanceof ApiError ? `${e.code}: ${e.message}` : String(e),
  },
  'lib/focusHeading': {
    ...realFocus,
    focusAfter: async () => true,
    focusAfterIfStill: async () => true,
  },
});

test('setup: the pages and their parts compile afresh, bound to the stand-ins', (t) => {
  forgetCompiled();
  t.end();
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
const classesOf = (n: TestNode | null | undefined) =>
  String(n?.props.class ?? '')
    .split(/\s+/)
    .filter(Boolean);
const levelOf = (n: TestNode | null | undefined) =>
  n ? String(n.props['data-level'] ?? '') : '';
const stops = (root: TestNode) =>
  allNodes(root).filter((n) => n.props['data-level'] === 'stop');

/** The statements, their address, title and view. */
const STATEMENTS: {
  file: string;
  route: string;
  title: string;
  view: string;
  answer: () => unknown;
  csv: boolean;
}[] = [
  {
    file: 'ProfitAndLoss.vue',
    route: '/pl',
    title: 'pl.title',
    view: 'profit-and-loss',
    answer: () => fixture('ga3-pl.json'),
    csv: true,
  },
  {
    file: 'BalanceSheet.vue',
    route: '/bs',
    title: 'bs.title',
    view: 'balance-sheet',
    answer: () => fixture('ga3-bs.json'),
    csv: true,
  },
  {
    file: 'CashFlow.vue',
    route: '/cf',
    title: 'cf.title',
    view: 'cash-flow',
    answer: () => fixture('ga3-cf.json'),
    csv: true,
  },
  {
    file: 'ChangesInEquity.vue',
    route: '/equity',
    title: 'ce.title',
    view: 'changes-in-equity',
    answer: () => fixture('ga3-ce.json'),
    csv: true,
  },
  {
    file: 'TrialBalance.vue',
    route: '/tb?from=2026-01-01&to=2026-12-31',
    title: 'tb.title',
    view: 'trial-balance',
    answer: () => fixture('ga3-tb.json'),
    csv: false,
  },
];

test('task ga3: each statement’s title is PageHeader’s one h1, back to Reports, StateBlock loading while it reads', async (t) => {
  signIn();
  for (const p of STATEMENTS) {
    const { api } = stubApi('hold');
    const m = await mountPage(path.join(pages, p.file), {
      route: p.route,
      mocks: mocks(api),
    });
    try {
      const back = m.one('page-back');
      t.deepEqual(
        [
          h1Of(m.root),
          allNodes(m.root).filter((n) => n.tag === 'h1').length,
          flat(back).includes(en('nav.reports')),
          stateOf(m.root).includes('loading'),
        ],
        [en(p.title), 1, true, true],
        `${p.file}: "${en(p.title)}", back to Reports, loading`
      );
    } finally {
      m.unmount();
    }
  }
});

test('task ga3: a failed read is StateBlock’s error, in words without the code, and Try again reads again', async (t) => {
  signIn();
  for (const p of STATEMENTS) {
    const { api, calls } = stubApi('fail');
    const m = await mountPage(path.join(pages, p.file), {
      route: p.route,
      mocks: mocks(api),
    });
    try {
      await waitFor(() => stateOf(m.root).includes('error'));
      const reads = () => calls.filter((c) => c[1] === p.view).length;
      const before = reads();
      const words = flat(
        allNodes(m.root).find((n) => n.props['data-state'] === 'error')
      );
      await m.click('state-retry');
      await waitFor(() => reads() > before);
      t.deepEqual(
        [
          h1Of(m.root),
          words.includes('The server is busy.'),
          words.includes('UNAVAILABLE'),
        ],
        [en(p.title), true, false],
        `${p.file}: the title stays, the failure in words, Try again reads again`
      );
    } finally {
      m.unmount();
    }
  }
});

test('task ga3: Download CSV is in the header’s actions (the trial balance’s view has none)', async (t) => {
  signIn();
  for (const p of STATEMENTS) {
    const { api } = stubApi(() => p.answer());
    const m = await mountPage(path.join(pages, p.file), {
      route: p.route,
      mocks: mocks(api),
    });
    try {
      await waitFor(() => stateOf(m.root).includes('ready'));
      const header = allNodes(m.root).find(
        (n) => n.props.class === 'ui-page-header'
      );
      const csvIn = (n: TestNode | undefined) =>
        !!n && allNodes(n).some((x) => x.props['data-test'] === 'csv');
      t.deepEqual(
        [csvIn(header), csvIn(m.root)],
        [p.csv, p.csv],
        `${p.file}: CSV ${p.csv ? 'in the header' : 'none'}`
      );
    } finally {
      m.unmount();
    }
  }
});

/** Mount a statement on one answer; the table by its data-test. */
async function statement(
  file: string,
  route: string,
  answer: unknown,
  table: string
) {
  const { api, calls } = stubApi(() => answer);
  const m = await mountPage(path.join(pages, file), {
    route,
    mocks: mocks(api),
  });
  await waitFor(() => stateOf(m.root).some((s) => s !== 'loading'));
  return { m, calls, table: m.one(table) };
}

test('task ga3 (audit finding 9): the P&L with one figure column is a table at every width; by quarter (five) cards', async (t) => {
  signIn();
  const one = await statement(
    'ProfitAndLoss.vue',
    '/pl',
    fixture('ga3-pl.json'),
    'pl-table'
  );
  try {
    t.deepEqual(
      classesOf(one.table),
      ['tbl', 'tbl-statement', 'tbl-sticky'],
      'one column: no card classes, its account column sticky'
    );
  } finally {
    one.m.unmount();
  }
  const q = await statement(
    'ProfitAndLoss.vue',
    '/pl?periodicity=quarterly',
    fixture('ga3-pl-quarterly.json'),
    'pl-table'
  );
  try {
    const cls = classesOf(q.table);
    t.ok(
      cls.includes('tbl-cards-wide') && cls.includes('tbl-statement'),
      'four quarters and the total: cards up to 639 px'
    );
  } finally {
    q.m.unmount();
  }
});

test('task ga3 (Product/UX ga3 ask 2 S2-1): a one-column P&L with a comparison has one header row, a heading over each figure', async (t) => {
  signIn();
  const c = await statement(
    'ProfitAndLoss.vue',
    '/pl?compare=previousYear',
    fixture('ga3-pl-compare.json'),
    'pl-table'
  );
  try {
    const rows = allNodes(c.table!).filter((n) => n.tag === 'tr');
    const head = rows.filter((r) => r.children.some((x) => x.tag === 'th'));
    const span = (n: TestNode) => Number(n.props.colspan ?? 1);
    const ths = head[0]?.children.filter((x) => x.tag === 'th') ?? [];
    const body = c.m.byTest('pl-row')[0];
    const tds = body?.children.filter((x) => x.tag === 'td') ?? [];
    t.deepEqual(
      [
        head.length,
        ths.reduce((a, n) => a + span(n), 0),
        tds.length,
        classesOf(ths[2]).includes('text-text-muted'),
      ],
      // Issue 239 round 4: and the Change (current less comparison).
      [1, 4, 4, true],
      'one row: the account, this period, the comparison (muted), the change, over the 4 cells of each row'
    );
  } finally {
    c.m.unmount();
  }
});

test('task ga3 (Product/UX ga3 ask 2 S3-1): the balance sheet’s account cells keep their floor; its headings wrap before the date', async (t) => {
  signIn();
  const b = await statement(
    'BalanceSheet.vue',
    '/bs',
    fixture('ga3-bs.json'),
    'bs-table'
  );
  try {
    const th = allNodes(b.table!).filter((n) => n.tag === 'th');
    const row = b.m.byTest('bs-row')[0];
    const first = row?.children.find((x) => x.tag === 'td');
    const date = fixture('ga3-bs.json').balanceSheet.date;
    t.deepEqual(
      [
        classesOf(th[0]).includes('cell-account'),
        classesOf(first).includes('cell-account'),
        allNodes(th[1])
          .filter((n) => String(n.props.class ?? '') === 'whitespace-nowrap')
          .map((n) => flat(n)),
      ],
      [true, true, [date]]
    );
  } finally {
    b.m.unmount();
  }
});

test('task ga3 (verifier v1 S2): a P&L period with no income or expenses says so, not a table of zeros', async (t) => {
  signIn();
  const e = await statement(
    'ProfitAndLoss.vue',
    '/pl?from=2026-01-01&to=2026-06-30',
    fixture('ga3-pl-empty.json'),
    'pl-table'
  );
  try {
    t.deepEqual(
      [
        stateOf(e.m.root),
        e.table,
        flat(e.m.one('report-empty')),
        flat(
          allNodes(e.m.root).find((n) => n.props['data-state'] === 'empty')
        ).includes(en('report.emptyPeriodHelp')),
      ],
      [
        ['empty'],
        null,
        en('pl.emptyPeriod', { from: '2026-01-01', to: '2026-06-30' }),
        true,
      ]
    );
    // Product/UX ga3 ask 2 S3-3: each date stays whole on its line.
    t.deepEqual(
      allNodes(e.m.one('report-empty')!)
        .filter((n) => String(n.props.class ?? '') === 'whitespace-nowrap')
        .map((n) => flat(n)),
      ['2026-01-01', '2026-06-30'],
      'the dates in nowrap spans'
    );
  } finally {
    e.m.unmount();
  }
});

test('task ga3: the balance sheet: "it balances" is a note; not balancing is the page’s one stop', async (t) => {
  signIn();
  const ok = await statement(
    'BalanceSheet.vue',
    '/bs',
    fixture('ga3-bs.json'),
    'bs-table'
  );
  try {
    t.deepEqual(
      [
        levelOf(ok.m.one('bs-balanced')),
        levelOf(ok.m.one('bs-dates')),
        stops(ok.m.root).length,
        classesOf(ok.table),
      ],
      ['note', 'note', 0, ['tbl', 'tbl-statement', 'tbl-sticky']],
      'balanced: two notes, no stop, a table at every width'
    );
  } finally {
    ok.m.unmount();
  }
  const off = fixture('ga3-bs.json');
  off.balanceSheet.balanced = false;
  off.balanceSheet.comparative = {
    ...off.balanceSheet,
    date: '2025-12-31',
    balanced: false,
    comparative: null,
  };
  const bad = await statement('BalanceSheet.vue', '/bs', off, 'bs-table');
  try {
    const stop = stops(bad.m.root);
    t.deepEqual(
      [
        stop.length,
        stop[0]?.props['data-test'],
        !!bad.m.one('bs-unbalanced'),
        !!bad.m.one('bs-compare-unbalanced'),
        bad.m.one('bs-balanced'),
      ],
      [1, 'bs-not-balanced', true, true, null],
      'neither balances: one stop holding both lines, no "balances" note'
    );
  } finally {
    bad.m.unmount();
  }
  const cmp = fixture('ga3-bs.json');
  cmp.balanceSheet.comparative = {
    ...cmp.balanceSheet,
    date: '2025-12-31',
    balanced: false,
    comparative: null,
  };
  const c = await statement('BalanceSheet.vue', '/bs', cmp, 'bs-table');
  try {
    t.deepEqual(
      [
        stops(c.m.root).length,
        c.m.one('bs-unbalanced'),
        !!c.m.one('bs-compare-unbalanced'),
        levelOf(c.m.one('bs-balanced')),
      ],
      [1, null, true, 'note'],
      'only the comparison is off: the stop says so; the period’s own still balances (a note)'
    );
  } finally {
    c.m.unmount();
  }
});

test('task ga3: the cash flow: a tie-out that ties is a note, one that doesn’t is the page’s one stop', async (t) => {
  signIn();
  const ties = await statement(
    'CashFlow.vue',
    '/cf',
    fixture('ga3-cf.json'),
    'cf-table'
  );
  try {
    const n = ties.m.one('cf-reconciles');
    t.deepEqual(
      [
        levelOf(n),
        String(n?.props['data-reconciles']),
        stops(ties.m.root).length,
        classesOf(ties.table),
      ],
      ['note', 'true', 0, ['tbl', 'tbl-statement', 'tbl-sticky']],
      'it ties: a note; one column: a table at every width'
    );
  } finally {
    ties.m.unmount();
  }
  const broken = fixture('ga3-cf.json');
  broken.cashFlow.reconciles = false;
  if (broken.cashFlow.tiesOut)
    broken.cashFlow.tiesOut.amounts = broken.cashFlow.tiesOut.amounts.map(
      () => false
    );
  if (broken.cashFlow.tiesOut) broken.cashFlow.tiesOut.total = false;
  const b = await statement('CashFlow.vue', '/cf', broken, 'cf-table');
  try {
    const n = b.m.one('cf-reconciles');
    t.deepEqual(
      [levelOf(n), String(n?.props['data-reconciles']), stops(b.m.root).length],
      ['stop', 'false', 1],
      'it doesn’t tie: the one stop, same words'
    );
  } finally {
    b.m.unmount();
  }
});

test('task ga3 (lead Q5): changes in equity: Compare with in the statement’s bar; five components are cards, two a table', async (t) => {
  signIn();
  const all = await statement(
    'ChangesInEquity.vue',
    '/equity?from=2026-01-01&to=2026-12-31',
    fixture('ga3-ce.json'),
    'ce-current'
  );
  try {
    const table = allNodes(all.table!).find((n) => n.tag === 'table');
    t.ok(
      classesOf(table).includes('tbl-cards-wide'),
      'five components and the total: cards up to 639 px'
    );
    // The bar's Compare with: StatementBar's Select, changed as a browser
    // would (its change event, the chosen value on its target).
    const bar = all.m.one('bar-compare');
    t.ok(!!bar, 'the bar’s Compare with');
    const onChange = bar?.props.onChange;
    for (const f of Array.isArray(onChange) ? onChange : [onChange])
      if (typeof f === 'function')
        (f as (e: unknown) => unknown)({ target: { value: 'previousYear' } });
    await waitFor(() => all.m.route().query.compare === 'previousYear');
    t.equal(
      all.m.route().query.compare,
      'previousYear',
      'Compare with goes in the address, as the tabs did'
    );
  } finally {
    all.m.unmount();
  }
  const few = fixture('ga3-ce.json');
  const keep = ['capital', 'retainedEarnings'];
  const d = few.changesInEquity;
  d.columns = d.columns.filter((c: Any) => keep.includes(c.key));
  for (const r of d.rows)
    r.amounts = Object.fromEntries(
      Object.entries(r.amounts).filter(([k]) => keep.includes(k))
    );
  const two = await statement(
    'ChangesInEquity.vue',
    '/equity?from=2026-01-01&to=2026-12-31',
    few,
    'ce-current'
  );
  try {
    const table = allNodes(two.table!).find((n) => n.tag === 'table');
    t.deepEqual(
      classesOf(table),
      ['tbl', 'tbl-statement', 'tbl-sticky'],
      'two components and the total: a table at every width'
    );
  } finally {
    two.m.unmount();
  }
});

test('task ga3: the trial balance: its accounts open their ledgers; not balancing is the one stop; an empty period says so', async (t) => {
  signIn();
  const tb = await statement(
    'TrialBalance.vue',
    '/tb?from=2026-01-01&to=2026-12-31',
    fixture('ga3-tb.json'),
    'tb-table'
  );
  try {
    t.deepEqual(
      [
        classesOf(tb.table),
        tb.m.byTest('tb-account').length > 0,
        stops(tb.m.root).length,
      ],
      [['tbl', 'tbl-statement', 'tbl-sticky'], true, 0],
      'six figure columns: a table, its account column sticky; balanced: no stop'
    );
  } finally {
    tb.m.unmount();
  }
  const off = fixture('ga3-tb.json');
  off.trialBalance.balanced = false;
  off.trialBalance.totals.debit = '1.00';
  const bad = await statement(
    'TrialBalance.vue',
    '/tb?from=2026-01-01&to=2026-12-31',
    off,
    'tb-table'
  );
  try {
    t.deepEqual(
      [
        stops(bad.m.root).length,
        stops(bad.m.root)[0]?.props['data-test'],
        flat(stops(bad.m.root)[0]),
      ],
      [1, 'tb-unbalanced', en('tb.unbalanced')]
    );
  } finally {
    bad.m.unmount();
  }
  const empty = await statement(
    'TrialBalance.vue',
    '/tb?from=2026-01-01&to=2026-06-30',
    fixture('ga3-tb-empty.json'),
    'tb-table'
  );
  try {
    t.deepEqual(
      [stateOf(empty.m.root), empty.table, flat(empty.m.one('report-empty'))],
      [
        // The table, and the comparisons under it: neither has any.
        ['empty', 'empty'],
        null,
        en('report.emptyPeriod', { from: '2026-01-01', to: '2026-06-30' }),
      ]
    );
  } finally {
    empty.m.unmount();
  }
});

// ------------------------------------------------- piece B: the ledgers
/**
 * A synthetic account's ledger, `n` lines of 1,000.00 debited each, so the
 * running balance after line i is opening + (i + 1) × 1,000.00 and the
 * view's own checks hold (no problems).
 */
function ledgerOf(n: number, opening = 5000) {
  const lines = Array.from({ length: n }, (_, i) => ({
    date: '2026-11-01',
    referenceType: 'JournalEntry',
    referenceName: `SJV-${String(i + 1).padStart(4, '0')}`,
    account: '131 - Phải thu của khách hàng',
    party: null,
    remark: null,
    debit: '1000.00',
    credit: '0.00',
    balance: `${opening + (i + 1) * 1000}.00`,
  }));
  return {
    ledger: {
      account: '131 - Phải thu của khách hàng',
      isGroup: false,
      accounts: ['131 - Phải thu của khách hàng'],
      rootType: 'Asset',
      currency: 'VND',
      foreignCurrency: null,
      from: '2026-01-01',
      to: '2026-12-31',
      openingFrom: null,
      openingBalance: `${opening}.00`,
      openingEntries: [],
      totals: { debit: `${n * 1000}.00`, credit: '0.00' },
      closingBalance: `${opening + n * 1000}.00`,
      count: n,
      lines,
    },
  };
}
const LEDGER_AT = '/ledger?account=131&from=2026-01-01&to=2026-12-31';
const cellsOf = (n: TestNode | null | undefined) =>
  n
    ? allNodes(n)
        .filter((x) => x.tag === 'td')
        .map((x) => flat(x))
    : [];

test('task ga3: the ledger’s title names the account while it reads; back to the trial balance; no account: the empty state opens the trial balance', async (t) => {
  signIn();
  const { api } = stubApi('hold');
  const m = await mountPage(path.join(pages, 'Ledger.vue'), {
    route: LEDGER_AT,
    mocks: mocks(api),
  });
  try {
    t.deepEqual(
      [
        h1Of(m.root),
        stateOf(m.root),
        flat(m.one('page-back')).includes(en('nav.trialBalance')),
        m.one('ledger')?.props['data-via'],
        !!m.one('statement-bar'),
      ],
      [`${en('ledger.title')}: 131`, ['loading'], true, 'tb', true]
    );
  } finally {
    m.unmount();
  }
  const none = await mountPage(path.join(pages, 'Ledger.vue'), {
    route: '/ledger',
    mocks: mocks(stubApi('hold').api),
  });
  try {
    t.deepEqual(
      [stateOf(none.root), flat(none.one('ledger-pick'))],
      [['empty'], en('ledger.pick')],
      'no account: the empty state says how to open one'
    );
    t.ok(
      String(none.one('ledger-to-tb')?.props.href ?? '').startsWith('/tb?'),
      'the action opens the trial balance'
    );
  } finally {
    none.unmount();
  }
});

test('task ga3 (lead Q3): the ledger 50 lines a page: Brought forward and Carried forward are the view’s running balance at the cut', async (t) => {
  signIn();
  const view = ledgerOf(120);
  const L = view.ledger.lines;
  // eslint-disable-next-line @typescript-eslint/no-var-requires
  const fmt =
    require('../src/lib/format') as typeof import('../src/lib/format');
  const at = async (page: number) => {
    const { api } = stubApi(() => view);
    const m = await mountPage(path.join(pages, 'Ledger.vue'), {
      route: `${LEDGER_AT}${page > 1 ? `&page=${page}` : ''}`,
      mocks: mocks(api),
    });
    await waitFor(() => stateOf(m.root).includes('ready'));
    return m;
  };
  const p1 = await at(1);
  try {
    t.deepEqual(
      [
        p1.byTest('ledger-line').length,
        !!p1.one('ledger-opening'),
        p1.one('ledger-brought'),
        cellsOf(p1.one('ledger-carried')).pop(),
        p1.one('ledger-closing'),
        p1.text('pager-count').includes('120'),
      ],
      [50, true, null, fmt.drcr(L[49].balance), null, true],
      'page 1: the opening, 50 lines, Carried forward = line 50’s balance'
    );
  } finally {
    p1.unmount();
  }
  const p2 = await at(2);
  try {
    t.deepEqual(
      [
        p2.byTest('ledger-line').length,
        p2.one('ledger-opening'),
        p2.one('ledger-closing'),
      ],
      [50, null, null],
      'page 2: 50 lines, no opening, no closing'
    );
    // The figures, as drcr shows the view's balances.
    t.deepEqual(
      [
        cellsOf(p2.one('ledger-brought')).pop(),
        cellsOf(p2.one('ledger-carried')).pop(),
      ],
      [fmt.drcr(L[49].balance), fmt.drcr(L[99].balance)],
      'page 2: Brought forward = line 50’s balance, Carried forward = line 100’s'
    );
  } finally {
    p2.unmount();
  }
  const p3 = await at(3);
  try {
    t.deepEqual(
      [
        p3.byTest('ledger-line').length,
        cellsOf(p3.one('ledger-brought')).pop(),
        p3.one('ledger-carried'),
        cellsOf(p3.one('ledger-closing')).pop(),
      ],
      [20, fmt.drcr(L[99].balance), null, fmt.drcr(view.ledger.closingBalance)],
      'the last page: Brought forward, its 20 lines, the totals and the closing'
    );
  } finally {
    p3.unmount();
  }
});

test('task ga3: the ledger’s problems are the page’s one stop', async (t) => {
  signIn();
  const off = ledgerOf(3);
  off.ledger.closingBalance = '1.00';
  const { api } = stubApi(() => off);
  const m = await mountPage(path.join(pages, 'Ledger.vue'), {
    route: LEDGER_AT,
    mocks: mocks(api),
  });
  try {
    await waitFor(() => stateOf(m.root).includes('ready'));
    t.deepEqual(
      [stops(m.root).length, stops(m.root)[0]?.props['data-test']],
      [1, 'ledger-problems']
    );
  } finally {
    m.unmount();
  }
});

/** A synthetic general ledger page as the view gives it (`limit` 50). */
function glOf(
  q: Record<string, unknown>,
  { count = 120, account = null as string | null } = {}
) {
  const offset = Number(q.offset ?? 0);
  const n = Math.max(0, Math.min(50, count - offset));
  const lines = Array.from({ length: n }, (_, i) => ({
    date: '2026-11-01',
    account:
      account ??
      (i % 2 ? '331 - Phải trả cho người bán' : '1111 - Tiền Việt Nam'),
    party: null,
    referenceType: 'JournalEntry',
    referenceName: `SJV-${String(offset + i + 1).padStart(4, '0')}`,
    remark: null,
    debit: '1000.00',
    credit: '0.00',
    balance: `${(offset + i + 1) * 1000}.00`,
  }));
  return {
    generalLedger: {
      fromDate: '2026-01-01',
      toDate: '2026-12-31',
      currency: 'VND',
      filters: {
        account,
        accounts: account ? [account] : null,
        party: null,
        referenceType: null,
        referenceName: null,
      },
      openingBalance: '0.00',
      totals: { debit: `${count * 1000}.00`, credit: '0.00' },
      closingBalance: `${count * 1000}.00`,
      count,
      offset,
      limit: 50,
      nextOffset: offset + n < count ? offset + n : null,
      broughtForward: `${offset * 1000}.00`,
      carriedForward: `${(offset + n) * 1000}.00`,
      lines,
    },
  };
}
const glSent = (calls: [string, string, Record<string, unknown>][]) =>
  calls.filter((c) => c[1] === 'general-ledger').map((c) => c[2]);
const headers = (m: { root: TestNode }) =>
  allNodes(m.root)
    .filter((n) => n.tag === 'th')
    .map((n) => flat(n));

test('task ga3 (area 3 rule): the general ledger’s running balance shows only within an account; until then a note says how', async (t) => {
  signIn();
  const all = stubApi((v, q) => (v === 'general-ledger' ? glOf(q) : {}));
  const m = await mountPage(path.join(pages, 'GeneralLedger.vue'), {
    route: '/gl?from=2026-01-01&to=2026-12-31',
    mocks: mocks(all.api),
  });
  try {
    await waitFor(() => stateOf(m.root).includes('ready'));
    t.deepEqual(
      [
        h1Of(m.root),
        headers(m).includes(en('ledger.col.balance')),
        headers(m).includes(en('doc.col.account')),
        m.one('gl-brought-forward'),
        m.one('gl-carried-forward'),
        m.one('gl-opening'),
        !!m.one('gl-totals'),
        levelOf(m.one('gl-balance-hint')),
        flat(m.one('gl-balance-hint')),
      ],
      [
        en('gl.title'),
        false,
        true,
        null,
        null,
        null,
        true,
        'note',
        en('gl.balanceHint'),
      ],
      'all accounts: lines with debit and credit, "In the period", the note; no balance, no brought or carried forward, no opening'
    );
  } finally {
    m.unmount();
  }
  const acct = '131 - Phải thu của khách hàng';
  const one = stubApi((v, q) =>
    v === 'general-ledger' ? glOf(q, { account: acct }) : {}
  );
  const a = await mountPage(path.join(pages, 'GeneralLedger.vue'), {
    route: '/gl?from=2026-01-01&to=2026-12-31&account=131&page=2',
    mocks: mocks(one.api),
  });
  try {
    await waitFor(() => stateOf(a.root).includes('ready'));
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    const fmt =
      require('../src/lib/format') as typeof import('../src/lib/format');
    t.deepEqual(
      [
        headers(a).includes(en('ledger.col.balance')),
        headers(a).includes(en('doc.col.account')),
        cellsOf(a.one('gl-brought-forward')).pop(),
        cellsOf(a.one('gl-carried-forward')).pop(),
        !!a.one('gl-opening') && !!a.one('gl-closing'),
        a.one('gl-balance-hint'),
        glSent(one.calls).pop()?.offset,
        glSent(one.calls).pop()?.limit,
      ],
      [
        true,
        false,
        fmt.drcr('50000.00'),
        fmt.drcr('100000.00'),
        true,
        null,
        '50',
        '50',
      ],
      'one account, page 2: the Balance column, the view’s Brought and Carried forward, the opening and closing; no Account column (S4-1); 50 from offset 50'
    );
  } finally {
    a.unmount();
  }
});

test('task ga3 (Product/UX ga3 S4-1): a group account’s general ledger keeps the Account column (its lines are its leaves’)', async (t) => {
  signIn();
  const leaves = ['131 - Phải thu của khách hàng', '138 - Phải thu khác'];
  const group = stubApi((v, q) => {
    if (v !== 'general-ledger') return {};
    const r = glOf(q, { account: leaves[0] });
    r.generalLedger.filters.account = '13 - Phải thu (synthetic group)';
    r.generalLedger.filters.accounts = leaves;
    return r;
  });
  const m = await mountPage(path.join(pages, 'GeneralLedger.vue'), {
    route: '/gl?from=2026-01-01&to=2026-12-31&account=13',
    mocks: mocks(group.api),
  });
  try {
    await waitFor(() => stateOf(m.root).includes('ready'));
    t.deepEqual(
      [
        headers(m).includes(en('ledger.col.balance')),
        headers(m).includes(en('doc.col.account')),
      ],
      [true, true]
    );
  } finally {
    m.unmount();
  }
});

test('task ga3 (lead Q1): an old general ledger link’s ?offset= opens the page holding that line', async (t) => {
  signIn();
  const s = stubApi((v, q) => (v === 'general-ledger' ? glOf(q) : {}));
  const m = await mountPage(path.join(pages, 'GeneralLedger.vue'), {
    route: '/gl?from=2026-01-01&to=2026-12-31&offset=100',
    mocks: mocks(s.api),
  });
  try {
    await waitFor(() => stateOf(m.root).includes('ready'));
    t.deepEqual(
      [
        m.route().query.page,
        m.route().query.offset,
        glSent(s.calls).map((q) => q.offset),
        m.byTest('gl-line').length,
      ],
      ['3', undefined, ['100'], 20],
      'offset 100 (line 101) is page 3; read once, from offset 100'
    );
  } finally {
    m.unmount();
  }
});

test('task ga3 (Product/UX ga3 Q3): the general ledger’s bar applies nothing on change, everything on Apply', async (t) => {
  signIn();
  const s = stubApi((v, q) => (v === 'general-ledger' ? glOf(q) : {}));
  const m = await mountPage(path.join(pages, 'GeneralLedger.vue'), {
    route: '/gl?from=2026-01-01&to=2026-12-31&page=2',
    mocks: mocks(s.api),
  });
  try {
    await waitFor(() => stateOf(m.root).includes('ready'));
    const reads = glSent(s.calls).length;
    const type = m.one('gl-type');
    const onChange = type?.props.onChange;
    for (const f of Array.isArray(onChange) ? onChange : [onChange])
      if (typeof f === 'function')
        (f as (e: unknown) => unknown)({ target: { value: 'Payment' } });
    for (let i = 0; i < 5; i++) await new Promise((r) => setTimeout(r, 10));
    const before = { ...m.route().query };
    const form = m.one('gl-form');
    await (form!.props.onSubmit as (e: unknown) => unknown)({
      preventDefault() {},
    });
    await waitFor(() => m.route().query.referenceType === 'Payment');
    t.deepEqual(
      [
        before.referenceType,
        glSent(s.calls).length === reads,
        m.route().query.page,
      ],
      [undefined, false, undefined],
      'a select waits for Apply; Apply sends it and starts at page 1'
    );
  } finally {
    m.unmount();
  }
});

test('task ga3 (Product/UX ga3 S3-1): an account the books haven’t got is said at the Account field, not as a failure', async (t) => {
  signIn();
  const s = stubApi((v) => {
    if (v === 'general-ledger')
      throw new ApiError(
        404,
        'NOT_FOUND',
        'account: "999zz" does not exist (give its name or its code)',
        { field: 'account' }
      );
    return {};
  });
  const m = await mountPage(path.join(pages, 'GeneralLedger.vue'), {
    route: '/gl?from=2026-01-01&to=2026-12-31&account=999zz',
    mocks: mocks(s.api),
  });
  try {
    const words = en('gl.accountUnknown', { account: '999zz' });
    const at = () =>
      allNodes(m.root).find((n) => n.props['data-field'] === 'account');
    await waitFor(() => flat(at()).includes(words));
    t.deepEqual(
      [
        flat(at()).includes(words),
        stateOf(m.root),
        m.one('gl-account')?.props['aria-invalid'],
        flat(m.one('gl-refused')),
        String(m.one('gl-refused')?.props.class)
          .split(' ')
          .includes('sm:hidden'),
        levelOf(m.one('gl-refused')),
      ],
      [true, [], true, words, true, 'stop'],
      'said under Account; on a phone (the bar folded) above the list too; no StateBlock, no failure'
    );
  } finally {
    m.unmount();
  }
});

test('task ga3: a general ledger period with nothing posted says so; with filters set, Clear is its action', async (t) => {
  signIn();
  const s = stubApi((v, q) =>
    v === 'general-ledger' ? glOf(q, { count: 0 }) : {}
  );
  const m = await mountPage(path.join(pages, 'GeneralLedger.vue'), {
    route: '/gl?from=2026-01-01&to=2026-06-30&party=Nobody',
    mocks: mocks(s.api),
  });
  try {
    await waitFor(() => stateOf(m.root).includes('empty'));
    t.deepEqual(
      [
        flat(m.one('report-empty')),
        !!m.one('gl-empty-clear'),
        m.one('gl-balance-hint'),
      ],
      [
        // Sweep 12-19 (ga3 FU 8): nothing matches the party, not "nothing
        // posted".
        en('gl.emptyFiltered', { from: '2026-01-01', to: '2026-06-30' }),
        true,
        null,
      ]
    );
    t.ok(
      flat(
        allNodes(m.root).find((n) => n.props['data-state'] === 'empty')
      ).includes(en('gl.emptyFilteredHelp')),
      'Clear the filters, or pick another period'
    );
    await m.click('gl-empty-clear');
    t.deepEqual(m.route().query, {}, 'Clear: the year and no filter');
  } finally {
    m.unmount();
  }
  // A period and Group by leave no row out: still "nothing posted".
  const grouped = await mountPage(path.join(pages, 'GeneralLedger.vue'), {
    route: '/gl?from=2026-01-01&to=2026-06-30&groupBy=party',
    mocks: mocks(s.api),
  });
  try {
    await waitFor(() => stateOf(grouped.root).includes('empty'));
    t.equal(
      flat(grouped.one('report-empty')),
      en('report.emptyPeriod', { from: '2026-01-01', to: '2026-06-30' }),
      'a period and Group by only: nothing posted'
    );
  } finally {
    grouped.unmount();
  }
});

// ------------------------------------------------------------- budgets
const BUDGET = 'Kế hoạch 2026 (synthetic)';
const budgetsApi = () =>
  stubApi((v, q) => {
    if (v === 'budgets')
      return q.name
        ? fixture('ga3-budget-detail.json')
        : fixture('ga3-budgets.json');
    if (v === 'budget-variance') return fixture('ga3-budget-variance.json');
    return {};
  });

test('task ga3: Budgets on the Report template: back to Reports; CSV in the header; one bar of selects that applies on change; the notes in Product/UX’s order', async (t) => {
  signIn();
  const { api } = budgetsApi();
  const m = await mountPage(path.join(pages, 'Budgets.vue'), {
    route: `/budgets?budget=${encodeURIComponent(
      BUDGET
    )}&project=${encodeURIComponent('Hội chợ 2026 (synthetic)')}`,
    mocks: mocks(api),
  });
  try {
    await waitFor(() => !!m.one('budget-table'));
    const header = allNodes(m.root).find(
      (n) => n.props.class === 'ui-page-header'
    );
    t.deepEqual(
      [
        h1Of(m.root),
        flat(m.one('page-back')).includes(en('nav.reports')),
        !!header &&
          allNodes(header).some((n) => n.props['data-test'] === 'csv'),
        !!m.one('budgets-to-projects'),
        !!m.one('filters-toggle') || !!m.one('budget-controls'),
      ],
      [en('budgets.title'), true, true, true, true]
    );
    // What is shown (the project's year) before the reading key.
    t.ok(
      m.before('budget-project-year', 'budget-help'),
      'the project’s year before how to read the figures'
    );
    t.equal(
      levelOf(m.one('budget-range')),
      'note',
      'the months the totals cover, said once (on a phone)'
    );
    const from = m.one('budget-from');
    const months = allNodes(from!)
      .filter((n) => n.tag === 'option')
      .map((n) => String(n.props.value));
    const onChange = from?.props.onChange;
    for (const f of Array.isArray(onChange) ? onChange : [onChange])
      if (typeof f === 'function')
        (f as (e: unknown) => unknown)({ target: { value: months[2] } });
    await waitFor(() => m.route().query.fromPeriod === months[2]);
    t.pass('From month applies on change');
  } finally {
    m.unmount();
  }
});

test('task ga3: Projects compared on the Report template: back to Reports; CSV in the header; no income or expense row is StateBlock’s empty state; a failure in words', async (t) => {
  signIn();
  const P = encodeURIComponent(
    JSON.stringify(['Hội chợ 2025 (synthetic)', 'Hội chợ 2026 (synthetic)'])
  );
  const ok = stubApi((v) =>
    v === 'project-comparison' ? fixture('ga3-projects.json') : {}
  );
  const m = await mountPage(path.join(pages, 'ProjectComparison.vue'), {
    route: `/projects?projects=${P}`,
    mocks: mocks(ok.api),
  });
  try {
    await waitFor(() => stateOf(m.root).some((s) => s !== 'loading'));
    const header = allNodes(m.root).find(
      (n) => n.props.class === 'ui-page-header'
    );
    t.deepEqual(
      [
        h1Of(m.root),
        flat(m.one('page-back')).includes(en('nav.reports')),
        !!header &&
          allNodes(header).some((n) => n.props['data-test'] === 'csv'),
        stateOf(m.root),
        !!m.one('projects-table'),
        levelOf(m.one('projects-help')),
      ],
      [en('projects.title'), true, true, ['ready'], true, 'note']
    );
  } finally {
    m.unmount();
  }
  const none = fixture('ga3-projects.json');
  none.income.accounts = [];
  none.expense.accounts = [];
  const e = await mountPage(path.join(pages, 'ProjectComparison.vue'), {
    route: `/projects?projects=${P}`,
    mocks: mocks(stubApi((v) => (v === 'project-comparison' ? none : {})).api),
  });
  try {
    await waitFor(() => stateOf(e.root).some((s) => s !== 'loading'));
    t.deepEqual(
      [stateOf(e.root), flat(e.one('projects-rows-none'))],
      [['empty'], en('projects.noRows')],
      'no income or expense row: the empty state'
    );
  } finally {
    e.unmount();
  }
  const bad = stubApi('fail');
  const f = await mountPage(path.join(pages, 'ProjectComparison.vue'), {
    route: `/projects?projects=${P}`,
    mocks: mocks(bad.api),
  });
  try {
    await waitFor(() => stateOf(f.root).includes('error'));
    const words = flat(f.where('data-state', 'error')[0]);
    t.deepEqual(
      [words.includes('The server is busy.'), words.includes('UNAVAILABLE')],
      [true, false]
    );
  } finally {
    f.unmount();
  }
});

test('task ga3 (Product/UX ga3 ask 3 S3), task ga8: a statement’s heading writes its date the language’s way, as translate() does, and keeps an ISO date whole (WholeText)', (t) => {
  const { wholeParts } =
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    require('../src/lib/format') as typeof import('../src/lib/format');
  const heads = (['en', 'vi', 'pl'] as const).map((lang) =>
    translate(lang, 'bs.balance', { date: '2026-12-14' })
  );
  t.deepEqual(
    heads.map((h) =>
      wholeParts(h)
        .filter((p) => p.whole)
        .map((p) => p.text)
    ),
    [['2026-12-14'], ['2026-12-14'], []],
    'en, vi: the ISO date one whole part; pl 14.12.2026 never breaks, so none'
  );
  t.ok(heads[2].includes('14.12.2026'), 'pl: the date as Polish writes it');
  t.end();
});

test('task ga3 (Product/UX ga3 ask 4 S4-1/S4-2): the general ledger’s last page ends with the closing balance and its date; no CSV while the account is refused', async (t) => {
  signIn();
  const acct = '131 - Phải thu của khách hàng';
  const s = stubApi((v, q) =>
    v === 'general-ledger' ? glOf(q, { account: acct }) : {}
  );
  const last = await mountPage(path.join(pages, 'GeneralLedger.vue'), {
    route: '/gl?from=2026-01-01&to=2026-12-31&account=131&page=3',
    mocks: mocks(s.api),
  });
  try {
    await waitFor(() => stateOf(last.root).includes('ready'));
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    const fmt =
      require('../src/lib/format') as typeof import('../src/lib/format');
    t.deepEqual(
      [
        cellsOf(last.one('gl-closing-row')),
        last.one('gl-carried-forward'),
        !!last.one('gl-brought-forward'),
      ],
      [
        [fmt.day('2026-12-31'), en('ledger.closing'), fmt.drcr('120000.00')],
        null,
        true,
      ],
      'page 3 of 3: Brought forward, then the closing balance with its date; no Carried forward'
    );
  } finally {
    last.unmount();
  }
  const bad = stubApi((v) => {
    if (v === 'general-ledger')
      throw new ApiError(404, 'NOT_FOUND', 'account: "999zz" does not exist', {
        field: 'account',
      });
    return {};
  });
  const r = await mountPage(path.join(pages, 'GeneralLedger.vue'), {
    route: '/gl?from=2026-01-01&to=2026-12-31&account=999zz',
    mocks: mocks(bad.api),
  });
  try {
    await waitFor(() => !!r.one('gl-refused'));
    t.equal(r.one('csv'), null, 'refused: no Download CSV');
  } finally {
    r.unmount();
  }
});

test('task ga3 (Product/UX ga3 ask 4 S3-2): a project the address names but no project has is marked at its place; the rest are compared; no failure, no Try again', async (t) => {
  signIn();
  const gone = 'Hội chợ 2024 (synthetic, renamed)';
  const kept = ['Hội chợ 2025 (synthetic)', 'Hội chợ 2026 (synthetic)'];
  const s = stubApi((v, q) => {
    if (v !== 'project-comparison') return {};
    const asked = JSON.parse(String(q.projects)) as string[];
    const i = asked.indexOf(gone);
    if (i >= 0)
      throw new ApiError(
        404,
        'NOT_FOUND',
        `projects: project "${gone}" does not exist (see list_dimensions)`,
        {
          field: `projects[${i}]`,
          issues: [
            {
              field: `projects[${i}]`,
              message: `project "${gone}" does not exist (see list_dimensions)`,
            },
          ],
        }
      );
    return fixture('ga3-projects.json');
  });
  const m = await mountPage(path.join(pages, 'ProjectComparison.vue'), {
    route: `/budgets/projects?projects=${encodeURIComponent(
      gone
    )}&projects=${encodeURIComponent(kept[0])}&projects=${encodeURIComponent(
      kept[1]
    )}`,
    mocks: mocks(s.api),
  });
  try {
    await waitFor(() => stateOf(m.root).includes('ready'));
    const chip = m
      .byTest('projects-chosen')
      .find((n) => n.props['data-project'] === gone);
    const sent = s.calls
      .filter((c) => c[1] === 'project-comparison')
      .map((c) => JSON.parse(String(c[2].projects)));
    t.deepEqual(
      [
        !!chip &&
          allNodes(chip).some(
            (n) => n.props['data-test'] === 'projects-unknown'
          ),
        flat(m.one('projects-unknown')),
        m.byTest('projects-unknown').length,
        sent.pop(),
        stateOf(m.root),
        !!m.one('projects-table'),
        flat(m.root).includes('list_dimensions'),
      ],
      [true, en('projects.unknown'), 1, kept, ['ready'], true, false],
      'marked at its own chip (with its Remove); the other two compared; no server English'
    );
  } finally {
    m.unmount();
  }
  const only = await mountPage(path.join(pages, 'ProjectComparison.vue'), {
    route: `/budgets/projects?projects=${encodeURIComponent(gone)}`,
    mocks: mocks(s.api),
  });
  try {
    await waitFor(() => !!only.one('projects-unknown'));
    await settle(4);
    t.deepEqual(
      [stateOf(only.root), flat(only.root).includes(en('app.retry'))],
      [[], false],
      'only an unknown name: marked; no StateBlock, no Try again'
    );
  } finally {
    only.unmount();
  }
});
