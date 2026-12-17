/**
 * Task vn11 (#109): the owner says the foreign contractor tax is declared by
 * month (POST /api/approvals/settings `fctDeclareByMonth`).
 *
 * - not saved: each payment has its own due date, the rule;
 * - saved from a month: payments from it are due with the month, earlier
 *   months keep their dates, and so do months after it stopped;
 * - stopped and started again: the first stretch keeps its dates;
 * - a later answer replaces the one before it, a correction included;
 * - not one figure changes;
 * - the owner only, one approver action and one row per change, nothing
 *   recorded for a save that changes nothing;
 * - the lists saved beside it (fctContractors, fctPayments) are untouched.
 *
 * Synthetic company only (rule 9).
 */
import test from 'tape';
import {
  DECLARE_BY_MONTH,
  FCT_RETURN_CHOICE,
  declaredByMonth,
  savedFctChoices,
} from 'models/regionalModels/vn/fctReturnChoices';
import { closeTestFyo, getTestFyo } from 'tests/helpers';
import { handleApprovalsRequest } from '../approverHttp';
import { decideBatch } from '../batches';
import { invokeAgentTool } from '../invoke';
import { approvalsPostingGate } from '../postingGate';
import { APPROVER_ACTION } from '../selfApproval';
import { setupVnTestFyo } from './vnFixture';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;
const TOKEN = 'test-approver-token-fct-by-month-0123456';
const AGENT = 'test-agent-token-fct-by-month-0123456789';
const fyo = getTestFyo({ postingGate: approvalsPostingGate });
setupVnTestFyo(fyo, __filename, { fiscalYear: 2026 });

const PARTY = 'By Month (synthetic)';
let seq = 0;
const read = async (tool: string, input: Record<string, unknown>) =>
  (await invokeAgentTool(fyo, tool, input)).result as Any;
const write = (tool: string, input: Record<string, unknown>) =>
  read(tool, {
    idempotencyKey: `by-month-${++seq}`,
    agentId: 'sample-agent',
    reason: 'synthetic contract',
    ...input,
  });
async function post(name: string) {
  const r = await write('request_batch_approval', {
    documents: [{ schemaName: 'JournalEntry', name }],
  });
  await decideBatch(
    fyo,
    r.batch.id,
    {
      decision: 'approve',
      approverId: 'Owner (synthetic)',
      approverKind: 'human',
      reason: 'checked',
    },
    TOKEN
  );
  const out = await write('submit_batch', { batchId: r.batch.id });
  if (out.posted !== 1) throw new Error(JSON.stringify(out));
}
/** 100m settled in one entry: 90 paid, 5 and 5 withheld. */
async function pay(date: string) {
  const { name } = await write('create_draft_journal_entry', {
    date,
    lines: [
      { account: '331', party: PARTY, debit: '100000000' },
      { account: '1121-02', credit: '90000000' },
      { account: '33311', credit: '5000000' },
      { account: '3334', credit: '5000000' },
    ],
  });
  await post(name as string);
  return name as string;
}
type Period = { from: string; stop?: string | null };
async function save(periods: Period[], token = TOKEN) {
  const fctDeclareByMonth = { periods };
  try {
    const r = (await handleApprovalsRequest(
      {
        method: 'POST',
        action: 'settings',
        query: {},
        body: {
          fctDeclareByMonth,
          approverId: 'Owner (synthetic)',
          approverKind: 'human',
          reason: 'registered with the tax office',
        },
        headers: { authorization: `Bearer ${token}` },
      },
      { getFyo: () => fyo }
    )) as { status: number; payload: Any };
    return r.payload.success === false
      ? { code: r.payload.code, field: r.payload.details?.field }
      : r.payload.fctDeclareByMonthRequest;
  } catch (e) {
    const err = e as Any;
    return { code: err.code, field: err.details?.field };
  }
}
const month = (period: string) => read('get_fct_return', { period });
const dueIn = async (period: string) => {
  const r = await month(period);
  return [
    r.declareByMonth.inForce,
    r.contractors[0].payments.map((p: Any) => p.dueOn),
  ];
};
const count = async (schema: string) =>
  ((await fyo.db.getAllRaw(schema, { fields: ['name'] })) as Any[]).length;

