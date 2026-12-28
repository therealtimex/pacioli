/**
 * Issue 404: at average cost, goods go back to a supplier at the price of
 * their receipt, and the stock has them at the average. The difference
 * belongs to the goods that are gone: the average gave them too much or too
 * little. It used to stay in the stock's value, also with no goods left, or
 * the return was refused.
 *
 * The rule: no unit stays in stock cheaper than the cheapest, or dearer than
 * the dearest, price it was bought at since the stock was last at 0. What goes
 * beyond that goes to the cost of the goods that are gone. With no units left
 * that is all of the difference.
 *
 * It is a stock entry of the return's own, with 0 units, beside the one of its
 * units: that one keeps the receipt's price, which goods received, bills and
 * debit notes go by. Stored when the return posts, and never worked out again.
 */
import type { Fyo } from 'fyo';
import type { Doc } from 'fyo/model/doc';
import { AccountTypeEnum } from 'models/baseModels/Account/types';
import { isVietnamCompany } from 'models/baseModels/Invoice/vietnamInvoice';
import { ModelNameEnum } from 'models/types';
import type { Money } from 'pesa';
import { isNothing, SHORT, Total } from './quantities';
import { returnedShipments } from './returnedGoods';
import { issuedOf, movementsOf, sameTarget } from './receiptUnits';
import type { IssuedTo } from './receiptUnits';
import { isAverageRest } from './stockOrder';
import { MovementTypeEnum } from './types';
import { decimalsOf, keyOf, parseLots, sourceOf } from './valuation';
import type { AverageMark, ValuedEntry } from './valuation';

/** What a return moves between the stock's value and the goods that are gone. */
export interface AverageRest extends IssuedTo {
  item: string;
  location: string;
  batch: string;
  /** Out of the stock and on `account`; below zero the other way round. */
  amount: Money;
  /** The units that stay, and what they are worth then. */
  left: number;
  worth: Money;
  /** Some were used, for several accounts or for other goods: ask. */
  ask: boolean;
}

/** Why there is none, where the return can't leave the stock as it is. */
export type NoRest =
  | { why: 'elsewhere'; location: string }
  | { why: 'later'; date: string }
  /** No later day works. `elsewhere`: where enough of it is then. */
  | { why: 'tooFew'; elsewhere: string[] }
  | { why: 'before'; date: string }
  | { why: 'asset'; account: string; movements: string[] };

interface Place {
  units: Total;
  /** By the document that brought them, so that a bill can change them. */
  prices: Map<string, number[]>;
  /** Units left of each of those. */
  left: Map<string, number>;
  /** The entry they start with. */
  since: number;
  /** Some of the goods were moved to or from another place. */
  moved: boolean;
  /** The receipts whose goods came in, from a customer too. */
  from: Set<string>;
  /** Others came in that can be of any receipt, such as moved ones. */
  others: boolean;
}

type Movements = Awaited<ReturnType<typeof movementsOf>>;

