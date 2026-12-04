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

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;
const fyo: Fyo = getTestFyo();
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

test('teardown: the approver token', (t) => {
  delete process.env.PACIOLI_APPROVER_TOKEN;
  t.end();
});

closeTestFyo(fyo, __filename);
