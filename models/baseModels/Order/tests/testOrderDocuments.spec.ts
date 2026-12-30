/**
 * Pacioli (#47, lead r28 item 1): documents made from orders, progress net
 * of returns, and the links carried through #19's make-from and returns.
 * Synthetic VND company (TT133); names and figures made up (rule 9).
 */
import { accountName, setupVnTestFyo } from 'agent-tools/tests/vnFixture';
import type { Invoice } from 'models/baseModels/Invoice/Invoice';
import type { StockTransfer } from 'models/inventory/StockTransfer';
import { draftStockTransferFromInvoice } from 'models/inventory/stockLinks';
import { ModelNameEnum } from 'models/types';
import test from 'tape';
import { getTestFyo, withReturnReason } from 'tests/helpers';
import { Order } from '../Order';
import {
  amendOrder,
  cancelOrder,
  closeOrder,
  confirmOrder,
} from '../orderActions';
import {
  convertQuoteToOrder,
  draftInvoiceFromOrder,
  draftStockTransferFromOrder,
} from '../orderDocuments';
import { orderProgress } from '../orderProgress';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;
const fyo = getTestFyo();
setupVnTestFyo(fyo, __filename, { fiscalYear: 2026 });

const SO = ModelNameEnum.SalesOrder;
const PO = ModelNameEnum.PurchaseOrder;
const who = { by: 'order-agent', reason: 'thử nghiệm' };
const code = async (fn: () => Promise<unknown>) => {
  try {
    await fn();
  } catch (e) {
    return `${String((e as Any).code ?? '')} ${(e as Error).message}`;
  }
  return 'not refused';
};
const getDoc = async <T>(schema: string, name: string) =>
  (await fyo.doc.getDoc(schema, name, {
    skipDocumentCache: true,
  })) as unknown as T;
const newOrder = async (
  schema: typeof SO | typeof PO,
  party: string,
  lines: { item: string; quantity: number; rate: number }[]
) => {
  const o = fyo.doc.getNewDoc(schema, { party, date: '2026-04-01' }) as Order;
  for (const l of lines) {
    await o.append('items', {
      item: l.item,
      transferQuantity: l.quantity,
      rate: fyo.pesa(l.rate),
    });
  }
  await o.sync();
  return o.name!;
};
const progressOf = async (schema: string, name: string) =>
  (await orderProgress(fyo, await getDoc<Order>(schema, name))).map((p) => ({
    ordered: p.ordered,
    delivered: p.delivered,
    deliveryReturned: p.deliveryReturned,
    deliveryDrafts: p.deliveryDrafts,
    billed: p.billed,
    billingReturned: p.billingReturned,
    billingDrafts: p.billingDrafts,
  }));
const submit = async (schema: string, name: string) => {
  const doc = await getDoc<Invoice | StockTransfer>(schema, name);
  await doc.submit();
  return doc;
};

test('masters: a stocked item, a customer and a supplier', async () => {
  await fyo.doc
    .getNewDoc(ModelNameEnum.Party, {
      name: 'Khách Đơn',
      role: 'Customer',
      defaultAccount: accountName('131'),
    })
    .sync();
  await fyo.doc
    .getNewDoc(ModelNameEnum.Party, {
      name: 'NCC Đơn',
      role: 'Supplier',
      defaultAccount: accountName('331'),
    })
    .sync();
  await fyo.doc
    .getNewDoc(ModelNameEnum.Item, {
      name: 'Hàng Kho',
      rate: fyo.pesa(50000),
      for: 'Both',
      trackItem: true,
      incomeAccount: accountName('5113-05'),
    })
    .sync();
});

let po = '';
test('a purchase order: received, then billed, each from the order', async (t) => {
  po = await newOrder(PO, 'NCC Đơn', [
    { item: 'Hàng Kho', quantity: 20, rate: 30000 },
  ]);
  t.match(
    await code(() =>
      draftStockTransferFromOrder(fyo, { schemaName: PO, name: po })
    ),
    /ORDER_NOT_OPEN .* is draft/,
    'a draft order makes nothing'
  );
  await confirmOrder(fyo, { schemaName: PO, name: po, ...who });
  const receipt = await draftStockTransferFromOrder(fyo, {
    schemaName: PO,
    name: po,
    date: '2026-04-02',
  });
  t.equal(
    receipt.schemaName,
    ModelNameEnum.PurchaseReceipt,
    'a purchase receipt'
  );
  const rec = await getDoc<StockTransfer>(receipt.schemaName, receipt.name);
  t.deepEqual(
    [
      rec.order,
      rec.items!.map((r) => [r.orderItem, r.quantity, r.rate!.float]),
    ],
    [po, [[(await getDoc<Order>(PO, po)).items![0].name, 20, 30000]]],
    'it names the order and its line; quantity and rate from the order'
  );
  t.deepEqual(
    (await progressOf(PO, po))[0],
    {
      ordered: 20,
      delivered: 0,
      deliveryReturned: 0,
      deliveryDrafts: 20,
      billed: 0,
      billingReturned: 0,
      billingDrafts: 0,
    },
    'the draft shows apart, not delivered'
  );
  t.match(
    await code(() =>
      draftStockTransferFromOrder(fyo, { schemaName: PO, name: po })
    ),
    /NOTHING_LEFT/,
    'drafting again: nothing left (the draft holds it)'
  );
  await submit(receipt.schemaName, receipt.name);
  const bill = await draftInvoiceFromOrder(fyo, {
    schemaName: PO,
    name: po,
    date: '2026-04-03',
  });
  await submit(bill.schemaName, bill.name);
  t.deepEqual(
    (await progressOf(PO, po))[0],
    {
      ordered: 20,
      delivered: 20,
      deliveryReturned: 0,
      deliveryDrafts: 0,
      billed: 20,
      billingReturned: 0,
      billingDrafts: 0,
    },
    'received 20, billed 20'
  );
});

