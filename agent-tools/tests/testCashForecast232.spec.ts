/**
 * Issue 232, round 2: get_cash_forecast, read-only.
 *
 * One US company by hand (synthetic names and figures), asOf Tuesday
 * 2026-03-10; 13 weeks run Monday 03-09 to Sunday 06-07.
 *
 * Cash: capital 10,000 (01-01); a cash sale 400 (01-20); rent 300 paid
 * (02-10); 150 received on account (03-08, no invoice): 10,250 at asOf.
 * Open items as at asOf:
 *   A sales 2,000, due 02-14: overdue
 *   B sales 1,000, due 03-20, a credit note of 200 against it: 800, week 1
 *   C sales   500, due 04-21: week 6
 *   D sales   300, due 07-01: beyond the 13 weeks
 *   P purchase 700, due 03-31: week 3
 *   E sales EUR 100 at 1.1 = 110, due 04-01: week 3, at the booked rate
 *   150 on account (the customer's payment): in the ties, in no row
 * Recurring:
 *   Retainer, sales 2 × 300 monthly on the 15th from 01-15, 30 days' terms;
 *     01-15 drafted, 02-15 never run (behind: counted nowhere);
 *     03-15 → due 04-14 (week 5), 04-15 → 05-15 (week 9), 05-15 → 06-14
 *     (beyond)
 *   Payroll, journal entry Salary 1,000 / Bank X, monthly on the 25th from
 *     03-25: weeks 2, 6, 11
 *   Accrual, journal entry Office Rent / Payroll Payable 100: no cash
 *   Old, disabled: none
 *   Taxed, sales 1 × 100 with a 10% tax template, once on 05-02 → due 06-01
 *     (week 12): 110
 *   Unpriced, sales with no rate, monthly from 04-01: listed, counted nowhere
 * Non-cash: a prepaid 1,200 over 12 months from 2026-03 (100 a month) and
 *   equipment 3,600 over 36 months from 01-01 (100 a month): 200 at each
 *   month end, 03-31 week 3, 04-30 week 7, 05-31 week 11.
 * Drafts: a sales invoice of 400, listed, counted nowhere.
 */
import { createHash } from 'crypto';
import fs from 'fs';
import type { Fyo } from 'fyo';
import os from 'os';
import path from 'path';
import { RunningServer, startServer } from 'server/app';
import { getFyo, resolveSetupWizardOptions } from 'server/core';
import setupInstance from 'setup/setupInstance';
import test from 'tape';
import { getTestFyo } from 'tests/helpers';
import { AgentToolError } from '../errors';
import { RUN_RATE_LABEL } from '../finance/forecast';
import { invokeAgentTool } from '../invoke';
import { dateFromISO } from '../money';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;

const forecast = async (fyo: Fyo, input: Record<string, unknown>) =>
  (await invokeAgentTool(fyo, 'get_cash_forecast', input)).result as Any;

async function newCompany(name: string, dbPath = ':memory:'): Promise<Fyo> {
  const fyo = getTestFyo();
  const options = await resolveSetupWizardOptions(fyo, {
    companyName: name,
    bankName: 'Bank X',
    country: 'United States',
    fiscalYearStart: '2026-01-01',
  } as Any);
  await setupInstance(dbPath, options, fyo);
  return fyo;
}

async function submitted(fyo: Fyo, schema: string, values: Any, items?: Any[]) {
  const doc = fyo.doc.getNewDoc(schema, values);
  for (const i of items ?? []) await doc.append('items', i);
  await doc.sync();
  await doc.submit();
  return doc.name!;
}

const je = (fyo: Fyo, date: string, lines: [string, number, number][]) =>
  submitted(fyo, 'JournalEntry', {
    entryType: 'Journal Entry',
    date: dateFromISO(date),
    userRemark: 'synthetic',
    accounts: lines.map(([account, debit, credit]) => ({
      account,
      debit: fyo.pesa(debit),
      credit: fyo.pesa(credit),
    })),
  });

const invoice = (
  fyo: Fyo,
  schema: 'SalesInvoice' | 'PurchaseInvoice',
  party: string,
  date: string,
  dueDate: string,
  amount: number,
  quantity = 1
) =>
  submitted(
    fyo,
    schema,
    { party, date: dateFromISO(date), dueDate: dateFromISO(dueDate) },
    [{ item: 'F Service', quantity, rate: fyo.pesa(amount / quantity) }]
  );

async function template(
  fyo: Fyo,
  name: string,
  documentType: string,
  body: Record<string, unknown>,
  schedule: Record<string, unknown>,
  runs: string[] = [],
  disabled = false
) {
  const doc = fyo.doc.getNewDoc('RecurringTemplate', {
    name,
    documentType,
    body: JSON.stringify(body),
    frequency: 'monthly',
    interval: 1,
    disabled,
    ...schedule,
  });
  for (const period of runs)
    await doc.append('runs', {
      period: dateFromISO(period),
      outcome: 'drafted',
      referenceType: documentType,
      document: `${name}-${period}`,
      by: 'agent',
    });
  await doc.sync();
}

