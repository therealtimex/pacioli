/**
 * agent-dev's N1–N3/N5 (review of core-dev-2's batch previews, lead
 * team-fa900460): a batch document that wasn't edited but posts
 * differently now.
 * - N1: a stock batch posted out of order: the refusal says the draft
 *   wasn't edited, names the line, and says to post the batch in order or
 *   request it again; in order, it posts.
 * - N3: a shipment whose cost moved (a back-dated receipt): refused under
 *   the batch, recorded, discarded, the batch lapsed.
 * - N2: a payment whose write-off account moved: refused "posts
 *   differently", recorded, discarded, the batch lapsed.
 * - N5: get_batch_approval says why it's stale (staleBecause).
 * Synthetic US company.
 */
import { resolveSetupWizardOptions } from 'server/core';
import setupInstance from 'setup/setupInstance';
import test from 'tape';
import { getTestFyo } from 'tests/helpers';
import { decideApproval } from '../approvals';
import { handleApprovalsRequest } from '../approverHttp';
import { AgentToolError } from '../errors';
import { invokeAgentTool } from '../invoke';
import { approvalsPostingGate } from '../postingGate';

const APPROVER_TOKEN = 'test-approver-token-batch-moved-0001';
const fyo = getTestFyo({ postingGate: approvalsPostingGate });

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;
let seq = 0;
const who = { agentId: 'moved-agent', reason: 'batch moved test' };
const read = async (tool: string, input: Record<string, unknown> = {}) =>
  (await invokeAgentTool(fyo, tool, input)).result as Any;
const write = (tool: string, input: Record<string, unknown>) =>
  read(tool, { idempotencyKey: `moved-${tool}-${++seq}`, ...who, ...input });
async function fails(tool: string, input: Record<string, unknown>) {
  try {
    await write(tool, input);
  } catch (err) {
    if (err instanceof AgentToolError) return err as Any;
    throw err;
  }
  throw new Error(`${tool} unexpectedly succeeded`);
}
async function post(schemaName: string, name: string) {
  const req = await write('request_approval', { schemaName, name });
  await decideApproval(
    fyo,
    req.approval.id,
    {
      decision: 'approve',
      approverId: 'human-1',
      approverKind: 'human',
      reason: 'ok',
    },
    APPROVER_TOKEN
  );
  return write('submit_document', { schemaName, name });
}
async function batch(documents: { schemaName: string; name: string }[]) {
  const req = await write('request_batch_approval', { documents });
  const decided = await handleApprovalsRequest(
    {
      method: 'POST',
      id: req.batch.id,
      action: 'decide',
      body: {
        decision: 'approve',
        approverId: 'human-1',
        approverKind: 'human',
        reason: 'ok',
      },
      headers: { authorization: `Bearer ${APPROVER_TOKEN}` },
    },
    { getFyo: () => fyo }
  );
  if (decided.status !== 200) throw new Error(JSON.stringify(decided.payload));
  return req.batch.id as string;
}
const shipment = (quantity: number, date: string) =>
  write('create_draft_shipment', {
    party: 'Moved Customer',
    date,
    items: [{ item: 'Gear', quantity, location: 'Stores' }],
  });

test('setup: a US company; Gear in two lots (5 @ 10.00, 5 @ 20.00)', async (t) => {
  process.env.PACIOLI_APPROVER_TOKEN = APPROVER_TOKEN;
  delete process.env.PACIOLI_AGENT_TOOL_TOKEN;
  const options = await resolveSetupWizardOptions(fyo, {
    country: 'United States',
    companyName: 'Moved Tools Co',
    fiscalYearStart: '2026-01-01',
  });
  await setupInstance(':memory:', options, fyo);
  await write('create_party', { name: 'Moved Supplier', role: 'Supplier' });
  await write('create_party', { name: 'Moved Customer', role: 'Customer' });
  await write('create_item', {
    name: 'Gear',
    for: 'Both',
    itemType: 'Product',
    incomeAccount: 'Sales',
    tax: null,
    trackItem: true,
  });
  for (const [date, rate] of [
    ['2026-03-01', '10.00'],
    ['2026-03-02', '20.00'],
  ]) {
    const pr = await write('create_draft_purchase_receipt', {
      party: 'Moved Supplier',
      date,
      items: [{ item: 'Gear', quantity: 5, location: 'Stores', rate }],
    });
    await post('PurchaseReceipt', pr.name);
  }
  t.pass('ready');
});

test('N1: a stock batch posted out of order: not edited, the line named; in order it posts', async (t) => {
  const s1 = await shipment(3, '2026-03-10');
  const s2 = await shipment(3, '2026-03-10');
  const id = await batch([
    { schemaName: 'Shipment', name: s1.name },
    { schemaName: 'Shipment', name: s2.name },
  ]);
  const early = await fails('submit_document', {
    schemaName: 'Shipment',
    name: s2.name,
  });
  t.deepEqual(
    [early.code, early.details.unedited, early.details.field],
    ['APPROVAL_STALE', true, 'name'],
    'APPROVAL_STALE, unedited'
  );
  t.ok(
    early.message.includes(`${s2.name} wasn't edited`) &&
      /approved, .* now/.test(early.message) &&
      early.message.includes('Post the batch in order, or request it again'),
    `the second shipment first: not edited, the line named, the way out (${early.message})`
  );
  const out = await write('submit_batch', { batchId: id });
  t.deepEqual([out.posted, out.stoppedAt], [2, null], 'in order: both post');
});

