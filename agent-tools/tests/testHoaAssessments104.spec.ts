/**
 * #104 P3b (task h104; team/core-dev/plan-104.md §P3b; words
 * team/agent-dev/words-104-p3b.md with Product/UX's answer, words-104 W6's
 * batch card): an association's assessment schedule and its drafts, on a
 * synthetic association ("Cedar Row Owners Association", made up; shared
 * rule 9).
 *
 * - create_assessment_schedule: NOT_AN_HOA, ASSESSMENT_ITEM_ACCOUNT, the
 *   basis fields, the audit record; the three summaries (P2);
 * - draft_due_assessments: one draft per unit to its owner on the date,
 *   naming the unit, due dueDays later; never twice; the share split
 *   totals exactly; UNIT_NO_OWNER and SHARES_DONT_ADD_UP are skips, not
 *   runs, retried once fixed and not recorded twice; the result line and
 *   the batch card; the cap (`more`); PERIOD_LOCKED;
 * - the drafts post through one batch, balanced, Dr 1110 / Cr 4110;
 * - redraft_assessment_period: refused while open, once posted, before
 *   any draft; done after a discard, with who and why.
 */
import { Fyo } from 'fyo';
import { setPeriodLock } from 'models/closing/periodLock';
import { resolveSetupWizardOptions } from 'server/core';
import setupInstance from 'setup/setupInstance';
import test from 'tape';
import { closeTestFyo, getTestFyo } from 'tests/helpers';
import { decideBatch } from '../batches';
import { AgentToolError } from '../errors';
import { invokeAgentTool } from '../invoke';
import {
  accountNumberFirst,
  grouped,
  ordinal,
  periodLabel,
  resultLine,
} from '../tools/hoaAssessments';
import { approvalsPostingGate } from '../postingGate';

const APPROVER_TOKEN = 'test-approver-token-hoa-assess-104-0123456789';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;

const fyo: Fyo = getTestFyo({ postingGate: approvalsPostingGate });
let seq = 0;
const AGENT = 'assessments-agent';
const read = async (tool: string, input: Record<string, unknown> = {}) =>
  (await invokeAgentTool(fyo, tool, input)).result as Any;
const write = (tool: string, input: Record<string, unknown>) =>
  read(tool, {
    idempotencyKey: `assess-${tool}-${++seq}`,
    agentId: AGENT,
    reason: 'the association month',
    ...input,
  });
