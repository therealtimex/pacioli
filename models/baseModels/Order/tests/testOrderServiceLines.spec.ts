/**
 * Pacioli (#47, lead core2-task r39, found by ui-dev): a line whose item
 * isn't stock-tracked (a service) has no delivery side. Progress reports it
 * deliveryTracked false, delivered null, nothing to deliver; the order's
 * "delivered" counts tracked lines only, so a services-only order follows
 * billing alone; draftStockTransferFromOrder never ships a service.
 * Tracking is read from the item as it is now, except that a line with
 * deliveries already made stays tracked. Synthetic VND company (rule 9).
 */
import { invokeAgentTool } from 'agent-tools/invoke';
import { accountName, setupVnTestFyo } from 'agent-tools/tests/vnFixture';
import type { StockTransfer } from 'models/inventory/StockTransfer';
import { ModelNameEnum } from 'models/types';
import test from 'tape';
import { getTestFyo } from 'tests/helpers';
import { Order } from '../Order';
import { confirmOrder } from '../orderActions';
import {
  draftInvoiceFromOrder,
  draftStockTransferFromOrder,
} from '../orderDocuments';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;
const fyo = getTestFyo();
setupVnTestFyo(fyo, __filename, { fiscalYear: 2026 });

const SO = ModelNameEnum.SalesOrder;
const who = { by: 'order-agent', reason: 'thử nghiệm' };
const code = async (fn: () => Promise<unknown>) => {
  try {
    await fn();
  } catch (e) {
    return `${String((e as Any).code ?? '')} ${(e as Error).message}`;
  }
  return 'not refused';
};
const view = async (order: string) =>
  ((await invokeAgentTool(fyo, 'get_order', { order })).result as Any).order
    .progress;
const confirmed = async (lines: { item: string; quantity: number }[]) => {
  const o = fyo.doc.getNewDoc(SO, {
    party: 'Khách DV',
    date: '2026-06-01',
  }) as Order;
  for (const l of lines) {
    await o.append('items', { item: l.item, transferQuantity: l.quantity });
  }
  await o.sync();
  await confirmOrder(fyo, { schemaName: SO, name: o.name!, ...who });
  return (await fyo.doc.getDoc(SO, o.name!, {
    skipDocumentCache: true,
  })) as Order;
};
const submit = async (schema: string, name: string) =>
  (await fyo.doc.getDoc(schema, name, { skipDocumentCache: true })).submit();

test('masters: a service, a stocked item (with stock), a customer', async () => {
  await fyo.doc
    .getNewDoc(ModelNameEnum.Party, {
      name: 'Khách DV',
      role: 'Customer',
      defaultAccount: accountName('131'),
    })
    .sync();
  await fyo.doc
    .getNewDoc(ModelNameEnum.Item, {
      name: 'Tư Vấn',
      rate: fyo.pesa(100000),
      for: 'Sales',
      itemType: 'Service',
      incomeAccount: accountName('5113-05'),
    })
    .sync();
  await fyo.doc
    .getNewDoc(ModelNameEnum.Item, {
      name: 'Hàng DV',
      rate: fyo.pesa(50000),
      for: 'Both',
      trackItem: true,
      incomeAccount: accountName('5113-05'),
    })
    .sync();
  const location = fyo.singles.InventorySettings?.defaultLocation as string;
  const rec = fyo.doc.getNewDoc(ModelNameEnum.PurchaseReceipt, {
    party: 'Khách DV',
    date: '2026-05-01',
  }) as StockTransfer;
  await rec.append('items', {
    item: 'Hàng DV',
    quantity: 20,
    rate: fyo.pesa(30000),
    location,
  });
  await rec.sync();
  await rec.submit();
});

