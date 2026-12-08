/**
 * #11 (v0.2): a person drafts in the approval UI and may approve it
 * themselves; the self-approval is recorded, signed and filterable, and it
 * is never a back door for agents (agent-tools/selfApproval.ts,
 * approverPost.ts).
 *
 * 1. v2 stays v2: approval and batch rows decided on master 4aabfdfe
 *    (fixtures/approvals-v2-master.json, with master's signatures) verify
 *    unchanged here and read as not self-approved, not UI-drafted.
 * 2. The gate:
 *    - agents cannot set draftedBy, reach the UI routes, post a UI request,
 *      or change requireSecondApprover;
 *    - a Delegate cannot self-approve;
 *    - with requireSecondApprover on, nobody self-approves, and a
 *      self-approval made before is not posted;
 *    - the UI post route refuses an agent's request and an unapproved one;
 *    - draftedBy and selfApproved are signed (v3 / batch-2).
 */
import fs from 'fs';
import path from 'path';
import test from 'tape';
import { closeTestFyo, getTestFyo, setupTestFyo } from 'tests/helpers';
import {
  approvalContent,
  findCurrentApproval,
  firstDrafter,
  getApproval,
  loadProjected,
  signatureValid,
} from '../approvals';
import { principalKey, runAsApprover } from '../selfApproval';
import { handleApprovalsRequest } from '../approverHttp';
import { handleViewRequest } from '../viewHttp';
import { batchSignatureValid, getBatch } from '../batches';
import { AgentToolError } from '../errors';
import { invokeAgentTool } from '../invoke';
import { approvalsPostingGate } from '../postingGate';
import { postingOf } from '../postingPreview';

const APPROVER_TOKEN = 'test-approver-token-self-0123456789';
const AGENT_TOKEN = 'test-agent-token-self-0123456789abcd';

const fyo = getTestFyo({ postingGate: approvalsPostingGate });
setupTestFyo(fyo, __filename);

const fixture = JSON.parse(
  fs.readFileSync(
    path.join(__dirname, 'fixtures', 'approvals-v2-master.json'),
    'utf8'
  )
) as {
  madeAt: string;
  token: string;
  approvals: Record<string, unknown>[];
  batches: Record<string, unknown>[];
};

const who = { agentId: 'self-agent', reason: 'self-approval test' };
let seq = 0;
const k = (label: string) => `self-${label}-${++seq}`;

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Json = any;

async function run(
  tool: string,
  input: Record<string, unknown>
): Promise<Json> {
  return (await invokeAgentTool(fyo, tool, input)).result;
}

async function fails(tool: string, input: Record<string, unknown>) {
  try {
    await invokeAgentTool(fyo, tool, input);
  } catch (err) {
    if (err instanceof AgentToolError) return err;
    throw err;
  }
  throw new Error(`${tool} unexpectedly succeeded`);
}

async function approver(
  method: string,
  route: {
    id?: string;
    action?: 'decide' | 'request' | 'post' | 'settings' | 'actions';
  },
  body: unknown = undefined,
  token = APPROVER_TOKEN,
  query: Record<string, string> = {}
): Promise<{ status: number; payload: Json }> {
  return handleApprovalsRequest(
    {
      method,
      ...route,
      query,
      body,
      headers: token ? { authorization: `Bearer ${token}` } : {},
    },
    { getFyo: () => fyo }
  );
}

const decide = (
  id: string,
  approverId: string,
  approverKind: 'human' | 'delegate' = 'human',
  decision: 'approve' | 'reject' = 'approve'
) =>
  approver(
    'POST',
    { id, action: 'decide' },
    {
      decision,
      approverId,
      approverKind,
      reason: `${decision} by ${approverId}`,
    }
  );

let expense = '';
async function draftJE(amount: string, remark: string) {
  if (!expense) {
    const leaf = (await fyo.db.getAllRaw('Account', {
      fields: ['name'],
      filters: { isGroup: false, rootType: 'Expense' },
      limit: 1,
    })) as { name: string }[];
    expense = leaf[0].name;
  }
  const je = fyo.doc.getNewDoc('JournalEntry', {
    entryType: 'Journal Entry',
    date: '2026-03-02',
    userRemark: remark,
    accounts: [
      { account: expense, debit: fyo.pesa(amount), credit: fyo.pesa(0) },
      { account: 'Cash', debit: fyo.pesa(0), credit: fyo.pesa(amount) },
    ],
  });
  await je.sync();
  return je.name as string;
}

const submitted = async (name: string) =>
  Boolean(
    (
      (await fyo.db.get('JournalEntry', name, ['submitted'])) as {
        submitted: unknown;
      }
    ).submitted
  );

const requestUi = (name: string, draftedBy = 'Lan Nguyen') =>
  approver(
    'POST',
    { action: 'request' },
    {
      draftedBy,
      reason: `UI draft ${name}`,
      schemaName: 'JournalEntry',
      name,
    }
  );

// The fixture keeps the signed columns; the meta columns and the new
// column are filled as a migrated file has them.
// Inserted under FIX- ids and references, so they are inert next to this
// file's own drafts (JV-1001…) and approvals (APR-0001…); the signature is
// checked with the original id and reference.
const meta = (row: Record<string, unknown>) => ({
  ...row,
  name: `FIX-${String(row.name)}`,
  ...(row.referenceName
    ? { referenceName: `FIX-${String(row.referenceName)}` }
    : {}),
  createdBy: 'fixture',
  modifiedBy: 'fixture',
  created: row.decidedAt,
  modified: row.decidedAt,
  // What opening an old file gives its rows: the column's default.
  selfApproved: false,
});

/* ------------------------------------------------------------------ */
/* 1. v2 stays v2                                                      */
/* ------------------------------------------------------------------ */

test('v2: approvals and batches decided on master verify unchanged', async (t) => {
  process.env.PACIOLI_APPROVER_TOKEN = fixture.token;
  delete process.env.PACIOLI_AGENT_TOOL_TOKEN;
  t.equal(fixture.madeAt, '4aabfdfe', 'made on master 4aabfdfe');
  t.equal(fixture.approvals.length, 3, 'three decided approvals');
  t.equal(fixture.batches.length, 1, 'one decided batch');

  for (const row of fixture.approvals) {
    await fyo.db.insert('AgentApproval', meta(row) as never);
    const fixId = `FIX-${String(row.name)}`;
    const rec = {
      ...(await getApproval(fyo, fixId))!,
      id: row.name as string,
      name: row.referenceName as string,
    };
    t.equal(
      rec.decidedAt,
      row.decidedAt,
      `${String(row.name)}: decidedAt read back exactly`
    );
    t.ok(
      signatureValid(fixture.token, rec),
      `${String(row.name)} (${String(row.status)}, ${String(
        row.approverKind
      )}): master's v2 signature verifies`
    );
    t.equal(rec.selfApproved, false, 'reads as not self-approved');
    t.equal(rec.draftedBy, null, 'and not drafted in the UI');
    t.notOk(
      signatureValid(fixture.token, { ...rec, draftedBy: rec.approverId }),
      'draftedBy written into it later breaks the signature'
    );
    // selfApproved is not in a v2 payload; a v2 row never reads as self-approved.
    await fyo.db.update('AgentApproval', {
      name: fixId,
      selfApproved: true,
    } as never);
    t.equal(
      (await getApproval(fyo, fixId))!.selfApproved,
      false,
      'selfApproved set in the file: still reads false'
    );
  }

  for (const row of fixture.batches) {
    await fyo.db.insert('AgentApprovalBatch', {
      ...meta(row),
      name: String(row.name).replace(/^APB-0*/, 'APB-900'),
    } as never);
    // getBatch reads APB-<n> ids only: APB-0001 is inserted as APB-9001.
    const fixId = String(row.name).replace(/^APB-0*/, 'APB-900');
    const b = { ...(await getBatch(fyo, fixId))!, id: row.name as string };
    t.equal(
      b.decidedAt,
      row.decidedAt,
      `${String(row.name)}: decidedAt read back exactly`
    );
    t.ok(
      batchSignatureValid(fixture.token, b),
      `${String(row.name)}: master's batch-1 signature verifies`
    );
    t.equal(b.selfApproved, false);
    t.equal(b.draftedBy, null);
    t.notOk(
      batchSignatureValid(fixture.token, { ...b, draftedBy: 'Lan Nguyen' }),
      'draftedBy written into it later breaks it'
    );
    await fyo.db.update('AgentApprovalBatch', {
      name: fixId,
      selfApproved: true,
    } as never);
    t.equal(
      (await getBatch(fyo, fixId))!.selfApproved,
      false,
      'selfApproved set in the file: still reads false'
    );
  }
});

