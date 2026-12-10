/**
 * #109 part 2 (agent r182): get_pit_return (05/KK-TNCN) and
 * get_cit_quarters on a synthetic TT133 company (rule 9: every code and
 * amount is made up).
 *
 * PIT, Q3 2026, payroll in July and August (rules on 2026-07-31 / 08-31:
 * family deduction 15,500,000; insurance 10.5% from the employee):
 * - NV001, resident, gross 40,000,000: insurance 4,200,000; assessable
 *   40,000,000 − 4,200,000 − 15,500,000 = 20,300,000; tax 250,000 +
 *   500,000 + 1,200,000 + 460,000 = 2,410,000 a month;
 * - NV002, resident, gross 15,000,000: insurance 1,575,000; assessable
 *   below zero → 0; no tax (under the threshold);
 * - NN01, non-resident, gross 30,000,000, no insurance: 20% → 6,000,000.
 * Quarter: [15] 3, [16] 2, [17] 2 = [18] 1 + [19] 1; [20] 170,000,000 =
 * 110,000,000 + 60,000,000; [29] 140,000,000 = 80,000,000 + 60,000,000;
 * [32] 100,600,000 = 40,600,000 + 60,000,000; [35] = [42] 16,820,000 =
 * 4,820,000 + 12,000,000.
 *
 * CIT 2026: Q1 10,000,000 set aside and paid; Q2 10,000,000 paid; Q3
 * 10,000,000 unpaid, then paid; Q4 nothing. Short of 80% of the estimate
 * 50,000,000, then in full against 36,000,000; a stray entry on 3334
 * named. r183: no deadline date (S3-3); 2027, the verifier's case of an
 * earlier year's tax booked in Q1 (S3-2), and a payment after the year.
 */
import test from 'tape';
import { closeTestFyo, getTestFyo } from 'tests/helpers';
import { decideBatch } from '../batches';
import { AgentToolError } from '../errors';
import { invokeAgentTool } from '../invoke';
import { approvalsPostingGate } from '../postingGate';
import { TAX_RETURN_PREVIEW_NOTE } from '../tools/pitReturn';
import { setupVnTestFyo } from './vnFixture';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;
const APPROVER_TOKEN = 'test-approver-token-pit-cit-returns-0123';
const fyo = getTestFyo({ postingGate: approvalsPostingGate });
setupVnTestFyo(fyo, __filename, { fiscalYear: 2026 });

