/**
 * #167 piece 2 (task tb1): a posted invoice reads the discounting it posted
 * with, as its stored totals tell (Invoice.loadPostedDiscounting, on every
 * load), not today's setting. Before, a company that switched discounting
 * off after posting discounted invoices saw them read as undiscounted: the
 * filed reports' taxable figures overstated (US, IN) or split between the
 * wrong rates (VN), their postings rebuilt with the discount in Round Off,
 * and a payment on a template that moves its tax when paid (`payment_account`)
 * moved the tax on the undiscounted amount.
 *
 * Per country, September: sales with a line discount, an invoice discount
 * and both, before and after tax; a bill with both; a sale on a
 * tax-on-payment template; a sale with none. Read with discounting on, then
 * switched off: every reader reads as before, each posting rebuilds as its
 * ledger, each report gives what it gave with discounting on, and a payment
 * made after the switch moves the tax its invoice posted. Synthetic
 * companies; the figures are the lead's plan rows (team/task/tb1).
 */
import type { DocValueMap } from 'fyo/core/types';
import type { Fyo } from 'fyo';
import { postingOf } from 'agent-tools/postingPreview';
import { printModel } from 'agent-tools/print/printModel';
import { gstF5ReturnOf } from 'agent-tools/tools/sgGstF5';
import type { Invoice } from 'models/baseModels/Invoice/Invoice';
import { ModelNameEnum } from 'models/types';
import { getGstRegister } from 'reports/in/gstRegister';
import { getSalesTaxLiability } from 'reports/us/salesTaxLiability';
import { getVatInvoiceList } from 'reports/vn/vatInvoiceList';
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

const SI = ModelNameEnum.SalesInvoice;
const PI = ModelNameEnum.PurchaseInvoice;
const CUSTOMER = 'Sample Buyer (synthetic)';
const SUPPLIER = 'Sample Supplier (synthetic)';
const A = 'Sample Item A (synthetic)';
const B = 'Sample Item B (synthetic)';
const SUSPENSE = 'Tax Suspense (synthetic)';

type Case = {
  key: string;
  schema: string;
  after: boolean;
  /** item, template kind, quantity, rate, line discount % */
  lines: [string, 'STD' | 'ZERO' | 'CASH' | 'BILL', number, number, number][];
  inv: Record<string, unknown>;
};

const CASES: Case[] = [];
for (const after of [false, true]) {
  const tag = after ? 'after' : 'before';
  CASES.push(
    {
      key: `line % ${tag} tax`,
      schema: SI,
      after,
      lines: [
        [A, 'STD', 2, 100, 10],
        [B, 'ZERO', 2, 100, 0],
      ],
      inv: {},
    },
    {
      key: `invoice amount ${tag} tax`,
      schema: SI,
      after,
      lines: [
        [A, 'STD', 2, 100, 0],
        [B, 'ZERO', 2, 100, 0],
      ],
      inv: { setDiscountAmount: true, discountAmount: 10 },
    },
    {
      key: `line and invoice % ${tag} tax`,
      schema: SI,
      after,
      lines: [
        [A, 'STD', 3, 33.33, 5],
        [B, 'ZERO', 2, 100, 10],
      ],
      inv: { discountPercent: 10 },
    },
    {
      key: `bill, line and invoice ${tag} tax`,
      schema: PI,
      after,
      lines: [
        [A, 'BILL', 2, 100, 10],
        [B, 'BILL', 1, 50, 0],
      ],
      inv: { setDiscountAmount: true, discountAmount: 7 },
    },
    {
      key: `tax moved when paid ${tag} tax`,
      schema: SI,
      after,
      lines: [[A, 'CASH', 2, 100, 10]],
      inv: { setDiscountAmount: true, discountAmount: 10 },
    }
  );
}
CASES.push({
  key: 'no discount',
  schema: SI,
  after: false,
  lines: [[A, 'STD', 2, 100, 0]],
  inv: {},
});

type Country = {
  country: string;
  currency: string;
  chart?: string;
  std: number;
  /** Per unit of the figures above (VND: thousands). */
  k: number;
  /** The report's figures with discounting on, then off. */
  report(fyo: Fyo): Promise<unknown>;
  /** Its rows that moved on master (plan-piece2.md), as posted. */
  rows(report: Any): unknown;
  want: unknown;
  /** What the tax-moved-when-paid sale posted, before and after tax. */
  paid: [number, number];
};

const SEPT = { fromDate: '2026-09-01', toDate: '2026-09-30' };

