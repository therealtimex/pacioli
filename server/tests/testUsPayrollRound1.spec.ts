/**
 * Pacioli #103 round 1 (lead core-task r97; plan team/core-dev/
 * plan-103-payroll-taxes.md §8 round 1; contract r97 with agent-dev):
 *
 * - **The rates table:** 2025 and 2026, each with its sources. Any other
 *   year is refused in words.
 * - **The run checks:** listed, never refused, within a cent per employee.
 *   Per-employee checks are listed as not checked.
 * - **The payroll accounts, on demand:**
 *   - on the Standard chart and the US nonprofit chart (no FUTA there);
 *   - idempotent, with clashes reported and left alone;
 *   - US companies only.
 * - **`PayrollRun`:** written with its checks; read only while its journal
 *   entry is posted, by pay date.
 * - **Only US companies that take payroll change.** A Vietnamese company and
 *   a US nonprofit without payroll read as before: opening one changes no
 *   table, and setup makes none of the payroll accounts.
 * - **No SSN:** a column named like one is refused, and so is a bare 9-digit
 *   code.
 *
 * Synthetic names only (rule 9).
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
import { invokeAgentTool } from 'agent-tools/invoke';
import { getAccountByCode } from 'models/baseModels/Account/accountCode';
import {
  NewCompanyOptions,
  openCompanyFyo,
  resolveSetupWizardOptions,
} from 'server/core';
import {
  PayrollYearError,
  US_PAYROLL_YEARS,
  usPayrollYear,
} from 'models/payroll/us/rates';
import { RunCheck, usRunChecks } from 'models/payroll/us/checks';
import {
  ensureUsPayrollAccounts,
  PayrollAccountsError,
} from 'models/payroll/us/accounts';
import { postedPayrollRuns, recordPayrollRun } from 'models/payroll/payrollRun';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'pacioli-uspayroll-'));
const opened: Fyo[] = [];

async function company(
  input: Record<string, unknown>,
  file = ':memory:'
): Promise<Fyo> {
  const fyo = getTestFyo();
  const options = await resolveSetupWizardOptions(fyo, {
    companyName: 'Payroll Test Co',
    bankName: 'Test Bank',
    ...input,
  } as NewCompanyOptions);
  await setupInstance(file, options, fyo);
  opened.push(fyo);
  return fyo;
}
const US = { country: 'United States' };
const NONPROFIT = { country: 'United States', chartOfAccounts: 'us-nonprofit' };

async function accounts(fyo: Fyo): Promise<Record<string, Any>> {
  const rows = (await fyo.db.getAllRaw(ModelNameEnum.Account, {
    fields: ['name', 'parentAccount', 'isGroup', 'rootType', 'accountNumber'],
  })) as Any[];
  return Object.fromEntries(rows.map((r) => [r.name, r]));
}

function dump(file: string): Record<string, string> {
  const db = new Database(file, { readonly: true });
  const out: Record<string, string> = {};
  for (const { name } of db
    .prepare(
      "select name from sqlite_master where type = 'table' order by name"
    )
    .all() as { name: string }[]) {
    out[name] = JSON.stringify(db.prepare(`select * from "${name}"`).all());
  }
  db.close();
  return out;
}
// Misc is fyo's own (openCount, useFullWidth): each open re-saves it, so its
// rows' `modified` moves. It isn't the books.
const books = (d: Record<string, string>): Record<string, string> => ({
  ...d,
  SingleValue: JSON.stringify(
    (JSON.parse(d.SingleValue) as Any[]).filter((r) => r.parent !== 'Misc')
  ),
});

const col = (column: string, kind: string, total: string) => ({
  column,
  kind,
  account: null,
  total,
});
const byCheck = (cs: RunCheck[]) =>
  Object.fromEntries(cs.map((c) => [c.check, c]));

/* ------------------------------------------------------------------ */

