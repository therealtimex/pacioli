/**
 * Pacioli: a closed order is invoiced for what was delivered on it, and for
 * nothing more, both for sales and for purchases (closedBilling.ts). What a
 * draft offers and the most that posts are finance-architect's table: each
 * history is made with documents, and the numbers beside it were worked out
 * by hand. Synthetic company; rule 9.
 */
import { accountName, setupVnTestFyo } from 'agent-tools/tests/vnFixture';
import type { Invoice } from 'models/baseModels/Invoice/Invoice';
import type { StockTransfer } from 'models/inventory/StockTransfer';
import { ModelNameEnum } from 'models/types';
import test from 'tape';
import { closeTestFyo, getTestFyo, withReturnReason } from 'tests/helpers';
import type { Order } from '../Order';
import { orderCheckDocs, orderQuantityProblems } from '../orderChecks';
import { closeOrder, confirmOrder } from '../orderActions';
import type { OrderRef } from '../orderActions';
import {
  draftInvoiceFromOrder,
  draftStockTransferFromOrder,
} from '../orderDocuments';

const fyo = getTestFyo();
setupVnTestFyo(fyo, __filename, { fiscalYear: 2026 });
const who = { by: 'tro-ly', reason: 'thử nghiệm' };
const CUSTOMER = 'Khách Mẫu';
const SUPPLIER = 'NCC Mẫu';
const GOODS = 'Bàn Mẫu';
const SERVICE = 'Lắp Đặt Mẫu';
type Side = OrderRef['schemaName'];
const SIDES: Side[] = [ModelNameEnum.SalesOrder, ModelNameEnum.PurchaseOrder];

const fresh = <T>(schemaName: string, name: string) =>
  fyo.doc.getDoc(schemaName, name, {
    skipDocumentCache: true,
  }) as unknown as Promise<T>;
const words = async (f: () => Promise<unknown>) => {
  try {
    await f();
  } catch (e) {
    return `${String((e as { code?: string }).code ?? '')} ${
      (e as Error).message
    }`;
  }
  return 'passed';
};

/** One order for 10 of the goods (and a service), and what happens on it. */
async function company(schemaName: Side) {
  const party = schemaName === ModelNameEnum.SalesOrder ? CUSTOMER : SUPPLIER;
  const o = fyo.doc.getNewDoc(schemaName, {
    party,
    date: '2026-05-01',
  }) as Order;
  for (const item of [GOODS, SERVICE])
    await o.append('items', {
      item,
      transferQuantity: 10,
      rate: fyo.pesa(1000),
    });
  await o.sync();
  const ref = { schemaName, name: o.name! };
  await confirmOrder(fyo, { ...ref, ...who });
  const [goods, service] = (
    await fresh<Order>(schemaName, ref.name)
  ).items!.map((l) => l.name!);
  const invoiceType =
    schemaName === 'SalesOrder'
      ? ModelNameEnum.SalesInvoice
      : ModelNameEnum.PurchaseInvoice;
  const transferType =
    schemaName === 'SalesOrder'
      ? ModelNameEnum.Shipment
      : ModelNameEnum.PurchaseReceipt;
  const draft = (quantity?: number, orderItem = goods) =>
    draftInvoiceFromOrder(fyo, {
      ...ref,
      date: '2026-05-06',
      ...(quantity ? { lines: [{ orderItem, quantity }] } : {}),
    });
  /** An invoice made by hand: nothing asks here how much is left. */
  const byHand = async (quantity: number, orderItem = goods) => {
    const doc = fyo.doc.getNewDoc(invoiceType, {
      party,
      date: '2026-05-06',
      order: ref.name,
    }) as Invoice;
    await doc.append('items', {
      item: orderItem === goods ? GOODS : SERVICE,
      quantity,
      rate: fyo.pesa(1000),
      orderItem,
    });
    await doc.sync();
    return doc.name!;
  };
  const submit = async (type: string, name: string) => {
    await (await fresh<Invoice>(type, name)).submit();
    return name;
  };
  const back = async (type: string, name: string, quantity: number) => {
    const doc = withReturnReason(
      (await (await fresh<Invoice>(type, name)).getReturnDoc())!
    );
    await doc.items![0].set('quantity', -quantity);
    await doc.sync();
    return submit(type, doc.name!);
  };
  return {
    ref,
    service,
    invoiceType,
    draft,
    byHand,
    post: (name: string) => submit(invoiceType, name),
    deliver: async (quantity: number) => {
      const d = await draftStockTransferFromOrder(fyo, {
        ...ref,
        date: '2026-05-03',
        location: 'Kho Mẫu',
        lines: [{ orderItem: goods, quantity }],
      });
      return submit(transferType, d.name);
    },
    goodsBack: (name: string, n: number) => back(transferType, name, n),
    invoice: async (n: number) => submit(invoiceType, await byHand(n)),
    note: (name: string, n: number) => back(invoiceType, name, n),
    /** A credit or debit note on `n` units that only lowers their price. */
    lower: (name: string, n: number) => back(invoiceType, name, n),
    cancel: async (name: string) =>
      (await fresh<StockTransfer>(invoiceType, name)).cancel(),
    close: () => closeOrder(fyo, { ...ref, ...who }),
  };
}
type Company = Awaited<ReturnType<typeof company>>;

