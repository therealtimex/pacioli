/* eslint-disable @typescript-eslint/no-unsafe-argument, @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-return */
/**
 * Issue 445: somebody paid twice in one calendar month pays income tax on both
 * together. Figures worked out by hand: region I, no dependants, 15.5 million
 * of deduction, 5% to 10 million, 10% to 30, 20% to 60. Of 20 million: 2.1 of
 * insurance, 2.4 left, 120,000. Of a bonus of 20 alone: 4.5 left, 225,000.
 * Together 22.4 left: 500,000 + 1,240,000 = 1,740,000, so 1,395,000 is missing.
 * Made-up people only (shared rule 9).
 */
import test from 'tape';
import { calculateVnPayroll } from '../payroll/vnPayroll';
import { lastDayOf } from '../payroll/vnPayroll';
import type { Any, Company } from './vatCompany287';
import { closeAll, make } from './vatCompany287';

const JE = 'JournalEntry';
const pay = (code = 'NV001', more: Any = {}) => ({
  ...{ code, grossPay: '20000000', dependants: 0 },
  ...more,
});
const bonus = (code = 'NV001', more: Any = {}) =>
  pay(code, { insuranceSalary: '0', ...more });
/** Paid on the month's last day, unless said otherwise; null: no day given. */
const run = (period: string, employees: Any[], day?: string | null): Any => ({
  ...{ period, region: 'I', employees },
  ...(day === null ? {} : { payrollDate: day ?? lastDayOf(period) }),
});
const draft = (c: Company, r: Any) =>
  c.write('create_draft_vn_payroll_entry', { ...r, expenseAccount: '6421' });
async function posted(c: Company, r: Any) {
  const { journalEntry } = await draft(c, r);
  await c.post(JE, journalEntry.name);
  return journalEntry.name as string;
}
const words = (d: Any) => (d.warnings ?? []).join(' ') as string;
const ask = async (c: Company, d: Any) =>
  (
    await c.write('request_approval', {
      schemaName: JE,
      name: d.journalEntry.name,
    })
  ).approval;
const at = (r: Any, id: string) =>
  Number(r.indicators.find((i: Any) => i.id === id).value);

test('445: who is paid twice in the month, and what is said', async (t) => {
  const DEC = '2026-12';
  const NORMAL = /which is normal/;
  const LESS = /Too little income tax/;
  const cases: [string, Any, Any, number, boolean][] = [
    ['same person', run(DEC, [pay()]), run(DEC, [bonus()]), 1, false],
    ['others', run(DEC, [pay()]), run(DEC, [pay('NV002')]), 0, true],
    [
      'one of them',
      run(DEC, [pay(), pay('NV002'), pay('NV003')]),
      run(DEC, [bonus('NV003'), pay('NV004')]),
      ...([1, false] as [number, boolean]),
    ],
    [
      'two periods paid in one month',
      run(DEC, [pay()], '2027-01-05'),
      run('2027-01', [bonus()], '2027-01-20'),
      ...([1, false] as [number, boolean]),
    ],
    [
      'each month paid on the 5th',
      run('2026-11', [pay()], '2026-12-05'),
      run(DEC, [pay()], '2027-01-05'),
      ...([0, false] as [number, boolean]),
    ],
    [
      'one period paid in two months',
      run(DEC, [pay()], '2027-01-05'),
      run(DEC, [bonus()], '2026-12-31'),
      ...([0, false] as [number, boolean]),
    ],
    [
      'non-resident: one flat rate',
      run(DEC, [pay('NV001', { resident: false })]),
      run(DEC, [bonus('NV001', { resident: false })]),
      ...([0, false] as [number, boolean]),
    ],
    [
      'no tax either way',
      run(DEC, [pay('NV001', { grossPay: '9000000' })]),
      run(DEC, [bonus('NV001', { grossPay: '5000000' })]),
      ...([0, false] as [number, boolean]),
    ],
  ];
  for (const [name, first, second, people, isNormal] of cases) {
    const c = await make('tt133');
    await posted(c, first);
    const d = await draft(c, second);
    const { payrollMonth } = await ask(c, d);
    t.equal(payrollMonth?.together?.people ?? 0, people, name);
    t.equal(LESS.test(words(d)), people > 0, `${name}: said of the tax`);
    t.equal(NORMAL.test(words(d)), isNormal, `${name}: normal`);
    const shown = words(d) + JSON.stringify(payrollMonth ?? '');
    t.notOk(/NV\d/.test(shown), `${name}: no code`);
    // One of two people: not one person's amount.
    if (people)
      t.equal(
        payrollMonth.together.missing,
        second.employees.length > 1 ? null : '1395000'
      );
    await closeAll();
  }
  t.end();
});

