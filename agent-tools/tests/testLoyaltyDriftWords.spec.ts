/**
 * #86 (lead r102 item 4): the posting refusal of a redeeming draft whose
 * loyalty program went away after its approval names the program, and says
 * which way it went: "is disabled" when the owner switched it off, "is used
 * up (N of N uses)" when the core switched it off at its use limit. The
 * refusal itself is unchanged (APPROVAL_STALE, nothing posts). An owner's
 * explicit switch clears the core's provenance, so a used-up program the
 * owner switches on and off again reads "disabled". Synthetic company.
 */
import test from 'tape';
import { closeTestFyo, getTestFyo, setupTestFyo } from 'tests/helpers';
import { handleApprovalsRequest } from '../approverHttp';
import { AgentToolError } from '../errors';
import { invokeAgentTool } from '../invoke';
import { approvalsPostingGate } from '../postingGate';

const APPROVER_TOKEN = 'test-approver-token-loyalty-drift-words-01';
const fyo = getTestFyo({ postingGate: approvalsPostingGate });
setupTestFyo(fyo, __filename);

test('setup: approver token for this file', (t) => {
  process.env.PACIOLI_APPROVER_TOKEN = APPROVER_TOKEN;
  delete process.env.PACIOLI_AGENT_TOOL_TOKEN;
  t.end();
});

const who = { agentId: 'drift-agent', reason: 'loyalty drift words test' };
let seq = 0;
const k = (label: string) => `ldw-${label}-${++seq}`;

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

async function approve(name: string) {
  const req = await write('request_approval', {
    schemaName: 'SalesInvoice',
    name,
  });
  const out = await handleApprovalsRequest(
    {
      method: 'POST',
      id: req.approval.id,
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
  if (out.status !== 200) throw new Error(JSON.stringify(out.payload));
}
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
  await approve(earn.name);
  await submit(earn.name);
  t.equal(
    (await run('get_customer_loyalty', { party: 'Loyal' })).points,
    1000,
    '1000 points earned'
  );
});

test('switched off by the owner after the approval: "is disabled"', async (t) => {
  const inv = await draft('200.00', 100);
  await approve(inv.name);
  await switchTo(false);
  const err = await refusal('submit_document', {
    schemaName: 'SalesInvoice',
    name: inv.name,
  });
  t.equal(err.code, 'APPROVAL_STALE', 'refused as before');
  t.match(
    err.message,
    /\(loyalty program Club is disabled\)\. Nothing was posted\./,
    `names the program, the owner's switch (${err.message})`
  );
  t.doesNotMatch(err.message, /used up/, 'not "used up"');
  t.equal(await statusOf(inv.name), 'draft', 'nothing posted');

  await switchTo(true);
  await submit(inv.name);
  t.equal(await statusOf(inv.name), 'posted', 'switched back on, it posts');
});

let usedUp = '';
let limit = 0;

test('used up after the approval: "is used up (N of N uses)"', async (t) => {
  const used = Number((await program()).used ?? 0);
  t.equal(used, 1, 'one redemption posted so far');
  limit = used + 1;
  await (await program()).setAndSync('maximumUse', limit);

  const inv = await draft('200.00', 100);
  await approve(inv.name);
  usedUp = inv.name;

  // Another redemption posts and reaches the limit: the core switches the
  // program off and records that it did.
  const other = await draft('100.00', 100);
  await approve(other.name);
  await submit(other.name);
  const p = await program();
  t.deepEqual(
    [Number(p.used), Boolean(p.isEnabled), Boolean(p.disabledByUsage)],
    [limit, false, true],
    'the core switched it off at its limit'
  );

  const err = await refusal('submit_document', {
    schemaName: 'SalesInvoice',
    name: inv.name,
  });
  t.equal(err.code, 'APPROVAL_STALE', 'refused as before');
  t.match(
    err.message,
    new RegExp(
      `\\(loyalty program Club is used up \\(${limit} of ${limit} uses\\)\\)\\. Nothing was posted\\.`
    ),
    `names the program and its count (${err.message})`
  );
  t.doesNotMatch(err.message, /is disabled/, 'not "disabled"');
  t.equal(await statusOf(inv.name), 'draft', 'nothing posted');
});

test('the owner\'s own switch clears the core\'s: "is disabled" again', async (t) => {
  await switchTo(true);
  await switchTo(false);
  const p = await program();
  t.deepEqual(
    [Number(p.used), Boolean(p.isEnabled), Boolean(p.disabledByUsage)],
    [limit, false, false],
    "off by the owner's hand now"
  );
  const err = await refusal('submit_document', {
    schemaName: 'SalesInvoice',
    name: usedUp,
  });
  t.equal(err.code, 'APPROVAL_STALE', 'refused');
  t.match(
    err.message,
    /\(loyalty program Club is disabled\)/,
    `"disabled" (${err.message})`
  );
  t.doesNotMatch(err.message, /used up/, 'not "used up"');
});

test('cleanup', async (t) => {
  delete process.env.PACIOLI_APPROVER_TOKEN;
  await closeTestFyo(fyo, __filename);
  t.end();
});
