/* eslint-disable @typescript-eslint/no-unsafe-argument, @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-return */
/**
 * Issue 438: a second payroll for a month, a draft that the older rules made,
 * an imported sheet and books in dollars. The figures are worked out in
 * testPayrollRules438.spec.ts. Made-up people only (shared rule 9).
 */
import test from 'tape';
import { decideApproval } from '../approvals';
import { olderRun, OLDER_RULES } from '../payroll/olderRules';
import { VN_PAYROLL_RULES } from '../payroll/vnPayroll';
import type { Any, Company } from './vatCompany287';
import { closeAll, make, TOKEN } from './vatCompany287';

const JE = 'JournalEntry';
const A = { code: 'NV001', grossPay: '60000000', dependants: 0 };
const B = { code: 'NV002', grossPay: '20000000', dependants: 0 };
const runOf = (period: string, employees: Any[] = [A, B], more: Any = {}) => ({
  ...{ period, region: 'I', employees },
  ...more,
});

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
const codes = (r: Any) => r.issues.map((i: Any) => i.code);

test('438: a month that has a payroll entry, and a draft by the older rules', async (t) => {
  const c = await make('tt133');
  const ask = async (name: string) =>
    (await c.write('request_approval', { schemaName: JE, name })).approval;
  const july = await posted(
    c,
    runOf('2026-07', [A], { payrollDate: '2026-08-05' })
  );
  const august = await draft(
    c,
    runOf('2026-08', [A], { payrollDate: '2026-09-05' })
  );
  t.notOk('warnings' in august, 'August, paid in September: another month');
  const second = await draft(c, runOf('2026-07', [B]));
  t.equal(second.warnings.length, 1);
  t.ok(second.warnings[0].includes(`${july} (posted)`));
  t.ok(/other people, which is normal/.test(second.warnings[0]));
  const { payrollMonth } = await ask(second.journalEntry.name);
  t.deepEqual(
    [payrollMonth.month, payrollMonth.already],
    ['2026-07', [{ name: july, status: 'Posted', people: 0 }]]
  );
  t.notOk('payrollMonth' in (await ask(august.journalEntry.name)));

  const old = await asBefore(() => draft(c, runOf('2026-09', [A])));
  const asked = await ask(old.journalEntry.name);
  t.deepEqual(asked.payrollMonth.older, {
    employeeInsurance: '361000',
    employerInsurance: '779000',
    tradeUnionFee: '0',
    taxTooMuch: '72200',
  });
  t.ok(/discard it/.test(asked.payrollMonth.note));
  const again = await draft(c, runOf('2026-09', [A]));
  t.ok(again.warnings[0].includes(`${old.journalEntry.name} (waiting)`));
  // Approved as it is, it still posts: a word, never a refusal.
  await decideApproval(
    c.fyo,
    asked.id,
    {
      decision: 'approve',
      approverId: 'Chủ',
      approverKind: 'human',
      reason: 'ok',
    },
    TOKEN
  );
  await c.write('submit_document', {
    schemaName: JE,
    name: old.journalEntry.name,
  });
  // Cancelled: nobody is sent to an entry that is gone.
  await c.post(JE, july, 'cancel');
  const later = await ask(second.journalEntry.name);
  t.notOk('payrollMonth' in later);
  await closeAll();
  t.end();
});

test('438: what the agent is told to do, before and after', async (t) => {
  const c = await make('tt133');
  const august = runOf('2026-08', [A]);
  const { journalEntry } = await asBefore(() => draft(c, august));
  await c.post(JE, journalEntry.name);
  const { message } = (await c.read('calculate_vn_payroll', august))
    .rulesChanged;
  t.ok(/employees’ insurance 361000 too little/.test(message), message);
  t.ok(/First look on 3383.*Book it only if it hasn’t/.test(message));
  t.ok(/a correction booked since isn’t seen here/.test(message));
  // 0.5% until the update, 0.3% since February 2027: 0.2% of 20 million.
  const february = runOf('2027-02', [B]);
  const later = await asBefore(() => draft(c, february));
  const asked = await c.write('request_approval', {
    ...{ schemaName: JE, name: later.journalEntry.name },
  });
  const { note, older } = asked.approval.payrollMonth;
  t.equal(older.employerInsurance, '-40000');
  t.ok(/the employer’s insurance 40000 too much\. Don’t/.test(note), note);
  t.notOk(/employees’|, tax|-40000/.test(note), 'nothing of an amount of 0');
  await closeAll();
  t.end();
});

test('438: an imported month, one call twice, and books in dollars', async (t) => {
  const c = await make('tt133');
  await c.write('set_payroll_mapping', {
    ...{ name: 'Default', preset: 'vn-tt133', expenseAccount: '6421' },
  });
  // The sheet has what the older rules gave: today's run finds it.
  const run = runOf('2026-07', [A]);
  const { rows, columns } = olderRun(run as Any) as Any;
  const sheet = await c.write('import_payroll_run', {
    ...{ mapping: 'Default', period: '2026-07', netPayment: false },
    content: [
      ['code', ...columns].join(','),
      ...rows.map((r: Any) =>
        [r.code, ...columns.map((x: string) => r.amounts[x])].join(',')
      ),
    ].join('\n'),
  });
  const imported = sheet.journalEntry.name as string;
  await c.post(JE, imported);
  const asked = await c.read('calculate_vn_payroll', run);
  t.deepEqual(
    asked.rulesChanged.entries.map((e: Any) => [e.name, e.missing.taxTooMuch]),
    [[imported, '72200']],
    'the import, by its amounts'
  );
  const same = { ...runOf('2026-07', [B]), idempotencyKey: 'payroll-438-july' };
  const first = await draft(c, same);
  t.ok(first.warnings[0].includes(`${imported} (posted)`), 'names the import');
  t.deepEqual(await draft(c, same), first, 'the same call: the same answer');
  const third = await draft(c, runOf('2026-07', [{ ...B, code: 'NV009' }]));
  for (const name of [imported, first.journalEntry.name])
    t.ok(third.warnings[0].includes(name), 'a third names both');
  t.notOk(third.warnings[0].includes(third.journalEntry.name), 'not itself');
  const documents = [first, third].map(({ journalEntry: { name } }) => ({
    ...{ schemaName: JE, name },
  }));
  const { batch } = await c.write('request_batch_approval', { documents });
  const read = await c.read('get_batch_approval', { id: batch.id });
  t.deepEqual(
    read.payrollMonths.map((x: Any) => [x.name, x.payrollMonth.already.length]),
    documents.map(({ name }) => [name, 2])
  );

  const usd = await make('tt133', undefined, true, { currency: 'USD' });
  const rate = { vndRate: '25000', vndRateSource: 'bank' };
  const { journalEntry } = await asBefore(() =>
    draft(usd, { ...run, ...rate })
  );
  await usd.post(JE, journalEntry.name);
  const q = await usd.read('get_pit_return', {
    payday: { day: 31, of: 'same' },
    period: '2026-Q3',
    runs: [{ ...run, journalEntry: journalEntry.name }],
  });
  const withheld = q.indicators.find((i: Any) => i.id === '42').value;
  t.equal(Number(withheld), 4318600, 'not compared: these rules');
  t.ok(codes(q).includes('PAYROLL_RULES_DIFFER'), 'and it says so');
  await closeAll();
  t.end();
});
