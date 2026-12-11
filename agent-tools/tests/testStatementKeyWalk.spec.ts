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
 * The reach (lead r145/r146, verifier-2's r111 and r112 notes 1): a walk
 * checks only the objects an answer gives, so an empty array's element
 * type, or an optional object never given, is never checked. Each walk
 * compares every object path the types describe, those of required keys
 * only included, with the objects it visited: every one is reached, or
 * named in UNREACHED_* with its reason (none today). A change that empties
 * a section (an investing line no longer listed) fails it. The tools' walk
 * also sees each optional key present at least once.
 *
 * A synthetic US company (after verifier-2's core-verify2 r49 and r111
 * probes): two branches under a group, a project, sales and rent with and
 * without them; in each year a loan, a building bought for cash, its
 * depreciation, capital, and an asset no rule or type classifies (so the
 * cash flow's `unclassified` has a row); a cash flow and an equity
 * classification setting the company made (each the default it replaces,
 * so no figure moves; `basis.settings`); 2026 closed with #35's closing
 * entries (a 2027 comparison's `comparative.closingEntries`); an opening
 * entry on 2026-01-01 (the cash flow's `basis.openingEntryDetails`). All names
 * and figures are made up (shared rule 9).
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
  objectPathsOf,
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

async function entry(
  date: string,
  lines: [string, number, number][],
  entryType = 'Journal Entry'
) {
  const je = fyo.doc.getNewDoc(ModelNameEnum.JournalEntry, {
    entryType,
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
  // Lead r111 (#85): an opening entry where the books start, so the cash
  // flow's basis.openingEntryDetails has an element to walk.
  await entry(
    '2026-01-01',
    [
      ['Cash', 500, 0],
      ['Capital Stock', 0, 500],
    ],
    'Opening Entry'
  );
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
  // One setting per statement, each the classification it already has
  // (basis.settings has rows; no figure moves).
  for (const [statement, account, more] of [
    [
      'cashFlow',
      'Unsecured Loans',
      { section: 'financing', line: 'borrowings' },
    ],
    [
      'equity',
      'Capital Stock',
      { component: 'capital', movement: 'contributions' },
    ],
  ] as [string, string, Record<string, string>][]) {
    const out = await invokeAgentTool(fyo, 'set_statement_classification', {
      statement,
      account,
      ...more,
      idempotencyKey: `keywalk-setting-${statement}`,
      agentId: 'keywalk',
      reason: 'basis.settings rows for the key walk',
    });
    t.equal(
      (out.result as Any).account,
      account,
      `${statement} setting on ${account}`
    );
  }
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
  // The comparative is 2026, with its closing entries.
  [
    'get_changes_in_equity',
    'ChangesInEquityAnswer',
    { fromDate: '2027-01-01', toDate: '2027-12-31', compare: 'previousYear' },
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
    'ProfitAndLossCsvAnswer',
    { ...Q26, costCenter: 'Branches', format: 'csv' },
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
    { ...Q26, groupBy: 'project', format: 'csv' },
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
    { from: '2027-01-01', to: '2027-12-31', compare: 'previousYear' },
  ],
  [
    'changes-in-equity',
    'changesInEquity',
    'ChangesInEquityCsvAnswer',
    { ...Q26, format: 'csv' },
  ],
  [
    'changes-in-equity',
    'changesInEquity',
    'ChangesInEquityCsvAnswer',
    { ...QH27, compare: 'previousYear', format: 'csv' },
  ],
];

/**
 * The object paths the types describe that the walk never visited: an
 * object no answer gave (an empty array's element, an absent optional
 * object, a null where an object is also allowed), whatever its keys.
 * Each walk names the ones it expects, with the reason; anything else,
 * such as a section a change leaves empty, fails it (lead r145/r146).
 */
function unreached(types: Iterable<string>, cov: Coverage) {
  const all = new Set<string>();
  for (const type of types) objectPathsOf(shape(type), type, all);
  const missed = [...all].filter((k) => !cov.objects.has(k)).sort();
  return { all: all.size, missed };
}
// The company gives every section rows in both years, a setting per
// statement, and a comparison over the closed 2026. #90: the balance
// sheet's net assets by class are given only for a US nonprofit pack
// company; testDonorRestrictions walks them (the tool, with and without a
// comparison, and the view) against the same types.
// core2 r165: a comparison's `note` and `fiscalYear`, and `noComparison`,
// are given only around a first fiscal year that isn't 12 months; this
// company's years are calendar years. testFirstYearStatements165 walks a
// company with such a year (the tools and the views) against the same
// types and sees each.
const FIRST_YEAR_ONLY = (types: string[], csv: boolean) =>
  types.flatMap((x) => [
    `${x}.noComparison`,
    ...(csv && x.startsWith('ChangesInEquity')
      ? []
      : [`${x}.comparative.fiscalYear`, `${x}.comparative.fiscalYear.length`]),
  ]);
const FIRST_YEAR_ONLY_KEY =
  /^[A-Za-z]+(Answer|View)\.(noComparison|comparative\.(note|fiscalYear))$/;
const UNREACHED_TOOLS: string[] = [
  'BalanceSheetAnswer.equity.comparative.netAssets',
  'BalanceSheetAnswer.equity.netAssets',
  ...FIRST_YEAR_ONLY(
    ['CashFlowAnswer', 'ChangesInEquityAnswer', 'ProfitAndLossAnswer'],
    false
  ),
  ...FIRST_YEAR_ONLY(
    ['CashFlowCsvAnswer', 'ChangesInEquityCsvAnswer', 'ProfitAndLossCsvAnswer'],
    true
  ),
].sort();
// #89: `title` and `reportingPack` are given only for a company on a
// reporting pack; this company has none. testUsNonprofit walks a pack
// company's answers against the same types and sees both. #90: so is
// `equity.netAssets` (above).
const PACK_ONLY_KEY =
  /^([A-Za-z]+Answer\.(title|reportingPack)|BalanceSheetAnswer\.equity(\.comparative)?\.netAssets)$/;
const UNREACHED_VIEWS: string[] = [
  'BalanceSheetView.equity.comparative.netAssets',
  'BalanceSheetView.equity.netAssets',
  ...FIRST_YEAR_ONLY(
    ['CashFlowView', 'ChangesInEquityAnswer', 'ProfitAndLossView'],
    false
  ),
  ...FIRST_YEAR_ONLY(
    ['CashFlowCsvAnswer', 'ChangesInEquityCsvAnswer', 'ProfitAndLossCsvAnswer'],
    true
  ),
].sort();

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

test('every tool answer matches its type, key by key, both ways; every object path of the types reached; every optional key seen', async (t) => {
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
  const reach = unreached(
    TOOL_CASES.map(([, type]) => type),
    cov
  );
  t.deepEqual(
    reach.missed,
    UNREACHED_TOOLS,
    `every object path the types describe is reached (${
      reach.all - reach.missed.length
    } of ${reach.all}; ${cov.optional.size} optional keys)`
  );
  t.deepEqual(
    [...cov.optional]
      .filter(
        (k) =>
          !cov.seen.has(k) &&
          !PACK_ONLY_KEY.test(k) &&
          !FIRST_YEAR_ONLY_KEY.test(k)
      )
      .sort(),
    [],
    `every optional key present at least once (${cov.seen.size} of them)`
  );
});

test('every view answer matches its view type: the tool answer and its drill-down; every object path reached', async (t) => {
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
  const reach = unreached(
    VIEW_CASES.map(([, , type]) => type),
    cov
  );
  t.deepEqual(
    reach.missed,
    UNREACHED_VIEWS,
    `every object path the view types describe is reached (${
      reach.all - reach.missed.length
    } of ${reach.all}; ${cov.optional.size} optional keys)`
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

/**
 * The reach's other side (verifier-2's r113 note 1, lead r149): the walks
 * above pin what `check` visited, but a path `objectPathsOf` stopped
 * listing would only leave them less to check. So its list is pinned here
 * on a made-up shape with each kind of path the statement types have: an
 * array of objects (with an optional object in its element), an optional
 * object, a union of two objects and null (dropping any one member loses a
 * path), and a nested object of required keys only.
 */
test('objectPathsOf lists every object path of a shape: array elements, optional objects, each union member, required-only nesting', (t) => {
  const str: Shape = { k: 'prim', t: 'string' };
  const num: Shape = { k: 'prim', t: 'number' };
  const obj = (
    name: string,
    props: Record<string, [Shape, boolean?]>
  ): Shape => ({
    k: 'obj',
    name,
    props: Object.fromEntries(
      Object.entries(props).map(([k, [s, opt]]) => [k, { opt: !!opt, s }])
    ),
    index: null,
  });
  const root = obj('Root', {
    lines: [
      {
        k: 'arr',
        el: obj('Line', {
          amount: [str],
          detail: [obj('Detail', { note: [str] }), true],
        }),
      },
    ],
    extra: [obj('Extra', { n: [num] }), true],
    basis: [
      {
        k: 'union',
        of: [
          obj('A', { a: [obj('AInner', { x: [str] })] }),
          { k: 'null' },
          obj('B', { b: [obj('BInner', { y: [num] })] }),
        ],
      },
    ],
    meta: [obj('Meta', { inner: [obj('Inner', { code: [str] })] })],
    // agent r210 (verifier-2 r114 notes 1–2): one object four segments
    // down, and one under an index signature.
    deep: [
      obj('Deep', {
        d1: [obj('D1', { d2: [obj('D2', { d3: [obj('D3', { z: [str] })] })] })],
      }),
      true,
    ],
    byKey: [
      {
        k: 'obj',
        name: 'ByKey',
        props: {},
        index: obj('Keyed', { v: [num] }),
      },
      true,
    ],
  });
  const ALL = [
    'Root',
    'Root.basis',
    'Root.basis.a',
    'Root.basis.b',
    'Root.byKey',
    'Root.byKey.*',
    'Root.deep',
    'Root.deep.d1',
    'Root.deep.d1.d2',
    'Root.deep.d1.d2.d3',
    'Root.extra',
    'Root.lines[]',
    'Root.lines[].detail',
    'Root.meta',
    'Root.meta.inner',
  ];
  t.deepEqual([...objectPathsOf(root, 'Root')].sort(), ALL, 'the exact list');

  // `check` names the paths the same way: values that give every branch
  // visit exactly the listed paths, and no error.
  const full = coverage();
  const errs: string[] = [];
  const meta = { inner: { code: 'm' } };
  for (const v of [
    {
      lines: [{ amount: '1', detail: { note: 'n' } }],
      extra: { n: 1 },
      basis: { a: { x: 'x' } },
      meta,
      deep: { d1: { d2: { d3: { z: 'z' } } } },
      byKey: { k1: { v: 1 } },
    },
    { lines: [], basis: { b: { y: 2 } }, meta },
  ]) {
    check(v, root, 'Root', errs, full);
  }
  t.deepEqual(errs, [], 'both values fit the shape');
  // agent r210: `check` names an index signature's objects by their own
  // keys (Root.byKey.k1), so 'Root.byKey.*' is listed but never visited:
  // the reason typeShape.ts says none of the statement types may have one
  // unnoticed. Every other listed path is visited.
  t.deepEqual(
    [...full.objects].sort(),
    [...ALL.filter((p) => p !== 'Root.byKey.*'), 'Root.byKey.k1'].sort(),
    'a walk of every branch visits each listed path (an index object by its key)'
  );

  // An answer with an empty array, no optional object and a null leaves
  // those paths unvisited: the reach would name them.
  const thin = coverage();
  check({ lines: [], basis: null, meta }, root, 'Root', errs, thin);
  t.deepEqual(errs, [], 'the thin value fits too');
  t.deepEqual(
    ALL.filter((p) => !thin.objects.has(p)),
    [
      'Root.basis',
      'Root.basis.a',
      'Root.basis.b',
      'Root.byKey',
      'Root.byKey.*',
      'Root.deep',
      'Root.deep.d1',
      'Root.deep.d1.d2',
      'Root.deep.d1.d2.d3',
      'Root.extra',
      'Root.lines[]',
      'Root.lines[].detail',
    ],
    'the thin value leaves the array element, the optional object and the union members unreached'
  );
  t.end();
});

closeTestFyo(fyo, __filename);