/** What the goods at each place were bought at, since they were last at 0. */
function placesOf(
  entries: ValuedEntry[],
  movements: Movements,
  /** Each customer's return, and the sale it is of. */
  sales: Map<string, string>
) {
  const places = new Map<string, Place>();
  const from = movedFrom(entries, movements);
  const at = (location: string) => {
    if (!places.has(location))
      places.set(location, {
        units: new Total(),
        prices: new Map(),
        left: new Map(),
        since: 0,
        moved: false,
        from: new Set(),
        others: false,
      });
    return places.get(location)!;
  };
  /** What the goods of each sale were bought at. */
  const soldAt = new Map<string, number[]>();
  for (const [i, e] of entries.entries()) {
    const p = at(e.location);
    const source = sourceOf(e.referenceType, e.referenceName);
    if (e.quantity > 0) {
      // Goods a customer brings back have a cost, no price of their own.
      const isBack = e.referenceType === ModelNameEnum.Shipment;
      if (!isBack && isNothing(p.units.value, e.quantity)) {
        p.prices = new Map();
        p.left = new Map();
        p.since = i;
        p.moved = false;
        p.from = new Set();
        p.others = false;
      }
      if (e.referenceType === ModelNameEnum.PurchaseReceipt) p.from.add(source);
      else {
        // What a customer brings back names its receipt; if it had been moved
        // before the sale, it names the move.
        const its = isBack ? (e.lots ?? []).map((l) => l.source) : [];
        for (const s of its) p.from.add(s);
        const receipts = its.filter((s) =>
          s.startsWith(`${ModelNameEnum.PurchaseReceipt}:`)
        );
        if (!its.length || receipts.length < its.length) p.others = true;
      }
      const its = isBack ? [] : [...(from.get(source) ?? [])];
      if (its.length) {
        const prices = its.flatMap((l) => [...at(l).prices.values()].flat());
        p.prices.set(source, [...(p.prices.get(source) ?? []), ...prices]);
        p.since = Math.min(p.since, ...its.map((l) => at(l).since));
        p.moved = true;
        for (const l of its) at(l).moved = true;
      } else if (!isBack) {
        const price = e.value.float / e.quantity;
        p.prices.set(source, [...(p.prices.get(source) ?? []), price]);
      }
      // Issue 426: brought to another place than they were sold from, they have
      // the prices of that place with them.
      if (isBack && !e.lots?.length) {
        const prices = soldAt.get(sales.get(e.referenceName) ?? '') ?? [];
        if (prices.length) p.prices.set(source, prices);
      }
      if (!isBack) p.left.set(source, (p.left.get(source) ?? 0) + e.quantity);
      else
        for (const l of e.lots ?? [])
          p.left.set(l.source, (p.left.get(l.source) ?? 0) + l.quantity);
    } else if (e.quantity < 0) {
      if (e.referenceType === ModelNameEnum.Shipment)
        soldAt.set(e.referenceName, [
          ...(soldAt.get(e.referenceName) ?? []),
          ...[...p.prices.values()].flat(),
        ]);
      const its = e.lot
        ? [
            {
              source: sourceOf(ModelNameEnum.PurchaseReceipt, e.lot),
              quantity: -e.quantity,
            },
          ]
        : e.lots ?? [];
      for (const l of its)
        p.left.set(l.source, (p.left.get(l.source) ?? 0) - l.quantity);
    } else if (!isAverageRest(e.lots)) billed(p, e);
    p.units.add(e.quantity);
  }
  return places;
}

/** A bill's VAT or discount changes what its goods in stock were bought at. */
function billed(p: Place, e: ValuedEntry) {
  const lots = (e.lots ?? []).filter(
    (l) => !l.year && !l.noted && l.quantity > 0
  );
  const units = lots.reduce((a, l) => a + l.quantity, 0);
  if (!units) return;
  const change = e.value.float / units;
  for (const l of lots) {
    const had = p.prices.get(l.source);
    if (!had) continue;
    const now = had.map((x) => x + change);
    const isAll = l.quantity >= (p.left.get(l.source) ?? 0) - SHORT;
    p.prices.set(l.source, isAll ? now : [...had, ...now]);
  }
}

/** Transfer (`sourceOf`) → where it took the goods from. */
function movedFrom(entries: ValuedEntry[], movements: Movements) {
  const out = new Map<string, Set<string>>();
  for (const e of entries) {
    if (e.quantity >= 0 || e.referenceType !== ModelNameEnum.StockMovement)
      continue;
    const { type } = movements.get(e.referenceName) ?? {};
    if (type !== MovementTypeEnum.MaterialTransfer) continue;
    const source = sourceOf(e.referenceType, e.referenceName);
    if (!out.has(source)) out.set(source, new Set());
    out.get(source)!.add(e.location);
  }
  return out;
}

/** The goods gone since then: units sold, and what the others went to. */
function goneOf(
  entries: ValuedEntry[],
  place: Place,
  location: string,
  movements: Movements
) {
  let sold = 0;
  let made = 0;
  const issued: { to: IssuedTo; movement: string }[] = [];
  let used = 0;
  for (const [i, e] of entries.entries()) {
    if (!e.quantity) continue;
    const movement =
      e.referenceType === ModelNameEnum.StockMovement
        ? movements.get(e.referenceName)
        : undefined;
    const isIssue = movement?.type === MovementTypeEnum.MaterialIssue;
    // Asked for each of them: it counts a document's lines down.
    const to = isIssue && e.quantity < 0 ? issuedOf(movement, e) : null;
    if (i < place.since || (!place.moved && e.location !== location)) continue;
    if (e.referenceType === ModelNameEnum.Shipment) sold -= e.quantity;
    if (e.quantity > 0) continue;
    if (to) used -= e.quantity;
    if (to?.account)
      issued.push({
        to: { ...to, account: to.account },
        movement: e.referenceName,
      });
    if (movement?.type === MovementTypeEnum.Manufacture) made -= e.quantity;
  }
  return { sold, made, issued, used, any: sold + made + used > SHORT };
}