const names: Record<string, string> = {};
test('setup: one contractor paid in July, August and September', async (t) => {
  process.env.PACIOLI_APPROVER_TOKEN = TOKEN;
  process.env.PACIOLI_AGENT_TOOL_TOKEN = AGENT;
  await write('create_party', { name: PARTY, role: 'Supplier' });
  await write('set_party_foreign_contractor', {
    party: PARTY,
    foreignContractor: true,
    vatGroup: 'services',
    citLine: 'services',
    priceIncludesTax: true,
  });
  for (const m of ['07', '08', '09']) names[m] = await pay(`2026-${m}-10`);
  t.end();
});

test('not saved: each payment has its own due date', async (t) => {
  t.deepEqual((await month('2026-08')).declareByMonth, {
    inForce: false,
    periods: [],
    savedOn: null,
  });
  t.deepEqual(await dueIn('2026-08'), [false, ['2026-08-20']]);
  const actions = await count(APPROVER_ACTION);
  const same = await save([]);
  t.deepEqual(
    [same.changed, same.actionId, await count(APPROVER_ACTION)],
    [false, null, actions],
    'saving the rule records nothing'
  );
  t.end();
});

test('saved from August: dates from August on, July keeps its own, no figure moves', async (t) => {
  const before = await month('2026-08');
  const actions = await count(APPROVER_ACTION);
  const out = await save([{ from: '2026-08' }]);
  t.equal(out.changed, true);
  t.equal(
    out.words,
    `Saved: the foreign contractor tax is declared by month from 2026-08 (it was for each payment). Recorded as ${out.actionId}.`
  );
  t.equal(await count(APPROVER_ACTION), actions + 1, 'one approver action');
  const rows = (await fyo.db.getAllRaw(FCT_RETURN_CHOICE, {
    fields: ['choice', 'value', 'approverId', 'actionId'],
  })) as Any[];
  t.deepEqual(rows, [
    {
      choice: DECLARE_BY_MONTH,
      value: '[{"from":"2026-08","stop":null}]',
      approverId: 'Owner (synthetic)',
      actionId: out.actionId,
    },
  ]);

  t.deepEqual(await dueIn('2026-07'), [false, ['2026-07-20']]);
  t.deepEqual(await dueIn('2026-08'), [true, ['2026-09-21']]);
  t.deepEqual(await dueIn('2026-09'), [true, ['2026-10-20']]);
  const one = await read('get_fct_return', {
    period: '2026-08',
    payment: { schemaName: 'JournalEntry', name: names['08'] },
  });
  t.equal(one.payment.dueOn, '2026-09-21', 'one payment’s return says it too');

  const after = await month('2026-08');
  const figures = (r: Any) => [
    r.totals,
    r.contractors.map((c: Any) => c.columns),
    r.ledger,
    r.dueOn,
  ];
  t.deepEqual(figures(after), figures(before), 'the figures are the same');
  t.end();
});

test('a correction replaces it; stopping keeps the months before', async (t) => {
  await save([{ from: '2026-09' }]);
  t.deepEqual(await dueIn('2026-08'), [false, ['2026-08-20']], 'corrected');
  t.deepEqual(await dueIn('2026-09'), [true, ['2026-10-20']]);
  await save([{ from: '2026-08', stop: '2026-09' }]);
  t.deepEqual(await dueIn('2026-08'), [true, ['2026-09-21']]);
  t.deepEqual(
    await dueIn('2026-09'),
    [false, ['2026-09-21']],
    'its own: the 20th is a Sunday'
  );
  const actions = await count(APPROVER_ACTION);
  t.equal((await save([{ from: '2026-08', stop: '2026-09' }])).changed, false);
  t.equal(await count(APPROVER_ACTION), actions);
  await save([]);
  t.deepEqual(
    await dueIn('2026-08'),
    [false, ['2026-08-20']],
    'never, after all'
  );
  t.end();
});

