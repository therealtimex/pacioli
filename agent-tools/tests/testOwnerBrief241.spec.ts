/**
 * Issue 241 round 1: get_owner_brief and its lines (research/advisory/
 * 06-spec-packs.md, revision 3; the lead's LEAD-OK-241.md). Checks 1, 2, 9,
 * 12 and 13 on the brief, as master stands.
 *
 * Company L (Singapore, SGD, calendar year), the spec's 6.1, by the core's
 * own documents. Capital and reserves are on the chart's Equity accounts
 * (Share Capital 100,000, Retained Earnings 189,515), not under
 * Liabilities > Capital Account (lead, Q1; the chart is #243). All names
 * and figures are made up (rule 9).
 *
 *   Opening Entry 2026-01-01: Bank 63,565; Debtors 220,000; Stock in Hand
 *     150,000; Prepayments 18,000; Plant and Machinery 800,000 less
 *     AccDep 200,000; Creditors 105,000; Accr-Sundry 7,000; Accr-CPF 9,250;
 *     GST-Output 28,800; Income Tax Payable 12,000; Secured Loans 120,000;
 *     Loans-Non Current 480,000; Share Capital 100,000; Retained Earnings
 *     189,515. The opening debtors and creditors name no party: they are
 *     settled by journal entry in the year and are in no open item.
 *   The year (journal entries unless named): payroll 25,000 a month (net
 *     20,000 on the 25th, CPF 9,250 to Accr-CPF, paid on the 14th next
 *     month); rent 8,000 on the 1st; Bank D's four repayments (30,000 +
 *     9,000 interest) on 15 Feb, May, Aug, Nov and the 120,000
 *     reclassification on 12-31; depreciation 100,000; income tax 13,515;
 *     JV-0590's 8,000 accrual; stock up 10,000; cash sales and purchases
 *     with GST each quarter (Q4: 560,000 and 210,000, so GST-Output is
 *     31,500 at the end), the quarter's net paid the month after, and
 *     150,088 of purchases without GST in November; other expenses 53,000
 *     (18,000 prepaid, 16,678 in May, 10,322 in November, 8,000 JV-0590).
 *   Invoices: C1, C2 and C3 each paid three invoices of 10,000 in the
 *     summer (C1 on the due date, C2 20 days late, C3 10 days late); open
 *     at 12-31: C1 40,000 due 12-09 (22 days overdue: group A), C2 25,000
 *     due 12-21 (10 days, within its 20: group B), C3 18,000 due 2027-01-05
 *     (its 10 days' delay: group C), O 34,100, 60,000, 40,000 and 22,900
 *     due 02-10, 02-26, 03-10, 04-09. Bills: 60,000 due 01-15, 50,000 due
 *     02-12, S9's two of 3,270 (one likely duplicate for #237; no GST line) and
 *     1,195 due 04-15. Three draft bills wait for approval.
 *   Recurring templates from 2027: rent on the 1st, CPF on the 14th, net
 *     wages on the 25th, Bank D's 37,000 every 3 months from 02-15, and
 *     the retainer to R, 32,700 on the 1st with 14 days' terms.
 *   So at 12-31: Bank 180,000 (150,000 at 09-30), the forecast's rows of
 *   6.1, and the balance sheet of 6.1 (the year was laid out first in
 *   python, with Decimal, and the first test checks it in the books).
 *
 * L2: the same books plus a dividend on 12-31, Dr Retained Earnings
 *   110,000, Cr Bank 110,000 (cash 70,000; every row 110,000 lower).
 * T (Vietnam, Circular 99): books from 2026-12-01, a December insurance
 *   accrual (3383) due 2027-01-31: D3 at asOf 2027-01-26, and the 3-month
 *   key figures refused TOO_FEW_MONTHS (a REFUSED line, the rest stands).
 */
import type { Fyo } from 'fyo';
import { companyTodaySync } from 'models/companyTimeZone';
import { resolveSetupWizardOptions } from 'server/core';
import setupInstance from 'setup/setupInstance';
import test from 'tape';
import { getTestFyo } from 'tests/helpers';
import { AgentToolError } from '../errors';
import { invokeAgentTool } from '../invoke';
import { dateFromISO } from '../money';
import { setCovenants } from '../covenants';
import { checkEquality } from './packEquality';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;

const AS_OF = '2026-12-31';
const BANK = 'Bank D Current Account';

const read = async (fyo: Fyo, tool: string, input: Record<string, unknown>) =>
  (await invokeAgentTool(fyo, tool, input)).result as Any;
const brief = (fyo: Fyo, input: Record<string, unknown> = { asOf: AS_OF }) =>
  read(fyo, 'get_owner_brief', input);
let seq = 0;
const write = (fyo: Fyo, tool: string, input: Record<string, unknown>) =>
  read(fyo, tool, {
    idempotencyKey: `brief241-${tool}-${++seq}`,
    agentId: 'brief-agent',
    reason: 'issue 241 fixture',
    ...input,
  });

const line = (pack: Any, id: string) => {
  const l = pack.lines.find((x: Any) => x.id === id);
  if (!l) throw new Error(`no line ${id}`);
  return l;
};

/* ------------------------------------------------------------------ */
/* Building the books                                                  */
/* ------------------------------------------------------------------ */

async function submitted(fyo: Fyo, schema: string, values: Any, items?: Any[]) {
  const doc = fyo.doc.getNewDoc(schema, values);
  for (const i of items ?? []) await doc.append('items', i);
  await doc.sync();
  await doc.submit();
  return doc.name!;
}

