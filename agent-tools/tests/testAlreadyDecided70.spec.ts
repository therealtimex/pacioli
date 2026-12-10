/**
 * #70 (agent r197): a decision on an approval already decided (tab A
 * approved it, tab B still shows it waiting) is refused as before, CONFLICT
 * and nothing changes, but the refusal now carries data: reason
 * ALREADY_DECIDED, the approval, its decision, who decided, decidedAt and
 * decidedOn in the company's zone, and whether it was the caller's own
 * sign-in. Synthetic data only.
 */
import test from 'tape';
import { closeTestFyo, getTestFyo, setupTestFyo } from 'tests/helpers';
import { makeCredential } from 'server/credentials';
import { handleApprovalsRequest } from '../approverHttp';
import { AGENT_APPROVAL } from '../approvals';
import { runInCompany } from '../companyContext';
import { invokeAgentTool } from '../invoke';
import { approvalsPostingGate } from '../postingGate';
import { setCompanyTimeZone } from '../selfApproval';

const APPROVER_TOKEN = 'test-approver-token-decided70-0123456789';
const ZONE = 'Asia/Ho_Chi_Minh';

const fyo = getTestFyo({ postingGate: approvalsPostingGate });
setupTestFyo(fyo, __filename);

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;

const who = { agentId: 'decided70-agent', reason: 'issue 70 test' };
let seq = 0;
const k = (label: string) => `decided70-${label}-${++seq}`;

async function run(tool: string, input: Record<string, unknown>): Promise<Any> {
  return (await invokeAgentTool(fyo, tool, input)).result;
}

async function decide(
  id: string,
  decision: 'approve' | 'reject',
  opts: { token?: string; approverId?: string; reason?: string } = {}
): Promise<{ status: number; payload: Any }> {
  return handleApprovalsRequest(
    {
      method: 'POST',
      id,
      action: 'decide',
      body: {
        decision,
        approverId: opts.approverId ?? 'human-1',
        approverKind: 'human',
        reason: opts.reason ?? `${decision} in test`,
      },
      headers: { authorization: `Bearer ${opts.token ?? APPROVER_TOKEN}` },
    },
    { getFyo: () => fyo }
  ) as Promise<{ status: number; payload: Any }>;
}

let expense = '';
async function draftJE(amount: string): Promise<string> {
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
    date: '2026-05-01',
    userRemark: 'issue 70',
    accounts: [
      { account: expense, debit: fyo.pesa(amount), credit: fyo.pesa(0) },
      { account: 'Cash', debit: fyo.pesa(0), credit: fyo.pesa(amount) },
    ],
  });
  await je.sync();
  return je.name as string;
}

async function requested(amount: string): Promise<string> {
  const name = await draftJE(amount);
  const req = await run('request_approval', {
    idempotencyKey: k('r'),
    ...who,
    schemaName: 'JournalEntry',
    name,
  });
  return req.approval.id as string;
}

/** What a refused decision must leave as it was. */
async function state(id: string, table = AGENT_APPROVAL) {
  return JSON.stringify([
    await fyo.db.count('AccountingLedgerEntry'),
    await fyo.db.getAllRaw(table, { fields: ['*'], filters: { name: id } }),
  ]);
}

/** decidedAt's wall clock in Ho Chi Minh (UTC+7 all year), computed apart. */
function hcmWall(iso: string): string {
  const d = new Date(new Date(iso).getTime() + 7 * 3600 * 1000);
  return d.toISOString().slice(0, 19);
}

test('setup: approver token; the company in Ho Chi Minh City', async (t) => {
  process.env.PACIOLI_APPROVER_TOKEN = APPROVER_TOKEN;
  delete process.env.PACIOLI_AGENT_TOOL_TOKEN;
  await setCompanyTimeZone(fyo, {
    value: ZONE,
    approverId: 'human-1',
    approverKind: 'human',
    reason: 'issue 70 test',
  });
  t.end();
});