test('stopped and started again: the first stretch keeps its dates', async (t) => {
  const first = { from: '2026-07', stop: '2026-08' };
  await save([first]);
  t.deepEqual(await dueIn('2026-07'), [true, ['2026-08-20']]);
  const out = await save([first, { from: '2026-09' }]);
  t.equal(
    out.words,
    `Saved: the foreign contractor tax is declared by month from 2026-07 until before 2026-08 and from 2026-09 (it was by month from 2026-07 until before 2026-08). Recorded as ${out.actionId}.`
  );
  t.deepEqual(await dueIn('2026-07'), [true, ['2026-08-20']], 'unchanged');
  t.deepEqual(await dueIn('2026-08'), [false, ['2026-08-20']], 'between them');
  t.deepEqual(await dueIn('2026-09'), [true, ['2026-10-20']], 'again');
  t.deepEqual((await month('2026-08')).declareByMonth.periods, [
    first,
    { from: '2026-09', stop: null },
  ]);
  const long = [
    { from: '2026-08', stop: '2027-02' },
    { from: '2027-06', stop: null },
  ];
  t.deepEqual(
    ['2026-07', '2026-08', '2027-01', '2027-02', '2027-05', '2027-06'].map(
      (m) => declaredByMonth(long, m)
    ),
    [false, true, true, false, false, true],
    'over the year end'
  );
  t.end();
});

test('refused: months it can’t be, and anyone but the owner', async (t) => {
  const rows = await count(FCT_RETURN_CHOICE);
  const field = (f: string) => ({
    code: 'VALIDATION_ERROR',
    field: `fctDeclareByMonth.periods${f}`,
  });
  t.deepEqual(
    await save([{ from: '2026-06' }]),
    field('[0].from'),
    'before the form'
  );
  t.deepEqual(await save([{ from: '2026-13' }]), field('[0].from'));
  t.deepEqual(
    await save([{ from: '2062-08' }]),
    field('[0].from'),
    'a typing slip'
  );
  t.deepEqual(
    await save([{ from: '2026-08', stop: '2026-08' }]),
    field('[0].stop')
  );
  const two = (stop: string | null, from: string) =>
    save([{ from: '2026-07', stop }, { from }]);
  t.deepEqual(await two(null, '2026-09'), field('[1].from'), 'not stopped');
  t.deepEqual(await two('2026-09', '2026-08'), field('[1].from'), 'overlaps');
  t.deepEqual(
    await two('2026-09', '2026-09'),
    field('[1].from'),
    'never stopped'
  );
  t.equal((await save([{ from: '2026-08' }], AGENT)).code, 'FORBIDDEN');
  t.equal(await count(FCT_RETURN_CHOICE), rows, 'nothing was saved');
  t.end();
});

test('by month, a payment without figures is sent to the month’s return, with nothing to ask or cancel', async (t) => {
  const payOnly = async (date: string, amount: string) => {
    const { name } = await write('create_draft_journal_entry', {
      date,
      lines: [
        { account: '331', party: PARTY, debit: amount },
        { account: '1121-02', credit: amount },
      ],
    });
    await post(name as string);
    return name as string;
  };
  const paid = await payOnly('2026-11-03', '90000000');
  await payOnly('2026-11-04', '45000000');
  const said = async () => {
    const r = await read('get_fct_return', {
      period: '2026-11',
      payment: { schemaName: 'JournalEntry', name: paid },
    });
    return r.issues.find((i: Any) => i.code === 'FCT_PAYMENT_UNLINKED')
      .message as string;
  };
  await save([]);
  t.match(await said(), /asks the accountant.*cancel/);
  await save([{ from: '2026-11' }]);
  const now = await said();
  t.match(now, /declares by month.*return for 2026-11, due on 2026-12-21/);
  t.notOk(/accountant|cancel/.test(now));
  await save([]);
  t.end();
});

test('the lists saved beside it are untouched', async (t) => {
  t.deepEqual(await savedFctChoices(fyo, 2026), {
    fctContractors: null,
    fctPayments: null,
  });
  t.end();
});

closeTestFyo(fyo, __filename);
