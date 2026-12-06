/**
 * Pacioli (#72, #77; lead r141): every statement answer, at runtime,
 * against the type viewTypes.ts declares for it, key by key, both ways.
 *
 * - The tools (get_profit_and_loss, get_balance_sheet, get_general_ledger,
 *   get_cash_flow_statement, get_changes_in_equity; json and csv; with and
 *   without a comparison, by dimension) against core's answer types, as
 *   viewTypes re-exports them.
 * - The views (/api/view/profit-and-loss, balance-sheet, general-ledger,
 *   cash-flow, changes-in-equity) against the view types: the tool's
 *   answer and its drill-down (`ledger`, `totalAccount`, the cash flow's
 *   `moved`).
 *
 * The shape comes from the TypeScript checker (typeShape.ts), so it is the
 * type as declared, not a copy. The compile-time pin can't see past a
 * helper that declares its return type (the cash flow's `lineOut`, `flow`,
 * the account rows' `accountLine`): a key such a helper adds goes out in
 * the JSON and passes tsc. Here it fails: no key the type lacks, every
 * required key present, each value of its type, null only where allowed.
 *
 * The reach (lead r145, verifier-2's r111 note 1): a walk checks only the
 * objects an answer gives, so an empty array's element type is never
 * checked. Each walk compares every optional key the types have with the
 * keys of the objects it visited: all 43 of the tools' and all 146 of the
 * views' are reached, and each of the tools' 43 is seen present. A change
 * that empties a section (an investing line no longer listed) fails it.
 *
 * A synthetic US company (after verifier-2's core-verify2 r49 and r111
 * probes): two branches under a group, a project, sales and rent with and
 * without them; in each year a loan, a building bought for cash, its
 * depreciation, capital, and an asset no rule or type classifies (so the
 * cash flow's `unclassified` has a row); 2026 closed with #35's closing
 * entries. All names and figures are made up (shared rule 9).
 */
import { Fyo } from 'fyo';
import {
  draftClosingEntries,
  planYearEndClosing,
} from 'models/closing/yearEnd';
import { ModelNameEnum } from 'models/types';
import { resolveSetupWizardOptions } from 'server/core';
import setupInstance from 'setup/setupInstance';
import test from 'tape';
import { closeTestFyo, getTestFyo } from 'tests/helpers';
import { invokeAgentTool } from '../invoke';
import { handleViewRequest } from '../viewHttp';
import {
  anyNodes,
  check,
  coverage,
  Coverage,
  optionalKeysOf,
  Shape,
  shapeOfExport,
} from './typeShape';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;
const fyo: Fyo = getTestFyo();
const APPROVER_TOKEN = 'test-approver-token-keywalk-0123456789ab';
const TYPES = 'agent-tools/viewTypes.ts';

test('setup: approver token for this file', (t) => {
  process.env.PACIOLI_APPROVER_TOKEN = APPROVER_TOKEN;
  delete process.env.PACIOLI_AGENT_TOOL_TOKEN;
  t.end();
});

const at = (date: string) => new Date(`${date}T00:00:00`);

async function sale(date: string, lines: Record<string, unknown>[]) {
  const inv = fyo.doc.getNewDoc('SalesInvoice', {
    party: 'Walk Buyer',
    date: at(date),
  });
  await inv.set('party', 'Walk Buyer');
  for (const l of lines) {
    await inv.append('items', { item: 'Walk Svc', quantity: 1, ...l } as Any);
  }
  await inv.sync();
  await inv.submit();
}

async function rent(date: string, amount: number, dims: Any = {}) {
  const je = fyo.doc.getNewDoc(ModelNameEnum.JournalEntry, {
    entryType: 'Journal Entry',
    date: at(date),
  });
  await je.append('accounts', {
    account: 'Office Rent',
    debit: fyo.pesa(amount),
    credit: fyo.pesa(0),
    ...dims,
  } as Any);
  await je.append('accounts', {
    account: 'Cash',
    debit: fyo.pesa(0),
    credit: fyo.pesa(amount),
  } as Any);
  await je.sync();
  await je.submit();
}

async function entry(date: string, lines: [string, number, number][]) {
  const je = fyo.doc.getNewDoc(ModelNameEnum.JournalEntry, {
    entryType: 'Journal Entry',
    date: at(date),
  });
  for (const [account, debit, credit] of lines) {
    await je.append('accounts', {
      account,
      debit: fyo.pesa(debit),
      credit: fyo.pesa(credit),
    } as Any);
  }
  await je.sync();
  await je.submit();
}

