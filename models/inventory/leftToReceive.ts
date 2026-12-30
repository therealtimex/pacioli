/**
 * Issue 415: what is still to come of each line of a purchase bill, by price
 * and batch; and what is still to be sent of a sales invoice, by batch.
 *
 * `stockNotTransferred` counts what came by item, line after line. With one
 * item at two prices, or in two batches, it says that the first line came,
 * whichever did, and the next receipt was drafted for the other line again.
 * Here the units of the bill's receipts come off the line at their price and
 * of their batch first. The stored field stays as it is, and so does its sum: where it isn't
 * the same as here, the field counts. So it does for an item with a cost centre
 * or project (a line on goods received, not yet invoiced has none).
 */
import type { Invoice } from 'models/baseModels/Invoice/Invoice';
import { ModelNameEnum } from 'models/types';
import type { Money } from 'pesa';
import { q, rateOf } from './goodsBack';
import { lessLeftOff } from './leftOffBill';
import { fitting } from './notePrices';
import { leftToTransfer } from './quantities';
import { wentBackBefore } from './receiptDiscount';

interface Row {
  parent?: unknown;
  item?: unknown;
  batch?: unknown;
  quantity?: unknown;
  rate?: unknown;
}

/**
 * By the line's row name, in its unit: only lines of an item that the bill
 * has at several prices or in several batches, a sales invoice in several
 * batches. `costs`: what a unit of a line comes in at.
 */
export async function leftToReceive(
  bill: Invoice,
  costs: Map<string, Money>
): Promise<Map<string, number>> {
  const out = new Map<string, number>();
  const isBill = bill.schemaName === ModelNameEnum.PurchaseInvoice;
  if (bill.isReturn) return out;
  const transfer = isBill
    ? ModelNameEnum.PurchaseReceipt
    : ModelNameEnum.Shipment;
  const { fyo } = bill;
  const all = (bill.items ?? []).map((row) => ({
    row,
    item: row.item,
    isPlain: !row.costCenter && !row.project,
    batch: row.batch || '',
    units: Number(row.quantity ?? 0),
    cost: rateOf({ rate: costs.get(row.name as string) }),
    price: (row.rate?.float ?? 0) * (bill.exchangeRate || 1),
    came: 0,
  }));
  const items = [...new Set(all.map((l) => l.item))].filter((item) => {
    const its = all.filter((l) => l.item === item);
    return (
      its.every((l) => l.isPlain) &&
      ((isBill && new Set(its.map((l) => l.cost)).size > 1) ||
        new Set(its.map((l) => l.batch)).size > 1)
    );
  });
  if (!items.length) return out;
  const posted = { submitted: true, cancelled: false };
  const names: string[] = [];
  // Those made from the bill, their returns too, and the one it was made from.
  for (const filters of [
    { backReference: bill.name!, ...posted },
    ...(bill.backReference ? [{ name: bill.backReference, ...posted }] : []),
  ])
    for (const r of (await fyo.db.getAllRaw(transfer, {
      fields: ['name'],
      filters,
    })) as { name: string }[])
      names.push(r.name);
  if (!names.length) return out;
  const moved = (await fyo.db.getAllRaw(`${transfer}Item`, {
    fields: ['parent', 'item', 'batch', 'quantity', 'rate'],
    filters: { parent: ['in', names], item: ['in', items as string[]] },
    orderBy: 'idx',
    order: 'asc',
  })) as Row[];
  // Issue 425: without goods that went back and aren't on the bill, unless it
  // is from before v0.4.90 and counted them: its field tells.
  const isIts = (r: Row) => r.parent === bill.backReference;
  const less = [
    ...lessLeftOff(moved.filter(isIts), await wentBackBefore(bill)),
    ...moved.filter((r) => !isIts(r)),
  ];
  for (const item of items) {
    const its = all.filter((l) => l.item === item);
    const units = its.map((l) => l.units);
    const pricesAt = (r: Row, at: 'price' | 'cost') =>
      fitting(
        fyo,
        { each: its.map((x) => x[at]), units },
        rateOf(r),
        Math.abs(Number(r.quantity))
      );
    // Issue 421: the receipt that the bill was made from has one kind of price:
    // the bill's, unless only what a unit costs there fits all its rows.
    const first = moved.filter(
      (r) => r.item === item && r.parent === bill.backReference && rateOf(r)
    );
    const isAll = (at: 'price' | 'cost') =>
      first.every((r) => pricesAt(r, at).length);
    const isCost = !isAll('price') && isAll('cost');
    const isAt = (r: Row, l: typeof its[number]) => {
      // One made from the bill has what a unit costs there.
      const isPrice = r.parent === bill.backReference && !isCost;
      for (const at of isPrice
        ? (['price', 'cost'] as const)
        : (['cost', 'price'] as const)) {
        const those = pricesAt(r, at);
        if (those.length) return those.includes(l[at]);
      }
      return false;
    };
    const isSameGoods = (a: Row, b: Row) =>
      (a.batch || '') === (b.batch || '') &&
      rateOf(a) === rateOf(b) &&
      isIts(a) === isIts(b);
    for (const list of [less, moved]) {
      for (const l of its) l.came = 0;
      const all = list
        .filter((r) => r.item === item)
        .map((r) => ({ r, open: Math.abs(Number(r.quantity ?? 0)) }));
      const isReturn = (x: { r: Row }) => Number(x.r.quantity) < 0;
      // Sent back and come again: once. Else the second time is one too many
      // for its line, and comes off another.
      for (const back of all.filter(isReturn))
        for (const x of all) {
          if (isReturn(x) || !isSameGoods(x.r, back.r)) continue;
          const take = Math.min(x.open, back.open);
          x.open = q(x.open - take);
          back.open = q(back.open - take);
        }
      for (const isBack of [false, true]) {
        const rows = all.filter((x) => isReturn(x) === isBack);
        for (const [byPrice, byBatch] of [
          [true, true],
          // What a bill's goods came in at has to go off again. The price of
          // a shipment does nothing: there the batch says which goods.
          [isBill, !isBill],
          [!isBill, isBill],
          [false, false],
        ])
          for (const x of rows)
            for (const l of its) {
              if (byPrice && !isAt(x.r, l)) continue;
              if (byBatch && l.batch !== (x.r.batch || '')) continue;
              const take = Math.min(x.open, isBack ? l.came : l.units - l.came);
              if (!(take > 0)) continue;
              l.came = q(l.came + (isBack ? -take : take));
              x.open = q(x.open - take);
            }
      }
      const here = its.reduce((n, l) => n + l.units - l.came, 0);
      const field = its.reduce((n, l) => n + leftToTransfer(l.row), 0);
      if (Math.abs(here - field) > 1e-6) continue;
      for (const l of its)
        out.set(
          l.row.name as string,
          leftToTransfer({
            quantity: l.units,
            stockNotTransferred: l.units - l.came,
          })
        );
      break;
    }
  }
  return out;
}

/** What a unit is less than its price, as the line has it. */
export const offOf = (r: { [key: string]: unknown }) =>
  [
    Number(r.itemDiscountPercent ?? 0),
    q(
      rateOf({ rate: r.itemDiscountAmount }) /
        (Math.abs(Number(r.quantity ?? 0)) || 1)
    ),
    Number(!!r.setItemDiscountAmount),
  ].join();