test('the rates table: 2025 and 2026, each with its sources', (t) => {
  t.deepEqual(
    US_PAYROLL_YEARS.map((y) => [y.year, y.socialSecurityWageBase]),
    [
      [2025, '176100'],
      [2026, '184500'],
    ],
    'the Social Security wage base by year (Pub 15 (2026) §9, §12 Table 3)'
  );
  const y = usPayrollYear(2026);
  t.deepEqual(
    [
      y.socialSecurityRate,
      y.medicareRate,
      y.additionalMedicareRate,
      y.additionalMedicareThreshold,
      y.futaRate,
      y.futaWageBase,
      y.futaMaxCredit,
    ],
    ['0.062', '0.0145', '0.009', '200000', '0.06', '7000', '0.054'],
    'the rates, the threshold and FUTA'
  );
  t.deepEqual(
    [usPayrollYear(2025).futaCreditReductions, y.futaCreditReductions],
    [{ CA: '0.012', VI: '0.045' }, { CA: '0.015' }],
    "DOL's credit reductions: 2025, and 2026's final list (the Virgin Islands repaid before November 10, 2026: none; core-verify r61 S2-1)"
  );
  t.deepEqual(
    y.deposit,
    {
      lookbackMonthlyMax: '50000',
      nextDay: '100000',
      payWithReturnUnder: '2500',
      futaDepositOver: '500',
    },
    'the deposit thresholds (Pub 15 §11, §14)'
  );
  t.ok(
    US_PAYROLL_YEARS.every(
      (e) =>
        e.sources.some((s) =>
          s.includes('https://www.irs.gov/publications/p15')
        ) && e.sources.some((s) => s.includes('https://oui.doleta.gov/'))
    ),
    'every year cites Pub 15 and the DOL'
  );
  for (const year of [2024, 2027]) {
    let e: Any = null;
    try {
      usPayrollYear(year);
    } catch (err) {
      e = err;
    }
    t.ok(
      e instanceof PayrollYearError &&
        e.message.startsWith(
          `${year}'s US payroll rates aren't in Pacioli yet`
        ) &&
        e.message.includes('nothing was guessed'),
      `${year}: refused in words`
    );
  }
  t.end();
});

/* ------------------------------------------------------------------ */

// #103's example: a quarter with 30,000 in wages and 3,000 federal withheld.
const EXAMPLE = [
  col('gross_pay', 'gross', '30000.00'),
  col('fit_withheld', 'deduction', '3000.00'),
  col('ss_employee', 'deduction', '1860.00'),
  col('medicare_employee', 'deduction', '435.00'),
  col('net_pay', 'net', '24705.00'),
  col('ss_employer', 'employer', '1860.00'),
  col('medicare_employer', 'employer', '435.00'),
  col('fit_wages', 'basis', '30000.00'),
  col('ss_wages', 'basis', '30000.00'),
  col('medicare_wages', 'basis', '30000.00'),
];

test("the run checks: #103's example is clean; 12.4% and 2.9% of 30,000", (t) => {
  const cs = usRunChecks({
    payDate: '2026-03-31',
    employees: 3,
    columns: EXAMPLE,
    nonprofit: false,
  });
  const c = byCheck(cs);
  t.deepEqual(
    [
      'ss_employer',
      'ss_employee',
      'medicare_employer',
      'medicare_employee',
    ].map((k) => [k, c[k].ok, c[k].expected]),
    [
      ['ss_employer', true, '1860.00'],
      ['ss_employee', true, '1860.00'],
      ['medicare_employer', true, '435.00'],
      ['medicare_employee', true, '435.00'],
    ],
    'each share: 6.2% and 1.45% of 30,000 (5a 3,720; 5c 870 between the two)'
  );
  t.deepEqual(
    [c.bases.ok, c.bases_ss_medicare.ok],
    [true, true],
    'the bases agree'
  );
  t.equal(c.per_employee.ok, null, 'per employee: not checked (ok null)');
  t.ok(
    c.per_employee.note?.includes('184500 in 2026') &&
      c.per_employee.note.includes('keeps no per-employee totals'),
    `with its reason: ${c.per_employee.note}`
  );
  t.end();
});

test('the done-when: employer Social Security off by more than a cent per employee is listed; within it, not', (t) => {
  const run = (ssEmployer: string) =>
    byCheck(
      usRunChecks({
        payDate: '2026-03-31',
        employees: 3,
        columns: EXAMPLE.map((c) =>
          c.column === 'ss_employer' ? { ...c, total: ssEmployer } : c
        ),
        nonprofit: false,
      })
    ).ss_employer;
  const within = run('1860.03');
  t.deepEqual(
    [within.ok, within.difference, within.tolerance],
    [true, '0.03', '0.03'],
    'three cents over, three employees: within'
  );
  const over = run('1860.04');
  t.deepEqual(
    [over.ok, over.expected, over.actual, over.difference],
    [false, '1860.00', '1860.04', '0.04'],
    'four cents over: listed, with what was expected'
  );
  t.deepEqual(
    [run('1859.96').ok, run('1859.96').difference],
    [false, '-0.04'],
    'four cents under: listed too'
  );
  t.end();
});