const COUNTRIES: Country[] = [
  {
    country: 'United States',
    currency: 'USD',
    chart: 'Standard Chart of Accounts',
    std: 8.25,
    k: 1,
    report: (fyo) => getSalesTaxLiability(fyo, SEPT as Any),
    rows: (r) =>
      r.jurisdictions.map((j: Any) => [
        j.account,
        j.rate,
        j.taxableSales,
        j.tax,
      ]),
    // Master, discounting off: 1,200.00, 1,199.98 and 400.00 taxable.
    want: [
      ['Sales Tax Payable (synthetic)', 0, '1112.59', '0.00'],
      ['Sales Tax Payable (synthetic)', 8.25, '1120.33', '92.42'],
      [SUSPENSE, 8.25, '340.76', '28.12'],
    ],
    // Master: 16.50 each.
    paid: [14.03, 14.09],
  },
  {
    country: 'Vietnam',
    currency: 'VND',
    chart: 'Vietnam - Hệ thống tài khoản TT133',
    std: 10,
    k: 1000,
    report: async (fyo) => ({
      sales: await getVatInvoiceList(fyo, { ...SEPT, kind: 'sales' } as Any),
      purchase: await getVatInvoiceList(fyo, {
        ...SEPT,
        kind: 'purchase',
      } as Any),
    }),
    rows: (r) =>
      [...r.sales.byRate, ...r.purchase.byRate].map((x: Any) => [
        x.rate,
        x.net,
        x.vat,
      ]),
    // Master, discounting off: 1,134,400 at 10% and 1,098,594 at 0%.
    want: [
      // Probe Std, a company's own template at 10%: at its rate (issue 289).
      // So is Probe Cash, whose VAT waits for the payment (issue 296): its
      // 375,000 is 340,909 and 34,091.
      ['10', '1461278', '146128'],
      ['Probe Zero', '1112625', '0'],
      ['Probe In', '446636', '44664'],
    ],
    // Master: 20,000 each.
    paid: [17000, 17091],
  },
  {
    country: 'India',
    currency: 'INR',
    std: 18,
    k: 1,
    report: async (fyo) => ({
      sales: await getGstRegister(fyo, { ...SEPT, kind: 'sales' } as Any),
      purchase: await getGstRegister(fyo, {
        ...SEPT,
        kind: 'purchase',
      } as Any),
    }),
    rows: (r) =>
      [r.sales.total, r.purchase.total].map((x: Any) => [
        x.taxableValue,
        x.afterTaxAdjustment,
      ]),
    // Master, discounting off: 2,799.98 / -225.10 and 500.00 / -52.93.
    want: [
      ['2574.90', '-0.02'],
      ['447.07', '0.00'],
    ],
    // Master: 36.00 each.
    paid: [30.6, 30.88],
  },
  {
    country: 'Singapore',
    currency: 'SGD',
    chart: 'Singapore - Chart of Accounts',
    std: 9,
    k: 1,
    report: (fyo) =>
      gstF5ReturnOf(
        { fyo } as Any,
        { period: '2026-Q3' } as Any,
        { today: '2026-12-15' } as Any
      ),
    // The F5 read posted invoices as posted already (sgGstF5 asPosted).
    rows: (r) => r,
    want: null,
    // Master: 18.00 each.
    paid: [15.3, 15.37],
  },
];

