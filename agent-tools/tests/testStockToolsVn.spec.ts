/**
 * #18 on a Vietnam company (TT133, VND): the stock tools with the TT133
 * accounts. There is no default "stock received but not billed" account in
 * TT133 yet (core-dev-2 r8 sets one), so a purchase receipt is refused,
 * naming the setting, until update_inventory_settings gives one by code.
 * Then a receipt, a shipment and a material issue post, and the tie holds.
 * Synthetic VND company (vnFixture).
 */
import test from 'tape';
import { closeTestFyo, getTestFyo } from 'tests/helpers';
import { decideApproval } from '../approvals';
import { AgentToolError } from '../errors';
import { invokeAgentTool } from '../invoke';
import { approvalsPostingGate } from '../postingGate';
import { setupVnTestFyo } from './vnFixture';

const APPROVER_TOKEN = 'test-approver-token-stock-tools-vn-01';
const fyo = getTestFyo({ postingGate: approvalsPostingGate });
setupVnTestFyo(fyo, __filename, { fiscalYear: 2026 });

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;
let seq = 0;
const who = { agentId: 'stock-vn', reason: 'kho hàng' };
const read = async (tool: string, input: Record<string, unknown> = {}) =>
  (await invokeAgentTool(fyo, tool, input)).result as Any;
const write = (tool: string, input: Record<string, unknown>) =>
  read(tool, { idempotencyKey: `stock-vn-${tool}-${++seq}`, ...who, ...input });
async function post(schemaName: string, name: string) {
  const req = await write('request_approval', { schemaName, name });
  await decideApproval(
    fyo,
    req.approval.id,
    {
      decision: 'approve',
      approverId: 'human-1',
      approverKind: 'human',
      reason: 'đã kiểm tra',
    },
    APPROVER_TOKEN
  );
  return write('submit_document', { schemaName, name });
}

test('Vietnam: TT133 stock accounts; a receipt needs the unbilled account first', async (t) => {
  process.env.PACIOLI_APPROVER_TOKEN = APPROVER_TOKEN;
  delete process.env.PACIOLI_AGENT_TOOL_TOKEN;
  const st = await read('get_inventory_settings');
  t.comment(JSON.stringify(st));
  await write('create_location', { name: 'Kho Chính' });
  await write('create_party', { name: 'Nhà Cung Cấp Mẫu', role: 'Supplier' });
  await write('create_party', { name: 'Khách Hàng Mẫu', role: 'Customer' });
  const income = (
    (await fyo.db.getAllRaw('Account', {
      fields: ['name'],
      filters: { isGroup: false, rootType: 'Income' },
      orderBy: 'name',
      order: 'asc',
    })) as Any[]
  )[0].name;
  const expense = (
    (await fyo.db.getAllRaw('Account', {
      fields: ['name'],
      filters: { isGroup: false, rootType: 'Expense' },
      orderBy: 'name',
      order: 'asc',
    })) as Any[]
  )[0].name;
  const stockItem = () =>
    write('create_item', {
      name: 'Hàng Mẫu',
      for: 'Both',
      itemType: 'Product',
      incomeAccount: income,
      tax: null,
      trackItem: true,
    });
  if (!st.stockReceivedButNotBilled) {
    let err: Any = null;
    try {
      await stockItem();
    } catch (e) {
      err = e;
    }
    t.ok(
      err instanceof AgentToolError &&
        JSON.stringify(err.details).includes('stockReceivedButNotBilled'),
      'a stock item is refused, naming stockReceivedButNotBilled'
    );
    // verifier-2 r41: 331 is the supplier control account (Payable), not
    // a "Stock Received But Not Billed" account; refused on the field.
    let wrong: Any = null;
    try {
      await write('update_inventory_settings', {
        stockReceivedButNotBilled: '331',
      });
    } catch (e) {
      wrong = e;
    }
    t.ok(
      wrong instanceof AgentToolError &&
        JSON.stringify(wrong.details).includes(
          'needs an account of type Stock Received But Not Billed'
        ),
      '331 (Payable) is refused, naming the type needed'
    );
    // TT133 has none of that type yet (core-dev-2's 3389 is coming): one
    // made for the test, by create_account, under 3388.
    const made = await write('create_account', {
      name: 'Hàng đã nhận chưa có hóa đơn (thử nghiệm)',
      parentAccount: '3388',
      isGroup: false,
      accountType: 'Stock Received But Not Billed',
      accountNumber: '3388-90',
    });
    const set = await write('update_inventory_settings', {
      stockReceivedButNotBilled: '3388-90',
    });
    t.equal(
      set.after.stockReceivedButNotBilled,
      made.account?.name ?? made.name,
      `set by its code 3388-90: ${String(set.after.stockReceivedButNotBilled)}`
    );
  } else {
    t.pass(`already set: ${String(st.stockReceivedButNotBilled)}`);
  }
  // The stock account by its TT133 code: 1561, goods at purchase price.
  const sih = await write('update_inventory_settings', { stockInHand: '1561' });
  t.ok(
    String(sih.after.stockInHand).startsWith('1561'),
    `stockInHand by code: ${String(sih.after.stockInHand)}`
  );
  await stockItem();
  void expense;
  const line = {
    item: 'Hàng Mẫu',
    quantity: 10,
    location: 'Kho Chính',
    rate: '87650',
  };

  const pr = await write('create_draft_purchase_receipt', {
    party: 'Nhà Cung Cấp Mẫu',
    date: '2026-04-02',
    items: [line],
  });
  t.equal(pr.total, '876500.00', 'the total, as the tools give money');
  await post('PurchaseReceipt', pr.name);
  const shp = await write('create_draft_shipment', {
    party: 'Khách Hàng Mẫu',
    date: '2026-04-05',
    items: [{ item: 'Hàng Mẫu', quantity: 4, location: 'Kho Chính' }],
  });
  t.ok(
    shp.posting.some((r: Any) => r.credit === '350600') &&
      shp.posting.some((r: Any) => r.debit === '350600'),
    `a shipment of 4 at cost 350 600 (${JSON.stringify(shp.posting)})`
  );
  await post('Shipment', shp.name);
  const iss = await write('create_draft_stock_movement', {
    movementType: 'MaterialIssue',
    date: '2026-04-06',
    items: [{ item: 'Hàng Mẫu', quantity: 1, fromLocation: 'Kho Chính' }],
  });
  const settings = await read('get_inventory_settings');
  t.ok(
    iss.posting.some(
      (r: Any) =>
        r.account === settings.stockIssueAdjustment && r.debit === '87650'
    ),
    `a material issue: Dr ${String(settings.stockIssueAdjustment)} 87 650`
  );
  await post('StockMovement', iss.name);
  const tie = await read('get_stock_value_tie', { asOf: '2026-04-30' });
  t.deepEqual(
    [tie.ties, tie.stockValue],
    [true, '438250.00'],
    `the tie holds: 5 left at 87 650 (${tie.stockValue} = ${tie.ledger})`
  );
});

closeTestFyo(fyo, __filename);
