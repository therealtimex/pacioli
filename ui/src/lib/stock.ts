/**
 * r22: stock (#18), as the views return it (agent-tools/tools/stock.ts):
 * GET /api/view/stock-ledger, /stock-balance, /stock-value-tie, and the
 * stock documents (Shipment, PurchaseReceipt, StockMovement) on an approval
 * (their signed snapshot, models/posting/postingContent.ts) and on the
 * document page (serializeStockDocument). The view's figures only: nothing
 * here computes a quantity or a value, it only reads and labels them. Pure:
 * no Vue, no DOM (tested in ui/tests/testApprovalUi.spec.ts).
 */
import { ApiError } from './api';
import { sumUnits, toUnits, unitsToString } from './money';

export interface StockLedgerEntry {
  date: string;
  item: string;
  location: string;
  batch?: string;
  /** + in, − out. */
  quantity: number;
  valueChange: string;
  balanceQuantity: number;
  balanceValue: string;
  referenceType: string;
  referenceName: string;
}

export interface StockLedgerView {
  fromDate: string | null;
  toDate: string;
  count: number;
  entries: StockLedgerEntry[];
}

export interface StockBalanceView {
  asOf: string;
  valuationMethod: string;
  rows: {
    item: string;
    location: string;
    batch?: string;
    quantity: number;
    value: string;
  }[];
  total: string;
}

export interface StockValueTie {
  asOf: string;
  /** The stock balance's total value. */
  stockValue: string;
  /** The stock in hand accounts' ledger balance. */
  ledger: string;
  accounts: { account: string; balance: string }[];
  /** As the view gives it: stock value − ledger. */
  difference: string;
  ties: boolean;
}

/** The stock documents (the posting types since #18). */
export const STOCK_SCHEMAS = [
  'Shipment',
  'PurchaseReceipt',
  'StockMovement',
] as const;
export const isStockSchema = (s: unknown): boolean =>
  (STOCK_SCHEMAS as readonly string[]).includes(String(s));

/**
 * The movement types, as models/inventory/types.ts MovementTypeEnum has
 * them (a test compares the two), with their words.
 */
export const MOVEMENT_TYPES = [
  'MaterialIssue',
  'MaterialReceipt',
  'MaterialTransfer',
  'Manufacture',
] as const;
export function movementTypeKey(t: string): string | null {
  return (MOVEMENT_TYPES as readonly string[]).includes(t)
    ? `stock.movement.${t}`
    : null;
}

/**
 * The valuation methods, as schemas/app/inventory/InventorySettings.json
 * offers them (a test compares the two), with their words.
 */
export const VALUATION_METHODS = ['FIFO', 'MovingAverage'] as const;
export function valuationKey(m: string): string | null {
  return (VALUATION_METHODS as readonly string[]).includes(m)
    ? `stock.valuation.${m}`
    : null;
}

/** A stock document's line, from a snapshot or the document view. */
export interface StockLine {
  item: string;
  /** A receipt's or shipment's place. */
  location: string | null;
  /** A movement's places. */
  fromLocation: string | null;
  toLocation: string | null;
  quantity: string;
  unit: string | null;
  rate: string;
  amount: string;
  /** A movement line's own account (a receipt or issue). */
  account: string | null;
  batch: string | null;
  serialNumber: string | null;
}

const str = (v: unknown) =>
  v === null || v === undefined || v === '' ? null : String(v);

/** The lines of a stock document (snapshot or document view), as given. */
export function stockLines(c: Record<string, unknown>): StockLine[] {
  const rows = Array.isArray(c.items)
    ? (c.items as Record<string, unknown>[])
    : [];
  return rows.map((r) => ({
    item: String(r.item ?? ''),
    location: str(r.location),
    fromLocation: str(r.fromLocation),
    toLocation: str(r.toLocation),
    quantity: String(r.quantity ?? ''),
    unit: str(r.unit),
    rate: String(r.rate ?? '0.00'),
    amount: String(r.amount ?? '0.00'),
    account: str(r.account),
    batch: str(r.batch),
    serialNumber: str(r.serialNumber),
  }));
}

/** What a stock document posts (its signed `posting`), or null if none given. */
export function stockPosting(
  c: Record<string, unknown>
): { account: string; debit: string; credit: string }[] | null {
  if (!Array.isArray(c.posting)) return null;
  return (c.posting as Record<string, unknown>[]).map((r) => ({
    account: String(r.account ?? ''),
    debit: String(r.debit ?? '0'),
    credit: String(r.credit ?? '0'),
  }));
}

/**
 * The value a stock document posts: its posting's total debit. A shipment's
 * lines carry only a reference price (0.00 by default); its cost is what
 * posts. Null when it gives no posting, or posts nothing (a transfer).
 */
export function stockPostedTotal(c: Record<string, unknown>): string | null {
  const p = stockPosting(c);
  if (!p) return null;
  const d = sumUnits(p.map((r) => r.debit));
  return d === 0n ? null : unitsToString(d);
}

/** A ledger entry's quantity, signed: "+100" in, "−30" out. */
export function signedQuantity(q: number): string {
  return q > 0 ? `+${q}` : String(q);
}

/** The tie's difference as the view gives it, and whether it is zero. */
export function tieDifference(t: StockValueTie): {
  difference: string;
  zero: boolean;
} {
  return { difference: t.difference, zero: toUnits(t.difference) === 0n };
}

/**
 * A view's refusal of its query, by field ({ field: message }), or null for
 * any other error (the page shows those as usual). The views answer 400
 * VALIDATION_ERROR with details.issues (agent-tools/viewHttp.ts).
 */
export function viewFieldIssues(err: unknown): Record<string, string> | null {
  if (!(err instanceof ApiError) || err.code !== 'VALIDATION_ERROR')
    return null;
  const issues = (
    err.details as
      | { issues?: { field?: string; message?: string }[] }
      | undefined
  )?.issues;
  if (!Array.isArray(issues) || !issues.length) return null;
  const out: Record<string, string> = {};
  for (const i of issues) if (i.field) out[i.field] = String(i.message ?? '');
  return Object.keys(out).length ? out : null;
}
