/**
 * #21 point of sale: the till's shapes and its pure logic (no Vue, no DOM;
 * tested in ui/tests/testApprovalUi.spec.ts).
 *
 * STUBS. The routes below don't exist yet: they are shaped from
 * team/ui-dev/pos-plan.md §1–§4 and lead's decisions
 * (team/lead/handoffs/s08-pos-decisions.md), and every field the pages
 * read or send is listed in team/ui-dev/till-stub-fields.md, for
 * core-dev-2 and agent-dev. When the session core and the routes exist,
 * these shapes are re-pointed to theirs.
 *
 * - `GET  api/view/tills`                               { tills }
 * - `GET  api/view/till-sessions?status=&till=`         { sessions }
 * - `GET  api/view/till-sessions/:name`                 { session }
 * - `GET  api/view/till-items?till=&search=|barcode=`   { items }
 * - `GET  api/view/till-return-source?session=&invoice=` { source }
 * - `POST api/till/sessions`                            open
 * - `POST api/till/sessions/:name/price`                price a cart (saves nothing)
 * - `POST api/till/sessions/:name/sales`                one sale, atomic
 * - `POST api/till/sessions/:name/sales/:invoice/discard`
 * - `POST api/till/sessions/:name/returns`
 * - `POST api/till/sessions/:name/close-preview`        (saves nothing)
 * - `POST api/till/sessions/:name/close`                closing entry + batch request
 *
 * All take the approver token: v1 tills are owner-run (lead's decision 3),
 * so whoever is at the till can approve. Nothing the till sends is kept
 * in browser storage, and no total is made up on the page: every figure
 * shown is the server's, except the sum of a count (denomination × count)
 * and the change, both from the server's own numbers.
 */
import { ApiError, isTokenRefusal } from './api';
import { toUnits, unitsToString } from './money';

// ---------------------------------------------------------------- shapes

export const TILL_STATUSES = [
  'open',
  'closingRequested',
  'approved',
  'posted',
  'rejected',
] as const;
export type TillStatus = typeof TILL_STATUSES[number];

export type MethodType = 'Cash' | 'Bank' | 'Transfer';

/** A payment method the till takes (PaymentMethod: name, type, account). */
export interface TillMethod {
  name: string;
  type: MethodType;
  account: string;
}

/**
 * A weight barcode, as the core keeps it (master 87daa889, POSSettings:
 * `weightBarcodePrefix` (Data, so leading zeros stay), `itemCodeDigits`,
 * `itemWeightDigits`): the view gives them under these names.
 */
export interface WeightBarcode {
  prefix: string;
  itemCodeDigits: number;
  itemWeightDigits: number;
}

/** A till (POSProfile with POSSettings' accounts). */
export interface Till {
  name: string;
  location: string | null;
  customer: string;
  cashAccount: string;
  currency: string;
  /** Notes and coins, largest first, as decimal strings. */
  denominations: string[];
  methods: TillMethod[];
  canChangeRate: boolean;
  canEditDiscount: boolean;
  weightBarcode: WeightBarcode | null;
  /** The till cash account's ledger balance now (the float to count). */
  cashBalance: string;
  /** Accounts the closing may move cash out to (a safe, the bank). */
  cashOutAccounts: string[];
  /** The till's open session, if any. */
  openSession: string | null;
}

export interface DenominationCount {
  denomination: string;
  count: number;
}

/** One sale (or return) of a session, from its drafts. */
export interface TillSale {
  invoice: string;
  at: string;
  customer: string;
  grandTotal: string;
  isReturn: boolean;
  returnAgainst: string | null;
  payments: { method: string; amount: string }[];
  shipment: string | null;
  /** A same-session sale undone: its drafts discarded (recorded). */
  discarded: { at: string; by: string; reason: string } | null;
  /** Entered later from a paper receipt (§4). */
  paperReceipt: string | null;
}

