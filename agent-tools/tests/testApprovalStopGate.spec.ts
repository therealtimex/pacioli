/**
 * Task os1 (ga1 FU 1): the approval and batch pages now say every reason in
 * one stop; the gate behind Approve is unchanged. Here, the route the page's
 * Approve calls (POST /api/approvals/:id/decide, handleApprovalsRequest),
 * called directly, refuses each reason as before and decides nothing:
 * - a single approval: the record changed outside Pacioli (APPROVAL_INVALID),
 *   the draft changed since the request (APPROVAL_STALE), an account it
 *   posts to disabled (ACCOUNT_DISABLED);
 * - a batch: the same three, and superseded (CONFLICT, reason SUPERSEDED).
 * Pinned elsewhere, unchanged: a line on the other side's VAT template
 * (testPricingDraftsVn: 422 VAT_TEMPLATE_WRONG_SIDE); a document that
 * doesn't balance is refused at request (testBatchSummaryFx:
 * VALIDATION_ERROR), at decide since task gb1 (testBatchDecideUnbalanced:
 * VALIDATION_ERROR, UNBALANCED) and at posting; a lapsed approval posts
 * nothing (testDiscardLapse).
 * Synthetic US company.
 */
import { resolveSetupWizardOptions } from 'server/core';
import setupInstance from 'setup/setupInstance';
import test from 'tape';
import { getTestFyo } from 'tests/helpers';
import { handleApprovalsRequest } from '../approverHttp';
import { AGENT_APPROVAL_BATCH } from '../batches';
import { invokeAgentTool } from '../invoke';
import { approvalsPostingGate } from '../postingGate';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;
const TOKEN = 'test-approver-token-approval-stop-gate-01';
const fyo = getTestFyo({ postingGate: approvalsPostingGate });
let seq = 0;
const read = async (tool: string, input: Record<string, unknown> = {}) =>
  (await invokeAgentTool(fyo, tool, input)).result as Any;
const write = (tool: string, input: Record<string, unknown>) =>
  read(tool, {
    idempotencyKey: `approval-stop-gate-${++seq}`,
    agentId: 'stop-gate-agent',
    reason: 'approval stop gate test',
    ...input,
  });
const setDisabled = (name: string, disabled: boolean) =>
  fyo.db.update('Account', { name, disabled } as never);
const invoice = async () =>
  (
    await write('create_draft_sales_invoice', {
      party: 'Stop Customer',
      date: '2026-03-10',
      items: [{ item: 'Consulting', quantity: 1, rate: '100.00', tax: null }],
    })
  ).name as string;

/** Approve through the page's route, as the page's Approve button does. */
const approve = async (id: string) =>
  (await handleApprovalsRequest(
    {
      method: 'POST',
      id,
      action: 'decide',
      body: {
        decision: 'approve',
        approverId: 'Stop Approver (sample)',
        approverKind: 'human',
        reason: 'looks right (sample)',
      },
      headers: { authorization: `Bearer ${TOKEN}` },
    } as Any,
    { getFyo: () => fyo }
  )) as { status: number; payload: Any };
const refusal = (r: { status: number; payload: Any }) => [
  r.status,
  r.payload?.code,
  r.payload?.details?.reason ?? r.payload?.details?.coreCode ?? null,
];
const singleStatus = async (id: string) =>
  (await fyo.db.get('AgentApproval', id)).status;
const batchStatus = async (id: string) =>
  (await fyo.db.get(AGENT_APPROVAL_BATCH, id)).status;

