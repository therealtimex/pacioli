/**
 * Task set3 (Product/UX's settings audit §2, §3.4): `GET /api/view/settings`,
 * the choices the agent sets, in one read for Settings' read-only rows.
 *
 * - Before set3 the route doesn't exist: the owner couldn't read part
 *   payments, terms, pricing, numbering, tills, stock, the accounts the
 *   core posts to, payroll mappings, the named approvers and the lock in one
 *   place (the first test fails on the base).
 * - Each value is what the agent tool set, read back.
 * - Stock is null while it is off; its valuation is fixed once stock posts.
 * - The owner and a named approver read it; a viewer and the agent key are
 *   refused. Nothing is written by reading it.
 */
import { resolveSetupWizardOptions } from 'server/core';
import { makeCredential, revokeCredential } from 'server/credentials';
import { runInCompany } from '../companyContext';
import setupInstance from 'setup/setupInstance';
import test from 'tape';
import { getTestFyo } from 'tests/helpers';
import { ModelNameEnum } from 'models/types';
import { setPeriodLock } from 'models/closing/periodLock';
import { decideApproval } from '../approvals';
import { invokeAgentTool } from '../invoke';
import { approvalsPostingGate } from '../postingGate';
import { handleViewRequest, ViewRoute } from '../viewHttp';

const APPROVER_TOKEN = 'test-approver-token-settings-view-0001';
const AGENT_TOKEN = 'test-agent-token-settings-view-00001';
const fyo = getTestFyo({ postingGate: approvalsPostingGate });

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;
let seq = 0;
const who = { agentId: 'settings-view-agent', reason: 'settings view test' };
const read = async (tool: string, input: Record<string, unknown> = {}) =>
  (await invokeAgentTool(fyo, tool, input)).result as Any;
const write = (tool: string, input: Record<string, unknown>) =>
  read(tool, {
    idempotencyKey: `settings-view-${tool}-${++seq}`,
    ...who,
    ...input,
  });
const ctx = {
  id: 'main',
  fyo: () => fyo,
  approverToken: () => APPROVER_TOKEN,
  agentToken: () => AGENT_TOKEN,
};
async function view(token = APPROVER_TOKEN): Promise<Any> {
  return runInCompany(ctx, () =>
    handleViewRequest(
      {
        method: 'GET',
        // A missing route must fail at runtime on the base, too.
        route: 'settings' as ViewRoute,
        query: {},
        headers: { authorization: `Bearer ${token}` },
      },
      { getFyo: () => fyo }
    )
  );
}
const sv = async () => {
  const out = await view();
  if (out.status !== 200) throw new Error(JSON.stringify(out.payload));
  return out.payload.settingsView;
};
async function leaf(filters: Record<string, unknown>): Promise<string> {
  const rows = (await fyo.db.getAllRaw('Account', {
    fields: ['name'],
    filters: { isGroup: false, ...filters },
    orderBy: 'name',
    order: 'asc',
  })) as { name: string }[];
  return rows[0].name;
}
const counts = async () => [
  await fyo.db.count(ModelNameEnum.AuditRecord),
  await fyo.db.count('ApproverAction'),
];

test('setup: a US company', async (t) => {
  process.env.PACIOLI_APPROVER_TOKEN = APPROVER_TOKEN;
  delete process.env.PACIOLI_AGENT_TOOL_TOKEN;
  const options = await resolveSetupWizardOptions(fyo, {
    country: 'United States',
    companyName: 'Settings View Co',
    fiscalYearStart: '2026-01-01',
  });
  await setupInstance(':memory:', options, fyo);
  t.ok(fyo.singles.AccountingSettings, 'set up');
});

test('the view: what a new company has, in one read', async (t) => {
  const out = await view();
  t.equal(
    out.status,
    200,
    `the owner reads it (${JSON.stringify(out.payload).slice(0, 200)})`
  );
  if (out.status !== 200) return;
  const v = out.payload.settingsView;
  t.deepEqual(
    Object.keys(v).sort(),
    ['accounts', 'agentKey', 'approvals', 'payroll', 'selling', 'stock'],
    'the six parts'
  );
  t.equal(v.selling.partialPayments, false, 'part payments off');
  t.deepEqual(
    v.selling.paymentTerms,
    { salesDays: null, purchaseDays: null },
    'no default terms'
  );
  t.equal(
    v.selling.numbering[0].schemaName,
    'SalesInvoice',
    'sales invoices first, even before the first'
  );
  t.ok(
    /\d$/.test(v.selling.numbering[0].nextName),
    `its next name (${v.selling.numbering[0].nextName})`
  );
  t.equal(
    v.selling.numbering.length,
    1,
    'only sales invoices while nothing else is numbered'
  );
  t.equal(v.selling.tills, 0, 'no till');
  t.deepEqual(v.payroll, { mappings: [] }, 'no payroll mapping');
  t.deepEqual(
    v.approvals,
    { ownerApproverName: null, namedApprovers: 0, lockDate: null },
    'only the owner; not closed'
  );
});

