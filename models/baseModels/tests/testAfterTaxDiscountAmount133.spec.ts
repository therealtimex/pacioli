/**
 * Pacioli (task rd2, #133 piece 3, the lead's OK 12-14, plan-p3.md): a
 * line discount given as an amount is per unit after tax too. Every
 * posting path already took it per unit (the ledger, the totals, the tax
 * base); the line's own stored Discounted Amount took it once off the line
 * (upstream), so a 2-unit line showed 2,080 while 1,980 posted, and a
 * note's line went the wrong way (−1,190 for −990). Now the line shows what
 * posts. The ledgers below are the base's, stated: the change moves no
 * posting. The rate worked back from a typed-in total is per unit too.
 * Synthetic US company, 9% tax.
 */
import type { Invoice } from 'models/baseModels/Invoice/Invoice';
import { ModelNameEnum } from 'models/types';
import setupInstance from 'setup/setupInstance';
import test from 'tape';
import {
  getTestFyo,
  getTestSetupWizardOptions,
  withReturnReason,
} from 'tests/helpers';
import { parseCalendarDate } from 'utils/dates';

const DATE = parseCalendarDate('2026-03-10');
const fyo = getTestFyo();

async function ledger(name: string): Promise<Record<string, number>> {
  const rows = (await fyo.db.getAllRaw(ModelNameEnum.AccountingLedgerEntry, {
    fields: ['account', 'debit', 'credit'],
    filters: { referenceName: name, reverted: false },
  })) as { account: string; debit: unknown; credit: unknown }[];
  const out: Record<string, number> = {};
  for (const r of rows) {
    const net = fyo.pesa(r.debit as string).sub(fyo.pesa(r.credit as string));
    out[r.account] = (out[r.account] ?? 0) + net.float;
  }
  for (const k of Object.keys(out)) {
    out[k] = Math.round(out[k] * 100) / 100;
    if (out[k] === 0) delete out[k];
  }
  return out;
}

const cents = (m: { float: number } | undefined) =>
  Math.round((m?.float ?? NaN) * 100) / 100;

function draft(quantity: number, afterTax: boolean) {
  return fyo.doc.getNewDoc(ModelNameEnum.SalesInvoice, {
    party: 'Sample Customer',
    account: 'Debtors',
    date: DATE,
    discountAfterTax: afterTax,
    items: [
      {
        item: 'Sample Service',
        rate: fyo.pesa(1000),
        quantity,
        tax: 'SR',
        setItemDiscountAmount: true,
        itemDiscountAmount: fyo.pesa(100),
      },
    ],
  }) as Invoice;
}

async function posted(quantity: number, afterTax = true) {
  const doc = draft(quantity, afterTax);
  await doc.runFormulas();
  await doc.sync();
  await doc.submit();
  return doc;
}

async function note(inv: Invoice, quantity?: number) {
  const doc = withReturnReason(await inv.getReturnDoc())!;
  doc.date = DATE;
  if (quantity !== undefined) await doc.items![0].set('quantity', -quantity);
  await doc.runFormulas();
  await doc.sync();
  await doc.submit();
  return doc;
}

test('setup: a US company, 9% tax, discounting on', async () => {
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
  await fyo.doc
    .getNewDoc(ModelNameEnum.Account, {
      name: 'Tax A',
      rootType: 'Liability',
      parentAccount: 'Duties and Taxes',
      accountType: 'Tax',
      isGroup: false,
    })
    .sync();
  await fyo.doc
    .getNewDoc(ModelNameEnum.Tax, {
      name: 'SR',
      details: [{ account: 'Tax A', rate: 9 }],
    })
    .sync();
  await fyo.doc
    .getNewDoc(ModelNameEnum.Item, {
      name: 'Sample Service',
      rate: fyo.pesa(1000),
      unit: 'Unit',
      for: 'Both',
    })
    .sync();
  await fyo.doc
    .getNewDoc(ModelNameEnum.Party, { name: 'Sample Customer', role: 'Both' })
    .sync();
  const settings = await fyo.doc.getDoc(ModelNameEnum.AccountingSettings);
  await settings.setAndSync('enableDiscounting', true);
  await settings.setAndSync('discountAccount', 'Discounts');
});

