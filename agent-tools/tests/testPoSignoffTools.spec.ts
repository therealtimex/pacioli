/**
 * Pacioli (#53, lead r109): purchase order sign-off, through the tools. The
 * rule is the core's (models/baseModels/Order/orderSignoff.ts, pinned by
 * testPoSignoff); these pins are the tools' side:
 *
 * - get_order / list_orders give `signOff` { required, threshold,
 *   companyTotal, approval } on a purchase order, null on a sales order.
 * - request_approval { schemaName: "PurchaseOrder", action: "confirm" }: a
 *   pending approval, with `order` (what is signed) and `signOff`; a
 *   Human approves; confirm_order uses it, names it, and its idempotency
 *   key is recorded on it (consumedByKey).
 * - Above the threshold without an approval: APPROVAL_REQUIRED on `order`,
 *   naming the request to make; nothing confirmed.
 * - At or below it: confirmed with no approval, none asked for.
 * - update_draft_order after a request: approvalsInvalidated, the approval
 *   stale, confirm_order APPROVAL_STALE.
 * - amend_order on a signed-off order: AMEND_NEEDS_SIGNOFF is
 *   BUSINESS_RULE_VIOLATION in the core's words; a reduction is allowed.
 * - Refusals: a sales order's confirm, an order not a draft, any other
 *   action on an order (CONFLICT); a foreign order with no rate
 *   (VALIDATION_ERROR on exchangeRate, RATE_REQUIRED).
 * - update_accounting_settings refuses the threshold.
 *
 * A synthetic VND company; all names and figures are made up (rule 9).
 */
import { resolveSetupWizardOptions } from 'server/core';
import setupInstance from 'setup/setupInstance';
import test from 'tape';
import { closeTestFyo, getTestFyo } from 'tests/helpers';
import { VN_CHART } from 'tests/vietnam';
import { decideApproval } from '../approvals';
import { AgentToolError } from '../errors';
import { invokeAgentTool } from '../invoke';
import { approvalsPostingGate } from '../postingGate';
import { setPurchaseOrderApprovalAbove } from '../selfApproval';
import { handleViewRequest } from '../viewHttp';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;
const APPROVER_TOKEN = 'test-approver-token-po-signoff-tools-01';
const fyo = getTestFyo({ postingGate: approvalsPostingGate });
const code = new Map<string, string>();
const acc = (c: string) => code.get(c)!;
let seq = 0;
const read = async (tool: string, input: Record<string, unknown> = {}) =>
  (await invokeAgentTool(fyo, tool, input)).result as Any;
const keyed = (tool: string, input: Record<string, unknown>, key: string) =>
  read(tool, {
    idempotencyKey: key,
    agentId: 'po-signoff-agent',
    reason: 'po sign-off tools test',
    ...input,
  });
const write = (tool: string, input: Record<string, unknown>) =>
  keyed(tool, input, `po-signoff-${tool}-${++seq}`);
const refused = async (tool: string, input: Record<string, unknown>) => {
  try {
    await write(tool, input);
  } catch (err) {
    if (err instanceof AgentToolError) return err;
    throw err;
  }
  throw new Error(`${tool} was not refused`);
};
const approve = (id: string) =>
  decideApproval(
    fyo,
    id,
    { decision: 'approve', approverId: 'human-1', approverKind: 'human', reason: 'signed off' },
    APPROVER_TOKEN
  );
const status = async (schema: string, name: string) =>
  (await fyo.getValue(schema, name, 'status')) as string;
const approvalsOf = async (name: string) =>
  (
    (await fyo.db.getAllRaw('AgentApproval', {
      fields: ['name'],
      filters: { referenceName: name },
    })) as Any[]
  ).length;

/** A draft purchase order of `quantity` at 1,000,000 VND (no tax). */
async function po(quantity: number, party = 'NCC Duyệt', extra: Record<string, unknown> = {}) {
  const o = await write('create_draft_purchase_order', {
    party,
    date: '2026-05-04',
    items: [{ item: 'Hàng Duyệt', quantity, rate: '1000000', tax: null }],
    ...extra,
  });
  return o.name as string;
}

