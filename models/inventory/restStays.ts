/**
 * Issue 440: at average cost, a goods return to a supplier can put an amount
 * on the cost of the goods sold before it (averageRest.ts). When those goods
 * come back, or their sale is cancelled, it stays there. How much of it does
 * isn't certain, so this gives only the most that can: the return's own entry.
 * With several prices on one receipt, swapStays.ts has what cancelled sales
 * leave, also first in, first out.
 */
import type { Fyo } from 'fyo';
import { ModelNameEnum } from 'models/types';
import type { Money } from 'pesa';
import { SHORT } from './quantities';
import { isAverageRest } from './stockOrder';
import { isSeenIn, isMidway } from './swapStays';
import type { SwapsFound } from './swapStays';
import { pendingEntries, valuedEntries } from './valuation';
import type { ValuedEntry } from './valuation';

const { PurchaseReceipt, Shipment, StockMovement } = ModelNameEnum;

/** Of one item: the goods returns, and the most that stays: the cost is then
 * too high, too low, or with returns of both kinds either of them. */
export interface RestStays {
  item: string;
  documents: string[];
  most: Money;
  /**
   * `unknown`: too high or too low, by an amount that isn't known. `others`:
   * so can other sales or uses of it be, on their accounts.
   */
  way: 'high' | 'low' | 'either' | 'unknown' | 'others';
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
  {
    sale,
    toDate = '9999',
    swaps,
  }: { sale?: string; toDate?: string; swaps?: SwapsFound } = {}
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
  const cost = fyo.singles.InventorySettings?.costOfGoodsSold;
  const prices = (swaps?.stays ?? []).filter((s) => s.isSale);
  for (const { item } of prices) items.add(item);
  const others: RestStays[] = (swaps?.others ?? []).flatMap((o) =>
    o.isSale ? { ...o, most: fyo.pesa(0), way: 'others' as const } : []
  );
  const out: RestStays[] = [];
  if (!items.size) return others;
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
  const isSeen = isSeenIn(fyo);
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
        const isThere = (place: string) => isHere(place, back.location);
        if (k < back.at || !isThere(e.location)) continue;
        if (isMidway(its, k, isThere)) continue;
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
    for (const s of prices.filter((p) => p.item === item)) {
      for (const name of s.documents) documents.add(name);
      high = high.add(s.high);
      low = low.add(s.low);
    }
    const most = high.gt(low) ? high : low;
    const isUnknown = prices.some((p) => p.item === item && p.isUnknown);
    const way = isUnknown
      ? 'unknown'
      : low.isZero()
      ? 'high'
      : high.isZero()
      ? 'low'
      : 'either';
    if (isSeen(most)) out.push({ item, documents: [...documents], most, way });
  }
  return [...out, ...others];
}