/* ------------------------------------------------------------------ */
/* 2. The gate                                                         */
/* ------------------------------------------------------------------ */

test('setup: tokens for the gate tests', (t) => {
  process.env.PACIOLI_APPROVER_TOKEN = APPROVER_TOKEN;
  process.env.PACIOLI_AGENT_TOOL_TOKEN = AGENT_TOKEN;
  t.end();
});

test('agents cannot set draftedBy, reach the UI routes or change the setting', async (t) => {
  const je = await draftJE('11.00', 'agent attempts');
  for (const field of ['draftedBy', 'createdBy', 'selfApproved']) {
    const e1 = await fails('request_approval', {
      idempotencyKey: k('ra'),
      ...who,
      schemaName: 'JournalEntry',
      name: je,
      [field]: field === 'selfApproved' ? true : 'Lan Nguyen',
    });
    t.equal(e1.code, 'VALIDATION_ERROR', `request_approval refuses ${field}`);
    const e2 = await fails('request_batch_approval', {
      idempotencyKey: k('rb'),
      ...who,
      documents: [{ schemaName: 'JournalEntry', name: je }],
      [field]: field === 'selfApproved' ? true : 'Lan Nguyen',
    });
    t.equal(
      e2.code,
      'VALIDATION_ERROR',
      `request_batch_approval refuses ${field}`
    );
  }
  const e3 = await fails('update_accounting_settings', {
    idempotencyKey: k('set'),
    ...who,
    requireSecondApprover: true,
  });
  t.equal(
    e3.code,
    'VALIDATION_ERROR',
    'update_accounting_settings refuses requireSecondApprover'
  );

  const routes: [string, Parameters<typeof approver>[1], unknown][] = [
    [
      'POST',
      { action: 'request' },
      {
        draftedBy: 'Lan Nguyen',
        reason: 'x',
        schemaName: 'JournalEntry',
        name: je,
      },
    ],
    ['POST', { id: 'APR-0001', action: 'post' }, { postedBy: 'Lan Nguyen' }],
    ['POST', { id: 'APB-0001', action: 'post' }, { postedBy: 'Lan Nguyen' }],
    [
      'POST',
      { action: 'settings' },
      {
        requireSecondApprover: false,
        approverId: 'x',
        approverKind: 'human',
        reason: 'x',
      },
    ],
    ['GET', { action: 'settings' }, undefined],
    ['GET', { action: 'actions' }, undefined],
  ];
  for (const [method, route, body] of routes) {
    const label = `${method} ${route.id ?? ''}/${route.action}`;
    t.equal(
      (await approver(method, route, body, AGENT_TOKEN)).status,
      403,
      `${label} with the agent token: 403`
    );
    t.equal(
      (await approver(method, route, body, '')).status,
      401,
      `${label} without a token: 401`
    );
  }
  const approvals = await fyo.db.getAllRaw('AgentApproval', {
    fields: ['name'],
    filters: { referenceName: je },
  });
  t.equal(approvals.length, 0, 'nothing was requested for that draft');
  t.equal(
    (await approver('GET', { action: 'settings' })).payload.settings
      .requireSecondApprover,
    false,
    'requireSecondApprover is off by default'
  );
});

test('a person drafts, self-approves and posts; it is signed and filterable', async (t) => {
  const je = await draftJE('42.00', 'self-approved JE');
  const req = await requestUi(je);
  t.equal(req.status, 201, 'requested from the UI');
  const id = req.payload.approval.id as string;
  t.equal(req.payload.approval.draftedBy, 'Lan Nguyen', 'draftedBy recorded');
  t.equal(
    req.payload.approval.requestedBy,
    'Lan Nguyen',
    'requested by the person'
  );

  const again = await requestUi(je, 'lan nguyen');
  t.equal(
    again.status,
    200,
    'the same person again (other letter case): the same request'
  );
  t.equal(again.payload.approval.id, id);

  const d = await decide(id, '  Lan   NGUYEN ', 'human');
  t.equal(
    d.status,
    200,
    'the drafter, as a Human (spacing and case aside), approves'
  );
  t.equal(d.payload.approval.selfApproved, true, 'selfApproved: true');
  t.equal(
    d.payload.approval.decision.selfApproved,
    true,
    'in the decision too'
  );
  t.equal(
    d.payload.approval.decision.signatureValid,
    true,
    'signature valid (v3)'
  );

  const rec = (await getApproval(fyo, id))!;
  t.ok(signatureValid(APPROVER_TOKEN, rec), 'verifies');
  t.notOk(
    signatureValid(APPROVER_TOKEN, { ...rec, selfApproved: false }),
    'selfApproved is signed'
  );
  t.notOk(
    signatureValid(APPROVER_TOKEN, { ...rec, draftedBy: 'Minh Tran' }),
    'draftedBy is signed'
  );
  t.notOk(
    signatureValid(APPROVER_TOKEN, { ...rec, draftedBy: null }),
    'and cannot be dropped to pass as v2'
  );

  const replay = await decide(id, '  Lan   NGUYEN ', 'human');
  t.equal(replay.payload.replayed, true, 'the same decision again is a replay');

  const p = await approver(
    'POST',
    { id, action: 'post' },
    { postedBy: 'Lan Nguyen' }
  );
  t.equal(p.status, 200, 'posted from the approver surface');
  t.ok(await submitted(je), 'the journal entry is posted');
  t.equal(p.payload.approval.posted.by, 'Lan Nguyen', 'posted by the person');
  const again2 = await approver(
    'POST',
    { id, action: 'post' },
    { postedBy: 'Lan Nguyen' }
  );
  t.equal(
    again2.payload.replayed,
    true,
    'posting again is a replay, nothing more'
  );

  const self = await approver('GET', {}, undefined, APPROVER_TOKEN, {
    selfApproved: '1',
  });
  t.deepEqual(
    self.payload.approvals.map((a: Json) => a.id),
    [id],
    '?selfApproved=1 lists the self-approval'
  );
  const others = await approver('GET', {}, undefined, APPROVER_TOKEN, {
    selfApproved: '0',
  });
  t.notOk(
    others.payload.approvals.some((a: Json) => a.id === id),
    '?selfApproved=0 leaves it out'
  );
  t.ok(
    others.payload.approvals.length > 0,
    'and lists the others (the master rows)'
  );
  t.equal(
    (
      await approver('GET', {}, undefined, APPROVER_TOKEN, {
        selfApproved: 'maybe',
      })
    ).status,
    400,
    'a bad filter: 400'
  );
  const viaAgent = await run('get_approval', { id });
  t.equal(
    viaAgent.approval?.selfApproved ?? viaAgent.selfApproved,
    true,
    'agents can read that it was self-approved'
  );
});

