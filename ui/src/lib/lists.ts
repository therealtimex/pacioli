/**
 * r20: the read-only lists of v0.3's selling side, as the views return them:
 * loyalty programs and a customer's points (#16; agent-tools/tools/
 * loyalty.ts), pricing rules and coupon codes (#15; pricingRules.ts) and a
 * lead (#13; leads.ts). Pure: no Vue, no DOM (tested in
 * ui/tests/testApprovalUi.spec.ts).
 */
import { toUnits } from './money';

export interface LoyaltyProgram {
  name: string;
  enabled: boolean;
  fromDate: string | null;
  toDate: string | null;
  tiers: { name: string | null; pointsPerUnit: number; minimumSpent: string }[];
  /** What one point is worth when redeemed, in company currency. */
  pointValue: string;
  expiryDays: number;
  expenseAccount: string;
  maximumUse: number | null;
  used: number;
  /** How many customers are enrolled. */
  customers: number;
}

export interface LoyaltyEntry {
  invoice: string;
  date: string | null;
  /** Earned (> 0) or redeemed (< 0). */
  points: number;
  program: string;
  tier: string | null;
  expiryDate: string | null;
  /** Issue 197: the last day they can be used; null: they don't expire. */
  lastDay: string | null;
  invoiceTotal: string;
  /** Issue 290: a sale in another currency: its total in that one. */
  invoiceOwnTotal?: { currency: string; total: string };
  /**
   * agent r214: what a redemption took off its invoice, as it posts
   * (currency-rounded, e.g. '5.00'); null for points earned.
   */
  redeemedValue?: string | null;
  /** Issue 201: the sale this return is of; it gave points back. */
  returnOf?: string;
  /** Issue 197: points it earned, taken back by a cancel or a credit note;
   * on the earning itself, when none of it is left. */
  takenBack?: boolean;
  /** Issue 197: points earned: some can still be used as at the date. */
  redeemable?: boolean;
  /** Issue 290: part of the owner's correction of `sale`, `total` in all. */
  correction?: { sale: string; total: number; by: string; reason: string };
}

/**
 * Issue 290: a posted sale in another currency whose points differ from the
 * program's rule (list_foreign_sale_points).
 */
export interface ForeignSale {
  party: string;
  invoice: string;
  currency: string;
  total: string;
  booksTotal: string;
  /** Its points after its returns, and by the rule; null: not known. */
  points: number;
  byRule: number | null;
  /** Goods of it came back, so its points are what is left. */
  returned?: boolean;
  /** Why no number, or why to check it first. */
  reason?: 'PROGRAM_CHANGED' | 'EARNED_NONE';
  /** Too many (> 0) or too few (< 0). */
  difference: number | null;
  /** Of the points too many, those posted sales have used. */
  used: number;
  /** What the owner can correct it by; null when there is nothing to. */
  correction: {
    points: number;
    entries: { invoice: string; points: number }[];
    /** The last day the points can be used; null: they don't expire. */
    lastDay: string | null;
  } | null;
}

export interface ForeignSalePoints {
  count: number;
  sales: ForeignSale[];
  customers: {
    party: string;
    tooMany: number;
    tooFew: number;
    used: number;
  }[];
}

export interface CustomerLoyalty {
  party: string;
  program: string | null;
  /** The balance the core records (keeps expired points). */
  points: number;
  asOf: string;
  /** What can be redeemed as at `asOf` (what redemption checks use). */
  redeemable: number;
  /** Issue 197: sales that used points no posted sale gives any more. */
  uncovered: {
    invoice: string;
    date: string;
    points: number;
    value: string | null;
  }[];
  /** Issue 290: its sales whose points differ from the rule. */
  foreignSales?: ForeignSale[];
  /** Of all their points too many, how many posted sales have used. */
  foreignUsed?: number;
  entries: LoyaltyEntry[];
}

export type EntryState =
  | 'redeemed'
  | 'expired'
  | 'later'
  | 'active'
  // Issues 201, 197: what a return gave back, or a sale had earned, taken back.
  | 'takenBack'
  // Issue 290: the owner's correction.
  | 'corrected'
  // Issue 197: used, or held for a later sale.
  | 'notRedeemable';

/**
 * An entry as at a date, the way redemption counts it
 * (models/helpers.ts redeemableIn): a lot counts while it is posted by the
 * date and its last day isn't before it. Anything dated after the date, a
 * redemption too, is "after the date" (verifier-2 r31): it has not
 * happened as at then.
 */