test('Additional Medicare: 0.9%, the employee only', (t) => {
  const cs = byCheck(
    usRunChecks({
      payDate: '2026-12-15',
      employees: 1,
      columns: [
        col('medicare_wages', 'basis', '250000.00'),
        col('addl_medicare_wages', 'basis', '50000.00'),
        col('medicare_employee', 'deduction', '4075.00'), // 3,625 + 450
        col('medicare_employer', 'employer', '3625.00'),
        col('addl_medicare', 'basis', '450.00'),
      ],
      nonprofit: false,
    })
  );
  t.deepEqual(
    [
      cs.medicare_employee.expected,
      cs.medicare_employer.expected,
      cs.addl_medicare.expected,
    ],
    ['4075.00', '3625.00', '450.00'],
    '1.45% + 0.9% over the threshold for the employee; 1.45% for the employer'
  );
  t.ok(
    cs.medicare_employee.ok && cs.medicare_employer.ok && cs.addl_medicare.ok,
    'clean'
  );
  t.end();
});

test("FUTA: 0.6%; a credit-reduction state's rate; none owed by a nonprofit", (t) => {
  const futa = (columns: Any[], payDate = '2026-03-31', nonprofit = false) =>
    byCheck(usRunChecks({ payDate, employees: 3, columns, nonprofit }));
  const base = [
    col('futa_wages', 'basis', '21000.00'),
    col('futa', 'employer', '126.00'),
  ];
  t.deepEqual(
    [futa(base).futa.ok, futa(base).futa.expected],
    [true, '126.00'],
    '0.6% of 21,000 (three employees at 7,000)'
  );
  const ca = [
    ...base.slice(0, 1),
    col('futa', 'employer', '441.00'),
    col('suta_CA', 'employer', '10.00'),
  ];
  t.deepEqual(
    [futa(ca).futa.ok, futa(ca).futa.expected],
    [true, '441.00'],
    "a California employer in 2026: 0.6% + CA's 1.5% reduction = 2.1%"
  );
  t.ok(
    futa(ca).futa.note?.includes("CA's 2026 credit reduction of 1.5%"),
    futa(ca).futa.note
  );
  t.equal(
    futa(ca, '2025-06-30').futa.expected,
    '378.00',
    "2025: CA's 1.2% (0.6% + 1.2% = 1.8%)"
  );
  const np = futa(base, '2026-03-31', true);
  t.deepEqual(
    [np.futa, np.futa_nonprofit.ok, np.futa_nonprofit.expected],
    [undefined, false, '0.00'],
    'a nonprofit run with FUTA: listed, none owed'
  );
  t.ok(np.futa_nonprofit.note?.includes('501(c)(3)'), np.futa_nonprofit.note);
  t.end();
});

test('the Virgin Islands: 0.6% in 2026 (repaid), 5.1% in 2025 (core-verify r61 S2-1)', (t) => {
  const vi = (payDate: string, futa: string) =>
    byCheck(
      usRunChecks({
        payDate,
        employees: 2,
        columns: [
          col('futa_wages', 'basis', '14000.00'),
          col('futa', 'employer', futa),
          col('suta_VI', 'employer', '10.00'),
        ],
        nonprofit: false,
      })
    ).futa;
  const y26 = vi('2026-03-31', '84.00');
  t.deepEqual(
    [y26.ok, y26.expected],
    [true, '84.00'],
    '2026: 0.6% of 14,000, no reduction'
  );
  const y25 = vi('2025-03-31', '714.00');
  t.deepEqual(
    [y25.ok, y25.expected],
    [true, '714.00'],
    "2025: 0.6% + the Virgin Islands' 4.5% = 5.1%"
  );
  t.end();
});

test('a total finer than a cent is refused, naming its column (core-verify r61 S4)', (t) => {
  let e: Any = null;
  try {
    usRunChecks({
      payDate: '2026-03-31',
      employees: 1,
      columns: [
        col('ss_wages', 'basis', '1000.005'),
        col('ss_employer', 'employer', '62.00'),
      ],
      nonprofit: false,
    });
  } catch (err) {
    e = err;
  }
  t.ok(String(e?.message).includes('ss_wages'), `refused: ${e?.message}`);
  t.end();
});

