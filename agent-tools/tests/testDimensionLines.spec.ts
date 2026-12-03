/**
 * Pacioli (#42 P4 commit 3, lead r113/r114): a line's cost centre and
 * project through the draft tools.
 *
 * - Invoice, journal, stock and order lines take costCenter / project; the
 *   result shows them; the approval's posting splits on the income or
 *   expense row; the ledger rows carry them once posted.
 * - Omitted or null: the core's default (the item's centre) fills it, and
 *   the result shows the one taken.
 * - Refused on the line's own input, with the core's code in
 *   details.reason: a group centre (COST_CENTER_GROUP), a disabled one
 *   (COST_CENTER_DISABLED), a closed project (PROJECT_CLOSED), a disabled
 *   one (PROJECT_DISABLED), a balance-sheet journal line
 *   (DIMENSION_ON_BALANCE_SHEET); an unknown name. Nothing is drafted.
 * - At the request: a draft whose centre was disabled after it was saved
 *   is refused by request_approval and request_batch_approval
 *   (BUSINESS_RULE_VIOLATION, details.coreCode), nothing requested.
 * - The core's own refusal at save maps to VALIDATION_ERROR with its code.
 *
 * A synthetic US company; all names and figures are made up (rule 9).
 */
import { DimensionError } from 'models/baseModels/CostCenter/dimensions';
import { resolveSetupWizardOptions } from 'server/core';
import setupInstance from 'setup/setupInstance';
import test from 'tape';
import { closeTestFyo, getTestFyo } from 'tests/helpers';
import { decideApproval } from '../approvals';
import { AgentToolError, toAgentToolError } from '../errors';
import { invokeAgentTool } from '../invoke';
import { approvalsPostingGate } from '../postingGate';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;
const APPROVER_TOKEN = 'test-approver-token-dimension-lines-01';
const HUMAN = { approverId: 'human-1', approverKind: 'human' as const, reason: 'checked' };
const fyo = getTestFyo({ postingGate: approvalsPostingGate });
let seq = 0;
const read = async (tool: string, input: Record<string, unknown> = {}) =>
  (await invokeAgentTool(fyo, tool, input)).result as Any;
const write = (tool: string, input: Record<string, unknown>) =>
  read(tool, {
    idempotencyKey: `dim-lines-${tool}-${++seq}`,
    agentId: 'dim-lines-agent',
    reason: 'dimension lines test',
    ...input,
  });
const refused = async (tool: string, input: Record<string, unknown>) => {
  try {
    await write(tool, input);
  } catch (err) {
    if (err instanceof AgentToolError) return err;
    throw err;
  }
  throw new Error(`${tool} was not refused`);
};
async function post(schemaName: string, name: string) {
  const req = await write('request_approval', { schemaName, name });
  await decideApproval(fyo, req.approval.id, { decision: 'approve', ...HUMAN }, APPROVER_TOKEN);
  await write('submit_document', { schemaName, name });
  return req.approval;
}
const count = async (schema: string) => (await fyo.db.getAllRaw(schema, { fields: ['name'] })).length;
const ledger = async (referenceName: string) =>
  (
    (await fyo.db.getAllRaw('AccountingLedgerEntry', {
      fields: ['account', 'debit', 'credit', 'costCenter', 'project'],
      filters: { referenceName },
    })) as Any[]
  )
    .filter((r) => r.costCenter || r.project)
    // In a fixed order: the rows come back in none.
    .sort((a, b) => `${a.account}\u0000${a.costCenter}`.localeCompare(`${b.account}\u0000${b.costCenter}`));
const dims = (l: Any) => [l.costCenter ?? null, l.project ?? null];
let expense = '';
let cash = '';

