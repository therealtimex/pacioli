/**
 * Issue 379: a goods return is to be cancelled and entered on another line.
 * What took the same goods out of a place after it has a cost that counted on
 * it, and keeps it (issue 380). So the way out names those documents.
 */
import type { Fyo } from 'fyo';
import type { Invoice } from 'models/baseModels/Invoice/Invoice';
import { ModelNameEnum } from 'models/types';
import { receiptLineAmounts } from './receiptDiscount';

export interface Took {
  count: number;
  /** In the order they posted, the first 20. */
  documents: { schemaName: string; name: string }[];
}

interface Row {
  /** Counts up; a clock can go back. */
  name: string;
  referenceType: string;
  referenceName: string;
  item: string;
  location: string;
  batch: string | null;
  quantity: number;
}
const placeOf = (r: Row) => `${r.location}\u0000${r.batch ?? ''}`;

/** By goods return and item, out of the same place; null if nothing did. */
export async function tookSince(
  fyo: Fyo,
  returns: { name: string; item: string }[]
): Promise<(back: string, item: string) => Took | null> {
  const items = [...new Set(returns.map((r) => r.item))];
  // A cancelled document has none.
  const rows = !items.length
    ? []
    : ((await fyo.db.getAllRaw(ModelNameEnum.StockLedgerEntry, {
        fields: [
          'name',
          'referenceType',
          'referenceName',
          'item',
          'location',
          'batch',
          'quantity',
        ],
        filters: { item: ['in', items] },
      })) as unknown as Row[]);
  rows.sort((a, b) => Number(a.name) - Number(b.name));
  return (back, item) => {
    const its = rows.filter((r) => r.item === item);
    const isBack = (r: Row) =>
      r.referenceName === back &&
      r.referenceType === ModelNameEnum.PurchaseReceipt;
    const own = its.filter(isBack);
    const places = new Set(own.map(placeOf));
    const last = Number(own.at(-1)?.name ?? Infinity);
    const took = its.filter(
      (r) => r.quantity < 0 && Number(r.name) > last && places.has(placeOf(r))
    );
    const documents = [
      ...new Map(
        took.map((r) => [
          `${r.referenceType}:${r.referenceName}`,
          { schemaName: r.referenceType, name: r.referenceName },
        ])
      ).values(),
    ];
    return documents.length
      ? { count: documents.length, documents: documents.slice(0, 20) }
      : null;
  };
}

/**
 * What a unit of a posted bill costs that came in at `price`: with the VAT that
 * can't be deducted, and without the discount.
 */
export async function billedCost(
  fyo: Fyo,
  bill: string,
  item: string,
  price: number
): Promise<number> {
  const doc = await fyo.doc.getDoc(ModelNameEnum.PurchaseInvoice, bill);
  const its = (await receiptLineAmounts(doc as Invoice)).filter(
    (l) =>
      l.item === item &&
      l.quantity > 0 &&
      Math.abs(l.beforeDiscount.float / l.quantity - price) * l.quantity < 1
  );
  const [l] = its;
  return l ? l.beforeDiscount.sub(l.discount).float / l.quantity : price;
}
