/**
 * Pacioli #103 round 2 (lead core-task r98; plan team/core-dev/
 * plan-103-payroll-taxes.md §5, §6, §8 round 2): liabilities by agency,
 * deposits, the federal deposit schedule with due dates and late flags,
 * and the Form 941 preview with its ties. Every answer is a preview.
 *
 * Rules: IRS Publication 15 (2026) §11, Publication 15 (2025) §11 (2025's
 * legal holidays), Instructions for Form 941 (Rev. March 2026).
 *
 * Synthetic names and figures only (rule 9).
 */
import Database from 'better-sqlite3';
import fs from 'fs';
import os from 'os';
import path from 'path';
import test from 'tape';
import type { Fyo } from 'fyo';
import { ModelNameEnum } from 'models/types';
import setupInstance from 'setup/setupInstance';
import { getTestFyo } from 'tests/helpers';
import { NewCompanyOptions, resolveSetupWizardOptions } from 'server/core';
import {
  ensureUsPayrollAccounts,
  US_NONPROFIT_NO_FUTA,
} from 'models/payroll/us/accounts';
import { recordPayrollRun } from 'models/payroll/payrollRun';
import { PayrollYearError, usLegalHolidays } from 'models/payroll/us/rates';
import {
  usDepositSchedule,
  usPayrollLiabilities,
} from 'models/payroll/us/liabilities';
import { usForm941Preview } from 'models/payroll/us/form941';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'pacioli-uspayroll2-'));
const opened: Fyo[] = [];

async function company(
  input: Record<string, unknown> = {},
  file = ':memory:'
): Promise<Fyo> {
  const fyo = getTestFyo();
  const options = await resolveSetupWizardOptions(fyo, {
    companyName: 'Payroll Two Co',
    bankName: 'Test Bank',
    country: 'United States',
    ...input,
  } as NewCompanyOptions);
  await setupInstance(file, options, fyo);
  opened.push(fyo);
  return fyo;
}

async function leaf(fyo: Fyo, filters: Any): Promise<string> {
  const [r] = (await fyo.db.getAllRaw(ModelNameEnum.Account, {
    fields: ['name'],
    filters: { isGroup: false, ...filters },
    orderBy: 'name',
    order: 'asc',
  })) as { name: string }[];
  return r.name;
}

async function je(
  fyo: Fyo,
  date: string,
  lines: [string, 'debit' | 'credit', string][]
): Promise<string> {
  const doc = fyo.doc.getNewDoc(ModelNameEnum.JournalEntry, {
    entryType: 'Journal Entry',
    date,
    accounts: lines.map(([account, side, amount]) => ({
      account,
      [side]: fyo.pesa(amount),
    })),
  });
  await doc.sync();
  await doc.submit();
  return doc.name as string;
}

interface Books {
  fyo: Fyo;
  bank: string;
  a: Any;
  mapping: string;
}

/** A US company with payroll accounts and books from `opening`. */
async function books(
  opening: string,
  input: Record<string, unknown> = {},
  file?: string
): Promise<Books> {
  const fyo = await company(input, file);
  const { accounts: a } = await ensureUsPayrollAccounts(fyo, {
    states: ['CA'],
    localities: ['NYC'],
  });
  const bank = await leaf(fyo, { accountType: 'Bank' });
  const equity = await leaf(fyo, { rootType: 'Equity' });
  await je(fyo, opening, [
    [bank, 'debit', '500000'],
    [equity, 'credit', '500000'],
  ]);
  const m = fyo.doc.getNewDoc('PayrollMapping', {
    name: 'us-two',
    payableAccount: a.payable,
    expenseAccount:
      a.chart === 'standard'
        ? 'Salary'
        : await leaf(fyo, { accountNumber: '5100' }),
    columns: [
      { column: 'gross_pay', kind: 'gross' },
      { column: 'net_pay', kind: 'net' },
    ],
  });
  await m.sync();
  return { fyo, bank, a, mapping: m.name as string };
}

const SHA = 'b'.repeat(64);
let label = 0;

/**
 * A posted run: `wages` gross, `fit` withheld, each Social Security and
 * Medicare share as given; bases equal to the wages unless overridden.
 */