test('masters', async (t) => {
  for (const [name, role, code] of [
    [CUSTOMER, 'Customer', '131'],
    [SUPPLIER, 'Supplier', '331'],
  ])
    await fyo.doc
      .getNewDoc('Party', { name, role, defaultAccount: accountName(code) })
      .sync();
  await fyo.doc.getNewDoc('Location', { name: 'Kho Mẫu' }).sync();
  for (const [name, more] of [
    [GOODS, { itemType: 'Product', trackItem: true }],
    [SERVICE, { itemType: 'Service', trackItem: false }],
  ] as const)
    await fyo.doc
      .getNewDoc('Item', {
        name,
        rate: fyo.pesa(1000),
        for: 'Both',
        incomeAccount: accountName('5111'),
        expenseAccount: accountName(name === GOODS ? '3389' : '64227'),
        ...more,
      })
      .sync();
  const stock = fyo.doc.getNewDoc('PurchaseReceipt', {
    party: SUPPLIER,
    date: '2026-04-01',
  }) as StockTransfer;
  await stock.append('items', {
    item: GOODS,
    location: 'Kho Mẫu',
    quantity: 1000,
    rate: fyo.pesa(500),
  });
  await stock.sync();
  await stock.submit();
  t.end();
});

/** What happened, then what a draft offers and the most that posts. */
const HISTORIES: [string, (c: Company) => Promise<unknown>, number, number][] =
  [
    ['4 delivered', (c) => c.deliver(4), 4, 4],
    ['nothing delivered', () => Promise.resolve(), 0, 0],
    [
      '4 delivered, 1 back, not invoiced',
      async (c) => c.goodsBack(await c.deliver(4), 1),
      3,
      4,
    ],
    [
      '4 delivered and invoiced',
      async (c) => {
        await c.deliver(4);
        await c.invoice(4);
      },
      0,
      0,
    ],
    [
      '4 invoiced, 1 back, its note',
      async (c) => {
        const s = await c.deliver(4);
        const i = await c.invoice(4);
        await c.goodsBack(s, 1);
        await c.note(i, 1);
      },
      0,
      0,
    ],
    [
      '4 invoiced, 1 back, no note yet',
      async (c) => {
        const s = await c.deliver(4);
        await c.invoice(4);
        await c.goodsBack(s, 1);
      },
      0,
      0,
    ],
    [
      '4 invoiced, a note for 1, the goods not back yet',
      async (c) => {
        await c.deliver(4);
        await c.note(await c.invoice(4), 1);
      },
      0,
      0,
    ],
    [
      '4 invoiced, a note for a lower price on the 4',
      async (c) => {
        await c.deliver(4);
        await c.lower(await c.invoice(4), 4);
      },
      0,
      0,
    ],
    [
      '2 of 4 invoiced, a note for a lower price on the 2',
      async (c) => {
        await c.deliver(4);
        await c.lower(await c.invoice(2), 2);
      },
      2,
      2,
    ],
    [
      '4 invoiced, 1 back with its note, 1 sent again',
      async (c) => {
        const s = await c.deliver(4);
        const i = await c.invoice(4);
        await c.goodsBack(s, 1);
        await c.note(i, 1);
        await c.deliver(1);
      },
      1,
      1,
    ],
    [
      '4 delivered, and an invoice for them cancelled',
      async (c) => {
        await c.deliver(4);
        await c.cancel(await c.invoice(4));
      },
      4,
      4,
    ],
    [
      '10 invoiced before the goods, 4 delivered',
      async (c) => {
        await c.invoice(10);
        await c.deliver(4);
      },
      0,
      0,
    ],
  ];

