/**
 * Issue 277, part 1b: the owner enters what the returns of the five years
 * before showed, and the CIT return takes off what the law asks. The figures
 * are worked out by hand (the team's paper 277, CASES-1b).
 */
import test from 'tape';
import { makeCredential } from 'server/credentials';
import { closeTestFyo, getTestFyo } from 'tests/helpers';
import { CIT_RETURN_CHOICE } from 'models/regionalModels/vn/citReturnChoices';
import { runInCompany } from '../companyContext';
import { handleApprovalsRequest } from '../approverHttp';
import { decideBatch } from '../batches';
import { invokeAgentTool } from '../invoke';
import { approvalsPostingGate } from '../postingGate';
import { setupVnTestFyo } from './vnFixture';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;
const APPROVER_TOKEN = 'test-approver-token-earlier-277-0123456';
const AGENT_TOKEN = 'test-agent-token-earlier-277-01234567';
const fyo = getTestFyo({ postingGate: approvalsPostingGate });
setupVnTestFyo(fyo, __filename, { fiscalYear: 2026 });

const who = { agentId: 'earlier-returns-agent', reason: 'CIT choices test' };
const owner = {
  approverId: 'Owner (synthetic)',
  approverKind: 'human',
  reason: 'the CIT page (synthetic)',
};
let seq = 0;
const k = (label: string) => `earlier-${label}-${++seq}`;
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

const M = (v: number) => String(v * 1_000_000);
const NO = [
  'realEstate',
  'incentive',
  'abroad',
  'reorganised',
  'otherPeriod',
  'exemptIncome',
].map((question) => ({ question, answer: 'no' }));
const filed = (year: string, c1: number, took: [string, number][] = []) => ({
  year,
  filed: 'filed',
  c1: M(c1),
  c2: '0',
  took: took.map(([of, v]) => ({ of, amount: M(v) })),
});
/** Losses of 30, 50 and 40 million; a year not named was filed with 0. */
const FIRST = {
  returns: [
    filed('2021', -30),
    filed('2022', 0),
    filed('2023', -50),
    filed('2024', 0),
    filed('2025', -40),
  ],
  answers: NO,
};
const save = (
  earlierReturns: unknown,
  who: Record<string, unknown> = owner,
  token?: string
) =>
  call(
    'POST',
    { citReturnChoices: { year: '2026', earlierReturns }, ...who },
    token
  );
const errOf = (r: { payload: Any }) => {
  const p = r.payload;
  if (p.error instanceof Error) return p.error as Any;
  if (p.success !== false) return null;
  return { code: p.code, message: p.error, details: p.details };
};
const rows = async () =>
  (await fyo.db.getAllRaw(CIT_RETURN_CHOICE, {
    fields: ['name', 'choice', 'year', 'value'],
  })) as Any[];
const ret = async (year = 2026) => run('get_cit_return', { year });
const ind = (r: Any): Record<string, string> =>
  Object.fromEntries(r.indicators.map((i: Any) => [i.id, i.value]));
const codes = (r: Any) => r.issues.map((i: Any) => i.code) as string[];

let before: Any = null;
test('setup: a profit of 60 million, and nothing entered', async (t) => {
  process.env.PACIOLI_APPROVER_TOKEN = APPROVER_TOKEN;
  process.env.PACIOLI_AGENT_TOOL_TOKEN = AGENT_TOKEN;
  await post([
    await pair('2025-06-10', BANK, '5113-05', M(2000)),
    await pair('2025-06-11', '64227', BANK, M(2040)),
    await pair('2026-03-10', BANK, '5113-05', M(1000)),
    await pair('2026-05-12', '64227', BANK, M(940)),
  ]);
  before = await ret();
  const v = ind(before);
  t.deepEqual(
    [v.C1, v.C3a, v.C4, v.E1, before.earlierReturns],
    [`${M(60)}.00`, undefined, `${M(60)}.00`, `${M(12)}.00`, undefined]
  );
  t.ok(codes(before).includes('CIT_EARLIER_LOSSES'), 'the books show a loss');
  t.ok(before.notFilled.some((n: Any) => n.id === 'C3'));
  t.ok(before.appendices.some((a: Any) => a.form.startsWith('03-2/')));
});

