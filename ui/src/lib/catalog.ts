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

export interface QuoteSummary {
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

export interface QuoteView {
  name: string;
  status: string;
  party: string;
  date: string;
  currency: string;
  items: QuoteLine[];
  netTotal: string;
  taxes: { account: string; rate: number; amount: string }[];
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

/** The quotes list's tabs: all, not yet invoiced, invoiced. */
export const QUOTE_FILTERS = ['all', 'open', 'invoiced'] as const;
export type QuoteFilter = typeof QUOTE_FILTERS[number];

export function quoteFilterParam(f: QuoteFilter): string | undefined {
  return f === 'open' ? 'false' : f === 'invoiced' ? 'true' : undefined;
}

/** An entered line on an approval: the unit as given, and its stock unit. */
export interface EnteredUnit extends InUnit {
  stockUnit: string;
}

/**
 * The same decimal number, exactly. A stock rate can carry more places than
 * money holds (8.33333333333), so beyond that the digits are compared as
 * written, trailing zeros aside.
 */
function plainDecimal(v: unknown): string | null {
  const text = typeof v === 'number' ? String(v) : v;
  if (typeof text !== 'string') return null;
  const m = /^\s*(-?)(\d+)(?:\.(\d*))?\s*$/.exec(text);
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
    !live.contentHash ||
    live.contentHash !== approval.contentHash ||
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
