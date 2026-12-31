/**
 * r22: stock (#18), as the views return it (agent-tools/tools/stock.ts):
 * GET /api/view/stock-ledger, /stock-balance, /stock-value-tie, and the
 * stock documents (Shipment, PurchaseReceipt, StockMovement) on an approval
 * (their signed snapshot, models/posting/postingContent.ts) and on the
 * document page (serializeStockDocument). The view's figures only: nothing
 * here computes a quantity or a value, it only reads and labels them. Pure:
 * no Vue, no DOM (tested in ui/tests/testApprovalUi.spec.ts).
 */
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
  /**
   * Issue 221: a purchase invoice's discount on goods still in stock. Issue
   * 323: a debit note for units still in stock, which keep their value. Issue
   * 358: goods of another line went back than a document names. Issue 404: a
   * goods return's difference to the average cost.
   */
  what?:
    | 'discountInStock'
    | 'notedInStock'
    | 'otherLineInStock'
    | 'averageInStock';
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
  /**
   * Issue 281: posted documents that keep the cost of goods whose document
   * was cancelled since, while the item is in stock; absent when none.
   */
  costsOfCancelled?: {
    schemaName: string;
    name: string;
    date: string;
    item: string;
    location: string;
    quantity: number;
    cost: string;
    /** "<schema> <name>" of each. */
    cancelled: string[];
  }[];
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
  /** #42: the line's cost centre and project, only when set (signed). */
  costCenter?: string;
  project?: string;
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
    // #42 P2: only when set.
    ...(str(r.costCenter) ? { costCenter: str(r.costCenter)! } : {}),
    ...(str(r.project) ? { project: str(r.project)! } : {}),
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
  return q > 0 ? `+${q}` : String(q).replace(/^-/, '\u2212');
}

/** The tie's difference as the view gives it, and whether it is zero. */
export function tieDifference(t: StockValueTie): {
  difference: string;
  zero: boolean;
} {
  return { difference: t.difference, zero: toUnits(t.difference) === 0n };
}

// Task vf1 (issue 153): viewFieldIssues moved to lib/fieldRefusal.ts.

/**
 * #19 (master c7f83aff, agent-tools/stockLinkView.ts): the links a
 * document's view gives between invoices and receipts or shipments, each
 * present only when there is one:
 * - an invoice: `madeFrom` (the receipt or shipment it was drafted from),
 *   `stockTransfers` (those drafted from it, with status) and, once posted,
 *   `notTransferred` (per item, the quantity not yet received or shipped, in
 *   the stock unit; `[]` once all of it has; #42, lead r84: per item, cost
 *   centre and project, so one item may be listed once per centre);
 * - a receipt or shipment: `madeFrom` (its invoice), else `invoices`.
 * Read as given; anything malformed is left out.
 */
export interface LinkedDocument {
  schemaName: string;
  name: string;
  status: string | null;
}
export interface StockLinks {
  madeFrom: LinkedDocument | null;
  stockTransfers: LinkedDocument[];
  invoices: LinkedDocument[];
  notTransferred:
    | {
        item: string;
        costCenter?: string;
        project?: string;
        quantity: number;
      }[]
    | null;
  /** Issue 364: what went back of a receipt or shipment, by line. */
  returned: Returned | null;
}

export interface Returned {
  lines: {
    line: string;
    item: string;
    batch?: string;
    location: string;
    rate: string;
    came: number;
    back: number;
    notReturned: number;
  }[];
  returns: (LinkedDocument & { date: string })[];
  toCorrect?: { name: string; words: { en: string; vi: string; pl: string } }[];
}

function linked(v: unknown): LinkedDocument | null {
  const o = v as Record<string, unknown> | null;
  if (!o || typeof o !== 'object') return null;
  if (typeof o.schemaName !== 'string' || typeof o.name !== 'string')
    return null;
  return {
    schemaName: o.schemaName,
    name: o.name,
    status: typeof o.status === 'string' ? o.status : null,
  };
}

const linkedList = (v: unknown): LinkedDocument[] =>
  Array.isArray(v)
    ? v.map(linked).filter((x): x is LinkedDocument => x !== null)
    : [];

export function stockLinks(
  doc: Record<string, unknown> | null | undefined
): StockLinks | null {
  if (!doc) return null;
  const out: StockLinks = {
    madeFrom: linked(doc.madeFrom),
    stockTransfers: linkedList(doc.stockTransfers),
    invoices: linkedList(doc.invoices),
    notTransferred: Array.isArray(doc.notTransferred)
      ? (doc.notTransferred as Record<string, unknown>[])
          .filter(
            (r) =>
              r &&
              typeof r.item === 'string' &&
              Number.isFinite(Number(r.quantity))
          )
          .map((r) => ({
            item: r.item as string,
            ...(typeof r.costCenter === 'string' && r.costCenter
              ? { costCenter: r.costCenter }
              : {}),
            ...(typeof r.project === 'string' && r.project
              ? { project: r.project }
              : {}),
            quantity: Number(r.quantity),
          }))
      : null,
    returned: (doc.returned as Returned | undefined) ?? null,
  };
  const any =
    out.madeFrom ||
    out.returned ||
    out.stockTransfers.length ||
    out.invoices.length ||
    out.notTransferred !== null;
  return any ? out : null;
}

