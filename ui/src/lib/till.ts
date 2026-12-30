/**
 * #21 point of sale: the till's shapes and its pure logic (no Vue, no DOM;
 * tested in ui/tests/testApprovalUi.spec.ts).
 *
 * The routes are agent-dev's (master b4224dc3; agent-tools/VIEW.md "The
 * till"; agent-tools/till/tillViews.ts and tillWrites.ts), on the core's
 * till session (tillSessionCore.ts). The suite pins these shapes and codes
 * against that source.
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
 * - `POST api/till/sessions/:name/close`                closing entry + batch request;
 *                                                       again with the recorded count:
 *                                                       the batch requested again
 * - `GET  api/view/till-receipt/:invoice`               tools-dev's PDF (the sale's `receipt.pdf`)
 *
 * All take the approver token: v1 tills are owner-run (lead's decision 3),
 * so whoever is at the till can approve. Nothing the till sends is kept
 * in browser storage, and no total is made up on the page: every figure
 * shown is the server's, except the sum of a count (denomination × count)
 * and the change, both from the server's own numbers.
 */
import { ADDRESS_GATE, ApiError, isTokenRefusal } from './apiError';
import {
  currencyDecimals,
  formatNumber,
  toUnits,
  unitsToString,
} from './money';
import { priceReading, typedValue } from './typedNumber';
import { num, when } from './format';
import { session, t } from './session';
import type { Lapse } from './view';
import { pack } from '../locales';
import type {
  TillLastCloseView,
  TillWaitingSessionView,
} from '../../../agent-tools/viewTypes';
export type { TillLastCloseView };

// ---------------------------------------------------------------- shapes

export const TILL_STATUSES = [
  'open',
  'closingRequested',
  'approved',
  'posted',
  'rejected',
  /** An empty session closed with nothing to approve or post. */
  'closed',
] as const;
export type TillStatus = typeof TILL_STATUSES[number];

export type MethodType = 'Cash' | 'Bank' | 'Transfer';

/**
 * A payment method the till takes (PaymentMethod: name, type, account; a
 * cash method's account is the till cash account, null when none is set).
 */
export interface TillMethod {
  name: string;
  type: MethodType;
  account: string | null;
}

/**
 * A weight barcode: POSSettings' `weightBarcodePrefix` (Data, so leading
 * zeros stay), `itemCodeDigits` and `itemWeightDigits`, which the tills view
 * gives as `prefix`, `itemCodeDigits` and `weightDigits` (null when weight
 * barcodes are off).
 */
export interface WeightBarcode {
  prefix: string;
  itemCodeDigits: number;
  weightDigits: number;
}

/**
 * A till: a POSProfile, or (with none set up) the company's one till,
 * `name: null`, from POSSettings.
 */
export interface Till {
  name: string | null;
  location: string | null;
  /** The profile's default customer; null: the cashier picks one. */
  customer: string | null;
  /** null: no till cash account set (opening is refused, said in words). */
  cashAccount: string | null;
  currency: string;
  /** Notes and coins, largest first, as decimal strings. */
  denominations: string[];
  methods: TillMethod[];
  canChangeRate: boolean;
  canEditDiscount: boolean;
  weightBarcode: WeightBarcode | null;
  /** The till cash account's ledger balance now (the float to count). */
  cashBalance: string | null;
  /** Accounts the closing may move cash out to (a safe, the bank). */
  cashOutAccounts: string[];
  /** The till's open session, if any. */
  openSession: string | null;
  /**
   * Customer check of v0.4.76, CL: for a cashier, who opened `openSession`:
   * 'you', 'yourself' (with your earlier sign-in, issue 398), another
   * 'cashier' or the 'owner'. The till page lands a cashier on their own,
   * never on someone else's while another till is left (ui tillToShow).
   * Absent for the approver and when no session is open.
   */
  openSessionBy?: 'you' | 'yourself' | 'cashier' | 'owner';
  /** #80: a closed session whose closing has not posted yet. */
  waitingSession: TillWaitingSessionView | null;
  /**
   * #73: the till's last posted or closed session and the cash it left
   * (`expected`: its closing count less the cash taken out), which the next
   * opening is measured against; null: the till's first session.
   */
  lastClose?: TillLastCloseView | null;
}

export interface DenominationCount {
  denomination: string;
  count: number;
}

/**
 * One sale (or return) of a session, from its drafts; a discarded one from
 * its audit record (what was discarded, by whom and why).
 */
