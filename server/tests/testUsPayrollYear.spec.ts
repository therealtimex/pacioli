/**
 * Pacioli #103 (core r104; plan team/core-dev/plan-103-payroll-taxes.md §6,
 * §1d): the year's previews: Form 940 (FUTA, Schedule A's credit
 * reduction, Part 5, the deposits and the tie to FUTA Payable) and the W-2
 * and W-3 totals (the W-3 tied to the four Forms 941; each W-2 only from
 * runs that kept employee totals). Every answer is a preview.
 *
 * Rules: Instructions for Form 940 (2026), General Instructions for Forms
 * W-2 and W-3 (2026), the DOL's final 2026 credit reductions (California
 * 1.5%).
 *
 * Synthetic names and figures only (rule 9): five employees at $8,000 a
 * month in California, a year of monthly runs.
 */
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
import { EmployeeTotals, recordPayrollRun } from 'models/payroll/payrollRun';
import { PayrollYearError } from 'models/payroll/us/rates';
import { usForm940Preview } from 'models/payroll/us/form940';
import { usW2Totals } from 'models/payroll/us/w2';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;

const opened: Fyo[] = [];

async function company(input: Record<string, unknown> = {}): Promise<Fyo> {
  const fyo = getTestFyo();
  const options = await resolveSetupWizardOptions(fyo, {
    companyName: 'Payroll Year Co',
    bankName: 'Test Bank',
    country: 'United States',
    ...input,
  } as NewCompanyOptions);
  await setupInstance(':memory:', options, fyo);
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

async function books(input: Record<string, unknown> = {}): Promise<Books> {
  const fyo = await company(input);
  const { accounts: a } = await ensureUsPayrollAccounts(fyo, {
    states: ['CA'],
    localities: [],
  });
  const bank = await leaf(fyo, { accountType: 'Bank' });
  const equity = await leaf(fyo, { rootType: 'Equity' });
  await je(fyo, '2025-12-01', [
    [bank, 'debit', '2000000'],
    [equity, 'credit', '2000000'],
  ]);
  const m = fyo.doc.getNewDoc('PayrollMapping', {
    name: 'us-year',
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

const SHA = 'c'.repeat(64);
let label = 0;
const c = (v: string) => Math.round(Number(v) * 100);
const amt = (cents: number) => (cents / 100).toFixed(2);

interface Run {
  payDate: string;
  employees: number;
  /** Each employee's month: gross = every wage base. */
  each: number;
  /** Each employee's FUTA wages this run (the provider stops at $7,000). */
  futaEach: number;
  /** The FUTA rate the provider accrued (0.006, or with CA's 0.015). */
  futaRate?: number;
  /** The run's state (suta_CA); none, or several, as given. */
  states?: string[];
  /** Keep each code's totals (plan §1d). */
  keep?: boolean;
  /** Override an employee's month (code → gross), for a high earner. */
  override?: Record<string, number>;
  /** Each employee's wages over $200,000 this run (Additional Medicare). */
  addlEach?: number;
}

/**
 * A posted run: per employee gross `each`, FIT 10%, Social Security 6.2%
 * and Medicare 1.45% each share, CA withholding 4%, FUTA on `futaEach`.
 */
async function payRun(b: Books, r: Run): Promise<string> {
  const codes = Array.from(
    { length: r.employees },
    (_, i) => `E${String(i + 1).padStart(3, '0')}`
  );
  const gross = (code: string) => r.override?.[code] ?? r.each;
  const per = codes.map((code) => {
    const g = gross(code) * 100;
    return {
      code,
      g,
      fit: Math.round(g * 0.1),
      ss: Math.round(g * 0.062),
      med: Math.round(g * 0.0145),
      ca: Math.round(g * 0.04),
      fw: r.futaEach * 100,
      aw: (r.addlEach ?? 0) * 100,
      addl: Math.round((r.addlEach ?? 0) * 100 * 0.009),
    };
  });
  const sum = (k: 'g' | 'fit' | 'ss' | 'med' | 'ca' | 'fw' | 'aw' | 'addl') =>
    per.reduce((s, p) => s + p[k], 0);
  const g = sum('g');
  const fit = sum('fit');
  const ss = sum('ss');
  const med = sum('med');
  const ca = sum('ca');
  const fw = sum('fw');
  const aw = sum('aw');
  const addl = sum('addl');
  const futa = Math.round(fw * (r.futaRate ?? 0.006));
  const net = g - fit - ss - med - addl - ca;
  const lines: [string, 'debit' | 'credit', string][] = [
    ['Salary', 'debit', amt(g)],
    [b.a.taxExpense[0], 'debit', amt(ss + med + futa)],
    [b.a.payable, 'credit', amt(net)],
    [b.a.fitWithheld, 'credit', amt(fit)],
    [b.a.ssEmployee, 'credit', amt(ss)],
    [b.a.ssEmployer, 'credit', amt(ss)],
    // The 0.9% is withheld to the employee's Medicare account (checks.ts).
    [b.a.medicareEmployee, 'credit', amt(med + addl)],
    [b.a.medicareEmployer, 'credit', amt(med)],
    [b.a.stateWithheld.CA, 'credit', amt(ca)],
  ];
  if (futa) lines.push([b.a.futa, 'credit', amt(futa)]);
  const entry = await je(b.fyo, r.payDate, lines);
  const states = r.states ?? ['CA'];
  const col = (column: string, kind: string, cents: number) => ({
    column,
    kind,
    account: null,
    total: amt(cents),
  });
  const columns = [
    col('gross_pay', 'gross', g),
    col('fit_withheld', 'deduction', fit),
    col('ss_employee', 'deduction', ss),
    col('medicare_employee', 'deduction', med),
    col('state_withheld_CA', 'deduction', ca),
    col('net_pay', 'net', net),
    col('ss_employer', 'employer', ss),
    col('medicare_employer', 'employer', med),
    col('futa', 'employer', futa),
    ...states.map((st) => col(`suta_${st}`, 'employer', 0)),
    col('fit_wages', 'basis', g),
    col('ss_wages', 'basis', g),
    col('medicare_wages', 'basis', g),
    col('futa_wages', 'basis', fw),
    col('state_wages_CA', 'basis', g),
    ...(aw
      ? [
          col('addl_medicare_wages', 'basis', aw),
          col('addl_medicare', 'deduction', addl),
        ]
      : []),
  ];
  const employeeTotals: EmployeeTotals | null = r.keep
    ? Object.fromEntries(
        per.map((p) => [
          p.code,
          {
            fit_wages: amt(p.g),
            ss_wages: amt(p.g),
            medicare_wages: amt(p.g),
            futa_wages: amt(p.fw),
            state_wages_CA: amt(p.g),
            fit_withheld: amt(p.fit),
            ss_employee: amt(p.ss),
            medicare_employee: amt(p.med),
            state_withheld_CA: amt(p.ca),
          },
        ])
      )
    : null;
  const rec = await recordPayrollRun(b.fyo, {
    mapping: b.mapping,
    period: r.payDate.slice(0, 7),
    runLabel: `y${++label}`,
    payDate: r.payDate,
    employees: r.employees,
    columns,
    journalEntry: entry,
    netPayment: null,
    sheetSha256: SHA,
    employeeTotals,
  });
  return rec.name;
}

/** A FUTA deposit: FUTA Payable debited from the bank. */
const futaDeposit = (b: Books, date: string, amount: string) =>
  je(b.fyo, date, [
    [b.a.futa, 'debit', amount],
    [b.bank, 'credit', amount],
  ]);

/** A year of monthly runs, paid on the 25th; January holds all FUTA wages. */
async function year(b: Books, more: Partial<Run> = {}): Promise<string[]> {
  const names: string[] = [];
  for (let m = 1; m <= 12; m++)
    names.push(
      await payRun(b, {
        payDate: `2026-${String(m).padStart(2, '0')}-25`,
        employees: 5,
        each: 8000,
        futaEach: m === 1 ? 7000 : 0,
        ...more,
      })
    );
  return names;
}

const tie = (p: Any, name: string) => p.ties.find((x: Any) => x.tie === name);

/* ------------------------------------------------------------------ */

let ex: Books;

test('940: a full year in California, the provider accruing 0.6%: lines, Schedule A, Part 5', async (t) => {
  ex = await books();
  await year(ex);
  // Only what the books accrued, deposited by the fourth quarter's due.
  await futaDeposit(ex, '2027-01-29', '210.00');
  const p = await usForm940Preview(ex.fyo, { year: 2026, asOf: '2027-01-15' });
  t.equal(p.preview, true, 'a preview');
  t.equal(p.applies, true, 'a company on the Standard chart files a 940');
  t.equal(p.runs.length, 12, 'twelve runs');
  t.deepEqual(
    [p.lines!['1a'], p.lines!['1b'], p.lines!['2']],
    ['CA', null, 'credit-reduction'],
    'line 1a CA; line 2: a credit-reduction state'
  );
  t.deepEqual(
    [p.lines!['3'], p.lines!['4'], p.lines!['5'], p.lines!['6'], p.lines!['7']],
    ['480000.00', null, null, '445000.00', '35000.00'],
    'line 3 the payments, 7 the FUTA wages, 6 the rest; 4 and 5 not from the books'
  );
  t.deepEqual(
    [p.lines!['8'], p.lines!['9'], p.lines!['10'], p.lines!['11']],
    ['210.00', '0.00', '0.00', '525.00'],
    'line 8 at 0.6%; line 11 CA 1.5% of 35,000'
  );
  t.deepEqual(
    p.scheduleA,
    [
      {
        state: 'CA',
        futaWages: '35000.00',
        reduction: '0.015',
        amount: '525.00',
      },
    ],
    'Schedule A: California'
  );
  t.deepEqual(
    [p.lines!['12'], p.lines!['13'], p.lines!['14'], p.lines!['15']],
    ['735.00', '210.00', '525.00', '0.00'],
    'line 12, the January deposit on 13, the balance due'
  );
  t.equal(p.part5Required, true, 'Part 5: line 12 is over $500');
  t.deepEqual(
    [p.lines!['16a'], p.lines!['16b'], p.lines!['16c'], p.lines!['16d']],
    ['210.00', '0.00', '0.00', '525.00'],
    'Part 5: Q1 at 0.6%, the credit reduction in Q4'
  );
  t.equal(p.lines!['17'], '735.00', 'line 17 equals line 12');
  t.end();
});

test('940: deposits carried under $500, due with the fourth quarter; the tie names the credit reduction', async (t) => {
  const p = await usForm940Preview(ex.fyo, { year: 2026, asOf: '2027-01-15' });
  t.deepEqual(
    p.quarters.map((q: Any) => [q.quarter, q.carriedIn, q.due, q.status]),
    [
      ['2026-Q1', '0.00', null, 'carried'],
      ['2026-Q2', '210.00', null, 'carried'],
      ['2026-Q3', '210.00', null, 'carried'],
      ['2026-Q4', '210.00', '2027-02-01', 'open'],
    ],
    '$500 or less carried; Q4 due February 1, 2027 (January 31 is a Sunday)'
  );
  t.equal(p.quarters[3].amountDue, '735.00', 'Q4: everything, with CA');
  const late = await usForm940Preview(ex.fyo, {
    year: 2026,
    asOf: '2027-03-01',
  });
  t.deepEqual(
    [late.quarters[3].status, late.quarters[3].paid, late.quarters[3].daysLate],
    ['short', '210.00', 28],
    'after the due: short by the credit reduction, 28 days'
  );
  const f = tie(p, 'futa_account');
  t.deepEqual(
    [f.ok, f.expected, f.actual, f.difference],
    [false, '735.00', '210.00', '-525.00'],
    'FUTA Payable is short of line 12'
  );
  t.ok(
    /short by exactly line 11, the credit reduction \(525\.00\)/.test(f.note),
    `named: ${f.note}`
  );
  for (const n of ['futa_runs', 'outside_runs', 'bases', 'states'])
    t.equal(tie(p, n).ok, true, `${n} holds`);
  t.ok(
    p.notes.some((n: string) => /Lines 4 and 5 need each employee/.test(n)),
    'lines 4 and 5 said'
  );
  t.end();
});

test('940: the provider accrues CA too: the tie holds, the deposit in time is paid', async (t) => {
  const b = await books();
  await year(b, { futaRate: 0.021 });
  await futaDeposit(b, '2027-01-29', '735.00');
  const p = await usForm940Preview(b.fyo, { year: 2026, asOf: '2027-03-01' });
  t.equal(tie(p, 'futa_account').ok, true, 'line 12 = FUTA Payable');
  t.deepEqual(
    [p.lines!['13'], p.lines!['14'], p.quarters[3].status],
    ['735.00', '0.00', 'paid'],
    'deposited; nothing due'
  );
  t.end();
});

test('940 (verifier r67 R1): the credit reduction paid after the due still counts on line 13, and Q4 reads late', async (t) => {
  const b = await books();
  await year(b);
  // S4-1: a deposit before January 1 that no earlier year took is named.
  await futaDeposit(b, '2025-12-30', '300.00');
  await futaDeposit(b, '2027-01-29', '210.00');
  await futaDeposit(b, '2027-02-15', '525.00');
  const p = await usForm940Preview(b.fyo, { year: 2026, asOf: '2027-03-01' });
  t.deepEqual(
    [p.lines!['12'], p.lines!['13'], p.lines!['14'], p.lines!['15']],
    ['735.00', '735.00', '0.00', '0.00'],
    'the late 525.00 clears line 12: nothing due, no overpayment'
  );
  t.deepEqual(
    [
      p.quarters[3].status,
      p.quarters[3].paid,
      p.quarters[3].paidOn,
      p.quarters[3].daysLate,
    ],
    ['late', '735.00', '2027-02-15', 14],
    'Q4: paid in full, 14 days late (due 2027-02-01)'
  );
  t.ok(
    p.notes.some((n: string) =>
      /300\.00 made before 2026-01-01 cleared no earlier year/.test(n)
    ),
    'the December deposit is named, not counted'
  );
  // Beyond line 12 after the due: not this year's (line 15 stays 0).
  await futaDeposit(b, '2027-03-01', '100.00');
  const more = await usForm940Preview(b.fyo, {
    year: 2026,
    asOf: '2027-03-15',
  });
  t.deepEqual(
    [more.lines!['13'], more.lines!['15']],
    ['735.00', '0.00'],
    'a deposit beyond line 12 made after the due is not an overpayment'
  );
  t.end();
});

test('940: FUTA Payable within a cent per employee per run ties; a dollar off does not (verifier r67 V7)', async (t) => {
  const b = await books();
  await year(b, { futaRate: 0.021 });
  await je(b.fyo, '2026-12-31', [
    [b.a.taxExpense[0], 'debit', '0.01'],
    [b.a.futa, 'credit', '0.01'],
  ]);
  const near = tie(
    await usForm940Preview(b.fyo, { year: 2026, asOf: '2027-01-15' }),
    'futa_account'
  );
  t.deepEqual(
    [near.ok, near.difference],
    [true, '0.01'],
    'a cent over: within the tolerance'
  );
  await je(b.fyo, '2026-12-31', [
    [b.a.taxExpense[0], 'debit', '0.99'],
    [b.a.futa, 'credit', '0.99'],
  ]);
  const far = tie(
    await usForm940Preview(b.fyo, { year: 2026, asOf: '2027-01-15' }),
    'futa_account'
  );
  t.deepEqual([far.ok, far.difference], [false, '1.00'], 'a dollar over: not');
  t.end();
});

test('940: the credit reduction paid on time by a second deposit reads paid', async (t) => {
  const b = await books();
  await year(b);
  await futaDeposit(b, '2027-01-29', '210.00');
  await futaDeposit(b, '2027-01-30', '525.00');
  const p = await usForm940Preview(b.fyo, { year: 2026, asOf: '2027-03-01' });
  t.deepEqual(
    [p.lines!['13'], p.lines!['14'], p.quarters[3].status],
    ['735.00', '0.00', 'paid'],
    'line 13 735.00, nothing due, Q4 paid'
  );
  t.end();
});

test('940: an earlier year is cleared first, by its form; a Q4 of $500 or less is open with the return', async (t) => {
  const b = await books();
  // 2025: one employee's $7,000 in November; CA's 2025 reduction is 1.2%.
  await payRun(b, {
    payDate: '2025-11-25',
    employees: 1,
    each: 8000,
    futaEach: 7000,
  });
  await futaDeposit(b, '2026-01-20', '42.00');
  const open = await usForm940Preview(b.fyo, {
    year: 2025,
    asOf: '2026-02-15',
  });
  t.deepEqual(
    [open.lines!['12'], open.lines!['13'], open.lines!['14']],
    ['126.00', '42.00', '84.00'],
    '2025: line 12 126.00 (42.00 + CA 84.00); the books paid 42.00'
  );
  t.deepEqual(
    [open.quarters[3].amountDue, open.quarters[3].status],
    ['126.00', 'open'],
    '2025 Q4 is $500 or less: it may be paid with the return, so open, not short'
  );
  // The 2025 credit reduction, paid late in 2026; then 2026's year.
  await futaDeposit(b, '2026-03-02', '84.00');
  await year(b);
  await futaDeposit(b, '2027-01-29', '735.00');
  const prior = await usForm940Preview(b.fyo, {
    year: 2025,
    asOf: '2027-03-01',
  });
  t.deepEqual(
    [prior.lines!['13'], prior.lines!['14'], prior.quarters[3].status],
    ['126.00', '0.00', 'late'],
    "2025: the late 84.00 clears its form's line 12"
  );
  const p = await usForm940Preview(b.fyo, { year: 2026, asOf: '2027-03-01' });
  t.deepEqual(
    [p.lines!['13'], p.lines!['14'], p.lines!['15']],
    ['735.00', '0.00', '0.00'],
    "2026: 2025's deposits aren't counted again (not 819.00 with 84.00 over)"
  );
  t.end();
});

test('940: a quarter over $500 is due the month after; a run with two states is not given one', async (t) => {
  const b = await books();
  // 20 employees: Q1 FUTA 840.00 at 0.6%, due April 30; paid May 4 (late).
  await payRun(b, {
    payDate: '2026-02-25',
    employees: 20,
    each: 7000,
    futaEach: 7000,
  });
  await futaDeposit(b, '2026-05-04', '840.00');
  // A run naming CA and NV: its FUTA wages aren't given a state.
  await payRun(b, {
    payDate: '2026-08-25',
    employees: 1,
    each: 3000,
    futaEach: 3000,
    states: ['CA', 'NV'],
  });
  const p = await usForm940Preview(b.fyo, { year: 2026, asOf: '2026-12-01' });
  t.deepEqual(
    [p.quarters[0].due, p.quarters[0].status, p.quarters[0].daysLate],
    ['2026-04-30', 'late', 4],
    'Q1: due April 30, paid May 4'
  );
  t.deepEqual(
    p.unallocated,
    [{ run: p.runs[1], futaWages: '3000.00', states: ['CA', 'NV'] }],
    'the two-state run, listed'
  );
  t.equal(tie(p, 'states').ok, false, 'the states tie fails');
  t.ok(/CA, NV/.test(tie(p, 'states').note), tie(p, 'states').note);
  t.equal(
    p.lines!['11'],
    '2100.00',
    "Schedule A counts only CA's own runs (140,000 × 1.5%)"
  );
  t.end();
});

test('940: the nonprofit chart has none, and says why; 2027 is refused, nothing guessed', async (t) => {
  const np = await books({
    chartOfAccounts: 'United States - Nonprofit (net assets)',
  });
  const p = await usForm940Preview(np.fyo, { year: 2026 });
  t.deepEqual(
    [p.applies, p.lines, p.notes],
    [false, null, [US_NONPROFIT_NO_FUTA]],
    'no Form 940, in words'
  );
  const e = await usForm940Preview(ex.fyo, { year: 2027 }).catch((x) => x);
  t.ok(e instanceof PayrollYearError, 'a PayrollYearError');
  t.ok(
    /2027's US payroll rates aren't in Pacioli yet[\s\S]*nothing was guessed/.test(
      e.message
    ),
    e.message
  );
  t.end();
});

test('940: a run paid January 2, 2027 is next year', async (t) => {
  const b = await books();
  await payRun(b, {
    payDate: '2027-01-02',
    employees: 2,
    each: 5000,
    futaEach: 5000,
  });
  const p = await usForm940Preview(b.fyo, { year: 2026 });
  t.deepEqual([p.runs, p.lines!['7']], [[], '0.00'], 'not in 2026');
  t.end();
});

/* ------------------------------------------------------------------ */

test('W-3: the year from the runs and the ledger, tied to the four 941s', async (t) => {
  const w = await usW2Totals(ex.fyo, { year: 2026 });
  t.equal(w.preview, true, 'a preview');
  t.deepEqual(
    [
      w.w3['1'],
      w.w3['2'],
      w.w3['3'],
      w.w3['4'],
      w.w3['5'],
      w.w3['6'],
      w.w3['7'],
    ],
    [
      '480000.00',
      '48000.00',
      '480000.00',
      '29760.00',
      '480000.00',
      '6960.00',
      '0.00',
    ],
    'boxes 1 to 7'
  );
  t.deepEqual(
    w.w3.states,
    [{ state: 'CA', '16': '480000.00', '17': '19200.00' }],
    'boxes 16 and 17: California'
  );
  t.equal(w.w3.c, null, 'box c: no count without employee totals');
  t.equal(w.employees, null, 'no W-2 per employee: not chosen');
  t.ok(
    w.notes.some((n: string) => /keeps no employee totals/.test(n)),
    'and says so'
  );
  for (const n of [
    'box_1',
    'box_2',
    'box_3',
    'box_4',
    'box_5',
    'box_6',
    'box_7',
    'box_2_runs',
  ])
    t.equal(tie(w, n).ok, true, `${n} ties`);
  t.end();
});

test('W-3: Additional Medicare withheld is in box 6, tied to line 5d', async (t) => {
  const b = await books();
  await payRun(b, {
    payDate: '2026-12-24',
    employees: 1,
    each: 210000,
    futaEach: 7000,
    addlEach: 10000,
  });
  const w = await usW2Totals(b.fyo, { year: 2026 });
  t.deepEqual(
    [w.w3['5'], w.w3['6']],
    ['210000.00', '3135.00'],
    'box 6: 1.45% of 210,000 (3,045.00) and 0.9% of 10,000 (90.00)'
  );
  const b6 = tie(w, 'box_6');
  t.deepEqual(
    [b6.ok, b6.expected, b6.actual],
    [true, '3135.00', '3135.00'],
    "box 6 ties to half of the 941s' 5c plus all of 5d"
  );
  t.end();
});

test('W-3: federal tax withheld outside a run is named', async (t) => {
  const b = await books();
  await payRun(b, {
    payDate: '2026-03-25',
    employees: 2,
    each: 5000,
    futaEach: 5000,
  });
  const payable = b.a.payable;
  await je(b.fyo, '2026-03-31', [
    [payable, 'debit', '125.00'],
    [b.a.fitWithheld, 'credit', '125.00'],
  ]);
  const w = await usW2Totals(b.fyo, { year: 2026 });
  const r = tie(w, 'box_2_runs');
  t.deepEqual(
    [r.ok, r.expected, r.actual, r.difference],
    [false, '1000.00', '1125.00', '125.00'],
    'box 2 against the runs: the outside posting is the difference'
  );
  t.end();
});

test('W-2 per code: only from runs that kept employee totals; they add up to the W-3', async (t) => {
  const b = await books();
  await year(b, { keep: true, override: { E005: 17000 } });
  const w = await usW2Totals(b.fyo, { year: 2026 });
  t.deepEqual(
    (w.employees ?? []).map((e: Any) => e.code),
    ['E001', 'E002', 'E003', 'E004', 'E005'],
    'five anonymous codes'
  );
  t.equal(w.w3.c, 5, 'box c: five W-2s');
  const e1 = w.employees![0];
  t.deepEqual(
    [e1.boxes['1'], e1.boxes['2'], e1.boxes['4'], e1.boxes.states[0]['17']],
    ['96000.00', '9600.00', '5952.00', '3840.00'],
    "E001's boxes 1, 2, 4 and 17"
  );
  for (const k of ['1', '2', '3', '4', '5', '6', '7'])
    t.equal(tie(w, `w2_box_${k}`).ok, true, `the W-2s add up to box ${k}`);
  const e5 = w.employees![4];
  t.deepEqual(
    e5.checks.map((x: Any) => [x.check, x.ok]),
    [
      ['ss_wage_base', false],
      ['futa_wage_base', true],
      ['addl_medicare_wages', false],
    ],
    'E005 (204,000): Social Security wages over the 184,500 base, and no Additional Medicare wages for the 4,000 over 200,000: both listed'
  );
  t.notOk(
    JSON.stringify(w).match(/\d{3}-?\d{2}-?\d{4}/),
    'nothing shaped like an SSN in the answer'
  );
  t.end();
});

test('W-2 per code: a run imported without them leaves the W-2s short, and says so', async (t) => {
  const b = await books();
  await payRun(b, {
    payDate: '2026-01-25',
    employees: 2,
    each: 5000,
    futaEach: 5000,
    keep: true,
  });
  const plain = await payRun(b, {
    payDate: '2026-02-25',
    employees: 2,
    each: 5000,
    futaEach: 2000,
  });
  const w = await usW2Totals(b.fyo, { year: 2026 });
  t.equal(tie(w, 'w2_box_1').ok, false, "the W-2s don't add up");
  t.ok(
    w.notes.some(
      (n: string) => n.includes(plain) && /Only 1 of the year's 2 runs/.test(n)
    ),
    'the run without them, named'
  );
  t.end();
});

test('a run keeps only W-2 columns per code, under an anonymous code (recordPayrollRun refuses the rest)', async (t) => {
  const b = await books();
  const entry = await je(b.fyo, '2026-03-25', [
    ['Salary', 'debit', '100.00'],
    [b.a.payable, 'credit', '100.00'],
  ]);
  const run = (employeeTotals: EmployeeTotals) =>
    recordPayrollRun(b.fyo, {
      mapping: b.mapping,
      period: '2026-03',
      runLabel: `g${++label}`,
      payDate: '2026-03-25',
      employees: 1,
      columns: [
        { column: 'gross_pay', kind: 'gross', account: null, total: '100.00' },
        { column: 'net_pay', kind: 'net', account: null, total: '100.00' },
      ],
      journalEntry: entry,
      netPayment: null,
      sheetSha256: SHA,
      employeeTotals,
    }).catch((e: Error) => e);
  const gross = await run({ E001: { gross_pay: '100.00' } });
  t.ok(
    gross instanceof Error && /E001: gross_pay/.test(gross.message),
    `gross pay isn't a W-2 column: ${String(gross)}`
  );
  const ssn = await run({ '123-45-6789': { fit_wages: '100.00' } });
  t.ok(
    ssn instanceof Error && /isn't an anonymous code/.test(ssn.message),
    'an SSN-shaped code is refused'
  );
  t.notOk(
    ssn instanceof Error && ssn.message.includes('123-45-6789'),
    "and isn't repeated in the refusal"
  );
  t.end();
});

test('W-2: 2027 refused, nothing guessed', async (t) => {
  const e = await usW2Totals(ex.fyo, { year: 2027 }).catch((x) => x);
  t.ok(e instanceof PayrollYearError, 'refused');
  t.end();
});

test('cleanup', async () => {
  for (const fyo of opened) await fyo.close();
});
