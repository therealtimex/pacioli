/**
 * #120 SG4b (lead, 12-12): a Singapore company's invoice may not tax more
 * than the discounted price (models/baseModels/Invoice/singaporeInvoice.ts,
 * sgDiscountRefusal).
 *
 * - A line's discount before tax saves: GST is on the discounted line.
 * - An invoice-level discount before tax is refused,
 *   SG_INVOICE_DISCOUNT_BEFORE_TAX, on a sale and on a purchase, as a
 *   percent and as an amount, whatever the lines' codes.
 * - A discount after tax with any discount (the invoice's or a line's) is
 *   refused, SG_DISCOUNT_AFTER_TAX. The setting with no discount saves.
 * - Not checked: with discounting off (the fields are ignored), a submitted
 *   invoice, a return that completes its invoice, and a quote. A partial
 *   return of such an invoice is refused, as Vietnam's rule refuses it, in
 *   its own words: return all of the invoice, then issue a new one.
 * - The agent tools say it as BUSINESS_RULE_VIOLATION, with the code in
 *   details.coreCode.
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

test('an invoice-level discount before tax is refused, on either side, as a percent or an amount', async (t) => {
  await refused(
    t,
    draft('sales', [{ rate: 100, tax: 'SR' }], { discountPercent: 10 }),
    'SG_INVOICE_DISCOUNT_BEFORE_TAX',
    'a sale, 10% off the invoice'
  );
  await refused(
    t,
    draft('purchase', [{ rate: 100, tax: 'TX' }], {
      setDiscountAmount: true,
      discountAmount: fyo.pesa(5),
    }),
    'SG_INVOICE_DISCOUNT_BEFORE_TAX',
    'a purchase, 5.00 off the invoice'
  );
  await refused(
    t,
    draft('sales', [{ rate: 100, tax: 'ZR' }], { discountPercent: 10 }),
    'SG_INVOICE_DISCOUNT_BEFORE_TAX',
    'a zero-rated sale too (its Box 2 value is the discounted price)'
  );
  await refused(
    t,
    draft('sales', [{ rate: 100, tax: '' }], { discountPercent: 10 }),
    'SG_INVOICE_DISCOUNT_BEFORE_TAX',
    'a line with no GST code too'
  );

  try {
    await save(
      draft('sales', [{ rate: 100, tax: 'SR' }], { discountPercent: 10 })
    );
  } catch (error) {
    t.match(
      String((error as Error).message),
      /^An invoice-level discount isn't supported for a Singapore company\. GST would be charged on the price before the discount, and IRAS counts a supply at its discounted price\. Give the discount on the lines instead\. Nothing was saved\.$/,
      "the words: what, why, and the way out; a new draft's temporary name left out"
    );
  }
});

test('a discount after tax is refused with any discount; the setting alone saves', async (t) => {
  await refused(
    t,
    draft('sales', [{ rate: 100, tax: 'SR', itemDiscountPercent: 10 }], {
      discountAfterTax: true,
    }),
    'SG_DISCOUNT_AFTER_TAX',
    "a sale, a line's 10% after tax"
  );
  await refused(
    t,
    draft('purchase', [{ rate: 100, tax: 'TX', itemDiscountAmount: 5 }], {
      discountAfterTax: true,
    }),
    'SG_DISCOUNT_AFTER_TAX',
    "a purchase, a line's 5.00 after tax"
  );
  await refused(
    t,
    draft('sales', [{ rate: 100, tax: 'SR' }], {
      discountAfterTax: true,
      discountPercent: 10,
    }),
    'SG_DISCOUNT_AFTER_TAX',
    "a sale, the invoice's 10% after tax"
  );

  try {
    await save(
      draft('sales', [{ rate: 100, tax: 'SR', itemDiscountPercent: 10 }], {
        discountAfterTax: true,
      })
    );
  } catch (error) {
    t.match(
      String((error as Error).message),
      /^A discount after tax isn't supported for a Singapore company\. GST would be charged on the price before the discount, and IRAS counts a supply at its discounted price\. Turn off the discount after tax and give the discount on the lines\. Nothing was saved\.$/,
      'the words: what, why, and the way out'
    );
  }

  const plain = await save(
    draft('sales', [{ rate: 100, tax: 'SR' }], { discountAfterTax: true })
  );
  t.ok(plain.name, 'discount after tax with no discount saves');

  await plain.set('discountPercent', 10);
  try {
    await save(plain);
    t.fail('the saved draft took a discount after tax');
  } catch (error) {
    t.equal(
      String((error as Error).message).split(':')[0],
      plain.name,
      'a saved draft is named in the words'
    );
  }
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

test('a submitted invoice and its completing return are not checked; a partial return is', async (t) => {
  // Made as a company outside Singapore would: an invoice from before SG4b.
  const sale = await elsewhere(async () => {
    const doc = await save(
      draft('sales', [{ rate: 100, quantity: 2, tax: 'SR' }], {
        discountPercent: 10,
      })
    );
    await doc.submit();
    return doc;
  });
  t.ok(sale.submitted, 'an older Singapore invoice with a 10% discount');

  const stored = (await fyo.doc.getDoc(
    ModelNameEnum.SalesInvoice,
    sale.name!
  )) as Invoice;
  await stored.sync();
  t.pass('the submitted invoice syncs again: not checked');

  const partial = (withReturnReason(await stored.getReturnDoc()))!;
  partial.items![0].quantity = -1;
  await refused(
    t,
    partial,
    'SG_INVOICE_DISCOUNT_BEFORE_TAX',
    'a return of one of the two'
  );
  try {
    await save(partial);
  } catch (error) {
    t.match(
      String((error as Error).message),
      /^A credit note for part of an invoice with an invoice-level discount isn't supported for a Singapore company\. GST would be charged on the price before the discount, and IRAS counts a supply at its discounted price\. Return all of the invoice, then issue a new one with the discount on its lines\. Nothing was saved\.$/,
      "the credit note's own way out: all of it back, then a new invoice (verifier S4-1)"
    );
  }

  const full = (withReturnReason(await stored.getReturnDoc()))!;
  await save(full);
  await full.submit();
  t.ok(full.submitted, 'the return of both completes the invoice: saved');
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

test('the agent tools say it as a business rule, with the code', async (t) => {
  try {
    await save(
      draft('sales', [{ rate: 100, tax: 'SR' }], { discountPercent: 10 })
    );
    t.fail('saved');
  } catch (error) {
    const mapped = toAgentToolError(error);
    t.equal(mapped.code, 'BUSINESS_RULE_VIOLATION');
    t.equal(
      (mapped.details as Row | undefined)?.coreCode,
      'SG_INVOICE_DISCOUNT_BEFORE_TAX',
      'details.coreCode'
    );
  }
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