export interface TillSale {
  invoice: string | null;
  at: string | null;
  customer: string | null;
  grandTotal: string | null;
  isReturn: boolean;
  returnAgainst: string | null;
  payments: { method: string; amount: string }[];
  /**
   * The stock document made with it, by its backReference: a sale's
   * shipment, or (#67) a return's goods return. A name or null; no page
   * reads it (lead ui r89: checked).
   */
  shipment: string | null;
  /** A same-session sale undone: its drafts discarded (recorded). */
  discarded: {
    at: string | null;
    by: string | null;
    reason: string | null;
  } | null;
  /** Entered later from a paper receipt (§4). */
  paperReceipt: string | null;
  /** Its invoice posted (the session's batch posted). */
  posted?: boolean;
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
  till: string | null;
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
  /** Issue 201: the points the session's returns gave back (only if any). */
  loyaltyReturned?: { points: number | string; amount: string };
  /** Issue 201: the loyalty expense accounts the points posted to. */
  loyaltyAccounts?: string[];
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
  /**
   * Issue 375: the cash taken out, left out of this batch because nobody
   * could approve the session with it, entered on its own as `entry`.
   * Signed (TillHeader). Absent otherwise.
   */
  cashOutLeft?: { account: string; amount: string; entry: string };
  /** Issue 375: the cash-outs asked for before this one, oldest first. */
  cashOutBefore?: { account: string; amount: string; at: string }[];
  /**
   * #73 (agent r155): the opening against the till's last close, read from
   * the session (not signed): the session it was measured against, the
   * cash that close left, and openingTotal − expectedAtOpen. All null for a
   * till's first session; absent from a server before r155.
   */
  expectedFrom?: string | null;
  expectedAtOpen?: string | null;
  openingDifference?: string | null;
  /**
   * Task lp1 (issue 180): returns discarded after the till paid them back,
   * which the count is short by if it was cash. From the session, not signed.
   * stillCounted: the section's figures are from before the discard.
   */
  pointsReturns?: (PointsReturn & { stillCounted?: true })[];
  /** Issue 182: returns this batch holds that it can't post (absent: none). */
  heldReturns?: {
    invoice: string;
    returnAgainst: string;
    overSale?: true;
    positive?: true;
  }[];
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
  'loyalty',
  'loyaltyPoints',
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

/** Task lp1 (issue 180): a till's return of a sale paid with points. */
export interface PointsReturn {
  invoice: string;
  returnAgainst: string;
  /** What the till paid back, and what of it was more than was due. */
  paidBack: string;
  tooMuch: string;
  /** Issue 192: it gave back more than was paid (absent: a points sale's). */
  overSale?: true;
  /** Issue 213: saved with a positive quantity; with overSale. */
  positive?: true;
  /**
   * Issue 222, with overSale: paid back before an earlier return of the same
   * sale in the session posted; posted after it, it gives back `now`.
   */
  stale?: { now: string };
  /** What of it was paid from the drawer: the count is short by it. */
  inCash?: string;
  /** What of it wasn't, by payment method. */
  outsideDrawer?: { method: string; amount: string }[];
  /** Discarded, and since made again: the return that did. */
  madeAgain?: string;
  /** But not paid back the way the money was: to be corrected. */
  otherWay?: true;
}
/**
 * Money paid back outside the drawer for a return that was then discarded:
 * the books don't hold it.
 */
export interface OutsideBooks {
  invoice: string;
  returnAgainst: string;
  method: string;
  amount: string;
  /** Issue 192: what of it was too much. */
  tooMuch?: string;
  /** Issue 213: the new return can give back more than this one did. */
  positive?: true;
  /** Issue 222: what the new return gives back; the customer has `amount`. */
  givesNow?: string;
  /** From the drawer: only of a return that gave back too much. */
  cash?: true;
  /** The return that was made again: only the rest is left to record. */
  madeAgain?: string;
  /** But not paid back the way the money was: to be corrected. */
  otherWay?: true;
}
/** As the server's (agent-tools/redeemedReturn.ts). */
export const outsideBooks = (rows: PointsReturn[]): OutsideBooks[] =>
  rows.flatMap((r) => {
    const of = {
      invoice: r.invoice,
      returnAgainst: r.returnAgainst,
      ...(r.overSale ? { tooMuch: r.tooMuch } : {}),
      ...(r.positive ? { positive: r.positive } : {}),
      ...(r.stale ? { givesNow: r.stale.now } : {}),
      ...(r.madeAgain ? { madeAgain: r.madeAgain } : {}),
      ...(r.otherWay ? { otherWay: r.otherWay } : {}),
    };
    const inCash = r.overSale && sign(r.inCash) > 0 ? r.inCash : undefined;
    return [
      ...(inCash
        ? [{ ...of, method: 'Cash', amount: inCash, cash: true as const }]
        : []),
      ...(r.outsideDrawer ?? []).map((o) => ({ ...of, ...o })),
    ];
  });
/**
 * Issue 222: a return made again gives back `now`, and the customer already
 * has `had`: what to hand over (more), what they have beyond it (less), and
 * what the next count is over by if it was cash. As the server's
 * (agent-tools/redeemedReturn.ts madeAgainWords).
 */
export function madeAgainCash(had: string, now: string) {
  const decimals = (had.split('.')[1] ?? '').length;
  const a = Number(had);
  const b = Number(now);
  return {
    more: b > a ? (b - a).toFixed(decimals) : null,
    less: b < a ? (a - b).toFixed(decimals) : null,
    over: Math.min(a, b).toFixed(decimals),
  };
}

/** One the session holds: it can't post. */
export interface HeldPointsReturn extends PointsReturn {
  canDiscard: boolean;
  /** The next step. keyReplaced: none: which key approved it isn't known. */
  step: 'discard' | 'reject' | 'post' | 'after' | 'keyReplaced' | 'signIn';
  /** signIn: whose sign-in the owner revokes first (issue 408). */
  signIn?: string;
  /** after: the return that goes first. */
  first?: string;
  /** Discarding it ends the session's approval. */
  endsApproval?: true;
  /** That approval was given with an approver key replaced since. */
  keyReplaced?: true;
  /** Issue 192: a draft that the discard doesn't open. */
  leavesLocked?: string;
}

/** Issue 261: a sale the session holds on a tax for purchases. */
export interface HeldTaxSale {
  invoice: string;
  item: string;
  tax: string;
  /** What to set the item's tax to; null: no single one fits. */
  takes: string | null;
  paid: { method: string; amount: string; cash: boolean }[];
  /** Its day, to be kept. */
  soldOn: string;
  /** The entry that clears the two counts, where two accounts take them. */
  clears?: { debit: string; credit: string };
  /** The session's other sales, which wait for the new approval with it. */
  waiting: string[];
  canDiscard: boolean;
  step: HeldPointsReturn['step'];
  signIn?: string;
  first?: string;
  endsApproval?: true;
}
/** One discarded once the till was counted. */
export type CountedTaxSale = Pick<
  HeldTaxSale,
  'invoice' | 'item' | 'tax' | 'takes' | 'paid' | 'soldOn' | 'clears'
>;

/**
 * Issue 182: the same person, as the server tells them apart
 * (agent-tools/selfApproval.ts principalKey).
 */
export function samePerson(a: string, b: string): boolean {
  const key = (n: string) =>
    n
      .normalize('NFKC')
      .replace(/\p{Cf}/gu, '')
      .trim()
      .replace(/\s+/g, ' ')
      .toLowerCase();
  return key(a) === key(b);
}

/** Issue 375: where a till session's own cash-out entry stands. */
export type CashOutEntryState =
  | 'draft'
  | 'asked'
  | 'approved'
  | 'rejected'
  | 'posted'
  | 'gone';

export interface TillSession {
  name: string;
  /** Returns it holds that can't post (absent: none). */
  heldPointsReturns?: HeldPointsReturn[];
  /** Issue 261: its sales on a purchase tax (absent: none). */
  heldTaxSales?: HeldTaxSale[];
  /** Issue 261: such sales discarded after the count: why it is over. */
  countedTaxSales?: CountedTaxSale[];
  /**
   * Issue 222: returns paid back at one figure that give back another now
   * (an earlier return of the same sale in the session was discarded):
   * discarded and recorded again before the close. Absent: none.
   */
  changedReturns?: {
    invoice: string;
    returnAgainst: string | null;
    paid: string;
    now: string;
    handOver?: string;
    short?: string;
    /** Issue 201 (verdict v21 S2): its loyalty points moved: saved (on its receipt) and now. */
    points?: { saved: number; now: number };
  }[];
  /** Issue 325: its sales from before 0.4.59, without a record of the price. */
  salesWithoutRecord?: number;
  /** Issue 182: who closed it; someone else asking again is its second maker (absent: they aren't). */
  asksAgain?: string;
  /** Issue 199: who rejected its request; never their reason. */
  rejectedBy?: string;
  /** Issue 180: nothing left to post, the count even: asking again closes it. */
  nothingLeft?: true;
  /**
   * Issue 375: the cash taken out, entered on its own, and where its entry
   * stands; noEntry: rejected or discarded, so no entry posts it.
   */
  cashOutLeft?: {
    account: string;
    amount: string;
    entry: string;
    state: CashOutEntryState;
    noEntry?: true;
  };
  /** Issue 180: paid back outside the drawer, not in the books (absent: none). */
  outsideBooks?: OutsideBooks[];
  till: string | null;
  cashier: string;
  status: TillStatus;
  openedAt: string;
  closedAt: string | null;
  /** Master 87daa889: who recorded the closing count. */
  closedBy?: string | null;
  /** #65 P2: the cashier sign-in that opened it (null: the approver's). */
  cashierLogin?: string | null;
  /** #65 P2: the cashier sign-in that closed it (null: the approver, or open). */
  closedByLogin?: string | null;
  /** The till cash account (POSSettings.cashAccount) the session counts. */
  cashAccount?: string;
  location?: string | null;
  currency: string;
  openingCount: DenominationCount[];
  openingTotal: string;
  /** The till cash account's ledger balance at open (information only). */
  ledgerAtOpen: string;
  /**
   * #73: openingTotal − expectedAtOpen, measured against the till's last
   * close; null for a till's first session.
   */
  openingDifference: string | null;
  /** #73: the session whose close the opening is measured against. */
  expectedFrom?: string | null;
  /** #73: the cash that close left in the till. */
  expectedAtOpen?: string | null;
  /** The recorded closing count (empty while open). */
  closingCount?: DenominationCount[];
  closingTotal?: string | null;
  closingEntry?: string | null;
  /** Counted less expected, from the batch's section (null until closed). */
  difference?: string | null;
  batch: string | null;
  sales: TillSale[];
  /** While open: expected per method. */
  expected: ExpectedLine[] | null;
  /** Once closing is requested: the batch's stored till section. */
  section: TillSection | null;
  /** Once posted (or closed with nothing to post): the tie. */
  tie: TillTie | null;
  /** How many documents the session has (0: an empty session). */
  documents?: number;
}

/** A sessions-list row. */
export interface TillSessionRow {
  name: string;
  till: string | null;
  cashier: string;
  /** #65 P2: the cashier sign-in that opened it (null: the approver's). */
  cashierLogin?: string | null;
  status: TillStatus;
  openedAt: string;
  closedAt: string | null;
  currency: string;
  sales: number;
  total: string;
  batch: string | null;
  /** Issue 408: approved, but it has to be asked for again. */
  needsRequest?: true;
  /** null until posted (or closed with nothing to post). */
  ties: boolean | null;
}

/** An item the till can sell (the till's price list, #14). */
export interface TillItem {
  item: string;
  itemName: string;
  barcode: string | null;
  unit: string | null;
  rate: string;
  tax: string | null;
  stocked: boolean;
  /**
   * Stock at the till's location − the open session's shipments not yet
   * posted, a number; null: not stocked.
   */
  available: number | string | null;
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
    quantity: number | string;
    rate: string;
    discount: string;
    amount: string;
    pricingRule: string | null;
  }[];
  netTotal: string;
  discountTotal: string;
  taxTotal: string;
  coupon: {
    code: string;
    applied: boolean;
    message: string | null;
    /** Issue 327: no use of it is left: posted ones, and held at a till. */
    limit?: { limit: number; used: number; held: number };
  } | null;
  loyalty: { points: number | string; amount: string } | null;
  grandTotal: string;
  /** Issue 258: items at 8 % VAT after that rate ended (Vietnam). */
  vatCut?: { through: string; items: string[] };
}