/** Expected per method while open: opening + taken − refunded. */
export interface ExpectedLine {
  method: string;
  type: MethodType;
  account: string;
  opening: string;
  taken: string;
  refunded: string;
  expected: string;
}

/**
 * The till section of a batch's stored summary (`summary.till`), computed
 * by the core from the item snapshots and the signed counts alone.
 */
export interface TillSection {
  session: string;
  till: string;
  cashier: string;
  openedAt: string;
  closedAt: string;
  currency: string;
  sales: { count: number; total: string };
  returns: { count: number; total: string };
  discounts: string;
  taxes: string;
  /** The invoices' tax rows per tax account, signed (master 87daa889). */
  taxesByAccount?: { account: string; amount: string }[];
  loyaltyRedeemed: { points: number | string; amount: string };
  byMethod: {
    method: string;
    type: MethodType;
    account: string;
    taken: string;
    refunded: string;
  }[];
  openingCount: DenominationCount[];
  openingTotal: string;
  expectedCash: string;
  closingCount: DenominationCount[];
  closingTotal: string;
  /** closingTotal − expectedCash: positive over, negative short. */
  difference: string;
  /** The closing entry's over/short, signed as the difference (+ over). */
  overShort: { account: string; amount: string } | null;
  cashOut: { account: string; amount: string } | null;
}

/**
 * After posting: the ledger against the approved till section, at the minor
 * unit (core `tillSessionTie`, master 87daa889). Rows: sales, returns, each
 * method's account, the till cash account, the closing entry's over/short
 * and cash-out, and each tax account.
 */
export const TIE_ROW_KEYS = [
  'sales',
  'returns',
  'method',
  'cashAccount',
  'overShort',
  'cashOut',
  'tax',
] as const;
export interface TillTie {
  session?: string;
  batch?: string | null;
  /** Every item of the batch posted. */
  posted?: boolean;
  ties: boolean;
  rows: {
    key: typeof TIE_ROW_KEYS[number];
    method?: string;
    account?: string;
    approved: string;
    ledger: string;
    difference: string;
  }[];
}

export interface TillSession {
  name: string;
  till: string;
  cashier: string;
  status: TillStatus;
  openedAt: string;
  closedAt: string | null;
  /** Master 87daa889: who recorded the closing count. */
  closedBy?: string | null;
  /** The till cash account (POSSettings.cashAccount) the session counts. */
  cashAccount?: string;
  location?: string | null;
  currency: string;
  openingCount: DenominationCount[];
  openingTotal: string;
  /** The till cash account's ledger balance at open (the float carried). */
  ledgerAtOpen: string;
  /** openingTotal − ledgerAtOpen. */
  openingDifference: string;
  batch: string | null;
  sales: TillSale[];
  /** While open: expected per method. */
  expected: ExpectedLine[] | null;
  /** Once closing is requested: the batch's stored till section. */
  section: TillSection | null;
  /** Once posted: the tie. */
  tie: TillTie | null;
}

/** A sessions-list row. */
export interface TillSessionRow {
  name: string;
  till: string;
  cashier: string;
  status: TillStatus;
  openedAt: string;
  closedAt: string | null;
  currency: string;
  sales: number;
  total: string;
  batch: string | null;
  /** null until posted. */
  ties: boolean | null;
}

/** An item the till can sell (the till's price list, #14). */
export interface TillItem {
  item: string;
  itemName: string;
  barcode: string | null;
  unit: string;
  rate: string;
  tax: string | null;
  stocked: boolean;
  /** Stock balance − the open session's pending shipments; null: not stocked. */
  available: string | null;
  trackedBy: 'batch' | 'serial' | null;
}

/** A cart line on the page. */
export interface CartLine {
  item: TillItem;
  quantity: string;
  rate: string;
  discountPercent: string;
}