test('setup: a US company; a service item on "Service"', async (t) => {
  process.env.PACIOLI_APPROVER_TOKEN = TOKEN;
  delete process.env.PACIOLI_AGENT_TOOL_TOKEN;
  const options = await resolveSetupWizardOptions(fyo, {
    country: 'United States',
    companyName: 'Approval Stop Gate Co (sample)',
    fiscalYearStart: '2026-01-01',
  });
  await setupInstance(':memory:', options, fyo);
  await write('create_party', { name: 'Stop Customer', role: 'Customer' });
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

test('a single approval: each reason refused by the route, nothing decided', async (t) => {
  // The record changed outside Pacioli.
  const a = await invoice();
  const ra = (
    await write('request_approval', { schemaName: 'SalesInvoice', name: a })
  ).approval.id as string;
  const row = await fyo.db.get('AgentApproval', ra);
  const fake = JSON.parse(row.snapshot as string);
  fake.grandTotal = '1.00';
  await fyo.db.update('AgentApproval', {
    name: ra,
    snapshot: JSON.stringify(fake),
  } as never);
  t.deepEqual(
    refusal(await approve(ra)),
    [403, 'APPROVAL_INVALID', null],
    'integrity: APPROVAL_INVALID'
  );
  t.equal(await singleStatus(ra), 'pending', 'integrity: nothing decided');

  // The draft changed since the request.
  const b = await invoice();
  const rb = (
    await write('request_approval', { schemaName: 'SalesInvoice', name: b })
  ).approval.id as string;
  await write('update_draft_invoice', {
    schemaName: 'SalesInvoice',
    name: b,
    party: 'Stop Customer',
    date: '2026-03-10',
    items: [{ item: 'Consulting', quantity: 2, rate: '100.00', tax: null }],
  });
  t.deepEqual(
    refusal(await approve(rb)),
    [409, 'APPROVAL_STALE', null],
    'changed: APPROVAL_STALE'
  );
  t.equal(await singleStatus(rb), 'pending', 'changed: nothing decided');

  // An account it posts to disabled since the request.
  const c = await invoice();
  const rc = (
    await write('request_approval', { schemaName: 'SalesInvoice', name: c })
  ).approval.id as string;
  await setDisabled('Service', true);
  try {
    t.deepEqual(
      refusal(await approve(rc)),
      [409, 'ACCOUNT_DISABLED', null],
      'posts to disabled: ACCOUNT_DISABLED'
    );
    t.equal(await singleStatus(rc), 'pending', 'disabled: nothing decided');
  } finally {
    await setDisabled('Service', false);
  }
  const ok = await approve(rc);
  t.equal(ok.status, 200, 'enabled again: the same request approves');
  t.end();
});

test('a batch: each reason refused by the route, nothing decided', async (t) => {
  const batchOf = async () => {
    const name = await invoice();
    const req = await write('request_batch_approval', {
      documents: [{ schemaName: 'SalesInvoice', name }],
    });
    return { name, id: req.batch.id as string };
  };

  // Integrity: the stored hash no longer matches its items.
  const x = await batchOf();
  await fyo.db.update(AGENT_APPROVAL_BATCH, {
    name: x.id,
    batchHash: '0'.repeat(64),
  } as never);
  fyo.doc.removeFromCache(AGENT_APPROVAL_BATCH, x.id);
  t.deepEqual(
    refusal(await approve(x.id)),
    [403, 'APPROVAL_INVALID', null],
    'integrity: APPROVAL_INVALID'
  );
  t.equal(await batchStatus(x.id), 'pending', 'integrity: nothing decided');

  // Superseded by a newer request (as batches.ts records it).
  const y = await batchOf();
  await fyo.db.update(AGENT_APPROVAL_BATCH, {
    name: y.id,
    supersededBy: 'APB-9999',
  } as never);
  fyo.doc.removeFromCache(AGENT_APPROVAL_BATCH, y.id);
  t.deepEqual(
    refusal(await approve(y.id)),
    [409, 'CONFLICT', 'SUPERSEDED'],
    'superseded: CONFLICT, SUPERSEDED'
  );
  t.equal(await batchStatus(y.id), 'pending', 'superseded: nothing decided');

  // A document changed since the request.
  const z = await batchOf();
  await write('update_draft_invoice', {
    schemaName: 'SalesInvoice',
    name: z.name,
    party: 'Stop Customer',
    date: '2026-03-10',
    items: [{ item: 'Consulting', quantity: 3, rate: '100.00', tax: null }],
  });
  t.deepEqual(
    refusal(await approve(z.id)),
    [409, 'APPROVAL_STALE', null],
    'changed: APPROVAL_STALE'
  );
  t.equal(await batchStatus(z.id), 'pending', 'changed: nothing decided');

  // An account a document posts to, disabled since the request.
  const w = await batchOf();
  await setDisabled('Service', true);
  try {
    t.deepEqual(
      refusal(await approve(w.id)),
      [409, 'ACCOUNT_DISABLED', null],
      'posts to disabled: ACCOUNT_DISABLED'
    );
    t.equal(await batchStatus(w.id), 'pending', 'disabled: nothing decided');
  } finally {
    await setDisabled('Service', false);
  }
  t.equal(
    (await approve(w.id)).status,
    200,
    'enabled again: the same batch approves'
  );
  t.end();
});

test('cleanup: the approver token as before; the company closed', async () => {
  delete process.env.PACIOLI_APPROVER_TOKEN;
  await fyo.close();
});
