/**
 * #14 price lists (agent-tools/tools/priceLists.ts): a price list prices
 * items per unit for sales, purchases or both; a draft invoice or quote that
 * names one takes a line's rate from it when the line gives none, and the
 * result says which rate each line used. The item master price is never
 * applied. Synthetic company (the test fixture, India).
 */
import test from 'tape';
import { closeTestFyo, getTestFyo, setupTestFyo } from 'tests/helpers';
import { handleApprovalsRequest } from '../approverHttp';
import { AgentToolError } from '../errors';
import { invokeAgentTool } from '../invoke';
import { approvalsPostingGate } from '../postingGate';
import { ViewRoute, handleViewRequest } from '../viewHttp';

const APPROVER_TOKEN = 'test-approver-token-prices-0123456789';

const fyo = getTestFyo({ postingGate: approvalsPostingGate });
setupTestFyo(fyo, __filename);

test('setup: approver token for this file', (t) => {
  process.env.PACIOLI_APPROVER_TOKEN = APPROVER_TOKEN;
  delete process.env.PACIOLI_AGENT_TOOL_TOKEN;
  t.end();
});

const who = { agentId: 'price-agent', reason: 'price list test' };
let seq = 0;
const k = (label: string) => `price-${label}-${++seq}`;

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

async function view(
  route: ViewRoute,
  query: Record<string, string> = {},
  params: Record<string, string> = {}
) {
  return handleViewRequest(
    {
      method: 'GET',
      route,
      query,
      params,
      headers: { authorization: `Bearer ${APPROVER_TOKEN}` },
    },
    { getFyo: () => fyo }
  ) as Promise<{ status: number; payload: Any }>;
}

const rateRows = (r: Any) =>
  r.rates.map((x: Any) => [x.item, x.rate, x.source, x.priceListRate]);

test('masters: parties and items, each with a master price', async (t) => {
  await write('create_party', { name: 'Price Customer', role: 'Customer' });
  await write('create_party', { name: 'Price Supplier', role: 'Supplier' });
  const item = (name: string, forSide: string, rate: string) =>
    write('create_item', {
      name,
      for: forSide,
      itemType: 'Service',
      incomeAccount: 'Service',
      expenseAccount: 'Cost of Goods Sold',
      tax: null,
      rate,
    });
  await item('Widget', 'Both', '999.00');
  await item('Consulting', 'Sales', '999.00');
  await item('Paper', 'Purchases', '999.00');
  await item('Unlisted', 'Sales', '999.00');
  t.pass('created');
});

test('create_price_list: rates per item, in the item unit by default', async (t) => {
  const list = await write('create_price_list', {
    name: 'Retail',
    for: 'Sales',
    prices: [
      { item: 'Widget', rate: '120.00' },
      { item: 'Consulting', rate: '900.00' },
      { item: 'Consulting', rate: '7000.00', unit: 'Day' },
    ],
  });
  t.deepEqual(
    list,
    {
      name: 'Retail',
      for: 'Sales',
      enabled: true,
      prices: [
        { item: 'Widget', unit: 'Unit', rate: '120.00' },
        { item: 'Consulting', unit: 'Unit', rate: '900.00' },
        { item: 'Consulting', unit: 'Day', rate: '7000.00' },
      ],
    },
    'the list as stored'
  );

  await write('create_price_list', {
    name: 'Supplier rates',
    for: 'Purchases',
    prices: [
      { item: 'Paper', rate: '4.50' },
      { item: 'Widget', rate: '60.00' },
    ],
  });
  await write('create_price_list', {
    name: 'Everyone',
    for: 'Both',
    prices: [{ item: 'Widget', rate: '100.00' }],
  });

  const dup = await fails('create_price_list', {
    name: 'Retail',
    for: 'Sales',
    prices: [],
  });
  t.equal(dup.code, 'CONFLICT', 'a name taken is a conflict');

  const wrongSide = await fails('create_price_list', {
    name: 'Bad 1',
    for: 'Sales',
    prices: [{ item: 'Paper', rate: '1.00' }],
  });
  t.deepEqual(
    fields(wrongSide),
    ['prices[0].item'],
    'a purchase item on a sales list'
  );

  const bad = await fails('create_price_list', {
    name: 'Bad 2',
    for: 'Both',
    prices: [
      { item: 'Widget', rate: '1.00' },
      { item: 'Widget', rate: '2.00' },
      { item: 'Widget', rate: '2.00', unit: 'Crate' },
      { item: 'Nothing', rate: '2.00' },
    ],
  });
  t.deepEqual(
    fields(bad),
    ['prices[1].item', 'prices[2].unit', 'prices[3].item'],
    'the same item and unit twice, an unknown unit, an unknown item'
  );
  const negative = await fails('create_price_list', {
    name: 'Bad 3',
    for: 'Both',
    prices: [{ item: 'Widget', rate: '-1.00' }],
  });
  t.deepEqual(fields(negative), ['prices[0].rate'], 'a negative rate');
  t.notOk(await fyo.db.exists('PriceList', 'Bad 2'), 'nothing saved');
});