const who = { agentId: 'pit-cit-agent', reason: 'PIT and CIT test' };
let seq = 0;
const k = (label: string) => `pit-cit-${label}-${++seq}`;
async function run(tool: string, input: Record<string, unknown>): Promise<Any> {
  return (await invokeAgentTool(fyo, tool, input)).result;
}
async function refusal(tool: string, input: Record<string, unknown>) {
  try {
    await run(tool, input);
    return null;
  } catch (e) {
    return e as AgentToolError;
  }
}
async function post(documents: Any[]) {
  const req = await run('request_batch_approval', {
    idempotencyKey: k('req'),
    ...who,
    documents,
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
  const out = await run('submit_batch', {
    idempotencyKey: k('sb'),
    ...who,
    batchId: req.batch.id,
  });
  return out.posted as number;
}
async function journal(date: string, lines: Record<string, string>[]) {
  const je = await run('create_draft_journal_entry', {
    idempotencyKey: k('je'),
    ...who,
    date,
    lines,
  });
  return {
    schemaName: 'JournalEntry',
    name: (je.name ?? je.draft?.name) as string,
  };
}
/** "3388-05 - Phải trả khác" → "3388-05". */
const codes = (names: string[]) => names.map((n) => n.split(' - ')[0]);
const ind = (r: Any): Record<string, string | number> =>
  Object.fromEntries(r.indicators.map((i: Any) => [i.id, i.value]));

const NV001 = { code: 'NV001', grossPay: '40000000', dependants: 0 };
const NV002 = { code: 'NV002', grossPay: '15000000', dependants: 0 };
const NN01 = {
  code: 'NN01',
  grossPay: '30000000',
  insuranceSalary: '0',
  dependants: 0,
  resident: false,
};
const runOf = (period: string, employees: Any[] = [NV001, NV002, NN01]) => ({
  period,
  region: 'I',
  employees,
});
const Q3_RUNS = [runOf('2026-07'), runOf('2026-08')];

test('setup: approver token for this file', (t) => {
  process.env.PACIOLI_APPROVER_TOKEN = APPROVER_TOKEN;
  delete process.env.PACIOLI_AGENT_TOOL_TOKEN;
  t.end();
});

test('calculate_vn_payroll: a non-resident pays 20% with no deduction', async (t) => {
  const r = await run('calculate_vn_payroll', runOf('2026-07'));
  const by = Object.fromEntries(r.rows.map((x: Any) => [x.code, x]));
  t.equal(by.NV001.amounts.pit, '2410000', 'NV001: progressive');
  t.equal(by.NV001.resident, true);
  t.equal(by.NV002.amounts.pit, '0', 'NV002: under the threshold');
  t.equal(by.NN01.resident, false);
  t.equal(by.NN01.familyDeduction, '0', 'no family deduction');
  t.equal(by.NN01.assessableIncome, '30000000');
  t.equal(by.NN01.amounts.pit, '6000000', '20% of 30,000,000');
  t.equal(r.rules.nonResidentIncomeTaxRate.value, 0.2, 'the rule row listed');
  t.ok(r.rules.nonResidentIncomeTaxRate.pendingReview, 'pending review');
  const resOnly = await run('calculate_vn_payroll', runOf('2026-07', [NV001]));
  t.notOk(
    'nonResidentIncomeTaxRate' in resOnly.rules,
    'not listed when nobody is a non-resident'
  );
});

test('July and August payroll posted, and a PIT payment', async (t) => {
  const docs: Any[] = [];
  for (const m of ['07', '08']) {
    const out = await run('create_draft_vn_payroll_entry', {
      idempotencyKey: k('pay'),
      ...who,
      ...runOf(`2026-${m}`),
      expenseAccount: '6421',
      referenceNumber: `BL-2026-${m}`,
    });
    t.equal(out.run.totals.pit, '8410000', `${m}: 2,410,000 + 6,000,000`);
    docs.push({ schemaName: 'JournalEntry', name: out.journalEntry.name });
  }
  docs.push(
    await journal('2026-08-20', [
      { account: '3335', debit: '8410000' },
      { account: '1121-02', credit: '8410000' },
    ])
  );
  t.equal(await post(docs), 3, 'posted');
});

test('get_pit_return Q3: the form, resident and non-resident apart', async (t) => {
  const r = await run('get_pit_return', { period: '2026-Q3', runs: Q3_RUNS });
  t.equal(r.preview, TAX_RETURN_PREVIEW_NOTE, 'the preview sentence');
  t.equal(r.form, '05/KK-TNCN');
  t.equal(r.declares, 'quarterly');
  t.deepEqual(
    ind(r),
    {
      15: 3,
      16: 2,
      17: 2,
      18: 1,
      19: 1,
      20: '170000000.00',
      21: '110000000.00',
      22: '60000000.00',
      29: '140000000.00',
      30: '80000000.00',
      31: '60000000.00',
      32: '100600000.00',
      33: '40600000.00',
      34: '60000000.00',
      35: '16820000.00',
      42: '16820000.00',
      43: '4820000.00',
      44: '12000000.00',
    },
    'every indicator, by hand'
  );
  const i29 = r.indicators.find((i: Any) => i.id === '29');
  t.equal(i29.basis, 'secondary', '[29] is read, not printed');
  t.deepEqual(
    r.notFilled.flatMap((n: Any) => n.ids),
    [
      '23',
      '45',
      '24',
      '25',
      '26',
      '27',
      '28',
      '36',
      '37',
      '38',
      '39',
      '40',
      '41',
    ],
    'what the books don’t tell'
  );
  const nv002 = r.people.find((p: Any) => p.code === 'NV002');
  t.deepEqual(nv002.months, ['2026-07', '2026-08']);
  t.equal(nv002.taxWithheld, '0.00', 'under the threshold: paid, not withheld');
  t.equal(r.ledger.ties, true, 'ties to 3335');
  t.deepEqual(
    r.ledger.months.map((m: Any) => [m.month, m.fromRuns, m.ledger]),
    [
      ['2026-07', '8410000.00', '8410000.00'],
      ['2026-08', '8410000.00', '8410000.00'],
    ]
  );
  t.equal(r.ledger.paymentsLeftOut.length, 1, 'the payment left out');
  t.equal(r.ledger.paymentsLeftOut[0].kind, 'payment');
  t.deepEqual(r.issues, [], 'no issue');
});

test('get_pit_return: the tie mismatches are named', async (t) => {
  // August's run as told differs from what was posted.
  const aug = runOf('2026-08', [
    { ...NV001, grossPay: '41000000' },
    NV002,
    NN01,
  ]);
  const r = await run('get_pit_return', {
    period: '2026-Q3',
    runs: [runOf('2026-07'), aug],
  });
  t.equal(r.ledger.ties, false);
  const augTie = r.ledger.months.find((m: Any) => m.month === '2026-08');
  t.equal(augTie.ties, false, 'August differs');
  // +1,000,000 gross: +105,000 insurance, +895,000 assessable at 20%.
  t.equal(augTie.difference, '-179000.00', 'by 179,000');
  const issue = r.issues.find((i: Any) => i.code === 'LEDGER_DIFFERS');
  t.deepEqual(issue.months, ['2026-08'], 'the month named');
  t.ok(
    /2026-08: 3335 withheld 8410000.00 against the runs' 8589000.00/.test(
      issue.message
    )
  );

  // A stray entry on 3335.
  const stray = await journal('2026-09-15', [
    { account: '64225', debit: '500000' },
    { account: '3335', credit: '500000' },
  ]);
  t.equal(await post([stray]), 1, 'posted');
  const r2 = await run('get_pit_return', { period: '2026-Q3', runs: Q3_RUNS });
  t.equal(r2.ledger.ties, false);
  t.deepEqual(
    r2.ledger.differences.map((d: Any) => [d.name, d.amount, codes(d.against)]),
    [[stray.name, '500000.00', ['64225']]],
    'the stray entry named'
  );
  t.ok(r2.issues[0].message.includes(stray.name), 'and in the issue message');
});

test('get_pit_return: refusals', async (t) => {
  const month = await refusal('get_pit_return', {
    period: '2026-08',
    runs: Q3_RUNS,
  });
  t.equal(month?.details?.reason, 'PIT_RETURN_QUARTERLY_ONLY', 'a month');
  t.ok(/2026-Q3/.test(month?.message ?? ''), 'names the quarter');
  t.equal(month?.details?.preview, TAX_RETURN_PREVIEW_NOTE);
  const early = await refusal('get_pit_return', {
    period: '2026-Q2',
    runs: [runOf('2026-06')],
  });
  t.equal(
    early?.details?.reason,
    'PIT_RETURN_FORM_NOT_VERIFIED',
    'before Q3 2026'
  );
  const outside = await refusal('get_pit_return', {
    period: '2026-Q3',
    runs: [runOf('2026-10')],
  });
  t.equal(
    outside?.details?.field,
    'runs[0].period',
    'a run outside the quarter'
  );
  const both = await refusal('get_pit_return', {
    period: '2026-Q3',
    runs: [runOf('2026-07'), runOf('2026-08', [{ ...NN01, resident: true }])],
  });
  t.equal(
    both?.details?.field,
    'runs[1].employees[0].resident',
    'resident in one run, not in another'
  );
});

test('r183 S3-1: a withholding counts in its payroll period, and a late posting is named', async (t) => {
  // September's payroll, paid and posted on 5 October.
  const sep = await run('create_draft_vn_payroll_entry', {
    idempotencyKey: k('pay'),
    ...who,
    ...runOf('2026-09'),
    payrollDate: '2026-10-05',
    expenseAccount: '6421',
    referenceNumber: 'BL-2026-09',
  });
  t.equal(sep.journalEntry.date, '2026-10-05', 'posted in October');
  // A hand-made withholding (no payroll call): its posting month.
  const extra = await journal('2026-08-25', [
    { account: '3341', debit: '100000' },
    { account: '3335', credit: '100000' },
  ]);
  t.equal(
    await post([
      { schemaName: 'JournalEntry', name: sep.journalEntry.name },
      extra,
    ]),
    2,
    'posted'
  );

  const q3 = await run('get_pit_return', {
    period: '2026-Q3',
    runs: [...Q3_RUNS, runOf('2026-09')],
  });
  const m = Object.fromEntries(
    q3.ledger.months.map((x: Any) => [x.month, [x.fromRuns, x.ledger]])
  );
  t.deepEqual(
    m['2026-09'],
    ['8410000.00', '8410000.00'],
    'September ties: its October posting counts in September'
  );
  t.deepEqual(
    m['2026-08'],
    ['8410000.00', '8510000.00'],
    'August: the hand-made 100,000 counts by its posting month'
  );
  const sepRow = q3.ledger.withholdings.find(
    (w: Any) => w.name === sep.journalEntry.name
  );
  t.deepEqual(
    [sepRow.month, sepRow.monthFrom, sepRow.postedIn],
    ['2026-09', 'payrollPeriod', '2026-10'],
    'the payroll period, from the call that drafted it'
  );
  const extraRow = q3.ledger.withholdings.find(
    (w: Any) => w.name === extra.name
  );
  t.equal(extraRow.monthFrom, 'postingDate', 'no payroll call: posting date');
  t.deepEqual(
    q3.ledger.latePostings.map((w: Any) => w.name),
    [sep.journalEntry.name],
    'the late posting named'
  );
  const late = q3.issues.find((i: Any) => i.code === 'PIT_POSTED_LATE');
  t.ok(
    late.message.includes(sep.journalEntry.name) &&
      late.message.includes('payroll 2026-09, posted 2026-10-05'),
    'in words'
  );

  // Q4: the September entry is posted there but isn't Q4's.
  const q4 = await run('get_pit_return', {
    period: '2026-Q4',
    runs: [runOf('2026-10')],
  });
  t.deepEqual(
    q4.ledger.otherQuarter.map((w: Any) => [w.name, w.month]),
    [[sep.journalEntry.name, '2026-09']],
    'Q4 names it as another quarter’s and leaves it out'
  );
  const oct = q4.ledger.months.find((x: Any) => x.month === '2026-10');
  t.deepEqual(
    [oct.fromRuns, oct.ledger, oct.ties],
    ['8410000.00', '0.00', false],
    'October’s own payroll isn’t posted: no false tie'
  );
  t.ok(
    q4.issues.some((i: Any) => i.code === 'PIT_OTHER_QUARTER'),
    'PIT_OTHER_QUARTER'
  );
});

test('get_cit_quarters: paid short of 80%, then in full', async (t) => {
  const docs = [
    await journal('2026-03-31', [
      { account: '821', debit: '10000000' },
      { account: '3334', credit: '10000000' },
    ]),
    await journal('2026-04-20', [
      { account: '3334', debit: '10000000' },
      { account: '1121-02', credit: '10000000' },
    ]),
    await journal('2026-06-30', [
      { account: '821', debit: '10000000' },
      { account: '3334', credit: '10000000' },
    ]),
    await journal('2026-08-05', [
      { account: '3334', debit: '10000000' },
      { account: '1121-02', credit: '10000000' },
    ]),
    await journal('2026-09-30', [
      { account: '821', debit: '10000000' },
      { account: '3334', credit: '10000000' },
    ]),
  ];
  t.equal(await post(docs), 5, 'posted');

  const r = await run('get_cit_quarters', {
    year: 2026,
    annualEstimate: '50000000',
  });
  t.equal(r.preview, TAX_RETURN_PREVIEW_NOTE, 'the preview sentence');
  t.deepEqual(
    r.quarters.map((q: Any) => [
      q.quarter,
      q.setAside,
      q.paid,
      q.paidAfterYearEnd,
      q.unpaid,
    ]),
    [
      ['2026-Q1', '10000000.00', '10000000.00', '0.00', '0.00'],
      ['2026-Q2', '10000000.00', '10000000.00', '0.00', '0.00'],
      ['2026-Q3', '10000000.00', '0.00', '0.00', '10000000.00'],
      ['2026-Q4', '0.00', '0.00', '0.00', '0.00'],
    ],
    'each quarter: set aside, paid, paid after the year, unpaid'
  );
  // S3-3: the deadline is unconfirmed; no date, nothing "on time".
  t.deepEqual(
    [r.deadline.confirmed, r.deadline.date],
    [false, null],
    'deadline: unconfirmed, no date'
  );
  t.ok(/unconfirmed/.test(r.deadline.note), 'in words');
  t.ok(
    r.quarters.every((q: Any) => !('deadline' in q)),
    'no deadline per quarter'
  );
  const text = JSON.stringify(r);
  t.notOk(
    /paidByDeadline|paidLate|paidBy"|on time:|by deadline/i.test(text),
    'nothing says paid by (or after) a deadline'
  );
  t.notOk(
    /2026-0[47]-3[01]|2026-10-3[01]|2027-01-3[01]/.test(text),
    'no deadline date anywhere'
  );
  t.equal(r.yearTotals.provisionalPaid, '20000000.00');
  t.equal(r.yearTotals.provisionalPaidPercent, 40);
  t.equal(r.yearTotals.meetsShare, false);
  const short = r.issues.find((i: Any) => i.code === 'CIT_PROVISIONAL_SHORT');
  t.equal(short.basis, 'secondary', 'the 80% is secondary');
  t.equal(short.required, '40000000.00');
  t.equal(short.shortfall, '20000000.00');
  t.ok(/Decree 252\/2026\/NĐ-CP Art\. 24\.3/.test(short.message), 'cites it');
  t.ok(/Circular 89\/2026 Art\. 21\.3\(a\)/.test(short.message));
  t.equal(r.ledger.ties, true, 'ties to 3334');
  t.equal(r.ledger.closing, '10000000.00', 'Q3 still owed');
  t.equal(r.annualFinalisation.produced, false, '03/TNDN not produced');
  t.equal(
    r.annualFinalisation.tool,
    'get_cit_return',
    'r184: 03/TNDN is get_cit_return'
  );
  t.ok(
    /03-9 the provisional tax on real estate collected by progress/.test(
      r.annualFinalisation.dossier
    ),
    'r184: 03-9 is the real-estate progress list, not the quarters'
  );

  // Q3 paid by its deadline; the year measured against 36,000,000.
  const payQ3 = await journal('2026-10-25', [
    { account: '3334', debit: '10000000' },
    { account: '1121-02', credit: '10000000' },
  ]);
  t.equal(await post([payQ3]), 1, 'posted');
  const full = await run('get_cit_quarters', {
    year: 2026,
    annualEstimate: '50000000',
    annualFinalised: '36000000',
  });
  t.equal(full.quarters[2].paid, '10000000.00', 'Q3 paid');
  t.equal(full.yearTotals.provisionalPaid, '30000000.00');
  t.equal(full.yearTotals.requiredShare.of, 'annualFinalised');
  t.equal(full.yearTotals.requiredShare.amount, '28800000.00', '80% of 36m');
  t.equal(full.yearTotals.meetsShare, true, 'in full');
  t.notOk(
    full.issues.some((i: Any) => i.code === 'CIT_PROVISIONAL_SHORT'),
    'no warning'
  );
});

test('get_cit_quarters: the tie mismatch is named', async (t) => {
  const stray = await journal('2026-11-10', [
    { account: '3334', debit: '2000000' },
    { account: '3388-05', credit: '2000000' },
  ]);
  t.equal(await post([stray]), 1, 'posted');
  const r = await run('get_cit_quarters', {
    year: 2026,
    annualEstimate: '36000000',
  });
  t.equal(r.ledger.ties, false);
  t.deepEqual(
    r.ledger.differences.map((d: Any) => [d.name, d.side, codes(d.against)]),
    [[stray.name, 'debit', ['3388-05']]],
    'the stray entry named'
  );
  const issue = r.issues.find((i: Any) => i.code === 'LEDGER_DIFFERS');
  t.ok(issue.message.includes(stray.name), 'in the issue');
  t.equal(r.quarters[3].setAside, '0.00', 'not counted as Q4');
});

test('r183 S3-2: an earlier year’s tax booked in Q1 is named; priorYearInQ1 leaves it out', async (t) => {
  // The verifier's probe, in 2027: 5,000,000 of 2026's finalisation
  // shortfall booked in Q1 and paid; Q2 1,000,000 paid; Q4 2,000,000.
  const prior = await journal('2027-03-20', [
    { account: '821', debit: '5000000' },
    { account: '3334', credit: '5000000' },
  ]);
  const docs = [
    prior,
    await journal('2027-03-25', [
      { account: '3334', debit: '5000000' },
      { account: '1121-02', credit: '5000000' },
    ]),
    await journal('2027-06-30', [
      { account: '821', debit: '1000000' },
      { account: '3334', credit: '1000000' },
    ]),
    await journal('2027-07-31', [
      { account: '3334', debit: '1000000' },
      { account: '1121-02', credit: '1000000' },
    ]),
    await journal('2027-12-15', [
      { account: '821', debit: '2000000' },
      { account: '3334', credit: '2000000' },
    ]),
  ];
  t.equal(await post(docs), 5, 'posted');

  const bare = await run('get_cit_quarters', {
    year: 2027,
    annualEstimate: '7000000',
  });
  t.equal(bare.yearTotals.meetsShare, true, 'unstated: 6,000,000 meets 80%');
  t.ok(
    /earlier year’s tax/.test(bare.yearTotals.requiredShare.caveat),
    'the 80% line carries the caveat'
  );
  const named = bare.issues.find(
    (i: Any) => i.code === 'CIT_Q1_MAY_INCLUDE_PRIOR_YEAR'
  );
  t.deepEqual(named.entries, [prior.name], 'Q1’s set-aside named');
  t.ok(/priorYearInQ1/.test(named.message), 'saying how to state it');
  t.equal(bare.priorYearInQ1, null, 'none stated');

  const stated = await run('get_cit_quarters', {
    year: 2027,
    annualEstimate: '7000000',
    priorYearInQ1: '5000000',
  });
  t.deepEqual(
    [
      stated.quarters[0].setAside,
      stated.quarters[0].ofWhichPriorYear,
      stated.quarters[0].paid,
      stated.quarters[0].unpaid,
    ],
    ['5000000.00', '5000000.00', '0.00', '0.00'],
    'Q1: all of it last year’s'
  );
  t.deepEqual(
    [stated.priorYearInQ1.amount, stated.priorYearInQ1.paid],
    ['5000000.00', '5000000.00'],
    'the March payment settles last year’s tax'
  );
  t.deepEqual(
    [
      stated.yearTotals.setAside,
      stated.yearTotals.provisionalPaid,
      stated.yearTotals.requiredShare.priorYearLeftOut,
      stated.yearTotals.meetsShare,
    ],
    ['3000000.00', '1000000.00', '5000000.00', false],
    'this year: 3,000,000 set aside, 1,000,000 paid, short of 80%'
  );
  const short = stated.issues.find(
    (i: Any) => i.code === 'CIT_PROVISIONAL_SHORT'
  );
  t.deepEqual(
    [short.required, short.shortfall],
    ['5600000.00', '4600000.00'],
    'the warning the verifier found missing'
  );
  t.notOk(
    stated.issues.some((i: Any) => i.code === 'CIT_Q1_MAY_INCLUDE_PRIOR_YEAR'),
    'stated: no Q1 issue'
  );
  t.equal(stated.ledger.ties, true, 'the ledger still ties');
  t.equal(stated.ledger.setAside, '8000000.00', 'the ledger counts it all');

  const tooMuch = await refusal('get_cit_quarters', {
    year: 2027,
    annualEstimate: '7000000',
    priorYearInQ1: '5000001',
  });
  t.equal(tooMuch?.details?.field, 'priorYearInQ1', 'more than Q1: refused');

  // S3-3: a payment after the year settles its open amounts only.
  const jan = await journal('2028-01-20', [
    { account: '3334', debit: '3000000' },
    { account: '1121-02', credit: '3000000' },
  ]);
  t.equal(await post([jan]), 1, 'posted');
  const after = await run('get_cit_quarters', {
    year: 2027,
    annualEstimate: '7000000',
    annualFinalised: '3500000',
    priorYearInQ1: '5000000',
  });
  t.deepEqual(
    [after.quarters[3].paid, after.quarters[3].paidAfterYearEnd],
    ['2000000.00', '2000000.00'],
    'Q4 paid after 31 December'
  );
  const row = after.ledger.payments.find((p: Any) => p.name === jan.name);
  t.deepEqual(
    [row.afterYearEnd, row.settles],
    [true, { Q4: '2000000.00', notThisYear: '1000000.00' }],
    'the rest is not this year’s'
  );
  t.deepEqual(
    [
      after.yearTotals.provisionalPaid,
      after.yearTotals.paidInYear,
      after.yearTotals.paidAfterYearEnd,
      after.yearTotals.paidAhead,
    ],
    ['3000000.00', '1000000.00', '2000000.00', '0.00'],
    'paid: in the year and after it'
  );
  t.equal(after.ledger.paidInYear, '6000000.00', 'the tie: the year only');
  const needs = after.issues.find(
    (i: Any) => i.code === 'CIT_SHARE_NEEDS_DEADLINE'
  );
  t.ok(
    needs && /unconfirmed/.test(needs.message),
    '80% of 3,500,000 reached only after 31 December: the deadline is named unconfirmed'
  );
});

test('get_cit_quarters: refusals', async (t) => {
  const early = await refusal('get_cit_quarters', {
    year: 2025,
    annualEstimate: '1',
  });
  t.equal(early?.details?.field, 'year', 'before 2026');
  const neg = await refusal('get_cit_quarters', {
    year: 2026,
    annualEstimate: '-5',
  });
  t.equal(neg?.details?.field, 'annualEstimate', 'a negative estimate');
});

// agent r186 (Product/UX on ui r144): the 80% is rounded up to whole đồng.
test('get_cit_quarters: the 80% is rounded up to whole đồng', async (t) => {
  const odd = await run('get_cit_quarters', {
    year: 2026,
    annualEstimate: '96207',
  });
  t.equal(
    odd.yearTotals.requiredShare.amount,
    '76966.00',
    '80% of 96,207 is 76,965.6: 76,966'
  );
  const even = await run('get_cit_quarters', {
    year: 2026,
    annualEstimate: '50000000',
  });
  t.equal(
    even.yearTotals.requiredShare.amount,
    '40000000.00',
    'a whole 80% is unchanged'
  );
});

// agent r186 (ui r143, Product/UX S4): annualEstimate is optional.
test('get_cit_quarters: without annualEstimate the 80% isn’t measured', async (t) => {
  const r = await run('get_cit_quarters', { year: 2026 });
  const withEstimate = await run('get_cit_quarters', {
    year: 2026,
    annualEstimate: '50000000',
  });
  t.deepEqual(
    r.quarters,
    withEstimate.quarters,
    'the quarters are read the same'
  );
  t.deepEqual(r.ledger, withEstimate.ledger, 'and the ledger');
  t.deepEqual(
    [
      r.yearTotals.annualEstimate,
      r.yearTotals.requiredShare,
      r.yearTotals.meetsShare,
      r.yearTotals.provisionalPaidPercent,
      r.yearTotals.setAsidePercentOfEstimate,
    ],
    [null, null, null, null, null],
    'no estimate, no share, no percentages'
  );
  t.ok(/isn’t measured/.test(r.yearTotals.shareNotMeasured), 'it says so');
  t.notOk(
    (r.issues as Any[]).some((i) =>
      ['CIT_PROVISIONAL_SHORT', 'CIT_SHARE_NEEDS_DEADLINE'].includes(i.code)
    ),
    'and raises no share issue'
  );
  t.ok(
    (withEstimate.issues as Any[]).some(
      (i) => i.code === 'CIT_PROVISIONAL_SHORT'
    ),
    'while the same year against 50,000,000 is short'
  );
  t.notOk('shareNotMeasured' in withEstimate.yearTotals, 'measured: no note');
  const fin = await run('get_cit_quarters', {
    year: 2026,
    annualFinalised: '50000000',
  });
  t.deepEqual(
    [fin.yearTotals.annualEstimate, fin.yearTotals.requiredShare.of],
    [null, 'annualFinalised'],
    'annualFinalised alone: measured against it'
  );
});

closeTestFyo(fyo, __filename);
