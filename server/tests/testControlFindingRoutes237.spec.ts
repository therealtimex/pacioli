/**
 * Issue 237 round 3 (spec 04 §4.9, §4.11; check 7): a control finding's
 * answer and the period's sign-off, over HTTP on a running server, for
 * each kind of sign-in.
 *
 * The owner's key and a named approver can answer and sign off (a named
 * approver in their sign-in's name, its credential recorded); a viewer, a
 * cashier, the agent's key and no key can't, and leave nothing behind.
 * (testControlFindings237Answers pins the rules themselves, calling the
 * handler directly: it couldn't see a missing route.)
 *
 * A synthetic US company; all names and figures are made up (rule 9).
 */
import fs from 'fs';
import os from 'os';
import path from 'path';
import { RunningServer, startServer } from 'server/app';
import test from 'tape';
import { pinClock } from 'tests/pinClock';

pinClock('2026-12-16T10:00:00-08:00');

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pacioli-control-answer-'));
const dbPath = path.join(dir, 'pacioli.books.db');
const OWNER_KEY = 'control-answer-approver-key-QRSTUVWXYZqrstuvwxyz01';
const AGENT = 'control-answer-agent-token-QRSTUVWXYZqrstuvwxyz0123';
const ANSWER = '/api/approvals/control-finding-answer';
const SIGN_OFF = '/api/approvals/control-signoff';
const NOVEMBER = { fromDate: '2026-11-01', toDate: '2026-11-30' };
const saved = {
  approver: process.env.PACIOLI_APPROVER_TOKEN,
  agent: process.env.PACIOLI_AGENT_TOOL_TOKEN,
  claim: process.env.PACIOLI_SETUP_CLAIM_FILE,
};
const signIn = { approver: '', viewer: '', cashier: '' };
const APPROVER = 'Rae Reviewer';
let running: RunningServer | undefined;
let seq = 0;