test('another person approves a UI draft: not a self-approval', async (t) => {
  const je = await draftJE('15.00', 'approved by someone else');
  const id = (await requestUi(je)).payload.approval.id as string;
  const d = await decide(id, 'Minh Tran', 'human');
  t.equal(d.payload.approval.selfApproved, false, 'selfApproved: false');
  t.equal(
    d.payload.approval.decision.signatureValid,
    true,
    'v3 signature valid'
  );
  t.equal(
    (await approver('POST', { id, action: 'post' }, { postedBy: 'Lan Nguyen' }))
      .status,
    200,
    'posted'
  );
});

test('#87 (verifier-2 r117 note 2): a UI draft approved under a replaced key: unverifiable; requested again from the UI, approved, posted', async (t) => {
  const je = await draftJE('16.00', 'approved, then the key replaced');
  const first = (await requestUi(je)).payload.approval.id as string;
  await decide(first, 'Minh Tran', 'human');
  // A made-up replacement key (rule 9: synthetic).
  const REPLACED = 'test-approver-token-self-replaced-9876';
  process.env.PACIOLI_APPROVER_TOKEN = REPLACED;
  try {
    const shown = (await approver('GET', { id: first }, undefined, REPLACED))
      .payload.approval;
    t.deepEqual(
      [shown.effectiveStatus, shown.decision.signatureCheck],
      ['unverifiable', 'earlierKey'],
      'unverifiable, an earlier key'
    );
    const post = await approver(
      'POST',
      { id: first, action: 'post' },
      { postedBy: 'Lan Nguyen' },
      REPLACED
    );
    t.deepEqual(
      [post.status >= 400, post.payload.code],
      [true, 'APPROVAL_INVALID'],
      'posting it from the UI: refused'
    );
    t.notOk(await submitted(je), 'not posted');
    const again = await approver(
      'POST',
      { action: 'request' },
      {
        draftedBy: 'Lan Nguyen',
        reason: `UI draft ${je} again`,
        schemaName: 'JournalEntry',
        name: je,
      },
      REPLACED
    );
    t.equal(again.status, 201, 'the UI request again: a new request');
    const second = again.payload.approval.id as string;
    t.notEqual(second, first, 'not the old one');
    await approver(
      'POST',
      { id: second, action: 'decide' },
      {
        decision: 'approve',
        approverId: 'Minh Tran',
        approverKind: 'human',
        reason: 'approve by Minh Tran',
      },
      REPLACED
    );
    t.equal(
      (
        await approver(
          'POST',
          { id: second, action: 'post' },
          { postedBy: 'Lan Nguyen' },
          REPLACED
        )
      ).status,
      200,
      "approved with today's key: posted from the UI"
    );
    t.ok(await submitted(je), 'posted');
  } finally {
    process.env.PACIOLI_APPROVER_TOKEN = APPROVER_TOKEN;
  }
});

test('a Delegate cannot self-approve', async (t) => {
  const je = await draftJE('16.00', 'delegate self');
  const id = (await requestUi(je, 'pacioli-lead')).payload.approval
    .id as string;
  const d = await decide(id, 'Pacioli-Lead', 'delegate');
  t.equal(d.status, 403, 'refused: 403');
  t.equal(d.payload.code, 'SELF_APPROVAL_REFUSED');
  t.equal(
    (await getApproval(fyo, id))!.status,
    'pending',
    'nothing was decided'
  );
  const rej = await decide(id, 'pacioli-lead', 'delegate', 'reject');
  t.equal(rej.status, 200, 'rejecting its own draft is allowed');
  t.equal(rej.payload.approval.selfApproved, false);

  const je2 = await draftJE('17.00', 'delegate other');
  const id2 = (await requestUi(je2, 'Lan Nguyen')).payload.approval
    .id as string;
  const d2 = await decide(id2, 'pacioli-lead', 'delegate');
  t.equal(
    d2.status,
    200,
    'a Delegate approving someone else’s UI draft is fine'
  );
  t.equal(d2.payload.approval.selfApproved, false);
});

test('names: a zero-width character or full-width letters are the same person (r18 note 1)', async (t) => {
  t.equal(
    principalKey('Lan Ngu\u200Byen'),
    principalKey('lan nguyen'),
    'a zero-width space is dropped'
  );
  t.equal(
    principalKey(
      '\uFF2C\uFF41\uFF4E\u3000\uFF2E\uFF47\uFF55\uFF59\uFF45\uFF4E'
    ),
    principalKey('Lan Nguyen'),
    'full-width letters and an ideographic space fold'
  );
  t.notEqual(
    principalKey('Lan Nguyen'),
    principalKey('Lan Nguyễn'),
    'a different letter is still a different name'
  );

  const je = await draftJE('18.00', 'zero-width delegate');
  const id = (await requestUi(je, 'pacioli-lead')).payload.approval
    .id as string;
  const d = await decide(id, 'pacioli\u200B-lead', 'delegate');
  t.equal(
    d.payload.code,
    'SELF_APPROVAL_REFUSED',
    'a Delegate with a zero-width space in its name is refused'
  );

  const je2 = await draftJE('19.00', 'full-width human');
  const id2 = (await requestUi(je2, 'Lan Nguyen')).payload.approval
    .id as string;
  const d2 = await decide(
    id2,
    '\uFF2C\uFF41\uFF4E \uFF2E\uFF47\uFF55\uFF59\uFF45\uFF4E',
    'human'
  );
  t.equal(d2.status, 200, 'approved');
  t.equal(
    d2.payload.approval.selfApproved,
    true,
    'and recorded as a self-approval'
  );
});

test('the gate words a refusal on the approver path for the person (r18 note 2)', async (t) => {
  const je = await draftJE('20.00', 'no approval at all');
  const doc = await loadProjected(fyo, 'JournalEntry', je);
  const currentContent = approvalContent(doc, 'submit');
  const asApprover = await runAsApprover(() =>
    findCurrentApproval(fyo, {
      schemaName: 'JournalEntry',
      name: je,
      action: 'submit',
      currentContent,
      postingNow: () => postingOf(doc),
    })
  ).catch((e: AgentToolError) => e);
  t.equal((asApprover as AgentToolError).code, 'APPROVAL_REQUIRED', 'refused');
  t.ok(
    /approval UI/.test((asApprover as AgentToolError).message) &&
      !/request_approval/.test((asApprover as AgentToolError).message),
    'for the person: no agent tool named'
  );
  const asAgent = await findCurrentApproval(fyo, {
    schemaName: 'JournalEntry',
    name: je,
    action: 'submit',
    currentContent,
    postingNow: () => postingOf(doc),
  }).catch((e: AgentToolError) => e);
  t.ok(
    /request_approval/.test((asAgent as AgentToolError).message),
    'an agent still gets its advice'
  );
});

