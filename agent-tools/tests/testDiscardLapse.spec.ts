/**
 * Lead's discard rule (after #19): decisions stay final; what changes is
 * what "would post it" means for discard_draft.
 * - A stale approval (the draft changed) doesn't block the discard.
 * - Approved, current, never refused: still blocked.
 * - Approved, current, a submit refused under it: discarded; the approval
 *   (or the whole batch) lapses, shown in get_approval / get_batch_approval,
 *   its decision unchanged. A lapsed batch posts none of its other drafts.
 * - An approval's own refusal (pending) is not recorded.
 * - #11: a lapse is not an approval: no approver action, the decision and
 *   its signature as they were.
 * The refusal at submit is #19's: a receipt drafted from an invoice that
 * another receipt has since received in full. Synthetic US company.
 */
import { draftStockTransferFromInvoice } from 'models/inventory/stockLinks';
import { resolveSetupWizardOptions } from 'server/core';
import setupInstance from 'setup/setupInstance';
import test from 'tape';
import { getTestFyo } from 'tests/helpers';
import { decideApproval } from '../approvals';
import { handleApprovalsRequest } from '../approverHttp';
import { AgentToolError } from '../errors';
import { invokeAgentTool } from '../invoke';
import { approvalsPostingGate } from '../postingGate';
import { listApproverActions } from '../selfApproval';

const APPROVER_TOKEN = 'test-approver-token-discard-lapse-0001';
const fyo = getTestFyo({ postingGate: approvalsPostingGate });

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;
let seq = 0;
const who = { agentId: 'lapse-agent', reason: 'discard rule test' };
const read = async (tool: string, input: Record<string, unknown> = {}) =>
  (await invokeAgentTool(fyo, tool, input)).result as Any;
