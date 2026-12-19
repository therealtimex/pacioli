/**
 * Issue 235 round 2: the United States' tax calendar (spec 02 §5.2, the
 * §7.2 worked example; acceptance checks 5, 6 and 10, the US parts).
 * A synthetic C corporation, books in USD; rule 9: every name and amount
 * made up.
 *
 * - Form 941: get_deposit_schedule's dues with their own status (a
 *   monthly depositor by the stated schedule: the books lack the lookback);
 *   a 2027 payroll, whose rates Pacioli lacks, is accruing and undated.
 * - Sales tax per account: State X stated quarterly, due the last day of
 *   the next month (2027-01-31, a Sunday: onWeekend, not moved); State Y
 *   unstated: owed, undated, with the fact that would date it.
 * - Held sales tax is no obligation until the customer pays; then it is
 *   the payment period's tax.
 * - Corporate tax: the stated balance due and a quarter of the stated
 *   annual estimate on Publication 542's four days.
 */
import test from 'tape';
import type { Fyo } from 'fyo';
import { ModelNameEnum } from 'models/types';
import setupInstance from 'setup/setupInstance';
import { closeTestFyo, getTestFyo } from 'tests/helpers';
import { NewCompanyOptions, resolveSetupWizardOptions } from 'server/core';
import { ensureUsPayrollAccounts } from 'models/payroll/us/accounts';
import { recordPayrollRun } from 'models/payroll/payrollRun';
import { invokeAgentTool } from '../invoke';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;
const fyo: Fyo = getTestFyo();
const X = 'Sales Tax Payable - State X';
const Y = 'Sales Tax Payable - State Y';
const XH = 'Sales Tax Held - State X';
const CUSTOMER = 'Example Customer LLC (synthetic)';
const ITEM = 'Example Widget 235';
let a: Any;
let bank = '';
let mapping = '';