test('setup: a VND company, a supplier, a USD supplier, a customer, an item; the threshold 5,000,000', async (t) => {
  process.env.PACIOLI_APPROVER_TOKEN = APPROVER_TOKEN;
  delete process.env.PACIOLI_AGENT_TOOL_TOKEN;
  const options = await resolveSetupWizardOptions(fyo, {
    country: 'Vietnam',
    companyName: 'Công ty TNHH Ký Duyệt Công Cụ',
    currency: 'VND',
    chartOfAccounts: VN_CHART,
    fiscalYearStart: '2026-01-01',
  });
  await setupInstance(':memory:', options, fyo);
  for (const r of (await fyo.db.getAllRaw('Account', {
    fields: ['name', 'accountNumber'],
  })) as Any[]) {
    if (r.accountNumber) code.set(r.accountNumber, r.name);
  }
  await fyo.doc
    .getNewDoc('Party', { name: 'Pacific Duyệt Inc', role: 'Supplier', currency: 'USD', defaultAccount: acc('331') })
    .sync();
  await write('create_party', { name: 'NCC Duyệt', role: 'Supplier', defaultAccount: acc('331') });
  await write('create_party', { name: 'Khách Duyệt', role: 'Customer', defaultAccount: acc('131') });
  await write('create_item', {
    name: 'Hàng Duyệt',
    for: 'Both',
    itemType: 'Service',
    incomeAccount: acc('5113'),
    expenseAccount: acc('6422'),
    tax: null,
  });
  const set = await setPurchaseOrderApprovalAbove(fyo, {
    value: '5000000.00',
    approverId: 'human-1',
    approverKind: 'human',
    reason: 'sign-off above five million',
  });
  t.ok(set.changed, 'the threshold is set on the approver side');
});

test('get_order / list_orders: signOff on a purchase order, null on a sales order', async (t) => {
  const big = await po(8);
  const small = await po(5);
  const so = await write('create_draft_sales_order', {
    party: 'Khách Duyệt',
    date: '2026-05-04',
    items: [{ item: 'Hàng Duyệt', quantity: 9, rate: '1000000', tax: null }],
  });
  const view = (await read('get_order', { order: big })).order;
  t.deepEqual(
    view.signOff,
    { required: true, threshold: '5000000.00', companyTotal: '8000000.00', approval: null },
    'above: required, the threshold, its total in VND, no approval yet'
  );
  t.deepEqual(
    (await read('get_order', { order: small })).order.signOff,
    { required: false, threshold: '5000000.00', companyTotal: '5000000.00', approval: null },
    'at the threshold: not required (strictly above)'
  );
  t.equal((await read('get_order', { order: so.name })).order.signOff, null, 'a sales order: null');
  const listed = (await read('list_orders', { filter: 'all', side: 'purchase' })).orders.find(
    (o: Any) => o.name === big
  );
  t.deepEqual(listed?.signOff, view.signOff, 'list_orders gives the same signOff');
});

test('above the threshold: confirm_order without an approval is APPROVAL_REQUIRED, naming the request', async (t) => {
  const name = await po(7);
  const err = await refused('confirm_order', { order: name });
  t.deepEqual(
    [err.code, err.details?.field, err.details?.action],
    ['APPROVAL_REQUIRED', 'order', 'confirm'],
    'APPROVAL_REQUIRED on order'
  );
  t.ok(
    err.message.includes(`request_approval { schemaName: "PurchaseOrder", name: "${name}", action: "confirm" }`) &&
      /confirm_order/.test(err.message) &&
      /Nothing was confirmed/.test(err.message),
    'its words name the request to make and say nothing was confirmed'
  );
  t.equal(await status('PurchaseOrder', name), 'draft', 'still a draft');
});

