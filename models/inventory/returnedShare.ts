/**
 * Issue 344: a customer sends back goods of a sale that took them from several
 * receipts, whose bills came at different times. The goods come back at the
 * sale's average cost, as always; this tells what goes on top of it.
 *
 * - First in, first out: the VAT or discount that each unit's own receipt had
 *   in the sale, in place of the sale's average of it. Not when all goods of
 *   the sale were billed before it: then the average is right for each.
 * - At average cost the units are mixed: a share of all that bills put on the
 *   sale since, once all its goods are billed. Until then a further bill puts
 *   its whole part on the goods in stock, and each unit has its own.
 *
 * Which of them holds is told by `billedFrom` alone, from what is stored, so
 * that posting, cancelling and month end's list agree.
 */
import type { Fyo } from 'fyo';
import type { Money } from 'pesa';
import { ModelNameEnum } from 'models/types';
import { billedLinesOf, postedTimes } from './receiptBilling';
import { receivedNotBilledAccount } from './receiptDiscount';
import { decimalsOf, keyOf, receiptRatesOf, sourceOf } from './valuation';
import type { LotPart, Took } from './valuation';

const round = (n: number) => Math.round(n * 1e6) / 1e6;
const near = (a: number, b: number) => Math.abs(a - b) < 1e-6;
const ms = (v: unknown) =>
  v instanceof Date ? v.getTime() : Date.parse(String(v ?? ''));

/** The receipt of a lot; null for goods moved or made. */
export function receiptOfLot(lot: string): string | null {
  const start = sourceOf(ModelNameEnum.PurchaseReceipt, '');
  return lot.startsWith(start) ? lot.slice(start.length) : null;
}

/** From one moment to another. */
interface Time {
  from: number;
  to: number;
}
/** By receipt and `item\u0000batch`. */
export type BilledTimes = Map<string, Map<string, Time[]>>;

/** When each bill posted, and when it was cancelled. */
async function billTimes(
  fyo: Fyo,
  bills: { name: string; created: string; cancelled: unknown }[]
): Promise<Map<string, Time>> {
  const out = new Map<string, Time>();
  const names = bills.map((b) => b.name);
  const times = await postedTimes(fyo, names);
  for (const { name, created, cancelled } of bills) {
    const its = times.get(name);
    // Cancelled, but not told when.
    if (cancelled && !its?.cancelled) continue;
    // Free goods post rows of 0. One without rows: when its draft was first saved.
    const from = ms(its?.at ?? created);
    out.set(name, { from, to: its?.cancelled ? ms(its.cancelled) : Infinity });
  }
  return out;
}

/**
 * When all goods of a receipt had a bill: those that went back to the supplier
 * need none. Bills without VAT count too, and a cancelled one while it stood.
 * Goods whose return to the supplier was cancelled do need one, all the time:
 * no stock row tells when they were away.
 */
export async function billedFrom(
  fyo: Fyo,
  receipts: string[]
): Promise<BilledTimes> {
  const out: BilledTimes = new Map();
  const account = receivedNotBilledAccount(fyo);
  if (!account || !receipts.length) return out;
  const live = { submitted: true, cancelled: false };
  const bills = (
    (await fyo.db.getAllRaw(ModelNameEnum.PurchaseInvoice, {
      fields: [
        'name',
        'backReference',
        'returnAgainst',
        'created',
        'cancelled',
      ],
      filters: { submitted: true, backReference: ['in', receipts] },
    })) as {
      name: string;
      backReference: string;
      returnAgainst: string | null;
      created: string;
      cancelled: unknown;
    }[]
  ).filter((b) => !b.returnAgainst);
  const sent = (await fyo.db.getAllRaw(ModelNameEnum.PurchaseReceipt, {
    fields: ['name', 'returnAgainst'],
    filters: { ...live, returnAgainst: ['in', receipts] },
  })) as { name: string; returnAgainst: string }[];
  const against = new Map(sent.map((r) => [r.name, r.returnAgainst]));
  const times = await billTimes(fyo, bills);

  interface Event {
    at: number;
    receipt: string;
    key: string;
    billed: number;
    back: number;
  }
  const events: Event[] = [];
  for (const b of bills) {
    const time = times.get(b.name);
    if (!time) continue;
    for (const [key, lines] of await billedLinesOf(fyo, b.name, account)) {
      const billed = lines.reduce((a, l) => a + l.units, 0);
      const of = { receipt: b.backReference, key, back: 0 };
      events.push({ ...of, at: time.from, billed });
      if (time.to < Infinity)
        events.push({ ...of, at: time.to, billed: -billed });
    }
  }
  if (sent.length)
    for (const r of (await fyo.db.getAllRaw(ModelNameEnum.StockLedgerEntry, {
      fields: ['item', 'batch', 'quantity', 'created', 'referenceName'],
      filters: {
        referenceType: ModelNameEnum.PurchaseReceipt,
        referenceName: ['in', [...against.keys()]],
      },
    })) as Record<string, string | null>[])
      events.push({
        at: ms(r.created),
        receipt: against.get(r.referenceName!)!,
        key: `${r.item!}\u0000${r.batch ?? ''}`,
        billed: 0,
        back: -Number(r.quantity),
      });
  events.sort((a, b) => a.at - b.at);

  for (const receipt of receipts) {
    const all = new Map<string, Time[]>();
    for (const [key, { received }] of await receiptRatesOf(fyo, receipt)) {
      let open = received;
      for (const e of events) {
        if (e.receipt !== receipt || e.key !== key) continue;
        open = round(open - e.billed - e.back);
        const its = all.get(key) ?? [];
        const last = its[its.length - 1];
        if (open <= 1e-6 && last?.to !== Infinity)
          all.set(key, [...its, { from: e.at, to: Infinity }]);
        else if (open > 1e-6 && last?.to === Infinity) last.to = e.at;
      }
    }
    out.set(receipt, all);
  }
  return out;
}