async function leaf(filters: Any): Promise<string> {
  const [r] = (await fyo.db.getAllRaw(ModelNameEnum.Account, {
    fields: ['name'],
    filters: { isGroup: false, ...filters },
    orderBy: 'name',
    order: 'asc',
  })) as { name: string }[];
  return r.name;
}
async function je(date: string, lines: [string, 'debit' | 'credit', string][]) {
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
/** A month's run: wages 40,000; Form 941 taxes 9,840. */
async function payRun(payDate: string, label: string) {
  const entry = await je(payDate, [
    ['Salary', 'debit', '40000'],
    [a.taxExpense[0], 'debit', '3060'],
    [a.payable, 'credit', '33220'],
    [a.fitWithheld, 'credit', '3720'],
    [a.ssEmployee, 'credit', '2480'],
    [a.ssEmployer, 'credit', '2480'],
    [a.medicareEmployee, 'credit', '580'],
    [a.medicareEmployer, 'credit', '580'],
  ]);
  const columns = [
    ['gross_pay', 'gross', '40000'],
    ['fit_withheld', 'deduction', '3720'],
    ['ss_employee', 'deduction', '2480'],
    ['medicare_employee', 'deduction', '580'],
    ['net_pay', 'net', '33220'],
    ['ss_employer', 'employer', '2480'],
    ['medicare_employer', 'employer', '580'],
    ['fit_wages', 'basis', '40000'],
    ['ss_wages', 'basis', '40000'],
    ['medicare_wages', 'basis', '40000'],
    ['futa_wages', 'basis', '0'],
  ].map(([column, kind, total]) => ({ column, kind, account: null, total }));
  await recordPayrollRun(fyo, {
    mapping,
    period: payDate.slice(0, 7),
    runLabel: label,
    payDate,
    employees: 4,
    columns,
    journalEntry: entry,
    netPayment: null,
    sheetSha256: 'd'.repeat(64),
  } as Any);
}
async function sale(date: string, rate: number, tax: string) {
  const doc = fyo.doc.getNewDoc(ModelNameEnum.SalesInvoice, {
    party: CUSTOMER,
    date,
  }) as Any;
  await doc.append('items', {
    item: ITEM,
    quantity: 1,
    rate: fyo.pesa(rate),
    tax,
  });
  await doc.sync();
  await doc.submit();
  return doc;
}
const cal = async (asOf: string, extra: Record<string, unknown> = {}) =>
  (
    await invokeAgentTool(fyo, 'get_tax_calendar', {
      asOf,
      horizon: '13weeks',
      depositSchedule: 'monthly',
      salesTax: [{ account: X, frequency: 'quarterly', dueDay: 'last' }],
      corporateTax: {
        annualEstimate: '48000',
        balanceDue: { amount: '5000', dueDate: '2027-04-15' },
      },
      ...extra,
    })
  ).result as Any;
const find = (r: Any, id: string) =>
  [...r.obligations, ...r.credits, ...r.unknown].find((o: Any) => o.id === id);
const row = (o: Any) =>
  o && [o.amount, o.basis, o.date.used, o.date.basis, o.status, o.layer];
const tie = (r: Any, q: string) => r.ties.find((t: Any) => t.queue === q);

test('setup: a C corporation with payroll, two states’ sales tax and a held template', async (t) => {
  const options = await resolveSetupWizardOptions(fyo, {
    companyName: 'Example Corporation 235 (synthetic)',
    bankName: 'Example Bank',
    country: 'United States',
    fiscalYearStart: '2026-01-01',
  } as NewCompanyOptions);
  await setupInstance(':memory:', options, fyo);
  ({ accounts: a } = await ensureUsPayrollAccounts(fyo, {
    states: ['CA'],
    localities: [],
  }));
  bank = await leaf({ accountType: 'Bank' });
  await je('2026-01-02', [
    [bank, 'debit', '300000'],
    [await leaf({ rootType: 'Equity' }), 'credit', '300000'],
  ]);
  const m = fyo.doc.getNewDoc('PayrollMapping', {
    name: 'us-235',
    payableAccount: a.payable,
    expenseAccount: 'Salary',
    columns: [
      { column: 'gross_pay', kind: 'gross' },
      { column: 'net_pay', kind: 'net' },
    ],
  });
  await m.sync();
  mapping = m.name as string;
  for (const name of [X, Y, XH])
    await fyo.doc
      .getNewDoc(ModelNameEnum.Account, {
        name,
        parentAccount: 'Duties and Taxes',
        rootType: 'Liability',
        accountType: 'Tax',
        isGroup: false,
      })
      .sync();
  for (const [name, details] of [
    [
      'X 5',
      [
        {
          account: X,
          rate: 5,
          jurisdiction: 'State X',
          jurisdictionType: 'State',
        },
      ],
    ],
    [
      'Y 4',
      [
        {
          account: Y,
          rate: 4,
          jurisdiction: 'State Y',
          jurisdictionType: 'State',
        },
      ],
    ],
    [
      'X 5 held',
      [
        {
          account: XH,
          payment_account: X,
          rate: 5,
          jurisdiction: 'State X',
          jurisdictionType: 'State',
        },
      ],
    ],
  ] as [string, Any[]][])
    await fyo.doc.getNewDoc(ModelNameEnum.Tax, { name, details }).sync();
  await fyo.doc
    .getNewDoc(ModelNameEnum.Item, {
      name: ITEM,
      rate: fyo.pesa(1),
      for: 'Both',
      itemType: 'Service',
      trackItem: false,
      incomeAccount: await leaf({ rootType: 'Income' }),
    })
    .sync();
  await fyo.doc
    .getNewDoc(ModelNameEnum.Party, { name: CUSTOMER, role: 'Customer' })
    .sync();

  // Payroll: November deposited on time, December not yet.
  await payRun('2026-11-13', 'nov');
  await je('2026-12-14', [
    [a.fitWithheld, 'debit', '3720'],
    [a.ssEmployee, 'debit', '2480'],
    [a.ssEmployer, 'debit', '2480'],
    [a.medicareEmployee, 'debit', '580'],
    [a.medicareEmployer, 'debit', '580'],
    [bank, 'credit', '9840'],
  ]);
  await payRun('2026-12-15', 'dec');
  // California unemployment tax: a state's, undated (check 7).
  await je('2026-12-15', [
    [a.taxExpense[0], 'debit', '100'],
    [a.suta.CA, 'credit', '100'],
  ]);
  // Sales tax: X's Q3 paid in October; Q4 and Y's open.
  await sale('2026-08-10', 20_000, 'X 5');
  await je('2026-10-30', [
    [X, 'debit', '1000'],
    [bank, 'credit', '1000'],
  ]);
  await sale('2026-11-10', 127_000, 'X 5');
  await sale('2026-12-01', 28_000, 'Y 4');
  t.end();
});

let held: Any;
test('§7.2 at 2027-01-12: 941, sales tax by account, corporate tax', async (t) => {
  held = await sale('2026-12-20', 1_000, 'X 5 held');
  const r = await cal('2027-01-12');
  t.equal(r.country, 'us', 'the US engine');
  t.deepEqual(
    row(find(r, 'us-941-2026-12-15')),
    ['9840.00', 'owed', '2027-01-15', 'rule', 'unpaid', 2],
    'Form 941 December: 9,840 by 15 January, not yet overdue'
  );
  t.deepEqual(
    [
      row(find(r, 'us-941-2026-11-13')),
      find(r, 'us-941-2026-11-13')?.depositStatus,
    ],
    [['9840.00', 'owed', '2026-12-15', 'rule', 'paid', 2], 'paid'],
    'November: paid on time, as the deposit schedule says'
  );
  const q4 = find(r, `us-sales-${X}-2026-Q4`);
  t.deepEqual(
    [...row(q4), q4.date.onWeekend, q4.byJurisdiction],
    [
      '6350.00',
      'owed',
      '2027-01-31',
      'stated',
      'unpaid',
      1,
      true,
      [{ jurisdiction: 'State X', tax: '6350.00' }],
    ],
    'State X Q4: 6,350, stated quarterly, the 31st (a Sunday, not moved); the held sale is not in it'
  );
  t.equal(
    find(r, `us-sales-${X}-2026-Q3`)?.status,
    'paid',
    'State X Q3: paid in October'
  );
  const y = find(r, `us-sales-${Y}`);
  t.deepEqual(
    [...row(y), y.fact],
    [
      '1120.00',
      'owed',
      null,
      'none',
      'unpaid',
      1,
      `the filing frequency and due day for ${Y} (salesTax)`,
    ],
    'State Y: owed, undated, with the fact that dates it'
  );
  t.deepEqual(
    row(find(r, 'us-balance-due')),
    ['5000.00', 'stated', '2027-04-15', 'stated', 'unpaid', 3],
    'the 2026 balance due, stated'
  );
  t.deepEqual(
    r.obligations
      .filter((o: Any) => o.kind === 'corporate estimated tax')
      .map((o: Any) => [o.amount, o.date.used]),
    [
      ['12000.00', '2027-04-15'],
      ['12000.00', '2027-06-15'],
      ['12000.00', '2027-09-15'],
      ['12000.00', '2027-12-15'],
    ],
    '2027 estimated tax: a quarter of 48,000 on Publication 542’s four days'
  );
  t.deepEqual(
    r.held.map((h: Any) => [
      h.account,
      h.releasedTo,
      h.held,
      h.inReturn,
      h.documents.map((d: Any) => d.name),
    ]),
    [[XH, X, '50.00', false, [held.name]]],
    'held sales tax: listed, in no obligation (check 6, US)'
  );
  t.ok(
    r.ties
      .filter((x: Any) => x.queue.startsWith('us-'))
      .every((x: Any) => x.ties),
    `every US queue ties: ${JSON.stringify(r.ties.filter((x: Any) => !x.ties))}`
  );
  t.deepEqual(
    r.unknown.map((o: Any) => o.id),
    [],
    'nothing unknown with the facts stated'
  );
  t.end();
});

test('a numeric due day; a stated holding account is no sales tax', async (t) => {
  const r = await cal('2027-01-12', {
    salesTax: [
      { account: X, frequency: 'quarterly', dueDay: 'last' },
      { account: Y, frequency: 'monthly', dueDay: '20' },
      { account: XH, frequency: 'monthly', dueDay: '20' },
    ],
  });
  t.deepEqual(
    row(find(r, `us-sales-${Y}-2026-12`)),
    ['1120.00', 'owed', '2027-01-20', 'stated', 'unpaid', 1],
    'State Y monthly, due the 20th of the next month'
  );
  t.notOk(
    r.obligations.some((o: Any) => o.accounts.includes(XH)),
    'the holding account is never read as sales tax, even when stated'
  );
  t.equal(r.held.length, 1, 'it stays held');
  t.end();
});

test('facts missing: 941 and corporate tax unknown, X undated', async (t) => {
  const r = await cal('2027-01-12', {
    depositSchedule: undefined,
    salesTax: undefined,
    corporateTax: undefined,
  });
  t.deepEqual(
    r.unknown.map((o: Any) => [o.id, o.code ?? null]).sort(),
    [
      ['us-941-2026', 'DEPOSIT_SCHEDULE_UNKNOWN'],
      ['us-estimated', null],
    ],
    'the deposit schedule and the estimate are asked for'
  );
  t.equal(
    find(r, `us-sales-${X}`)?.date.used,
    null,
    'State X undated without its statement'
  );
  t.end();
});

test('the customer pays the held sale: the tax enters January (check 5, US)', async (t) => {
  const p = fyo.doc.getNewDoc(ModelNameEnum.Payment, {
    party: CUSTOMER,
    date: '2027-01-20',
    paymentType: 'Receive',
    paymentMethod: 'Cash',
    account: held.account,
    paymentAccount: bank,
    amount: fyo.pesa(1050),
    for: [
      {
        referenceType: ModelNameEnum.SalesInvoice,
        referenceName: held.name,
        amount: fyo.pesa(1050),
      },
    ],
  } as Any) as Any;
  await p.sync();
  await p.submit();
  const r = await cal('2027-01-25');
  const q1 = find(r, `us-sales-${X}-2027-Q1`);
  t.deepEqual(
    [q1?.amount, q1?.basis, q1?.heldReleased, q1?.paid],
    ['50.00', 'accruing', '50.00', '0.00'],
    'State X Q1 so far: the released 50, and the payment paid none of it'
  );
  t.equal(find(r, `us-sales-${X}-2026-Q4`)?.amount, '6350.00', 'Q4 unchanged');
  t.deepEqual(r.held, [], 'nothing held');
  t.ok(tie(r, `us-sales-${X}`).ties, 'State X ties');
  t.end();
});

test('a 2027 payroll: no 2027 rates, accruing and undated (§7.2)', async (t) => {
  await je('2027-01-22', [
    ['Salary', 'debit', '10000'],
    [a.payable, 'credit', '8235'],
    [a.fitWithheld, 'credit', '1000'],
    [a.ssEmployee, 'credit', '620'],
    [a.medicareEmployee, 'credit', '145'],
  ]);
  const r = await cal('2027-01-25');
  const o = find(r, 'us-941-2027');
  t.deepEqual(
    [o?.amount, o?.basis, o?.date.used, o?.fact],
    ['1765.00', 'accruing', null, 'Pacioli has no 2027 payroll rates'],
    'the 2027 run so far: 1,765, no date'
  );
  t.ok(tie(r, 'us-941').ties, 'the 941 queue ties');
  t.end();
});

test('verifier r2 S2-1: a period that began before the window keeps its due date', async (t) => {
  const annual = [
    { account: X, frequency: 'quarterly', dueDay: 'last' },
    { account: Y, frequency: 'annual', dueDay: '20' },
  ];
  const ys = (r: Any) =>
    r.obligations
      .filter((o: Any) => o.accounts.includes(Y))
      .map((o: Any) => [o.id, ...row(o)]);
  t.deepEqual(
    ys(await cal('2027-01-12', { salesTax: annual })),
    [
      [
        `us-sales-${Y}-2026`,
        '1120.00',
        'owed',
        '2027-01-20',
        'stated',
        'unpaid',
        1,
      ],
    ],
    'an annual statement: the 2026 year, due 20 January 2027'
  );
  t.deepEqual(
    ys(await cal('2027-03-15', { salesTax: annual })),
    [
      [
        `us-sales-${Y}-2026`,
        '1120.00',
        'owed',
        '2027-01-20',
        'stated',
        'overdue',
        1,
      ],
    ],
    'read after its due day (the window from March 2026): still dated, overdue, no opening item'
  );
  const q = await cal('2027-08-15');
  t.deepEqual(
    q.obligations
      .filter((o: Any) => o.accounts.includes(X))
      .map((o: Any) => [o.id, ...row(o)]),
    [
      [
        `us-sales-${X}-2026-Q3`,
        '1000.00',
        'owed',
        '2026-10-31',
        'stated',
        'paid',
        1,
      ],
      [
        `us-sales-${X}-2026-Q4`,
        '6350.00',
        'owed',
        '2027-01-31',
        'stated',
        'overdue',
        1,
      ],
      [
        `us-sales-${X}-2027-Q1`,
        '50.00',
        'owed',
        '2027-04-30',
        'stated',
        'overdue',
        1,
      ],
    ],
    'quarterly: the July–September quarter straddling the window’s start (August 2026) is its own period'
  );
  t.end();
});

test('an instalment due on asOf is listed', async (t) => {
  const r = await cal('2027-04-15');
  t.deepEqual(
    r.obligations
      .filter((o: Any) => o.id.startsWith('us-estimated'))
      .map((o: Any) => [o.id, o.amount, o.status]),
    [
      ['us-estimated-2027-04-15', '12000.00', 'unpaid'],
      ['us-estimated-2027-06-15', '12000.00', 'unpaid'],
      ['us-estimated-2027-09-15', '12000.00', 'unpaid'],
      ['us-estimated-2027-12-15', '12000.00', 'unpaid'],
    ],
    '15 April on 15 April'
  );
  t.end();
});

test('a July to June tax year: instalments on 15 March and 15 June (Pub 542)', async (t) => {
  const s = await fyo.doc.getDoc('AccountingSettings');
  const was = [s.fiscalYearStart, s.fiscalYearEnd];
  await s.setAndSync({
    fiscalYearStart: '2026-07-01',
    fiscalYearEnd: '2027-06-30',
  } as Any);
  try {
    const r = await cal('2027-01-12');
    t.deepEqual(
      r.obligations
        .filter((o: Any) => o.id.startsWith('us-estimated'))
        .map((o: Any) => [o.id, o.amount]),
      [
        ['us-estimated-2027-03-15', '12000.00'],
        ['us-estimated-2027-06-15', '12000.00'],
      ],
      'the 9th and 12th months of the year from July; October and December are past'
    );
  } finally {
    await s.setAndSync({
      fiscalYearStart: was[0],
      fiscalYearEnd: was[1],
    } as Any);
  }
  t.end();
});

test('teardown', async () => {
  await closeTestFyo(fyo, __filename);
});