async function payRun(
  b: Books,
  r: {
    payDate: string;
    /** The entry's own date, when it isn't the pay date (an accrual). */
    entryDate?: string;
    period?: string;
    employees?: number;
    wages: string;
    fit: string;
    ss: string;
    med: string;
    bases?: Record<string, string | null>;
  }
): Promise<{ run: string; entry: string }> {
  const c = (v: string) => Math.round(Number(v) * 100);
  const net = (c(r.wages) - c(r.fit) - c(r.ss) - c(r.med)) / 100;
  const employer = (c(r.ss) + c(r.med)) / 100;
  const expense =
    b.a.chart === 'standard'
      ? 'Salary'
      : await leaf(b.fyo, { accountNumber: '5100' });
  const entry = await je(b.fyo, r.entryDate ?? r.payDate, [
    [expense, 'debit', r.wages],
    [b.a.taxExpense[0], 'debit', employer.toFixed(2)],
    [b.a.payable, 'credit', net.toFixed(2)],
    [b.a.fitWithheld, 'credit', r.fit],
    [b.a.ssEmployee, 'credit', r.ss],
    [b.a.ssEmployer, 'credit', r.ss],
    [b.a.medicareEmployee, 'credit', r.med],
    [b.a.medicareEmployer, 'credit', r.med],
  ]);
  const bases: Record<string, string | null> = {
    fit_wages: r.wages,
    ss_wages: r.wages,
    medicare_wages: r.wages,
    ...(r.bases ?? {}),
  };
  const columns = [
    { column: 'gross_pay', kind: 'gross', account: null, total: r.wages },
    { column: 'fit_withheld', kind: 'deduction', account: null, total: r.fit },
    { column: 'ss_employee', kind: 'deduction', account: null, total: r.ss },
    {
      column: 'medicare_employee',
      kind: 'deduction',
      account: null,
      total: r.med,
    },
    { column: 'net_pay', kind: 'net', account: null, total: net.toFixed(2) },
    { column: 'ss_employer', kind: 'employer', account: null, total: r.ss },
    {
      column: 'medicare_employer',
      kind: 'employer',
      account: null,
      total: r.med,
    },
    ...Object.entries(bases)
      .filter(([, v]) => v !== null)
      .map(([column, total]) => ({
        column,
        kind: 'basis',
        account: null,
        total: total!,
      })),
  ];
  const rec = await recordPayrollRun(b.fyo, {
    mapping: b.mapping,
    period: r.period ?? r.payDate.slice(0, 7),
    runLabel: `r${++label}`,
    payDate: r.payDate,
    employees: r.employees ?? 3,
    columns,
    journalEntry: entry,
    netPayment: null,
    sheetSha256: SHA,
  });
  return { run: rec.name, entry };
}

/** A federal deposit: the 941 accounts debited from the bank. */
async function deposit(
  b: Books,
  date: string,
  parts: { fit: string; ss: string; med: string }
): Promise<string> {
  const total =
    Number(parts.fit) + 2 * Number(parts.ss) + 2 * Number(parts.med);
  return je(b.fyo, date, [
    [b.a.fitWithheld, 'debit', parts.fit],
    [b.a.ssEmployee, 'debit', parts.ss],
    [b.a.ssEmployer, 'debit', parts.ss],
    [b.a.medicareEmployee, 'debit', parts.med],
    [b.a.medicareEmployer, 'debit', parts.med],
    [b.bank, 'credit', total.toFixed(2)],
  ]);
}

/** #103's example, by month: 10,000 wages, 1,000 withheld, 620 and 145 each share. */
const MONTH = {
  wages: '10000.00',
  fit: '1000.00',
  ss: '620.00',
  med: '145.00',
};
const MONTH_DEPOSIT = { fit: '1000.00', ss: '620.00', med: '145.00' };

const due = (d: Any) => [
  d.quarter,
  d.kind,
  d.from,
  d.to,
  d.amount,
  d.due,
  d.status,
  d.daysLate,
];

/* ------------------------------------------------------------------ */

test('the legal holidays: 2025 and 2026 as Publication 15 lists them; others unknown', (t) => {
  t.deepEqual(
    [
      usLegalHolidays(2025)?.length,
      usLegalHolidays(2025)?.[1],
      usLegalHolidays(2026)?.[6],
    ],
    [12, '2025-01-20', '2026-07-03'],
    "2025's twelve (MLK and Inauguration Day on January 20); 2026's Independence Day observed on July 3"
  );
  t.equal(usLegalHolidays(2027), null, '2027: not in the table');
  t.end();
});

let ex: Books;

test("#103's example quarter: monthly; due dates past a weekend and a holiday; one deposit late", async (t) => {
  ex = await books('2024-06-30');
  await payRun(ex, { payDate: '2026-01-30', ...MONTH });
  await payRun(ex, { payDate: '2026-02-27', ...MONTH });
  await payRun(ex, { payDate: '2026-03-31', ...MONTH });
  await deposit(ex, '2026-02-17', MONTH_DEPOSIT);
  await deposit(ex, '2026-03-18', MONTH_DEPOSIT);
  await deposit(ex, '2026-04-15', MONTH_DEPOSIT);
  const s = await usDepositSchedule(ex.fyo, { year: 2026, asOf: '2026-05-01' });
  t.equal(s.preview, true, 'a preview');
  t.ok(s.words.startsWith('Preview from the books'), s.words);
  t.deepEqual(
    [s.schedule.value, s.schedule.basis, s.schedule.lookback],
    [
      'monthly',
      'lookback',
      { from: '2024-07-01', to: '2025-06-30', covered: true, total: '0.00' },
    ],
    'monthly: no taxes in the lookback (July 2024 to June 2025), which the books cover'
  );
  t.deepEqual(
    s.dues.map(due),
    [
      [
        '2026-Q1',
        'monthly',
        '2026-01-30',
        '2026-01-30',
        '2530.00',
        '2026-02-17',
        'paid',
        null,
      ],
      [
        '2026-Q1',
        'monthly',
        '2026-02-27',
        '2026-02-27',
        '2530.00',
        '2026-03-16',
        'late',
        2,
      ],
      [
        '2026-Q1',
        'monthly',
        '2026-03-31',
        '2026-03-31',
        '2530.00',
        '2026-04-15',
        'paid',
        null,
      ],
    ],
    "January's due the 15th is a Sunday and the 16th Washington's Birthday: the 17th. February's 15th is a Sunday: the 16th, and the deposit on the 18th is 2 days late"
  );
  t.ok(
    s.notes.some(
      (n) => n.includes('accuracy-of-deposits') && n.includes('no penalty')
    ),
    'no penalty computed, and said so'
  );
  t.notOk(
    s.notes.some((n) => n.includes('legal holidays')),
    "no holidays note: every due is in 2026, though 2024's taxes were read (core-verify r62 S4-3)"
  );
  t.ok(
    s.notes.some((n) =>
      n.startsWith('2026-Q1: the prior quarter (2025-Q4) had no taxes')
    ),
    "the $2,500 rule's prior quarter at 0 is named when it decides (core-verify r62 S4-4)"
  );
});

