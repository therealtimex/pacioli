/* eslint-disable @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-argument, @typescript-eslint/no-unsafe-return */
/**
 * Issue 384: a company whose posted invoices a version up to 0.4.57 changed
 * when their goods were sent. For testLinesPutBack384 and testRestOfMoved384.
 */
import type { DocValueMap } from 'fyo/core/types';
import { Doc } from 'fyo/model/doc';
import type { Invoice } from 'models/baseModels/Invoice/Invoice';
import type { StockTransfer } from 'models/inventory/StockTransfer';
import { withReturnReason } from 'tests/helpers';
import { handleApprovalsRequest } from '../approverHttp';
import { Any, make, TOKEN } from './vatCompany287';
import { day } from './vatGoods287';

/** Runs `fn` as those versions did: formulas run on a posted document too. */
async function asBefore<T>(fn: () => Promise<T>): Promise<T> {
  const real = Object.getOwnPropertyDescriptor(
    Doc.prototype,
    'isStoredPosted'
  )!;
  Object.defineProperty(Doc.prototype, 'isStoredPosted', {
    configurable: true,
    get: () => false,
  });
  try {
    return await fn();
  } finally {
    Object.defineProperty(Doc.prototype, 'isStoredPosted', real);
  }
}

export async function shop() {
  const c = await make('tt133');
  const { fyo } = c;
  const set = async (schemaName: string, name: string, value: DocValueMap) =>
    (await fyo.doc.getDoc(schemaName, name)).setAndSync(value);
  await set('AccountingSettings', 'AccountingSettings', {
    enablePricingRule: true,
    enableDiscounting: true,
    discountAccount: c.acc('711'),
  });
  const draft = async (schemaName: string, head: Any, rows: Any[]) => {
    const doc = fyo.doc.getNewDoc(schemaName, head as DocValueMap);
    for (const { rate, ...row } of rows) {
      await doc.append('items', row as DocValueMap);
      // As typed: a new line gets the item's own price first.
      if (rate) await (doc.items as Doc[]).at(-1)!.set('rate', rate);
    }
    await doc.sync();
    await c.post(schemaName, doc.name!);
    return (await c.doc(schemaName, doc.name!)) as Invoice;
  };
  for (const [name, code, rate] of [
    ['OUT8', '33311', 8],
    ['IN10', '1331', 10],
    ['IN8', '1331', 8],
  ] as const)
    await fyo.doc
      .getNewDoc('Tax', { name, details: [{ account: c.acc(code), rate }] })
      .sync();
  let n = 0;
  /** `quantity` sold on 5 December at 100,000 in the item list, then posted. */
  const sell = async (
    more: Any[] = [{}],
    quantity = 2,
    head: Any = {},
    /** A supplier's bill instead. */
    bill = false
  ) => {
    const rows: Any[] = [];
    for (const row of more) {
      const item = `Món ${++n}`;
      await fyo.doc
        .getNewDoc('Item', {
          name: item,
          rate: fyo.pesa(100000),
          for: 'Both',
          trackItem: true,
          incomeAccount: c.acc('5111'),
        })
        .sync();
      await draft(
        'StockMovement',
        { date: day('2026-12-01'), movementType: 'MaterialReceipt' },
        [{ item, quantity: 20, rate: fyo.pesa(1000), toLocation: c.location }]
      );
      const { percent, ...own } = row;
      if (percent)
        await fyo.doc
          .getNewDoc('PricingRule', {
            title: `Giảm ${item}`,
            priority: '1',
            isEnabled: true,
            appliedItems: [{ item, unit: 'Unit' }],
            discountType: 'Price Discount',
            priceDiscountType: 'percentage',
            discountPercentage: percent,
            minQuantity: 1,
            maxQuantity: 0,
            validFrom: day('2026-01-01'),
            validTo: day('2027-12-31'),
          } as Any)
          .sync();
      rows.push({ item, quantity, ...own });
    }
    return draft(
      bill ? 'PurchaseInvoice' : 'SalesInvoice',
      {
        party: bill ? 'NCC' : 'KH',
        date: day('2026-12-05'),
        account: c.acc(bill ? '331' : '131'),
        ...head,
      },
      rows
    );
  };
  /** Its goods are sent, by the old version unless `now`. */
  const send = async (invoice: Invoice, now = false) => {
    const run = async () => {
      const from = (await c.doc(invoice.schemaName, invoice.name!)) as Invoice;
      const doc = (await from.getStockTransfer()) as StockTransfer;
      await doc.set('date', day('2026-12-07'));
      for (const row of doc.items!) await row.set('location', c.location);
      await doc.sync();
      await c.post(doc.schemaName, doc.name!);
    };
    return now ? run() : asBefore(run);
  };
  const note = async (invoice: Invoice, units?: number) => {
    const from = (await c.doc(invoice.schemaName, invoice.name!)) as Invoice;
    const doc = withReturnReason((await from.getReturnDoc()) as Invoice);
    if (units) for (const row of doc.items!) await row.set('quantity', -units);
    await doc.sync();
    return doc;
  };
  /** The latest rule takes another percentage off from now on. */
  const changeRule = async (discountPercentage: number) => {
    const [{ name }] = (await fyo.db.getAll('PricingRule', {
      orderBy: 'created',
      order: 'desc',
      limit: 1,
    })) as { name: string }[];
    await set('PricingRule', name, { discountPercentage });
  };
  /** What a return of all that is left comes to; nothing is kept. */
  const wouldGive = async (invoice: Invoice) => {
    const doc = await note(invoice);
    const total = doc.grandTotal!.float;
    await doc.delete();
    return total;
  };
  const refusal = (run: Promise<unknown>) =>
    run.then(
      () => 'not refused',
      (error: Error) => error.message
    );
  const putBack = async (
    names: string[],
    more: Any = {},
    key = TOKEN,
    schemaName = 'SalesInvoice'
  ) =>
    (await handleApprovalsRequest(
      {
        method: 'POST',
        action: undefined,
        id: 'put-lines-back',
        query: {},
        body: {
          invoices: names.map((name) => ({ schemaName, name })),
          reason: 'Giá đã đổi',
          approverId: 'Chủ',
          approverKind: 'human',
          ...more,
        },
        headers: { authorization: `Bearer ${key}` },
      } as Any,
      { getFyo: () => fyo } as Any
    )) as Any;
  const list = () => c.read('list_changed_invoices');
  const line = async (invoice: Invoice) => {
    const [row] = ((await c.doc(invoice.schemaName, invoice.name!)) as Invoice)
      .items!;
    return [
      row.rate!.float,
      row.tax ?? null,
      row.itemDiscountPercent ?? 0,
      row.amount!.float,
    ];
  };
  return {
    ...c,
    set,
    sell,
    send,
    note,
    changeRule,
    wouldGive,
    refusal,
    putBack,
    list,
    line,
  };
}
export type Shop = Awaited<ReturnType<typeof shop>>;
