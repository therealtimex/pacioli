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
    'Dated 2026-03-05, as the invoice, because no date was given. Ask the Human on which day the goods leave or left. If it is that day, change nothing. If it is another day, change it with update_draft_stock_document before request_approval: its `party` (the customer), the new `date`, and as `items` all its lines, of each only `item`, `quantity`, `location` and `rate`, and `batch`, `serialNumbers`, `costCenter` and `project` where it has them.'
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

/** Exactly what the note says, from what the draft answered. */
const redate = (drafted: Any, date: string) => {
  const said = String(drafted.dateNote).split('of each only ')[1];
  const fields = [...said.matchAll(/`(\w+)`/g)].map((m) => m[1]);
  return write('update_draft_stock_document', {
    schemaName: drafted.schemaName,
    name: drafted.name,
    party: drafted.party,
    date,
    items: drafted.items.map((line: Any) =>
      Object.fromEntries(
        fields.filter((f) => f in line).map((f) => [f, line[f]])
      )
    ),
  });
};

test('another date later: the note goes', async (t) => {
  const drafted = await ship(await invoice('2026-03-05'));
  const changed = await redate(drafted, '2026-03-09');
  t.deepEqual(
    [changed.date, changed.items],
    ['2026-03-09', drafted.items],
    'as the note says, the first time: only the day is another'
  );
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
    'Dated 2026-03-10, as the bill, because no date was given. Ask the Human on which day the goods came in. If it is that day, change nothing. If it is another day, change it with update_draft_stock_document before request_approval: its `party` (the supplier), the new `date`, and as `items` all its lines, of each only `item`, `quantity`, `location` and `rate`, and `batch`, `serialNumbers`, `costCenter` and `project` where it has them.'
  );
  const changed = await redate(receipt, '2026-03-11');
  t.deepEqual(
    [changed.date, changed.items],
    ['2026-03-11', receipt.items],
    'done as it says, the first time'
  );
});

test('by the case, from a bill in dollars', async (t) => {
  await write('create_party', {
    name: 'Nhà cung cấp USD',
    role: 'Supplier',
    currency: 'USD',
  });
  const bill = async (more: Any) => {
    const { name } = await write('create_draft_purchase_invoice', {
      party: 'Nhà cung cấp USD',
      date: '2026-03-12',
      items: [
        {
          item: 'Ghế',
          quantity: 1,
          unit: 'Thùng',
          rate: '200',
          tax: 'VAT-10-IN',
        },
      ],
      ...more,
    });
    return write('draft_receipt_from_invoice', {
      invoice: await post('PurchaseInvoice', name),
      location: LOCATION,
    });
  };
  await write('create_unit', { name: 'Thùng', whole: true });
  await write('set_item_units', {
    item: 'Ghế',
    conversions: [{ unit: 'Thùng', factor: 3 }],
  });
  const dong = await bill({ party: 'Nhà cung cấp 75' });
  t.equal(dong.items[0].rate, '66.666667', 'as many decimals as it takes back');
  const changed = await redate(dong, '2026-03-13');
  t.deepEqual(
    [changed.date, changed.items[0].rate, Number(changed.items[0].amount)],
    ['2026-03-13', '66.666667', 200.000001],
    'taken as it is, the first time'
  );
  const dollars = await bill({
    payableAccount: accountName('331'),
    exchangeRate: '25400',
  });
  t.equal(
    Math.round(Number(dollars.total)),
    5_588_000,
    'its total is in the books’ currency: 200 and 20 dollars at 25,400'
  );
  const later = await redate(dollars, '2026-03-13');
  t.equal(Math.round(Number(later.total)), 5_588_000, 'the same after that');
  await post('PurchaseReceipt', later.name);
});

test('a sale in dollars with a discount: its shipment’s total', async (t) => {
  const settings = await fyo.doc.getDoc('AccountingSettings');
  await settings.setAndSync({
    enableDiscounting: true,
    discountAccount: accountName('5111'),
  });
  await write('create_party', {
    name: 'Khách USD',
    role: 'Customer',
    currency: 'USD',
  });
  const totals = [];
  for (const discountAfterTax of [false, true]) {
    const { name } = await write('create_draft_sales_invoice', {
      party: 'Khách USD',
      date: '2026-03-14',
      receivableAccount: accountName('131'),
      exchangeRate: '25400',
      items: [{ item: 'Ghế', quantity: 1, rate: '200', tax: 'VAT-10-OUT' }],
    });
    const doc = await fyo.doc.getDoc(SI, name);
    await doc.setAndSync({ discountAfterTax, discountPercent: 10 });
    const shipped = await ship(await post(SI, name));
    totals.push([
      Number(shipped.total),
      Number(doc.grandTotal && (doc.grandTotal as Any).float) * 25_400,
    ]);
  }
  await settings.setAndSync('enableDiscounting', false);
  for (const [i, [total, sale]] of totals.entries())
    t.equal(total, sale, `as the sale, ${i ? 'after' : 'before'} tax`);
});

closeTestFyo(fyo, __filename);