test('Require a second approver: recorded, refuses self-approval, and blocks an earlier one', async (t) => {
  // A self-approval made while the setting is off.
  const early = await draftJE('18.00', 'self-approved before the switch');
  const earlyId = (await requestUi(early)).payload.approval.id as string;
  t.equal(
    (await decide(earlyId, 'Lan Nguyen')).payload.approval.selfApproved,
    true
  );

  const on = await approver(
    'POST',
    { action: 'settings' },
    {
      requireSecondApprover: true,
      approverId: 'Lan Nguyen',
      approverKind: 'human',
      reason: 'the bookkeeper joins; two people from now on',
    }
  );
  t.equal(on.status, 200, 'turned on');
  t.equal(on.payload.changed, true);
  t.match(
    String(on.payload.actionId),
    /^APA-\d{4}$/,
    'recorded as an approver action'
  );
  const same = await approver(
    'POST',
    { action: 'settings' },
    {
      requireSecondApprover: true,
      approverId: 'Lan Nguyen',
      approverKind: 'human',
      reason: 'again',
    }
  );
  t.equal(
    same.payload.changed,
    false,
    'setting it to what it is records nothing'
  );
  const actions = (await approver('GET', { action: 'actions' })).payload
    .actions;
  t.equal(actions.length, 1, 'one action');
  t.deepEqual(
    [actions[0].action, actions[0].approverId, actions[0].detail],
    ['set_require_second_approver', 'Lan Nguyen', { from: false, to: true }],
    'what, who, from and to'
  );

  const blocked = await approver(
    'POST',
    { id: earlyId, action: 'post' },
    { postedBy: 'Lan Nguyen' }
  );
  t.equal(blocked.status, 403, 'the earlier self-approval is not posted now');
  t.equal(blocked.payload.code, 'SECOND_APPROVER_REQUIRED');
  t.notOk(await submitted(early), 'nothing posted');

  const je = await draftJE('19.00', 'needs two people');
  const id = (await requestUi(je)).payload.approval.id as string;
  const self = await decide(id, 'lan nguyen');
  t.equal(self.status, 403, 'self-approval refused');
  t.equal(self.payload.code, 'SECOND_APPROVER_REQUIRED');
  t.equal((await getApproval(fyo, id))!.status, 'pending', 'nothing decided');
  const second = await decide(id, 'Minh Tran');
  t.equal(second.status, 200, 'someone else approves');
  t.equal(
    (await approver('POST', { id, action: 'post' }, { postedBy: 'Lan Nguyen' }))
      .status,
    200,
    'and it posts'
  );
  t.ok(await submitted(je));

  const off = await approver(
    'POST',
    { action: 'settings' },
    {
      requireSecondApprover: false,
      approverId: 'Lan Nguyen',
      approverKind: 'human',
      reason: 'back to one person',
    }
  );
  t.equal(off.payload.changed, true, 'turned off, recorded');
  t.equal(
    (
      await approver(
        'POST',
        { id: earlyId, action: 'post' },
        { postedBy: 'Lan Nguyen' }
      )
    ).status,
    200,
    'the earlier self-approval posts again'
  );
  t.ok(await submitted(early));
});

test('#87 (verifier-2 r118): asked again by someone else, a UI draft keeps its drafter; with a second approver required, the drafter cannot approve it', async (t) => {
  const setSecond = (value: boolean, token: string) =>
    approver(
      'POST',
      { action: 'settings' },
      {
        requireSecondApprover: value,
        approverId: 'Minh Tran',
        approverKind: 'human',
        reason: value ? 'two people (r118 pin)' : 'back to one (r118 pin)',
      },
      token
    );
  t.equal(
    (await setSecond(true, APPROVER_TOKEN)).status,
    200,
    'second approver on'
  );
  const je = await draftJE('22.00', 'drafted by Lan, asked again by Minh');
  const first = (await requestUi(je)).payload.approval.id as string;
  t.equal((await decide(first, 'Minh Tran')).status, 200, 'Minh approves');
  // A made-up replacement key (rule 9: synthetic).
  const REPLACED = 'test-approver-token-self-r118-replaced-5432';
  process.env.PACIOLI_APPROVER_TOKEN = REPLACED;
  try {
    // As the r164 page sent it: the signed-in person (Minh) as draftedBy.
    const again = await approver(
      'POST',
      { action: 'request' },
      {
        draftedBy: 'Minh Tran',
        reason: `UI draft ${je} again`,
        schemaName: 'JournalEntry',
        name: je,
      },
      REPLACED
    );
    t.equal(again.status, 201, 'a new request');
    const second = again.payload.approval;
    t.deepEqual(
      [second.draftedBy, second.requestedBy],
      ['Lan Nguyen', 'Minh Tran'],
      'the drafter stays Lan; Minh is recorded as who asked'
    );
    // As the page sends it now (the approval's own draftedBy): the same one.
    const page = await approver(
      'POST',
      { action: 'request' },
      {
        draftedBy: 'Lan Nguyen',
        reason: `UI draft ${je} again; asked again by Minh Tran`,
        schemaName: 'JournalEntry',
        name: je,
      },
      REPLACED
    );
    t.deepEqual(
      [page.status, page.payload.approval.id],
      [200, second.id],
      "the page's body: the same pending request"
    );
    const self = await approver(
      'POST',
      { id: second.id, action: 'decide' },
      {
        decision: 'approve',
        approverId: 'Lan Nguyen',
        approverKind: 'human',
        reason: 'approve by Lan Nguyen',
      },
      REPLACED
    );
    t.deepEqual(
      [self.status, self.payload.code],
      [403, 'SECOND_APPROVER_REQUIRED'],
      'Lan, the drafter, cannot approve it'
    );
    t.equal(
      (await getApproval(fyo, second.id))!.status,
      'pending',
      'nothing decided'
    );
    t.notOk(await submitted(je), 'not posted');
    const other = await approver(
      'POST',
      { id: second.id, action: 'decide' },
      {
        decision: 'approve',
        approverId: 'Minh Tran',
        approverKind: 'human',
        reason: 'approve by Minh Tran',
      },
      REPLACED
    );
    t.deepEqual(
      [other.status, other.payload.approval.selfApproved],
      [200, false],
      'Minh approves it'
    );
    t.equal(
      (
        await approver(
          'POST',
          { id: second.id, action: 'post' },
          { postedBy: 'Lan Nguyen' },
          REPLACED
        )
      ).status,
      200,
      'and it posts'
    );
    t.ok(await submitted(je), 'posted');
  } finally {
    process.env.PACIOLI_APPROVER_TOKEN = APPROVER_TOKEN;
    t.equal(
      (await setSecond(false, APPROVER_TOKEN)).status,
      200,
      'second approver off'
    );
  }
});

