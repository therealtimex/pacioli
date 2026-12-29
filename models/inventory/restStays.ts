/**
 * Issue 440: at average cost, a goods return to a supplier can put an amount
 * on the cost of the goods sold before it (averageRest.ts). When those goods
 * come back, or their sale is cancelled, it stays there. How much of it does
 * isn't certain, so this gives only the most that can: the return's own entry.
 */
import type { Fyo } from 'fyo';
import { ModelNameEnum } from 'models/types';
import type { Money } from 'pesa';
import { getCurrencyMinorUnit } from 'utils/currency';
import { SHORT } from './quantities';
import { isAverageRest } from './stockOrder';
import { pendingEntries, valuedEntries } from './valuation';
import type { ValuedEntry } from './valuation';

const { PurchaseReceipt, Shipment, StockMovement } = ModelNameEnum;

/** Of one item: the goods returns, and the most that stays: the cost is then
 * too high, too low, or with returns of both kinds either of them. */
export interface RestStays {
  item: string;
  documents: string[];
  most: Money;
  way: 'high' | 'low' | 'either';
}

/** One of a batch's drafts is after all that is posted. */
const postedAt = (e: { created: string }) =>
  e.created ? Date.parse(e.created) : Infinity;
const isUpTo = (e: ValuedEntry, rest: ValuedEntry) =>
  e.date <= rest.date && postedAt(e) <= postedAt(rest);

/**
 * `sale`: as if its goods came back now. Without it, those that came back up
 * to `toDate`, until no goods are left there: then it has evened out.
 */
export async function restsThatStay(
  fyo: Fyo,
  { sale, toDate = '9999' }: { sale?: string; toDate?: string } = {}
): Promise<RestStays[]> {
  const rows = (await fyo.db.getAllRaw(ModelNameEnum.StockLedgerEntry, {
    fields: ['item', 'lots'],
    filters: { referenceType: PurchaseReceipt, quantity: ['in', [0]] },
  })) as { item: string; lots: string | null }[];
  // A batch's earlier drafts count as posted.
  const items = new Set(
    [...rows, ...pendingEntries(fyo)]
      .filter((r) => isAverageRest(r.lots))
      .map((r) => r.item)
  );
  const out: RestStays[] = [];
  if (!items.size) return out;
  const entries = (await valuedEntries(fyo, undefined, [...items])).filter(
    (e) => e.date <= toDate
  );
  const sales = (await fyo.db.getAllRaw(Shipment, {
    fields: ['name', 'returnAgainst', 'cancelled', 'created', 'modified'],
  })) as Record<string, string | null>[];
  const byName = new Map(sales.map((s) => [String(s.name), s]));
  // A cancelled sale has no entries any more.
  const gone = sale
    ? []
    : ((await fyo.db.getAllRaw(ModelNameEnum.ShipmentItem, {
        fields: ['parent', 'item', 'location'],
        filters: { item: ['in', [...items]] },
      })) as { parent: string; item: string; location: string }[]);
  const cost = fyo.singles.InventorySettings?.costOfGoodsSold;
  /** More than what rounding leaves: 1 dong, or 1 cent. */
  const currency = String(fyo.singles.SystemSettings?.currency ?? '');
  const unit = 10 ** -(getCurrencyMinorUnit(currency)?.decimals ?? 2);
  const isSeen = (value: Money) => value.abs().gt(unit);
  for (const item of items) {
    const its = entries.filter((e) => e.item === item);
    const isMoved = its.some((e) => e.referenceType === StockMovement);
    const isHere = (a: string, b: string) => isMoved || a === b;
    const salesUpTo = (end: number) =>
      new Set(
        its
          .slice(0, end)
          .filter((e) => e.referenceType === Shipment && e.quantity < 0)
          .map((e) => e.referenceName)
      );
    /** Goods back in stock, `at` their place among the entries. */
    const backs = [
      ...its.flatMap((e, at) =>
        e.referenceType === Shipment && e.quantity > 0
          ? {
              sale: String(byName.get(e.referenceName)?.returnAgainst),
              location: e.location,
              at,
              posted: postedAt(e),
              from: 0,
            }
          : []
      ),
      ...gone.flatMap((l) => {
        const { created, modified, ...doc } = byName.get(l.parent) ?? {};
        if (l.item !== item || !Number(doc.cancelled) || doc.returnAgainst)
          return [];
        const posted = Date.parse(modified!);
        const after = its.findIndex((e) => postedAt(e) > posted);
        const at = after < 0 ? its.length : after;
        const from = Date.parse(created!);
        return [{ sale: l.parent, location: l.location, at, posted, from }];
      }),
    ];
    /**
     * Until all have gone again, or if some of those are back too. Goods that
     * go to a supplier can leave the difference as a value without goods.
     */
    const isLeft = (back: typeof backs[number]) => {
      const held = new Map<string, ValuedEntry>();
      let last = -1;
      for (const [k, e] of its.entries()) {
        held.set(`${e.location}\n${e.batch}`, e);
        if (k < back.at || !isHere(e.location, back.location)) continue;
        const here = [...held.values()].filter((h) =>
          isHere(h.location, back.location)
        );
        const units = here.reduce((n, h) => n + h.balanceQuantity, 0);
        const value = here.reduce((n, h) => n.add(h.balanceValue), fyo.pesa(0));
        if (units < SHORT && !isSeen(value)) last = k;
      }
      const older = salesUpTo(back.at);
      return (
        last < 0 ||
        backs.some((b) => b.at > last && (b.from || !older.has(b.sale)))
      );
    };
    const staying = sale ? [] : backs.filter(isLeft);
    const documents = new Set<string>();
    let [high, low] = [fyo.pesa(0), fyo.pesa(0)];
    for (const [at, rest] of its.entries()) {
      if (rest.lots?.[0]?.average?.account !== cost || rest.quantity) continue;
      const sold = new Set(
        its
          .filter((e) => e.referenceType === Shipment && e.quantity < 0)
          .filter((e) => isUpTo(e, rest) && isHere(e.location, rest.location))
          .map((e) => e.referenceName)
      );
      const isBack = sale
        ? sold.has(sale)
        : staying.some(
            (b) =>
              (b.from ? b.from <= postedAt(rest) : sold.has(b.sale)) &&
              isHere(b.location, rest.location) &&
              (b.at > at || b.posted > postedAt(rest))
          );
      if (!isBack) continue;
      documents.add(rest.referenceName);
      if (rest.value.isNegative()) high = high.sub(rest.value);
      else low = low.add(rest.value);
    }
    const most = high.gt(low) ? high : low;
    const way = low.isZero() ? 'high' : high.isZero() ? 'low' : 'either';
    if (isSeen(most)) out.push({ item, documents: [...documents], most, way });
  }
  return out;
}
