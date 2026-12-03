/**
 * Pacioli (#42 P3, lead core2-task r65/r71): the P&L and the general ledger
 * by cost centre and project, on a synthetic US company.
 *
 * - profitAndLossByDimension: a column per value found on the period's
 *   rows, then "Unassigned", then the total; each column the P&L with that
 *   filter; the columns add up to the total, account by account.
 * - profitAndLoss with a filter: a group cost centre rolls up the centres
 *   under it; a project; null for the rows without one.
 * - ledgerRows with a filter: a centre's rows, which add up to its P&L
 *   column, account by account.
 * - A year closed (#35's closing entries, posted): the P&L by centre
 *   leaves the close out (#49), so the columns are as before and
 *   "Unassigned" isn't swollen by it; counted on request, the columns
 *   still add up. A closing entry takes no account's default centre.
 *
 * All names and figures are made up (shared rule 9).
 */
import { Fyo } from 'fyo';
import { Money } from 'pesa';
import {
  draftClosingEntries,
  planYearEndClosing,
} from 'models/closing/yearEnd';
import { ModelNameEnum } from 'models/types';
import { resolveSetupWizardOptions } from 'server/core';
import setupInstance from 'setup/setupInstance';
import test from 'tape';
import { closeTestFyo, getTestFyo } from 'tests/helpers';
import {
  ledgerRows,
  profitAndLoss,
  profitAndLossByDimension,
} from '../tools/statements';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;
const fyo: Fyo = getTestFyo();
const YEAR = { fromDate: '2026-01-01', toDate: '2026-12-31' };
const n = (m: Money) => Number(m.float.toFixed(2));

