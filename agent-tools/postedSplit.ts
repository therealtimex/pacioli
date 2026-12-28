/**
 * Issue 379: a posted goods return to a supplier, of goods that its receipt has
 * at several prices: what it posted. Debit notes and bills after it change
 * nothing on its page. A draft of such goods: what it would post now.
 */
import type { StockTransfer } from 'models/inventory/StockTransfer';
import { quantityText } from 'models/inventory/quantities';
import {
  decimalsOf,
  parseLots,
  valuationMethodOf,
} from 'models/inventory/valuation';
import type { LineValues, LotPart } from 'models/inventory/valuation';
import type { NoteSwap } from 'models/inventory/noteSwaps';
import { ModelNameEnum } from 'models/types';
import type { Money } from 'pesa';

type Split = NonNullable<LineValues['receiptSplit']>;
/**
 * `own`: these went back at the price of their own line. `leftAt`: what each
 * left the stock at, which isn't that price: the average, or, first in, first
 * out, that of the goods that were there.
 */
export type WentSplit = Split & { leftAt?: 'average' | 'stock' };

/** Of a goods return: the rows of its page, and what it is about. */
export interface WentSplits {
  /** By line; none where there is nothing to say of it. */
  splits: (WentSplit | undefined)[];
  /** All its goods: what they left the stock at. */
  out: Money;
  /** Of its goods at their own price. */
  own?: {
    units: number;
    /** Some of them have no row: the bills put nothing on them yet. */
    isBare: boolean;
    isAverage: boolean;
  };
}
/** Of one line: its units, those that no bill was for, and what they cost. */
interface Went {
  units: number;
  never: number;
  /** That a debit note was for, so a bill too. */
  noted: number;
  isUnsure: boolean;
  out: Money;
  /** The price of its line, where they went at their own, not the average. */
  price?: number;
}

const round = (n: number) => Math.round(n * 1e6) / 1e6;
const partsOf = (lots: LotPart[] | null | undefined) => {
  const [first, ...others] = lots ?? [];
  const price = first?.own?.price;
  return {
    never: first?.never ?? 0,
    noted: first?.noted ?? 0,
    price: price === undefined ? undefined : Number(price),
    // A return has one part, of its receipt. Another isn't known here.
    isUnsure: others.some((x) => x.never || x.noted),
  };
};

/** Within the rounding of so many units. */
const isNearIn = (fyo: StockTransfer['fyo'], units: number, amount: Money) =>
  !amount.abs().gt(units / 10 ** decimalsOf(fyo));

/** `split` as it was worked out, with the amounts that went. */
function asWent(
  split: Split | undefined,
  its: Went,
  { fyo }: StockTransfer,
  isCarried: boolean
): WentSplit | undefined {
  const { units, never, noted, out, price } = its;
  // A part for goods sold or used isn't in it, and has its own words.
  if (!split || (price === undefined && isCarried)) return split;
  if (its.isUnsure) return undefined;
  const isNear = (amount: Money) => isNearIn(fyo, units, amount);
  const isAverage = valuationMethodOf(fyo) !== 'FIFO';
  const rate = price === undefined ? split.rate : fyo.pesa(price);
  const unbilled =
    price === undefined ? Math.min(split.unbilled, units - noted) : never;
  const billed = round(units - unbilled);
  if (price !== undefined && (isAverage || !(billed > 0))) {
    // At average cost none leaves at the price it came in at.
    const each = out.div(quantityText(units));
    const isOther = !isNear(out.sub(rate.mul(quantityText(units))));
    const leftAt = isAverage ? 'average' : isOther ? 'stock' : null;
    return {
      ...{ unbilled, billed, rate: each, net: each },
      ...(leftAt ? { leftAt } : {}),
    };
  }
  const rest = out.sub(rate.mul(quantityText(unbilled)));
  if (billed > 0)
    return { unbilled, billed, rate, net: rest.div(quantityText(billed)) };
  // More or less than so many at that price: which they were can't be told.
  if (!isNear(rest)) return undefined;
  return { unbilled, billed: 0, rate, net: rate };
}