test('approve on A, then reject on B (the same sign-in): refused with the data, nothing changes', async (t) => {
  const id = await requested('70.01');
  const a = await decide(id, 'approve');
  t.equal(a.status, 200, 'A approves');
  const decidedAt = a.payload.approval?.decidedAt ?? a.payload.decidedAt;
  const before = await state(id);
  const b = await decide(id, 'reject');
  t.deepEqual(
    [b.status, b.payload.code, b.payload.details?.reason],
    [409, 'CONFLICT', 'ALREADY_DECIDED'],
    'B: 409 CONFLICT, reason ALREADY_DECIDED'
  );
  const d = b.payload.details;
  t.deepEqual(
    [d.approval, d.decision, d.status, d.decidedBy, d.timeZone, d.sameSignIn],
    [
      id,
      'approved',
      'approved',
      { name: 'human-1', approverKind: 'human', approverId: 'human-1' },
      ZONE,
      true,
    ],
    'the approval, its decision, who (kind and name only), the zone, the same sign-in'
  );
  t.ok(
    typeof d.decidedAt === 'string' && /Z$/.test(d.decidedAt),
    `decidedAt is the ISO instant (${String(d.decidedAt)})`
  );
  if (decidedAt) t.equal(d.decidedAt, decidedAt, 'decidedAt is A’s');
  t.equal(
    d.decidedOn,
    hcmWall(d.decidedAt),
    'decidedOn: its wall clock in Ho Chi Minh'
  );
  t.deepEqual(
    Object.keys(d).sort(),
    [
      'approval',
      'decidedAt',
      'decidedBy',
      'decidedOn',
      'decision',
      'field',
      'reason',
      'sameSignIn',
      'status',
      'timeZone',
    ],
    'no more than these (no credential id)'
  );
  // The approval's detail (describeApproval, as the lists give it): the
  // decider the page labels (approverKind and approverId, DeciderLabel).
  const listed = (
    (await handleApprovalsRequest(
      {
        method: 'GET',
        id,
        body: undefined,
        headers: { authorization: `Bearer ${APPROVER_TOKEN}` },
      },
      { getFyo: () => fyo }
    )) as Any
  ).payload.approval?.decision;
  t.deepEqual(
    [d.decidedBy.name, d.decidedBy.approverKind],
    [listed?.approverId, listed?.approverKind],
    'decidedBy.name is the name the approvals list shows'
  );
  t.equal(
    b.payload.error,
    `Approval ${id} was already approved by human-1 at ${d.decidedAt}; decisions are final.`,
    'the words as before, without "Ask the agent": it was their own sign-in'
  );
  t.equal(
    await state(id),
    before,
    'the ledger row count and the approval’s row are unchanged'
  );
});

test('reject on A, then approve on B: refused the same way, nothing posts', async (t) => {
  const id = await requested('70.02');
  t.equal((await decide(id, 'reject')).status, 200, 'A rejects');
  const before = await state(id);
  const b = await decide(id, 'approve');
  const d = b.payload.details ?? {};
  t.deepEqual(
    [
      b.status,
      d.reason,
      d.decision,
      d.sameSignIn,
      d.decidedOn === hcmWall(d.decidedAt),
    ],
    [409, 'ALREADY_DECIDED', 'rejected', true, true],
    'B: refused, the decision rejected'
  );
  t.equal(await state(id), before, 'unchanged');
});

