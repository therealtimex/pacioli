/**
 * Pacioli, Spike 02 / WP1.2: ledger reports sum with pesa (exact decimals)
 * and keep the sign of stored debits and credits (no abs()).
 */
import { runLedgerMigration } from 'models/posting/ledgerGuard';
import { ModelNameEnum } from 'models/types';
import { GeneralLedger } from 'reports/GeneralLedger/GeneralLedger';
import { TrialBalance } from 'reports/TrialBalance/TrialBalance';
import test from 'tape';
import { exemptBooksRule } from 'tests/booksSound';
import { closeTestFyo, getTestFyo, setupTestFyo } from 'tests/helpers';
import { calendarDateToLedgerDate } from 'utils/dates';

const fyo = getTestFyo();
// #54: unsound on purpose (lead r30 B).
exemptBooksRule(
  fyo,
  'R1',
  'negative rows written on purpose (a ledger migration): reports keep the stored sign'
);
setupTestFyo(fyo, __filename);

const year = new Date().getFullYear();
let debitAccount = '';
let creditAccount = '';

test('insert ledger entries: 10 × 0.1 and one negative row', async (t) => {
  const leaf = async (rootType: string) =>
    (
      (await fyo.db.getAllRaw(ModelNameEnum.Account, {
        fields: ['name'],
        filters: { rootType, isGroup: false },
        orderBy: 'name',
      })) as { name: string }[]
    )[0].name;

  debitAccount = await leaf('Asset');
  creditAccount = await leaf('Income');

  // Ledger entries carry UTC midnight of a calendar date (LedgerPosting).
  const date = calendarDateToLedgerDate(`${year}-06-15`);
  const now = new Date().toISOString();
  let name = 0;
  // Ledger rows are written only through a posting or an audited ledger
  // migration (Spike 04 / WP1.6); this test fixture uses the latter.
  await runLedgerMigration(
    fyo,
    {
      name: 'test-ledger-rows',
      reason: 'rows a report must sum exactly',
      by: 'test',
    },
    async (writer) => {
      const insert = async (account: string, debit: string, credit: string) =>
        await writer.insert({
          name: String(++name),
          date,
          account,
          debit: fyo.pesa(debit),
          credit: fyo.pesa(credit),
          referenceType: 'JournalEntry',
          referenceName: 'TEST-0001',
          reverted: false,
          created: now,
          createdBy: 'Administrator',
          modified: now,
          modifiedBy: 'Administrator',
        });

      for (let i = 0; i < 10; i++) {
        await insert(debitAccount, '0.1', '0');
        await insert(creditAccount, '0', '0.1');
      }

      // A negative stored amount (e.g. a reversal written with a sign).
      await insert(debitAccount, '-5', '0');
      await insert(creditAccount, '0', '-5');
    }
  );

  t.ok(debitAccount && creditAccount, `${debitAccount} / ${creditAccount}`);
});

test('TrialBalance sums are exact and signed', async (t) => {
  const tb = new TrialBalance(fyo);
  tb.fromDate = `${year - 1}-01-01`;
  tb.toDate = `${year + 1}-12-31`;
  await tb.initialize();

  const map = tb._getGroupedMap(true, 'account');
  const grouped = await tb._getGroupedByDateRanges(map);
  const sum = (account: string, key: 'debit' | 'credit') => {
    let total = fyo.pesa(0);
    for (const v of grouped.get(account)!.values()) {
      total = total.add(v[key]);
    }
    return total;
  };

  // Float addition gives 0.9999999999999999 - 5; abs() would give 1 + 5.
  t.equal(sum(debitAccount, 'debit').round(2), '-4.00', 'debit -4.00');
  t.equal(sum(creditAccount, 'credit').round(2), '-4.00', 'credit -4.00');
  t.equal(
    sum(debitAccount, 'credit').round(2),
    '0.00',
    'no credit on debit account'
  );

  const row = tb.reportData.find((r) =>
    r.cells.some((c) => c.rawValue === debitAccount || c.value === debitAccount)
  );
  t.ok(row, 'debit account row present');
  // Cells: name, then debit/credit per range (opening, period, closing).
  const debitCell = row!.cells.find((c) => c.rawValue === -4);
  t.ok(debitCell, 'a debit cell holds the signed period sum -4');
  t.ok(
    String(debitCell?.value).includes('-'),
    `shown signed: ${String(debitCell?.value)}`
  );
});

test('GeneralLedger totals are exact and signed', async (t) => {
  const gl = new GeneralLedger(fyo);
  gl.fromDate = `${year}-01-01`;
  gl.toDate = `${year}-12-31`;
  await gl.initialize();

  const map = gl._getGroupedMap(false);
  const { totalDebit, totalCredit } = gl._getTotalsAndSetBalance(map);
  t.equal(totalDebit.round(2), '-4.00', 'total debit -4.00');
  t.equal(totalCredit.round(2), '-4.00', 'total credit -4.00');
  t.ok(totalDebit.sub(totalCredit).isZero(), 'balanced exactly');

  const negative = gl._rawData.filter((e) => e.debit!.isNegative());
  t.equal(negative.length, 1, 'the negative stored debit is kept negative');
});

closeTestFyo(fyo, __filename);
