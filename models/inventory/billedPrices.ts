/**
 * Pacioli (#459, #460): which billed units had another price than the goods
 * that came in, by item, over the goods receipts and bills that belong
 * together (receivedNotBilled.ts).
 *
 * Units billed at a price at which as many came are right. Only what is left
 * over on both sides is compared, in the order of the documents. Two items
 * never even each other out: each one's value is wrong then.
 */
import type { Money } from 'pesa';

export interface CameLine {
  item: string;
  rate: Money;
  quantity: number;
  /** Its storage place and batch. */
  place: string;
}

export interface BilledLine {
  item: string;
  invoice: string;
  rate: Money;
  quantity: number;
  /**
   * Issue 434: of a bill in a foreign currency, how far its rate can be from the
   * receipt's, which was rounded to the company's currency.
   */
  near?: number;
}

export interface PriceDifference {
  item: string;
  invoice: string;
  receiptRate: Money;
  invoiceRate: Money;
  quantity: number;
  difference: Money;
}

const LEAST = 1e-6;
const round = (n: number) => Math.round(n * 1e6) / 1e6;

export function priceDifferencesOf(
  came: CameLine[],
  billed: BilledLine[]
): PriceDifference[] {
  const out: PriceDifference[] = [];
  for (const item of new Set(billed.map((l) => l.item))) {
    const lines = came.filter((l) => l.item === item);
    if (!lines.length) continue;
    const its = differencesOfItem(
      lines.map((l) => ({ ...l })),
      billed.filter((l) => l.item === item).map((l) => ({ ...l }))
    );
    if (!evensOut(lines, its)) out.push(...its);
  }
  return out;
}

function differencesOfItem(
  came: CameLine[],
  billed: BilledLine[]
): PriceDifference[] {
  const first = came[0].rate;
  const isNear = (b: BilledLine, rate: Money) =>
    !!b.near && Math.abs(b.rate.sub(rate).float) <= b.near;
  const isAt = (b: BilledLine, rate: Money) =>
    b.rate.eq(rate) || isNear(b, rate);
  const use = (b: BilledLine, c: CameLine) => {
    const units = round(Math.min(b.quantity, c.quantity));
    b.quantity = round(b.quantity - units);
    c.quantity = round(c.quantity - units);
    return units;
  };
  for (const b of billed)
    for (const c of came) if (c.rate.eq(b.rate)) use(b, c);
  for (const b of billed) for (const c of came) if (isAt(b, c.rate)) use(b, c);
  const out: PriceDifference[] = [];
  const add = (b: BilledLine, receiptRate: Money, quantity: number) => {
    if (isAt(b, receiptRate)) return;
    const same = out.find(
      (x) =>
        x.invoice === b.invoice &&
        x.invoiceRate.eq(b.rate) &&
        x.receiptRate.eq(receiptRate)
    );
    const units = round((same?.quantity ?? 0) + quantity);
    const difference = b.rate.sub(receiptRate).mul(units);
    if (same) Object.assign(same, { quantity: units, difference });
    else {
      const { item, invoice, rate: invoiceRate } = b;
      const quantity = units;
      out.push({
        item,
        invoice,
        receiptRate,
        invoiceRate,
        quantity,
        difference,
      });
    }
  };
  for (const b of billed) {
    for (const c of came) {
      if (b.quantity <= LEAST) break;
      if (c.quantity > LEAST) add(b, c.rate, use(b, c));
    }
    // More billed than came: right at a price that they came at.
    if (b.quantity > LEAST && !came.some((c) => isAt(b, c.rate)))
      add(b, first, b.quantity);
  }
  return out;
}

/** One item's differences that sum to 0, in one place and batch. */
function evensOut(came: CameLine[], its: PriceDifference[]): boolean {
  if (its.length < 2 || new Set(came.map((l) => l.place)).size > 1)
    return false;
  const [one, ...rest] = its;
  return rest.reduce((a, x) => a.add(x.difference), one.difference).isZero();
}
