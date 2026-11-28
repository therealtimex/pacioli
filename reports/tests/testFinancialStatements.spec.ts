/**
 * Pacioli (Spike 08; issues #2, #3, #4): the Profit and Loss, Balance Sheet
 * and General Ledger reports run headless and give the right figures. Each
 * test pins an upstream (Frappe Books v0.37.0) defect fixed here; each fails
 * on master 33fbd91c:
 *
 * - P&L: a period with income and no expense gave no rows at all.
 * - P&L / Balance Sheet: rows posted on a group account replaced the group's
 *   children in its total when the group's row was older, and section totals
 *   summed only the leaves.
 * - Balance Sheet: each column summed only the rows inside its own range
 *   (the last N months), so it left out everything earlier, and it had no
 *   row for the profit not yet closed into equity: it did not balance.
 * - General Ledger: rows on toDate were left out (ledger dates are stored
 *   `YYYY-MM-DDT00:00:00.000Z`, compared as text with `<= toDate`), and a
 *   group account gave only rows posted on the group itself.
 * - Date Range: the P&L takes a from/to range in periods (new, for the
 *   agent tool).
 *
 * A synthetic India company (tests/helpers); every figure is made up.
 */
import { runLedgerMigration } from 'models/posting/ledgerGuard';
import { ModelNameEnum } from 'models/types';
import { BalanceSheet } from 'reports/BalanceSheet/BalanceSheet';
import { GeneralLedger } from 'reports/GeneralLedger/GeneralLedger';
import { ProfitAndLoss } from 'reports/ProfitAndLoss/ProfitAndLoss';
import { ReportRow } from 'reports/types';
import test from 'tape';
import { closeTestFyo, getTestFyo, setupTestFyo } from 'tests/helpers';
import { calendarDateToLedgerDate } from 'utils/dates';

const fyo = getTestFyo();
setupTestFyo(fyo, __filename);

/** A report row's figures by its first cell (the account or total name). */
function row(rows: ReportRow[], name: string): number[] | undefined {
  const r = rows.find((x) => x.cells[0]?.value === name);
  return r?.cells.slice(1).map((c) => Number(c.rawValue));
}

async function sale(date: string, rate: number) {
  const sinv = fyo.doc.getNewDoc(ModelNameEnum.SalesInvoice, {
    account: 'Debtors',
    date,
  });
  await sinv.set('party', 'Report Customer');
  await sinv.append('items', { item: 'Report Pen', rate, quantity: 1 });
  await sinv.sync();
  await sinv.submit();
  return sinv.name!;
}

test('masters', async (t) => {
  await fyo.doc
    .getNewDoc(ModelNameEnum.Item, {
      name: 'Report Pen',
      rate: 100,
      for: 'Both',
    })
    .sync();
  await fyo.doc
    .getNewDoc(ModelNameEnum.Party, {
      name: 'Report Customer',
      role: 'Customer',
    })
    .sync();
  t.pass('item and customer');
});

test('P&L: a period with income and no expense has its rows and profit', async (t) => {
  await sale('2026-10-05', 100);
  const pl = new ProfitAndLoss(fyo);
  pl.toDate = '2026-10-31';
  pl.count = 1;
  await pl.initialize();

  t.deepEqual(row(pl.reportData, 'Sales'), [100], 'Sales 100');
  t.deepEqual(row(pl.reportData, 'Total Income (Credit)'), [100], 'income 100');
  t.deepEqual(row(pl.reportData, 'Total Expense (Debit)'), [0], 'expense 0');
  t.deepEqual(row(pl.reportData, 'Total Profit'), [100], 'profit 100');
});

test('P&L: rows posted on a group count in the group and in the total', async (t) => {
  // Older books can hold rows on an account that became a group later.
  // The group's row (10 Oct) is older than its child's (20 Oct).
  const now = new Date().toISOString();
  let name = 9000;
  await runLedgerMigration(
    fyo,
    { name: 'test-group-rows', reason: 'rows on a group account', by: 'test' },
    async (writer) => {
      const insert = async (
        date: string,
        account: string,
        debit: string,
        credit: string
      ) =>
        await writer.insert({
          name: String(++name),
          date: calendarDateToLedgerDate(date),
          account,
          debit: fyo.pesa(debit),
          credit: fyo.pesa(credit),
          referenceType: 'JournalEntry',
          referenceName: 'TEST-GROUP',
          reverted: false,
          created: now,
          createdBy: 'Administrator',
          modified: now,
          modifiedBy: 'Administrator',
        });
      await insert('2026-10-10', 'Direct Income', '0', '30');
      await insert('2026-10-10', 'Cash', '30', '0');
      await insert('2026-10-20', 'Sales', '0', '7');
      await insert('2026-10-20', 'Cash', '7', '0');
      // An expense too, so that upstream's P&L has rows to show.
      await insert('2026-10-15', 'Cost of Goods Sold', '5', '0');
      await insert('2026-10-15', 'Cash', '0', '5');
    }
  );

  const pl = new ProfitAndLoss(fyo);
  pl.toDate = '2026-10-31';
  pl.count = 1;
  await pl.initialize();
  t.deepEqual(row(pl.reportData, 'Sales'), [107], 'Sales 100 + 7');
  t.deepEqual(
    row(pl.reportData, 'Direct Income'),
    [137],
    'Direct Income = its own 30 + Sales 107'
  );
  t.deepEqual(row(pl.reportData, 'Income'), [137], 'Income 137');
  t.deepEqual(
    row(pl.reportData, 'Total Income (Credit)'),
    [137],
    'the total counts the group row'
  );
  t.deepEqual(row(pl.reportData, 'Total Expense (Debit)'), [5], 'expense 5');
  t.deepEqual(row(pl.reportData, 'Total Profit'), [132], 'profit 132');
});