/**
 * The till receipt's model (tools-dev's print_till_receipt, one source of
 * truth with its PDF): the draft's own number, the lines, taxes and totals
 * as the invoice holds them, the session's payments (cash as tendered,
 * from the cash handed over that the sale stored on its cash payment), and
 * `pdf`, the link to its PDF (`/api/view/till-receipt/<invoice>`, with no
 * `cashTendered`: the receipt reads the stored value, lead r55).
 */
export interface Receipt {
  pdf: string;
  language?: string;
  company?: { name: string; address: string[]; taxId: string | null };
  number: string;
  session: string;
  till: string;
  at: string;
  customer: string;
  currency: string;
  lines: {
    itemName: string;
    /** On a return: the batch the goods came back into. */
    batch?: string;
    quantity: string;
    unit: string;
    rate: string;
    discount: string;
    /** Issue 120 (L43): after tax, the discount includes its tax. */
    discountIncludesTax?: boolean;
    amount: string;
  }[];
  netTotal: string;
  discountTotal: string;
  taxTotal: string;
  grandTotal: string;
  payments: { method: string; amount: string }[];
  change: string;
  coupon?: { code: string } | null;
  /** `worth`: what the points are worth with tax, where that isn't `amount`. */
  loyaltyRedeemed: { points: string; amount: string; worth?: string } | null;
  /** Issue 201: the points a return gives back, at their posted value. */
  loyaltyReturned?: { points: string; amount: string; worth?: string } | null;
  isReturn: boolean;
  /** Vietnam: the VAT invoice (e-invoice) is issued separately. */
  vatInvoiceFollows: boolean;
  status?: 'draft' | 'submitted';
  /**
   * Issue 120 SG6b-1: a GST-registered Singapore company's receipt only
   * (agent-tools/print/sgReceipt.ts); absent from every other receipt.
   */
  sg?: SgReceipt;
}

/**
 * Issue 120 SG6b-1: a line's kind of supply, by its code; `none`: no code.
 * Issue 120 SG9a: SRLVG is `standard`; SRCA-S `customerAccounting`.
 */
export type SgReceiptKind =
  | 'standard'
  | 'zero'
  | 'exempt'
  | 'outOfScope'
  | 'customerAccounting'
  | 'none';

/** Issue 120 SG6b-1: the receipt's Singapore part, as the server gives it. */
export interface SgReceipt {
  gstRegistrationNumber: string;
  uen: string | null;
  /** One per line of the receipt, in order. */
  lines: { code: string | null; rate: string | null; kind: SgReceiptKind }[];
  /** GST per rate; `base` only on a mixed sale; empty when the tax is zero. */
  gst: { rate: string; base: string | null; amount: string }[];
  /** The lines are not all SR: each line is marked. */
  mixed: boolean;
  allStandardRated: boolean;
  anyUncoded: boolean;
  /** "Price Payable includes GST" shows under the total. */
  priceIncludesGst: boolean;
}