/**
 * #20 (master c7f83aff, agent-tools/tools/stockTrace.ts): where a batch or
 * a serial number is as at a date, from the stock ledger
 * (GET /api/view/batch, /serial, /item-batches, /item-serials).
 */
export interface TraceMovement {
  date: string;
  referenceType: string;
  referenceName: string;
  location: string;
  /** + in, − out. */
  quantity: number;
  value: string;
}
export interface BatchWhereView {
  batch: string;
  item: string | null;
  expiryDate: string | null;
  manufactureDate: string | null;
  asOf: string;
  locations: { location: string; quantity: number; value: string }[];
  quantity: number;
  value: string;
  movements: TraceMovement[];
}
export interface SerialWhereView {
  serialNumber: string;
  item: string | null;
  /** The stored status: Active, Inactive or Delivered. */
  status: string | null;
  /** Where the ledger has it, or null when it is not in stock. */
  location: string | null;
  inStock: boolean;
  /** false: the stored status and the ledger disagree. */
  consistent: boolean;
  asOf: string;
  movements: TraceMovement[];
}
export interface ItemBatchesView {
  item: string;
  batches: BatchWhereView[];
}
export interface ItemSerialsView {
  item: string;
  inStock: number;
  serialNumbers: SerialWhereView[];
}

export const SERIAL_STATUSES = ['Active', 'Inactive', 'Delivered'] as const;
/** A serial number's stored status in words; one not listed, as given. */
export function serialStatusKey(s: string | null): string | null {
  return s && (SERIAL_STATUSES as readonly string[]).includes(s)
    ? `stock.serialStatus.${s}`
    : null;
}

/** What the trace page looks up: one of item, batch or serial number. */
export const TRACE_KINDS = ['item', 'batch', 'serial'] as const;
export type TraceKind = typeof TRACE_KINDS[number];

/**
 * r28 (agent-dev r55, GET /api/view/received-not-billed?asOf,
 * get_received_not_billed): goods received not yet invoiced (Inventory
 * Settings' stockReceivedButNotBilled; Vietnam 3389), by receipt, as at a
 * date. `ties` is the server's: the open amounts and the unattributed add
 * up to the account's balance (credit − debit).
 */
export interface RnbPriceDifference {
  item: string;
  invoice: string;
  receiptRate: string;
  invoiceRate: string;
  quantity: number;
  difference: string;
}
export interface RnbReceipt {
  /** The oldest of `receipts`. */
  receipt: string;
  /** All goods receipts whose bills belong together (issue 459). */
  receipts: string[];
  /** Of the oldest, and of the last one. */
  date: string;
  lastDate: string;
  party: string;
  invoices: string[];
  received: string;
  billed: string;
  /** What `correctedBy` brings; they name the goods receipt (issue 460). */
  corrected: string;
  correctedBy: { referenceType: string; referenceName: string }[];
  /** received − billed + corrected. */
  open: string;
  /** Issue 474: VAT of its bills that isn't in the goods' cost. */
  vatLeft?: string;
  /** Issue 379: the same for a discount. */
  discountLeft?: string;
  priceDifferences: RnbPriceDifference[];
  /**
   * Issue 221 (Vietnam): invoices posted before their discount before tax
   * was taken off the goods' cost, whose discount is still on the account.
   */
  discountsNotCleared?: {
    invoice: string;
    discount: string;
    draft: string | null;
    /** The draft can't post as it stands: draft it again. */
    stale?: boolean;
  }[];
}
export interface ReceivedNotBilledView {
  asOf: string;
  account: string;
  receipts: RnbReceipt[];
  unattributed: {
    referenceType: string;
    referenceName: string;
    amount: string;
  }[];
  balance: string;
  ties: boolean;
}

/**
 * The page's own sums of the view's figures, exact (minor units): the open
 * amounts, the unattributed, what they explain together, and the
 * difference from the balance (explained − balance; zero when it ties). The
 * alert follows the server's `ties`; these are shown beside it, and a
 * disagreement between the two is said, never hidden.
 */
export function rnbSums(v: ReceivedNotBilledView): {
  open: string;
  unattributed: string;
  explained: string;
  difference: string;
  zero: boolean;
} {
  const open = sumUnits(v.receipts.map((r) => r.open));
  const un = sumUnits(v.unattributed.map((u) => u.amount));
  const diff = open + un - (toUnits(v.balance) ?? 0n);
  return {
    open: unitsToString(open),
    unattributed: unitsToString(un),
    explained: unitsToString(open + un),
    difference: unitsToString(diff),
    zero: diff === 0n,
  };
}