test("the 941 preview of #103's example: 5a 3,720, 5c 870, total 7,590, deposits 7,590, every tie clean", async (t) => {
  const p = await usForm941Preview(ex.fyo, {
    year: 2026,
    quarter: 1,
    asOf: '2026-05-01',
  });
  t.equal(p.preview, true, 'a preview');
  t.ok(
    p.words.includes('Form 941 for Q1 2026') && p.words.includes('preparer'),
    p.words
  );
  t.deepEqual(
    p.lines,
    {
      '1': 3,
      '2': '30000.00',
      '3': '3000.00',
      '5a_1': '30000.00',
      '5a_2': '3720.00',
      '5b_1': '0.00',
      '5b_2': '0.00',
      '5c_1': '30000.00',
      '5c_2': '870.00',
      '5d_1': '0.00',
      '5d_2': '0.00',
      '5e': '4590.00',
      '5f': '0.00',
      '6': '7590.00',
      '7': '0.00',
      '8': '0.00',
      '9': '0.00',
      '10': '7590.00',
      '11': '0.00',
      '12': '7590.00',
      '13': '7590.00',
      '14': '0.00',
      '15a': '0.00',
    },
    'the lines'
  );
  t.deepEqual(
    [p.line16.box, p.line16.months.map((m) => m.liability), p.line16.total],
    ['monthly', ['2530.00', '2530.00', '2530.00'], '7590.00'],
    "line 16: the month's liabilities, totalling line 12"
  );
  t.deepEqual(
    p.ties.map((x) => [x.tie, x.ok]),
    [
      ['line_3', true],
      ['line_7', true],
      ['outside_runs', true],
      ['bases', true],
    ],
    'every tie clean'
  );
  t.deepEqual(
    p.dues.map((d) => d.status),
    ['paid', 'late', 'paid'],
    "the quarter's dues, with February's late"
  );
});

test('a run moved into April by its pay date is Q2, not Q1', async (t) => {
  const b = await books('2024-06-30');
  await payRun(b, { payDate: '2026-03-31', period: '2026-03', ...MONTH });
  await payRun(b, { payDate: '2026-04-03', period: '2026-03', ...MONTH });
  const q1 = await usForm941Preview(b.fyo, {
    year: 2026,
    quarter: 1,
    asOf: '2026-05-01',
  });
  const q2 = await usForm941Preview(b.fyo, {
    year: 2026,
    quarter: 2,
    asOf: '2026-05-01',
  });
  t.deepEqual(
    [q1.lines['2'], q2.lines['2'], q1.runs.length, q2.runs.length],
    ['10000.00', '10000.00', 1, 1],
    "March's second run, paid April 3, counts in Q2"
  );
  t.equal(q1.lines['1'], 3, "line 1: Q1's March run");
  t.equal(q2.lines['1'], 0, 'line 1 in Q2: no run is for June');
});

test('the pay date decides, not the entry date: a run accrued March 31 and paid April 3 is Q2', async (t) => {
  const b = await books('2024-06-30');
  await payRun(b, {
    payDate: '2026-04-03',
    entryDate: '2026-03-31',
    period: '2026-03',
    ...MONTH,
  });
  const q1 = await usForm941Preview(b.fyo, {
    year: 2026,
    quarter: 1,
    asOf: '2026-05-01',
  });
  const q2 = await usForm941Preview(b.fyo, {
    year: 2026,
    quarter: 2,
    asOf: '2026-05-01',
  });
  t.deepEqual(
    [q1.lines['3'], q1.lines['12'], q2.lines['3'], q2.lines['12']],
    ['0.00', '0.00', '1000.00', '2530.00'],
    "the taxes are Q2's (Pub 15 §11: wages paid)"
  );
  const s = await usDepositSchedule(b.fyo, { year: 2026, asOf: '2026-05-01' });
  t.deepEqual(
    s.dues.map((d) => [d.from, d.due]),
    [['2026-04-03', '2026-05-15']],
    "due by May 15, a month after April's pay date"
  );
});

