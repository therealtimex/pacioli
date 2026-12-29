/* eslint-disable @typescript-eslint/no-unsafe-argument, @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-return */
/**
 * Issue 446: tax on wages counts in the month in which the pay is paid, its
 * cost in the month of the work. By hand: 20 million, no dependants, 2.1 of
 * insurance, 15.5 of deduction: 2.4 left, 120,000 of tax. Issue 448: [20] of
 * the year's annex is the year's. Made-up people only (shared rule 9).
 */
import { setPeriodLock } from 'models/closing/periodLock';
import test from 'tape';
import { AgentToolError } from '../errors';
import { taxCalendar } from '../finance/taxCalendar';
import { entryDateOf, paydayOf } from '../payroll/paymentDay';
import type { Any, Company } from './vatCompany287';
import { closeAll, make } from './vatCompany287';

const JE = 'JournalEntry';
const pay = (grossPay = 20, more: Any = {}) => ({
  ...{ code: 'NV001', grossPay: String(grossPay * 1e6), dependants: 0 },
  ...more,
});
const run = (period: string, payrollDate?: string, employee = pay()): Any => ({
  ...{ period, region: 'I', employees: [employee] },
  ...(payrollDate ? { payrollDate } : {}),
});
const draft = async (c: Company, r: Any) =>
  (
    await c.write('create_draft_vn_payroll_entry', {
      ...r,
      expenseAccount: '6421',
    })
  ).journalEntry;
async function posted(c: Company, r: Any) {
  const { name } = await draft(c, r);
  await c.post(JE, name);
  return name as string;
}
const quarter = (c: Company, period: string, runs: Any[], more = {}) =>
  c.read('get_pit_return', { period, runs, ...more });
const yearOf = (c: Company, year: number, runs: Any[]) =>
  c.read('get_pit_finalisation', { year, runs });
const at = (r: Any, id: string) =>
  Number(r.indicators.find((i: Any) => i.id === id).value);
const codes = (r: Any): string[] => r.issues.map((i: Any) => i.code);
async function refused(call: Promise<unknown>): Promise<AgentToolError> {
  try {
    await call;
  } catch (e) {
    return e as AgentToolError;
  }
  throw new Error('not refused');
}

test('446: the date of the entry stays in the month of the work', (t) => {
  const of = (payrollDate?: string, entryDate?: string) =>
    entryDateOf({ period: '2026-12', payrollDate, entryDate });
  t.equal(of(), '2026-12-31');
  t.equal(of('2026-12-20'), '2026-12-20');
  t.equal(of('2027-01-05'), '2026-12-31', 'paid in the next month');
  t.equal(of('2026-11-28'), '2026-12-01', 'paid before it');
  t.equal(of('2027-01-05', '2027-01-05'), '2027-01-05', 'as asked');
  t.equal(paydayOf('2026-12', { day: 5, of: 'next' }), '2027-01-05');
  t.equal(paydayOf('2027-01', { day: 31, of: 'next' }), '2027-02-28');
  t.equal(paydayOf('2027-02', { day: 31, of: 'same' }), '2027-02-28');
  t.end();
});