/** The server's pricing of a cart (pricing rules, coupon, loyalty, taxes). */
export interface PricedCart {
  lines: {
    item: string;
    quantity: string;
    rate: string;
    discount: string;
    amount: string;
    pricingRule: string | null;
  }[];
  netTotal: string;
  discountTotal: string;
  taxTotal: string;
  coupon: { code: string; applied: boolean; message: string | null } | null;
  loyalty: { points: string; amount: string; redeemable: string } | null;
  grandTotal: string;
}

/** What the receipt shows: the draft's own number and lines as signed. */
export interface Receipt {
  number: string;
  session: string;
  till: string;
  at: string;
  customer: string;
  currency: string;
  lines: {
    itemName: string;
    quantity: string;
    unit: string;
    rate: string;
    discount: string;
    amount: string;
  }[];
  netTotal: string;
  discountTotal: string;
  taxTotal: string;
  grandTotal: string;
  payments: { method: string; amount: string }[];
  change: string;
  loyaltyRedeemed: { points: string; amount: string } | null;
  isReturn: boolean;
  country: string;
}

export interface SaleResult {
  invoice: string;
  payments: { name: string; method: string; amount: string }[];
  shipment: string | null;
  change: string;
  receipt: Receipt;
}

export interface ReturnSource {
  invoice: string;
  customer: string;
  /** A sale of this session: discard it instead. */
  sameSession: boolean;
  /** Not posted yet (another session's sale awaiting approval). */
  posted: boolean;
  lines: {
    item: string;
    itemName: string;
    unit: string;
    sold: string;
    returnable: string;
    rate: string;
  }[];
}

export interface ClosePreview {
  expected: ExpectedLine[];
  closingTotal: string;
  difference: string;
  overShort: { account: string; amount: string } | null;
  /** What the approval will show, computed as the core will. */
  section: TillSection;
}

// ---------------------------------------------------------------- logic

/** An exact decimal string from units (2 places at least). */
const str = (u: bigint) => unitsToString(u);
const units = (v: unknown) => toUnits(v) ?? 0n;

export function tillStatusKey(s: string): string | null {
  return (TILL_STATUSES as readonly string[]).includes(s)
    ? `till.status.${s}`
    : null;
}

/** A whole count of notes or coins: digits only, at most 6. */
export function validCount(v: string): boolean {
  return /^\d{1,6}$/.test(v.trim());
}

/** The counts as sent: denominations in the till's order, counts as numbers. */
export function countBody(
  denominations: string[],
  counts: Record<string, string>
): DenominationCount[] {
  return denominations.map((d) => ({
    denomination: d,
    count: validCount(counts[d] ?? '') ? Number(counts[d].trim()) : 0,
  }));
}

/** The total of a count, exactly: Σ denomination × count. */
export function countTotal(counts: DenominationCount[]): string {
  let total = 0n;
  for (const c of counts) total += units(c.denomination) * BigInt(c.count);
  return str(total);
}

/** a + b, exactly. */
export function plus(a: string, b: string): string {
  return str(units(a) + units(b));
}

/** a − b, exactly. */
export function minus(a: string, b: string): string {
  return str(units(a) - units(b));
}

export function isZero(v: string | null | undefined): boolean {
  return units(v) === 0n;
}

export function sign(v: string | null | undefined): -1 | 0 | 1 {
  const u = units(v);
  return u === 0n ? 0 : u > 0n ? 1 : -1;
}

/**
 * What a scanner typed: a plain code, or a weight barcode (prefix, item
 * code, weight in grams for a kg item, else in the item's unit). The weight
 * is kept as an exact decimal string.
 */
export function parseScan(
  code: string,
  weight: WeightBarcode | null
): { code: string; weight: string | null } {
  const c = code.trim();
  if (weight && /^\d+$/.test(c)) {
    const len =
      weight.prefix.length + weight.itemCodeDigits + weight.itemWeightDigits;
    if (c.length === len && c.startsWith(weight.prefix)) {
      const from = weight.prefix.length;
      const item = c.slice(from, from + weight.itemCodeDigits);
      const w = c.slice(from + weight.itemCodeDigits);
      return { code: item, weight: String(BigInt(w)) };
    }
  }
  return { code: c, weight: null };
}