test('the owner approved; a named approver then rejects: refused, decided by the owner, "Ask the agent" kept', async (t) => {
  const made = await makeCredential(
    fyo,
    { kind: 'approver', fullName: 'Example Second Approver' },
    { approverId: 'human-1', approverKind: 'human', reason: 'issue 70 test' }
  );
  const id = await requested('70.03');
  t.equal((await decide(id, 'approve')).status, 200, 'the owner approves');
  const before = await state(id);
  // A person's sign-in is the request's company's (the server runs each
  // request inside it).
  const ctx = {
    id: 'main',
    fyo: () => fyo,
    approverToken: () => APPROVER_TOKEN,
    agentToken: () => undefined,
  };
  const b = await runInCompany(ctx, () =>
    decide(id, 'reject', {
      token: made.token,
      approverId: 'Example Second Approver',
    })
  );
  const d = b.payload.details ?? {};
  t.deepEqual(
    [b.status, d.reason, d.decision, d.decidedBy, d.sameSignIn],
    [
      409,
      'ALREADY_DECIDED',
      'approved',
      { name: 'human-1', approverKind: 'human', approverId: 'human-1' },
      false,
    ],
    'refused: the owner decided it, not this sign-in'
  );
  t.equal(
    b.payload.error,
    `Approval ${id} was already approved by human-1 at ${d.decidedAt}; decisions are final. Ask the agent to request a new approval if the document should be reconsidered.`,
    'the words exactly as before'
  );
  const raw = JSON.stringify(b.payload);
  t.deepEqual(
    [
      raw.includes(APPROVER_TOKEN),
      raw.includes(made.token),
      raw.includes(made.credential.id),
      /"owner"/.test(raw),
    ],
    [false, false, false, false],
    'no key, token or sign-in id in the refusal'
  );
  t.equal(await state(id), before, 'unchanged');
});

test('a named approver approved; the owner then rejects: decidedBy names that person', async (t) => {
  const made = await makeCredential(
    fyo,
    { kind: 'approver', fullName: 'Example Third Approver' },
    { approverId: 'human-1', approverKind: 'human', reason: 'issue 70 test' }
  );
  const ctx = {
    id: 'main',
    fyo: () => fyo,
    approverToken: () => APPROVER_TOKEN,
    agentToken: () => undefined,
  };
  const id = await requested('70.07');
  const a = await runInCompany(ctx, () =>
    decide(id, 'approve', {
      token: made.token,
      approverId: 'Example Third Approver',
    })
  );
  t.equal(a.status, 200, 'the named approver approves');
  const before = await state(id);
  const b = await decide(id, 'reject');
  const d = b.payload.details ?? {};
  t.deepEqual(
    [b.status, d.reason, d.decidedBy, d.sameSignIn],
    [
      409,
      'ALREADY_DECIDED',
      {
        name: 'Example Third Approver',
        approverKind: 'human',
        approverId: 'Example Third Approver',
      },
      false,
    ],
    'refused: decided by that person, by name; not the owner’s sign-in'
  );
  const raw = JSON.stringify(b.payload);
  t.deepEqual(
    [raw.includes(made.token), raw.includes(made.credential.id)],
    [false, false],
    'not their token, not their sign-in id'
  );
  t.equal(await state(id), before, 'unchanged');
});

test('the same decision again (a replay) is still answered, not refused', async (t) => {
  const id = await requested('70.04');
  t.equal((await decide(id, 'approve', { reason: 'same' })).status, 200);
  const again = await decide(id, 'approve', { reason: 'same' });
  t.deepEqual(
    [again.status, again.payload.replayed],
    [200, true],
    'replayed, as before'
  );
});

test('a batch: approve, then reject: refused with the same data', async (t) => {
  const names = [await draftJE('70.05'), await draftJE('70.06')];
  const req = await run('request_batch_approval', {
    idempotencyKey: k('b'),
    ...who,
    documents: names.map((name) => ({ schemaName: 'JournalEntry', name })),
  });
  const id = req.batch.id as string;
  t.equal((await decide(id, 'approve')).status, 200, 'A approves the batch');
  const before = await state(id, 'AgentApprovalBatch');
  const b = await decide(id, 'reject');
  const d = b.payload.details ?? {};
  t.deepEqual(
    [b.status, b.payload.code, d.reason, d.approval, d.decision, d.sameSignIn],
    [409, 'CONFLICT', 'ALREADY_DECIDED', id, 'approved', true],
    'refused, with the data'
  );
  t.equal(
    b.payload.error,
    `Approval batch ${id} was already approved by human-1 at ${d.decidedAt}; decisions are final.`,
    'the batch words as before'
  );
  t.equal(d.decidedOn, hcmWall(d.decidedAt), 'decidedOn in Ho Chi Minh');
  t.equal(await state(id, 'AgentApprovalBatch'), before, 'unchanged');
});

closeTestFyo(fyo, __filename);
