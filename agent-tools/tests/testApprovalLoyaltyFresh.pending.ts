/* eslint-disable -- a spec in waiting: *.spec.ts files are eslint-ignored; this line goes with the rename. */
/**
 * #86 (lead r102): an approval's freshness covers what posting checks for a
 * loyalty redemption. A redeeming sales-invoice draft whose program is
 * switched off or used up after its request reads stale, in words that name
 * the program, before anyone decides; approving it is refused
 * (APPROVAL_STALE, as for a posting that differs); the same for a batch
 * item and a batch's decision; a program switched back on (by the owner, or
 * by the core when a redemption is cancelled below the limit) reads fresh
 * again; the posting refusal is unchanged. Synthetic company.
 *
 * NOT RUN YET: these pins fail until agent-dev's #86 approval-core commit
 * (`describeApproval` and its decide path in approvals.ts, `describeBatch`
 * and the batch decide in batches.ts). That commit turns them on by
 * renaming this file to testApprovalLoyaltyFresh.spec.ts (same folder),
 * dropping the eslint-disable line and raising MIN_SPEC_FILES by one. Until
 * then it sits outside the default pattern (`./**\/tests/**\/*.spec.ts`):
 * type-checked, not run.
 * The pins read the drift words anywhere in the answer, so the field that
 * carries them is agent-dev's choice.
 */
import test from 'tape';
import { closeTestFyo, getTestFyo, setupTestFyo } from 'tests/helpers';
import { handleApprovalsRequest } from '../approverHttp';
import { AgentToolError } from '../errors';
import { invokeAgentTool } from '../invoke';
import { approvalsPostingGate } from '../postingGate';

const APPROVER_TOKEN = 'test-approver-token-loyalty-fresh-86-0001';
const fyo = getTestFyo({ postingGate: approvalsPostingGate });
setupTestFyo(fyo, __filename);

test('setup: approver token for this file', (t) => {
  process.env.PACIOLI_APPROVER_TOKEN = APPROVER_TOKEN;
  delete process.env.PACIOLI_AGENT_TOOL_TOKEN;
  t.end();
});

const who = { agentId: 'fresh-agent', reason: 'loyalty freshness test' };
let seq = 0;
const k = (label: string) => `alf-${label}-${++seq}`;

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;

async function run(tool: string, input: Record<string, unknown>): Promise<Any> {
  return (await invokeAgentTool(fyo, tool, input)).result;
}
const write = (tool: string, input: Record<string, unknown>) =>
  run(tool, { idempotencyKey: k(tool), ...who, ...input });
async function refusal(
  tool: string,
  input: Record<string, unknown>
): Promise<AgentToolError> {
  try {
    await write(tool, input);
  } catch (err) {
    if (err instanceof AgentToolError) return err;
    throw err;
  }
  throw new Error(`${tool} unexpectedly succeeded`);
}

/** The approver's decision on an approval (APR-…) or a batch (APB-…). */
const decide = (id: string) =>
  handleApprovalsRequest(
    {
      method: 'POST',
      id,
      action: 'decide',
      body: {
        decision: 'approve',
        approverId: 'human-1',
        approverKind: 'human',
        reason: 'checked',
      },
      headers: { authorization: `Bearer ${APPROVER_TOKEN}` },
    },
    { getFyo: () => fyo }
  );
async function decided(id: string) {
  const out = await decide(id);
  if (out.status !== 200) throw new Error(JSON.stringify(out.payload));
}
const request = async (name: string, action?: 'cancel') =>
  (
    await write('request_approval', {
      schemaName: 'SalesInvoice',
      name,
      ...(action ? { action } : {}),
    })
  ).approval.id as string;
const requestBatch = async (names: string[]) =>
  (
    await write('request_batch_approval', {
      documents: names.map((name) => ({ schemaName: 'SalesInvoice', name })),
    })
  ).batch.id as string;
