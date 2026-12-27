/**
 * Issue 379: a posted goods return to a supplier, of goods that its receipt has
 * at several prices: how many units no bill was for, as it posted. Debit notes
 * and bills after it change nothing on its page.
 */
import type { StockTransfer } from 'models/inventory/StockTransfer';
import { parseLots } from 'models/inventory/valuation';
import type { LineValues } from 'models/inventory/valuation';
import { ModelNameEnum } from 'models/types';
import type { Money } from 'pesa';

type Split = LineValues['receiptSplit'];

export async function postedSplits(
  doc: StockTransfer,
  values: LineValues[]
): Promise<Split[]> {
  const splits = values.map((v) => v.receiptSplit);
  if (!doc.submitted) return splits;
  const { fyo } = doc;
  const zero = fyo.pesa(0);
  const entries = (await fyo.db.getAllRaw(ModelNameEnum.StockLedgerEntry, {
    fields: ['item', 'location', 'batch', 'quantity', 'value', 'lots'],
    filters: { referenceType: doc.schemaName, referenceName: doc.name! },
  })) as Record<string, unknown>[];
  const idOf = (item: unknown, at: unknown, batch: unknown, price: number) =>
    JSON.stringify([item, at, batch || '', price]);
  const found = new Map<string, { units: number; never: number; out: Money }>();
  for (const e of entries) {
    const units = -Number(e.quantity);
    const [lot] = (units > 0 && parseLots(e.lots)) || [];
    // Only such goods have the price of their line there.
    if (lot?.never === undefined || lot.own?.price === undefined) continue;
    const id = idOf(e.item, e.location, e.batch, Number(lot.own.price));
    const had = found.get(id) ?? { units: 0, never: 0, out: zero };
    found.set(id, {
      units: had.units + units,
      never: had.never + lot.never,
      out: had.out.sub(fyo.pesa(String(e.value))),
    });
  }
  const ids = doc
    ._getTransferDetails()
    .map((l) => idOf(l.item, l.toLocation, l.batch, (l.rate ?? zero).float));
  return splits.map((split, i) => {
    const its = found.get(ids[i]);
    // Two lines that can't be told apart: as it is worked out.
    if (!split || !its || ids.indexOf(ids[i]) !== ids.lastIndexOf(ids[i]))
      return split;
    const billed = Math.round((its.units - its.never) * 1e6) / 1e6;
    const { rate, net } = split;
    if (!(billed > 0)) return { unbilled: its.never, billed: 0, rate, net };
    const each = its.out.sub(rate.mul(String(its.never))).div(String(billed));
    return { unbilled: its.never, billed, rate, net, each };
  });
}
