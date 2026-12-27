/**
 * Task small75: a shipment or a receipt that is drafted from an invoice
 * without a date takes the invoice's. The answer tells the agent to ask for
 * the day, and a shipment's approval says so, until it has another date.
 * Synthetic company; every name and figure is made up (shared rule 9).
 */
import test from 'tape';
import { closeTestFyo, getTestFyo } from 'tests/helpers';
import { handleApprovalsRequest } from '../approverHttp';
import { invokeAgentTool } from '../invoke';
import { approvalsPostingGate } from '../postingGate';
import { accountName, setupVnTestFyo } from './vnFixture';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;
const TOKEN = 'test-approver-token-dated-as-75';
const LOCATION = 'Kho Mẫu';
const SI = 'SalesInvoice';
const fyo = getTestFyo({ postingGate: approvalsPostingGate });
setupVnTestFyo(fyo, __filename, { fiscalYear: 2026 });

let seq = 0;
const write = async (tool: string, input: Record<string, unknown>) =>
  (
    await invokeAgentTool(fyo, tool, {
      idempotencyKey: `dated-as-${tool}-${++seq}`,
      agentId: 'tro-ly',
      reason: 'thử',
      ...input,
    })
  ).result as Any;
const http = async (method: string, id: string, more: Any = {}) =>
  (await handleApprovalsRequest(
    {
      method,
      id,
      query: {},
      ...more,
      headers: { authorization: `Bearer ${TOKEN}`, ...more.headers },
    },
    { getFyo: () => fyo }
  )) as Any;
const page = async (id: string) => {
  const { payload } = await http('GET', id, { query: { snapshots: '1' } });
  return payload.approval ?? payload.batch;
};
const decide = (id: string) =>
  http('POST', id, {
    action: 'decide',
    body: {
      decision: 'approve',
      approverId: 'human-1',
      approverKind: 'human',
      reason: 'đã đọc trang',
    },
  });
async function post(schemaName: string, name: string): Promise<string> {
  const { approval } = await write('request_approval', { schemaName, name });
  await decide(approval.id);
  await write('submit_document', { schemaName, name });
  return name;
}

test('setup: goods in stock', async (t) => {
  process.env.PACIOLI_APPROVER_TOKEN = TOKEN;
  await write('create_location', { name: LOCATION });
  await write('create_party', { name: 'Nhà Cung Cấp', role: 'Supplier' });
  await write('create_item', {
    name: 'Ghế',
    for: 'Both',
    itemType: 'Product',
    trackItem: true,
    incomeAccount: accountName('5111'),
    rate: '1000000',
    tax: 'VAT-10-OUT',
  });
  const receipt = await write('create_draft_purchase_receipt', {
    party: 'Nhà Cung Cấp',
    date: '2026-01-02',
    items: [{ item: 'Ghế', quantity: 900, rate: '600000', location: LOCATION }],
  });
  await post('PurchaseReceipt', receipt.name);
  t.end();
});

async function invoice(date: string): Promise<string> {
  const party = `Khách ${++seq}`;
  await write('create_party', { name: party, role: 'Customer' });
  const draft = await write('create_draft_sales_invoice', {
    party,
    date,
    items: [{ item: 'Ghế', quantity: 1, rate: '1000000', tax: 'VAT-10-OUT' }],
  });
  return post(SI, draft.name);
}
const ship = (name: string, more: Any = {}) =>
  write('draft_shipment_from_invoice', {
    invoice: name,
    location: LOCATION,
    ...more,
  });
const SHIPMENT = 'Shipment';
const askFor = async (name: string) =>
  (await write('request_approval', { schemaName: SHIPMENT, name })).approval.id;

test('no date: the agent is told, and the approval says so', async (t) => {
  const name = await invoice('2026-03-05');
  const input = {
    invoice: name,
    location: LOCATION,
    idempotencyKey: 'dated-as-same-call',
  };
  const drafted = await write('draft_shipment_from_invoice', input);
  t.equal(drafted.date, '2026-03-05');
  t.equal(
    drafted.dateNote,
    'Dated 2026-03-05, as the invoice, because no date was given. Ask the Human on which day the goods leave or left. If it is that day, change nothing. If it is another day, change it with update_draft_stock_document, with its customer, all its lines as they are and the new day, before request_approval.'
  );
  t.ok(drafted.next.startsWith('ask the Human the day (dateNote)'), 'next');
  t.equal(
    (await write('draft_shipment_from_invoice', input)).dateNote,
    drafted.dateNote,
    'the same call again'
  );
  const id = await askFor(drafted.name);
  const shown = await page(id);
  t.deepEqual(shown.datedAsInvoice, { date: '2026-03-05', invoice: name });
  t.ok(shown.notesShown.fields.includes('datedAsInvoice'), 'a note');
});

