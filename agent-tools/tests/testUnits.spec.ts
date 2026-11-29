/**
 * #17 units of measure (agent-tools/tools/units.ts): units, an item's
 * conversions, and draft lines in another unit, which the tools store in
 * the stock unit (quantity × factor, rate ÷ factor) with the amount as
 * stated. Synthetic company (the test fixture, India).
 */
import test from 'tape';
import { closeTestFyo, getTestFyo, setupTestFyo } from 'tests/helpers';
import { handleApprovalsRequest } from '../approverHttp';
import { AgentToolError } from '../errors';
import { invokeAgentTool } from '../invoke';
import { approvalsPostingGate } from '../postingGate';
import { handleViewRequest } from '../viewHttp';

const APPROVER_TOKEN = 'test-approver-token-units-0123456789';

const fyo = getTestFyo({ postingGate: approvalsPostingGate });
setupTestFyo(fyo, __filename);

test('setup: approver token for this file', (t) => {
  process.env.PACIOLI_APPROVER_TOKEN = APPROVER_TOKEN;
  delete process.env.PACIOLI_AGENT_TOOL_TOKEN;
  t.end();
});

const who = { agentId: 'unit-agent', reason: 'units test' };
let seq = 0;
const k = (label: string) => `unit-${label}-${++seq}`;

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;

async function run(tool: string, input: Record<string, unknown>): Promise<Any> {
  return (await invokeAgentTool(fyo, tool, input)).result;
}

async function fails(
  tool: string,
  input: Record<string, unknown>
): Promise<Any> {
  try {
    await invokeAgentTool(fyo, tool, {
      idempotencyKey: k('bad'),
      ...who,
      ...input,
    });
  } catch (err) {
    if (err instanceof AgentToolError) return err;
    throw err;
  }
  throw new Error(`${tool} unexpectedly succeeded`);
}

const write = (tool: string, input: Record<string, unknown>) =>
  run(tool, { idempotencyKey: k(tool), ...who, ...input });

const fields = (err: Any) =>
  ((err.details?.issues ?? []) as { field: string }[]).map((i) => i.field);

test('units: create, and refuse a name taken', async (t) => {
  t.deepEqual(
    await write('create_unit', { name: 'Box', whole: true }),
    { name: 'Box', whole: true },
    'Box'
  );
  await write('create_unit', { name: 'Pack', whole: true });
  await write('create_unit', { name: 'Bag', whole: true });
  t.equal(
    (await fails('create_unit', { name: 'Box', whole: true })).code,
    'CONFLICT',
    'Box again'
  );
  t.equal(
    (await fails('create_unit', { name: 'Unit', whole: true })).code,
    'CONFLICT',
    'a default unit'
  );
  const units = await run('list_units', {});
  t.ok(
    units.units.some((u: Any) => u.name === 'Kg' && u.whole === false),
    'the defaults are there: Kg takes fractions'
  );
});

test('masters: items in Unit and in Kg, a customer, a supplier', async (t) => {
  await write('create_party', { name: 'Unit Customer', role: 'Customer' });
  await write('create_party', { name: 'Unit Supplier', role: 'Supplier' });
  const item = (name: string, unit: string) =>
    write('create_item', {
      name,
      for: 'Both',
      itemType: 'Product',
      incomeAccount: 'Sales',
      expenseAccount: 'Cost of Goods Sold',
      tax: null,
      rate: '1.00',
      unit,
    });
  await item('Bottled Water', 'Unit');
  await item('Coffee Beans', 'Kg');
  await item('Napkins', 'Unit');
  t.pass('created');
});

