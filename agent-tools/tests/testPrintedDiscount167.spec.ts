/**
 * Task pr1 (Refs #167): a printed invoice, bill or note shows every discount
 * it posts, so its net, discount and tax add up to its total.
 *
 * The print's Discount row was the invoice's `discountAmount` field, its own
 * fixed amount: a line's discount, or any percentage, printed no row (or
 * only the fixed part), before tax as well as after. Fail-before (master
 * b8baa4dd): every shape below but the last two.
 *
 * Per country (Singapore 9%, Vietnam 10%, United States 8%, India 18%), for
 * a sale and a bill of 2 × 100.00, before and after tax, as a draft and
 * posted, in seven shapes:
 * - the row is what the LEDGER gave away (read here on its own: what the
 *   line's account and the discount account moved, against the net total;
 *   Vietnam nets a discount before tax into the line's account);
 * - net − discount + tax = total, as printed;
 * - the line says its percentage, or its amount per unit.
 * Then notes (a positive number; one that debits a discount back prints a
 * minus), discounting off (no row and no line note), and the PDF's words.
 *
 * All names and figures are made up (shared rule 9).
 */
import type { DocValueMap } from 'fyo/core/types';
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
import { getPdfEngine } from '../print/pdfEngine';
import { printModel, PrintModel } from '../print/printModel';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;

const CUSTOMER = 'Sample Buyer (synthetic)';
const SUPPLIER = 'Sample Supplier (synthetic)';
const ITEM = 'Sample Item (synthetic)';
const DATE = parseCalendarDate('2026-09-15');
const SI = 'SalesInvoice';
const PI = 'PurchaseInvoice';

const COUNTRIES = [
  {
    country: 'Singapore',
    currency: 'SGD',
    chart: 'Singapore - Chart of Accounts',
    rate: 9,
  },
  { country: 'Vietnam', currency: 'VND', chart: undefined, rate: 10 },
  { country: 'United States', currency: 'USD', chart: undefined, rate: 8 },
  { country: 'India', currency: 'INR', chart: undefined, rate: 18 },
];

type Shape = {
  label: string;
  line?: { percent?: number; amount?: number };
  invoice?: { percent?: number; amount?: number };
};
const SHAPES: Shape[] = [
  { label: 'a line at 10%', line: { percent: 10 } },
  { label: 'a line at 7.00 per unit', line: { amount: 7 } },
  { label: 'the invoice at 5%', invoice: { percent: 5 } },
  {
    label: 'a line at 10% and 10.00 off the invoice',
    line: { percent: 10 },
    invoice: { amount: 10 },
  },
  {
    label: 'a line at 7.00 per unit and the invoice at 5%',
    line: { amount: 7 },
    invoice: { percent: 5 },
  },
  { label: '10.00 off the invoice', invoice: { amount: 10 } },
  { label: 'no discount' },
];

/** What Singapore's bill and sale post, after tax (the issue's figures). */
const SG_AFTER = [null, null, null, '29.17', null, null, null];