test('a correction without a bank account lowers the liability; it is not a deposit', async (t) => {
  const b = await books('2024-06-30');
  await payRun(b, { payDate: '2026-01-30', ...MONTH });
  await je(b.fyo, '2026-02-05', [
    [b.a.fitWithheld, 'debit', '30.00'],
    ['Salary', 'credit', '30.00'],
  ]);
  const p = await usForm941Preview(b.fyo, {
    year: 2026,
    quarter: 1,
    asOf: '2026-05-01',
  });
  t.deepEqual(
    [p.lines['3'], p.lines['12'], p.lines['13']],
    ['970.00', '2500.00', '0.00'],
    'line 3 is 970; nothing deposited'
  );
  const r = await usPayrollLiabilities(b.fyo, {
    from: '2026-01-01',
    to: '2026-03-31',
  });
  t.deepEqual(r.agencies[0].deposits, [], 'no deposit listed');
});

test('line 7: fractions of cents within rounding; more than rounding is listed', async (t) => {
  const b = await books('2024-06-30');
  // 1,000.05 × 6.2% = 62.0031 → 62.00 each; × 12.4% = 124.0062 → 124.01.
  await payRun(b, {
    payDate: '2026-01-30',
    employees: 1,
    wages: '1000.05',
    fit: '100.00',
    ss: '62.00',
    med: '14.50',
  });
  const p = await usForm941Preview(b.fyo, {
    year: 2026,
    quarter: 1,
    asOf: '2026-05-01',
  });
  t.deepEqual(
    [p.lines['5a_2'], p.lines['5c_2'], p.lines['7'], p.ties[1].ok],
    ['124.01', '29.00', '-0.01', true],
    'line 7: -0.01, rounding'
  );
  await payRun(b, {
    payDate: '2026-02-27',
    employees: 1,
    wages: '1000.00',
    fit: '100.00',
    ss: '62.05',
    med: '14.50',
  });
  const p2 = await usForm941Preview(b.fyo, {
    year: 2026,
    quarter: 1,
    asOf: '2026-05-01',
  });
  t.deepEqual(
    [p2.lines['7'], p2.ties[1].ok],
    ['0.09', false],
    'Social Security 5 cents off each share: line 7 is 0.09, more than 2 cents per employee per run (0.04): listed'
  );
  t.ok(p2.ties[1].note.includes('0.04'), p2.ties[1].note);
});

test("an over-deposit is its quarter's overpayment: line 13 in full, line 15a (core-verify r62 S2-1)", async (t) => {
  const b = await books('2024-06-30');
  await payRun(b, { payDate: '2026-01-30', ...MONTH });
  await deposit(b, '2026-02-10', {
    fit: '1500.00',
    ss: '620.00',
    med: '145.00',
  }); // 3,030
  const q1 = await usForm941Preview(b.fyo, {
    year: 2026,
    quarter: 1,
    asOf: '2026-05-01',
  });
  t.deepEqual(
    [q1.lines['12'], q1.lines['13'], q1.lines['14'], q1.lines['15a']],
    ['2530.00', '3030.00', '0.00', '500.00'],
    'Q1: 13 is the 3,030 deposited; 15a the 500 over (941 instructions, line 15a)'
  );
  await payRun(b, { payDate: '2026-04-30', ...MONTH });
  const q1b = await usForm941Preview(b.fyo, {
    year: 2026,
    quarter: 1,
    asOf: '2026-06-01',
  });
  const q2 = await usForm941Preview(b.fyo, {
    year: 2026,
    quarter: 2,
    asOf: '2026-06-01',
  });
  t.deepEqual(
    [q1b.lines['13'], q1b.lines['15a'], q2.lines['13'], q2.lines['14']],
    ['3030.00', '500.00', '0.00', '2530.00'],
    "a later Q2 run doesn't take Q1's 500: a deposit clears its own quarter's taxes or earlier ones"
  );
  const s = await usDepositSchedule(b.fyo, { year: 2026, asOf: '2026-06-01' });
  t.deepEqual(
    s.dues.map((d) => [d.from, d.paid, d.status]),
    [
      ['2026-01-30', '2530.00', 'paid'],
      ['2026-04-30', '0.00', 'unpaid'],
    ],
    "April's taxes are unpaid on June 1 (due May 15)"
  );
});

test("a deposit early in the quarter clears that quarter's taxes", async (t) => {
  const b = await books('2024-06-30');
  await deposit(b, '2026-01-05', MONTH_DEPOSIT);
  await payRun(b, { payDate: '2026-01-30', ...MONTH });
  const q1 = await usForm941Preview(b.fyo, {
    year: 2026,
    quarter: 1,
    asOf: '2026-05-01',
  });
  t.deepEqual(
    [q1.lines['12'], q1.lines['13'], q1.lines['14'], q1.lines['15a']],
    ['2530.00', '2530.00', '0.00', '0.00'],
    "January 5's deposit pays January 30's taxes"
  );
  t.deepEqual(
    q1.dues.map((d) => [d.status, d.paidOn]),
    [['paid', '2026-01-05']],
    'paid, before its due date'
  );
});