/** A weight barcode's quantity: grams → kg for a kg item. */
export function scanQuantity(weight: string | null, unit: string): string {
  if (weight === null) return '1';
  if (unit.toLowerCase() === 'kg') {
    return unitsToString(units(weight) / 1000n, 0);
  }
  return weight;
}

/** Add an item to the cart: one more of the same line, else a new line. */
export function addToCart(
  cart: CartLine[],
  item: TillItem,
  quantity = '1'
): CartLine[] {
  const same = cart.find(
    (l) =>
      l.item.item === item.item &&
      l.rate === item.rate &&
      isZero(l.discountPercent)
  );
  if (same && POSITIVE.test(same.quantity.trim())) {
    same.quantity = unitsToString(units(same.quantity) + units(quantity), 0);
    return cart;
  }
  cart.push({ item, quantity, rate: item.rate, discountPercent: '0' });
  return cart;
}

export interface CartIssue {
  line: number | null;
  field: 'quantity' | 'rate' | 'discountPercent' | 'cart' | 'payment';
  key: string;
  params?: Record<string, string>;
}

const POSITIVE = /^\d+(\.\d+)?$/;

/** What the page can see is wrong before asking the server to price it. */
export function cartIssues(cart: CartLine[]): CartIssue[] {
  const out: CartIssue[] = [];
  if (!cart.length)
    out.push({ line: null, field: 'cart', key: 'till.issue.empty' });
  cart.forEach((l, i) => {
    if (!POSITIVE.test(l.quantity.trim()) || isZero(l.quantity))
      out.push({ line: i, field: 'quantity', key: 'till.issue.quantity' });
    if (!POSITIVE.test(l.rate.trim()))
      out.push({ line: i, field: 'rate', key: 'till.issue.rate' });
    const d = l.discountPercent.trim();
    if (!POSITIVE.test(d) || units(d) > units('100'))
      out.push({
        line: i,
        field: 'discountPercent',
        key: 'till.issue.discount',
      });
    if (
      l.item.available !== null &&
      POSITIVE.test(l.quantity.trim()) &&
      units(l.quantity) > units(l.item.available)
    )
      out.push({
        line: i,
        field: 'quantity',
        key: 'till.issue.stock',
        params: { available: l.item.available, unit: l.item.unit },
      });
  });
  return out;
}

/** The lines as sent: the rate only where the till may change it. */
export function cartBody(cart: CartLine[], canChangeRate: boolean) {
  return cart.map((l) => ({
    item: l.item.item,
    quantity: l.quantity.trim(),
    ...(canChangeRate && l.rate.trim() !== l.item.rate
      ? { rate: l.rate.trim() }
      : {}),
    ...(isZero(l.discountPercent)
      ? {}
      : { discountPercent: l.discountPercent.trim() }),
  }));
}

/**
 * Payment against the server's grand total. Change is given in cash only:
 * a card or a transfer can't take more than what is left to pay.
 */
export function paymentState(
  grandTotal: string,
  paid: { method: string; amount: string }[],
  methods: TillMethod[]
): {
  paid: string;
  due: string;
  change: string;
  problem: null | 'short' | 'nonCashOver' | 'amount';
} {
  const cash = new Set(
    methods.filter((m) => m.type === 'Cash').map((m) => m.name)
  );
  let total = 0n;
  let nonCash = 0n;
  for (const p of paid) {
    const a = p.amount.trim();
    if (a === '') continue;
    if (!POSITIVE.test(a))
      return {
        paid: '0.00',
        due: grandTotal,
        change: '0.00',
        problem: 'amount',
      };
    total += units(a);
    if (!cash.has(p.method)) nonCash += units(a);
  }
  const g = units(grandTotal);
  const due = g - total;
  if (nonCash > g)
    return {
      paid: str(total),
      due: str(due),
      change: '0.00',
      problem: 'nonCashOver',
    };
  if (due > 0n)
    return {
      paid: str(total),
      due: str(due),
      change: '0.00',
      problem: 'short',
    };
  return { paid: str(total), due: '0.00', change: str(-due), problem: null };
}