export async function postedSplits(
  doc: StockTransfer,
  values: LineValues[],
  isCarried: boolean,
  /** Of lines whose goods left at more or less, by what others then have. */
  swaps: Pick<NoteSwap, 'index'>[] = []
): Promise<WentSplits> {
  const { fyo } = doc;
  const zero = fyo.pesa(0);
  const lines = doc._getTransferDetails();
  // None where the bills put nothing on these goods. A posted return goes by
  // what it posted: a bill or a debit note since can have changed the rest.
  const splits = values.map(({ receiptSplit: x }) =>
    x && !x.net.eq(x.rate) ? x : undefined
  );
  if (!doc.submitted)
    return resultOf(
      doc,
      values.map(({ lots, out }, i) => {
        const units = Math.abs(lines[i].quantity ?? 0);
        const its = out ? { units, ...partsOf(lots), out } : undefined;
        const split = its ? asWent(splits[i], its, doc, isCarried) : splits[i];
        return { its, split };
      })
    );
  const entries = (await fyo.db.getAllRaw(ModelNameEnum.StockLedgerEntry, {
    fields: ['item', 'location', 'batch', 'quantity', 'value', 'lots'],
    filters: { referenceType: doc.schemaName, referenceName: doc.name! },
  })) as Record<string, unknown>[];
  const idOf = (item: unknown, at: unknown, batch: unknown, price?: number) =>
    JSON.stringify([item, at, batch || '', price ?? null]);
  const found = new Map<string, Went>();
  for (const e of entries) {
    const units = -Number(e.quantity);
    if (!(units > 0)) continue;
    const { never, noted, price, isUnsure } = partsOf(parseLots(e.lots));
    const id = idOf(e.item, e.location, e.batch, price);
    const had = found.get(id);
    found.set(id, {
      units: (had?.units ?? 0) + units,
      never: (had?.never ?? 0) + never,
      noted: (had?.noted ?? 0) + noted,
      isUnsure: isUnsure || !!had?.isUnsure,
      out: (had?.out ?? zero).sub(fyo.pesa(String(e.value))),
      price,
    });
  }
  const own = lines.map((l) =>
    idOf(l.item, l.toLocation, l.batch, (l.rate ?? zero).float)
  );
  const any = lines.map((l) => idOf(l.item, l.toLocation, l.batch));
  /** Posted at more or less than the price they came in at. */
  const putMore = (its: Went, l: number) => {
    const x = values[l].receiptSplit;
    // None of them had a bill then: the bills put nothing on them. At average
    // cost it isn't written down; the page says there what all of them left at.
    if (!x || !(its.units > its.never) || valuationMethodOf(fyo) !== 'FIFO')
      return undefined;
    // Part of it is that of other goods: the page has its own words for it.
    if (swaps.some((s) => any[s.index] === any[l])) return undefined;
    const rate = its.price === undefined ? x.rate : fyo.pesa(its.price);
    const more = its.out.sub(rate.mul(quantityText(its.units)));
    return isNearIn(fyo, its.units, more) ? undefined : x;
  };
  /** Two lines that can't be told apart: as it is worked out. */
  const isOne = (ids: string[], i: number) =>
    ids.indexOf(ids[i]) === ids.lastIndexOf(ids[i]);
  return resultOf(
    doc,
    splits.map((split, i) => {
      // Two lines of the same goods at one price: the first has them all.
      if (found.has(own[i]) && own.indexOf(own[i]) !== i) return {};
      const its =
        found.get(own[i]) ?? (isOne(any, i) ? found.get(any[i]) : undefined);
      return its
        ? {
            its,
            split: asWent(split ?? putMore(its, i), its, doc, isCarried),
          }
        : { split };
    }),
    [...found.values()].reduce((a, x) => a.add(x.out), zero)
  );
}

function resultOf(
  { fyo }: StockTransfer,
  lines: { its?: Went; split?: WentSplit }[],
  out = lines.reduce((a, x) => (x.its ? a.add(x.its.out) : a), fyo.pesa(0))
): WentSplits {
  const own = lines.filter((x) => x.its?.price !== undefined);
  return {
    splits: lines.map((x) => x.split),
    out,
    ...(own.length
      ? {
          own: {
            units: own.reduce((a, x) => a + (x.its?.units ?? 0), 0),
            isBare: own.some((x) => !x.split),
            isAverage: valuationMethodOf(fyo) !== 'FIFO',
          },
        }
      : {}),
  };
}