/** The book above, at `dbPath`. */
async function book(dbPath = ':memory:') {
  const fyo = await newCompany('Forecast Co', dbPath);
  await fyo.doc
    .getNewDoc('Party', {
      name: 'F Customer',
      role: 'Customer',
      defaultAccount: 'Debtors',
      paymentTermDays: 30,
    })
    .sync();
  await fyo.doc
    .getNewDoc('Party', {
      name: 'F Supplier',
      role: 'Supplier',
      defaultAccount: 'Creditors',
    })
    .sync();
  await fyo.doc
    .getNewDoc('Item', {
      name: 'F Service',
      rate: fyo.pesa(1),
      for: 'Both',
      incomeAccount: 'Sales',
      expenseAccount: 'Office Rent',
    })
    .sync();
  await fyo.doc
    .getNewDoc('Party', {
      name: 'F Euro Customer',
      role: 'Customer',
      defaultAccount: 'Debtors',
      currency: 'EUR',
    })
    .sync();
  await fyo.doc
    .getNewDoc('Account', {
      name: 'F Sales Tax',
      parentAccount: 'Duties and Taxes',
      rootType: 'Liability',
      accountType: 'Tax',
      isGroup: false,
    })
    .sync();
  const tax = fyo.doc.getNewDoc('Tax', { name: 'F Tax 10' });
  await tax.append('details', { account: 'F Sales Tax', rate: 10 });
  await tax.sync();
  await fyo.doc
    .getNewDoc('Account', {
      name: 'Prepaid Rent',
      parentAccount: 'Loans and Advances (Assets)',
      rootType: 'Asset',
      isGroup: false,
    })
    .sync();

  await je(fyo, '2026-01-01', [
    ['Bank X', 10000, 0],
    ['Capital Stock', 0, 10000],
  ]);
  await je(fyo, '2026-01-20', [
    ['Bank X', 400, 0],
    ['Sales', 0, 400],
  ]);
  await je(fyo, '2026-02-10', [
    ['Office Rent', 300, 0],
    ['Bank X', 0, 300],
  ]);
  // A transfer and the owners' money: no run rate.
  await je(fyo, '2026-02-11', [
    ['Cash', 50, 0],
    ['Bank X', 0, 50],
  ]);
  const a = await invoice(
    fyo,
    'SalesInvoice',
    'F Customer',
    '2026-01-15',
    '2026-02-14',
    2000
  );
  const b = await invoice(
    fyo,
    'SalesInvoice',
    'F Customer',
    '2026-02-20',
    '2026-03-20',
    1000,
    5
  );
  const ret = (await (
    (await fyo.doc.getDoc('SalesInvoice', b)) as Any
  ).getReturnDoc()) as Any;
  ret.date = dateFromISO('2026-03-01');
  ret.items[0].quantity = -1;
  ret.returnReason = 'synthetic return';
  await ret.sync();
  await ret.submit();
  const c = await invoice(
    fyo,
    'SalesInvoice',
    'F Customer',
    '2026-03-05',
    '2026-04-21',
    500
  );
  const d = await invoice(
    fyo,
    'SalesInvoice',
    'F Customer',
    '2026-03-06',
    '2026-07-01',
    300
  );
  const p = await invoice(
    fyo,
    'PurchaseInvoice',
    'F Supplier',
    '2026-03-02',
    '2026-03-31',
    700
  );
  const e = await submitted(
    fyo,
    'SalesInvoice',
    {
      party: 'F Euro Customer',
      currency: 'EUR',
      exchangeRate: 1.1,
      date: dateFromISO('2026-03-03'),
      dueDate: dateFromISO('2026-04-01'),
    },
    [{ item: 'F Service', quantity: 1, rate: fyo.pesa(100) }]
  );
  await submitted(fyo, 'Payment', {
    party: 'F Customer',
    date: dateFromISO('2026-03-08'),
    paymentType: 'Receive',
    account: 'Debtors',
    paymentAccount: 'Bank X',
    amount: fyo.pesa(150),
  });
  const draft = fyo.doc.getNewDoc('SalesInvoice', {
    party: 'F Customer',
    date: dateFromISO('2026-03-09'),
  });
  await draft.append('items', {
    item: 'F Service',
    quantity: 1,
    rate: fyo.pesa(400),
  });
  await draft.sync();

  await template(
    fyo,
    'Retainer',
    'SalesInvoice',
    {
      party: 'F Customer',
      items: [{ item: 'F Service', quantity: 2, rate: '300.00', tax: null }],
    },
    { startDate: dateFromISO('2026-01-15'), dayOfMonth: 15 },
    ['2026-01-15']
  );
  await template(
    fyo,
    'Payroll',
    'JournalEntry',
    {
      lines: [
        { account: 'Salary', debit: '1000.00' },
        { account: 'Bank X', credit: '1000.00' },
      ],
    },
    { startDate: dateFromISO('2026-03-25'), dayOfMonth: 25 }
  );
  await template(
    fyo,
    'Accrual',
    'JournalEntry',
    {
      lines: [
        { account: 'Office Rent', debit: '100.00' },
        { account: 'Payroll Payable', credit: '100.00' },
      ],
    },
    { startDate: dateFromISO('2026-03-31'), dayOfMonth: -1 }
  );
  await template(
    fyo,
    'Old',
    'JournalEntry',
    {
      lines: [
        { account: 'Salary', debit: '5.00' },
        { account: 'Bank X', credit: '5.00' },
      ],
    },
    { startDate: dateFromISO('2026-01-05'), dayOfMonth: 5 },
    [],
    true
  );
  await fyo.doc
    .getNewDoc('AllocationSchedule', {
      name: 'Prepaid rent',
      kind: 'Prepaid Expense',
      total: fyo.pesa(1200),
      openingDate: dateFromISO('2026-02-28'),
      startMonth: '2026-03',
      months: 12,
      balanceAccount: 'Prepaid Rent',
      targetAccount: 'Office Rent',
    })
    .sync();
  await fyo.doc
    .getNewDoc('FixedAsset', {
      name: 'Laptops',
      assetName: 'Laptops',
      inServiceDate: dateFromISO('2026-01-01'),
      cost: fyo.pesa(3600),
      residualValue: fyo.pesa(0),
      usefulLifeMonths: 36,
      method: 'Straight Line',
      firstMonthRule: 'Next Month',
      assetAccount: 'Office Equipments',
      accumulatedDepreciationAccount: 'Accumulated Depreciation',
      depreciationExpenseAccount: 'Depreciation',
    })
    .sync();
  await template(
    fyo,
    'Taxed',
    'SalesInvoice',
    {
      party: 'F Customer',
      items: [
        { item: 'F Service', quantity: 1, rate: '100.00', tax: 'F Tax 10' },
      ],
    },
    { startDate: dateFromISO('2026-05-02'), dayOfMonth: 2, count: 1 }
  );
  await template(
    fyo,
    'Unpriced',
    'SalesInvoice',
    {
      party: 'F Customer',
      items: [{ item: 'F Service', quantity: 1, tax: null }],
    },
    { startDate: dateFromISO('2026-04-01'), dayOfMonth: 1 }
  );
  return { fyo, a, b, ret, c, d, e, p, draft: draft.name! };
}