/** The payments as sent: non-empty amounts, and cash net of change. */
export function paymentsBody(
  paid: { method: string; amount: string }[],
  change: string,
  methods: TillMethod[]
): { method: string; amount: string }[] {
  const cash = new Set(
    methods.filter((m) => m.type === 'Cash').map((m) => m.name)
  );
  let left = units(change);
  const out: { method: string; amount: string }[] = [];
  for (const p of paid) {
    if (p.amount.trim() === '' || isZero(p.amount)) continue;
    let a = units(p.amount);
    if (cash.has(p.method) && left > 0n) {
      const take = left < a ? left : a;
      a -= take;
      left -= take;
    }
    if (a > 0n) out.push({ method: p.method, amount: str(a) });
  }
  return out;
}

/** The cash the customer handed over (for the change on the receipt). */
export function cashTendered(
  paid: { method: string; amount: string }[],
  methods: TillMethod[]
): string | undefined {
  const cash = new Set(
    methods.filter((m) => m.type === 'Cash').map((m) => m.name)
  );
  let total = 0n;
  for (const p of paid)
    if (cash.has(p.method) && POSITIVE.test(p.amount.trim()))
      total += units(p.amount);
  return total > 0n ? str(total) : undefined;
}

/**
 * How a failed request reads at the till:
 * - `notRecorded`: no answer, or the server failed (status 0, 408, 5xx).
 *   The server may or may not have it: the page blocks, keeps what was
 *   typed, and Try again resends the same request under the same key.
 * - `signIn`: the token was refused.
 * - `refused`: the server answered no (4xx): nothing was recorded, the
 *   cashier fixes it, and the next send gets a new key.
 */
export function failureKind(
  err: unknown
): 'notRecorded' | 'signIn' | 'refused' {
  if (!(err instanceof ApiError)) return 'notRecorded';
  if (isTokenRefusal(err)) return 'signIn';
  if (err.status === 0 || err.status === 408 || err.status >= 500)
    return 'notRecorded';
  return 'refused';
}

/**
 * One request sent until it gets an answer: its key and body are fixed at
 * the first send, and a retry resends exactly them, so a sale that did
 * reach the server isn't drafted twice. Kept in memory only.
 */
export interface OnceSender<B, R> {
  readonly pending: boolean;
  readonly key: string | null;
  send(body: B): Promise<R>;
  retry(): Promise<R>;
}

export function onceSender<B extends object, R>(
  send: (body: B & { idempotencyKey: string }) => Promise<R>,
  newKey: () => string
): OnceSender<B, R> {
  let pending: (B & { idempotencyKey: string }) | null = null;
  return {
    /** Whether a send is waiting for an answer (the page is blocked). */
    get pending() {
      return pending !== null;
    },
    get key() {
      return pending?.idempotencyKey ?? null;
    },
    /** First send; refused while one is pending. */
    async send(body: B): Promise<R> {
      if (pending) throw new Error('a request is still waiting: try it again');
      pending = Object.freeze({ ...body, idempotencyKey: newKey() });
      return this.retry();
    },
    /** The same body, the same key. */
    async retry(): Promise<R> {
      if (!pending) throw new Error('nothing to try again');
      try {
        const out = await send(pending);
        pending = null;
        return out;
      } catch (err) {
        if (failureKind(err) !== 'notRecorded') pending = null;
        throw err;
      }
    },
  };
}