export function entryState(e: LoyaltyEntry, asOf: string): EntryState {
  if (e.date && e.date > asOf) return 'later';
  if (e.correction) return 'corrected';
  if (e.takenBack) return 'takenBack';
  if (e.points < 0) return e.returnOf ? 'takenBack' : 'redeemed';
  if (e.lastDay && e.lastDay < asOf) return 'expired';
  return e.redeemable === false ? 'notRedeemable' : 'active';
}

/**
 * The points recorded as at the view's date: every entry dated on or before
 * it, expired points kept, as the books keep them. (`points`, the customer's
 * balance, is today's, and nets redemptions dated after the date too.)
 */
export function recordedAsOf(c: CustomerLoyalty): number {
  return c.entries
    .filter((e) => e.date !== null && e.date <= c.asOf)
    .reduce((a, e) => a + e.points, 0);
}

/**
 * Points recorded as at the date but not redeemable then: expired by then,
 * or held for a redemption dated after it (redemption counts later
 * redemptions too: models/helpers.ts redeemableIn).
 */
export function notRedeemable(c: CustomerLoyalty): number {
  return Math.max(0, recordedAsOf(c) - c.redeemable);
}

/** pointValue × points, as an amount string (2 decimals). */
export function pointsWorth(
  points: number,
  pointValue: string,
  decimals = 2
): string {
  // ui r170 (lead's core2 r168 sweep 1): exact, to the currency's unit,
  // half away from zero, as a redemption takes it off the invoice (the
  // server's loyaltyAmountOf): 333 × 0.015 is 5.00, never 4.99; VND 0
  // places, rounded once.
  const m = /^(-?)(\d*)(?:\.(\d+))?$/.exec(String(pointValue).trim());
  if (!m || !(m[2] || m[3]) || !Number.isInteger(points)) return '';
  const frac = m[3] ?? '';
  const value = BigInt(`${m[2] || '0'}${frac}`) * (m[1] ? -1n : 1n);
  let units = BigInt(points) * value; // in 10^-frac.length
  const drop = frac.length - decimals;
  if (drop > 0) {
    const div = 10n ** BigInt(drop);
    const size = units < 0n ? -units : units;
    const q = size / div + ((size % div) * 2n >= div ? 1n : 0n);
    units = units < 0n ? -q : q;
  } else units *= 10n ** BigInt(-drop);
  const digits = (units < 0n ? -units : units)
    .toString()
    .padStart(decimals + 1, '0');
  const sign = units < 0n ? '-' : '';
  return decimals
    ? `${sign}${digits.slice(0, -decimals)}.${digits.slice(-decimals)}`
    : `${sign}${digits}`;
}

/**
 * The discount kinds, as agent-tools/tools/pricingRules.ts DISCOUNT_KINDS has
 * them (a test compares the two).
 */
export const DISCOUNT_KINDS = ['rate', 'percentage', 'amount'] as const;
export type DiscountKind = typeof DISCOUNT_KINDS[number];
/** Each kind's words (i18n keys, with {value}). */
export const DISCOUNT_KIND_KEY: Record<DiscountKind, string> = {
  rate: 'pricing.discount.rate',
  percentage: 'pricing.discount.percentage',
  amount: 'pricing.discount.amount',
};

export interface PricingRule {
  name: string;
  title: string;
  enabled: boolean;
  items: { item: string; unit: string | null }[];
  discount: { kind: string; value: string };
  priority: number;
  couponOnly: boolean;
  minQuantity: number | null;
  maxQuantity: number | null;
  minAmount: string | null;
  maxAmount: string | null;
  validFrom: string | null;
  validTo: string | null;
}

export interface CouponCode {
  code: string;
  name: string;
  enabled: boolean;
  pricingRule: string;
  minAmount: string | null;
  maxAmount: string | null;
  validFrom: string | null;
  validTo: string | null;
  maximumUse: number | null;
  used: number;
  remaining: number | null;
}

export type Validity = 'always' | 'notYet' | 'valid' | 'ended';

/** Whether a from–to range covers `today` (either end may be open). */
export function validity(
  from: string | null,
  to: string | null,
  today: string
): Validity {
  if (!from && !to) return 'always';
  if (from && today < from) return 'notYet';
  if (to && today > to) return 'ended';
  return 'valid';
}

/** A coupon used as many times as it may be. */
export function usedUp(c: CouponCode): boolean {
  return c.maximumUse !== null && c.remaining === 0;
}

/** An amount limit that is set (the views give null for none). */
export function hasAmount(v: string | null): boolean {
  const u = toUnits(v);
  return u !== null && u !== 0n;
}

export interface Lead {
  name: string;
  status: string;
  email: string | null;
  mobile: string | null;
  address: string | null;
  customer: string | null;
}
