/**
 * Pacioli #130 follow-up (task set2b): get_cit_quarters reads the owner's
 * saved Q1 amount (an earlier year's tax booked in Q1) for the year, as
 * get_cit_return does: an argument wins, else the saved one, else none,
 * with the same `choices` line. A saved amount the read refuses says it is
 * the saved one. `savedOn` is the company's day (#84), not the UTC day.
 *
 * Synthetic company, codes and amounts (rule 9).
 */
import test from 'tape';
import { closeTestFyo, getTestFyo } from 'tests/helpers';
import {
  CIT_RETURN_CHOICE,
  savedCitReturnChoices,
} from 'models/regionalModels/vn/citReturnChoices';
import { decideBatch } from '../batches';
import { invokeAgentTool } from '../invoke';
import { approvalsPostingGate } from '../postingGate';
import { handleViewRequest } from '../viewHttp';
import { knexOf } from './dbFailures';
import { setupVnTestFyo } from './vnFixture';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;
const APPROVER_TOKEN = 'test-approver-token-cit-quarters-set2b-012';
const fyo = getTestFyo({ postingGate: approvalsPostingGate });
setupVnTestFyo(fyo, __filename, { fiscalYear: 2026 });

const who = { agentId: 'cit-set2b-agent', reason: 'CIT quarters test' };
let seq = 0;
const k = (label: string) => `cit-s2b-${label}-${++seq}`;
async function run(tool: string, input: Record<string, unknown>): Promise<Any> {
  return (await invokeAgentTool(fyo, tool, input)).result;
}
async function refusal(tool: string, input: Record<string, unknown>) {
  try {
    await run(tool, input);
    return null;
  } catch (e) {
    return e as Any;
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
async function pair(date: string, dr: string, cr: string, amount: string) {
  const je = await run('create_draft_journal_entry', {
    idempotencyKey: k('je'),
    ...who,
    date,
    lines: [
      { account: dr, debit: amount },
      { account: cr, credit: amount },
    ],
  });
  return {
    schemaName: 'JournalEntry',
    name: (je.name ?? je.draft?.name) as string,
  };
}
const BANK = '1121-02';

/** A saved choice, written as the owner's save writes its row. */
async function saveRow(choice: string, value: string, year: string | null) {
  const doc = fyo.doc.getNewDoc(CIT_RETURN_CHOICE, {
    choice,
    year,
    value,
    approverId: 'Owner (synthetic)',
    reason: 'the CIT page (synthetic)',
    actionId: `act-set2b-${++seq}`,
  });
  await doc.sync();
  return doc;
}
const view = async (query: Record<string, string>) =>
  (await handleViewRequest(
    {
      method: 'GET',
      route: 'cit-quarters',
      query,
      params: {},
      headers: { authorization: `Bearer ${APPROVER_TOKEN}` },
    } as Any,
    { getFyo: () => fyo }
  )) as { status: number; payload: Any };

test('setup: Q1 sets aside an earlier year’s 5,000,000 and Q2 its own', async (t) => {
  process.env.PACIOLI_APPROVER_TOKEN = APPROVER_TOKEN;
  t.equal(
    await post([
      await pair('2026-02-15', '821', '3334', '5000000'),
      await pair('2026-03-20', '3334', BANK, '5000000'),
      await pair('2026-06-30', '821', '3334', '30000000'),
      await pair('2026-07-20', '3334', BANK, '30000000'),
    ]),
    4,
    'posted'
  );
});

let noneRead: Any = null;
let passedRead: Any = null;
test('nothing saved: none, with the Q1 issue; the choices line says so', async (t) => {
  noneRead = await run('get_cit_quarters', { year: 2026 });
  t.equal(noneRead.priorYearInQ1, null, 'no earlier year');
  t.ok(
    noneRead.issues.some(
      (i: Any) => i.code === 'CIT_Q1_MAY_INCLUDE_PRIOR_YEAR'
    ),
    'Q1 may include an earlier year'
  );
  t.deepEqual(
    noneRead.choices?.priorYearInQ1,
    { value: null, from: 'none' },
    'from: none'
  );
  t.ok(
    String(noneRead.choices?.note).startsWith(
      'priorYearInQ1 passed in the call'
    ),
    'the note'
  );
  passedRead = await run('get_cit_quarters', {
    year: 2026,
    priorYearInQ1: '5000000',
  });
  t.deepEqual(
    passedRead.choices?.priorYearInQ1,
    { value: '5000000', from: 'argument' },
    'passed: from argument'
  );
});

let row: Any = null;
test('saved for the year: read when none is passed, the same figures as passing it', async (t) => {
  row = await saveRow('priorYearInQ1', '5000000', '2026');
  const r = await run('get_cit_quarters', { year: 2026 });
  t.deepEqual(
    r.choices?.priorYearInQ1,
    {
      value: '5000000',
      from: 'saved',
      savedOn: (await savedCitReturnChoices(fyo, 2026)).priorYearInQ1?.savedOn,
      actionId: row.actionId,
    },
    'from: saved, with its day and action'
  );
  const figures = (x: Any) => {
    const { choices, ...rest } = x;
    void choices;
    return rest;
  };
  t.deepEqual(figures(r), figures(passedRead), 'the figures as if passed');
  t.equal(r.priorYearInQ1?.amount, '5000000.00', 'the earlier year block');
  t.notOk(
    r.issues.some((i: Any) => i.code === 'CIT_Q1_MAY_INCLUDE_PRIOR_YEAR'),
    'no Q1 issue'
  );
});

test('an argument wins: another amount, and "0" for none over the saved one', async (t) => {
  const two = await run('get_cit_quarters', {
    year: 2026,
    priorYearInQ1: '2000000',
  });
  t.equal(two.priorYearInQ1?.amount, '2000000.00', 'the passed amount');
  t.deepEqual(two.choices.priorYearInQ1, {
    value: '2000000',
    from: 'argument',
  });
  const zero = await run('get_cit_quarters', {
    year: 2026,
    priorYearInQ1: '0',
  });
  t.equal(zero.priorYearInQ1?.amount, '0.00', '0: none for this answer');
  t.equal(zero.quarters[0].setAside, '5000000.00', 'Q1 keeps all of it');
});

test('another year’s saved amount isn’t read', async (t) => {
  await saveRow('priorYearInQ1', '7000000', '2027');
  const r = await run('get_cit_quarters', { year: 2026 });
  t.equal(r.choices.priorYearInQ1.value, '5000000', '2026’s own');
  // 2027 sets nothing aside in Q1: its own saved amount is refused there.
  const next = await refusal('get_cit_quarters', { year: 2027 });
  t.equal(next?.details?.savedValue, '7000000', '2027 reads 2027’s');
});

test('the cit-quarters view reads the saved amount; the address’s wins', async (t) => {
  const saved = await view({ year: '2026' });
  t.equal(saved.status, 200);
  t.equal(saved.payload.citQuarters.choices.priorYearInQ1.from, 'saved');
  t.equal(saved.payload.citQuarters.priorYearInQ1.amount, '5000000.00');
  const link = await view({ year: '2026', priorYearInQ1: '0' });
  t.equal(link.payload.citQuarters.choices.priorYearInQ1.from, 'argument');
  t.equal(link.payload.citQuarters.priorYearInQ1.amount, '0.00');
});

test('a saved amount above Q1’s set-aside: the refusal says it is saved, and the way out', async (t) => {
  await saveRow('priorYearInQ1', '9000000', '2026');
  const q = await refusal('get_cit_quarters', { year: 2026 });
  t.deepEqual(
    [
      q?.code,
      q?.details?.field,
      q?.details?.savedChoice,
      q?.details?.savedValue,
    ],
    ['VALIDATION_ERROR', 'priorYearInQ1', 'priorYearInQ1', '9000000'],
    'the field kept; the saved choice named'
  );
  t.ok(
    String(q?.message).endsWith(
      '(the owner’s saved choice on the CIT page; pass priorYearInQ1 to use another amount, "0" for none, or ask the owner to save a new one)'
    ),
    String(q?.message)
  );
  const ret = await refusal('get_cit_return', { year: 2026 });
  t.deepEqual(
    [ret?.details?.field, ret?.details?.savedChoice],
    ['priorYearInQ1', 'priorYearInQ1'],
    'the return says so too'
  );
  const passed = await refusal('get_cit_quarters', {
    year: 2026,
    priorYearInQ1: '9000000',
  });
  t.deepEqual(
    [passed?.details?.field, passed?.details?.savedChoice],
    ['priorYearInQ1', undefined],
    'passed in the call: as before'
  );
  const v = await view({ year: '2026' });
  t.deepEqual(
    [v.status, v.payload.details?.savedChoice],
    [400, 'priorYearInQ1'],
    'the view'
  );
  await saveRow('priorYearInQ1', '', '2026');
  const cleared = await run('get_cit_quarters', { year: 2026 });
  t.deepEqual(
    cleared.choices.priorYearInQ1,
    { value: null, from: 'none' },
    'cleared: none'
  );
});

test('savedOn is the company’s day (#84), not the UTC day', async (t) => {
  const r = await saveRow('rate', '17', '2026');
  const knex = await knexOf(fyo);
  // 18:30 UTC on 31 December is 01:30 on 1 January in Ho Chi Minh.
  await knex(CIT_RETURN_CHOICE)
    .where({ name: r.name })
    .update({ created: '2026-12-31T18:30:00.000Z' });
  t.equal(
    (await savedCitReturnChoices(fyo, 2026)).rate?.savedOn,
    '2027-01-01',
    'Ho Chi Minh’s day'
  );
  await knex(CIT_RETURN_CHOICE)
    .where({ name: r.name })
    .update({ created: '2026-12-31T16:59:59.000Z' });
  t.equal(
    (await savedCitReturnChoices(fyo, 2026)).rate?.savedOn,
    '2026-12-31',
    'a second before midnight there'
  );
});

closeTestFyo(fyo, __filename);