type Reply = { status: number; json: Any };
async function call(
  method: string,
  p: string,
  token: string | null,
  body?: unknown
): Promise<Reply> {
  const res = await fetch(`${running!.url}${p}`, {
    method,
    headers: {
      ...(token ? { authorization: `Bearer ${token}` } : {}),
      ...(body !== undefined ? { 'content-type': 'application/json' } : {}),
    },
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  let json: Any = {};
  try {
    json = text ? JSON.parse(text) : {};
  } catch {
    // not JSON
  }
  return { status: res.status, json };
}
async function ok(method: string, p: string, token: string, body?: unknown) {
  const r = await call(method, p, token, body);
  if (r.status >= 300)
    throw new Error(`${method} ${p}: ${r.status} ${JSON.stringify(r.json)}`);
  return r.json;
}
const tool = async (name: string, input: Any) =>
  (
    await ok('POST', `/api/agent-tools/${name}`, AGENT, {
      idempotencyKey: `control-answer-route-${++seq}`,
      agentId: 'agent',
      reason: 'control answer route test',
      ...input,
    })
  ).result as Any;
const owner = {
  approverId: 'Olu Owner',
  approverKind: 'human',
  reason: 'test',
};
const log = async () =>
  (
    await ok('POST', '/api/agent-tools/get_control_findings', AGENT, {
      ...NOVEMBER,
      status: 'all',
    })
  ).result as Any;
let fingerprint = '';

test('setup: a US company, one manual entry with nothing attached, the sign-ins', async (t) => {
  process.env.PACIOLI_APPROVER_TOKEN = OWNER_KEY;
  process.env.PACIOLI_AGENT_TOOL_TOKEN = AGENT;
  delete process.env.PACIOLI_SETUP_CLAIM_FILE;
  running = await startServer({
    port: 0,
    dbPath,
    newCompany: {
      companyName: 'Route Answers Co',
      country: 'United States',
      fiscalYearStart: '2026-01-01',
    },
  });
  const draft = await tool('create_draft_journal_entry', {
    date: '2026-11-20',
    userRemark: 'cash paid for supplies, receipt to follow',
    lines: [
      { account: 'Cost of Goods Sold', debit: '480.00' },
      { account: 'Cash', credit: '480.00' },
    ],
  });
  const { batch } = await tool('request_batch_approval', {
    documents: [{ schemaName: 'JournalEntry', name: draft.name }],
  });
  await ok('POST', `/api/approvals/${batch.id}/decide`, OWNER_KEY, {
    ...owner,
    decision: 'approve',
  });
  await tool('submit_batch', { batchId: batch.id });
  for (const [kind, fullName] of [
    ['approver', APPROVER],
    ['viewer', 'Vic Viewer'],
  ] as const)
    signIn[kind] = (
      await ok('POST', '/api/approvals/credentials', OWNER_KEY, {
        ...owner,
        kind,
        fullName,
      })
    ).token;
  signIn.cashier = (
    await ok('POST', '/api/till/cashiers', OWNER_KEY, {
      ...owner,
      fullName: 'Cas Cashier',
    })
  ).token;
  const out = await log();
  fingerprint = out.findings[0]?.fingerprint;
  t.deepEqual(
    [out.findings.map((f: Any) => [f.rule, f.status]), out.signOffs],
    [[['UNSUPPORTED_MANUAL_JE', 'open']], []],
    'one open finding, no sign-off'
  );
});

test('a viewer, a cashier, the agent key and no key can’t answer or sign off', async (t) => {
  const { digest } = await log();
  for (const [who, token, status] of [
    ['viewer', signIn.viewer, 403],
    ['cashier', signIn.cashier, 403],
    ['agent key', AGENT, 403],
    ['no key', null, 401],
  ] as const) {
    const a = await call('POST', ANSWER, token, {
      ...NOVEMBER,
      fingerprint,
      answer: 'dismissed',
      category: 'supportElsewhere',
      note: 'the receipt is in the shoebox',
      approverId: 'Olu Owner',
      approverKind: 'human',
    });
    const s = await call('POST', SIGN_OFF, token, {
      ...NOVEMBER,
      note: 'November reviewed',
      digest,
      approverId: 'Olu Owner',
      approverKind: 'human',
    });
    t.deepEqual(
      [a.status, s.status],
      [status, status],
      `${who}: ${status} on both (${JSON.stringify(a.json.code)})`
    );
  }
  const out = await log();
  t.deepEqual(
    [out.findings[0].status, out.findings[0].answers, out.signOffs],
    ['open', [], []],
    'nothing was saved'
  );
});

test('a named approver’s sign-in is never a Delegate; no route below either write', async (t) => {
  const { digest } = await log();
  const s = await call('POST', SIGN_OFF, signIn.approver, {
    ...NOVEMBER,
    note: 'November reviewed',
    digest,
    approverKind: 'delegate',
  });
  t.deepEqual(
    [s.status, s.json.code, s.json.details?.field],
    [400, 'VALIDATION_ERROR', 'approverKind'],
    'a sign-off as a Delegate on a named approver’s sign-in: the sign-in decides as a Human'
  );
  // The server routes POST /api/approvals/:id/decide to the handler.
  for (const p of [`${ANSWER}/decide`, `${SIGN_OFF}/decide`]) {
    const r = await call('POST', p, OWNER_KEY, {
      ...NOVEMBER,
      note: 'November reviewed',
      digest,
      approverId: 'Olu Owner',
      approverKind: 'human',
    });
    t.deepEqual([r.status, r.json.code], [404, 'NOT_FOUND'], `${p}: not found`);
  }
  const out = await log();
  t.deepEqual(
    [out.findings[0].answers, out.signOffs],
    [[], []],
    'nothing was saved'
  );
});

test('a named approver answers in their sign-in’s name; the owner signs off; the agent reads both', async (t) => {
  const other = await call('POST', ANSWER, signIn.approver, {
    ...NOVEMBER,
    fingerprint,
    answer: 'dismissed',
    category: 'supportElsewhere',
    note: 'the receipt is in the shoebox',
    approverId: 'Olu Owner',
  });
  t.deepEqual(
    [other.status, other.json.code],
    [400, 'VALIDATION_ERROR'],
    'not in somebody else’s name'
  );
  const named = await call('POST', ANSWER, signIn.approver, {
    ...NOVEMBER,
    fingerprint,
    answer: 'dismissed',
    category: 'supportElsewhere',
    note: 'the receipt is in the shoebox',
  });
  t.equal(named.status, 200, `answered (${JSON.stringify(named.json)})`);
  const a = named.json.answer;
  t.deepEqual(
    [
      a.answeredBy,
      a.approverKind,
      a.credential.startsWith('APC'),
      a.samePerson,
    ],
    [APPROVER, 'human', true, false],
    'in their name, their credential recorded; Olu approved the entry, not Rae'
  );
  const { digest } = await log();
  const signed = await call('POST', SIGN_OFF, OWNER_KEY, {
    ...NOVEMBER,
    note: 'November reviewed, receipt found',
    digest,
    approverId: 'Olu Owner',
    approverKind: 'human',
  });
  t.deepEqual(
    [signed.status, signed.json.signOff?.credential],
    [200, 'owner'],
    'the owner signs off'
  );
  const out = await log();
  t.deepEqual(
    [
      out.findings[0].status,
      out.findings[0].answers.map((x: Any) => x.answeredBy),
      out.signOffs.map((x: Any) => [x.signedBy, x.changedSince]),
    ],
    ['dismissed', [APPROVER], [['Olu Owner', false]]],
    'the agent reads the answer and the sign-off'
  );
});

test('the findings page’s view: the owner, a named approver and a viewer read it; the agent key and no key don’t', async (t) => {
  const p = `/api/view/control-findings?from=${NOVEMBER.fromDate}&to=${NOVEMBER.toDate}`;
  const seen = [];
  for (const token of [
    OWNER_KEY,
    signIn.approver,
    signIn.viewer,
    AGENT,
    null,
  ]) {
    const r = await call('GET', p, token);
    seen.push(r.status);
  }
  t.deepEqual(
    seen,
    [200, 200, 200, 403, 401],
    'owner, approver, viewer 200; agent 403; none 401'
  );
  const page = (await ok('GET', p, signIn.viewer)).controlFindings;
  const agent = await log();
  t.deepEqual(
    [
      page.digest,
      page.findings.map((f: Any) => f.status),
      page.signOffs.length,
    ],
    [
      agent.digest,
      agent.findings.map((f: Any) => f.status),
      agent.signOffs.length,
    ],
    'the viewer reads what the agent reads: all statuses, the answers and sign-offs'
  );
  const back = await call(
    'GET',
    `/api/view/control-findings?from=${NOVEMBER.toDate}&to=${NOVEMBER.fromDate}`,
    OWNER_KEY
  );
  t.equal(back.status, 400, 'to before from: refused');
  t.end();
});

test('verifier 237 r3a S2-1: the owner key answers and signs off in its own person’s name only, and is the same person by its key', async (t) => {
  // The owner key approved the entry (setup). Before the owner's name is
  // set any name is taken, but the key is still the approver.
  const anyName = await call('POST', ANSWER, OWNER_KEY, {
    ...NOVEMBER,
    fingerprint,
    answer: 'undone',
    note: 'taking the dismissal back for now',
    approverId: 'Somebody Else',
    approverKind: 'human',
  });
  t.deepEqual(
    [
      anyName.status,
      anyName.json.answer?.samePerson,
      anyName.json.answer?.samePersonAs,
    ],
    [200, true, ['approver']],
    'no owner name yet: any name, but the key that approved is the approver'
  );
  await ok('POST', '/api/approvals/settings', OWNER_KEY, {
    ...owner,
    ownerApproverName: 'Olu Owner',
  });
  const before = (await log()).findings[0].answers.length;
  const { digest } = await log();
  const asOthers = [
    await call('POST', ANSWER, OWNER_KEY, {
      ...NOVEMBER,
      fingerprint,
      answer: 'dismissed',
      category: 'supportElsewhere',
      note: 'the receipt is in the shoebox',
      approverId: APPROVER,
      approverKind: 'human',
    }),
    await call('POST', ANSWER, OWNER_KEY, {
      ...NOVEMBER,
      fingerprint,
      answer: 'undone',
      note: 'taking the dismissal back for now',
      approverId: 'Somebody Else',
      approverKind: 'human',
    }),
    await call('POST', SIGN_OFF, OWNER_KEY, {
      ...NOVEMBER,
      note: 'November reviewed, receipt found',
      digest,
      approverId: APPROVER,
      approverKind: 'human',
    }),
  ];
  t.deepEqual(
    asOthers.map((r) => [r.status, r.json.code]),
    [
      [403, 'APPROVER_NAME_MISMATCH'],
      [403, 'APPROVER_NAME_MISMATCH'],
      [403, 'APPROVER_NAME_MISMATCH'],
    ],
    'as Rae Reviewer, as Somebody Else, signing off as Rae: refused'
  );
  t.deepEqual(
    [(await log()).findings[0].answers.length, (await log()).signOffs.length],
    [before, 1],
    'nothing recorded'
  );
  const own = await call('POST', ANSWER, OWNER_KEY, {
    ...NOVEMBER,
    fingerprint,
    answer: 'dismissed',
    category: 'supportElsewhere',
    note: 'the receipt is in the shoebox',
    approverId: 'Olu Owner',
    approverKind: 'human',
  });
  t.deepEqual(
    [own.status, own.json.answer?.samePersonAs],
    [200, ['approver']],
    'in the owner’s own name: the same person who approved the entry'
  );
  const signed = await call('POST', SIGN_OFF, OWNER_KEY, {
    ...NOVEMBER,
    note: 'November reviewed again',
    digest: (await log()).digest,
    approverId: 'Olu Owner',
    approverKind: 'human',
  });
  t.equal(signed.status, 200, 'the owner signs off in their own name');
  const actions = (await ok('GET', '/api/approvals/actions', OWNER_KEY))
    .actions as { action: string; approverId: string; detail: Any }[];
  const ours = actions
    .filter((a) =>
      ['answer_control_finding', 'sign_off_control_findings'].includes(a.action)
    )
    .map((a) => [a.action, a.detail.credential]);
  t.ok(
    ours.length >= 5 &&
      ours.every(
        ([, c]) =>
          c === 'owner' || (typeof c === 'string' && c.startsWith('APC'))
      ) &&
      ours.some(([, c]) => c !== 'owner'),
    `every answer and sign-off action names its key (${JSON.stringify(ours)})`
  );
  t.end();
});

test('teardown', async (t) => {
  if (running) await running.close();
  for (const [k, v] of [
    ['PACIOLI_APPROVER_TOKEN', saved.approver],
    ['PACIOLI_AGENT_TOOL_TOKEN', saved.agent],
    ['PACIOLI_SETUP_CLAIM_FILE', saved.claim],
  ] as const) {
    if (v === undefined) delete process.env[k];
    else process.env[k] = v;
  }
  fs.rmSync(dir, { recursive: true, force: true });
  t.pass('environment restored');
});