type L = [account: string, debit: number | string, credit: number | string];
async function je(
  fyo: Fyo,
  date: string,
  lines: L[],
  entryType = 'Journal Entry'
) {
  const doc = fyo.doc.getNewDoc('JournalEntry', {
    entryType,
    date: dateFromISO(date),
    userRemark: 'synthetic',
  });
  for (const [account, debit, credit] of lines)
    await doc.append('accounts', {
      account,
      debit: fyo.pesa(debit),
      credit: fyo.pesa(credit),
    });
  await doc.sync();
  await doc.submit();
  return doc.name!;
}

const sale = (
  fyo: Fyo,
  party: string,
  date: string,
  due: string,
  amount: number
) =>
  submitted(
    fyo,
    'SalesInvoice',
    { party, date: dateFromISO(date), dueDate: dateFromISO(due) },
    [{ item: 'Lantern Service', quantity: 1, rate: fyo.pesa(amount) }]
  );

const bill = (
  fyo: Fyo,
  party: string,
  date: string,
  due: string,
  amount: number
) =>
  submitted(
    fyo,
    'PurchaseInvoice',
    { party, date: dateFromISO(date), dueDate: dateFromISO(due) },
    [{ item: 'Lantern Service', quantity: 1, rate: fyo.pesa(amount) }]
  );

async function receive(
  fyo: Fyo,
  party: string,
  date: string,
  invoice: string,
  amount: number
) {
  const doc = fyo.doc.getNewDoc('Payment', {
    party,
    date: dateFromISO(date),
    paymentType: 'Receive',
    paymentMethod: 'Cash',
    account: 'Debtors',
    paymentAccount: BANK,
    amount: fyo.pesa(amount),
  });
  await doc.append('for', {
    referenceType: 'SalesInvoice',
    referenceName: invoice,
    amount: fyo.pesa(amount),
  });
  await doc.sync();
  await doc.submit();
}

async function template(
  fyo: Fyo,
  name: string,
  documentType: string,
  body: Record<string, unknown>,
  startDate: string,
  interval = 1
) {
  await fyo.doc
    .getNewDoc('RecurringTemplate', {
      name,
      documentType,
      body: JSON.stringify(body),
      frequency: 'monthly',
      interval,
      startDate: dateFromISO(startDate),
      dayOfMonth: Number(startDate.slice(8)),
    })
    .sync();
}

async function party(
  fyo: Fyo,
  name: string,
  role: 'Customer' | 'Supplier',
  extra: Any = {}
) {
  await fyo.doc
    .getNewDoc('Party', {
      name,
      role,
      defaultAccount: role === 'Customer' ? 'Debtors' : 'Creditors',
      ...extra,
    })
    .sync();
}

const opened: Fyo[] = [];

