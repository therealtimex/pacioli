/**
 * agent-dev's review of core-dev's 8220d3d2 (lead team-032ae6ad): an account
 * disabled after a draft was approved.
 * - A batch: get_batch_approval { checkCurrent: true } names it before Post
 *   (postsToDisabled; the batch stays approved, not stale); submit_batch
 *   stops at it (ACCOUNT_DISABLED); the refusal is recorded under the batch;
 *   a discard lapses the batch.
 * - A single approval: submit_document refused, recorded; a discard lapses
 *   it. Enabled again, an approved draft posts with no new approval.
 * - The till: a close whose cash out goes to a disabled account is 409
 *   ACCOUNT_DISABLED, nothing recorded; another account closes it.
 * Synthetic US company; accounts disabled directly, as core-dev's
 * testDisabledAccountPosting does (set_account_disabled refuses while
 * drafts name the account).
 */
import { resolveSetupWizardOptions } from 'server/core';
import setupInstance from 'setup/setupInstance';
import test from 'tape';
import { getTestFyo } from 'tests/helpers';
import { decideApproval } from '../approvals';
import { handleApprovalsRequest } from '../approverHttp';
import { decideBatch } from '../batches';
import { AgentToolError } from '../errors';
import { invokeAgentTool } from '../invoke';
import { approvalsPostingGate } from '../postingGate';
import { handleTillRequest } from '../till/tillHttp';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;
const TOKEN = 'test-approver-token-disabled-refusals-01';
const fyo = getTestFyo({ postingGate: approvalsPostingGate });
let seq = 0;
const read = async (tool: string, input: Record<string, unknown> = {}) =>
  (await invokeAgentTool(fyo, tool, input)).result as Any;
const write = (tool: string, input: Record<string, unknown>) =>
  read(tool, {
    idempotencyKey: `disabled-refusals-${++seq}`,
    agentId: 'disabled-agent',
    reason: 'disabled refusals test',
    ...input,
  });
async function fails(tool: string, input: Record<string, unknown>) {
  try {
    await write(tool, input);
  } catch (err) {
    if (err instanceof AgentToolError) return err as Any;
    throw err;
  }
  throw new Error(`${tool} unexpectedly succeeded`);
}
const human = {
  decision: 'approve' as const,
  approverId: 'human-1',
  approverKind: 'human' as const,
  reason: 'ok',
};
const setDisabled = (name: string, disabled: boolean) =>
  fyo.db.update('Account', { name, disabled } as never);
const invoice = async () =>
  (
    await write('create_draft_sales_invoice', {
      party: 'Disabled Customer',
      date: '2026-03-10',
      items: [{ item: 'Consulting', quantity: 1, rate: '100.00', tax: null }],
    })
  ).name as string;

test('setup: a US company; a service item on "Service"', async (t) => {
  process.env.PACIOLI_APPROVER_TOKEN = TOKEN;
  delete process.env.PACIOLI_AGENT_TOOL_TOKEN;
  const options = await resolveSetupWizardOptions(fyo, {
    country: 'United States',
    companyName: 'Disabled Refusals Co',
    fiscalYearStart: '2026-01-01',
  });
  await setupInstance(':memory:', options, fyo);
  await write('create_party', { name: 'Disabled Customer', role: 'Customer' });
  await write('create_item', {
    name: 'Consulting',
    for: 'Sales',
    itemType: 'Service',
    incomeAccount: 'Service',
    expenseAccount: 'Cost of Goods Sold',
    tax: null,
  });
  t.pass('ready');
});

test('a batch approved, then its income account disabled: named before Post, stopped, recorded, the batch lapses on discard', async (t) => {
  const inv = await invoice();
  const req = await write('request_batch_approval', {
    documents: [{ schemaName: 'SalesInvoice', name: inv }],
  });
  const id = req.batch.id as string;
  await decideBatch(fyo, id, human, TOKEN);
  await setDisabled('Service', true);
  const shown = await read('get_batch_approval', { id, checkCurrent: true });
  t.deepEqual(
    [shown.effectiveStatus, shown.postsToDisabled],
    [
      'approved',
      [{ schemaName: 'SalesInvoice', name: inv, accounts: ['Service'] }],
    ],
    'checkCurrent names the disabled account; the batch is still approved (not stale)'
  );
  const ui = (await handleApprovalsRequest(
    {
      method: 'GET',
      id,
      query: {},
      headers: { authorization: `Bearer ${TOKEN}` },
    } as Any,
    { getFyo: () => fyo }
  )) as { status: number; payload: Any };
  t.deepEqual(
    [
      ui.status,
      ui.payload.batch.effectiveStatus,
      ui.payload.batch.postsToDisabled,
    ],
    [
      200,
      'approved',
      [{ schemaName: 'SalesInvoice', name: inv, accounts: ['Service'] }],
    ],
    "the UI's batch detail (approved, before Post) names it too (lead r42)"
  );
  const out = await write('submit_batch', { batchId: id });
  t.deepEqual(
    [out.posted, out.stoppedAt?.code],
    [0, 'ACCOUNT_DISABLED'],
    'submit_batch stops at it'
  );
  t.deepEqual(
    (await read('get_batch_approval', { id })).submitRefusals.map(
      (r: Any) => r.code
    ),
    ['ACCOUNT_DISABLED'],
    'the refusal is recorded under the batch'
  );
  const gone = await write('discard_draft', {
    schemaName: 'SalesInvoice',
    name: inv,
  });
  t.deepEqual(
    gone.lapsed,
    [{ id, kind: 'batch', code: 'ACCOUNT_DISABLED' }],
    'discarded: the batch lapses'
  );
  await setDisabled('Service', false);
});

