/**
 * #90 (agent r219, on core2 r169b; Product/UX words-r219; the lead): a
 * sales invoice line's donor restriction through the tools.
 * - create_draft_sales_invoice items[].donorRestriction: matched whatever
 *   its case ("roof fund" is "Roof Fund"), stored and shown under the
 *   restriction's own name; a line without one has no key.
 * - One that doesn't exist: NOT_FOUND on items[i].donorRestriction, before
 *   anything is saved (create) or changed (update).
 * - The core's refusals at save name the tool's own field: a retired one
 *   items[i].donorRestriction, a purchase line the same, a loyalty
 *   redemption redeemLoyaltyPoints.
 * - update_draft_invoice replaces the lines: given again it stays, left out
 *   it goes.
 * All names and figures are made up (rule 9).
 */
import { Fyo } from 'fyo';
import { resolveSetupWizardOptions } from 'server/core';
import setupInstance from 'setup/setupInstance';
import test from 'tape';
import { closeTestFyo, getTestFyo } from 'tests/helpers';
import { decideApproval } from '../approvals';
import { AgentToolError } from '../errors';
import { invokeAgentTool } from '../invoke';
import { approvalsPostingGate } from '../postingGate';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;

const APPROVER_TOKEN = 'test-approver-token-invoicerestriction219-01';
const fyo: Fyo = getTestFyo({ postingGate: approvalsPostingGate });
let seq = 0;
const writeInput = (tool: string, input: Record<string, unknown>) => ({
  idempotencyKey: `r219-${tool}-${++seq}`,
  agentId: 'invoice-restriction-agent',
  reason: 'restricted invoice lines by tool (synthetic)',
  ...input,
});
const read = async (tool: string, input: Record<string, unknown> = {}) =>
  (await invokeAgentTool(fyo, tool, input)).result as Any;
const write = (tool: string, input: Record<string, unknown>) =>
  read(tool, writeInput(tool, input));
async function refusedTool(tool: string, input: Record<string, unknown>) {
  try {
    await invokeAgentTool(fyo, tool, writeInput(tool, input));
  } catch (e) {
    if (e instanceof AgentToolError) return e as Any;
    throw e;
  }
  throw new Error(`${tool} was not refused`);
}
const SI = 'SalesInvoice';
const ROOF = 'Roof Fund';
const OLD = 'Old Organ (synthetic)';
const DONOR = 'Brook Family (synthetic)';
const SUPPLIER = 'Paper Mill (synthetic)';
const byNumber = new Map<string, string>();
const acc = (n: string) => byNumber.get(n)!;
let expense = '';

const line = (
  item: string,
  rate: string,
  more: Record<string, unknown> = {}
) => ({
  item,
  quantity: 1,
  rate,
  tax: null,
  ...more,
});
const invoiceCount = async () =>
  (await fyo.db.getAllRaw(SI, { fields: ['name'] })).length;

test('setup: Brook Hall (synthetic) on the us-nonprofit chart; restrictions, a donor, items', async (t) => {
  process.env.PACIOLI_APPROVER_TOKEN = APPROVER_TOKEN;
  delete process.env.PACIOLI_AGENT_TOOL_TOKEN;
  const options = await resolveSetupWizardOptions(fyo, {
    country: 'United States',
    companyName: 'Brook Hall (synthetic)',
    fiscalYearStart: '2026-01-01',
    chartOfAccounts: 'us-nonprofit',
  });
  await setupInstance(':memory:', options, fyo);
  for (const r of (await fyo.db.getAllRaw('Account', {
    fields: ['name', 'accountNumber', 'accountType', 'rootType', 'isGroup'],
  })) as Any[]) {
    if (r.accountNumber) byNumber.set(String(r.accountNumber), r.name);
    if (Number(r.isGroup)) continue;
    if (r.rootType === 'Expense' && !r.accountType && !expense)
      expense = r.name;
  }
  for (const name of [ROOF, OLD])
    await write('create_donor_restriction', { name, purpose: `For ${name}` });
  const old = await fyo.doc.getDoc('DonorRestriction', OLD);
  await old.setAndSync({ disabled: true });
  await write('create_party', {
    name: DONOR,
    role: 'Customer',
    defaultAccount: acc('1150'),
  });
  await write('create_party', { name: SUPPLIER, role: 'Supplier' });
  await write('create_item', {
    name: 'Gift',
    for: 'Both',
    itemType: 'Service',
    incomeAccount: acc('4110'),
    expenseAccount: expense,
    tax: null,
  });
  await write('create_item', {
    name: 'Bake sale',
    for: 'Sales',
    itemType: 'Service',
    incomeAccount: acc('4110'),
    expenseAccount: expense,
    tax: null,
  });
  t.ok(acc('4110') && acc('1150') && expense, 'chart read');
  t.end();
});

let named = '';

test('"roof fund" is "Roof Fund": stored and shown under its own name; a line without one has no key', async (t) => {
  const out = await write('create_draft_sales_invoice', {
    party: DONOR,
    date: '2026-04-01',
    items: [
      line('Gift', '300.00', { donorRestriction: 'roof fund' }),
      line('Bake sale', '20.00'),
    ],
  });
  named = out.name as string;
  t.deepEqual(
    (out.items as Any[]).map((l) => l.donorRestriction ?? 'none'),
    [ROOF, 'none'],
    'the result: the stored name, the other line no key'
  );
  const doc = await fyo.doc.getDoc(SI, named, { skipDocumentCache: true });
  t.equal(
    ((doc as Any).items as Any[])[0].donorRestriction,
    ROOF,
    'stored as "Roof Fund"'
  );
  t.end();
});