async function companyL(opts: { dividend?: boolean } = {}): Promise<Fyo> {
  const fyo = getTestFyo();
  opened.push(fyo);
  const options = await resolveSetupWizardOptions(fyo, {
    companyName: opts.dividend
      ? 'Sample Lantern Two Pte. Ltd.'
      : 'Sample Lantern Pte. Ltd.',
    bankName: BANK,
    country: 'Singapore',
    fiscalYearStart: '2026-01-01',
  } as Any);
  await setupInstance(':memory:', options, fyo);
  await fyo.doc
    .getNewDoc('Account', {
      name: 'Income Tax',
      parentAccount: 'Tax Expenses',
      rootType: 'Expense',
      accountType: 'Tax',
      isGroup: false,
    })
    .sync();
  await fyo.doc
    .getNewDoc('Item', {
      name: 'Lantern Service',
      rate: fyo.pesa(1),
      for: 'Both',
      itemType: 'Service',
      incomeAccount: 'Sales Income',
      expenseAccount: 'Cost of Sales',
    })
    .sync();
  for (const c of ['Customer C1', 'Customer C2', 'Customer C3', 'Customer O'])
    await party(fyo, c, 'Customer');
  await party(fyo, 'Retainer Client R', 'Customer', { paymentTermDays: 14 });
  for (const s of ['Supplier P', 'Supplier S9', 'Supplier Q'])
    await party(fyo, s, 'Supplier');

  await je(
    fyo,
    '2026-01-01',
    [
      [BANK, 63565, 0],
      ['Debtors', 220000, 0],
      ['Stock in Hand', 150000, 0],
      ['Prepayments', 18000, 0],
      ['Plant and Machinery', 800000, 0],
      ['AccDep-Plant and Machinery', 0, 200000],
      ['Creditors', 0, 105000],
      ['Accr-Sundry', 0, 7000],
      ['Accr-CPF', 0, 9250],
      ['GST-Output', 0, 28800],
      ['Income Tax Payable', 0, 12000],
      ['Secured Loans', 0, 120000],
      ['Loans-Non Current', 0, 480000],
      ['Share Capital', 0, 100000],
      ['Retained Earnings', 0, 189515],
    ],
    'Opening Entry'
  );
  // The opening items, settled.
  await je(fyo, '2026-01-20', [
    [BANK, 220000, 0],
    ['Debtors', 0, 220000],
  ]);
  await je(fyo, '2026-01-20', [
    ['Accr-Sundry', 7000, 0],
    [BANK, 0, 7000],
  ]);
  await je(fyo, '2026-01-14', [
    ['Accr-CPF', 9250, 0],
    [BANK, 0, 9250],
  ]);
  await je(fyo, '2026-01-31', [
    ['GST-Output', 28800, 0],
    [BANK, 0, 28800],
  ]);
  await je(fyo, '2026-08-20', [
    ['Creditors', 105000, 0],
    [BANK, 0, 105000],
  ]);
  await je(fyo, '2026-09-25', [
    ['Income Tax Payable', 12000, 0],
    [BANK, 0, 12000],
  ]);
  // Payroll and rent.
  for (let m = 1; m <= 12; m++) {
    const mm = String(m).padStart(2, '0');
    await je(fyo, `2026-${mm}-01`, [
      ['Rental-Premises', 8000, 0],
      [BANK, 0, 8000],
    ]);
    await je(fyo, `2026-${mm}-25`, [
      ['Salary-Non Executive-Full Time', 25000, 0],
      ['CPF', 4250, 0],
      [BANK, 0, 20000],
      ['Accr-CPF', 0, 9250],
    ]);
    if (m >= 2)
      await je(fyo, `2026-${mm}-14`, [
        ['Accr-CPF', 9250, 0],
        [BANK, 0, 9250],
      ]);
  }
  // Bank D's loan.
  for (const m of ['02', '05', '08', '11'])
    await je(fyo, `2026-${m}-15`, [
      ['Secured Loans', 30000, 0],
      ['Interest on Loan', 9000, 0],
      [BANK, 0, 39000],
    ]);
  await je(fyo, '2026-12-31', [
    ['Loans-Non Current', 120000, 0],
    ['Secured Loans', 0, 120000],
  ]);
  // Other expenses.
  await je(fyo, '2026-06-30', [
    ['General Expenses', 18000, 0],
    ['Prepayments', 0, 18000],
  ]);
  await je(fyo, '2026-05-20', [
    ['General Expenses', 16678, 0],
    [BANK, 0, 16678],
  ]);
  await je(fyo, '2026-11-25', [
    ['General Expenses', 10322, 0],
    [BANK, 0, 10322],
  ]);
  await je(fyo, '2026-12-20', [
    ['Prepayments', 20000, 0],
    [BANK, 0, 20000],
  ]);
  await je(fyo, '2026-12-31', [
    ['General Expenses', 8000, 0],
    ['Accr-Sundry', 0, 8000],
  ]);
  await je(fyo, '2026-12-31', [
    ['Dep-Plant & Machinery', 100000, 0],
    ['AccDep-Plant and Machinery', 0, 100000],
  ]);
  await je(fyo, '2026-12-31', [
    ['Income Tax', 13515, 0],
    ['Income Tax Payable', 0, 13515],
  ]);
  await je(fyo, '2026-12-31', [
    ['Stock in Hand', 10000, 0],
    ['Cost of Sales', 0, 10000],
  ]);
  // Cash sales and purchases with GST, by quarter; each net paid next month.
  const quarters: [string, number, number, string | null][] = [
    ['02', 370000, 294089, '2026-04-28'],
    ['05', 370000, 294088, '2026-07-28'],
    ['08', 370000, 144000, '2026-10-28'],
    ['11', 560000, 210000, null],
  ];
  for (const [mid, sales, purchases, paidOn] of quarters) {
    // Cents, exactly: 9% of a whole amount has at most two places.
    const c = (x: number, pct: number) => ((x * pct) / 100).toFixed(2);
    const out = c(sales, 9);
    const inp = c(purchases, 9);
    await je(fyo, `2026-${mid}-15`, [
      [BANK, c(sales, 109), 0],
      ['Sales Income', 0, sales],
      ['GST-Output', 0, out],
    ]);
    await je(fyo, `2026-${mid}-15`, [
      ['Cost of Sales', purchases, 0],
      ['GST-Input', inp, 0],
      [BANK, 0, c(purchases, 109)],
    ]);
    const end = `2026-${String(Number(mid) + 1).padStart(2, '0')}-28`;
    await je(fyo, end, [
      ['GST-Output', inp, 0],
      ['GST-Input', 0, inp],
    ]);
    if (paidOn) {
      const net =
        (Math.round(Number(out) * 100) - Math.round(Number(inp) * 100)) / 100;
      await je(fyo, paidOn, [
        ['GST-Output', net.toFixed(2), 0],
        [BANK, 0, net.toFixed(2)],
      ]);
    }
  }
  await je(fyo, '2026-11-20', [
    ['Cost of Sales', 150088, 0],
    [BANK, 0, 150088],
  ]);
  // How C1, C2 and C3 pay: three invoices each, paid 0, 20 and 10 days late.
  const history: [string, number, number][] = [
    ['Customer C1', 1, 0],
    ['Customer C2', 5, 20],
    ['Customer C3', 10, 10],
  ];
  for (const [c, day, late] of history)
    for (const m of [6, 7, 8]) {
      const date = `2026-0${m}-${String(day).padStart(2, '0')}`;
      const due = addDays(date, 30);
      const inv = await sale(fyo, c, date, due, 10000);
      await receive(fyo, c, addDays(due, late), inv, 10000);
    }
  // Open at 12-31.
  await sale(fyo, 'Customer C1', '2026-11-09', '2026-12-09', 40000);
  await sale(fyo, 'Customer C2', '2026-11-21', '2026-12-21', 25000);
  await sale(fyo, 'Customer C3', '2026-12-06', '2027-01-05', 18000);
  await sale(fyo, 'Customer O', '2026-12-11', '2027-02-10', 34100);
  await sale(fyo, 'Customer O', '2026-12-27', '2027-02-26', 60000);
  await sale(fyo, 'Customer O', '2026-12-10', '2027-03-10', 40000);
  await sale(fyo, 'Customer O', '2026-12-10', '2027-04-09', 22900);
  await bill(fyo, 'Supplier P', '2026-12-16', '2027-01-15', 60000);
  await bill(fyo, 'Supplier P', '2026-12-13', '2027-02-12', 50000);
  await bill(fyo, 'Supplier S9', '2026-12-12', '2027-04-15', 3270);
  await bill(fyo, 'Supplier S9', '2026-12-15', '2027-04-15', 3270);
  await bill(fyo, 'Supplier P', '2026-12-20', '2027-04-15', 1195);
  // Three draft bills waiting for approval (in no figure).
  for (const amount of [1200, 2400, 3600]) {
    const doc = fyo.doc.getNewDoc('PurchaseInvoice', {
      party: 'Supplier Q',
      date: dateFromISO('2026-12-30'),
    });
    await doc.append('items', {
      item: 'Lantern Service',
      quantity: 1,
      rate: fyo.pesa(amount),
    });
    await doc.sync();
    await write(fyo, 'request_approval', {
      schemaName: 'PurchaseInvoice',
      name: doc.name,
    });
  }
  // What drives the forecast from 2027.
  await template(
    fyo,
    'Rent',
    'JournalEntry',
    {
      lines: [
        { account: 'Rental-Premises', debit: '8000.00' },
        { account: BANK, credit: '8000.00' },
      ],
    },
    '2027-01-01'
  );
  await template(
    fyo,
    'CPF',
    'JournalEntry',
    {
      lines: [
        { account: 'Accr-CPF', debit: '9250.00' },
        { account: BANK, credit: '9250.00' },
      ],
    },
    '2027-01-14'
  );
  await template(
    fyo,
    'Net wages',
    'JournalEntry',
    {
      lines: [
        { account: 'Salary-Non Executive-Full Time', debit: '25000.00' },
        { account: 'CPF', debit: '4250.00' },
        { account: BANK, credit: '20000.00' },
        { account: 'Accr-CPF', credit: '9250.00' },
      ],
    },
    '2027-01-25'
  );
  await template(
    fyo,
    'Bank D repayment',
    'JournalEntry',
    {
      lines: [
        { account: 'Secured Loans', debit: '30000.00' },
        { account: 'Interest on Loan', debit: '7000.00' },
        { account: BANK, credit: '37000.00' },
      ],
    },
    '2027-02-15',
    3
  );
  await template(
    fyo,
    'Retainer',
    'SalesInvoice',
    {
      party: 'Retainer Client R',
      items: [
        { item: 'Lantern Service', quantity: 1, rate: '32700.00', tax: null },
      ],
    },
    '2027-01-01'
  );
  if (opts.dividend)
    await je(fyo, '2026-12-31', [
      ['Retained Earnings', 110000, 0],
      [BANK, 0, 110000],
    ]);
  return fyo;
}