test('a quarter under $2,500 may be paid with the return', async (t) => {
  const b = await books('2024-06-30');
  await payRun(b, {
    payDate: '2026-02-27',
    wages: '5000.00',
    fit: '500.00',
    ss: '310.00',
    med: '72.50',
  });
  const s = await usDepositSchedule(b.fyo, { year: 2026, asOf: '2026-06-01' });
  t.deepEqual(
    s.dues.map(due),
    [
      [
        '2026-Q1',
        'with-return',
        '2026-02-27',
        '2026-02-27',
        '1265.00',
        '2026-04-30',
        'unpaid',
        32,
      ],
    ],
    'one due, with the return on April 30; unpaid on June 1, 32 days late'
  );
  const p = await usForm941Preview(b.fyo, {
    year: 2026,
    quarter: 1,
    asOf: '2026-06-01',
  });
  t.deepEqual(
    [p.line16.box, p.lines['14']],
    ['under-2500', '1265.00'],
    'line 16: under $2,500; line 14 the balance'
  );
});

test('semiweekly: lookback over $50,000; a holiday adds a day; a period across two quarters is two deposits', async (t) => {
  const b = await books('2024-06-30');
  const expense = 'Salary';
  // Taxes of 60,000 in the lookback (posted outside a run, 2025-03-31).
  await je(b.fyo, '2025-03-31', [
    [expense, 'debit', '60000'],
    [b.a.fitWithheld, 'credit', '60000'],
  ]);
  await je(b.fyo, '2025-04-15', [
    [b.a.fitWithheld, 'debit', '60000'],
    [b.bank, 'credit', '60000'],
  ]);
  await payRun(b, { payDate: '2026-01-16', ...MONTH }); // Friday; Monday 19th is MLK Day
  await payRun(b, { payDate: '2026-01-27', ...MONTH }); // Tuesday
  await payRun(b, { payDate: '2026-09-30', ...MONTH }); // Wednesday, Q3
  await payRun(b, { payDate: '2026-10-02', ...MONTH }); // Friday, Q4
  await deposit(b, '2026-01-22', MONTH_DEPOSIT);
  await deposit(b, '2026-01-30', MONTH_DEPOSIT);
  const s = await usDepositSchedule(b.fyo, { year: 2026, asOf: '2026-10-05' });
  t.deepEqual(
    [s.schedule.value, s.schedule.basis, s.schedule.lookback.total],
    ['semiweekly', 'lookback', '60000.00'],
    'semiweekly: 60,000 in the lookback is over 50,000'
  );
  t.deepEqual(
    s.dues.map(due),
    [
      [
        '2026-Q1',
        'semiweekly',
        '2026-01-16',
        '2026-01-16',
        '2530.00',
        '2026-01-22',
        'paid',
        null,
      ],
      [
        '2026-Q1',
        'semiweekly',
        '2026-01-27',
        '2026-01-27',
        '2530.00',
        '2026-01-30',
        'paid',
        null,
      ],
      [
        '2026-Q3',
        'semiweekly',
        '2026-09-30',
        '2026-09-30',
        '2530.00',
        '2026-10-07',
        'open',
        null,
      ],
      [
        '2026-Q4',
        'semiweekly',
        '2026-10-02',
        '2026-10-02',
        '2530.00',
        '2026-10-07',
        'open',
        null,
      ],
    ],
    "Friday's due Wednesday moves to Thursday (MLK Day on Monday); Tuesday's is Friday; September 30 and October 2 are two deposits, both due October 7 (Pub 15's example)"
  );
  const p = await usForm941Preview(b.fyo, {
    year: 2026,
    quarter: 1,
    asOf: '2026-10-05',
  });
  t.deepEqual(
    [p.line16.box, p.line16.days],
    [
      'semiweekly',
      [
        { date: '2026-01-16', liability: '2530.00' },
        { date: '2026-01-27', liability: '2530.00' },
      ],
    ],
    "line 16: Schedule B, the day's liabilities"
  );
});

test('$100,000 next day: due the next business day; a monthly depositor becomes semiweekly, this year and next', async (t) => {
  const b = await books('2023-06-30');
  const big = {
    wages: '400000.00',
    fit: '60000.00',
    ss: '24800.00',
    med: '5800.00',
  }; // 121,200 of taxes
  // After June 30, 2025, so 2026's lookback holds none of it.
  await payRun(b, {
    payDate: '2025-08-05',
    wages: '200000.00',
    fit: '30000.00',
    ss: '12400.00',
    med: '2900.00',
  }); // 60,600
  await payRun(b, { payDate: '2025-08-12', ...MONTH }); // +2,530: 63,130
  await payRun(b, {
    payDate: '2025-08-14',
    wages: '200000.00',
    fit: '30000.00',
    ss: '12400.00',
    med: '2900.00',
  }); // 123,730
  await payRun(b, { payDate: '2025-08-21', ...MONTH }); // Thursday, now semiweekly
  const s = await usDepositSchedule(b.fyo, { year: 2025, asOf: '2025-12-31' });
  t.deepEqual(
    [s.schedule.value, s.nextDay, s.becameSemiweekly],
    ['monthly', ['2025-08-14'], '2025-08-15'],
    'monthly, until the 14th: 123,730 accumulated in August'
  );
  t.deepEqual(
    s.dues.map((d) => [d.kind, d.from, d.to, d.amount, d.due]),
    [
      ['next-day', '2025-08-05', '2025-08-14', '123730.00', '2025-08-15'],
      ['semiweekly', '2025-08-21', '2025-08-21', '2530.00', '2025-08-27'],
    ],
    "due the next business day; then Thursday the 21st's, the following Wednesday"
  );
  // Task 103p (FINDING-line16, lead's exception): Form 941's line 16 box
  // is semiweekly for any quarter the company was semiweekly in part of.
  const box = async (year: number, quarter: number) =>
    (
      await usForm941Preview(b.fyo, {
        year,
        quarter,
        asOf: '2025-12-31',
      })
    ).line16.box;
  t.deepEqual(
    [await box(2025, 2), await box(2025, 3), await box(2025, 4)],
    // core r101: Q2 and Q4 have no taxes (line 12 0.00, no next-day): the
    // first box, monthly or semiweekly alike (941 instructions 03/2026,
    // line 16; Schedule B instructions 06/2025: no Schedule B under $2,500).
    ['under-2500', 'semiweekly', 'under-2500'],
    'line 16: Q2 and Q4 without taxes the first box; semiweekly in Q3 (from August 15)'
  );
  await payRun(b, { payDate: '2026-01-07', ...big });
  const s26 = await usDepositSchedule(b.fyo, {
    year: 2026,
    asOf: '2026-12-31',
  });
  t.deepEqual(
    [s26.schedule.value, s26.schedule.basis],
    ['semiweekly', 'next-day'],
    "2026 is semiweekly by the $100,000 rule of 2025, though 2026's lookback alone gives monthly"
  );
  t.ok(s26.schedule.note.includes('2025-08-14'), s26.schedule.note);
  t.deepEqual(
    s26.dues.map((d) => [d.kind, d.amount, d.due]),
    [['next-day', '121200.00', '2026-01-08']],
    "a day's 121,200: next day"
  );
});