test('set_item_units: conversions to the stock unit', async (t) => {
  const out = await write('set_item_units', {
    item: 'Bottled Water',
    conversions: [
      { unit: 'Box', factor: 12 },
      { unit: 'Pack', factor: 6 },
    ],
  });
  t.deepEqual(
    [out.stockUnit, out.conversions, out.before],
    [
      'Unit',
      [
        { unit: 'Box', factor: 12 },
        { unit: 'Pack', factor: 6 },
      ],
      [],
    ],
    'stock unit, conversions, and the list before'
  );
  await write('set_item_units', {
    item: 'Coffee Beans',
    conversions: [{ unit: 'Bag', factor: 2.5 }],
  });

  const bad = await fails('set_item_units', {
    item: 'Napkins',
    conversions: [
      { unit: 'Crate', factor: 10 },
      { unit: 'Unit', factor: 2 },
      { unit: 'Box', factor: 1.5 },
      { unit: 'Box', factor: 3 },
    ],
  });
  t.deepEqual(
    fields(bad),
    [
      'conversions[0].unit',
      'conversions[1].unit',
      'conversions[2].factor',
      'conversions[3].unit',
    ],
    'an unknown unit, the stock unit, a fraction of a whole stock unit, a unit twice'
  );
  const zero = await fails('set_item_units', {
    item: 'Napkins',
    conversions: [{ unit: 'Box', factor: 0 }],
  });
  t.equal(zero.code, 'VALIDATION_ERROR', 'factor 0 refused');
  t.deepEqual(
    (await run('get_item_units', { item: 'Napkins' })).conversions,
    [],
    'nothing saved'
  );
});

let invoice = '';

test('a draft line in Box: stored in Unit, amount as stated', async (t) => {
  const inv = await write('create_draft_sales_invoice', {
    party: 'Unit Customer',
    date: '2026-10-05',
    items: [
      {
        item: 'Bottled Water',
        unit: 'Box',
        quantity: 2,
        rate: '100.00',
        tax: 'GST-18',
      },
      {
        item: 'Coffee Beans',
        unit: 'Bag',
        quantity: 3,
        rate: '50.00',
        tax: null,
      },
      { item: 'Napkins', unit: 'Unit', quantity: 5, rate: '2.00', tax: null },
    ],
  });
  invoice = inv.name;
  const [water, coffee, napkins] = inv.items;
  t.deepEqual(
    [water.quantity, water.rate, water.amount, water.stockUnit, water.inUnit],
    [
      24,
      '8.33333333333',
      '200.00',
      'Unit',
      { unit: 'Box', quantity: 2, rate: '100.00', conversionFactor: 12 },
    ],
    '2 Box at 100.00 = 24 Unit, 200.00'
  );
  t.deepEqual(
    [coffee.quantity, coffee.rate, coffee.amount, coffee.inUnit],
    [
      7.5,
      '20.00',
      '150.00',
      { unit: 'Bag', quantity: 3, rate: '50.00', conversionFactor: 2.5 },
    ],
    '3 Bag of 2.5 Kg at 50.00 = 7.5 Kg at 20.00'
  );
  t.equal(napkins.inUnit, undefined, 'a line in the stock unit has no inUnit');
  t.equal(inv.netTotal, '360.00', 'net total');
  t.equal(inv.grandTotal, '396.00', '18% on the water');
  t.deepEqual(
    inv.rates.map((r: Any) => [r.item, r.unit, r.rate]),
    [
      ['Bottled Water', 'Box', '100.00'],
      ['Coffee Beans', 'Bag', '50.00'],
      ['Napkins', 'Unit', '2.00'],
    ],
    'rates: each in its line unit'
  );
  const raw = (await fyo.db.getAllRaw('SalesInvoiceItem', {
    fields: [
      'item',
      'transferUnit',
      'transferQuantity',
      'unitConversionFactor',
      'quantity',
      'unit',
    ],
    filters: { parent: invoice },
    orderBy: 'idx',
    order: 'asc',
  })) as Any[];
  t.deepEqual(
    raw.map((r) => [
      r.transferUnit,
      r.transferQuantity,
      r.unitConversionFactor,
      r.quantity,
      r.unit,
    ]),
    [
      ['Box', 2, 12, 24, 'Unit'],
      ['Bag', 3, 2.5, 7.5, 'Kg'],
      ['Unit', 5, 1, 5, 'Unit'],
    ],
    'the core fields as stored'
  );
});