test('a pay date in a year the table lacks: one check, in words', (t) => {
  const cs = usRunChecks({
    payDate: '2027-01-08',
    employees: 2,
    columns: EXAMPLE,
    nonprofit: false,
  });
  t.deepEqual(
    cs.map((c) => [c.check, c.ok]),
    [['year', false]],
    'only the year'
  );
  t.ok(
    cs[0].note?.startsWith("2027's US payroll rates aren't in Pacioli yet"),
    cs[0].note
  );
  t.end();
});

test('the bases: federal wages over gross pay are listed', (t) => {
  const cs = byCheck(
    usRunChecks({
      payDate: '2026-03-31',
      employees: 3,
      columns: EXAMPLE.map((c) =>
        c.column === 'fit_wages' ? { ...c, total: '30000.01' } : c
      ),
      nonprofit: false,
    })
  );
  t.equal(cs.bases.ok, false, cs.bases.note);
  t.end();
});

/* ------------------------------------------------------------------ */

let us: Fyo;
let np: Fyo;
let vn: Fyo;
const STANDARD_ACCOUNTS = [
  'Payroll Liabilities',
  'Federal Income Tax Withheld',
  'Social Security Payable - Employee',
  'Social Security Payable - Employer',
  'Medicare Payable - Employee',
  'Medicare Payable - Employer',
  'FUTA Payable',
  'SUTA Payable',
  'SUTA Payable - CA',
  'State Income Tax Withheld',
  'State Income Tax Withheld - CA',
  'Local Income Tax Withheld',
  'Local Income Tax Withheld - NYC',
  'Payroll Tax Expense',
];

test('companies: a US company on the Standard chart, a US nonprofit, a Vietnamese one', async (t) => {
  us = await company(US);
  np = await company(NONPROFIT);
  vn = await company({ country: 'Vietnam' });
  t.pass('made');
});

test('setup makes no payroll account: a company without payroll reads as before', async (t) => {
  const a = await accounts(us);
  t.deepEqual(
    STANDARD_ACCOUNTS.filter((n) => n in a),
    [],
    'US Standard: none of them'
  );
  const nums = Object.values(await accounts(np)).map(
    (r: Any) => r.accountNumber
  );
  t.deepEqual(
    [
      '2210',
      '2220',
      '2230',
      '2240',
      '2250',
      '2260',
      '2270',
      '2280',
      '5110',
      '6110',
      '7110',
    ].filter((n) => nums.includes(n)),
    [],
    'US nonprofit: none of 2210 to 2280, 5110, 6110 or 7110'
  );
  t.end();
});

test('the Standard chart: the accounts by role, under Payroll Liabilities; idempotent', async (t) => {
  const r = await ensureUsPayrollAccounts(us, {
    states: ['CA'],
    localities: ['NYC'],
  });
  t.deepEqual(
    r.created.slice().sort(),
    STANDARD_ACCOUNTS.slice().sort(),
    'all made'
  );
  t.deepEqual(r.clashes, [], 'no clash');
  t.deepEqual(
    r.accounts,
    {
      chart: 'standard',
      payable: 'Payroll Payable',
      fitWithheld: 'Federal Income Tax Withheld',
      ssEmployee: 'Social Security Payable - Employee',
      ssEmployer: 'Social Security Payable - Employer',
      medicareEmployee: 'Medicare Payable - Employee',
      medicareEmployer: 'Medicare Payable - Employer',
      futa: 'FUTA Payable',
      suta: { CA: 'SUTA Payable - CA' },
      stateWithheld: { CA: 'State Income Tax Withheld - CA' },
      localWithheld: { NYC: 'Local Income Tax Withheld - NYC' },
      taxExpense: ['Payroll Tax Expense'],
    },
    'by role'
  );
  const a = await accounts(us);
  t.deepEqual(
    [
      a['Payroll Liabilities'].parentAccount,
      Boolean(a['Payroll Liabilities'].isGroup),
      a['Federal Income Tax Withheld'].parentAccount,
      a['SUTA Payable - CA'].parentAccount,
      a['Federal Income Tax Withheld'].rootType,
      a['Payroll Tax Expense'].parentAccount,
      a['Payroll Tax Expense'].rootType,
    ],
    [
      'Current Liabilities',
      true,
      'Payroll Liabilities',
      'SUTA Payable',
      'Liability',
      'Indirect Expenses',
      'Expense',
    ],
    'where they sit: not under Duties and Taxes'
  );
  const again = await ensureUsPayrollAccounts(us, {
    states: ['CA'],
    localities: ['NYC'],
  });
  t.deepEqual(
    [again.created, again.clashes, again.accounts],
    [[], [], r.accounts],
    'again: nothing made, the same accounts'
  );
  const ny = await ensureUsPayrollAccounts(us, { states: ['CA', 'NY'] });
  t.deepEqual(
    ny.created.slice().sort(),
    ['SUTA Payable - NY', 'State Income Tax Withheld - NY'],
    'a second state: its two accounts only'
  );
});