let signed = '';
let signedApproval = '';
test("an agent's request, a Human's approval, confirm_order uses it (its key recorded)", async (t) => {
  signed = await po(8);
  const req = await write('request_approval', { schemaName: 'PurchaseOrder', name: signed, action: 'confirm' });
  signedApproval = req.approval.id;
  t.deepEqual(
    [req.approval.action, req.approval.status, req.alreadyRequested],
    ['confirm', 'pending', false],
    'a pending confirm approval'
  );
  t.deepEqual(
    [req.order.party, req.order.currency, req.order.lines, req.order.grandTotal, req.order.companyTotal, req.order.status],
    ['NCC Duyệt', 'VND', 1, '8000000.00', '8000000.00', 'draft'],
    "the result's order: what the Human signs"
  );
  t.deepEqual(
    [req.signOff.required, req.signOff.threshold, req.signOff.companyTotal],
    [true, '5000000.00', '8000000.00'],
    'and signOff: required'
  );
  t.deepEqual(
    (await read('get_order', { order: signed })).order.signOff.approval,
    { id: signedApproval, status: 'pending' },
    'get_order names the pending approval'
  );
  const pending = await refused('confirm_order', { order: signed });
  t.equal(pending.code, 'APPROVAL_PENDING', 'pending: not yet');

  await approve(signedApproval);
  const key = 'po-signoff-confirm-signed';
  const out = await keyed('confirm_order', { order: signed }, key);
  t.deepEqual(
    [out.order.status, out.approval],
    ['confirmed', signedApproval],
    'confirmed, naming the approval used'
  );
  const row = (
    (await fyo.db.getAllRaw('AgentApproval', {
      fields: ['consumedAt', 'consumedBy', 'consumedByKey'],
      filters: { name: signedApproval },
    })) as Any[]
  )[0];
  t.deepEqual(
    [Boolean(row.consumedAt), row.consumedBy, row.consumedByKey],
    [true, 'po-signoff-agent', key],
    'the approval is used, by this agent and this call (its idempotency key)'
  );
  const note = JSON.parse(
    (
      (await fyo.db.getAllRaw('AuditRecord', {
        fields: ['note'],
        filters: { kind: 'OrderConfirmed', targetName: signed },
      })) as Any[]
    )[0].note
  );
  t.equal(note.approval, signedApproval, 'OrderConfirmed names it');
  t.deepEqual(
    (await read('get_order', { order: signed })).order.signOff.approval,
    { id: signedApproval, status: 'posted' },
    'get_order: the approval its confirm used'
  );
  const got = await read('get_approval', { id: signedApproval });
  t.deepEqual(
    [got.action, got.order.name, got.order.companyTotal, got.order.status],
    ['confirm', signed, '8000000.00', 'confirmed'],
    'get_approval carries the order, with its status now'
  );
  const listed = await read('list_approvals', { schemaName: 'PurchaseOrder', action: 'confirm' });
  t.ok(
    listed.approvals.some((a: Any) => a.id === signedApproval && a.order?.name === signed),
    'list_approvals: confirm items carry the order'
  );
});

test('at or below the threshold: confirmed with no approval, none asked for', async (t) => {
  const name = await po(5);
  const out = await write('confirm_order', { order: name });
  t.deepEqual([out.order.status, out.approval], ['confirmed', null], 'confirmed; no approval used');
  t.equal(await approvalsOf(name), 0, 'no approval was made for it');
});

test('a confirm request when no sign-off is needed: CONFLICT (SIGN_OFF_NOT_NEEDED), nothing requested', async (t) => {
  // Lead r109/r112, core r58: below the threshold, and equal to it (only
  // above needs one), the request is refused, naming the total and the
  // threshold; no approval is made.
  for (const [quantity, total] of [
    [3, '3000000.00'],
    [5, '5000000.00'],
  ] as const) {
    const name = await po(quantity);
    const err = await refused('request_approval', { schemaName: 'PurchaseOrder', name, action: 'confirm' });
    t.deepEqual(
      [err.code, err.details?.field, err.details?.reason, err.details?.companyTotal, err.details?.threshold],
      ['CONFLICT', 'name', 'SIGN_OFF_NOT_NEEDED', total, '5000000.00'],
      `${total}: CONFLICT on name, SIGN_OFF_NOT_NEEDED, with the total and the threshold`
    );
    t.ok(
      err.message.includes(total) && err.message.includes('5000000.00') && /confirm_order/.test(err.message),
      `${total}: its words name both and say to confirm it with confirm_order`
    );
    t.equal(await approvalsOf(name), 0, `${total}: no approval was made`);
  }
});