test('Balance Sheet: balances as at each date, profit carried into equity', async (t) => {
  // Capital paid in long before the columns.
  const je = fyo.doc.getNewDoc(ModelNameEnum.JournalEntry, {
    entryType: 'Journal Entry',
    date: '2026-04-10',
  });
  await je.append('accounts', { account: 'Cash', debit: fyo.pesa(1000) });
  await je.append('accounts', {
    account: 'Shareholders Funds',
    credit: fyo.pesa(1000),
  });
  await je.sync();
  await je.submit();
  await sale('2026-11-10', 50);

  const bs = new BalanceSheet(fyo);
  bs.toDate = '2026-11-30';
  bs.count = 3;
  await bs.initialize();
  t.deepEqual(
    bs.columns.map((c) => c.label),
    ['Account', 'Nov 30, 2026', 'Oct 31, 2026', 'Sep 30, 2026'],
    'three month-end columns, latest first'
  );
  t.deepEqual(
    row(bs.reportData, 'Cash'),
    [1032, 1032, 1000],
    'Cash: the April capital in every column, + 32 from October'
  );
  t.deepEqual(
    row(bs.reportData, 'Debtors'),
    [150, 100, 0],
    'Debtors as at each date'
  );
  t.deepEqual(
    row(bs.reportData, 'Total Asset (Debit)'),
    [1182, 1132, 1000],
    'total assets'
  );
  t.deepEqual(
    row(bs.reportData, 'Profit and Loss (not closed)'),
    [182, 132, 0],
    'profit to date, not yet closed into equity'
  );
  t.deepEqual(
    row(bs.reportData, 'Total Liability and Equity (Credit)'),
    row(bs.reportData, 'Total Asset (Debit)'),
    'assets = liabilities + equity in every column'
  );

  const one = new BalanceSheet(fyo);
  one.toDate = '2026-11-30';
  one.count = 1;
  one.consolidateColumns = true;
  await one.initialize();
  t.deepEqual(
    row(one.reportData, 'Total Asset (Debit)'),
    [1182],
    'one column: the same balances'
  );
});

test('General Ledger: toDate is inclusive; a group takes its accounts', async (t) => {
  const gl = new GeneralLedger(fyo);
  gl.fromDate = '2026-10-01';
  gl.toDate = '2026-10-20';
  await gl.initialize();
  const dates = gl._rawData.map((e) => e.date!.toISOString().slice(0, 10));
  t.ok(dates.includes('2026-10-20'), 'the rows of 20 Oct are in');
  t.notOk(dates.includes('2026-11-10'), 'November is not');

  const group = new GeneralLedger(fyo);
  group.fromDate = '2026-10-01';
  group.toDate = '2026-10-31';
  group.account = 'Direct Income';
  await group.initialize();
  t.deepEqual(
    group._rawData.map((e) => `${e.account} ${e.credit!.float}`).sort(),
    ['Direct Income 30', 'Sales 100', 'Sales 7'],
    "the group's own row and its leaf's rows"
  );
});

test('P&L in a date range: periods from fromDate, the last cut at toDate', async (t) => {
  const pl = new ProfitAndLoss(fyo);
  pl.basedOn = 'Date Range';
  pl.periodicity = 'Quarterly';
  pl.fromDate = '2026-04-01';
  pl.toDate = '2026-11-15';
  await pl.initialize();
  const statement = await pl.getStatement();
  t.deepEqual(
    statement.ranges.map((r) => [
      r.fromDate.toISODate(),
      r.toDate.minus({ days: 1 }).toISODate(),
    ]),
    [
      ['2026-04-01', '2026-06-30'],
      ['2026-07-01', '2026-09-30'],
      ['2026-10-01', '2026-11-15'],
    ],
    'Apr–Jun, Jul–Sep, Oct–15 Nov'
  );
  t.deepEqual(
    row(pl.reportData, 'Total Profit'),
    [182, 0, 0],
    'profit per period (columns latest first)'
  );
});

closeTestFyo(fyo, __filename);