test('445: the advice, followed in the books', async (t) => {
  const c = await make('tt133');
  const salary = run('2026-12', [pay()]);
  const first = await posted(c, salary);
  // A first draft of the bonus is discarded before it is calculated again.
  const tried = await draft(c, run('2026-12', [bonus()]));
  t.ok(/discard this draft first/.test(words(tried)));
  await c.write('discard_draft', {
    ...{ schemaName: JE, name: tried.journalEntry.name },
  });
  const alone = await c.read('calculate_vn_payroll', run('2026-12', [bonus()]));
  t.equal(alone.totals.pit, '225000');
  const { paidEarlier, isOneRunPossible, note } = alone.paidTogether;
  t.equal(isOneRunPossible, false, 'the first is posted: it stays');
  t.ok(/less what was withheld/.test(note));
  t.deepEqual(paidEarlier, [
    {
      ...{ code: 'NV001', dependants: 0, resident: true },
      paidEarlier: {
        taxablePay: '20000000',
        employeeInsurance: '2100000',
        taxWithheld: '120000',
        insuranceSalary: '20000000',
      },
    },
  ]);
  const right = run('2026-12', [
    bonus('NV001', { paidEarlier: paidEarlier[0].paidEarlier }),
  ]);
  const d = await draft(c, right);
  t.equal(d.run.totals.pit, '1620000', 'together 1,740,000');
  t.notOk(/Too little|isn’t what/.test(words(d)), words(d));
  const { payrollMonth: seen } = await ask(c, d);
  t.notOk('together' in seen);
  t.deepEqual(seen.told, {
    ...{ month: '2026-12', people: 1, unknown: 0, otherPerson: 0 },
    ...{ paid: '20000000', taxWithheld: '120000' },
  });
  await c.post(JE, d.journalEntry.name);

  const q = await c.read('get_pit_return', {
    period: '2026-Q4',
    runs: [salary, right],
  });
  t.deepEqual(
    ['32', '35', '42'].map((id) => at(q, id)),
    [22400000, 1740000, 1740000]
  );
  t.deepEqual([q.ledger.ties, q.issues], [true, []]);
  const y = await c.read('get_pit_finalisation', {
    year: 2026,
    runs: [salary, right],
  });
  const [row] = y.annex.rows;
  t.deepEqual(
    [row[16], row[20], row[21]].map(Number),
    [15500000, 22400000, 1740000]
  );

  // Told otherwise than Pacioli has it.
  const wrong = run('2026-12', [
    bonus('NV001', {
      paidEarlier: { ...paidEarlier[0].paidEarlier, taxWithheld: '1800000' },
    }),
  ]);
  const w = await c.read('calculate_vn_payroll', wrong);
  t.equal(w.totals.pit, '0', 'never below zero');
  t.ok(/^60000 more tax was withheld/.test(w.rows[0].warnings[0]));
  t.ok(w.statedOtherwise.note.includes('isn’t what the payrolls'));
  t.ok(first);
  await closeAll();

  // Neither is posted: one run for both.
  const c2 = await make('tt133');
  await draft(c2, salary);
  const second = await draft(c2, run('2026-12', [bonus()]));
  t.ok(/discard both and draft one run/.test(words(second)));
  const all = await c2.read(
    'calculate_vn_payroll',
    run('2027-02', [
      pay('NV001', { grossPay: '40000000', insuranceSalary: '20000000' }),
    ])
  );
  t.equal(all.totals.pit, '1740000');
  await closeAll();
  t.end();
});