function addDays(iso: string, days: number) {
  return new Date(Date.parse(`${iso}T00:00:00Z`) + days * 86_400_000)
    .toISOString()
    .slice(0, 10);
}

/** Counts of every table (check 12). */
async function counts(fyo: Fyo) {
  const out: Record<string, number> = {};
  for (const [name, schema] of Object.entries(fyo.schemaMap)) {
    if (!schema || schema.isSingle || schema.isAbstract) continue;
    try {
      out[name] = (
        (await fyo.db.getAllRaw(name, { fields: ['name'] })) as unknown[]
      ).length;
    } catch {
      continue;
    }
  }
  return out;
}

async function inZone<T>(zone: string, fn: () => Promise<T>): Promise<T> {
  const before = process.env.TZ;
  process.env.TZ = zone;
  try {
    return await fn();
  } finally {
    if (before === undefined) delete process.env.TZ;
    else process.env.TZ = before;
  }
}

/* ------------------------------------------------------------------ */
/* Company L                                                           */
/* ------------------------------------------------------------------ */

let l: Fyo;
let lBrief: Any;

test('L: the books of 6.1 (balance sheet, profit and cash at 09-30)', async (t) => {
  l = await companyL();
  const bs = await read(l, 'get_balance_sheet', { date: AS_OF });
  t.deepEqual(
    [bs.totalAsset, bs.totalLiability, bs.totalEquity].map(String),
    ['1100000.00', '660000.00', '440000.00'],
    "assets 1,100,000 = liabilities 660,000 + equity 440,000 (Share Capital, Retained Earnings and the year's profit)"
  );
  const pl = await read(l, 'get_profit_and_loss', {
    fromDate: '2026-01-01',
    toDate: AS_OF,
    periodicity: 'none',
  });
  t.equal(String(pl.netProfit.total), '150485.00', 'net profit 150,485');
  const f = await read(l, 'get_cash_forecast', {
    asOf: '2026-09-30',
    horizon: '13weeks',
  });
  t.equal(f.openingCash, '150000.00', 'cash 150,000 at 09-30');
});