test('N3: a shipment whose cost moved: refused under the batch, recorded, discarded, the batch lapsed', async (t) => {
  const s3 = await shipment(2, '2026-03-12');
  const id = await batch([{ schemaName: 'Shipment', name: s3.name }]);
  // A back-dated receipt at 5.00 comes first in FIFO: the cost moves.
  const pr = await write('create_draft_purchase_receipt', {
    party: 'Moved Supplier',
    date: '2026-03-01',
    items: [{ item: 'Gear', quantity: 5, location: 'Stores', rate: '5.00' }],
  });
  await post('PurchaseReceipt', pr.name);
  const shown = await read('get_batch_approval', { id, checkCurrent: true });
  t.deepEqual(
    [shown.effectiveStatus, shown.staleBecause],
    ['stale', 'changed'],
    'N5: stale, and why'
  );
  const out = await write('submit_batch', { batchId: id });
  t.deepEqual(
    [
      out.posted,
      out.stoppedAt?.code,
      /wasn't edited/.test(out.stoppedAt?.error),
    ],
    [0, 'APPROVAL_STALE', true],
    `refused: not edited (${out.stoppedAt?.error})`
  );
  t.deepEqual(
    (await read('get_batch_approval', { id })).submitRefusals.map(
      (r: Any) => r.code
    ),
    ['APPROVAL_STALE'],
    'recorded under the batch (its rows unchanged)'
  );
  const gone = await write('discard_draft', {
    schemaName: 'Shipment',
    name: s3.name,
  });
  t.deepEqual(
    gone.lapsed,
    [{ id, kind: 'batch', code: 'APPROVAL_STALE' }],
    'discarded: the batch lapses'
  );
});

test('N2: a payment whose write-off account moved: posts differently, recorded, discarded, the batch lapsed', async (t) => {
  const expense = (
    (await fyo.db.getAllRaw('Account', {
      fields: ['name'],
      filters: { isGroup: false, rootType: 'Expense' },
      orderBy: 'name',
      order: 'asc',
      limit: 2,
    })) as Any[]
  ).map((r) => r.name as string);
  await write('create_item', {
    name: 'Service',
    for: 'Sales',
    itemType: 'Service',
    incomeAccount: 'Service',
    expenseAccount: 'Cost of Goods Sold',
    tax: null,
  });
  const inv = await write('create_draft_sales_invoice', {
    party: 'Moved Customer',
    date: '2026-03-20',
    items: [{ item: 'Service', quantity: 1, rate: '100.00', tax: null }],
  });
  await post('SalesInvoice', inv.name);
  await fyo.singles.AccountingSettings!.setAndSync({
    writeOffAccount: expense[0],
  });
  const pay = fyo.doc.getNewDoc('Payment', {
    party: 'Moved Customer',
    date: new Date('2026-03-21T00:00:00Z'),
    paymentType: 'Receive',
    paymentMethod: 'Cash',
    account: 'Debtors',
    paymentAccount: 'Cash',
    amount: fyo.pesa(99),
    writeoff: fyo.pesa(1),
  });
  await pay.append('for', {
    referenceType: 'SalesInvoice',
    referenceName: inv.name,
    amount: fyo.pesa(100),
  });
  await pay.sync();
  const id = await batch([{ schemaName: 'Payment', name: pay.name! }]);
  await fyo.singles.AccountingSettings!.setAndSync({
    writeOffAccount: expense[1],
  });
  const shown = await read('get_batch_approval', { id, checkCurrent: true });
  t.deepEqual(
    [shown.effectiveStatus, shown.staleBecause],
    ['stale', 'posts differently'],
    'N5: stale because it posts differently'
  );
  const out = await write('submit_batch', { batchId: id });
  t.deepEqual(
    [
      out.posted,
      out.stoppedAt?.code,
      /posts differently/.test(out.stoppedAt?.error),
    ],
    [0, 'APPROVAL_STALE', true],
    `refused: posts differently (${out.stoppedAt?.error})`
  );
  const gone = await write('discard_draft', {
    schemaName: 'Payment',
    name: pay.name,
  });
  t.deepEqual(
    gone.lapsed,
    [{ id, kind: 'batch', code: 'APPROVAL_STALE' }],
    'discarded: the batch lapses'
  );
  t.equal(
    (await read('get_batch_approval', { id })).effectiveStatus,
    'lapsed',
    'the batch shows lapsed'
  );
});

test('cleanup', async () => {
  await fyo.close();
});
