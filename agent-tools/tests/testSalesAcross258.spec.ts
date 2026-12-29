/**
 * Issue 258: a sale delivered in one VAT period and invoiced in another is
 * named on both returns, and goods delivered without an invoice on theirs; no
 * figure changes. Each part has two months of its own.
 * Synthetic company; every name and figure is made up (shared rule 9).
 */
import { withDeliveredOn } from 'models/regionalModels/vn/vatCut';
import test from 'tape';
import { closeTestFyo, getTestFyo } from 'tests/helpers';
import { decideApproval } from '../approvals';
import { invokeAgentTool } from '../invoke';
import { approvalsPostingGate } from '../postingGate';
import { salesAcrossPeriods } from '../salesAcrossPeriods';
import { accountName, setupVnTestFyo } from './vnFixture';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;
const TOKEN = 'test-approver-token-across-258-01';
const CUSTOMER = 'Khách Mẫu';
const SUPPLIER = 'Nhà Cung Cấp Mẫu';
const LOCATION = 'Kho Mẫu';
const fyo = getTestFyo({ postingGate: approvalsPostingGate });
setupVnTestFyo(fyo, __filename, { fiscalYear: 2026 });

let seq = 0;
const read = async (tool: string, input: Record<string, unknown> = {}) =>
  (await invokeAgentTool(fyo, tool, input)).result as Any;
const write = (tool: string, input: Record<string, unknown>) =>
  read(tool, {
    idempotencyKey: `across-${tool}-${++seq}`,
    agentId: 'tro-ly',
    reason: 'thử kỳ giao hàng',
    ...input,
  });
const approve = (id: string) =>
  decideApproval(
    fyo,
    id,
    {
      decision: 'approve',
      approverId: 'human-1',
      approverKind: 'human',
      reason: 'đã kiểm tra',
    },
    TOKEN
  );
async function post(schemaName: string, name: string): Promise<string> {
  const req = await write('request_approval', { schemaName, name });
  await approve(req.approval.id);
  await write('submit_document', { schemaName, name });
  return name;
}
const goods = (item: string, quantity: number) => ({
  item,
  quantity,
  rate: '1000000',
});
async function ship(date: string, quantity: number, item = 'Ghế 10') {
  const s = await write('create_draft_shipment', {
    party: CUSTOMER,
    date,
    items: [{ ...goods(item, quantity), location: LOCATION }],
  });
  return post('Shipment', s.name);
}
const draftOf = async (shipment: string, date: string) =>
  (await write('draft_invoice_from_shipment', { shipment, date }))
    .name as string;
const bill = async (shipment: string, date: string) =>
  post('SalesInvoice', await draftOf(shipment, date));
async function order(date: string, quantity: number) {
  const so = await write('create_draft_sales_order', {
    party: CUSTOMER,
    date,
    items: [{ ...goods('Ghế 10', quantity), tax: 'VAT-10-OUT' }],
  });
  await write('confirm_order', { order: so.name, reason: 'đồng ý' });
  const orderItem = so.progress.lines[0].orderItem as string;
  const input = (day: string, n: number) => ({
    order: so.name,
    date: day,
    lines: [{ orderItem, quantity: n }],
  });
  return {
    ship: async (day: string, n: number) => {
      const s = await write('draft_shipment_from_order', {
        ...input(day, n),
        location: LOCATION,
      });
      return post('Shipment', s.draft.name);
    },
    bill: async (day: string, n: number) => {
      const i = await write('draft_invoice_from_order', input(day, n));
      return post('SalesInvoice', i.draft.name);
    },
  };
}
async function back(shipment: string, date: string, quantity: number) {
  const doc = (await fyo.doc.getDoc('Shipment', shipment)) as Any;
  const ret = await doc.getReturnDoc();
  await ret.set('date', new Date(`${date}T00:00:00`));
  await ret.items[0].set('quantity', -quantity);
  await ret.sync();
  return post('Shipment', ret.name);
}
async function credit(
  invoice: string,
  date: string,
  quantity?: number,
  item = 'Ghế 10'
) {
  const note = await write('create_draft_credit_note', {
    invoiceType: 'SalesInvoice',
    invoice,
    date,
    returnReason: 'trả lại hàng',
    ...(quantity ? { lines: [{ item, quantity }] } : {}),
  });
  return post('SalesInvoice', note.name);
}
/** What a period's return names: sales with their VAT, shipments by name. */
async function named(period: string) {
  const { salesAcross: x } = await read('get_vat_return', { period });
  const sales = (l: Any) =>
    l
      ? Object.fromEntries(l.sales.map((s: Any) => [s.name, Number(s.vat)]))
      : {};
  return {
    later: sales(x?.invoicedLater),
    earlier: sales(x?.deliveredEarlier),
    open: (x?.notInvoiced?.shipments ?? []).map((s: Any) => s.name),
  };
}
const NOTHING = { later: {}, earlier: {}, open: [] };