test('446: December’s salary paid in January', async (t) => {
  const c = await make('tt133');
  const runs = [
    run('2026-11', '2026-12-05'),
    run('2026-12', '2027-01-05'),
    run('2027-01', '2027-02-05'),
  ];
  const entry = await draft(c, runs[1]);
  t.equal(entry.date.slice(0, 10), '2026-12-31', 'its cost stays in December');
  await c.write('discard_draft', { schemaName: JE, name: entry.name });
  for (const r of runs) await posted(c, r);
  const q4 = await quarter(c, '2026-Q4', runs.slice(0, 1));
  t.deepEqual([at(q4, '32'), at(q4, '42')], [2400000, 120000]);
  t.equal(q4.ledger.ties, true, 'December’s entry isn’t in it');
  t.deepEqual(codes(q4), ['PIT_OTHER_QUARTER']);
  const q1 = await quarter(c, '2027-Q1', runs.slice(1));
  t.deepEqual([at(q1, '32'), at(q1, '42')], [4800000, 240000]);
  t.equal(q1.ledger.ties, true);
  t.deepEqual(q1.salaries, [
    { period: '2026-12', paidOn: '2027-01-05' },
    { period: '2027-01', paidOn: '2027-02-05' },
  ]);
  // Before v0.4.87 the fourth quarter had it.
  t.deepEqual(codes(q1), ['PIT_FILED_BY_PERIOD']);
  t.ok(
    /Did the return you filed for 2026-Q4 have it/.test(q1.issues[0].message)
  );
  const e = await refused(quarter(c, '2026-Q4', runs.slice(0, 2)));
  t.ok(
    /2026-12, paid on 2027-01-05, belongs to 2027-Q1/.test(JSON.stringify(e))
  );

  // January's, paid before its month: tax in the old year, cost in the new.
  const c2 = await make('tt133');
  const early = run('2027-01', '2026-12-28');
  const name = await posted(c2, early);
  const q = await quarter(c2, '2026-Q4', [early]);
  t.deepEqual([at(q, '42'), q.ledger.ties], [120000, true]);
  t.equal(q.ledger.withholdings[0].name, name);
  t.equal(q.ledger.withholdings[0].date.slice(0, 10), '2027-01-01');
  await closeAll();
  t.end();
});

test('446: without a day of payment there are no figures', async (t) => {
  const c = await make('tt133');
  const all = ['2026-10', '2026-11', '2026-12'].map((p) => run(p));
  const e = await refused(quarter(c, '2026-Q4', all));
  t.equal((e.details as Any).reason, 'PIT_PAYMENT_DAY_REQUIRED');
  t.equal((e.details as Any).runs.length, 3);
  t.ok(/Ask the Human for 2026-10, 2026-11, 2026-12/.test(e.message));
  const y = await refused(yearOf(c, 2026, all));
  t.equal((y.details as Any).reason, 'PIT_PAYMENT_DAY_REQUIRED');
  const payday = { day: 31, of: 'same' };
  const one = await quarter(c, '2026-Q4', all, { payday });
  t.equal(at(one, '42'), 360000, 'one answer for all runs');
  // The call that drafted the entry has the day.
  await posted(c, run('2026-10', '2026-11-05'));
  const known = await quarter(c, '2026-Q4', [run('2026-10')]);
  t.deepEqual(known.salaries, [{ period: '2026-10', paidOn: '2026-11-05' }]);
  // Two entries of a month, one without a day: it isn't known.
  await posted(c, run('2026-10'));
  const two = await refused(quarter(c, '2026-Q4', [run('2026-10')]));
  t.equal((two.details as Any).reason, 'PIT_PAYMENT_DAY_REQUIRED');
  await closeAll();
  t.end();
});

