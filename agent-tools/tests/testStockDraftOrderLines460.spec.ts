/**
 * Issue 460: a shipment or goods receipt made from an order, changed as a
 * draft (fewer goods, another day), stays linked to the order's lines and can
 * be approved. Before, its lines lost them and the request was refused.
 * Synthetic companies; every name and figure is made up (shared rule 9).
 */
import test from 'tape';
import { closeTestFyo, getTestFyo } from 'tests/helpers';
import { decideApproval } from '../approvals';
import { invokeAgentTool } from '../invoke';
import { approvalsPostingGate } from '../postingGate';
import { accountName, setupVnTestFyo } from './vnFixture';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;
const TOKEN = 'test-approver-token-stock-lines-460';
const LOCATION = 'Kho Mẫu';
const fyo = getTestFyo({ postingGate: approvalsPostingGate });
setupVnTestFyo(fyo, __filename, { fiscalYear: 2026 });

let seq = 0;
const write = async (tool: string, input: Record<string, unknown>) =>
  (
    await invokeAgentTool(fyo, tool, {
      idempotencyKey: `stock-lines-${tool}-${++seq}`,
      agentId: 'tro-ly',
      reason: 'thử',
      ...input,
    })
  ).result as Any;
const refused = async (run: Promise<unknown>): Promise<string> => {
  try {
    await run;
    return '';
  } catch (e) {
    return (e as Error).message;
  }
};
async function post(schemaName: string, name: string) {
  const { approval } = await write('request_approval', { schemaName, name });
  await decideApproval(
    fyo,
    approval.id,
    {
      decision: 'approve',
      approverId: 'human-1',
      approverKind: 'human',
      reason: 'đã kiểm tra',
    },
    TOKEN
  );
  await write('submit_document', { schemaName, name });
}
const SIDES = [
  {
    schemaName: 'PurchaseReceipt',
    order: 'create_draft_purchase_order',
    from: 'draft_receipt_from_order',
    party: 'Nhà cung cấp',
    role: 'Supplier',
  },
  {
    schemaName: 'Shipment',
    order: 'create_draft_sales_order',
    from: 'draft_shipment_from_order',
    party: 'Khách hàng',
    role: 'Customer',
  },
];

test('setup', async (t) => {
  process.env.PACIOLI_APPROVER_TOKEN = TOKEN;
  await write('create_location', { name: LOCATION });
  for (const name of ['Ghế', 'Bàn'])
    await write('create_item', {
      ...{ name, for: 'Both', itemType: 'Product', trackItem: true },
      ...{ incomeAccount: accountName('5111'), tax: null, rate: '1000000' },
    });
  for (const name of ['Huế', 'Vinh', 'Lào Cai'])
    await write('create_cost_center', { name });
  for (const { party, role } of SIDES)
    for (const name of [party, `${party} khác`])
      await write('create_party', { name, role });
  const d = await write('create_draft_stock_movement', {
    movementType: 'MaterialReceipt',
    date: '2026-01-05',
    items: ['Ghế', 'Bàn'].map((item) => ({
      item,
      quantity: 100,
      rate: '500000',
      toLocation: LOCATION,
    })),
  });
  await post('StockMovement', d.name);
  t.end();
});