/** A sale's answer; a return's adds `isReturn` and `creditedToAccount`. */
export interface SaleResult {
  invoice: string;
  payments: { name: string; method: string; amount: string }[];
  shipment: string | null;
  change?: string;
  receipt: Receipt;
  isReturn?: boolean;
  returnAgainst?: string;
  /** A return: the part not refunded, which lowers the customer's balance. */
  creditedToAccount?: string;
  /** Issue 201: a return of a sale paid with points: the points back. */
  pointsBack?: { points: number; value: string } | null;
  /** Issue 468: goods of a return that didn't come into stock. */
  notBack?: NotBack[];
}

/** Issue 468: goods that the books have no delivery left for. */
export interface NotBack {
  item: string;
  quantity: number;
}
export const goodsOf = (goods: NotBack[]) =>
  goods.map((g) => `${num(g.quantity)} × ${g.item}`).join('; ');

/**
 * Issue 201: what a return of a sale paid with points comes to, asked before
 * the goods are taken (POST …/return-preview). It is sent back with the
 * return as `expected`; the server records it only on these figures.
 */
export interface ReturnPreview {
  returnAgainst: string;
  total: string;
  refund: { method: string; amount: string } | null;
  creditedToAccount: string;
  pointsBack: { points: number; value: string } | null;
  /** Issue 468: they won't come into stock. Absent where all do. */
  notBack?: NotBack[];
}

export interface ReturnSource {
  invoice: string;
  customer: string;
  /** A sale of this session: discard it instead. */
  sameSession: boolean;
  /** Not posted yet (another session's sale awaiting approval). */
  posted: boolean;
  /** Paid with loyalty points: it can't be returned yet (issue 180; since
   * issue 201 only in Singapore). */
  redeemedPoints?: boolean;
  /** Issue 201: paid with points; its return's figures are checked first. */
  pointsSale?: boolean;
  /** Issue 201 (verdict v20 S2): another till session's unposted return of
   * it; none here until that session posts. */
  pointsReturnInOtherSession?: { invoice: string; session: string };
  lines: {
    /** The sale's line, 1 = its first: what a return names. */
    line: number;
    item: string;
    itemName: string;
    unit: string | null;
    /** The batch its goods come back into, where that is known. */
    batch?: string;
    /** What came off each unit, where the line had a discount. */
    discountPercent?: string;
    discountAmount?: string;
    sold: number | string;
    returnable: number | string;
    rate: string;
  }[];
}

export interface ClosePreview {
  expected: ExpectedLine[];
  /** What was counted (also for an empty session, with no section). */
  closingTotal: string | null;
  difference: string | null;
  overShort: { account: string; amount: string } | null;
  /** Expected cash below zero, said in the server's words. */
  warnings?: string[];
  /**
   * Issue 120 SG6b-1 (S3-1): a registered Singapore company only: the items
   * sold this session with no GST code, each with its number of sales.
   * Issue 120 SG9a: then the items sold under customer accounting, each
   * with `code` SRCA-S (the page lists them apart).
   */
  sgUncoded?: { item: string; sales: number; code?: 'SRCA-S' }[];
  /** What the approval will show; null for an empty session (no batch). */
  section: TillSection | null;
  /** Issue 180: paid back outside the drawer, not in the books. */
  outsideBooks?: OutsideBooks[];
}

/** An empty session closed: nothing to approve or post. */
export interface TillClosed {
  closedAt: string;
  closedBy: string;
  closingTotal: string | null;
  auditRecord?: string;
  message: string;
}

/** The close's answer (a re-request's too). */
export interface CloseResult {
  replayed: boolean;
  session: { name: string; status: string; batch: string | null };
  /** null: nothing to approve or post (`closed`). */
  batch: { id: string } | null;
  closingEntry: string | null;
  closed: TillClosed | null;
  preview: ClosePreview;
}

// ---------------------------------------------------------------- logic

/** An exact decimal string from units (2 places at least). */
const str = (u: bigint) => unitsToString(u);
const units = (v: unknown) => toUnits(v) ?? 0n;
/**
 * The payment methods a new company gets (backend/patches/
 * createPaymentMethods.ts), named in English: shown in the viewer's words.
 * Only a label: what is sent and stored is the method's own name.
 */
export const DEFAULT_METHODS = ['Cash', 'Bank', 'Transfer'] as const;
/**
 * tools r151 (issue 74 C1): the card method card clearing makes on first
 * use (models/cardClearing/accounts.ts CARD_METHOD), named in English like
 * the defaults and shown in the viewer's words. A second processor's
 * ("Card (Processor B)") is shown as named.
 */
export const CARD_METHOD = 'Card';
export function methodLabel(name: string | null | undefined): string {
  return name &&
    ([...DEFAULT_METHODS, CARD_METHOD] as readonly string[]).includes(name)
    ? t(`till.method.${name}`)
    : name ?? '';
}

/** The core's default item unit (schemas/app/Item.json), in words. */
export const DEFAULT_UNIT = 'Unit';
export function unitLabel(unit: string | null | undefined): string {
  return unit === DEFAULT_UNIT ? t('till.unit.Unit') : unit ?? '';
}

/**
 * Issue 120 SG6b-1: a receipt line's GST mark, in the viewer's words;
 * sweep-3a: its rate with the language's decimal mark ("8,5" in vi, pl).
 */
export function sgMark(line: SgReceipt['lines'][number]): string {
  switch (line.kind) {
    case 'standard':
    case 'zero':
      return t('till.receipt.markRated', {
        rate: formatNumber(line.rate ?? '0', session.lang),
        code: line.code ?? '',
      });
    case 'exempt':
      return t('till.receipt.markExempt', { code: line.code ?? '' });
    case 'outOfScope':
      return t('till.receipt.markOutOfScope', { code: line.code ?? '' });
    case 'customerAccounting':
      return t('till.receipt.markCustomerAccounting', {
        code: line.code ?? '',
      });
    default:
      return t('till.receipt.markNone');
  }
}

/** A price part to show: not zero (a sale without tax shows no tax line). */
export const pricedPartShown = (v: unknown) => units(v) !== 0n;

/**
 * The POS profile `set_till_settings` makes when there is none (agent-tools
 * MAIN_TILL): the company's one till, named in English.
 */
export const MAIN_TILL = 'Main till';

/**
 * A till's name. The company's one till (no POS profile), and the profile
 * the tool names "Main till", in the viewer's words (r44: the shop set up
 * through tools showed "Main till" in vi and pl).
 */