const approval = (id: string) => run('get_approval', { id });
const batch = (id: string) =>
  run('get_batch_approval', { id, checkCurrent: true });
const submit = (name: string) =>
  write('submit_document', { schemaName: 'SalesInvoice', name });
const draft = (rate: string, redeem = 0) =>
  write('create_draft_sales_invoice', {
    party: 'Loyal',
    date: '2026-10-05',
    items: [{ item: 'Beans', quantity: 1, rate, tax: null }],
    ...(redeem ? { redeemLoyaltyPoints: redeem } : {}),
  });
const statusOf = async (name: string) =>
  (await fyo.db.get('SalesInvoice', name, ['submitted'])).submitted
    ? 'posted'
    : 'draft';
const program = () =>
  fyo.doc.getDoc('LoyaltyProgram', 'Club', { skipDocumentCache: true });
const switchTo = async (isEnabled: boolean) =>
  (await program()).setAndSync('isEnabled', isEnabled);
const text = (x: unknown) => JSON.stringify(x);

const OFF = /loyalty program Club is disabled/;

test('a program, an enrolled customer with 1000 points earned', async (t) => {
  const expense = (
    (await fyo.db.getAllRaw('Account', {
      fields: ['name'],
      filters: { isGroup: false, rootType: 'Expense' },
      limit: 1,
    })) as Any[]
  )[0].name as string;
  await write('create_party', { name: 'Loyal', role: 'Customer' });
  await write('create_item', {
    name: 'Beans',
    for: 'Both',
    itemType: 'Service',
    incomeAccount: 'Service',
    expenseAccount: 'Cost of Goods Sold',
    tax: null,
  });
  await write('create_loyalty_program', {
    name: 'Club',
    fromDate: '2020-01-01',
    toDate: '2099-12-31',
    tiers: [{ name: 'Member', pointsPerUnit: 1, minimumSpent: '0.00' }],
    pointValue: 0.01,
    expiryDays: 365,
    expenseAccount: expense,
  });
  await write('set_customer_loyalty_program', {
    party: 'Loyal',
    program: 'Club',
  });
  const earn = await draft('1000.00');
  await decided(await request(earn.name));
  await submit(earn.name);
  t.equal(
    (await run('get_customer_loyalty', { party: 'Loyal' })).points,
    1000,
    '1000 points earned'
  );
});

test('an approval: switched off → stale, named; approve refused; back on → fresh', async (t) => {
  const inv = await draft('200.00', 100);
  const id = await request(inv.name);
  const before = await approval(id);
  t.equal(before.effectiveStatus, 'pending', 'pending while the program is on');
  t.doesNotMatch(text(before), OFF, 'no drift words while on');

  await switchTo(false);
  const off = await approval(id);
  t.equal(off.effectiveStatus, 'stale', 'stale once the program is off');
  t.match(text(off), OFF, 'in words that name the program');

  const refused = await decide(id);
  t.notEqual(refused.status, 200, 'approve refused');
  t.match(text(refused.payload), /APPROVAL_STALE/, 'as APPROVAL_STALE');
  t.match(text(refused.payload), OFF, 'naming the program');
  t.equal((await approval(id)).status, 'pending', 'nothing was decided');

  await switchTo(true);
  const on = await approval(id);
  t.equal(on.effectiveStatus, 'pending', 'switched back on: fresh again');
  t.doesNotMatch(text(on), OFF, 'the words go too');
  await decided(id);
  t.equal((await approval(id)).effectiveStatus, 'approved', 'approved');

  // Approved, then switched off: the approval reads stale and posting
  // refuses as it always did.
  await switchTo(false);
  const after = await approval(id);
  t.equal(after.effectiveStatus, 'stale', 'an approved one goes stale too');
  t.match(text(after), OFF, 'named');
  const err = await refusal('submit_document', {
    schemaName: 'SalesInvoice',
    name: inv.name,
  });
  t.equal(err.code, 'APPROVAL_STALE', 'posting refusal unchanged');
  t.match(err.message, OFF, 'and names the program');
  t.equal(await statusOf(inv.name), 'draft', 'nothing posted');

  await switchTo(true);
  t.equal(
    (await approval(id)).effectiveStatus,
    'approved',
    'back on: approved again'
  );
  await submit(inv.name);
  t.equal(await statusOf(inv.name), 'posted', 'and it posts');
});

