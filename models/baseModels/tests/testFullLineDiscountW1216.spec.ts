/**
 * Task w1216 item 1 (sg lane Q4 finding P3): a 100% line discount is
 * taken, as the field's own limit reads ("cannot be greater than 100").
 *
 * Upstream refused 100 itself (`value < 100`): the only arithmetic that
 * can't take 100 is working a rate back from a typed-in total
 * (InvoiceItem `getRate`, which divides by 1 − percent / 100); at 100% it
 * throws, the framework takes that as no value, and the line keeps its
 * rate (pinned below). Every posting path only multiplies by the percent.
 *
 * Per country (Singapore SR 9%, Vietnam 10%, India GST 18%), a sale of
 * 2 × 100 with the line at 100%, before and after tax: no tax, a grand
 * total of 0, and the income it credits is all taken back by the discount
 * row, so the sale's net income is 0 and nothing is owed. With a second,
 * undiscounted line, only that line is taxed. 100.01 is still refused, in
 * words. Fail-before (master 6e34c4d6): 100 is refused, "Discount Percent
 * (100) cannot be greater than 100."
 *
 * All names and figures are made up (shared rule 9).
 */
import type { DocValueMap } from 'fyo/core/types';
import type { Invoice } from 'models/baseModels/Invoice/Invoice';
import type { InvoiceItem } from 'models/baseModels/InvoiceItem/InvoiceItem';
import { ModelNameEnum } from 'models/types';
import setupInstance from 'setup/setupInstance';
import test from 'tape';
import {
  closeTestFyo,
  getTestFyo,
  getTestSetupWizardOptions,
} from 'tests/helpers';
import { parseCalendarDate } from 'utils/dates';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;

const CUSTOMER = 'Sample Buyer (synthetic)';
const A = 'Sample Item A (synthetic)';
const B = 'Sample Item B (synthetic)';

const COUNTRIES = [
  {
    country: 'Singapore',
    currency: 'SGD',
    chart: 'Singapore - Chart of Accounts',
    rate: 9,
  },
  { country: 'Vietnam', currency: 'VND', chart: undefined, rate: 10 },
  { country: 'India', currency: 'INR', chart: undefined, rate: 18 },
];

