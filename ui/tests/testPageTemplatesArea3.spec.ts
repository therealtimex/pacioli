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
import { allNodes, forgetCompiled, mountPage, textOf, waitFor } from './sfc';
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
      [1, 3, 3, true],
      'one row: the account, this period, the comparison (muted), over the 3 cells of each row'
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
        ['empty'],
        null,
        en('report.emptyPeriod', { from: '2026-01-01', to: '2026-06-30' }),
      ]
    );
  } finally {
    empty.m.unmount();
  }
});

test('task ga3 (Product/UX ga3 ask 3 S3): words with values write each date the language’s way, as translate() does', (t) => {
  signIn();
  const { wordsWithValues } =
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    require('../src/lib/reportPage') as typeof import('../src/lib/reportPage');
  const was = session!.session.lang;
  try {
    for (const lang of ['en', 'vi', 'pl'] as const) {
      session!.session.lang = lang;
      const parts = wordsWithValues('bs.balance', { date: '2026-12-14' });
      t.equal(
        parts.map((p) => p.text).join(''),
        translate(lang, 'bs.balance', { date: '2026-12-14' }),
        `${lang}: the same words as translate()`
      );
    }
    session!.session.lang = 'pl';
    t.deepEqual(
      wordsWithValues('bs.balance', { date: '2026-12-14' }).filter(
        (p) => p.value
      ),
      [{ text: '14.12.2026', value: true }],
      'pl: the date as Polish writes it, whole'
    );
  } finally {
    session!.session.lang = was;
  }
  t.end();
});
