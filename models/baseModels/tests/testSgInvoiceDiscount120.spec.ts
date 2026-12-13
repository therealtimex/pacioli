/**
 * #120 SG4b (lead, 12-12) refused a Singapore company's invoice that would
 * tax more than the discounted price; #122 (task b122) lifted it: every
 * discount comes off the lines' GST base (models/baseModels/Invoice/taxBase.ts).
 *
 * - A line's discount before tax: GST on the discounted line, as before.
 * - An invoice-level discount before tax, on a sale and on a purchase, as a
 *   percent and as an amount: saves, GST on the discounted price.
 * - A discount after tax (a line's or the invoice's): saves, GST on what
 *   the customer pays.
 * - With discounting off the fields are ignored.
 * - A credit note for part of such an invoice saves, its GST on its share;
 *   the rest completes it, and the sale nets to 0.
 * - Elsewhere the same invoices save.
 *
 * All names, numbers and figures are made up (shared rule 9).
 */
import type { DocValueMap } from 'fyo/core/types';
import type { Invoice } from 'models/baseModels/Invoice/Invoice';
import { ModelNameEnum } from 'models/types';
import setupInstance from 'setup/setupInstance';
import test, { Test } from 'tape';
import { getTestFyo, getTestSetupWizardOptions, withReturnReason } from 'tests/helpers';
import { parseCalendarDate } from 'utils/dates';
import { toAgentToolError } from 'agent-tools/errors';

const fyo = getTestFyo();
const CUSTOMER = 'Sample Customer Pte. Ltd.';
const SUPPLIER = 'Sample Supplier Pte. Ltd.';
const ITEM = 'Sample Consulting (synthetic)';
/** A made-up number in the GST registration number's shape. */
const GST_NO = 'M91234567X';

type Row = Record<string, unknown>;
type Line = {
  rate: number;
  quantity?: number;
  tax: string;
  itemDiscountPercent?: number;
  itemDiscountAmount?: number;
};

function draft(kind: 'sales' | 'purchase', lines: Line[], extra: Row = {}) {
  const sales = kind === 'sales';
  return fyo.doc.getNewDoc(
    sales ? ModelNameEnum.SalesInvoice : ModelNameEnum.PurchaseInvoice,
    {
      party: sales ? CUSTOMER : SUPPLIER,
      date: parseCalendarDate('2026-03-10'),
      ...extra,
      items: lines.map((l) => ({
        item: ITEM,
        rate: fyo.pesa(l.rate),
        quantity: l.quantity ?? 1,
        tax: l.tax,
        ...(l.itemDiscountAmount !== undefined
          ? {
              setItemDiscountAmount: true,
              itemDiscountAmount: fyo.pesa(l.itemDiscountAmount),
            }
          : { itemDiscountPercent: l.itemDiscountPercent ?? 0 }),
      })),
    } as DocValueMap
  ) as Invoice;
}

async function save(doc: Invoice) {
  await doc.runFormulas();
  await doc.sync();
  return doc;
}

async function refused(t: Test, doc: Invoice, code: string, msg: string) {
  const before = await count(doc.schemaName);
  try {
    await save(doc);
    t.fail(`${msg}: saved`);
    return;
  } catch (error) {
    t.equal(
      (error as { code?: string }).code,
      code,
      `${msg}: ${code} (${String((error as Error).message).slice(0, 90)}…)`
    );
  }
  t.equal(await count(doc.schemaName), before, `${msg}: nothing was saved`);
}

const count = async (schemaName: string) =>
  ((await fyo.db.getAllRaw(schemaName, { fields: ['name'] })) as []).length;

async function gst(name: string): Promise<string> {
  const rows = (await fyo.db.getAllRaw(ModelNameEnum.AccountingLedgerEntry, {
    fields: ['account', 'debit', 'credit'],
    filters: { referenceName: name, reverted: false },
  })) as Row[];
  return rows
    .filter((r) => String(r.account).startsWith('GST-'))
    .map(
      (r) =>
        `${String(r.account)} ${fyo
          .pesa(r.debit as string)
          .sub(r.credit as string)
          .float.toFixed(2)}`
    )
    .join(', ');
}