test("a restriction that doesn't exist: NOT_FOUND on the line, nothing saved (create) or changed (update)", async (t) => {
  const before = await invoiceCount();
  const e = await refusedTool('create_draft_sales_invoice', {
    party: DONOR,
    date: '2026-04-02',
    items: [
      line('Bake sale', '10.00'),
      line('Gift', '50.00', { donorRestriction: 'Roof Repairs' }),
    ],
  });
  t.deepEqual(
    [e.code, e.details?.field, e.message],
    [
      'NOT_FOUND',
      'items[1].donorRestriction',
      'items[1].donorRestriction: there is no donor restriction "Roof Repairs". See list_donor_restrictions for the names. Nothing was saved.',
    ],
    'create: refused on the line'
  );
  t.equal(await invoiceCount(), before, 'nothing saved');
  const u = await refusedTool('update_draft_invoice', {
    schemaName: SI,
    name: named,
    party: DONOR,
    date: '2026-04-01',
    items: [line('Gift', '300.00', { donorRestriction: 'Roof Repairs' })],
  });
  t.equal(
    u.message,
    'items[0].donorRestriction: there is no donor restriction "Roof Repairs". See list_donor_restrictions for the names. The draft is unchanged.',
    'update: the draft is unchanged'
  );
  const doc = await fyo.doc.getDoc(SI, named, { skipDocumentCache: true });
  t.deepEqual(
    ((doc as Any).items as Any[]).map((l) => l.donorRestriction ?? null),
    [ROOF, null],
    'still as it was'
  );
  t.end();
});

test("the core's refusals at save name the tool's own field", async (t) => {
  const retired = await refusedTool('create_draft_sales_invoice', {
    party: DONOR,
    date: '2026-04-03',
    items: [
      line('Bake sale', '10.00'),
      line('Gift', '40.00', { donorRestriction: OLD }),
    ],
  });
  t.deepEqual(
    [retired.details?.reason, retired.details?.field],
    ['RESTRICTION_DISABLED', 'items[1].donorRestriction'],
    'a retired one: on items[1]'
  );
  const bill = await write('create_draft_purchase_invoice', {
    party: SUPPLIER,
    date: '2026-04-03',
    items: [line('Gift', '15.00')],
  });
  const purchase = await refusedTool('update_draft_invoice', {
    schemaName: 'PurchaseInvoice',
    name: bill.name,
    party: SUPPLIER,
    date: '2026-04-03',
    items: [line('Gift', '15.00', { donorRestriction: ROOF })],
  });
  t.deepEqual(
    [purchase.details?.reason, purchase.details?.field],
    ['RESTRICTION_NOT_ALLOWED', 'items[0].donorRestriction'],
    'a purchase line: on items[0]'
  );

  await write('create_loyalty_program', {
    name: 'Brook Friends (synthetic)',
    fromDate: '2026-01-01',
    toDate: '2099-12-31',
    tiers: [{ name: 'Friend', pointsPerUnit: 1, minimumSpent: '0.00' }],
    pointValue: 0.01,
    expiryDays: 365,
    expenseAccount: expense,
  });
  await write('set_customer_loyalty_program', {
    party: DONOR,
    program: 'Brook Friends (synthetic)',
  });
  const earn = await write('create_draft_sales_invoice', {
    party: DONOR,
    date: '2026-04-04',
    items: [line('Gift', '500.00')],
  });
  const req = await write('request_approval', {
    schemaName: SI,
    name: earn.name,
  });
  await decideApproval(
    fyo,
    req.approval.id,
    {
      decision: 'approve',
      approverId: 'human-1',
      approverKind: 'human',
      reason: 'checked',
    },
    APPROVER_TOKEN
  );
  await write('submit_document', { schemaName: SI, name: earn.name });
  const loyalty = await refusedTool('create_draft_sales_invoice', {
    party: DONOR,
    date: '2026-04-05',
    items: [line('Gift', '100.00', { donorRestriction: ROOF })],
    redeemLoyaltyPoints: 50,
  });
  t.deepEqual(
    [loyalty.details?.reason, loyalty.details?.field],
    ['RESTRICTION_NOT_ALLOWED', 'redeemLoyaltyPoints'],
    "a loyalty redemption: the tool's own field, bare"
  );
  t.end();
});

test('update_draft_invoice replaces the lines: given again it stays, left out it goes', async (t) => {
  const kept = await write('update_draft_invoice', {
    schemaName: SI,
    name: named,
    party: DONOR,
    date: '2026-04-01',
    items: [line('Gift', '320.00', { donorRestriction: 'ROOF FUND' })],
  });
  t.deepEqual(
    (kept.items as Any[]).map((l) => l.donorRestriction ?? 'none'),
    [ROOF],
    'given again (any case): kept, as stored'
  );
  const dropped = await write('update_draft_invoice', {
    schemaName: SI,
    name: named,
    party: DONOR,
    date: '2026-04-01',
    items: [line('Gift', '320.00')],
  });
  t.deepEqual(
    (dropped.items as Any[]).map((l) => l.donorRestriction ?? 'none'),
    ['none'],
    'left out: gone'
  );
  t.end();
});

test('close', async (t) => {
  await closeTestFyo(fyo, __filename);
  t.end();
});
