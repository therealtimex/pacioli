/**
 * issue 109 F (task vn11): by when each Vietnamese return is filed and its
 * tax paid (regional/vnTaxDeadlines.ts: Decree 252/2026/NĐ-CP Art. 10,
 * 24(2) and 3(7)), on the answers of the four tools, and the 80% of the
 * corporate tax measured at the fourth quarter's last day, by hand figures.
 * Synthetic data only.
 */
import test from 'tape';
import {
  addDays,
  afterWeekend,
  taxDeadline,
  TAX_DEADLINE_NOTE,
  VN_TAX_DEADLINES,
} from 'regional/vnTaxDeadlines';
import { closeTestFyo, getTestFyo } from 'tests/helpers';
import { decideBatch } from '../batches';
import { invokeAgentTool } from '../invoke';
import { approvalsPostingGate } from '../postingGate';
import { setupVnTestFyo } from './vnFixture';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;
const APPROVER_TOKEN = 'test-approver-token-tax-deadlines-0123';
const fyo = getTestFyo({ postingGate: approvalsPostingGate });
setupVnTestFyo(fyo, __filename, { fiscalYear: 2026 });

const who = { agentId: 'deadline-agent', reason: 'deadline test' };
let seq = 0;
const k = (label: string) => `deadline-${label}-${++seq}`;
const run = async (
  tool: string,
  input: Record<string, unknown>
): Promise<Any> => (await invokeAgentTool(fyo, tool, input)).result;

async function book(date: string, debit: string, credit: string, sum: string) {
  const je = await run('create_draft_journal_entry', {
    idempotencyKey: k('je'),
    ...who,
    date,
    lines: [
      { account: debit, debit: sum },
      { account: credit, credit: sum },
    ],
  });
  const name = (je.name ?? je.draft?.name) as string;
  const req = await run('request_batch_approval', {
    idempotencyKey: k('req'),
    ...who,
    documents: [{ schemaName: 'JournalEntry', name }],
  });
  await decideBatch(
    fyo,
    req.batch.id,
    {
      decision: 'approve',
      approverId: 'human-1',
      approverKind: 'human',
      reason: 'checked',
    },
    APPROVER_TOKEN
  );
  await run('submit_batch', {
    idempotencyKey: k('sb'),
    ...who,
    batchId: req.batch.id,
  });
  return name;
}
const setAside = (date: string, sum: string) => book(date, '821', '3334', sum);
const pay = (date: string, sum: string) => book(date, '3334', '1121-02', sum);

test('setup: approver token for this file', (t) => {
  process.env.PACIOLI_APPROVER_TOKEN = APPROVER_TOKEN;
  delete process.env.PACIOLI_AGENT_TOOL_TOKEN;
  t.end();
});

test('the dated table: each return’s last day, a weekend moved to Monday', (t) => {
  const due = (kind: Any, end: string) => {
    const d = taxDeadline(kind, end);
    return d && [d.lawDay, d.dueOn];
  };
  const cases: [string, string, string[] | null, string][] = [
    ['month', '2026-07-31', ['2026-08-20', '2026-08-20'], 'a Thursday'],
    ['month', '2026-11-30', ['2026-12-20', '2026-12-21'], 'Sunday to Monday'],
    ['month', '2026-12-31', ['2027-01-20', '2027-01-20'], 'into the new year'],
    ['month', '2027-01-31', ['2027-02-20', '2027-02-22'], 'Saturday to Monday'],
    ['month', '2026-06-30', null, 'before the decree'],
    [
      'quarter',
      '2026-09-30',
      ['2026-10-31', '2026-11-02'],
      'Saturday, the next month',
    ],
    [
      'quarter',
      '2026-12-31',
      ['2027-01-31', '2027-02-01'],
      'Sunday, the next month',
    ],
    [
      'quarter',
      '2027-03-31',
      ['2027-04-30', '2027-04-30'],
      '30 April: a holiday, said in words',
    ],
    ['quarter', '2026-06-30', null, 'before the decree'],
    [
      'citProvisional',
      '2026-12-31',
      ['2027-01-31', '2027-02-01'],
      'the fourth quarter’s tax',
    ],
    ['citProvisional', '2026-06-30', null, 'a quarter before the decree'],
    [
      'finalisation',
      '2026-12-31',
      ['2027-03-31', '2027-03-31'],
      'the year 2026',
    ],
    ['finalisation', '2028-12-31', ['2029-03-31', '2029-04-02'], 'Saturday'],
    [
      'finalisation',
      '2027-11-30',
      ['2028-02-29', '2028-02-29'],
      'a leap February',
    ],
  ];
  for (const [kind, end, expected, why] of cases)
    t.deepEqual(due(kind, end), expected, `${kind} to ${end}: ${why}`);
  t.equal(afterWeekend('2026-10-30'), '2026-10-30', 'a Friday stays');
  t.equal(addDays('2026-12-31', 1), '2027-01-01', 'over the year end');
  t.ok(
    /Tết/.test(TAX_DEADLINE_NOTE) && /30 April/.test(TAX_DEADLINE_NOTE),
    'the note names the holidays Pacioli doesn’t move'
  );
  for (const [kind, rules] of Object.entries(VN_TAX_DEADLINES))
    for (const r of rules)
      t.ok(
        /Art\. \d+/.test(r.source) && r.from,
        `${kind}: an article, a start`
      );
  t.end();
});