test('445: a month posted with the deductions twice, in the returns', async (t) => {
  // finance-architect's example: 30 million a month, and a bonus of 30.
  const of = (period: string, make1 = pay) =>
    run(period, [make1('NV001', { grossPay: '30000000' })]);
  const runs = [
    of('2026-10'),
    of('2026-11'),
    of('2026-12'),
    of('2026-12', bonus),
  ];
  const c = await make('tt133');
  for (const r of runs) await posted(c, r);
  const q = await c.read('get_pit_return', { period: '2026-Q4', runs });
  t.deepEqual(
    ['20', '32', '33', '35', '42', '43'].map((id) => at(q, id)),
    [120000000, 64050000, 64050000, 6040000, 2855000, 2855000]
  );
  t.equal(q.ledger.ties, true, 'what was withheld is what the books have');
  t.deepEqual(
    q.issues.map((i: Any) => [i.code, i.months]),
    [['PAYROLL_PAID_TOGETHER', ['2026-12']]]
  );
  t.ok(q.issues[0].message.includes('3185000 VND (people: 1)'));
  t.notOk(/NV\d/.test(JSON.stringify(q.issues)), 'no code');
  const y = await c.read('get_pit_finalisation', { year: 2026, runs });
  const [row] = y.annex.rows;
  t.deepEqual(
    [row[16], row[20], row[21]].map(Number),
    [46500000, 64050000, 2855000]
  );
  t.equal(y.issues[0].code, 'PAYROLL_PAID_TOGETHER');
  await closeAll();
  t.end();
});

test('445: the ended rules are named only where they can matter', async (t) => {
  const c = await make('tt133');
  const all = run('2026-12', [
    pay('NV001', { grossPay: '120000000', insuranceSalary: '60000000' }),
  ]);
  const before = await c.read('calculate_vn_payroll', all);
  t.ok('rulesChanged' in before, 'nothing known of the month: it may matter');
  // This version made the salary's run; it is cancelled for one with all pay.
  const salary = run('2026-12', [pay('NV001', { grossPay: '60000000' })]);
  await c.post(JE, await posted(c, salary), 'cancel');
  const d = await draft(c, all);
  t.notOk('rulesChanged' in d, 'no older Pacioli made this month');
  t.notOk('warnings' in d, 'and the cancelled run isn’t named');
  t.equal(d.run.totals.pit, '20227900');
  await closeAll();
  t.end();
});

test('445: what was paid earlier, by the rules alone', (t) => {
  const M = (n: number) => String(n * 1e6);
  const of = (gross: number, insured: number, more: Any = {}) => {
    const out = calculateVnPayroll(
      run('2026-12', [
        pay('NV001', {
          grossPay: M(gross),
          insuranceSalary: M(insured),
          ...more,
        }),
      ]) as Any
    );
    if (!out.ok) throw new Error(JSON.stringify(out.issues));
    const [row] = out.run.rows;
    return [row.employeeInsurance, row.amounts.pit];
  };
  const told = (
    taxablePay: number,
    employeeInsurance: string,
    taxWithheld: string,
    insured?: number
  ) => ({
    paidEarlier: {
      ...{ taxablePay: M(taxablePay), employeeInsurance, taxWithheld },
      ...(insured ? { insuranceSalary: M(insured) } : {}),
    },
  });
  t.deepEqual(of(60, 60), ['5407000', '4318600']);
  t.deepEqual(of(60, 0, told(60, '5407000', '4318600')), ['0', '15909300']);
  t.deepEqual(
    of(20, 20, told(20, '2100000', '120000')),
    ['2100000', '1410000'],
    'another period: its own insurance'
  );
  // BHXH and BHYT are full at 50.6 million; BHTN goes on to 106.2: 46.2 at 1%.
  t.deepEqual(of(60, 60, told(60, '5407000', '4318600', 60))[0], '462000');
  t.equal(of(120, 120)[0], '5869000', 'the same as in one run');
  t.deepEqual(
    of(20, 0, { resident: false, ...told(20, '2100000', '4000000') }),
    ['0', '4000000']
  );
  const bad = (more: Any) => {
    const out = calculateVnPayroll(
      run('2026-12', [{ ...pay(), ...more }]) as Any
    );
    return out.ok ? [] : out.issues.map((i) => i.field);
  };
  const { paidEarlier } = told(20, '0', '0');
  t.deepEqual(bad({ paidEarlier }), ['employees[0].insuranceSalary']);
  for (const key of ['taxablePay', 'employeeInsurance', 'taxWithheld'])
    for (const x of ['-1', '0.5'])
      t.deepEqual(
        bad({
          insuranceSalary: '0',
          paidEarlier: { ...paidEarlier, [key]: x },
        }),
        [`employees[0].paidEarlier.${key}`]
      );
  t.end();
});