test('update_draft_order after a request: approvalsInvalidated, stale, confirm_order APPROVAL_STALE', async (t) => {
  const name = await po(6);
  const req = await write('request_approval', { schemaName: 'PurchaseOrder', name, action: 'confirm' });
  await approve(req.approval.id);
  const same = await write('update_draft_order', {
    name,
    party: 'NCC Duyệt',
    date: '2026-05-04',
    items: [{ item: 'Hàng Duyệt', quantity: 6, rate: '1000000', tax: null }],
  });
  t.deepEqual(same.approvalsInvalidated, [], 'the same content: nothing invalidated');
  const changed = await write('update_draft_order', {
    name,
    party: 'NCC Duyệt',
    date: '2026-05-04',
    items: [{ item: 'Hàng Duyệt', quantity: 9, rate: '1000000', tax: null }],
  });
  t.deepEqual(changed.approvalsInvalidated, [req.approval.id], 'more units: the approval listed');
  t.equal(changed.signOff.approval.status, 'stale', "get_order's view: stale");
  t.equal((await read('get_approval', { id: req.approval.id })).effectiveStatus, 'stale', 'get_approval: stale');
  const err = await refused('confirm_order', { order: name });
  t.deepEqual([err.code, err.details?.field], ['APPROVAL_STALE', 'order'], 'confirm_order: APPROVAL_STALE on order');
  t.equal(await status('PurchaseOrder', name), 'draft', 'nothing confirmed');
});

test('a confirmed order names the approval its confirm used, not a newer open one', async (t) => {
  // A1 approved for 6 units; changed to 7 and A2 asked; back to 6: the
  // confirm uses A1, while A2 is the newest open request.
  const name = await po(6);
  const items = (quantity: number) => [{ item: 'Hàng Duyệt', quantity, rate: '1000000', tax: null }];
  const a1 = (await write('request_approval', { schemaName: 'PurchaseOrder', name, action: 'confirm' })).approval.id;
  await approve(a1);
  await write('update_draft_order', { name, party: 'NCC Duyệt', date: '2026-05-04', items: items(7) });
  const a2 = (await write('request_approval', { schemaName: 'PurchaseOrder', name, action: 'confirm' })).approval.id;
  // verifier-2 r88 note 1: a draft names the open request that matches it.
  t.deepEqual(
    (await read('get_order', { order: name })).order.signOff.approval,
    { id: a2, status: 'pending' },
    'at 7 units: A2, the newer request that matches (A1 is stale)'
  );
  await write('update_draft_order', { name, party: 'NCC Duyệt', date: '2026-05-04', items: items(9) });
  t.deepEqual(
    (await read('get_order', { order: name })).order.signOff.approval,
    { id: a2, status: 'stale' },
    'at 9 units neither matches: the newest, A2, stale'
  );
  await write('update_draft_order', { name, party: 'NCC Duyệt', date: '2026-05-04', items: items(6) });
  t.deepEqual(
    (await read('get_order', { order: name })).order.signOff.approval,
    { id: a1, status: 'approved' },
    'back to 6: A1, approved and matching, though A2 is newer (stale now)'
  );
  const out = await write('confirm_order', { order: name });
  t.deepEqual([out.approval, a2 > a1], [a1, true], 'confirmed under A1 (A2 is newer)');
  t.deepEqual(
    (await read('get_order', { order: name })).order.signOff.approval,
    { id: a1, status: 'posted' },
    "signOff.approval: the one used, from its OrderConfirmed record"
  );
});

test('amend_order on a signed-off order: AMEND_NEEDS_SIGNOFF as BUSINESS_RULE_VIOLATION; a reduction is allowed', async (t) => {
  const line = (await read('get_order', { order: signed })).order.lines[0].orderItem;
  const up = await refused('amend_order', { order: signed, lines: [{ orderItem: line, quantity: 9 }] });
  t.deepEqual(
    [up.code, up.details?.reason, up.details?.field],
    ['BUSINESS_RULE_VIOLATION', 'AMEND_NEEDS_SIGNOFF', 'lines'],
    'more units: refused'
  );
  t.ok(
    up.message.includes(signedApproval) && up.message.includes('8000000.00') && up.message.includes('9000000.00'),
    "the core's words: the sign-off, the approved and the amended totals"
  );
  t.equal((await read('get_order', { order: signed })).order.lines[0].quantity, 8, 'unchanged');
  const down = await write('amend_order', { order: signed, lines: [{ orderItem: line, quantity: 6 }] });
  t.equal(down.order.lines[0].quantity, 6, 'fewer units: amended');
});

