/**
 * #35 meets #11 (Spike 08 core r4): the approval UI's own path (drafts a
 * person made there, self-approved and posted from the UI) refuses a
 * document dated in a locked period exactly as the agent path does
 * (PERIOD_LOCKED). A synthetic India company (tests/helpers).
 *
 * - A UI request, self-approved before the lock: posting it from the UI
 *   after the lock is refused, nothing posts, the approval stays unused.
 * - A UI batch, self-approved before the lock: posting it from the UI stops
 *   at its first locked document, nothing posts.
 * - After the lock: requesting from the UI, and self-approving a request
 *   made before, are refused too.
 * - Reopened (with a reason), the same UI request posts.
 *
 * All names and figures are made up (shared rule 9).
 */
import test from 'tape';
import { closeTestFyo, getTestFyo, setupTestFyo } from 'tests/helpers';
import { handleApprovalsRequest } from '../approverHttp';
import { approvalsPostingGate } from '../postingGate';

const APPROVER_TOKEN = 'test-approver-token-lockui-0123456789';
const PERSON = 'Lan Nguyen';

const fyo = getTestFyo({ postingGate: approvalsPostingGate });
setupTestFyo(fyo, __filename);

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Json = any;

const approver = (
  method: string,
  route: { id?: string; action?: 'decide' | 'request' | 'post' },
  body: unknown = undefined
): Promise<{ status: number; payload: Json }> =>
  handleApprovalsRequest(
    {
      method,
      ...route,
      body,
      headers: { authorization: `Bearer ${APPROVER_TOKEN}` },
    },
    { getFyo: () => fyo }
  ) as Promise<{ status: number; payload: Json }>;

const lock = (lockDate: string | null, reason: string, reopen?: boolean) =>
  approver(
    'POST',
    { id: 'period-lock' },
    {
      lockDate,
      ...(reopen ? { reopen } : {}),
      approverId: PERSON,
      approverKind: 'human',
      reason,
    }
  );

const selfApprove = (id: string) =>
  approver(
    'POST',
    { id, action: 'decide' },
    {
      decision: 'approve',
      approverId: PERSON,
      approverKind: 'human',
      reason: 'my own draft, checked',
    }
  );

let expense = '';
async function draftJE(date: string, amount: string) {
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
    date,
    userRemark: `UI draft ${date}`,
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

const requestOne = (name: string) =>
  approver(
    'POST',
    { action: 'request' },
    {
      draftedBy: PERSON,
      reason: `UI draft ${name}`,
      schemaName: 'JournalEntry',
      name,
    }
  );

const ids: Record<string, string> = {};
const docs: Record<string, string> = {};

test('setup: UI requests self-approved, then May locked', async (t) => {
  process.env.PACIOLI_APPROVER_TOKEN = APPROVER_TOKEN;
  delete process.env.PACIOLI_AGENT_TOOL_TOKEN;

  docs.single = await draftJE('2026-05-10', '120.00');
  const one = await requestOne(docs.single);
  t.equal(one.status, 201, 'a UI request');
  ids.single = one.payload.approval.id;
  t.equal((await selfApprove(ids.single)).status, 200, 'self-approved');

  docs.batchMay = await draftJE('2026-05-12', '130.00');
  docs.batchJune = await draftJE('2026-06-05', '140.00');
  const batch = await approver(
    'POST',
    { action: 'request' },
    {
      draftedBy: PERSON,
      reason: 'two UI drafts',
      documents: [docs.batchMay, docs.batchJune].map((name) => ({
        schemaName: 'JournalEntry',
        name,
      })),
    }
  );
  t.equal(batch.status, 201, 'a UI batch');
  ids.batch = batch.payload.batch.id;
  t.equal((await selfApprove(ids.batch)).status, 200, 'self-approved');

  docs.pending = await draftJE('2026-05-20', '150.00');
  const pending = await requestOne(docs.pending);
  ids.pending = pending.payload.approval.id;

  const locked = await lock('2026-05-31', 'May reported');
  t.deepEqual(
    [locked.status, locked.payload.after],
    [200, '2026-05-31'],
    'the books closed up to 31 May'
  );
});

test('the UI posts nothing dated in the locked period', async (t) => {
  const one = await approver(
    'POST',
    { id: ids.single, action: 'post' },
    { postedBy: PERSON }
  );
  t.deepEqual(
    [one.status, one.payload.code, one.payload.details?.lockDate],
    [409, 'PERIOD_LOCKED', '2026-05-31'],
    'a self-approved UI request, posted from the UI: PERIOD_LOCKED'
  );
  t.notOk(await submitted(docs.single), 'not posted');
  const shown = await approver('GET', { id: ids.single });
  t.deepEqual(
    [shown.payload.approval.status, shown.payload.approval.effectiveStatus],
    ['approved', 'approved'],
    'its approval stays approved and unused'
  );

  const batch = await approver(
    'POST',
    { id: ids.batch, action: 'post' },
    { postedBy: PERSON }
  );
  t.deepEqual(
    [
      batch.status,
      batch.payload.result.posted,
      batch.payload.result.stoppedAt?.code,
    ],
    [200, 0, 'PERIOD_LOCKED'],
    'a self-approved UI batch, posted from the UI: stops at the May draft, nothing posted'
  );
  t.ok(
    !(await submitted(docs.batchMay)) && !(await submitted(docs.batchJune)),
    'neither draft posted'
  );

  const late = await draftJE('2026-05-25', '160.00');
  const req = await requestOne(late);
  t.deepEqual(
    [req.status, req.payload.code],
    [409, 'PERIOD_LOCKED'],
    'requesting a May draft from the UI: refused'
  );
  const decided = await selfApprove(ids.pending);
  t.deepEqual(
    [decided.status, decided.payload.code],
    [409, 'PERIOD_LOCKED'],
    'self-approving a May request made before the lock: refused'
  );
});

test('reopened with a reason, the same UI request and batch post', async (t) => {
  const reopened = await lock(null, 'May bank charges to add', true);
  t.deepEqual(
    [reopened.status, reopened.payload.action],
    [200, 'reopen'],
    'reopened'
  );
  const one = await approver(
    'POST',
    { id: ids.single, action: 'post' },
    { postedBy: PERSON }
  );
  t.equal(one.status, 200, 'the UI request posts');
  t.ok(await submitted(docs.single), 'posted');
  const batch = await approver(
    'POST',
    { id: ids.batch, action: 'post' },
    { postedBy: PERSON }
  );
  t.deepEqual(
    [batch.status, batch.payload.result.posted],
    [200, 2],
    'the UI batch posts both'
  );
});

closeTestFyo(fyo, __filename);