async function discounting(on: boolean) {
  const s = await fyo.doc.getDoc(ModelNameEnum.AccountingSettings);
  await s.setAndSync({ enableDiscounting: on } as DocValueMap);
}

/** Runs `fn` as a company outside Singapore: the rule doesn't apply. */
async function elsewhere<T>(fn: () => Promise<T>): Promise<T> {
  const settings = fyo.singles.SystemSettings!;
  const was = settings.countryCode;
  settings.countryCode = 'zz';
  try {
    return await fn();
  } finally {
    settings.countryCode = was;
  }
}

test('setup: a Singapore company on its own chart, with a GST number and discounting on', async (t) => {
  await setupInstance(
    ':memory:',
    {
      ...getTestSetupWizardOptions(),
      companyName: 'Sample Trading Pte. Ltd.',
      country: 'Singapore',
      currency: 'SGD',
      bankName: 'Sample Bank',
      fiscalYearStart: '2026-01-01',
      fiscalYearEnd: '2026-12-31',
      chartOfAccounts: 'Singapore - Chart of Accounts',
    },
    fyo
  );
  await fyo.doc
    .getNewDoc(ModelNameEnum.Party, { name: CUSTOMER, role: 'Customer' })
    .sync();
  await fyo.doc
    .getNewDoc(ModelNameEnum.Party, { name: SUPPLIER, role: 'Supplier' })
    .sync();
  await fyo.doc
    .getNewDoc(ModelNameEnum.Item, {
      name: ITEM,
      rate: fyo.pesa(100),
      for: 'Both',
      itemType: 'Service',
      incomeAccount: 'Sales Income',
      expenseAccount: 'Legal and Professional Fees',
    })
    .sync();
  const s = await fyo.doc.getDoc(ModelNameEnum.AccountingSettings);
  await s.setAndSync({
    gstRegistrationNumber: GST_NO,
    enableDiscounting: true,
  } as DocValueMap);

  t.equal(fyo.singles.SystemSettings?.countryCode, 'sg');
  t.ok(
    fyo.singles.AccountingSettings?.discountAccount,
    'setup names a discount account'
  );
  t.end();
});

test("a line's discount before tax saves, with GST on the discounted line", async (t) => {
  const sale = await save(
    draft('sales', [{ rate: 100, tax: 'SR', itemDiscountPercent: 10 }])
  );
  await sale.submit();
  t.equal(
    await gst(sale.name!),
    'GST-Output -8.10',
    'a sale of 100.00 less 10% on SR: 9% of 90.00'
  );

  const purchase = await save(
    draft('purchase', [{ rate: 100, tax: 'TX', itemDiscountAmount: 5 }])
  );
  await purchase.submit();
  t.equal(
    await gst(purchase.name!),
    'GST-Input 8.55',
    'a purchase of 100.00 less 5.00 on TX: 9% of 95.00'
  );
});

test('#122: an invoice-level discount before tax saves, on either side, with GST on the discounted price', async (t) => {
  const sale = await save(
    draft('sales', [{ rate: 100, tax: 'SR' }], { discountPercent: 10 })
  );
  await sale.submit();
  t.equal(
    await gst(sale.name!),
    'GST-Output -8.10',
    'a sale, 10% off the invoice: 9% of 90.00'
  );

  const purchase = await save(
    draft('purchase', [{ rate: 100, tax: 'TX' }], {
      setDiscountAmount: true,
      discountAmount: fyo.pesa(5),
    })
  );
  await purchase.submit();
  t.equal(
    await gst(purchase.name!),
    'GST-Input 8.55',
    'a purchase, 5.00 off the invoice: 9% of 95.00'
  );

  const zr = await save(
    draft('sales', [{ rate: 100, tax: 'ZR' }], { discountPercent: 10 })
  );
  await zr.submit();
  t.equal(await gst(zr.name!), '', 'a zero-rated sale saves (no GST)');
});