test('445: the approver sees what the agent gave as paid earlier', async (t) => {
  const told = (taxWithheld: string, more: Any = {}) => ({
    paidEarlier: {
      ...{ taxablePay: '20000000', employeeInsurance: '2100000' },
      ...{ taxWithheld, insuranceSalary: '20000000', ...more },
    },
  });
  const seen = async (c: Company, d: Any) =>
    (await ask(c, d)).payrollMonth.told;
  const c = await make('tt133');
  await posted(c, run('2026-12', [pay(), pay('NV002')]));
  // NV001 as Pacioli has it, NV002 not, NV003 is in no payroll of Pacioli.
  const d = await draft(
    c,
    run('2026-12', [
      bonus('NV001', told('120000')),
      bonus('NV002', told('1800000')),
      bonus('NV003', told('120000')),
    ])
  );
  t.ok(/paidEarlier isn’t what.*people: 1/.test(words(d)), words(d));
  const one = { people: 1, paid: null, taxWithheld: null };
  t.deepEqual(await seen(c, d), {
    ...{ month: '2026-12', people: 3, unknown: 1, otherPerson: 0 },
    ...{ paid: '60000000', taxWithheld: '2040000' },
    differs: { told: one, inPacioli: one },
  });
  t.notOk(/NV\d/.test(JSON.stringify(await ask(c, d))), 'no code');
  await closeAll();

  // A third payroll, told of both: the second is still as it was told.
  const c2 = await make('tt133');
  await posted(c2, run('2026-12', [pay(), pay('NV002')]));
  const both = (more: Any) => [bonus('NV001', more), bonus('NV002', more)];
  const second = await draft(c2, run('2026-12', both(told('120000'))));
  const third = await draft(
    c2,
    run('2026-12', both(told('1740000', { taxablePay: '40000000' })))
  );
  t.notOk((await seen(c2, second)).differs, 'a later payroll changes nothing');
  t.notOk((await seen(c2, third)).differs, 'told of both');
  // Two of three differ: their sums would tell the third one's amounts.
  const c4 = await make('tt133');
  const codes = ['NV001', 'NV002', 'NV003'];
  await posted(
    c4,
    run(
      '2026-12',
      codes.map((code) => pay(code))
    )
  );
  const twoOff = await draft(
    c4,
    run('2026-12', [
      bonus('NV001', told('120000')),
      bonus('NV002', told('0')),
      bonus('NV003', told('0')),
    ])
  );
  const none = { people: 2, paid: null, taxWithheld: null };
  t.deepEqual((await seen(c4, twoOff)).differs, {
    told: none,
    inPacioli: none,
  });
  t.equal((await seen(c2, third)).paid, '80000000');
  await closeAll();

  // Dependants left out beside a salary that had two (9097690a's case).
  const c3 = await make('tt133');
  const with2 = { grossPay: '30000000', dependants: 2 };
  await posted(c3, run('2026-12', [pay('NV001', with2)]));
  const alone = await c3.read(
    'calculate_vn_payroll',
    run('2026-12', [bonus('NV001', { grossPay: '15000000', dependants: 2 })])
  );
  const [{ paidEarlier, dependants }] = alone.paidTogether.paidEarlier;
  t.equal(dependants, 2);
  const of = (n: number) =>
    run('2026-12', [
      bonus('NV001', { grossPay: '15000000', dependants: n, paidEarlier }),
    ]);
  const right = await c3.read('calculate_vn_payroll', of(2));
  t.deepEqual([right.totals.pit, right.statedOtherwise], ['895000', undefined]);
  const slip = await draft(c3, of(0));
  t.equal(slip.run.totals.pit, '2135000');
  t.ok(/Dependants or tax residence aren’t the same/.test(words(slip)));
  t.equal((await seen(c3, slip)).otherPerson, 1, 'the approver sees it too');
  await closeAll();
  t.end();
});