let b: Awaited<ReturnType<typeof book>>;
test('setup', async (t) => {
  b = await book();
  t.ok(b.fyo, 'the book is made');
});

test('13 weeks: the rows by hand', async (t) => {
  const r = await forecast(b.fyo, { asOf: '2026-03-10', horizon: '13weeks' });
  t.comment(JSON.stringify(r).slice(0, 3000));
  t.equal(r.openingCash, '10250.00', 'opening: 10,000 + 400 − 300 + 150');
  t.deepEqual(
    r.rows.map((w: Any) => [
      w.fromDate,
      w.receipts.total,
      w.payments.total,
      w.closingCash,
      w.nonCash.total,
    ]),
    [
      ['2026-03-09', '0.00', '0.00', '10250.00', '0.00'],
      ['2026-03-16', '800.00', '0.00', '11050.00', '0.00'], // B, less its note
      ['2026-03-23', '0.00', '1000.00', '10050.00', '0.00'], // payroll 03-25
      ['2026-03-30', '110.00', '700.00', '9460.00', '200.00'], // E; P; 03-31 non-cash
      ['2026-04-06', '0.00', '0.00', '9460.00', '0.00'],
      ['2026-04-13', '600.00', '0.00', '10060.00', '0.00'], // retainer 03-15 + 30
      ['2026-04-20', '500.00', '1000.00', '9560.00', '0.00'], // C; payroll 04-25
      ['2026-04-27', '0.00', '0.00', '9560.00', '200.00'], // 04-30 non-cash
      ['2026-05-04', '0.00', '0.00', '9560.00', '0.00'],
      ['2026-05-11', '600.00', '0.00', '10160.00', '0.00'], // retainer 04-15 + 30
      ['2026-05-18', '0.00', '0.00', '10160.00', '0.00'],
      ['2026-05-25', '0.00', '1000.00', '9160.00', '200.00'], // payroll; 05-31
      ['2026-06-01', '110.00', '0.00', '9270.00', '0.00'], // taxed 05-02 + 30
    ],
    'each week: receipts, payments, closing cash, non-cash'
  );
  t.equal(r.closingCash, '9270.00', 'closing: 10,250 + 2,720 − 3,700');
  t.deepEqual(
    [
      r.overdue.mode,
      r.overdue.inRunningBalance,
      r.overdue.receipts,
      r.overdue.items.map((i: Any) => i.referenceName),
    ],
    ['separate', false, '2000.00', [b.a]],
    'A, due 02-14, is overdue: its own row, out of the balance'
  );
  t.equal(r.closingCashIfOverdueSettledNow, '11270.00', '9,270 + 2,000');
  t.deepEqual(
    [
      r.beyondHorizon.receipts,
      r.beyondHorizon.items.map((i: Any) => [i.referenceName, i.expected]),
    ],
    [
      '900.00',
      [
        [b.d, '2026-07-01'],
        ['Retainer', '2026-06-14'],
      ],
    ],
    'D and the 05-15 retainer fall after the 13 weeks'
  );
  t.deepEqual(
    r.ties.map((x: Any) => [
      x.side,
      x.openItems,
      x.onAccount,
      x.controlAccountsBalance,
      x.difference,
      x.ties,
    ]),
    [
      ['receivable', '3710.00', '-150.00', '3560.00', '0.00', true],
      ['payable', '700.00', '0.00', '700.00', '0.00', true],
    ],
    'open items + on account = the control accounts: A 2,000 + B 800 + C 500 + D 300 + E 110 − 150'
  );
  t.equal(r.tiesToOpenItems, true, 'tiesToOpenItems');
  t.deepEqual(
    [
      r.recurring.counted,
      r.recurring.behind,
      r.recurring.disabled,
      r.recurring.noCash,
    ],
    [6, [{ template: 'Retainer', period: '2026-02-15' }], ['Old'], ['Accrual']],
    'recurring in the rows: 2 retainer runs, 3 payrolls, the taxed one (the third retainer is beyond); February behind, counted nowhere'
  );
  t.deepEqual(
    r.drafts.map((x: Any) => [x.referenceType, x.referenceName, x.amount]),
    [['SalesInvoice', b.draft, '400.00']],
    'the draft: listed, in no row'
  );
  t.equal(r.runRate, null, 'no run rate unless asked (L-5)');
  t.ok(
    r.cannotKnow.some((x: string) =>
      /the rest of a credit or debit note with no open invoice to net it against/.test(
        x
      )
    ),
    'cannotKnow names a note with no invoice to net: in the ties, in no row'
  );
  t.ok(
    r.cannotKnow.length >= 6 && r.assumptions.length >= 6,
    'cannotKnow and assumptions on the answer'
  );
  const w3 = r.rows[3].nonCash.items.map((n: Any) => [
    n.kind,
    n.referenceName,
    n.amount,
  ]);
  t.deepEqual(
    w3,
    [
      ['allocation', 'Prepaid rent', '100.00'],
      ['depreciation', 'Laptops', '100.00'],
    ],
    'non-cash at 03-31: the prepaid and the depreciation, never in cash'
  );
});

