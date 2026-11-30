/**
 * lead (core2 r9 follow-ups): a posting into a group account, as the agent
 * sees it (the account, where it came from, how to fix it);
 * list_group_account_references; get_received_not_billed; their views.
 * Synthetic US company.
 */
import { resolveSetupWizardOptions } from 'server/core';
import setupInstance from 'setup/setupInstance';
import test from 'tape';
import { getTestFyo } from 'tests/helpers';
import { decideApproval } from '../approvals';
import { AgentToolError } from '../errors';
import { invokeAgentTool } from '../invoke';
import { approvalsPostingGate } from '../postingGate';
import { handleViewRequest, ViewRoute } from '../viewHttp';

const APPROVER_TOKEN = 'test-approver-token-group-accounts-0001';
const fyo = getTestFyo({ postingGate: approvalsPostingGate });

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;
let seq = 0;
const who = { agentId: 'group-agent', reason: 'group accounts test' };
const read = async (tool: string, input: Record<string, unknown> = {}) =>
  (await invokeAgentTool(fyo, tool, input)).result as Any;
const write = (tool: string, input: Record<string, unknown>) =>
  read(tool, {
    idempotencyKey: `group-accounts-${tool}-${++seq}`,
    ...who,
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
async function approve(schemaName: string, name: string) {
  const req = await write('request_approval', { schemaName, name });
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
}
async function post(schemaName: string, name: string) {
  await approve(schemaName, name);
  return write('submit_document', { schemaName, name });
}
const view = (route: ViewRoute, query: Record<string, string> = {}) =>
  handleViewRequest(
    {
      method: 'GET',
      route,
      params: {},
      query,
      headers: { authorization: `Bearer ${APPROVER_TOKEN}` },
    },
    { getFyo: () => fyo }
  ) as Promise<Any>;

test('setup: a US company; an item whose income account is a leaf', async (t) => {
  process.env.PACIOLI_APPROVER_TOKEN = APPROVER_TOKEN;
  delete process.env.PACIOLI_AGENT_TOOL_TOKEN;
  const options = await resolveSetupWizardOptions(fyo, {
    country: 'United States',
    companyName: 'Group Tools Co',
    fiscalYearStart: '2026-01-01',
  });
  await setupInstance(':memory:', options, fyo);
  await write('create_party', { name: 'Group Customer', role: 'Customer' });
  await write('create_party', { name: 'Group Supplier', role: 'Supplier' });
  await write('create_account', {
    name: 'Desk Sales',
    parentAccount: 'Income',
    isGroup: false,
  });
  await write('create_item', {
    name: 'Desk',
    for: 'Sales',
    itemType: 'Service',
    incomeAccount: 'Desk Sales',
    expenseAccount: 'Cost of Goods Sold',
    tax: null,
  });
  t.deepEqual(
    (await read('list_group_account_references')).references,
    [],
    'no references to a group yet'
  );
});

let draft = '';

test('a posting into a group: the account, where, and the fix', async (t) => {
  const inv = await write('create_draft_sales_invoice', {
    party: 'Group Customer',
    date: '2026-03-01',
    items: [{ item: 'Desk', quantity: 1, rate: '100.00', tax: null }],
  });
  draft = inv.name;
  await approve('SalesInvoice', draft);
  // The account becomes a group after the draft (as an imported chart can
  // make it; no tool does this).
  const acc = await fyo.doc.getDoc('Account', 'Desk Sales');
  await acc.setAndSync('isGroup', true);
  const refs = await read('list_group_account_references');
  t.deepEqual(
    refs.references,
    [
      {
        schemaName: 'Item',
        name: 'Desk',
        fieldname: 'incomeAccount',
        account: 'Desk Sales',
        fix: 'update_item incomeAccount',
      },
    ],
    'list_group_account_references: the item, with the tool that fixes it'
  );
  t.equal(refs.entriesOnGroups, 0, 'no ledger entries on a group');
  const refused = await fails('submit_document', {
    schemaName: 'SalesInvoice',
    name: draft,
  });
  t.deepEqual(
    [
      refused.code,
      refused.details.coreCode,
      refused.details.groupAccounts,
      /Desk Sales/.test(refused.message),
      /update_item/.test(refused.message),
      /list_group_account_references/.test(refused.message),
      // verifier-2 r55 notes 1-2: what the agent can do, and the approval.
      /send the draft's lines again/.test(refused.message) &&
        /request approval again/.test(refused.message),
    ],
    [
      'BUSINESS_RULE_VIOLATION',
      'GROUP_ACCOUNT_POSTING',
      ['Desk Sales'],
      true,
      true,
      true,
      true,
    ],
    `the account, where it came from, and the fix (${refused.message})`
  );

  const leaf = (
    await write('create_account', {
      name: 'Desk Sales Retail',
      parentAccount: 'Desk Sales',
      isGroup: false,
    })
  ).account.name;
  await write('update_item', { name: 'Desk', incomeAccount: leaf });
  t.deepEqual(
    (await read('list_group_account_references')).references,
    [],
    'update_item to a leaf under it: no reference left'
  );
  const view1 = await view('group-account-references');
  t.deepEqual(
    [view1.status, view1.payload.groupAccountReferences.references],
    [200, []],
    '/api/view/group-account-references'
  );
});

test('get_received_not_billed: by receipt, with a price difference; it ties', async (t) => {
  await write('create_item', {
    name: 'Crate',
    for: 'Both',
    itemType: 'Product',
    incomeAccount: 'Sales',
    tax: null,
    trackItem: true,
  });
  const prec = await write('create_draft_purchase_receipt', {
    party: 'Group Supplier',
    date: '2026-03-05',
    items: [{ item: 'Crate', quantity: 5, location: 'Stores', rate: '10.00' }],
  });
  await post('PurchaseReceipt', prec.name);
  const open = await read('get_received_not_billed', { asOf: '2026-03-31' });
  t.deepEqual(
    [
      open.receipts.map((r: Any) => [r.receipt, r.received, r.billed, r.open]),
      open.balance,
      open.ties,
    ],
    [[[prec.name, '50.00', '0.00', '50.00']], '50.00', true],
    'received, not billed: 50.00 open, and it ties'
  );
  t.deepEqual(
    (await read('get_received_not_billed', { asOf: '2026-03-04' })).receipts,
    [],
    'as at the day before: nothing'
  );
  const bill = await write('draft_invoice_from_receipt', {
    receipt: prec.name,
  });
  await write('update_draft_invoice', {
    schemaName: 'PurchaseInvoice',
    name: bill.name,
    party: 'Group Supplier',
    date: '2026-03-05',
    items: [{ item: 'Crate', quantity: 5, rate: '11.00', tax: null }],
  });
  await post('PurchaseInvoice', bill.name);
  const after = await read('get_received_not_billed', { asOf: '2026-03-31' });
  const r = after.receipts[0];
  t.deepEqual(
    [
      r?.invoices,
      r?.open,
      r?.priceDifferences.map((p: Any) => [
        p.item,
        p.receiptRate,
        p.invoiceRate,
        p.quantity,
        p.difference,
      ]),
      after.ties,
    ],
    [[bill.name], '-5.00', [['Crate', '10.00', '11.00', 5, '5.00']], true],
    `billed at 11.00: a price difference of 5.00 (${JSON.stringify(after)})`
  );
  const v = await view('received-not-billed', { asOf: '2026-03-31' });
  t.deepEqual(
    [v.status, v.payload.receivedNotBilled.ties],
    [200, true],
    '/api/view/received-not-billed'
  );
  t.equal((await view('received-not-billed', {})).status, 400, 'no asOf: 400');
});

test('cleanup', async () => {
  await fyo.close();
});