/** Goods and construction in progress: their cost is depreciated from. */
async function isAsset(fyo: Fyo, account: string): Promise<boolean> {
  const [row] = (await fyo.db.getAllRaw(ModelNameEnum.Account, {
    fields: ['accountType', 'accountNumber'],
    filters: { name: account },
  })) as { accountType?: string | null; accountNumber?: string | null }[];
  if (row?.accountType === AccountTypeEnum['Fixed Asset']) return true;
  return (
    isVietnamCompany(fyo) &&
    /^(21[1-7]|241)/.test(String(row?.accountNumber ?? ''))
  );
}

/**
 * Where else what `location` is short of is `left`: none if all of it
 * together is too little.
 */
function enoughElsewhere(
  left: Map<string, number>,
  location: string
): string[] {
  const others = [...left].filter(([at, n]) => at !== location && n > SHORT);
  const all = others.reduce((a, [, n]) => a + n, left.get(location) ?? 0);
  return all < -SHORT ? [] : others.map(([at]) => at);
}

/**
 * What the return of these goods from this place leaves too much or too little
 * in stock: `quantity` units worth `value` stay after all its lines. Null: it
 * can stay as it is. `entries`: every live one of the item, in stock order,
 * without the return's.
 */
async function averageRest(
  fyo: Fyo,
  goods: { item: string; location: string; batch: string },
  after: { quantity: number; value: Money },
  entries: ValuedEntry[],
  { date, receipt }: { date: string; receipt: string }
): Promise<AverageRest | NoRest | null> {
  const minor = 10 ** -decimalsOf(fyo);
  const mine = entries.filter(
    (e) => e.item === goods.item && e.batch === goods.batch
  );
  const before = mine.filter((e) => e.date <= date);
  const isGone = isNothing(after.quantity, 1);
  const isBelow = after.value.isNegative();
  // 1 đồng, or a cent, is rounding.
  if (isGone && !isBelow && after.value.float < 1.5 * minor) return null;
  const movements = await movementsOf(fyo, [
    ...new Set(
      before
        .filter((e) => e.referenceType === ModelNameEnum.StockMovement)
        .map((e) => e.referenceName)
    ),
  ]);
  const places = placesOf(before, movements, await returnedShipments(fyo));
  const place = places.get(goods.location);
  if (!place) return null;
  const zero = fyo.pesa(0);
  let worth = zero;
  if (!isGone) {
    const prices = [...place.prices.values()].flat();
    if (!prices.length) return null;
    const all = (price: number) =>
      fyo.pesa((Math.max(0, price) * after.quantity).toFixed(6));
    const [low, high] = [
      all(Math.min(...prices)),
      all(Math.max(...prices)),
    ].map((m) => fyo.pesa(m.float.toFixed(decimalsOf(fyo))));
    // Each cost out was rounded, by half a cent at most: that is no price.
    const outs = before.slice(place.since).filter((e) => e.quantity < 0).length;
    const slack = minor * (1 + 0.5 * Math.min(outs, after.quantity));
    if (after.value.float < low.float - slack || isBelow) worth = low;
    else if (after.value.float > high.float + slack) worth = high;
    else return null;
  }
  const amount = after.value.sub(worth);
  // All of the receipt's goods had left when these came in, so these aren't
  // its goods, and the difference is no cost of what is gone.
  const its = sourceOf(ModelNameEnum.PurchaseReceipt, receipt);
  if (!place.others && !place.from.has(its))
    return { why: 'before', date: before[place.since].date };
  // Goods of it elsewhere: the difference is first of all theirs.
  for (const [location, p] of places)
    if (location !== goods.location && p.units.value > SHORT)
      return { why: 'elsewhere', location };
  const gone = goneOf(before, place, goods.location, movements);
  if (!gone.any) return null;
  const later = mine.filter((e) => e.date > date);
  if (later.length) {
    // Nothing of it was anywhere else on the day itself.
    const left = new Map([[goods.location, after.quantity]]);
    for (const e of later)
      left.set(e.location, (left.get(e.location) ?? 0) + e.quantity);
    return left.get(goods.location)! < -SHORT
      ? { why: 'tooFew', elsewhere: enoughElsewhere(left, goods.location) }
      : { why: 'later', date: later.at(-1)!.date };
  }
  const cost = {
    account: fyo.singles.InventorySettings?.costOfGoodsSold as string,
    costCenter: null,
    project: null,
  };
  let to: IssuedTo = cost;
  let ask = false;
  if (gone.sold <= SHORT) {
    const first = gone.issued[0]?.to;
    for (const { to } of gone.issued)
      if (await isAsset(fyo, to.account))
        return {
          why: 'asset',
          account: to.account,
          movements: [...new Set(gone.issued.map((x) => x.movement))],
        };
    const isOne =
      first && gone.issued.every((x) => x.to.account === first.account);
    if (isOne && gone.made <= SHORT)
      to = gone.issued.every((x) => sameTarget(x.to, first))
        ? first
        : { ...cost, account: first.account };
    else ask = true;
  }
  if (!to.account) return null;
  return {
    ...goods,
    account: to.account,
    costCenter: to.costCenter,
    project: to.project,
    amount,
    left: isGone ? 0 : Number(after.quantity.toFixed(6)),
    worth,
    ask,
  };
}