test('part payments, terms, pricing and the accounts, as the agent set them', async (t) => {
  const gain = await leaf({ rootType: 'Income' });
  const loss = await leaf({ rootType: 'Expense' });
  const discount = await leaf({ rootType: 'Expense', name: ['!=', loss] });
  await write('update_accounting_settings', {
    enablePartialPayment: true,
    salesPaymentTermDays: 30,
    purchasePaymentTermDays: 45,
    enablePricingRule: true,
    enableCouponCode: false,
    enableDiscounting: true,
    discountAccount: discount,
    exchangeGainAccount: gain,
    exchangeLossAccount: loss,
  });
  const v = await sv();
  t.equal(v.selling.partialPayments, true, 'part payments on');
  t.deepEqual(
    v.selling.paymentTerms,
    { salesDays: 30, purchaseDays: 45 },
    'terms'
  );
  t.deepEqual(
    v.selling.pricing,
    {
      pricingRules: true,
      coupons: false,
      discounting: true,
      discountAccount: discount,
    },
    'the pricing switches and the discount account'
  );
  t.deepEqual(
    [v.accounts.exchangeGain, v.accounts.exchangeLoss, v.accounts.discount],
    [gain, loss, discount],
    'the accounts the core posts to, by their stored names'
  );
  t.equal(
    v.accounts.writeOff,
    (fyo.singles.AccountingSettings!.writeOffAccount as string) || null,
    'the write-off account as stored'
  );
  t.equal(
    v.accounts.roundOff,
    (fyo.singles.AccountingSettings!.roundOffAccount as string) || null,
    'the round-off account as stored'
  );
  await write('update_accounting_settings', {
    salesPaymentTermDays: 0,
    purchasePaymentTermDays: null,
  });
  t.deepEqual(
    (await sv()).selling.paymentTerms,
    { salesDays: null, purchaseDays: null },
    '0 and null both read as none'
  );
});

test('numbering: a series the agent set, with its next name; a used type is listed', async (t) => {
  await write('set_number_series', {
    schemaName: 'SalesInvoice',
    prefix: 'SV-2026-',
    nextNumber: 1015,
    setAsDefault: true,
  });
  await write('set_number_series', {
    schemaName: 'JournalEntry',
    prefix: 'GJ-',
    nextNumber: 7,
    setAsDefault: true,
  });
  let v = await sv();
  t.deepEqual(
    v.selling.numbering[0],
    {
      schemaName: 'SalesInvoice',
      prefix: 'SV-2026-',
      nextName: 'SV-2026-1015',
    },
    'sales invoices: the series and the next name'
  );
  t.notOk(
    v.selling.numbering.some((n: Any) => n.schemaName === 'JournalEntry'),
    'a series set but never used: not listed'
  );
  const cash = await leaf({ accountType: 'Cash' });
  const exp = await leaf({ rootType: 'Expense' });
  await write('create_draft_journal_entry', {
    date: '2026-03-01',
    lines: [
      { account: exp, debit: '1.00' },
      { account: cash, credit: '1.00' },
    ],
  });
  v = await sv();
  t.deepEqual(
    v.selling.numbering.find((n: Any) => n.schemaName === 'JournalEntry'),
    { schemaName: 'JournalEntry', prefix: 'GJ-', nextName: 'GJ-0008' },
    'once used: listed, with the next name'
  );
  // A number issued whose draft was discarded since: the series is in use.
  const pinv = (
    await read('get_number_series', { schemaName: 'PurchaseInvoice' })
  ).documentTypes[0].defaultPrefix as string;
  t.notOk(
    v.selling.numbering.some((n: Any) => n.schemaName === 'PurchaseInvoice'),
    'purchase invoices: none yet, not listed'
  );
  await fyo.db.update('NumberSeries', { name: pinv, current: 3 });
  v = await sv();
  t.deepEqual(
    v.selling.numbering.map((n: Any) => n.schemaName),
    ['SalesInvoice', 'PurchaseInvoice', 'JournalEntry'],
    'a number issued, no document left: listed, in the core’s order'
  );
});