test('setup', async (t) => {
  process.env.PACIOLI_APPROVER_TOKEN = TOKEN;
  delete process.env.PACIOLI_AGENT_TOOL_TOKEN;
  await write('create_party', { name: CUSTOMER, role: 'Customer' });
  await write('create_party', { name: SUPPLIER, role: 'Supplier' });
  await write('create_location', { name: LOCATION });
  for (const [name, tax] of [
    ['Ghế 10', 'VAT-10-OUT'],
    ['Kệ 8', 'VAT-8-OUT'],
    ['Sách 0', 'VAT-0-OUT'],
  ])
    await write('create_item', {
      name,
      for: 'Both',
      itemType: 'Product',
      trackItem: true,
      incomeAccount: accountName('5111'),
      rate: '1000000',
      tax,
    });
  await write('create_item', {
    name: 'Tư vấn',
    for: 'Both',
    itemType: 'Service',
    incomeAccount: accountName('5113-05'),
    expenseAccount: accountName('64227'),
    rate: '1000000',
    tax: 'VAT-10-OUT',
  });
  const r = await write('create_draft_purchase_receipt', {
    party: SUPPLIER,
    date: '2026-01-02',
    items: ['Ghế 10', 'Kệ 8', 'Sách 0'].map((item) => ({
      item,
      quantity: 500,
      rate: '600000',
      location: LOCATION,
    })),
  });
  await post('PurchaseReceipt', r.name);
  t.end();
});

test('shipped in February, invoiced in March, at 10 %', async (t) => {
  const s = await ship('2027-02-27', 5);
  t.deepEqual(
    await named('2027-02'),
    { ...NOTHING, open: [s] },
    'before the invoice: goods on no return'
  );
  const draft = await draftOf(s, '2027-03-05');
  t.deepEqual((await named('2027-02')).open, [s], 'a draft bills nothing');
  const before = await read('get_vat_return', { period: '2027-02' });
  await post('SalesInvoice', draft);
  const one = { [draft]: 500000 };
  t.deepEqual(await named('2027-02'), { ...NOTHING, later: one });
  t.deepEqual(await named('2027-03'), { ...NOTHING, earlier: one });
  t.deepEqual(await named('2027-04'), NOTHING, 'and on no other return');

  const feb = await read('get_vat_return', { period: '2027-02' });
  t.deepEqual(feb.indicators, before.indicators, 'no figure changes');
  t.deepEqual(feb.salesAcross.invoicedLater, {
    count: 1,
    vat: feb.salesAcross.invoicedLater.sales[0].vat,
    net: feb.salesAcross.invoicedLater.sales[0].net,
    currency: 'VND',
    sales: [
      {
        name: draft,
        party: CUSTOMER,
        invoiceDate: '2027-03-05',
        delivered: '2027-02-27',
        vat: feb.salesAcross.invoicedLater.sales[0].vat,
        net: feb.salesAcross.invoicedLater.sales[0].net,
      },
    ],
  });
  t.ok(
    feb.salesAcross.message.includes(`invoice dates: ${draft} (05/03/2027)`) &&
      feb.salesAcross.message.includes('It goes on one only'),
    'the agent reads the same'
  );
  const both = await salesAcrossPeriods(fyo, '2027-02-01', '2027-03-31');
  t.equal(both, null, 'one period with both days: nothing to ask');

  const same = await ship('2027-03-10', 2);
  await bill(same, '2027-03-20');
  t.deepEqual(
    await named('2027-03'),
    { ...NOTHING, earlier: one },
    'one month'
  );
  await credit(draft, '2027-03-25', 2);
  t.deepEqual(
    await named('2027-02'),
    { ...NOTHING, later: { [draft]: 300000 } },
    'less what was credited'
  );
  t.end();
});