test('a date that was given, also the invoice’s own: nothing is said', async (t) => {
  for (const date of ['2026-03-05', '2026-03-07']) {
    const drafted = await ship(await invoice('2026-03-05'), { date });
    t.equal(drafted.date, date);
    t.notOk('dateNote' in drafted, date);
    t.ok(drafted.next.startsWith('request_approval'), 'next');
    t.notOk((await page(await askFor(drafted.name))).datedAsInvoice, date);
  }
});

test('another date later: the note goes', async (t) => {
  const drafted = await ship(await invoice('2026-03-05'));
  const doc = await fyo.doc.getDoc(SHIPMENT, drafted.name);
  // As the agent is told to: its customer, its lines and the new day.
  await write('update_draft_stock_document', {
    schemaName: SHIPMENT,
    name: drafted.name,
    party: doc.party,
    date: '2026-03-09',
    items: [{ item: 'Ghế', quantity: 1, rate: '1000000', location: LOCATION }],
  });
  t.notOk((await page(await askFor(drafted.name))).datedAsInvoice);
});

test('a batch says it once, of those that it is so of', async (t) => {
  const one = await ship(await invoice('2026-03-05'));
  const two = await ship(await invoice('2026-03-06'));
  const given = await ship(await invoice('2026-03-06'), { date: '2026-03-08' });
  const { batch } = await write('request_batch_approval', {
    documents: [one, two, given].map((d) => ({
      schemaName: SHIPMENT,
      name: d.name,
    })),
  });
  const shown = await page(batch.id);
  t.deepEqual(
    shown.datedAsInvoices.map((d: Any) => [d.name, d.date]),
    [
      [one.name, '2026-03-05'],
      [two.name, '2026-03-06'],
    ]
  );
  t.deepEqual(
    shown.notesShown.documents.map((d: Any) => d.name).sort(),
    [one.name, two.name].sort(),
    'each its own note'
  );
});

test('a record that can’t be read: its own note goes, the page opens', async (t) => {
  const one = await ship(await invoice('2026-03-05'));
  const two = await ship(await invoice('2026-03-06'));
  const { batch } = await write('request_batch_approval', {
    documents: [one, two].map((d) => ({ schemaName: SHIPMENT, name: d.name })),
  });
  const [call] = await fyo.db.getAllRaw('AgentToolCall', {
    fields: ['name'],
    filters: { tool: 'draft_shipment_from_invoice', referenceName: one.name },
  });
  for (const response of ['{"date":"2026-03-05","dateNo', 'null', '[]', '5']) {
    await fyo.db.update('AgentToolCall', {
      name: call.name as string,
      response,
    });
    const shown = await page(batch.id);
    t.deepEqual(
      shown.datedAsInvoices.map((d: Any) => d.name),
      [two.name],
      response
    );
  }
});

test('a cancellation takes the goods back: nothing is said', async (t) => {
  const { name } = await ship(await invoice('2026-03-05'));
  await post(SHIPMENT, name);
  const { approval } = await write('request_approval', {
    schemaName: SHIPMENT,
    name,
    action: 'cancel',
  });
  const shown = await page(approval.id);
  t.equal(shown.id, approval.id, 'the page opens');
  t.notOk(shown.datedAsInvoice);
});

test('a receipt from a bill: the agent is told', async (t) => {
  await write('create_party', { name: 'Nhà cung cấp 75', role: 'Supplier' });
  const bill = await write('create_draft_purchase_invoice', {
    party: 'Nhà cung cấp 75',
    date: '2026-03-10',
    items: [{ item: 'Ghế', quantity: 1, rate: '600000', tax: 'VAT-10-IN' }],
  });
  await post('PurchaseInvoice', bill.name);
  const receipt = await write('draft_receipt_from_invoice', {
    invoice: bill.name,
    location: LOCATION,
  });
  t.equal(
    receipt.dateNote,
    'Dated 2026-03-10, as the bill, because no date was given. Ask the Human on which day the goods came in. If it is that day, change nothing. If it is another day, change it with update_draft_stock_document, with its supplier, all its lines as they are and the new day, before request_approval.'
  );
});

closeTestFyo(fyo, __filename);
