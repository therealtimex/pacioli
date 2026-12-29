/**
 * Comparing, summing and splitting quantities of stock (issue 187).
 *
 * Quantities are floating-point numbers, and adding them up leaves an error:
 * 3.8 + 1.8 + 4.3 gives 9.899999999999999. Compared exactly, shipping all
 * 9.9 was refused, and a lot kept 0.000000000000002 that nothing could take.
 * The rule: when the check says there is enough, the lots can give it all.
 * So the check (StockManager) and the costs (valuation.ts) both use this.
 *
 * Two sizes. SHORT: is there enough? Quantities are entered with 6 decimals,
 * so a real shortage is 0.000001 or more. Float error, far smaller: is
 * anything left in this lot? What is more than that is real (a quantity
 * converted from another unit has more decimals) and stays in its lot.
 *
 * No stored quantity is rounded.
 */
export const SHORT = 0.0000005;

/** What adding and taking `held` units can leave; always well under SHORT. */
export const floatError = (held: number): number =>
  Math.min(1e-7, Math.max(1e-9, Math.abs(held) * 1e-12));

/** Whether `available` isn't enough for `needed`. */
export const isShort = (needed: number, available: number): boolean =>
  needed - available >= SHORT;

/** By how much, for a message; 0 when there is enough. */
export const shortBy = (needed: number, available: number): number =>
  isShort(needed, available) ? Number((needed - available).toFixed(6)) : 0;

/**
 * What an invoice (or one line of it) still has to ship or receive, issue
 * 193. 9.9 shipped as 4.3 and 5.6 leaves 0.0000000000000009, which no
 * shipment could take and which left a credit note with nothing to take
 * back. A rest under SHORT is 0, and a line that lacks less than that is
 * whole again (shipments cancelled). Any other rest stays as it is. Below 0
 * on a credit note.
 */
export function leftToTransfer(row: object): number {
  const { quantity, stockNotTransferred } = row as {
    quantity?: unknown;
    stockNotTransferred?: unknown;
  };
  const left = Number(stockNotTransferred ?? 0) || 0;
  if (typeof quantity === 'number' && Math.abs(quantity - left) < SHORT) {
    return quantity;
  }
  return Math.abs(left) < SHORT ? 0 : left;
}

/** Whether `rest` of `whole` is nothing but float error. */
export const isNothing = (rest: number, whole: number): boolean =>
  rest <= floatError(whole);

/**
 * What taking `wanted` from a lot of `held` takes: all of it when only float
 * error would stay behind, or when there is less than is wanted.
 */
export const takeOf = (wanted: number, held: number): number =>
  isNothing(held - wanted, held) ? held : wanted;

/**
 * A running total that doesn't drift (Neumaier's sum): 20,000 entries of 1/3
 * add up to what one multiplication gives.
 */
export class Total {
  #sum = 0;
  #lost = 0;

  constructor(start = 0) {
    this.#sum = start;
  }

  add(n: number): this {
    const sum = this.#sum + n;
    this.#lost +=
      Math.abs(this.#sum) >= Math.abs(n)
        ? this.#sum - sum + n
        : n - sum + this.#sum;
    this.#sum = sum;
    return this;
  }

  get value(): number {
    const value = this.#sum + this.#lost;
    return Math.abs(value) <= floatError(0) ? 0 : value;
  }

  /** With what `value` shows as 0. */
  get exact(): number {
    return this.#sum + this.#lost;
  }

  copy(): Total {
    const c = new Total(this.#sum);
    c.#lost = this.#lost;
    return c;
  }
}

/**
 * Up to this much left of a quantity is nothing: 0.8 less 0.1 and 0.7 is
 * -1.1e-16 in floating point.
 */
export const NOTHING_LEFT = 1e-9;

/** A quantity as text for pesa, which refuses the exponent form (2.2e-16). */
export const quantityText = (n: number): string => {
  const text = String(n);
  return text.includes('e') ? n.toFixed(20) : text;
};
