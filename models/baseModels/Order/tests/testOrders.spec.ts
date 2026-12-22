/**
 * Pacioli (#47): orders — totals as an invoice would compute them, the
 * status moved only by the audited actions, a confirmed order changed only
 * by an amendment. Synthetic VND company (TT133); all names and figures are
 * made up (shared rule 9).
 */
import { accountName, setupVnTestFyo } from 'agent-tools/tests/vnFixture';
import { ModelNameEnum } from 'models/types';
import test from 'tape';
import { getTestFyo } from 'tests/helpers';
import {
  amendOrder,
  cancelOrder,
  closeOrder,
  confirmOrder,
} from '../orderActions';
import { Order } from '../Order';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;
const fyo = getTestFyo();
setupVnTestFyo(fyo, __filename, { fiscalYear: 2026 });

const SO = ModelNameEnum.SalesOrder;
const PO = ModelNameEnum.PurchaseOrder;
const refused = async (fn: () => Promise<unknown>) => {
  try {
    await fn();
  } catch (e) {
    return (e as Error).message;
  }
  return 'not refused';
};
const audits = async (target: string) =>
  (await fyo.db.getAllRaw(ModelNameEnum.AuditRecord, {
    fields: ['kind', 'source', 'note', 'before', 'after'],
    filters: { targetName: target },
    orderBy: 'name',
    order: 'asc',
  })) as Any[];
const reload = async (schema: string, name: string) =>
  (await fyo.doc.getDoc(schema, name, { skipDocumentCache: true })) as Order;

test('masters: a customer, a supplier, an item, VAT 10%', async () => {
  await fyo.doc
    .getNewDoc(ModelNameEnum.Party, {
      name: 'Khách Đặt Hàng',
      role: 'Customer',
      defaultAccount: accountName('131'),
    })
    .sync();
  await fyo.doc
    .getNewDoc(ModelNameEnum.Party, {
      name: 'NCC Đặt Hàng',
      role: 'Supplier',
      defaultAccount: accountName('331'),
    })
    .sync();
  await fyo.doc
    .getNewDoc('Tax', {
      name: 'GTGT 10 Đơn',
      details: [{ account: accountName('33311'), rate: 10 }],
    })
    .sync();
  await fyo.doc
    .getNewDoc(ModelNameEnum.Item, {
      name: 'Hàng Đặt',
      rate: fyo.pesa(100001),
      for: 'Both',
      incomeAccount: accountName('5113-05'),
      expenseAccount: accountName('64227'),
      tax: 'GTGT 10 Đơn',
    })
    .sync();
});

let so = '';
test('a sales order: SO-, a draft, totals as an invoice computes them', async (t) => {
  const doc = fyo.doc.getNewDoc(SO, {
    party: 'Khách Đặt Hàng',
    date: '2026-03-02',
  }) as Order;
  await doc.append('items', { item: 'Hàng Đặt', transferQuantity: 3 });
  await doc.sync();
  so = doc.name!;
  t.ok(so.startsWith('SO-'), `named ${so}`);
  t.equal(doc.status, 'draft', 'a draft');
  t.equal(doc.items![0].rate!.float, 100001, "the item's rate");
  t.equal(doc.items![0].quantity, 3, 'quantity in the stock unit');
  t.equal(doc.netTotal!.float, 300003, 'net 300,003');
  t.deepEqual(
    (doc.taxes ?? []).map((r) => [r.account, r.rate, r.amount!.float]),
    [[accountName('33311'), 10, 30000]],
    'VAT 30,000.3 rounded to the đồng: 30,000'
  );
  t.equal(doc.grandTotal!.float, 330003, 'grand 330,003');
  t.equal(
    fyo.singles.Defaults?.salesOrderNumberSeries,
    'SO-',
    "a new company's default series"
  );
  await doc.setAndSync({ terms: 'Giao trong tuần' });
  t.pass('a draft is edited freely');
});

test('the status is not set by hand', async (t) => {
  const doc = fyo.doc.getNewDoc(SO, {
    party: 'Khách Đặt Hàng',
    date: '2026-03-03',
    status: 'confirmed',
  }) as Order;
  await doc.append('items', { item: 'Hàng Đặt', transferQuantity: 1 });
  t.match(
    await refused(() => doc.sync()),
    /A new order is a draft/,
    'a new order made confirmed: refused'
  );
  const draft = await reload(SO, so);
  await draft.set('status', 'closed');
  t.match(
    await refused(() => draft.sync()),
    /changes only by/,
    'a draft set to closed by hand: refused'
  );
});