// finance-architect: an entry's date is not a day of payment, and neither the
// books nor the Human's answer wins in silence.
test('446: the date of an entry is not its day of payment', async (t) => {
  const next = { payday: { day: 5, of: 'next' } };
  const december = [run('2026-12')];
  const reasonOf = async (call: Promise<unknown>) =>
    ((await refused(call)).details as Any).reason;
  for (const [given, day] of [
    [{ date: '2026-12-31', netPayment: false }, null],
    [{ netPayment: false }, null],
    [
      { date: '2026-12-31', paymentDate: '2027-01-05', bankAccount: '1111' },
      '2027-01-05',
    ],
  ] as const) {
    const c = await make('tt133');
    const { mapping } = await c.write('set_payroll_mapping', {
      ...{ name: 'Default', preset: 'vn-tt133', expenseAccount: '6421' },
    });
    const { rows } = await c.read('calculate_vn_payroll', run('2026-12'));
    const header = mapping.sheetHeader as string[];
    const cells = header.map((k) =>
      k === 'code' ? 'NV001' : rows[0].amounts[k] ?? rows[0][k] ?? '0'
    );
    const { journalEntry } = await c.write('import_payroll_run', {
      ...{ mapping: 'Default', period: '2026-12', ...given },
      content: [header.join(','), cells.join(',')].join('\n'),
    });
    await c.post(JE, journalEntry.name);
    const how = JSON.stringify(given);
    if (day) {
      const q1 = await quarter(c, '2027-Q1', december);
      t.deepEqual(q1.salaries, [{ period: '2026-12', paidOn: day }], how);
    } else {
      const e = await refused(quarter(c, '2026-Q4', december));
      t.equal((e.details as Any).reason, 'PIT_PAYMENT_DAY_REQUIRED', how);
      t.ok(/2026-12 is dated 2026-12-31/.test(e.message), e.message);
    }
    const said = await quarter(c, '2027-Q1', december, next);
    t.equal(at(said, '42'), 120000, how);
    t.equal(said.ledger.ties, true, how);
    await closeAll();
  }

  // The call has the day: another answer is named, never dropped.
  const c = await make('tt133');
  const name = await posted(c, run('2026-10', '2026-10-31'));
  const october = [run('2026-10')];
  const e = await refused(quarter(c, '2026-Q4', october, next));
  t.equal((e.details as Any).reason, 'PIT_PAYMENT_DAYS_DIFFER');
  t.ok(/have 2026-10-31 for the salary of 2026-10/.test(e.message), e.message);
  t.ok(/your answer gives 2026-11-05/.test(e.message));
  const sameMonth = { payday: { day: 28, of: 'same' } };
  const kept = await quarter(c, '2026-Q4', october, sameMonth);
  t.deepEqual(kept.salaries, [{ period: '2026-10', paidOn: '2026-10-31' }]);
  // The page sends a day with each run: the figures are its, and both named.
  const given = await quarter(c, '2026-Q4', [run('2026-10', '2026-11-05')]);
  t.ok(codes(given).includes('PIT_PAYMENT_DAYS_DIFFER'), codes(given).join());

  // Up to v0.4.81 payrollDate was the entry's date, and the answer had no
  // rulesOf: such a call says nothing about payment.
  const [call] = (await c.fyo.db.getAllRaw('AgentToolCall', {
    fields: ['name', 'response'],
    filters: { referenceName: name, tool: 'create_draft_vn_payroll_entry' },
  })) as { name: string; response: string }[];
  const answer = JSON.parse(call.response);
  t.ok(answer.run.rulesOf, 'a call of today has it');
  delete answer.run.rulesOf;
  await c.fyo.db.update('AgentToolCall', {
    name: call.name,
    response: JSON.stringify(answer),
  });
  t.equal(
    await reasonOf(quarter(c, '2026-Q4', october)),
    'PIT_PAYMENT_DAY_REQUIRED'
  );
  const later = await quarter(c, '2026-Q4', october, next);
  t.deepEqual(later.salaries, [{ period: '2026-10', paidOn: '2026-11-05' }]);
  t.equal(later.ledger.ties, true);
  await closeAll();
  t.end();
});

test('446: an entry whose day the books don’t have', async (t) => {
  // As v0.4.86 advised: December's salary without its day.
  const c = await make('tt133');
  await posted(c, run('2026-12'));
  const runs = [run('2026-12', '2027-01-05')];
  const q1 = await quarter(c, '2027-Q1', runs);
  t.equal(q1.ledger.ties, true, 'the only run and entry of that month');
  // A second entry of that month without a day: neither is decided.
  await posted(c, run('2026-12', undefined, pay(20, { code: 'NV002' })));
  const twoEntries = await quarter(c, '2027-Q1', runs);
  t.ok(
    codes(twoEntries).includes('PIT_PAYMENT_DAY_UNKNOWN'),
    codes(twoEntries).join()
  );
  t.equal(twoEntries.ledger.ties, false);
  // By hand, dated in December.
  const c2 = await make('tt133');
  const hand = await c2.write('create_draft_journal_entry', {
    date: '2026-12-31',
    lines: [
      { account: '3341', debit: '120000' },
      { account: '3335', credit: '120000' },
    ],
  });
  await c2.post(JE, hand.name);
  const asks = await quarter(c2, '2027-Q1', runs);
  t.equal(asks.ledger.ties, false);
  t.ok(codes(asks).includes('PIT_PAYMENT_DAY_UNKNOWN'), codes(asks).join());
  t.equal(at(asks, '42'), 120000, 'the form is from the runs');
  const paidOn = [{ journalEntry: hand.name, day: '2027-01-05' }];
  const said = await quarter(c2, '2027-Q1', runs, { paidOn });
  t.equal(said.ledger.ties, true);
  t.notOk(codes(said).includes('PIT_PAYMENT_DAY_UNKNOWN'));
  // Two answers for one entry: named, not decided.
  const named = [{ ...runs[0], journalEntry: hand.name }];
  const both = await quarter(c2, '2027-Q1', named, {
    paidOn: [{ journalEntry: hand.name, day: '2026-12-31' }],
  });
  t.ok(codes(both).includes('PIT_PAYMENT_DAYS_DIFFER'), codes(both).join());
  await closeAll();
  t.end();
});

