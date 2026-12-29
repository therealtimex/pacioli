/**
 * Pacioli: a shipment that is invoiced only in part, and what is left of it.
 *
 * left = shipped - came back - invoiced + credited units whose goods came back,
 * never below 0, in the unit that the stock is counted in. A credit note for
 * goods that stayed with the customer lowers what they pay: its units aren't
 * invoiced again.
 */
import type { Fyo } from 'fyo';
import { ModelNameEnum } from 'models/types';
import { goodsBackOf, goodsKey, pricesOf, q, rateOf, str } from './goodsBack';
import type { GoodsBack, Raw } from './goodsBack';

/** One item (and batch) of a shipment, in the stock unit. */
export interface Uninvoiced {
  item: string;
  batch: string;
  shipped: number;
  back: number;
  invoiced: number;
  credited: number;
  /** Of those, whose goods came back. */
  creditedBack: number;
  /** Of those, by count only: the return doesn't name the credit note. */
  assumedBack: number;
  left: number;
  /** Less than 1% of what the customer kept, and not in whole pieces. */
  isSmall: boolean;
  isWhole: boolean;
  /** At several prices: what is left at each; null when that isn't told. */
  at: { price: number; told: number; units: number }[] | null;
  prices: number[];
}

/** A foreign price has at least four decimals: no further off than this. */
const PRICE_STEP = 0.0001;

/** Below this part of what the customer kept, a rest is usually rounding. */
const SMALL = 0.01;

/** The rule, for one kind of goods of a shipment: what no invoice has. */
export function unitsLeft(x: {
  shipped: number;
  back: number;
  invoiced: number;
  /** By credit notes, whether the goods came back or not. */
  credited: number;
  /** Of those that came back: on a return that names a note of the order's. */
  backForOrder?: number;
}): number {
  const creditedBack = Math.min(x.credited, x.back - (x.backForOrder ?? 0));
  return Math.max(0, q(x.shipped - x.back - x.invoiced + creditedBack));
}

/** Whether a rest is usually rounding: never of goods in whole pieces. */
export const isSmallRest = (left: number, kept: number, isWhole: boolean) =>
  left > 0 && !isWhole && left < q(kept * SMALL);

/** Units on posted returns, by the credit note that these name. */
function backBy(now: GoodsBack, key: string) {
  const units = (keep: (note: string) => boolean) =>
    now.returns
      .filter((r) => r.isPosted && keep(r.note))
      .flatMap((r) => r.lines)
      .filter((l) => goodsKey(l) === key)
      .reduce((a, l) => a + l.units, 0);
  return {
    own: units((note) => now.noteLines.has(note)),
    /** Of an invoice made from the order: not this shipment's invoices'. */
    order: units((note) => !!note && !now.noteLines.has(note)),
    none: units((note) => !note),
  };
}

/** What is left at each price; null when the documents don't tell. */
function leftAtPrices(
  now: GoodsBack,
  key: string,
  isMoved: boolean,
  rates: Map<string, number>
) {
  const lines = now.lines.filter((l) => goodsKey(l) === key);
  const at = pricesOf(now.lines, key).map((price) => {
    const units = lines
      .filter((l) => rateOf(l) === price)
      .reduce((a, l) => a + l.units, 0);
    return { price, told: units, units };
  });
  // At which price goods came back or were credited isn't worked out.
  if (isMoved) return null;
  for (const [bill, billLines] of now.billLines)
    for (const l of (billLines as Raw[]).filter((l) => goodsKey(l) === key)) {
      // A foreign invoice's price is rounded in its currency, then times this.
      const rate = rates.get(bill) ?? 1;
      const slack = rate === 1 ? 1e-6 : rate * PRICE_STEP;
      const its = at.filter(
        (x) => Math.abs(x.price - rateOf(l) * rate) < slack
      );
      if (its.length !== 1) return null;
      its[0].units = q(its[0].units - Number(l.units));
    }
  return at.some((x) => x.units < 0) ? null : at;
}

/** What is left to invoice of a posted shipment, item by item. */
export async function uninvoicedOf(
  fyo: Fyo,
  head: { name: string; date: string; order?: string }
): Promise<{ goods: Uninvoiced[]; now: GoodsBack }> {
  const now = await goodsBackOf(fyo, ModelNameEnum.Shipment, head);
  const goods: Uninvoiced[] = [];
  const bills = now.bills.length
    ? ((await fyo.db.getAllRaw(ModelNameEnum.SalesInvoice, {
        fields: ['name', 'exchangeRate'],
        filters: { name: ['in', now.bills.map((b) => b.name)] },
      })) as Raw[])
    : [];
  const rates = new Map(
    bills.map((b) => [str(b.name), Number(b.exchangeRate) || 1])
  );
  for (const [key, g] of now.goods) {
    // Goods of an order can be invoiced from the order too.
    const byOrder = q(g.billed - Math.max(0, q(g.onBills - g.noted)));
    const invoiced = q(g.onBills + byOrder);
    const back = backBy(now, key);
    const left = unitsLeft({
      ...{ shipped: g.came, back: g.back, invoiced, credited: g.noted },
      backForOrder: back.order,
    });
    const prices = pricesOf(now.lines, key);
    const unit = str(await fyo.getValue(ModelNameEnum.Item, g.item, 'unit'));
    const isWhole =
      !!unit && !!(await fyo.getValue(ModelNameEnum.UOM, unit, 'isWhole'));
    goods.push({
      ...{ item: g.item, batch: g.batch, shipped: g.came, back: g.back },
      ...{ invoiced, credited: g.noted, left, prices },
      creditedBack: Math.min(g.noted, q(back.own + back.none)),
      assumedBack: q(Math.min(Math.max(0, g.noted - back.own), back.none)),
      isWhole,
      isSmall: isSmallRest(left, q(g.came - g.back), isWhole),
      at:
        prices.length > 1
          ? leftAtPrices(now, key, !!(g.back || g.noted || byOrder), rates)
          : null,
    });
  }
  return { goods, now };
}
