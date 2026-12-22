import { Doc } from 'fyo/model/doc';
import http from 'http';
import { AddressInfo } from 'net';
import test from 'tape';
import { closeTestFyo, getTestFyo, setupTestFyo } from 'tests/helpers';
import { decideApproval, documentHash, postingContent } from '../approvals';
import { getBankReconciliation } from 'models/bank/bankStatement';
import { PostingRefusedError, PostingRequest } from 'models/posting/gate';
import { approvalsPostingGate } from '../postingGate';
import { handleApprovalsRequest } from '../approverHttp';
import { AgentToolError } from '../errors';
import { createAgentToolsHandler, handleAgentToolsRequest } from '../http';
import { invokeAgentTool } from '../invoke';
import { AGENT_TOOLS } from '../registry';
import { AGENT_TOOL_CALL } from '../store';
import { approvedEarlier } from './approvedEarlier';

const APPROVER_TOKEN = 'test-approver-token-0123456789abcdef';
const AGENT_TOKEN = 'test-agent-token-0123456789abcdef';

const fyo = getTestFyo({ postingGate: approvalsPostingGate });
setupTestFyo(fyo, __filename);

// tape loads every spec file into one process before running; set the
// tokens when this file's tests start, not at import.
test('setup: approver token for this file', (t) => {
  process.env.PACIOLI_APPROVER_TOKEN = APPROVER_TOKEN;
  delete process.env.PACIOLI_AGENT_TOOL_TOKEN;
  t.end();
});

async function approve(id: string, approverKind: 'human' | 'delegate' = 'human') {
  await decideApproval(
    fyo,
    id,
    { decision: 'approve', approverId: 'test-approver', approverKind, reason: 'approved in test' },
    APPROVER_TOKEN
  );
}

const who = { agentId: 'test-agent', reason: 'unit test' };
let seq = 0;
const k = (label: string) => `test-${label}-${++seq}`;

// eslint-disable-next-line @typescript-eslint/no-explicit-any
async function run(tool: string, input: Record<string, unknown>): Promise<any> {
  return (await invokeAgentTool(fyo, tool, input)).result;
}

async function fails(tool: string, input: Record<string, unknown>) {
  try {
    await invokeAgentTool(fyo, tool, input);
  } catch (err) {
    if (err instanceof AgentToolError) return err;
    throw err;
  }
  throw new Error(`${tool} unexpectedly succeeded`);
}

async function counts() {
  return {
    invoices: await fyo.db.count('SalesInvoice'),
    payments: await fyo.db.count('Payment'),
    ledger: await fyo.db.count('AccountingLedgerEntry'),
    calls: await fyo.db.count(AGENT_TOOL_CALL),
    approvals: await fyo.db.count('AgentApproval'),
  };
}

const draftInput = (key: string, overrides: Record<string, unknown> = {}) => ({
  idempotencyKey: key,
  ...who,
  party: 'Agent Customer',
  date: '2026-10-05',
  items: [{ item: 'Agent Widget', quantity: 3, rate: '333.33', tax: 'GST-12' }],
  ...overrides,
});

test('secret inputs (#31): declared input fields, and never with logRequest', (t) => {
  // loggedRequest masks a secret by its field name in the logged request;
  // a logRequest that renamed or nested it would log it in clear
  // (agent-dev's r71 note 1). So no tool has both.
  const secret = Object.values(AGENT_TOOLS).filter(
    (tool) => tool.kind === 'write' && tool.secretInputs?.length
  );
  t.ok(secret.length >= 1, `${secret.length} tool(s) with secret inputs`);
  for (const tool of secret) {
    if (tool.kind !== 'write') continue;
    t.equal(tool.logRequest, undefined, `${tool.name}: no logRequest beside secretInputs`);
    const shape = (tool.input as unknown as { shape: Record<string, unknown> }).shape;
    for (const f of tool.secretInputs ?? []) {
      t.ok(f in shape, `${tool.name}: secret "${f}" is one of its input fields`);
    }
  }
  t.end();
});

test('masters: create_party and create_item', async (t) => {
  const party = await run('create_party', {
    idempotencyKey: k('party'),
    ...who,
    name: 'Agent Customer',
    role: 'Customer',
  });
  t.equal(party.name, 'Agent Customer');
  t.equal(party.defaultAccount, 'Debtors', 'core default receivable account');

  const item = await run('create_item', {
    idempotencyKey: k('item'),
    ...who,
    name: 'Agent Widget',
    for: 'Both',
    itemType: 'Product',
    incomeAccount: 'Sales',
    expenseAccount: 'Cost of Goods Sold',
    tax: 'GST-18',
    rate: '500.00',
  });
  t.equal(item.tax, 'GST-18');
  t.equal(item.rate, '500.00');

  const dup = await fails('create_party', {
    idempotencyKey: k('party'),
    ...who,
    name: 'Agent Customer',
    role: 'Customer',
  });
  t.equal(dup.code, 'CONFLICT', 'existing party is a conflict, not a silent no-op');
});

test('validation errors name the bad field', async (t) => {
  const err = await fails('create_draft_sales_invoice', {
    ...draftInput(k('bad')),
    items: [{ item: 'Agent Widget', quantity: 1, rate: 12.5, tax: null, colour: 'red' }],
  });
  t.equal(err.code, 'VALIDATION_ERROR');
  const fields = (err.details!.issues as { field: string }[]).map((i) => i.field);
  t.ok(fields.includes('items[0].rate'), 'JSON number for money is refused');
  t.ok(fields.includes('items[0].colour'), 'unknown field is refused');

  const missing = await fails('create_draft_payment', { invoice: 'X' });
  const missingFields = (missing.details!.issues as { field: string }[]).map((i) => i.field);
  for (const f of ['idempotencyKey', 'agentId', 'reason', 'invoiceType', 'amount', 'date', 'cashAccount', 'paymentMethod']) {
    t.ok(missingFields.includes(f), `${f} is required`);
  }

  const tax = await fails('create_draft_sales_invoice', {
    ...draftInput(k('tax')),
    items: [{ item: 'Agent Widget', quantity: 1, rate: '10.00', tax: null }],
  });
  t.equal(tax.details!.field, 'items[0].tax', 'item default tax must be stated explicitly');

  const retired = await fails('record_payment', {});
  t.equal(retired.code, 'TOOL_NOT_FOUND');
  t.ok(retired.message.includes('create_draft_payment'), 'retired tool names its replacement');
});

let invoiceName = '';
test('draft posts nothing; submit needs an approved, current approval; replay', async (t) => {
  const before = await counts();
  const key = k('draft');
  const draft = await run('create_draft_sales_invoice', draftInput(key));
  invoiceName = draft.name;
  t.equal(draft.status, 'Draft');
  t.equal(draft.postedToLedger, false);
  t.equal(draft.items[0].rate, '333.33', 'explicit rate kept (item list price is 500)');
  t.equal(draft.netTotal, '999.99');
  t.equal(draft.grandTotal, '1119.99', 'tax row rounded to the minor unit (WP1.1)');
  t.equal(draft.contentHash.length, 64, 'draft reports its content hash');

  const afterDraft = await counts();
  t.equal(afterDraft.ledger, before.ledger, 'draft posts no ledger entries');
  t.equal(afterDraft.invoices, before.invoices + 1);

  const replay = await invokeAgentTool(fyo, 'create_draft_sales_invoice', draftInput(key));
  t.equal(replay.idempotency?.replayed, true);
  t.deepEqual(replay.result, draft, 'replay returns the original result');
  t.deepEqual(await counts(), afterDraft, 'replay creates nothing');

  const reused = await fails('create_draft_sales_invoice', draftInput(key, { date: '2026-10-06' }));
  t.equal(reused.code, 'IDEMPOTENCY_KEY_REUSED', 'same key, different payload is refused');
  t.deepEqual(await counts(), afterDraft, 'refused reuse creates nothing');

  const submit = (key: string) => ({ idempotencyKey: key, ...who, schemaName: 'SalesInvoice', name: invoiceName });
  const noApproval = await fails('submit_document', submit(k('submit')));
  t.equal(noApproval.code, 'APPROVAL_REQUIRED', 'no approval → refused');

  const requested = await run('request_approval', { idempotencyKey: k('req'), ...who, schemaName: 'SalesInvoice', name: invoiceName });
  const id = requested.approval.id as string;
  t.equal(requested.approval.status, 'pending');
  t.equal(requested.approval.contentHash, draft.contentHash, 'approval bound to the draft content');
  t.equal((await fails('submit_document', submit(k('submit')))).code, 'APPROVAL_PENDING', 'pending → refused');

  const again = await run('request_approval', { idempotencyKey: k('req'), ...who, schemaName: 'SalesInvoice', name: invoiceName });
  t.equal(again.alreadyRequested, true, 'same content → the open approval is returned');
  t.equal(again.approval.id, id);

  await approve(id);
  t.equal((await counts()).ledger, afterDraft.ledger, 'approving posts nothing');

  const changed = await run('update_draft_invoice', {
    idempotencyKey: k('upd'),
    ...who,
    schemaName: 'SalesInvoice',
    name: invoiceName,
    party: 'Agent Customer',
    date: '2026-10-05',
    items: [{ item: 'Agent Widget', quantity: 4, rate: '333.33', tax: 'GST-12' }],
  });
  t.equal(changed.changed, true);
  t.deepEqual(changed.approvalsInvalidated, [id], 'update reports the approval it made stale');
  const staleKey = k('submit');
  const stale = await fails('submit_document', submit(staleKey));
  t.equal(stale.code, 'APPROVAL_STALE', 'edited after approval → refused');
  t.equal(stale.details?.approvalId, id, "the gate's refusal keeps the tool's details (approvalId)");
  t.equal((await counts()).ledger, afterDraft.ledger, 'stale refusal posts nothing');

  const restored = await run('update_draft_invoice', {
    idempotencyKey: k('upd'),
    ...who,
    schemaName: 'SalesInvoice',
    name: invoiceName,
    party: 'Agent Customer',
    date: '2026-10-05',
    items: [{ item: 'Agent Widget', quantity: 3, rate: '333.33', tax: 'GST-12' }],
  });
  t.equal(restored.contentHash, draft.contentHash, 'same content → same hash, approval current again');

  const submitKey = k('submit');
  const submitted = await run('submit_document', submit(submitKey));
  t.equal(submitted.status, 'Unpaid');
  t.equal(submitted.approval.id, id);
  t.equal(submitted.approval.effectiveStatus, 'posted');
  t.equal(submitted.approval.posted.idempotencyKey, submitKey);
  t.equal(submitted.contentHash, draft.contentHash, 'posted content = approved content');
  t.equal(submitted.ledgerEntries.length, 4, 'Debtors, Sales, CGST, SGST');
  t.equal(submitted.ledgerEntries[0].date, '2026-10-05', 'ledger date is the invoice date');
  const afterSubmit = await counts();
  t.equal(afterSubmit.ledger, afterDraft.ledger + 4);

  const replayed = await invokeAgentTool(fyo, 'submit_document', submit(submitKey));
  t.equal(replayed.idempotency?.replayed, true);
  t.deepEqual((await counts()).ledger, afterSubmit.ledger, 'replayed submit posts nothing');

  const second = await fails('submit_document', submit(k('submit')));
  t.equal(second.code, 'CONFLICT', 'a second submit with a new key is refused');

  // The refused call was attached to the invoice before the gate refused it
  // (the gate runs inside submit()). Retrying it now must not report the
  // posting that another key made with another approval.
  const retried = await fails('submit_document', submit(staleKey));
  t.equal(retried.code, 'CONFLICT', "retrying the refused key does not claim another call's posting");
  t.deepEqual((await counts()).ledger, afterSubmit.ledger, 'retry posts nothing');
});

