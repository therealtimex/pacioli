import http from 'http';
import { AddressInfo } from 'net';
import test from 'tape';
import { closeTestFyo, getTestFyo, setupTestFyo } from 'tests/helpers';
import { AgentToolError } from '../errors';
import { createAgentToolsHandler } from '../http';
import { invokeAgentTool } from '../invoke';
import { AGENT_TOOL_CALL } from '../store';

const fyo = getTestFyo();
setupTestFyo(fyo, __filename);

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

  const missing = await fails('record_payment', { invoice: 'X' });
  const missingFields = (missing.details!.issues as { field: string }[]).map((i) => i.field);
  for (const f of ['idempotencyKey', 'agentId', 'reason', 'amount', 'date', 'paymentAccount', 'paymentMethod']) {
    t.ok(missingFields.includes(f), `${f} is required`);
  }

  const tax = await fails('create_draft_sales_invoice', {
    ...draftInput(k('tax')),
    items: [{ item: 'Agent Widget', quantity: 1, rate: '10.00', tax: null }],
  });
  t.equal(tax.details!.field, 'items[0].tax', 'item default tax must be stated explicitly');
});

let invoiceName = '';
test('draft posts nothing; submit_document posts; idempotent replay', async (t) => {
  const before = await counts();
  const key = k('draft');
  const draft = await run('create_draft_sales_invoice', draftInput(key));
  invoiceName = draft.name;
  t.equal(draft.status, 'Draft');
  t.equal(draft.postedToLedger, false);
  t.equal(draft.items[0].rate, '333.33', 'explicit rate kept (item list price is 500)');
  t.equal(draft.netTotal, '999.99');
  t.equal(draft.grandTotal, '1119.9888', 'money serialised at full precision');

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

  const submitKey = k('submit');
  const submitted = await run('submit_document', {
    idempotencyKey: submitKey,
    ...who,
    schemaName: 'SalesInvoice',
    name: invoiceName,
  });
  t.equal(submitted.status, 'Unpaid');
  t.equal(submitted.ledgerEntries.length, 4, 'Debtors, Sales, CGST, SGST');
  t.equal(submitted.ledgerEntries[0].date, '2026-10-05', 'ledger date is the invoice date');
  const afterSubmit = await counts();
  t.equal(afterSubmit.ledger, afterDraft.ledger + 4);

  const again = await invokeAgentTool(fyo, 'submit_document', {
    idempotencyKey: submitKey,
    ...who,
    schemaName: 'SalesInvoice',
    name: invoiceName,
  });
  t.equal(again.idempotency?.replayed, true);
  t.deepEqual((await counts()).ledger, afterSubmit.ledger, 'replayed submit posts nothing');

  const second = await fails('submit_document', {
    idempotencyKey: k('submit'),
    ...who,
    schemaName: 'SalesInvoice',
    name: invoiceName,
  });
  t.equal(second.code, 'CONFLICT', 'a second submit with a new key is refused');
});

test('record_payment: partial gating, retry after failure, replay', async (t) => {
  const key = k('pay');
  const input = {
    idempotencyKey: key,
    ...who,
    invoice: invoiceName,
    amount: '100.10',
    date: '2026-10-10',
    paymentAccount: 'Cash',
    paymentMethod: 'Cash',
  };

  const tooMuch = await fails('record_payment', { ...input, idempotencyKey: k('pay'), amount: '5000.00' });
  t.equal(tooMuch.details!.field, 'amount');

  const gated = await fails('record_payment', input);
  t.equal(gated.details!.field, 'amount', 'partial payment refused while disabled');
  t.equal((await counts()).payments, 0, 'refused payment created nothing');

  await run('update_accounting_settings', {
    idempotencyKey: k('settings'),
    ...who,
    enablePartialPayment: true,
  });

  const paid = await invokeAgentTool(fyo, 'record_payment', input);
  t.equal(paid.idempotency?.replayed, false, 'failed call with same key re-executes');
  const result = paid.result as { payment: { name: string }; invoice: Record<string, string> };
  t.equal(result.invoice.outstandingBefore, '1119.9888');
  t.equal(result.invoice.outstandingAfter, '1019.8888');
  t.equal(result.invoice.status, 'PartlyPaid');

  const before = await counts();
  const replay = await invokeAgentTool(fyo, 'record_payment', input);
  t.equal(replay.idempotency?.replayed, true);
  t.deepEqual(await counts(), before, 'replayed payment creates nothing');

  const actions = await run('list_agent_actions', { idempotencyKey: key });
  t.equal(actions.actions[0].agentId, 'test-agent', 'caller stored');
  t.equal(actions.actions[0].reason, 'unit test', 'reason stored');
  t.equal(actions.actions[0].attempts, 2, 'attempts recorded');
  t.equal(actions.actions[0].referenceName, result.payment.name);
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
  t.equal(outstanding.totalOutstanding, '1019.8888');

  const tb = await run('get_trial_balance', { fromDate: '2026-10-01', toDate: '2026-10-31' });
  t.equal(tb.balanced, true);
  t.equal(tb.totals.debit, tb.totals.credit);
  const debtors = tb.accounts.find((a: { account: string }) => a.account === 'Debtors');
  t.equal(debtors.closingDebit, outstanding.totalOutstanding, 'AR = outstanding');
  const sales = tb.accounts.find((a: { account: string }) => a.account === 'Sales');
  t.equal(sales.closingCredit, '999.99', 'income = submitted net total (drafts excluded)');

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
    'record_payment',
    'list_outstanding_invoices',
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

  const bad = await fetch(`${base}/record_payment`, { method: 'POST', body: '{nope' });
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

closeTestFyo(fyo, __filename);
