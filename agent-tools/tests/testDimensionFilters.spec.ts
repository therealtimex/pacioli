/**
 * Pacioli (#42 P4 step 4, lead r120): the reports by cost centre and
 * project, the dimensions view, the UI's drafts' line fields, and the words.
 *
 * - get_profit_and_loss / get_general_ledger take costCenter and project
 *   (null: unassigned; a group takes its descendants) and groupBy. The GL
 *   by a centre equals that centre's P&L column, account by account, and
 *   the columns add up to the total.
 * - The views take the same, `unassigned=` for null; /api/view/dimensions
 *   gives ui-dev's flat shape.
 * - The UI's drafts (server/routes/uiDrafts.ts uiDraftInput, then the tool
 *   the route calls) take a line's costCenter / project, refused on the
 *   line's own field.
 * - submit_document's refusal names a journal entry's line `lines[…]`.
 * - create_item says why an account an item never posts to is required.
 *
 * A synthetic US company; all names and figures are made up (rule 9).
 */
import { resolveSetupWizardOptions } from 'server/core';
import { uiDraftInput } from 'server/routes/uiDrafts';
import setupInstance from 'setup/setupInstance';
import test from 'tape';
import { closeTestFyo, getTestFyo } from 'tests/helpers';
import { decideApproval } from '../approvals';
import { AgentToolError } from '../errors';
import { invokeAgentTool } from '../invoke';
import { approvalsPostingGate } from '../postingGate';
import { ViewRoute, handleViewRequest } from '../viewHttp';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;
const APPROVER_TOKEN = 'test-approver-token-dimension-filters-01';
const HUMAN = { approverId: 'human-1', approverKind: 'human' as const, reason: 'checked' };
const fyo = getTestFyo({ postingGate: approvalsPostingGate });
let seq = 0;
const read = async (tool: string, input: Record<string, unknown> = {}) =>
  (await invokeAgentTool(fyo, tool, input)).result as Any;
const write = (tool: string, input: Record<string, unknown>) =>
  read(tool, {
    idempotencyKey: `dim-filters-${tool}-${++seq}`,
    agentId: 'dim-filters-agent',
    reason: 'dimension filters test',
    ...input,
  });
const refusedBy = async (fn: () => Promise<unknown>) => {
  try {
    await fn();
  } catch (err) {
    if (err instanceof AgentToolError) return err;
    throw err;
  }
  throw new Error('not refused');
};
const refused = (tool: string, input: Record<string, unknown>) => refusedBy(() => write(tool, input));
async function post(schemaName: string, name: string) {
  const req = await write('request_approval', { schemaName, name });
  await decideApproval(fyo, req.approval.id, { decision: 'approve', ...HUMAN }, APPROVER_TOKEN);
  await write('submit_document', { schemaName, name });
}
const view = async (route: ViewRoute, query: Record<string, string> = {}) =>
  (await handleViewRequest(
    { method: 'GET', route, params: {}, query, headers: { authorization: `Bearer ${APPROVER_TOKEN}` } },
    { getFyo: () => fyo }
  )) as { status: number; payload: Any };
const RANGE = { fromDate: '2026-02-01', toDate: '2026-02-28' };
let expense = '';
let cash = '';

test('setup: a US company; centres, a project; invoices and a journal entry posted in February', async (t) => {
  process.env.PACIOLI_APPROVER_TOKEN = APPROVER_TOKEN;
  delete process.env.PACIOLI_AGENT_TOOL_TOKEN;
  const options = await resolveSetupWizardOptions(fyo, {
    country: 'United States',
    companyName: 'Dimension Filters Co',
    fiscalYearStart: '2026-01-01',
  });
  await setupInstance(':memory:', options, fyo);
  const accounts = (await fyo.db.getAllRaw('Account', {
    fields: ['name', 'rootType', 'isGroup', 'accountType'],
  })) as Any[];
  expense = accounts.find((a) => a.rootType === 'Expense' && !Number(a.isGroup) && !a.accountType).name;
  cash = accounts.find((a) => a.accountType === 'Cash' && !Number(a.isGroup)).name;
  await write('create_party', { name: 'DF Customer', role: 'Customer' });
  await write('create_item', {
    name: 'DF Service',
    for: 'Both',
    itemType: 'Service',
    incomeAccount: 'Sales',
    expenseAccount: 'Cost of Goods Sold',
    tax: null,
  });
  await write('create_cost_center', { name: 'DF Regions', isGroup: true });
  await write('create_cost_center', { name: 'DF East', parent: 'DF Regions' });
  await write('create_cost_center', { name: 'DF West', parent: 'DF Regions' });
  await write('create_project', { name: 'DF Fit-out' });
  for (const [rate, dims] of [
    ['200.00', { costCenter: 'DF East', project: 'DF Fit-out' }],
    ['100.00', { costCenter: 'DF West' }],
    ['50.00', {}],
  ] as const) {
    const inv = await write('create_draft_sales_invoice', {
      party: 'DF Customer',
      date: '2026-02-10',
      items: [{ item: 'DF Service', quantity: 1, rate, tax: null, ...dims }],
    });
    await post('SalesInvoice', inv.name);
  }
  const je = await write('create_draft_journal_entry', {
    date: '2026-02-12',
    lines: [
      { account: expense, debit: '40.00', costCenter: 'DF East' },
      { account: cash, credit: '40.00' },
    ],
  });
  await post('JournalEntry', je.name);
  t.pass('ready');
});