test('a services-only order: nothing to deliver, "to bill", then completed', async (t) => {
  const o = await confirmed([{ item: 'Tư Vấn', quantity: 2 }]);
  const p = await view(o.name!);
  t.deepEqual(
    [
      p.lines[0].deliveryTracked,
      p.lines[0].delivered,
      p.lines[0].toDeliver,
      p.state,
      p.toDeliver,
      p.toBill,
    ],
    [false, null, 0, 'to bill', false, true],
    // #75 (lead r128): was 'delivered'; a services-only order now says what
    // is left, billing.
    'confirmed: no delivery side, nothing to deliver; state to bill'
  );
  t.match(
    await code(() =>
      draftStockTransferFromOrder(fyo, { schemaName: SO, name: o.name! })
    ),
    /^NOTHING_TO_DELIVER .* has no stock-tracked line/,
    'no shipment drafted for services, in words'
  );
  const inv = await draftInvoiceFromOrder(fyo, {
    schemaName: SO,
    name: o.name!,
    date: '2026-06-02',
  });
  await submit(ModelNameEnum.SalesInvoice, inv.name);
  const after = await view(o.name!);
  t.deepEqual(
    [after.state, after.toBill, after.toDeliver],
    ['completed', false, false],
    'fully billed: completed'
  );
});

test('a mixed order: the service line never holds "to deliver"', async (t) => {
  const o = await confirmed([
    { item: 'Tư Vấn', quantity: 1 },
    { item: 'Hàng DV', quantity: 3 },
  ]);
  const service = o.items![0].name!;
  t.match(
    await code(() =>
      draftStockTransferFromOrder(fyo, {
        schemaName: SO,
        name: o.name!,
        lines: [{ orderItem: service, quantity: 1 }],
      })
    ),
    /^NOT_DELIVERED .* is a service: it is billed, not delivered/,
    'asking to ship the service line: refused'
  );
  const shp = await draftStockTransferFromOrder(fyo, {
    schemaName: SO,
    name: o.name!,
    date: '2026-06-03',
  });
  t.deepEqual(
    shp.lines.map((l) => [l.item, l.quantity]),
    [['Hàng DV', 3]],
    'the shipment carries the stocked line only'
  );
  await submit(ModelNameEnum.Shipment, shp.name);
  const p = await view(o.name!);
  t.deepEqual(
    [
      p.lines.map((l: Any) => [l.item, l.delivered, l.toDeliver]),
      p.state,
      p.toDeliver,
    ],
    [
      [
        ['Tư Vấn', null, 0],
        ['Hàng DV', 3, 0],
      ],
      'delivered',
      false,
    ],
    'the stocked line shipped: delivered, the service line not holding it open'
  );
});

test('tracking read from the item now; a line with deliveries stays tracked', async (t) => {
  const o = await confirmed([{ item: 'Hàng DV', quantity: 2 }]);
  const tracked = (await view(o.name!)).lines[0].deliveryTracked;
  const item = await fyo.doc.getDoc(ModelNameEnum.Item, 'Hàng DV', {
    skipDocumentCache: true,
  });
  await item.setAndSync({ trackItem: false });
  const untracked = await view(o.name!);
  t.deepEqual(
    [tracked, untracked.lines[0].deliveryTracked, untracked.lines[0].toDeliver],
    [true, false, 0],
    'the item switched off after the order, nothing delivered: no delivery side now'
  );
  // lead core2-task r110 (my r92 (3); milestone v0.4.4 note 1): an order
  // with no stock-tracked line, a tracked-off product included, reads
  // "to bill", with the line's figure still to bill.
  t.deepEqual(
    [
      untracked.lines[0].toBill,
      untracked.deliverySide,
      untracked.state,
      untracked.toDeliver,
      untracked.toBill,
    ],
    [2, false, 'to bill', false, true],
    'a tracked-off product: 2 to bill on its line; the order has no delivery side and reads "to bill"'
  );
  await item.setAndSync({ trackItem: true });
  await draftStockTransferFromOrder(fyo, {
    schemaName: SO,
    name: o.name!,
    date: '2026-06-04',
  });
  await item.setAndSync({ trackItem: false });
  const withDraft = await view(o.name!);
  t.deepEqual(
    [withDraft.lines[0].deliveryTracked, withDraft.lines[0].deliveryDrafts],
    [true, 2],
    'switched off with a shipment drafted for it: still tracked, the draft shown'
  );
  await item.setAndSync({ trackItem: true });
});

test('cleanup', async () => {
  await fyo.close();
});