test('#122: a discount after tax saves, with GST on what the customer pays', async (t) => {
  const line = await save(
    draft('sales', [{ rate: 100, tax: 'SR', itemDiscountPercent: 10 }], {
      discountAfterTax: true,
    })
  );
  await line.submit();
  t.equal(
    await gst(line.name!),
    'GST-Output -8.10',
    "a sale, a line's 10% after tax: 109.00 − 10.90 = 98.10, GST 8.10"
  );
  t.equal(
    line.grandTotal!.float.toFixed(2),
    '98.10',
    'the customer pays 98.10'
  );

  const invoice = await save(
    draft('sales', [{ rate: 100, tax: 'SR' }], {
      discountAfterTax: true,
      discountPercent: 10,
    })
  );
  await invoice.submit();
  t.equal(
    await gst(invoice.name!),
    'GST-Output -8.10',
    "a sale, the invoice's 10% after tax: the same"
  );

  const plain = await save(
    draft('sales', [{ rate: 100, tax: 'SR' }], { discountAfterTax: true })
  );
  t.ok(plain.name, 'discount after tax with no discount saves');
});

test('with discounting off the discount fields are ignored, and the invoice saves', async (t) => {
  await discounting(false);
  try {
    const sale = await save(
      draft('sales', [{ rate: 100, tax: 'SR' }], { discountPercent: 10 })
    );
    await sale.submit();
    t.equal(
      await gst(sale.name!),
      'GST-Output -9.00',
      'no discount taken: 9% of 100.00'
    );
  } finally {
    await discounting(true);
  }
});

test('#122: a partial credit note of a discounted invoice saves, its GST on its share', async (t) => {
  const sale = await save(
    draft('sales', [{ rate: 100, quantity: 2, tax: 'SR' }], {
      discountPercent: 10,
    })
  );
  await sale.submit();
  t.equal(await gst(sale.name!), 'GST-Output -16.20', 'the sale: 9% of 180.00');

  const stored = (await fyo.doc.getDoc(
    ModelNameEnum.SalesInvoice,
    sale.name!
  )) as Invoice;
  const partial = withReturnReason((await stored.getReturnDoc())!);
  partial.items![0].quantity = -1;
  await save(partial);
  await partial.submit();
  t.equal(
    await gst(partial.name!),
    'GST-Output 8.10',
    'one of the two back: 9% of 90.00'
  );

  const rest = withReturnReason((await stored.getReturnDoc())!);
  await save(rest);
  await rest.submit();
  t.equal(
    await gst(rest.name!),
    'GST-Output 8.10',
    'the other: the rest of the GST, so the sale nets to 0'
  );
});

test('a quote is not checked', async (t) => {
  const quote = fyo.doc.getNewDoc(ModelNameEnum.SalesQuote, {
    party: CUSTOMER,
    date: parseCalendarDate('2026-03-10'),
    discountPercent: 10,
    items: [{ item: ITEM, rate: fyo.pesa(100), quantity: 1, tax: 'SR' }],
  } as DocValueMap) as Invoice;
  await quote.runFormulas();
  await quote.sync();
  t.ok(quote.name, 'a quote with 10% off saves');
});

test('elsewhere the same invoices save', async (t) => {
  await elsewhere(async () => {
    const before = await save(
      draft('sales', [{ rate: 100, tax: 'SR' }], { discountPercent: 10 })
    );
    t.ok(before.name, 'an invoice-level discount before tax');
    const after = await save(
      draft('sales', [{ rate: 100, tax: 'SR', itemDiscountPercent: 10 }], {
        discountAfterTax: true,
      })
    );
    t.ok(after.name, 'a discount after tax');
  });
});

test('cleanup', async () => {
  await fyo.close();
});