test('a batch item: switched off → stale, named; approve refused; back on → fresh', async (t) => {
  const inv = await draft('150.00', 100);
  const plain = await draft('50.00');
  const id = await requestBatch([inv.name, plain.name]);
  const before = await batch(id);
  t.equal(before.effectiveStatus, 'pending', 'pending while the program is on');
  t.doesNotMatch(text(before), OFF, 'no drift words while on');

  await switchTo(false);
  const off = await batch(id);
  t.equal(off.effectiveStatus, 'stale', 'stale once the program is off');
  t.match(text(off), OFF, 'in words that name the program');
  t.match(text(off), new RegExp(inv.name), 'and the item');

  const refused = await decide(id);
  t.notEqual(refused.status, 200, "the batch's approve refused");
  t.match(text(refused.payload), /APPROVAL_STALE/, 'as APPROVAL_STALE');
  t.match(text(refused.payload), OFF, 'naming the program');

  await switchTo(true);
  const on = await batch(id);
  t.equal(on.effectiveStatus, 'pending', 'switched back on: fresh again');
  t.doesNotMatch(text(on), OFF, 'the words go too');
  await decided(id);
  const out = await write('submit_batch', { batchId: id });
  t.equal(out.posted, 2, 'both post');
});

test('used up → stale, named with its count; the core switching it back on → fresh', async (t) => {
  const used = Number((await program()).used ?? 0);
  t.equal(used, 2, 'two redemptions posted so far');
  const limit = used + 1;
  await (await program()).setAndSync('maximumUse', limit);
  const USED_UP = new RegExp(
    `loyalty program Club is used up \\(${limit} of ${limit} uses\\)`
  );

  const single = await draft('120.00', 100);
  const id = await request(single.name);
  const inBatch = await draft('130.00', 100);
  const batchId = await requestBatch([inBatch.name]);

  // Another redemption posts and reaches the limit: the core switches the
  // program off.
  const other = await draft('100.00', 100);
  await decided(await request(other.name));
  await submit(other.name);
  t.deepEqual(
    [
      Boolean((await program()).isEnabled),
      Boolean((await program()).disabledByUsage),
    ],
    [false, true],
    'the core switched it off at its limit'
  );

  const a = await approval(id);
  t.equal(a.effectiveStatus, 'stale', 'the approval reads stale');
  t.match(text(a), USED_UP, `"used up (${limit} of ${limit} uses)"`);
  const b = await batch(batchId);
  t.equal(b.effectiveStatus, 'stale', 'the batch reads stale');
  t.match(text(b), USED_UP, 'with the same words');
  const refused = await decide(id);
  t.notEqual(refused.status, 200, 'approve refused');
  t.match(text(refused.payload), USED_UP, 'naming the program and its count');

  // Cancelling the redemption that used it up: the core switches it back
  // on (below its limit, disabled by usage).
  await decided(await request(other.name, 'cancel'));
  await write('cancel_document', {
    schemaName: 'SalesInvoice',
    name: other.name,
  });
  t.equal(
    Boolean((await program()).isEnabled),
    true,
    'the core switched it on'
  );
  t.equal(
    (await approval(id)).effectiveStatus,
    'pending',
    'the approval is fresh'
  );
  t.equal(
    (await batch(batchId)).effectiveStatus,
    'pending',
    'the batch is fresh'
  );
});

test('cleanup', async (t) => {
  delete process.env.PACIOLI_APPROVER_TOKEN;
  await closeTestFyo(fyo, __filename);
  t.end();
});