test('the new accounts post: an employer share, approved and submitted', async (t) => {
  const je = us.doc.getNewDoc(ModelNameEnum.JournalEntry, {
    entryType: 'Journal Entry',
    date: '2026-03-31',
    accounts: [
      { account: 'Payroll Tax Expense', debit: us.pesa(1860) },
      { account: 'Social Security Payable - Employer', credit: us.pesa(1860) },
    ],
  });
  await je.sync();
  await je.submit();
  t.equal(Boolean(je.submitted), true, `posted ${String(je.name)}`);
});

test('the US nonprofit chart: 2210 to 2280 beside 2200, no FUTA, payroll taxes by function', async (t) => {
  const r = await ensureUsPayrollAccounts(np, { states: ['CA', 'NY'] });
  t.deepEqual(r.clashes, [], 'no clash');
  t.deepEqual(
    r.accounts,
    {
      chart: 'us-nonprofit',
      payable: '2200 - Payroll liabilities',
      fitWithheld: '2210 - Federal income tax withheld',
      ssEmployee: '2220 - Social Security payable - employee',
      ssEmployer: '2230 - Social Security payable - employer',
      medicareEmployee: '2240 - Medicare payable - employee',
      medicareEmployer: '2250 - Medicare payable - employer',
      futa: null,
      suta: {
        CA: '2261 - State unemployment payable - CA',
        NY: '2262 - State unemployment payable - NY',
      },
      stateWithheld: {
        CA: '2271 - State income tax withheld - CA',
        NY: '2272 - State income tax withheld - NY',
      },
      localWithheld: {},
      taxExpense: [
        '5110 - Program payroll taxes',
        '6110 - Administrative payroll taxes',
        '7110 - Fundraising payroll taxes',
      ],
    },
    'by role, number-first as the pack names them'
  );
  const a = await accounts(np);
  t.deepEqual(
    [
      a['2210 - Federal income tax withheld'].parentAccount,
      a['2261 - State unemployment payable - CA'].parentAccount,
      a['5110 - Program payroll taxes'].parentAccount,
      a['7110 - Fundraising payroll taxes'].accountNumber,
    ],
    [
      a['2200 - Payroll liabilities'].parentAccount,
      '2260 - State unemployment payable',
      '5000 - Program services',
      '7110',
    ],
    'beside 2200; states in their hundred; expenses in their function'
  );
  t.notOk(
    Object.keys(a).some((n) => /FUTA/i.test(n)),
    'no FUTA account: a 501(c)(3) owes none'
  );
  const again = await ensureUsPayrollAccounts(np, { states: ['NY', 'CA'] });
  t.deepEqual(
    [again.created, again.accounts],
    [[], r.accounts],
    'again: nothing made'
  );
});