const write = (tool: string, input: Record<string, unknown>) =>
  read(tool, {
    idempotencyKey: `discard-lapse-${tool}-${++seq}`,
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
  return req.approval.id as string;
}
async function post(schemaName: string, name: string) {
  await approve(schemaName, name);
  return write('submit_document', { schemaName, name });
}
const exists = (schemaName: string, name: string) =>
  fyo.db.exists(schemaName, name);

/** A posted purchase invoice for `quantity` Gear, and a receipt drafted from it. */
async function invoiceAndReceipt(quantity: number, date: string) {
  const bill = await write('create_draft_purchase_invoice', {
    party: 'Lapse Supplier',
    date,
    items: [{ item: 'Gear', quantity, rate: '10.00', tax: null }],
  });
  await post('PurchaseInvoice', bill.name);
  const receipt = await write('draft_receipt_from_invoice', {
    invoice: bill.name,
    location: 'Bay',
  });
  return { bill: bill.name as string, receipt: receipt.name as string };
}
/** Another receipt of the invoice's rest, drafted in the core and posted. */
async function receiveRestElsewhere(bill: string) {
  const other = await draftStockTransferFromInvoice(fyo, {
    invoiceType: 'PurchaseInvoice',
    invoice: bill,
    location: 'Bay',
  });
  await post('PurchaseReceipt', other.name);
}

test('setup: a US company, a stock item, a location', async (t) => {
  process.env.PACIOLI_APPROVER_TOKEN = APPROVER_TOKEN;
  delete process.env.PACIOLI_AGENT_TOOL_TOKEN;
  const options = await resolveSetupWizardOptions(fyo, {
    country: 'United States',
    companyName: 'Lapse Tools Co',
    fiscalYearStart: '2026-01-01',
  });
  await setupInstance(':memory:', options, fyo);
  await write('create_location', { name: 'Bay' });
  await write('create_party', { name: 'Lapse Supplier', role: 'Supplier' });
  await write('create_party', { name: 'Lapse Customer', role: 'Customer' });
  await write('create_item', {
    name: 'Gear',
    for: 'Both',
    itemType: 'Product',
    incomeAccount: 'Sales',
    tax: null,
    trackItem: true,
  });
  await write('create_item', {
    name: 'Advice',
    for: 'Both',
    itemType: 'Service',
    incomeAccount: 'Service',
    expenseAccount: 'Cost of Goods Sold',
    tax: null,
  });
  t.pass('ready');
});

test('approved, never tried: still blocked; a pending refusal is not recorded', async (t) => {
  const inv = await write('create_draft_sales_invoice', {
    party: 'Lapse Customer',
    date: '2026-03-01',
    items: [{ item: 'Advice', quantity: 1, rate: '100.00', tax: null }],
  });
  const req = await write('request_approval', {
    schemaName: 'SalesInvoice',
    name: inv.name,
  });
  const pending = await fails('submit_document', {
    schemaName: 'SalesInvoice',
    name: inv.name,
  });
  t.equal(pending.code, 'APPROVAL_PENDING', 'pending: refused by the approval');
  t.deepEqual(
    (await read('get_approval', { id: req.approval.id })).submitRefusals,
    [],
    "the approval's own refusal is not recorded"
  );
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
  const blocked = await fails('discard_draft', {
    schemaName: 'SalesInvoice',
    name: inv.name,
  });
  t.deepEqual(
    [
      blocked.code,
      blocked.details.draftCode,
      blocked.details.approvals.map((a: Any) => a.id),
    ],
    ['CONFLICT', 'DRAFT_IN_APPROVAL', [req.approval.id]],
    'approved, current, never refused: DRAFT_IN_APPROVAL'
  );
  t.ok(await exists('SalesInvoice', inv.name), 'still there');
});

test('stale: the draft changed after approval, so the approval no longer blocks', async (t) => {
  const inv = await write('create_draft_sales_invoice', {
    party: 'Lapse Customer',
    date: '2026-03-02',
    items: [{ item: 'Advice', quantity: 1, rate: '100.00', tax: null }],
  });
  const id = await approve('SalesInvoice', inv.name);
  await write('update_draft_invoice', {
    schemaName: 'SalesInvoice',
    name: inv.name,
    party: 'Lapse Customer',
    date: '2026-03-02',
    items: [{ item: 'Advice', quantity: 2, rate: '100.00', tax: null }],
  });
  t.equal(
    (await read('get_approval', { id })).effectiveStatus,
    'stale',
    'the approval is stale'
  );
  const out = await write('discard_draft', {
    schemaName: 'SalesInvoice',
    name: inv.name,
  });
  t.deepEqual(
    [out.discarded.name, out.lapsed],
    [inv.name, []],
    'discarded; nothing lapses (a stale approval posts nothing anyway)'
  );
  const after = await read('get_approval', { id });
  t.deepEqual(
    [after.status, after.lapsed],
    ['approved', null],
    'the decision as it was, not lapsed'
  );
});

test('refused at submit, then discarded: the approval lapses; its decision is unchanged (#11)', async (t) => {
  const { bill, receipt } = await invoiceAndReceipt(5, '2026-03-05');
  const id = await approve('PurchaseReceipt', receipt);
  const before = await read('get_approval', { id });
  const actionsBefore = (await listApproverActions(fyo, 1000)).length;
  t.equal(
    (
      await fails('discard_draft', {
        schemaName: 'PurchaseReceipt',
        name: receipt,
      })
    ).details.draftCode,
    'DRAFT_IN_APPROVAL',
    'before any submit: blocked'
  );
  await receiveRestElsewhere(bill);
  const refused = await fails('submit_document', {
    schemaName: 'PurchaseReceipt',
    name: receipt,
  });
  t.equal(
    refused.code,
    'BUSINESS_RULE_VIOLATION',
    `#19 refuses it at submit (${refused.message})`
  );
  const shown = await read('get_approval', { id });
  t.deepEqual(
    [
      shown.effectiveStatus,
      shown.submitRefusals.map((r: Any) => [r.name, r.code]),
    ],
    ['approved', [[receipt, 'BUSINESS_RULE_VIOLATION']]],
    'the refusal is recorded on the approval, with its code'
  );
  const out = await write('discard_draft', {
    schemaName: 'PurchaseReceipt',
    name: receipt,
  });
  t.deepEqual(
    out.lapsed,
    [{ id, kind: 'approval', code: 'BUSINESS_RULE_VIOLATION' }],
    'discarded: the approval lapses'
  );
  t.notOk(await exists('PurchaseReceipt', receipt), 'the draft is gone');
  const after = await read('get_approval', { id });
  t.deepEqual(
    [
      after.status,
      after.effectiveStatus,
      after.lapsed.code,
      after.lapsed.discarded,
    ],
    [
      'approved',
      'lapsed',
      'BUSINESS_RULE_VIOLATION',
      { schemaName: 'PurchaseReceipt', name: receipt },
    ],
    'get_approval: lapsed, from the event'
  );
  t.deepEqual(
    after.decision,
    before.decision,
    'a lapse is not a decision: approver, reason, selfApproved and signature as they were'
  );
  t.equal(after.decision.signatureValid, true, 'the signature still verifies');
  t.equal(
    (await listApproverActions(fyo, 1000)).length,
    actionsBefore,
    '#11: no approver action recorded (a lapse is not an approval)'
  );
});

test('a batch: refused, discarded; the whole batch lapses and posts no other draft', async (t) => {
  const { bill, receipt } = await invoiceAndReceipt(4, '2026-03-10');
  const other = await write('create_draft_sales_invoice', {
    party: 'Lapse Customer',
    date: '2026-03-10',
    items: [{ item: 'Advice', quantity: 1, rate: '75.00', tax: null }],
  });
  const req = await write('request_batch_approval', {
    documents: [
      { schemaName: 'PurchaseReceipt', name: receipt },
      { schemaName: 'SalesInvoice', name: other.name },
    ],
  });
  const batchId = req.batch.id as string;
  const decided = await handleApprovalsRequest(
    {
      method: 'POST',
      id: batchId,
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
  t.equal(decided.status, 200, 'the batch approved');
  t.equal(
    (
      await fails('discard_draft', {
        schemaName: 'SalesInvoice',
        name: other.name,
      })
    ).details.draftCode,
    'DRAFT_IN_APPROVAL',
    'in an approved batch, never refused: blocked'
  );
  await receiveRestElsewhere(bill);
  const out = await write('submit_batch', { batchId });
  t.deepEqual(
    [out.stoppedAt?.name, out.stoppedAt?.code, out.posted],
    [receipt, 'BUSINESS_RULE_VIOLATION', 0],
    'the batch stops at the receipt'
  );
  t.deepEqual(
    (await read('get_batch_approval', { id: batchId })).submitRefusals.map(
      (r: Any) => [r.name, r.code]
    ),
    [[receipt, 'BUSINESS_RULE_VIOLATION']],
    'recorded on the batch'
  );
  const gone = await write('discard_draft', {
    schemaName: 'PurchaseReceipt',
    name: receipt,
  });
  t.deepEqual(
    gone.lapsed,
    [{ id: batchId, kind: 'batch', code: 'BUSINESS_RULE_VIOLATION' }],
    'discarded: the batch lapses'
  );
  const shown = await read('get_batch_approval', { id: batchId });
  t.deepEqual(
    [shown.status, shown.effectiveStatus, shown.lapsed.discarded.name],
    ['approved', 'lapsed', receipt],
    'get_batch_approval: lapsed; the decision as it was'
  );
  const again = await fails('submit_batch', { batchId });
  t.deepEqual(
    [again.code, again.details.lapsed],
    ['APPROVAL_REQUIRED', true],
    'submit_batch on the lapsed batch: refused'
  );
  const single = await fails('submit_document', {
    schemaName: 'SalesInvoice',
    name: other.name,
  });
  t.deepEqual(
    [single.code, /lapsed/.test(single.message)],
    ['APPROVAL_REQUIRED', true],
    `its other draft can't post under it (${single.message})`
  );
  const reposted = await post('SalesInvoice', other.name);
  t.equal(reposted.status, 'Unpaid', 'with a new approval it posts');
});

test("verifier-2 r52: #15's pricing check at submit (APPROVAL_STALE, content unchanged) is recorded; the approval lapses", async (t) => {
  // As testCouponStale: C (coupon-only, rate 50, code LSTALE) and D (10%)
  // on Lamp; the coupon disabled after approval.
  await fyo.doc
    .getNewDoc('Item', {
      name: 'Lamp',
      rate: 100,
      unit: 'Unit',
      for: 'Sales',
      itemType: 'Service',
    })
    .sync();
  const base = () => ({
    appliedItems: [{ item: 'Lamp' }],
    discountType: 'Price Discount',
    validFrom: '2026-01-01',
    validTo: '2026-12-31',
  });
  const c = await fyo.doc
    .getNewDoc('PricingRule', {
      ...base(),
      title: 'C Lamp: rate 50 with LSTALE',
      isCouponCodeBased: true,
      priceDiscountType: 'rate',
      discountRate: fyo.pesa(50),
      priority: '3',
    })
    .sync();
  await fyo.doc
    .getNewDoc('PricingRule', {
      ...base(),
      title: 'D Lamp: 10%',
      isCouponCodeBased: false,
      priceDiscountType: 'percentage',
      discountPercentage: 10,
      priority: '1',
    })
    .sync();
  await fyo.doc
    .getNewDoc('CouponCode', {
      name: 'LSTALE',
      couponName: 'LSTALE',
      isEnabled: true,
      pricingRule: c.name,
      maximumUse: 5,
      used: 0,
      validFrom: '2026-01-01',
      validTo: '2026-12-31',
    })
    .sync();
  await fyo.singles.AccountingSettings?.setAndSync({
    enablePricingRule: true,
    enableCouponCode: true,
  });
  const sinv = fyo.doc.getNewDoc('SalesInvoice', {
    party: 'Lapse Customer',
    account: 'Debtors',
    date: '2026-06-01',
  });
  await sinv.append('items', {
    item: 'Lamp',
    quantity: 1,
    rate: fyo.pesa(100),
  });
  await sinv.append('coupons', { coupons: 'LSTALE' });
  await sinv.sync();
  const name = sinv.name!;
  const id = await approve('SalesInvoice', name);
  const coupon = await fyo.doc.getDoc('CouponCode', 'LSTALE');
  await coupon.setAndSync('isEnabled', false);
  const refused = await fails('submit_document', {
    schemaName: 'SalesInvoice',
    name,
  });
  const shown = await read('get_approval', { id });
  t.deepEqual(
    [refused.code, shown.current, shown.submitRefusals.map((r: Any) => r.code)],
    ['APPROVAL_STALE', true, ['APPROVAL_STALE']],
    `refused by the pricing check with the content still the approved one; recorded (${refused.message})`
  );
  const out = await write('discard_draft', {
    schemaName: 'SalesInvoice',
    name,
  });
  t.deepEqual(
    out.lapsed,
    [{ id, kind: 'approval', code: 'APPROVAL_STALE' }],
    'discarded: the approval lapses'
  );
  await fyo.singles.AccountingSettings?.setAndSync({
    enablePricingRule: false,
    enableCouponCode: false,
  });
});

test('cleanup', async () => {
  await fyo.close();
});
