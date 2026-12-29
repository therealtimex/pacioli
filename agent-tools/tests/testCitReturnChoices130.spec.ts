/**
 * Pacioli #130 (task set2): the CIT return's choices, saved by the owner on
 * the CIT page (POST /api/approvals/settings `citReturnChoices`) and read by
 * get_cit_return when the caller passes none.
 *
 * - saved and read back: the accounts per company, the rate and the Q1
 *   amount per year (2026's rate doesn't move 2027's); latest wins, the
 *   history kept; cleared; nothing changed records nothing; one approver
 *   action, its rows carrying its id;
 * - each refusal saves nothing; the owner only (a named approver, a viewer
 *   and the agent key are refused);
 * - nothing signed: a pending and an approved draft stay current, hashing
 *   as before; the ledger doesn't move;
 * - the same figures whether the choices come from the call or from what's
 *   saved (the core reading's pin), and an argument beats a saved one;
 * - the table is made when a company opens from a file made before it.
 *
 * Synthetic company, codes and amounts (rule 9).
 */
import fs from 'fs';
import os from 'os';
import path from 'path';
import test from 'tape';
import regionalSchemas from 'schemas/regional';
import { NewCompanyOptions, openCompanyFyo } from 'server/core';
import { makeCredential } from 'server/credentials';
import { closeTestFyo, getTestFyo } from 'tests/helpers';
import { createSubAccount } from 'models/baseModels/Account/accountCode';
import {
  CIT_RETURN_CHOICE,
  savedCitReturnChoices,
} from 'models/regionalModels/vn/citReturnChoices';
import { approvalHash, decideApproval } from '../approvals';
import { runInCompany } from '../companyContext';
import { handleApprovalsRequest } from '../approverHttp';
import { decideBatch } from '../batches';
import { invokeAgentTool } from '../invoke';
import { approvalsPostingGate } from '../postingGate';
import { setupVnTestFyo } from './vnFixture';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;
const APPROVER_TOKEN = 'test-approver-token-cit-choices-130-0123';
const AGENT_TOKEN = 'test-agent-token-cit-choices-130-0123456';
const fyo = getTestFyo({ postingGate: approvalsPostingGate });
setupVnTestFyo(fyo, __filename, { fiscalYear: 2026 });