/**
 * Lead r145 (verifier-2's r111 note 1): rows in every section, so no array
 * the types describe comes back empty: a loan (financing), a building
 * bought for cash (investing), its depreciation (an adjustment), capital
 * (financing, and equity's contributions), and an asset no rule or type
 * classifies (unclassified).
 */
async function sections(year: string, k: number) {
  await entry(`${year}-02-15`, [
    ['Cash', 1000 * k, 0],
    ['Unsecured Loans', 0, 1000 * k],
  ]);
  await entry(`${year}-02-20`, [
    ['Buildings', 600 * k, 0],
    ['Cash', 0, 600 * k],
  ]);
  await entry(`${year}-03-01`, [
    ['Cash', 500 * k, 0],
    ['Capital Stock', 0, 500 * k],
  ]);
  await entry(`${year}-03-31`, [
    ['Depreciation', 10 * k, 0],
    ['Accumulated Depreciation', 0, 10 * k],
  ]);
  await entry(`${year}-04-10`, [
    ['Walk Suspense', 70 * k, 0],
    ['Cash', 0, 70 * k],
  ]);
}

test('setup: a US company, a group of two branches, a project, 2026 closed, 2027 activity', async (t) => {
  const options = await resolveSetupWizardOptions(fyo, {
    country: 'United States',
    companyName: 'Key Walk Co',
    fiscalYearStart: '2026-01-01',
  });
  await setupInstance(':memory:', options, fyo);
  await fyo.doc
    .getNewDoc(ModelNameEnum.CostCenter, { name: 'Branches', isGroup: true })
    .sync();
  for (const name of ['East', 'West']) {
    await fyo.doc
      .getNewDoc(ModelNameEnum.CostCenter, {
        name,
        parentCostCenter: 'Branches',
      })
      .sync();
  }
  await fyo.doc.getNewDoc(ModelNameEnum.Project, { name: 'Alpha' }).sync();
  await fyo.doc
    .getNewDoc('Party', { name: 'Walk Buyer', role: 'Customer' })
    .sync();
  await fyo.doc
    .getNewDoc('Item', {
      name: 'Walk Svc',
      rate: 1,
      itemType: 'Service',
      for: 'Both',
    })
    .sync();
  await sale('2026-03-10', [
    { rate: 100, costCenter: 'East', project: 'Alpha' },
    { rate: 200, costCenter: 'West' },
    { rate: 50 },
  ]);
  await rent('2026-04-05', 30, { costCenter: 'East', project: 'Alpha' });
  await rent('2026-04-05', 20);
  // An asset outside every rule: a group straight under the root, no type.
  const [assets] = (await fyo.db.getAllRaw('Account', {
    fields: ['name'],
    filters: { rootType: 'Asset', isGroup: true, parentAccount: null },
  })) as Any[];
  await fyo.doc
    .getNewDoc('Account', {
      name: 'Walk Other Assets',
      parentAccount: assets.name,
      rootType: 'Asset',
      isGroup: true,
    })
    .sync();
  await fyo.doc
    .getNewDoc('Account', {
      name: 'Walk Suspense',
      parentAccount: 'Walk Other Assets',
      rootType: 'Asset',
      isGroup: false,
    })
    .sync();
  await sections('2026', 1);
  const plan = await planYearEndClosing(fyo, { toDate: '2026-12-31' });
  for (const name of await draftClosingEntries(fyo, plan)) {
    await (
      await fyo.doc.getDoc(ModelNameEnum.JournalEntry, name, {
        skipDocumentCache: true,
      })
    ).submit();
  }
  await sale('2027-02-01', [{ rate: 40, costCenter: 'East' }, { rate: 60 }]);
  await rent('2027-05-02', 25, { project: 'Alpha' });
  await sections('2027', 2);
  t.pass('ready');
});

/* ------------------------------------------------------------------ */
/* The walk                                                            */
/* ------------------------------------------------------------------ */

const shapes = new Map<string, Shape>();
function shape(type: string): Shape {
  if (!shapes.has(type)) shapes.set(type, shapeOfExport(TYPES, type));
  return shapes.get(type)!;
}

async function tool(name: string, input: Record<string, unknown>) {
  return JSON.parse(
    JSON.stringify((await invokeAgentTool(fyo, name, input)).result)
  ) as Any;
}