test('only the owner enters it', async (t) => {
  const delegate = errOf(
    await save(FIRST, { ...owner, approverKind: 'delegate' })
  );
  t.equal(delegate?.code, 'OWNER_ONLY', delegate?.message);
  t.ok(errOf(await save(FIRST, owner, AGENT_TOKEN)), 'not with the agent key');
  for (const key of ['earlierReturns', 'earlierLosses']) {
    let refused: Any = null;
    try {
      await run('get_cit_return', { year: 2026, [key]: FIRST });
    } catch (e) {
      refused = e;
    }
    t.ok(refused, `an agent can't pass ${key} in its call`);
  }
  // Other people of the company, each with a key of their own.
  const company = {
    id: 'main',
    fyo: () => fyo,
    approverToken: () => APPROVER_TOKEN,
    agentToken: () => AGENT_TOKEN,
  };
  for (const [kind, code] of [
    ['approver', 'OWNER_ONLY'],
    ['viewer', 'VIEWER_NOT_ALLOWED'],
  ] as const) {
    const { token } = await makeCredential(
      fyo,
      { kind, fullName: `Sample ${kind}` },
      owner as never
    );
    const r = await runInCompany(company, () => save(FIRST, owner, token));
    t.equal(errOf(r)?.code, code, `not a named ${kind}`);
  }
  t.equal((await rows()).length, 0, 'nothing saved');
  t.deepEqual(await ret(), before, 'and nothing changed');
});

test('entered: C3a, C4, the tax and the lines of 03-2', async (t) => {
  const out = await save(FIRST);
  t.equal(errOf(out), null, errOf(out)?.message);
  const r = await ret();
  const v = ind(r);
  t.deepEqual(
    [v.C1, v.C3, v.C3a, v.C4, v.C6, v.C7, v.C9, v.E1, v.I1],
    [M(60), M(60), M(60), 0, 0, 0, 0, 0, 0].map((x) => `${x}.00`)
  );
  t.deepEqual(
    r.earlierReturns.lines.map((l: Any) => [
      l.year,
      l.loss,
      l.before,
      l.now,
      l.left,
      l.lastYear,
    ]),
    [
      [2021, `${M(30)}.00`, '0.00', `${M(30)}.00`, '0.00', 2026],
      [2023, `${M(50)}.00`, '0.00', `${M(30)}.00`, `${M(20)}.00`, 2028],
      [2025, `${M(40)}.00`, '0.00', '0.00', `${M(40)}.00`, 2030],
    ]
  );
  t.deepEqual(
    [r.earlierReturns.taken, r.earlierReturns.savedBy, r.earlierReturns.stops],
    [`${M(60)}.00`, owner.approverId, []]
  );
  t.notOk(codes(r).includes('CIT_EARLIER_LOSSES'), 'no longer "none of it"');
  t.notOk(r.notFilled.some((n: Any) => n.id === 'C3'));
  t.notOk(r.appendices.some((a: Any) => a.form.startsWith('03-2/')));
  t.deepEqual(
    r.indicators.filter(
      (i: Any) => !/^(C3a?|C4|C6|C7|C9|C17|E1?|H1?|I1?)$/.test(i.id)
    ),
    before.indicators.filter(
      (i: Any) => !/^(C4|C6|C7|C9|C17|E1?|H1?|I1?)$/.test(i.id)
    ),
    'the lines before and beside it stay'
  );
  const [row] = await rows();
  t.deepEqual([row.choice, row.year], ['earlierReturns', '2026']);
  await save({
    returns: [...FIRST.returns].reverse(),
    answers: [...NO].reverse(),
  });
  t.equal((await rows()).length, 1, 'the same entry again adds nothing');
});

test('the rate comes after the losses', async (t) => {
  await call('POST', {
    citReturnChoices: { year: '2026', rate: '15' },
    ...owner,
  });
  const small = {
    ...FIRST,
    returns: [
      ...FIRST.returns.slice(0, 2),
      filed('2023', 0),
      filed('2024', 0),
      filed('2025', -10),
    ],
  };
  await save(small);
  const at15 = ind(await ret());
  t.deepEqual(
    [at15.C3a, at15.C4, at15.E1],
    [M(40), M(20), M(3)].map((x) => `${x}.00`)
  );
  await call('POST', {
    citReturnChoices: { year: '2026', rate: null },
    ...owner,
  });
  const at20 = ind(await ret());
  t.deepEqual(
    [at20.C3a, at20.C4, at20.E1],
    [M(40), M(20), M(4)].map((x) => `${x}.00`)
  );
});

test('a gap is saved as filed, and then nothing is taken off', async (t) => {
  const gap = {
    ...FIRST,
    returns: FIRST.returns.map((r) =>
      r.year === '2024' ? filed('2024', 20) : r
    ),
  };
  t.equal(errOf(await save(gap)), null, 'saved');
  const r = await ret();
  t.deepEqual(r.indicators, before.indicators, 'every figure as without it');
  t.deepEqual(r.earlierReturns.stops, [
    { why: 'tookLess', year: 2024, amount: `${M(20)}.00` },
  ]);
  t.deepEqual([r.earlierReturns.taken, r.earlierReturns.lines], [null, []]);
  const said = r.issues.find(
    (i: Any) => i.code === 'CIT_EARLIER_LOSSES_NOT_TAKEN'
  );
  t.ok(
    said.message.includes('Your 2024 return could have taken off'),
    said.message
  );
  t.ok(
    r.notFilled.some((n: Any) => n.id === 'C3'),
    'C3 stays the accountant’s'
  );
  const corrected = {
    ...FIRST,
    returns: FIRST.returns.map((r) =>
      r.year === '2024' ? filed('2024', 20, [['2021', 20]]) : r
    ),
  };
  await save(corrected);
  t.deepEqual(
    (await ret()).earlierReturns.lines.map((l: Any) => l.now),
    [M(10), M(50), 0].map((x) => `${x}.00`),
    'the figures after the correction'
  );
});