test('rd2 p3: after tax, one unit: 990, as before', async (t) => {
  const inv = await posted(1);
  t.equal(cents(inv.items![0].itemDiscountedTotal), 990, 'the line: 990');
  t.equal(cents(inv.grandTotal), 990, 'grand 990');
  t.deepEqual(
    await ledger(inv.name!),
    { Debtors: 990, Discounts: 91.74, Sales: -1000, 'Tax A': -81.74 },
    'ledger as at the base'
  );
});

test('rd2 p3: after tax, two units, a partial note and the rest', async (t) => {
  const inv = await posted(2);
  t.equal(
    cents(inv.items![0].itemDiscountedTotal),
    1980,
    'the line: 2,180 − 100 × 2 = 1,980 (was 2,080)'
  );
  t.equal(cents(inv.grandTotal), 1980, 'the same as the grand total');
  t.equal(cents(inv.getTotalDiscount()), 200, 'the discount: 200');
  t.deepEqual(
    await ledger(inv.name!),
    { Debtors: 1980, Discounts: 183.49, Sales: -2000, 'Tax A': -163.49 },
    'ledger as at the base: Dr Debtors 1,980, Dr Discounts 183.49'
  );

  // The return's rows as getReturnDoc seeds them (getItemsDiscountedTotal),
  // before any formula runs: the whole line back, per unit.
  const seeded = await inv.getReturnDoc();
  t.equal(
    cents(seeded!.items![0].itemDiscountedTotal),
    -1980,
    'seeded return row: −1,980 (was −2,080)'
  );

  const one = await note(inv, 1);
  t.equal(
    cents(one.items![0].itemDiscountedTotal),
    -990,
    "the note's line: −1,090 + 100 = −990 (was −1,190)"
  );
  t.equal(cents(one.grandTotal), -990, 'grand −990');
  t.deepEqual(
    await ledger(one.name!),
    { Debtors: -990, Discounts: -91.74, Sales: 1000, 'Tax A': 81.74 },
    'ledger as at the base'
  );

  const rest = await note(inv);
  t.equal(cents(rest.items![0].itemDiscountedTotal), -990, 'the rest: −990');
  t.equal(cents(rest.grandTotal), -990, 'grand −990');
  t.deepEqual(
    await ledger(rest.name!),
    { Debtors: -990, Discounts: -91.75, Sales: 1000, 'Tax A': 81.75 },
    'ledger as at the base (the completing note takes the last cent)'
  );
});

test('rd2 p3: before tax, a seeded return row is per unit too', async (t) => {
  const inv = await posted(2, false);
  t.equal(cents(inv.items![0].itemDiscountedTotal), 1800, 'the line: 1,800');
  const seeded = await inv.getReturnDoc();
  t.equal(
    cents(seeded!.items![0].itemDiscountedTotal),
    -1800,
    'seeded return row: −1,800 (was −1,900)'
  );
});

test('rd2 p3: the rate worked back from a typed-in total, per unit', async (t) => {
  // 2 units at 1,200, 100 off each, 9%:
  // - after tax: taxed 2,616, discounted 2,616 − 200 = 2,416;
  // - before tax: discounted 2,200, taxed 2,398.
  const cases: [boolean, 'itemDiscountedTotal' | 'itemTaxedTotal', number][] = [
    [true, 'itemDiscountedTotal', 2416],
    [false, 'itemDiscountedTotal', 2200],
    [false, 'itemTaxedTotal', 2398],
  ];
  for (const [afterTax, field, total] of cases) {
    const doc = draft(2, afterTax);
    await doc.runFormulas();
    const line = doc.items![0];
    await line.set(field, fyo.pesa(total));
    t.equal(
      cents(line.rate),
      1200,
      `${afterTax ? 'after' : 'before'} tax, ${field} ${total}: rate 1,200`
    );
  }
});

test('cleanup', async () => {
  await fyo.close();
});