async function view(route: string, query: Record<string, string>) {
  const out = (await handleViewRequest(
    {
      method: 'GET',
      route: route as Any,
      query,
      params: {},
      headers: { authorization: `Bearer ${APPROVER_TOKEN}` },
    },
    { getFyo: () => fyo }
  )) as { status: number; payload: Any };
  if (out.status !== 200) {
    throw new Error(`${route}: ${out.status} ${JSON.stringify(out.payload)}`);
  }
  return JSON.parse(JSON.stringify(out.payload)) as Any;
}

const Y26 = { fromDate: '2026-01-01', toDate: '2026-12-31' };
const H27 = { fromDate: '2027-01-01', toDate: '2027-06-30' };
const CSV = { format: 'csv' };

/** [tool, its answer's type, input]. */
const TOOL_CASES: [string, string, Record<string, unknown>][] = [
  ['get_profit_and_loss', 'ProfitAndLossAnswer', Y26],
  [
    'get_profit_and_loss',
    'ProfitAndLossAnswer',
    { ...H27, compare: 'previousYear', periodicity: 'quarterly' },
  ],
  [
    'get_profit_and_loss',
    'ProfitAndLossAnswer',
    { ...Y26, costCenter: 'East', periodicity: 'none' },
  ],
  [
    'get_profit_and_loss',
    'ProfitAndLossAnswer',
    { ...Y26, project: null, includeClosingEntries: true },
  ],
  [
    'get_profit_and_loss',
    'ProfitAndLossCsvAnswer',
    { ...H27, compare: 'previousPeriod', ...CSV },
  ],
  [
    'get_profit_and_loss',
    'ProfitAndLossCsvAnswer',
    { ...Y26, costCenter: 'Branches', ...CSV },
  ],
  [
    'get_profit_and_loss',
    'ProfitAndLossByDimensionAnswer',
    { ...Y26, groupBy: 'costCenter' },
  ],
  [
    'get_profit_and_loss',
    'ProfitAndLossByDimensionAnswer',
    { ...Y26, groupBy: 'project' },
  ],
  [
    'get_profit_and_loss',
    'ProfitAndLossByDimensionCsvAnswer',
    { ...Y26, groupBy: 'costCenter', ...CSV },
  ],
  ['get_balance_sheet', 'BalanceSheetAnswer', { date: '2026-12-31' }],
  [
    'get_balance_sheet',
    'BalanceSheetAnswer',
    { date: '2027-03-31', compare: 'previousPeriodEnd' },
  ],
  [
    'get_balance_sheet',
    'BalanceSheetAnswer',
    { date: '2027-03-31', compareDate: '2026-06-30' },
  ],
  [
    'get_balance_sheet',
    'BalanceSheetCsvAnswer',
    { date: '2027-03-31', compare: 'sameDateLastYear', ...CSV },
  ],
  [
    'get_balance_sheet',
    'BalanceSheetCsvAnswer',
    { date: '2026-12-31', ...CSV },
  ],
  [
    'get_general_ledger',
    'GeneralLedgerAnswer',
    { fromDate: '2026-01-01', toDate: '2027-12-31' },
  ],
  [
    'get_general_ledger',
    'GeneralLedgerAnswer',
    { ...Y26, account: 'Income', groupBy: 'costCenter', limit: 2 },
  ],
  [
    'get_general_ledger',
    'GeneralLedgerAnswer',
    { ...Y26, costCenter: 'East', groupBy: 'project' },
  ],
  [
    'get_general_ledger',
    'GeneralLedgerCsvAnswer',
    { fromDate: '2026-01-01', toDate: '2027-12-31', ...CSV },
  ],
  [
    'get_general_ledger',
    'GeneralLedgerCsvAnswer',
    { ...Y26, groupBy: 'project', party: 'Walk Buyer', ...CSV },
  ],
  ['get_cash_flow_statement', 'CashFlowAnswer', Y26],
  [
    'get_cash_flow_statement',
    'CashFlowAnswer',
    { ...H27, compare: 'previousYear', periodicity: 'quarterly' },
  ],
  [
    'get_cash_flow_statement',
    'CashFlowCsvAnswer',
    { ...H27, compare: 'previousPeriod', ...CSV },
  ],
  [
    'get_cash_flow_statement',
    'CashFlowCsvAnswer',
    { ...Y26, periodicity: 'none', ...CSV },
  ],
  ['get_changes_in_equity', 'ChangesInEquityAnswer', Y26],
  [
    'get_changes_in_equity',
    'ChangesInEquityAnswer',
    { ...H27, compare: 'previousYear' },
  ],
  [
    'get_changes_in_equity',
    'ChangesInEquityCsvAnswer',
    { ...H27, compare: 'previousPeriod', ...CSV },
  ],
  ['get_changes_in_equity', 'ChangesInEquityCsvAnswer', { ...Y26, ...CSV }],
];