for (const c of COUNTRIES) {
  const fyo = getTestFyo();
  const names: Record<string, string> = {};
  let std = 'SR';
  let bill = 'TX';
  let zero = 'ZR';
  let cash = '';
  let receivable = '';
  let payable = '';
  let bank = '';

  const leaf = async (filters: Record<string, unknown>) =>
    (
      (await fyo.db.getAllRaw('Account', {
        fields: ['name'],
        filters: { ...filters, isGroup: false },
        orderBy: 'name',
        order: 'asc',
      })) as { name: string }[]
    ).map((r) => r.name);

  const settings = async (values: DocValueMap) =>
    (await fyo.doc.getDoc(ModelNameEnum.AccountingSettings)).setAndSync(values);

  const ledger = async (name: string) => {
    const rows = (await fyo.db.getAllRaw(ModelNameEnum.AccountingLedgerEntry, {
      fields: ['account', 'debit', 'credit'],
      filters: { referenceName: name, reverted: false },
    })) as { account: string; debit: string; credit: string }[];
    const out: Record<string, number> = {};
    for (const r of rows)
      out[r.account] = fyo
        .pesa(out[r.account] ?? 0)
        .add(fyo.pesa(r.debit).sub(r.credit)).float;
    return out;
  };

  const preview = async (doc: Invoice) => {
    const out: Record<string, number> = {};
    for (const l of await postingOf(doc))
      out[l.account] = fyo
        .pesa(out[l.account] ?? 0)
        .add(fyo.pesa(String(l.debit)).sub(fyo.pesa(String(l.credit)))).float;
    return out;
  };

  const fresh = async (schema: string, name: string) =>
    (await fyo.doc.getDoc(schema, name, {
      skipDocumentCache: true,
    })) as Invoice;

  const money = (m: Any) => (m?.float ?? 0).toFixed(2);

  /** A posted document as a report or print reads it: a fresh load. */
  const readers = async (schema: string, name: string) => {
    const read: Record<string, unknown> = {};
    let d = await fresh(schema, name);
    read.discounts = [
      money(d.getTotalDiscount()),
      money(d.getInvoiceDiscountAmount()),
      ...(d.items ?? []).map((i) => money(d.getDiscountAmount(i))),
    ];
    d = await fresh(schema, name);
    read.taxItems = (await d.getTaxItems()).map(
      (x) => `${money(x.taxAmount)}@${x.details.rate}`
    );
    d = await fresh(schema, name);
    await d.loadTaxBase();
    const posted = d.getPostedLineAmounts();
    read.postedLines = [
      ...posted.lines.map(money),
      money(posted.discount),
      money(d.getCarvedTotalDiscount()),
    ];
    d = await fresh(schema, name);
    const way = await d.storedTaxBaseWay();
    read.bases = [way, ...d.basesOf(await d.computeTaxBase(way)).map(money)];
    read.posting = await preview(await fresh(schema, name));
    const print = await printModel(fyo, schema as Any, name);
    read.print = [print.totals, print.taxes];
    return read;
  };

  test(`${c.country}: discounted sales and a bill posted with discounting on`, async (t) => {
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
    for (const [name, role] of [
      [CUSTOMER, 'Customer'],
      [SUPPLIER, 'Supplier'],
    ])
      await fyo.doc.getNewDoc(ModelNameEnum.Party, { name, role }).sync();
    const income = (await leaf({ rootType: 'Income' })).find(
      (n) => !/discount|round|521|chiết khấu/i.test(n)
    )!;
    const expense = (await leaf({ rootType: 'Expense' }))[0];
    receivable = (await leaf({ accountType: 'Receivable' }))[0];
    payable = (await leaf({ accountType: 'Payable' }))[0];
    bank = (await leaf({ accountType: 'Bank' }))[0];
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
    await settings({
      enableDiscounting: true,
      ...(c.country === 'Singapore'
        ? { gstRegistrationNumber: 'M91234567X' }
        : {}),
    } as DocValueMap);

    const liability = (
      (await fyo.db.getAllRaw('Account', {
        fields: ['name'],
        filters: { rootType: 'Liability', isGroup: true },
        orderBy: 'name',
        order: 'asc',
      })) as { name: string }[]
    )[0].name;
    let taxAccounts = await leaf({ accountType: 'Tax' });
    if (!taxAccounts.length) {
      await fyo.doc
        .getNewDoc('Account', {
          name: 'Sales Tax Payable (synthetic)',
          parentAccount: liability,
          rootType: 'Liability',
          accountType: 'Tax',
          isGroup: false,
        } as DocValueMap)
        .sync();
      taxAccounts = ['Sales Tax Payable (synthetic)'];
    }
    const output =
      taxAccounts.find((n) => /33311|output|payable|igst|sales tax/i.test(n)) ??
      taxAccounts[0];
    if (c.country !== 'Singapore') {
      std = 'Probe Std';
      zero = 'Probe Zero';
      for (const [name, rate] of [
        [std, c.std],
        [zero, 0],
      ] as const)
        await fyo.doc
          .getNewDoc('Tax', {
            name,
            details: [{ account: output, rate }],
          } as DocValueMap)
          .sync();
      bill = std;
      // Vietnam: a bill's VAT is on 1331.
      if (c.country === 'Vietnam') {
        bill = 'Probe In';
        await fyo.doc
          .getNewDoc('Tax', {
            name: bill,
            details: [
              {
                account: taxAccounts.find((n) => /^1331/.test(n)),
                rate: c.std,
              },
            ],
          } as DocValueMap)
          .sync();
      }
    }
    await fyo.doc
      .getNewDoc('Account', {
        name: SUSPENSE,
        parentAccount: liability,
        rootType: 'Liability',
        accountType: 'Tax',
        isGroup: false,
      } as DocValueMap)
      .sync();
    cash = 'Probe Cash';
    await fyo.doc
      .getNewDoc('Tax', {
        name: cash,
        details: [{ account: SUSPENSE, payment_account: output, rate: c.std }],
      } as DocValueMap)
      .sync();
    if (!fyo.singles.AccountingSettings!.discountAccount) {
      const account =
        (await leaf({ rootType: 'Income' })).find((n) =>
          /521|discount|chiết khấu/i.test(n)
        ) ?? expense;
      await settings({ discountAccount: account } as DocValueMap);
    }

    for (const kase of CASES) {
      // Singapore: a bill's code is TX (SR is for sales).
      const template = {
        STD: std,
        ZERO: zero,
        CASH: cash,
        BILL: bill,
      };
      const doc = fyo.doc.getNewDoc(kase.schema, {
        party: kase.schema === SI ? CUSTOMER : SUPPLIER,
        account: kase.schema === SI ? receivable : payable,
        date: parseCalendarDate('2026-09-15'),
        discountAfterTax: kase.after,
        ...Object.fromEntries(
          Object.entries(kase.inv).map(([k, v]) => [
            k,
            k === 'discountAmount' ? fyo.pesa((v as number) * c.k) : v,
          ])
        ),
        items: kase.lines.map(([item, kind, quantity, rate, percent]) => ({
          item,
          tax: template[kind],
          quantity,
          rate: fyo.pesa(rate * c.k),
          itemDiscountPercent: percent,
        })),
      } as DocValueMap) as Invoice;
      await doc.runFormulas();
      await doc.sync();
      await doc.submit();
      names[kase.key] = doc.name!;
    }
    t.equal(Object.keys(names).length, CASES.length, 'all posted');
    t.end();
  });

  test(`${c.country}: discounting switched off: every posted document still reads as posted (fail-before: master read them undiscounted)`, async (t) => {
    const on: Record<string, unknown> = {};
    for (const kase of CASES)
      on[kase.key] = await readers(kase.schema, names[kase.key]);
    const reportOn = await c.report(fyo);
    await settings({ enableDiscounting: false } as DocValueMap);

    for (const kase of CASES) {
      const name = names[kase.key];
      const off = await readers(kase.schema, name);
      t.deepEqual(off, on[kase.key], `${kase.key}: read as with it on`);
      t.deepEqual(
        off.posting,
        await ledger(name),
        `${kase.key}: its posting rebuilds as its ledger (no Round Off)`
      );
    }
    const reportOff = await c.report(fyo);
    t.deepEqual(
      c.rows(reportOff),
      c.rows(reportOn),
      'the report gives what it gave with discounting on'
    );
    if (c.want !== null)
      t.deepEqual(c.rows(reportOff), c.want, 'its rows, as posted');
    t.end();
  });

  test(`${c.country}: a payment after the switch moves the tax its invoice posted (fail-before: master moved the undiscounted tax)`, async (t) => {
    for (const [i, after] of [false, true].entries()) {
      const name =
        names[`tax moved when paid ${after ? 'after' : 'before'} tax`];
      const posted = (await ledger(name))[SUSPENSE];
      t.equal(-posted, c.paid[i], `the invoice posted ${c.paid[i]}`);
      const pay = (await (await fresh(SI, name)).getPayment())!;
      pay.paymentAccount = bank;
      pay.date = parseCalendarDate('2026-09-28');
      await pay.runFormulas();
      await pay.sync();
      await pay.submit();
      const moved = await ledger(pay.name!);
      t.equal(moved[SUSPENSE], c.paid[i], `its payment moves ${c.paid[i]}`);
      t.equal(
        fyo.pesa(posted).add(moved[SUSPENSE]).float,
        0,
        'the suspense account clears'
      );
    }
    t.end();
  });

  test(`${c.country}: drafted with a discount, posted after the switch: it reads as posted, without it, whatever the setting says later`, async (t) => {
    await settings({ enableDiscounting: true } as DocValueMap);
    const doc = fyo.doc.getNewDoc(SI, {
      party: CUSTOMER,
      account: receivable,
      date: parseCalendarDate('2026-09-16'),
      setDiscountAmount: true,
      discountAmount: fyo.pesa(5 * c.k),
      items: [
        {
          item: A,
          tax: std,
          quantity: 2,
          rate: fyo.pesa(100 * c.k),
          itemDiscountPercent: 10,
        },
      ],
    } as DocValueMap) as Invoice;
    await doc.runFormulas();
    await doc.sync();
    await settings({ enableDiscounting: false } as DocValueMap);
    await doc.runFormulas();
    await doc.sync();
    await doc.submit();
    t.equal(doc.netTotal!.float, 200 * c.k, 'posted undiscounted');
    t.equal(
      (await printModel(fyo, SI, doc.name!)).totals?.discount,
      null,
      'its print shows no discount (sg Q4 C: was 0.00)'
    );
    for (const setting of [false, true]) {
      await settings({ enableDiscounting: setting } as DocValueMap);
      const stored = await fresh(SI, doc.name!);
      t.equal(
        stored.enableDiscounting,
        false,
        `setting ${setting ? 'on' : 'off'}: its stored totals tell off`
      );
      t.equal(
        stored.getDiscountAmount(stored.items![0]).float,
        0,
        'no line discount, as posted'
      );
      t.deepEqual(
        await preview(await fresh(SI, doc.name!)),
        await ledger(doc.name!),
        'its posting rebuilds as its ledger'
      );
    }
    await settings({ enableDiscounting: false } as DocValueMap);
    t.end();
  });

  // Verifier v5 follow-up 1: the stored-totals reading is for a posted
  // document only. While one is being submitted (keepsStoredAmounts is
  // submitted && !_submitting) it posts by today's setting, as its preview.
  test(`${c.country}: a draft saved with a discount, submitted straight from its row after the switch (no save first): it posts as its preview, without the discount`, async (t) => {
    await settings({ enableDiscounting: true } as DocValueMap);
    const draft = fyo.doc.getNewDoc(SI, {
      party: CUSTOMER,
      account: receivable,
      date: parseCalendarDate('2026-09-16'),
      setDiscountAmount: true,
      discountAmount: fyo.pesa(5 * c.k),
      items: [
        {
          item: A,
          tax: std,
          quantity: 2,
          rate: fyo.pesa(100 * c.k),
          itemDiscountPercent: 10,
        },
      ],
    } as DocValueMap) as Invoice;
    await draft.runFormulas();
    await draft.sync();
    await settings({ enableDiscounting: false } as DocValueMap);
    const projected = await fresh(SI, draft.name!);
    await projected.runFormulas();
    const expected = await preview(projected);
    t.notOk(
      Object.keys(expected).some((a) => /discount|chiết khấu|521/i.test(a)),
      'its preview carries no discount row'
    );
    const row = await fresh(SI, draft.name!);
    await row.submit();
    t.deepEqual(
      await ledger(draft.name!),
      expected,
      'it posts its preview (not the discount its row was saved with)'
    );
    t.equal(
      (await fresh(SI, draft.name!)).netTotal!.float,
      200 * c.k,
      'stored undiscounted'
    );
    t.end();
  });

  test(`${c.country}: totals that tell neither way (as data from before minor-unit rounding can): read with discounting on, as the sg lane's asPosted`, async (t) => {
    await settings({ enableDiscounting: true } as DocValueMap);
    const doc = fyo.doc.getNewDoc(SI, {
      party: CUSTOMER,
      account: receivable,
      date: parseCalendarDate('2026-09-17'),
      items: [
        {
          item: A,
          tax: std,
          quantity: 2,
          rate: fyo.pesa(100 * c.k),
          itemDiscountPercent: 10,
        },
      ],
    } as DocValueMap) as Invoice;
    await doc.runFormulas();
    await doc.sync();
    await doc.submit();
    await settings({ enableDiscounting: false } as DocValueMap);
    // Its stored grand total a minor unit off both readings, written as old
    // data is (a new `modified`: nothing read before stands for it). Old
    // data has no stored discounting either (task pd1), and isn't read from
    // its ledger here.
    await fyo.db.update(SI, {
      name: doc.name!,
      grandTotal: doc.grandTotal!.add(c.k === 1 ? 0.01 : 1),
      modified: new Date(Date.now() + 1000),
      postedDiscounting: null,
    } as DocValueMap);
    const stored = await fresh(SI, doc.name!);
    // The caches of what stored totals tell are kept per company and per
    // write, to the millisecond: two test companies' SINV-1001 written in
    // the same second once shared an answer (a till spec's sale posted its
    // discount to Round Off).
    const key = stored.storedStateKey();
    t.ok(
      !!fyo.store.instanceId && key.startsWith(`${fyo.store.instanceId}|`),
      'its cache key names the company'
    );
    t.ok(
      key.endsWith(`|${(stored.modified as Date).toISOString()}`),
      'and when it was written, to the millisecond'
    );
    t.equal(
      await stored.postedWithDiscounting(),
      undefined,
      'its totals tell neither way'
    );
    t.equal(stored.enableDiscounting, true, 'read with discounting on');
    t.equal(
      stored.getDiscountAmount(stored.items![0]).float,
      20 * c.k,
      'its line discount as entered'
    );
    t.end();
  });

  closeTestFyo(fyo, `${__filename}-${c.country}`);
}
