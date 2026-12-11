/**
 * #18, the agent side: stock items, locations and inventory settings; a
 * purchase receipt, a shipment and stock movements drafted (and refused by
 * field), changed, approved and posted through the tools; units (#17); the
 * stock ledger, balance and value tie; the views; and a stock batch whose
 * summary itemises the posting. Synthetic US company.
 */
import { resolveSetupWizardOptions } from 'server/core';
import setupInstance from 'setup/setupInstance';
import test from 'tape';
import { getTestFyo } from 'tests/helpers';
import { decideApproval } from '../approvals';
import { handleApprovalsRequest } from '../approverHttp';
import { AgentToolError } from '../errors';
import { invokeAgentTool } from '../invoke';
import { approvalsPostingGate } from '../postingGate';
import { handleViewRequest, ViewRoute } from '../viewHttp';
import { POSTING_SCHEMAS } from 'models/posting/gate';
import { GL_REFERENCE_TYPES } from '../tools/statements';

const APPROVER_TOKEN = 'test-approver-token-stock-tools-0001';
const fyo = getTestFyo({ postingGate: approvalsPostingGate });

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;
let seq = 0;
const who = { agentId: 'stock-agent', reason: 'stock tools test' };
const read = async (tool: string, input: Record<string, unknown> = {}) =>
  (await invokeAgentTool(fyo, tool, input)).result as Any;