/**
 * Issue 228 (lead, verdict v26 S3): the till Sell shows. `asked` is the
 * route's `?till`: a till's name, `''` for the company's one till (no
 * name: its option's own value), or undefined (none asked).
 * - Asked: that till. `''` while the unnamed till isn't listed (it was
 *   the first till's value before issue 228) lands as below.
 * - None asked: the first named till with an open session; else the
 *   unnamed till if its session is open; else the first till, as before
 *   (the unnamed till is listed last: tillsView).
 * - A cashier (customer check of v0.4.76, CL): the till of their own open
 *   session first (`openSessionBy` 'you'), before one opened with their
 *   earlier sign-in. Else the same as above among the tills that aren't
 *   someone else's session (another cashier's or the owner's), while there
 *   is one. So
 *   the till where their closed one waits ("waits for the owner's
 *   approval"), not another cashier's till ("opened by another cashier").
 * Returns the till's name (null: the unnamed till), undefined: no till.
 */
export function tillToShow(
  tills: readonly {
    name: string | null;
    openSession: string | null;
    openSessionBy?: string;
  }[],
  asked: string | undefined
): string | null | undefined {
  if (asked !== undefined && asked !== '') return asked;
  if (asked === '' && tills.some((x) => x.name === null)) return null;
  const own = tills.find((x) => x.openSessionBy === 'you');
  if (own) return own.name;
  const free = tills.filter(
    (x) => x.openSessionBy !== 'cashier' && x.openSessionBy !== 'owner'
  );
  const among = free.length ? free : tills;
  const named = among.find((x) => x.name !== null && x.openSession);
  if (named) return named.name;
  if (among.some((x) => x.name === null && x.openSession)) return null;
  return among.length ? among[0].name : undefined;
}

export function tillLabel(name: string | null | undefined): string {
  return !name || name === MAIN_TILL ? t('till.mainTill') : name;
}

export function tillStatusKey(s: string): string | null {
  return (TILL_STATUSES as readonly string[]).includes(s)
    ? `till.status.${s}`
    : null;
}

/** A whole count of notes or coins: digits only, at most 6. */
export function validCount(v: string): boolean {
  return /^\d{1,6}$/.test(v.trim());
}

/**
 * #97: a count is by note (the default) or a total. The count's record
 * keeps how under `by` ('total'; anything else is by note) and the typed
 * total under `total`; denominations are numbers, so neither key can be
 * one.
 */
export const COUNT_BY = 'by';
export const COUNT_TOTAL = 'total';
export const countByTotal = (counts: Record<string, string>) =>
  counts[COUNT_BY] === 'total';

/** A plain amount of more than 0, with no more decimals than allowed. */
function plainTotalOk(v: string, decimals: number): boolean {
  const m = /^(\d{1,15})(?:\.(\d+))?$/.exec(v);
  if (!m) return false;
  if ((m[2]?.length ?? 0) > decimals) return false;
  return units(v) > 0n;
}

/**
 * #97: a counted total as typed, as a plain amount ('1180000', '245.50'),
 * or null when it isn't one. v2 (Product/UX S3 3): the page's own grouping
 * is accepted.
 * - A currency without decimals (VND): digits, or digits grouped by
 *   threes with ".", ",", "'" or a space ("1.180.000", "1,180,000",
 *   "1 180 000"): no mark can be a decimal there.
 * - Otherwise: the page language's own marks (en "1,180.50", vi
 *   "1.180,50", pl "1 180,50"), or plain digits with that decimal mark.
 *   Anything else (vi "245.50") is refused rather than guessed.
 */