let invoice = '';

test('a draft invoice with a price list: listed rates, stated ones kept', async (t) => {
  const inv = await write('create_draft_sales_invoice', {
    party: 'Price Customer',
    date: '2026-10-05',
    priceList: 'Retail',
    items: [
      { item: 'Widget', quantity: 3, tax: null },
      { item: 'Consulting', quantity: 2, rate: '850.00', tax: null },
    ],
  });
  invoice = inv.name;
  t.equal(inv.priceList, 'Retail', 'the invoice names the list');
  t.deepEqual(
    inv.items.map((l: Any) => [l.item, l.rate, l.amount]),
    [
      ['Widget', '120.00', '360.00'],
      ['Consulting', '850.00', '1700.00'],
    ],
    'Widget from the list (not the master 999.00); Consulting as stated'
  );
  t.deepEqual(
    rateRows(inv),
    [
      ['Widget', '120.00', 'priceList', '120.00'],
      ['Consulting', '850.00', 'stated', '900.00'],
    ],
    'rates: the source of each and the list rate beside it'
  );
  const stored = (await fyo.db.getAllRaw('SalesInvoiceItem', {
    fields: ['item', 'rate'],
    filters: { parent: invoice },
    orderBy: 'idx',
    order: 'asc',
  })) as Any[];
  t.deepEqual(
    stored.map((r) => [r.item, fyo.pesa(r.rate).float]),
    [
      ['Widget', 120],
      ['Consulting', 850],
    ],
    'stored as reported'
  );
});

test('no rate and no listed rate: refused, never the item master', async (t) => {
  const notListed = await fails('create_draft_sales_invoice', {
    party: 'Price Customer',
    date: '2026-10-05',
    priceList: 'Retail',
    items: [{ item: 'Unlisted', quantity: 1, tax: null }],
  });
  t.equal(notListed.code, 'VALIDATION_ERROR', 'item not in the list');
  t.deepEqual(fields(notListed), ['items[0].rate'], 'on the line rate');
  t.ok(/Retail/.test(notListed.message), 'naming the list');

  const noList = await fails('create_draft_sales_invoice', {
    party: 'Price Customer',
    date: '2026-10-05',
    items: [{ item: 'Widget', quantity: 1, tax: null }],
  });
  t.deepEqual(
    fields(noList),
    ['items[0].rate'],
    'no list: the rate is required'
  );

  const wrongSide = await fails('create_draft_purchase_invoice', {
    party: 'Price Supplier',
    date: '2026-10-05',
    priceList: 'Retail',
    items: [{ item: 'Widget', quantity: 1, tax: null }],
  });
  t.ok(fields(wrongSide).includes('priceList'), 'a sales list on a bill');

  const unknown = await fails('create_draft_sales_invoice', {
    party: 'Price Customer',
    date: '2026-10-05',
    priceList: 'Nope',
    items: [{ item: 'Widget', quantity: 1, rate: '1.00', tax: null }],
  });
  t.ok(fields(unknown).includes('priceList'), 'an unknown list');
});