test('30 April and 1 May: the last day is said, not dated', (t) => {
  const on = (kind: Any, end: string) => taxDeadline(kind, end)?.onHoliday;
  t.equal(on('quarter', '2027-03-31'), true, 'Friday 30 April 2027');
  t.equal(on('quarter', '2028-03-31'), true, 'Sunday 30 April: Monday 1 May');
  t.equal(
    on('quarter', '2033-03-31'),
    true,
    'Saturday 30 April 2033, Sunday 1 May: Monday 2 May isn’t given as the day'
  );
  t.equal(on('citProvisional', '2027-03-31'), true, 'the tax by quarter too');
  t.equal(on('quarter', '2026-12-31'), false, 'not 1 February');
  t.equal(on('finalisation', '2026-12-31'), false, 'not 31 March');
  t.end();
});

test('the returns carry their date', async (t) => {
  const month = await run('get_vat_return', { period: '2026-11' });
  t.deepEqual(
    [month.deadline.dueOn, month.deadline.source],
    ['2026-12-21', 'Decree 252/2026/NĐ-CP Art. 10(2)'],
    'VAT by month'
  );
  const quarter = await run('get_vat_return', { period: '2026-Q4' });
  t.deepEqual(
    [quarter.deadline.dueOn, quarter.deadline.source],
    ['2027-02-01', 'Decree 252/2026/NĐ-CP Art. 10(3)'],
    'VAT by quarter'
  );
  const runs = [
    {
      period: '2026-10',
      payrollDate: '2026-10-31',
      region: 'I',
      employees: [{ code: 'NV001', grossPay: '40000000', dependants: 0 }],
    },
  ];
  const pit = await run('get_pit_return', { period: '2026-Q4', runs });
  t.equal(pit.deadline.dueOn, '2027-02-01', 'payroll tax by quarter');
  const year = await run('get_pit_finalisation', { year: 2026, runs });
  t.equal(year.deadline.dueOn, '2027-03-31', 'payroll tax for the year');
  const cit = await run('get_cit_return', { year: 2026 });
  t.equal(cit.deadline.dueOn, '2027-03-31', '03/TNDN for the year');
});