test('no loss entered, though the books show one: that is still said', async (t) => {
  await save({
    ...FIRST,
    returns: FIRST.returns.map((r) => filed(r.year, 0)),
  });
  const r = await ret();
  t.deepEqual([ind(r).C3a, ind(r).E1], ['0.00', `${M(12)}.00`]);
  t.ok(codes(r).includes('CIT_EARLIER_LOSSES'));
  const ifExempt = (x: Any) =>
    x.issues
      .find((i: Any) => i.code === 'CIT_EARLIER_LOSSES')
      .message.includes('If this year is exempt from the tax');
  t.ok(ifExempt(before), 'before: what an exempt year would mean');
  t.notOk(ifExempt(r), 'not once the owner has said that it isn’t exempt');
  await save({
    returns: FIRST.returns.map((x) => filed(x.year, 0)),
    answers: NO.map((x) =>
      x.question === 'exemptIncome' ? { ...x, answer: 'unknown' } : x
    ),
  });
  const open = (await ret()).issues.filter((i: Any) =>
    i.code.startsWith('CIT_EARLIER_LOSSES')
  );
  t.deepEqual(
    open.map((i: Any) => [i.code, i.reasons]),
    [['CIT_EARLIER_LOSSES_NOT_TAKEN', ['question']]],
    'they don’t know: then that is the reason that nothing is taken off'
  );
});

test('refused: what isn’t a year, an amount or a question', async (t) => {
  const n = (await rows()).length;
  const one = (r: Any, answers: Any = NO) => ({ returns: [r], answers });
  const cases: [unknown, string][] = [
    [one(filed('2020', -5)), 'returns[0].year'],
    [one(filed('2026', -5)), 'returns[0].year'],
    [
      { returns: [filed('2021', 0), filed('2021', 0)], answers: NO },
      'returns[1].year',
    ],
    [one({ year: '2021', filed: 'filed' }), 'returns[0].c1'],
    [one({ ...filed('2021', 0), c1: 'many' }), 'returns[0].c1'],
    [one({ ...filed('2021', 0), c1: '0.5' }), 'returns[0].c1'],
    [one({ ...filed('2021', 0), c2: '-1' }), 'returns[0].c2'],
    [one(filed('2022', 5, [['2022', 5]])), 'returns[0].took[0].of'],
    [
      one(
        filed('2022', 5, [
          ['2021', 1],
          ['2021', 1],
        ])
      ),
      'returns[0].took[1].of',
    ],
    [one(filed('2022', 5, [['2021', -1]])), 'returns[0].took[0].amount'],
    [
      one(filed('2021', 0), [{ question: 'other', answer: 'no' }]),
      'answers[0].question',
    ],
    [one(filed('2021', 0), [NO[0], NO[0]]), 'answers[1].question'],
  ];
  for (const [entry, field] of cases) {
    const e = errOf(await save(entry));
    t.equal(
      e?.details?.field,
      `citReturnChoices.earlierReturns.${field}`,
      e?.message
    );
  }
  t.equal((await rows()).length, n, 'nothing saved');
});

test('a loss this year, another year, and a cleared entry', async (t) => {
  await save(FIRST);
  t.equal((await ret(2027)).earlierReturns, undefined, '2027 has none');
  await post([await pair('2026-09-10', '64227', BANK, M(100))]);
  const loss = await ret();
  t.deepEqual(
    [ind(loss).C3a, ind(loss).C4, loss.earlierReturns.taken],
    [undefined, '0.00', null],
    'nothing to take off'
  );
  t.deepEqual(loss.earlierReturns.stops, [], 'and no reason needed');
  await post([await pair('2026-10-10', BANK, '5113-05', M(100))]);
  const n = (await rows()).length;
  await save(null);
  t.equal((await rows()).length, n + 1, 'cleared by a row of its own');
  t.deepEqual(ind(await ret()), ind(before), 'as before any entry');
  const s = (await call('GET', null)).payload.settings;
  t.deepEqual(
    Object.keys(s.citReturnChoices.years),
    ['2026'],
    'the settings row lists the years with a rate only'
  );
});

closeTestFyo(fyo, __filename);
