/**
 * Pacioli (#72, UX review S2-8; lead core-task r78/r79): a statement figure
 * opens the account ledger, and the ledger adds up to the figure.
 *
 * - /api/view/ledger selects rows as the statements do: by cost centre (a
 *   group takes the centres under it) or project, or the rows without one
 *   (`unassigned`); without posted closing entries (`closingEntries=
 *   excluded`, #49); with the opening from the start of the fiscal year
 *   that contains `from` (`since=fiscalYear`, D1). It gives `movement`
 *   (debits − credits), the filters it used, labels, and for a group
 *   `accountBalances`, which add up to the group's figures.
 * - Every figure is recomputed here from the raw AccountingLedgerEntry rows,
 *   on its own (inv.py style): live rows, a group's accounts by walking
 *   parentAccount, a centre's by walking parentCostCenter, closing entries
 *   by their journal entry's entryType. The report code is not used for it.
 *
 * A synthetic US company: two branches under a group, a project, a sale
 * cancelled, 2026 closed with #35's closing entries, and 2027 activity.
 * All names and figures are made up (shared rule 9).
 */
import { companyToday } from 'models/companyTimeZone';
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
import { ledgerDateToISO } from '../money';
import { handleViewRequest } from '../viewHttp';
import { invokeAgentTool } from '../invoke';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;
const first: Fyo = getTestFyo();
/** The company the helpers and the views read: the first, then (r81) the second. */
let fyo: Fyo = first;
const APPROVER_TOKEN = 'test-approver-token-drilldown-0123456789';

test('setup: approver token for this file', (t) => {
  process.env.PACIOLI_APPROVER_TOKEN = APPROVER_TOKEN;
  delete process.env.PACIOLI_AGENT_TOOL_TOKEN;
  t.end();
});

async function view(
  route: string,
  query: Record<string, string>
): Promise<{ status: number; payload: Any }> {
  return (await handleViewRequest(
    {
      method: 'GET',
      route: route as Any,
      query,
      params: {},
      headers: { authorization: `Bearer ${APPROVER_TOKEN}` },
    },
    { getFyo: () => fyo }
  )) as Any;
}

/* ------------------------------------------------------------------ */
/* The company                                                         */
/* ------------------------------------------------------------------ */

const at = (date: string) => new Date(`${date}T00:00:00`);

async function sale(date: string, lines: Record<string, unknown>[]) {
  const inv = fyo.doc.getNewDoc('SalesInvoice', {
    party: 'Drill Buyer',
    date: at(date),
  });
  await inv.set('party', 'Drill Buyer');
  for (const l of lines) {
    await inv.append('items', { item: 'Drill Svc', quantity: 1, ...l } as Any);
  }
  await inv.sync();
  await inv.submit();
  return inv;
}

async function rent(date: string, amount: number, extra = {}) {
  const je = fyo.doc.getNewDoc(ModelNameEnum.JournalEntry, {
    entryType: 'Journal Entry',
    date: at(date),
  });
  await je.append('accounts', {
    account: 'Office Rent',
    debit: fyo.pesa(amount),
    credit: fyo.pesa(0),
    ...extra,
  } as Any);
  await je.append('accounts', {
    account: 'Cash',
    debit: fyo.pesa(0),
    credit: fyo.pesa(amount),
  } as Any);
  await je.sync();
  await je.submit();
}

let receivable = '';