test('two rates on one invoice: a credit note takes off its own VAT', async (t) => {
  const sold = async (day: string) => {
    const s = await write('create_draft_shipment', {
      party: CUSTOMER,
      date: '2026-08-29',
      items: [goods('Ghế 10', 1), goods('Sách 0', 9)].map((g) => ({
        ...g,
        location: LOCATION,
      })),
    });
    return bill(await post('Shipment', s.name), day);
  };
  const [books, chair] = [await sold('2026-09-02'), await sold('2026-09-03')];
  await credit(books, '2026-09-05', 9, 'Sách 0');
  await credit(chair, '2026-09-05', 1);
  const left = { [books]: 100000 };
  t.deepEqual(await named('2026-08'), { ...NOTHING, later: left });
  t.deepEqual(await named('2026-09'), { ...NOTHING, earlier: left });
  t.end();
});

test('shipments made from the invoice, with the day the goods had left', async (t) => {
  await write('create_cost_center', { name: 'Chi nhánh' });
  const sale = await write('create_draft_sales_invoice', {
    party: CUSTOMER,
    date: '2026-11-05',
    items: [
      { ...goods('Sách 0', 1), tax: 'VAT-0-OUT' },
      { ...goods('Ghế 10', 2), tax: 'VAT-10-OUT' },
      { ...goods('Ghế 10', 3), tax: 'VAT-10-OUT', costCenter: 'Chi nhánh' },
    ],
  });
  const name = await post('SalesInvoice', sale.name);
  t.deepEqual(await named('2026-11'), NOTHING, 'not shipped yet');
  for (const [date, quantity] of [
    ['2026-10-28', 1],
    ['2026-10-30', 3],
    ['2026-11-06', 1],
  ] as const) {
    const s = await ship(date, quantity);
    // As the form makes one for a part of the invoice.
    await fyo.db.update('Shipment', { name: s, backReference: name });
  }
  const its = { [name]: 400000 };
  t.deepEqual(await named('2026-10'), { ...NOTHING, later: its });
  t.deepEqual(await named('2026-11'), { ...NOTHING, earlier: its });
  const { salesAcross } = await read('get_vat_return', { period: '2026-11' });
  t.equal(salesAcross.deliveredEarlier.sales[0].delivered, '2026-10-30');

  const whole = await write('create_draft_sales_invoice', {
    party: CUSTOMER,
    date: '2026-11-07',
    items: [{ ...goods('Ghế 10', 1), tax: 'VAT-10-OUT' }],
  });
  await post('SalesInvoice', whole.name);
  const made = await write('draft_shipment_from_invoice', {
    invoice: whole.name,
    date: '2026-10-31',
    location: LOCATION,
  });
  await post('Shipment', made.name ?? made.draft.name);
  t.deepEqual((await named('2026-10')).later, { ...its, [whole.name]: 100000 });
  t.end();
});

test('orders: only the part delivered before', async (t) => {
  const o = await order('2027-04-10', 10);
  const [a, b] = [await o.ship('2027-04-29', 4), await o.ship('2027-05-04', 6)];
  t.deepEqual((await named('2027-04')).open, [a], 'nothing billed yet');
  t.deepEqual((await named('2027-05')).open, [b]);
  const i = await o.bill('2027-05-06', 10);
  t.deepEqual(await named('2027-04'), { ...NOTHING, later: { [i]: 400000 } });
  t.deepEqual(await named('2027-05'), { ...NOTHING, earlier: { [i]: 400000 } });
  const day = async (period: string, list: string) =>
    (await read('get_vat_return', { period })).salesAcross[list].sales[0]
      .delivered;
  t.deepEqual(
    [
      await day('2027-04', 'invoicedLater'),
      await day('2027-05', 'deliveredEarlier'),
    ],
    ['2027-04-29', '2027-04-29'],
    'the day the last of that part left, not the period’s last'
  );

  const p = await order('2027-04-10', 10);
  await p.ship('2027-04-28', 4);
  const rest = await p.ship('2027-05-05', 6);
  await p.bill('2027-04-30', 4);
  t.deepEqual(
    [(await named('2027-04')).open, (await named('2027-05')).open],
    [[], [rest]],
    'what is billed is for the goods that left first'
  );
  const from = await order('2027-04-10', 4);
  const alone = await from.ship('2027-04-26', 1);
  const three = await from.bill('2027-04-27', 3);
  const s = await write('draft_shipment_from_invoice', {
    invoice: three,
    date: '2027-04-28',
    location: LOCATION,
  });
  await post('Shipment', s.name ?? s.draft.name);
  t.deepEqual(
    (await named('2027-04')).open,
    [alone],
    'an invoice is for the shipment made from it'
  );
  await from.bill('2027-04-30', 1);
  t.deepEqual((await named('2027-04')).open, [], 'and then that one too');
  const early = await order('2027-04-10', 3);
  const paid = await early.bill('2027-04-20', 3);
  await early.ship('2027-05-07', 3);
  const [apr, may] = [await named('2027-04'), await named('2027-05')];
  t.notOk(
    paid in apr.later || paid in may.earlier || may.open.length > 1,
    'invoiced before the goods left: the invoice is on time'
  );
  t.end();
});