test('CIT by quarter: what counts toward the 80%, on the last day and one day late', async (t) => {
  // Set aside 10m in Q3 and 10m in Q4; the year's tax 20m, so 16m is needed.
  await setAside('2026-09-30', '10000000');
  await setAside('2026-12-31', '10000000');
  await pay('2026-10-30', '10000000');
  const read = (annualFinalised: string) =>
    run('get_cit_quarters', { year: 2026, annualFinalised });
  const share = (r: Any) => [
    r.yearTotals.provisionalPaid,
    r.yearTotals.paidByDeadline,
    r.yearTotals.paidLate,
    r.yearTotals.provisionalPaidPercent,
    r.yearTotals.meetsShare,
  ];
  const issue = (r: Any) =>
    r.issues.find((i: Any) => i.code === 'CIT_PROVISIONAL_SHORT');

  const before = await read('20000000');
  t.deepEqual(
    before.quarters.map((q: Any) => [q.quarter, q.dueOn]),
    [
      ['2026-Q1', null],
      ['2026-Q2', null],
      ['2026-Q3', '2026-11-02'],
      ['2026-Q4', '2027-02-01'],
    ],
    'each quarter’s last day; none before the decree'
  );
  t.deepEqual(
    [before.deadline.confirmed, before.deadline.date, before.deadline.lawDay],
    [true, '2027-02-01', '2027-01-31'],
    'the fourth quarter’s: Sunday 31 January moves to Monday'
  );
  t.deepEqual(
    share(before),
    ['10000000.00', '10000000.00', '0.00', 50, false],
    'half is paid'
  );
  t.deepEqual(
    [issue(before).shortfall, issue(before).dueOn, issue(before).paidLate],
    ['6000000.00', '2027-02-01', '0.00'],
    'short by 6m, with the day'
  );

  // 5m on Tuesday, a day late: it settles the tax and doesn't count.
  const late = await pay('2027-02-02', '5000000');
  const afterLate = await read('20000000');
  t.deepEqual(
    share(afterLate),
    ['15000000.00', '10000000.00', '5000000.00', 75, false],
    'one day late: paid, and not by the day'
  );
  t.equal(afterLate.quarters[3].unpaid, '5000000.00', 'but it is paid');
  t.equal(issue(afterLate).shortfall, '6000000.00', 'still short by 6m');
  t.deepEqual(
    [issue(afterLate).paidLate, issue(afterLate).stillShort],
    ['5000000.00', '1000000.00'],
    'the late payment isn’t dropped: 1m is left'
  );
  t.ok(
    /Since then 5000000\.00 was paid, which leaves 1000000\.00/.test(
      issue(afterLate).message
    ),
    'in words'
  );
  t.deepEqual(
    afterLate.ledger.payments.map((p: Any) => [p.date, p.late]),
    [
      ['2026-10-30', false],
      ['2027-02-02', true],
    ],
    'each payment says it'
  );

  // 5m on the last day, the Monday: it counts in full.
  await pay('2027-02-01', '5000000');
  const onTheDay = await read('20000000');
  t.deepEqual(
    share(onTheDay),
    ['20000000.00', '15000000.00', '5000000.00', 100, false],
    'the last day counts: 15m of the 16m'
  );
  t.deepEqual(
    [issue(onTheDay).shortfall, issue(onTheDay).stillShort],
    ['1000000.00', '0.00'],
    'short by 1m on the day, and since paid'
  );
  t.deepEqual(
    onTheDay.ledger.payments
      .filter((p: Any) => p.date > '2027')
      .map((p: Any) => [p.date, p.late])
      .sort(),
    [
      ['2027-02-01', false],
      ['2027-02-02', true],
    ],
    'the Monday isn’t late, though 31 January has passed'
  );
  // The lead's pin: paid late and in full isn't told it still owes.
  t.equal(onTheDay.yearTotals.stillShort, '0.00', 'nothing is short now');
  t.ok(
    /so nothing is still short; interest may have run until it was paid/.test(
      issue(onTheDay).message
    ),
    'only that interest may have run'
  );
  t.notOk(/leaves/.test(issue(onTheDay).message), 'no amount left');
  t.deepEqual(
    share(await read('18750000')),
    ['20000000.00', '15000000.00', '5000000.00', 106.66, true],
    '80% of 18.75m is 15m: reached, exactly'
  );
  t.notOk(issue(await read('18750000')), 'and no warning');

  // The 03/TNDN takes all of it: G2 goes by the return's own day.
  const ret = await run('get_cit_return', { year: 2026 });
  t.equal(
    ret.indicators.find((i: Any) => i.id === 'G2').value,
    '20000000.00',
    'G2 is unchanged: every payment up to 31 March'
  );
  t.ok(late, 'the late entry posted');
});

test('cleanup', (t) => {
  delete process.env.PACIOLI_APPROVER_TOKEN;
  t.end();
});

closeTestFyo(fyo, __filename);
