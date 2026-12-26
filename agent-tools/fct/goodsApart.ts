/**
 * Issue 382: a foreign contractor that delivers goods and does services under
 * prices of their own. The goods bear no contractor's VAT and 1% corporate tax
 * (Circular 69/2025 Art. 9(3)(c); Decree 320/2025 Art. 12(3)(a)); the saved
 * rates are for the services. Only when the owner said so
 * (`savedGoodsApart`): with one price for both, the whole has one rate.
 *
 * Each part is rounded for itself, in the voucher and on the return alike.
 */
import { parseUnits, Units, ZERO } from '../decimal';
import { grossUp, pct } from '../tools/fctReturn';

export const GOODS_APART_RATES = { vat: 0, cit: 1 } as const;

export const DONG = parseUnits('1')!;

/** What a bill puts on the payable: for its goods, and in all. */
export interface BillParts {
  goods: Units;
  total: Units;
  /** The smallest amount of the bill's currency: 1 đồng, or 1 cent. */
  step: Units;
}

/**
 * The goods in a payment of `amount`, after `before` was paid on the bill. A
 * payment has the bill's proportion, in whole đồng or cents: what is due up to it less
 * what came before, so that all payments add up to the bill's goods.
 */
export function goodsIn(bill: BillParts, before: Units, amount: Units): Units {
  if (bill.total <= ZERO) return ZERO;
  const upTo = (paid: Units) => {
    if (paid <= ZERO) return ZERO;
    if (paid >= bill.total) return bill.goods;
    const part = (bill.goods * paid) / bill.total;
    return part - (part % bill.step);
  };
  return upTo(before + amount) - upTo(before);
}

export interface PartTax {
  base: Units;
  vat: Units;
  /** Before the treaty relief. */
  citBeforeRelief: Units;
  relief: Units;
  cit: Units;
}

/** One part's taxes, on what is paid for it. */
export function partTax(
  paid: Units,
  rates: { vat: number; cit: number },
  terms: { priceIncludesTax: boolean; treatyCitReliefPercent: number }
): PartTax {
  const base = terms.priceIncludesTax
    ? paid
    : grossUp(paid, rates.vat + rates.cit);
  const citBeforeRelief = pct(base, rates.cit);
  const relief = pct(citBeforeRelief, terms.treatyCitReliefPercent);
  return {
    base,
    vat: pct(base, rates.vat),
    citBeforeRelief,
    relief,
    cit: citBeforeRelief - relief,
  };
}