test('445: two months paid in one month, in the quarter and the year', async (t) => {
  // Twelve salaries of 20 million; November's and December's paid in December.
  const months = Array.from({ length: 12 }, (_, i) => i + 1).map((m) =>
    run(
      `2026-${String(m).padStart(2, '0')}`,
      [pay()],
      m === 11 ? '2026-12-05' : undefined
    )
  );
  const c = await make('tt133');
  for (const r of months) await posted(c, r);
  const year = async (runs: Any[]) => {
    const y = await c.read('get_pit_finalisation', { year: 2026, runs });
    const [row] = y.annex.rows;
    return {
      row: [row[16], row[20], row[21]].map(Number),
      codes: y.issues.map((i: Any) => i.code),
      ties: y.ledger.ties,
    };
  };
  // Of 12 x 2.4 million left; the deduction of twelve months.
  const y = await year(months);
  t.deepEqual(y.row, [186000000, 28800000, 1440000]);
  // November's entry is dated in its own month, December the month of payment.
  t.deepEqual(y.codes, ['PAYROLL_PAID_TOGETHER']);
  const q = await c.read('get_pit_return', {
    period: '2026-Q4',
    runs: months.slice(9),
  });
  // October 2.4; December 40 - 4.2 - 15.5 = 20.3 left, tax 1,530,000.
  t.deepEqual(
    ['32', '35', '42'].map((id) => at(q, id)),
    [22700000, 1650000, 360000]
  );

  // The missing 1,290,000 is booked; the second run says what was paid.
  const { name } = await c.write('create_draft_journal_entry', {
    date: '2026-12-31',
    lines: [
      { account: '3341', debit: '1290000' },
      { account: '3335', credit: '1290000' },
    ],
  });
  await c.post(JE, name);
  const paidEarlier = {
    ...{ taxablePay: '20000000', employeeInsurance: '2100000' },
    taxWithheld: '120000',
  };
  const december = run('2026-12', [
    pay('NV001', { insuranceSalary: '20000000', paidEarlier }),
  ]);
  const right = [...months.slice(0, 11), december];
  t.deepEqual(await year(right), {
    ...{ row: [186000000, 28800000, 2730000], codes: [] },
    ties: true,
  });
  const q2 = await c.read('get_pit_return', {
    period: '2026-Q4',
    runs: right.slice(9),
  });
  t.deepEqual(
    [
      q2.ledger.ties,
      q2.issues.length,
      at(q2, '32'),
      at(q2, '35'),
      at(q2, '42'),
    ],
    [true, 0, 22700000, 1650000, 1650000]
  );
  await closeAll();
  t.end();
});

test('445: no tax withheld at all, and no tax missing', async (t) => {
  const c = await make('tt133');
  const both = (a: string, b: string) => [
    run('2026-12', [pay('NV001', { grossPay: a })]),
    run('2026-12', [bonus('NV001', { grossPay: b })]),
  ];
  const q = async (runs: Any[]) =>
    c.read('get_pit_return', { period: '2026-Q4', runs });
  const low = await q(both('9000000', '5000000'));
  t.equal(at(low, '32'), 0);
  t.equal(low.issues[0].code, 'PAYROLL_DEDUCTION_ONCE');
  t.notOk(/file|accountant/.test(low.issues[0].message), 'nothing to settle');
  // 15 + 15: 0 withheld twice, 792,500 had to be.
  const some = await q(both('15000000', '15000000'));
  t.deepEqual(
    ['17', '30', '35', '42'].map((id) => at(some, id)),
    [0, 30000000, 792500, 0]
  );
  await closeAll();
  t.end();
});