/** A fresh idempotency key: time and randomness, never stored. */
export function tillKey(
  prefix: string,
  now = Date.now(),
  rnd = Math.random
): string {
  return `${prefix}-${now.toString(36)}-${Math.floor(rnd() * 36 ** 8)
    .toString(36)
    .padStart(8, '0')}`;
}

/**
 * The stored till section's own sums, checked on the page (as the batch
 * total is): expected cash = opening + cash taken − cash refunded, and the
 * difference = closing − expected; the over/short line equals it. A section
 * that doesn't add up is shown with a warning, never corrected.
 */
export function sectionProblems(s: TillSection): string[] {
  const out: string[] = [];
  let cashIn = 0n;
  let cashOut = 0n;
  for (const m of s.byMethod) {
    if (m.type !== 'Cash') continue;
    cashIn += units(m.taken);
    cashOut += units(m.refunded);
  }
  if (units(countTotal(s.openingCount)) !== units(s.openingTotal))
    out.push('till.problem.openingCount');
  if (units(countTotal(s.closingCount)) !== units(s.closingTotal))
    out.push('till.problem.closingCount');
  if (units(s.openingTotal) + cashIn - cashOut !== units(s.expectedCash))
    out.push('till.problem.expected');
  if (units(s.closingTotal) - units(s.expectedCash) !== units(s.difference))
    out.push('till.problem.difference');
  // The core's own rule (tillSectionProblem): the over/short line equals
  // the difference, signed (+ over, − short); none when even.
  const os = s.overShort ? units(s.overShort.amount) : 0n;
  if (units(s.difference) !== os) out.push('till.problem.overShort');
  return out;
}

/** The section of a batch's summary, if it is a till session's batch. */
export function tillSectionOf(summary: unknown): TillSection | null {
  const s = (summary as { till?: unknown } | null)?.till;
  return s && typeof s === 'object' ? (s as TillSection) : null;
}

/**
 * The core's till refusal codes (master 87daa889: every TillSessionError
 * code in tillSessionCore.ts, pinned in the suite against that file), in
 * words. Another code: as given.
 */
export const TILL_REFUSAL_CODES = [
  'CASHIER_REQUIRED',
  'CASH_ACCOUNT_IS_GROUP',
  'CASH_ACCOUNT_MISSING',
  'INVALID_CASH_OUT',
  'INVALID_COUNT',
  'IN_APPROVAL',
  'NOT_IN_SESSION',
  'OVER_SHORT_ACCOUNT_MISSING',
  'PAYMENT_SHARED',
  'SALE_POSTED',
  'TILL_NOT_FOUND',
  'TILL_SESSION_CLOSED',
  'TILL_SESSION_LOCKED',
  'TILL_SESSION_NOT_COUNTED',
  'TILL_SESSION_NOT_FOUND',
  'TILL_SESSION_OPEN',
  'TILL_SESSION_POSTED',
] as const;
export function tillRefusalKey(code: unknown): string | null {
  return typeof code === 'string' &&
    (TILL_REFUSAL_CODES as readonly string[]).includes(code)
    ? `till.refusal.${code}`
    : null;
}

/**
 * Whether a session's batch can be asked for again (core
 * requestTillSessionBatch): a pending one that changed (stale), a rejected
 * one, or an approved one that can no longer post (some drafts changed);
 * a superseded one never (its replacement is the one to decide), and a
 * current pending or approved one isn't asked again.
 */
export function canRequestAgain(
  session: { status: string; closedAt: string | null },
  batch: {
    status: string;
    effectiveStatus: string;
    supersededBy?: string | null;
    notCurrent?: unknown[];
  } | null
): boolean {
  if (session.status === 'open' || !session.closedAt) return false;
  if (session.status === 'posted') return false;
  if (!batch) return true;
  if (batch.supersededBy || batch.effectiveStatus === 'superseded')
    return false;
  if (batch.effectiveStatus === 'stale' || batch.status === 'rejected')
    return true;
  return batch.status === 'approved' && (batch.notCurrent?.length ?? 0) > 0;
}