// finance-architect: 40 million as 24 and 16. Insurance counts once, in the
// first part: 24 - 2.1 - 15.5 = 6.4 left, and 16 - 15.5 = 0.5.
test('446: a salary in two parts, over the year’s end', async (t) => {
  const c = await make('tt133');
  const part = (gross: number, insuranceSalary: string) =>
    pay(gross, { insuranceSalary });
  const first = run('2026-12', '2026-12-28', part(24, '20000000'));
  const second = run('2026-12', '2027-01-05', part(16, '0'));
  for (const r of [first, second]) await posted(c, r);
  const q4 = await quarter(c, '2026-Q4', [first]);
  t.deepEqual([at(q4, '32'), at(q4, '42')], [6400000, 320000]);
  t.equal(q4.ledger.ties, true);
  const q1 = await quarter(c, '2027-Q1', [second]);
  t.deepEqual([at(q1, '32'), at(q1, '42')], [500000, 25000]);
  t.equal(q1.ledger.ties, true);
  await closeAll();
  t.end();
});

test('446: the second part of a salary, without tax', async (t) => {
  const c = await make('tt133');
  const first = run('2026-12', '2026-12-27', pay(25));
  const second = run('2026-12', '2027-01-08', pay(15));
  const entry = await posted(c, first);
  await posted(c, second);
  const january = run('2027-01', '2027-02-05', pay(25));
  await posted(c, january);
  const q1 = await quarter(c, '2027-Q1', [second, january]);
  t.notOk(codes(q1).includes('PIT_PAYMENT_DAYS_DIFFER'), 'it has no tax');
  t.ok(q1.ledger.ties, 'and the ledger agrees');
  // With tax it is another matter: that entry's day is in question.
  const other = run('2026-12', '2027-01-08', pay(25));
  const asked = await quarter(c, '2027-Q1', [other, january]);
  t.ok(codes(asked).includes('PIT_PAYMENT_DAYS_DIFFER'), entry);
  await closeAll();
  t.end();
});

test('446: two payrolls of a month, one of them not in the books', async (t) => {
  const c = await make('tt133');
  const journalEntry = await posted(c, run('2026-12', '2026-12-31'));
  const office = run('2026-12');
  const workshop = run('2026-12', undefined, pay(20, { code: 'NV002' }));
  t.equal(
    at(await quarter(c, '2026-Q4', [office]), '15'),
    1,
    'one alone has the day of the entry'
  );
  const no = await refused(quarter(c, '2026-Q4', [office, workshop]));
  t.equal((no.details as Any).reason, 'PIT_PAYMENT_DAY_REQUIRED');
  t.equal(
    at(
      await quarter(c, '2026-Q4', [
        { ...office, journalEntry },
        { ...workshop, payrollDate: '2026-12-30' },
      ]),
      '15'
    ),
    2,
    'the one that names its entry has the day of it'
  );
  await posted(c, { ...workshop, payrollDate: '2026-12-30' });
  t.equal(
    at(await quarter(c, '2026-Q4', [office, workshop]), '15'),
    2,
    'both have an entry, and were paid in one month'
  );
  await closeAll();
  t.end();
});