test('setup: a US company, parties, items, stock; centres and projects through the tools', async (t) => {
  process.env.PACIOLI_APPROVER_TOKEN = APPROVER_TOKEN;
  delete process.env.PACIOLI_AGENT_TOOL_TOKEN;
  const options = await resolveSetupWizardOptions(fyo, {
    country: 'United States',
    companyName: 'Dimension Lines Co',
    fiscalYearStart: '2026-01-01',
  });
  await setupInstance(':memory:', options, fyo);
  const accounts = (await fyo.db.getAllRaw('Account', {
    fields: ['name', 'rootType', 'isGroup', 'accountType'],
  })) as Any[];
  expense = accounts.find((a) => a.rootType === 'Expense' && !Number(a.isGroup) && !a.accountType).name;
  cash = accounts.find((a) => a.accountType === 'Cash' && !Number(a.isGroup)).name;
  await write('create_party', { name: 'DL Customer', role: 'Customer' });
  await write('create_party', { name: 'DL Supplier', role: 'Supplier' });
  await write('create_location', { name: 'DL Store' });
  await write('create_item', {
    name: 'DL Service',
    for: 'Both',
    itemType: 'Service',
    incomeAccount: 'Sales',
    expenseAccount: 'Cost of Goods Sold',
    tax: null,
  });
  await write('create_item', {
    name: 'DL Consult',
    for: 'Both',
    itemType: 'Service',
    incomeAccount: 'Sales',
    expenseAccount: 'Cost of Goods Sold',
    tax: null,
  });
  await write('create_item', {
    name: 'DL Gear',
    for: 'Both',
    itemType: 'Product',
    incomeAccount: 'Sales',
    tax: null,
    trackItem: true,
  });
  await write('create_cost_center', { name: 'DL Regions', isGroup: true });
  await write('create_cost_center', { name: 'DL East', parent: 'DL Regions' });
  await write('create_cost_center', { name: 'DL West', parent: 'DL Regions' });
  await write('create_cost_center', { name: 'DL Default' });
  await write('create_cost_center', { name: 'DL Off' });
  await write('update_cost_center', { name: 'DL Off', disabled: true });
  await write('create_project', { name: 'DL Fit-out' });
  await write('create_project', { name: 'DL Done', status: 'closed' });
  await write('create_project', { name: 'DL Shelved' });
  await write('update_project', { name: 'DL Shelved', disabled: true });
  const opening = await write('create_draft_purchase_receipt', {
    party: 'DL Supplier',
    date: '2026-01-05',
    items: [{ item: 'DL Gear', quantity: 20, location: 'DL Store', rate: '10.00' }],
  });
  await post('PurchaseReceipt', opening.name);
  t.pass('ready');
});

test('a sales invoice line: shown, split in the posting, on the ledger row', async (t) => {
  const inv = await write('create_draft_sales_invoice', {
    party: 'DL Customer',
    date: '2026-02-03',
    items: [
      { item: 'DL Service', quantity: 2, rate: '100.00', tax: null, costCenter: 'DL East', project: 'DL Fit-out' },
      { item: 'DL Consult', quantity: 1, rate: '50.00', tax: null, costCenter: 'DL West' },
    ],
  });
  t.deepEqual(inv.items.map(dims), [
    ['DL East', 'DL Fit-out'],
    ['DL West', null],
  ], 'the result shows each line\'s');
  const approval = await post('SalesInvoice', inv.name);
  t.deepEqual(
    approval.posting.filter((r: Any) => r.account === 'Sales').map((r: Any) => [r.credit, ...dims(r)]),
    [
      ['200.00', 'DL East', 'DL Fit-out'],
      ['50.00', 'DL West', null],
    ],
    'the approval posts two Sales rows, by dimension'
  );
  t.ok(approval.posting.filter((r: Any) => r.account !== 'Sales').every((r: Any) => !r.costCenter && !r.project), 'the receivable row has none');
  t.deepEqual(
    (await ledger(inv.name)).map((r) => [r.account, r.costCenter, r.project || null]),
    [
      ['Sales', 'DL East', 'DL Fit-out'],
      ['Sales', 'DL West', null],
    ],
    'its ledger rows carry them'
  );
});