const salesOf = (pl: Any) => pl.income.accounts.find((a: Any) => a.account === 'Sales')?.total ?? '0.00';
const expenseOf = (pl: Any) => pl.expense.accounts.find((a: Any) => a.account === expense)?.total ?? '0.00';

test('get_profit_and_loss: by a centre, a group (its descendants), unassigned, a project', async (t) => {
  const pl = (args: Record<string, unknown>) => read('get_profit_and_loss', { ...RANGE, periodicity: 'yearly', ...args });
  const east = await pl({ costCenter: 'DF East' });
  t.deepEqual([salesOf(east), expenseOf(east), east.filters], ['200.00', '40.00', { costCenter: 'DF East', project: null }], 'DF East');
  t.equal(salesOf(await pl({ costCenter: 'DF Regions' })), '300.00', 'the group DF Regions: East and West');
  const none = await pl({ costCenter: null });
  t.deepEqual([salesOf(none), none.filters.costCenter], ['50.00', 'unassigned'], 'null: the rows with no centre');
  t.equal(salesOf(await pl({ project: 'DF Fit-out' })), '200.00', 'a project');
  t.equal(salesOf(await pl({})), '350.00', 'no filter: all of it');
  const unknown = await refusedBy(() => pl({ costCenter: 'DF Nowhere' }));
  t.deepEqual([unknown.code, unknown.details?.field], ['NOT_FOUND', 'costCenter'], 'an unknown centre: NOT_FOUND');
});

test('groupBy: a column per centre, then Unassigned; the columns add up; the GL by a centre equals its column', async (t) => {
  const g = await read('get_profit_and_loss', { ...RANGE, groupBy: 'costCenter' });
  t.deepEqual(
    g.columns.map((c: Any) => [c.key, c.label]),
    [
      ['DF East', 'DF East'],
      ['DF West', 'DF West'],
      [null, 'Unassigned'],
    ],
    'the columns'
  );
  const sales = g.income.accounts.find((a: Any) => a.account === 'Sales');
  t.deepEqual([sales.amounts, sales.total], [['200.00', '100.00', '50.00'], '350.00'], 'Sales by column, and the total');
  let adds = true;
  for (const a of [...g.income.accounts, ...g.expense.accounts]) {
    const sum = a.amounts.reduce((x: number, v: string) => x + Number(v), 0);
    if (Math.abs(sum - Number(a.total)) > 1e-9) adds = false;
  }
  t.ok(adds, 'every account: the columns add up to its total');
  // The GL by each column's centre (null for Unassigned), account by account.
  let matches = 0;
  const off: string[] = [];
  for (const [i, c] of g.columns.entries()) {
    for (const [section, list] of [
      ['income', g.income.accounts],
      ['expense', g.expense.accounts],
    ] as const) {
      for (const a of list as Any[]) {
        if (a.isGroup) continue;
        const gl = await read('get_general_ledger', { ...RANGE, account: a.account, costCenter: c.key });
        const net = Number(gl.totals.credit) - Number(gl.totals.debit);
        const value = section === 'income' ? net : -net;
        if (Math.abs(value - Number(a.amounts[i])) > 1e-9) off.push(`${c.label} ${a.account}`);
        else matches++;
      }
    }
  }
  t.deepEqual(off, [], `the GL by each centre equals its P&L column, account by account (${matches} checked)`);
  const bad = await refusedBy(() => read('get_profit_and_loss', { ...RANGE, groupBy: 'costCenter', periodicity: 'monthly' }));
  t.deepEqual([bad.code, bad.details?.field], ['VALIDATION_ERROR', 'groupBy'], 'groupBy with periodicity: refused on groupBy');
  const csv = await read('get_profit_and_loss', { ...RANGE, groupBy: 'project', format: 'csv' });
  t.ok(csv.csv.split('\n')[0].endsWith('DF Fit-out,Unassigned,total'), 'csv: a column per project, Unassigned, total');
});

