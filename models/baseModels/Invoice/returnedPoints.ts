/**
 * Issue 201: what a return of a sale partly paid with loyalty points gives
 * back: its share of the points, and of what they were worth.
 *
 * - The share is what the return's own goods come to, after its discounts and
 *   with tax, as a part of what the sale's came to (Invoice.goodsTotal). The
 *   rest of it is money. So points are never worth more than the goods.
 * - Points and value are each rounded from the running total of the sale's
 *   returns, less what the returns before this one gave; the return that
 *   completes the sale takes what is left, as it does of every other amount.
 *   So the returns of a whole sale give back exactly its points and their
 *   value, however it is split.
 * - The value is what the points were worth when the sale posted
 *   (`postedLoyaltyValue`), not what a point is worth now.
 *
 * A return keeps its own value in `postedLoyaltyValue`, from each save.
 */
import { ValidationError } from 'fyo/utils/errors';
import { ModelNameEnum } from 'models/types';
import type { Money } from 'pesa';
import type { Invoice } from './Invoice';
import { moneyUnits, unitsMoney } from './taxBase';

export interface ReturnedPoints {
  value: Money;
  points: number;
}

/** Stored where the sale's or an earlier return's value isn't known. */
export const UNKNOWN_VALUE = 'Unknown';

/** `amount` * `part` / `whole`, half up, in whole units. */
const shareOf = (amount: bigint, part: bigint, whole: bigint) =>
  whole > 0n ? (2n * amount * part + whole) / (2n * whole) : 0n;

const within = (n: bigint, low: bigint, high: bigint) => {
  const least = n < low ? low : n;
  return least > high ? high : least;
};

/** Null where the value of the sale's points, or of an earlier return's, isn't known. */
export async function returnedPointsOf(
  ret: Invoice
): Promise<ReturnedPoints | null> {
  const fyo = ret.fyo;
  const sale = (await fyo.doc.getDoc(
    ret.schemaName,
    ret.returnAgainst
  )) as Invoice;
  const worth = sale.keptLoyaltyValue();
  if (!worth) return null;
  const decimals = ret.taxBaseDecimals;
  const units = (amount: Money | undefined) =>
    amount ? moneyUnits(amount.abs(), decimals) : 0n;
  const saleValue = units(worth);
  const salePoints = BigInt(sale.loyaltyPoints ?? 0);
  const saleGoods = units(await sale.goodsTotal());
  const gives = (value: bigint, points: bigint) => ({
    value: unitsMoney(fyo, value, decimals),
    points: Number(points),
  });

  // The goods at the sale's own terms, for the limit (returnLimit.ts).
  if (ret._withoutCompletion) {
    const goods = units(await ret.goodsTotal());
    return gives(
      within(shareOf(saleValue, goods, saleGoods), 0n, goods),
      shareOf(salePoints, goods, saleGoods)
    );
  }

  let goodsBefore = 0n;
  let valueLeft = saleValue;
  let pointsLeft = salePoints;
  let moneyLeft = units(sale.grandTotal);
  const earlier = await ret.returnsBefore(sale);
  for (const other of earlier) {
    const value = other.valueGivenBefore();
    if (!value) return null;
    goodsBefore += units(await other.goodsTotal());
    valueLeft -= units(value);
    pointsLeft -= BigInt(other.loyaltyPoints ?? 0);
    moneyLeft -= units(other.grandTotal);
  }
  if (await ret.getReturnCompletion(earlier))
    return gives(valueLeft, pointsLeft);

  const goods = units(await ret.goodsTotal());
  const back = goodsBefore + goods;
  const value = shareOf(saleValue, back, saleGoods) - (saleValue - valueLeft);
  const points =
    shareOf(salePoints, back, saleGoods) - (salePoints - pointsLeft);
  // Never worth more than the goods, nor less than leaves the money within
  // what is left: after a return in the middle was cancelled, a rounding can
  // be a unit off.
  const most = goods < valueLeft ? goods : valueLeft;
  return gives(
    within(value, goods > moneyLeft ? goods - moneyLeft : 0n, most),
    within(points, 0n, pointsLeft)
  );
}

/**
 * What stays with the sale once `ret` has brought its last goods back: a
 * return whose tax or line discount was changed doesn't complete the sale
 * (Invoice.getReturnCompletion), so it gives its own share, not the rest.
 * Null when goods are still out, or nothing stays.
 */
export async function pointsStaying(
  ret: Invoice
): Promise<ReturnedPoints | null> {
  const sale = (await ret.fyo.doc.getDoc(
    ret.schemaName,
    ret.returnAgainst
  )) as Invoice;
  const own = await returnedPointsOf(ret);
  let value = sale.keptLoyaltyValue()?.abs();
  if (!value || !own) return null;
  const earlier = await ret.returnsBefore(sale);
  if (!(await takesTheLast(sale, [...earlier, ret]))) return null;
  let points = sale.loyaltyPoints ?? 0;
  for (const other of earlier) {
    value = value.sub(other.valueGivenBefore()?.abs() ?? ret.fyo.pesa(0));
    points -= other.loyaltyPoints ?? 0;
  }
  value = value.sub(ret.keptLoyaltyValue()?.abs() ?? own.value);
  points -= ret.keepsStoredAmounts ? ret.loyaltyPoints ?? 0 : own.points;
  return value.isPositive() || points > 0 ? { value, points } : null;
}

/** Whether every unit of `sale` is back, by its posted returns and `also`. */
async function isWhole(sale: Invoice, also: Invoice): Promise<boolean> {
  const returns = (await sale.getSubmittedReturns()).filter(
    ({ name }) => name !== also.name
  );
  return await takesTheLast(sale, [...returns, also]);
}

async function takesTheLast(sale: Invoice, returns: Invoice[]) {
  const left = sale.items!.map((item) => Math.abs(item.quantity ?? 0));
  for (const [i, ret] of returns.entries()) {
    const takes = await ret.getReturnTakes(sale, returns.slice(0, i));
    for (const { line, quantity } of takes.flat()) left[line] -= quantity;
  }
  return left.every((quantity) => quantity <= 1e-9);
}

/**
 * Whether `ret`, posted or just cancelled, is what makes its sale returned
 * whole: the sale then no longer counts as a use of its loyalty program.
 */
export async function makesSaleWhole(ret: Invoice): Promise<boolean> {
  if (!ret.redeemsPoints || !ret.isReturn || !ret.returnAgainst) return false;
  const sale = (await ret.fyo.doc.getDoc(
    ModelNameEnum.SalesInvoice,
    ret.returnAgainst
  )) as Invoice;
  return await isWhole(sale, ret);
}

/**
 * Refuses a return that, with the sale's other posted returns, gives back
 * more points than the sale took: one posted elsewhere, or changed by hand.
 */
export async function assertPointsWithinSale(ret: Invoice): Promise<void> {
  if (!ret.isReturn || !ret.redeemsPoints) return;
  const sale = (await ret.fyo.doc.getDoc(
    ret.schemaName,
    ret.returnAgainst
  )) as Invoice;
  const took = sale.loyaltyPoints ?? 0;
  const gave = (await sale.getSubmittedReturns(ret.name)).reduce(
    (sum, other) => sum + (other.loyaltyPoints ?? 0),
    0
  );
  const gives = ret.loyaltyPoints ?? 0;
  if (gives <= took - gave) return;
  throw new ValidationError(
    ret.fyo.t`This return gives back ${gives} points, but only ${
      took - gave
    } of the ${took} that ${sale.name as string} took are left to give back.`
  );
}
