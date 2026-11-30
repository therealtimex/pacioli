/**
 * #17 (lead's agent-task team-3dc526ce): an item with two unit conversions,
 * Pack (5) listed first, then Box (10). The stock lines' factor formula takes
 * the first conversion row whatever the unit (reported to core-dev-2,
 * team/agent-dev/core-unit-factor-first-row.md). An invoice line's formula
 * filters by the line's unit (InvoiceItem.unitConversionFactor), so a sales
 * or purchase invoice line in Box is stored as 10 per box, through the
 * tools, and posts that. Synthetic company.
 */
import test from 'tape';
import { closeTestFyo, getTestFyo, setupTestFyo } from 'tests/helpers';
import { decideApproval } from '../approvals';
import { invokeAgentTool } from '../invoke';
import { approvalsPostingGate } from '../postingGate';

const APPROVER_TOKEN = 'test-approver-token-two-units-00001';
const fyo = getTestFyo({ postingGate: approvalsPostingGate });
setupTestFyo(fyo, __filename);

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;
let seq = 0;
const who = { agentId: 'units-agent', reason: 'two conversions' };
const write = async (tool: string, input: Record<string, unknown>) =>
  (
    await invokeAgentTool(fyo, tool, {
      idempotencyKey: `two-units-${tool}-${++seq}`,
      ...who,
      ...input,
    })
  ).result as Any;

test('an item in Pack (5, listed first) and Box (10)', async (t) => {
  process.env.PACIOLI_APPROVER_TOKEN = APPROVER_TOKEN;
  delete process.env.PACIOLI_AGENT_TOOL_TOKEN;
  await write('create_party', { name: 'Two Unit Customer', role: 'Customer' });
  await write('create_party', { name: 'Two Unit Supplier', role: 'Supplier' });
  await write('create_item', {
    name: 'Widget',
    for: 'Both',
    itemType: 'Product',
    incomeAccount: 'Service',
    expenseAccount: 'Cost of Goods Sold',
    tax: null,
  });
  for (const name of ['Pack', 'Box'])
    await write('create_unit', { name, whole: true });
  await write('set_item_units', {
    item: 'Widget',
    conversions: [
      { unit: 'Pack', factor: 5 },
      { unit: 'Box', factor: 10 },
    ],
  });
  const rows = (await fyo.db.getAllRaw('UOMConversionItem', {
    fields: ['uom', 'conversionFactor'],
    filters: { parent: 'Widget' },
    orderBy: 'idx',
    order: 'asc',
  })) as Any[];
  t.deepEqual(
    rows.map((r) => [r.uom, Number(r.conversionFactor)]),
    [
      ['Pack', 5],
      ['Box', 10],
    ],
    'Pack is the first row'
  );
});

for (const [tool, party] of [
  ['create_draft_sales_invoice', 'Two Unit Customer'],
  ['create_draft_purchase_invoice', 'Two Unit Supplier'],
] as const) {
  test(`${tool}: 2 Box are 20 units at 10.00, and post 200.00`, async (t) => {
    const inv = await write(tool, {
      party,
      date: '2026-05-04',
      items: [
        { item: 'Widget', quantity: 2, unit: 'Box', rate: '100.00', tax: null },
      ],
    });
    t.deepEqual(
      [
        inv.items[0].quantity,
        inv.items[0].rate,
        inv.items[0].inUnit,
        inv.grandTotal,
      ],
      [
        20,
        '10.00',
        { unit: 'Box', quantity: 2, rate: '100.00', conversionFactor: 10 },
        '200.00',
      ],
      'stored in the stock unit with the Box factor, not the Pack one'
    );
    const pack = await write(tool, {
      party,
      date: '2026-05-04',
      items: [
        { item: 'Widget', quantity: 3, unit: 'Pack', rate: '50.00', tax: null },
      ],
    });
    t.deepEqual(
      [
        pack.items[0].quantity,
        pack.items[0].inUnit.conversionFactor,
        pack.grandTotal,
      ],
      [15, 5, '150.00'],
      '3 Pack are 15 units'
    );
    const schemaName =
      tool === 'create_draft_sales_invoice'
        ? 'SalesInvoice'
        : 'PurchaseInvoice';
    const req = await write('request_approval', { schemaName, name: inv.name });
    await decideApproval(
      fyo,
      req.approval.id,
      {
        decision: 'approve',
        approverId: 'human-1',
        approverKind: 'human',
        reason: 'ok',
      },
      APPROVER_TOKEN
    );
    const posted = await write('submit_document', {
      schemaName,
      name: inv.name,
    });
    const total = posted.ledgerEntries.reduce(
      (a: number, e: Any) => a + Number(e.debit),
      0
    );
    t.equal(total, 200, 'posted: 200.00 a side');
  });
}

closeTestFyo(fyo, __filename);