test('purchase and Both lists', async (t) => {
  const bill = await write('create_draft_purchase_invoice', {
    party: 'Price Supplier',
    date: '2026-10-06',
    priceList: 'Supplier rates',
    items: [
      { item: 'Paper', quantity: 100, tax: null },
      { item: 'Widget', quantity: 2, tax: null },
    ],
  });
  t.deepEqual(
    rateRows(bill),
    [
      ['Paper', '4.50', 'priceList', '4.50'],
      ['Widget', '60.00', 'priceList', '60.00'],
    ],
    'a bill takes the purchase list'
  );
  const both = await write('create_draft_sales_invoice', {
    party: 'Price Customer',
    date: '2026-10-06',
    priceList: 'Everyone',
    items: [{ item: 'Widget', quantity: 1, tax: null }],
  });
  t.equal(both.items[0].rate, '100.00', 'a Both list on a sale');
});

test('update_price_list: rates change, drafts keep theirs', async (t) => {
  const out = await write('update_price_list', {
    name: 'Retail',
    setPrices: [
      { item: 'Widget', rate: '130.00' },
      { item: 'Widget', rate: '1400.00', unit: 'Day' },
    ],
    removePrices: [{ item: 'Consulting' }],
  });
  t.deepEqual(
    out.before.prices.map((p: Any) => [p.item, p.unit, p.rate]),
    [
      ['Widget', 'Unit', '120.00'],
      ['Consulting', 'Unit', '900.00'],
      ['Consulting', 'Day', '7000.00'],
    ],
    'before'
  );
  t.deepEqual(
    out.prices.map((p: Any) => [p.item, p.unit, p.rate]),
    [
      ['Widget', 'Unit', '130.00'],
      ['Consulting', 'Day', '7000.00'],
      ['Widget', 'Day', '1400.00'],
    ],
    'after: replaced, removed, added'
  );
  const inv = (await fyo.db.getAllRaw('SalesInvoiceItem', {
    fields: ['rate'],
    filters: { parent: invoice, item: 'Widget' },
  })) as Any[];
  t.equal(fyo.pesa(inv[0].rate).float, 120, 'the draft keeps 120.00');

  const missing = await fails('update_price_list', {
    name: 'Retail',
    removePrices: [{ item: 'Paper' }],
  });
  t.deepEqual(
    fields(missing),
    ['removePrices[0]'],
    'removing a rate it has not'
  );

  const side = await fails('update_price_list', {
    name: 'Retail',
    for: 'Purchases',
  });
  t.equal(
    side.code,
    'VALIDATION_ERROR',
    'Consulting (sales only) cannot be on a purchase list'
  );
  t.equal(
    (await run('get_price_list', { name: 'Retail' })).for,
    'Sales',
    'unchanged'
  );
});

test('update_price_list warns when a list with rates changes side', async (t) => {
  await write('create_price_list', {
    name: 'Turnaround',
    for: 'Sales',
    prices: [{ item: 'Widget', rate: '50.00' }],
  });
  const out = await write('update_price_list', {
    name: 'Turnaround',
    for: 'Purchases',
  });
  t.equal(out.for, 'Purchases', 'changed');
  t.equal(out.warnings.length, 1, 'one warning');
  t.ok(
    /now for Purchases \(it was for Sales\); its 1 rate\(s\) now price purchase drafts/.test(
      out.warnings[0]
    ),
    'saying its rates now price purchase drafts'
  );
  const quiet = await write('update_price_list', {
    name: 'Turnaround',
    setPrices: [{ item: 'Widget', rate: '55.00' }],
  });
  t.deepEqual(quiet.warnings, [], 'no warning when the side stays');
  await write('update_price_list', { name: 'Turnaround', enabled: false });
});

