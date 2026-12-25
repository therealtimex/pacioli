/**
 * Issue 344: the customers' returns that a line about wrong amounts can be
 * from. Before version 0.4.59, goods of a sale that took from several receipts
 * could come back at a wrong cost. The books don't say why an amount is off,
 * so these are facts beside it, never its cause. Read-only.
 */
import type { Fyo } from 'fyo';
import { ModelNameEnum } from 'models/types';
import { storedCalendarDate } from 'utils/dates';
import { ValuationMethod } from './types';
import { sourceOf, valuationMethodOf } from './valuation';

const dayOf = (date: unknown) => storedCalendarDate(date as string) ?? '';

/**
 * The returns up to `toDate` of sales that took goods of several receipts, one
 * of `receipts` among them. First in, first out, the sale's lots say so. At
 * average cost only where `receipts` has every receipt of the item by then:
 * rather none than a wrong one.
 */
export async function returnsOfMixedSales(
  fyo: Fyo,
  receipts: string[],
  toDate: string
): Promise<string[]> {
  if (!receipts.length) return [];
  const { Shipment, StockLedgerEntry, PurchaseReceipt } = ModelNameEnum;
  const shipments = (await fyo.db.getAllRaw(Shipment, {
    fields: ['name', 'date', 'returnAgainst'],
    filters: { submitted: true, cancelled: false },
    orderBy: 'date',
    order: 'asc',
  })) as { name: string; date: string; returnAgainst: string | null }[];
  const returns = shipments.filter(
    (s) => s.returnAgainst && dayOf(s.date) <= toDate
  );
  if (!returns.length) return [];
  const sales = [...new Set(returns.map((r) => r.returnAgainst!))];
  const sold = (await fyo.db.getAllRaw(StockLedgerEntry, {
    fields: ['referenceName', 'item', 'lots'],
    filters: { referenceType: Shipment, referenceName: ['in', sales] },
  })) as {
    referenceName: string;
    item: string;
    lots: string | { source: string }[] | null;
  }[];

  const mixed = new Map<string, Set<string>>();
  const isMixed = (sale: string, item: string) =>
    mixed.set(sale, (mixed.get(sale) ?? new Set<string>()).add(item));
  if (valuationMethodOf(fyo) === ValuationMethod.MovingAverage) {
    const items = [...new Set(sold.map((r) => r.item))];
    const came = (await fyo.db.getAllRaw(StockLedgerEntry, {
      fields: ['referenceName', 'item', 'date', 'quantity'],
      filters: { referenceType: PurchaseReceipt, item: ['in', items] },
    })) as {
      referenceName: string;
      item: string;
      date: string;
      quantity: number;
    }[];
    const dateOf = new Map(shipments.map((s) => [s.name, dayOf(s.date)]));
    for (const { referenceName: sale, item } of sold) {
      const from = new Set(
        came
          .filter(
            (c) =>
              c.item === item &&
              Number(c.quantity) > 0 &&
              dayOf(c.date) <= dateOf.get(sale)!
          )
          .map((c) => c.referenceName)
      );
      if (from.size > 1 && [...from].every((r) => receipts.includes(r)))
        isMixed(sale, item);
    }
  } else {
    const ours = new Set(receipts.map((r) => sourceOf(PurchaseReceipt, r)));
    for (const { referenceName: sale, item, lots } of sold) {
      const its = (typeof lots === 'string' ? JSON.parse(lots) : lots) as
        | { source: string }[]
        | null;
      const from = new Set((its ?? []).map((l) => l.source));
      if (from.size > 1 && [...from].some((s) => ours.has(s)))
        isMixed(sale, item);
    }
  }
  if (!mixed.size) return [];

  // Only where one of those goods is what came back.
  const back = (await fyo.db.getAllRaw(StockLedgerEntry, {
    fields: ['referenceName', 'item'],
    filters: {
      referenceType: Shipment,
      referenceName: ['in', returns.map((r) => r.name)],
    },
  })) as { referenceName: string; item: string }[];
  const itemsOf = new Map<string, Set<string>>();
  for (const b of back)
    itemsOf.set(
      b.referenceName,
      (itemsOf.get(b.referenceName) ?? new Set<string>()).add(b.item)
    );
  return returns
    .filter((r) =>
      [...(itemsOf.get(r.name) ?? [])].some((item) =>
        mixed.get(r.returnAgainst!)?.has(item)
      )
    )
    .map((r) => r.name);
}
