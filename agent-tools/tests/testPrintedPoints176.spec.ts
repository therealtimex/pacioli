/**
 * Task lp1 (Refs #176): a printed sale shows the loyalty points it redeemed,
 * so its net, discount, tax and points add up to its total. Before, the row
 * was missing and the print was out by what the points took off.
 *
 * Per country, synthetic companies, 2 × 100 at 10% (Vietnam × 1,000) with 10
 * points worth 10: the row is what the LEDGER's points row holds; a draft
 * prints what it posts; a posted sale prints the same once the point value
 * changes; a sale that redeemed none has no row.
 *
 * In the US and India the row is less than the points are worth (9.09 of
 * 10.00): it says both, at the value kept on the sale, also with lines at two
 * tax rates and with an untaxed line.
 */
import type { DocValueMap } from 'fyo/core/types';
import type { Invoice } from 'models/baseModels/Invoice/Invoice';
import setupInstance from 'setup/setupInstance';
import test from 'tape';
import {
  closeTestFyo,
  getTestFyo,
  getTestSetupWizardOptions,
} from 'tests/helpers';
import { parseCalendarDate } from 'utils/dates';
import { getPdfEngine } from '../print/pdfEngine';
import { printModel, PrintModel } from '../print/printModel';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;

const SI = 'SalesInvoice';
const COUNTRIES = [
  {
    country: 'United States',
    currency: 'USD',
    chart: 'Standard Chart of Accounts',
    k: 1,
    row: 9.09,
  },
  { country: 'India', currency: 'INR', k: 1, row: 9.09 },
  {
    country: 'Vietnam',
    currency: 'VND',
    chart: 'Vietnam - Hệ thống tài khoản TT133',
    k: 1000,
    row: 10000,
  },
  {
    country: 'Singapore',
    currency: 'SGD',
    chart: 'Singapore - Chart of Accounts',
    k: 1,
    row: 10,
  },
];