test("check 2: L's brief at 2026-12-31, the lines of 6.2 built on master", async (t) => {
  lBrief = await brief(l);
  t.equal(lBrief.asOf, AS_OF);
  t.equal(lBrief.currency, 'SGD');
  t.equal(
    line(lBrief, 'cash.now').value,
    '180000.00',
    "cash now 180,000: the forecast's openingCash"
  );
  t.deepEqual(line(lBrief, 'cash.now').source, {
    tool: 'get_cash_forecast',
    input: { asOf: AS_OF, horizon: '13weeks', timing: 'dueDate' },
    path: 'openingCash',
  });
  t.deepEqual(
    Array.from({ length: 13 }, (_, i) => line(lBrief, `cash.week[${i}]`).value),
    [
      '172000.00',
      '190000.00',
      '153450.00',
      '153450.00',
      '133450.00',
      '125450.00',
      '100300.00',
      '96000.00',
      '136000.00',
      '128000.00',
      '158750.00',
      '191450.00',
      '171450.00',
    ],
    'the 13 rows of 6.1'
  );
  const lowest = line(lBrief, 'cash.lowestWeek');
  t.deepEqual(
    [lowest.value, lowest.chosen, lowest.detail],
    [
      '96000.00',
      'cash.week[7]',
      { fromDate: '2027-02-15', toDate: '2027-02-21' },
    ],
    "the lowest week is row 8, 15–21 Feb 2027, at 96,000 (the forecast's own row)"
  );
  t.equal(
    lowest.sentence.en,
    'Lowest week ahead: 15 Feb–21 Feb 2027, closing cash 96,000 (tax payments are not included)'
  );
  t.deepEqual(
    [
      line(lBrief, 'cash.runway').value,
      line(lBrief, 'cash.runway').source.input,
    ],
    ['notBurning', { asOf: AS_OF, months: 3 }],
    'runway not burning (key figures over 3 months)'
  );
  t.deepEqual(
    [0, 1, 2].map((i) => {
      const x = line(lBrief, `chase.item[${i}]`);
      return [x.detail.party, x.value, x.detail.group, x.detail.daysOverdue];
    }),
    [
      ['Customer C1', '40000.00', 'A', 22],
      ['Customer C2', '25000.00', 'B', 10],
      ['Customer C3', '18000.00', 'C', 0],
    ],
    'chase C1 (A, 22 days, later than usual), C2 (B), C3 (C, due 5 Jan)'
  );
  t.equal(
    line(lBrief, 'chase.item[0]').sentence.en,
    'Customer C1 40,000 (' +
      line(lBrief, 'chase.item[0]').detail.invoice +
      ', group A, 22 days overdue, later than usual)'
  );
  t.equal(
    line(lBrief, 'chase.item[2]').sentence.en,
    'Customer C3 18,000 (' +
      line(lBrief, 'chase.item[2]').detail.invoice +
      ', group C, due Tue 5 Jan, usually paid late)'
  );
  t.equal(line(lBrief, 'chase.more').value, 0, '"more" = 0');
  t.equal(line(lBrief, 'chase.total').value, '83000.00', 'chase total 83,000');
  t.deepEqual(
    [
      line(lBrief, 'waiting.approvals').value,
      line(lBrief, 'waiting.batches').value,
      line(lBrief, 'waiting.total').value,
    ],
    [3, 0, '3'],
    '3 approvals and 0 batches wait'
  );
  const named = line(lBrief, 'waiting.approval[0]');
  t.deepEqual(
    named.sentence,
    {
      en: `bill ${named.value}, to post`,
      vi: `hoá đơn mua vào ${named.value}, chờ ghi sổ`,
    },
    "the first three named, in the owner's words"
  );
  t.deepEqual(
    lBrief.decisions.map((d: Any) => d.rule),
    ['D2', 'D4', 'D5'],
    "D2, D4 and D5, in that order (D1 waits for round 2's minimum cash; D3 does not fire)"
  );
  // Issue 237 round 2: the journal entries this company's books were written
  // with outside the tools (origin unknown, nothing attached) are read by
  // the manual-entry rules, so the count is the log's, added.
  const fLog = await read(l, 'get_control_findings', {
    fromDate: '2026-01-01',
    toDate: AS_OF,
    status: 'open',
  });
  const openTotal = Object.values(fLog.counts as Record<string, Any>).reduce(
    (n: number, c: Any) => n + c.open,
    0
  );
  t.ok(openTotal > 1, `${openTotal} open findings in the log`);
  t.deepEqual(
    lBrief.decisions.map((d: Any) => d.sentence.en),
    [
      'Chase Customer C1, Customer C2 and Customer C3 (total 83,000).',
      `Review ${openTotal} control findings.`,
      '3 items wait for your approval.',
    ]
  );
  t.deepEqual(
    lBrief.decisions.map((d: Any) => d.sentence.vi),
    [
      'Đòi nợ Customer C1, Customer C2 và Customer C3 (tổng 83.000).',
      `Xem lại ${openTotal} phát hiện kiểm soát.`,
      '3 mục đang chờ bạn duyệt.',
    ]
  );
  t.notOk(lBrief.nothingToDecide);
  // Findings: S9's two bills of 3,270, three days apart, are one likely
  // duplicate (#237 round 1); round 2's rules add the journal entries.
  const findingsIn = { fromDate: '2026-01-01', toDate: AS_OF, status: 'open' };
  t.deepEqual(
    line(lBrief, 'findings.open.DUPLICATE_BILL').source,
    {
      tool: 'get_control_findings',
      input: findingsIn,
      path: 'counts.DUPLICATE_BILL.open',
    },
    'findings over the 365 days ending asOf'
  );
  t.deepEqual(
    [
      'findings.open.DUPLICATE_BILL',
      'findings.open.DUPLICATE_PAYMENT',
      'findings.total',
    ].map((id) => line(lBrief, id).value),
    [1, 0, String(openTotal)],
    '1 duplicate bill, 0 duplicate payments; the total is every rule’s'
  );
  const dup = line(lBrief, 'findings.item[0]');
  const s9 = dup.detail.subject.map((x: Any) => x.name);
  t.deepEqual(
    [
      dup.detail.rule,
      dup.detail.strength,
      dup.detail.subject.map((x: Any) => [x.party, x.amount]),
    ],
    [
      'DUPLICATE_BILL',
      'likely',
      [
        ['Supplier S9', '3270.00'],
        ['Supplier S9', '3270.00'],
      ],
    ],
    "S9's two bills"
  );
  t.deepEqual(dup.sentence, {
    en: `Likely duplicate bills: ${s9[0]} and ${s9[1]} from Supplier S9, 3,270 each`,
    vi: `Nghi trùng hoá đơn mua vào: ${s9[0]} và ${s9[1]} của Supplier S9, mỗi chứng từ 3.270`,
  });
  // Verifier r1 S4: why a bill can't be checked exactly is said in words,
  // its code beside them.
  const cannot = lBrief.unknowns.filter((u: Any) =>
    u.source?.path?.startsWith('cannotCheck.')
  );
  t.ok(cannot.length >= 1, "findings' cannotCheck is in the unknowns");
  t.notOk(
    cannot.some((u: Any) => /\bno[A-Z]/.test(u.sentence.en + u.sentence.vi)),
    'no code in the words'
  );
  t.deepEqual(
    ['findings.item[2]', 'findings.item[3]'].map((id) =>
      lBrief.lines.some((x: Any) => x.id === id)
    ),
    [true, false],
    'the first three findings named'
  );
  const third = line(lBrief, 'findings.item[2]');
  t.notOk(
    /[A-Z]{3,}_/.test(third.sentence.en + third.sentence.vi),
    `a round 2 finding in words, no rule code: ${third.sentence.en}`
  );
  const f = await read(l, 'get_cash_forecast', {
    asOf: AS_OF,
    horizon: '13weeks',
  });
  t.deepEqual(
    lBrief.unknowns
      .filter((u: Any) => u.source?.tool === 'get_cash_forecast')
      .map((u: Any) => u.sentence.en),
    f.cannotKnow,
    "the unknowns quote the forecast's cannotKnow, whole"
  );
});