test('13 weeks: the items behind the figures', async (t) => {
  const r = await forecast(b.fyo, { asOf: '2026-03-10', horizon: '13weeks' });
  const items = (w: number, side = 'receipts') =>
    r.rows[w][side].items.map((i: Any) => [
      i.source,
      i.referenceName,
      i.expected,
      i.amount,
    ]);
  t.deepEqual(
    items(3),
    [['openItems', b.e, '2026-04-01', '110.00']],
    'the EUR invoice: 100 at its booked 1.1, in company currency'
  );
  t.deepEqual(
    items(12),
    [['recurring', 'Taxed', '2026-06-01', '110.00']],
    'the taxed retainer: 100 + 10% tax, due 05-02 + 30 days'
  );
  t.deepEqual(
    items(2, 'payments'),
    [['recurring', 'Payroll', '2026-03-25', '1000.00']],
    'payroll: its Bank X line, on the run date'
  );
  t.deepEqual(
    r.recurring.wouldNotDraft.map((x: Any) => [
      x.template,
      x.period,
      !!x.code,
      !!x.message,
    ]),
    ['2026-04-01', '2026-05-01', '2026-06-01'].map((period) => [
      'Unpriced',
      period,
      true,
      true,
    ]),
    `an item with no rate: the draft tool would refuse it; listed with why, counted nowhere (${r.recurring.wouldNotDraft[0]?.message})`
  );
  t.deepEqual(
    r.rows[1].receipts.bySource,
    {
      openItems: '800.00',
      recurring: '0.00',
      runRate: '0.00',
      overdue: '0.00',
    },
    'by source'
  );
  const cf = (
    await invokeAgentTool(b.fyo, 'get_cash_flow_statement', {
      fromDate: '2026-01-01',
      toDate: '2026-03-10',
    })
  ).result as Any;
  t.equal(
    r.openingCash,
    cf.closingCash.total,
    "opening cash = the cash flow statement's closing cash at asOf"
  );
});

test('overdue: "firstPeriod" puts them in the first row, said so', async (t) => {
  const r = await forecast(b.fyo, {
    asOf: '2026-03-10',
    horizon: '13weeks',
    overdue: 'firstPeriod',
  });
  t.deepEqual(
    [
      r.rows[0].receipts.total,
      r.rows[0].receipts.bySource.overdue,
      r.rows[0].closingCash,
    ],
    ['2000.00', '2000.00', '12250.00'],
    'A in week 0: 10,250 + 2,000'
  );
  t.deepEqual(
    [
      r.closingCash,
      r.closingCashIfOverdueSettledNow,
      r.overdue.inRunningBalance,
    ],
    ['11270.00', '11270.00', true],
    'the closing both ways is the same'
  );
  t.ok(
    r.assumptions.some((a: string) =>
      /assumed settled in the first period/.test(a)
    ),
    'said so'
  );
});

