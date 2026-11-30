/**
 * Pacioli (#15, lead core2-task r8 add, item 5): what an invoice approval
 * signs includes each line's pricing rule and the coupons (shape 3), so a
 * draft whose rule changes after approval (here: its coupon disabled, so
 * the coupon-only rule is no longer a candidate and the lower rule applies)
 * is APPROVAL_STALE at submit, not posted differently.
 *
 * All names and figures are made up (shared rule 9).
 */
import { resolveSetupWizardOptions } from 'server/core';
import setupInstance from 'setup/setupInstance';
import test from 'tape';
import { getTestFyo } from 'tests/helpers';
import { decideApproval } from '../approvals';
import { AgentToolError } from '../errors';
import { invokeAgentTool } from '../invoke';
import { approvalsPostingGate } from '../postingGate';

const APPROVER_TOKEN = 'test-approver-token-coupon-stale-0123';
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;
const fyo = getTestFyo({ postingGate: approvalsPostingGate });
let seq = 0;
const who = { agentId: 'cs-agent', reason: 'coupon stale test' };
const write = async (tool: string, input: Record<string, unknown>) =>
  (await invokeAgentTool(fyo, tool, { idempotencyKey: `cs-${tool}-${++seq}`, ...who, ...input })).result as Any;

test('coupon stale: setup', async (t) => {
  process.env.PACIOLI_APPROVER_TOKEN = APPROVER_TOKEN;
  delete process.env.PACIOLI_AGENT_TOOL_TOKEN;
  const options = await resolveSetupWizardOptions(fyo, { country: 'United States', companyName: 'Quarry Coupon Co', fiscalYearStart: '2026-01-01' });
  await setupInstance(':memory:', options, fyo);
  await fyo.doc.getNewDoc('Item', { name: 'W8', rate: 100, unit: 'Unit', for: 'Sales', itemType: 'Service' }).sync();
  await fyo.doc.getNewDoc('Party', { name: 'Stale Customer', role: 'Customer', defaultAccount: 'Debtors' }).sync();
  // A fresh appliedItems each time: append() fills parent and name into it.
  const base = () => ({ appliedItems: [{ item: 'W8' }], discountType: 'Price Discount', validFrom: '2026-01-01', validTo: '2026-12-31' });
  const c = await fyo.doc
    .getNewDoc('PricingRule', { ...base(), title: 'C W8: rate 50 with CSTALE', isCouponCodeBased: true, priceDiscountType: 'rate', discountRate: fyo.pesa(50), priority: '3' })
    .sync();
  await fyo.doc
    .getNewDoc('PricingRule', { ...base(), title: 'D W8: 10%', isCouponCodeBased: false, priceDiscountType: 'percentage', discountPercentage: 10, priority: '1' })
    .sync();
  await fyo.doc
    .getNewDoc('CouponCode', { name: 'CSTALE', couponName: 'CSTALE', isEnabled: true, pricingRule: c.name, maximumUse: 5, used: 0, validFrom: '2026-01-01', validTo: '2026-12-31' })
    .sync();
  await fyo.singles.AccountingSettings?.setAndSync({ enablePricingRule: true, enableCouponCode: true });
  t.pass('C (coupon-only, priority 3, rate 50) and D (10%) on W8; code CSTALE');
});

test('coupon stale: the rule changes after approval → APPROVAL_STALE', async (t) => {
  const sinv = fyo.doc.getNewDoc('SalesInvoice', { party: 'Stale Customer', account: 'Debtors', date: '2026-06-01' });
  await sinv.append('items', { item: 'W8', quantity: 1, rate: fyo.pesa(100) });
  await sinv.append('coupons', { coupons: 'CSTALE' });
  await sinv.sync();
  const req = await write('request_approval', { schemaName: 'SalesInvoice', name: sinv.name });
  await decideApproval(fyo, req.approval.id, { decision: 'approve', approverId: 'human-1', approverKind: 'human', reason: 'checked' }, APPROVER_TOKEN);
  const signed = JSON.stringify(req.approval.snapshot);
  t.ok(signed.includes('CSTALE') && /"rate":"50(\.00)?"/.test(signed), 'the approval signs the coupon and the rate 50 (rule C)');
  const coupon = await fyo.doc.getDoc('CouponCode', 'CSTALE');
  await coupon.setAndSync('isEnabled', false);
  let code = 'posted';
  try {
    await write('submit_document', { schemaName: 'SalesInvoice', name: sinv.name });
  } catch (e) {
    code = (e as AgentToolError).code ?? String(e);
  }
  t.equal(code, 'APPROVAL_STALE', 'the coupon disabled, so C is no longer a candidate: stale, nothing posted');
  t.equal(await fyo.getValue('SalesInvoice', sinv.name!, 'submitted'), false, 'still a draft');
});

test('coupon stale: cleanup', async () => {
  await fyo.close();
});