test("omitted or null: the item's default centre, shown in the result", async (t) => {
  for (const name of ['DL Service', 'DL Consult'])
    await (await fyo.doc.getDoc('Item', name, { skipDocumentCache: true })).setAndSync('defaultCostCenter', 'DL Default');
  const inv = await write('create_draft_sales_invoice', {
    party: 'DL Customer',
    date: '2026-02-04',
    items: [
      { item: 'DL Service', quantity: 1, rate: '10.00', tax: null },
      { item: 'DL Consult', quantity: 1, rate: '20.00', tax: null, costCenter: null },
    ],
  });
  t.deepEqual(
    inv.items.map((l: Any) => l.costCenter ?? null),
    ['DL Default', 'DL Default'],
    'omitted and null take the default (null cannot clear it)'
  );
  for (const name of ['DL Service', 'DL Consult'])
    await (await fyo.doc.getDoc('Item', name, { skipDocumentCache: true })).setAndSync('defaultCostCenter', null);
});

test('refusals on the line, the core\'s code in details.reason, nothing drafted', async (t) => {
  const before = await count('SalesInvoice');
  const line = (extra: Record<string, unknown>) => ({
    party: 'DL Customer',
    date: '2026-02-05',
    items: [
      { item: 'DL Service', quantity: 1, rate: '10.00', tax: null },
      { item: 'DL Consult', quantity: 1, rate: '10.00', tax: null, ...extra },
    ],
  });
  const cases: [Record<string, unknown>, string, string | undefined][] = [
    [{ costCenter: 'DL Regions' }, 'items[1].costCenter', 'COST_CENTER_GROUP'],
    [{ costCenter: 'DL Off' }, 'items[1].costCenter', 'COST_CENTER_DISABLED'],
    [{ project: 'DL Done' }, 'items[1].project', 'PROJECT_CLOSED'],
    [{ project: 'DL Shelved' }, 'items[1].project', 'PROJECT_DISABLED'],
    [{ costCenter: 'DL Nowhere' }, 'items[1].costCenter', undefined],
  ];
  for (const [extra, field, reason] of cases) {
    const err = await refused('create_draft_sales_invoice', line(extra));
    t.deepEqual(
      [err.code, err.details?.field, err.details?.reason],
      ['VALIDATION_ERROR', field, reason],
      `${JSON.stringify(extra)}: VALIDATION_ERROR on ${field}${reason ? `, ${reason}` : ''}`
    );
  }
  t.equal(await count('SalesInvoice'), before, 'nothing drafted');
  const bs = await refused('create_draft_journal_entry', {
    date: '2026-02-05',
    lines: [
      { account: expense, debit: '40.00', costCenter: 'DL East' },
      { account: cash, credit: '40.00', costCenter: 'DL East' },
    ],
  });
  t.deepEqual(
    [bs.code, bs.details?.field, bs.details?.reason],
    ['VALIDATION_ERROR', 'lines[1].costCenter', 'DIMENSION_ON_BALANCE_SHEET'],
    'a cash journal line: DIMENSION_ON_BALANCE_SHEET on lines[1].costCenter'
  );
  const group = await refused('create_draft_journal_entry', {
    date: '2026-02-05',
    lines: [
      { account: expense, debit: '40.00', costCenter: 'DL Regions' },
      { account: cash, credit: '40.00' },
    ],
  });
  t.deepEqual([group.details?.field, group.details?.reason], ['lines[0].costCenter', 'COST_CENTER_GROUP'], 'a journal line on a group');
  const onlyProject = await refused('create_draft_journal_entry', {
    date: '2026-02-05',
    lines: [
      { account: expense, debit: '40.00' },
      { account: cash, credit: '40.00', project: 'DL Fit-out' },
    ],
  });
  t.deepEqual(
    [onlyProject.details?.field, onlyProject.details?.reason],
    ['lines[1].project', 'DIMENSION_ON_BALANCE_SHEET'],
    'a project alone on the cash line: on lines[1].project'
  );
  const shp = await refused('create_draft_shipment', {
    party: 'DL Customer',
    date: '2026-02-05',
    items: [{ item: 'DL Gear', quantity: 1, location: 'DL Store', costCenter: 'DL Regions' }],
  });
  t.deepEqual(
    [shp.code, shp.details?.field, shp.details?.reason],
    ['VALIDATION_ERROR', 'items[0].costCenter', 'COST_CENTER_GROUP'],
    'a stock line on a group: on items[0].costCenter'
  );
  // lead r116 (core2 r75): the core names the line; without one (a delete) no field.
  const at = toAgentToolError(
    new DimensionError('COST_CENTER_GROUP', 'JournalEntry JV-1, line 2 (X): cost centre G is a group', {
      table: 'accounts',
      line: 1,
      field: 'costCenter',
    })
  );
  t.deepEqual(
    [at.code, at.details?.reason, at.details?.field],
    ['VALIDATION_ERROR', 'COST_CENTER_GROUP', 'lines[1].costCenter'],
    "the core's refusal: VALIDATION_ERROR on the line it names (a journal's as its tools name it, lines)"
  );
  const inUse = toAgentToolError(new DimensionError('DIMENSION_IN_USE', 'Cost centre X is in use'));
  t.deepEqual([inUse.details?.reason, inUse.details?.field], ['DIMENSION_IN_USE', undefined], 'one naming no line: no field');
});

