/* eslint-disable @typescript-eslint/no-unsafe-argument, @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-return */
/**
 * Issue 438: Vietnam's payroll rules from July 2026, January and February
 * 2027, insurance by the month the pay is for, and what is said of months that
 * an older Pacioli posted. Made-up people only (shared rule 9). Worked out by
 * hand, region I, no dependants:
 * - 60 million, base salary 2,340,000: insurance 9.5% of 46,800,000 + 1% of
 *   60,000,000 = 5,046,000; tax on 60,000,000 − 5,046,000 − 15,500,000 =
 *   39,454,000: 500,000 + 2,000,000 + 1,890,800 = 4,390,800;
 * - base salary 2,530,000: 9.5% of 50,600,000 + 600,000 = 5,407,000; tax on
 *   39,093,000 = 4,318,600; the employer 10,194,000 before, 10,973,000 now;
 * - 20 million: 2,100,000, tax 120,000 in both.
 */
import test from 'tape';
import { olderRun, OLDER_RULES } from '../payroll/olderRules';
import { calculateVnPayroll, VN_PAYROLL_RULES } from '../payroll/vnPayroll';
import type { Any, Company } from './vatCompany287';
import { closeAll, make } from './vatCompany287';

const JE = 'JournalEntry';
const A = { code: 'NV001', grossPay: '60000000', dependants: 0 };
const B = { code: 'NV002', grossPay: '20000000', dependants: 0 };
const runOf = (period: string, employees: Any[] = [A, B], more: Any = {}) => ({
  ...{ period, region: 'I', employees },
  ...more,
});
/** Issue 446: each salary was paid on its month's last day. */
const LAST = { day: 31, of: 'same' };
const months = (...ms: number[]) =>
  ms.map((m) => `2026-${String(m).padStart(2, '0')}`);

/** As v0.4.81 calculated: its rules in place of today's while `act` runs. */
async function asBefore<T>(act: () => Promise<T>): Promise<T> {
  const now = { ...VN_PAYROLL_RULES };
  Object.assign(VN_PAYROLL_RULES, OLDER_RULES);
  try {
    return await act();
  } finally {
    delete VN_PAYROLL_RULES.isInsuranceByPayDate;
    Object.assign(VN_PAYROLL_RULES, now);
  }
}
const draft = async (c: Company, run: Any) =>
  c.write('create_draft_vn_payroll_entry', { ...run, expenseAccount: '6421' });
async function posted(c: Company, run: Any) {
  const { journalEntry } = await draft(c, run);
  await c.post(JE, journalEntry.name);
  return journalEntry.name as string;
}
const before = (c: Company, run: Any) => asBefore(() => posted(c, run));
async function entry(c: Company, date: string, lines: [string, number][]) {
  const { name } = (await c.write('create_draft_journal_entry', {
    ...{ date, userRemark: 'by hand' },
    lines: lines.map(([code, amount]) => ({
      account: c.acc(code),
      [amount > 0 ? 'debit' : 'credit']: String(Math.abs(amount)),
    })),
  })) as { name: string };
  await c.post(JE, name);
  return name;
}
const quarter = (c: Company, runs: Any[], period = '2026-Q3') =>
  c.read('get_pit_return', { period, runs, payday: LAST });
const at = (r: Any, id: string) =>
  Number(r.indicators.find((i: Any) => i.id === id).value);
const codes = (r: Any) => r.issues.map((i: Any) => i.code);