test('a line in a unit the item has no conversion to, or a fraction of a whole unit', async (t) => {
  const none = await fails('create_draft_sales_invoice', {
    party: 'Unit Customer',
    date: '2026-10-05',
    items: [
      { item: 'Napkins', unit: 'Box', quantity: 1, rate: '1.00', tax: null },
    ],
  });
  t.deepEqual(fields(none), ['items[0].unit'], 'no conversion to Box');
  t.ok(
    /set_item_units/.test(JSON.stringify(none.details)),
    'saying how to add one'
  );

  const half = await fails('create_draft_sales_invoice', {
    party: 'Unit Customer',
    date: '2026-10-05',
    items: [
      {
        item: 'Bottled Water',
        unit: 'Box',
        quantity: 1.5,
        rate: '1.00',
        tax: null,
      },
    ],
  });
  t.deepEqual(fields(half), ['items[0].quantity'], 'Box is whole: 1.5 refused');
});

test('a quantity too large for exact conversion names items[i].quantity', async (t) => {
  await write('create_unit', { name: 'Crate', whole: true });
  await write('set_item_units', {
    item: 'Napkins',
    conversions: [{ unit: 'Crate', factor: 7 }],
  });
  const err = await fails('create_draft_sales_invoice', {
    party: 'Unit Customer',
    date: '2026-10-05',
    items: [
      {
        item: 'Napkins',
        unit: 'Crate',
        quantity: 1000000000,
        rate: '1.00',
        tax: null,
      },
    ],
  });
  t.equal(
    err.code,
    'BUSINESS_RULE_VIOLATION',
    'refused: rate ÷ 7 × 7e9 drifts'
  );
  t.equal(err.details.field, 'items[0].quantity', 'naming the line quantity');
  t.ok(
    /items\[0\]\.amount is/.test(err.message),
    'with the amount it would store'
  );
  t.equal(
    (await run('list_units', {})).conversions.filter(
      (c: Any) => c.unit === 'Crate'
    ).length,
    1,
    'the conversion is there; nothing else was saved'
  );
  await write('set_item_units', { item: 'Napkins', conversions: [] });
});

test('a bill in Pack, and update_draft_invoice changing the unit', async (t) => {
  const bill = await write('create_draft_purchase_invoice', {
    party: 'Unit Supplier',
    date: '2026-10-06',
    items: [
      {
        item: 'Bottled Water',
        unit: 'Pack',
        quantity: 10,
        rate: '30.00',
        tax: null,
      },
    ],
  });
  t.deepEqual(
    [bill.items[0].quantity, bill.items[0].rate, bill.grandTotal],
    [60, '5.00', '300.00'],
    '10 Pack of 6 at 30.00 = 60 Unit at 5.00'
  );
  const changed = await write('update_draft_invoice', {
    schemaName: 'PurchaseInvoice',
    name: bill.name,
    party: 'Unit Supplier',
    date: '2026-10-06',
    items: [
      {
        item: 'Bottled Water',
        unit: 'Box',
        quantity: 5,
        rate: '60.00',
        tax: null,
      },
    ],
  });
  t.deepEqual(
    [
      changed.items[0].quantity,
      changed.items[0].inUnit.unit,
      changed.grandTotal,
    ],
    [60, 'Box', '300.00'],
    'now 5 Box'
  );
  const back = await write('update_draft_invoice', {
    schemaName: 'PurchaseInvoice',
    name: bill.name,
    party: 'Unit Supplier',
    date: '2026-10-06',
    items: [{ item: 'Bottled Water', quantity: 60, rate: '5.00', tax: null }],
  });
  t.equal(back.items[0].inUnit, undefined, 'and back to the stock unit');
});

test('a price list rate per Box', async (t) => {
  await write('create_price_list', {
    name: 'Wholesale',
    for: 'Sales',
    prices: [
      { item: 'Bottled Water', unit: 'Box', rate: '96.00' },
      { item: 'Bottled Water', rate: '9.00' },
    ],
  });
  const inv = await write('create_draft_sales_invoice', {
    party: 'Unit Customer',
    date: '2026-10-07',
    priceList: 'Wholesale',
    items: [{ item: 'Bottled Water', unit: 'Box', quantity: 3, tax: null }],
  });
  t.deepEqual(
    inv.rates.map((r: Any) => [r.unit, r.rate, r.source]),
    [['Box', '96.00', 'priceList']],
    'the Box rate, not the Unit rate'
  );
  t.deepEqual(
    [inv.items[0].quantity, inv.items[0].rate, inv.grandTotal],
    [36, '8.00', '288.00'],
    '36 Unit at 8.00'
  );
});