test("#87 (lead r167): a UI batch keeps each draft's first drafter, whoever claims; with a second approver required, the drafter cannot approve it", async (t) => {
  const setSecond = (value: boolean) =>
    approver(
      'POST',
      { action: 'settings' },
      {
        requireSecondApprover: value,
        approverId: 'Minh Tran',
        approverKind: 'human',
        reason: value ? 'two people (r167 pin)' : 'back to one (r167 pin)',
      }
    );
  const batchUi = (names: string[], draftedBy: string) =>
    approver(
      'POST',
      { action: 'request' },
      {
        draftedBy,
        reason: `UI batch of ${names.join(', ')}`,
        documents: names.map((name) => ({ schemaName: 'JournalEntry', name })),
      }
    );
  const batches = async () =>
    (
      (await fyo.db.getAllRaw('AgentApprovalBatch', {
        fields: ['name'],
      })) as unknown[]
    ).length;
  t.equal((await setSecond(true)).status, 200, 'second approver on');
  try {
    // Lan drafts two JEs and asks for one in the UI.
    const x = await draftJE('23.00', 'Lan, then a batch claimed by Minh');
    const y = await draftJE('24.00', 'Lan, then a batch claimed by Minh');
    t.equal((await requestUi(x)).status, 201, 'Lan asks for x');
    t.equal((await requestUi(y)).status, 201, 'Lan asks for y');
    // A token holder asks for both in a batch, claiming Minh drafted them.
    const req = await batchUi([x, y], 'Minh Tran');
    t.equal(req.status, 201, 'a batch');
    const id = req.payload.batch.id as string;
    t.equal(
      req.payload.batch.draftedBy,
      'Lan Nguyen',
      "the batch's drafter stays Lan"
    );
    const self = await decide(id, 'Lan Nguyen');
    t.deepEqual(
      [self.status, self.payload.code],
      [403, 'SECOND_APPROVER_REQUIRED'],
      'Lan, the drafter, cannot approve the batch'
    );
    t.equal((await getBatch(fyo, id))!.status, 'pending', 'nothing decided');
    const other = await decide(id, 'Minh Tran');
    t.deepEqual(
      [other.status, other.payload.batch?.selfApproved],
      [200, false],
      'Minh approves it'
    );

    // The other way: first asked in a UI batch, then alone.
    const z = await draftJE('25.00', 'Lan in a batch, then alone by Minh');
    t.equal(
      (await batchUi([z], 'Lan Nguyen')).status,
      201,
      'Lan asks for z in a batch'
    );
    const single = await requestUi(z, 'Minh Tran');
    t.equal(single.status, 201, 'then alone, claimed by Minh');
    t.equal(
      single.payload.approval.draftedBy,
      'Lan Nguyen',
      "a single request reads the batch's drafter too"
    );

    // Drafts with different drafters don't share a batch.
    const w = await draftJE('26.00', 'never asked for');
    const before = await batches();
    const mixed = await batchUi([x, w], 'Minh Tran');
    t.deepEqual(
      [mixed.status, mixed.payload.code, mixed.payload.details?.field],
      [400, 'VALIDATION_ERROR', 'documents'],
      "Lan's draft and one Minh claims: refused"
    );
    t.ok(
      /Lan Nguyen \(JournalEntry .+\); Minh Tran \(JournalEntry .+\)/.test(
        String(mixed.payload.error)
      ),
      'in words: who drafted which'
    );
    t.equal(await batches(), before, 'nothing requested');
  } finally {
    t.equal((await setSecond(false)).status, 200, 'second approver off');
  }
});

test('#87 (verifier r120 note 1): the first recorded drafter, not the latest', async (t) => {
  const je = await draftJE('27.00', 'first and latest drafter');
  const first = (await requestUi(je)).payload.approval.id as string;
  // A later row naming someone else, as an r164 page request could have
  // written before r118's fix (made-up FIX- id, superseded, inert).
  const row = (await fyo.db.get('AgentApproval', first)) as Record<
    string,
    unknown
  >;
  await fyo.doc
    .getNewDoc(
      'AgentApproval',
      {
        name: 'FIX-R167-0001',
        referenceType: 'JournalEntry',
        referenceName: je,
        action: 'submit',
        status: 'superseded',
        contentHash: row.contentHash as string,
        snapshot: row.snapshot as string,
        requestedBy: 'Minh Tran',
        requestReason: 'a later row (r167 pin)',
        requestKey: 'fix-r167-0001',
        draftedBy: 'Minh Tran',
      },
      false
    )
    .sync();
  t.equal(
    await firstDrafter(fyo, 'JournalEntry', je),
    'Lan Nguyen',
    'the first: Lan'
  );
  const again = await requestUi(je, 'Hoa Pham');
  t.deepEqual(
    [again.status, again.payload.approval.id, again.payload.approval.draftedBy],
    [200, first, 'Lan Nguyen'],
    "asked again by someone else: Lan's pending request"
  );
});

test('#87 (Product/UX r168): askedBy: who asked again, shown on both approvals, in the list and in the History; draftedBy stays the drafter', async (t) => {
  const je = await draftJE('28.00', 'asked again by Minh (askedBy)');
  const first = (await requestUi(je)).payload.approval.id as string;
  t.equal((await decide(first, 'Minh Tran')).status, 200, 'Minh approves');
  const REPLACED = 'test-approver-token-self-r168-replaced-6543';
  process.env.PACIOLI_APPROVER_TOKEN = REPLACED;
  try {
    const again = await approver(
      'POST',
      { action: 'request' },
      {
        draftedBy: 'Lan Nguyen',
        askedBy: 'Minh Tran',
        reason: `UI draft ${je} again`,
        schemaName: 'JournalEntry',
        name: je,
      },
      REPLACED
    );
    t.equal(again.status, 201, 'a new request');
    const second = again.payload.approval;
    t.deepEqual(
      [second.draftedBy, second.askedBy],
      ['Lan Nguyen', 'Minh Tran'],
      'draftedBy the drafter, askedBy who pressed'
    );
    t.deepEqual(
      second.askedAgain && {
        by: second.askedAgain.by,
        draftedBy: second.askedAgain.draftedBy,
        earlier: second.askedAgain.earlier,
        at: second.askedAgain.at === second.requestedAt,
      },
      {
        by: 'Minh Tran',
        draftedBy: 'Lan Nguyen',
        earlier: {
          id: first,
          status: 'approved',
          signatureCheck: 'earlierKey',
        },
        at: true,
      },
      'the new one: asked again by Minh, for Lan’s draft, after the earlier one (approved with an earlier key)'
    );
    t.equal(second.askedAgainAs, null, 'nothing newer than it');
    const old = (await approver('GET', { id: first }, undefined, REPLACED))
      .payload.approval;
    t.deepEqual(
      [old.askedAgainAs, old.askedAgain],
      [second.id, null],
      'the old one knows: asked again as the new one'
    );
    const list = (
      await approver('GET', {}, undefined, REPLACED, {
        kind: 'all',
        limit: '200',
      })
    ).payload.requests as Json[];
    t.deepEqual(
      [first, second.id].map(
        (id) => list.find((r) => r.id === id)?.askedAgainAs ?? null
      ),
      [second.id, null],
      'the list says so too'
    );
    const doc = (
      await handleViewRequest(
        {
          method: 'GET',
          route: 'document',
          params: { schemaName: 'JournalEntry', name: je },
          query: {},
          headers: { authorization: `Bearer ${REPLACED}` },
        },
        { getFyo: () => fyo }
      )
    ).payload as Json;
    t.deepEqual(
      doc.history
        .filter((h: Json) => h.event === 'requested')
        .map((h: Json) => [
          h.ref,
          h.by,
          h.again ?? false,
          h.askedAgainAs ?? null,
        ]),
      [
        [first, 'Lan Nguyen', false, second.id],
        [second.id, 'Minh Tran', true, null],
      ],
      'History: asked, then asked again by Minh; the first names the newer request (lead r171 S4-1)'
    );
    // The first request names no askedBy apart from the drafter.
    t.equal(
      (await getApproval(fyo, first))!.askedBy,
      'Lan Nguyen',
      'the first: Lan asked'
    );
  } finally {
    process.env.PACIOLI_APPROVER_TOKEN = APPROVER_TOKEN;
  }
});