test("a year already semiweekly by its lookback doesn't carry the $100,000 rule into the next (core-verify r62 S4-5)", async (t) => {
  const b = await books('2023-06-30');
  await je(b.fyo, '2024-03-29', [
    ['Salary', 'debit', '60000'],
    [b.a.fitWithheld, 'credit', '60000'],
  ]);
  await je(b.fyo, '2024-04-15', [
    [b.a.fitWithheld, 'debit', '60000'],
    [b.bank, 'credit', '60000'],
  ]);
  await payRun(b, {
    payDate: '2025-08-14',
    wages: '400000.00',
    fit: '60000.00',
    ss: '24800.00',
    med: '5800.00',
  });
  const s25 = await usDepositSchedule(b.fyo, {
    year: 2025,
    asOf: '2025-12-31',
  });
  t.deepEqual(
    [s25.schedule.value, s25.schedule.basis, s25.nextDay, s25.becameSemiweekly],
    ['semiweekly', 'lookback', ['2025-08-14'], null],
    '2025: semiweekly by its lookback; a next-day deposit, no switch'
  );
  const s26 = await usDepositSchedule(b.fyo, {
    year: 2026,
    asOf: '2026-12-31',
  });
  t.deepEqual(
    [s26.schedule.value, s26.schedule.basis],
    ['monthly', 'lookback'],
    "2026: its own lookback (no taxes July 2024 to June 2025): Pub 15's following-year rule is for a monthly depositor that switched"
  );
  t.notOk(
    s26.notes.some((n) => n.includes('legal holidays')),
    `no holidays note for 2024, read only to order the deposits (core-verify r62 S4-3): ${JSON.stringify(
      s26.notes
    )}`
  );
});

test("books that don't cover the lookback: no schedule until it's stated", async (t) => {
  const b = await books('2025-09-01');
  await payRun(b, { payDate: '2026-01-30', ...MONTH });
  const s = await usDepositSchedule(b.fyo, { year: 2026, asOf: '2026-05-01' });
  t.deepEqual(
    [s.schedule.value, s.schedule.lookback.covered, s.dues],
    [null, false, []],
    'no schedule, no dues'
  );
  t.ok(
    s.notes[0].includes(
      "don't cover the lookback period (2024-07-01 to 2025-06-30)"
    ),
    s.notes[0]
  );
  const st = await usDepositSchedule(b.fyo, {
    year: 2026,
    stated: 'semiweekly',
    asOf: '2026-05-01',
  });
  t.deepEqual(
    [st.schedule.value, st.schedule.basis, st.dues.map((d) => d.due)],
    ['semiweekly', 'stated', ['2026-02-04']],
    "stated semiweekly: Friday January 30's due Wednesday February 4"
  );
  const p = await usForm941Preview(b.fyo, {
    year: 2026,
    quarter: 1,
    asOf: '2026-05-01',
  });
  t.deepEqual(
    [p.line16.box, p.dues],
    [null, []],
    "the 941 preview without a schedule: line 16's box isn't chosen"
  );
  t.ok(
    p.notes.some((n) => n.includes('state it')),
    'and says why'
  );
});