const Q26 = { from: '2026-01-01', to: '2026-12-31' };
const QH27 = { from: '2027-01-01', to: '2027-06-30' };

/** [route, the answer's key, its type, query]. */
const VIEW_CASES: [string, string, string, Record<string, string>][] = [
  ['profit-and-loss', 'profitAndLoss', 'ProfitAndLossView', Q26],
  [
    'profit-and-loss',
    'profitAndLoss',
    'ProfitAndLossView',
    { ...QH27, compare: 'previousYear', periodicity: 'quarterly' },
  ],
  [
    'profit-and-loss',
    'profitAndLoss',
    'ProfitAndLossView',
    { ...Q26, costCenter: 'East', periodicity: 'none' },
  ],
  [
    'profit-and-loss',
    'profitAndLoss',
    'ProfitAndLossView',
    { ...Q26, project: 'Alpha', includeClosingEntries: 'true' },
  ],
  [
    'profit-and-loss',
    'profitAndLoss',
    'ProfitAndLossView',
    { ...Q26, unassigned: 'project' },
  ],
  [
    'profit-and-loss',
    'profitAndLoss',
    'ProfitAndLossByDimensionView',
    { ...Q26, groupBy: 'costCenter' },
  ],
  [
    'profit-and-loss',
    'profitAndLoss',
    'ProfitAndLossCsvAnswer',
    { ...QH27, compare: 'previousPeriod', format: 'csv' },
  ],
  [
    'profit-and-loss',
    'profitAndLoss',
    'ProfitAndLossByDimensionCsvAnswer',
    { ...Q26, groupBy: 'project', format: 'csv' },
  ],
  ['balance-sheet', 'balanceSheet', 'BalanceSheetView', { date: '2026-12-31' }],
  [
    'balance-sheet',
    'balanceSheet',
    'BalanceSheetView',
    { date: '2027-03-31', compare: 'previousPeriodEnd' },
  ],
  [
    'balance-sheet',
    'balanceSheet',
    'BalanceSheetCsvAnswer',
    { date: '2027-03-31', compareDate: '2026-06-30', format: 'csv' },
  ],
  [
    'general-ledger',
    'generalLedger',
    'GeneralLedgerAnswer',
    { ...Q26, groupBy: 'costCenter' },
  ],
  [
    'general-ledger',
    'generalLedger',
    'GeneralLedgerCsvAnswer',
    { ...Q26, format: 'csv' },
  ],
  ['cash-flow', 'cashFlow', 'CashFlowView', Q26],
  [
    'cash-flow',
    'cashFlow',
    'CashFlowView',
    { ...QH27, compare: 'previousYear', periodicity: 'quarterly' },
  ],
  [
    'cash-flow',
    'cashFlow',
    'CashFlowCsvAnswer',
    { ...QH27, compare: 'previousPeriod', format: 'csv' },
  ],
  ['changes-in-equity', 'changesInEquity', 'ChangesInEquityAnswer', Q26],
  [
    'changes-in-equity',
    'changesInEquity',
    'ChangesInEquityAnswer',
    { ...QH27, compare: 'previousYear' },
  ],
  [
    'changes-in-equity',
    'changesInEquity',
    'ChangesInEquityCsvAnswer',
    { ...Q26, format: 'csv' },
  ],
];

/**
 * The optional keys the types have that the walk never reached: those of an
 * object no answer gave (an empty array's elements, an absent optional
 * object). Each walk names the ones it expects; anything else, such as a
 * section a change leaves empty, fails it (lead r145).
 */
function unreached(types: Iterable<string>, cov: Coverage): string[] {
  const all = new Set<string>();
  for (const type of types) optionalKeysOf(shape(type), type, all);
  return [...all].filter((k) => !cov.optional.has(k)).sort();
}
// None today: the company gives every section rows, in both years.
const UNREACHED_TOOLS: string[] = [];
const UNREACHED_VIEWS: string[] = [];