test('orders: each period its own part, and goods credited or sent again', async (t) => {
  const o = await order('2027-10-01', 10);
  await o.ship('2027-10-05', 2);
  await o.ship('2027-11-05', 5);
  const i = await o.bill('2027-12-03', 7);
  const later = async (period: string) => (await named(period)).later;
  t.deepEqual(
    [await later('2027-10'), await later('2027-11')],
    [{ [i]: 200000 }, { [i]: 500000 }],
    'a month names what left in it, not what left before'
  );
  t.deepEqual((await named('2027-12')).earlier, { [i]: 700000 });

  const kept = await order('2027-10-01', 3);
  await kept.ship('2027-10-06', 3);
  await credit(await kept.bill('2027-10-07', 3), '2027-10-08', 1);
  t.deepEqual(
    (await named('2027-10')).open,
    [],
    'credited, and the goods stayed: nothing left to invoice'
  );

  const again = await order('2027-10-01', 3);
  const first = await again.ship('2027-10-09', 3);
  const sold = await again.bill('2027-10-10', 3);
  await back(first, '2027-10-11', 1);
  await credit(sold, '2027-10-11', 1);
  t.deepEqual((await named('2027-10')).open, [], 'back and credited');
  const second = await again.ship('2027-10-12', 1);
  t.deepEqual(
    (await named('2027-10')).open,
    [second],
    'sent again: not invoiced again yet'
  );
  t.end();
});

test('a stated day, services', async (t) => {
  const service = async (deliveredOn?: string) => {
    const d = await write('create_draft_sales_invoice', {
      party: CUSTOMER,
      date: '2027-07-03',
      items: [
        {
          ...goods('Tư vấn', 2),
          tax: 'VAT-10-OUT',
          description: deliveredOn && withDeliveredOn('Tư vấn', deliveredOn),
        },
      ],
    });
    return post('SalesInvoice', d.name);
  };
  const said = await service('2027-06-30');
  await service();
  await service('2027-07-01');
  t.deepEqual(await named('2027-06'), {
    ...NOTHING,
    later: { [said]: 200000 },
  });
  t.deepEqual(await named('2027-07'), {
    ...NOTHING,
    earlier: { [said]: 200000 },
  });
  t.end();
});

test('goods without an invoice', async (t) => {
  const all = await ship('2027-08-20', 3);
  await back(all, '2027-09-02', 3);
  const some = await ship('2027-08-21', 3);
  await back(some, '2027-08-25', 1);
  await ship('2027-08-22', 1, 'Sách 0');
  t.deepEqual(
    await named('2027-08'),
    { ...NOTHING, open: [some] },
    'not those that all came back, nor those without VAT'
  );
  const s = await ship('2027-08-26', 1);
  const i = await bill(s, '2027-08-27');
  t.deepEqual((await named('2027-08')).open, [some], 'invoiced');
  const off = { schemaName: 'SalesInvoice', name: i, action: 'cancel' };
  const { approval } = await write('request_approval', off);
  await approve(approval.id);
  await write('cancel_document', { schemaName: 'SalesInvoice', name: i });
  t.deepEqual((await named('2027-08')).open, [some, s], 'cancelled again');
  t.end();
});

test('over 31/12, at 8 %: shipped, or the day stated', async (t) => {
  const s = await ship('2026-12-30', 5, 'Kệ 8');
  const i = await bill(s, '2027-01-05');
  const d = await write('create_draft_sales_invoice', {
    party: CUSTOMER,
    date: '2027-01-06',
    items: [{ ...goods('Kệ 8', 1), tax: 'VAT-8-OUT' }],
    deliveredOn: '2026-12-29',
  });
  await post('SalesInvoice', d.name);
  t.deepEqual(await named('2026-12'), {
    ...NOTHING,
    later: { [i]: 400000, [d.name]: 80000 },
  });
  const jan = await read('get_vat_return', { period: '2027-01' });
  t.deepEqual(
    [
      jan.vatCut.invoices.map((x: Any) => [x.name, x.ended]),
      jan.salesAcross.deliveredEarlier.sales.map((x: Any) => x.name),
    ],
    [
      [
        [i, false],
        [d.name, false],
      ],
      [i, d.name],
    ]
  );
  t.end();
});

closeTestFyo(fyo, __filename);