test("12 months: calendar months from asOf's", async (t) => {
  const r = await forecast(b.fyo, { asOf: '2026-03-10', horizon: '12months' });
  t.deepEqual(
    [r.rows.length, r.rows[0].fromDate, r.rows[11].toDate],
    [12, '2026-03-01', '2027-02-28'],
    'March 2026 to February 2027'
  );
  t.deepEqual(
    r.rows
      .slice(0, 5)
      .map((m: Any) => [m.receipts.total, m.payments.total, m.nonCash.total]),
    [
      ['800.00', '1700.00', '200.00'], // B 800; payroll 1,000 + P 700
      ['1210.00', '1000.00', '200.00'], // retainer 600 (04-14) + C 500 + E 110 (04-01); payroll
      ['600.00', '1000.00', '200.00'], // retainer (05-15)
      ['710.00', '1000.00', '200.00'], // retainer (06-14) + taxed 110
      ['900.00', '1000.00', '200.00'], // retainer (07-15) + D 300
    ],
    'March to July: receipts, payments, non-cash'
  );
  t.equal(
    r.beyondHorizon.items.length,
    1,
    'the 2027-02-15 retainer is due in March 2027: beyond'
  );
  t.equal(
    r.recurring.counted,
    24,
    'runs in the rows: 11 retainers (due 04-14 to 2027-02-14), 12 payrolls, the taxed one'
  );
});