test('update_draft_invoice with a price list', async (t) => {
  const out = await write('update_draft_invoice', {
    schemaName: 'SalesInvoice',
    name: invoice,
    party: 'Price Customer',
    date: '2026-10-07',
    priceList: 'Retail',
    items: [{ item: 'Widget', quantity: 3, tax: null }],
  });
  t.deepEqual(
    rateRows(out),
    [['Widget', '130.00', 'priceList', '130.00']],
    'the list rate now'
  );
  const cleared = await write('update_draft_invoice', {
    schemaName: 'SalesInvoice',
    name: invoice,
    party: 'Price Customer',
    date: '2026-10-07',
    items: [{ item: 'Widget', quantity: 3, rate: '125.00', tax: null }],
  });
  t.equal(cleared.priceList, undefined, 'no list named: cleared');
  t.deepEqual(
    rateRows(cleared),
    [['Widget', '125.00', 'stated', null]],
    'stated'
  );
});

test('a disabled list cannot price a draft', async (t) => {
  await write('update_price_list', { name: 'Everyone', enabled: false });
  const off = await fails('create_draft_sales_invoice', {
    party: 'Price Customer',
    date: '2026-10-08',
    priceList: 'Everyone',
    items: [{ item: 'Widget', quantity: 1, tax: null }],
  });
  t.ok(fields(off).includes('priceList'), 'refused');
  const lists = await run('list_price_lists', {});
  t.deepEqual(
    lists.priceLists.map((l: Any) => l.name),
    ['Retail', 'Supplier rates'],
    'list_price_lists leaves it out'
  );
  const all = await run('list_price_lists', { includeDisabled: true });
  t.equal(all.count, 4, 'includeDisabled (with the disabled Turnaround)');
  const forBuying = await run('list_price_lists', { for: 'Purchases' });
  t.deepEqual(
    forBuying.priceLists.map((l: Any) => [l.name, l.prices]),
    [['Supplier rates', 2]],
    'for: Purchases'
  );
});

test('with the core setting on, a stated rate still stands', async (t) => {
  const settings = await fyo.doc.getDoc('AccountingSettings');
  await settings.setAndSync('enablePriceList', true);
  const inv = await write('create_draft_sales_invoice', {
    party: 'Price Customer',
    date: '2026-10-09',
    priceList: 'Retail',
    items: [
      { item: 'Widget', quantity: 1, rate: '111.00', tax: null },
      { item: 'Consulting', quantity: 1, rate: '500.00', tax: null },
    ],
  });
  t.deepEqual(
    inv.items.map((l: Any) => l.rate),
    ['111.00', '500.00'],
    'stated rates kept'
  );
  await settings.setAndSync('enablePriceList', false);
});

test('a quote with a price list, converted with its rates', async (t) => {
  const q = await write('create_draft_quote', {
    party: 'Price Customer',
    date: '2026-10-10',
    priceList: 'Retail',
    items: [{ item: 'Widget', quantity: 5, tax: null }],
  });
  t.deepEqual(
    rateRows(q),
    [['Widget', '130.00', 'priceList', '130.00']],
    'from the list'
  );
  t.equal(q.priceList, 'Retail', 'the quote names it');
  await write('update_price_list', {
    name: 'Retail',
    setPrices: [{ item: 'Widget', rate: '140.00' }],
  });
  const out = await write('convert_quote_to_invoice', {
    quote: q.name,
    date: '2026-10-20',
  });
  t.equal(
    out.invoice.items[0].rate,
    '130.00',
    "the quote's rate, not today's list"
  );
  t.deepEqual(out.totalsDiffer, [], 'no total differs');
});

test('the invoice posts with its list rate, through an approval', async (t) => {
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
        reason: 'rates checked',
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
  t.equal(posted.grandTotal, '375.00', '3 × 125.00 posted');
  t.equal(posted.status !== 'Draft', true, 'posted');
});

test('/api/view/price-lists and /api/view/price-lists/:name', async (t) => {
  const list = await view('price-lists', { includeDisabled: 'true' });
  t.equal(list.status, 200, 'list 200');
  t.equal(list.payload.priceLists.count, 4, 'all four');
  const one = await view('price-list', {}, { name: 'Retail' });
  t.equal(one.status, 200, 'one 200');
  t.equal(one.payload.priceList.prices.length, 3, 'its rates');
  t.equal((await view('price-list', {}, { name: 'Nope' })).status, 404, '404');
});

closeTestFyo(fyo, __filename);