test('445: what the notices must not mix up', async (t) => {
  // Non-residents: 20% of each pay, also where the table would take more.
  const c = await make('tt133');
  const abroad = { grossPay: '200000000', resident: false };
  await posted(c, run('2026-12', [pay('NV001', abroad)]));
  const d = await draft(c, run('2026-12', [bonus('NV001', abroad)]));
  t.equal(d.run.totals.pit, '40000000');
  t.notOk(/Too little/.test(words(d)), 'nothing is missing');
  t.notOk('together' in (await ask(c, d)).payrollMonth);
  await closeAll();

  // Two drafts for two periods, paid in one month: never one run.
  const c2 = await make('tt133');
  await draft(c2, run('2026-11', [pay()], '2026-12-05'));
  const second = await draft(c2, run('2026-12', [pay()]));
  t.notOk(/discard both/.test(words(second)), words(second));
  const { together } = (await ask(c2, second)).payrollMonth;
  t.equal(together.isOneRunPossible, false);
  const { paidTogether } = await c2.read(
    'calculate_vn_payroll',
    run('2026-12', [pay('NV001', { grossPay: '21000000' })])
  );
  t.ok(paidTogether, 'and it gives what was paid');
  await closeAll();

  const c3 = await make('tt133');
  await posted(c3, run('2026-11', [pay()], '2026-12-05'));
  const { paidTogether: other } = await c3.read(
    'calculate_vn_payroll',
    run('2026-12', [pay()])
  );
  t.notOk(
    'insuranceSalary' in other.paidEarlier[0].paidEarlier,
    'another period has limits of its own'
  );
  // The year: nothing withheld, though 792,500 had to be.
  const low = [
    run('2026-12', [pay('NV001', { grossPay: '15000000' })]),
    run('2026-12', [bonus('NV001', { grossPay: '15000000' })]),
  ];
  const y = await c3.read('get_pit_finalisation', { year: 2026, runs: low });
  t.deepEqual([at(y, '17'), at(y, '31'), at(y, '33')], [0, 30000000, 0]);
  const codes = y.issues.map((i: Any) => i.code);
  t.ok(codes.includes('PAYROLL_PAID_TOGETHER'));
  t.notOk(codes.includes('PAYROLL_DEDUCTION_ONCE'), 'a month is named once');
  await closeAll();

  // The salary is cancelled and drafted again, the same, after the bonus.
  const c4 = await make('tt133');
  const salary = run('2026-12', [pay()]);
  const first = await posted(c4, salary);
  const paidEarlier = {
    ...{ taxablePay: '20000000', employeeInsurance: '2100000' },
    ...{ taxWithheld: '120000', insuranceSalary: '20000000' },
  };
  const told = await draft(
    c4,
    run('2026-12', [bonus('NV001', { paidEarlier })])
  );
  await c4.post(JE, first, 'cancel');
  await posted(c4, salary);
  const seen = (await ask(c4, told)).payrollMonth.told;
  t.deepEqual([seen.differs, seen.unknown], [undefined, 0], 'still the same');
  await closeAll();
  t.end();
});

test('445: a day of payment is missing: a question, never an amount', async (t) => {
  const [DEC, JAN] = ['2026-12', '2027-01'];
  type Row = [string, Any, Any, 'amount' | 'asks' | null, string?];
  const a = (day: string | null) => run(DEC, [pay()], day);
  const b = (period: string, day: string | null) => run(period, [bonus()], day);
  const rows: Row[] = [
    ['both days, one month', a('2026-12-28'), b(DEC, '2026-12-20'), 'amount'],
    ['both days, two months', a('2027-01-05'), b(DEC, '2026-12-28'), null],
    ['salary has none', a(null), b(DEC, '2026-12-28'), 'asks', DEC],
    ['none, a bonus in January', a(null), b(DEC, '2027-01-20'), 'asks', JAN],
    ['bonus has none', a('2026-12-28'), b(DEC, null), 'asks', DEC],
    ['none, a salary in January', a('2027-01-05'), b(DEC, null), 'asks', JAN],
    ['neither has one', a(null), b(DEC, null), 'asks', DEC],
    ['two periods, both days', a('2027-01-05'), b(JAN, '2027-01-20'), 'amount'],
    ['two periods, two months', a('2026-12-28'), b(JAN, '2027-01-20'), null],
    ['two periods, none', a(null), b(JAN, '2027-01-20'), 'asks', JAN],
    ['two periods, the later none', a('2027-01-05'), b(JAN, null), 'asks', JAN],
    ['every ordinary month', a(null), b(JAN, null), null],
    [
      'November paid on 5 December',
      run('2026-11', [pay()], '2026-12-05'),
      a(null),
      ...(['asks', DEC] as ['asks', string]),
    ],
  ];
  for (const [name, x, y, is, month] of rows)
    for (const [first, second] of [
      [x, y],
      [y, x],
    ]) {
      const c = await make('tt133');
      await posted(c, first);
      const d = await draft(c, second);
      const seen = (await ask(c, d)).payrollMonth ?? {};
      t.equal(!!seen.together, is === 'amount', `${name}: amount`);
      t.equal(/Too little/.test(words(d)), is === 'amount', `${name}: said`);
      t.deepEqual(
        (seen.dayMissing ?? []).map((m: Any) => m.month),
        is === 'asks' ? [month] : [],
        `${name}: question`
      );
      if (is === 'asks') {
        const without = seen.dayMissing[0].without.length;
        const noDay = [first, second].filter((r) => !r.payrollDate).length;
        t.equal(without, noDay, `${name}: names those without a day`);
        t.ok(
          /the day of payment is missing for this/.test(words(d)) ===
            !second.payrollDate,
          words(d)
        );
      }
      // The quarter needs every day (issue 446).
      const runs = [first, second];
      if (runs.some((r) => !r.payrollDate)) {
        const no = await c
          .read('get_pit_return', { period: '2026-Q4', runs })
          .catch((e: Any) => e.details?.reason);
        t.equal(no, 'PIT_PAYMENT_DAY_REQUIRED', `${name}: the return asks`);
      } else if (runs.every((r) => r.payrollDate.startsWith(DEC))) {
        const q = await c.read('get_pit_return', { period: '2026-Q4', runs });
        const codes = q.issues.map((i: Any) => i.code);
        t.equal(codes.includes('PAYROLL_PAID_TOGETHER'), is === 'amount');
        const alone = x.period === DEC ? 345000 : 240000;
        t.equal(
          at(q, '35'),
          is === 'amount' ? 1740000 : alone,
          `${name}: [35]`
        );
        t.equal(at(q, '42'), alone);
      }
      await closeAll();
    }
  t.end();
});