test('438: the rules by month, by hand', (t) => {
  const row = (period: string, grossPay: number, more: Any = {}) => {
    const { payrollDate, ...person } = more;
    const out = calculateVnPayroll({
      ...{ period, region: 'I', ...(payrollDate ? { payrollDate } : {}) },
      employees: [
        { code: 'NV1', grossPay: String(grossPay), dependants: 0, ...person },
      ],
    } as Any);
    if (!out.ok) throw new Error(JSON.stringify(out.issues));
    const { totals: x } = out.run;
    const add = (...v: string[]) => v.reduce((a, y) => a + Number(y), 0);
    return [
      add(x.employeeBhxh, x.employeeBhyt, x.employeeBhtn),
      add(x.employerBhxh, x.employerBhyt, x.employerBhtn),
      Number(x.pit),
    ];
  };
  const M = 1_000_000;
  const cases: [string, number, Any, number[]][] = [
    ['2026-06', 60 * M, {}, [5046000, 10194000, 4390800]],
    ['2026-08', 60 * M, {}, [5407000, 10973000, 4318600]],
    // June's pay on 5 July keeps June's cap; July's on 30 June has July's.
    [
      '2026-06',
      60 * M,
      { payrollDate: '2026-07-05' },
      [5046000, 10194000, 4390800],
    ],
    [
      '2026-07',
      60 * M,
      { payrollDate: '2026-06-30' },
      [5407000, 10973000, 4318600],
    ],
    [
      '2027-01',
      60 * M,
      { payrollDate: '2027-02-05' },
      [5407000, 10973000, 4318600],
    ],
    // 17.3% + 3% + 1%: 8,753,800 + 1,518,000 + 600,000.
    ['2027-02', 60 * M, {}, [5407000, 10871800, 4318600]],
    ['2027-02', 20 * M, {}, [2100000, 4260000, 120000]],
    ['2027-12', 20 * M, {}, [2100000, 4260000, 120000]],
    [
      '2027-12',
      20 * M,
      { payrollDate: '2028-01-05' },
      [2100000, 4260000, 120000],
    ],
    ['2028-01', 20 * M, {}, [2100000, 4300000, 120000]],
    // The other cap: 20 x 5,310,000, from January 20 x 5,700,000.
    [
      '2026-12',
      120 * M,
      { payrollDate: '2027-01-05' },
      [5869000, 11435000, 20089300],
    ],
    ['2027-01', 120 * M, {}, [5947000, 11513000, 20065900]],
    // At and above the older cap, at the new one.
    ['2026-08', 46.8 * M, {}, [4914000, 10062000, 2138600]],
    ['2026-08', 50.6 * M, {}, [5313000, 10879000, 2478700]],
    ['2026-08', 60 * M, { resident: false }, [5407000, 10973000, 12000000]],
    // Part of a month.
    ['2026-08', 27272727, {}, [2863636, 5863636, 445455]],
  ];
  for (const [period, pay, more, amounts] of cases)
    t.deepEqual(
      row(period, pay, more),
      amounts,
      `${period}, ${pay} ${JSON.stringify(more)}`
    );
  t.equal(olderRun(runOf('2026-06') as Any), null, 'June: the same by both');
  t.ok(olderRun(runOf('2026-07') as Any), 'July isn’t');
  t.end();
});

test('438: July to November posted by the older rules, December by these', async (t) => {
  const c = await make('tt133');
  const [q3, q4] = [months(7, 8, 9), months(10, 11)];
  const jul = await before(c, runOf(q3[0]));
  for (const m of [...q3.slice(1), ...q4]) await before(c, runOf(m));
  const names = (await c.balances('3335'))['3335'];
  t.equal(names, -5 * 4510800, 'withheld as before');

  const r = await quarter(
    c,
    q3.map((m) => runOf(m))
  );
  t.deepEqual(
    [at(r, '35'), at(r, '42'), at(r, '32')],
    [13532400, 13532400, 125562000],
    'the quarter: what was withheld'
  );
  t.deepEqual(codes(r), ['PAYROLL_OLDER_RULES'], 'named, and the ledger ties');
  t.deepEqual(r.issues[0].months, q3);
  t.deepEqual(r.issues[0].details[0].amounts, {
    older: { tax: '4510800', insuranceDeducted: '7146000' },
    now: { tax: '4438600', insuranceDeducted: '7507000' },
    ledger: { tax: '4510800', insuranceDeducted: null },
  });

  await posted(c, runOf('2026-12'));
  const year = await c.read('get_pit_finalisation', {
    payday: LAST,
    year: 2026,
    runs: [...q3, ...q4, '2026-12'].map((m) => runOf(m)),
    filedQuarters: [{ quarter: '2026-Q3', taxWithheld: '13532400' }],
  });
  t.equal(at(year, '33'), 5 * 4510800 + 4438600, 'the year');
  t.deepEqual(
    codes(year),
    ['PAYROLL_OLDER_RULES', 'PIT_FEWER_DEDUCTIONS'],
    'no quarter differs'
  );
  t.deepEqual(year.issues[0].months, [...q3, ...q4], 'December isn’t named');
  const [first] = year.annex.rows;
  t.deepEqual([first['18'], first['20'], first['21']].map(Number), [
    5 * 5046000 + 5407000,
    5 * 39454000 + 39093000,
    5 * 4390800 + 4318600,
  ]);

  // The entries we advise: they change no month's figures.
  await entry(c, '2026-12-29', [
    ['6422', 779000 * 5],
    ['3341', 361000 * 5],
    ['3383', -969000 * 5],
    ['3384', -171000 * 5],
  ]);
  await entry(c, '2026-12-30', [
    ['3335', 72200 * 5],
    ['3341', -72200 * 5],
  ]);
  const after = await c.read('get_pit_finalisation', {
    payday: LAST,
    year: 2026,
    runs: [...q3, ...q4, '2026-12'].map((m) => runOf(m)),
  });
  t.equal(at(after, '33'), at(year, '33'));
  t.deepEqual(after.annex.rows, year.annex.rows);
  t.deepEqual(codes(after), [
    'PAYROLL_OLDER_RULES',
    'PIT_FEWER_DEDUCTIONS',
    'LEDGER_DIFFERS',
  ]);
  t.ok(/to give it back to the employees/.test(after.issues[2].message));
  t.notOk(/neither a withholding/.test(after.issues[2].message));

  const asked = await c.read('calculate_vn_payroll', runOf('2026-07'));
  t.equal(asked.totals.pit, '4438600', 'asked again: these rules');
  t.deepEqual(asked.rulesChanged.entries, [
    {
      ...{ name: jul, status: 'Posted', rules: 'older' },
      missing: {
        employeeInsurance: '361000',
        employerInsurance: '779000',
        tradeUnionFee: '0',
        taxTooMuch: '72200',
      },
    },
  ]);
  await closeAll();
  t.end();
});

