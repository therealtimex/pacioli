/**
 * Task w1216 item 2 (tb1 follow-up 14): a credit note after tax whose
 * lines carry a discount prints the discount it posts, so its net,
 * discount, tax and total add up.
 *
 * `printedDiscount` printed the invoice-level field as entered whenever a
 * line carried a discount; a completing note keeps the sale's entered
 * terms (applyReturnCompletion) and posts what is left, so it printed the
 * sale's whole discount. Per country, a sale of 2 at 10% off the line with
 * an invoice discount after tax, half returned, then the rest:
 *
 * - Singapore (SR 9%, 2 × 100.00, 10.00 off the invoice): each note posts
 *   Discounts 14.59 / 14.58 and prints them (was 5.00 and 10.00).
 * - Vietnam (10%, 2 × 100,000, 20,000 off): each posts 19,091 and prints
 *   it (was 10,000 and 20,000, the issue's "Discount 20,000.00").
 * - Both as a draft (what it will post) and once posted.
 * - The sale prints every discount it posts (task pr1), which its two notes
 *   take back between them: 29.17 and 38,182.
 *
 * All names and figures are made up (shared rule 9).
 */
import type { DocValueMap } from 'fyo/core/types';
import { printModel } from 'agent-tools/print/printModel';
import type { Invoice } from 'models/baseModels/Invoice/Invoice';
import { ModelNameEnum } from 'models/types';
import setupInstance from 'setup/setupInstance';
import test, { Test } from 'tape';
import {
  closeTestFyo,
  getTestFyo,
  getTestSetupWizardOptions,
  withReturnReason,
} from 'tests/helpers';
import { parseCalendarDate } from 'utils/dates';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;

const CUSTOMER = 'Sample Buyer (synthetic)';
const A = 'Sample Item A (synthetic)';
const DATE = parseCalendarDate('2026-09-15');

const COUNTRIES = [
  {
    country: 'Singapore',
    currency: 'SGD',
    chart: 'Singapore - Chart of Accounts',
    rate: 9,
    unit: 100,
    discount: 10,
    posted: ['14.59', '14.58'],
  },
  {
    country: 'Vietnam',
    currency: 'VND',
    chart: undefined,
    rate: 10,
    unit: 100000,
    discount: 20000,
    posted: ['19091.00', '19091.00'],
  },
];

for (const c of COUNTRIES) {
  const fyo = getTestFyo();
  let tax = '';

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
  const stored = async (name: string) =>
    (await fyo.doc.getDoc(ModelNameEnum.SalesInvoice, name, {
      skipDocumentCache: true,
    })) as Invoice;

  test(`${c.country}: setup`, async (t) => {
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
    const income = (await leaf({ rootType: 'Income' })).find(
      (n) => !/discount|round|521|chiết khấu/i.test(n)
    )!;
    const expense = (await leaf({ rootType: 'Expense' }))[0];
    await fyo.doc
      .getNewDoc(ModelNameEnum.Item, {
        name: A,
        rate: fyo.pesa(c.unit),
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
    if (c.country === 'Singapore') tax = 'SR';
    else {
      const taxAccounts = await leaf({ accountType: 'Tax' });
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
    t.end();
  });

  const printed = async (name: string) => {
    const m = await printModel(fyo, 'SalesInvoice', name);
    const tax = m.taxes.reduce((a, r) => a.add(r.amount), fyo.pesa(0));
    return { totals: m.totals!, tax };
  };

  /** net + tax ± discount = total, as printed (a note's discount is printed positive). */
  const addsUp = (
    t: Test,
    p: Awaited<ReturnType<typeof printed>>,
    sign: 1 | -1,
    msg: string
  ) => {
    const sum = fyo
      .pesa(p.totals.netTotal)
      .add(p.tax)
      .add(fyo.pesa(p.totals.discount ?? 0).mul(sign));
    t.equal(
      sum.float.toFixed(2),
      fyo.pesa(p.totals.grandTotal).float.toFixed(2),
      `${msg}: net + tax ${sign > 0 ? '+' : '−'} discount = total`
    );
  };

  test(`${c.country}: a note after tax with line discounts prints the discount it posts (was the field as entered)`, async (t) => {
    const doc = fyo.doc.getNewDoc(ModelNameEnum.SalesInvoice, {
      party: CUSTOMER,
      date: DATE,
      discountAfterTax: true,
      setDiscountAmount: true,
      discountAmount: fyo.pesa(c.discount),
      items: [
        {
          item: A,
          rate: fyo.pesa(c.unit),
          quantity: 2,
          tax,
          itemDiscountPercent: 10,
        },
      ],
    } as DocValueMap) as Invoice;
    await doc.runFormulas();
    await doc.sync();
    await doc.submit();
    const sale = await printed(doc.name!);
    t.equal(
      sale.totals.discount,
      fyo.pesa(c.posted[0]).add(fyo.pesa(c.posted[1])).float.toFixed(2),
      'the sale prints every discount it posts, what its two notes take back'
    );
    addsUp(t, sale, -1, 'the sale');

    for (const half of [true, false]) {
      const label = half ? 'the half note' : 'the completing note';
      const n = withReturnReason(
        (await (await stored(doc.name!)).getReturnDoc())!
      );
      n.date = DATE;
      if (half) for (const item of n.items ?? []) item.quantity = -1;
      await n.runFormulas();
      await n.sync();
      const draft = await printed(n.name!);
      await n.submit();
      const rows = await ledger(n.name!);
      const discountRow = fyo.pesa(rows[discountAccount()] ?? 0).abs();
      t.equal(
        discountRow.float.toFixed(2),
        c.posted[half ? 0 : 1],
        `${label} posts Discounts ${c.posted[half ? 0 : 1]}`
      );
      const posted = await printed(n.name!);
      t.equal(
        posted.totals.discount,
        discountRow.float.toFixed(2),
        `${label} prints the discount it posts (fail-before: ${
          half ? c.discount / 2 : c.discount
        })`
      );
      t.equal(
        draft.totals.discount,
        posted.totals.discount,
        `${label}: the draft printed what it posted`
      );
      addsUp(t, posted, 1, label);
    }
    t.end();
  });

  closeTestFyo(fyo, `${__filename}-${c.country}`);
}