test('445: the answer to the question, followed in the books', async (t) => {
  const c = await make('tt133');
  await posted(c, run('2026-12', [pay()], null));
  const b = run('2026-12', [bonus()], '2026-12-28');
  const tried = await draft(c, b);
  await c.write('discard_draft', {
    schemaName: JE,
    name: tried.journalEntry.name,
  });
  const alone = await c.read('calculate_vn_payroll', b);
  t.notOk('paidTogether' in alone, 'nothing is claimed');
  const [{ paidEarlier, month }] = alone.paymentDayMissing;
  t.equal(month, '2026-12');
  const told = bonus('NV001', { paidEarlier: paidEarlier[0].paidEarlier });
  const d = await draft(c, run('2026-12', [told], '2026-12-28'));
  t.equal(d.run.totals.pit, '1620000', '1,740,000 less 120,000');
  t.notOk(/day of payment|isn’t what/.test(words(d)), words(d));
  const seen = (await ask(c, d)).payrollMonth;
  t.notOk('dayMissing' in seen, 'it isn’t asked again');
  t.deepEqual([seen.told.differs, seen.told.unknown], [undefined, 0]);
  await closeAll();

  // Told of November's salary only: December's has no day, and is no fault.
  const c2 = await make('tt133');
  await posted(c2, run('2026-11', [pay()], '2026-12-05'));
  const calc = await c2.read('calculate_vn_payroll', b);
  const by = calc.paidTogether.paidEarlier[0].paidEarlier;
  await posted(
    c2,
    run('2026-12', [bonus('NV001', { paidEarlier: by })], '2026-12-28')
  );
  const last = await draft(c2, run('2026-12', [pay()], null));
  t.equal(last.run.totals.pit, '120000');
  t.notOk(/Too little/.test(words(last)), 'no false notice in January');
  t.ok(/Ask the Human whether/.test(words(last)));
  await closeAll();
  t.end();
});

test('445: a non-resident paid twice, in the quarter', async (t) => {
  const c = await make('tt133');
  const abroad = { grossPay: '200000000', resident: false };
  const runs = [
    run('2026-12', [pay('NN1', abroad)]),
    run('2026-12', [bonus('NN1', abroad)]),
  ];
  const q = await c.read('get_pit_return', { period: '2026-Q4', runs });
  t.equal(at(q, '35'), 80000000, '20% of each');
  t.notOk(q.issues.some((i: Any) => /PAYROLL/.test(i.code)));
  await closeAll();
  t.end();
});