test('approver surface: token required, agent token refused, decisions final', async (t) => {
  const other = await run('create_draft_sales_invoice', draftInput(k('draft'), { date: '2026-10-07' }));
  const req = await run('request_approval', { idempotencyKey: k('req'), ...who, schemaName: 'SalesInvoice', name: other.name });
  const id = req.approval.id as string;
  const body = { decision: 'reject', approverId: 'human-1', approverKind: 'human', reason: 'not ordered' };
  const call = (authorization?: string) =>
    handleApprovalsRequest(
      { method: 'POST', id, action: 'decide', body, headers: authorization ? { authorization } : {} },
      { getFyo: () => fyo }
    );

  t.equal((await call()).status, 401, 'no token → 401');
  process.env.PACIOLI_AGENT_TOOL_TOKEN = AGENT_TOKEN;
  t.equal((await call(`Bearer ${AGENT_TOKEN}`)).status, 403, 'agent token → 403');
  delete process.env.PACIOLI_AGENT_TOOL_TOKEN;
  t.equal((await call('Bearer wrong-token-wrong-token-wrong')).status, 401, 'wrong token → 401');
  t.equal((await fyo.db.get('AgentApproval', id)).status, 'pending', 'refused calls decided nothing');

  const ok = await call(`Bearer ${APPROVER_TOKEN}`);
  t.equal(ok.status, 200);
  t.equal((ok.payload as { approval: { status: string } }).approval.status, 'rejected');
  const same = await call(`Bearer ${APPROVER_TOKEN}`);
  t.equal((same.payload as { replayed: boolean }).replayed, true, 'same decision again is a no-op');
  const flip = await handleApprovalsRequest(
    { method: 'POST', id, action: 'decide', body: { ...body, decision: 'approve' }, headers: { authorization: `Bearer ${APPROVER_TOKEN}` } },
    { getFyo: () => fyo }
  );
  t.equal(flip.status, 409, 'a decision cannot be flipped');

  const rejected = await fails('submit_document', { idempotencyKey: k('submit'), ...who, schemaName: 'SalesInvoice', name: other.name });
  t.equal(rejected.code, 'APPROVAL_REJECTED');
  const reask = await fails('request_approval', { idempotencyKey: k('req'), ...who, schemaName: 'SalesInvoice', name: other.name });
  t.equal(reask.code, 'APPROVAL_REJECTED', 'same rejected content cannot be re-requested');

  const agentSurface = await handleAgentToolsRequest(
    { method: 'POST', subpath: 'list_approvals', body: {}, headers: { host: '127.0.0.1', authorization: `Bearer ${APPROVER_TOKEN}` } },
    { getFyo: () => fyo, token: '' }
  );
  t.equal(agentSurface.status, 403, 'approver token refused on the agent surface');
  t.notOk('decide_approval' in AGENT_TOOLS, 'no agent tool can decide');
});

test('forged approval row (no valid signature) does not authorise posting', async (t) => {
  const d = await run('create_draft_sales_invoice', draftInput(k('draft'), { date: '2026-10-08' }));
  const req = await run('request_approval', { idempotencyKey: k('req'), ...who, schemaName: 'SalesInvoice', name: d.name });
  await fyo.db.update('AgentApproval', {
    name: req.approval.id,
    status: 'approved',
    approverId: 'forger',
    approverKind: 'human',
    decidedAt: new Date().toISOString(),
    signature: '0'.repeat(64),
  });
  const before = await counts();
  const err = await fails('submit_document', { idempotencyKey: k('submit'), ...who, schemaName: 'SalesInvoice', name: d.name });
  t.equal(err.code, 'APPROVAL_INVALID');
  t.deepEqual(await counts(), { ...before, calls: before.calls + 1 }, 'nothing posted');
});

test('tax template edited after approval: refused as stale before anything posts', async (t) => {
  const gst12 = await fyo.doc.getDoc('Tax', 'GST-12');
  const detail = (gst12.details as { account: string }[])[0];
  const tax = fyo.doc.getNewDoc('Tax', { name: 'Agent Test Tax', details: [{ account: detail.account, rate: 9 }] });
  await tax.sync();

  const d = await run('create_draft_sales_invoice', draftInput(k('draft'), {
    date: '2026-10-09',
    items: [{ item: 'Agent Widget', quantity: 2, rate: '1000.00', tax: 'Agent Test Tax' }],
  }));
  t.equal(d.grandTotal, '2180.00');
  const req = await run('request_approval', { idempotencyKey: k('req'), ...who, schemaName: 'SalesInvoice', name: d.name });
  await approve(req.approval.id);

  // Since #30 the core refuses new rows on a used template (the draft names
  // it): TAX_TEMPLATE_IN_USE. The staleness check below still guards a
  // template changed around the core, so the change is written directly.
  const template = await fyo.doc.getDoc('Tax', 'Agent Test Tax');
  await (template.details as { set: (f: string, v: number) => Promise<boolean> }[])[0].set('rate', 10);
  let refusal = '';
  try {
    await template.sync();
  } catch (e) {
    refusal = (e as { code?: string }).code ?? String(e);
  }
  t.equal(refusal, 'TAX_TEMPLATE_IN_USE', 'the core refuses the edit (#30)');
  const [taxRow] = (await fyo.db.getAllRaw('TaxDetail', {
    fields: ['name'],
    filters: { parent: 'Agent Test Tax' },
  })) as { name: string }[];
  await fyo.db.update('TaxDetail', { name: taxRow.name, rate: 10 });
  fyo.doc.removeFromCache('Tax', 'Agent Test Tax');

  const shown = await run('get_approval', { id: req.approval.id });
  t.equal(shown.current, false, 'approval no longer matches what would post');
  t.equal(shown.effectiveStatus, 'stale');

  const before = await counts();
  const err = await fails('submit_document', { idempotencyKey: k('submit'), ...who, schemaName: 'SalesInvoice', name: d.name });
  t.equal(err.code, 'APPROVAL_STALE', 'recomputed taxes differ from approved content → refused');
  const after = await counts();
  t.equal(after.ledger, before.ledger, 'no ledger rows written');
  t.equal((await fyo.db.get('SalesInvoice', d.name)).submitted, false, 'still a draft');
  t.equal((await fyo.db.get('AgentApproval', req.approval.id)).consumedAt, null, 'approval not consumed');

  const req2 = await run('request_approval', { idempotencyKey: k('req'), ...who, schemaName: 'SalesInvoice', name: d.name });
  t.equal(req2.approval.snapshot.grandTotal, '2200.00', 'new request shows what would post now');
  await approve(req2.approval.id);
  const posted = await run('submit_document', { idempotencyKey: k('submit'), ...who, schemaName: 'SalesInvoice', name: d.name });
  t.equal(posted.grandTotal, '2200.00');
  t.equal(posted.contentHash, req2.approval.contentHash, 'posted content = approved content');
});

test('tampered approval rows: snapshot swap and reason rewrite are detected', async (t) => {
  const d = await run('create_draft_sales_invoice', draftInput(k('draft'), { date: '2026-10-09' }));
  const req = await run('request_approval', { idempotencyKey: k('req'), ...who, schemaName: 'SalesInvoice', name: d.name });
  const id = req.approval.id as string;
  const row = await fyo.db.get('AgentApproval', id);
  const original = row.snapshot as string;
  const fake = JSON.parse(original);
  fake.grandTotal = '1.00';
  await fyo.db.update('AgentApproval', { name: id, snapshot: JSON.stringify(fake) });

  const shown = await run('get_approval', { id });
  t.equal(shown.snapshotValid, false);
  t.equal(shown.effectiveStatus, 'invalid', 'swap visible in status');
  const decided = await handleApprovalsRequest(
    { method: 'POST', id, action: 'decide', body: { decision: 'approve', approverId: 'h', approverKind: 'human', reason: 'looks like 1.00' }, headers: { authorization: `Bearer ${APPROVER_TOKEN}` } },
    { getFyo: () => fyo }
  );
  t.equal((decided.payload as { code: string }).code, 'APPROVAL_INVALID', 'approver cannot decide a swapped snapshot');
  t.equal((await fyo.db.get('AgentApproval', id)).status, 'pending');

  await fyo.db.update('AgentApproval', { name: id, snapshot: original });
  await approve(id);
  await fyo.db.update('AgentApproval', { name: id, decisionReason: 'rewritten reason' });
  t.equal((await run('get_approval', { id })).effectiveStatus, 'invalid', 'rewritten reason breaks the signature');
  const before = await counts();
  const err = await fails('submit_document', { idempotencyKey: k('submit'), ...who, schemaName: 'SalesInvoice', name: d.name });
  t.equal(err.code, 'APPROVAL_INVALID');
  t.equal((await counts()).ledger, before.ledger, 'nothing posted');
});

