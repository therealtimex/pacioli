/**
 * v0.3 read-only views (agent-tools/VIEW.md): quotes (#12), price lists
 * (#14) and units (#17), and the line "as entered" in another unit (#17)
 * next to the signed figures on an approval. No Vue, no DOM (tested in
 * ui/tests/testApprovalUi.spec.ts).
 */
import { toUnits } from './money';

/** #17: a line given in another unit, as the agent gave it. */
export interface InUnit {
  unit: string;
  quantity: number;
  rate: string;
  conversionFactor: number;
}

export interface QuoteLine {
  item: string;
  description: string | null;
  /** In the stock unit, like an invoice line (what would post). */
  quantity: number;
  rate: string;
  amount: string;
  tax: string | null;
  stockUnit?: string;
  inUnit?: InUnit;
}

export interface QuoteInvoice {
  name: string;
  date: string;
  grandTotal: string;
  status: string;
}

/** #75: a sales order made from a quote (agent-dev's quote views). */
export interface QuoteOrder {
  name: string;
  date: string | null;
  grandTotal: string;
  status: string;
  /** Task 75 v2: its state as get_order gives it (the one quote's view). */
  state?: string;
}

/**
 * #75: what a quote became, from the view: the order it became (the newest
 * confirmed or closed one, else the newest draft; null: none), its status
 * (task 75 v2: "Ordered" or "Order drafted") and how many other orders not
 * cancelled.
 */
export interface QuoteOrdered {
  orders?: QuoteOrder[];
  orderedAs?: string | null;
  orderedAsStatus?: string | null;
  orderedMore?: number;
}

export interface QuoteSummary extends QuoteOrdered {
  name: string;
  status: string;
  party: string;
  date: string;
  grandTotal: string;
  invoices: QuoteInvoice[];
}

export interface QuotesView {
  count: number;
  truncated: boolean;
  quotes: QuoteSummary[];
}

export interface QuoteView extends QuoteOrdered {
  name: string;
  status: string;
  party: string;
  date: string;
  currency: string;
  items: QuoteLine[];
  netTotal: string;
  /** Task pr1: `rate` is null when the row's lines are at different rates. */
  taxes: {
    account: string;
    rate: number | null;
    amount: string;
    rates?: { rate: number; base: string | null; amount: string }[];
  }[];
  grandTotal: string;
  terms: string | null;
  priceList: string | null;
  /** Always false: a quote never posts. */
  postsToLedger: false;
  invoices: QuoteInvoice[];
}

export interface PriceListSummary {
  name: string;
  for: 'Sales' | 'Purchases' | 'Both';
  enabled: boolean;
  /** How many rates. */
  prices: number;
}

export interface PriceListsView {
  count: number;
  priceLists: PriceListSummary[];
}

export interface PriceListView {
  name: string;
  for: 'Sales' | 'Purchases' | 'Both';
  enabled: boolean;
  prices: { item: string; unit: string; rate: string }[];
}

export interface UnitsView {
  count: number;
  units: { name: string; whole: boolean }[];
  conversions: {
    item: string;
    stockUnit: string;
    unit: string;
    factor: number;
  }[];
}

/**
 * The quotes list's tabs: all, open (#75 task 75 v2: nothing made from it,
 * no invoice and no order), not yet invoiced, invoiced.
 */
export const QUOTE_FILTERS = [
  'all',
  'open',
  'notInvoiced',
  'invoiced',
] as const;
export type QuoteFilter = typeof QUOTE_FILTERS[number];

/** The view's `invoiced` for a tab. */
export function quoteFilterParam(f: QuoteFilter): string | undefined {
  return f === 'open' || f === 'notInvoiced'
    ? 'false'
    : f === 'invoiced'
    ? 'true'
    : undefined;
}

/** The view's `ordered` for a tab (task 75 v2: open, no order). */
export function quoteOrderedParam(f: QuoteFilter): string | undefined {
  return f === 'open' ? 'false' : undefined;
}

/** An entered line on an approval: the unit as given, and its stock unit. */
export interface EnteredUnit extends InUnit {
  stockUnit: string;
  /**
   * #51: from the approval's signed snapshot (shape 3), so part of what was
   * approved. False: taken from the live draft for an older approval, and
   * labelled "not signed".
   */
  signed?: boolean;
}

/**
 * The same decimal number, exactly. A stock rate can carry more places than
 * money holds (8.33333333333), so beyond that the digits are compared as
 * written, trailing zeros aside.
 */
function plainDecimal(v: unknown): string | null {
  const text = typeof v === 'number' ? String(v) : v;
  if (typeof text !== 'string') return null;
  const m = /^\s*([-\u2212]?)(\d+)(?:\.(\d*))?\s*$/.exec(text);
  if (!m) return null;
  const int = m[2].replace(/^0+(?=\d)/, '');
  const frac = (m[3] ?? '').replace(/0+$/, '');
  const sign = m[1] && (int !== '0' || frac) ? '-' : '';
  return `${sign}${int}${frac ? `.${frac}` : ''}`;
}

const sameNumber = (a: unknown, b: unknown) => {
  if (a === null || a === undefined || b === null || b === undefined)
    return false;
  const x = toUnits(a);
  const y = toUnits(b);
  if (x !== null && y !== null && a !== '' && b !== '') return x === y;
  const p = plainDecimal(a);
  return p !== null && p === plainDecimal(b);
};