test('stock: null while off; the valuation, fixed once stock posts', async (t) => {
  await fyo.singles.AccountingSettings!.setAndSync('enableInventory', false);
  t.equal((await sv()).stock, null, 'stock off: null');
  await fyo.singles.AccountingSettings!.setAndSync('enableInventory', true);
  // Verifier S4-3 (p1-v1, task set3 P3b): a blank valuation reads FIFO, as
  // the agent's get_inventory_settings says.
  await fyo.singles.InventorySettings!.setAndSync('valuationMethod', '');
  t.deepEqual(
    [
      (await sv()).stock.valuationMethod,
      (await read('get_inventory_settings')).valuationMethod,
    ],
    ['FIFO', 'FIFO'],
    'blank: FIFO, the same default as the agent’s read'
  );
  await write('update_inventory_settings', {
    valuationMethod: 'MovingAverage',
  });
  await write('create_location', { name: 'Back Store' });
  await write('update_inventory_settings', { defaultLocation: 'Back Store' });
  let v = await sv();
  const inv = await read('get_inventory_settings');
  t.deepEqual(
    v.stock,
    {
      valuationMethod: 'MovingAverage',
      fixed: false,
      defaultLocation: 'Back Store',
      stockInHand: inv.stockInHand,
      stockReceivedButNotBilled: inv.stockReceivedButNotBilled,
      costOfGoodsSold: inv.costOfGoodsSold,
    },
    'as the agent set it; not fixed before stock posts'
  );
  await write('create_item', {
    name: 'Valve',
    for: 'Both',
    itemType: 'Product',
    incomeAccount: await leaf({ rootType: 'Income' }),
    tax: null,
    trackItem: true,
  });
  const mr = await write('create_draft_stock_movement', {
    movementType: 'MaterialReceipt',
    date: '2026-03-06',
    items: [
      { item: 'Valve', quantity: 3, toLocation: 'Back Store', rate: '25.00' },
    ],
  });
  const req = await write('request_approval', {
    schemaName: 'StockMovement',
    name: mr.name,
  });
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
  await write('submit_document', {
    schemaName: 'StockMovement',
    name: mr.name,
  });
  v = await sv();
  t.equal(v.stock.fixed, true, 'fixed once stock has posted');
  t.equal(
    (await read('get_inventory_settings')).valuationMethodLocked,
    true,
    'the same rule as the agent’s read'
  );
});

test('tills, payroll mappings, named approvers and the lock', async (t) => {
  await fyo.doc
    .getNewDoc(ModelNameEnum.POSProfile, {
      name: 'Front till',
      inventory: 'Back Store',
    })
    .sync();
  const payable = await leaf({
    rootType: 'Liability',
    accountType: ['!=', 'Payable'],
  });
  const expense = await leaf({ rootType: 'Expense' });
  await write('set_payroll_mapping', {
    name: 'Monthly',
    payableAccount: payable,
    expenseAccount: expense,
    columns: [
      { column: 'grossPay', kind: 'gross' },
      { column: 'netPay', kind: 'net' },
    ],
  });
  await makeCredential(
    fyo,
    { kind: 'approver', fullName: 'Example Named Approver' },
    { approverId: 'human-1', approverKind: 'human', reason: 'set3 test' }
  );
  const other = await makeCredential(
    fyo,
    { kind: 'approver', fullName: 'Example Other Approver' },
    { approverId: 'human-1', approverKind: 'human', reason: 'set3 test' }
  );
  await makeCredential(
    fyo,
    { kind: 'viewer', fullName: 'Example Viewer' },
    { approverId: 'human-1', approverKind: 'human', reason: 'set3 test' }
  );
  await setPeriodLock(fyo, {
    lockDate: '2026-01-31',
    approverId: 'human-1',
    approverKind: 'human',
    reason: 'January closed for the test',
  });
  const v = await sv();
  t.equal(v.selling.tills, 1, 'one till');
  t.deepEqual(v.payroll.mappings, ['Monthly'], 'the mapping by name');
  t.equal(
    v.approvals.namedApprovers,
    2,
    'two named approvers (a viewer doesn’t approve)'
  );
  t.equal(v.approvals.lockDate, '2026-01-31', 'books closed up to');
  // Verifier S4-2 (p1-v1): a revoked approver approves nothing: not counted.
  await revokeCredential(fyo, other.credential.id, {
    approverId: 'human-1',
    approverKind: 'human',
    reason: 'set3 test: left',
  });
  t.equal(
    (await sv()).approvals.namedApprovers,
    1,
    'a revoked approver is not counted'
  );
});

test('who reads it; reading writes nothing', async (t) => {
  const before = await counts();
  const approver = await makeCredential(
    fyo,
    { kind: 'approver', fullName: 'Example Second Reader' },
    { approverId: 'human-1', approverKind: 'human', reason: 'set3 test' }
  );
  const viewer = await makeCredential(
    fyo,
    { kind: 'viewer', fullName: 'Example Second Viewer' },
    { approverId: 'human-1', approverKind: 'human', reason: 'set3 test' }
  );
  const made = await counts();
  t.equal((await view()).status, 200, 'the owner');
  t.deepEqual(await counts(), made, 'the owner’s read writes nothing');
  t.equal((await view(approver.token)).status, 200, 'a named approver');
  const v = await view(viewer.token);
  t.equal(v.status, 403, `a viewer is refused (${v.payload.code})`);
  process.env.PACIOLI_AGENT_TOOL_TOKEN = AGENT_TOKEN;
  const a = await view(AGENT_TOKEN);
  delete process.env.PACIOLI_AGENT_TOOL_TOKEN;
  t.equal(a.status, 403, 'the agent key is refused');
  t.ok(before.length === 2, 'counted');
});

test('cleanup', async () => {
  delete process.env.PACIOLI_APPROVER_TOKEN;
  await fyo.close();
});