test('#87 S3 (lead r173): the agent\'s route asked again: who asked, for whose draft, the earlier approval and why; History "asked again"', async (t) => {
  const je = await draftJE('29.00', 'asked again by an agent');
  const ask = (agentId: string) =>
    run('request_approval', {
      idempotencyKey: k('r173-ask'),
      agentId,
      reason: `agent request ${je}`,
      schemaName: 'JournalEntry',
      name: je,
    });
  const first = (await ask('bookkeeper-agent')).approval.id as string;
  t.equal((await decide(first, 'Minh Tran')).status, 200, 'Minh approves');
  const REPLACED = 'test-approver-token-self-r173-replaced-6543';
  process.env.PACIOLI_APPROVER_TOKEN = REPLACED;
  try {
    const again = await ask('closing-agent');
    t.equal(
      again.alreadyRequested,
      false,
      'a new request (the approved one is passed over)'
    );
    const second = again.approval;
    t.deepEqual(
      [second.draftedBy ?? null, second.askedBy ?? null],
      [null, null],
      "an agent's request: no UI drafter, no askedBy"
    );
    t.deepEqual(
      second.askedAgain && {
        by: second.askedAgain.by,
        draftedBy: second.askedAgain.draftedBy,
        earlier: second.askedAgain.earlier,
        at: second.askedAgain.at === second.requestedAt,
      },
      {
        by: 'closing-agent',
        draftedBy: 'bookkeeper-agent',
        earlier: {
          id: first,
          status: 'approved',
          signatureCheck: 'earlierKey',
        },
        at: true,
      },
      "asked again by closing-agent, for bookkeeper-agent's draft, after the earlier one (approved with an earlier key)"
    );
    const old = (await approver('GET', { id: first }, undefined, REPLACED))
      .payload.approval;
    t.deepEqual(
      [old.askedAgainAs, old.askedAgain],
      [second.id, null],
      'the earlier one links forward to the new one'
    );
    const doc = (
      await handleViewRequest(
        {
          method: 'GET',
          route: 'document',
          params: { schemaName: 'JournalEntry', name: je },
          query: {},
          headers: { authorization: `Bearer ${REPLACED}` },
        },
        { getFyo: () => fyo }
      )
    ).payload as Json;
    t.deepEqual(
      doc.history
        .filter((h: Json) => h.event === 'requested')
        .map((h: Json) => [
          h.ref,
          h.by,
          h.again ?? false,
          h.askedAgainAs ?? null,
        ]),
      [
        [first, 'bookkeeper-agent', false, second.id],
        [second.id, 'closing-agent', true, null],
      ],
      'History: asked, then asked again by closing-agent'
    );
    // The same agent asking again: by and draftedBy the same agent.
    const je2 = await draftJE('29.50', 'asked again by the same agent');
    const a1 = await run('request_approval', {
      idempotencyKey: k('r173-same'),
      agentId: 'bookkeeper-agent',
      reason: 'same agent',
      schemaName: 'JournalEntry',
      name: je2,
    });
    process.env.PACIOLI_APPROVER_TOKEN = APPROVER_TOKEN;
    t.equal(
      (await decide(a1.approval.id, 'Minh Tran')).status,
      200,
      'approved'
    );
    process.env.PACIOLI_APPROVER_TOKEN = REPLACED;
    const a2 = await run('request_approval', {
      idempotencyKey: k('r173-same'),
      agentId: 'bookkeeper-agent',
      reason: 'same agent, again',
      schemaName: 'JournalEntry',
      name: je2,
    });
    t.deepEqual(
      [a2.approval.askedAgain?.by, a2.approval.askedAgain?.draftedBy],
      ['bookkeeper-agent', 'bookkeeper-agent'],
      'the same agent: by and for itself'
    );
    t.equal(a1.approval.askedAgain, null, 'a first request: not asked again');
    // Verifier r127 note 1: a draft Lan made in the UI, then an agent asks.
    process.env.PACIOLI_APPROVER_TOKEN = APPROVER_TOKEN;
    const je3 = await draftJE('29.75', 'UI draft, then an agent asks');
    const ui = (await requestUi(je3)).payload.approval.id as string;
    const ag = await run('request_approval', {
      idempotencyKey: k('r173-ui-then-agent'),
      agentId: 'closing-agent',
      reason: 'agent after a UI request',
      schemaName: 'JournalEntry',
      name: je3,
    });
    t.deepEqual(
      [
        ag.approval.askedAgain?.by,
        ag.approval.askedAgain?.draftedBy,
        ag.approval.askedAgain?.earlier?.id,
      ],
      ['closing-agent', 'Lan Nguyen', ui],
      "an agent asking after a UI request: for Lan's draft (the first request's drafter)"
    );
  } finally {
    process.env.PACIOLI_APPROVER_TOKEN = APPROVER_TOKEN;
  }
});

test('#87 (verifier r123 note 1): askedAgainAs is null once an approval posted, even with a later request', async (t) => {
  // A later row for the same draft and action (made-up FIX- id): a posted
  // document can't be asked for again, so it's written by hand.
  const laterRow = async (je: string, of: string, n: string) => {
    const row = (await fyo.db.get('AgentApproval', of)) as Record<
      string,
      unknown
    >;
    await fyo.doc
      .getNewDoc(
        'AgentApproval',
        {
          name: n,
          referenceType: 'JournalEntry',
          referenceName: je,
          action: 'submit',
          status: 'pending',
          contentHash: row.contentHash as string,
          snapshot: row.snapshot as string,
          requestedBy: 'Minh Tran',
          requestReason: 'a later row (r170 pin)',
          requestKey: n.toLowerCase(),
        },
        false
      )
      .sync();
  };
  const askedAgainAs = async (id: string) =>
    (await approver('GET', { id })).payload.approval.askedAgainAs as
      | string
      | null;
  const ask = async (je: string) => {
    const req = await run('request_approval', {
      idempotencyKey: k('r170-ask'),
      ...who,
      schemaName: 'JournalEntry',
      name: je,
    });
    await decide(req.approval.id, 'Lan Nguyen');
    return req.approval.id as string;
  };
  // Control: approved, not posted: the later row is its asked-again-as.
  const open = await draftJE('31.00', 'r170 approved, not posted');
  const openId = await ask(open);
  await laterRow(open, openId, 'FIX-R170-0001');
  t.equal(
    await askedAgainAs(openId),
    'FIX-R170-0001',
    'approved, not posted: the later request is named'
  );
  // Posted: nothing, though a later row exists.
  const done = await draftJE('32.00', 'r170 approved and posted');
  const doneId = await ask(done);
  await run('submit_document', {
    idempotencyKey: k('r170-sub'),
    ...who,
    schemaName: 'JournalEntry',
    name: done,
  });
  t.ok(await submitted(done), 'posted');
  await laterRow(done, doneId, 'FIX-R170-0002');
  t.equal(
    await askedAgainAs(doneId),
    null,
    'posted: askedAgainAs null (it was used to post)'
  );
});