/**
 * #17 on an approval (lead's decision, until #51 signs the entered unit):
 * each snapshot line's unit "as entered", taken from the live document,
 * only while the stored snapshot still describes that draft:
 *
 * - the approval is current (pending or approved, not stale, rejected or
 *   superseded) and its action is submit;
 * - the live document's content hash equals the approval's, and it is not
 *   cancelled;
 * - the live line agrees with the snapshot line, matched by position, on
 *   the item, the quantity, the rate and the amount (the stock figures that
 *   are signed).
 *
 * Otherwise that line gets null, and the page shows the signed line alone.
 * The entered unit itself is not signed (the hash covers the stock figures
 * only), so the page labels it "as entered, not signed".
 */
export function enteredUnits(args: {
  approval: {
    contentHash: string;
    action?: string;
    status: string;
    effectiveStatus?: string;
    /**
     * The core's own verdict that the stored snapshot still covers the
     * draft, in the snapshot's shape (contentMatches). Since #51 an older
     * snapshot is hashed in its own shape, so its hash no longer equals the
     * live document's; this says whether it still describes it.
     */
    current?: boolean;
  };
  snapshotItems: Record<string, unknown>[];
  live: {
    contentHash?: string | null;
    cancelled?: boolean;
    items?: Record<string, unknown>[];
  } | null;
}): (EnteredUnit | null)[] {
  const { approval, snapshotItems, live } = args;
  const none = snapshotItems.map(() => null);
  const status = approval.effectiveStatus ?? approval.status;
  if (
    !live ||
    (approval.action ?? 'submit') !== 'submit' ||
    !['pending', 'approved'].includes(status) ||
    !(
      approval.current === true ||
      (!!live.contentHash && live.contentHash === approval.contentHash)
    ) ||
    live.cancelled
  )
    return none;
  const liveItems = live.items ?? [];
  return snapshotItems.map((s, i) => {
    const l = liveItems[i];
    const inUnit = l?.inUnit as InUnit | undefined;
    if (
      !l ||
      !inUnit ||
      typeof l.stockUnit !== 'string' ||
      l.item !== s.item ||
      !sameNumber(l.quantity, s.quantity) ||
      !sameNumber(l.rate, s.rate) ||
      !sameNumber(l.amount, s.amount)
    )
      return null;
    return { ...inUnit, stockUnit: l.stockUnit };
  });
}

/** A document's own lines "as entered" (the document page: not approval content). */
export function documentEnteredUnits(
  items: Record<string, unknown>[]
): (EnteredUnit | null)[] {
  return items.map((l) =>
    l.inUnit && typeof l.stockUnit === 'string'
      ? { ...(l.inUnit as InUnit), stockUnit: l.stockUnit }
      : null
  );
}

/** A snapshot item in shape 3 (#51) carries the unit as entered, signed. */
export function isSignedShape(item: Record<string, unknown>): boolean {
  return 'transferUnit' in item;
}

/** `rate` × `factor`, exactly, rounded half up to 6 places (as the core prints it). */
export function rateInUnit(rate: unknown, factor: unknown): string {
  const r = toUnits(rate);
  const f = toUnits(factor);
  if (r === null || f === null) return '';
  const SCALE = 10n ** 12n;
  const product = (r * f) / SCALE; // still at 12 places
  const step = 10n ** 6n; // 12 → 6 places
  const neg = product < 0n;
  const abs = neg ? -product : product;
  const rounded = ((abs + step / 2n) / step) * step;
  const units = neg ? -rounded : rounded;
  const int = units / SCALE;
  const frac = (units < 0n ? -units : units) % SCALE;
  const fracText = frac
    .toString()
    .padStart(12, '0')
    .slice(0, 6)
    .replace(/0+$/, '');
  const intText = (units < 0n && int === 0n ? '-' : '') + int.toString();
  return fracText ? `${intText}.${fracText.padEnd(2, '0')}` : `${intText}.00`;
}

/**
 * #51: each snapshot line's unit as entered, from the signed snapshot: the
 * unit, quantity and factor are in the approved content; the rate per
 * entered unit is the signed stock rate × the factor. A line in its stock
 * unit (factor 1, or the same unit as its stock unit) gets null. The stock
 * unit's name is master data (`stockUnits`, from the item), only a label.
 */
export function signedEnteredUnits(
  snapshotItems: Record<string, unknown>[],
  stockUnits: (string | null | undefined)[] = []
): (EnteredUnit | null)[] {
  return snapshotItems.map((s, i) => {
    const unit = typeof s.transferUnit === 'string' ? s.transferUnit : '';
    const factor = s.unitConversionFactor;
    const stock = stockUnits[i] ?? '';
    if (!unit || factor === null || factor === undefined) return null;
    if (plainDecimal(factor) === '1' && (!stock || stock === unit)) return null;
    if (stock && stock === unit) return null;
    return {
      unit,
      quantity: Number(s.transferQuantity ?? 0),
      rate: rateInUnit(s.rate, factor),
      conversionFactor: Number(factor),
      stockUnit: stock,
      signed: true,
    };
  });
}
