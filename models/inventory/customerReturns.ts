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
import { sourceOf, valuationMethodOf, valuedEntries } from './valuation';
import { placeOf } from './wrongAmountsParts';

const dayOf = (date: unknown) => storedCalendarDate(date as string) ?? '';

/**
 * At average cost: the sales of `sales` that took goods of several receipts,
 * all of them in `receipts`, with the goods. The average is one item's in one
 * place, and of what came in since it last had none. Where anything but a
 * receipt came in, or some went back to a supplier, none is named: rather none
 * than a wrong one.
 */
async function mixedAtAverage(
  fyo: Fyo,
  sales: string[],
  items: string[],
  receipts: string[],
  toDate: string
): Promise<{ sale: string; item: string }[]> {
  const { Shipment, PurchaseReceipt } = ModelNameEnum;
  const out: { sale: string; item: string }[] = [];
  const its = new Map<string, { from: Set<string>; isSure: boolean }>();
  for (const e of await valuedEntries(fyo, toDate, items)) {
    const place = placeOf(e);
    const at = its.get(place) ?? { from: new Set<string>(), isSure: true };
    its.set(place, at);
    const isReceipt = e.referenceType === PurchaseReceipt;
    if (e.quantity > 0) {
      if (isReceipt) at.from.add(e.referenceName);
      else at.isSure = false;
    } else if (e.quantity < 0) {
      if (isReceipt) at.isSure = false;
      if (
        e.referenceType === Shipment &&
        sales.includes(e.referenceName) &&
        at.isSure &&
        at.from.size > 1 &&
        [...at.from].every((r) => receipts.includes(r))
      )
        out.push({ sale: e.referenceName, item: e.item });
    }
    // The next average starts anew.
    if (e.quantity && e.balanceQuantity < 1e-9) its.delete(place);
  }
  return out;
}

/**
 * The returns up to `toDate` of sales that took goods of several receipts, one
 * of `receipts` among them. First in, first out, the sale's lots say so.
 */
export async function returnsOfMixedSales(
  fyo: Fyo,
  receipts: string[],
  toDate: string
): Promise<string[]> {
  if (!receipts.length) return [];
  const { Shipment, StockLedgerEntry, PurchaseReceipt } = ModelNameEnum;
  const returns = (
    (await fyo.db.getAllRaw(Shipment, {
      fields: ['name', 'date', 'returnAgainst'],
      filters: {
        submitted: true,
        cancelled: false,
        returnAgainst: ['!=', ''],
      } as Record<string, unknown> as Record<string, boolean>,
      orderBy: 'date',
      order: 'asc',
    })) as { name: string; date: string; returnAgainst: string | null }[]
  ).filter((r) => r.returnAgainst && dayOf(r.date) <= toDate);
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
    for (const { sale, item } of await mixedAtAverage(
      fyo,
      sales,
      items,
      receipts,
      toDate
    ))
      isMixed(sale, item);
  } else {
    const aReceipt = sourceOf(PurchaseReceipt, '');
    const ours = new Set(receipts.map((r) => sourceOf(PurchaseReceipt, r)));
    for (const { referenceName: sale, item, lots } of sold) {
      const its = (typeof lots === 'string' ? JSON.parse(lots) : lots) as
        | { source: string }[]
        | null;
      // A stock entry's goods are no receipt's: they don't count as a second.
      const from = new Set(
        (its ?? []).map((l) => l.source).filter((s) => s.startsWith(aReceipt))
      );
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