for (const c of COUNTRIES) {
  const fyo = getTestFyo();
  const money = (v: unknown) => fyo.pesa((v ?? 0) as string | number);
  const two = (v: unknown) => money(v).float.toFixed(2);
  let salesTax = '';
  let purchaseTax = '';

  const leaf = async (filters: Record<string, unknown>) =>
    (
      (await fyo.db.getAllRaw('Account', {
        fields: ['name'],
        filters: { ...filters, isGroup: false },
        orderBy: 'name',
        order: 'asc',
      })) as { name: string }[]
    ).map((r) => r.name);

  const stored = async (schema: string, name: string) =>
    (await fyo.doc.getDoc(schema, name, {
      skipDocumentCache: true,
    })) as Invoice;

  /** What the ledger gave away: net total less what reached its accounts. */
  const givenAway = async (doc: Invoice) => {
    const own = new Set([
      ...(doc.items ?? []).map((i) => i.account as string),
      doc.discountAccount ||
        (fyo.singles.AccountingSettings!.discountAccount as string),
    ]);
    const rows = (await fyo.db.getAllRaw(ModelNameEnum.AccountingLedgerEntry, {
      fields: ['account', 'debit', 'credit'],
      filters: { referenceName: doc.name!, reverted: false },
    })) as Record<string, string>[];
    let reached = money(0);
    for (const r of rows)
      if (own.has(r.account))
        reached = reached.add(money(r.debit).sub(money(r.credit)));
    return money(doc.netTotal!.abs().float).sub(reached.abs()).float.toFixed(2);
  };

  const draft = async (schema: string, after: boolean, s: Shape) => {
    const doc = fyo.doc.getNewDoc(schema, {
      party: schema === SI ? CUSTOMER : SUPPLIER,
      date: DATE,
      discountAfterTax: after,
      ...(s.invoice?.percent ? { discountPercent: s.invoice.percent } : {}),
      ...(s.invoice?.amount
        ? { setDiscountAmount: true, discountAmount: money(s.invoice.amount) }
        : {}),
      items: [
        {
          item: ITEM,
          rate: money(100),
          quantity: 2,
          tax: schema === SI ? salesTax : purchaseTax,
          ...(s.line?.percent ? { itemDiscountPercent: s.line.percent } : {}),
          ...(s.line?.amount
            ? {
                setItemDiscountAmount: true,
                itemDiscountAmount: money(s.line.amount),
              }
            : {}),
        },
      ],
    } as DocValueMap) as Invoice;
    await doc.runFormulas();
    await doc.sync();
    return doc;
  };

  /** net + tax ∓ discount = total, as printed (a note's adds back). */
  const addsUp = (t: Test, m: PrintModel, msg: string, note = false) => {
    const discount = money(m.totals!.discount);
    const sum = m.taxes
      .reduce((a, r) => a.add(money(r.amount)), money(m.totals!.netTotal))
      .add(note ? discount : discount.neg());
    t.equal(two(sum.float), two(m.totals!.grandTotal), `${msg}: adds up`);
  };

  const setDiscounting = async (on: boolean) => {
    const s = await fyo.doc.getDoc(ModelNameEnum.AccountingSettings);
    await s.setAndSync({ enableDiscounting: on } as DocValueMap);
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
    for (const [name, role] of [
      [CUSTOMER, 'Customer'],
      [SUPPLIER, 'Supplier'],
    ])
      await fyo.doc.getNewDoc(ModelNameEnum.Party, { name, role }).sync();
    const isDiscount = (n: string) => /discount|521|chiết khấu/i.test(n);
    const income = await leaf({ rootType: 'Income' });
    const expense = (await leaf({ rootType: 'Expense' })).filter(
      (n) => !isDiscount(n)
    );
    await fyo.doc
      .getNewDoc(ModelNameEnum.Item, {
        name: ITEM,
        rate: money(100),
        for: 'Both',
        itemType: 'Service',
        incomeAccount: income.find((n) => !isDiscount(n) && !/round/i.test(n)),
        expenseAccount: expense[0],
      })
      .sync();
    await setDiscounting(true);
    const s = await fyo.doc.getDoc(ModelNameEnum.AccountingSettings);
    if (c.country === 'Singapore')
      await s.setAndSync('gstRegistrationNumber', 'M91234567X');
    if (!s.discountAccount)
      await s.setAndSync(
        'discountAccount',
        income.find(isDiscount) ?? expense[1]
      );
    const taxes = await leaf({ accountType: 'Tax' });
    const template = async (name: string, account: RegExp) => {
      await fyo.doc
        .getNewDoc('Tax', {
          name,
          details: [
            {
              account: taxes.find((n) => account.test(n)) ?? taxes[0],
              rate: c.rate,
            },
          ],
        } as DocValueMap)
        .sync();
      return name;
    };
    if (c.country === 'India') salesTax = purchaseTax = 'GST-18';
    else {
      salesTax =
        c.country === 'Singapore'
          ? 'SR'
          : await template('Sample Output', /33311|output/i);
      purchaseTax = await template('Sample Input', /1331|input/i);
    }
    t.ok(fyo.singles.AccountingSettings!.discountAccount, 'discount account');
    t.end();
  });

  for (const schema of [SI, PI] as const)
    for (const after of [false, true])
      test(`${c.country}, ${schema}, ${
        after ? 'after' : 'before'
      } tax: the print's discount is what the ledger gave away`, async (t) => {
        for (const [i, s] of SHAPES.entries()) {
          const doc = await draft(schema, after, s);
          const asDraft = await printModel(fyo, schema, doc.name!);
          await doc.submit();
          const m = await printModel(fyo, schema, doc.name!);
          const gave = await givenAway(await stored(schema, doc.name!));
          t.equal(
            two(m.totals!.discount),
            gave,
            `${s.label}: prints ${gave}, as the ledger gave away`
          );
          t.equal(
            m.totals!.discount === null,
            gave === '0.00',
            `${s.label}: a row only for a discount`
          );
          if (c.country === 'Singapore' && after && SG_AFTER[i])
            t.equal(m.totals!.discount, SG_AFTER[i], 'the issue’s 29.17');
          addsUp(t, m, s.label);
          t.deepEqual(
            [asDraft.totals!.discount, asDraft.totals!.grandTotal],
            [m.totals!.discount, m.totals!.grandTotal],
            `${s.label}: the draft printed what it posted`
          );
          t.deepEqual(
            [m.lines[0].discountPercent ?? null, m.lines[0].discount],
            [
              s.line?.percent ?? null,
              s.line?.amount ? two(s.line.amount) : null,
            ],
            `${s.label}: the line says its own`
          );
        }
        t.end();
      });

  test(`${c.country}: a half note and the rest, each printed as posted, a positive number`, async (t) => {
    for (const after of [false, true]) {
      const doc = await draft(SI, after, SHAPES[0]);
      await doc.submit();
      for (const half of [true, false]) {
        const n = withReturnReason(
          (await (await stored(SI, doc.name!)).getReturnDoc())!
        );
        n.date = DATE;
        if (half) for (const item of n.items ?? []) item.quantity = -1;
        await n.runFormulas();
        await n.sync();
        await n.submit();
        const m = await printModel(fyo, SI, n.name!);
        const label = `${after ? 'after' : 'before'} tax, ${
          half ? 'half' : 'the rest'
        }`;
        t.equal(
          m.totals!.discount,
          await givenAway(await stored(SI, n.name!)),
          `${label}: prints ${String(m.totals!.discount)}, as posted`
        );
        t.ok(Number(m.totals!.discount) > 0, `${label}: positive`);
        addsUp(t, m, label, true);
      }
    }
    t.end();
  });

  test(`${c.country}: with discounting off, no row and no line note; one posted with it on keeps both`, async (t) => {
    const was = await draft(SI, false, SHAPES[1]);
    await was.submit();
    await setDiscounting(false);
    for (const s of [SHAPES[0], SHAPES[1]]) {
      const doc = await draft(SI, false, s);
      const m = await printModel(fyo, SI, doc.name!);
      t.deepEqual(
        [m.totals!.discount, m.lines[0].discount, m.lines[0].discountPercent],
        [null, null, undefined],
        `${s.label}: nothing came off, and nothing says it did`
      );
      addsUp(t, m, s.label);
    }
    const kept = await printModel(fyo, SI, was.name!);
    t.deepEqual(
      [kept.totals!.discount, kept.lines[0].discount],
      ['14.00', '7.00'],
      'the posted one'
    );
    await setDiscounting(true);
    t.end();
  });

  test(`${c.country}: the PDF says it, in words`, async (t) => {
    const texts = async (
      schema: typeof SI | typeof PI,
      name: string,
      language: 'en' | 'vi' | 'pl'
    ) => {
      const r = await getPdfEngine().render(
        await printModel(fyo, schema, name, 'name', language),
        { fontDirs: [] }
      );
      return r.texts;
    };
    const doc = await draft(PI, true, {
      label: '',
      line: { percent: 12.5 },
      invoice: { amount: 10 },
    });
    const total = (await printModel(fyo, PI, doc.name!)).totals!.discount!;
    t.ok(Number(total) > 10, `the whole discount, ${total}`);
    const en = await texts(PI, doc.name!, 'en');
    t.ok(
      en.some((x) => /^Discount 12[.,]5%$/.test(x)),
      'under the line: "Discount 12.5%"'
    );
    t.ok(en.includes('Discount'), 'the Discount row');
    t.ok(
      (await texts(PI, doc.name!, 'vi')).some((x) =>
        /^Chiết khấu 12[.,]5%$/.test(x)
      ),
      'in Vietnamese'
    );
    t.ok(
      (await texts(PI, doc.name!, 'pl')).some((x) =>
        /^Rabat 12[.,]5%$/.test(x)
      ),
      'in Polish'
    );
    t.end();
  });

  if (c.country === 'India')
    test('India: a completing note that debits a discount back prints a minus, and adds up', async (t) => {
      const doc = fyo.doc.getNewDoc(SI, {
        party: CUSTOMER,
        date: DATE,
        discountAfterTax: true,
        items: [
          {
            item: ITEM,
            rate: money(43.7),
            quantity: 3,
            tax: 'GST-18',
            setItemDiscountAmount: true,
            itemDiscountAmount: money(5),
          },
          { item: ITEM, rate: money(43.7), quantity: 2, tax: 'GST-18' },
        ],
      } as DocValueMap) as Invoice;
      await doc.runFormulas();
      await doc.sync();
      await doc.submit();
      const printed: (string | null)[] = [];
      for (const first of [true, false]) {
        const n = withReturnReason(
          (await (await stored(SI, doc.name!)).getReturnDoc())!
        );
        n.date = DATE;
        if (first) {
          n.items = [n.items![0]];
          n.items[0].quantity = -3;
        }
        await n.runFormulas();
        await n.sync();
        await n.submit();
        const m = await printModel(fyo, SI, n.name!);
        printed.push(m.totals!.discount);
        addsUp(t, m, first ? 'the first note' : 'the rest', true);
      }
      t.deepEqual(printed, ['12.72', '-0.02'], 'credited, then debited back');
      t.end();
    });

  closeTestFyo(fyo, `${__filename}-${c.country}`);
}