let so = '';
let soLine = '';
let inv = '';
test('a sales order: invoice 10 of 10; its shipment carries the order', async (t) => {
  so = await newOrder(SO, 'Khách Đơn', [
    { item: 'Hàng Kho', quantity: 10, rate: 50000 },
  ]);
  await confirmOrder(fyo, { schemaName: SO, name: so, ...who });
  soLine = (await getDoc<Order>(SO, so)).items![0].name!;
  const made = await draftInvoiceFromOrder(fyo, {
    schemaName: SO,
    name: so,
    date: '2026-04-05',
  });
  inv = made.name;
  const doc = await getDoc<Invoice>(ModelNameEnum.SalesInvoice, inv);
  t.deepEqual(
    [
      doc.order,
      doc.items!.map((r) => [r.orderItem, r.quantity, r.rate!.float]),
    ],
    [so, [[soLine, 10, 50000]]],
    "the invoice names the order and its line, at the order's rate"
  );
  await doc.submit();
  const ship = await draftStockTransferFromInvoice(fyo, {
    invoiceType: ModelNameEnum.SalesInvoice,
    invoice: inv,
    date: '2026-04-06',
  });
  const shipment = await getDoc<StockTransfer>(ship.schemaName, ship.name);
  t.deepEqual(
    [shipment.order, shipment.items!.map((r) => [r.orderItem, r.quantity])],
    [so, [[soLine, 10]]],
    'a shipment made from the invoice (#19) carries the order link the same way'
  );
  await shipment.submit();
  t.deepEqual(
    (await progressOf(SO, so))[0],
    {
      ordered: 10,
      delivered: 10,
      deliveryReturned: 0,
      deliveryDrafts: 0,
      billed: 10,
      billingReturned: 0,
      billingDrafts: 0,
    },
    'delivered 10, billed 10'
  );
  t.match(
    await code(() =>
      draftInvoiceFromOrder(fyo, {
        schemaName: SO,
        name: so,
        lines: [{ orderItem: soLine, quantity: 1 }],
      })
    ),
    /OVER_ORDER .*ordered 10, billed 10, in drafts 0; 1 asked, 0 left/,
    'billing one more: refused, naming the line'
  );
});

test('lead r28: return 3 → billed 7, returned 3, 3 more billable (a replacement)', async (t) => {
  const source = await getDoc<Invoice>(ModelNameEnum.SalesInvoice, inv);
  const note = (withReturnReason(await source.getReturnDoc()))!;
  await note.items![0].set('quantity', -3);
  await note.sync();
  t.deepEqual(
    [note.order, note.items!.map((r) => r.orderItem)],
    [so, [soLine]],
    'the credit note keeps the order and its line'
  );
  await note.submit();
  t.deepEqual(
    (await progressOf(SO, so))[0],
    {
      ordered: 10,
      delivered: 10,
      deliveryReturned: 0,
      deliveryDrafts: 0,
      billed: 7,
      billingReturned: 3,
      billingDrafts: 0,
    },
    'billed 7 net, returned 3 shown'
  );
  const again = await draftInvoiceFromOrder(fyo, {
    schemaName: SO,
    name: so,
    date: '2026-04-08',
    lines: [{ orderItem: soLine, quantity: 3 }],
  });
  t.equal(again.lines[0].quantity, 3, '3 billed again');
  t.match(
    await code(() =>
      draftInvoiceFromOrder(fyo, {
        schemaName: SO,
        name: so,
        lines: [{ orderItem: soLine, quantity: 1 }],
      })
    ),
    /OVER_ORDER .*billed 7, in drafts 3; 1 asked, 0 left/,
    'the draft holds the 3: one more refused'
  );
  t.match(
    await code(() =>
      amendOrder(fyo, {
        schemaName: SO,
        name: so,
        ...who,
        lines: [{ orderItem: soLine, quantity: 6 }],
      })
    ),
    /below what is already delivered or billed \(10\)/,
    'amend below what is delivered: refused'
  );
  t.match(
    await code(() => cancelOrder(fyo, { schemaName: SO, name: so, ...who })),
    /documents made from it have posted/,
    'cancel after posting: refused'
  );
  await closeOrder(fyo, { schemaName: SO, name: so, ...who });
  t.match(
    await code(() => draftInvoiceFromOrder(fyo, { schemaName: SO, name: so })),
    /NOTHING_LEFT .* is closed, and nothing that was delivered/,
    'a closed order, delivered and billed: nothing left to invoice'
  );
});