/** Whether all goods in `lots` had their bills at `when`. */
export function allBilled(
  times: BilledTimes,
  lots: string[],
  goods: string,
  when: number
): boolean {
  return lots.every((lot) => {
    const its = times.get(receiptOfLot(lot) ?? '')?.get(goods) ?? [];
    return its.some((t) => t.from < when && when <= t.to);
  });
}

const goodsOf = (r: { item: string; batch: string }) =>
  `${r.item}\u0000${r.batch}`;

/** A stock row of the sale, and what the valuer took for it again. */
export interface SoldRow {
  item: string;
  location: string;
  batch: string;
  /** What it posted, above zero. */
  value: Money;
  created: string;
  lots: LotPart[];
  took: Took[];
}

const byLot = (list: { source?: string; quantity: number }[]) => {
  const out = new Map<string, number>();
  for (const x of list)
    out.set(x.source ?? '', (out.get(x.source ?? '') ?? 0) + x.quantity);
  return out;
};

/**
 * First in, first out: per place and lot (`keyOf`, then the lot), what one
 * unit has of its own receipt's VAT or discount more than the sale's average.
 * Null where the average stands: all of it billed before the sale, one receipt
 * only, or nothing to tell it by. The valuer has to have taken the same lots
 * again, at what the sale posted: documents entered out of order can differ.
 */
export async function ownPartsInSale(
  fyo: Fyo,
  sale: SoldRow[]
): Promise<Map<string, Money> | null> {
  // Goods of one lot have its part. Most sales end here, with nothing read.
  const lotsOf = new Map<string, Set<string>>();
  for (const r of sale) {
    const its = lotsOf.get(goodsOf(r)) ?? new Set();
    for (const l of r.lots) its.add(l.source);
    lotsOf.set(goodsOf(r), its);
  }
  const sold = sale.filter((r) => lotsOf.get(goodsOf(r))!.size > 1);
  const lots = [...new Set(sold.flatMap((r) => r.lots.map((l) => l.source)))];
  if (!lots.length) return null;
  const receipts = lots.map(receiptOfLot);
  if (receipts.some((r) => !r)) return null;
  const names = receipts as string[];
  const smallest = fyo.pesa(1).div(String(10 ** decimalsOf(fyo)));
  for (const r of sold) {
    const [posted, again] = [byLot(r.lots), byLot(r.took)];
    if (
      posted.size !== again.size ||
      [...posted].some(([lot, n]) => !near(n, again.get(lot) ?? 0))
    )
      return null;
    const worth = r.took.reduce((a, t) => a.add(t.value), fyo.pesa(0));
    if (worth.sub(r.value).abs().gte(smallest)) return null;
  }
  // Only where a bill changes what the goods cost.
  const bills = (await fyo.db.getAllRaw(ModelNameEnum.PurchaseInvoice, {
    fields: ['vatPostedTo', 'discountPostedTo'],
    filters: {
      backReference: ['in', names],
      submitted: true,
      cancelled: false,
    },
  })) as { vatPostedTo: string | null; discountPostedTo: string | null }[];
  if (
    !bills.some(
      (b) => b.vatPostedTo === 'Cost' || b.discountPostedTo === 'Goods'
    )
  )
    return null;

  const from = await billedFrom(fyo, names);
  const rates = new Map<string, Awaited<ReturnType<typeof receiptRatesOf>>>();
  for (const name of names) rates.set(name, await receiptRatesOf(fyo, name));
  const out = new Map<string, Money>();
  for (const goods of new Set(sold.map(goodsOf))) {
    const rows = sold.filter((r) => goodsOf(r) === goods);
    const its = [...new Set(rows.flatMap((r) => r.lots.map((l) => l.source)))];
    const when = Math.min(...rows.map((r) => ms(r.created)));
    if (allBilled(from, its, goods, when)) continue;
    const prices = its.map((lot) => rates.get(receiptOfLot(lot)!)?.get(goods));
    const first = prices[0];
    const isOnePrice = prices.every(
      (p) => first && p?.prices === 1 && p.rate.eq(first.rate)
    );
    const priceOf = ({ source, placedBy, quantity, came }: Took) => {
      const by = String(round(quantity));
      if (isOnePrice) return first!.rate.mul(by);
      // Units that came back before are at another sale's average price.
      if (placedBy !== source || !came) return null;
      return came.value.mul(by).div(String(came.quantity));
    };
    if (rows.some((r) => r.took.some((t) => !priceOf(t)))) continue;
    const parts = new Map<string, { units: number; amount: Money }>();
    for (const r of rows)
      for (const t of r.took) {
        const id = `${keyOf(r.item, r.location, r.batch)}\u0000${t.source!}`;
        const at = parts.get(id) ?? { units: 0, amount: fyo.pesa(0) };
        parts.set(id, {
          units: at.units + t.quantity,
          amount: at.amount.add(t.value).sub(priceOf(t)!),
        });
      }
    const all = [...parts.values()];
    const units = all.reduce((a, p) => a + p.units, 0);
    const average = all
      .reduce((a, p) => a.add(p.amount), fyo.pesa(0))
      .div(String(round(units)));
    for (const [id, p] of parts)
      out.set(id, p.amount.div(String(round(p.units))).sub(average));
  }
  return out.size ? out : null;
}