test('get_general_ledger: lines carry their dimensions; groupBy adds byDimension', async (t) => {
  const gl = await read('get_general_ledger', { ...RANGE, account: 'Sales', groupBy: 'costCenter' });
  t.deepEqual(
    gl.lines.map((l: Any) => [l.credit, l.costCenter ?? null, l.project ?? null]),
    [
      ['200.00', 'DF East', 'DF Fit-out'],
      ['100.00', 'DF West', null],
      ['50.00', null, null],
    ],
    'each line its centre and project'
  );
  t.deepEqual(
    gl.byDimension.map((d: Any) => [d.key, d.label, d.credit, d.balance]),
    [
      ['DF East', 'DF East', '200.00', '-200.00'],
      ['DF West', 'DF West', '100.00', '-100.00'],
      [null, 'Unassigned', '50.00', '-50.00'],
    ],
    'byDimension: per centre, then Unassigned'
  );
  const east = await read('get_general_ledger', { ...RANGE, costCenter: 'DF East' });
  t.deepEqual(
    [east.count, east.filters.costCenter, east.totals],
    [2, 'DF East', { debit: '40.00', credit: '200.00' }],
    'filtered by DF East: its two rows (Sales and the expense)'
  );
});

test('the views: the same filters, unassigned=, groupBy; /api/view/dimensions', async (t) => {
  const pl = await view('profit-and-loss', { from: '2026-02-01', to: '2026-02-28', periodicity: 'yearly', unassigned: 'costCenter' });
  t.deepEqual([pl.status, salesOf(pl.payload.profitAndLoss)], [200, '50.00'], 'P&L view, unassigned=costCenter');
  const grouped = await view('profit-and-loss', { from: '2026-02-01', to: '2026-02-28', groupBy: 'costCenter' });
  t.equal(grouped.payload.profitAndLoss.columns.length, 3, 'P&L view, groupBy');
  const gl = await view('general-ledger', { from: '2026-02-01', to: '2026-02-28', account: 'Sales', costCenter: 'DF West' });
  t.deepEqual([gl.status, gl.payload.generalLedger.count], [200, 1], 'GL view, costCenter');
  const both = await view('general-ledger', { from: '2026-02-01', to: '2026-02-28', costCenter: 'DF West', unassigned: 'costCenter' });
  t.deepEqual([both.status, both.payload.code], [400, 'VALIDATION_ERROR'], 'unassigned and a name of the same: refused');
  const dims = await view('dimensions');
  t.deepEqual(
    [dims.status, dims.payload.costCenters, dims.payload.projects],
    [
      200,
      [
        { name: 'DF Regions', parentCostCenter: null, isGroup: true, disabled: false },
        { name: 'DF East', parentCostCenter: 'DF Regions', isGroup: false, disabled: false },
        { name: 'DF West', parentCostCenter: 'DF Regions', isGroup: false, disabled: false },
      ],
      [{ name: 'DF Fit-out', party: null, status: 'open', disabled: false }],
    ],
    "/api/view/dimensions: ui-dev's flat shape, a group before its children"
  );
});

test("the UI's drafts: a line's centre and project, refused on the line's field", async (t) => {
  const body = (extra: Record<string, unknown>) => ({
    draftedBy: 'Person One',
    idempotencyKey: `ui-dim-${++seq}-key`,
    date: '2026-02-20',
    lines: [
      { account: expense, debit: '15.00', ...extra },
      { account: cash, credit: '15.00' },
    ],
  });
  const ok = uiDraftInput(body({ costCenter: 'DF West', project: 'DF Fit-out' }));
  const made = (await invokeAgentTool(fyo, 'create_draft_journal_entry', ok.input)).result as Any;
  t.deepEqual(
    made.accounts.map((l: Any) => [l.costCenter ?? null, l.project ?? null]),
    [
      ['DF West', 'DF Fit-out'],
      [null, null],
    ],
    "the UI's journal draft takes them"
  );
  const group = await refusedBy(() =>
    invokeAgentTool(fyo, 'create_draft_journal_entry', uiDraftInput(body({ costCenter: 'DF Regions' })).input)
  );
  t.deepEqual(
    [group.code, group.details?.field, group.details?.reason],
    ['VALIDATION_ERROR', 'lines[0].costCenter', 'COST_CENTER_GROUP'],
    'a group centre: refused on lines[0].costCenter'
  );
  const inv = uiDraftInput({
    draftedBy: 'Person One',
    idempotencyKey: `ui-dim-${++seq}-inv`,
    party: 'DF Customer',
    date: '2026-02-20',
    items: [{ item: 'DF Service', quantity: 1, rate: '5.00', tax: null, costCenter: 'DF East' }],
  });
  const invMade = (await invokeAgentTool(fyo, 'create_draft_sales_invoice', inv.input)).result as Any;
  t.equal(invMade.items[0].costCenter, 'DF East', "the UI's sales invoice draft takes one");
});