test('run rate (L-5): asked for, the labelled average of Jan and Feb', async (t) => {
  const w = await forecast(b.fyo, {
    asOf: '2026-03-10',
    horizon: '13weeks',
    runRate: true,
  });
  t.deepEqual(
    [
      w.runRate.months.map((m: Any) => m.fromDate),
      w.runRate.receiptsPerMonth,
      w.runRate.paymentsPerMonth,
      w.runRate.perRow,
      w.runRate.label,
    ],
    [
      ['2026-01-01', '2026-02-01'],
      '200.00',
      '150.00',
      { receipts: '46.15', payments: '34.62' },
      `${RUN_RATE_LABEL}: the average a month over 2026-01-01..2026-02-28`,
    ],
    'the cash sale 400 and the rent 300 over 2 months; the capital and the transfer left out; weeks × 12 ÷ 52'
  );
  t.deepEqual(
    w.rows[0].receipts.items.map((i: Any) => [i.source, i.amount, i.label]),
    [['runRate', '46.15', w.runRate.label]],
    'in each row, labelled'
  );
  t.ok(
    /journal entries whose every line besides cash is on an income or expense account/.test(
      w.runRate.label
    ) &&
      /advances \(payments' unallocated part\)/.test(w.runRate.label) &&
      /never capital, loans, transfers between cash accounts or revaluations/.test(
        w.runRate.label
      ),
    'the label says what the average holds'
  );
  t.deepEqual(
    [
      w.runRate.parts,
      w.runRate.entries.map((x: Any) => [
        x.referenceType,
        x.date,
        x.part,
        x.side,
        x.amount,
      ]),
    ],
    [
      {
        journalEntries: { receipts: '400.00', payments: '300.00' },
        advances: { receipts: '0.00', payments: '0.00' },
      },
      [
        ['JournalEntry', '2026-01-20', 'journalEntries', 'receipts', '400.00'],
        ['JournalEntry', '2026-02-10', 'journalEntries', 'payments', '300.00'],
      ],
    ],
    'its parts and entries, by name'
  );
  t.equal(
    w.closingCash,
    String((9270 + 13 * (46.15 - 34.62)).toFixed(2)),
    'closing with it'
  );
  const m = await forecast(b.fyo, {
    asOf: '2026-03-10',
    horizon: '12months',
    runRate: true,
  });
  t.deepEqual(
    m.runRate.perRow,
    { receipts: '200.00', payments: '150.00' },
    'months: the monthly average'
  );
});

test('a month-end asOf, a disposed asset, payments in the run-rate window', async (t) => {
  // Cash 5,000 (01-01); SINV 200 (01-10) paid in full 02-06: tied to it,
  // no run rate; 100 received on account 02-05: run rate. Laptops 1,200
  // over 12 months from January, sold 04-15; Desk 600 over 12 months from
  // April 1st (so from April): 50 a month. asOf 03-31, a month end:
  // March's depreciation is past.
  const fyo = await newCompany('Forecast Small');
  await fyo.doc
    .getNewDoc('Party', {
      name: 'S Customer',
      role: 'Customer',
      defaultAccount: 'Debtors',
    })
    .sync();
  await fyo.doc
    .getNewDoc('Item', {
      name: 'F Service',
      rate: fyo.pesa(1),
      for: 'Both',
      incomeAccount: 'Sales',
      expenseAccount: 'Office Rent',
    })
    .sync();
  await je(fyo, '2026-01-01', [
    ['Bank X', 5000, 0],
    ['Capital Stock', 0, 5000],
  ]);
  const inv = await invoice(
    fyo,
    'SalesInvoice',
    'S Customer',
    '2026-01-10',
    '2026-02-09',
    200
  );
  const pay = (date: string, amount: number, against?: string) =>
    submitted(fyo, 'Payment', {
      party: 'S Customer',
      date: dateFromISO(date),
      paymentType: 'Receive',
      account: 'Debtors',
      paymentAccount: 'Bank X',
      amount: fyo.pesa(amount),
      ...(against
        ? {
            for: [
              {
                referenceType: 'SalesInvoice',
                referenceName: against,
                amount: fyo.pesa(amount),
              },
            ],
          }
        : {}),
    });
  await pay('2026-02-05', 100);
  await pay('2026-02-06', 200, inv);
  const asset = (name: string, cost: number, from: string) =>
    fyo.doc
      .getNewDoc('FixedAsset', {
        name,
        assetName: name,
        inServiceDate: dateFromISO(from),
        cost: fyo.pesa(cost),
        residualValue: fyo.pesa(0),
        usefulLifeMonths: 12,
        method: 'Straight Line',
        firstMonthRule: 'Next Month',
        assetAccount: 'Office Equipments',
        accumulatedDepreciationAccount: 'Accumulated Depreciation',
        depreciationExpenseAccount: 'Depreciation',
      })
      .sync();
  await asset('Laptops', 1200, '2026-01-01');
  await asset('Desk', 600, '2026-04-01');
  await submitted(fyo, 'JournalEntry', {
    entryType: 'Journal Entry',
    date: dateFromISO('2026-04-15'),
    userRemark: 'synthetic: Laptops sold',
    accounts: [
      { account: 'Bank X', debit: fyo.pesa(1000), credit: fyo.pesa(0) },
      { account: 'Office Rent', debit: fyo.pesa(200), credit: fyo.pesa(0) },
      {
        account: 'Office Equipments',
        debit: fyo.pesa(0),
        credit: fyo.pesa(1200),
        fixedAsset: 'Laptops',
      },
    ],
  });

  const r = await forecast(fyo, {
    asOf: '2026-03-31',
    horizon: '12months',
    runRate: true,
  });
  t.equal(r.openingCash, '5300.00', 'cash at 03-31: 5,000 + 100 + 200');
  t.deepEqual(
    r.rows.map((m: Any) => m.nonCash.total),
    ['0.00', ...Array(11).fill('50.00')],
    'March: its month end is asOf, past; the laptops sold 04-15 depreciate no more; the desk, in service on April 1st, 50 a month for its 12 months from April'
  );
  t.deepEqual(
    [
      r.runRate.months.length,
      r.runRate.receiptsPerMonth,
      r.runRate.paymentsPerMonth,
      r.runRate.parts.advances,
      r.runRate.entries.map((x: Any) => [x.referenceType, x.part, x.amount]),
    ],
    [
      3,
      '33.33',
      '0.00',
      { receipts: '100.00', payments: '0.00' },
      [['Payment', 'advances', '100.00']],
    ],
    'run rate: the 100 on account over Jan–Mar; the 200 paid against the invoice and the capital left out'
  );
  await fyo.close();
});

test('recurring invoices as their drafts: a pricing rule, tax on the invoice; boundaries at asOf; an overdue bill', async (t) => {
  // asOf Friday 2026-03-20; weeks from Monday 03-16. Templates (through
  // create_recurring_template), monthly from 03-20, twice:
  //   T1 sales 3 × 33.33 + 1 × 0.05, 10% tax: 100.04 + 10.00 (10.004,
  //      rounded on the invoice) = 110.04, due +30 days
  //   T4 sales 2 × 100 of an item a pricing rule sells at 80: 160.00
  //   T3 purchase 250, no terms: on its run date
  // The 03-20 runs are on asOf: in row 0's reckoning, never behind.
  // Open: sales 100 due 03-20 (row 0), sales 200 due 03-19 and a purchase
  // 300 due 03-01 (overdue, both sides).
  const fyo = await newCompany('Forecast Drafts');
  const call = async (tool: string, input: Record<string, unknown>) =>
    (await invokeAgentTool(fyo, tool, input)).result as Any;
  const W = { agentId: 'forecast-test', reason: 'forecast test' };
  let k = 0;
  const key = () => `forecast-232-drafts-${++k}`;
  for (const [name, role, account, days] of [
    ['D Customer', 'Customer', 'Debtors', 30],
    ['D Supplier', 'Supplier', 'Creditors', 0],
  ] as const)
    await fyo.doc
      .getNewDoc('Party', {
        name,
        role,
        defaultAccount: account,
        ...(days ? { paymentTermDays: days } : {}),
      })
      .sync();
  for (const name of ['F Service', 'D Item', 'D Lamp'])
    await fyo.doc
      .getNewDoc('Item', {
        name,
        rate: fyo.pesa(1),
        for: 'Both',
        incomeAccount: 'Sales',
        expenseAccount: 'Office Rent',
      })
      .sync();
  // Before the pricing rules are on.
  const s1 = await invoice(
    fyo,
    'SalesInvoice',
    'D Customer',
    '2026-02-18',
    '2026-03-20',
    100
  );
  const s2 = await invoice(
    fyo,
    'SalesInvoice',
    'D Customer',
    '2026-02-17',
    '2026-03-19',
    200
  );
  const p1 = await invoice(
    fyo,
    'PurchaseInvoice',
    'D Supplier',
    '2026-02-01',
    '2026-03-01',
    300
  );
  await fyo.doc
    .getNewDoc('Account', {
      name: 'D Sales Tax',
      parentAccount: 'Duties and Taxes',
      rootType: 'Liability',
      accountType: 'Tax',
      isGroup: false,
    })
    .sync();
  const tax = fyo.doc.getNewDoc('Tax', { name: 'D10' });
  await tax.append('details', { account: 'D Sales Tax', rate: 10 });
  await tax.sync();
  const parent = String(
    (
      (await fyo.db.getAllRaw('Account', {
        fields: ['parentAccount'],
        filters: { name: 'Office Rent' },
      })) as Any[]
    )[0].parentAccount
  );
  await fyo.doc
    .getNewDoc('Account', {
      name: 'D Discounts',
      parentAccount: parent,
      rootType: 'Expense',
      isGroup: false,
    })
    .sync();
  await fyo.doc
    .getNewDoc('PricingRule', {
      appliedItems: [{ item: 'D Lamp' }],
      discountType: 'Price Discount',
      validFrom: '2026-01-01',
      validTo: '2026-12-31',
      title: 'D Lamp at 80',
      isCouponCodeBased: false,
      priceDiscountType: 'rate',
      discountRate: fyo.pesa(80),
      priority: '1',
    })
    .sync();
  await fyo.singles.AccountingSettings?.setAndSync({
    enablePricingRule: true,
    enableDiscounting: true,
    discountAccount: 'D Discounts',
  });
  const sched = { frequency: 'monthly', startDate: '2026-03-20', count: 2 };
  const template = (
    name: string,
    documentType: string,
    body: Record<string, unknown>
  ) =>
    call('create_recurring_template', {
      ...W,
      idempotencyKey: key(),
      name,
      documentType,
      body,
      ...sched,
    });
  await template('T1', 'SalesInvoice', {
    party: 'D Customer',
    items: [
      { item: 'D Item', quantity: 3, rate: '33.33', tax: 'D10' },
      { item: 'F Service', quantity: 1, rate: '0.05', tax: 'D10' },
    ],
  });
  await template('T4', 'SalesInvoice', {
    party: 'D Customer',
    items: [{ item: 'D Lamp', quantity: 2, rate: '100', tax: null }],
  });
  await template('T3', 'PurchaseInvoice', {
    party: 'D Supplier',
    items: [{ item: 'D Item', quantity: 1, rate: '250', tax: null }],
  });

  const r = await forecast(fyo, { asOf: '2026-03-20', horizon: '13weeks' });
  const items = (row: Any, side: string) =>
    row[side].items.map((l: Any) => [
      l.source,
      l.referenceName,
      l.date,
      l.expected,
      l.amount,
    ]);
  t.deepEqual(
    [items(r.rows[0], 'receipts'), items(r.rows[0], 'payments')],
    [
      [['openItems', s1, '2026-02-18', '2026-03-20', '100.00']],
      [['recurring', 'T3', '2026-03-20', '2026-03-20', '250.00']],
    ],
    'row 0: the invoice due on asOf; the purchase run dated asOf, on its date (no terms)'
  );
  t.deepEqual(
    items(r.rows[4], 'receipts'),
    [
      ['recurring', 'T1', '2026-03-20', '2026-04-19', '110.04'],
      ['recurring', 'T4', '2026-03-20', '2026-04-19', '160.00'],
    ],
    "T1 with the tax rounded on the invoice (110.04); T4 at the pricing rule's 80 (160.00); due 03-20 + 30"
  );
  t.deepEqual(
    [r.recurring.counted, r.recurring.behind],
    [6, []],
    'three templates × two runs; the run on asOf is not behind'
  );
  t.deepEqual(
    [
      r.overdue.items.map((l: Any) => [l.referenceName, l.amount]),
      r.overdue.receipts,
      r.overdue.payments,
    ],
    [
      [
        [s2, '200.00'],
        [p1, '300.00'],
      ],
      '200.00',
      '300.00',
    ],
    'due 03-19, the day before asOf, and the bill due 03-01: overdue'
  );
  t.equal(
    r.closingCashIfOverdueSettledNow,
    (Number(r.closingCash) + 200 - 300).toFixed(2),
    'settled now: + the 200 received, − the 300 paid'
  );

  // Then draft them: each forecast line is its draft.
  await call('draft_due_recurring', {
    ...W,
    idempotencyKey: key(),
    asOf: '2026-04-20',
  });
  const runs = (await fyo.db.getAllRaw('RecurringRun', {
    fields: ['parent', 'period', 'document', 'outcome'],
  })) as Any[];
  const said = [
    ...r.rows.flatMap((x: Any) => [...x.receipts.items, ...x.payments.items]),
    ...r.beyondHorizon.items,
  ].filter((l: Any) => l.source === 'recurring');
  const drafted = [];
  for (const l of said) {
    const run = runs.find(
      (x) =>
        x.parent === l.referenceName && String(x.period).slice(0, 10) === l.date
    );
    const schema =
      l.referenceName === 'T3' ? 'PurchaseInvoice' : 'SalesInvoice';
    const [doc] = (await fyo.db.getAllRaw(schema, {
      fields: ['baseGrandTotal', 'dueDate'],
      filters: { name: run?.document ?? '' },
    })) as Any[];
    drafted.push([
      l.referenceName,
      l.date,
      run?.outcome,
      fyo.pesa(String(doc?.baseGrandTotal ?? 0)).eq(fyo.pesa(l.amount)),
      // A draft with no terms has no due date: read on its date, as the
      // ageing reads it.
      (String(doc?.dueDate ?? '').slice(0, 10) || l.date) === l.expected,
    ]);
  }
  t.deepEqual(
    drafted,
    [
      ['T3', '2026-03-20', 'drafted', true, true],
      ['T1', '2026-03-20', 'drafted', true, true],
      ['T4', '2026-03-20', 'drafted', true, true],
      ['T3', '2026-04-20', 'drafted', true, true],
      ['T1', '2026-04-20', 'drafted', true, true],
      ['T4', '2026-04-20', 'drafted', true, true],
    ],
    "forecast then draft: every run's total and due date are its draft's"
  );
  const after = await forecast(fyo, { asOf: '2026-03-20', horizon: '13weeks' });
  t.deepEqual(
    [after.recurring.counted, after.drafts.length],
    [0, 6],
    'drafted: no run counts twice; the drafts are listed, in no row'
  );
  await fyo.close();
});

test('no fiscal year set: refused by name', async (t) => {
  const fyo = await newCompany('Forecast No Year');
  const [row] = (await fyo.db.getAllRaw('SingleValue', {
    fields: ['name'],
    filters: { parent: 'AccountingSettings', fieldname: 'fiscalYearStart' },
  })) as { name: string }[];
  await fyo.db.delete('SingleValue', row.name);
  try {
    await forecast(fyo, { asOf: '2026-03-10', horizon: '13weeks' });
    t.fail('answered');
  } catch (e) {
    t.deepEqual(
      [(e as AgentToolError).code, (e as Any).details?.sourceCode],
      ['BUSINESS_RULE_VIOLATION', 'NO_FISCAL_YEAR'],
      (e as Error).message
    );
  }
  await fyo.close();
});

test('close', async () => {
  await b.fyo.close();
});

/* ------------------------------------------------------------------ */
/* Read-only, over HTTP: both paths, every option, nothing written       */
/* ------------------------------------------------------------------ */

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'forecast232-'));
const dbPath = path.join(tmp, 'forecast.books.db');
const TOKEN = 'forecast-232-agent-token';
let server: RunningServer | undefined;