test('a quote in Box converts as given', async (t) => {
  const q = await write('create_draft_quote', {
    party: 'Unit Customer',
    date: '2026-10-08',
    items: [
      {
        item: 'Bottled Water',
        unit: 'Box',
        quantity: 4,
        rate: '100.00',
        tax: null,
      },
    ],
  });
  t.deepEqual(
    q.items[0].inUnit,
    { unit: 'Box', quantity: 4, rate: '100.00', conversionFactor: 12 },
    'the quote line'
  );
  const out = await write('convert_quote_to_invoice', {
    quote: q.name,
    date: '2026-10-20',
  });
  t.deepEqual(
    [
      out.invoice.items[0].quantity,
      out.invoice.items[0].inUnit,
      out.invoice.grandTotal,
    ],
    [
      48,
      { unit: 'Box', quantity: 4, rate: '100.00', conversionFactor: 12 },
      '400.00',
    ],
    'the invoice line in Box'
  );
  t.deepEqual(out.totalsDiffer, [], 'no total differs');
});

test('changing the conversion later leaves drafts as they are', async (t) => {
  await write('set_item_units', {
    item: 'Bottled Water',
    conversions: [
      { unit: 'Box', factor: 24 },
      { unit: 'Pack', factor: 6 },
    ],
  });
  const inv = await fyo.db.getAllRaw('SalesInvoiceItem', {
    fields: ['quantity', 'unitConversionFactor'],
    filters: { parent: invoice, item: 'Bottled Water' },
  });
  t.deepEqual(
    (inv as Any[]).map((r) => [r.quantity, r.unitConversionFactor]),
    [[24, 12]],
    'the draft keeps 2 Box = 24 Unit'
  );
});

test('the converted invoice posts its amounts, through an approval', async (t) => {
  const req = await write('request_approval', {
    schemaName: 'SalesInvoice',
    name: invoice,
  });
  const decided = await handleApprovalsRequest(
    {
      method: 'POST',
      id: req.approval.id,
      action: 'decide',
      body: {
        decision: 'approve',
        approverId: 'human-1',
        approverKind: 'human',
        reason: 'units checked',
      },
      headers: { authorization: `Bearer ${APPROVER_TOKEN}` },
    },
    { getFyo: () => fyo }
  );
  t.equal(decided.status, 200, 'approved');
  const posted = await write('submit_document', {
    schemaName: 'SalesInvoice',
    name: invoice,
  });
  t.equal(posted.grandTotal, '396.00', 'posted');
  const income = (await fyo.db.getAllRaw('AccountingLedgerEntry', {
    fields: ['credit'],
    filters: { referenceName: invoice, account: 'Sales', reverted: false },
  })) as Any[];
  const credited = income.reduce(
    (m, r) => m.add(fyo.pesa(r.credit)),
    fyo.pesa(0)
  );
  t.equal(credited.float, 360, 'Sales credited 360.00 (200 + 150 + 10)');
});

test('/api/view/units', async (t) => {
  const out = (await handleViewRequest(
    {
      method: 'GET',
      route: 'units',
      query: {},
      headers: { authorization: `Bearer ${APPROVER_TOKEN}` },
    },
    { getFyo: () => fyo }
  )) as { status: number; payload: Any };
  t.equal(out.status, 200, '200');
  t.deepEqual(
    out.payload.units.conversions.map((c: Any) => [
      c.item,
      c.stockUnit,
      c.unit,
      c.factor,
    ]),
    [
      ['Bottled Water', 'Unit', 'Box', 24],
      ['Bottled Water', 'Unit', 'Pack', 6],
      ['Coffee Beans', 'Kg', 'Bag', 2.5],
    ],
    'every item conversion'
  );
});

closeTestFyo(fyo, __filename);
