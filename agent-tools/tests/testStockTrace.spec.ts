/**
 * #20, the agent side: batches and serial numbers on stock lines (refused by
 * field), the settings and item flags they need, and where each batch and
 * serial number is as at a date (where_is_batch, where_is_serial,
 * batches_of, serials_of and their views). Synthetic US company.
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

const APPROVER_TOKEN = 'test-approver-token-stock-trace-0001';
const fyo = getTestFyo({ postingGate: approvalsPostingGate });

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;
let seq = 0;
const who = { agentId: 'trace-agent', reason: 'stock trace test' };
const read = async (tool: string, input: Record<string, unknown> = {}) =>
  (await invokeAgentTool(fyo, tool, input)).result as Any;
const write = (tool: string, input: Record<string, unknown>) =>
  read(tool, {
    idempotencyKey: `stock-trace-${tool}-${++seq}`,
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
async function readFails(tool: string, input: Record<string, unknown>) {
  try {
    await read(tool, input);
  } catch (err) {
    if (err instanceof AgentToolError) return err as Any;
    throw err;
  }
  throw new Error(`${tool} unexpectedly succeeded`);
}
const issuesOf = (err: Any) =>
  (err.details?.issues ?? []) as { field: string; message: string }[];
const fields = (err: Any) => issuesOf(err).map((i) => i.field);
const view = (route: ViewRoute, query: Record<string, string>) =>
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
async function post(schemaName: string, name: string) {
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
  return write('submit_document', { schemaName, name });
}
const stockItem = (name: string, extra: Record<string, unknown> = {}) => ({
  name,
  for: 'Both',
  itemType: 'Product',
  incomeAccount: 'Sales',
  tax: null,
  trackItem: true,
  ...extra,
});

test('setup: the flags need the settings; the settings stay on while used', async (t) => {
  process.env.PACIOLI_APPROVER_TOKEN = APPROVER_TOKEN;
  delete process.env.PACIOLI_AGENT_TOOL_TOKEN;
  const options = await resolveSetupWizardOptions(fyo, {
    country: 'United States',
    companyName: 'Trace Tools Co',
    fiscalYearStart: '2026-01-01',
  });
  await setupInstance(':memory:', options, fyo);
  await write('create_location', { name: 'Dock' });
  await write('create_party', { name: 'Trace Supplier', role: 'Supplier' });
  await write('create_party', { name: 'Trace Customer', role: 'Customer' });

  const off = await fails(
    'create_item',
    stockItem('Bolt', { hasBatch: true, hasSerialNumber: true })
  );
  t.deepEqual(
    fields(off),
    ['hasBatch', 'hasSerialNumber'],
    'both off in Inventory Settings: refused on each flag'
  );
  const settings = await read('get_inventory_settings');
  t.deepEqual(
    [settings.enableBatches, settings.enableSerialNumber],
    [false, false],
    'get_inventory_settings shows them off'
  );
  await write('update_inventory_settings', {
    enableBatches: true,
    enableSerialNumber: true,
  });
  t.deepEqual(
    fields(
      await fails('create_item', {
        ...stockItem('Loose', { hasBatch: true }),
        trackItem: false,
        expenseAccount: 'Cost of Goods Sold',
      })
    ),
    ['hasBatch'],
    'a non-stock item is never batched'
  );
  const bolt = await write(
    'create_item',
    stockItem('Bolt', { hasBatch: true })
  );
  const meter = await write(
    'create_item',
    stockItem('Meter', { hasSerialNumber: true })
  );
  await write('create_item', stockItem('Plain'));
  t.deepEqual(
    [bolt.hasBatch, meter.hasSerialNumber],
    [true, true],
    'create_item: a batched and a serialised item'
  );
  const inUse = await fails('update_inventory_settings', {
    enableBatches: false,
  });
  t.deepEqual(
    [fields(inUse), /Bolt/.test(inUse.message)],
    [['enableBatches'], true],
    'batches stay on while Bolt is batched'
  );
});

let receipt = '';

test('coming in: refused by field; a new batch made, serial numbers kept', async (t) => {
  const bad = await fails('create_draft_purchase_receipt', {
    party: 'Trace Supplier',
    date: '2026-03-02',
    items: [
      { item: 'Bolt', quantity: 10, location: 'Dock', rate: '5.00' },
      {
        item: 'Meter',
        quantity: 3,
        location: 'Dock',
        rate: '50.00',
        serialNumbers: ['M-1', 'M-1'],
      },
      {
        item: 'Plain',
        quantity: 1,
        location: 'Dock',
        rate: '1.00',
        batch: 'B-1',
        serialNumbers: ['P-1'],
      },
    ],
  });
  t.deepEqual(
    fields(bad).sort(),
    [
      'items[0].batch',
      'items[1].serialNumbers',
      'items[1].serialNumbers[1]',
      'items[2].batch',
      'items[2].serialNumbers',
    ].sort(),
    `each on its path: no batch, 2 for 3, a repeat, a batch and serials on a plain item (${bad.message})`
  );
  const prec = await write('create_draft_purchase_receipt', {
    party: 'Trace Supplier',
    date: '2026-03-02',
    items: [
      {
        item: 'Bolt',
        quantity: 10,
        location: 'Dock',
        rate: '5.00',
        batch: 'B-1',
      },
      {
        item: 'Meter',
        quantity: 3,
        location: 'Dock',
        rate: '50.00',
        serialNumbers: ['M-1', 'M-2', 'M-3'],
      },
    ],
  });
  receipt = prec.name;
  t.deepEqual(
    prec.items.map((l: Any) => [l.batch ?? null, l.serialNumbers ?? null]),
    [
      ['B-1', null],
      [null, ['M-1', 'M-2', 'M-3']],
    ],
    'the draft keeps the batch and the serial numbers'
  );
  t.ok(await fyo.db.exists('Batch', 'B-1'), 'the core made batch B-1 on save');
  await post('PurchaseReceipt', receipt);
  const again = await fails('create_draft_stock_movement', {
    movementType: 'MaterialReceipt',
    date: '2026-03-03',
    items: [
      {
        item: 'Meter',
        quantity: 1,
        toLocation: 'Stores',
        rate: '50.00',
        serialNumbers: ['M-1'],
      },
    ],
  });
  t.deepEqual(
    [fields(again), /already in stock at Dock/.test(again.message)],
    [['items[0].serialNumbers[0]'], true],
    `a serial number in stock can't come in again (${again.message})`
  );
});

test('where each is: where_is_batch, where_is_serial, batches_of, serials_of', async (t) => {
  const b = await read('where_is_batch', { batch: 'B-1' });
  t.deepEqual(
    [
      b.item,
      b.locations,
      b.quantity,
      b.value,
      b.movements.map((m: Any) => [m.referenceName, m.quantity]),
    ],
    [
      'Bolt',
      [{ location: 'Dock', quantity: 10, value: '50.00' }],
      10,
      '50.00',
      [[receipt, 10]],
    ],
    'B-1: 10 at Dock, worth 50.00'
  );
  const m = await read('where_is_serial', { serialNumber: 'M-1' });
  t.deepEqual(
    [m.item, m.location, m.inStock, m.status, m.consistent],
    ['Meter', 'Dock', true, 'Active', true],
    'M-1: at Dock, Active'
  );
  t.deepEqual(
    [
      (
        await read('where_is_serial', {
          serialNumber: 'M-1',
          asOf: '2026-03-01',
        })
      ).inStock,
    ],
    [false],
    'as at the day before: not in stock'
  );
  const bs = await read('batches_of', { item: 'Bolt' });
  const ss = await read('serials_of', { item: 'Meter' });
  t.deepEqual(
    [
      bs.batches.map((x: Any) => x.batch),
      ss.inStock,
      ss.serialNumbers.map((x: Any) => x.serialNumber),
    ],
    [['B-1'], 3, ['M-1', 'M-2', 'M-3']],
    'batches_of and serials_of'
  );
  const unknown = await readFails('where_is_batch', { batch: 'B-404' });
  t.deepEqual(
    [unknown.code, unknown.details.field],
    ['NOT_FOUND', 'batch'],
    'an unknown batch: NOT_FOUND'
  );
  t.equal(
    (await readFails('serials_of', { item: 'Nothing' })).code,
    'NOT_FOUND',
    'an unknown item: NOT_FOUND'
  );
});

test('going out: the batch and serial numbers where the ledger has them', async (t) => {
  const bad = await fails('create_draft_shipment', {
    party: 'Trace Customer',
    date: '2026-03-10',
    items: [
      { item: 'Bolt', quantity: 12, location: 'Dock', batch: 'B-1' },
      { item: 'Bolt', quantity: 1, location: 'Dock', batch: 'B-9' },
      {
        item: 'Meter',
        quantity: 2,
        location: 'Stores',
        serialNumbers: ['M-1', 'M-9'],
      },
    ],
  });
  const byField = Object.fromEntries(
    issuesOf(bad).map((i) => [i.field, i.message])
  );
  t.ok(
    /has 10 at Dock on 2026-03-10; the document takes 12/.test(
      byField['items[0].batch']
    ),
    `12 of 10: ${byField['items[0].batch']}`
  );
  t.ok(
    /does not exist/.test(byField['items[1].batch']),
    `an unknown batch going out: ${byField['items[1].batch']}`
  );
  t.ok(
    /is at Dock on 2026-03-10, not at Stores/.test(
      byField['items[2].serialNumbers[0]']
    ),
    `M-1 is at Dock: ${byField['items[2].serialNumbers[0]']}`
  );
  t.ok(
    /does not exist/.test(byField['items[2].serialNumbers[1]']),
    `M-9: ${byField['items[2].serialNumbers[1]']}`
  );
  const split = await fails('create_draft_shipment', {
    party: 'Trace Customer',
    date: '2026-03-10',
    items: [
      { item: 'Bolt', quantity: 6, location: 'Dock', batch: 'B-1' },
      { item: 'Bolt', quantity: 6, location: 'Dock', batch: 'B-1' },
    ],
  });
  t.deepEqual(
    fields(split),
    ['items[0].batch'],
    'two lines of B-1, 12 in all: refused on the first'
  );

  const shp = await write('create_draft_shipment', {
    party: 'Trace Customer',
    date: '2026-03-10',
    items: [
      { item: 'Bolt', quantity: 4, location: 'Dock', batch: 'B-1' },
      { item: 'Meter', quantity: 1, location: 'Dock', serialNumbers: ['M-2'] },
    ],
  });
  await post('Shipment', shp.name);
  const m2 = await read('where_is_serial', { serialNumber: 'M-2' });
  t.deepEqual(
    [m2.inStock, m2.location, m2.consistent],
    [false, null, true],
    `M-2 shipped: not in stock, its status ${m2.status}`
  );
  t.deepEqual(
    (await read('where_is_batch', { batch: 'B-1' })).locations.map((l: Any) => [
      l.location,
      l.quantity,
    ]),
    [['Dock', 6]],
    'B-1: 6 left at Dock'
  );

  const mv = await write('create_draft_stock_movement', {
    movementType: 'MaterialTransfer',
    date: '2026-03-15',
    items: [
      {
        item: 'Meter',
        quantity: 1,
        fromLocation: 'Dock',
        toLocation: 'Stores',
        serialNumbers: ['M-1'],
      },
      {
        item: 'Bolt',
        quantity: 2,
        fromLocation: 'Dock',
        toLocation: 'Stores',
        batch: 'B-1',
      },
    ],
  });
  await post('StockMovement', mv.name);
  t.deepEqual(
    [
      (
        await read('where_is_serial', {
          serialNumber: 'M-1',
          asOf: '2026-03-14',
        })
      ).location,
      (await read('where_is_serial', { serialNumber: 'M-1' })).location,
    ],
    ['Dock', 'Stores'],
    'M-1: at Dock on 03-14, at Stores after the transfer'
  );
  t.deepEqual(
    (await read('where_is_batch', { batch: 'B-1' })).locations.map((l: Any) => [
      l.location,
      l.quantity,
    ]),
    [
      ['Dock', 4],
      ['Stores', 2],
    ],
    'B-1 split: 4 at Dock, 2 at Stores'
  );
  t.ok(
    (await read('get_stock_value_tie', { asOf: '2026-03-31' })).ties,
    'the stock value tie holds'
  );
});

test('verifier-2 r53 (T5): a line in another unit counts serial numbers and batches in the stock unit', async (t) => {
  await write('create_unit', { name: 'Case4', whole: true });
  for (const item of ['Meter', 'Bolt'])
    await write('set_item_units', {
      item,
      conversions: [{ unit: 'Case4', factor: 4 }],
    });
  const one = await fails('create_draft_purchase_receipt', {
    party: 'Trace Supplier',
    date: '2026-03-18',
    items: [
      {
        item: 'Meter',
        quantity: 1,
        unit: 'Case4',
        location: 'Dock',
        rate: '200.00',
        serialNumbers: ['M-10'],
      },
    ],
  });
  t.deepEqual(
    [fields(one), /1 serial numbers for 4 units/.test(one.message)],
    [['items[0].serialNumbers'], true],
    `1 Case4 with one serial number: refused, one per stock unit (${one.message})`
  );
  const four = await write('create_draft_purchase_receipt', {
    party: 'Trace Supplier',
    date: '2026-03-18',
    items: [
      {
        item: 'Meter',
        quantity: 1,
        unit: 'Case4',
        location: 'Dock',
        rate: '200.00',
        serialNumbers: ['M-10', 'M-11', 'M-12', 'M-13'],
      },
    ],
  });
  t.deepEqual(
    [four.items[0].quantity, four.items[0].serialNumbers.length],
    [4, 4],
    'with four: 4 in the stock unit, four serial numbers'
  );
  // B-1 has 4 at Dock (after the transfer).
  const many = await fails('create_draft_shipment', {
    party: 'Trace Customer',
    date: '2026-03-18',
    items: [
      {
        item: 'Bolt',
        quantity: 2,
        unit: 'Case4',
        location: 'Dock',
        batch: 'B-1',
      },
    ],
  });
  t.ok(
    fields(many).includes('items[0].batch') &&
      /has 4 at Dock on 2026-03-18; the document takes 8/.test(many.message),
    `2 Case4 of B-1 is 8: refused (${many.message})`
  );
  const ok = await write('create_draft_shipment', {
    party: 'Trace Customer',
    date: '2026-03-18',
    items: [
      {
        item: 'Bolt',
        quantity: 1,
        unit: 'Case4',
        location: 'Dock',
        batch: 'B-1',
      },
    ],
  });
  t.equal(ok.items[0].quantity, 4, '1 Case4 of B-1 is 4: drafted');
  for (const d of [
    ['PurchaseReceipt', four.name],
    ['Shipment', ok.name],
  ])
    await write('discard_draft', { schemaName: d[0], name: d[1] });
});

test('lead (r53 n1): a back-dated line is judged against later posted entries, at draft', async (t) => {
  // Plain: 5 in on 03-05, 3 out on 03-20.
  const pr = await write('create_draft_purchase_receipt', {
    party: 'Trace Supplier',
    date: '2026-03-05',
    items: [{ item: 'Plain', quantity: 5, location: 'Dock', rate: '1.00' }],
  });
  await post('PurchaseReceipt', pr.name);
  const later = await write('create_draft_shipment', {
    party: 'Trace Customer',
    date: '2026-03-20',
    items: [{ item: 'Plain', quantity: 3, location: 'Dock' }],
  });
  await post('Shipment', later.name);
  const ship = (
    item: string,
    quantity: number,
    { date = '2026-03-10', ...extra }: Record<string, unknown> = {}
  ) =>
    fails('create_draft_shipment', {
      party: 'Trace Customer',
      date,
      items: [{ item, quantity, location: 'Dock', ...extra }],
    });
  const short = await ship('Plain', 3);
  t.ok(
    fields(short).includes('items[0].quantity') &&
      new RegExp(
        `would leave Shipment ${later.name} \\(2026-03-20\\) short by 1: .* If 2026-03-10 is correct, keep it and ask your accountant`
      ).test(short.message),
    `3 on 03-10 of 5, with 3 taken on 03-20: refused at draft (${short.message})`
  );
  const atDate = await ship('Plain', 6);
  t.ok(
    /has 5 at Dock on 2026-03-10; the document takes 6/.test(atDate.message),
    `6 of 5 on the date itself (${atDate.message})`
  );
  const two = await write('create_draft_shipment', {
    party: 'Trace Customer',
    date: '2026-03-10',
    items: [{ item: 'Plain', quantity: 2, location: 'Dock' }],
  });
  t.equal(
    two.status,
    'Draft',
    '2 on 03-10 leaves the later shipment its 3: drafted'
  );
  await write('discard_draft', { schemaName: 'Shipment', name: two.name });
  // B-1: 10 in on 03-02; 4 shipped on 03-10 and 2 moved to Stores on 03-15.
  const batch = await ship('Bolt', 5, { batch: 'B-1', date: '2026-03-05' });
  t.ok(
    fields(batch).includes('items[0].batch') &&
      /batch B-1: taking 5 from Dock on 2026-03-05 would leave .* short by 1/.test(
        batch.message
      ),
    `5 of B-1 on 03-05: the later shipment and transfer use it (${batch.message})`
  );
  // M-1: at Dock until its transfer to Stores on 03-15.
  const serial = await ship('Meter', 1, {
    serialNumbers: ['M-1'],
    date: '2026-03-12',
  });
  t.ok(
    fields(serial).includes('items[0].serialNumbers[0]') &&
      /serial number M-1 moves later \(StockMovement .* on 2026-03-15\)/.test(
        serial.message
      ),
    `M-1 from Dock on 03-12, moved on 03-15: refused (${serial.message})`
  );
});

test('invoices: a batched item comes from its receipt, with its batch', async (t) => {
  const direct = await fails('create_draft_purchase_invoice', {
    party: 'Trace Supplier',
    date: '2026-03-20',
    items: [{ item: 'Bolt', quantity: 1, rate: '5.00', tax: null }],
  });
  t.ok(
    fields(direct).includes('items[0].item') &&
      /draft_invoice_from_receipt/.test(direct.message) &&
      /discard it \(discard_draft\) and draft it again/.test(direct.message),
    `a batched item on an invoice line: refused, naming the way (${direct.message})`
  );
  const bill = await write('draft_invoice_from_receipt', { receipt });
  t.deepEqual(
    bill.items.map((l: Any) => [l.item, l.batch ?? null]),
    [
      ['Bolt', 'B-1'],
      ['Meter', null],
    ],
    "the receipt's invoice carries the batch"
  );
  await post('PurchaseInvoice', bill.name);
});

test('the views', async (t) => {
  const b = await view('batch', { batch: 'B-1', asOf: '2026-03-12' });
  t.deepEqual(
    [b.status, b.payload.batch.quantity],
    [200, 6],
    '/api/view/batch as at 03-12'
  );
  const s = await view('serial', { serialNumber: 'M-3' });
  t.deepEqual(
    [s.status, s.payload.serial.location],
    [200, 'Dock'],
    '/api/view/serial'
  );
  const ib = await view('item-batches', { item: 'Bolt' });
  const is = await view('item-serials', { item: 'Meter' });
  t.deepEqual(
    [
      ib.status,
      ib.payload.itemBatches.batches.length,
      is.status,
      is.payload.itemSerials.inStock,
    ],
    [200, 1, 200, 2],
    '/api/view/item-batches and /item-serials'
  );
  t.equal(
    (await view('batch', { batch: 'B-404' })).status,
    404,
    'an unknown batch: 404'
  );
  t.equal((await view('serial', {})).status, 400, 'no serialNumber: 400');
});

test('no default location: cleared by deleting its value; then #19 says LOCATION_REQUIRED', async (t) => {
  // The single can't store an empty value; this used to return the SQL
  // error's text (NOT NULL) as the field's message.
  const cleared = await write('update_inventory_settings', {
    defaultLocation: null,
  });
  t.deepEqual(
    [cleared.before.defaultLocation, cleared.after.defaultLocation],
    ['Stores', null],
    'defaultLocation null: none'
  );
  t.equal(
    (await read('get_inventory_settings')).defaultLocation,
    null,
    'read back: none'
  );
  const bill = await write('create_draft_purchase_invoice', {
    party: 'Trace Supplier',
    date: '2026-03-25',
    items: [{ item: 'Plain', quantity: 2, rate: '1.00', tax: null }],
  });
  await post('PurchaseInvoice', bill.name);
  const noPlace = await fails('draft_receipt_from_invoice', {
    invoice: bill.name,
  });
  t.deepEqual(
    [noPlace.code, noPlace.details.linkCode, noPlace.details.field],
    ['VALIDATION_ERROR', 'LOCATION_REQUIRED', 'location'],
    `#19 with no location and no default: LOCATION_REQUIRED (${noPlace.message})`
  );
  const back = await write('update_inventory_settings', {
    defaultLocation: 'Dock',
  });
  t.equal(back.after.defaultLocation, 'Dock', 'set again');
});

test('cleanup', async () => {
  await fyo.close();
});