test("submit_document's refusal names a journal line lines[…] (verifier-2 r91 note)", async (t) => {
  await write('create_cost_center', { name: 'DF Closing' });
  const je = await write('create_draft_journal_entry', {
    date: '2026-02-21',
    lines: [
      { account: expense, debit: '9.00', costCenter: 'DF Closing' },
      { account: cash, credit: '9.00' },
    ],
  });
  const req = await write('request_approval', { schemaName: 'JournalEntry', name: je.name });
  await decideApproval(fyo, req.approval.id, { decision: 'approve', ...HUMAN }, APPROVER_TOKEN);
  await write('update_cost_center', { name: 'DF Closing', disabled: true });
  const err = await refused('submit_document', { schemaName: 'JournalEntry', name: je.name });
  t.deepEqual(
    [err.code, err.details?.field, err.details?.reason],
    ['VALIDATION_ERROR', 'lines[0].costCenter', 'COST_CENTER_DISABLED'],
    'submit: on lines[0].costCenter, as the save and request paths'
  );
});

test('create_item: why an account it never posts to is required', async (t) => {
  const sales = await refused('create_item', { name: 'DF Sold Only', for: 'Sales', itemType: 'Service', incomeAccount: 'Sales', tax: null });
  const issue = (e: AgentToolError, f: string) =>
    ((e.details?.issues as Any[]) ?? []).find((i: Any) => i.field === f)?.message ?? '';
  t.ok(
    /never posted to/.test(issue(sales, 'expenseAccount')) && /632/.test(issue(sales, 'expenseAccount')),
    "a Sales-only item: expenseAccount, never posted to, your chart's cost-of-goods account (e.g. 632)"
  );
  const bought = await refused('create_item', {
    name: 'DF Bought Only',
    for: 'Purchases',
    itemType: 'Service',
    expenseAccount: 'Cost of Goods Sold',
    tax: null,
  });
  t.ok(
    /never posted to/.test(issue(bought, 'incomeAccount')) && /5111/.test(issue(bought, 'incomeAccount')),
    "a Purchases-only item: incomeAccount, never posted to, your chart's sales account (e.g. 5111)"
  );
  const both = await refused('create_item', { name: 'DF Both', for: 'Both', itemType: 'Service', tax: null, expenseAccount: 'Cost of Goods Sold' });
  t.ok(/credited when it is sold/.test(issue(both, 'incomeAccount')), 'an item sold and bought: the plain reason');
});

test('one item on two centres: two lines (lead r122, the r120b rule lifted); the same centre twice refused', async (t) => {
  await write('create_party', { name: 'DF Supplier', role: 'Supplier' });
  for (const [tool, party] of [
    ['create_draft_sales_invoice', 'DF Customer'],
    ['create_draft_purchase_invoice', 'DF Supplier'],
  ] as const) {
    const two = await write(tool, {
      party,
      date: '2026-02-22',
      items: [
        { item: 'DF Service', quantity: 2, rate: '10.00', tax: null, costCenter: 'DF East' },
        { item: 'DF Service', quantity: 1, rate: '10.00', tax: null, costCenter: 'DF West' },
      ],
    });
    t.deepEqual(
      two.items.map((l: Any) => [l.item, l.costCenter]),
      [
        ['DF Service', 'DF East'],
        ['DF Service', 'DF West'],
      ],
      `${tool}: drafted, a line per centre`
    );
    const err = await refused(tool, {
      party,
      date: '2026-02-22',
      items: [
        { item: 'DF Service', quantity: 2, rate: '10.00', tax: null, costCenter: 'DF East' },
        { item: 'DF Service', quantity: 1, rate: '10.00', tax: null, costCenter: 'DF East' },
      ],
    });
    const issue = ((err.details?.issues as Any[]) ?? []).find((i: Any) => i.field === 'items[1].item')?.message ?? '';
    t.ok(
      /combine the lines/.test(issue) && /Lines of one item may differ by cost centre or project/.test(issue) && !/journal entry/.test(issue),
      `${tool}: the same centre twice refused on items[1].item, without the old workaround`
    );
  }
});

test("a refusal of a draft not yet saved doesn't name fyo's temporary name (lead r120b item 7)", async (t) => {
  const err = await refused('create_draft_sales_invoice', {
    party: 'DF Customer',
    date: '2026-02-22',
    items: [{ item: 'DF Service', quantity: 1, rate: '10.00', tax: null, costCenter: 'DF Regions' }],
  });
  t.deepEqual([err.details?.field, err.details?.reason], ['items[0].costCenter', 'COST_CENTER_GROUP'], 'on the line');
  t.ok(/^line 1 \(DF Service\): cost centre DF Regions is a group/.test(err.message) && !/ New /.test(err.message), `in words: "${err.message}"`);
});

closeTestFyo(fyo, __filename);