test('request_approval refusals on orders', async (t) => {
  const so = await write('create_draft_sales_order', {
    party: 'Khách Duyệt',
    date: '2026-05-04',
    items: [{ item: 'Hàng Duyệt', quantity: 9, rate: '1000000', tax: null }],
  });
  const sales = await refused('request_approval', { schemaName: 'SalesOrder', name: so.name, action: 'confirm' });
  t.deepEqual([sales.code, sales.details?.field], ['CONFLICT', 'name'], "a sales order's confirm: CONFLICT");
  const post = await refused('request_approval', { schemaName: 'PurchaseOrder', name: await po(8) });
  t.deepEqual(
    [post.code, post.details?.field],
    ['CONFLICT', 'action'],
    'a purchase order to post (the default action): CONFLICT on action'
  );
  const cancel = await refused('request_approval', { schemaName: 'PurchaseOrder', name: signed, action: 'cancel' });
  t.deepEqual([cancel.code, cancel.details?.field], ['CONFLICT', 'action'], 'or to cancel: CONFLICT on action');
  const confirmed = await refused('request_approval', { schemaName: 'PurchaseOrder', name: signed, action: 'confirm' });
  t.deepEqual(
    [confirmed.code, confirmed.details?.status],
    ['CONFLICT', 'Confirmed'],
    'a confirmed order: CONFLICT, not a draft'
  );

  // A USD order whose rate reads as none (1): RATE_REQUIRED.
  const usd = await po(4, 'Pacific Duyệt Inc', { exchangeRate: '25000' });
  await fyo.db.update('PurchaseOrder', { name: usd, exchangeRate: 1 });
  const rate = await refused('request_approval', { schemaName: 'PurchaseOrder', name: usd, action: 'confirm' });
  t.deepEqual(
    [rate.code, rate.details?.field, rate.details?.coreCode],
    ['VALIDATION_ERROR', 'exchangeRate', 'RATE_REQUIRED'],
    'a USD order with no rate: VALIDATION_ERROR on exchangeRate'
  );
  const conf = await refused('confirm_order', { order: usd });
  t.deepEqual(
    [conf.code, conf.details?.field, conf.details?.reason],
    ['VALIDATION_ERROR', 'exchangeRate', 'RATE_REQUIRED'],
    'confirm_order the same'
  );
  t.deepEqual(
    (await read('get_order', { order: usd })).order.signOff,
    { required: null, threshold: '5000000.00', companyTotal: null, approval: null },
    "get_order: required null (it can't be told without a rate)"
  );
  t.equal(await approvalsOf(usd), 0, 'nothing requested');
});

test('update_accounting_settings refuses the threshold; it stays', async (t) => {
  const err = await refused('update_accounting_settings', { purchaseOrderApprovalAbove: null });
  t.deepEqual(
    [err.code, err.details?.field],
    ['BUSINESS_RULE_VIOLATION', 'purchaseOrderApprovalAbove'],
    'refused on the field'
  );
  t.ok(/approver surface/.test(err.message), 'naming the approver surface');
  t.equal((await read('get_order', { order: signed })).order.signOff.threshold, '5000000.00', 'the threshold is unchanged');
});

test('the period close and the document view', async (t) => {
  // Confirm approvals are open in May (pending, and approved but stale):
  // they post nothing, so they never hold the period open.
  const check = await read('get_period_close_check', { fromDate: '2026-05-01', toDate: '2026-05-31' });
  t.equal(check.openApprovals.count, 0, 'no confirm approval among the open approvals');
  const view = (await handleViewRequest(
    {
      method: 'GET',
      route: 'document',
      params: { schemaName: 'PurchaseOrder', name: signed },
      query: {},
      headers: { authorization: `Bearer ${APPROVER_TOKEN}` },
    },
    { getFyo: () => fyo }
  )) as { status: number; payload: Any };
  t.deepEqual(
    [view.status, view.payload.document.status, view.payload.document.signOff.approval],
    [200, 'confirmed', { id: signedApproval, status: 'posted' }],
    'a purchase order: the order and its sign-off'
  );
  t.deepEqual(
    view.payload.approvals.map((a: Any) => [a.id, a.action, a.order?.companyTotal, a.order?.status]),
    [[signedApproval, 'confirm', '8000000.00', 'confirmed']],
    'its approvals, each with the order as signed'
  );
});

closeTestFyo(fyo, __filename);