test('clashes are reported and left alone', async (t) => {
  const c = await company(US);
  // A company's own "FUTA Payable", as a group elsewhere.
  await c.doc
    .getNewDoc(ModelNameEnum.Account, {
      name: 'FUTA Payable',
      parentAccount: 'Indirect Expenses',
      isGroup: true,
      rootType: 'Expense',
    })
    .sync();
  const r = await ensureUsPayrollAccounts(c);
  t.deepEqual(
    r.clashes.map((x) => x.account),
    ['FUTA Payable'],
    'reported'
  );
  const a = await accounts(c);
  t.deepEqual(
    [a['FUTA Payable'].parentAccount, Boolean(a['FUTA Payable'].isGroup)],
    ['Indirect Expenses', true],
    'left as it was'
  );
  t.ok(r.created.includes('Federal Income Tax Withheld'), 'the others made');

  const n = await company(NONPROFIT);
  const liabilities = (await accounts(n))['2200 - Payroll liabilities']
    .parentAccount;
  await n.doc
    .getNewDoc(ModelNameEnum.Account, {
      name: '2210 - Accrued vacation',
      parentAccount: liabilities,
      isGroup: false,
      rootType: 'Liability',
      accountNumber: '2210',
    })
    .sync();
  const rn = await ensureUsPayrollAccounts(n);
  t.deepEqual(
    rn.clashes.map((x) => [x.account, x.planned]),
    [['2210 - Accrued vacation', '2210 - Federal income tax withheld']],
    'a number taken by another account: reported, not used'
  );
  t.notOk(
    '2210 - Federal income tax withheld' in (await accounts(n)),
    'and not made'
  );
});

test('refused: not a US company, a state or locality that is not a code', async (t) => {
  const refused = async (fyo: Fyo, opts: Any) => {
    try {
      await ensureUsPayrollAccounts(fyo, opts);
    } catch (e) {
      return e as PayrollAccountsError;
    }
    return null;
  };
  const before = Object.keys(await accounts(vn)).length;
  const e = await refused(vn, {});
  t.deepEqual(
    [e instanceof PayrollAccountsError, e?.code],
    [true, 'NOT_US'],
    e?.message
  );
  t.equal(Object.keys(await accounts(vn)).length, before, 'nothing made in it');
  t.equal(
    (await refused(us, { states: ['ca'] }))?.code,
    'BAD_STATE',
    'a lower-case state'
  );
  t.equal(
    (await refused(us, { localities: ['New York'] }))?.code,
    'BAD_LOCALITY',
    'a locality with a space'
  );
});

/* ------------------------------------------------------------------ */

async function draftAccrual(fyo: Fyo, date: string): Promise<string> {
  const je = fyo.doc.getNewDoc(ModelNameEnum.JournalEntry, {
    entryType: 'Journal Entry',
    date,
    accounts: [
      { account: 'Salary', debit: fyo.pesa(30000) },
      { account: 'Payroll Payable', credit: fyo.pesa(30000) },
    ],
  });
  await je.sync();
  return je.name as string;
}
async function mapping(fyo: Fyo): Promise<string> {
  const m = fyo.doc.getNewDoc('PayrollMapping', {
    name: 'us-test',
    payableAccount: 'Payroll Payable',
    expenseAccount: 'Salary',
    columns: [
      { column: 'gross_pay', kind: 'gross' },
      { column: 'net_pay', kind: 'net' },
      { column: 'ss_wages', kind: 'basis' },
    ],
  });
  await m.sync();
  return m.name as string;
}
const SHA = 'a'.repeat(64);

test('PayrollRun: written with its checks, totals only; read while its entry is posted, by pay date', async (t) => {
  const map = await mapping(us);
  const je = await draftAccrual(us, '2026-04-03');
  const r = await recordPayrollRun(us, {
    mapping: map,
    period: '2026-03',
    runLabel: 'main',
    payDate: '2026-04-03',
    employees: 3,
    columns: EXAMPLE,
    journalEntry: je,
    netPayment: null,
    sheetSha256: SHA,
  });
  t.equal(r.name, 'PRUN-2026-03-main-1', 'its name');
  t.equal(byCheck(r.checks).ss_employer.ok, true, 'its checks, returned');
  const row = (await us.db.get(ModelNameEnum.PayrollRun, r.name)) as Any;
  t.deepEqual(
    [JSON.parse(row.columns), JSON.parse(row.checks)],
    [EXAMPLE, r.checks],
    'stored: the totals by column and the checks'
  );
  t.deepEqual(
    Object.keys(
      us.schemaMap.PayrollRun!.fields.reduce(
        (o: Any, f) => ({ ...o, [f.fieldname]: 1 }),
        {}
      )
    ).filter(
      (f) => /code|row|employee(?!s)|ssn|name$/i.test(f) && f !== 'name'
    ),
    // core r104 (plan §1d): the one per-employee field, by the company's
    // choice only: anonymous codes' W-2 totals, never a person.
    ['employeeTotals'],
    'no field for a row or a person; codes only in employeeTotals'
  );
  t.equal(
    row.employeeTotals ?? null,
    null,
    'and without the choice it stays empty'
  );
  t.deepEqual(
    await postedPayrollRuns(us, '2026-01-01', '2026-12-31'),
    [],
    'a draft entry: not read'
  );
  const doc = await us.doc.getDoc(ModelNameEnum.JournalEntry, je);
  await doc.submit();
  const read = await postedPayrollRuns(us, '2026-04-01', '2026-06-30');
  t.deepEqual(
    read.map((x) => [x.name, x.payDate, x.period, x.employees]),
    [['PRUN-2026-03-main-1', '2026-04-03', '2026-03', 3]],
    'posted: read in Q2 by its pay date, though its period is March'
  );
  t.deepEqual(
    await postedPayrollRuns(us, '2026-01-01', '2026-03-31'),
    [],
    'not in Q1'
  );
  const second = await recordPayrollRun(us, {
    mapping: map,
    period: '2026-03',
    runLabel: 'main',
    payDate: '2026-04-03',
    employees: 3,
    columns: EXAMPLE,
    journalEntry: await draftAccrual(us, '2026-04-03'),
    netPayment: null,
    sheetSha256: SHA,
  });
  t.equal(second.name, 'PRUN-2026-03-main-2', 'a second record numbers on');
  await doc.cancel();
  t.deepEqual(
    await postedPayrollRuns(us, '2026-01-01', '2026-12-31'),
    [],
    'its entry cancelled: not read'
  );
});