test('a quote becomes a sales order: lines, rates and the quote link', async (t) => {
  const quote = fyo.doc.getNewDoc(ModelNameEnum.SalesQuote, {
    party: 'Khách Đơn',
    date: '2026-04-09',
  }) as Invoice;
  await quote.append('items', {
    item: 'Hàng Kho',
    quantity: 4,
    rate: fyo.pesa(48000),
  });
  await quote.sync();
  await quote.submit();
  const out = await convertQuoteToOrder(fyo, {
    quote: quote.name!,
    date: '2026-04-10',
  });
  const order = await getDoc<Order>(SO, out.name);
  t.deepEqual(
    [
      (order as Any).quote,
      order.status,
      order.items!.map((l) => [l.item, l.quantity, l.rate!.float]),
    ],
    [quote.name, 'draft', [['Hàng Kho', 4, 48000]]],
    "a draft order with the quote's lines and rates"
  );
});

test('lead r32 item 2: made lines keep the unit as ordered (2 Thùng, quantity 24)', async (t) => {
  await fyo.doc.getNewDoc('UOM', { name: 'Thùng', isWhole: true }).sync();
  const item = fyo.doc.getNewDoc(ModelNameEnum.Item, {
    name: 'Hàng Hộp',
    rate: fyo.pesa(10000),
    for: 'Both',
    trackItem: true,
    incomeAccount: accountName('5113-05'),
  });
  await item.append('uomConversions', { uom: 'Thùng', conversionFactor: 12 });
  await item.sync();
  const o = fyo.doc.getNewDoc(SO, {
    party: 'Khách Đơn',
    date: '2026-04-20',
  }) as Order;
  await o.append('items', {
    item: 'Hàng Hộp',
    transferUnit: 'Thùng',
    transferQuantity: 2,
    rate: fyo.pesa(10000),
  });
  await o.sync();
  t.deepEqual(
    [
      o.items![0].transferUnit,
      o.items![0].transferQuantity,
      o.items![0].quantity,
    ],
    ['Thùng', 2, 24],
    'the order: 2 Thùng = 24 in the stock unit'
  );
  await confirmOrder(fyo, { schemaName: SO, name: o.name!, ...who });
  const made = await draftInvoiceFromOrder(fyo, {
    schemaName: SO,
    name: o.name!,
    date: '2026-04-21',
  });
  const inv = await getDoc<Invoice>(ModelNameEnum.SalesInvoice, made.name);
  t.deepEqual(
    inv.items!.map((r) => [
      r.transferUnit,
      r.transferQuantity,
      r.quantity,
      r.amount!.float,
    ]),
    [['Thùng', 2, 24, 240000]],
    'the invoice reads "2 Thùng", quantity 24, amount 240,000'
  );
  const shipped = await draftStockTransferFromOrder(fyo, {
    schemaName: SO,
    name: o.name!,
    date: '2026-04-21',
  });
  const shp = await getDoc<StockTransfer>(ModelNameEnum.Shipment, shipped.name);
  t.deepEqual(
    shp.items!.map((r) => [r.transferUnit, r.transferQuantity, r.quantity]),
    [['Thùng', 2, 24]],
    'the shipment the same'
  );

  const half = fyo.doc.getNewDoc(SO, {
    party: 'Khách Đơn',
    date: '2026-04-22',
  }) as Order;
  await half.append('items', {
    item: 'Hàng Hộp',
    transferUnit: 'Thùng',
    transferQuantity: 1,
    rate: fyo.pesa(10000),
  });
  await half.sync();
  await confirmOrder(fyo, { schemaName: SO, name: half.name!, ...who });
  const halfLine = (await getDoc<Order>(SO, half.name!)).items![0].name!;
  const part = await draftInvoiceFromOrder(fyo, {
    schemaName: SO,
    name: half.name!,
    date: '2026-04-22',
    lines: [{ orderItem: halfLine, quantity: 5 }],
  });
  const partInv = await getDoc<Invoice>(ModelNameEnum.SalesInvoice, part.name);
  t.deepEqual(
    partInv.items!.map((r) => [r.transferUnit, r.quantity]),
    [['Unit', 5]],
    '5 of a Thùng of 12 is no whole Thùng: the stock unit'
  );
});

test('cleanup', async () => {
  await fyo.close();
});