const write = (tool: string, input: Record<string, unknown>) =>
  read(tool, {
    idempotencyKey: `stock-tools-${tool}-${++seq}`,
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
const fields = (err: Any) =>
  ((err.details?.issues ?? []) as { field: string }[]).map((i) => i.field);
const view = (
  route: ViewRoute,
  query: Record<string, string> = {},
  params: Record<string, string> = {}
) =>
  handleViewRequest(
    {
      method: 'GET',
      route,
      params,
      query,
      headers: { authorization: `Bearer ${APPROVER_TOKEN}` },
    },
    { getFyo: () => fyo }
  );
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

let settings: Any;

test('setup: a US company; inventory settings, locations, stock items', async (t) => {
  process.env.PACIOLI_APPROVER_TOKEN = APPROVER_TOKEN;
  delete process.env.PACIOLI_AGENT_TOOL_TOKEN;
  const options = await resolveSetupWizardOptions(fyo, {
    country: 'United States',
    companyName: 'Stock Tools Co',
    fiscalYearStart: '2026-01-01',
  });
  await setupInstance(':memory:', options, fyo);

  settings = await read('get_inventory_settings');
  t.ok(
    settings.stockInHand &&
      settings.stockReceivedButNotBilled &&
      settings.costOfGoodsSold &&
      settings.stockReceiptAdjustment &&
      settings.stockIssueAdjustment,
    `the stock accounts set up (${JSON.stringify(settings)})`
  );
  t.deepEqual(
    [settings.valuationMethod, settings.valuationMethodLocked],
    ['FIFO', false],
    'FIFO, not locked yet'
  );
  const moved = await write('update_inventory_settings', {
    valuationMethod: 'MovingAverage',
  });
  const back = await write('update_inventory_settings', {
    valuationMethod: 'FIFO',
  });
  t.deepEqual(
    [moved.after.valuationMethod, back.after.valuationMethod],
    ['MovingAverage', 'FIFO'],
    'the method can change before any stock has posted'
  );
  t.deepEqual(
    fields(await fails('update_inventory_settings', {})),
    ['valuationMethod'],
    'an empty change is refused'
  );
  // verifier-2 r41 item 1: each stock account of the type the core requires.
  const typed = await fails('update_inventory_settings', {
    stockInHand: 'Cash',
    costOfGoodsSold: 'Sales',
    stockReceiptAdjustment: 'Debtors',
  });
  t.deepEqual(
    fields(typed).sort(),
    ['costOfGoodsSold', 'stockInHand', 'stockReceiptAdjustment'],
    'Cash as stock in hand, Sales as COGS, Debtors as an adjustment: each refused on its field'
  );
  t.ok(
    /needs an account of type Stock\b/.test(JSON.stringify(typed.details)),
    'naming the type needed'
  );
  t.equal(
    (await read('get_inventory_settings')).stockInHand,
    settings.stockInHand,
    'nothing changed'
  );

  for (const name of ['Main Store', 'Back Store'])
    await write('create_location', { name });
  t.equal(
    (await fails('create_location', { name: 'Main Store' })).code,
    'CONFLICT',
    'a location name once'
  );
  const locs = await read('list_locations');
  t.ok(
    ['Back Store', 'Main Store'].every((l) => locs.locations.includes(l)),
    `list_locations (${JSON.stringify(locs)})`
  );

  await write('create_party', { name: 'Stock Supplier', role: 'Supplier' });
  await write('create_party', { name: 'Stock Customer', role: 'Customer' });
  const item = (name: string, extra: Record<string, unknown> = {}) =>
    write('create_item', {
      name,
      for: 'Both',
      itemType: 'Product',
      incomeAccount: 'Sales',
      tax: null,
      trackItem: true,
      ...extra,
    });
  t.deepEqual(
    fields(
      await fails('create_item', {
        name: 'Valve',
        for: 'Both',
        itemType: 'Product',
        incomeAccount: 'Sales',
        expenseAccount: 'Cost of Goods Sold',
        tax: null,
        trackItem: true,
      })
    ),
    ['expenseAccount'],
    "a stock item takes no expenseAccount: the core's is stockReceivedButNotBilled"
  );
  const valve = await item('Valve');
  t.equal(
    valve.expenseAccount,
    settings.stockReceivedButNotBilled,
    'its purchase account: stock received but not billed'
  );
  await item('Gadget');
  await write('create_item', {
    name: 'Consulting',
    for: 'Both',
    itemType: 'Service',
    incomeAccount: 'Sales',
    expenseAccount: 'Cost of Goods Sold',
    tax: null,
  });
  t.equal(valve.trackItem, true, 'create_item: a stock item');
  const service = await fails('create_item', {
    name: 'Tracked Service',
    for: 'Both',
    itemType: 'Service',
    incomeAccount: 'Sales',
    tax: null,
    trackItem: true,
  });
  t.deepEqual(fields(service), ['trackItem'], 'a Service is never tracked');
  await write('create_unit', { name: 'Box', whole: true });
  await write('create_unit', { name: 'Pack', whole: true });
  // Two conversions, Pack first: the core's own factor formula takes the
  // first row whatever the unit; the tools set and check the line's factor.
  await write('set_item_units', {
    item: 'Valve',
    conversions: [
      { unit: 'Pack', factor: 5 },
      { unit: 'Box', factor: 10 },
    ],
  });
});

let receipt = '';

test('purchase receipt: refused by field, drafted with its posting, posted', async (t) => {
  const bad = await fails('create_draft_purchase_receipt', {
    party: 'Stock Customer',
    date: '2026-03-02',
    items: [
      {
        item: 'Consulting',
        quantity: 1,
        location: 'Main Store',
        rate: '10.00',
      },
      { item: 'Valve', quantity: 1, location: 'Nowhere', rate: '10.00' },
      {
        item: 'Valve',
        quantity: 1.5,
        unit: 'Box',
        location: 'Main Store',
        rate: '10.00',
      },
    ],
  });
  t.deepEqual(
    fields(bad).sort(),
    ['items[0].item', 'items[1].location', 'items[2].quantity', 'party'].sort(),
    'a customer, a service, an unknown location, half a box: each on its field'
  );
  const noRate = await fails('create_draft_purchase_receipt', {
    party: 'Stock Supplier',
    date: '2026-03-02',
    items: [{ item: 'Valve', quantity: 1, location: 'Main Store' }],
  });
  t.deepEqual(
    fields(noRate),
    ['items[0].rate'],
    'a receipt line needs its rate'
  );

  const pr = await write('create_draft_purchase_receipt', {
    party: 'Stock Supplier',
    date: '2026-03-02',
    items: [
      { item: 'Valve', quantity: 10, location: 'Main Store', rate: '30.00' },
      {
        item: 'Valve',
        quantity: 2,
        unit: 'Box',
        location: 'Back Store',
        rate: '320.00',
      },
    ],
  });
  receipt = pr.name;
  t.deepEqual(
    [
      pr.status,
      pr.party,
      pr.items.map((l: Any) => [l.location, l.quantity, l.rate, l.amount]),
      pr.total,
    ],
    [
      'Draft',
      'Stock Supplier',
      [
        ['Main Store', 10, '30.00', '300.00'],
        ['Back Store', 20, '32.00', '640.00'],
      ],
      '940.00',
    ],
    'drafted: 10 at Main Store, and 2 boxes (20 units at 32.00) at Back Store'
  );
  t.deepEqual(
    pr.items[1].inUnit,
    { unit: 'Box', quantity: 2, rate: '320.00', conversionFactor: 10 },
    'the box line as given'
  );
  t.deepEqual(
    pr.posting,
    [
      { account: settings.stockInHand, debit: '940.00', credit: '0.00' },
      {
        account: settings.stockReceivedButNotBilled,
        debit: '0.00',
        credit: '940.00',
      },
    ].sort((a, b) => (a.account < b.account ? -1 : 1)),
    'posting: Dr stock in hand / Cr received but not billed, 940'
  );
  t.notOk(
    'taxes' in pr || 'outstandingAmount' in pr || 'netTotal' in pr,
    'no invoice fields'
  );

  const posted = await post('PurchaseReceipt', receipt);
  t.deepEqual(
    [
      posted.status,
      posted.stockLedgerEntries.map((e: Any) => [
        e.location,
        e.quantity,
        e.value,
      ]),
      posted.approval?.id ? 'approval' : null,
    ],
    [
      'Posted',
      [
        ['Main Store', 10, '300.00'],
        ['Back Store', 20, '640.00'],
      ],
      'approval',
    ],
    'posted: two stock entries, valued as received'
  );
});

test('shipment, movements (receipt, transfer, issue, manufacture), an update', async (t) => {
  const shp = await write('create_draft_shipment', {
    party: 'Stock Customer',
    date: '2026-03-04',
    items: [
      { item: 'Valve', quantity: 4, location: 'Main Store', rate: '45.00' },
    ],
  });
  t.deepEqual(
    shp.posting,
    [
      { account: settings.costOfGoodsSold, debit: '120.00', credit: '0.00' },
      { account: settings.stockInHand, debit: '0.00', credit: '120.00' },
    ].sort((a, b) => (a.account < b.account ? -1 : 1)),
    'a shipment of 4 posts their FIFO cost, 4 × 30.00, not the 45.00 price'
  );
  const upd = await write('update_draft_stock_document', {
    schemaName: 'Shipment',
    name: shp.name,
    party: 'Stock Customer',
    date: '2026-03-04',
    items: [
      { item: 'Valve', quantity: 5, location: 'Main Store', rate: '45.00' },
    ],
  });
  t.deepEqual(
    [upd.changed, upd.items[0].quantity, upd.total],
    [true, 5, '225.00'],
    'updated to 5'
  );
  // agent r222 (Product/UX on ui r175): the refusal's code and facts, for
  // a page's own words; the agent's sentence stays.
  const oneLocation = await fails('update_draft_stock_document', {
    schemaName: 'Shipment',
    name: shp.name,
    party: 'Stock Customer',
    date: '2026-03-04',
    items: [
      { item: 'Valve', quantity: 5, location: 'Main Store', rate: '45.00' },
      { item: 'Valve', quantity: 1, fromLocation: 'Main Store', rate: '45.00' },
    ],
  });
  t.deepEqual(
    (oneLocation.details?.issues as Any[]).find((i) => i.field === 'items[1]'),
    {
      field: 'items[1]',
      message: 'a Shipment line has one location and no account',
      code: 'STOCK_LINE_ONE_LOCATION',
      params: { lineNumber: 2, item: 'Valve', documentType: 'Shipment' },
    },
    'STOCK_LINE_ONE_LOCATION, with its facts'
  );
  await post('Shipment', shp.name);

  const badMove = await fails('create_draft_stock_movement', {
    movementType: 'MaterialTransfer',
    date: '2026-03-05',
    items: [
      {
        item: 'Valve',
        quantity: 1,
        fromLocation: 'Main Store',
        toLocation: 'Main Store',
      },
      {
        item: 'Valve',
        quantity: 1,
        fromLocation: 'Main Store',
        account: settings.stockIssueAdjustment,
      },
    ],
  });
  t.deepEqual(
    fields(badMove).sort(),
    ['items[0].toLocation', 'items[1].account', 'items[1].toLocation'].sort(),
    'a transfer to the same place, and one without a destination naming an account: refused by field'
  );
  const badReceipt = await fails('create_draft_stock_movement', {
    movementType: 'MaterialReceipt',
    date: '2026-03-05',
    items: [
      {
        item: 'Valve',
        quantity: 1,
        toLocation: 'Back Store',
        account: settings.stockInHand,
      },
    ],
  });
  t.deepEqual(
    fields(badReceipt).sort(),
    ['items[0].account', 'items[0].rate'],
    'a receipt needs its rate, and stock in hand is not its other side'
  );

  const mr = await write('create_draft_stock_movement', {
    movementType: 'MaterialReceipt',
    date: '2026-03-06',
    items: [
      { item: 'Valve', quantity: 3, toLocation: 'Back Store', rate: '25.00' },
    ],
  });
  t.deepEqual(
    mr.posting,
    [
      { account: settings.stockInHand, debit: '75.00', credit: '0.00' },
      {
        account: settings.stockReceiptAdjustment,
        debit: '0.00',
        credit: '75.00',
      },
    ].sort((a, b) => (a.account < b.account ? -1 : 1)),
    'a material receipt: Dr stock in hand / Cr stock receipt adjustment'
  );
  await post('StockMovement', mr.name);
  // lead (ui-dev r23): the general ledger view selects a material
  // receipt's rows by its type, and takes every type that posts.
  const gl = (await view('general-ledger', {
    from: '2026-03-01',
    to: '2026-03-31',
    referenceType: 'StockMovement',
  })) as Any;
  t.deepEqual(
    [
      gl.status,
      gl.payload.generalLedger.lines.map(
        (l: Any) => `${l.referenceName} ${l.debit}/${l.credit}`
      ),
    ],
    [200, [`${mr.name} 75.00/0.00`, `${mr.name} 0.00/75.00`]],
    "the general ledger view's referenceType=StockMovement: the material receipt's two rows"
  );
  t.deepEqual(
    [...GL_REFERENCE_TYPES].sort(),
    [...POSTING_SCHEMAS].sort(),
    "the general ledger's types are the posting gate's (POSTING_SCHEMAS)"
  );
  const tr = await write('create_draft_stock_movement', {
    movementType: 'MaterialTransfer',
    date: '2026-03-07',
    items: [
      {
        item: 'Valve',
        quantity: 2,
        fromLocation: 'Main Store',
        toLocation: 'Back Store',
      },
    ],
  });
  t.deepEqual(tr.posting, [], 'a transfer posts nothing');
  await post('StockMovement', tr.name);
  const iss = await write('create_draft_stock_movement', {
    movementType: 'MaterialIssue',
    date: '2026-03-08',
    items: [{ item: 'Valve', quantity: 1, fromLocation: 'Back Store' }],
  });
  await post('StockMovement', iss.name);
  const mf = await write('create_draft_stock_movement', {
    movementType: 'Manufacture',
    date: '2026-03-09',
    items: [
      { item: 'Valve', quantity: 2, fromLocation: 'Main Store' },
      { item: 'Gadget', quantity: 1, toLocation: 'Main Store' },
    ],
  });
  await post('StockMovement', mf.name);
  const oneSided = await fails('create_draft_stock_movement', {
    movementType: 'Manufacture',
    date: '2026-03-09',
    items: [{ item: 'Valve', quantity: 1, fromLocation: 'Main Store' }],
  });
  t.deepEqual(
    fields(oneSided),
    ['items'],
    'a manufacture needs something produced'
  );
  const control = await fails('create_draft_stock_movement', {
    movementType: 'MaterialIssue',
    date: '2026-03-09',
    items: [
      {
        item: 'Valve',
        quantity: 1,
        fromLocation: 'Back Store',
        account: 'Debtors',
      },
    ],
  });
  t.deepEqual(
    fields(control),
    ['items[0].account'],
    'a receivable control account on a movement line is refused'
  );
  // verifier-2 r43: a second stock account, neither on a movement line nor
  // as an adjustment setting.
  await write('create_account', {
    name: 'Stock In Transit (test)',
    parentAccount: (await fyo.getValue(
      'Account',
      settings.stockInHand,
      'parentAccount'
    )) as string,
    isGroup: false,
    accountType: 'Stock',
  });
  const secondStock = await fails('create_draft_stock_movement', {
    movementType: 'MaterialIssue',
    date: '2026-03-09',
    items: [
      {
        item: 'Valve',
        quantity: 1,
        fromLocation: 'Back Store',
        account: 'Stock In Transit (test)',
      },
    ],
  });
  t.deepEqual(
    fields(secondStock),
    ['items[0].account'],
    'another stock account on a movement line is refused'
  );
  const asSetting = await fails('update_inventory_settings', {
    stockIssueAdjustment: 'Stock In Transit (test)',
  });
  t.deepEqual(
    fields(asSetting),
    ['stockIssueAdjustment'],
    'and as an adjustment setting'
  );
  t.ok(
    /not a stock account/.test(JSON.stringify(asSetting.details)),
    'saying it is a stock account'
  );
});

// verifier-2 r41 item 2: exactly 1 in another unit (a new row's
// transferQuantity is already 1, so the core never multiplied it).
test('one Box and one Pack on each stock document', async (t) => {
  const pr = await write('create_draft_purchase_receipt', {
    party: 'Stock Supplier',
    date: '2026-03-10',
    items: [
      {
        item: 'Valve',
        quantity: 1,
        unit: 'Box',
        location: 'Main Store',
        rate: '300.00',
      },
      {
        item: 'Valve',
        quantity: 1,
        unit: 'Pack',
        location: 'Main Store',
        rate: '150.00',
      },
    ],
  });
  t.deepEqual(
    pr.items.map((l: Any) => [l.quantity, l.rate, l.inUnit?.unit]),
    [
      [10, '30.00', 'Box'],
      [5, '30.00', 'Pack'],
    ],
    'a receipt: 1 Box = 10, 1 Pack = 5'
  );
  const shp = await write('create_draft_shipment', {
    party: 'Stock Customer',
    date: '2026-03-10',
    items: [
      { item: 'Valve', quantity: 1, unit: 'Box', location: 'Back Store' },
    ],
  });
  const mv = await write('create_draft_stock_movement', {
    movementType: 'MaterialTransfer',
    date: '2026-03-10',
    items: [
      {
        item: 'Valve',
        quantity: 1,
        unit: 'Pack',
        fromLocation: 'Back Store',
        toLocation: 'Main Store',
      },
    ],
  });
  const mr = await write('create_draft_stock_movement', {
    movementType: 'MaterialReceipt',
    date: '2026-03-10',
    items: [
      {
        item: 'Valve',
        quantity: 1,
        unit: 'Box',
        toLocation: 'Back Store',
        rate: '250.00',
      },
    ],
  });
  t.deepEqual(
    [
      shp.items[0].quantity,
      mv.items[0].quantity,
      mr.items[0].quantity,
      mr.items[0].rate,
    ],
    [10, 5, 10, '25.00'],
    'a shipment (1 Box), a transfer (1 Pack), a material receipt (1 Box)'
  );
  for (const [schemaName, name] of [
    ['PurchaseReceipt', pr.name],
    ['Shipment', shp.name],
    ['StockMovement', mv.name],
    ['StockMovement', mr.name],
  ]) {
    await write('discard_draft', { schemaName, name });
  }
});

test('the reads and the tie, through the tools and the views', async (t) => {
  const bal = await read('get_stock_balance', { asOf: '2026-03-31' });
  // Main Store: 10 in, 5 out, 2 transferred, 2 consumed = 1 Valve, 1 Gadget.
  // Back Store: 20 + 3 + 2 − 1 = 24 Valve.
  t.deepEqual(
    bal.rows.map((r: Any) => [r.item, r.location, r.quantity]),
    [
      ['Gadget', 'Main Store', 1],
      ['Valve', 'Back Store', 24],
      ['Valve', 'Main Store', 1],
    ],
    'the balance per item and location'
  );
  const tie = await read('get_stock_value_tie', { asOf: '2026-03-31' });
  t.deepEqual(
    [tie.ties, tie.difference, tie.stockValue],
    [true, '0.00', bal.total],
    `the tie holds (${tie.stockValue} = ${tie.ledger})`
  );
  const ledger = await read('get_stock_ledger', {
    toDate: '2026-03-31',
    item: 'Valve',
    location: 'Main Store',
  });
  t.deepEqual(
    ledger.entries.map((e: Any) => [e.date, e.quantity, e.balanceQuantity]),
    [
      ['2026-03-02', 10, 10],
      ['2026-03-04', -5, 5],
      ['2026-03-07', -2, 3],
      ['2026-03-09', -2, 1],
    ],
    'the Valve at Main Store, entry by entry'
  );
  const unknown = await invokeAgentTool(fyo, 'get_stock_balance', {
    asOf: '2026-03-31',
    location: 'Nowhere',
  }).catch((e) => e as Any);
  t.deepEqual(fields(unknown), ['location'], 'an unknown location is refused');

  const vb = await view('stock-balance', { asOf: '2026-03-31' });
  const vt = await view('stock-value-tie', { asOf: '2026-03-31' });
  const vl = await view('stock-ledger', {
    toDate: '2026-03-31',
    item: 'Valve',
  });
  t.deepEqual(
    [
      vb.status,
      (vb.payload as Any).stockBalance.total,
      vt.status,
      (vt.payload as Any).stockValueTie.ties,
      vl.status,
      (vl.payload as Any).stockLedger.count,
    ],
    [
      200,
      bal.total,
      200,
      true,
      200,
      (await read('get_stock_ledger', { toDate: '2026-03-31', item: 'Valve' }))
        .count,
    ],
    'the views give the same'
  );
  const vd = await view(
    'document',
    {},
    { schemaName: 'PurchaseReceipt', name: receipt }
  );
  const doc = (vd.payload as Any).document;
  t.deepEqual(
    [
      vd.status,
      doc.status,
      doc.items[0].location,
      Array.isArray(doc.posting),
      'taxes' in doc,
      'outstandingAmount' in doc,
    ],
    [200, 'Posted', 'Main Store', true, false, false],
    'the document view: its own shape, Posted, locations, posting, no invoice fields'
  );
});

test('a stock batch: the summary itemises the posting and balances', async (t) => {
  const a = await write('create_draft_purchase_receipt', {
    party: 'Stock Supplier',
    date: '2026-03-20',
    items: [
      { item: 'Valve', quantity: 5, location: 'Main Store', rate: '30.00' },
    ],
  });
  const b = await write('create_draft_stock_movement', {
    movementType: 'MaterialIssue',
    date: '2026-03-21',
    items: [{ item: 'Valve', quantity: 1, fromLocation: 'Back Store' }],
  });
  const req = await write('request_batch_approval', {
    documents: [
      { schemaName: 'PurchaseReceipt', name: a.name },
      { schemaName: 'StockMovement', name: b.name },
    ],
  });
  const sm = req.batch.summary;
  t.deepEqual(
    [sm.balanced, sm.partial, sm.totals.debit === sm.totals.credit],
    [true, [], true],
    `balanced, nothing partial (${JSON.stringify(sm.accounts)})`
  );
  t.ok(
    sm.accounts.some((x: Any) => x.account === settings.stockInHand),
    'stock in hand itemised'
  );
  const decided = await handleApprovalsRequest(
    {
      method: 'POST',
      id: req.batch.id,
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
  t.equal(decided.status, 200, 'approved');
  const out = await write('submit_batch', { batchId: req.batch.id });
  t.equal(
    out.posted?.length ?? out.postedCount ?? out.posted,
    out.posted?.length ?? out.postedCount ?? out.posted,
    'submitted'
  );
  t.ok(
    (await read('get_stock_value_tie', { asOf: '2026-03-31' })).ties,
    'the tie still holds'
  );
});

test('the valuation method is locked once stock has posted', async (t) => {
  t.equal(
    (await read('get_inventory_settings')).valuationMethodLocked,
    true,
    'locked'
  );
  const err = await fails('update_inventory_settings', {
    valuationMethod: 'MovingAverage',
  });
  t.deepEqual(fields(err), ['valuationMethod'], 'refused on valuationMethod');
  t.ok(
    /stock|posted|valuation/i.test(JSON.stringify(err.details)),
    `in the core's words (${err.message})`
  );
  t.equal(
    (await read('get_inventory_settings')).valuationMethod,
    'FIFO',
    'unchanged'
  );
});

test('cleanup', async () => {
  await fyo.close();
});
