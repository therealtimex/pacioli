/**
 * Issue 325: the core drops a coupon when an invoice is saved, also when it
 * posts, if the coupon doesn't apply today: it is switched off or out of its
 * dates, its item has a newer rule that comes first, or price rules are off as
 * a whole. A till sale posts at the price its customer paid, so it keeps its
 * coupon, and the use is counted. That loosens nothing: its price is checked
 * before (assertPricingCurrent), and what posts is compared with what was
 * approved. Any other draft loses it, as before. It is for the instance that
 * is submitted, while it is: a copy of the invoice read meanwhile isn't it.
 */
import type { Doc } from 'fyo/model/doc';

const kept = new WeakSet<Doc>();

/** Posts `doc` with `fn`; a till's sale or return keeps its coupons. */
export async function keepingCoupons<T>(
  doc: Doc,
  fn: () => Promise<T>
): Promise<T> {
  if (!doc.tillSession) return await fn();
  kept.add(doc);
  try {
    return await fn();
  } finally {
    kept.delete(doc);
  }
}

export const isKeepingCoupons = (doc: Doc): boolean => kept.has(doc);