test('PayrollRun: refused when malformed; no checks outside the US', async (t) => {
  const base = {
    mapping: 'x',
    period: '2026-03',
    runLabel: 'main',
    payDate: '2026-03-31',
    employees: 1,
    columns: [col('gross_pay', 'gross', '1.00')],
    journalEntry: 'x',
    netPayment: null,
    sheetSha256: SHA,
  };
  for (const [what, over] of [
    ['no employees', { employees: 0 }],
    ['a kind outside the five', { columns: [col('x', 'other', '1.00')] }],
    ['a period that is not YYYY-MM', { period: '2026-3' }],
    ['a label with a space', { runLabel: 'a b' }],
    ['a hash that is not one', { sheetSha256: '123' }],
  ] as [string, Any][]) {
    let e: Any = null;
    try {
      await recordPayrollRun(us, { ...base, ...over });
    } catch (err) {
      e = err;
    }
    t.ok(e, `${what}: refused (${e?.message})`);
  }
  const acct = async (code: string) => (await getAccountByCode(vn, code))!.name;
  const vnMap = vn.doc.getNewDoc('PayrollMapping', {
    name: 'vn-test',
    payableAccount: await acct('3341'),
    expenseAccount: await acct('6421'),
    columns: [
      { column: 'grossPay', kind: 'gross' },
      { column: 'netPay', kind: 'net' },
    ],
  });
  await vnMap.sync();
  const map = vnMap.name as string;
  const je = vn.doc.getNewDoc(ModelNameEnum.JournalEntry, {
    entryType: 'Journal Entry',
    date: '2026-03-31',
    accounts: [
      { account: await acct('6421'), debit: vn.pesa(1000) },
      { account: await acct('3341'), credit: vn.pesa(1000) },
    ],
  });
  await je.sync();
  const r = await recordPayrollRun(vn, {
    ...base,
    mapping: map,
    journalEntry: je.name as string,
  });
  t.deepEqual(r.checks, [], 'a Vietnamese run: stored, with no US checks');
  // core-verify r61 S4: "_" in a label is a LIKE wildcard; numbering
  // counts this label's records only.
  const other = await recordPayrollRun(vn, {
    ...base,
    runLabel: 'aXb',
    mapping: map,
    journalEntry: je.name as string,
  });
  const under = await recordPayrollRun(vn, {
    ...base,
    runLabel: 'a_b',
    mapping: map,
    journalEntry: je.name as string,
  });
  t.deepEqual(
    [other.name, under.name],
    ['PRUN-2026-03-aXb-1', 'PRUN-2026-03-a_b-1'],
    "a label with '_' numbers its own records only"
  );
  let fine: Any = null;
  try {
    await recordPayrollRun(vn, {
      ...base,
      mapping: map,
      journalEntry: je.name as string,
      columns: [col('ss_wages', 'basis', '1000.005')],
    });
  } catch (err) {
    fine = err;
  }
  t.ok(
    String(fine?.message).startsWith('columns: ss_wages'),
    `a total finer than a cent, refused by column: ${fine?.message}`
  );
  const caseOther = await recordPayrollRun(vn, {
    ...base,
    runLabel: 'AXB',
    mapping: map,
    journalEntry: je.name as string,
  });
  t.equal(
    caseOther.name,
    'PRUN-2026-03-AXB-1',
    "LIKE ignores case; the numbering doesn't"
  );
});