const who = { agentId: 'cit-choices-agent', reason: 'CIT choices test' };
const owner = {
  approverId: 'Owner (synthetic)',
  approverKind: 'human',
  reason: 'the CIT page (synthetic)',
};
let seq = 0;
const k = (label: string) => `cit-ch-${label}-${++seq}`;
async function run(tool: string, input: Record<string, unknown>): Promise<Any> {
  return (await invokeAgentTool(fyo, tool, input)).result;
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
const pair = (date: string, dr: string, cr: string, amount: string) =>
  journal(date, [
    { account: dr, debit: amount },
    { account: cr, credit: amount },
  ]);
const BANK = '1121-02';

const call = (
  method: 'GET' | 'POST',
  body: Record<string, unknown> | null,
  token = APPROVER_TOKEN,
  action: 'settings' | 'actions' = 'settings'
) =>
  handleApprovalsRequest(
    {
      method,
      action,
      query: {},
      body: body ?? undefined,
      headers: { authorization: `Bearer ${token}` },
    },
    { getFyo: () => fyo }
  ).then(
    (r) => r as { status: number; payload: Any },
    (e) => ({ status: 0, payload: { error: e } })
  );
const save = (citReturnChoices: Record<string, unknown>, token?: string) =>
  call('POST', { citReturnChoices, ...owner }, token);
/** A refusal: its code, message and details, thrown or answered. */
const errOf = (r: { payload: Any }) => {
  const p = r.payload;
  if (p.error instanceof Error) return p.error as Any;
  if (p.success !== false) return null;
  return { code: p.code, message: p.error, details: p.details };
};
const rows = async () =>
  (await fyo.db.getAllRaw(CIT_RETURN_CHOICE, {
    fields: ['name', 'choice', 'year', 'value', 'actionId'],
    orderBy: 'name',
    order: 'asc',
  })) as Any[];
async function refusal(tool: string, input: Record<string, unknown>) {
  try {
    await run(tool, input);
    return null;
  } catch (e) {
    return e as Any;
  }
}
/** The answer without its `choices` block (the figures only). */
const figures = (r: Any) => {
  const { choices, ...rest } = r;
  void choices;
  return rest;
};

test('setup: tokens; a year with a fine, a related party, interest and Q1', async (t) => {
  process.env.PACIOLI_APPROVER_TOKEN = APPROVER_TOKEN;
  process.env.PACIOLI_AGENT_TOOL_TOKEN = AGENT_TOKEN;
  await fyo.doc
    .getNewDoc('Party', {
      name: 'Công ty mẹ (mẫu 130)',
      role: 'Both',
      relatedParty: 'a',
    })
    .sync();
  await createSubAccount(fyo, {
    parent: '635',
    code: '635-07',
    name: 'Lãi vay (mẫu)',
  });
  await createSubAccount(fyo, {
    parent: '515',
    code: '515-07',
    name: 'Lãi tiền gửi (mẫu)',
  });
  t.equal(
    await post([
      await pair('2026-03-10', BANK, '5113-05', '1000000000'),
      await pair('2026-05-12', '64227', BANK, '500000000'),
      await pair('2026-06-01', '811', BANK, '10000000'),
      await pair('2026-08-31', '635-07', BANK, '200000000'),
      await pair('2026-09-30', BANK, '515-07', '20000000'),
      // Q1: an earlier year's shortfall set aside and paid, then Q2's own.
      await pair('2026-02-15', '821', '3334', '5000000'),
      await pair('2026-03-20', '3334', BANK, '5000000'),
      await pair('2026-06-30', '821', '3334', '30000000'),
      await pair('2026-07-20', '3334', BANK, '30000000'),
    ]),
    9,
    'posted'
  );
});

let noneSaved: Any = null;
test('nothing saved: every choice is none; the call is as before', async (t) => {
  const r = await run('get_cit_return', { year: 2026 });
  noneSaved = r;
  t.deepEqual(
    Object.fromEntries(
      [
        'nonDeductibleAccounts',
        'interestAccounts',
        'interestIncomeAccounts',
        'rate',
        'priorYearInQ1',
      ].map((c) => [c, [r.choices[c].from, r.choices[c].value]])
    ),
    {
      nonDeductibleAccounts: ['none', null],
      interestAccounts: ['none', null],
      interestIncomeAccounts: ['none', null],
      rate: ['none', null],
      priorYearInQ1: ['none', null],
    }
  );
  t.ok(r.choices.note.startsWith('Choices passed in the call win'), 'the note');
  t.ok(
    r.issues.some((i: Any) => i.code === 'CIT_RATE_CHECK'),
    'no rate: the rate check'
  );
});

const ARGS = {
  nonDeductibleAccounts: ['811'],
  interestAccounts: ['635-07'],
  interestIncomeAccounts: ['515-07'],
  rate: '17',
  priorYearInQ1: '5000000',
};

let firstAction = '';
test('the owner saves: one action, its rows carry it; read back', async (t) => {
  const out = await save({ year: '2026', ...ARGS });
  t.equal(out.status, 200, JSON.stringify(out.payload.error?.message ?? ''));
  const req = out.payload.citReturnChoicesRequest;
  t.equal(req.changed, true);
  t.ok(/^APA-\d+$/.test(req.actionId), req.actionId);
  firstAction = req.actionId;
  t.equal(
    req.words,
    `Saved for the CIT return: non-deductible accounts 811 (they were none); interest accounts (635) 635-07 (they were none); interest-income accounts (515) 515-07 (they were none); the rate for 2026 is 17% (it was the general 20%); an earlier year’s tax booked in Q1 2026 is 5000000 đồng (it was none). Recorded as ${req.actionId}.`
  );
  const all = await rows();
  t.equal(all.length, 5, 'one row per choice');
  t.ok(
    all.every((r) => r.actionId === req.actionId),
    'every row carries the action'
  );
  t.deepEqual(
    all.map((r) => [r.choice, r.year ?? null]),
    [
      ['nonDeductibleAccounts', null],
      ['interestAccounts', null],
      ['interestIncomeAccounts', null],
      ['rate', '2026'],
      ['priorYearInQ1', '2026'],
    ],
    'the accounts per company, the rate and Q1 per year'
  );
  const actions = await call('GET', null, APPROVER_TOKEN, 'actions');
  const act = (actions.payload.actions as Any[]).find(
    (a) => a.id === req.actionId
  );
  t.deepEqual(
    [act?.action, act?.detail?.year, Object.keys(act?.detail?.changed ?? {})],
    [
      'set_cit_return_choices',
      '2026',
      [
        'nonDeductibleAccounts',
        'interestAccounts',
        'interestIncomeAccounts',
        'rate',
        'priorYearInQ1',
      ],
    ],
    'the approver action records what changed'
  );
  const saved = await savedCitReturnChoices(fyo, 2026);
  t.deepEqual(
    [
      saved.nonDeductibleAccounts?.value,
      saved.interestAccounts?.value,
      saved.interestIncomeAccounts?.value,
      saved.rate?.value,
      saved.priorYearInQ1?.value,
    ],
    [['811'], ['635-07'], ['515-07'], '17', '5000000']
  );
  const y27 = await savedCitReturnChoices(fyo, 2027);
  t.deepEqual(
    [y27.nonDeductibleAccounts?.value, y27.rate, y27.priorYearInQ1],
    [['811'], null, null],
    '2027: the company’s accounts, not 2026’s rate or Q1'
  );
  const settings = await call('GET', null);
  t.deepEqual(
    settings.payload.settings.citReturnChoices,
    {
      nonDeductibleAccounts: ['811'],
      interestAccounts: ['635-07'],
      interestIncomeAccounts: ['515-07'],
      // issue 235 round 4: the 31 December true-up, none stated.
      years: {
        '2026': { rate: '17', priorYearInQ1: '5000000', yearEndTrueUp: null },
      },
    },
    'Settings reads them (for set3’s row)'
  );
});

test('the same figures from the call and from what is saved (core reading)', async (t) => {
  const fromArgs = await run('get_cit_return', { year: 2026, ...ARGS });
  const fromSaved = await run('get_cit_return', { year: 2026 });
  t.deepEqual(
    figures(fromSaved),
    figures(fromArgs),
    'every indicator, the interest cap, issues and provisional equal'
  );
  const b4 = fromSaved.indicators.find((i: Any) => i.id === 'B4');
  const c8a = fromSaved.indicators.find((i: Any) => i.id === 'C8a');
  t.deepEqual(
    [b4.value, c8a.value, fromSaved.interestCap?.prompt],
    ['10000000.00', 17, undefined],
    'the saved choices are read: B4 the fine, 17%, the cap computed'
  );
  t.equal(
    fromSaved.issues.find((i: Any) => i.code === 'CIT_RATE_CHECK')?.stated,
    17,
    'a saved rate is a stated one'
  );
  t.deepEqual(
    [
      fromSaved.choices.rate.from,
      fromSaved.choices.rate.actionId,
      fromArgs.choices.rate.from,
    ],
    ['saved', firstAction, 'argument']
  );
  const none = await run('get_cit_return', {
    year: 2026,
    nonDeductibleAccounts: [],
    interestAccounts: [],
    interestIncomeAccounts: [],
  });
  t.deepEqual(
    [
      none.choices.nonDeductibleAccounts.from,
      none.choices.nonDeductibleAccounts.value,
      none.indicators.find((i: Any) => i.id === 'B4').value,
      none.interestCap?.prompt,
      none.choices.rate.from,
    ],
    [
      'argument',
      [],
      '0.00',
      'Tick the accounts that hold loan interest above to see the cap.',
      'saved',
    ],
    'an empty list passed is "none" for this answer, over the saved one'
  );
  const one = await run('get_cit_return', { year: 2026, rate: '15' });
  t.deepEqual(
    [
      one.choices.rate.from,
      one.indicators.find((i: Any) => i.id === 'C8a').value,
      one.choices.nonDeductibleAccounts.from,
    ],
    ['argument', 15, 'saved'],
    'an argument beats the saved one; the rest stay saved'
  );
  // verifier set2 v1 S3-1: an empty rate over a saved one is the general
  // 20%, unstated, as with nothing saved: C7/C7a and the rate check.
  const general = await run('get_cit_return', {
    year: 2026,
    rate: '',
    nonDeductibleAccounts: [],
  });
  const rateRows = (r: Any) =>
    ['C7', 'C7a', 'C8', 'C8a', 'C9'].map(
      (id) => r.indicators.find((i: Any) => i.id === id)?.value ?? null
    );
  t.deepEqual(
    [general.choices.rate.from, general.choices.rate.value],
    ['argument', ''],
    'an empty rate passed: the argument'
  );
  t.deepEqual(
    rateRows(general),
    rateRows(noneSaved),
    'an empty rate over a saved 17%: C7–C9 as with no rate'
  );
  t.ok(
    general.issues.some((i: Any) => i.code === 'CIT_RATE_CHECK'),
    'an empty rate is unstated: the rate check'
  );
  const view = await call('GET', null, APPROVER_TOKEN, 'settings');
  t.equal(view.status, 200);
});

test('nothing changed records nothing; a later save wins, the history stays; cleared', async (t) => {
  const before = (await rows()).length;
  const same = await save({
    year: '2026',
    rate: '17',
    nonDeductibleAccounts: ['811'],
  });
  t.deepEqual(
    [
      same.payload.citReturnChoicesRequest.changed,
      same.payload.citReturnChoicesRequest.actionId,
      same.payload.citReturnChoicesRequest.words,
      (await rows()).length,
    ],
    [
      false,
      null,
      'Nothing changed: these are already the saved choices.',
      before,
    ]
  );
  const later = await save({ year: '2026', rate: '15' });
  t.equal(
    later.payload.citReturnChoicesRequest.words,
    `Saved for the CIT return: the rate for 2026 is 15% (it was 17%). Recorded as ${later.payload.citReturnChoicesRequest.actionId}.`
  );
  t.equal(
    (await savedCitReturnChoices(fyo, 2026)).rate?.value,
    '15',
    'latest wins'
  );
  t.equal((await rows()).length, before + 1, 'one row more; the 17% row stays');
  const y27 = await save({ year: '2027', rate: '20' });
  t.equal(y27.status, 200);
  t.equal(
    (await savedCitReturnChoices(fyo, 2026)).rate?.value,
    '15',
    '2027’s rate leaves 2026’s'
  );
  const cleared = await save({
    year: '2026',
    rate: null,
    interestIncomeAccounts: [],
  });
  t.equal(
    cleared.payload.citReturnChoicesRequest.words,
    `Saved for the CIT return: interest-income accounts (515) none (they were 515-07); the rate for 2026 is the general 20% (it was 15%). Recorded as ${cleared.payload.citReturnChoicesRequest.actionId}.`
  );
  const now = await savedCitReturnChoices(fyo, 2026);
  t.deepEqual(
    [now.rate, now.interestIncomeAccounts, now.interestAccounts?.value],
    [null, null, ['635-07']],
    'cleared: none again; the others kept'
  );
  const r = await run('get_cit_return', { year: 2026 });
  t.deepEqual(
    [r.choices.rate.from, r.choices.interestIncomeAccounts.from],
    ['none', 'none']
  );
  // Put back the list for what follows.
  await save({ year: '2026', interestIncomeAccounts: ['515-07'], rate: '17' });
});

test('refusals: each saves nothing', async (t) => {
  const before = (await rows()).length;
  const cases: [Record<string, unknown>, string, RegExp][] = [
    [{ year: '2025', rate: '17' }, 'citReturnChoices.year', /2026 or later/],
    [{ year: '26', rate: '17' }, 'citReturnChoices.year', /YYYY/],
    [
      { year: '2026', rate: '0' },
      'citReturnChoices.rate',
      /above 0 and at most 50/,
    ],
    [{ year: '2026', rate: '51' }, 'citReturnChoices.rate', /at most 50/],
    [
      { year: '2026', priorYearInQ1: '-5' },
      'citReturnChoices.priorYearInQ1',
      /an amount of 0 or more/,
    ],
    [
      { year: '2026', nonDeductibleAccounts: ['811', '8219'] },
      'citReturnChoices.nonDeductibleAccounts[1]',
      /821, the corporate income tax expense/,
    ],
    [
      { year: '2026', nonDeductibleAccounts: ['9999'] },
      'citReturnChoices.nonDeductibleAccounts[0]',
      /no account 9999/,
    ],
    [
      { year: '2026', nonDeductibleAccounts: ['5113-05'] },
      'citReturnChoices.nonDeductibleAccounts[0]',
      /not an expense account/,
    ],
    [
      { year: '2026', interestAccounts: ['811'] },
      'citReturnChoices.interestAccounts[0]',
      /isn't under .*635/,
    ],
    [
      { year: '2026', interestIncomeAccounts: ['635-07'] },
      'citReturnChoices.interestIncomeAccounts[0]',
      /isn't under .*515/,
    ],
    // One good and one bad in the same save: the good isn't kept either.
    [
      { year: '2026', rate: '10', interestAccounts: ['811'] },
      'citReturnChoices.interestAccounts[0]',
      /isn't under/,
    ],
  ];
  for (const [input, field, words] of cases) {
    const r = await save(input);
    const e = errOf(r);
    t.deepEqual(
      [
        e?.details?.field,
        words.test(e?.message ?? ''),
        /Nothing was saved\.$/.test(e?.message ?? ''),
      ],
      [field, true, true],
      `${JSON.stringify(input)}: ${e?.message}`
    );
  }
  t.equal((await rows()).length, before, 'no row written');
  t.equal((await savedCitReturnChoices(fyo, 2026)).rate?.value, '17', 'kept');
});

test('the owner only: a named approver, a viewer and the agent key are refused', async (t) => {
  const people: Record<string, string> = {};
  for (const [kind, fullName] of [
    ['approver', 'Kế toán trưởng (mẫu)'],
    ['viewer', 'Thành viên HĐQT (mẫu)'],
  ] as const) {
    const made = await makeCredential(fyo, { kind, fullName }, {
      approverId: owner.approverId,
      approverKind: 'human',
      reason: owner.reason,
    } as never);
    people[kind] = made.token;
  }
  const before = (await rows()).length;
  const got: unknown[] = [];
  const company = {
    id: 'main',
    fyo: () => fyo,
    approverToken: () => APPROVER_TOKEN,
    agentToken: () => AGENT_TOKEN,
  };
  for (const token of [people.approver, people.viewer, AGENT_TOKEN]) {
    const r = await runInCompany(company, () =>
      save({ year: '2026', rate: '10' }, token)
    );
    got.push(errOf(r)?.code ?? r.status);
  }
  t.deepEqual(got, ['OWNER_ONLY', 'VIEWER_NOT_ALLOWED', 'FORBIDDEN']);
  t.equal((await rows()).length, before, 'nothing saved');
});

test('nothing signed: approvals stay current, drafts hash the same, the ledger doesn’t move', async (t) => {
  const pending = await pair('2026-11-01', '64227', BANK, '1000000');
  const approved = await pair('2026-11-02', '64227', BANK, '2000000');
  const reqP = await run('request_approval', {
    idempotencyKey: k('rp'),
    ...who,
    ...pending,
  });
  const reqA = await run('request_approval', {
    idempotencyKey: k('ra'),
    ...who,
    ...approved,
  });
  await decideApproval(
    fyo,
    reqA.approval.id,
    {
      decision: 'approve',
      approverId: 'human-1',
      approverKind: 'human',
      reason: 'checked',
    },
    APPROVER_TOKEN
  );
  const hash = async (n: string) =>
    approvalHash(await fyo.doc.getDoc('JournalEntry', n), 'submit');
  const before = {
    p: await hash(pending.name),
    a: await hash(approved.name),
    ledger: await fyo.db.count('AccountingLedgerEntry'),
  };
  const out = await save({
    year: '2026',
    rate: '20',
    nonDeductibleAccounts: ['811', '64227'],
  });
  t.equal(out.payload.citReturnChoicesRequest.changed, true, 'saved');
  const shownP = await run('get_approval', { id: reqP.approval.id });
  const shownA = await run('get_approval', { id: reqA.approval.id });
  t.deepEqual(
    [
      [shownP.current, shownP.effectiveStatus],
      [shownA.current, shownA.effectiveStatus],
      await hash(pending.name),
      await hash(approved.name),
      await fyo.db.count('AccountingLedgerEntry'),
    ],
    [[true, 'pending'], [true, 'approved'], before.p, before.a, before.ledger],
    'both approvals current, the drafts hash as before, no ledger row'
  );
  const posted = await run('submit_document', {
    idempotencyKey: k('sd'),
    ...who,
    ...approved,
  });
  t.ok(posted, 'the approved draft still posts');
});

test('a saved code the read refuses: the refusal says it is the saved choice, and the way out', async (t) => {
  // An account saved, then gone from the chart (written straight to the
  // table: the save itself refuses an unknown code).
  const stale = async (choice: string, value: string) =>
    fyo.doc
      .getNewDoc(CIT_RETURN_CHOICE, {
        choice,
        value,
        approverId: 'Owner (synthetic)',
        reason: 'a code since gone (synthetic)',
      })
      .sync();
  await stale('nonDeductibleAccounts', '8119');
  const saved = await refusal('get_cit_return', { year: 2026 });
  t.deepEqual(
    [saved?.code, saved?.details?.field, saved?.details?.savedChoice],
    ['NOT_FOUND', 'nonDeductibleAccounts[0]', 'nonDeductibleAccounts'],
    'the code and field kept; the list named'
  );
  t.equal(
    saved?.message,
    "nonDeductibleAccounts[0]: no account 8119 in this company's chart (the owner’s saved choice on the CIT page; pass nonDeductibleAccounts to use another list, or ask the owner to save a new one)"
  );
  const passed = await refusal('get_cit_return', {
    year: 2026,
    nonDeductibleAccounts: ['8119'],
  });
  t.deepEqual(
    [passed?.message, passed?.details?.savedChoice],
    [
      "nonDeductibleAccounts[0]: no account 8119 in this company's chart",
      undefined,
    ],
    'passed in the call: as before'
  );
  await stale('nonDeductibleAccounts', '811');
  await stale('interestAccounts', '6359');
  const interest = await refusal('get_cit_return', { year: 2026 });
  t.deepEqual(
    [interest?.details?.field, interest?.details?.savedChoice],
    ['interestAccounts[0]', 'interestAccounts'],
    'the interest cap’s saved list too'
  );
  t.ok(
    String(interest?.message).endsWith(
      '(the owner’s saved choice on the CIT page; pass interestAccounts to use another list, or ask the owner to save a new one)'
    ),
    String(interest?.message)
  );
  await stale('interestAccounts', '635-07');
  t.ok(await run('get_cit_return', { year: 2026 }), 'saved again: read');
});

test('a Vietnamese file made before the table: opening makes it, nothing else moves', async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pacioli-set2-'));
  const file = path.join(dir, 'before-130.db');
  const company = {
    companyName: 'Công ty Mẫu 130 (synthetic)',
    bankName: 'Synthetic Bank',
    country: 'Vietnam',
    fiscalYearStart: '2026-01-01',
    fiscalYearEnd: '2026-12-31',
  } as NewCompanyOptions;
  const vn = (regionalSchemas as unknown as Record<string, { name: string }[]>)
    .vn;
  const kept = [...vn];
  vn.splice(0, vn.length, ...kept.filter((x) => x.name !== CIT_RETURN_CHOICE));
  let accounts = 0;
  try {
    const made = await openCompanyFyo(file, company);
    t.notOk(made.schemaMap[CIT_RETURN_CHOICE], 'made without the schema');
    t.deepEqual(
      await savedCitReturnChoices(made, 2026),
      {
        nonDeductibleAccounts: null,
        interestAccounts: null,
        interestIncomeAccounts: null,
        rate: null,
        priorYearInQ1: null,
        yearEndTrueUp: null,
      },
      'read without the table: nothing saved'
    );
    accounts = await made.db.count('Account');
    await made.close();
  } finally {
    vn.splice(0, vn.length, ...kept);
  }
  const again = await openCompanyFyo(file);
  try {
    t.ok(again.schemaMap[CIT_RETURN_CHOICE], 'reopened: the schema is there');
    t.deepEqual(
      [
        await again.db.count(CIT_RETURN_CHOICE),
        await again.db.count('Account'),
      ],
      [0, accounts],
      'the table made, empty; the chart unchanged'
    );
  } finally {
    await again.close();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('sweep 12-19 (Q439 FU 7, Q617 FU 2): a POST with no setting names every one, landlordYear and invoiceNowLegacyIdentity too', async (t) => {
  const e = errOf(await call('POST', { ...owner }));
  t.equal(e?.code, 'VALIDATION_ERROR', 'refused as before');
  const named = String(e?.message)
    .replace(/^Give /, '')
    .split(/, | or /);
  t.ok(
    named.includes('landlordYear') &&
      named.includes('invoiceNowLegacyIdentity') &&
      named.includes('citReturnChoices') &&
      named.includes('cooperativeRevenueChoice') &&
      named.includes('distributionEntry') &&
      named.includes('withdrawDistributionEntry') &&
      named.includes('cooperativePurposes') &&
      named.includes('withdrawCooperativePurpose') &&
      named.includes('memberAgreement') &&
      named.includes('noMemberAgreement') &&
      named.includes('withdrawMemberAgreement') &&
      named.includes('cooperativeYear') &&
      named.includes('withdrawCooperativeYear') &&
      named.includes('covenants') &&
      named.includes('requireSecondApprover') &&
      named.includes('addEquityGroup') &&
      named.includes('taxFilingFrequency') &&
      named.includes('tellOwner') &&
      named.includes('vatCutExtensions') &&
      named.includes('goodsPricedApart') &&
      named.includes('vatCarLimit') &&
      named.includes('vatFiled') &&
      named.includes('vatAnswered') &&
      named.includes('vatLines') &&
      named.includes('vatNumbers') &&
      named.includes('companyTaxCode') &&
      named.includes('companyContact'),
    'every setting named'
  );
  t.notOk(
    named.some((f) =>
      ['approverId', 'approverKind', 'reason', 'organizationTypeFrom'].includes(
        f
      )
    ),
    'not who, why, or a type change’s day'
  );
  t.equal(
    named.length,
    71,
    'the 71 settings, including the VAT method and the seven for how a cooperative’s income is split'
  );
});

closeTestFyo(fyo, __filename);