test('a journal entry, a shipment, a stock movement and a purchase order take them', async (t) => {
  const je = await write('create_draft_journal_entry', {
    date: '2026-02-06',
    lines: [
      { account: expense, debit: '40.00', costCenter: 'DL East', project: 'DL Fit-out' },
      { account: cash, credit: '40.00' },
    ],
  });
  t.deepEqual(je.accounts.map(dims), [
    ['DL East', 'DL Fit-out'],
    [null, null],
  ], 'the journal entry\'s lines');
  const shp = await write('create_draft_shipment', {
    party: 'DL Customer',
    date: '2026-02-07',
    items: [{ item: 'DL Gear', quantity: 2, location: 'DL Store', costCenter: 'DL West' }],
  });
  t.deepEqual(shp.items.map(dims), [['DL West', null]], "the shipment's line");
  const a = await post('Shipment', shp.name);
  const split = a.posting.filter((r: Any) => r.costCenter);
  t.deepEqual(split.map((r: Any) => [r.debit, r.costCenter]), [['20.00', 'DL West']], 'its cost of sales row carries it (Dr 20.00)');
  t.ok(a.posting.filter((r: Any) => !r.costCenter).length >= 1, 'the stock row has none');
  const iss = await write('create_draft_stock_movement', {
    movementType: 'MaterialIssue',
    date: '2026-02-08',
    items: [{ item: 'DL Gear', quantity: 1, fromLocation: 'DL Store', costCenter: 'DL East' }],
  });
  t.deepEqual(iss.items.map(dims), [['DL East', null]], "a material issue's line");
  const po = await write('create_draft_purchase_order', {
    party: 'DL Supplier',
    date: '2026-02-09',
    items: [{ item: 'DL Service', quantity: 3, rate: '15.00', tax: null, costCenter: 'DL East', project: 'DL Fit-out' }],
  });
  t.deepEqual(po.lines.map(dims), [['DL East', 'DL Fit-out']], "a purchase order's line");
  const bad = await refused('create_draft_purchase_order', {
    party: 'DL Supplier',
    date: '2026-02-09',
    items: [{ item: 'DL Service', quantity: 3, rate: '15.00', tax: null, project: 'DL Done' }],
  });
  t.deepEqual([bad.details?.field, bad.details?.reason], ['items[0].project', 'PROJECT_CLOSED'], 'an order line on a closed project');
});