const refusal = async (
  tool: string,
  input: Record<string, unknown>,
  on: Fyo = fyo
) => {
  try {
    await invokeAgentTool(on, tool, {
      idempotencyKey: `assess-refused-${++seq}`,
      agentId: AGENT,
      reason: 'checking a refusal',
      ...input,
    });
  } catch (e) {
    const err = e as AgentToolError;
    return {
      code: err.code,
      reason: (err.details as Any)?.reason,
      field: (err.details as Any)?.field,
      message: err.message,
    };
  }
  return null;
};
async function post(
  docs: { schemaName: string; name: string }[],
  reason: string
) {
  const req = await write('request_batch_approval', {
    documents: docs,
    reason,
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
  const out = await write('submit_batch', { batchId: req.batch.id });
  if (out.posted !== docs.length)
    throw new Error(`posted ${String(out.posted)}: ${JSON.stringify(out)}`);
  return req.batch;
}

const byNumber = new Map<string, string>();
const acc = (n: string) => {
  const name = byNumber.get(n);
  if (!name) throw new Error(`no account ${n}`);
  return name;
};
const runsOf = async (schedule: string) =>
  (
    await read('list_assessment_schedules', { asOf: '2026-12-01' })
  ).schedules.find((x: Any) => x.name === schedule).runs as Any[];
const invoiceRow = async (name: string) =>
  (
    await fyo.db.getAllRaw('SalesInvoice', {
      fields: [
        'party',
        'propertyUnit',
        'date',
        'dueDate',
        'grandTotal',
        'submitted',
      ],
      filters: { name },
    })
  )[0] as Any;
const day = (v: unknown) => new Date(v as string).toISOString().slice(0, 10);

test('setup: an association, four owners, three units, assessment items', async (t) => {
  process.env.PACIOLI_APPROVER_TOKEN = APPROVER_TOKEN;
  delete process.env.PACIOLI_AGENT_TOOL_TOKEN;
  const options = await resolveSetupWizardOptions(fyo, {
    country: 'United States',
    companyName: 'Cedar Row Owners Association',
    bankName: 'Operating checking',
    organizationType: 'hoa',
    fiscalYearStart: '2026-01-01',
  } as Any);
  await setupInstance(':memory:', options, fyo);
  for (const r of (await fyo.db.getAllRaw('Account', {
    fields: ['name', 'accountNumber'],
  })) as Any[])
    if (r.accountNumber) byNumber.set(String(r.accountNumber), r.name);
  for (const name of ['Robin Hale', 'Sam Ortiz', 'Kim Doyle', 'Lee Marsh'])
    await write('create_party', { name, role: 'Customer' });
  for (const [name, account] of [
    ['Regular assessment', '4110'],
    ['Special assessment', '4150'],
    ['Late fee', '4200'],
  ])
    await write('create_item', {
      name,
      for: 'Sales',
      itemType: 'Service',
      incomeAccount: acc(account),
      expenseAccount: acc('9100'),
      tax: null,
      rate: '1.00',
    });
  for (const [unit, share, party] of [
    ['Unit 101', '50', 'Robin Hale'],
    ['Unit 102', '30', 'Sam Ortiz'],
    ['Unit 103', '20', 'Kim Doyle'],
  ])
    await write('create_property_unit', {
      name: unit,
      share,
      area: '900',
      unitOwner: { party, fromDate: '2026-01-01' },
    });
  t.pass('set up');
});

test('create_assessment_schedule: the refusals, nothing saved', async (t) => {
  const base = {
    name: 'Refused',
    item: 'Regular assessment',
    frequency: 'monthly',
    startDate: '2026-01-01',
    dueDays: 15,
  };
  const both = await refusal('create_assessment_schedule', {
    ...base,
    basis: 'equal',
    perUnit: '250',
    periodTotal: '750',
  });
  t.deepEqual(
    [
      both?.code,
      both?.field,
      both?.message.includes(
        'An equal schedule takes perUnit, not periodTotal.'
      ),
    ],
    ['VALIDATION_ERROR', 'periodTotal', true],
    'equal: perUnit, not periodTotal'
  );
  const share = await refusal('create_assessment_schedule', {
    ...base,
    basis: 'share',
    perUnit: '250',
    periodTotal: '750',
  });
  t.ok(
    share?.message.includes(
      'A schedule split by share takes periodTotal, not perUnit.'
    ),
    'share: periodTotal, not perUnit'
  );
  const fee = await refusal('create_assessment_schedule', {
    ...base,
    item: 'Late fee',
    basis: 'equal',
    perUnit: '250',
  });
  t.deepEqual(
    fee,
    {
      code: 'VALIDATION_ERROR',
      reason: 'ASSESSMENT_ITEM_ACCOUNT',
      field: 'item',
      message: `Late fee posts to ${
        acc('4200').startsWith('4200') ? acc('4200') : `4200 - ${acc('4200')}`
      }, not to 4100 - Assessments or 4150 - Special assessments, so it can't be an assessment. Pick an item that posts to one of them. Nothing was saved.`,
    },
    'ASSESSMENT_ITEM_ACCOUNT, the account number first'
  );
  const cents = await refusal('create_assessment_schedule', {
    ...base,
    basis: 'equal',
    perUnit: '250.005',
  });
  t.equal(cents?.field, 'perUnit', 'more than two decimals refused');
  const end = await refusal('create_assessment_schedule', {
    ...base,
    basis: 'equal',
    perUnit: '250',
    endDate: '2025-12-31',
  });
  t.equal(end?.field, 'endDate', 'an end before the start');
  t.equal(
    await fyo.db.exists('AssessmentSchedule', 'Refused'),
    false,
    'nothing saved'
  );
});

test('create_assessment_schedule: equal and share, their summaries and audit', async (t) => {
  const regular = await write('create_assessment_schedule', {
    name: 'Regular',
    item: 'Regular assessment',
    basis: 'equal',
    perUnit: '250',
    frequency: 'monthly',
    dayOfMonth: 1,
    startDate: '2026-01-01',
    dueDays: 15,
  });
  t.equal(
    regular.schedule.summary,
    'Assessments: 250.00 a month per unit, 3 units, 750.00 a month, billed on the 1st, due in 15 days',
    'equal (W6)'
  );
  const audit = (await fyo.db.getAllRaw('AuditRecord', {
    fields: ['kind', 'targetName', 'note'],
    filters: { name: regular.auditRecord },
  })) as Any[];
  t.deepEqual(
    [audit[0]?.kind, audit[0]?.targetName, audit[0]?.note],
    [
      'AssessmentScheduleCreated',
      'Regular',
      `create_assessment_schedule by ${AGENT}: the association month`,
    ],
    'its audit record'
  );
  const roof = await write('create_assessment_schedule', {
    name: 'Roof',
    item: 'Special assessment',
    basis: 'share',
    periodTotal: '1000.01',
    frequency: 'quarterly',
    startDate: '2026-04-01',
    endDate: '2027-01-01',
    dueDays: 30,
  });
  t.equal(
    roof.schedule.summary,
    "Special assessment: 1,000.01 a quarter, split by each unit's share, billed on the 1st, first 2026-04-01, last 2027-01-01 (4 instalments, 4,000.04 in all), due in 30 days",
    'special, with an end (P2)'
  );
  const yearly = await write('create_assessment_schedule', {
    name: 'Yearly',
    item: 'Regular assessment',
    basis: 'share',
    periodTotal: '12000',
    frequency: 'yearly',
    dayOfMonth: -1,
    startDate: '2030-01-01',
    dueDays: 1,
  });
  t.equal(
    yearly.schedule.summary,
    "Assessments: 12,000.00 a year, split by each unit's share, billed on the month's last day, due in 1 day",
    'share (W6), the last day, one day'
  );
  const again = await refusal('create_assessment_schedule', {
    name: 'Regular',
    item: 'Regular assessment',
    basis: 'equal',
    perUnit: '250',
    frequency: 'monthly',
    startDate: '2026-01-01',
    dueDays: 15,
  });
  t.equal(again?.code, 'CONFLICT', 'a name taken');
});

test('draft_due_assessments: one draft per unit to its owner, never twice; the line and the batch card; posted balanced', async (t) => {
  const out = await write('draft_due_assessments', {
    asOf: '2026-02-15',
    schedules: ['Regular'],
  });
  t.deepEqual(
    out.lines,
    [
      'January 2026: 3 invoices drafted, 750.00.',
      'February 2026: 3 invoices drafted, 750.00.',
    ],
    'the result lines'
  );
  t.equal(
    out.batchReason,
    'Assessments for January 2026: 3 invoices, 750.00; Assessments for February 2026: 3 invoices, 750.00',
    'the batch card'
  );
  t.equal(out.documents.length, 6, 'six drafts');
  const jan = out.periods[0].drafted;
  const first = await invoiceRow(jan[0].name);
  t.deepEqual(
    [
      jan.map((d: Any) => [d.unit, d.unitOwner, d.amount]),
      first.party,
      first.propertyUnit,
      day(first.date),
      day(first.dueDate),
      Number(first.grandTotal),
      Number(first.submitted),
    ],
    [
      [
        ['Unit 101', 'Robin Hale', '250.00'],
        ['Unit 102', 'Sam Ortiz', '250.00'],
        ['Unit 103', 'Kim Doyle', '250.00'],
      ],
      'Robin Hale',
      'Unit 101',
      '2026-01-01',
      '2026-01-16',
      250,
      0,
    ],
    'to the owner on the date, naming the unit, due 15 days later, a draft'
  );
  const twice = await write('draft_due_assessments', {
    asOf: '2026-02-15',
    schedules: ['Regular'],
  });
  t.deepEqual(
    [twice.periods, twice.documents, twice.batchReason],
    [[], [], null],
    'never twice'
  );
  const janDocs = out.documents.slice(0, 3);
  await post(janDocs, out.batchReason);
  const rows = (await fyo.db.getAllRaw('AccountingLedgerEntry', {
    fields: ['account', 'debit', 'credit', 'referenceName'],
    filters: { referenceName: ['in', janDocs.map((d: Any) => d.name)] },
  })) as Any[];
  const sum = (f: string, a?: string) =>
    rows
      .filter((r) => !a || r.account === a)
      .reduce((s, r) => s + Number(r[f]), 0);
  t.deepEqual(
    [
      sum('debit'),
      sum('credit'),
      sum('debit', acc('1110')),
      sum('credit', acc('4110')),
    ],
    [750, 750, 750, 750],
    'posted through one batch, balanced: Dr 1110 / Cr 4110'
  );
});

test('UNIT_NO_OWNER: that unit skipped, the others drafted; retried once owned, not recorded twice', async (t) => {
  await write('create_property_unit', {
    name: 'Unit 104',
    share: '5',
    area: '600',
  });
  const march = await write('draft_due_assessments', {
    asOf: '2026-03-01',
    schedules: ['Regular'],
  });
  t.deepEqual(
    march.lines,
    [
      'March 2026: 3 invoices drafted, 750.00; 1 skipped (Unit 104: no unit owner).',
    ],
    'the result line with the skip'
  );
  t.equal(
    march.periods[0].skipped[0].message,
    'Unit 104 has no unit owner on 2026-03-01, so no assessment was drafted for it. Record its unit owner; the next drafting of due assessments bills it.',
    'the skip in words'
  );
  const runsBefore = (await runsOf('Regular')).length;
  const still = await write('draft_due_assessments', {
    asOf: '2026-03-01',
    schedules: ['Regular'],
  });
  t.deepEqual(
    [still.lines, (await runsOf('Regular')).length],
    [
      [
        'March 2026: 0 invoices drafted, 0.00; 1 skipped (Unit 104: no unit owner).',
      ],
      runsBefore,
    ],
    'still skipped, reported, not recorded again'
  );
  await write('record_unit_owner', {
    unit: 'Unit 104',
    party: 'Lee Marsh',
    fromDate: '2026-03-01',
  });
  const owned = await write('draft_due_assessments', {
    asOf: '2026-03-01',
    schedules: ['Regular'],
  });
  t.deepEqual(
    [
      owned.lines,
      owned.periods[0].drafted.map((d: Any) => [d.unit, d.unitOwner]),
    ],
    [['March 2026: 1 invoice drafted, 250.00.'], [['Unit 104', 'Lee Marsh']]],
    'the skipped unit is drafted once owned, alone'
  );
  const runs = (await runsOf('Regular')).filter(
    (r: Any) => r.period === '2026-03-01'
  );
  t.deepEqual(
    runs.map((r: Any) => [r.unit, r.outcome, r.code, r.status]),
    [
      ['Unit 104', 'skipped', 'UNIT_NO_OWNER', null],
      ['Unit 101', 'drafted', null, 'draft'],
      ['Unit 102', 'drafted', null, 'draft'],
      ['Unit 103', 'drafted', null, 'draft'],
      ['Unit 104', 'drafted', null, 'draft'],
    ],
    'its runs, in the order recorded (a call records its skips first); the repeated skip once'
  );
});

test('SHARES_DONT_ADD_UP: the whole period skipped, then split exactly once the shares are corrected', async (t) => {
  const off = await write('draft_due_assessments', {
    asOf: '2026-04-01',
    schedules: ['Roof'],
  });
  t.deepEqual(
    [off.lines, off.documents, off.batchReason],
    [
      [
        "April 2026: nothing drafted. The units' shares add up to 105%, not 100%, on 2026-04-01. Correct the shares so they add up to 100%; the next drafting of due assessments bills the period.",
      ],
      [],
      null,
    ],
    'skipped as a whole, in words; no batch'
  );
  const unit = await fyo.doc.getDoc('PropertyUnit', 'Unit 101');
  await unit.setAndSync({ share: 45 });
  const fixed = await write('draft_due_assessments', {
    asOf: '2026-04-01',
    schedules: ['Roof'],
  });
  t.deepEqual(
    [
      fixed.lines,
      fixed.periods[0].drafted.map((d: Any) => [d.unit, d.amount]),
      fixed.batchReason,
    ],
    [
      ['April 2026: 4 invoices drafted, 1,000.01.'],
      [
        ['Unit 101', '450.01'],
        ['Unit 102', '300.00'],
        ['Unit 103', '200.00'],
        ['Unit 104', '50.00'],
      ],
      'Special assessment for April 2026: 4 invoices, 1,000.01',
    ],
    'split by share, the cent left over by largest remainder; the batch card says special'
  );
  const first = await invoiceRow(fixed.periods[0].drafted[0].name);
  t.equal(day(first.dueDate), '2026-05-01', 'due 30 days later');
});

test('redraft_assessment_period: refused while open, once posted, before any draft; done after a discard', async (t) => {
  const open = await refusal('redraft_assessment_period', {
    schedule: 'Roof',
    period: '2026-04-01',
  });
  t.deepEqual(
    [open?.code, open?.reason, open?.message],
    [
      'CONFLICT',
      'ASSESSMENTS_OPEN',
      'April 2026 still has 4 draft assessments open (Unit 101, Unit 102, Unit 103, Unit 104). Discard them first, then draft the period again.',
    ],
    'open drafts'
  );
  const posted = await refusal('redraft_assessment_period', {
    schedule: 'Regular',
    period: '2026-01-01',
  });
  t.deepEqual(
    [posted?.reason, posted?.message],
    [
      'ASSESSMENT_POSTED',
      'January 2026 has a posted assessment for Unit 101, Unit 102, Unit 103. Correct it with a credit note, not by drafting the period again.',
    ],
    'posted'
  );
  const never = await refusal('redraft_assessment_period', {
    schedule: 'Roof',
    period: '2026-07-01',
  });
  t.deepEqual(
    [never?.reason, never?.message],
    [
      'NOT_DRAFTED',
      'period: July 2026 has not been drafted yet; draft_due_assessments drafts it',
    ],
    'never drafted'
  );
  const notADate = await refusal('redraft_assessment_period', {
    schedule: 'Roof',
    period: '2026-04-02',
  });
  t.equal(notADate?.field, 'period', 'not a billing date');
  const runs = (await runsOf('Roof')).filter(
    (r: Any) => r.outcome === 'drafted'
  );
  for (const r of runs)
    await write('discard_draft', {
      schemaName: 'SalesInvoice',
      name: r.document,
    });
  const again = await read('redraft_assessment_period', {
    idempotencyKey: `assess-redraft-${++seq}`,
    agentId: AGENT,
    reason: 'the roof bid changed',
    schedule: 'Roof',
    period: '2026-04-01',
  });
  t.deepEqual(
    [again.done, again.documents.length, again.batchReason],
    [
      `April 2026 drafted again for 4 units, as ${AGENT} asked: 'the roof bid changed'.`,
      4,
      'Special assessment for April 2026: 4 invoices, 1,000.01',
    ],
    'done, in words'
  );
  const last = (await runsOf('Roof')).slice(-4);
  t.ok(
    last.every(
      (r: Any) =>
        r.outcome === 'drafted' &&
        r.by === AGENT &&
        r.reason.startsWith('the roof bid changed (before: drafted ') &&
        r.status === 'draft'
    ),
    "each unit's new run says who, why and what it was before"
  );
});

test('the cap: at most 12 periods per schedule per call, `more` gives the next', async (t) => {
  await write('create_assessment_schedule', {
    name: 'Long',
    item: 'Regular assessment',
    basis: 'equal',
    perUnit: '10',
    frequency: 'monthly',
    startDate: '2026-03-20',
    dueDays: 0,
  });
  const out = await write('draft_due_assessments', {
    asOf: '2027-05-20',
    schedules: ['Long'],
  });
  t.deepEqual(
    [out.periods.length, out.more, out.documents.length],
    [12, [{ schedule: 'Long', next: '2027-03-20', due: 3 }], 48],
    '12 periods, then more'
  );
  const list = await read('list_assessment_schedules', { asOf: '2027-05-20' });
  const long = list.schedules.find((x: Any) => x.name === 'Long');
  t.deepEqual(
    [
      long.nextDue,
      long.dueAsOf,
      long.summary.endsWith('due on the day billed'),
    ],
    ['2027-03-20', ['2027-03-20', '2027-04-20', '2027-05-20'], true],
    'the next period due, and what is due'
  );
});

test('PERIOD_LOCKED: a period on the lock date is skipped as a whole, still due', async (t) => {
  await write('create_assessment_schedule', {
    name: 'Closed',
    item: 'Regular assessment',
    basis: 'equal',
    perUnit: '5',
    frequency: 'monthly',
    startDate: '2026-01-31',
    endDate: '2026-01-31',
    dueDays: 10,
  });
  // verifier v2 S4: a period drafted, then discarded, then closed.
  await write('create_assessment_schedule', {
    name: 'Early',
    item: 'Regular assessment',
    basis: 'equal',
    perUnit: '5',
    frequency: 'monthly',
    startDate: '2026-01-10',
    endDate: '2026-01-10',
    dueDays: 10,
  });
  const early = await write('draft_due_assessments', {
    asOf: '2026-01-10',
    schedules: ['Early'],
  });
  for (const d of early.documents)
    await write('discard_draft', { schemaName: 'SalesInvoice', name: d.name });
  await setPeriodLock(fyo, {
    lockDate: '2026-01-31',
    approverId: 'human-1',
    approverKind: 'human',
    reason: 'January closed',
  });
  const out = await write('draft_due_assessments', {
    asOf: '2026-02-01',
    schedules: ['Closed'],
  });
  t.deepEqual(
    [out.periods[0].skipped.map((x: Any) => [x.unit, x.code]), out.lines[0]],
    [
      [[null, 'PERIOD_LOCKED']],
      'January 2026: nothing drafted. 2026-01-31 is in the closed period (the books are closed up to 2026-01-31), so nothing was drafted. Reopen the period to bill it; the next drafting of due assessments bills the period.',
    ],
    'skipped, in words'
  );
  const list = await read('list_assessment_schedules', { asOf: '2026-02-01' });
  t.deepEqual(
    list.schedules.find((x: Any) => x.name === 'Closed').dueAsOf,
    ['2026-01-31'],
    'still due: a skip is not a run'
  );
  const before = (await runsOf('Early')).length;
  const redraft = await refusal('redraft_assessment_period', {
    schedule: 'Early',
    period: '2026-01-10',
  });
  t.deepEqual(
    [
      redraft?.code,
      redraft?.reason,
      redraft?.message,
      (await runsOf('Early')).length,
    ],
    [
      'BUSINESS_RULE_VIOLATION',
      'PERIOD_LOCKED',
      "January 2026 is in the closed period (the books are closed up to 2026-01-31), so it can't be drafted again. Reopen the period first. Nothing was drafted.",
      before,
    ],
    'a redraft in a closed period is refused, nothing recorded (verifier v2 S4)'
  );
  const onLock = await refusal('redraft_assessment_period', {
    schedule: 'Closed',
    period: '2026-01-31',
  });
  t.equal(
    onLock?.reason,
    'PERIOD_LOCKED',
    'on the lock date itself, refused first'
  );
});

test('a period retried with nothing left to draft is not reported (verifier v2 S4)', async (t) => {
  // An old whole-period skip recorded after every unit was drafted.
  const doc = await fyo.doc.getDoc('AssessmentSchedule', 'Roof', {
    skipDocumentCache: true,
  });
  await doc.append('runs', {
    period: new Date(2026, 3, 1),
    outcome: 'skipped',
    code: 'PERIOD_LOCKED',
    reason: 'an old skip',
    by: AGENT,
    at: new Date(),
  });
  await doc.sync();
  const out = await write('draft_due_assessments', {
    asOf: '2026-04-01',
    schedules: ['Roof'],
  });
  t.deepEqual(
    [out.periods, out.lines, out.batchReason],
    [[], [], null],
    'nothing drafted, nothing reported'
  );
});

test('a company that isn’t an HOA: NOT_AN_HOA', async (t) => {
  const other: Fyo = getTestFyo();
  const options = await resolveSetupWizardOptions(other, {
    country: 'United States',
    companyName: 'Elm Street Bakery',
    bankName: 'Checking',
    organizationType: 'c-corp',
    fiscalYearStart: '2026-01-01',
  } as Any);
  await setupInstance(':memory:', options, other);
  const r = await refusal(
    'create_assessment_schedule',
    {
      name: 'Dues',
      item: 'Anything',
      basis: 'equal',
      perUnit: '10',
      frequency: 'monthly',
      startDate: '2026-01-01',
      dueDays: 10,
    },
    other
  );
  t.deepEqual(
    [r?.code, r?.reason, r?.message],
    [
      'BUSINESS_RULE_VIOLATION',
      'NOT_AN_HOA',
      "Assessment schedules are for a homeowners or condo association (HOA); this company's type is C corporation. Nothing was saved.",
    ],
    'refused, with the type'
  );
  const due = await refusal(
    'draft_due_assessments',
    { asOf: '2026-02-01' },
    other
  );
  t.equal(due?.reason, 'NOT_AN_HOA', 'drafting too');
  await other.close();
});

test('the words: the day, the month, the figures, the line', (t) => {
  t.deepEqual(
    [1, 2, 3, 4, 11, 12, 13, 21, 22, 23, 28, 31].map(ordinal),
    [
      '1st',
      '2nd',
      '3rd',
      '4th',
      '11th',
      '12th',
      '13th',
      '21st',
      '22nd',
      '23rd',
      '28th',
      '31st',
    ],
    'ordinals, the teens in th'
  );
  t.deepEqual(
    ['2026-01-01', '2026-12-31'].map(periodLabel),
    ['January 2026', 'December 2026'],
    'the month and year'
  );
  t.deepEqual(
    [0n, 5n, 99999n, 100000000n, -123456n].map(grouped),
    ['0.00', '0.05', '999.99', '1,000,000.00', '-1,234.56'],
    'grouped, two decimals'
  );
  t.equal(
    resultLine('2026-04-01', 39, 975000n, [
      { unit: 'Unit 12', code: 'UNIT_NO_OWNER', message: '' },
      { unit: 'Unit 13', code: 'ITEM_DISABLED', message: '' },
    ]),
    'April 2026: 39 invoices drafted, 9,750.00; 2 skipped (Unit 12: no unit owner; Unit 13: ITEM_DISABLED).',
    'a skip with no short words gives its code'
  );
  t.deepEqual(
    [
      accountNumberFirst('4200 - Late fees and fines', '4200'),
      accountNumberFirst('Late fees and fines - 4200', '4200'),
      accountNumberFirst('Late fees and fines', '4200'),
      accountNumberFirst('Late fees and fines', null),
    ],
    [
      '4200 - Late fees and fines',
      '4200 - Late fees and fines',
      '4200 - Late fees and fines',
      'Late fees and fines',
    ],
    'an account number first, however its name is stored'
  );
  t.end();
});

closeTestFyo(fyo, __filename);