for (const c of COUNTRIES) {
  const fyo = getTestFyo();
  let points = '';
  const raw = async (schema: string, options: Any) =>
    (await fyo.db.getAllRaw(schema, options)) as Any[];
  const leaf = async (filters: Record<string, unknown>) =>
    (
      await raw('Account', {
        fields: ['name'],
        filters: { ...filters, isGroup: false },
        orderBy: 'name',
        order: 'asc',
      })
    ).map((r) => r.name as string);
  const draft = async (
    redeem: number,
    extra: Any = {},
    percent = 0,
    taxes = ['T10']
  ) => {
    const doc = fyo.doc.getNewDoc(SI, {
      party: 'Member',
      date: parseCalendarDate('2026-09-15'),
      ...extra,
      items: taxes.map((tax) => ({
        item: 'Cup',
        quantity: 2,
        rate: fyo.pesa(100 * c.k),
        tax,
        itemDiscountPercent: percent,
      })),
    } as DocValueMap) as Invoice;
    if (redeem) {
      await doc.set('redeemLoyaltyPoints', true);
      await doc.set('loyaltyPoints', redeem * c.k);
    }
    await doc.runFormulas();
    await doc.sync();
    return doc.name!;
  };
  const submit = async (name: string) =>
    (await fyo.doc.getDoc(SI, name, { skipDocumentCache: true })).submit();
  const pointValue = async (value: number) =>
    (await fyo.doc.getDoc('LoyaltyProgram', 'Club')).setAndSync(
      'conversionFactor',
      value
    );
  /** How far the printed rows are from the printed total. */
  const out = (m: PrintModel) =>
    m.taxes
      .reduce(
        (sum, row) => sum.add(fyo.pesa(row.amount)),
        fyo.pesa(m.totals!.netTotal)
      )
      .sub(fyo.pesa(m.totals!.discount ?? 0))
      .sub(fyo.pesa(m.totals!.loyalty?.amount ?? 0))
      .sub(fyo.pesa(m.totals!.grandTotal))
      .round(2);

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
    const own = (n: string) => !/discount|round|521|chiết khấu/i.test(n);
    const expenses = (await leaf({ rootType: 'Expense' })).filter(own);
    points = expenses[1];
    const [{ name: parentAccount }] = await raw('Account', {
      fields: ['name'],
      filters: { rootType: 'Liability', isGroup: true },
      orderBy: 'name',
      order: 'asc',
    });
    await fyo.doc
      .getNewDoc('Account', {
        name: 'Output Tax (synthetic)',
        parentAccount,
        rootType: 'Liability',
        accountType: 'Tax',
        isGroup: false,
      } as DocValueMap)
      .sync();
    for (const [name, rate] of [
      ['T10', 10],
      ['T5', 5],
    ])
      await fyo.doc
        .getNewDoc('Tax', {
          name,
          details: [{ account: 'Output Tax (synthetic)', rate }],
        } as DocValueMap)
        .sync();
    await (
      await fyo.doc.getDoc('AccountingSettings')
    ).setAndSync({
      enableDiscounting: true,
      discountAccount: expenses[2],
    } as DocValueMap);
    await fyo.doc
      .getNewDoc('Item', {
        name: 'Cup',
        rate: fyo.pesa(100 * c.k),
        for: 'Both',
        itemType: 'Service',
        incomeAccount: (await leaf({ rootType: 'Income' })).find(own),
        expenseAccount: expenses[0],
      } as DocValueMap)
      .sync();
    const program = fyo.doc.getNewDoc('LoyaltyProgram', {
      name: 'Club',
      isEnabled: true,
      fromDate: parseCalendarDate('2026-01-01'),
      toDate: parseCalendarDate('2026-12-31'),
      expiryDuration: 365,
      conversionFactor: 1,
      expenseAccount: points,
    });
    await program.append('collectionRules', {
      tierName: 'Member',
      collectionFactor: 1,
      minimumTotalSpent: 0,
    });
    await program.sync();
    await fyo.doc
      .getNewDoc('Party', {
        name: 'Member',
        role: 'Customer',
        loyaltyProgram: 'Club',
        defaultAccount: (await leaf({ accountType: 'Receivable' }))[0],
      })
      .sync();
    const earns = await draft(0);
    await submit(earns);
    const m = await printModel(fyo, SI, earns);
    t.notOk('loyalty' in m.totals!, 'redeemed none: the model is as before');
    t.equal(out(m), '0.00', 'and adds up');
    t.end();
  });

  for (const [label, percent, extra, taxes] of [
    ['no discount', 0, {}, ['T10']],
    ['a line at 10% off, before tax', 10, {}, ['T10']],
    ['a line at 10% off, after tax', 10, { discountAfterTax: true }, ['T10']],
    ['lines at 10% and 5%', 0, {}, ['T10', 'T5']],
    ['a line at 10% and an untaxed one', 0, {}, ['T10', '']],
    ['untaxed', 0, {}, ['']],
  ] as const)
    test(`${c.country}, ${label}: the points' row is the ledger's, and the print adds up`, async (t) => {
      const name = await draft(10, extra, percent, [...taxes]);
      const asDraft = await printModel(fyo, SI, name);
      t.equal(out(asDraft), '0.00', 'a draft adds up');
      await submit(name);
      const posted = await printModel(fyo, SI, name);
      const rows = await raw('AccountingLedgerEntry', {
        fields: ['debit'],
        filters: { referenceName: name, account: points },
      });
      t.equal(rows.length, 1, 'one points row in the ledger');
      t.deepEqual(
        [
          posted.totals!.loyalty!.points,
          Number(posted.totals!.loyalty!.amount),
        ],
        [String(10 * c.k), Number(rows[0].debit)],
        'the points, and what they posted'
      );
      if (label === 'no discount')
        t.equal(Number(posted.totals!.loyalty!.amount), c.row, `${c.row}`);
      t.equal(out(posted), '0.00', 'net − discount + tax − points = total');
      t.deepEqual(
        asDraft.totals!.loyalty,
        posted.totals!.loyalty,
        'as drafted'
      );
      for (const by of [0.5, 3]) {
        await pointValue(by);
        t.deepEqual(
          await printModel(fyo, SI, name),
          posted,
          `the point value × ${by}: the same print`
        );
      }
      await pointValue(1);

      // What they are worth, only where the row is less.
      const worth =
        (c.country === 'United States' || c.country === 'India') &&
        label !== 'untaxed';
      t.equal(
        posted.totals!.loyalty!.worth,
        worth ? '10.00' : undefined,
        worth ? 'worth 10.00 with tax' : 'the row is what they are worth'
      );
      const n = c.k === 1 ? '10' : '10.000';
      for (const [language, words, more] of [
        ['en', 'Loyalty points', ', worth 10.00 with tax'],
        ['vi', 'Điểm thưởng', ', trị giá 10.00 gồm thuế'],
        ['pl', 'Punkty lojalnościowe', ', warte 10.00 z podatkiem'],
      ] as const) {
        const { texts } = await getPdfEngine().render(
          await printModel(fyo, SI, name, 'name', language),
          { fontDirs: [] }
        );
        const label = `${words} (${n}${worth ? more : ''})`;
        const at = texts.indexOf(label);
        t.ok(at > 0, `${language}: ${label} ${String(texts[at + 1])}`);
      }
      t.end();
    });

  closeTestFyo(fyo, `${__filename}-${c.country}`);
}