let paymentName = '';
test('create_draft_payment: partial gating, retry after failure, approve, post', async (t) => {
  const key = k('pay');
  const input = {
    idempotencyKey: key,
    ...who,
    invoiceType: 'SalesInvoice',
    invoice: invoiceName,
    amount: '100.10',
    date: '2026-10-10',
    cashAccount: 'Cash',
    paymentMethod: 'Cash',
  };

  const tooMuch = await fails('create_draft_payment', { ...input, idempotencyKey: k('pay'), amount: '5000.00' });
  t.equal(tooMuch.details!.field, 'amount');

  const gated = await fails('create_draft_payment', input);
  t.equal(gated.details!.field, 'amount', 'partial payment refused while disabled');
  t.ok(gated.message.includes('enablePartialPayment') && gated.message.includes('update_accounting_settings'));
  t.equal((await counts()).payments, 0, 'refused payment created nothing');

  await run('update_accounting_settings', { idempotencyKey: k('settings'), ...who, enablePartialPayment: true });
  // #91 (task 91b): an EIN is a US company's; this one is in India.
  const ein = await fails('update_accounting_settings', { idempotencyKey: k('ein'), ...who, ein: '12-3456789' });
  t.equal(ein.details!.field, 'ein', 'an EIN is refused outside the US');
  t.ok(ein.message.includes('United States'), `in words (${ein.message})`);

  const before = await counts();
  const drafted = await invokeAgentTool(fyo, 'create_draft_payment', input);
  t.equal(drafted.idempotency?.replayed, false, 'failed call with same key re-executes');
  const draft = drafted.result as { payment: { name: string; status: string; paymentType: string }; invoice: Record<string, string> };
  paymentName = draft.payment.name;
  t.equal(draft.payment.status, 'Draft');
  t.equal(draft.payment.paymentType, 'Receive');
  t.equal(draft.invoice.outstandingAmount, '1119.99', 'draft payment leaves outstanding unchanged');
  t.equal((await counts()).ledger, before.ledger, 'draft payment posts nothing');

  const replay = await invokeAgentTool(fyo, 'create_draft_payment', input);
  t.equal(replay.idempotency?.replayed, true);

  const submit = { idempotencyKey: k('submit'), ...who, schemaName: 'Payment', name: paymentName };
  t.equal((await fails('submit_document', submit)).code, 'APPROVAL_REQUIRED');
  const req = await run('request_approval', { idempotencyKey: k('req'), ...who, schemaName: 'Payment', name: paymentName });
  await approve(req.approval.id, 'delegate');
  const posted = await run('submit_document', { ...submit, idempotencyKey: k('submit') });
  t.equal(posted.invoice.outstandingBefore, '1119.99');
  t.equal(posted.invoice.outstandingAfter, '1019.89');
  t.equal(posted.invoice.status, 'PartlyPaid');
  t.equal(posted.payment.ledgerEntries.length, 2);
  t.equal(posted.approval.decision.approverKind, 'delegate');

  const actions = await run('list_agent_actions', { idempotencyKey: key });
  t.equal(actions.actions[0].agentId, 'test-agent', 'caller stored');
  t.equal(actions.actions[0].reason, 'unit test', 'reason stored');
  t.equal(actions.actions[0].attempts, 2, 'attempts recorded');
  t.equal(actions.actions[0].referenceName, paymentName);

  const approvals = await run('list_approvals', { schemaName: 'Payment', name: paymentName });
  t.equal(approvals.count, 1);
  t.equal(approvals.approvals[0].requestedBy, 'test-agent');
  t.equal(approvals.approvals[0].decision.reason, 'approved in test');
});

test('purchase side: supplier bill, supplier payment, outstanding payables', async (t) => {
  await run('create_party', { idempotencyKey: k('party'), ...who, name: 'Agent Supplier', role: 'Supplier' });
  const bill = await run('create_draft_purchase_invoice', {
    idempotencyKey: k('pinv'),
    ...who,
    party: 'Agent Supplier',
    date: '2026-10-09',
    items: [{ item: 'Agent Widget', quantity: 2, rate: '200.00', tax: 'GST-18' }],
  });
  t.equal(bill.schemaName, 'PurchaseInvoice');
  t.equal(bill.payableAccount, 'Creditors');
  t.equal(bill.items[0].account, 'Cost of Goods Sold', 'line posts to the item expense account');

  const wrongParty = await fails('create_draft_purchase_invoice', {
    idempotencyKey: k('pinv'),
    ...who,
    party: 'Agent Customer',
    date: '2026-10-09',
    items: [{ item: 'Agent Widget', quantity: 1, rate: '1.00', tax: 'GST-18' }],
  });
  t.equal(wrongParty.details!.field, 'party', 'a customer cannot receive a purchase invoice');

  const req = await run('request_approval', { idempotencyKey: k('req'), ...who, schemaName: 'PurchaseInvoice', name: bill.name });
  await approve(req.approval.id);
  const posted = await run('submit_document', { idempotencyKey: k('submit'), ...who, schemaName: 'PurchaseInvoice', name: bill.name });
  const creditors = posted.ledgerEntries.find((e: { account: string }) => e.account === 'Creditors');
  t.equal(creditors.credit, bill.grandTotal, 'payable credited with the grand total');

  const pay = await run('create_draft_payment', {
    idempotencyKey: k('pay'),
    ...who,
    invoiceType: 'PurchaseInvoice',
    invoice: bill.name,
    amount: '100.00',
    date: '2026-10-15',
    cashAccount: 'Cash',
    paymentMethod: 'Cash',
  });
  t.equal(pay.payment.paymentType, 'Pay');
  t.equal(pay.payment.cashAccount, 'Cash');
  t.equal(pay.payment.partyAccount, 'Creditors');
  const preq = await run('request_approval', { idempotencyKey: k('req'), ...who, schemaName: 'Payment', name: pay.payment.name });
  await approve(preq.approval.id);
  const paid = await run('submit_document', { idempotencyKey: k('submit'), ...who, schemaName: 'Payment', name: pay.payment.name });
  const debit = paid.payment.ledgerEntries.find((e: { account: string }) => e.account === 'Creditors');
  t.equal(debit.debit, '100.00', 'supplier payment debits Creditors');

  const open = await run('list_outstanding_purchase_invoices', {});
  t.equal(open.count, 1);
  t.equal(open.totalOutstanding, paid.invoice.outstandingAfter);
});

test('crash recovery: pending call from a previous boot resumes, no duplicate', async (t) => {
  const key = k('resume');
  const first = await run('create_draft_sales_invoice', draftInput(key, { date: '2026-10-12' }));
  // Simulate a crash after the draft was saved but before completion.
  await fyo.db.update(AGENT_TOOL_CALL, { name: key, status: 'pending', bootId: 'previous-boot', response: null });
  const before = await counts();
  const resumed = await invokeAgentTool(fyo, 'create_draft_sales_invoice', draftInput(key, { date: '2026-10-12' }));
  t.equal(resumed.idempotency?.resumed, true);
  t.equal((resumed.result as { name: string }).name, first.name, 'same draft returned');
  t.equal((await counts()).invoices, before.invoices, 'no duplicate draft');
});

test('outstanding, trial balance: AR equals outstanding; balanced', async (t) => {
  const outstanding = await run('list_outstanding_invoices', {});
  t.equal(outstanding.totalOutstanding, '3219.89', '1019.89 + the 2200.00 re-approved invoice');

  const tb = await run('get_trial_balance', { fromDate: '2026-10-01', toDate: '2026-10-31' });
  t.equal(tb.balanced, true);
  t.equal(tb.totals.debit, tb.totals.credit);
  const debtors = tb.accounts.find((a: { account: string }) => a.account === 'Debtors');
  t.equal(debtors.closingDebit, outstanding.totalOutstanding, 'AR = outstanding');
  const sales = tb.accounts.find((a: { account: string }) => a.account === 'Sales');
  t.equal(sales.closingCredit, '2999.99', 'income = submitted net totals 999.99 + 2000.00 (drafts excluded)');

  const payables = await run('list_outstanding_purchase_invoices', {});
  const creditors = tb.accounts.find((a: { account: string }) => a.account === 'Creditors');
  t.equal(creditors.closingCredit, payables.totalOutstanding, 'AP = outstanding purchase invoices');

  const before = await run('get_trial_balance', { fromDate: '2026-09-01', toDate: '2026-10-04' });
  t.equal(before.accounts.length, 0, 'toDate is inclusive and nothing earlier');
});