test('446, 448: the year', async (t) => {
  const month = (i: number) =>
    `${2025 + Math.floor((11 + i) / 12)}-${String(((11 + i) % 12) + 1).padStart(
      2,
      '0'
    )}`;
  const none = (gross: number) => pay(gross, { insuranceSalary: '0' });
  const next = { day: 5, of: 'next' as const };
  // December 2025 to November 2026, each paid on the 5th of the next month.
  const twelve = Array.from({ length: 12 }, (_, i) =>
    run(month(i), paydayOf(month(i), next), none(20))
  );
  const row = (y: Any) =>
    ['12', '16', '20'].map((k) => Number(y.annex.rows[0][k]) / 1e6);
  const c = await make('tt133');
  const y = await yearOf(c, 2026, twelve);
  t.deepEqual(row(y), [240, 186, 54]);
  t.notOk(
    codes(y).some((x) => /DEDUCTIONS/.test(x)),
    codes(y).join()
  );
  const thirteen = [...twelve, run('2026-12', '2026-12-31', none(20))];
  const y13 = await yearOf(c, 2026, thirteen);
  t.deepEqual(row(y13), [260, 186, 74], 'twelve deductions');
  t.ok(codes(y13).includes('PIT_TWELVE_DEDUCTIONS'));
  const y11 = await yearOf(c, 2026, twelve.slice(1));
  t.deepEqual(row(y11), [220, 170.5, 49.5]);
  const fewer = y11.issues.find((i: Any) => i.code === 'PIT_FEWER_DEDUCTIONS');
  t.deepEqual(fewer.details, [{ months: 11, people: 1 }]);
  // The four quarters add up to the year.
  t.equal(
    y13.quarters.reduce((a: number, q: Any) => a + Number(q.fromRuns), 0),
    at(y13, '33')
  );
  // finance-architect's case: six months of 10 million and six of 25.
  const uneven = twelve.map((r, i) => ({
    ...r,
    employees: [none(i < 6 ? 10 : 25)],
  }));
  t.deepEqual(row(await yearOf(c, 2026, uneven)), [210, 186, 24]);
  const low = twelve.map((r) => ({ ...r, employees: [none(10)] }));
  t.deepEqual(row(await yearOf(c, 2026, low)), [120, 186, 0], 'never below 0');
  await closeAll();
  t.end();
});

test('446: the month of the work is closed already', async (t) => {
  const c = await make('tt133');
  const december = run('2026-12', '2027-01-05');
  await setPeriodLock(c.fyo, {
    ...{ lockDate: '2026-12-31', approverId: 'Chủ', approverKind: 'human' },
    reason: 'the year is closed',
  });
  const e = await refused(draft(c, december));
  t.equal(e.code, 'PERIOD_LOCKED');
  t.match(e.message, /^2026-12 is closed\. .*of the new year\. Ask the owner/);
  const entry = await draft(c, { ...december, entryDate: '2027-01-05' });
  t.equal(entry.date.slice(0, 10), '2027-01-05', 'once it was asked');
  await closeAll();
  t.end();
});

test('446: the tax calendar: tax by payment, insurance by the month of work', async (t) => {
  const items = async (runs: Any[], asOf = '2027-01-31') => {
    const c = await make('tt133');
    for (const r of runs) await posted(c, r);
    const { obligations } = await taxCalendar(
      { fyo: c.fyo } as Any,
      { horizon: '13weeks', asOf } as Any
    );
    const all = JSON.parse(JSON.stringify(obligations)) as Any[];
    await closeAll();
    const its = (key: string) =>
      all
        .filter((o) => o.id.startsWith(`${key}-2`) && Number(o.unpaid))
        .map((o) => [o.id.slice(key.length + 1), [o.ask ?? []].flat()]);
    return { tax: its('vn-pit'), insurance: its('vn-insurance') };
  };
  const paid = await items([run('2026-12', '2027-01-05')]);
  t.deepEqual(paid.tax, [['2027-Q1', []]]);
  t.deepEqual(
    paid.insurance.map(([p]: Any) => p),
    ['2026-12']
  );
  const none = await items([run('2026-12')]);
  const [[period, ask]] = none.tax;
  t.equal(period, '2026-Q4');
  t.match(ask.join(), /120000\.00 counts here as paid in 2026-12\. .*2027-Q1/);
  // Pacioli has the return's form from 1 July 2026: before it, no return asks.
  for (const [month, asOf, listed, how] of [
    ['2026-06', '2026-07-20', '2026-Q2', /no return for 2026-Q2\. Compare/],
    ['2026-09', '2026-10-20', '2026-Q3', /2026-Q4\. Go by the return, which/],
  ] as [string, string, string, RegExp][]) {
    const [[at, said]] = (await items([run(month)], asOf)).tax;
    t.equal(at, listed);
    t.match(said.join(), how, month);
  }
  t.end();
});
