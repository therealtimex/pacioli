/**
 * Pacioli (#88, lead core2-task r103): a loyalty point value finer than the
 * company currency's minor unit. 333 points at 0.015 USD are worth 4.995;
 * the invoice stored a grand total and balance of 95.005, and its ledger
 * rows 95.005 / 4.995 (fail-before at 3d137d3c: 4 of 9 fail), half-cent
 * amounts that read as 95.00 or 95.01 depending on the page. The loyalty
 * amount is now rounded to the company currency (half away from zero)
 * wherever it is computed, so all read 95.00 and 5.00.
 *
 * A whole-đồng VND program is unchanged (the second company).
 * Synthetic companies; rule 9.
 */
import type { Invoice } from 'models/baseModels/Invoice/Invoice';
import { getAddedLPWithGrandTotal } from 'models/helpers';
import { ModelNameEnum } from 'models/types';
import type { Money } from 'pesa';
import setupInstance from 'setup/setupInstance';
import test from 'tape';
import { getTestFyo, getTestSetupWizardOptions } from 'tests/helpers';
import { setupVietnam } from 'tests/vietnam';
import { parseCalendarDate } from 'utils/dates';

// A second company needs its own fyo (setupInstance twice on one fails).
let fyo = getTestFyo();

type Books = {
  debtors: string;
  expense: string;
  /** Made as a new leaf under it; an existing account when absent. */
  expenseParent?: string;
  income?: string;
};

async function masters(books: Books, factor: number, rate: number) {
  if (books.expenseParent) {
    await fyo.doc
      .getNewDoc(ModelNameEnum.Account, {
        name: books.expense,
        rootType: 'Expense',
        parentAccount: books.expenseParent,
        isGroup: false,
      })
      .sync();
  }
  await fyo.doc
    .getNewDoc(ModelNameEnum.Item, {
      name: 'Sub-cent Lamp',
      rate,
      for: 'Both',
      ...(books.income ? { incomeAccount: books.income } : {}),
    })
    .sync();
  const lp = fyo.doc.getNewDoc(ModelNameEnum.LoyaltyProgram, {
    name: 'Fine Points',
    isEnabled: true,
    fromDate: parseCalendarDate('2026-01-01'),
    toDate: parseCalendarDate('2026-12-31'),
    expiryDuration: 365,
    conversionFactor: factor,
    expenseAccount: books.expense,
  });
  await lp.append('collectionRules', {
    tierName: 'Member',
    collectionFactor: 1,
    minimumTotalSpent: 0,
  });
  await lp.sync();
  await fyo.doc
    .getNewDoc(ModelNameEnum.Party, { name: 'Fine Member', role: 'Customer' })
    .sync();
  const party = await fyo.doc.getDoc(ModelNameEnum.Party, 'Fine Member');
  await party.setAndSync('loyaltyProgram', 'Fine Points');
}

async function sale(books: Books, rate: number, redeem = 0, day = '10') {
  const inv = fyo.doc.getNewDoc(ModelNameEnum.SalesInvoice, {
    account: books.debtors,
    party: 'Fine Member',
    date: parseCalendarDate(`2026-06-${day}`),
  }) as Invoice;
  await inv.set('party', 'Fine Member');
  await inv.append('items', { item: 'Sub-cent Lamp', quantity: 1, rate });
  if (redeem) {
    await inv.set('redeemLoyaltyPoints', true);
    await inv.set('loyaltyPoints', redeem);
  }
  await inv.sync();
  await inv.submit();
  return inv;
}