test('438: tax and insurance are compared apart', async (t) => {
  // July's insurance put right by hand, its tax left.
  const c = await make('tt133');
  await entry(c, '2026-07-31', [
    ['6421', 80000000 + 15273000],
    ['3341', -80000000 + 7507000 + 4510800],
    ['3383', -(50600000 * 0.255) - 20000000 * 0.255],
    ['3384', -(50600000 * 0.045) - 20000000 * 0.045],
    ['3385', -1600000],
    ['3335', -4510800],
  ]);
  for (const m of months(8, 9)) await before(c, runOf(m));
  const r = await quarter(
    c,
    months(7, 8, 9).map((m) => runOf(m))
  );
  t.deepEqual(
    [at(r, '42'), at(r, '32')],
    [13532400, 125562000 - 361000],
    'July: the tax withheld, the insurance deducted'
  );
  t.deepEqual(codes(r), ['PAYROLL_OLDER_RULES']);
  t.ok(
    /2026-07[^.]*the ledger has the right insurance/.test(r.issues[0].message)
  );

  // Nobody owes tax: the insurance alone tells it.
  const many = await make('tt133');
  const D = { ...A, dependants: 9 };
  await before(many, runOf('2026-07', [D]));
  const zero = await quarter(many, [runOf('2026-07', [D])]);
  t.equal(at(zero, '42'), 0);
  t.equal(zero.issues[0].details[0].insurance, 'older');

  // Neither: today's rules, no guess, three figures.
  const other = await make('tt133');
  await before(other, runOf('2026-07', [{ ...A, grossPay: '61000000' }]));
  const no = await quarter(other, [runOf('2026-07', [A])]);
  t.equal(at(no, '42'), 4318600);
  t.deepEqual(codes(no), ['PAYROLL_RULES_DIFFER', 'LEDGER_DIFFERS']);
  t.ok(
    ['4318600', '4390800', '4588800'].every((x) =>
      no.issues[0].message.includes(x)
    ),
    no.issues[0].message
  );

  // Two runs of a month, one before the update: each against its own entry.
  const two = await make('tt133');
  const C = { ...A, code: 'NV003' };
  const names = [
    await before(two, runOf('2026-12', [A])),
    await posted(two, runOf('2026-12', [C])),
  ];
  const split = await two.read('get_pit_return', {
    payday: LAST,
    period: '2026-Q4',
    runs: [A, C].map((e, i) => ({
      ...runOf('2026-12', [e]),
      journalEntry: names[i],
    })),
  });
  t.equal(at(split, '42'), 4390800 + 4318600);
  t.deepEqual(codes(split), ['PAYROLL_OLDER_RULES']);
  await closeAll();
  t.end();
});

test('438: nothing posted, or posted by these rules: nothing to say', async (t) => {
  const c = await make('tt133');
  const runs = [runOf('2026-07')];
  const none = await quarter(c, runs);
  t.equal(at(none, '42'), 4438600);
  t.deepEqual(codes(none), ['LEDGER_DIFFERS'], 'as before');
  const first = await draft(c, runOf('2026-07'));
  t.ok(first.rulesChanged, 'before the year’s end: what the older rules gave');
  t.notOk('warnings' in first, 'no other payroll');
  await c.post(JE, first.journalEntry.name);
  t.deepEqual(codes(await quarter(c, runs)), []);
  const small = await c.read('calculate_vn_payroll', runOf('2026-08', [B]));
  t.notOk('rulesChanged' in small, 'at 20 million the rules are the same');
  await closeAll();
  t.end();
});