for (const c of COUNTRIES) {
  const fyo = getTestFyo();
  let income = '';
  let tax = '';
  let taxAccounts: string[] = [];

  const leaf = async (filters: Record<string, unknown>) =>
    (
      (await fyo.db.getAllRaw('Account', {
        fields: ['name'],
        filters: { ...filters, isGroup: false },
        orderBy: 'name',
        order: 'asc',
      })) as { name: string }[]
    ).map((r) => r.name);

  const ledger = async (name: string) => {
    const rows = (await fyo.db.getAllRaw(ModelNameEnum.AccountingLedgerEntry, {
      fields: ['account', 'debit', 'credit'],
      filters: { referenceName: name, reverted: false },
    })) as Record<string, string>[];
    const out: Record<string, number> = {};
    for (const r of rows)
      out[r.account] =
        (out[r.account] ?? 0) + fyo.pesa(r.debit).sub(r.credit).float;
    return out;
  };

  const discountAccount = () =>
    fyo.singles.AccountingSettings!.discountAccount as string;

  const sale = async (
    after: boolean,
    lines: { item: string; percent: number }[]
  ) => {
    const doc = fyo.doc.getNewDoc(ModelNameEnum.SalesInvoice, {
      party: CUSTOMER,
      date: parseCalendarDate('2026-09-15'),
      discountAfterTax: after,
      items: lines.map((l) => ({
        item: l.item,
        rate: fyo.pesa(100),
        quantity: 2,
        tax,
        itemDiscountPercent: l.percent,
      })),
    } as DocValueMap) as Invoice;
    await doc.runFormulas();
    await doc.sync();
    await doc.submit();
    return doc;
  };

  test(`${c.country}: setup, discounting on`, async (t) => {
    await setupInstance(
      ':memory:',
      {
        ...getTestSetupWizardOptions(),
        companyName: 'Sample Co (synthetic)',
        country: c.country,
        currency: c.currency,
        bankName: 'Sample Bank',
        fiscalYearStart: '2026-01-01',
        fiscalYearEnd: '2026-12-31',
        ...(c.chart ? { chartOfAccounts: c.chart } : {}),
      } as Any,
      fyo
    );
    await fyo.doc
      .getNewDoc(ModelNameEnum.Party, { name: CUSTOMER, role: 'Customer' })
      .sync();
    income = (await leaf({ rootType: 'Income' })).find(
      (n) => !/discount|round|521|chiết khấu/i.test(n)
    )!;
    const expense = (await leaf({ rootType: 'Expense' }))[0];
    for (const name of [A, B])
      await fyo.doc
        .getNewDoc(ModelNameEnum.Item, {
          name,
          rate: fyo.pesa(100),
          for: 'Both',
          itemType: 'Service',
          incomeAccount: income,
          expenseAccount: expense,
        })
        .sync();
    const s = await fyo.doc.getDoc(ModelNameEnum.AccountingSettings);
    await s.setAndSync({
      enableDiscounting: true,
      ...(c.country === 'Singapore'
        ? { gstRegistrationNumber: 'M91234567X' }
        : {}),
    } as DocValueMap);
    if (!fyo.singles.AccountingSettings!.discountAccount) {
      const account =
        (await leaf({ rootType: 'Income' })).find((n) =>
          /521|discount|chiết khấu/i.test(n)
        ) ?? expense;
      await s.setAndSync('discountAccount', account);
    }

    if (c.country === 'Singapore') {
      tax = 'SR';
    } else if (c.country === 'India') {
      tax = 'GST-18';
    } else {
      taxAccounts = await leaf({ accountType: 'Tax' });
      const output =
        taxAccounts.find((n) => /33311|output/i.test(n)) ?? taxAccounts[0];
      tax = 'Probe Std';
      await fyo.doc
        .getNewDoc('Tax', {
          name: tax,
          details: [{ account: output, rate: c.rate }],
        } as DocValueMap)
        .sync();
    }
    t.ok(await fyo.db.exists('Tax', tax), `the ${c.rate}% template ${tax}`);
    taxAccounts = await leaf({ accountType: 'Tax' });
    t.ok(discountAccount(), 'a discount account');
    t.end();
  });

  for (const after of [false, true]) {
    const when = after ? 'after tax' : 'before tax';

    test(`${c.country}, ${when}: a line at 100% posts no tax and no net income (fail-before: refused)`, async (t) => {
      const doc = await sale(after, [{ item: A, percent: 100 }]);
      t.equal(doc.items![0].itemDiscountPercent, 100, 'the line keeps 100%');
      t.equal(doc.grandTotal!.float, 0, 'grand total 0');
      t.equal(
        (doc.taxes ?? []).reduce((a, r) => a + (r.amount?.float ?? 0), 0),
        0,
        'no tax'
      );
      const rows = await ledger(doc.name!);
      const taxPosted = taxAccounts.reduce((a, n) => a + (rows[n] ?? 0), 0);
      t.equal(taxPosted, 0, 'no tax account moves');
      t.equal(
        (rows[income] ?? 0) + (rows[discountAccount()] ?? 0),
        0,
        `the income it credits (${
          rows[income] ?? 0
        }) is all taken back by the discount (${rows[discountAccount()] ?? 0})`
      );
      t.equal(rows[doc.account as string] ?? 0, 0, 'nothing is owed');
      t.equal(
        Object.values(rows).reduce((a, v) => a + v, 0),
        0,
        'the posting balances'
      );
      t.equal(doc.outstandingAmount!.float, 0, 'nothing outstanding');
      t.end();
    });

    test(`${c.country}, ${when}: beside an undiscounted line, only that line is taxed`, async (t) => {
      const doc = await sale(after, [
        { item: A, percent: 100 },
        { item: B, percent: 0 },
      ]);
      const taxAmount = (doc.taxes ?? []).reduce(
        (a, r) => a + (r.amount?.float ?? 0),
        0
      );
      t.equal(taxAmount.toFixed(2), (2 * c.rate).toFixed(2), 'tax on 200');
      t.equal(
        doc.grandTotal!.float.toFixed(2),
        (200 + 2 * c.rate).toFixed(2),
        'the grand total is the undiscounted line, taxed'
      );
      const rows = await ledger(doc.name!);
      t.equal(
        ((rows[income] ?? 0) + (rows[discountAccount()] ?? 0)).toFixed(2),
        '-200.00',
        'net income 200'
      );
      t.end();
    });
  }

  test(`${c.country}: 100.01 is still refused, in words; 100 is taken on a draft line`, async (t) => {
    const doc = fyo.doc.getNewDoc(ModelNameEnum.SalesInvoice, {
      party: CUSTOMER,
      date: parseCalendarDate('2026-09-15'),
      items: [{ item: A, rate: fyo.pesa(100), quantity: 1, tax }],
    } as DocValueMap) as Invoice;
    const line = doc.items![0] as InvoiceItem;
    let message = '';
    try {
      await line.set('itemDiscountPercent', 100.01);
    } catch (e) {
      message = (e as Error).message;
    }
    t.equal(
      message,
      'Discount Percent (100.01) cannot be greater than 100.',
      'refused with the field’s limit'
    );
    await line.set('itemDiscountPercent', 100);
    t.equal(line.itemDiscountPercent, 100, '100 is taken');
    t.end();
  });

  test(`${c.country}: typing a total on a line at 100% keeps its rate (nothing to work back)`, async (t) => {
    for (const after of [false, true]) {
      const doc = fyo.doc.getNewDoc(ModelNameEnum.SalesInvoice, {
        party: CUSTOMER,
        date: parseCalendarDate('2026-09-15'),
        discountAfterTax: after,
        items: [
          {
            item: A,
            rate: fyo.pesa(100),
            quantity: 2,
            tax,
            itemDiscountPercent: 100,
          },
        ],
      } as DocValueMap) as Invoice;
      await doc.runFormulas();
      const line = doc.items![0] as InvoiceItem;
      await line.set('itemDiscountedTotal', fyo.pesa(50));
      t.equal(
        line.rate!.float,
        100,
        `discounted total, ${after ? 'after' : 'before'} tax: rate stays 100`
      );
      if (!after) {
        await line.set('itemTaxedTotal', fyo.pesa(50));
        t.equal(
          line.rate!.float,
          100,
          'taxed total, before tax: rate stays 100'
        );
      }
    }
    t.end();
  });

  closeTestFyo(fyo, `${__filename}-${c.country}`);
}