test('http: manifest, tool route, invoke envelope, loopback guard', async (t) => {
  const handle = createAgentToolsHandler({ getFyo: () => fyo, token: '' });
  const server = http.createServer((req, res) => {
    void handle(req, res).then((handled) => {
      if (!handled) {
        res.writeHead(404);
        res.end();
      }
    });
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const port = (server.address() as AddressInfo).port;
  const base = `http://127.0.0.1:${port}/api/agent-tools`;

  const manifest = (await (await fetch(base)).json()) as { tools: { name: string }[] };
  for (const name of [
    'describe_schema',
    'create_draft_sales_invoice',
    'submit_document',
    'create_draft_payment',
    'create_draft_purchase_invoice',
    'request_approval',
    'list_outstanding_invoices',
    'list_outstanding_purchase_invoices',
    'get_trial_balance',
  ]) {
    t.ok(manifest.tools.some((x) => x.name === name), `manifest lists ${name}`);
  }

  const described = await fetch(`${base}/describe_schema`, {
    method: 'POST',
    body: JSON.stringify({ schemaName: 'SalesInvoice' }),
  });
  t.equal(described.status, 200);
  const body = (await described.json()) as { result: { fields: { fieldname: string }[] } };
  t.ok(body.result.fields.some((f) => f.fieldname === 'items'));

  const envelope = await fetch(`${base}/invoke`, {
    method: 'POST',
    body: JSON.stringify({ tool: 'describe_schema', input: { schemaName: 'Nope' } }),
  });
  t.equal(envelope.status, 404);
  t.equal(((await envelope.json()) as { code: string }).code, 'NOT_FOUND');

  const bad = await fetch(`${base}/create_draft_payment`, { method: 'POST', body: '{nope' });
  t.equal(bad.status, 400);

  // fetch() drops a custom Host header; use http.request to send one.
  const foreignStatus = await new Promise<number | undefined>((resolve, reject) => {
    const req = http.request(
      { host: '127.0.0.1', port, path: '/api/agent-tools', headers: { host: 'example.com' } },
      (res) => {
        res.resume();
        resolve(res.statusCode);
      }
    );
    req.on('error', reject);
    req.end();
  });
  t.equal(foreignStatus, 403, 'non-loopback Host refused without token');

  await new Promise<void>((resolve) => server.close(() => resolve()));
});

test('cancel needs its own approval; a submit approval never authorises a cancel', async (t) => {
  const d = await run('create_draft_sales_invoice', draftInput(k('draft'), { date: '2026-10-12' }));
  const req = await run('request_approval', { idempotencyKey: k('req'), ...who, schemaName: 'SalesInvoice', name: d.name });
  t.equal(req.approval.action, 'submit', 'default action is submit');
  await approve(req.approval.id);
  await run('submit_document', { idempotencyKey: k('submit'), ...who, schemaName: 'SalesInvoice', name: d.name });
  const posted = await counts();

  const cancel = { ...who, schemaName: 'SalesInvoice', name: d.name };
  t.equal((await fails('cancel_document', { ...cancel, idempotencyKey: k('cancel') })).code, 'APPROVAL_REQUIRED', 'the submit approval does not authorise a cancel');
  t.equal(
    (await fails('request_approval', { idempotencyKey: k('req'), ...who, schemaName: 'SalesInvoice', name: d.name })).code,
    'CONFLICT',
    'a posted document cannot be approved for posting again'
  );

  const creq = await run('request_approval', { idempotencyKey: k('creq'), ...who, schemaName: 'SalesInvoice', name: d.name, action: 'cancel' });
  t.equal(creq.approval.action, 'cancel');
  t.equal(creq.approval.snapshot.action, 'cancel', 'the action is part of the hashed content');
  t.equal(creq.approval.snapshot.document.name, d.name);
  t.equal(creq.approval.snapshot.document.grandTotal, d.grandTotal, 'the approver sees what is being reversed');
  t.notEqual(creq.approval.contentHash, req.approval.contentHash);
  t.equal((await fails('cancel_document', { ...cancel, idempotencyKey: k('cancel') })).code, 'APPROVAL_PENDING');

  await approve(creq.approval.id);
  await fyo.db.update('AgentApproval', { name: creq.approval.id, action: 'submit' });
  t.equal(
    (await fails('cancel_document', { ...cancel, idempotencyKey: k('cancel') })).code,
    'APPROVAL_REQUIRED',
    'a cancel approval whose action column is flipped no longer counts as a cancel approval'
  );
  t.equal((await run('get_approval', { id: creq.approval.id })).current, false, 'and its hash matches no submit content');
  await fyo.db.update('AgentApproval', { name: creq.approval.id, action: 'cancel' });
  t.deepEqual(await counts(), { ...posted, calls: (await counts()).calls, approvals: posted.approvals + 1 }, 'refusals changed nothing');

  const key = k('cancel');
  const done = await run('cancel_document', { ...cancel, idempotencyKey: key });
  t.equal(done.status, 'Cancelled');
  t.equal(done.approval.id, creq.approval.id);
  t.equal(done.approval.effectiveStatus, 'posted', 'cancel approval consumed');
  t.ok((await counts()).ledger > posted.ledger, 'reversing entries written');
  const rows = (await fyo.db.getAllRaw('AccountingLedgerEntry', {
    fields: ['account', 'debit', 'credit'],
    filters: { referenceName: d.name },
  })) as { account: string; debit: string; credit: string }[];
  const net: Record<string, number> = {};
  for (const r of rows) net[r.account] = (net[r.account] ?? 0) + Number(r.debit) - Number(r.credit);
  t.ok(Object.values(net).every((v) => Math.abs(v) < 1e-9), 'every account nets to zero for the cancelled invoice');

  const replay = await invokeAgentTool(fyo, 'cancel_document', { ...cancel, idempotencyKey: key });
  t.equal(replay.idempotency?.replayed, true);
  t.equal((await fails('cancel_document', { ...cancel, idempotencyKey: k('cancel') })).code, 'CONFLICT', 'already cancelled');
  const list = await run('list_approvals', { name: d.name, action: 'cancel' });
  t.deepEqual(list.approvals.map((a: { id: string }) => a.id), [creq.approval.id]);
  t.equal((await run('list_approvals', { name: d.name, action: 'submit' })).approvals[0].id, req.approval.id);
});

test('JournalEntry posting content: rows, date and reference are hashed', async (t) => {
  const accounts = (await fyo.db.getAllRaw('Account', { fields: ['name'], filters: { isGroup: false }, limit: 2 })) as { name: string }[];
  const je = fyo.doc.getNewDoc('JournalEntry', {
    entryType: 'Journal Entry',
    date: '2026-10-20',
    referenceNumber: 'BANK-0001',
    accounts: [
      { account: accounts[0].name, debit: fyo.pesa('125.50'), credit: fyo.pesa(0) },
      { account: accounts[1].name, debit: fyo.pesa(0), credit: fyo.pesa('125.50') },
    ],
  });
  await je.sync();
  const content = postingContent(je) as { date: string; accounts: { debit: string; credit: string }[] };
  t.equal(content.date, '2026-10-20');
  t.deepEqual(content.accounts.map((r) => [r.debit, r.credit]), [['125.50', '0.00'], ['0.00', '125.50']]);
  const before = documentHash(je);
  await (je.accounts as { set: (f: string, v: unknown) => Promise<void> }[])[0].set('debit', fyo.pesa('125.51'));
  t.notEqual(documentHash(je), before, 'changing a row changes the hash');
});

async function refusedPosting(post: () => Promise<unknown>) {
  try {
    await post();
  } catch (err) {
    if (err instanceof PostingRefusedError) return err;
    throw err;
  }
  throw new Error('posting unexpectedly succeeded');
}

test('WP2.2: the posting gate is the only check, for every path into the core', async (t) => {
  const leaf = (await fyo.db.getAllRaw('Account', {
    fields: ['name'],
    filters: { isGroup: false, rootType: 'Expense' },
    limit: 1,
  })) as { name: string }[];
  const before = await counts();

  // A direct in-process submit, not through submit_document, is asked too.
  const je = fyo.doc.getNewDoc('JournalEntry', {
    entryType: 'Journal Entry',
    date: '2026-10-21',
    referenceNumber: 'BANK-0002',
    userRemark: 'bank fee',
    accounts: [
      { account: leaf[0].name, debit: fyo.pesa('12.00'), credit: fyo.pesa(0) },
      { account: 'Cash', debit: fyo.pesa(0), credit: fyo.pesa('12.00') },
    ],
  });
  await je.sync();
  const direct = await refusedPosting(() => je.submit());
  t.equal(direct.code, 'APPROVAL_REQUIRED', 'direct je.submit() without an approval is refused by the gate');
  t.equal(direct.gateId, 'agent-approvals');
  t.equal(je.submitted, false, 'the instance is left a draft');
  t.equal((await fyo.db.get('JournalEntry', je.name!, ['submitted'])).submitted, false, 'nothing written');
  t.equal((await counts()).ledger, before.ledger, 'no ledger entries');

  // JournalEntry through the tools: approve, post, cancel on its own approval.
  const req = await run('request_approval', { idempotencyKey: k('req'), ...who, schemaName: 'JournalEntry', name: je.name });
  t.equal(req.approval.contentHash, documentHash(je), 'approval bound to the core posting content');
  t.equal(req.approval.snapshot.userRemark, 'bank fee');
  await approve(req.approval.id);
  const posted = await run('submit_document', { idempotencyKey: k('submit'), ...who, schemaName: 'JournalEntry', name: je.name });
  t.equal(posted.status, 'Submitted');
  t.equal(posted.approval.id, req.approval.id, 'the gate ref is the approval id');
  t.equal(posted.approval.effectiveStatus, 'posted', 'consumed after the core posted');
  t.deepEqual(
    posted.ledgerEntries.map((e: { account: string; debit: string; credit: string }) => [e.account, e.debit, e.credit]),
    [[leaf[0].name, '12.00', '0.00'], ['Cash', '0.00', '12.00']]
  );
  const creq = await run('request_approval', { idempotencyKey: k('creq'), ...who, schemaName: 'JournalEntry', name: je.name, action: 'cancel' });
  await approve(creq.approval.id);
  const cancelled = await run('cancel_document', { idempotencyKey: k('cancel'), ...who, schemaName: 'JournalEntry', name: je.name });
  t.equal(cancelled.status, 'Cancelled');
  t.equal(cancelled.approval.id, creq.approval.id);

  // makeAutoPayment would make the core post a payment nobody approved:
  // refused up front, even with an approved approval for the invoice.
  const auto = await run('create_draft_sales_invoice', draftInput(k('draft'), { date: '2026-10-22' }));
  const autoDoc = await fyo.doc.getDoc('SalesInvoice', auto.name, { skipDocumentCache: true });
  await autoDoc.setAndSync({ makeAutoPayment: true, autoPaymentAccount: 'Cash' });
  const autoAsk = { ...who, schemaName: 'SalesInvoice', name: auto.name };
  const areq = await run('request_approval', { idempotencyKey: k('req'), ...autoAsk });
  t.equal(areq.approval.snapshot.makeAutoPayment, true, 'the approver sees the flag');
  await approve(areq.approval.id).then(
    () => t.fail('approved though the gate refuses it'),
    (e) => t.equal(e.details?.reason, 'POSTING_REFUSED', 'not approved')
  );
  // Approved before issue 259.
  await approvedEarlier(() => approve(areq.approval.id));
  const beforeAuto = await counts();
  const autoErr = await fails('submit_document', { idempotencyKey: k('submit'), ...who, schemaName: 'SalesInvoice', name: auto.name });
  t.equal(autoErr.code, 'POSTING_REFUSED');
  t.deepEqual(autoErr.details?.fields, ['makeAutoPayment']);
  const afterAuto = await counts();
  t.deepEqual([afterAuto.ledger, afterAuto.payments], [beforeAuto.ledger, beforeAuto.payments], 'no invoice posting, no payment');
  t.equal((await fyo.db.get('SalesInvoice', auto.name, ['submitted'])).submitted, false);

  // An invoice with a posted payment: the core would cancel the payment as a
  // derived posting. Refused at request time and by the gate itself.
  const paid = (await fyo.db.getAll('PaymentFor', { fields: ['parent', 'referenceName'], filters: { referenceType: 'SalesInvoice' } })) as { parent: string; referenceName: string }[];
  const withPayment = paid.find((p) => p.parent === paymentName)!.referenceName;
  const conflict = await fails('request_approval', { idempotencyKey: k('creq'), ...who, schemaName: 'SalesInvoice', name: withPayment, action: 'cancel' });
  t.equal(conflict.code, 'CONFLICT');
  t.deepEqual(conflict.details?.payments, [paymentName], 'names the payments to cancel first');
  const inv = await fyo.doc.getDoc('SalesInvoice', withPayment, { skipDocumentCache: true });
  const cancelErr = await refusedPosting(() => inv.cancel());
  t.equal(cancelErr.code, 'CONFLICT', 'direct inv.cancel() refused before anything is written');
  t.equal((await fyo.db.get('SalesInvoice', withPayment, ['cancelled'])).cancelled, false);
  t.equal((await fyo.db.get('Payment', paymentName, ['cancelled'])).cancelled, false);

  // Derived postings and types the approval store does not cover.
  const base = { action: 'submit' as const, name: 'X-1', content: {}, contentHash: 'h', doc: je };
  const derived = await approvalsPostingGate.check(
    { ...base, schemaName: 'Payment', derivedFrom: { schemaName: 'SalesInvoice', name: 'S-1', action: 'submit', contentHash: 'h', ref: req.approval.id } } as PostingRequest,
    fyo
  );
  t.deepEqual([derived.allow, !derived.allow && derived.code], [false, 'POSTING_REFUSED'], 'derived postings refused');
  // #18 (lead core2-task r7): the stock documents are covered now, so they
  // are refused for want of an approval, not for their type.
  for (const schemaName of ['Shipment', 'PurchaseReceipt', 'StockMovement']) {
    const d = await approvalsPostingGate.check({ ...base, schemaName, derivedFrom: null } as PostingRequest, fyo);
    const message = d.allow ? '' : String((d as { message?: string }).message ?? '');
    t.deepEqual([d.allow, /approvals cover/.test(message)], [false, false], `${schemaName} without an approval: refused, not for its type (${message.slice(0, 80)})`);
  }
});

async function loadInvoice(name: string) {
  return (await fyo.doc.getDoc('SalesInvoice', name, { skipDocumentCache: true })) as unknown as { outstandingAmount: { round(n: number): string } };
}

/** Post a draft through request_approval → approve → submit_document. */
async function post(schemaName: string, name: string) {
  const req = await run('request_approval', { idempotencyKey: k('req'), ...who, schemaName, name });
  await approve(req.approval.id);
  return run('submit_document', { idempotencyKey: k('submit'), ...who, schemaName, name });
}

/**
 * The vouchers' ledger rows: live rows only (#54, lead r63), so a cancelled
 * voucher has none. `withReversals` reads every row, originals and their
 * reversals, for a check that a cancel nets to zero or that nothing was
 * ever posted.
 */
async function ledgerOf(names: string[], opts: { withReversals?: boolean } = {}) {
  return (await fyo.db.getAllRaw('AccountingLedgerEntry', {
    fields: ['account', 'debit', 'credit', 'referenceName', 'reverted'],
    filters: { referenceName: ['in', names], ...(opts.withReversals ? {} : { reverted: false }) },
  })) as { account: string; debit: string; credit: string; referenceName: string; reverted: number }[];
}

function netByAccount(rows: { account: string; debit: string; credit: string }[]) {
  const net: Record<string, string> = {};
  const sums: Record<string, ReturnType<typeof fyo.pesa>> = {};
  for (const r of rows) sums[r.account] = (sums[r.account] ?? fyo.pesa(0)).add(r.debit).sub(r.credit);
  for (const [a, v] of Object.entries(sums)) net[a] = v.round(2);
  return net;
}

test('WP2.1 credit notes: full and by line, sales and purchase, through the gate', async (t) => {
  const inv = await run('create_draft_sales_invoice', draftInput(k('draft'), { date: '2026-10-23' }));
  await post('SalesInvoice', inv.name);
  const cn = (input: Record<string, unknown>) => ({ idempotencyKey: k('cn'), ...who, invoiceType: 'SalesInvoice', invoice: inv.name, date: '2026-10-25', returnReason: 'Goods returned (test)', ...input });

  const draftOf = await fails('create_draft_credit_note', cn({ invoice: (await run('create_draft_sales_invoice', draftInput(k('draft'), { date: '2026-10-23' }))).name }));
  t.equal(draftOf.code, 'CONFLICT', 'a draft invoice cannot be returned');
  t.equal((await fails('create_draft_credit_note', cn({ date: '2026-10-22' }))).details?.field, 'date', 'before the invoice date');
  t.equal((await fails('create_draft_credit_note', cn({ lines: [{ item: 'Nope', quantity: 1 }] }))).details?.field, 'lines[0].item');
  t.equal((await fails('create_draft_credit_note', cn({ lines: [{ item: 'Agent Widget', quantity: 4 }] }))).details?.field, 'lines[0].quantity', 'more than sold');

  const before = await counts();
  const partialKey = k('cn');
  const partial = await run('create_draft_credit_note', { ...cn({ lines: [{ item: 'Agent Widget', quantity: 1 }] }), idempotencyKey: partialKey });
  t.equal(partial.status, 'Draft');
  t.equal(partial.isReturn, true);
  t.equal(partial.returnAgainst, inv.name);
  t.equal(partial.items[0].quantity, -1);
  t.equal(partial.items[0].rate, '333.33', 'rate from the invoice line');
  t.equal(partial.items[0].tax, 'GST-12', 'tax from the invoice line, not the item default (GST-18)');
  t.equal(partial.grandTotal, '-373.33', '333.33 + 12% tax, reversed');
  t.equal((await counts()).ledger, before.ledger, 'a draft credit note posts nothing');
  const replay = await invokeAgentTool(fyo, 'create_draft_credit_note', { ...cn({ lines: [{ item: 'Agent Widget', quantity: 1 }] }), idempotencyKey: partialKey });
  t.equal(replay.idempotency?.replayed, true);

  const rest = await run('create_draft_credit_note', cn({}));
  t.equal(rest.items[0].quantity, -2, 'full = what is still returnable, counting the open draft');
  t.equal(rest.grandTotal, '-746.66');
  t.equal((await fails('create_draft_credit_note', cn({}))).code, 'CONFLICT', 'nothing left to return');
  t.equal(
    (await fails('update_draft_invoice', { idempotencyKey: k('upd'), ...who, schemaName: 'SalesInvoice', name: rest.name, party: 'Agent Customer', date: '2026-10-25', items: [{ item: 'Agent Widget', quantity: 1, rate: '333.33', tax: 'GST-12' }] })).code,
    'BUSINESS_RULE_VIOLATION',
    'a credit note is not edited as an invoice'
  );

  t.equal((await fails('submit_document', { idempotencyKey: k('submit'), ...who, schemaName: 'SalesInvoice', name: partial.name })).code, 'APPROVAL_REQUIRED', 'the gate applies to credit notes');
  const postedPartial = await post('SalesInvoice', partial.name);
  t.equal(postedPartial.status, 'Applied');
  t.equal(postedPartial.approval.snapshot.isReturn, true, 'the approver sees a return');
  t.equal((await loadInvoice(inv.name)).outstandingAmount.round(2), '746.66', 'invoice outstanding reduced by the credit note');

  const postedRest = await post('SalesInvoice', rest.name);
  t.equal(postedRest.status, 'Applied');
  t.equal((await loadInvoice(inv.name)).outstandingAmount.round(2), '0.00');

  const rows = await ledgerOf([inv.name, partial.name, rest.name]);
  t.ok(rows.every((r) => !fyo.pesa(r.debit).isNegative() && !fyo.pesa(r.credit).isNegative()), 'no ledger row holds a negative amount');
  const net = netByAccount(rows);
  t.ok(Object.values(net).every((v) => v === '0.00'), `invoice + credit notes net every account to zero (${JSON.stringify(net)})`);
  const cnRows = rows.filter((r) => r.referenceName === partial.name);
  t.deepEqual(
    cnRows.map((r) => [r.account, fyo.pesa(r.debit).round(2), fyo.pesa(r.credit).round(2)]).sort(),
    [['CGST', '20.00', '0.00'], ['Debtors', '0.00', '373.33'], ['SGST', '20.00', '0.00'], ['Sales', '333.33', '0.00']].sort(),
    'the partial credit note reverses the receivable, income and tax'
  );

  // A return document built outside the tool (directly on the model, as
  // the desktop app would) cannot over-return: the core refuses it when it
  // is submitted (lead decision 3), before the gate, and submit_document
  // passes the core's message on. Issue 254: request_approval refuses it
  // with the same words, so nobody approves it first.
  const extra = fyo.doc.getNewDoc('SalesInvoice', {
    party: 'Agent Customer',
    account: 'Debtors',
    date: '2026-10-26',
    returnAgainst: inv.name,
    returnReason: 'Goods returned (test)',
    items: [{ item: 'Agent Widget', quantity: -1, rate: fyo.pesa('333.33'), tax: 'GST-12' }],
  });
  await extra.sync();
  const xreq = await fails('request_approval', { idempotencyKey: k('req'), ...who, schemaName: 'SalesInvoice', name: extra.name });
  t.equal(xreq.code, 'BUSINESS_RULE_VIOLATION', 'no approval is requested for it');
  t.ok(xreq.message.includes('more than is still unreturned'), `it says why: ${xreq.message}`);
  const over = await fails('submit_document', { idempotencyKey: k('submit'), ...who, schemaName: 'SalesInvoice', name: extra.name });
  t.equal(over.code, 'BUSINESS_RULE_VIOLATION', 'over-return refused by the core');
  t.ok(over.message.includes('more than is still unreturned'), `the core names what is left: ${over.message}`);
  t.equal((await ledgerOf([extra.name!], { withReversals: true })).length, 0, 'nothing posted, not even a reversed pair');

  // Cancelling a credit note needs its own approval and restores the invoice.
  const creq = await run('request_approval', { idempotencyKey: k('creq'), ...who, schemaName: 'SalesInvoice', name: rest.name, action: 'cancel' });
  await approve(creq.approval.id);
  const cancelled = await run('cancel_document', { idempotencyKey: k('cancel'), ...who, schemaName: 'SalesInvoice', name: rest.name });
  t.equal(cancelled.status, 'Cancelled');
  t.equal((await loadInvoice(inv.name)).outstandingAmount.round(2), '746.66', 'cancelling the credit note restores the outstanding');

  // Purchase side: a debit note by line.
  const bill = await run('create_draft_purchase_invoice', {
    idempotencyKey: k('pinv'), ...who, party: 'Agent Supplier', date: '2026-10-23',
    items: [{ item: 'Agent Widget', quantity: 5, rate: '200.00', tax: 'GST-18' }],
  });
  await post('PurchaseInvoice', bill.name);
  const dn = await run('create_draft_credit_note', {
    returnReason: 'Goods returned (test)',
    idempotencyKey: k('dn'), ...who, invoiceType: 'PurchaseInvoice', invoice: bill.name, date: '2026-10-24',
    lines: [{ item: 'Agent Widget', quantity: 2 }],
  });
  t.equal(dn.grandTotal, '-472.00', '2 × 200 + 18% tax, reversed');
  t.equal(dn.payableAccount, 'Creditors');
  const postedDn = await post('PurchaseInvoice', dn.name);
  t.equal(postedDn.status, 'Applied');
  const billDoc = await fyo.doc.getDoc('PurchaseInvoice', bill.name, { skipDocumentCache: true });
  t.equal((billDoc.outstandingAmount as unknown as { round(n: number): string }).round(2), '708.00', 'payable reduced to 3 × 236');
  const dnRows = await ledgerOf([dn.name]);
  t.ok(dnRows.every((r) => !fyo.pesa(r.debit).isNegative() && !fyo.pesa(r.credit).isNegative()), 'no negative amounts on the purchase side');
  t.equal(netByAccount(dnRows).Creditors, '472.00', 'the debit note debits the payable');

  // Percentage and fixed-amount discounts are repeated on the credit note;
  // a discount after tax remains refused.
  const settings = await fyo.doc.getDoc('AccountingSettings');
  await settings.setAndSync('enableDiscounting', true);
  const disc = await run('create_draft_sales_invoice', draftInput(k('draft'), { date: '2026-10-23' }));
  const discDoc = await fyo.doc.getDoc('SalesInvoice', disc.name, { skipDocumentCache: true });
  await (discDoc.items as Doc[])[0].set('itemDiscountPercent', 5);
  await discDoc.setAndSync({ discountPercent: 10 });
  const discPosted = await post('SalesInvoice', disc.name);
  const discNote = await run('create_draft_credit_note', cn({ invoice: disc.name }));
  t.equal(discNote.grandTotal, `-${discPosted.grandTotal}`, 'the full credit note mirrors the discounted invoice');
  t.equal(discNote.creditNote.completesReturn, true);
  t.equal(discNote.creditNote.exact, true, 'one full note is the exact completing note');
  await post('SalesInvoice', discNote.name);
  const discRows = await ledgerOf([disc.name, discNote.name]);
  t.ok(discRows.some((r) => r.referenceName === discNote.name && r.account === 'Discounts'), 'the note posts its discount to the discount account');
  t.ok(!discRows.some((r) => r.account === 'Round Off'), 'nothing to Round Off');
  t.ok(Object.values(netByAccount(discRows)).every((v) => v === '0.00'), 'discounted invoice + credit note net to zero');

  {
    const d = await run('create_draft_sales_invoice', draftInput(k('draft'), { date: '2026-10-23' }));
    const dd = await fyo.doc.getDoc('SalesInvoice', d.name, { skipDocumentCache: true });
    await dd.setAndSync({ setDiscountAmount: true, discountAmount: fyo.pesa('10.00') });
    await post('SalesInvoice', d.name);
    const note = await run('create_draft_credit_note', cn({ invoice: d.name }));
    t.ok(note.name, 'an invoice discount amount can be returned');
  }
  {
    const d = await run('create_draft_sales_invoice', draftInput(k('draft'), { date: '2026-10-23' }));
    const dd = await fyo.doc.getDoc('SalesInvoice', d.name, { skipDocumentCache: true });
    await dd.setAndSync({ discountAfterTax: true, discountPercent: 10 });
    await post('SalesInvoice', d.name);
    const refused = await fails('create_draft_credit_note', cn({ invoice: d.name }));
    t.equal(refused.code, 'BUSINESS_RULE_VIOLATION', 'discount after tax is refused');
  }
  await settings.setAndSync('enableDiscounting', false);
});

test('WP2.1 credit notes: the completing note is exact (verifier r1 F1, lead decision 2); an item on two lines', async (t) => {
  await run('create_item', {
    idempotencyKey: k('item'), ...who, name: 'Drift Item', for: 'Both', itemType: 'Product',
    incomeAccount: 'Sales', expenseAccount: 'Cost of Goods Sold', tax: 'GST-18', rate: '10.05',
  });
  const inv = await run('create_draft_sales_invoice', draftInput(k('draft'), {
    date: '2026-10-23', items: [{ item: 'Drift Item', quantity: 2, rate: '10.05', tax: 'GST-18' }],
  }));
  t.equal(inv.grandTotal, '23.72', '20.10 + 1.81 + 1.81');
  await post('SalesInvoice', inv.name);
  const cn = (input: Record<string, unknown>) => ({ idempotencyKey: k('cn'), ...who, invoiceType: 'SalesInvoice', invoice: inv.name, date: '2026-10-25', returnReason: 'Goods returned (test)', ...input });

  const first = await run('create_draft_credit_note', cn({ lines: [{ item: 'Drift Item', quantity: 1 }] }));
  t.equal(first.grandTotal, '-11.85', 'tax rounded on its own line: 0.90 + 0.90');
  t.equal(first.creditNote.completesReturn, false);
  t.equal(first.creditNote.exact, false);
  await post('SalesInvoice', first.name);

  const rest = await run('create_draft_credit_note', cn({}));
  t.equal(rest.items[0].quantity, -1, 'the rest is what is left');
  t.equal(rest.creditNote.completesReturn, true);
  t.equal(rest.creditNote.exact, true, 'the core takes the invoice remainder');
  t.equal(rest.grandTotal, '-11.87', '23.72 - 11.85: no residue');
  t.deepEqual(rest.taxes.map((x: { amount: string }) => x.amount), ['-0.91', '-0.91'], "the invoice's remaining tax per account");
  t.equal(rest.items[0].rate, '10.05', 'rate as on the invoice');
  await post('SalesInvoice', rest.name);
  t.equal((await loadInvoice(inv.name)).outstandingAmount.round(2), '0.00', 'fully returned: nothing outstanding');
  t.equal((await fails('create_draft_credit_note', cn({}))).code, 'CONFLICT', 'nothing left to return');

  // An item on two lines (desktop-built invoice): returns are per line.
  const two = fyo.doc.getNewDoc('SalesInvoice', {
    party: 'Agent Customer', account: 'Debtors', date: '2026-10-23',
    items: [
      { item: 'Agent Widget', quantity: 2, rate: fyo.pesa('100.00'), tax: 'GST-12' },
      { item: 'Agent Widget', quantity: 1, rate: fyo.pesa('120.00'), tax: 'GST-12' },
    ],
  });
  await two.sync();
  await post('SalesInvoice', two.name!);
  const twoCn = (lines: unknown) => ({ idempotencyKey: k('cn'), ...who, invoiceType: 'SalesInvoice', invoice: two.name, date: '2026-10-25', returnReason: 'Goods returned (test)', lines });
  t.equal((await fails('create_draft_credit_note', twoCn([{ item: 'Agent Widget', quantity: 1 }]))).details?.field, 'lines[0].line', 'which line must be said');
  t.equal((await fails('create_draft_credit_note', twoCn([{ item: 'Agent Widget', quantity: 2, line: 2 }]))).details?.field, 'lines[0].quantity', 'line 2 has 1');
  const second = await run('create_draft_credit_note', twoCn([{ item: 'Agent Widget', quantity: 1, line: 2 }]));
  t.equal(second.items[0].rate, '120.00', "line 2's rate");
  await post('SalesInvoice', second.name);
  const restTwo = await run('create_draft_credit_note', { returnReason: 'Goods returned (test)', idempotencyKey: k('cn'), ...who, invoiceType: 'SalesInvoice', invoice: two.name, date: '2026-10-25' });
  t.deepEqual(restTwo.items.map((r: { quantity: number; rate: string }) => [r.quantity, r.rate]), [[-2, '100.00']], 'only line 1 is left (not doubled)');
});

test('WP2.4 bank: import, duplicates, match, reconcile, drafts from lines through the gate', async (t) => {
  const [bankRow] = (await fyo.db.getAllRaw('Account', {
    fields: ['name'],
    filters: { accountType: 'Bank', isGroup: false },
    orderBy: 'name',
    order: 'asc',
  })) as { name: string }[];
  const [expenseRow] = (await fyo.db.getAllRaw('Account', {
    fields: ['name'],
    filters: { rootType: 'Expense', isGroup: false },
    orderBy: 'name',
    order: 'asc',
  })) as { name: string }[];
  const bank = bankRow.name;
  const expense = expenseRow.name;
  // #54: every row, no `reverted` filter, on purpose: an all-time sum, in
  // which a cancel's original and reversal net to zero.
  const bankBalance = async () =>
    netByAccount(
      (await fyo.db.getAllRaw('AccountingLedgerEntry', {
        fields: ['account', 'debit', 'credit'],
        filters: { account: bank },
      })) as { account: string; debit: string; credit: string }[]
    )[bank] ?? '0.00';
  const opening = await bankBalance();
  const lineCount = () => fyo.db.count('BankStatementLine');

  // Two posted payments into the bank: one cleared the day the bank shows
  // it, one with a clearance date the bank line will correct.
  const paid = async (rate: string, day: string, ref: string, clearanceDate: string, amount?: string) => {
    const inv = await run('create_draft_sales_invoice', draftInput(k('draft'), {
      date: '2026-11-01', items: [{ item: 'Agent Widget', quantity: 1, rate, tax: 'GST-18' }],
    }));
    await post('SalesInvoice', inv.name);
    const pay = await run('create_draft_payment', {
      idempotencyKey: k('pay'), ...who, invoiceType: 'SalesInvoice', invoice: inv.name, amount: amount ?? inv.grandTotal,
      date: day, cashAccount: bank, paymentMethod: 'Bank', referenceId: ref, clearanceDate,
    });
    await post('Payment', pay.payment.name);
    return pay.payment.name as string;
  };
  // payA pays 50.00 of 118.00: upstream refuses to cancel a payment larger
  // than its invoice's outstanding (verifier r1 F2), which would hide F3.
  const payA = await paid('100.00', '2026-11-02', 'REF-A1', '2026-11-03', '50.00');
  const payB = await paid('50.00', '2026-11-05', 'REF-B2', '2026-11-05'); // 59.00

  const csv = [
    'Date,Description,Reference,Amount',
    '2026-11-03,"Agent Customer, invoice",REF-A1,50.00',
    '2026-11-04,Bank charges,,-12.50',
    '2026-11-05,Deposit from Agent Customer,DEP-9,250.00',
    '2026-11-06,Agent Customer,REF-B2,59.00',
  ].join('\r\n');
  const mapping = { date: 'Date', description: 'description', reference: 'Reference', amount: 'Amount' };
  const imp = (input: Record<string, unknown>) => ({ idempotencyKey: k('imp'), ...who, account: bank, content: csv, mapping, ...input });

  // Refusals create nothing.
  const linesBefore = await lineCount();
  const badRow = await fails('import_bank_statement', imp({ content: `${csv}\r\n2026-13-01,Bad,,1.00` }));
  t.equal(badRow.details?.field, 'content', 'an invalid row refuses the whole file');
  t.ok(badRow.message.includes('row 6'), 'the error names the row');
  t.equal((await fails('import_bank_statement', imp({ mapping: { ...mapping, amount: 'Value' } }))).details?.field, 'mapping', 'unknown column');
  t.equal((await fails('import_bank_statement', imp({ mapping: { date: 'Date' } }))).details?.field, 'mapping.amount', 'no amount column');
  const notBank = await fails('import_bank_statement', imp({ account: 'Sales' }));
  t.deepEqual([notBank.code, notBank.details?.field, notBank.details?.bankCode], ['VALIDATION_ERROR', 'account', 'BANK_ACCOUNT_INVALID']);
  t.equal((await fails('import_bank_statement', imp({ closingBalance: 10 }))).details?.field, 'closingBalance', 'JSON number refused');
  t.equal(await lineCount(), linesBefore, 'refused imports created no line');

  const ledgerBefore = (await counts()).ledger;
  const closing = fyo.pesa(opening).add('50.00').sub('12.50').add('250.00').add('59.00').round(2);
  const input = imp({ source: 'test.csv', closingBalance: closing });
  const first = await invokeAgentTool(fyo, 'import_bank_statement', input);
  const imported = first.result as { statement: string; created: number; duplicates: number; createdLines: string[] };
  t.equal(imported.created, 4);
  t.equal(imported.duplicates, 0);
  t.equal((await counts()).ledger, ledgerBefore, 'import posts nothing');
  t.equal((await invokeAgentTool(fyo, 'import_bank_statement', input)).idempotency?.replayed, true, 'same key: replay');
  const again = await run('import_bank_statement', imp({}));
  t.deepEqual([again.statement, again.created, again.duplicates], [null, 0, 4], 'same lines, new key: all duplicates, nothing created');
  t.equal(await lineCount(), linesBefore + 4);

  const open = await run('list_unreconciled_bank_lines', { statement: imported.statement });
  t.equal(open.count, 4);
  const [lineA, charges, deposit, lineB] = open.lines as { name: string; amount: string; description: string; status: string }[];
  t.deepEqual(open.lines.map((l: { amount: string }) => l.amount), ['50.00', '-12.50', '250.00', '59.00'], 'signed, oldest first');
  t.equal(lineA.description, 'Agent Customer, invoice', 'quoted field kept whole');

  const sugg = await run('suggest_matches', { line: lineA.name });
  t.equal(sugg.candidates[0].name, payA, 'the payment is suggested');
  t.equal(sugg.candidates[0].referenceMatches, true);
  t.equal((await run('suggest_matches', { line: deposit.name })).candidates.length, 0, 'nothing matches the deposit');
  t.equal((await fails('suggest_matches', { line: 'BSL-missing' })).code, 'NOT_FOUND');

  // Reconcile: no posting; idempotent; one line per payment.
  const rec = (line: string, target: Record<string, unknown>) => ({ idempotencyKey: k('rec'), ...who, line, ...target });
  t.equal((await fails('reconcile_bank_line', rec(lineA.name, {}))).code, 'VALIDATION_ERROR', 'payment or journalEntry required');
  const noMatch = await fails('reconcile_bank_line', rec(deposit.name, { payment: payA }));
  t.deepEqual([noMatch.code, noMatch.details?.field, noMatch.details?.bankCode], ['BUSINESS_RULE_VIOLATION', 'payment', 'BANK_NO_MATCH']);
  // F3 (verifier r2): a cancel approved before the payment was reconciled.
  const cancelA = await run('request_approval', { idempotencyKey: k('req'), ...who, schemaName: 'Payment', name: payA, action: 'cancel' });
  await approve(cancelA.approval.id);
  const ledger1 = (await counts()).ledger;
  const done = await run('reconcile_bank_line', rec(lineA.name, { payment: payA }));
  t.equal(done.changed, true);
  t.equal(done.line.status, 'Reconciled');
  t.equal(done.clearedOn, '2026-11-03', 'cleared on the line date');
  t.equal((await counts()).ledger, ledger1, 'reconciling posts nothing');
  t.equal((await run('reconcile_bank_line', rec(lineA.name, { payment: payA }))).changed, false, 'again: no change');
  t.equal((await fails('reconcile_bank_line', rec(lineA.name, { payment: payB }))).code, 'CONFLICT', 'line already reconciled to another payment');
  const stored = (await fyo.db.getAllRaw('BankStatementLine', { fields: ['reconciledBy', 'reconcileReason'], filters: { name: lineA.name } }))[0];

  // F3: a payment a bank line clears cannot be cancelled, on any path (the
  // core's beforeCancel, BANK_DOCUMENT_RECONCILED).
  const ledgerF3 = (await counts()).ledger;
  const cancelled = await fails('cancel_document', { idempotencyKey: k('cancel'), ...who, schemaName: 'Payment', name: payA });
  t.deepEqual([cancelled.code, cancelled.details?.bankCode], ['CONFLICT', 'BANK_DOCUMENT_RECONCILED'], 'cancel_document refused even with an approved cancel');
  t.ok(cancelled.message.includes(lineA.name), 'names the line');
  const early = await fails('request_approval', { idempotencyKey: k('req'), ...who, schemaName: 'Payment', name: payA, action: 'cancel' });
  t.deepEqual([early.code, early.details?.bankCode], ['CONFLICT', 'BANK_DOCUMENT_RECONCILED'], 'no cancel approval is asked for');
  const payDoc = await fyo.doc.getDoc('Payment', payA, { skipDocumentCache: true });
  let direct: unknown = null;
  try { await payDoc.cancel(); } catch (err) { direct = err; }
  t.equal((direct as { code?: string })?.code, 'BANK_DOCUMENT_RECONCILED', 'a direct in-process cancel is refused by the core');
  const afterF3 = (await fyo.db.getAllRaw('Payment', { fields: ['submitted', 'cancelled'], filters: { name: payA } }))[0];
  t.deepEqual([Boolean(afterF3.submitted), Boolean(afterF3.cancelled)], [true, false], 'the payment is still posted');
  const lineF3 = (await run('suggest_matches', { line: lineA.name })).line;
  t.deepEqual([lineF3.status, lineF3.payment], ['Reconciled', payA], 'the line is unchanged');
  t.equal((await counts()).ledger, ledgerF3, 'no ledger row written');
  t.deepEqual([stored.reconciledBy, stored.reconcileReason], ['test-agent', 'unit test'], 'caller and reason stored on the line');

  // The bank cleared payB a day after its approved clearance date. The line
  // records that; the payment is not written to (lead decision 1), so its
  // approval stays current.
  const moved = await run('reconcile_bank_line', rec(lineB.name, { payment: payB }));
  t.equal(moved.clearedOn, '2026-11-06', 'cleared on the line date');
  const payBRow = (await fyo.db.getAllRaw('Payment', { fields: ['clearanceDate'], filters: { name: payB } }))[0];
  t.equal(String(payBRow.clearanceDate).slice(0, 10), '2026-11-05', 'the approved clearanceDate is not written to');
  const usedB = (await run('list_approvals', { schemaName: 'Payment', name: payB })).approvals[0];
  const afterB = await run('get_approval', { id: usedB.id });
  t.deepEqual([afterB.current, afterB.effectiveStatus], [true, 'posted'], 'the used approval still matches the payment');

  // Unmatched lines → drafts → approval → post → reconcile.
  const draft = (line: string, extra: Record<string, unknown>) => ({ idempotencyKey: k('fromline'), ...who, line, ...extra });
  t.equal((await fails('create_draft_from_bank_line', draft(charges.name, { type: 'JournalEntry' }))).details?.field, 'account');
  t.equal((await fails('create_draft_from_bank_line', draft(charges.name, { type: 'JournalEntry', account: expense, party: 'Agent Customer' }))).details?.field, 'party', 'party is for payments only');
  t.equal((await fails('create_draft_from_bank_line', draft(lineA.name, { type: 'JournalEntry', account: expense }))).code, 'CONFLICT', 'a reconciled line gets no draft');
  const ledger2 = (await counts()).ledger;
  const je = await run('create_draft_from_bank_line', draft(charges.name, { type: 'JournalEntry', account: expense }));
  t.equal(je.created, true);
  t.equal(je.line.status, 'Drafted');
  t.equal(je.draft.status, 'Draft');
  t.deepEqual(je.draft.accounts.map((r: { account: string; debit: string; credit: string }) => [r.account, r.debit, r.credit]), [[bank, '0.00', '12.50'], [expense, '12.50', '0.00']]);
  t.equal((await run('create_draft_from_bank_line', draft(charges.name, { type: 'JournalEntry', account: expense }))).created, false, 'the line keeps its draft');
  t.equal((await fails('create_draft_from_bank_line', draft(charges.name, { type: 'Payment', party: 'Agent Customer' }))).code, 'CONFLICT', 'a different kind of draft is refused');
  t.equal((await counts()).ledger, ledger2, 'drafts post nothing');
  t.equal((await fails('submit_document', { idempotencyKey: k('submit'), ...who, schemaName: 'JournalEntry', name: je.draft.name })).code, 'APPROVAL_REQUIRED', 'a draft from a bank line needs an approval like any draft');
  await post('JournalEntry', je.draft.name);
  t.equal((await run('reconcile_bank_line', rec(charges.name, { journalEntry: je.draft.name }))).line.status, 'Reconciled');

  const dep = await run('create_draft_from_bank_line', draft(deposit.name, { type: 'Payment', party: 'Agent Customer', paymentMethod: 'Bank' }));
  t.equal(dep.draft.invoice, null, 'a payment on account');
  t.deepEqual([dep.draft.payment.paymentType, dep.draft.payment.amount, dep.draft.payment.cashAccount, dep.draft.payment.date], ['Receive', '250.00', bank, '2026-11-05']);
  const depPosted = await post('Payment', dep.draft.payment.name);
  t.equal(depPosted.invoice, null);
  t.equal(depPosted.payment.ledgerEntries.length, 2);
  t.equal((await run('reconcile_bank_line', rec(deposit.name, { payment: dep.draft.payment.name }))).clearedOn, '2026-11-05');

  t.equal((await run('list_unreconciled_bank_lines', { statement: imported.statement })).count, 0, 'every line reconciled');
  t.equal(await bankBalance(), closing, 'bank ledger balance == statement closing balance');
  const recon = await getBankReconciliation(fyo, imported.statement);
  t.equal(recon.difference?.round(2), '0.00', 'core reconciliation: no difference');
  const tool = await run('get_bank_reconciliation', { statement: imported.statement });
  t.deepEqual(
    [tool.ledgerBalance, tool.statementBalance, tool.difference, tool.reconciled, tool.unreconciledLines.length, tool.unclearedDocuments.length],
    [fyo.pesa(closing).round(2), fyo.pesa(closing).round(2), '0.00', true, 0, 0],
    'get_bank_reconciliation: ledger == statement, no reconciling items'
  );
  t.equal((await fails('get_bank_reconciliation', { statement: 'BST-missing' })).code, 'NOT_FOUND');

  // Undo a reconciliation, then the payment can be cancelled (its approved
  // cancel is still current: reconcile wrote nothing to the payment).
  const undo = { idempotencyKey: k('unrec'), ...who, line: lineA.name };
  const undone = await run('unreconcile_bank_line', undo);
  t.deepEqual([undone.changed, undone.line.status, undone.line.payment, undone.unreconciledFrom?.name], [true, 'Unreconciled', null, payA]);
  t.ok(undone.auditRecord, 'an AuditRecord keeps what was undone');
  t.equal((await run('unreconcile_bank_line', { ...undo, idempotencyKey: k('unrec') })).changed, false, 'again: no change');
  const ledgerU = (await counts()).ledger;
  t.equal((await run('cancel_document', { idempotencyKey: k('cancel'), ...who, schemaName: 'Payment', name: payA })).payment.status, 'Cancelled', 'then the cancel goes through');
  t.ok((await counts()).ledger > ledgerU, 'the core reversed the payment');
  const reopened = await run('get_bank_reconciliation', { statement: imported.statement });
  // The core counts live ledger rows only, as the trial balance does (lead
  // core-task r4): the cancelled payA is out of the books whatever the date
  // of its reversal, and is listed nowhere. The bank's 50.00 is now the open
  // line, which explains the books/bank gap, so difference is 0.
  t.deepEqual(
    [
      reopened.reconciled,
      reopened.difference,
      reopened.openingDifference?.amount,
      reopened.unreconciledLines.map((l: { name: string }) => l.name),
      reopened.openingDifference?.candidates.map((d: { name: string }) => d.name),
      reopened.unclearedDocuments.map((d: { name: string }) => d.name),
    ],
    [true, '0.00', '0.00', [lineA.name], [], []],
    'the cancelled payment is gone; the open line is the reconciling item'
  );
  t.equal(reopened.ledgerBalance, fyo.pesa(closing).sub('50.00').round(2), 'ledger balance is the closing balance less the open line');
});

test('create_draft_from_bank_line: the payment goes the way the money does, and the bank is cashAccount (issue 271)', async (t) => {
  const [bankRow] = (await fyo.db.getAllRaw('Account', {
    fields: ['name'],
    filters: { accountType: 'Bank', isGroup: false },
    orderBy: 'name',
    order: 'asc',
  })) as { name: string }[];
  const bank = bankRow.name;
  const csv = [
    'Date,Description,Reference,Amount',
    '2026-11-20,Refund to Agent Customer,RF-1,-30.00',
    '2026-11-21,Refund from Agent Supplier,RF-2,20.00',
  ].join('\r\n');
  const mapping = { date: 'Date', description: 'description', reference: 'Reference', amount: 'Amount' };
  const imported = await run('import_bank_statement', { idempotencyKey: k('imp'), ...who, account: bank, content: csv, mapping });
  const [refund, back] = (await run('list_unreconciled_bank_lines', { statement: imported.statement })).lines as { name: string }[];
  const leaf = async (accountType: string) =>
    ((await fyo.db.getAllRaw('Account', { fields: ['name'], filters: { accountType, isGroup: false }, orderBy: 'name', order: 'asc' }))[0] as { name: string }).name;
  const [receivable, payable] = [await leaf('Receivable'), await leaf('Payable')];
  const draft = (line: string, party: string, partyAccount: string) => ({ idempotencyKey: k('fromline'), ...who, line, type: 'Payment', party, partyAccount, paymentMethod: 'Bank' });
  const accountsOf = async (name: string) => (await fyo.db.getAllRaw('Payment', { fields: ['paymentType', 'account', 'paymentAccount'], filters: { name } }))[0];

  // Money out to a customer, a refund: paid, whatever the party's role.
  const out = (await run('create_draft_from_bank_line', draft(refund.name, 'Agent Customer', payable))).draft.payment;
  const outRaw = await accountsOf(out.name);
  t.deepEqual([outRaw.paymentType, outRaw.account], ['Pay', bank], 'stored: Pay, the bank pays');
  t.equal(out.cashAccount, bank, 'cashAccount is the bank');
  t.deepEqual([out.partyAccount, outRaw.paymentAccount], [payable, payable], 'partyAccount is the party account given');

  // Money in from a supplier: received.
  const inn = (await run('create_draft_from_bank_line', draft(back.name, 'Agent Supplier', receivable))).draft.payment;
  const inRaw = await accountsOf(inn.name);
  t.deepEqual([inRaw.paymentType, inRaw.paymentAccount], ['Receive', bank], 'stored: Receive, the bank receives');
  t.deepEqual([inn.cashAccount, inn.partyAccount, inRaw.account], [bank, receivable, receivable], 'cashAccount is the bank, partyAccount the party account given');
});

test('cancel_document: a payment larger than the outstanding (Spike 05 WP2.5, core WP1.3)', async (t) => {
  const inv = await run('create_draft_sales_invoice', draftInput(k('draft'), { date: '2026-10-26' }));
  await post('SalesInvoice', inv.name);
  const pay = async (amount: string) => {
    const d = await run('create_draft_payment', {
      idempotencyKey: k('pay'),
      ...who,
      invoiceType: 'SalesInvoice',
      invoice: inv.name,
      amount,
      date: '2026-10-27',
      cashAccount: 'Cash',
      paymentMethod: 'Cash',
    });
    await post('Payment', d.payment.name);
    return d.payment.name as string;
  };
  const first = await pay('700.00');
  await pay('419.99');
  t.equal((await loadInvoice(inv.name)).outstandingAmount.round(2), '0.00', 'paid in two payments');

  // The first payment (700.00) is larger than the outstanding (0.00).
  const before = await counts();
  const creq = await run('request_approval', { idempotencyKey: k('creq'), ...who, schemaName: 'Payment', name: first, action: 'cancel' });
  await approve(creq.approval.id);
  const done = await run('cancel_document', { idempotencyKey: k('cancel'), ...who, schemaName: 'Payment', name: first });
  t.equal(done.payment.status, 'Cancelled', 'cancelled through cancel_document');
  t.equal(done.approval.id, creq.approval.id, 'on its cancel approval');
  t.deepEqual(
    [done.invoice.outstandingBefore, done.invoice.outstandingAfter, done.invoice.status],
    ['0.00', '700.00', 'PartlyPaid'],
    "the result: the invoice's outstanding from 0.00 back to 700.00"
  );
  t.equal((await loadInvoice(inv.name)).outstandingAmount.round(2), '700.00', "the invoice's outstanding comes back");
  const rows = await ledgerOf([first], { withReversals: true });
  t.ok(rows.length > 2 && rows.every((r) => r.reverted), 'the payment and its reversal are marked reverted');
  t.ok(Object.values(netByAccount(rows)).every((v) => Number(v) === 0), 'the cancel reverses exactly what was posted');
  // #54 (lead r63): ledgerOf reads live rows unless asked; a cancelled
  // voucher has none.
  t.deepEqual(await ledgerOf([first]), [], 'live rows: the cancelled payment has none');
  t.equal((await counts()).ledger, before.ledger + 2, 'two reversing rows, nothing else');

  const over = await fails('create_draft_payment', {
    idempotencyKey: k('pay'),
    ...who,
    invoiceType: 'SalesInvoice',
    invoice: inv.name,
    amount: '700.01',
    date: '2026-10-28',
    cashAccount: 'Cash',
    paymentMethod: 'Cash',
  });
  t.equal(over.details!.field, 'amount', 'a new payment over the outstanding is still refused');
});

test('teardown: approver token for this file', (t) => {
  delete process.env.PACIOLI_APPROVER_TOKEN;
  t.end();
});

// #114 tools r133: get_einvoice_status reads einvoiceSnapshot (a Vietnamese
// field) only while e-invoicing is on; this company isn't Vietnamese.
test('#114 get_einvoice_status outside Vietnam: off, an empty list, no error', async (t) => {
  const [inv] = (await fyo.db.getAllRaw('SalesInvoice', {
    fields: ['name'],
    filters: { submitted: true },
  })) as { name: string }[];
  const one = await run('get_einvoice_status', { invoice: inv.name });
  const list = await run('get_einvoice_status', {});
  t.deepEqual(
    [one.einvoicing, one.state, one.reason, list.einvoicing, list.total],
    [{ on: false }, 'not-issued', 'einvoicing-off', { on: false }, 0],
    `${inv.name}: not issued, einvoicing-off; the list empty`
  );
});

closeTestFyo(fyo, __filename);