test('confirm: recorded; a confirmed order is not saved by hand', async (t) => {
  const out = await confirmOrder(fyo, {
    schemaName: SO,
    name: so,
    by: 'order-agent',
    reason: 'khách đã đồng ý',
  });
  t.equal(out.status, 'confirmed', 'confirmed');
  const a = await audits(so);
  t.deepEqual(
    a.map((r) => [r.kind, r.source]),
    [['OrderConfirmed', 'core:confirmOrder']],
    'one OrderConfirmed record'
  );
  t.deepEqual(
    JSON.parse(a[0].note),
    { by: 'order-agent', reason: 'khách đã đồng ý' },
    'who and why'
  );
  const doc = await reload(SO, so);
  await doc.set('terms', 'đổi điều khoản');
  t.match(
    await refused(() => doc.sync()),
    /is confirmed: it changes only by amending, closing or cancelling it/,
    'a plain save: refused'
  );
  t.match(
    await refused(() =>
      confirmOrder(fyo, { schemaName: SO, name: so, by: 'order-agent' })
    ),
    /is confirmed: it can't be confirmed/,
    'confirmed twice: refused'
  );
});

test('amend: quantities, rates and new lines, with a reason; recorded', async (t) => {
  const line = (await reload(SO, so)).items![0].name!;
  t.match(
    await refused(() =>
      amendOrder(fyo, {
        schemaName: SO,
        name: so,
        by: 'order-agent',
        lines: [{ orderItem: line, quantity: 5 }],
      })
    ),
    /needs a reason/,
    'no reason: refused'
  );
  await amendOrder(fyo, {
    schemaName: SO,
    name: so,
    by: 'order-agent',
    reason: 'khách đặt thêm',
    lines: [
      { orderItem: line, quantity: 5, rate: 90000 },
      { item: 'Hàng Đặt', quantity: 1 },
    ],
  });
  const doc = await reload(SO, so);
  t.deepEqual(
    doc.items!.map((l) => [l.quantity, l.rate!.float, l.amount!.float]),
    [
      [5, 90000, 450000],
      [1, 100001, 100001],
    ],
    'the line changed, a line added'
  );
  t.equal(doc.grandTotal!.float, 605001, 'totals recomputed: 550,001 + 55,000');
  const a = (await audits(so)).filter((r) => r.kind === 'OrderAmended');
  t.equal(a.length, 1, 'one OrderAmended record');
  t.deepEqual(
    [JSON.parse(a[0].before).lines.length, JSON.parse(a[0].after).lines.length],
    [1, 2],
    'before and after'
  );
});

test('close, then nothing else; cancel a draft', async (t) => {
  t.match(
    await refused(() =>
      closeOrder(fyo, { schemaName: SO, name: so, by: 'order-agent' })
    ),
    /needs a reason/,
    'close without a reason: refused'
  );
  await closeOrder(fyo, {
    schemaName: SO,
    name: so,
    by: 'order-agent',
    reason: 'khách không lấy phần còn lại',
  });
  const doc = await reload(SO, so);
  t.deepEqual(
    [doc.status, doc.statusReason],
    ['closed', 'khách không lấy phần còn lại'],
    'closed, with its reason'
  );
  for (const [label, fn] of [
    [
      'amend',
      () =>
        amendOrder(fyo, {
          schemaName: SO,
          name: so,
          by: 'a',
          reason: 'r',
          lines: [],
        }),
    ],
    ['cancel', () => cancelOrder(fyo, { schemaName: SO, name: so, by: 'a' })],
  ] as const) {
    t.match(
      await refused(fn),
      /is closed: it can't be/,
      `${label} a closed order: refused`
    );
  }

  const po = fyo.doc.getNewDoc(PO, {
    party: 'NCC Đặt Hàng',
    date: '2026-03-04',
  }) as Order;
  await po.append('items', {
    item: 'Hàng Đặt',
    transferQuantity: 2,
    rate: fyo.pesa(80000),
    tax: 'VAT-10-IN',
  });
  await po.sync();
  t.ok(po.name!.startsWith('PO-'), `a purchase order ${po.name!}`);
  await cancelOrder(fyo, {
    schemaName: PO,
    name: po.name!,
    by: 'order-agent',
    reason: 'đặt nhầm',
  });
  t.equal(
    (await reload(PO, po.name!)).status,
    'cancelled',
    'a draft cancelled'
  );
  t.deepEqual(
    (await audits(po.name!)).map((r) => r.kind),
    ['OrderCancelled'],
    'recorded'
  );
});

test("#30's rule (lead r32 item 1): a template an order line names is frozen", async (t) => {
  await fyo.doc
    .getNewDoc('Tax', {
      name: 'GTGT 8 Đơn',
      details: [{ account: accountName('33311'), rate: 8 }],
    })
    .sync();
  const o = fyo.doc.getNewDoc(SO, {
    party: 'Khách Đặt Hàng',
    date: '2026-03-05',
  }) as Order;
  await o.append('items', {
    item: 'Hàng Đặt',
    transferQuantity: 1,
    tax: 'GTGT 8 Đơn',
  });
  await o.sync();
  const tax = (await fyo.doc.getDoc('Tax', 'GTGT 8 Đơn', {
    skipDocumentCache: true,
  })) as Any;
  await tax.details[0].set('rate', 10);
  const message = await refused(() => tax.sync());
  t.match(
    message,
    /Tax template "GTGT 8 Đơn" is used on 1 document/,
    'only a draft order uses it: its rate cannot change (TAX_TEMPLATE_IN_USE)'
  );
});

test('cleanup', async () => {
  await fyo.close();
});