test("check 9: spendable and covenants are NOT_BUILT; nothing stands in (Singapore's tax: #235 round 2)", async (t) => {
  const nb = (id: string) => {
    const x = line(lBrief, id);
    return [x.status, x.reason, x.issue, 'value' in x];
  };
  t.deepEqual(nb('cash.spendable'), [
    'unavailable',
    'NOT_BUILT',
    '#235 round 3',
    false,
  ]);
  t.deepEqual(nb('covenants.status'), [
    'unavailable',
    'NOT_BUILT',
    '#241 round 2',
    false,
  ]);
  t.deepEqual(
    line(lBrief, 'covenants.status').sentence,
    {
      en: 'Covenants at their last test: not built yet (#241 round 2)',
      vi: 'Cam kết tại lần kiểm tra gần nhất: chưa xây dựng (#241 round 2)',
    },
    'it says what it is and which issue builds it'
  );
  t.notOk(
    lBrief.lines.some((x: Any) => x.id === 'tax.obligations'),
    "Singapore's tax: read from get_tax_calendar (#235 round 2), not NOT_BUILT"
  );
  t.ok(
    lBrief.unknowns.some(
      (u: Any) =>
        u.source?.tool === 'get_tax_calendar' &&
        /^GST: not known \(the GST accounting period/.test(u.sentence.en)
    ),
    "the calendar's unknown GST period is in what we don't know"
  );
  t.deepEqual(
    lBrief.unknowns
      .filter((u: Any) => u.from === 'line')
      .map((u: Any) => u.line),
    ['cash.spendable', 'covenants.status'],
    "each unavailable line is in what we don't know"
  );
  t.deepEqual(
    lBrief.sections.map((s: Any) => s.id),
    ['cash', 'chase', 'tax', 'findings', 'waiting', 'covenants'],
    'the sections of 4.3'
  );
});

test("check 1: L's brief, every line equal to its source or its formula", async (t) => {
  const n = await checkEquality(t, l, lBrief, 'L');
  t.ok(n >= 25, `${n} lines`);
});

test('check 12: the brief writes nothing', async (t) => {
  const before = await counts(l);
  await brief(l);
  await brief(l, {});
  t.deepEqual(await counts(l), before, "every table's row count unchanged");
});

test('check 13: the same brief in Ho Chi Minh City and Los Angeles', async (t) => {
  const a = await inZone('Asia/Ho_Chi_Minh', () => brief(l));
  const b = await inZone('America/Los_Angeles', () => brief(l));
  t.equal(JSON.stringify(a), JSON.stringify(b), 'byte for byte');
  t.equal(JSON.stringify(a), JSON.stringify(lBrief), 'and as read first');
});

test("asOf defaults to the company's today", async (t) => {
  const r = await brief(l, {});
  t.equal(r.asOf, companyTodaySync(l));
});

/* ------------------------------------------------------------------ */
/* Company L2: the dividend                                            */
/* ------------------------------------------------------------------ */

test('L2: D1 fires below 0, in the week of 15 February', async (t) => {
  const l2 = await companyL({ dividend: true });
  const r = await brief(l2);
  t.equal(line(r, 'cash.now').value, '70000.00', 'cash 70,000');
  t.equal(line(r, 'cash.week[0]').value, '62000.00', 'row 1 62,000');
  t.deepEqual(
    [line(r, 'cash.lowestWeek').value, line(r, 'cash.lowestWeek').chosen],
    ['-14000.00', 'cash.week[7]'],
    'row 8 at −14,000, the lowest'
  );
  t.deepEqual(
    r.decisions.map((d: Any) => d.rule),
    ['D1', 'D2', 'D4', 'D5']
  );
  t.deepEqual(r.decisions[0], {
    rule: 'D1',
    lines: ['cash.lowestWeek'],
    sentence: {
      en: 'Cash falls to −14,000 in the week of 15 Feb, below 0: plan now.',
      vi: 'Tiền giảm còn −14.000 trong tuần từ 15/02, dưới 0: cần lên kế hoạch ngay.',
    },
  });
  await checkEquality(t, l2, r, 'L2');
});

/* ------------------------------------------------------------------ */
/* Company T: Vietnam                                                  */
/* ------------------------------------------------------------------ */

let tv: Fyo;

/** The first leaf numbered under `prefix` ("411" → 41111 …); the bank by type. */
async function leaf(fyo: Fyo, prefix: string) {
  const rows = (await fyo.db.getAllRaw('Account', {
    fields: ['name', 'accountNumber', 'accountType'],
    filters: { isGroup: false },
    orderBy: 'accountNumber',
    order: 'asc',
  })) as { name: string; accountNumber?: string; accountType?: string }[];
  const hit =
    prefix === 'bank'
      ? rows.find((r) => r.accountType === 'Bank')
      : rows.find((r) => String(r.accountNumber ?? '').startsWith(prefix));
  if (!hit) throw new Error(`no leaf under ${prefix}`);
  return hit.name;
}

test('T (Vietnam): the tax lines come from #235 r1, D3 within 7 days; a refused source stands alone', async (t) => {
  tv = getTestFyo();
  opened.push(tv);
  const options = await resolveSetupWizardOptions(tv, {
    companyName: 'Công ty Mẫu Sen Hồng',
    bankName: 'Ngân hàng Mẫu',
    country: 'Vietnam',
    currency: 'VND',
    organizationType: 'tt99',
    fiscalYearStart: '2026-01-01',
  } as Any);
  await setupInstance(':memory:', options, tv);
  const a = (n: string) => leaf(tv, n);
  await je(
    tv,
    '2026-12-01',
    [
      [await a('bank'), 500_000_000, 0],
      [await a('411'), 0, 500_000_000],
    ],
    'Opening Entry'
  );
  await je(tv, '2026-12-31', [
    [await a('6427'), 20_000_000, 0],
    [await a('3383'), 0, 3_500_000],
    [await a('3341'), 0, 16_500_000],
  ]);
  const asOf = '2027-01-26';
  const r = await brief(tv, { asOf });
  t.notOk(
    r.lines.some((x: Any) => x.id === 'tax.obligations'),
    'Vietnam: not NOT_BUILT'
  );
  const due = r.lines.filter((x: Any) => x.id.startsWith('tax.due'));
  t.ok(due.length >= 1, `${due.length} obligation(s) due within 30 days`);
  const bhxh = due.find(
    (x: Any) => x.detail.kind === 'insurance' && x.value === '3500000.00'
  );
  t.ok(bhxh, "December's insurance, 3,500,000");
  t.equal(
    bhxh?.detail.date.used,
    '2027-01-31',
    'due 2027-01-31, as the calendar dates it'
  );
  const d3 = r.decisions.filter((d: Any) => d.rule === 'D3');
  t.ok(
    d3.some((d: Any) => d.lines[0] === bhxh?.id),
    'D3 fires on it'
  );
  t.deepEqual(
    bhxh?.sentence,
    {
      en: 'social, health and unemployment insurance for Dec 2026: 3,500,000, due Sun 31 Jan 2027',
      vi: 'BHXH, BHYT, BHTN tháng 12/2026: 3.500.000, hạn Chủ nhật 31/01/2027',
    },
    'its words, from its kind and period'
  );
  t.deepEqual(
    d3.find((d: Any) => d.lines[0] === bhxh?.id)?.sentence,
    {
      en: 'Pay social, health and unemployment insurance for Dec 2026 3,500,000 by Sun 31 Jan 2027.',
      vi: 'Nộp BHXH, BHYT, BHTN tháng 12/2026 3.500.000 trước Chủ nhật 31/01/2027.',
    },
    'D3, with its weekday date'
  );
  const runway = line(r, 'cash.runway');
  t.deepEqual(
    [runway.status, runway.reason, runway.code],
    ['unavailable', 'REFUSED', 'TOO_FEW_MONTHS'],
    'the key figures refuse TOO_FEW_MONTHS: the runway line is REFUSED with the code'
  );
  t.equal(
    runway.sentence.en,
    'Runway: not available, the source refused (TOO_FEW_MONTHS)',
    'and says why'
  );
  t.equal(
    line(r, 'chase.more').sentence.en,
    'Nothing to chase this week',
    'an empty chase list says so'
  );
  t.equal(
    line(r, 'cash.now').status,
    'available',
    'and the rest of the brief stands'
  );
  t.ok(
    r.unknowns.some((u: Any) => u.line === 'cash.runway'),
    "in what we don't know"
  );
  t.ok(
    r.unknowns.some((u: Any) => u.source?.tool === 'get_tax_calendar'),
    "with the tax calendar's own cannotKnow quoted"
  );
  await checkEquality(t, tv, r, 'T');

  // Verifier r1 S3: past its due date the obligation is late, not due "by".
  const late = await brief(tv, { asOf: '2027-02-03' });
  const lateBhxh = late.lines.find(
    (x: Any) =>
      x.id.startsWith('tax.due') &&
      x.detail.kind === 'insurance' &&
      x.value === '3500000.00'
  );
  t.equal(lateBhxh?.detail.status, 'overdue', 'at 2027-02-03 it is overdue');
  t.deepEqual(
    late.decisions.find((d: Any) => d.lines[0] === lateBhxh?.id)?.sentence,
    {
      en: 'Pay social, health and unemployment insurance for Dec 2026 3,500,000, overdue since Sun 31 Jan 2027.',
      vi: 'Nộp BHXH, BHYT, BHTN tháng 12/2026 3.500.000, quá hạn từ Chủ nhật 31/01/2027.',
    },
    'D3 on an overdue obligation says since when, as its line does'
  );
  await checkEquality(t, tv, late, 'T late');
});

test("6.2 D1: below Bank D's saved minimum cash of 100,000 (round 2a)", async (t) => {
  const saved = await setCovenants(l, {
    lender: 'Bank D',
    covenants: [
      {
        measure: 'currentRatio',
        comparator: '>=',
        threshold: '1.50',
        testFrequency: 'quarterly',
      },
      {
        measure: 'debtToEquity',
        comparator: '<=',
        threshold: '2.00',
        testFrequency: 'quarterly',
      },
      {
        measure: 'dscr',
        comparator: '>=',
        threshold: '1.25',
        testFrequency: 'quarterly',
      },
      {
        measure: 'minimumCash',
        comparator: '>=',
        threshold: '100000',
        testFrequency: 'monthly',
      },
    ],
    loanAccounts: ['Secured Loans', 'Loans-Non Current'],
    interestAccounts: ['Interest on Loan'],
    approverId: 'Owner (synthetic)',
    approverKind: 'human',
    reason: "Bank D's facility letter (synthetic)",
  });
  t.ok(
    saved.changed && /^APA-\d+$/.test(String(saved.actionId)),
    'saved by the owner'
  );
  const r = await brief(l);
  const min = line(r, 'covenants.minimumCash[0]');
  t.deepEqual(
    [min.value, min.source.path, min.detail.lender, min.detail.actionId],
    ['100000', 'sets[0].covenants[3].threshold', 'Bank D', saved.actionId],
    "the minimum, from the owner's saved set, with its version"
  );
  t.deepEqual(min.sentence, {
    en: "Bank D's minimum cash: 100,000",
    vi: 'Mức tiền tối thiểu của Bank D: 100.000',
  });
  const d1 = r.decisions.find((d: Any) => d.rule === 'D1');
  t.deepEqual(
    d1?.lines,
    ['cash.lowestWeek', 'covenants.minimumCash[0]'],
    'D1 rests on both'
  );
  t.deepEqual(
    d1?.sentence,
    {
      en: "Cash falls to 96,000 in the week of 15 Feb, below your bank's minimum of 100,000: plan now.",
      vi: 'Tiền giảm còn 96.000 trong tuần từ 15/02, dưới mức tối thiểu ngân hàng yêu cầu là 100.000: cần lên kế hoạch ngay.',
    },
    "6.2's D1"
  );
  t.deepEqual(
    r.decisions.map((d: Any) => d.rule),
    ['D1', 'D2', 'D4', 'D5'],
    'D1 first'
  );
  t.ok(
    r.sections
      .find((x: Any) => x.id === 'covenants')
      .lines.includes('covenants.minimumCash[0]'),
    'in the covenants section'
  );
  await checkEquality(t, l, r, 'L with Bank D');
  // A lower minimum than the lowest week: no D1 (cash stays at or above it).
  await setCovenants(l, {
    lender: 'Bank D',
    covenants: [
      {
        measure: 'minimumCash',
        comparator: '>=',
        threshold: '96000',
        testFrequency: 'monthly',
      },
    ],
    approverId: 'Owner (synthetic)',
    approverKind: 'human',
    reason: 'the minimum, lowered (synthetic)',
  });
  const r2 = await brief(l);
  t.notOk(
    r2.decisions.some((d: Any) => d.rule === 'D1'),
    'equal to the minimum is not below it'
  );
  t.end();
});

test('no fiscal year: the whole brief is refused NO_FISCAL_YEAR', async (t) => {
  const [row] = (await tv.db.getAllRaw('SingleValue', {
    fields: ['name'],
    filters: { parent: 'AccountingSettings', fieldname: 'fiscalYearStart' },
  })) as { name: string }[];
  await tv.db.delete('SingleValue', row.name);
  try {
    await brief(tv, { asOf: AS_OF });
    t.fail('answered');
  } catch (e) {
    t.ok(e instanceof AgentToolError);
    t.deepEqual(
      [(e as AgentToolError).code, (e as AgentToolError).details?.sourceCode],
      ['BUSINESS_RULE_VIOLATION', 'NO_FISCAL_YEAR']
    );
  }
});

test('close', async () => {
  for (const f of opened) await f.close();
});