for (const side of SIDES)
  test(`${side}: what a draft offers, and the most that posts`, async (t) => {
    for (const [what, happen, offered, most] of HISTORIES) {
      const c = await company(side);
      await happen(c);
      await c.close();
      if (offered) {
        const d = await c.draft();
        const made = await fresh<Invoice>(d.schemaName, d.name);
        t.deepEqual(
          made.items!.map((l) => [l.item, l.quantity]),
          [[GOODS, offered]],
          `${what}: ${offered} offered, no service`
        );
        await made.delete();
      } else
        t.match(
          await words(() => c.draft()),
          /NOTHING_LEFT .* is closed, .*Lắp Đặt Mẫu/,
          `${what}: nothing offered`
        );
      t.match(
        await words(() => c.draft(most + 1)),
        /OVER_ORDER .* is closed, so only what was delivered/,
        `${what}: ${most + 1} asked for: refused`
      );
      const over = await c.byHand(most + 1);
      t.match(
        await words(() => c.post(over)),
        /is closed, so only what was (shipped|received) can be invoiced/,
        `${what}: ${most + 1} by hand: refused at posting`
      );
      if (!most) continue;
      t.equal(
        await words(async () => c.post(await c.byHand(most))),
        'passed',
        `${what}: ${most} post`
      );
      t.match(
        await words(async () => c.post(await c.byHand(1))),
        /is closed, so only what was/,
        `${what}: and not one more after them`
      );
    }
    t.end();
  });

for (const side of SIDES)
  test(`${side}: drafts, two at once, and the other refusals`, async (t) => {
    const c = await company(side);
    const s = await c.deliver(4);
    const early = await c.byHand(4);
    const many = await c.byHand(5);
    await c.close();
    t.match(
      await words(() => c.draft()),
      /NOTHING_LEFT/,
      'what is in drafts is not offered again'
    );
    const [three, two] = [await c.byHand(3), await c.byHand(2)];
    const at = (names: string[]) =>
      orderCheckDocs(
        fyo,
        names.map((name) => ({ schemaName: c.invoiceType, name }))
      ).then((docs) => orderQuantityProblems(fyo, docs));
    t.deepEqual(await at([three]), [], '3 alone');
    t.deepEqual(await at([two]), [], '2 alone');
    const both = await at([three, two]);
    t.equal(both.length, 1, 'not both in one batch');
    t.ok(both[0].includes('4 ') && both[0].includes('3 invoiced before'));
    t.match(
      await words(() => c.post(many)),
      /is closed, so only what was/,
      'one drafted before the close, for more than came: refused'
    );
    t.equal(
      await words(() => c.post(early)),
      'passed',
      'one drafted before the close, for what came: posts'
    );
    t.match(
      await words(() => c.draft(1, c.service)),
      /ORDER_NOT_OPEN .*can't see whether Lắp Đặt Mẫu was done/,
      'a service: refused, with the way out'
    );
    t.match(
      await words(async () => c.post(await c.byHand(1, c.service))),
      /can't see whether Lắp Đặt Mẫu was done\. Make an invoice of its own for it, not from the order\./,
      'at posting too'
    );
    t.match(
      await words(() => c.deliver(1)),
      /ORDER_NOT_OPEN/,
      'and no more goods on it'
    );
    t.equal(
      await words(() => c.goodsBack(s, 1)),
      'passed',
      'goods still come back'
    );
    t.end();
  });

closeTestFyo(fyo, __filename);