const sha = () =>
  ['', '-wal']
    .map((x) => dbPath + x)
    .filter((f) => fs.existsSync(f))
    .map(
      (f) =>
        `${path.basename(f)}:${createHash('sha256')
          .update(fs.readFileSync(f))
          .digest('hex')}`
    )
    .join(' ');

test('read-only: the route and its /finance/cash-forecast alias write nothing, with every option', async (t) => {
  const made = await book(dbPath);
  await made.fyo.close();
  process.env.PACIOLI_AGENT_TOOL_TOKEN = TOKEN;
  server = await startServer({
    port: 0,
    dbPath,
    newCompany: {
      companyName: 'Forecast Co',
      country: 'United States',
      fiscalYearStart: '2026-01-01',
    } as Any,
  });
  const live = getFyo();
  const tables = [
    'AccountingLedgerEntry',
    'SalesInvoice',
    'JournalEntry',
    'RecurringTemplate',
    'RecurringRun',
    'AgentToolCall',
    'AuditRecord',
    'AgentApproval',
  ];
  const counts = async () => {
    const out: Record<string, number> = {};
    for (const name of tables) out[name] = await live.db.count(name);
    return out;
  };
  const before = { files: sha(), rows: await counts() };
  const call = async (route: string, body: Record<string, unknown>) => {
    const res = await fetch(`${server!.url}${route}`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        authorization: `Bearer ${TOKEN}`,
      },
      body: JSON.stringify(body),
    });
    return { status: res.status, body: (await res.json()) as Any };
  };
  const statuses = [];
  for (const horizon of ['13weeks', '12months'])
    for (const overdue of ['separate', 'firstPeriod'])
      for (const runRate of [false, true]) {
        const input = { asOf: '2026-03-10', horizon, overdue, runRate };
        const named = await call('/api/agent-tools/get_cash_forecast', input);
        const alias = await call(
          '/api/agent-tools/finance/cash-forecast',
          input
        );
        statuses.push(named.status, alias.status);
        t.deepEqual(
          alias.body,
          named.body,
          `the alias is the same tool (${JSON.stringify(input)})`
        );
      }
  t.ok(
    statuses.every((x) => x === 200),
    'every call answers'
  );
  t.deepEqual(
    await counts(),
    before.rows,
    `no rows added (${JSON.stringify(before.rows)})`
  );
  t.equal(
    sha(),
    before.files,
    'the database and its WAL are byte for byte the same'
  );
});

test('cleanup: the server', async () => {
  await server?.close();
  delete process.env.PACIOLI_AGENT_TOOL_TOKEN;
  fs.rmSync(tmp, { recursive: true, force: true });
});