/** The invoice's stored figures and its live ledger rows, as strings. */
async function figures(inv: Invoice, books: Books) {
  const stored = (
    (await fyo.db.getAllRaw(ModelNameEnum.SalesInvoice, {
      fields: ['grandTotal', 'baseGrandTotal', 'outstandingAmount'],
      filters: { name: inv.name! },
    })) as Record<string, unknown>[]
  )[0];
  const rows = (await fyo.db.getAllRaw('AccountingLedgerEntry', {
    fields: ['account', 'debit', 'credit'],
    filters: { referenceName: inv.name!, reverted: false },
  })) as { account: string; debit: unknown; credit: unknown }[];
  const on = (account: string, key: 'debit' | 'credit') =>
    rows
      .filter((r) => r.account === account)
      .reduce((a, r) => a.add(fyo.pesa(String(r[key] ?? 0))), fyo.pesa(0));
  const sum = (key: 'debit' | 'credit') =>
    rows.reduce((a, r) => a.add(fyo.pesa(String(r[key] ?? 0))), fyo.pesa(0));
  const s = (v: unknown) => fyo.pesa(String(v ?? 0)).round(4);
  return {
    grandTotal: s(stored.grandTotal),
    baseGrandTotal: s(stored.baseGrandTotal),
    outstandingAmount: s(stored.outstandingAmount),
    debtors: on(books.debtors, 'debit').round(4),
    loyalty: on(books.expense, 'debit').round(4),
    balanced: sum('debit').eq(sum('credit')),
  };
}

const US: Books = {
  debtors: 'Debtors',
  expense: 'Fine Loyalty Expense',
  expenseParent: 'Indirect Expenses',
};

test('setup: a US company, USD', async (t) => {
  await setupInstance(
    ':memory:',
    {
      ...getTestSetupWizardOptions(),
      country: 'United States',
      currency: 'USD',
      chartOfAccounts: 'Standard Chart of Accounts',
    },
    fyo
  );
  await masters(US, 0.015, 100);
  await sale(US, 1000, 0, '01');
  t.pass('a 0.015 USD point program and 1,000 points earned');
});

test('USD: 333 points at 0.015 are worth 5.00, not 4.995', async (t) => {
  const amount: Money = await getAddedLPWithGrandTotal(fyo, 'Fine Points', 333);
  t.equal(amount.round(4), '5.0000', 'the redemption value, to the cent');
  t.equal(
    (await getAddedLPWithGrandTotal(fyo, 'Fine Points', 1)).round(4),
    '0.0200',
    'one point (0.015) rounds half away from zero'
  );
  t.equal(
    (await getAddedLPWithGrandTotal(fyo, 'Fine Points', 266)).round(4),
    '3.9900',
    'a whole-cent value (3.99) is as it was'
  );
});

test('USD: the invoice, its outstanding and the ledger agree', async (t) => {
  const inv = await sale(US, 100, 333);
  t.deepEqual(
    await figures(inv, US),
    {
      grandTotal: '95.0000',
      baseGrandTotal: '95.0000',
      outstandingAmount: '95.0000',
      debtors: '95.0000',
      loyalty: '5.0000',
      balanced: true,
    },
    'grand total 95.00 (was 95.005), loyalty 5.00, debtors 95.00'
  );
});

test('USD: a redemption up to the invoice is judged on the rounded value', async (t) => {
  // 333 points: 4.995 → 5.00, on a 5.00 invoice: the whole invoice.
  const inv = await sale(US, 5, 333, '12');
  const got = await figures(inv, US);
  t.deepEqual(
    [got.grandTotal, got.loyalty, got.balanced],
    ['0.0000', '5.0000', true],
    'redeemed in full: grand total 0.00, loyalty 5.00'
  );
});

test('cleanup: the US company', async () => {
  await fyo.close();
});

const VN: Books = {
  debtors: '131 - Phải thu của khách hàng',
  expense: '6421 - Chi phí bán hàng',
  income: '5111 - Doanh thu bán hàng hóa',
};

test('setup: a Vietnam company, VND', async (t) => {
  fyo = getTestFyo();
  await setupVietnam(fyo);
  await masters(VN, 1000, 500000);
  await sale(VN, 400000, 0, '01');
  t.pass('a 1,000 VND point program and 400,000 points earned');
});

test('VND: whole-đồng values are unchanged', async (t) => {
  t.equal(
    (await getAddedLPWithGrandTotal(fyo, 'Fine Points', 50)).round(4),
    '50000.0000',
    '50 points at 1,000 VND'
  );
  const inv = await sale(VN, 500000, 50);
  t.deepEqual(
    await figures(inv, VN),
    {
      grandTotal: '450000.0000',
      baseGrandTotal: '450000.0000',
      outstandingAmount: '450000.0000',
      debtors: '450000.0000',
      loyalty: '50000.0000',
      balanced: true,
    },
    'grand total 450,000, loyalty 50,000'
  );
});

test('cleanup: the Vietnam company', async () => {
  await fyo.close();
});