for (const s of SIDES) {
  const from = async (
    ordered: [string, number, string, string?][],
    take?: number[]
  ) => {
    const o = await write(s.order, {
      party: s.party,
      date: '2026-03-01',
      items: ordered.map(([item, quantity, rate, costCenter]) => ({
        ...{ item, quantity, rate, tax: null },
        ...(costCenter ? { costCenter } : {}),
      })),
    });
    const { order } = await write('confirm_order', { order: o.name });
    const ids = order.progress.lines.map((l: Any) => l.orderItem) as string[];
    const { draft } = await write(s.from, {
      order: order.name,
      date: '2026-03-05',
      location: LOCATION,
      ...(take
        ? { lines: take.map((i) => ({ orderItem: ids[i], quantity: 5 })) }
        : {}),
    });
    return { ids, name: draft.name as string, order: order.name };
  };
  const change = (name: string, items: object[], more: object = {}) =>
    write('update_draft_stock_document', {
      schemaName: s.schemaName,
      name,
      party: s.party,
      date: '2026-03-06',
      items: items.map((l) => ({ rate: '600000', location: LOCATION, ...l })),
      ...more,
    });
  const linesOf = (d: Any) =>
    d.items.map((l: Any) => [l.item, l.quantity, l.orderItem]);

  test(`${s.schemaName}: lowered, another day, a line left out: posts`, async (t) => {
    const a = await from([
      ['Ghế', 10, '600000'],
      ['Bàn', 8, '900000'],
    ]);
    const b = await change(a.name, [
      { item: 'Bàn', quantity: 3, rate: '900000' },
      { item: 'Ghế', quantity: 6 },
    ]);
    t.deepEqual(
      linesOf(b),
      [
        ['Bàn', 3, a.ids[1]],
        ['Ghế', 6, a.ids[0]],
      ],
      'each keeps its own, in any order'
    );
    const c = await change(a.name, [{ item: 'Ghế', quantity: 4 }]);
    t.deepEqual(linesOf(c), [['Ghế', 4, a.ids[0]]]);
    await post(s.schemaName, a.name);
    const { result } = await invokeAgentTool(fyo, 'get_order', {
      order: a.order,
    });
    t.deepEqual(
      ((result as Any).order ?? result).progress.lines.map((l: Any) =>
        Number(l.delivered)
      ),
      [4, 0],
      'the order counts what came or went'
    );
    t.end();
  });

  test(`${s.schemaName}: two lines of one item are never guessed`, async (t) => {
    const two: [string, number, string, string][] = [
      ['Ghế', 10, '600000', 'Huế'],
      ['Ghế', 5, '650000', 'Vinh'],
    ];
    const a = await from(two);
    const chair = { item: 'Ghế', quantity: 4 };
    for (const other of [{}, { costCenter: 'Lào Cai' }])
      t.match(
        await refused(change(a.name, [{ ...chair, ...other }])),
        /has 2 lines of Ghế .*say which/
      );
    const byCentre = await change(a.name, [
      { ...chair, costCenter: 'Vinh' },
      { ...chair, quantity: 7, costCenter: 'Huế' },
    ]);
    t.deepEqual(linesOf(byCentre), [
      ['Ghế', 4, a.ids[1]],
      ['Ghế', 7, a.ids[0]],
    ]);
    const named = await change(a.name, [{ ...chair, orderItem: a.ids[1] }]);
    t.deepEqual(linesOf(named), [['Ghế', 4, a.ids[1]]]);
    const only = await change(a.name, [{ ...chair, quantity: 3 }]);
    t.deepEqual(linesOf(only), [['Ghế', 3, a.ids[1]]], 'only that one is here');

    const c = await from(
      [
        ['Ghế', 10, '600000'],
        ['Ghế', 5, '650000', 'Vinh'],
      ],
      [1]
    );
    t.match(
      await refused(change(c.name, [chair])),
      /say which/,
      'the one drafted, or the one without a centre?'
    );
    const b = await from(two, [0]);
    const more = await change(b.name, [
      { ...chair, costCenter: 'Huế' },
      { ...chair, costCenter: 'Vinh' },
    ]);
    t.deepEqual(
      linesOf(more).map((l: Any) => l[2]),
      b.ids,
      'a line added goes to its own order line'
    );
    t.end();
  });

  test(`${s.schemaName}: what isn't the order's is refused`, async (t) => {
    const a = await from([['Ghế', 10, '600000']]);
    const chair = { item: 'Ghế', quantity: 4 };
    t.match(
      await refused(change(a.name, [{ item: 'Bàn', quantity: 1 }])),
      /has no line of Bàn/
    );
    t.match(
      await refused(change(a.name, [{ ...chair, orderItem: 'x' }])),
      /x isn't a line of order/
    );
    t.match(
      await refused(change(a.name, [chair], { party: `${s.party} khác` })),
      /its party can't change/
    );
    const d = await write(
      s.schemaName === 'Shipment'
        ? 'create_draft_shipment'
        : 'create_draft_purchase_receipt',
      {
        party: s.party,
        date: '2026-03-05',
        items: [{ ...chair, rate: '600000', location: LOCATION }],
      }
    );
    t.match(
      await refused(change(d.name, [{ ...chair, orderItem: a.ids[0] }])),
      /wasn't made from an order/
    );
    const free = await change(d.name, [chair], { party: `${s.party} khác` });
    t.equal(free.party, `${s.party} khác`, 'without an order, as before');
    t.equal(free.items[0].orderItem, undefined);
    t.end();
  });
}

closeTestFyo(fyo, __filename);