test('a single approval: refused, recorded, lapses on discard; another, enabled again, posts with no new approval', async (t) => {
  const a = await invoice();
  const ra = await write('request_approval', {
    schemaName: 'SalesInvoice',
    name: a,
  });
  await decideApproval(fyo, ra.approval.id, human, TOKEN);
  const b = await invoice();
  const rb = await write('request_approval', {
    schemaName: 'SalesInvoice',
    name: b,
  });
  await decideApproval(fyo, rb.approval.id, human, TOKEN);
  await setDisabled('Service', true);
  // verifier-2 r61 note 1, lead r58: a single approval's detail names it
  // before Post too, in the batch's shape; the lists don't check.
  const named = [
    { schemaName: 'SalesInvoice', name: a, accounts: ['Service'] },
  ];
  const one = await read('get_approval', { id: ra.approval.id });
  t.deepEqual(
    [one.effectiveStatus, one.postsToDisabled],
    ['approved', named],
    'get_approval names the disabled account; still approved (not stale)'
  );
  const detail = (await handleApprovalsRequest(
    {
      method: 'GET',
      id: ra.approval.id,
      query: {},
      headers: { authorization: `Bearer ${TOKEN}` },
    } as Any,
    { getFyo: () => fyo }
  )) as { status: number; payload: Any };
  t.deepEqual(
    [detail.status, detail.payload.approval?.postsToDisabled],
    [200, named],
    "the UI's approval detail names it too, in the batch's shape"
  );
  const listed = (
    await read('list_approvals', { schemaName: 'SalesInvoice', name: a })
  ).approvals[0];
  t.equal(
    listed.postsToDisabled,
    undefined,
    'the list skips the check (no posting per row), as for postsDifferently'
  );
  const refused = await fails('submit_document', {
    schemaName: 'SalesInvoice',
    name: a,
  });
  t.deepEqual(
    [refused.code, refused.details?.accounts],
    ['ACCOUNT_DISABLED', ['Service']],
    'submit_document refused, naming the account'
  );
  const gone = await write('discard_draft', {
    schemaName: 'SalesInvoice',
    name: a,
  });
  t.deepEqual(
    gone.lapsed,
    [{ id: ra.approval.id, kind: 'approval', code: 'ACCOUNT_DISABLED' }],
    'discarded: the approval lapses'
  );
  await setDisabled('Service', false);
  t.equal(
    (await read('get_approval', { id: rb.approval.id })).postsToDisabled,
    undefined,
    'enabled again: nothing named'
  );
  const posted = await write('submit_document', {
    schemaName: 'SalesInvoice',
    name: b,
  });
  t.ok(posted, 'enabled again: the other posts under its approval');
});

test('the till: a cash out to a disabled account is 409 ACCOUNT_DISABLED, nothing recorded; another account closes it', async (t) => {
  const parent = (await fyo.getValue(
    'Account',
    'Bank',
    'parentAccount'
  )) as string;
  await fyo.doc
    .getNewDoc('Account', {
      name: 'Second Bank',
      parentAccount: parent,
      rootType: 'Asset',
      accountType: 'Bank',
      isGroup: false,
    })
    .sync();
  const banks = (
    (await fyo.db.getAllRaw('Account', {
      fields: ['name'],
      filters: { accountType: ['in', ['Bank', 'Cash']], isGroup: false },
      orderBy: 'name',
      order: 'asc',
    })) as Any[]
  )
    .map((r) => r.name as string)
    .filter((n) => n !== 'Cash');
  t.ok(banks.length >= 2, `two accounts to move cash to (${banks.join(', ')})`);
  const auth = { authorization: `Bearer ${TOKEN}` };
  const till = (parts: string[], body: Record<string, unknown>) =>
    handleTillRequest(
      { method: 'POST', parts, body, headers: auth },
      { getFyo: () => fyo }
    ) as Promise<{ status: number; payload: Any }>;
  const opened = await till([], {
    idempotencyKey: 'disabled-till-open-1',
    openedBy: 'Bo',
    openingCount: [{ denomination: '50', count: 3 }],
  });
  const s = opened.payload.session.name;
  await till([s, 'sales'], {
    idempotencyKey: 'disabled-till-sale-1',
    customer: 'Disabled Customer',
    draftedBy: 'Bo',
    lines: [{ item: 'Consulting', quantity: 1 }],
    payments: [{ method: 'Cash', amount: '100.00' }],
  });
  await setDisabled(banks[0], true);
  const count = [{ denomination: '50', count: 5 }];
  const refused = await till([s, 'close'], {
    idempotencyKey: 'disabled-till-close-1',
    closedBy: 'Bo',
    closingCount: count,
    cashOut: { account: banks[0], amount: '100' },
  });
  t.deepEqual(
    [refused.status, refused.payload.code, refused.payload.details?.accounts],
    [409, 'ACCOUNT_DISABLED', [banks[0]]],
    `409 ACCOUNT_DISABLED (${String(refused.payload.error).slice(0, 120)})`
  );
  t.equal(
    (await read('get_till_session', { name: s })).session.status,
    'open',
    'nothing recorded'
  );
  const closed = await till([s, 'close'], {
    idempotencyKey: 'disabled-till-close-2',
    closedBy: 'Bo',
    closingCount: count,
    cashOut: { account: banks[1], amount: '100' },
  });
  t.equal(
    closed.status,
    200,
    `another account: closed (${closed.payload.batch?.id})`
  );
  await setDisabled(banks[0], false);
});

test('cleanup', async () => {
  await fyo.close();
});