/* ------------------------------------------------------------------ */

test('only US companies that take payroll change: a VN company and a US nonprofit open as before', async (t) => {
  for (const [label, input] of [
    ['Vietnam', { country: 'Vietnam' }],
    ['US nonprofit', NONPROFIT],
  ] as [string, Any][]) {
    const file = path.join(tmp, `${label.replace(/\s/g, '-')}.books.db`);
    const fyo = await company(input, file);
    await fyo.close();
    opened.splice(opened.indexOf(fyo), 1);
    // The first open runs earlier rounds' open-time steps on a new file
    // (r95's organizationType among them); this round adds none, so after
    // it, opening changes nothing.
    const first = books(dump(file));
    const settle = await openCompanyFyo(file);
    await settle.close();
    const settled = books(dump(file));
    t.comment(
      `${label}: the first open's own steps changed ${JSON.stringify(
        Object.keys(settled).filter((k) => settled[k] !== first[k])
      )}`
    );
    const before = settled;
    const again = await openCompanyFyo(file);
    await again.close();
    const after = books(dump(file));
    t.deepEqual(
      Object.keys(after).filter((k) => after[k] !== before[k]),
      [],
      `${label}: opening changes no table`
    );
    t.equal(after.PayrollRun, '[]', `${label}: no payroll run`);
  }
});

/* ------------------------------------------------------------------ */

const who = { agentId: 'payroll-agent', reason: 'synthetic run' };
let seq = 0;
async function tool(fyo: Fyo, name: string, input: Any): Promise<Any> {
  try {
    return (
      await invokeAgentTool(fyo, name, {
        idempotencyKey: `uspay-key-${++seq}`,
        ...who,
        ...input,
      })
    ).result;
  } catch (e) {
    return { error: e };
  }
}

test('no SSN: a column named like one is refused, and so is a 9-digit code', async (t) => {
  const columns = [
    { column: 'gross_pay', kind: 'gross' },
    {
      column: 'fit_withheld',
      kind: 'deduction',
      account: 'Federal Income Tax Withheld',
    },
    { column: 'net_pay', kind: 'net' },
  ];
  const named = await tool(us, 'set_payroll_mapping', {
    name: 'us-ssn',
    payableAccount: 'Payroll Payable',
    expenseAccount: 'Salary',
    columns: [
      ...columns,
      { column: 'employee_ssn', kind: 'deduction', account: 'FUTA Payable' },
    ],
  });
  t.ok(
    named.error &&
      /personal|employee_ssn/i.test(String(named.error.message)) &&
      !/idempotencyKey/.test(String(named.error.message)),
    `a column named employee_ssn: refused (${named.error?.message})`
  );
  const ok = await tool(us, 'set_payroll_mapping', {
    name: 'us-plain',
    payableAccount: 'Payroll Payable',
    expenseAccount: 'Salary',
    columns,
  });
  t.notOk(ok.error, `a plain mapping: set (${ok.error?.message ?? 'ok'})`);
  const sheet = (code: string) =>
    `code,gross_pay,fit_withheld,net_pay\n${code},1000.00,100.00,900.00\n`;
  const bare = await tool(us, 'import_payroll_run', {
    mapping: 'us-plain',
    period: '2026-03',
    content: sheet('123456789'),
    netPayment: false,
    dryRun: true,
  });
  t.ok(
    bare.error,
    `a bare 9-digit code (an SSN's shape): refused (${bare.error?.message})`
  );
  t.notOk(
    JSON.stringify(bare.error?.details ?? {}).includes('123456789'),
    'and not repeated in the refusal'
  );
  // Known gap, closed by agent-dev's round F (contract r97): the dashed
  // form 123-45-6789 passes the employee-code pattern today.
  t.comment('known gap: a dashed SSN as a code (agent-dev r97 F pins it)');
});

test('cleanup', async () => {
  for (const fyo of opened) await fyo.close();
});