export function plainCountTotal(
  v: string,
  currency?: string | null,
  lang: string = session.lang
): string | null {
  const raw = v.trim().replace(/[\u00a0\u202f]/g, ' ');
  const decimals = currencyDecimals(currency ?? null);
  const ok = (x: string) => (plainTotalOk(x, decimals) ? x : null);
  if (/^\d+$/.test(raw)) return ok(raw);
  if (decimals === 0)
    return /^\d{1,3}([.,' ]\d{3})+$/.test(raw)
      ? ok(raw.replace(/\D/g, ''))
      : null;
  const marks = pack(lang).numbers;
  // A typed space stands for the page's narrow or no-break one (pl).
  const group = marks.group.replace(/[\u00a0\u202f]/g, ' ');
  const parts = raw.split(marks.decimal);
  if (parts.length > 2) return null;
  const [int, frac] = parts;
  const esc = group.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const grouped = new RegExp(`^\\d{1,3}(${esc}\\d{3})+$`).test(int);
  if (!/^\d+$/.test(int) && !grouped) return null;
  if (frac !== undefined && !/^\d+$/.test(frac)) return null;
  return ok(int.split(group).join('') + (frac !== undefined ? `.${frac}` : ''));
}

/** #97: whether a typed total is an amount (plainCountTotal). */
export function validCountTotal(v: string, currency?: string | null): boolean {
  return plainCountTotal(v, currency) !== null;
}

/**
 * The counts as sent: denominations in the till's order, counts as numbers.
 * #97: a count by total is one row, the total counted once (no schema of
 * its own; lead, PLAN v1): every sum (Σ denomination × count), the
 * over/short, batch-3's signature and the posting read it as they read
 * notes. Nothing typed, or not an amount: nothing counted. A till without
 * notes (a currency with no built-in ones) counts by total.
 */
export function countBody(
  denominations: string[],
  counts: Record<string, string>,
  currency?: string | null
): DenominationCount[] {
  if (countByTotal(counts) || !denominations.length) {
    const v = plainCountTotal(counts[COUNT_TOTAL] ?? '', currency);
    return v ? [{ denomination: v, count: 1 }] : [];
  }
  return denominations.map((d) => ({
    denomination: d,
    count: validCount(counts[d] ?? '') ? Number(counts[d].trim()) : 0,
  }));
}

/**
 * #97 v2 (verifier's must): whether a count can be sent. By note, always
 * (an empty count is 0, as before). By total, only with a valid total: a
 * total that isn't an amount would be sent as nothing counted, and a close
 * would then record the whole drawer as short.
 */
export function countReady(
  denominations: string[],
  counts: Record<string, string>,
  currency?: string | null
): boolean {
  if (!countByTotal(counts) && denominations.length) return true;
  return plainCountTotal(counts[COUNT_TOTAL] ?? '', currency) !== null;
}

/** #97: whether anything is counted yet (how to count isn't counting). */
export function countTyped(counts: Record<string, string>): boolean {
  if (countByTotal(counts)) return (counts[COUNT_TOTAL] ?? '').trim() !== '';
  return Object.entries(counts).some(
    ([k, v]) =>
      k !== COUNT_BY && k !== COUNT_TOTAL && String(v ?? '').trim() !== ''
  );
}

/**
 * #97 (lead): how a count's rows read. A row whose denomination isn't one
 * of the till's is a count by total ("Counted as a total: 3,456,000"),
 * never "3,456,000 × 1". Without the till's notes (they couldn't be read),
 * a count of one row counted once is a total.
 */
export type CountLine =
  | { kind: 'note'; denomination: string; count: number }
  | { kind: 'total'; amount: string };
export function countLines(
  rows: DenominationCount[],
  denominations: string[] | null | undefined
): CountLine[] {
  const notes = denominations?.length
    ? new Set(denominations.map((d) => units(d)))
    : null;
  return rows.map((r) =>
    (
      notes
        ? !notes.has(units(r.denomination))
        : rows.length === 1 && Number(r.count) === 1
    )
      ? { kind: 'total', amount: r.denomination }
      : { kind: 'note', denomination: r.denomination, count: r.count }
  );
}

/**
 * #97 item 3: quick cash amounts for a total, from the till's own notes:
 * the exact amount, then, in order, up to four of:
 * - the total rounded up to the largest note below it (345,000 → 400,000
 *   in 200,000 notes), when that is less than the next note and the total
 *   isn't itself a note;
 * - the smallest note above the total, and the note after it;
 * - v2 (Product/UX S4 2): the next round steps, the total rounded up to
 *   each note of at least a 25th of it, the two smallest (1,245,000 →
 *   1,250,000 and 1,300,000; USD 24.00 → 25.00 and 30.00).
 * Exact (bigint units), so VND and USD cents alike. Nothing to pay: none.
 */
export function quickCash(total: string, denominations: string[]): string[] {
  const g = units(total);
  if (g <= 0n) return [];
  const notes = [...new Set(denominations.map((d) => units(d)))]
    .filter((d) => d > 0n)
    .sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
  const above = notes.filter((d) => d > g);
  const below = notes.filter((d) => d < g);
  const up = (d: bigint) => ((g + d - 1n) / d) * d;
  const out = new Set<bigint>();
  const largest = below[below.length - 1];
  if (largest && !notes.includes(g)) {
    const u = up(largest);
    if (u > g && (above.length === 0 || u < above[0])) out.add(u);
  }
  for (const d of above.slice(0, 2)) out.add(d);
  const steps = [
    ...new Set(
      notes
        .filter((d) => d * 25n >= g)
        .map(up)
        .filter((u) => u > g)
    ),
  ].sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
  for (const u of steps.slice(0, 2)) out.add(u);
  const extra = [...out].sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
  // As typed into the field: no trailing zeros (500000, 13.45, 20).
  return [g, ...extra.slice(0, 4)].map((u) => unitsToString(u, 0));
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

/** |v|, exactly. */
export function magnitude(v: string): string {
  const u = units(v);
  return str(u < 0n ? -u : u);
}

/**
 * #73 (lead r125): an opening difference in words, without a sign: "4.00
 * more", "4.00 less", or "None". `amount` formats the magnitude.
 */
export function differenceWords(
  diff: string,
  amount: (v: string) => string
): string {
  const s = sign(diff);
  return s === 0
    ? t('till.diff.none')
    : t(s > 0 ? 'till.diff.more' : 'till.diff.less', {
        amount: amount(magnitude(diff)),
      });
}

/**
 * #73 (lead r125 S3, r127): a session's opening against its till's last
 * close, in words: "Opening count 220.00: 4.00 more than TILL-0007's
 * closing count (216.00)" (`differs`), "… the same as TILL-0007's closing
 * count." (`same`), or, when the core measured nothing because this is the
 * till's first session (all three fields null), "… the till's first
 * session …" (`first`), never "no difference". Null when the view doesn't
 * carry the fields at all (a server from before agent r155).
 */
export interface OpeningLine {
  tone: 'differs' | 'same' | 'first';
  words: string;
}
export function openingLineOf(
  v: {
    openingTotal: string;
    openingDifference?: string | null;
    expectedFrom?: string | null;
    expectedAtOpen?: string | null;
  },
  money: (x: string) => string
): OpeningLine | null {
  if (v.openingDifference === undefined) return null;
  const opening = money(v.openingTotal);
  if (v.openingDifference === null || !v.expectedFrom)
    return {
      tone: 'first',
      words: t('till.session.openingFirst', { opening }),
    };
  const differs = sign(v.openingDifference) !== 0;
  return {
    tone: differs ? 'differs' : 'same',
    words: t(
      differs ? 'till.session.openingDiffers' : 'till.session.openingSame',
      {
        opening,
        difference: differenceWords(v.openingDifference, money),
        session: v.expectedFrom,
        expected: money(v.expectedAtOpen ?? '0'),
      }
    ),
  };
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
      weight.prefix.length + weight.itemCodeDigits + weight.weightDigits;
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
export function scanQuantity(
  weight: string | null,
  unit: string | null
): string {
  if (weight === null) return '1';
  if ((unit ?? '').toLowerCase() === 'kg') {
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

/** The line's price: the item's own as the server gave it, or one typed. */
const rateOf = (l: CartLine, currency: string | null) =>
  isOwnRate(l) ? l.item.rate : typedValue(l.rate, tillPrice(currency));
export const isOwnRate = (l: CartLine) => l.rate.trim() === l.item.rate;
/**
 * One comma before three digits isn't read there: "1,250" in dollars is mostly
 * 1250, and "909,091" in đồng can be a price before VAT with decimals.
 */
export const tillPrice = (currency: string | null) =>
  priceReading({ '.': currencyDecimals(currency) ? 'decimal' : 'thousands' });
/** Only what has a dot, a comma or a space is worth reading back there. */
export const hasMark = (text: string) => /\d[.,\s]\d/.test(text);

/**
 * Money typed at the till, as a number; empty stays empty, and what can't be
 * read stays no number, so that the payment says so.
 */
export const typedMoney = (text: string, currency?: string | null) =>
  text.trim() && (typedValue(text, currencyDecimals(currency ?? null)) || '?');

/** What the page can see is wrong before asking the server to price it. */
export function cartIssues(
  cart: CartLine[],
  currency: string | null
): CartIssue[] {
  const out: CartIssue[] = [];
  if (!cart.length)
    out.push({ line: null, field: 'cart', key: 'till.issue.empty' });
  cart.forEach((l, i) => {
    if (!POSITIVE.test(l.quantity.trim()) || isZero(l.quantity))
      out.push({ line: i, field: 'quantity', key: 'till.issue.quantity' });
    if (!rateOf(l, currency))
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
        params: {
          available: String(l.item.available),
          unit: unitLabel(l.item.unit),
        },
      });
  });
  return out;
}

/** The lines as sent: the rate only where the till may change it. */
export function cartBody(
  cart: CartLine[],
  canChangeRate: boolean,
  currency: string | null
) {
  return cart.map((l) => ({
    item: l.item.item,
    quantity: l.quantity.trim(),
    ...(canChangeRate && rateOf(l, currency) !== l.item.rate
      ? { rate: rateOf(l, currency) }
      : {}),
    ...(isZero(l.discountPercent)
      ? {}
      : { discountPercent: l.discountPercent.trim() }),
  }));
}

/**
 * Whether the server's price breaks down into its total: before tax −
 * discounts + tax − the points redeemed = the total. The page shows the
 * parts only when they do (r33: the price answer's discount and points
 * amounts read fields that stay 0, reported), and the total always.
 */
export function pricedAddsUp(p: PricedCart): boolean {
  return (
    units(p.netTotal) -
      units(p.discountTotal) +
      units(p.taxTotal) -
      units(p.loyalty?.amount ?? '0') ===
    units(p.grandTotal)
  );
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

/**
 * The cash the customer handed over, sent with the sale: the route stores
 * it on the sale's cash payment, and the receipt reads the change from there.
 */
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
  // The web address in front answered: nothing reached Pacioli, and the same
  // send may go again once its password is entered.
  if (err.code === ADDRESS_GATE) return 'notRecorded';
  if (err.status === 0 || err.status === 408 || err.status >= 500)
    return 'notRecorded';
  return 'refused';
}

/**
 * Why nothing says that it is recorded (`notRecorded`), for the dialog:
 * - `noAnswer`: not from Pacioli, so look at the connection. What stands in
 *   between (a tunnel, a web server) answers without a code of Pacioli's.
 * - `inUse`: another program holds the company file.
 * - `failed`: Pacioli's own answer, in its words.
 */
export type WhyNotRecorded = 'noAnswer' | 'inUse' | 'failed';
export function whyNotRecorded(err: unknown): WhyNotRecorded {
  if (!(err instanceof ApiError)) return 'noAnswer';
  const { status, code } = err;
  const details = err.details as { coreCode?: unknown } | null;
  if (code === 'file_busy' || details?.coreCode === 'file_busy') return 'inUse';
  return status < 500 || code === String(status) ? 'noAnswer' : 'failed';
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
 * The till routes' refusal codes (agent-tools/till/tillWrites.ts TILL_CODES:
 * each core TillSessionError code and each route's own, by the page's name;
 * pinned in the suite against that list), in words. Another code: as given.
 */
export const TILL_REFUSAL_CODES = [
  'ACCOUNT_DISABLED',
  'BATCH_APPROVED',
  'CASHIER_REQUIRED',
  'CASH_ACCOUNT_IS_GROUP',
  'CASH_ACCOUNT_MISSING',
  'CASH_OUT_RECORDED',
  'CASH_TENDERED_NOT_CASH',
  'CASH_TENDERED_SHORT',
  'COUNT_RECORDED',
  'CUSTOMER_NO_RECEIVABLE',
  'CUSTOMER_REQUIRED',
  'CUSTOMER_UNKNOWN',
  'DIFFERENCE_CHANGED',
  'DRAFT_TOTAL_CHANGED',
  'HUMAN_ONLY',
  'IDEMPOTENCY_CONFLICT',
  'IDEMPOTENCY_IN_PROGRESS',
  'INVALID_CASH_OUT',
  'INVALID_COUNT',
  'IN_APPROVAL',
  'ITEM_UNKNOWN',
  'NOT_IN_SESSION',
  'OVER_SHORT_ACCOUNT_MISSING',
  'OVER_SHORT_MISMATCH',
  'PAYMENT_MISMATCH',
  'PAYMENT_REFUSED',
  'PAYMENT_SHARED',
  'PRICE_CHANGED',
  'RETURN_EXCEEDS_SOLD',
  'RETURN_GOODS_SHARED',
  'RETURN_LINES_CHANGED',
  'RETURN_BATCH_UNKNOWN',
  'RETURN_LINE_NEEDED',
  'RETURN_NOT_EXACT',
  'RETURN_OVER_SALE',
  'RETURN_POINTS_SALE_TWICE',
  'RETURN_PREVIEW_CHANGED',
  'RETURN_PREVIEW_NEEDED',
  'RETURN_REDEEMED_POINTS',
  'RETURN_SOURCE_NOT_POSTED',
  'SALE_NOT_RECORDED',
  'SALE_POSTED',
  'SESSION_CASHIER_ONLY',
  'SESSION_DOCUMENTS',
  'SESSION_HOLDS_POINTS_RETURN',
  'SESSION_HOLDS_TAX_SALE',
  'SESSION_LOCKED',
  'SESSION_NOT_COUNTED',
  'SESSION_NOT_FOUND',
  'SESSION_NOT_OPEN',
  'SESSION_NOT_YOURS',
  'SESSION_OPEN',
  'SESSION_POSTED',
  'SESSION_RETURN_WAITS',
  'SUPERSEDED',
  'TILL_CUSTOMER_ACCOUNTING',
  'TILL_ITEM_TAX_SIDE',
  'TILL_NOT_FOUND',
] as const;
/** Codes whose server message names the particulars, shown with the words. */
export const TILL_REFUSAL_DETAIL: readonly string[] = [
  'ACCOUNT_DISABLED',
  'DIFFERENCE_CHANGED',
  'OVER_SHORT_MISMATCH',
  'PAYMENT_MISMATCH',
  'PAYMENT_REFUSED',
  'PRICE_CHANGED',
  'RETURN_EXCEEDS_SOLD',
  'SESSION_DOCUMENTS',
];
export function tillRefusalKey(code: unknown): string | null {
  return typeof code === 'string' &&
    (TILL_REFUSAL_CODES as readonly string[]).includes(code)
    ? code === 'SESSION_OPEN'
      ? 'till.wait.sessionOpen'
      : `till.refusal.${code}`
    : null;
}

/** #80 (lead r160/r161): the price and sale routes' customer refusals. */
export const TILL_CUSTOMER_CODES: readonly string[] = [
  'CUSTOMER_NO_RECEIVABLE',
  'CUSTOMER_REQUIRED',
  'CUSTOMER_UNKNOWN',
];

/**
 * Lead r132 (Product/UX S3): no customer chosen, said by whether the till
 * has a default. With one, both roles are told its name (it was prefilled
 * and cleared); without one, the cashier is told to ask the owner and the
 * owner the agent tool that sets one. The page's own blank check and the
 * server's CUSTOMER_REQUIRED say the same.
 */
export function customerRequiredText(
  // #95: a viewer never opens the till (the router); said as a cashier.
  role: 'approver' | 'cashier' | 'viewer',
  tillDefault?: string | null
): string {
  const name = tillDefault?.trim();
  if (name) return t('till.customerRequiredDefault', { name });
  return t(
    `till.refusal.CUSTOMER_REQUIRED${role === 'approver' ? '_OWNER' : ''}`
  );
}

/**
 * A customer refusal (`details.field: 'customer'`), in words for who asks:
 * a cashier asks the owner; the owner is told the agent tool that sets it.
 * Named from `details.customer`; when it is the till's own default
 * customer (`details.tillDefault`), that is said too. No customer chosen at
 * a till with a default (`tillDefault`, the till's own setting) is said as
 * `customerRequiredText`. Without the code (the page shows it at Customer).
 * null for anything else.
 */
export function customerRefusalText(
  err: unknown,
  role: 'approver' | 'cashier' | 'viewer',
  tillDefault?: string | null
): string | null {
  if (!(err instanceof ApiError) || !TILL_CUSTOMER_CODES.includes(err.code))
    return null;
  const d = (
    err.details && typeof err.details === 'object' ? err.details : {}
  ) as { field?: unknown; customer?: unknown; tillDefault?: unknown };
  if (d.field !== 'customer') return null;
  if (err.code === 'CUSTOMER_REQUIRED' && tillDefault?.trim())
    return customerRequiredText(role, tillDefault);
  const owner = role === 'approver';
  const words = t(`till.refusal.${err.code}${owner ? '_OWNER' : ''}`, {
    name: typeof d.customer === 'string' ? d.customer : '',
  });
  return d.tillDefault === true
    ? `${words} ${t(
        owner ? 'till.customerDefaultOwner' : 'till.customerDefault'
      )}`
    : words;
}

/**
 * The fields an unknown invoice is named on: the lookup's (`invoice`,
 * till-return-source) and the send's (`returnAgainst`, POST …/returns).
 */
export const RETURN_SOURCE_FIELDS: readonly string[] = [
  'invoice',
  'returnAgainst',
];

/**
 * Lead r85 (agent-dev's r122b): the return form's unknown invoice, its
 * lookup's or its send's `NOT_FOUND` (a mistyped number; for a cashier,
 * anything but a till sale, answered as unknown), in words with the number.
 * The return form only: elsewhere NOT_FOUND keeps the usual text. Lead r87
 * (verifier-2's r74 note 1): only on the invoice's field, so an unknown
 * session (`details.field: 'session'`) reads as before. null for anything
 * else. G3 S10d: the words alone, without the server's code, as the
 * cashier reads them.
 */
export function returnNotFoundText(
  err: unknown,
  invoice: string
): string | null {
  if (!(err instanceof ApiError) || err.code !== 'NOT_FOUND') return null;
  const field =
    err.details && typeof err.details === 'object'
      ? (err.details as { field?: unknown }).field
      : null;
  return typeof field === 'string' && RETURN_SOURCE_FIELDS.includes(field)
    ? t('till.return.notFound', { invoice })
    : null;
}

/**
 * Whether a session's batch can be asked for again (core
 * requestTillSessionBatch): a pending one that changed (stale), a rejected
 * one, or an approved one that can no longer post (some drafts changed,
 * or #87: decided under an approver key replaced since, `unverifiable`);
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
    needsSecondApprover?: true;
    rulesNotMet?: string;
  } | null
): boolean {
  if (session.status === 'open' || !session.closedAt) return false;
  if (session.status === 'posted' || session.status === 'closed') return false;
  if (!batch) return true;
  if (batch.supersededBy || batch.effectiveStatus === 'superseded')
    return false;
  if (batch.effectiveStatus === 'stale' || batch.status === 'rejected')
    return true;
  // #87 (verifier-2 r117): approved under an approver key replaced since,
  // it posts nothing until a new request is approved.
  if (batch.effectiveStatus === 'unverifiable') return true;
  // Task lp1 (issue 180): lapsed when its points sale's return was discarded.
  if (batch.effectiveStatus === 'lapsed') return true;
  // Issue 199: one of its makers approved it, and a second approver is
  // required since.
  if (batch.needsSecondApprover) return true;
  // Issue 359: the approval rules ask for another approval now.
  if (batch.rulesNotMet) return true;
  return batch.status === 'approved' && (batch.notCurrent?.length ?? 0) > 0;
}

/**
 * Issue 408: why it has to be asked for again, in one sentence, as its batch
 * says it; null when that isn't known (a cashier doesn't read the batch).
 */
export function whyAgain(
  session: { status: string },
  batch: {
    status: string;
    effectiveStatus: string;
    notCurrent?: unknown[];
    rulesNotMet?: string;
    lapsed?: Pick<Lapse, 'code' | 'keyReplacedAt'> | null;
  } | null
): string | null {
  const why = (key: string, params?: Record<string, string>) =>
    t(`till.session.why.${key}`, params);
  if (session.status === 'rejected' || batch?.status === 'rejected')
    return why('rejected');
  if (batch?.effectiveStatus === 'lapsed' && batch.lapsed) {
    const { code, keyReplacedAt: at } = batch.lapsed;
    if (code === 'APPROVER_REVOKED') return why('revoked');
    if (code === 'APPROVER_BROWSER_ENDED') return why('browser');
    if (code === 'APPROVER_CONFIRMATION_ENDED') return why('confirmation');
    if (code !== 'APPROVER_SIGN_IN_UNVERIFIED') return why('discarded');
    return at ? why('signInKey', { at: when(at) }) : why('signIn');
  }
  if (batch?.effectiveStatus === 'unverifiable') return why('key');
  if (batch?.effectiveStatus === 'stale' || batch?.notCurrent?.length)
    return why('changed');
  return batch?.rulesNotMet ? why('rules') : null;
}

/**
 * The receipt's PDF link as the sale's answer gives it
 * (`/api/view/till-receipt/<invoice>`), as a view request
 * (the token goes in the header, never in a URL); null for any other link.
 */
export function receiptRequest(
  pdf: string
): { route: string; query: Record<string, string> } | null {
  const m = /^\/api\/view\/(till-receipt\/[^/?#]+)(?:\?([^#]*))?$/.exec(
    pdf.trim()
  );
  if (!m) return null;
  const query: Record<string, string> = {};
  for (const [k, v] of new URLSearchParams(m[2] ?? '')) query[k] = v;
  return { route: m[1], query };
}