test("#87 (verifier r124 note 1): the plain list reads each document's requests once, not once per row (200 rows, 4 documents)", async (t) => {
  // 4 drafts, each asked for once and approved, then 49 later rows each
  // (made-up FIX-R172- ids): 200 requests on 4 documents.
  const docs: string[] = [];
  for (let d = 1; d <= 4; d++) {
    const je = await draftJE(`4${d}.00`, `r172 document ${d}`);
    const req = await run('request_approval', {
      idempotencyKey: k('r172-ask'),
      ...who,
      schemaName: 'JournalEntry',
      name: je,
    });
    await decide(req.approval.id, 'Lan Nguyen');
    const row = (await fyo.db.get('AgentApproval', req.approval.id)) as Record<
      string,
      unknown
    >;
    for (let i = 1; i <= 49; i++) {
      const n = `FIX-R172-${d}${String(i).padStart(3, '0')}`;
      await fyo.db.insert('AgentApproval', {
        name: n,
        referenceType: 'JournalEntry',
        referenceName: je,
        action: 'submit',
        status: i % 2 ? 'rejected' : 'pending',
        contentHash: row.contentHash,
        snapshot: row.snapshot,
        requestedBy: 'Minh Tran',
        askedBy: 'Minh Tran',
        requestReason: 'a later row (r172 pin)',
        requestKey: n.toLowerCase(),
        createdBy: 'fixture',
        modifiedBy: 'fixture',
        created: `2026-03-0${d + 2}T10:${String(i).padStart(2, '0')}:00.000Z`,
        modified: `2026-03-0${d + 2}T10:${String(i).padStart(2, '0')}:00.000Z`,
        selfApproved: false,
      } as never);
    }
    docs.push(je);
  }

  // Count the reads of one document's requests (the plain list's main read
  // has no reference filter).
  const db = fyo.db as unknown as {
    getAllRaw: (...a: unknown[]) => Promise<unknown>;
  };
  const real = db.getAllRaw;
  const listed = async (query: Record<string, string>) => {
    const reads: string[] = [];
    db.getAllRaw = async (...a: unknown[]) => {
      const opts = a[1] as { filters?: Record<string, unknown> } | undefined;
      if (a[0] === 'AgentApproval' && opts?.filters?.referenceName)
        reads.push(String(opts.filters.referenceName));
      return real.apply(fyo.db, a);
    };
    try {
      const out = await approver('GET', {}, undefined, APPROVER_TOKEN, query);
      t.equal(out.status, 200, `${JSON.stringify(query)}: 200`);
      return { approvals: out.payload.approvals as Json[], reads };
    } finally {
      db.getAllRaw = real;
    }
  };

  const all = await listed({ limit: '500' });
  const ours = all.approvals.filter((a) => docs.includes(a.name as string));
  t.equal(ours.length, 200, 'the 200 requests are listed');
  const shownDocs = new Set(
    all.approvals.map((a) => `${a.schemaName} ${a.name}`)
  );
  t.equal(
    all.reads.length,
    shownDocs.size,
    `one read per listed document (${shownDocs.size}), not per row (${all.approvals.length})`
  );
  t.deepEqual(
    docs.map((d) => all.reads.filter((r) => r === d).length),
    [1, 1, 1, 1],
    'each of the 4 documents read once'
  );

  // The chain is the one a row's own read gives: each row but the newest
  // names the newest, each later one its earlier (asked again); the status
  // filter hides no sibling.
  const own = async (id: string) => {
    const r = (await approver('GET', { id })).payload.approval as Json;
    return [r.askedAgainAs ?? null, r.askedAgain?.earlier?.id ?? null];
  };
  const sample = (list: Json[]) =>
    docs.flatMap((d) =>
      list
        .filter((a) => a.name === d)
        .filter((_, i, l) => i < 2 || i >= l.length - 2)
    );
  for (const a of sample(ours))
    t.deepEqual(
      [a.askedAgainAs ?? null, a.askedAgain?.earlier?.id ?? null],
      await own(a.id as string),
      `${a.id as string} (${a.status as string}): as its own read`
    );
  t.equal(
    ours.filter((a) => a.askedAgainAs).length,
    196,
    'all but the newest of each document name a newer request'
  );

  const pending = await listed({ limit: '500', status: 'pending' });
  const ourPending = pending.approvals.filter((a) =>
    docs.includes(a.name as string)
  );
  t.equal(ourPending.length, 96, 'the 96 pending ones with ?status=pending');
  t.deepEqual(
    docs.map((d) => pending.reads.filter((r) => r === d).length),
    [1, 1, 1, 1],
    'each document read once there too'
  );
  for (const a of sample(ourPending))
    t.deepEqual(
      [a.askedAgainAs ?? null, a.askedAgain?.earlier?.id ?? null],
      await own(a.id as string),
      `${a.id as string} (pending): as its own read, rejected siblings included`
    );
});

test('#87 (r172): in the plain list, an unused approval names the approval its document went through for the same action, not a newer one for another action', async (t) => {
  const je = await draftJE('45.00', 'r172 unused, same action');
  const req = await run('request_approval', {
    idempotencyKey: k('r172-unused'),
    ...who,
    schemaName: 'JournalEntry',
    name: je,
  });
  const used = req.approval.id as string;
  await decide(used, 'Lan Nguyen');
  await run('submit_document', {
    idempotencyKey: k('r172-unused-sub'),
    ...who,
    schemaName: 'JournalEntry',
    name: je,
  });
  t.ok(await submitted(je), 'posted under the first approval');
  const row = (await fyo.db.get('AgentApproval', used)) as Record<
    string,
    unknown
  >;
  // Made-up rows: an approved submit request left unused, and a newer,
  // used cancel request (a cancel request's own approval, consumed).
  const add = async (
    n: string,
    action: string,
    minute: string,
    used: boolean
  ) =>
    fyo.db.insert('AgentApproval', {
      name: n,
      referenceType: 'JournalEntry',
      referenceName: je,
      action,
      status: 'approved',
      contentHash: row.contentHash,
      snapshot: row.snapshot,
      requestedBy: 'Minh Tran',
      requestReason: 'r172 unused pin',
      requestKey: n.toLowerCase(),
      approverId: 'Lan Nguyen',
      approverKind: 'human',
      decidedAt: `2026-12-08T09:${minute}:00.000Z`,
      ...(used
        ? {
            consumedAt: `2026-12-08T09:${minute}:30.000Z`,
            consumedBy: 'self-agent',
          }
        : {}),
      createdBy: 'fixture',
      modifiedBy: 'fixture',
      created: `2026-12-08T09:${minute}:00.000Z`,
      modified: `2026-12-08T09:${minute}:00.000Z`,
      selfApproved: false,
    } as never);
  await add('FIX-R172-U001', 'submit', '01', false);
  await add('FIX-R172-U002', 'cancel', '02', true);
  const listed = (
    await approver('GET', {}, undefined, APPROVER_TOKEN, { limit: '500' })
  ).payload.approvals as Json[];
  const own = (await approver('GET', { id: 'FIX-R172-U001' })).payload
    .approval as Json;
  t.deepEqual(
    [listed.find((a) => a.id === 'FIX-R172-U001')?.unused?.by, own.unused?.by],
    [used, used],
    'listed and read on its own: "under approval" the used submit one, not the newer cancel one'
  );
});