async function sale(lines: Record<string, unknown>[], date = '2026-03-10') {
  const inv = fyo.doc.getNewDoc('SalesInvoice', {
    party: 'Dim Buyer',
    date: new Date(`${date}T00:00:00`),
  });
  await inv.set('party', 'Dim Buyer');
  for (const l of lines) {
    await inv.append('items', { item: 'Dim Svc', quantity: 1, ...l } as Any);
  }
  await inv.sync();
  await inv.submit();
  return inv.name!;
}
async function rent(amount: number, extra: Record<string, unknown> = {}) {
  const je = fyo.doc.getNewDoc(ModelNameEnum.JournalEntry, {
    entryType: 'Journal Entry',
    date: new Date('2026-04-05T00:00:00'),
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
  return je.name!;
}
/** An account's row in a section: [amounts…, total]. */
const rowOf = (section: Any, account: string) => {
  const r = section.accounts.find((a: Any) => a.account === account);
  return r ? [...r.amounts.map(n), n(r.total)] : null;
};

test('setup: a US company, a group of two branches, a project, a service', async () => {
  const options = await resolveSetupWizardOptions(fyo, {
    country: 'United States',
    companyName: 'Dimension Reports Co',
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
    .getNewDoc('Party', { name: 'Dim Buyer', role: 'Customer' })
    .sync();
  await fyo.doc
    .getNewDoc('Item', {
      name: 'Dim Svc',
      rate: 1,
      itemType: 'Service',
      for: 'Both',
    })
    .sync();
  // Service income: 100 East (Alpha), 200 West, 50 unassigned.
  await sale([
    { rate: 100, costCenter: 'East', project: 'Alpha' },
    { rate: 200, costCenter: 'West' },
    { rate: 50 },
  ]);
  // Office Rent: 30 East (Alpha), 20 unassigned.
  await rent(30, { costCenter: 'East', project: 'Alpha' });
  await rent(20);
});

test('the P&L by cost centre: East, West, Unassigned; each account adds up to its total', async (t) => {
  const pl = await profitAndLossByDimension(fyo, { ...YEAR, by: 'costCenter' });
  t.deepEqual(
    pl.columns.map((c) => c.label),
    ['East', 'West', 'Unassigned'],
    'a column per centre on the rows, then Unassigned'
  );
  t.deepEqual(
    rowOf(pl.income, 'Service'),
    [100, 200, 50, 350],
    'Service: 100 + 200 + 50 = 350'
  );
  t.deepEqual(
    rowOf(pl.expense, 'Office Rent'),
    [30, 0, 20, 50],
    'Office Rent: 30 + 0 + 20 = 50'
  );
  t.deepEqual(
    [...pl.netProfit.amounts.map(n), n(pl.netProfit.total)],
    [70, 200, 30, 300],
    'net profit: 70 + 200 + 30 = 300'
  );
  for (const sec of [pl.income, pl.expense]) {
    for (const a of sec.accounts) {
      const sum = a.amounts.reduce((x: number, m: Money) => x + n(m), 0);
      t.equal(
        Math.round(sum * 100) / 100,
        n(a.total),
        `${a.account}: the columns add up to the total (${n(a.total)})`
      );
    }
  }
});

test('by project: Alpha and Unassigned add up the same way', async (t) => {
  const pl = await profitAndLossByDimension(fyo, { ...YEAR, by: 'project' });
  t.deepEqual(
    [
      pl.columns.map((c) => c.label),
      rowOf(pl.income, 'Service'),
      rowOf(pl.expense, 'Office Rent'),
    ],
    [
      ['Alpha', 'Unassigned'],
      [100, 250, 350],
      [30, 20, 50],
    ],
    'Alpha: 100 income, 30 rent; the rest unassigned'
  );
});

test('the P&L filtered: a group rolls up its centres; a project; null for the unassigned rows', async (t) => {
  const total = async (dimensions: Any) =>
    n(
      (await profitAndLoss(fyo, { ...YEAR, periodicity: 'Yearly', dimensions }))
        .netProfit.total
    );
  t.deepEqual(
    [
      await total({ costCenter: 'Branches' }),
      await total({ costCenter: 'East' }),
      await total({ costCenter: null }),
      await total({ project: 'Alpha' }),
      await total({ project: null }),
      await total(undefined),
    ],
    [270, 70, 30, 70, 230, 300],
    'Branches 270 (= East 70 + West 200); unassigned 30; Alpha 70; no project 230; all 300'
  );
});

test('the general ledger filtered by a centre: its rows add up to its P&L column', async (t) => {
  const rows = await ledgerRows(
    fyo,
    { dimensions: { costCenter: 'East' } },
    YEAR.fromDate,
    YEAR.toDate
  );
  const net = new Map<string, number>();
  for (const r of rows) {
    net.set(r.account, (net.get(r.account) ?? 0) + n(r.debit!) - n(r.credit!));
  }
  t.deepEqual(
    [...net.entries()].sort(),
    [
      ['Office Rent', 30],
      ['Service', -100],
    ],
    "East's rows: Office Rent Dr 30, Service Cr 100 (its P&L column)"
  );
  t.ok(
    rows.every((r) => r.costCenter === 'East' && r.project === 'Alpha'),
    'each row carries East, Alpha'
  );
});

test("a year closed: the P&L by centre leaves the close out, so Unassigned isn't swollen; counted, the columns still add up; the close takes no default", async (t) => {
  // An account's default set before the close: the close must not take it.
  await (
    await fyo.doc.getDoc('Account', 'Office Rent')
  ).setAndSync('defaultCostCenter', 'West');
  const plan = await planYearEndClosing(fyo, { toDate: YEAR.toDate });
  const names = await draftClosingEntries(fyo, plan);
  for (const name of names) {
    const je = await fyo.doc.getDoc(ModelNameEnum.JournalEntry, name, {
      skipDocumentCache: true,
    });
    t.ok(
      ((je as Any).accounts as Any[]).every((l) => !l.costCenter),
      `${name}: no line takes Office Rent's default (West)`
    );
    await je.submit();
  }
  const closed = await profitAndLossByDimension(fyo, {
    ...YEAR,
    by: 'costCenter',
  });
  t.deepEqual(
    [
      rowOf(closed.income, 'Service'),
      rowOf(closed.expense, 'Office Rent'),
      [...closed.netProfit.amounts.map(n), n(closed.netProfit.total)],
    ],
    [
      [100, 200, 50, 350],
      [30, 0, 20, 50],
      [70, 200, 30, 300],
    ],
    'the same as before the close: Unassigned 30, not 30 − 300'
  );
  const counted = await profitAndLossByDimension(fyo, {
    ...YEAR,
    by: 'costCenter',
    includeClosingEntries: true,
  });
  const sums = [...counted.income.accounts, ...counted.expense.accounts].map(
    (a: Any) => [
      a.account,
      Math.round(a.amounts.reduce((x: number, m: Money) => x + n(m), 0) * 100) /
        100,
      n(a.total),
    ]
  );
  t.ok(
    sums.every(([, s, tot]) => s === tot),
    `counting the close, each account's columns still add up (${sums
      .map((x) => x.join(' '))
      .join('; ')})`
  );
  t.equal(n(counted.netProfit.total), 0, 'and the year nets to 0 once closed');
});

test('verifier-2 r81: a group inside a group rolls up its descendants at any depth', async (t) => {
  // North (a group) under Branches, North-1 under North; 2027, so the
  // year above stays as pinned.
  await fyo.doc
    .getNewDoc(ModelNameEnum.CostCenter, {
      name: 'North',
      parentCostCenter: 'Branches',
      isGroup: true,
    })
    .sync();
  await fyo.doc
    .getNewDoc(ModelNameEnum.CostCenter, {
      name: 'North-1',
      parentCostCenter: 'North',
    })
    .sync();
  await sale([{ rate: 40, costCenter: 'North-1' }], '2027-02-01');
  const Y27 = { fromDate: '2027-01-01', toDate: '2027-12-31' };
  const net = async (costCenter: string) =>
    n(
      (
        await profitAndLoss(fyo, {
          ...Y27,
          periodicity: 'Yearly',
          dimensions: { costCenter },
        })
      ).netProfit.total
    );
  t.deepEqual(
    [await net('North-1'), await net('North'), await net('Branches')],
    [40, 40, 40],
    'North-1 40; North (its parent) 40; Branches, two levels up, 40'
  );
});

closeTestFyo(fyo, __filename);