/** `lots` of its stock entry: the return itself, and no units. */
export const averageLots = (
  doc: { schemaName: string; name?: string },
  rest: AverageRest
) => [
  {
    source: sourceOf(doc.schemaName, String(doc.name ?? '')),
    quantity: 0,
    average: {
      account: rest.account,
      ...(rest.costCenter ? { costCenter: rest.costCenter } : {}),
      ...(rest.project ? { project: rest.project } : {}),
      left: rest.left,
      worth: rest.worth.store,
      ...(rest.ask ? { ask: true as const } : {}),
    } as AverageMark,
  },
];

/** What the supplier credits for the same goods: their units' entries. */
export async function postedCredits(doc: Doc): Promise<Map<string, Money>> {
  const { fyo } = doc;
  const rows = (await fyo.db.getAllRaw(ModelNameEnum.StockLedgerEntry, {
    fields: ['item', 'location', 'batch', 'quantity', 'value'],
    filters: {
      referenceType: doc.schemaName,
      referenceName: String(doc.name),
    },
  })) as Record<string, string | number | null>[];
  const out = new Map<string, Money>();
  for (const r of rows) {
    if (!Number(r.quantity)) continue;
    const k = keyOf(String(r.item), String(r.location), r.batch as string);
    const value = fyo.pesa(String(r.value ?? 0)).neg();
    out.set(k, value.add(out.get(k) ?? fyo.pesa(0)));
  }
  return out;
}

/** Its stock entries, when the return posts. */
export async function writeAverageRests(
  doc: Doc,
  rests: AverageRest[]
): Promise<void> {
  const { fyo } = doc;
  for (const r of rests)
    await fyo.doc
      .getNewDoc(ModelNameEnum.StockLedgerEntry, {
        date: doc.date,
        item: r.item,
        location: r.location,
        batch: r.batch || null,
        serialNumber: null,
        quantity: 0,
        rate: fyo.pesa(0),
        value: r.amount.neg(),
        lots: JSON.stringify(averageLots(doc, r)),
        referenceType: doc.schemaName,
        referenceName: doc.name,
      } as Parameters<Fyo['doc']['getNewDoc']>[1])
      .sync();
}

/** Those of a posted return, as its entries say. */
export async function storedAverageRests(doc: {
  fyo: Fyo;
  schemaName: string;
  name?: string;
}): Promise<AverageRest[]> {
  const { fyo } = doc;
  const rows = (await fyo.db.getAllRaw(ModelNameEnum.StockLedgerEntry, {
    fields: ['item', 'location', 'batch', 'value', 'lots'],
    filters: {
      referenceType: doc.schemaName,
      referenceName: String(doc.name),
      quantity: ['in', [0]],
    },
  })) as Record<string, string | null>[];
  return rows.flatMap((r) => {
    const mark = parseLots(r.lots)?.[0]?.average;
    if (!mark) return [];
    return [
      {
        item: String(r.item),
        location: String(r.location),
        batch: r.batch ?? '',
        account: mark.account,
        costCenter: mark.costCenter ?? null,
        project: mark.project ?? null,
        amount: fyo.pesa(String(r.value ?? 0)).neg(),
        left: mark.left,
        worth: fyo.pesa(mark.worth),
        ask: Boolean(mark.ask),
      },
    ];
  });
}

/** Asked through this, so that a spec can post as an earlier version did. */
export const AverageRests = {
  of: averageRest,
  /** Issue 379: `worth` is no more than `rows` values rounded once each. */
  isRounding: (worth: Money, rows: number, decimals: number) =>
    worth.abs().float <= 0.5 * rows * 10 ** -decimals + 1e-9,
};