test('the two paths stay apart', async (t) => {
  // A UI draft approved in the UI: the agent cannot post it.
  const ui = await draftJE('21.00', 'UI draft');
  const uiId = (await requestUi(ui)).payload.approval.id as string;
  await decide(uiId, 'Lan Nguyen');
  const e1 = await fails('submit_document', {
    idempotencyKey: k('sub'),
    ...who,
    schemaName: 'JournalEntry',
    name: ui,
  });
  t.equal(
    e1.code,
    'APPROVAL_REQUIRED',
    'submit_document refuses a UI approval'
  );
  t.match(e1.message, /approval UI/, 'and says why');
  t.notOk(await submitted(ui), 'not posted');

  // The agent asks for its own approval of that draft: a separate request.
  const own = await run('request_approval', {
    idempotencyKey: k('own'),
    ...who,
    schemaName: 'JournalEntry',
    name: ui,
  });
  t.notEqual(
    own.approval.id,
    uiId,
    'the agent gets its own request, not the person’s'
  );
  t.equal(own.approval.draftedBy, null);
  t.equal(
    (await getApproval(fyo, uiId))!.status,
    'approved',
    'the person’s approval is untouched'
  );

  // An agent's draft and request: the UI post route refuses it.
  const ag = await draftJE('22.00', 'agent draft');
  const agReq = await run('request_approval', {
    idempotencyKey: k('ag'),
    ...who,
    schemaName: 'JournalEntry',
    name: ag,
  });
  await decide(agReq.approval.id, 'Lan Nguyen');
  const p1 = await approver(
    'POST',
    { id: agReq.approval.id, action: 'post' },
    { postedBy: 'Lan Nguyen' }
  );
  t.equal(p1.status, 403, 'the UI cannot post an agent’s approval');
  t.equal(p1.payload.code, 'FORBIDDEN');
  t.equal(
    agReq.approval.selfApproved,
    false,
    'an agent request is never self-approved'
  );
  t.notOk(await submitted(ag));
  t.ok(
    (
      await run('submit_document', {
        idempotencyKey: k('agsub'),
        ...who,
        schemaName: 'JournalEntry',
        name: ag,
      })
    ).approval,
    'the agent posts it as before'
  );

  // A pending UI request cannot be posted.
  const pend = await draftJE('23.00', 'pending');
  const pendId = (await requestUi(pend)).payload.approval.id as string;
  const p2 = await approver(
    'POST',
    { id: pendId, action: 'post' },
    { postedBy: 'Lan Nguyen' }
  );
  t.equal(p2.status, 409, 'unapproved: refused');
  t.equal(p2.payload.code, 'APPROVAL_PENDING');
  t.notOk(await submitted(pend));

  // Edited after approval: stale, as everywhere.
  const st = await draftJE('24.00', 'edited later');
  const stId = (await requestUi(st)).payload.approval.id as string;
  await decide(stId, 'Lan Nguyen');
  const doc = await fyo.doc.getDoc('JournalEntry', st, {
    skipDocumentCache: true,
  });
  await doc.setAndSync('userRemark', 'edited after approval');
  const p3 = await approver(
    'POST',
    { id: stId, action: 'post' },
    { postedBy: 'Lan Nguyen' }
  );
  t.equal(
    p3.payload.code === 'APPROVAL_STALE' ||
      p3.payload.code === 'APPROVAL_REQUIRED',
    true,
    `stale content refused (${String(p3.payload.code)})`
  );
  t.notOk(await submitted(st));

  // A forged selfApproved flip in the file: the signature catches it.
  const fj = await draftJE('25.00', 'forged');
  const fjId = (await requestUi(fj)).payload.approval.id as string;
  await decide(fjId, 'Minh Tran');
  await fyo.db.update('AgentApproval', {
    name: fjId,
    draftedBy: 'Someone Else',
  } as never);
  const p4 = await approver(
    'POST',
    { id: fjId, action: 'post' },
    { postedBy: 'Lan Nguyen' }
  );
  t.equal(
    p4.payload.code,
    'APPROVAL_INVALID',
    'draftedBy edited in the file: APPROVAL_INVALID'
  );
  t.notOk(await submitted(fj));
});

test('batches: UI batch self-approved and posted; Delegate refused; agents kept out', async (t) => {
  const a = await draftJE('31.00', 'batch a');
  const b = await draftJE('32.00', 'batch b');
  const req = await approver(
    'POST',
    { action: 'request' },
    {
      draftedBy: 'Lan Nguyen',
      reason: 'two UI drafts',
      documents: [a, b].map((name) => ({ schemaName: 'JournalEntry', name })),
    }
  );
  t.equal(req.status, 201, 'batch requested from the UI');
  const id = req.payload.batch.id as string;
  t.equal(req.payload.batch.draftedBy, 'Lan Nguyen');

  const del = await decide(id, 'lan nguyen', 'delegate');
  t.equal(
    del.payload.code,
    'SELF_APPROVAL_REFUSED',
    'a Delegate cannot self-approve a batch'
  );

  const e1 = await fails('submit_batch', {
    idempotencyKey: k('sb0'),
    ...who,
    batchId: id,
  });
  t.equal(e1.code, 'FORBIDDEN', 'submit_batch refuses a UI batch');

  const d = await decide(id, 'Lan Nguyen');
  t.equal(d.status, 200);
  t.equal(d.payload.batch.selfApproved, true, 'self-approved batch');
  const rec = (await getBatch(fyo, id))!;
  t.ok(batchSignatureValid(APPROVER_TOKEN, rec), 'batch-2 signature verifies');
  t.notOk(
    batchSignatureValid(APPROVER_TOKEN, { ...rec, selfApproved: false }),
    'selfApproved is signed'
  );

  const e2 = await fails('submit_batch', {
    idempotencyKey: k('sb1'),
    ...who,
    batchId: id,
  });
  t.equal(e2.code, 'FORBIDDEN', 'still refused once approved');
  const e3 = await fails('submit_document', {
    idempotencyKey: k('sd1'),
    ...who,
    schemaName: 'JournalEntry',
    name: a,
  });
  t.ok(
    ['APPROVAL_REQUIRED'].includes(e3.code),
    `submit_document of an item refused (${e3.code})`
  );
  t.notOk(await submitted(a));

  const p = await approver(
    'POST',
    { id, action: 'post' },
    { postedBy: 'Lan Nguyen' }
  );
  t.equal(p.status, 200, 'posted from the UI');
  t.equal(p.payload.result.posted, 2, 'both');
  t.ok((await submitted(a)) && (await submitted(b)));

  const self = await approver('GET', {}, undefined, APPROVER_TOKEN, {
    kind: 'batch',
    selfApproved: '1',
  });
  t.deepEqual(
    self.payload.batches.map((x: Json) => x.id),
    [id],
    'kind=batch&selfApproved=1 lists it'
  );

  // An agent's batch: the UI post route refuses it.
  const c = await draftJE('33.00', 'agent batch');
  const ab = await run('request_batch_approval', {
    idempotencyKey: k('ab'),
    ...who,
    documents: [{ schemaName: 'JournalEntry', name: c }],
  });
  await decide(ab.batch.id, 'Lan Nguyen');
  const p2 = await approver(
    'POST',
    { id: ab.batch.id, action: 'post' },
    { postedBy: 'Lan Nguyen' }
  );
  t.equal(p2.status, 403, 'the UI cannot post an agent’s batch');
  t.equal(
    (await getBatch(fyo, ab.batch.id))!.selfApproved,
    false,
    'an agent batch is never self-approved'
  );
});

closeTestFyo(fyo, __filename);