test('a short deposit, and postings outside an imported run', async (t) => {
  const b = await books('2024-06-30');
  await payRun(b, { payDate: '2026-01-30', ...MONTH });
  await deposit(b, '2026-02-10', {
    fit: '1000.00',
    ss: '620.00',
    med: '100.00',
  }); // 90 short
  await je(b.fyo, '2026-02-20', [
    ['Salary', 'debit', '50.00'],
    [b.a.fitWithheld, 'credit', '50.00'],
  ]);
  const s = await usDepositSchedule(b.fyo, { year: 2026, asOf: '2026-03-01' });
  t.deepEqual(
    s.dues.map((d) => [d.amount, d.paid, d.status, d.daysLate]),
    [
      ['2530.00', '2440.00', 'short', 12],
      ['50.00', '0.00', 'open', null],
    ],
    "January's 2,530 got 2,440 by its due date: short, 12 days after it on March 1"
  );
  const p = await usForm941Preview(b.fyo, {
    year: 2026,
    quarter: 1,
    asOf: '2026-03-01',
  });
  const outside = p.ties.find((x) => x.tie === 'outside_runs')!;
  t.deepEqual([outside.ok, outside.actual], [false, '50.00'], outside.note);
  t.deepEqual(
    [p.lines['3'], p.lines['12'], p.lines['13'], p.lines['14']],
    ['1050.00', '2580.00', '2440.00', '140.00'],
    'the 50 is on line 3 and owed'
  );
});

test('liabilities by agency: the IRS for 941 and 940, the state, the locality; balances and deposits', async (t) => {
  const b = ex;
  const fyo = b.fyo;
  await je(fyo, '2026-03-31', [
    ['Payroll Tax Expense', 'debit', '126.00'],
    [b.a.futa, 'credit', '42.00'],
    [b.a.suta.CA, 'credit', '84.00'],
  ]);
  await je(fyo, '2026-03-31', [
    ['Payroll Payable', 'debit', '700.00'],
    [b.a.stateWithheld.CA, 'credit', '500.00'],
    [b.a.localWithheld.NYC, 'credit', '200.00'],
  ]);
  await je(fyo, '2026-04-20', [
    [b.a.suta.CA, 'debit', '84.00'],
    [b.a.stateWithheld.CA, 'debit', '500.00'],
    [b.bank, 'credit', '584.00'],
  ]);
  const r = await usPayrollLiabilities(fyo, {
    from: '2026-01-01',
    to: '2026-03-31',
  });
  t.equal(r.preview, true, 'a preview');
  t.deepEqual(
    r.agencies.map((g) => [
      g.agency,
      g.form,
      g.opening,
      g.accrued,
      g.paid,
      g.closing,
    ]),
    [
      ['IRS', '941', '0.00', '7590.00', '5060.00', '2530.00'],
      ['IRS', '940', '0.00', '42.00', '0.00', '42.00'],
      ['State: CA', null, '0.00', '584.00', '0.00', '584.00'],
      ['Locality: NYC', null, '0.00', '200.00', '0.00', '200.00'],
    ],
    "Q1: the 941 taxes and two deposits (April's isn't in Q1), FUTA, California's SUTA and withholding, NYC's"
  );
  t.deepEqual(
    r.agencies[0].deposits.map((d) => [d.date, d.amount]),
    [
      ['2026-02-17', '2530.00'],
      ['2026-03-18', '2530.00'],
    ],
    "the IRS's deposits in the period"
  );
  const q2 = await usPayrollLiabilities(fyo, {
    from: '2026-04-01',
    to: '2026-06-30',
  });
  t.deepEqual(
    q2.agencies.map((g) => [g.agency, g.opening, g.paid, g.closing]),
    [
      ['IRS', '2530.00', '2530.00', '0.00'],
      ['IRS', '42.00', '0.00', '42.00'],
      ['State: CA', '584.00', '584.00', '0.00'],
      ['Locality: NYC', '200.00', '0.00', '200.00'],
    ],
    'Q2 opens with what Q1 left; California cleared'
  );
});

test('the US nonprofit chart: the 941 preview reads 2210 to 2250; no 940', async (t) => {
  const b = await books('2024-06-30', { chartOfAccounts: 'us-nonprofit' });
  await payRun(b, { payDate: '2026-01-30', ...MONTH });
  const p = await usForm941Preview(b.fyo, {
    year: 2026,
    quarter: 1,
    asOf: '2026-05-01',
  });
  t.deepEqual(
    [p.lines['3'], p.lines['5e'], p.lines['12']],
    ['1000.00', '1530.00', '2530.00'],
    'the lines'
  );
  const r = await usPayrollLiabilities(b.fyo, {
    from: '2026-01-01',
    to: '2026-03-31',
  });
  t.deepEqual(
    r.agencies.map((g) => [g.agency, g.form]),
    [
      ['IRS', '941'],
      ['State: CA', null],
      ['Locality: NYC', null],
    ],
    'no FUTA: a 501(c)(3) owes none'
  );
  // core r102 (the lead's decision, 12-10): the answers say why, in words.
  t.deepEqual(
    r.notes,
    [US_NONPROFIT_NO_FUTA],
    'liabilities: the no-FUTA words'
  );
  t.ok(
    US_NONPROFIT_NO_FUTA.startsWith(
      "FUTA isn't computed: Pacioli's US nonprofit chart is for 501(c)(3) organizations"
    ) && US_NONPROFIT_NO_FUTA.includes('Another 501(c) organization owes FUTA'),
    US_NONPROFIT_NO_FUTA
  );
  const sched = await usDepositSchedule(b.fyo, {
    year: 2026,
    asOf: '2026-05-01',
  });
  t.equal(sched.notes[0], US_NONPROFIT_NO_FUTA, 'the schedule says it first');
  const std = await usPayrollLiabilities(ex.fyo, {
    from: '2026-01-01',
    to: '2026-03-31',
  });
  t.deepEqual(std.notes, [], 'a Standard-chart company: no such note');
  t.notOk(
    (
      await usDepositSchedule(ex.fyo, { year: 2026, asOf: '2026-05-01' })
    ).notes.includes(US_NONPROFIT_NO_FUTA),
    "a Standard-chart company's schedule: no such note"
  );
});