test('setup: a US company, branches East and West under a group, a project; 2026 closed, 2027 begun', async (t) => {
  const options = await resolveSetupWizardOptions(fyo, {
    country: 'United States',
    companyName: 'Drill Down Sample Co',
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
    .getNewDoc('Party', { name: 'Drill Buyer', role: 'Customer' })
    .sync();
  await fyo.doc
    .getNewDoc('Item', {
      name: 'Drill Svc',
      rate: 1,
      itemType: 'Service',
      for: 'Both',
    })
    .sync();

  const first = await sale('2026-03-10', [
    { rate: 100, costCenter: 'East', project: 'Alpha' },
    { rate: 200, costCenter: 'West' },
    { rate: 50 },
  ]);
  receivable = first.account as string;
  await sale('2026-06-15', [{ rate: 40, costCenter: 'East' }]);
  const cancelled = await sale('2026-05-20', [
    { rate: 70, costCenter: 'East' },
  ]);
  await cancelled.cancel();
  await rent('2026-04-05', 30, { costCenter: 'East', project: 'Alpha' });
  await rent('2026-04-06', 20);
  await rent('2026-12-31', 5, { costCenter: 'West' });

  const plan = await planYearEndClosing(fyo, { toDate: '2026-12-31' });
  for (const name of await draftClosingEntries(fyo, plan)) {
    const je = await fyo.doc.getDoc(ModelNameEnum.JournalEntry, name, {
      skipDocumentCache: true,
    });
    await je.submit();
  }

  await sale('2027-02-03', [{ rate: 60, costCenter: 'West' }, { rate: 15 }]);
  await rent('2027-02-04', 10, { costCenter: 'East' });
  t.ok(receivable, `the sales post to ${receivable}`);
});

/* ------------------------------------------------------------------ */
/* The raw recompute                                                   */
/* ------------------------------------------------------------------ */

interface Raw {
  account: string;
  day: string;
  cents: bigint;
  referenceType: string;
  referenceName: string;
  costCenter: string | null;
  project: string | null;
}

const cents = (v: unknown) => {
  const [w, f = ''] = String(v ?? '0').split('.');
  const neg = w.startsWith('-');
  const c =
    BigInt(w.replace('-', '') || '0') * 100n + BigInt((f + '00').slice(0, 2));
  return neg ? -c : c;
};
const money = (c: bigint) => {
  const neg = c < 0n;
  const a = neg ? -c : c;
  return `${neg ? '-' : ''}${a / 100n}.${String(a % 100n).padStart(2, '0')}`;
};

async function rawRows(): Promise<Raw[]> {
  const rows = (await fyo.db.getAllRaw('AccountingLedgerEntry', {
    fields: [
      'account',
      'date',
      'debit',
      'credit',
      'reverted',
      'referenceType',
      'referenceName',
      'costCenter',
      'project',
    ],
  })) as Record<string, unknown>[];
  return rows
    .filter((r) => !r.reverted)
    .map((r) => ({
      account: r.account as string,
      day: ledgerDateToISO(r.date)!,
      cents: cents(r.debit) - cents(r.credit),
      referenceType: r.referenceType as string,
      referenceName: r.referenceName as string,
      costCenter: (r.costCenter as string) || null,
      project: (r.project as string) || null,
    }));
}

async function descendants(
  schema: string,
  parentField: string,
  root: string
): Promise<Set<string>> {
  const rows = (await fyo.db.getAllRaw(schema, {
    fields: ['name', parentField],
  })) as Record<string, unknown>[];
  const out = new Set([root]);
  let grew = true;
  while (grew) {
    grew = false;
    for (const r of rows) {
      if (out.has(r[parentField] as string) && !out.has(r.name as string)) {
        out.add(r.name as string);
        grew = true;
      }
    }
  }
  return out;
}

async function closingEntryNames(): Promise<Set<string>> {
  const rows = (await fyo.db.getAllRaw(ModelNameEnum.JournalEntry, {
    fields: ['name'],
    filters: { entryType: 'Closing Entry', submitted: true },
  })) as Record<string, unknown>[];
  return new Set(rows.map((r) => r.name as string));
}

type Filter =
  | Record<string, never>
  | { costCenter: string }
  | { project: string }
  | { unassigned: 'costCenter' | 'project' };

interface Expect {
  opening: string;
  debit: string;
  credit: string;
  movement: string;
  closing: string;
  count: number;
}

async function expected(
  rows: Raw[],
  account: string,
  from: string,
  to: string,
  filter: Filter,
  excludeClosing: boolean,
  sinceFiscalYear: boolean
): Promise<Expect> {
  const accounts = await descendants('Account', 'parentAccount', account);
  const centres =
    'costCenter' in filter
      ? await descendants('CostCenter', 'parentCostCenter', filter.costCenter)
      : null;
  const closing = excludeClosing ? await closingEntryNames() : new Set();
  // The company's fiscal year starts on 1 January.
  const start = sinceFiscalYear ? `${from.slice(0, 4)}-01-01` : '';
  let opening = 0n;
  let debit = 0n;
  let credit = 0n;
  let count = 0;
  for (const r of rows) {
    if (!accounts.has(r.account) || r.day > to || r.day < start) continue;
    if (centres && !(r.costCenter && centres.has(r.costCenter))) continue;
    if ('project' in filter && r.project !== filter.project) continue;
    if ('unassigned' in filter && r[filter.unassigned]) continue;
    if (r.referenceType === 'JournalEntry' && closing.has(r.referenceName))
      continue;
    if (r.day < from) opening += r.cents;
    else {
      count++;
      if (r.cents > 0n) debit += r.cents;
      else credit -= r.cents;
    }
  }
  return {
    opening: money(opening),
    debit: money(debit),
    credit: money(credit),
    movement: money(debit - credit),
    closing: money(opening + debit - credit),
    count,
  };
}

function ledgerQuery(
  account: string,
  from: string,
  to: string,
  filter: Filter,
  excludeClosing: boolean,
  sinceFiscalYear: boolean
): Record<string, string> {
  return {
    account,
    from,
    to,
    ...(filter as Record<string, string>),
    ...(excludeClosing ? { closingEntries: 'excluded' } : {}),
    ...(sinceFiscalYear ? { since: 'fiscalYear' } : {}),
  };
}

const parentOf = async (account: string) =>
  (await fyo.getValue('Account', account, 'parentAccount')) as string;

const FILTERS: Filter[] = [
  {},
  { costCenter: 'East' },
  { costCenter: 'West' },
  { costCenter: 'Branches' },
  { unassigned: 'costCenter' },
  { project: 'Alpha' },
  { unassigned: 'project' },
];
const RANGES: [string, string][] = [
  ['2026-03-01', '2026-03-31'],
  ['2026-05-01', '2026-06-30'],
  ['2026-12-01', '2026-12-31'],
  ['2026-01-01', '2026-12-31'],
  ['2027-02-01', '2027-02-28'],
  ['2027-01-01', '2027-03-31'],
  ['2026-06-01', '2027-03-31'],
];

/* ------------------------------------------------------------------ */
/* The ledger                                                          */
/* ------------------------------------------------------------------ */

test('the ledger, every filter, closing entries in or out, opening from the first row or the fiscal year: equal to the raw rows', async (t) => {
  const rows = await rawRows();
  const accounts = [
    'Service',
    'Office Rent',
    'Cash',
    receivable,
    await parentOf('Service'),
    await parentOf('Office Rent'),
  ];
  let checks = 0;
  const wrong: unknown[] = [];
  for (const account of accounts)
    for (const filter of FILTERS)
      for (const [from, to] of RANGES)
        for (const excl of [false, true])
          for (const since of [false, true]) {
            const q = ledgerQuery(account, from, to, filter, excl, since);
            const out = await view('ledger', q);
            const want = await expected(
              rows,
              account,
              from,
              to,
              filter,
              excl,
              since
            );
            const l = out.payload.ledger;
            const got = l && {
              opening: l.openingBalance,
              debit: l.totals.debit,
              credit: l.totals.credit,
              movement: l.movement,
              closing: l.closingBalance,
              count: l.count,
            };
            checks++;
            if (
              out.status !== 200 ||
              JSON.stringify(got) !== JSON.stringify(want)
            )
              wrong.push({ q, status: out.status, got, want });
          }
  t.equal(checks, 6 * 7 * 7 * 4, `${checks} ledgers checked`);
  t.deepEqual(wrong, [], 'every one equals the raw recompute');
});

test('the filters it used are echoed; without them it is the trial balance ledger as before', async (t) => {
  const plain = (
    await view('ledger', {
      account: 'Service',
      from: '2026-12-01',
      to: '2026-12-31',
    })
  ).payload.ledger;
  t.deepEqual(
    [plain.filters, plain.openingFrom, plain.label],
    [
      {
        costCenter: null,
        project: null,
        closingEntries: 'included',
        since: 'all',
      },
      null,
      'Service',
    ],
    'no filter: every row, closing entries in, opening from the first row'
  );
  t.equal(
    plain.closingBalance,
    '0.00',
    "2026 closed: Service's December ledger ends at 0 with the close in"
  );
  const drill = (
    await view('ledger', {
      account: 'Service',
      from: '2026-12-01',
      to: '2026-12-31',
      unassigned: 'costCenter',
      closingEntries: 'excluded',
      since: 'fiscalYear',
    })
  ).payload.ledger;
  t.deepEqual(
    [drill.filters, drill.openingFrom, drill.openingBalance, drill.count],
    [
      {
        costCenter: 'unassigned',
        project: null,
        closingEntries: 'excluded',
        since: 'fiscalYear',
      },
      '2026-01-01',
      '-50.00',
      0,
    ],
    'the drill-down: Unassigned, the close left out, the year so far before December'
  );
  t.ok(
    plain.lines.every((l: Any) => l.label === l.account),
    'each line has its label'
  );
});

test("a group's accountBalances add up to the group, and list every leaf", async (t) => {
  const group = await parentOf('Office Rent');
  let checks = 0;
  const wrong: unknown[] = [];
  for (const filter of FILTERS)
    for (const [from, to] of RANGES) {
      const l = (
        await view('ledger', ledgerQuery(group, from, to, filter, true, true))
      ).payload.ledger;
      const sum = (k: string) =>
        money(
          (l.accountBalances as Any[]).reduce(
            (a: bigint, b: Any) => a + cents(b[k]),
            0n
          )
        );
      const got = [
        sum('openingBalance'),
        sum('debit'),
        sum('credit'),
        sum('closingBalance'),
      ];
      const want = [
        l.openingBalance,
        l.totals.debit,
        l.totals.credit,
        l.closingBalance,
      ];
      const leaves = (l.accountBalances as Any[]).map((b) => b.account);
      checks++;
      if (
        JSON.stringify(got) !== JSON.stringify(want) ||
        !l.accounts.every((a: string) => leaves.includes(a))
      )
        wrong.push({ filter, from, to, got, want });
    }
  t.equal(checks, 49, `${checks} group ledgers`);
  t.deepEqual(wrong, [], 'each adds up, and every leaf is listed');
  const leaf = (
    await view('ledger', {
      account: 'Office Rent',
      from: '2026-01-01',
      to: '2026-12-31',
    })
  ).payload.ledger;
  t.equal(leaf.accountBalances, undefined, 'a leaf has none');
});

test('the drill-down filters are checked', async (t) => {
  const base = { account: 'Service', from: '2026-01-01', to: '2026-12-31' };
  const unknown = await view('ledger', { ...base, costCenter: 'Nowhere' });
  t.deepEqual(
    [unknown.status, unknown.payload.code, unknown.payload.details?.field],
    [404, 'NOT_FOUND', 'costCenter'],
    'an unknown cost centre'
  );
  const both = await view('ledger', {
    ...base,
    costCenter: 'East',
    unassigned: 'costCenter',
  });
  t.equal(both.status, 400, 'a centre and "unassigned" together');
  const bad = await view('ledger', { ...base, since: 'forever' });
  t.equal(bad.status, 400, 'an unknown "since"');
});

/* ------------------------------------------------------------------ */
/* The statements' drill-down queries                                  */
/* ------------------------------------------------------------------ */

/** The raw recompute for a column's ledger query (as the view reads it). */
function filterOf(q: Record<string, string>): Filter {
  if (q.costCenter) return { costCenter: q.costCenter };
  if (q.project) return { project: q.project };
  if (q.unassigned)
    return { unassigned: q.unassigned as 'costCenter' | 'project' };
  return {};
}
const rawFor = (rows: Raw[], account: string, q: Record<string, string>) =>
  expected(
    rows,
    account,
    q.from,
    q.to,
    filterOf(q),
    q.closingEntries === 'excluded',
    q.since === 'fiscalYear'
  );
const negate = (m: string) => money(-cents(m));

/**
 * Every figure of a P&L answer against its column's ledger: the raw
 * recompute for the query (every figure), and the ledger view's movement
 * (every figure that isn't zero). Income is credit − debit, so −movement.
 */
async function checkProfitAndLoss(
  rows: Raw[],
  pl: Any,
  label: string,
  wrong: unknown[]
): Promise<number> {
  const grouped = Array.isArray(pl.columns);
  const mainCols: Any[] = grouped ? pl.columns : pl.periods;
  let n = 0;
  for (const key of ['income', 'expense'] as const) {
    const sign = (m: string) => (key === 'income' ? negate(m) : m);
    const sec = pl[key];
    const total = sec.totalAccount
      ? sec.accounts.find((a: Any) => a.account === sec.totalAccount)
      : null;
    if (sec.totalAccount && total?.total !== sec.total.total)
      wrong.push({ label, key, totalAccount: sec.totalAccount });
    for (const row of sec.accounts) {
      const cells: [string, Record<string, string>][] = [
        ...mainCols.map(
          (c: Any, i: number) => [row.amounts[i], c.ledger] as [string, Any]
        ),
        [row.total, pl.ledger],
      ];
      if (pl.comparative) {
        cells.push(
          ...pl.comparative.periods.map(
            (c: Any, i: number) =>
              [row.comparative.amounts[i], c.ledger] as [string, Any]
          ),
          [row.comparative.total, pl.comparative.ledger]
        );
      }
      for (const [figure, q] of cells) {
        n++;
        const want = await rawFor(rows, row.account, q);
        if (sign(want.movement) !== figure)
          wrong.push({ label, account: row.account, q, figure, raw: want });
        if (figure === '0.00') continue;
        const l = (await view('ledger', { account: row.account, ...q })).payload
          .ledger;
        // D1: the opening is the year so far (the fiscal year starts 1 January).
        if (
          sign(l?.movement) !== figure ||
          l.openingFrom !== `${q.from.slice(0, 4)}-01-01`
        )
          wrong.push({ label, account: row.account, q, figure, ledger: l });
      }
    }
  }
  return n;
}

test('the P&L: every figure equals its column ledger (periods, comparatives, filters, columns by centre or project, closing entries counted)', async (t) => {
  const rows = await rawRows();
  const cases: [string, Record<string, string>][] = [
    ['2026 monthly', { from: '2026-01-01', to: '2026-12-31' }],
    [
      '2026 monthly, closing entries counted',
      { from: '2026-01-01', to: '2026-12-31', includeClosingEntries: 'true' },
    ],
    [
      '2027 Q1 monthly against 2026',
      { from: '2027-01-01', to: '2027-03-31', compare: 'previousYear' },
    ],
    [
      '2026 quarterly against the year before',
      {
        from: '2026-01-01',
        to: '2026-12-31',
        periodicity: 'quarterly',
        compare: 'previousPeriod',
      },
    ],
    [
      'June 2026 to March 2027, one column',
      { from: '2026-06-01', to: '2027-03-31', periodicity: 'none' },
    ],
    [
      '2026, Branches (a group)',
      { from: '2026-01-01', to: '2026-12-31', costCenter: 'Branches' },
    ],
    [
      '2026, no cost centre',
      { from: '2026-01-01', to: '2026-12-31', unassigned: 'costCenter' },
    ],
    [
      'year to date against last year, Alpha',
      {
        from: '2027-01-01',
        to: '2027-03-31',
        periodicity: 'none',
        compare: 'previousYear',
        project: 'Alpha',
      },
    ],
    [
      '2026 by cost centre',
      { from: '2026-01-01', to: '2026-12-31', groupBy: 'costCenter' },
    ],
    [
      '2026 by project',
      { from: '2026-01-01', to: '2026-12-31', groupBy: 'project' },
    ],
    [
      '2026 to 2027 by cost centre',
      { from: '2026-01-01', to: '2027-03-31', groupBy: 'costCenter' },
    ],
  ];
  let n = 0;
  const wrong: unknown[] = [];
  for (const [label, q] of cases) {
    const out = await view('profit-and-loss', q);
    if (out.status !== 200) {
      wrong.push({ label, status: out.status, payload: out.payload });
      continue;
    }
    n += await checkProfitAndLoss(
      rows,
      out.payload.profitAndLoss,
      label,
      wrong
    );
  }
  t.ok(n >= 500, `${n} figures in ${cases.length} P&Ls`);
  t.deepEqual(wrong, [], 'each equals its ledger and the raw recompute');

  const grouped = (await view('profit-and-loss', cases[8][1])).payload
    .profitAndLoss;
  t.deepEqual(
    grouped.columns.map((c: Any) => [c.label, c.ledger]),
    [
      [
        'East',
        {
          from: '2026-01-01',
          to: '2026-12-31',
          costCenter: 'East',
          closingEntries: 'excluded',
          since: 'fiscalYear',
        },
      ],
      [
        'West',
        {
          from: '2026-01-01',
          to: '2026-12-31',
          costCenter: 'West',
          closingEntries: 'excluded',
          since: 'fiscalYear',
        },
      ],
      [
        'Unassigned',
        {
          from: '2026-01-01',
          to: '2026-12-31',
          unassigned: 'costCenter',
          closingEntries: 'excluded',
          since: 'fiscalYear',
        },
      ],
    ],
    'a column per centre, Unassigned as unassigned=costCenter'
  );
  const csv = (await view('profit-and-loss', { ...cases[0][1], format: 'csv' }))
    .payload.profitAndLoss;
  t.ok(
    typeof csv.csv === 'string' && csv.ledger === undefined,
    'csv: the tool answer as it is'
  );
});

test('the balance sheet: every row closes at its balance in the column ledger; the period profit opens the P&L', async (t) => {
  const rows = await rawRows();
  let n = 0;
  const wrong: unknown[] = [];
  for (const date of ['2026-06-30', '2026-12-31', '2027-02-28']) {
    const bs = (
      await view('balance-sheet', { date, compare: 'sameDateLastYear' })
    ).payload.balanceSheet;
    for (const key of ['asset', 'liability', 'equity'] as const) {
      const sign = (m: string) => (key === 'asset' ? m : negate(m));
      for (const row of bs[key].accounts) {
        for (const [figure, q] of [
          [row.balance, bs.ledger],
          [row.comparativeBalance, bs.comparative.ledger],
        ] as [string, Record<string, string>][]) {
          n++;
          const want = await rawFor(rows, row.account, q);
          if (sign(want.closing) !== figure)
            wrong.push({ date, account: row.account, q, figure, raw: want });
          if (figure === '0.00') continue;
          const l = (await view('ledger', { account: row.account, ...q }))
            .payload.ledger;
          if (sign(l?.closingBalance) !== figure)
            wrong.push({ date, account: row.account, q, figure, ledger: l });
        }
      }
    }
    for (const [eq, label] of [
      [bs.equity, 'current'],
      [bs.equity.comparative, 'comparative'],
    ]) {
      const pl = (await view('profit-and-loss', eq.profitAndLoss)).payload
        .profitAndLoss;
      n++;
      if (pl.netProfit.total !== eq.profitForPeriod)
        wrong.push({ date, label, q: eq.profitAndLoss, pl: pl.netProfit });
    }
    if (bs.asset.totalAccount) {
      const root = bs.asset.accounts.find(
        (a: Any) => a.account === bs.asset.totalAccount
      );
      n++;
      if (root.balance !== bs.asset.total)
        wrong.push({ date, totalAccount: bs.asset.totalAccount });
    }
  }
  t.ok(n >= 50, `${n} balances`);
  t.deepEqual(wrong, [], 'each equals its ledger and the raw recompute');
});

/**
 * r81 (core-dev-2's r90 note): every figure of a cash flow, keyed by
 * section, line and account (and an account row's `moved`), so a figure
 * on another line in one column than in months doesn't net out unseen.
 */
function cashFlowFigures(cf: Any): Map<string, string[]> {
  const out = new Map<string, string[]>();
  const put = (key: string, f: Any) => {
    if (f?.amounts) out.set(key, f.amounts);
  };
  for (const k of [
    'netCashFromActivities',
    'exchangeEffect',
    'netChange',
  ] as const)
    put(k, cf[k]);
  put('operating.netProfit', cf.operating.netProfit);
  for (const sec of ['operating', 'investing', 'financing', 'unclassified'])
    put(`${sec}.total`, cf[sec].total);
  const lines: [string, Any[]][] = [
    ['operating.adjustments', cf.operating.adjustments],
    ['operating.workingCapital', cf.operating.workingCapital],
    ['investing', cf.investing.lines],
    ['financing', cf.financing.lines],
  ];
  for (const [sec, ls] of lines)
    for (const l of ls) {
      put(`${sec}:${l.line}`, l);
      for (const a of l.accounts) {
        put(`${sec}:${l.line}/${a.account}`, a);
        put(`${sec}:${l.line}/${a.account}/moved`, a.moved);
      }
    }
  for (const a of cf.unclassified.accounts) {
    put(`unclassified/${a.account}`, a);
    put(`unclassified/${a.account}/moved`, a.moved);
  }
  return out;
}

/** The one-column cash flow against its months, figure by figure (absent: 0). */
function noneAgainstMonths(one: Any, months: Any) {
  const a = cashFlowFigures(one);
  const b = cashFlowFigures(months);
  const wrong: unknown[] = [];
  let n = 0;
  for (const key of new Set([...a.keys(), ...b.keys()])) {
    n++;
    const got = a.get(key) ?? ['0.00'];
    const want = money((b.get(key) ?? []).reduce((x, v) => x + cents(v), 0n));
    if (got.length !== 1 || got[0] !== want) wrong.push({ key, got, want });
  }
  n += 2;
  if (one.openingCash.amounts[0] !== months.openingCash.amounts[0])
    wrong.push({ key: 'openingCash' });
  if (
    one.closingCash.amounts[0] !==
    months.closingCash.amounts[months.closingCash.amounts.length - 1]
  )
    wrong.push({ key: 'closingCash' });
  if (!one.reconciles) wrong.push({ key: 'reconciles' });
  return { n, wrong };
}

test('one column (periodicity none): the sum of the months, for the P&L and the cash flow, over more than a year', async (t) => {
  const range = { from: '2026-02-01', to: '2027-03-31' };
  const one = (await view('profit-and-loss', { ...range, periodicity: 'none' }))
    .payload.profitAndLoss;
  const months = (await view('profit-and-loss', range)).payload.profitAndLoss;
  const sum = (amounts: string[]) =>
    money(amounts.reduce((a, m) => a + cents(m), 0n));
  const wrong: unknown[] = [];
  for (const key of ['income', 'expense'] as const)
    for (const [i, row] of one[key].accounts.entries()) {
      const m = months[key].accounts[i];
      if (
        row.account !== m.account ||
        row.amounts.length !== 1 ||
        row.amounts[0] !== sum(m.amounts) ||
        row.total !== m.total
      )
        wrong.push({ key, row, m });
    }
  t.deepEqual(
    [one.periods.length, months.periods.length, one.periodicity],
    [1, 14, 'none'],
    'one period against fourteen months'
  );
  t.deepEqual(wrong, [], 'each account: its one amount is the months summed');

  const cfOne = (await view('cash-flow', { ...range, periodicity: 'none' }))
    .payload.cashFlow;
  const cfMonths = (await view('cash-flow', range)).payload.cashFlow;
  const bs = (await view('balance-sheet', { date: range.to })).payload
    .balanceSheet;
  const cashAtEnd = money(
    (cfOne.basis.cashAccounts as string[]).reduce(
      (a, acc) =>
        a +
        cents(
          bs.asset.accounts.find((r: Any) => r.account === acc)?.balance ??
            '0.00'
        ),
      0n
    )
  );
  const cfCheck = noneAgainstMonths(cfOne, cfMonths);
  t.deepEqual(
    [cfOne.periods.length, cfCheck.wrong],
    [1, []],
    `the cash flow in one column: ${cfCheck.n} figures (every line, account row and moved, unclassified, the exchange effect, the totals) the months summed; opening and closing the same; reconciled`
  );
  t.equal(
    cfOne.closingCash.amounts[0],
    cashAtEnd,
    "closing cash is the balance sheet's cash accounts"
  );
});

test("the cash flow's periods open the cash accounts' ledgers, which open and close at its cash", async (t) => {
  const cf = (
    await view('cash-flow', {
      from: '2026-01-01',
      to: '2026-12-31',
      periodicity: 'quarterly',
      compare: 'previousPeriod',
    })
  ).payload.cashFlow;
  const cash: string[] = cf.basis.cashAccounts;
  const wrong: unknown[] = [];
  let n = 0;
  for (const [i, p] of (cf.periods as Any[]).entries()) {
    let opening = 0n;
    let closing = 0n;
    for (const account of cash) {
      const l = (await view('ledger', { account, ...p.ledger })).payload.ledger;
      opening += cents(l.openingBalance);
      closing += cents(l.closingBalance);
    }
    n++;
    if (
      money(opening) !== cf.openingCash.amounts[i] ||
      money(closing) !== cf.closingCash.amounts[i]
    )
      wrong.push({ p, opening: money(opening), closing: money(closing) });
  }
  t.deepEqual(
    [n, cf.comparative.periods.every((p: Any) => p.ledger), cf.ledger],
    [
      4,
      true,
      { from: '2026-01-01', to: '2026-12-31', closingEntries: 'excluded' },
    ],
    'four quarters, each with its ledger, and the comparative ones'
  );
  t.deepEqual(
    wrong,
    [],
    "each quarter's cash ledgers open and close at its cash"
  );
});

test("without dates: the P&L and the cash flow show the year to date, the balance sheet today (the company's day, issue 224)", async (t) => {
  const today = await companyToday(fyo);
  const yearStart = `${today.slice(0, 4)}-01-01`;
  const pl = (await view('profit-and-loss', { periodicity: 'none' })).payload
    .profitAndLoss;
  const cf = (await view('cash-flow', { periodicity: 'none' })).payload
    .cashFlow;
  const bs = (await view('balance-sheet', {})).payload.balanceSheet;
  t.deepEqual(
    [pl.fromDate, pl.toDate, cf.fromDate, cf.toDate, bs.date, bs.periodStart],
    [yearStart, today, yearStart, today, today, yearStart],
    `${yearStart}..${today}; as at ${today}`
  );
  const onlyTo = (
    await view('profit-and-loss', { to: '2027-02-15', periodicity: 'none' })
  ).payload.profitAndLoss;
  t.deepEqual(
    [onlyTo.fromDate, onlyTo.toDate],
    ['2027-01-01', '2027-02-15'],
    'with only `to`: from the start of its fiscal year'
  );
  const late = await view('profit-and-loss', { from: '2999-01-01' });
  t.equal(late.status, 400, 'a `from` after today, without `to`: refused');
});

/* ------------------------------------------------------------------ */
/* r81 (D2 (b)): a cash flow's account rows open their ledgers         */
/* ------------------------------------------------------------------ */

const second: Fyo = getTestFyo();
const who = { agentId: 'drill-agent', reason: 'drill-down test' };
let seq = 0;
async function tool(name: string, input: Record<string, unknown>) {
  return (
    await invokeAgentTool(fyo, name, {
      idempotencyKey: `drill-${name}-${++seq}`,
      ...who,
      ...input,
    })
  ).result as Any;
}
async function submitJe(name: string) {
  const doc = await fyo.doc.getDoc(ModelNameEnum.JournalEntry, name, {
    skipDocumentCache: true,
  });
  await doc.submit();
}
async function entry(date: string, lines: [string, number][]) {
  const je = fyo.doc.getNewDoc(ModelNameEnum.JournalEntry, {
    entryType: 'Journal Entry',
    date: at(date),
  });
  for (const [account, amount] of lines)
    await je.append('accounts', {
      account,
      debit: fyo.pesa(amount > 0 ? amount : 0),
      credit: fyo.pesa(amount < 0 ? -amount : 0),
    } as Any);
  await je.sync();
  await je.submit();
}

test('r81 setup: a second company: equipment sold at a gain in May, a EUR bank revalued at the year end, 2026 closed, 2027 begun', async (t) => {
  fyo = second;
  const options = await resolveSetupWizardOptions(fyo, {
    country: 'United States',
    companyName: 'Disposal Sample Co',
    fiscalYearStart: '2026-01-01',
  });
  await setupInstance(':memory:', options, fyo);
  const account = async (
    name: string,
    parent: string,
    extra: Record<string, unknown> = {}
  ) => {
    const rootType = await fyo.getValue('Account', parent, 'rootType');
    await fyo.doc
      .getNewDoc('Account', {
        name,
        parentAccount: parent,
        rootType,
        isGroup: false,
        ...extra,
      })
      .sync();
  };
  await account('Gain on Disposal', 'Indirect Income');
  await account('Loss on Disposal', 'Indirect Expenses');
  await account('Sundry Receipts', 'Indirect Income');
  await account('Exchange Gain', 'Indirect Income');
  await account('Exchange Loss', 'Indirect Expenses');
  await account('Exchange Revaluation', 'Equity');
  await account(
    'EUR Bank',
    (await fyo.getValue('Account', 'Bank', 'parentAccount')) as string,
    { accountType: 'Bank', currency: 'EUR' }
  );
  await tool('update_accounting_settings', {
    exchangeGainAccount: 'Exchange Gain',
    exchangeLossAccount: 'Exchange Loss',
    exchangeRevaluationAccount: 'Exchange Revaluation',
  });

  await entry('2026-01-02', [
    ['Cash', 50000],
    ['Capital Stock', -50000],
  ]);
  await entry('2026-03-10', [
    ['Office Equipments', 12000],
    ['Cash', -12000],
  ]);
  await tool('create_fixed_asset', {
    code: 'EQ-001',
    name: 'Survey drone',
    inServiceDate: '2026-03-10',
    cost: '12000.00',
    usefulLifeMonths: 12,
    assetAccount: 'Office Equipments',
    accumulatedDepreciationAccount: 'Accumulated Depreciation',
    depreciationExpenseAccount: 'Depreciation',
  });
  const april = await tool('create_draft_depreciation', { month: '2026-04' });
  await submitJe(april.journalEntry.name);
  const sold = await tool('create_draft_asset_disposal', {
    asset: 'EQ-001',
    date: '2026-05-15',
    proceeds: '11500.00',
    proceedsAccount: 'Cash',
    gainAccount: 'Gain on Disposal',
    lossAccount: 'Loss on Disposal',
  });
  await submitJe(sold.journalEntry.name);
  t.equal(sold.gain, '500.00', 'sold on 15 May: a gain of 500');

  const statement = await tool('import_bank_statement', {
    account: 'EUR Bank',
    content:
      'date,amount,description,reference\n2026-07-12,500.00,EUR receipt,EUR-IN-1\n',
    mapping: {
      date: 'date',
      amount: 'amount',
      description: 'description',
      reference: 'reference',
    },
  });
  const [line] = (
    (
      await invokeAgentTool(fyo, 'list_unreconciled_bank_lines', {
        statement: statement.statement,
      })
    ).result as Any
  ).lines as Any[];
  const receipt = await tool('create_draft_from_bank_line', {
    line: line.name,
    type: 'JournalEntry',
    account: 'Sundry Receipts',
    exchangeRate: '1.08',
  });
  await submitJe(receipt.draft.name);
  await entry('2026-08-01', [
    ['Debtors', 300],
    ['Sales', -300],
  ]);
  const reval = await tool('create_draft_revaluation', {
    date: '2026-12-31',
    rates: [{ currency: 'EUR', rate: '1.12' }],
  });
  await submitJe(reval.journalEntry.name);

  const plan = await planYearEndClosing(fyo, { toDate: '2026-12-31' });
  const closes = await draftClosingEntries(fyo, plan);
  for (const name of closes) await submitJe(name);
  await entry('2027-02-10', [
    ['Cash', 100],
    ['Sales', -100],
  ]);
  t.ok(closes.length > 0, `2026 closed (${closes.join(', ')})`);
});

/**
 * Every account row of a cash flow, every period (and comparative one):
 * figure = −movement − moved, against the raw recompute for its period's
 * query and, where either isn't zero, the ledger it opens.
 */
async function checkCashFlowRows(cf: Any, label: string, wrong: unknown[]) {
  const rows = await rawRows();
  const op = cf.operating;
  const lines: [string, Any[]][] = [
    ['adjustments', op.adjustments],
    ['workingCapital', op.workingCapital],
    ['investing', cf.investing.lines],
    ['financing', cf.financing.lines],
  ];
  const accountRows: [string, Any][] = [
    ...lines.flatMap(([sec, ls]) =>
      ls.flatMap((l: Any) =>
        l.accounts.map((a: Any) => [`${sec}:${l.line}`, a] as [string, Any])
      )
    ),
    ...cf.unclassified.accounts.map(
      (a: Any) => ['unclassified', a] as [string, Any]
    ),
  ];
  let n = 0;
  const movedRows = new Set<string>();
  for (const [where, a] of accountRows) {
    const cells: [string, string, Record<string, string>][] = [
      ...cf.periods.map(
        (p: Any, i: number) =>
          [a.amounts[i], a.moved.amounts[i], p.ledger] as [string, string, Any]
      ),
      [a.total, a.moved.total, cf.ledger],
    ];
    if (cf.comparative)
      cells.push(
        ...cf.comparative.periods.map(
          (p: Any, i: number) =>
            [
              a.comparative.amounts[i],
              a.moved.comparative.amounts[i],
              p.ledger,
            ] as [string, string, Any]
        ),
        [a.comparative.total, a.moved.comparative.total, cf.comparative.ledger]
      );
    for (const [figure, moved, q] of cells) {
      n++;
      if (moved !== '0.00') movedRows.add(`${where}/${a.account}`);
      const raw = await rawFor(rows, a.account, q);
      const want = money(-cents(raw.movement) - cents(moved));
      if (want !== figure)
        wrong.push({ label, where, account: a.account, q, figure, moved, raw });
      if (figure === '0.00' && moved === '0.00') continue;
      const l = (await view('ledger', { account: a.account, ...q })).payload
        .ledger;
      if (money(-cents(l?.movement ?? '0') - cents(moved)) !== figure)
        wrong.push({ label, where, account: a.account, q, figure, moved, l });
    }
  }
  return { n, movedRows };
}

test('r81 (D2 (b)): every cash flow account row, every period, is −movement − moved of the ledger it opens; only the disposal and the profit move', async (t) => {
  const cases: [string, Record<string, string>][] = [
    ['2026 monthly', { from: '2026-01-01', to: '2026-12-31' }],
    [
      '2026 quarterly against 2025',
      {
        from: '2026-01-01',
        to: '2026-12-31',
        periodicity: 'quarterly',
        compare: 'previousPeriod',
      },
    ],
    [
      '2027 Q1 monthly against 2026',
      { from: '2027-01-01', to: '2027-03-31', compare: 'previousYear' },
    ],
    [
      'March 2026 to February 2027, one column',
      { from: '2026-03-01', to: '2027-02-28', periodicity: 'none' },
    ],
  ];
  let n = 0;
  const wrong: unknown[] = [];
  const moved = new Set<string>();
  for (const [label, q] of cases) {
    const cf = (await view('cash-flow', q)).payload.cashFlow;
    const out = await checkCashFlowRows(cf, label, wrong);
    n += out.n;
    out.movedRows.forEach((r) => moved.add(r));
  }
  t.ok(n >= 200, `${n} account row figures in ${cases.length} cash flows`);
  t.deepEqual(
    wrong,
    [],
    'each is −movement − moved: the raw recompute and the ledger'
  );
  t.deepEqual(
    [...moved].sort(),
    [
      'adjustments:depreciation/Accumulated Depreciation',
      'adjustments:disposalGainLoss/Gain on Disposal',
      'investing:fixedAssetDisposals/Accumulated Depreciation',
      'investing:fixedAssetDisposals/Office Equipments',
      'investing:fixedAssets/Office Equipments',
    ],
    "moved only on the disposal's accounts, where the statement splits them between lines (and its gain, an income account, out of operating)"
  );

  // 2026 by month: May (index 4) is the disposal's month.
  const year = (
    await view('cash-flow', { from: '2026-01-01', to: '2026-12-31' })
  ).payload.cashFlow;
  const row = (line: string, account: string) =>
    year.investing.lines
      .find((l: Any) => l.line === line)
      ?.accounts.find((a: Any) => a.account === account);
  const own = row('fixedAssets', 'Office Equipments');
  const disposals = row('fixedAssetDisposals', 'Office Equipments');
  t.deepEqual(
    [
      own.amounts[2],
      own.moved.amounts[2],
      own.amounts[4],
      own.moved.amounts[4],
      disposals.amounts[4],
      disposals.moved.amounts[4],
    ],
    ['-12000.00', '0.00', '0.00', '12000.00', '12000.00', '0.00'],
    'the equipment: bought in March (−12,000, nothing moved); in May its 12,000 credit shows on the disposals line, so its own line shows 0 and moves 12,000'
  );
  const dec = (
    await view('cash-flow', {
      from: '2026-12-01',
      to: '2026-12-31',
      periodicity: 'none',
    })
  ).payload.cashFlow;
  const decMoved = [...cashFlowFigures(dec).entries()].filter(
    ([k, v]) => k.endsWith('/moved') && v[0] !== '0.00'
  );
  t.deepEqual(
    [dec.exchangeEffect.amounts[0] !== '0.00', decMoved, dec.reconciles],
    [true, [], true],
    `December: the revaluation on the EUR bank is the exchange effect (${dec.exchangeEffect.amounts[0]}), not an account row, so no row moves anything; it reconciles`
  );
});

test('r81 (core-dev-2 r90): one column = the months, figure by figure, with a disposal, a revaluation on cash and a closing entry inside', async (t) => {
  const ranges: [string, string][] = [
    ['2026-01-01', '2026-12-31'],
    ['2026-03-01', '2027-02-28'],
    ['2025-06-01', '2027-01-31'],
    ['2026-05-01', '2026-12-31'],
  ];
  for (const [from, to] of ranges) {
    const one = (await view('cash-flow', { from, to, periodicity: 'none' }))
      .payload.cashFlow;
    const months = (await view('cash-flow', { from, to })).payload.cashFlow;
    const out = noneAgainstMonths(one, months);
    t.deepEqual(
      out.wrong,
      [],
      `${from}..${to}: ${out.n} figures against ${months.periods.length} months`
    );
  }
});

test('r81 cleanup: the second company', async () => {
  await second.close();
});

test('teardown: the approver token', (t) => {
  delete process.env.PACIOLI_APPROVER_TOKEN;
  t.end();
});

closeTestFyo(first, __filename);