test('the types are concrete: no `any` in any shape the walk reads', (t) => {
  const types = new Set([
    ...TOOL_CASES.map(([, type]) => type),
    ...VIEW_CASES.map(([, , type]) => type),
  ]);
  for (const type of types) {
    t.equal(anyNodes(shape(type)), 0, `${type}: no any`);
  }
  t.end();
});

test('every tool answer matches its type, key by key, both ways; every object of the types reached, every optional key seen', async (t) => {
  const cov = coverage();
  for (const [name, type, input] of TOOL_CASES) {
    const errs: string[] = [];
    check(await tool(name, input), shape(type), type, errs, cov);
    t.deepEqual(errs, [], `${name} ${JSON.stringify(input)}: a ${type}`);
  }
  t.equal(
    new Set(TOOL_CASES.map(([, type]) => type)).size,
    12,
    'all 12 answer types walked'
  );
  t.deepEqual(
    unreached(
      TOOL_CASES.map(([, type]) => type),
      cov
    ),
    UNREACHED_TOOLS,
    `the walk reaches every object the types describe (${cov.optional.size} optional keys)`
  );
  t.deepEqual(
    [...cov.optional].filter((k) => !cov.seen.has(k)).sort(),
    [],
    `every optional key present at least once (${cov.seen.size} of them)`
  );
});

test('every view answer matches its view type: the tool answer and its drill-down; every object reached', async (t) => {
  const cov = coverage();
  for (const [route, key, type, query] of VIEW_CASES) {
    const payload = await view(route, query);
    t.deepEqual(
      [Object.keys(payload).sort(), payload.success],
      [[key, 'success'].sort(), true],
      `${route}: { success: true, ${key} }`
    );
    const errs: string[] = [];
    check(payload[key], shape(type), type, errs, cov);
    t.deepEqual(errs, [], `${route} ${JSON.stringify(query)}: a ${type}`);
  }
  // The drill-down's optional parts, each seen at least once.
  const row = '[].accounts[].moved.comparative';
  for (const k of [
    `CashFlowView.operating.workingCapital${row}`,
    'BalanceSheetView.equity.comparative',
    'ProfitAndLossView.ledger.costCenter',
    'ProfitAndLossView.ledger.project',
    'ProfitAndLossView.ledger.unassigned',
    'ProfitAndLossByDimensionView.columns[].ledger.unassigned',
    'ProfitAndLossByDimensionView.columns[].ledger.costCenter',
    'BalanceSheetView.equity.comparative',
  ]) {
    t.ok(cov.seen.has(k), `${k}: seen present`);
  }
  t.deepEqual(
    unreached(
      VIEW_CASES.map(([, , type]) => type),
      cov
    ),
    UNREACHED_VIEWS,
    `the walk reaches every object the view types describe (${cov.optional.size} optional keys)`
  );
});

test('the walk bites: an extra key, a missing key, a null or a number where a string is typed', async (t) => {
  const base = await view('cash-flow', {
    ...QH27,
    compare: 'previousYear',
    periodicity: 'quarterly',
  });
  const s = shape('CashFlowView');
  const wc = (o: Any) => o.cashFlow.operating.workingCapital[0];
  t.ok(wc(base)?.accounts.length, 'a working capital line with an account');
  const cases: [string, (o: Any) => void][] = [
    // What a helper with a declared return type could add (lineOut).
    [
      'an extra key on an account row',
      (o) => (wc(o).accounts[0].section = 'x'),
    ],
    ['an extra key on a line', (o) => (wc(o).extra = 1)],
    ['a required key dropped', (o) => delete wc(o).accounts[0].moved],
    ['a null where a string is typed', (o) => (wc(o).label = null)],
    ['a number in a nested string', (o) => (o.cashFlow.netChange.total = 1)],
    [
      'an extra key on a comparative',
      (o) => (wc(o).accounts[0].moved.comparative.extra = '0'),
    ],
  ];
  for (const [what, change] of cases) {
    const o = JSON.parse(JSON.stringify(base));
    change(o);
    const errs: string[] = [];
    check(o.cashFlow, s, 'CashFlowView', errs);
    t.ok(errs.length, `${what}: caught (${errs[0]})`);
  }
});

closeTestFyo(fyo, __filename);