test('refused: a year the table lacks, a quarter that is not one, a company outside the US', async (t) => {
  const err = async (f: () => Promise<unknown>) => {
    try {
      await f();
    } catch (e) {
      return e as Any;
    }
    return null;
  };
  const y = await err(() =>
    usForm941Preview(ex.fyo, { year: 2027, quarter: 1 })
  );
  t.ok(
    y instanceof PayrollYearError &&
      y.message.startsWith("2027's US payroll rates aren't in Pacioli yet"),
    y?.message
  );
  const ys = await err(() => usDepositSchedule(ex.fyo, { year: 2024 }));
  t.ok(ys instanceof PayrollYearError, ys?.message);
  const qx = await err(() =>
    usForm941Preview(ex.fyo, { year: 2026, quarter: 5 })
  );
  t.ok(qx?.message.startsWith('quarter: 5'), qx?.message);
  const vn = await company({ country: 'Vietnam' });
  const v = await err(() =>
    usPayrollLiabilities(vn, { from: '2026-01-01', to: '2026-03-31' })
  );
  t.equal(v?.code, 'NOT_US', v?.message);
  const v2 = await err(() => usForm941Preview(vn, { year: 2026, quarter: 1 }));
  t.equal(v2?.code, 'NOT_US', v2?.message);
});

test("deleting a run's draft entry releases the run (agent-dev's r185 ask: no RESTRICT on discard)", async (t) => {
  const b = await books('2024-06-30');
  const runs = async () =>
    (await b.fyo.db.getAllRaw(ModelNameEnum.PayrollRun, {
      fields: ['name', 'journalEntry', 'netPayment'],
      orderBy: 'name',
      order: 'asc',
    })) as Any[];
  const draft = async (date: string) => {
    const d = b.fyo.doc.getNewDoc(ModelNameEnum.JournalEntry, {
      entryType: 'Journal Entry',
      date,
      accounts: [
        { account: 'Salary', debit: b.fyo.pesa(100) },
        { account: 'Payroll Payable', credit: b.fyo.pesa(100) },
      ],
    });
    await d.sync();
    return d;
  };
  const record = (entry: string, netPayment: string | null) =>
    recordPayrollRun(b.fyo, {
      mapping: b.mapping,
      period: '2026-03',
      runLabel: `del${++label}`,
      payDate: '2026-03-31',
      employees: 1,
      columns: [
        { column: 'gross_pay', kind: 'gross', account: null, total: '100.00' },
      ],
      journalEntry: entry,
      netPayment,
      sheetSha256: SHA,
    });

  const accrual = await draft('2026-03-31');
  const net = await draft('2026-03-31');
  const r1 = await record(accrual.name as string, net.name as string);
  await net.delete();
  t.deepEqual(
    (await runs()).map((r) => [r.name, r.netPayment]),
    [[r1.name, null]],
    'the net-pay draft deleted: the run stays, its netPayment cleared'
  );
  await accrual.delete();
  t.deepEqual(
    await runs(),
    [],
    'the accrual draft deleted: its run goes with it'
  );

  const posted = await draft('2026-03-31');
  await posted.submit();
  await record(posted.name as string, null);
  await posted.delete(); // Doc.canDelete is false once posted: nothing happens
  t.ok(
    await b.fyo.db.exists(ModelNameEnum.JournalEntry, posted.name as string),
    "a posted entry isn't deleted"
  );
  t.equal((await runs()).length, 1, 'and its run stays');
  await posted.cancel();
  await posted.delete();
  t.deepEqual(await runs(), [], 'cancelled, then deleted: its run goes');
});

function dump(file: string): Record<string, string> {
  const db = new Database(file, { readonly: true });
  const out: Record<string, string> = {};
  for (const { name } of db
    .prepare(
      "select name from sqlite_master where type = 'table' order by name"
    )
    .all() as { name: string }[])
    out[name] = JSON.stringify(db.prepare(`select * from "${name}"`).all());
  db.close();
  return out;
}

test('the previews write nothing', async (t) => {
  const file = path.join(tmp, 'preview.books.db');
  const b = await books('2024-06-30', {}, file);
  await payRun(b, { payDate: '2026-01-30', ...MONTH });
  const before = dump(file);
  await usPayrollLiabilities(b.fyo, { from: '2026-01-01', to: '2026-03-31' });
  await usDepositSchedule(b.fyo, { year: 2026, asOf: '2026-05-01' });
  await usForm941Preview(b.fyo, { year: 2026, quarter: 1, asOf: '2026-05-01' });
  const after = dump(file);
  t.deepEqual(
    Object.keys(after).filter((k) => after[k] !== before[k]),
    [],
    'no table changed'
  );
});

test('cleanup', async () => {
  for (const fyo of opened) await fyo.close();
});