test('update tools take them too', async (t) => {
  const inv = await write('create_draft_purchase_invoice', {
    party: 'DL Supplier',
    date: '2026-02-10',
    items: [{ item: 'DL Service', quantity: 1, rate: '30.00', tax: null }],
  });
  const upd = await write('update_draft_invoice', {
    schemaName: 'PurchaseInvoice',
    name: inv.name,
    party: 'DL Supplier',
    date: '2026-02-10',
    items: [{ item: 'DL Service', quantity: 1, rate: '30.00', tax: null, costCenter: 'DL West', project: 'DL Fit-out' }],
  });
  t.deepEqual(upd.items.map(dims), [['DL West', 'DL Fit-out']], 'update_draft_invoice');
  const shp = await write('create_draft_shipment', {
    party: 'DL Customer',
    date: '2026-02-11',
    items: [{ item: 'DL Gear', quantity: 1, location: 'DL Store' }],
  });
  // verifier-2 r90: an order updated with dimensions (the core's rule read
  // its `submitted`, a column orders don't have: a database error).
  for (const [side, party] of [
    ['purchase', 'DL Supplier'],
    ['sales', 'DL Customer'],
  ] as const) {
    const o = await write(`create_draft_${side}_order`, {
      party,
      date: '2026-02-10',
      items: [{ item: 'DL Service', quantity: 1, rate: '10.00', tax: null, costCenter: 'DL East' }],
    });
    const line = (extra: Record<string, unknown>) => ({
      name: o.name,
      party,
      date: '2026-02-10',
      items: [{ item: 'DL Service', quantity: 1, rate: '10.00', tax: null, ...extra }],
    });
    const ok = await write('update_draft_order', line({ costCenter: 'DL West', project: 'DL Fit-out' }));
    t.deepEqual(ok.lines.map(dims), [['DL West', 'DL Fit-out']], `update_draft_order, a ${side} order: a valid centre and project`);
    const closed = await refused('update_draft_order', line({ project: 'DL Done' }));
    t.deepEqual(
      [closed.code, closed.details?.field, closed.details?.reason],
      ['VALIDATION_ERROR', 'items[0].project', 'PROJECT_CLOSED'],
      `update_draft_order, a ${side} order: a closed project refused on items[0].project`
    );
  }
  const st = await write('update_draft_stock_document', {
    schemaName: 'Shipment',
    name: shp.name,
    party: 'DL Customer',
    date: '2026-02-11',
    items: [{ item: 'DL Gear', quantity: 1, location: 'DL Store', costCenter: 'DL East' }],
  });
  t.deepEqual(st.items.map(dims), [['DL East', null]], 'update_draft_stock_document');
});

test('at the request: a centre disabled after the draft was saved is refused, single and batch', async (t) => {
  await write('create_cost_center', { name: 'DL Closing' });
  const je = await write('create_draft_journal_entry', {
    date: '2026-02-12',
    lines: [
      { account: expense, debit: '25.00', costCenter: 'DL Closing' },
      { account: cash, credit: '25.00' },
    ],
  });
  await write('update_cost_center', { name: 'DL Closing', disabled: true });
  const before = await count('AgentApproval');
  const one = await refused('request_approval', { schemaName: 'JournalEntry', name: je.name });
  t.deepEqual(
    [one.code, one.details?.field, one.details?.coreCode, one.details?.line],
    ['BUSINESS_RULE_VIOLATION', 'name', 'COST_CENTER_DISABLED', 'lines[0].costCenter'],
    'request_approval: BUSINESS_RULE_VIOLATION on name, the core\'s code, and the line'
  );
  t.ok(/can't post as it stands/.test(one.message) && /No approval was requested/.test(one.message), 'in words');
  const batch = await refused('request_batch_approval', {
    documents: [{ schemaName: 'JournalEntry', name: je.name }],
  });
  const issue = (batch.details?.issues as Any[])?.[0];
  t.deepEqual(
    [batch.code, issue?.field, issue?.coreCode, issue?.line],
    ['BUSINESS_RULE_VIOLATION', 'documents[0].name', 'COST_CENTER_DISABLED', 'lines[0].costCenter'],
    'request_batch_approval: on documents[0].name, with the line'
  );
  t.equal(await count('AgentApproval'), before, 'nothing requested');
});

closeTestFyo(fyo, __filename);
