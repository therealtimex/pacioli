/**
 * #77 (lead r130): the view API's shapes, declared once by the server.
 *
 * Types only, with no runtime import (no fyo, no models, nothing that
 * runs), so the UI's browser build can import them. The describers and
 * the routes declare these types (a return type, or the routes'
 * `answer<T>()`), so a
 * change of shape fails `server:typecheck` instead of surprising a page.
 * `testApprovalOverview` pins that this module stays import-free.
 *
 * Money is a decimal string ("1234.50"); dates are YYYY-MM-DD; times are
 * ISO strings.
 *
 * Step A (#70) declares the approvals: the list rows (single and batch,
 * with `overview`), the details (summary, decision) and the merged
 * `?kind=all` answer. Later steps add their own shapes here.
 */

/* ------------------------------------------------------------------ */
/* Number series                                                       */
/* ------------------------------------------------------------------ */

/** #81: document dates select the range; discard.at is an ISO instant. */
export interface NumberSeriesHistoryRow {
  schemaName: string;
  prefix: string;
  number: number;
  name: string;
  date: string | null;
  status: 'draft' | 'posted' | 'cancelled' | 'discarded';
  discarded: {
    at: string;
    by: string;
    reason: string | null;
    auditRecord: string;
  } | null;
}

export interface NumberSeriesHistoryAnswer {
  schemaName: string;
  prefix: string;
  from: string;
  to: string;
  numbers: NumberSeriesHistoryRow[];
}

export type NumberSeriesHistoryView = {
  numberSeriesHistory: NumberSeriesHistoryAnswer;
};

/* ------------------------------------------------------------------ */
/* Shared                                                              */
/* ------------------------------------------------------------------ */

export type ApprovalStatus = 'pending' | 'approved' | 'rejected' | 'superseded';
export type ApprovalAction = 'submit' | 'cancel' | 'confirm';
export type ApproverKind = 'human' | 'delegate';
export type BatchStatus = 'pending' | 'approved' | 'rejected';

/**
 * Whether the customer can use points now: `ok`; `expired`, their last day
 * has passed, whatever the program; `none`, they are in no
 * program; or their program is switched `off`, has `ended`, or is `usedUp`.
 */
export type PointsUse = 'ok' | 'expired' | 'none' | 'off' | 'ended' | 'usedUp';

/**
 * Issue 404: goods that go back to a supplier at average cost. The supplier
 * credits `credit`, the books have them at `books`, and `diff` goes to
 * `account`: on it, or off it with a minus.
 */
export interface AverageRestView {
  item: string;
  location: string;
  credit: string;
  books: string;
  diff: string;
  account: string;
  /** Units that stay in stock, and the price of each. */
  left: number;
  each?: string;
  /** Some were used, not sold: the Human asks the accountant. */
  ask?: true;
  /**
   * Issue 379: only rounding, of the last units there: they take the value
   * that is left, more or less than their price. `account` takes it.
   */
  isRounding?: true;
}

/**
 * Issue 489: a goods return to a supplier that posts another amount to goods
 * received, not yet invoiced, than its units at the prices it states. `posts`
 * below 0 is on the other side.
 */
export interface ReturnPriceView {
  item: string;
  account: string;
  posts: string;
  atPrice: string;
}

/**
 * Issue 478: a stock document dated before goods went back to the supplier,
 * with that return in the books already, or earlier in the batch: its goods can
 * be costed at the price of units that went back. One for each item and return.
 */
export interface BeforeReturnView {
  item: string;
  /** The document's own day. */
  date: string;
  return: string;
  returnDate: string;
}

/**
 * Issues 440, 443 and 467: what can be off in the stock (restStays.ts).
 * `lines`: one for each item; `words`: what it means, and what to do.
 */
export interface RestStaysView {
  lines: Record<'en' | 'vi' | 'pl', string>[];
  words: Record<'en' | 'vi' | 'pl', string>;
  /** Where the page's own title doesn't fit the lines. */
  title?: Record<'en' | 'vi' | 'pl', string>;
}

/**
 * Issues 258 and 462, at Month end: sales posted at 8 %, or without VAT, whose
 * goods left after the rate's last day (vatShippedLater.ts). `invoices` and
 * `lines` are in one order, cut like the other lists; `count`: all.
 */
export interface VatShippedLaterView extends RestStaysView {
  count: number;
  invoices: { name: string; lines: number[]; shipments: string[] }[];
}

/**
 * agent-tools/closedOrder.ts, in the stock unit. `back`: units on a draft
 * invoice that went back, with no note for them; `cancel`: units that can't be
 * invoiced from the order again.
 */
export interface ClosedOrderView extends RestStaysView {
  kind: 'back' | 'cancel';
  order: string;
  goods: { item: string; units: number }[];
}

/** On an order: delivered (`goods`), or with no delivery side (`services`),
 * and not invoiced. In the stock unit. */
export interface DeliveredNotInvoicedView {
  goods: { orderItem: string; item: string; units: number }[];
  services: { orderItem: string; item: string; units: number }[];
  /** Posted without an order; may have some of `goods` (looseInvoices.ts). */
  maybeInvoiced?: {
    name: string;
    date: string;
    goods: { item: string; units: number }[];
  }[];
  words: Record<'en' | 'vi' | 'pl', string>;
}

/**
 * Issue 221: a Vietnamese purchase invoice's discount before tax on goods of
 * the receipt it was made from: it clears 3389 at the receipt's price and
 * takes the discount off those goods, off stock for units still in stock
 * and off the cost of goods sold for units already gone.
 */
export interface ReceiptDiscount {
  receipt: string;
  /** The invoice (or its correction) is posted: said in the past. */
  posted: boolean;
  /**
   * A journal entry correcting an invoice posted before issue 221: the
   * invoice. The rows are then the stock change beside its ledger rows.
   */
  corrects?: string;
  /**
   * Issue 221 S3: absent for the invoice (or its correction); 'note' for a
   * debit note taking units back at the receipt's rate, 'return' for a
   * receipt return's units taken as not yet invoiced and as invoiced.
   */
  kind?: 'note' | 'return';
  /**
   * Issue 287: the invoice's VAT is in the goods' cost, less any discount: an
   * invoice's amounts are then less than nothing where it adds to the cost, a
   * note's where it takes off.
   */
  vat?: true;
  /**
   * Issue 346: what a return puts on the cost of goods sold or used, as an
   * amount. It is for units that no return took back.
   */
  carried?: string;
  /** Issue 379: `carried` comes off that cost; without it, it goes onto it. */
  carriedOff?: true;
  /**
   * Issue 337: a debit note for another line of the bill than the one whose
   * goods Pacioli sent back, or a goods return after such a note: what the
   * goods kept, sold or used cost more, or less (signed). Issue 358: also a
   * bill that leaves out other goods than those that went back. In every
   * country; with no rows, nothing else is said.
   */
  otherLine?: string;
  /**
   * A debit note in another currency: what its own rounding and the bill's
   * differ by (signed), on the cost of goods sold.
   */
  rounding?: { amount: string; currency: string };
  /**
   * Issue 379: a goods return whose goods went back at their own price, with
   * `otherLine`: what it posts for the goods of `rows`, their own cost.
   */
  ownCost?: string;
  /**
   * Some of its goods have no row, as no bill put anything on them yet: what
   * all its goods left the stock at. `ownCost` is then of all of them, too.
   */
  ownOut?: string;
  /** With `ownOut`: at average cost. */
  atAverage?: true;
  rows: {
    item: string;
    location: string;
    /** Units of the receipt the line bills there. */
    units: number;
    /** Of those, still in stock. */
    left: number;
    discount: string;
    inStock: string;
    sold: string;
    /** Issue 221 S3: on units already gone back: stays on 3389. */
    back?: string;
    /**
     * Issue 343: in the goods' cost already, as a debit note left it there:
     * it clears what that note put on 3389.
     */
    cleared?: string;
    /**
     * Issues 287, 302: of `sold`, what goes to accounts units were issued to.
     * `notExpense`: the account isn't an expense (242, 2411, 154), so what was
     * made of its balance, a schedule or an asset, doesn't follow by itself.
     */
    issued?: {
      account: string;
      amount: string;
      costCenter?: string;
      project?: string;
      notExpense?: true;
    }[];
    /** Issue 302: of `sold`, what goes on goods in stock made of the units. */
    made?: { item: string; location: string; left: number; amount: string }[];
    /** A note's units taken back at net, and at the receipt's rate. */
    atNet?: number;
    rated?: number;
    /** Issue 323: a note's units still in stock there: they keep their value. */
    noted?: number;
    /** A return's units as not yet invoiced and as invoiced, and rates. */
    unbilled?: number;
    billed?: number;
    rate?: string;
    /**
     * Issue 379: `rate` and `net` are what each left the stock at: the
     * average, or the cost of the goods in stock. Not the receipt's price.
     */
    leftAt?: 'average' | 'stock';
    net?: string;
  }[];
}

/** Issue 273: what a return gives back: money, points and what those are worth. */
export interface ReturnGives {
  money: string;
  points: number;
  value: string;
}

export interface PointsBack {
  /** The sale it returns. */
  sale: string;
  /** What it pays back in money. */
  money: string;
  program: string;
  points: number;
  /** What was paid with points on the goods returned. */
  value: string;
  /**
   * All the goods are back, but this of the sale's points isn't: a discount or
   * tax on a return was changed. Absent when nothing stays.
   */
  stays?: { points: number; value: string };
  /**
   * On an approval, issue 273: the draft's own figures, only where asking for
   * approval worked them out otherwise. What is approved is what posts.
   */
  drafted?: ReturnGives;
  /**
   * On an approval, issue 273: what it would give back now, only where that is
   * no longer what was asked for: it can't post until asked for again.
   */
  now?: ReturnGives;
  /** The last day they can be used; null when they don't expire. */
  lastDay: string | null;
  /** Null when it gives back no point. */
  today: {
    program: string | null;
    use: PointsUse;
    /** What they are worth now, only when a point isn't worth what it was on the sale. */
    worth: string | null;
  } | null;
}

/**
 * Issue 197: points `sale` earned that later sales used and no sale gives any
 * more, once it is cancelled or its goods are back (pointsSpent.ts).
 */
export interface PointsSpent {
  sale: string;
  /** It has happened; else it would. */
  done: boolean;
  /** `value`: what those points took off that sale; null when not known. */
  usedOn: { sale: string; points: number; value: string | null }[];
}

/** Task pr1: the rates of one signed tax row (approvalTaxRates.ts). */
export interface ApprovalTaxRate {
  account: string;
  /** The row's one rate; null when its lines are at different rates. */
  rate: number | null;
  /** Each rate with its base and tax; null when they can't be read now. */
  rates: { rate: number; base: string | null; amount: string }[] | null;
}

/**
 * Issue 133: an invoice's discount after tax (afterTaxDiscount.ts). `tax`:
 * `less`, it posts without the tax in it; `full`, the tax is on the price
 * before it (an invoice from before issue 122, and its credit notes);
 * `none`, there is no tax in it. `rest`: a credit note that takes what the
 * ones before it left, so not the amount or percentage it says.
 */
export interface AfterTaxDiscount {
  tax: 'less' | 'full' | 'none';
  rest?: true;
}

/** Issue 318: one signed line on an account in another currency. */
export interface ForeignLineView {
  account: string;
  currency: string;
  /** In `currency`; minus for a credit (money out of a bank account). */
  amount: string;
  /** `perOne` `in` for 1 `of`, as the bank prints it; null when none. */
  rate: { perOne: string; in: string; of: string } | null;
  /** The amount at the rate, in the books' currency; absent without a rate. */
  worked?: string;
  /** Without a rate: the books' amount the entry gives instead. */
  entered?: string;
  /** What the line posts, only when it isn't `worked` or `entered`. */
  posted?: string;
}

/**
 * Issue 378: a foreign document's rate beside the books' (rateCheck.ts), one
 * for each currency in it. Display only.
 */
export interface RateCheckView {
  currency: string;
  /** Its own; of a journal entry's lines the farthest from the books'. */
  own: NonNullable<ForeignLineView['rate']>;
  /** Null: no posted document gives one yet. */
  books:
    | (NonNullable<ForeignLineView['rate']> & {
        /** The posted document that gives it. */
        document: { schemaName: string; name: string; date: string };
        /**
         * No rate counts yet for the rules that cover it; this is the highest
         * that a person approved.
         */
        counts?: false;
        /** Nor did a person approve any: this is the highest that is posted. */
        approved?: false;
        /** It is 1 for two currencies: that document is probably wrong. */
        isOne?: true;
      })
    | null;
  /** It has a rate of 1, though it is in another currency. */
  isOne?: true;
  /** More than 5 percent apart. */
  warning?: 'RATE_FAR_FROM_BOOKS';
  /** With the warning: the document's own rate is below or above. */
  direction?: 'below' | 'above';
}

/** Issue 318: a signed journal entry's foreign lines (foreignLines.ts). */
export interface ForeignLinesView {
  lines: ForeignLineView[];
  /** The entry's own exchange line; null when it has none. */
  exchange: { kind: 'gain' | 'loss' | 'rounding'; amount: string } | null;
  /**
   * Issue 453: gain or loss of period-end rates booked before that goes back, by
   * account, as the payment is of an earlier day. Not in `exchange`.
   */
  takenBack?: { kind: 'gain' | 'loss'; amount: string; account: string }[];
}

/** What a submit approval posts, per account and party (signed). */
export interface PostingLine {
  account: string;
  party: string | null;
  debit: string;
  credit: string;
  /** #42 P4: only when set. */
  costCenter?: string;
  project?: string;
  /** #90: only when set. */
  donorRestriction?: string;
}

/** The decision on a request, once decided. */
export interface DecisionView {
  decision: 'approve' | 'reject';
  approverId: string | null;
  approverKind: ApproverKind | null;
  selfApproved: boolean;
  reason: string | null;
  decidedAt: string | null;
  keyId: string | null;
  /**
   * true or false when today's approver key can tell; null when it can't:
   * no approver token configured, or (#87) signed with an earlier key or
   * none recorded (`signatureCheck` says which).
   */
  signatureValid: boolean | null;
  /**
   * #87 (lead r164): `valid`; `invalid` (fails under the key it names,
   * today's); `earlierKey` (names a key replaced since: today's can't
   * check it); `noKey` (names none, and today's doesn't verify it); `rulesDropped`
   * (issue 359: made under approval rules, and an older Pacioli dropped
   * their version from it); `browserDropped` (issue 414: the same of the
   * browser it was decided in; the signature is good). null
   * when no approver token is configured. Only `valid` posts.
   */
  signatureCheck:
    | 'valid'
    | 'invalid'
    | 'earlierKey'
    | 'noKey'
    | 'rulesDropped'
    | 'browserDropped'
    | null;
  /** Issue 414: the browser (SIB-…) it was decided in, by password. */
  browser?: string;
  /**
   * #95: the credential that decided: `owner` (the company's approver key,
   * every decision before #95 included) or a named approver's `APC-…`.
   */
  approverCredential: string;
  /**
   * #95 r94: the name on that named approver's sign-in (kept after a
   * revoke); null for `owner`. Always sent from r94; optional for a page
   * reading an older server (contract-r94-r139-95).
   */
  approverCredentialName?: string | null;
  /** #95: when that named approver's sign-in was revoked, if it was. */
  credentialRevokedAt: string | null;
}

/** Posting under a request: when, by whom, with which key. */
export interface PostedView {
  at: string | null;
  by: string | null;
  idempotencyKey: string | null;
}

/** The approval events (lead's discard rule). */
export interface LapsedView {
  at: string | null;
  /**
   * Why: a refused submit's code when its draft was discarded; #95
   * `APPROVER_REVOKED` when the named approver who approved it was revoked
   * before it posted (`discarded` then names the document, not a discard).
   * Issue 414 `APPROVER_BROWSER_ENDED`: the owner ended the signed-in browser
   * it was approved in (`discarded` names the document here too).
   * Issue 365 `APPROVER_SIGN_IN_UNVERIFIED`: the owner's key hasn't signed the
   * sign-in it was approved with (`discarded` names the document here too).
   * Task lp1 (#182) `APPROVER_KEY_REPLACED`: a till's return of a points sale
   * was discarded after the approver key was replaced.
   */
  code: string | null;
  discarded: { schemaName: string; name: string };
  by: string | null;
  /** #95: the lapse in words (which sign-in was revoked, by whom, why). */
  message: string | null;
  /**
   * Issue 408: with `APPROVER_SIGN_IN_UNVERIFIED`, when Pacioli recorded that
   * the approver key this sign-in was signed with was replaced.
   */
  keyReplacedAt?: string;
}

export interface SubmitRefusalView {
  at: string | null;
  schemaName: string;
  name: string;
  code: string | null;
  message: string | null;
}

export interface PostsToDisabledView {
  schemaName: string;
  name: string;
  accounts: string[];
}

/* ------------------------------------------------------------------ */
/* #70: what a request is about                                        */
/* ------------------------------------------------------------------ */

export type OverviewKind =
  | 'invoice'
  | 'bill'
  | 'payment'
  | 'journal'
  | 'stock'
  | 'cancel'
  | 'orderConfirm'
  | 'budget'
  | 'customs'
  | 'tillSession'
  | 'batch'
  | 'document';

/**
 * Task ac1 (#245): a payment with a write-off, as signed: the money that
 * moves (`settled` − `writtenOff`), what is written off, and the debt
 * settled (the payment's amount, which `total` stays). Only on a payment
 * with a write-off, or on payments of one direction where one has it (then
 * their sums), so every other read is as before.
 */
export interface PaymentMoney {
  paymentType: 'Receive' | 'Pay';
  moved: string;
  writtenOff: string;
  settled: string;
}

export interface OverviewType {
  schemaName: string;
  isReturn: boolean;
  /** A payment's Receive or Pay; null for every other type. */
  paymentType: string | null;
  count: number;
  total: string | null;
  currency: string;
  payment?: PaymentMoney;
}

/** From the signed snapshots; a read shape only (never hashed or signed). */
export interface Overview {
  kind: OverviewKind;
  documents: number;
  postedCount: number;
  byType: OverviewType[];
  /**
   * The documents' total when they share one type, one payment direction
   * and one currency; a till session's net takings; else null.
   */
  total: { amount: string; currency: string } | null;
  /** Task ac1 (#245): what `total` is made of, in the same currency. */
  payment?: PaymentMoney;
  /** Issue 404: one return to a supplier; it posts more than `total`. */
  supplierCredit?: true;
  parties: { first: string | null; more: number };
  dateRange: { from: string | null; to: string | null };
  /**
   * #114 round 2 (D): how many of the documents sign an e-invoice block;
   * only when one does, so every other overview reads as before.
   */
  einvoice?: { documents: number };
}

/* ------------------------------------------------------------------ */
/* #70 B: the review, per document                                     */
/* ------------------------------------------------------------------ */

/** A document as signed: what the review lists for it. */
export interface DocumentFacts {
  isReturn: boolean;
  date: string | null;
  /** Its party; a journal entry's first row party; null when none. */
  party: string | null;
  total: string | null;
  currency: string;
  payment?: PaymentMoney;
  /** Issue 404: a return to a supplier that posts more than `total`. */
  supplierCredit?: true;
}

/** An invoice a payment pays, read live (figures now). */
export interface PaymentSettleView {
  schemaName: string;
  name: string;
  party: string | null;
  date: string | null;
  grandTotal: string | null;
  currency: string;
  status: 'Draft' | 'Submitted' | 'Cancelled' | null;
  /**
   * Whether this payment has posted (and isn't cancelled). Once it has, the
   * invoice's outstanding already counts it: after = now.
   */
  paymentPosted: boolean;
  /** null while the invoice is a draft (or gone, or cancelled). */
  outstandingNow: string | null;
  thisPayment: string;
  /**
   * Not posted: now − this payment, never below 0. Posted: now. null with
   * outstandingNow.
   */
  outstandingAfter: string | null;
  /** Not posted: what it pays beyond what's owed now; else null. */
  overpayment: string | null;
  /**
   * Issue 317: a credit or debit note, so the figures are what is still to
   * pay or get back, above zero as an invoice's are. Absent on an invoice.
   */
  isReturn?: true;
  /** A journal entry that ties a refund to the note: it moves no money. */
  ties?: true;
  /** A note: what paid it back before this, posted. */
  refundedBefore?: RefundBeforeView[];
}

/** Issue 317: what paid a note back, by the refund's own number and date. */
export interface RefundBeforeView {
  schemaName: string;
  name: string;
  date: string | null;
  amount: string;
  /** The journal entry that ties it to the note; null when it names it. */
  tiedBy: string | null;
}

/** Issue 317: another refund to the same party that could be this one. */
export interface OtherRefundView {
  schemaName: string;
  name: string;
  date: string | null;
  amount: string;
  /** Posted and tied in part: what isn't tied yet. */
  left: string | null;
  state: 'posted' | 'drafted' | 'waiting' | 'approved' | 'inBatch';
  /** A draft entry that ties a refund: it moves no money. */
  tie: boolean;
  /** Posted, of this amount: the note it already refunded. */
  note: string | null;
}

/**
 * Issue 317: what is told about a refund that isn't posted yet
 * (agent-tools/refunds.ts). Read live; not signed, never a refusal.
 */
export interface RefundCheckView {
  /**
   * `refund`: names its note. `tie`: ties a refund posted before. `onAccount`:
   * pays a party back that has notes, and names none.
   */
  kind: 'refund' | 'tie' | 'onAccount';
  /** A customer's (credit notes); else a supplier's (debit notes). */
  sales: boolean;
  party: string;
  account: string;
  noteType: string;
  note: string | null;
  amount: string;
  /** Unpaid invoices aside, the account owes back less than the notes say. */
  strong: boolean;
  owed: string;
  notesOwe: string;
  others: OtherRefundView[];
  /** `onAccount`: the party's notes still to refund; may be none. */
  notes: { name: string; amount: string }[];
  /** `tie`: the refund it ties. */
  tie: {
    schemaName: string;
    name: string;
    date: string | null;
    /** What the account still owes that no other note explains. */
    unexplained: string | null;
    /** Tax held until payment that moves later than it fell due. */
    heldTax: { amount: string; date: string; insteadOf: string } | null;
  } | null;
  /**
   * A foreign contractor's debit note refunded in part: what is left, which
   * may be the tax withheld from it. Null for every other refund.
   */
  restMayBeTax: string | null;
  /** Something to check before deciding: said above the decision too. */
  toCheck: boolean;
}

/** The document a cancel's agent names; unsigned, read live. */
export interface ReplacementView extends DocumentFacts {
  schemaName: string;
  name: string;
  /** null: it no longer exists. */
  status: 'Draft' | 'Submitted' | 'Cancelled' | null;
}

/* ------------------------------------------------------------------ */
/* A single approval (APR-…)                                           */
/* ------------------------------------------------------------------ */

/** Issue 327: till/couponUses' CouponShort, with the agent's words. */
export interface CouponShortView {
  code: string;
  limit: number;
  used: number;
  sales: string[];
  elsewhere: number;
  raiseTo: number;
  approved?: true;
  message: string;
}

/** Issue 325: a price rule's discount, as a till's sales had it. */
export interface TillDiscountView {
  kind: 'percentage' | 'rate' | 'amount' | 'freeItems';
  value: string;
}

/** Issue 325: till/salePriced's PricePaid. */
export interface PricePaidView {
  kind: 'rule' | 'coupon' | 'loyaltyProgram';
  name: string;
  title: string;
  item: string | null;
  atSale: TillDiscountView | null;
  now: {
    state: 'changed' | 'off' | 'notApplicable';
    discount: TillDiscountView | null;
  };
  changedAt: string | null;
  changedBy: string | null;
  sales: string[];
  total: string;
}

/** Issue 325: till/salePriced's ChangedWhileOpen. */
export interface ChangedWhileOpenView {
  name: string;
  title: string;
  item: string;
  changedAt: string;
  changedBy: string | null;
  before: TillDiscountView | null;
  isNew: boolean;
  atSale: TillDiscountView;
  sales: string[];
  firstSaleAt: string;
  /** How much less the customers paid, before tax; below zero: more. */
  lessPaid: string | null;
  /** The same against no rule, also for a rule made then. */
  lessThanWithoutRule: string | null;
}

/** #86 S3-5: a pricing drift line as facts (pricingApply's DriftFact). */
/** core2 r167: an account as the Vietnamese pages name it. */
export interface VnAccountNameView {
  number: string | null;
  name: string;
}

/**
 * core2 r167 (Product/UX words-core2-r167): a Vietnamese stale close's
 * facts (models/closing/yearEnd VnCloseFacts). Amounts are whole đồng as
 * decimal strings, on the account's usual side (a revenue account's
 * credit, a cost's debit; negative the other); a result's positive is a
 * profit; `moved` '0' when the entry has no line for the account.
 */
export interface ClosingStaleFactsView {
  entry: 'income' | 'expense' | 'both' | 'result';
  fromDate: string;
  toDate: string;
  accounts?: (VnAccountNameView & {
    /** core2 r167b: which side is usual (income a credit, expense a debit). */
    kind: 'income' | 'expense';
    now: string;
    moved: string;
  })[];
  result?: {
    now: string;
    moved: string;
    from: VnAccountNameView;
    to: VnAccountNameView;
  };
}

/** core r125 (#118): why posting would refuse a year-end close. */
export interface ClosingStaleView {
  code: string;
  since: string;
  facts?: ClosingStaleFactsView;
  /**
   * core2 r170: a Vietnamese close is one unit on a single approval. This
   * entry is current, but another draft of its close isn't: that draft
   * (the first in the close's order); `since` and `facts` are its own.
   */
  otherEntry?: {
    name: string;
    entry: 'income' | 'expense' | 'both' | 'result';
  };
  /**
   * core2 r170: on a Vietnamese close's single approval, every pending
   * approval of the close, this one included, in the close's order
   * (income, both, expense, result, yearStart): the way out names them.
   */
  closeApprovals?: {
    id: string;
    name: string;
    entry: 'income' | 'expense' | 'both' | 'result' | 'yearStart';
  }[];
}

export type DriftFactView =
  | {
      kind: 'rule';
      rule: string;
      item: string;
      state: 'gone' | 'off' | 'couponOnly' | 'changed' | 'notApplicable';
    }
  | {
      kind: 'coupon';
      code: string;
      state: 'gone' | 'off' | 'usedUp' | 'notApplicable';
    }
  | { kind: 'loyaltyPoints'; balance: number; points: number; date: string }
  | {
      kind: 'loyaltyProgram';
      program: string;
      state: 'gone' | 'off' | 'usedUp';
      used?: number;
      limit?: number;
    };

/**
 * One distribution check, as draft_shareholder_distribution answers it;
 * task k113 (issue 113 C7): or a cooperative's check (agent-tools/coopChecks.ts).
 */
export interface DistributionCheckView {
  check:
    | 'wages'
    | 'proportion'
    | 'aaa'
    | 'memberCap'
    | 'associatesCap'
    | 'foreignCap'
    | 'art90'
    | 'transferRule'
    | 'indivisibleDisposal';
  status: 'listed' | 'clear' | 'unknown' | 'notChecked';
  words: string;
  source: string;
  details: Record<string, unknown>;
}

/** What of a document is held against a rule's amount. */
export interface Counted {
  /**
   * Issue 375: `moneyOut` and `moneyIn` are what a document moves on bank
   * and cash accounts, under "Payment made" and "Payment received".
   */
  what: 'total' | 'payment' | 'orderTotal' | 'debits' | 'moneyOut' | 'moneyIn';
  /** In the company's currency; null: it couldn't be read. */
  amount: string | null;
  /**
   * Issue 375: why it is above every limit, besides an amount not read.
   * Issue 378: `BOOKS_RATE`: `amount` is at the books' rate, as the document's
   * own rate, or what it posts, gives over 5 percent less. `NO_BOOKS_RATE`: above every limit, as no
   * document that counts for the rule gives a rate of `currency`.
   */
  why?: 'MORE_THAN_HELD' | 'BOOKS_RATE' | 'NO_BOOKS_RATE';
  /** With `BOOKS_RATE`: the rate, and the document it comes from. */
  booksRate?: BooksRate;
  /** With `NO_BOOKS_RATE`. */
  currency?: string;
  /** With `MORE_THAN_HELD`: the account, its currency, what it holds and what is taken. */
  beyond?: HeldBeyond;
}

/** Issue 378: the books' rate as a rule uses it (booksRate.ts). */
export interface BooksRate {
  currency: string;
  /** Units of the company's currency for one unit of `currency`. */
  rate: string;
  /** The posted document that gives it. */
  document: { schemaName: string; name: string; date: string };
}

/** Issue 375: an entry takes more from a foreign account than it holds. */
export interface HeldBeyond {
  account: string;
  currency: string;
  /** Before this document, less what came before it in the same request. */
  holds: string | null;
  takes: string;
}

export interface RuleApplied {
  rule: string;
  /** Applies above this; null: to any amount. */
  above: string | null;
  /** Who can approve under it: `owner` and named approvers' ids. */
  approvers: string[];
  /** Issue 360: with a passkey, on the approver's own device. */
  passkey?: true;
  /** And with one that can't be copied to other devices. */
  deviceBound?: true;
  /** Only with these is it above the rule's amount. */
  together?: Together;
  /** In a batch: the document that `together` is about. */
  of?: { schemaName: string; name: string };
  /** Issue 375: what this rule counted, only when it isn't the document's `counted`. */
  counted?: Counted;
}

/** Documents asked for before one, that count with it (issue 359). */
export interface Together {
  /** Dated or asked for within so many days of it. */
  days: number;
  by: 'party' | 'account' | 'item';
  of: string;
  /** With its own amount; null: it couldn't be added up. */
  sum: string | null;
  /** How many there are besides it. */
  count: number;
  /** The last of them. */
  documents: {
    schemaName: string;
    name: string;
    action: ApprovalAction;
    amount: string | null;
    /** `cancelled`: money that went out, cancelled since (issue 392). */
    /** `withdrawn`: by a person, and counted on (issue 268). */
    state: 'posted' | 'approved' | 'pending' | 'cancelled' | 'withdrawn';
    /** Issue 378: why its amount isn't the one it was asked for with. */
    why?: Counted['why'];
  }[];
  reason?: 'TOGETHER_TOO_MANY';
}

export interface PersonRef {
  id: string;
  name: string | null;
  /**
   * Issue 414 U3: in `whoCanApprove`, an approver whose only way in is a
   * password the owner hasn't confirmed yet. Named by the rules, not counted
   * when asking: with nobody else it is NOBODY_CAN_APPROVE.
   */
  waitsForTap?: true;
}

/** What asking for an approval, and reading one, says about the rules. */
export interface RulesView {
  rulesApply?: RuleApplied[];
  counted?: Counted;
  /** Who is in the list of every rule that applies and can sign in now. */
  whoCanApprove?: PersonRef[];
  /**
   * Finding AO (v0.4.59): named by the rules but left out of whoCanApprove,
   * because the company requires a second approver and they made it.
   */
  madeIt?: PersonRef[];
  /** Named by such a rule, but this sign-in isn't the one it knows. */
  signInsChanged?: PersonRef[];
  /** Approved, but posting would refuse it under the rules as they are now. */
  rulesNotMet?: string;
  /** The code and the reason that posting would give. */
  rulesNotMetCode?: string;
  rulesNotMetReason?: string;
  /** The rules can't be trusted: nothing can be approved or posted. */
  rulesUnverified?: string;
}

export interface ChangedLineView {
  item: string | null;
  account: string | null;
  quantity: string | null;
  rate: string | null;
  tax: string | null;
}
export interface ChangedPostingView {
  account: string;
  party: string | null;
  debit: string;
  credit: string;
}
export interface RemittanceSaid {
  year: string;
  noticeDate: string | null;
}
/** Issue 457: `quantity` null: the lines changed too, and say it. */
export interface ChangedBatchView {
  item: string | null;
  batch: string;
  quantity: string | null;
}
/**
 * Issue 383: what of a draft changed since it was rejected, from what was
 * stored then: only the rows that differ. Empty: only words did.
 */
export interface ChangedSinceView {
  date?: { was: string; now: string };
  /**
   * Issue 258: the date printed on the invoice. `was` null: the rejected
   * request showed none (there was none, or it was before v0.4.69).
   */
  invoiceDate?: { was: string | null; now: string | null };
  /**
   * Issue 407: whether a US sale counts as tax-exempt, null when not. `was`
   * null: the rejected request showed none (or it was before v0.4.71).
   */
  exemption?: {
    was: { certificate: string | null } | null;
    now: { certificate: string | null } | null;
  };
  party?: { was: string | null; now: string | null };
  items?: { was: ChangedLineView[]; now: ChangedLineView[] };
  /**
   * Issue 457: which batch of the goods a line is for. `notNamed`: the rejected
   * request named none (or it was before v0.4.90, of an invoice).
   */
  batches?: {
    was: ChangedBatchView[];
    now: ChangedBatchView[];
    notNamed?: true;
  };
  /**
   * Issue 457: the goods document it was made from, and of a Vietnamese profit
   * remittance the year and the day of the notice. `was` null: the rejected
   * request showed none (or it was before v0.4.90).
   */
  madeFrom?: { was: string | null; now: string | null };
  remittance?: { was: RemittanceSaid | null; now: RemittanceSaid | null };
  posting?: { was: ChangedPostingView[]; now: ChangedPostingView[] };
}

/**
 * Issues 328, 383: approved, but it posts, confirms or cancels nothing: the
 * rejection `by` counts instead. The rest is there for a draft only.
 */
export interface OverruledView {
  by: string;
  /** Issue 268: `WITHDRAWN` and `NEEDS_WITHDRAWER`: `by` withdrew a yes. */
  why: 'REJECTED_LATER' | 'NEEDS_PERSON' | 'WITHDRAWN' | 'NEEDS_WITHDRAWER';
  /** `by` is a batch that held it. */
  batch?: true;
  /** `by` is of another draft of the same type, party and total: its name. */
  as?: string;
  /** Issue 389: `by` rejected the cancel of this, which the draft undoes. */
  undoes?: { schemaName: string; name: string };
  at?: string | null;
  approver?: string | null;
  reason?: string | null;
  /** The agent's: why, and how to go on, as the posting gate says it. */
  words?: string;
}

/** Issue 268: what a person said later of the money of a withdrawn payment. */
export interface LaterMoneyView {
  /** `sent`: to this payee and in this amount, as it had been approved. */
  said: 'notSent' | 'sent' | 'sentOther';
  by: string;
  at: string | null;
  /** Of `sent`: the day on the bank's document. */
  on?: string;
  /** Of `sentOther`: what was posted for it; empty: not in the books yet. */
  payments?: { schemaName: string; name: string }[];
}

/** Issue 268: an approval that a person withdrew before it posted. */
export interface WithdrawnView {
  /** The recorded act; null: known from the note beside the file alone. */
  number: string | null;
  by: string;
  at: string | null;
  reason: string;
  /** `owner`: the owner stopped somebody else's. */
  scope: 'own' | 'owner';
  documents: {
    schemaName: string;
    name: string;
    /** Of a payment that goes out: what the person said of its money. */
    money?: 'notSent' | 'sentOther' | 'unknown';
    /** `wait`: the draft stays as it is; `change`: it has to change. */
    then: 'wait' | 'change';
    /** Said of its money since; it stands instead of `money`. */
    later?: LaterMoneyView;
  }[];
  /** Made with it; null: nothing was asked for again. */
  newRequest: { id: string; isBatch: boolean } | null;
  /** Who may approve it now, beside the owner; null: the owner alone. */
  mayDecide: string | null;
  /** Of the file's first one: the oldest Pacioli that opens it since. */
  opensFrom?: string;
}

/** Issue 268: a request that was made after somebody withdrew the last yes. */
export interface SaidOfMoneyView {
  said: 'unknown' | 'sentOther' | 'sent';
  /** Of `sent`: the day it left. */
  on?: string;
  /** Of `sent`: the posted payments that are it: another would be one more. */
  inBooks?: string[];
  /** Of `sent`, not in the books: posted ones that may be it. */
  otherDay?: { schemaName: string; name: string; date: string }[];
  /** Of `sent`: this request is for something else than what was sent. */
  changed?: true;
  /** Of `sent`: the date of this request, when it isn't the day it left. */
  dated?: string;
}
export interface AfterWithdrawalView {
  /** The approval that was withdrawn, and when that one was asked for. */
  approval: string;
  askedAt: string | null;
  by: string;
  at: string | null;
  reason: string;
  scope: 'own' | 'owner';
  mayDecide: string | null;
  /** Another draft like this one was withdrawn, not this one. */
  as?: string;
  /** Its money left already, or may have: the last answer, by draft. */
  money?: ({
    name: string;
    /** Said of an earlier withdrawal of the same draft: that approval. */
    earlier?: string;
  } & SaidOfMoneyView)[];
  /** Asked again since, and it wasn't sent: said once more, with who said so. */
  notSent?: { name: string; by: string; at: string | null }[];
}

/**
 * Issue 268: something else for the same customer or supplier was withdrawn
 * lately and hasn't posted. It only informs: whether this replaces it can't be
 * told.
 */
export interface WithdrawnNearbyView {
  approval: string;
  schemaName: string;
  name: string;
  party: string;
  by: string;
  at: string | null;
  reason: string;
  /** As AfterWithdrawalView's. */
  money?: 'unknown' | 'sentOther' | 'sent';
  on?: string;
  inBooks?: string[];
  otherDay?: { schemaName: string; name: string; date: string }[];
}

/** Issue 268: a withdrawn payment of which this reader can say what was sent. */
export interface MoneyLaterOfferView {
  withdrawal: string;
  schemaName: string;
  name: string;
  /** What stands now. */
  said: 'notSent' | 'sentOther' | 'unknown' | 'sent';
  /** Approved with a passkey, so only a passkey says it. */
  passkey: boolean;
  /** As it was withdrawn, not as the draft is now. */
  pays?: NonNullable<WithdrawOfferView['documents'][number]['pays']>;
  /** Of `sent`: the day it left, and whether the books have it. */
  on?: string;
  /** The posted payments that are it. */
  inBooks?: { schemaName: string; name: string }[];
  /**
   * Not in the books on that day: as much is posted on another one, or was
   * before the withdrawal. Nobody has said whether one of them is it.
   */
  otherDay?: { schemaName: string; name: string; date: string }[];
  /** `inBooks` as a person named them, but their day isn't `on`. */
  wrongDay?: { schemaName: string; name: string; date: string }[];
  /** Not in the books: entered since for as much, and not posted yet. */
  entered?: { schemaName: string; name: string }[];
  /** The draft's date now, when it isn't `on`. */
  dated?: string;
  /** The request for it that waits now, made since. */
  request?: string;
  /** The draft beside what was withdrawn; another date alone is `same`. */
  draft: 'same' | 'changed' | 'gone' | 'posted' | 'cancelled';
  /** Posted, took money out, and could be what was sent; the newest first. */
  payments: {
    schemaName: string;
    name: string;
    date: string;
    amount: string;
    party: string | null;
  }[];
}

/** Issue 268: an approval withdrawn, as Month end lists it. */
export interface WithdrawnRow {
  /** The withdrawn request; '' when the file doesn't have it any more. */
  approval: string;
  isBatch: boolean;
  action: string;
  schemaName: string;
  name: string;
  /** The document's date as it was approved. */
  date: string;
  /** `mayAnswer`: who, beside the owner, can say what became of the money. */
  withdrawn: { by: string; at: string | null; mayAnswer?: string };
  /**
   * How the document stands now. `blocked`: asked for again, but it can't be
   * approved or posted as it is. `stands`: a cancel was withdrawn, so it is
   * still in the books. `otherDocument`: a backup was put back, and another
   * document has the number.
   */
  state:
    | 'waits'
    | 'blocked'
    | 'approvedAgain'
    | 'posted'
    | 'confirmed'
    | 'cancelled'
    | 'rejected'
    | 'draft'
    | 'gone'
    | 'otherDocument'
    | 'stands';
  /** The request made since. */
  request?: string;
  /** Who decided that one. */
  by?: string;
  /** What differs now from what was withdrawn. */
  changed?: {
    date?: { from: string | null; to: string | null };
    amount?: { from: string | null; to: string | null };
    /** Of the amounts, when it isn't the company's. */
    currency?: string;
    party?: { from: string | null; to: string | null };
    account?: { from: string | null; to: string | null };
    /** Something else, such as a tax or a cost account. */
    other?: true;
  };
  /** Of one that is gone: entered since, and may stand for it. */
  instead?: { schemaName: string; name: string }[];
  /** Of a payment that goes out. `isOpen`: somebody has to do something. */
  money?: {
    said: 'notSent' | 'sentOther' | 'unknown' | 'sent';
    /** Of `sent`: the day it left. */
    on?: string;
    /**
     * Open, but as much is posted on another day, or was before the withdrawal:
     * a person says whether it is this money.
     */
    otherDay?: { schemaName: string; name: string; date: string }[];
    /** Settled by these, as a person said, but their day isn't `on`. */
    wrongDay?: { schemaName: string; name: string; date: string }[];
    isOpen?: true;
    /** Known from beside a file put back: no answer can be kept for it. */
    noAnswer?: true;
  };
}
export interface WithdrawnAtClose {
  count: number;
  /** Those with open money; they stand first. */
  open: number;
  rows: WithdrawnRow[];
}

/** Issue 268: how a document of a decided request stands now. */
export interface WithdrawStateView {
  schemaName: string;
  name: string;
  /** `done`: posted, cancelled or confirmed; `gone`: the draft is discarded. */
  state: 'open' | 'done' | 'gone' | 'withdrawn';
}

/** Issue 268: what this reader can withdraw of it now. */
export interface WithdrawOfferView {
  scope: 'own' | 'owner';
  approvedBy: string | null;
  /** Approved with a passkey, so only a passkey withdraws it. */
  passkey: boolean;
  /** Its documents post together: all of them or none. */
  together: boolean;
  /** The file's first one: no older Pacioli opens it afterwards. */
  opensFrom?: string;
  documents: (WithdrawStateView & {
    /** The company's money goes out by it: asked about before anything else. */
    pays?: {
      to: string | null;
      /** As it leaves: in the account's own currency. Null: can't be read. */
      amounts: { amount: string; currency: string }[] | null;
      from: string[];
    };
    /** As much is posted for about the same day: it can be entered twice. */
    asMuch?: { schemaName: string; name: string; date: string }[];
    /** Money comes in by it. */
    receives?: true;
  })[];
}

/** Issue 383: a document of a batch that its approval doesn't post any more. */
export interface NotPostedView {
  schemaName: string;
  name: string;
  /** Rejected later, in `by`; or it names a draft that is left out, `on`. */
  why: 'overruled' | 'waitsFor';
  by?: string;
  /** As OverruledView's. */
  as?: string;
  undoes?: { schemaName: string; name: string };
  /** Issue 268: `by` withdrew its approval; `who` may approve it, as words. */
  withdrawn?: {
    then: 'wait' | 'change';
    byOwner: boolean;
    who: string;
    /** Waits for a decision, made with the withdrawal. */
    newRequest: string | null;
  };
  on?: string;
}

/** Issues 328, 383: the rejections of a document before this request. */
export interface RejectedBeforeView {
  /** All of them; `last` has the newest five, newest first. */
  count: number;
  /**
   * On a rejected request: the cancel can't be asked for again before this
   * time. Null when it needn't wait. Never a time at which to ask.
   */
  askAgainFrom: string | null;
  last: {
    id: string;
    at: string | null;
    by: string | null;
    byKind: ApproverKind | null;
    /** The approver's reason for rejecting it. */
    reason: string | null;
    /** What the agent had written when it asked. */
    asked: string;
    /** Issue 383: rejected in a batch that held it; `id` is the batch's. */
    batch?: true;
    /**
     * Issue 383: another draft was rejected, by this name, of the same type,
     * party and total.
     */
    as?: string;
    /**
     * Issue 389: the cancel of this document was rejected, and the draft takes
     * it back, or settles it other than with money in an account from before
     * the rejection. Never with `as` or `changed`.
     */
    undoes?: { schemaName: string; name: string };
    /** Issue 383: a draft's changes since; null when that can't be told. */
    changed?: ChangedSinceView | null;
  }[];
}

/** Issue 310: one answer beside a document that is to be approved, or was. */
export interface AnswerBeside {
  number: number;
  person: string;
  /** AskChannel (asking/viewTypes.ts). */
  channel: string;
  /** YYYY-MM-DD, as the agent says. */
  day: string;
  /** Null: the owner keeps it for themselves, and the reader isn't the owner. */
  text: string | null;
  /**
   * The owner matched it to this person's message; it came from an address
   * that isn't approved for them.
   */
  fromOther: boolean;
  /** Approved for them, but the message went to another address. */
  newAddress: boolean;
  files: { fileName: string; mediaType: string; sha256: string }[];
  /** A link or what may be a bank account stands in it. */
  careful: boolean;
  /** The question it answers; `of` its message's questions, from 1. */
  question: { text: string; message: number; nth: number; of: number };
  /** The day the draft was changed on, after the agent last linked it. */
  changedOn: string | null;
  /** It was asked about this one, which was cancelled. */
  about: { schemaName: string; name: string; cancelledOn: string } | null;
  afterPosting: boolean;
  /** Of these: it was here before, and matched only after the posting. */
  matchedLate: boolean;
  /** Its row was changed in the company file, not by Pacioli. */
  changedInFile: boolean;
}
export interface DocumentAnswers {
  schemaName: string;
  name: string;
  answers: AnswerBeside[];
  /** Asked, and nothing tied to it yet. */
  open: { person: string; askedOn: string; confirmed: boolean }[];
  /** From somebody in `open`, and the owner hasn't said where it belongs. */
  unmatched: { number: number; person: string; day: string }[];
}
/** Beside an approval or a batch: only documents somebody was asked about. */
export interface AnswersBeside {
  documents: DocumentAnswers[];
  /** Sent back with the decision: those whose text is here. */
  shown: number[];
  /** For a Delegate or an agent that reads this. */
  words: string;
}

/**
 * Task small75: a mark of the notes that a read had, to send back with an
 * approval (agent-tools/notesShown.ts). `own`: the approval's, or what a batch
 * says of itself, empty without a note; `fields`: the names of the fields it is
 * of, for a reader who shows only some, never compared; `documents`: a batch's
 * documents that have one.
 */
export interface NotesShownView {
  own: string;
  fields?: string[];
  documents?: { schemaName: string; name: string; mark: string }[];
}

/** Task small75: a shipment with its invoice's date, as nobody gave one. */
export interface DatedAsInvoiceView {
  date: string;
  invoice: string;
}

export interface ApprovalView extends RulesView {
  /** Task small75: as the recorded call says (datedAsInvoice.ts); not signed. */
  datedAsInvoice?: DatedAsInvoiceView;
  /** Issue 310: what people answered; never part of what is signed. */
  answersBeside?: AnswersBeside;
  /** Task small75: of the notes below, while it waits for a decision. */
  notesShown?: NotesShownView;
  id: string;
  schemaName: string;
  name: string;
  action: ApprovalAction;
  status: ApprovalStatus;
  /** status, or invalid / posted / lapsed / unused / stale. */
  effectiveStatus: string;
  current: boolean;
  snapshotValid: boolean;
  contentHash: string;
  currentContentHash: string | null;
  documentStatus: string | null;
  requestedBy: string;
  requestReason: string;
  requestKey: string | null;
  requestedAt: string | null;
  draftedBy: string | null;
  /**
   * #95 P2: an agent's request, whom the owner said the agent drafts for
   * (`owner` or a named approver's APC-…); null when unknown or a UI draft.
   */
  draftedFor: string | null;
  /** #95 r94: the name on that sign-in; null for `owner` or none. */
  draftedForName?: string | null;
  /** #87 (Product/UX r168): who pressed in the approval UI (unsigned). */
  askedBy: string | null;
  /** #87: asked for again in the UI after an earlier request. */
  askedAgain: {
    by: string;
    at: string | null;
    draftedBy: string | null;
    earlier: {
      id: string;
      status: string;
      signatureCheck:
        | 'valid'
        | 'invalid'
        | 'earlierKey'
        | 'noKey'
        | 'rulesDropped'
        | 'browserDropped'
        | null;
    };
  } | null;
  /** #87 S3-4: a newer request for the same document and action. */
  askedAgainAs: string | null;
  /** Issues 328, 383: its earlier rejections. Display only, read live. */
  rejectedBefore?: RejectedBeforeView;
  /** Issues 328, 383: a person rejected it before, so one decides it. */
  needsPerson?: true;
  overruled?: OverruledView;
  /** Issue 268: withdrawn by a person, the newest first. */
  withdrawn?: WithdrawnView[];
  /** Issue 268: asked for after a withdrawal. */
  afterWithdrawal?: AfterWithdrawalView[];
  /** Issue 268: others for the same party, the newest five. */
  withdrawnNearby?: WithdrawnNearbyView[];
  /** Issue 268: only for a reader who can withdraw it now. */
  withdraw?: WithdrawOfferView;
  /** Issue 268: each document of it, also where nothing can be withdrawn. */
  withdrawStates?: WithdrawStateView[];
  /** Issue 268: only for a reader who can say it. */
  moneyLater?: MoneyLaterOfferView[];
  selfApproved: boolean;
  decision: DecisionView | null;
  posted: PostedView | null;
  lapsed: LapsedView | null;
  submitRefusals: SubmitRefusalView[];
  /** The content as signed (its shape is the document type's). */
  snapshot: Record<string, unknown>;
  posting: PostingLine[] | null;
  postsDifferently: {
    account: string;
    party: string | null;
    costCenter?: string;
    project?: string;
    donorRestriction?: string;
    approved: string;
    now: string;
  } | null;
  /**
   * Issue 263: the signed rows' debit less credit, only when the server has
   * proved it is a payment's rounding: its exact rows balance. Read each
   * time, unsigned.
   */
  roundedApart?: { difference: string };
  postsToDisabled?: PostsToDisabledView[];
  /**
   * Issue 354: why this waiting or approved request no longer covers its
   * draft, when its contents prove it (staleCause.ts). Read each time.
   */
  staleCause?: StaleCause;
  /** Issue 258: with it, the date printed on the invoice. */
  staleDates?: StaleDates;
  /** Issue 407: with it, whether the sale counts as tax-exempt. */
  staleExemption?: StaleExemption;
  /** Issue 407: with it, the customer's own mark. */
  staleCustomer?: StaleCustomer;
  /** Issue 432: with it, what is left of a foreign invoice. */
  staleLeft?: StaleLeft;
  /** Issue 425: with it, what is still to come of a bill, and why. */
  staleRest?: StaleRest;
  /** Issue 215: why posting would refuse it now. Read each time, unsigned. */
  cantPost?: CantPostView[];
  /**
   * #86 (lead r165): why posting would refuse it though its content and
   * rows are unchanged (a pricing rule, coupon or loyalty program changed,
   * switched off or used up), in the posting check's words. Only on the
   * detail of a current, unposted submit draft, and only when non-empty;
   * the approval is then `stale`.
   */
  pricingDrift?: string[];
  /** #86 S3-5 (Product/UX r168): the same, as facts (pricingApply DriftFact). */
  pricingDriftFacts?: DriftFactView[];
  /**
   * core r125 (#118): a pending or approved year-end close posting would
   * refuse as stale: the code (CLOSING_ENTRY_STALE or
   * CLOSING_PARTNER_SPLIT_STALE) and the refusal's clause, "since it was
   * drafted, …". Details only; absent otherwise. core2 r167: a
   * Vietnamese close adds `facts`, so a vi or pl page words the sentence.
   */
  closingStale?: ClosingStaleView;
  /**
   * task d113 (issue 113 C7): a pending or approved cooperative's income
   * distribution draft posting would refuse (DISTRIBUTION_STALE): its
   * fiscal year, kind, the refusal's English clause and `fact`, to word in
   * vi or pl. The list and the page; absent otherwise. Shown only.
   */
  /** replacedBy (Product/UX d113-2 S3-1): the year's newer draft that
   * matches the books now, and its open approval. */
  distributionStale?: DistributionStale & {
    fiscalYear: string;
    replacedBy?: { entry: string; approvalId: string | null };
  };
  /**
   * core2 r169 (#90 P5; Product/UX words-core2-r169 W1): on a release's
   * page, what it does, read live: the restriction, the amount and date,
   * what's left on that date now (posted entries) and after it, and the
   * other open release drafts naming it (moreThanLeftAfter: together more
   * than is left after this one, so whichever posts last is refused).
   */
  restrictionRelease?: {
    restriction: string;
    amount: string;
    date: string;
    leftNow: string;
    leftAfter: string;
    otherPending: { count: number; amount: string; moreThanLeftAfter: boolean };
  };
  unused: {
    because: 'posted' | 'cancelled' | 'discarded';
    by: string | null;
    message: string;
  } | null;
  postingChecked: boolean;
  imbalance: { debit: string; credit: string; cause: string | null } | null;
  /**
   * #114 round 2 (D): a sales invoice issued as an e-invoice only. `signed`:
   * the block as signed (content shape 6); `moved`: its paths that differ
   * from a save now (the approval is then stale); `status`: the e-invoice's
   * latest record, unsigned and never hashed.
   */
  einvoice?: {
    signed: Record<string, unknown> | null;
    moved: string[];
    status: {
      record: string;
      status: string;
      series: string | null;
      number: string | null;
    } | null;
  };
  /**
   * Issue 233 round 2: a budget's approval: what changes against the budget
   * it revises, the year's totals, how its base and the year stand now.
   */
  budget?: BudgetApprovalFacts;
  /** Issue 403: customs papers as signed, and their entries as they are now. */
  customs?: CustomsApprovalFacts;
  /** Issue 403: the customs papers that name this journal entry. */
  forCustoms?: CustomsOfEntry[];
  /** #53: a confirm approval's order, as signed, with its status now. */
  order?: {
    schemaName: string;
    name: string;
    party: string | null;
    date: string | null;
    currency: string | null;
    exchangeRate: string | null;
    lines: number;
    netTotal: string | null;
    grandTotal: string | null;
    companyTotal: string | null;
    status: string | null;
  };
  overview: Overview;
  /** #70 B: a cancel's document, as signed. */
  cancels?: DocumentFacts & { schemaName: string; name: string };
  /** #70 B: a cancel's replacement as the agent names it; null: none. */
  replacement?: ReplacementView | null;
  /**
   * #101 part 3 (agent r203b2, Product/UX S3-2): a shareholder
   * distribution's checks (wages, proportion, aaa) as at the request, for
   * the owner's card. Display only: not in contentHash, the snapshot, the
   * posting or the signature. Absent on any other approval.
   */
  distributionChecks?: DistributionCheckView[];
  /** #70 B: a payment's invoices (the detail only). */
  settles?: PaymentSettleView[];
  /** Issue 317: a refund not posted yet (the detail only); absent: none. */
  refundChecks?: RefundCheckView[];
  /** #96: an expense claim's receipt lines (the detail only). */
  claimReceipts?: ClaimReceiptsView | null;
  /**
   * Task pr1 (Refs #175): each rate inside the signed tax rows, in their
   * order, only when a row's lines are at different rates
   * (approvalTaxRates.ts). Display only: not in contentHash, the snapshot,
   * the posting or the signature.
   */
  taxRates?: ApprovalTaxRate[];
  /** Issue 133: with a discount after tax, likewise beside what is signed. */
  afterTaxDiscount?: AfterTaxDiscount;
  /**
   * Issue 318: a journal entry's lines in another currency, read from the
   * signed snapshot (foreignLines.ts). Display only, as `taxRates`.
   */
  foreignLines?: ForeignLinesView;
  /** Issue 378: the exchange gain or loss the entry books; never minus. */
  exchangeGain?: string;
  exchangeLoss?: string;
  /** Issue 378: its rate beside the books', while it can still post. */
  rateCheck?: RateCheckView[];
  /** It couldn't be worked out: a person has to check the rate. */
  rateCheckUnavailable?: true;
  /**
   * Issue 201: what a return gives back in loyalty points
   * (approvalPointsBack.ts). Display only beside the signed figures. Absent
   * on any other document.
   */
  pointsBack?: PointsBack;
  /** Issue 197: earned points later sales used (pointsSpent.ts). Display only. */
  pointsSpent?: PointsSpent;
  /**
   * Issue 208: goods a stock document takes out at a cost of 0, as the stock
   * there is worth less than nothing (costsNothing.ts). Display only.
   */
  costsNothing?: CostsNothingRow[];
  /**
   * Issue 326: supplier's bills entered earlier and dated later than this
   * stock draft, and what of them stays in the wrong place. Display only.
   */
  beforeItsBill?: BeforeItsBill[];
  /**
   * Issue 281, a stock document's cancel that can still happen: the later
   * documents that keep a cost that counted it (keepsCost.ts), and what to
   * tell the Human. Display only.
   */
  keepsCost?: KeepsCostRow[];
  /** How many there are, when `keepsCost` is only the first 100. */
  keepsCostCount?: number;
  /** What the costs of all of them are off by. */
  keepsCostOff?: CostsOff;
  keepsCostNote?: string;
  /** Once it is cancelled: when, and the rows are what was said then. */
  keepsCostAt?: string;
  /** Issue 335: a cancelled bill's discount before tax. Display only. */
  discountGoes?: DiscountGoesView;
  /** Issue 345: a cancelled entry's date is taken. Display only. */
  dateGoes?: DateGoesView;
  /** Issue 293: what paying these bills in cash may cost. Display only. */
  cashCost?: CashCostView;
  /** Issue 245: its write-off posts onto cash or a party's account. Display only. */
  writeOffOnto?: WriteOffOntoView;
  /** Issue 420: it pays an invoice in full but for a rounding. Display only. */
  countsAsPaid?: CountsAsPaidView;
  /** Issue 379: an older Pacioli won't open the file once it posts. Display only. */
  opensOnlyIn?: OpensOnlyInView;
  /** Issue 432: Frappe Books recorded a payment on its foreign invoice. Display only. */
  foreignPaidBefore?: ForeignPaidBeforeView;
  /** Issue 420: tax that comes back, or that Pacioli can't tell. */
  heldTaxNotes?: HeldTaxNotesView;
  /** Issue 250: assets that a month's depreciation leaves out. Display only. */
  depreciationLeftOut?: DepreciationLeftOutView;
  /** Issue 438: its month has another payroll, or older rules made it. */
  payrollMonth?: PayrollMonthView;
  /**
   * Issue 221: why the purchase invoice posts to stock and the cost of goods
   * sold (approvalReceiptDiscount.ts). Display only beside the signed
   * posting, which holds those rows.
   */
  receiptDiscount?: ReceiptDiscount;
  /** Issue 404: display only, too (the signed posting holds the rows). */
  averageRest?: AverageRestView[];
  /** Issue 489: it posts another amount than its prices say; display only. */
  returnPrice?: ReturnPriceView[];
  /** Issue 478: dated before a goods return in the books; display only. */
  beforeReturn?: BeforeReturnView[];
  /** Issue 440: what can stay on the cost of goods sold; display only. */
  restStays?: RestStaysView;
  /** The same after goods were used, or made into others. */
  usedStays?: RestStaysView;
  /** On an invoice of a closed order, or its cancel; display only. */
  closedOrder?: ClosedOrderView;
  /**
   * Issue 237: the open control findings naming the document (a possible
   * duplicate bill or payment), read live. Information only: not in
   * contentHash, the snapshot or the signature, never a reason to refuse.
   */
  controlFindings?: ControlFindingView[];
  /** Issue 237: "control findings unavailable: <code>", when unread. */
  controlFindingsUnavailable?: string;
  /**
   * Issue 256: the taxes Pacioli chose on an invoice drafted from a receipt
   * or a shipment, from the recorded call (taxChosen.ts). Not in
   * contentHash, the snapshot or the signature. Absent with none.
   */
  taxChosen?: TaxChosenView[];
  /**
   * Task fa3 (#246): depreciation this draft may book twice, read live
   * (fixedAssetDraftWarnings.ts). Not in contentHash, the snapshot or the
   * signature; never stale, never a refusal. Absent with nothing to say;
   * never beside `fixedAssetWarningsUnavailable`.
   */
  fixedAssetWarnings?: FixedAssetWarningView[];
  /** Task fa3: when the warnings were read (ISO instant). */
  fixedAssetWarningsCheckedAt?: string;
  /** Task fa3: the whole document couldn't be checked (a safe code). */
  fixedAssetWarningsUnavailable?: { code: string };
  /**
   * #120 SG9a part 2: a Singapore sale under review (an open submit) whose
   * SRCA-S lines come to S$10,000 or less excluding GST, in SGD
   * (tools/sgGstF5.ts customerAccountingNotOverThreshold), for the page's
   * attention. Display only: not in contentHash, the snapshot, the posting
   * or the signature. Absent otherwise.
   */
  customerAccountingNotOverThreshold?: { value: string };
  /** Issue 258: 8 % lines dated after that rate ended. Display only. */
  vatCut?: VatCutNoteView;
  /** Lines without tax whose item has one now. Display only. */
  itemTaxNow?: ItemTaxNowView;
  /** Issue 462: maybe fuel, with no VAT after 31/12/2026. Display only. */
  vatNotDeclared?: VatNotDeclaredView;
  /** Issue 264: 10 % lines whose goods left at 8 %. Display only. */
  vatCutLeft?: VatCutLeftView;
  /** Issue 384: a return's amount beside what was charged. Display only. */
  returnNote?: ReturnNoteView;
  /** Issue 287: VAT on 133 this company can't deduct. Display only. */
  vatNotDeducted?: VatNotDeductedView;
  /** Issue 321: a sale's VAT where VAT is paid on revenue. Display only. */
  vatOnDirectSale?: VatOnDirectSaleView;
  /** Issue 319: a bill's lines for costs paid in advance. Display only. */
  prepaidLines?: PrepaidLinesView[];
  /** Issue 319: an invoice's lines for income in advance. Display only. */
  deferredLines?: DeferredLinesView[];
  /** Issue 319: the schedules' months an entry books. Display only. */
  allocationMonths?: AllocationMonthView[];
  /** Issue 319: a return leaves months booked too much. Display only. */
  returnedMonths?: ReturnedMonthsView[];
  /** Issue 340: the other bills of its VAT invoice. Display only. */
  partOfInvoice?: PartOfInvoiceView;
  /** Issue 287: a bill's VAT that is part of its cost. Display only. */
  vatInCost?: VatInCostView;
  /** Issue 330: VAT a sale kept from a cancelled bill. Display only. */
  keptVat?: KeptVatView;
  /** Issue 422: free goods that the bill leaves out. Display only. */
  freeGoods?: FreeGoodsView;
  /** Issue 460: at another price than its goods receipt. Display only. */
  otherPrice?: OtherPriceView;
  /** Issue 474: a bill of the same order has these goods. Display only. */
  orderVat?: OrderVatView;
  /** Issue 298: VAT on a foreign contractor's bill. Display only. */
  contractorVat?: ContractorVatView;
  /** Issue 343: units billed again after a debit note. Display only. */
  billedAgain?: BilledAgainView;
  /** Issue 258: a recurring sale's period billed by hand too. Display only. */
  billedTwice?: BilledTwiceView;
  /** Issue 405: its goods may be invoiced or shipped already. Display only. */
  maybeTwice?: MaybeTwiceView;
  /** Goods of its shipment that aren't on it. Display only. */
  leavesOut?: LeavesOutView;
  /** More than its order has left to invoice. Display only. */
  moreThanLeft?: MoreThanLeftView;
  /** Issue 472: units that a credit or debit note took off. */
  creditedBeforeSent?: CreditedBeforeSentView;
  /** Issue 407: its customer's sales tax exemption now. Display only. */
  exemptionMoved?: ExemptionMovedView;
  /** Issue 407: its lines without their item's usual tax. */
  taxLeftOut?: TaxLeftOutView;
  /** Issue 407: its lines with sales tax, though it is exempt. Display only. */
  exemptTaxed?: ExemptTaxedView;
  /** Issue 364: goods that go back, or went back before this bill. */
  goodsBack?: GoodsBackView;
  /** Issue 382: a foreign contractor's tax on a drafted payment. Display only. */
  fctGoods?: FctGoodsNoteView;
  /** Issue 265: a cooperative's distribution draft. Display only. */
  distributionSplit?: DistributionSplitNoteView;
  /** Issue 265: a sale that counts with a member. Display only. */
  memberAgreement?: MemberAgreementView;
  /**
   * Task vn12 (issue 116): an unposted Opening Entry beside other live ones
   * (openings.ts openingBeside), or with stock received item by item too.
   * Display only: not in contentHash, the snapshot, the posting or the
   * signature. Absent otherwise.
   */
  openingBeside?: OpeningBesideView;
}

/** Issue 384: agent-tools/returnNote.ts ReturnNote. */
export interface ReturnNoteView {
  kind: 'sums' | 'charged';
  schemaName: string;
  invoice: string;
  returns?: string[];
  words: { en: string; vi: string; pl: string };
}

/* Issue 413: notes from Frappe Books with a wrong total (noteTotals.ts). */
export interface NotesInDoubt {
  notes: Pick<
    NoteOnList,
    'schemaName' | 'note' | 'party' | 'state' | 'words' | 'correctedOn'
  >[];
  /** For the agent: what not to do before each is settled. */
  note: string;
}

export type NoteSchema = 'SalesInvoice' | 'PurchaseInvoice';

/** Issue 416: with a balance, the invoices whose payments must be looked at. */
export interface OpenAmountsInDoubt {
  invoices: Pick<
    OpenAmountOnList,
    'schemaName' | 'name' | 'party' | 'state' | 'words'
  >[];
  /** For the agent: what not to do before each is settled. */
  note: string;
}

export interface NoteOnList {
  schemaName: NoteSchema;
  note: string;
  invoice: string;
  party: string;
  date: string;
  currency: string;
  /**
   * mended: put right when the file was opened. toCorrect: its paper is wrong,
   * and so are the books. gaveTooMuch: the books go by a paper that gave more
   * than is right. unproven: its total can't be told. discountsCancel: the note
   * gave too much, and its invoice took too little off.
   */
  state:
    | 'mended'
    | 'toCorrect'
    | 'gaveTooMuch'
    | 'unproven'
    | 'discountsCancel';
  /** What the paper says, and its goods and taxes less its discount. */
  paper: string;
  right: string | null;
  difference: string;
  /** In the company's currency: the balance is off by it, until corrected. */
  balanceOff: string | null;
  /** mended: whether the other side gets more or less than the paper says. */
  change: 'more' | 'less' | 'same' | null;
  /** discountsCancel: what the invoice took too little off. */
  invoiceShort: string | null;
  /** Where the difference stands. */
  account: string | null;
  /** It counts the wrong way round: it raises what is owed. */
  raisesBalance: boolean;
  words: string;
  /** What was given back by the wrong total, and what is still theirs. */
  left: { given: string; right: string; left: string; words: string } | null;
  /** Entries and write-offs that may have been for it already. */
  clearedBefore: { schemaName: string; name: string; date: string }[];
  entry: NoteEntry | null;
  /** Corrected on this day: only for a balance as at an earlier one. */
  correctedOn?: string;
  /** What the owner said of it: only with `answered`. */
  answer?: { answer: string; by: string; reason: string; on: string };
}

/**
 * Issue 416: an invoice from Frappe Books that showed another amount open than
 * was owed (agent-tools/openAmountsList.ts). Amounts in the company's currency.
 */
export interface OpenAmountOnList {
  schemaName: NoteSchema;
  name: string;
  party: string;
  date: string;
  currency: string;
  /**
   * putRight: the open amount was changed when the file was opened, and nothing
   * is asked. paidTooLittle: it showed 0, or was paid down to 0, and something
   * is owed. paidTooMuch: more was paid than it asks for. unclear: named only.
   */
  state: 'putRight' | 'paidTooLittle' | 'paidTooMuch' | 'unclear';
  /** What Frappe Books showed as open, and what is open now. */
  shown: string;
  open: string;
  /** By how much it was paid too much. */
  over: string | null;
  /** unclear: what its total and its payments, notes and entries leave. */
  owed: string | null;
  /** The question: did `recorded` come in or go out, or `other`? */
  asks: { payment: string; recorded: string; other: string } | null;
  /**
   * The payment asked about was posted in Pacioli, while the invoice still
   * showed the amount of Frappe Books.
   */
  postedHere?: boolean;
  /** unclear, but only until the next start, which puts it right. */
  atNextStart?: boolean;
  /** What settled it, newest last: look at each before you answer. */
  settledBy: {
    schemaName: string;
    name: string;
    date: string;
    amount: string;
  }[];
  /** Payments not posted yet, at another amount than is open now. */
  waiting: { schemaName: string; name: string; amount: string }[];
  /**
   * A payment or an entry not posted yet, for exactly the open amount, that
   * fits what the owner said, or brings the money where nothing was said: once
   * it is posted the invoice is settled, so nothing is asked. Absent without.
   */
  settling?: { schemaName: string; name: string; amount: string }[];
  /**
   * The other drafts for exactly the open amount. `rejected`; `answer`: it does
   * the opposite of what the owner said; `writeOff`: it lets the rest go, and
   * the owner hasn't said so; `second`: one too many. Absent without one.
   */
  otherDrafts?: {
    schemaName: string;
    name: string;
    amount: string;
    why: 'rejected' | 'answer' | 'writeOff' | 'second';
  }[];
  /** What the party has on account, and the entry for exactly the open amount. */
  onAccount: {
    amount: string;
    entry: { name: string; date: string } | null;
  } | null;
  /** Entries of the open amount on its account that name nobody. */
  withoutParty: { name: string; date: string; account: string }[];
  /** What is left to do after the owner's answer. */
  toDo: string | null;
  words: string;
  /** What the owner said of it: only with `answered`. */
  answer?: { answer: string; by: string; reason: string; on: string };
}

export interface NoteEntry {
  tool: 'create_draft_journal_entry';
  input: {
    date: string;
    userRemark: string;
    links: { schemaName: NoteSchema; name: string }[];
    lines: {
      account: string;
      party?: string;
      debit?: string;
      credit?: string;
    }[];
  };
  note: string;
}

/** Issue 384: list_changed_invoices (tools/changedInvoices.ts). */
export interface ChangedInvoicesView {
  count: number;
  canPutBack: number;
  invoices: {
    schemaName: string;
    name: string;
    date: string;
    party: string;
    lines: {
      at: number;
      item: string;
      field: string;
      approved: string | null;
      now: string | null;
    }[];
    canPutBack: boolean;
    why?:
      | 'noApproval'
      | 'notGenuine'
      | 'keyReplaced'
      | 'passkeysDamaged'
      | 'otherAmounts'
      | 'discountUnclear'
      | 'tillOpen';
    notes: string[];
    vatMonth?: string;
  }[];
}

/** Issue 264: agent-tools/vatCutLeft.ts VatCutLeft. */
export interface VatCutLeftView {
  invoiceDate: string;
  through: string;
  basis: string;
  issued: boolean;
  lines: {
    line: number;
    item: string;
    tax: string;
    day: string;
    of: 'shipment' | 'stated';
    part: boolean;
    quantity?: number;
    sign:
      | { of: 'order'; order: string }
      | { of: 'quote'; quote: string }
      | { of: 'item'; moved: { on: string; to: string | null } | null }
      | { of: 'sale'; invoice: string; day: string };
    words: { en: string; vi: string; pl: string };
  }[];
  message: string;
}

/**
 * Issue 265: a cooperative's income distribution whose split between members
 * and others an accountant must check first (approvals.ts
 * distributionSplitNote). Never signed, never a refusal.
 */
export interface DistributionSplitNoteView {
  fiscalYear: string;
  note: string;
  /** Posting would refuse it, so the note says why; absent otherwise. */
  outOfDate?: true;
  /** The owner stated that the year's income can't be separated. */
  notSeparable?: true;
}

/**
 * Issue 265: the written agreement a sale with a cooperative's member counts
 * under, on the sale's day; null: none is recorded for that day. A credit
 * note has the sale it takes back (`original`), and that sale's day.
 * `income`: a journal entry's income for members, by the same rule;
 * `nobody`: the entry names no member (`party` is empty); `several`: it is
 * with several parties, not all members under an agreement (`party` lists
 * them). For both the year waits until the owner says.
 */
export interface MemberAgreementView {
  party: string;
  date: string;
  original?: string;
  income?: 'party' | 'nobody' | 'several';
  /** The fiscal year for which the owner said nothing is in writing. */
  nothingIn?: string;
  agreement: { began: string; ended: string | null } | null;
}

/** Issue 287: agent-tools/vatNotDeducted.ts VatNotDeductedNote. */
export interface VatNotDeductedView {
  who: 'micro' | 'household' | 'landlord' | 'direct';
  /** The micro-enterprise's tax group on the day, else null. */
  group: number | null;
  /** The income tax is on profit, so it comes out too high. */
  incomeTax: boolean;
  /** The entry's date. */
  date: string;
  /** What the entry puts on 133, in the company's currency. */
  amount: string;
  /** The recurring template it was drafted from. */
  template: string | null;
  /** The agent's words. */
  message: string;
}

/** Issue 321: agent-tools/vatOnDirectSale.ts VatOnDirectSaleNote. */
export interface VatOnDirectSaleView {
  who: 'micro' | 'household' | 'landlord' | 'direct';
  /** The micro-enterprise's tax group on the day, else null. */
  group: number | null;
  /** The day whose rule applies. */
  date: string;
  /** The VAT it books on 3331, in the company's currency. */
  amount: string;
  /** The number of the VAT invoice the customer has already. */
  issued: string | null;
  /** The till session it was sold in. */
  till: string | null;
  /** The recurring template it was drafted from. */
  template: string | null;
  /** What the customer pays, in the invoice's currency. */
  total: string;
  lines: { line: number; item: string; tax: string; fullRate: string }[];
  items: {
    item: string;
    tax: string;
    group: string | null;
    rate: string | null;
    fullRate: string | null;
    priceLists: string[];
    pricingRules: string[];
  }[];
  /** The agent's words, and what it does. */
  message: string;
  steps: string[];
}

/** Issue 287: agent-tools/vatInCost.ts VatInCostNote. */
export interface VatInCostView {
  who: 'micro' | 'household' | 'landlord' | 'direct';
  group: number | null;
  incomeTax: boolean;
  /** The day whose rule applies: the bill's own invoice date, else its date. */
  date: string;
  /** The bill's VAT, all of it in the cost. */
  amount: string;
  /** Issue 351: what of it the company pays to the tax office itself. */
  selfOwed: string | null;
  /** Goods that would leave something on 3389, each with its way out. */
  left: {
    item: string;
    kind:
      | 'price'
      | 'priceAgain'
      | 'pricesAssumed'
      | 'pricesOther'
      | 'notTied'
      | 'billed'
      | 'noted'
      | 'cameIn'
      | 'toCome'
      | 'notReceived';
    /**
     * `noted`: units a debit note took off (issue 343). `toCome`: units that
     * the bill's receipt doesn't have (issue 421).
     */
    units?: number;
    /** `pricesOther`: bills posted before this one (issue 355). */
    bills?: string[];
    receipts: string[];
    /** Several receipts fit, and not all of them brought the goods. */
    check: boolean;
    /** What would stay, signed; null when several receipts are behind it. */
    amount: string | null;
    /** Issue 434: the bill's currency, where it isn't the company's. */
    byRate?: string;
  }[];
  /** VAT on goods that left in an earlier financial year. */
  earlierYear: string | null;
  /** The agent's words. */
  message: string;
}

/** Issue 319: agent-tools/prepaidLine.ts, one for each such account. */
export interface PrepaidLinesView {
  account: string;
  /** The bill's lines on it, from 1. */
  lines: number[];
  /** What they put there before VAT, in the bill's currency. */
  amount: string;
  currency: string;
  words: { en: string; vi: string; pl: string };
}

/** Issue 319: agent-tools/deferredLine.ts, one for each such account. */
export interface DeferredLinesView extends PrepaidLinesView {
  /** Vietnam: what the customer hasn't paid of it, as of now. */
  unpaid?: { amount: string; words: PrepaidLinesView['words'] };
  /** Vietnam: tax goes by revenue on the invoice's day, as of now. */
  taxOnRevenue?: PrepaidLinesView['words'];
}

/** Issue 319: agent-tools/allocationMonth.ts, one for each schedule. */
export interface AllocationMonthView {
  schedule: string;
  /** What this entry books for it. */
  amount: string;
  source: { schemaName: string; name: string } | null;
  words: { en: string; vi: string; pl: string };
  /** Its source's schedules spread more than the source has. */
  above?: true;
  /** What belongs to a closed earlier financial year. */
  earlierYear?: { en: string; vi: string; pl: string };
  /** Vietnam, income: tax goes by revenue, or does since (deferredTax.ts). */
  taxOnRevenue?: { en: string; vi: string; pl: string }[];
  /** The approval that posted the source; `requestReason` as it was given. */
  sourceApproval?: {
    approverId: string | null;
    decidedAt: string | null;
    requestReason: string;
    /** The person who drafted it; null for an agent's request. */
    draftedBy: string | null;
  };
}

/** Issue 319: agent-tools/returnedMonths.ts, one for each schedule. */
export interface ReturnedMonthsView {
  schedule: string;
  /** The invoice or bill that was, or is to be, returned. */
  source: { schemaName: string; name: string };
  /** At Month end: the returns, which have posted. */
  returns?: string[];
  /** On an approval: the linked entry it spreads (linkedSchedules.ts). */
  entry?: string;
  words: { en: string; vi: string; pl: string };
  /** With `entry`: what to do before the return is approved, and by whom. */
  first?: {
    by: 'agent' | 'accountant';
    words: { en: string; vi: string; pl: string };
  };
}

/** Issue 340: agent-tools/partOfInvoice.ts, on a part of a VAT invoice. */
export interface PartOfInvoiceView {
  party: string;
  series: string;
  number: string;
  /** All its bills, this one too. */
  parts: string[];
  /** What they come to, with VAT; null when they aren't in one currency. */
  together: string | null;
  currency: string;
  /** Issue 465: the one of them without a goods receipt. */
  rest?: string;
  /** Its stock items that haven't come in, on that bill's own approval. */
  toCome?: { item: string; units: number }[];
  /** The account that has their amount until they come in. */
  waitsOn?: string;
  /** For the agent. */
  message: string;
}

/** Issue 335: agent-tools/discountGoes.ts, on the cancel of a bill. */
export interface DiscountGoesView {
  bill: string;
  /**
   * Absent: no tool enters such a discount. `more`: the bill has more goods
   * than its receipt; `refused`: another rule on discounts and receipts.
   */
  why?: 'more' | 'refused';
  /** What the agent is told; the page has the owner's words. */
  note: string;
}

/** Issue 345: agent-tools/dateGoes.ts, on the cancel of a journal entry. */
export interface DateGoesView {
  entry: string;
  date: string;
  /** Its accounts in another currency with entries of a later day. */
  accounts: { account: string; latest: string }[];
  /** The entry the agent named to replace it, unless gone or cancelled. */
  replacement: string | null;
  /** What the agent is told; the page has the owner's words. */
  note: string;
}

/** Issue 293: agent-tools/notByBank.ts. Money in whole đồng. */
export type NotByBankReason =
  | 'paidInCash'
  | 'pastDue'
  /** Not due yet, or due today: named before its VAT is lost. */
  | 'dueSoon'
  | 'paidByBankLater'
  /** To check: which period, or whether it was paid by bank, isn't known. */
  | 'noDueDate'
  | 'otherAccount'
  | 'writtenOff'
  | 'paymentNamesNoBill'
  | 'debitNote'
  /** A debit note takes off VAT that came off already, and why it had. */
  | 'offTwicePastDue'
  | 'offTwiceCash'
  | 'olderRule'
  /** A household's, from before 5 March 2026. */
  | 'householdRule';

export interface NotByBankRow {
  bill: string;
  party: string;
  taxId: string | null;
  invoiceNumber: string | null;
  /** The VAT invoice's date, else the bill's. */
  day: string;
  dueDate: string | null;
  /** With VAT, less its debit notes. */
  total: string;
  /** The part in question, with VAT. */
  amount: string;
  /** On a VAT return: the part's VAT. */
  vat?: string;
  /** Beside the costs: the part as it is in them. */
  cost?: string;
  reason: NotByBankReason;
  /** The payment's day, the due date, or the bill's day. */
  on: string;
  paidBy: { schemaName: string; name: string }[];
  /** The payment's method, when it says otherwise than its account. */
  method?: string;
  /** The account that doesn't say whether it was cash or bank. */
  account?: string;
  /** The entry pays partly in cash, so it takes no answer as it is. */
  withCash?: true;
  /**
   * Issue 298: the supplier is a foreign contractor in use now, but wasn't
   * when the return of this period was due, which deducted the bill's VAT.
   */
  deductedIn?: string;
  /** Paid by bank by this day, the part keeps its VAT. */
  payBy?: string;
  /** The supplier was paid for no bill: it may have been for this one. */
  maybePaid?: true;
  /** Drafts, and payments dated later, that pay the bill, and from what. */
  drafts?: {
    schemaName: string;
    name: string;
    kind: 'cash' | 'bank' | 'unknown';
    /** Đồng of this bill it pays. */
    amount: string;
    date: string;
    /** Less than is open. */
    part?: true;
    /** Dated after `payBy`. */
    late?: true;
    /** Posted already, with a date after today. */
    posted?: true;
  }[];
  /** Bank payments entered already pay all that is open, in time. */
  drafted?: true;
}

export interface NotByBankView {
  from: string;
  to: string;
  /** May not be deductible. */
  off: { rows: NotByBankRow[]; total: string };
  /** VAT that can be deducted again. */
  back: { rows: NotByBankRow[]; total: string };
  /** Never added up. */
  toCheck: NotByBankRow[];
  /**
   * Only in the running period, with one: what a bank payment still saves.
   * First the bills past due in it (`late`), then those not due yet (`soon`).
   * One that may be paid already is in `rows`, not in the figures.
   */
  inTime?: {
    rows: NotByBankRow[];
    late: number;
    soon: number;
    total: string;
    /** The first day to pay by; null when all may be paid already. */
    payBy: string | null;
  };
  /** Cash to a supplier of such a purchase, for no bill; absent with none. */
  namesNoBill?: {
    party: string;
    amount: string;
    /** The last of them. */
    on: string;
    paidBy: { schemaName: string; name: string }[];
    /** Of an account that doesn't say cash or bank, such as 113. */
    unclear?: true;
  }[];
  /**
   * Bills that go by an answer of a person or a Delegate, absent with none:
   * the due date by contract, how a payment was made, or cash (`restInCash`)
   * that is on no list because `settled` were set off or paid by a third party
   * and less than the limit was left. Wherever an answer changes a list; the
   * one that allows cash stands right before it.
   */
  answered?: {
    bill: string;
    party: string;
    invoiceNumber: string | null;
    day: string;
    total: string;
    about: 'dueDate' | 'payment' | 'restInCash';
    answer:
      | 'agreed'
      | 'noneAgreed'
      | 'setOffGoods'
      | 'setOffDebt'
      | 'thirdParty'
      | 'employee'
      | 'bank'
      | 'cash';
    /** With `agreed`. */
    dueDate?: string;
    /** The day a payment counts from, where it isn't its own. */
    countsFrom?: string;
    papers?: string;
    payment?: { schemaName: string; name: string };
    /** Đồng of the bill that the payment pays. */
    amount?: string;
    /** With `restInCash`: the day of the cash, and the bills settled. */
    paidOn?: string;
    settled?: string[];
    by: string;
    kind: 'human' | 'delegate';
    at: string | null;
  }[];
  /** Nothing was read: the books aren't in đồng. */
  unread?: 'currency';
  note: string;
}

/** For Home: `inTime` of the running VAT period, by the saved frequency. */
export interface PayByBankView {
  /** As get_vat_return takes it. */
  period: string;
  late: number;
  soon: number;
  total: string;
  /** The next day to pay by. */
  payBy: string;
  /** Of these bills, those a draft pays by bank already. */
  drafted: number;
}

/** Issue 245: a payment's write-off on an account that isn't a cost or income. */
export interface WriteOffOntoView {
  account: string;
  /** `cash`: a cash or bank account. */
  kind: 'cash' | 'receivable' | 'payable';
  amount: string;
  /** The account would show too much by `amount`; false: too little. */
  tooHigh: boolean;
  /** For the agent. */
  note: string;
}

/** Issue 420: a settlement of invoices whose tax waited for the payment. */
export interface HeldTaxNotesView {
  /** Tax it moves back, as earlier payments moved too much, for `invoices`. */
  back: { amount: string; from: string; to: string }[];
  invoices: { schemaName: string; name: string }[];
  date: string;
  /** How much still waits isn't known: `payments` settled several together. */
  unknown: { schemaName: string; name: string; payments: string[] }[];
  /** For the agent. */
  note: string;
}

/** Issue 432: foreign invoices with a payment that Frappe Books recorded. */
export interface ForeignPaidBeforeView {
  /** The entry pays more than about what is left, in `currency`. */
  tooMuch: {
    schemaName: string;
    name: string;
    currency: string;
    payments: string[];
    left: string;
    more: string;
    /** For the agent. */
    note: string;
  }[];
  /** It pays the last of an invoice: the exchange line is only a rounding. */
  rounding?: {
    schemaName: string;
    name: string;
    currency: string;
    payments: string[];
    /** In the company's currency; below 0 a loss. */
    amount: string;
    /** The smallest amount in `currency`: it is less than this. */
    unit: string;
    note: string;
  }[];
  /** Year-end rates have no line for these: a payment is dated after them. */
  leftOut: {
    schemaName: string;
    name: string;
    party: string;
    currency: string;
    /** The payments after the day of the rates; none for `atOne`. */
    payments: string[];
    /** Posted at a rate of 1. */
    atOne?: true;
    /** For `atOne`: what rates posted before booked on it; a gain positive. */
    booked?: { dates: string[]; gain: string };
    /** About what is owed on that day, in `currency`. */
    owed: string;
    bookValue: string;
    note: string;
  }[];
  /** Year-end rates have a line for these for the first time. */
  first?: {
    schemaName: string;
    name: string;
    party: string;
    currency: string;
    payments: string[];
    /** `payments` were cancelled, so all of it is open. */
    cancelled?: true;
    /** About what is owed in `currency`; 0 when paid. */
    owed: string;
    /** What the line books: a gain positive. */
    gain?: string;
    /** With `earlier`: what is right in all. */
    right?: string;
    /** With `right`: the day of these rates. */
    on?: string;
    /** What rates posted before booked, taking all of it for open. */
    earlier?: {
      dates: string[];
      gain: string;
      counted: string;
      paid: 'before' | 'after' | 'mixed';
      /** Fiscal years, when those rates are in an earlier one. */
      years?: { booked: string; now: string };
    };
    note: string;
  }[];
  /** With `first`: entries that can be such a line, booked by hand. */
  byHand?: {
    entries: {
      name: string;
      date: string;
      when: 'before' | 'sameDay';
      takenBackBy?: { name: string; date: string };
      /** Money and loans it has lines on: those stay when it is taken back. */
      alsoOn?: string[];
      invoices: { schemaName: string; name: string }[];
    }[];
    note: string;
  };
}

/** Issue 379: the oldest Pacioli that opens the file once this posts. */
export interface OpensOnlyInView {
  needs: string;
  /** For the agent. */
  note: string;
}

/** Issue 420: invoices that the nearest whole amount pays in full. */
export interface CountsAsPaidView {
  invoices: string[];
  /** The rounding difference, and the account that it goes to. */
  amount: string;
  account: string;
  /** More was paid than is open; false: less. */
  more: boolean;
  /**
   * Tax that an entry without any money moves too, on `date`; `back`: earlier
   * payments moved too much of it.
   */
  tax: { amount: string; from: string; to: string; back: boolean }[];
  date: string;
  /** It moves tax, and the last payment was in an earlier month. */
  earlierMonth: boolean;
  /**
   * A payment: once posted, only this Pacioli or a later one opens the file.
   * Null for an entry, and where the file needs that already.
   */
  needs: string | null;
  /** For the agent. */
  note: string;
}

/** Issue 445: totals in VND; null: it would be one person's amount. */
export interface PaidEarlierTotals {
  people: number;
  paid: string | null;
  taxWithheld: string | null;
}

/** Issue 438: what to know of a payroll draft's month. Display only. */
export interface PayrollMonthView {
  /** YYYY-MM. */
  month: string;
  /** The month's other payroll entries; Draft: also approved, not posted. */
  already: {
    name: string;
    status: 'Posted' | 'Draft';
    /** How many of this draft's people are in it; null: not known. */
    people: number | null;
  }[];
  /**
   * Payrolls paid in the same calendar month, whatever their period, with
   * some of the same people: together they withhold too little income tax.
   */
  together?: {
    /** The month of payment, YYYY-MM. */
    month: string;
    people: number;
    /** VND; null: it would be one person's amount. */
    missing: string | null;
    /** None is posted and all are for the draft's period. */
    isOneRunPossible: boolean;
    entries: { name: string; status: 'Posted' | 'Draft' }[];
  };
  /**
   * Payrolls that may have been paid in one month with this one, and would then
   * have too little tax: a question, as a day of payment is missing.
   */
  dayMissing?: {
    /** The month in question, YYYY-MM. */
    month: string;
    /** The other payrolls. */
    entries: string[];
    /** Those without a day, this draft too. */
    without: string[];
    /** This draft has none. */
    isOwn: boolean;
  }[];
  /** What the agent gave as paid earlier in the month; it decides the tax. */
  told?: PaidEarlierTotals & {
    month: string;
    /** For how many Pacioli has no other payroll to compare with. */
    unknown: number;
    /** With other dependants or tax residence than in Pacioli's payroll. */
    otherPerson: number;
    /** For whom Pacioli's own payrolls have something else. */
    differs?: { told: PaidEarlierTotals; inPacioli: PaidEarlierTotals };
  };
  /** Drafted by rules that had ended: what it has too little and too much. */
  older?: {
    employeeInsurance: string;
    employerInsurance: string;
    tradeUnionFee: string;
    taxTooMuch: string;
  };
  /** For the agent. */
  note: string;
}

/** Issue 250: assets that need depreciation in the draft's month. */
export interface DepreciationLeftOutView {
  /** YYYY-MM, and its last day, the draft's date. */
  month: string;
  date: string;
  /** The first 100. */
  assets: {
    asset: string;
    name: string;
    /**
     * `missing`: due and in no entry; `soldLater`: that, and its disposal
     * after the month is posted; `disposalDrafted`: its disposal is a draft
     * dated in the month or before; `heldLater`: entries dated later have it;
     * `draftedLater`: the same, and all of them are drafts.
     */
    kind:
      | 'missing'
      | 'soldLater'
      | 'disposalDrafted'
      | 'draftedLater'
      | 'heldLater';
    /** Due to `date`; null with `disposalDrafted`. */
    amount: string | null;
    disposal?: { entry: string; date: string };
    /** The first five entries dated later. */
    entries?: string[];
    /** All of those are in the next fiscal year. */
    nextYear?: boolean;
  }[];
  count: number;
  /** For the agent. */
  note: string;
}

export interface CashCostView {
  bills: {
    bill: string;
    party: string;
    day: string;
    invoiceNumber: string | null;
    total: string;
    /** Paid in cash by this document. */
    amount: string;
    vat: string | null;
    cost: string | null;
    /** The supplier's other bills of that day, counted with it. */
    sameDay: string[];
    check?: 'debitNote' | 'olderRule' | 'householdRule';
  }[];
  /** Of the bills not to check; null for none. */
  vat: string | null;
  cost: string | null;
  household: boolean;
  /** Part of a bill was paid in cash before. */
  paidBefore: boolean;
  /** What the agent is told; the page has the owner's words. */
  note: string;
}

/** Issue 382: agent-tools/fct/fctDraftNote.ts. Display only. */
export type FctGoodsNoteView = {
  party: string;
  /** The purchase invoice it pays. */
  bill: string;
  /** The tax this draft withholds, in the company's currency. */
  drafted: string;
  /** The agent's words. */
  message: string;
} & (
  | {
      /** One drafted now would withhold `now`. */
      kind: 'changed';
      now: string;
    }
  | {
      /** Nobody has answered; with a yes the tax is `less` lower. */
      kind: 'ask';
      less: string;
    }
  | {
      /** A yes, and no line of the bill is marked as imported goods. */
      kind: 'unticked';
    }
);

/** Issue 364: agent-tools/goodsBackNote.ts. Display only. */
/**
 * Issue 380: after a goods return entered once others of the goods were sold.
 * `stock`: a value where none of them are; `account`: on goods received, not
 * yet invoiced, above 0 on its debit side; `untilSold`: at most, in the stock.
 */
export interface StaysView {
  kind: 'stock' | 'account' | 'untilSold';
  amount: string;
  item?: string;
  location?: string;
  words: { en: string; vi: string; pl: string };
}

export interface GoodsBackView {
  /**
   * A goods return, a bill for goods of which some went back, or a debit note
   * when goods at another price did, that no bill was for (issue 379), or that
   * one was for and no debit note yet (issue 452); or a posted goods return
   * whose cancel is asked for (issue 380).
   */
  kind: 'return' | 'bill' | 'note' | 'cancel';
  source: { schemaName: string; name: string };
  goods: {
    item: string;
    batch?: string;
    /** `return`: the line of the receipt or shipment. */
    line?: string;
    location?: string;
    rate?: string;
    came?: number;
    goes?: number;
    /** Not on a return after this one. */
    notReturned?: number;
    /** `bill`: went back without a note, and how many of them it has. */
    back?: number;
    included?: number;
  }[];
  /** `bill`: the returns it is about. */
  returns: { name: string; date: string }[];
  /** `note`: those of `returns` that aren't posted yet. */
  drafts?: string[];
  /** `note`: those of `returns` whose goods a bill was for (issue 452). */
  billed?: string[];
  /** `note`: took the same goods after those returns; the words name them. */
  since?: { schemaName: string; name: string }[];
  /** With `since`: how to put it right, one after the other. */
  steps?: { en: string; vi: string; pl: string }[];
  /** `bill`, posted: what of it isn't to be paid, VAT included. */
  notOwed?: string;
  words?: { en: string; vi: string; pl: string };
  /**
   * To stand above the decision: a `bill` that has goods that went back, or
   * the question whether a debit note is for the same goods (issue 379).
   */
  above?: { en: string; vi: string; pl: string };
  /** Issue 425: the bill that the words name, on another document. */
  bill?: string;
  /** `return`, posted: `notReturned` as it was after it (finding AR). */
  isPosted?: boolean;
  /** `return`: the day the goods really left, before its date. */
  wentBackOn?: string;
  /** Issue 380: `return`: what stays off after it, each in words. */
  stays?: StaysView[];
  /** Issue 426: `return`: no paper says which place's goods they were. */
  unsure?: { en: string; vi: string; pl: string };
  /** Issue 379: `return`: a debit note for goods at another price waits. */
  waiting?: { notes: string[]; words: { en: string; vi: string; pl: string } };
}

/** Issue 364: what went back of a receipt or shipment, by line. */
export interface ReturnedView {
  lines: {
    line: string;
    item: string;
    batch?: string;
    location: string;
    rate: string;
    came: number;
    /** On posted returns: a draft has taken nothing back yet. */
    back: number;
    notReturned: number;
  }[];
  returns: {
    schemaName: string;
    name: string;
    date: string;
    status: 'Draft' | 'Posted';
  }[];
  /** Bills that still have goods that went back. */
  toCorrect?: { name: string; words: { en: string; vi: string; pl: string } }[];
}

/** Issue 343: agent-tools/billedAgainNote.ts, on a bill after a debit note. */
export interface BilledAgainView {
  receipt: string;
  units: { item: string; quantity: number }[];
  /** Issue 364: of the goods no bill is for now, those never on one. */
  neverBilled?: { item: string; quantity: number }[];
  /** The debit notes that took these units off, the oldest first. */
  notes: string[];
  /** Bills after such a note, before this one. */
  before: string[];
  words: { en: string; vi: string; pl: string };
}

/** Issue 405: agent-tools/maybeTwice.ts, on a draft made from a shipment or
 * an invoice: `documents` are of the draft's own type, posted. */
export interface MaybeTwiceView {
  /** Also on an order's own invoice or bill: looseInvoices.ts.
   * `PurchaseReceipt`: issue 460, maybeReceived.ts. */
  of: 'SalesInvoice' | 'Shipment' | 'PurchaseInvoice' | 'PurchaseReceipt';
  count: number;
  /** At most five, the nearest to the source's day first. */
  documents: {
    name: string;
    date: string;
    items: string[];
    words: { en: string; vi: string; pl: string };
    /** The words without what to do, for a batch, which is decided whole. */
    fact: { en: string; vi: string; pl: string };
  }[];
  /** Those after the five. */
  others?: { name: string; date: string }[];
}

/** Issue 472: agent-tools/creditedBeforeSent.ts, on a draft shipment or goods
 * receipt: units that a credit or debit note took off. A question. */
export interface CreditedBeforeSentView {
  of: 'Shipment' | 'PurchaseReceipt';
  goods: {
    item: string;
    /** On the draft, in the stock unit. */
    units: number;
    credited: number;
    /** What belongs on the draft if the notes were for goods. */
    rest: number;
    notes: string[];
    /** Issue 474: that brought credited ones back already, where some did. */
    returns?: string[];
    words: { en: string; vi: string; pl: string };
    /** The words without what to do, for a batch, which is decided whole. */
    fact: { en: string; vi: string; pl: string };
  }[];
}

/** agent-tools/leavesOut.ts, on a draft invoice made from a shipment: what is
 * left to invoice of it and isn't on the draft. */
export interface LeavesOutView {
  shipment: string;
  /** In the stock unit. */
  goods: { item: string; batch?: string; rest: number; shipped: number }[];
  fact: { en: string; vi: string; pl: string };
  todo: { en: string; vi: string; pl: string };
}

/** agent-tools/moreThanLeft.ts, on a draft invoice made from a shipment: units
 * beyond what the whole order has left to invoice. */
export interface MoreThanLeftView {
  order: string;
  /**
   * In the stock unit. `notes`: only if these credit notes were for a price;
   * `undoing`: only if these didn't take off units invoiced too many.
   */
  goods: {
    item: string;
    units: number;
    left: number;
    notes?: string[];
    undoing?: string[];
  }[];
  /** All of those, for the links. */
  notes: string[];
  fact: { en: string; vi: string; pl: string };
  todo: { en: string; vi: string; pl: string };
}

/** Issue 258: agent-tools/billedTwice.ts, on a draft sale. */
export interface BilledTwiceView {
  /** This draft is the recurring sale; else it was entered by hand. */
  recurring: boolean;
  /** The other sales that have some of its items for the same period. */
  others: {
    name: string;
    date: string;
    posted: boolean;
    period: string;
    items: string[];
  }[];
  words: { en: string; vi: string; pl: string };
  /** What the owner does if it is so; in a batch, for the whole batch. */
  todo: { en: string; vi: string; pl: string };
  /** On a draft: the requests it is in, named in `todo`. */
  requests?: string[];
}

/** Issue 298: agent-tools/contractorVatNote.ts, on a contractor's bill. */
export interface ContractorVatView {
  party: string;
  /** No VAT is withheld for them: they may give a VAT invoice of their own. */
  mayCharge: boolean;
  /** On a debit note, which keeps the taxes of its bill. */
  isReturn: boolean;
  /** The bill has these of a Vietnamese VAT invoice, yet VAT is withheld. */
  vatInvoice?: { series: string; number: string };
  /** The lines with a VAT template, from 1. */
  lines: { line: number; tax: string }[];
  words: { en: string; vi: string; pl: string };
}

/** Issue 330: agent-tools/keptVatNote.ts, on the bill entered again. */
export interface KeptVatView {
  /** The cancelled bills, and the documents that kept their VAT. */
  bills: string[];
  documents: { schemaName: string; name: string }[];
  /** What this bill puts back on the goods in stock; null for nothing. */
  amount: string | null;
  /** For some goods it can't be told: posted as for any other bill. */
  unknown: boolean;
  words: { en: string; vi: string; pl: string };
}

/** Issue 422: agent-tools/freeGoodsNote.ts. */
export interface FreeGoodsView {
  /** The goods receipts that have the free units. */
  documents: { schemaName: string; name: string }[];
  goods: {
    item: string;
    receipt: string;
    /** Units that came free and are on no bill. */
    free: number;
    /** What the receipt of the rest is short of. */
    units: number;
    /** What one costs on the bill, and all of them; null at several prices. */
    each: string | null;
    amount: string | null;
  }[];
  words: { en: string; vi: string; pl: string };
  /** For the agent. */
  next: string;
}

/** Issue 425: Month end's `backBeforeBill` (agent-tools/backBeforeBill.ts). */
export interface BackBeforeLeft {
  count: number;
  bills: {
    bill: string;
    party: string;
    date: string;
    receipt: string;
    /**
     * `untold`: the goods can be on the bill or not. `short`: they aren't, and
     * the receipt for the rest has `units` too few. `many`: too many.
     */
    kind: 'untold' | 'short' | 'many';
    item: string;
    units: number;
    documents: { schemaName: string; name: string }[];
    words: { en: string; vi: string; pl: string };
  }[];
}

/** Issue 460: agent-tools/otherPriceNote.ts, on a bill's draft. */
export interface OtherPriceView {
  /** Goods received, not yet invoiced. */
  account: string;
  /**
   * Issue 434: the bill was typed by itself, and may be for these goods
   * (agent-tools/typedBillPrice.ts): a question, not a fact.
   */
  isTyped?: true;
  /**
   * What would stay there: above 0 on its credit side. Null, as are the prices
   * and amounts below, where a typed bill can be for other goods as well.
   */
  amount: string | null;
  goods: {
    item: string;
    receipts: string[];
    units: number;
    receiptRate: string | null;
    billRate: string | null;
    amount: string | null;
  }[];
  /** All goods receipts that a typed bill can be for, where more than shown. */
  candidates?: string[];
  /** A paragraph on each line. */
  words: { en: string; vi: string; pl: string };
  /** What the agent does with it. */
  next: string;
}

/** Issue 474: agent-tools/orderVatNote.ts, on a goods receipt's draft. */
export interface OrderVatView {
  /** Goods received, not yet invoiced. */
  account: string;
  goods: {
    item: string;
    bill: string;
    /** Of this goods receipt's, those that the bill has. */
    units: number;
    /** The VAT that would stay; null for a bill in another currency. */
    amount: string | null;
    /**
     * `receive`: from that bill. `rebill`: one from each goods receipt. `ask`:
     * the accountant, as that bill can't be cancelled.
     */
    way: 'receive' | 'rebill' | 'ask';
  }[];
  /** A paragraph on each line. */
  words: { en: string; vi: string; pl: string };
  /** What the agent does with it. */
  next: string;
}

/**
 * Month end's `otherPrices`, `typedBillsLeft`, `orderVatLeft` and
 * `orderDiscountLeft`.
 */
export interface OtherPricesLeft {
  count: number;
  account: string;
  /** Of all of them, whichever side each is on; null: it can't be told. */
  amount: string | null;
  /** The fiscal year's last month: the list stands open. */
  isYearEnd: boolean;
  summary: { en: string; vi: string; pl: string };
  todo: { en: string; vi: string; pl: string };
  receipts: {
    receipt: string;
    receipts: string[];
    invoices: string[];
    party: string;
    date: string;
    /**
     * Above 0 on the account's credit side. Null: stock movements may have put
     * it right, so it can't be told.
     */
    amount: string | null;
    documents: { schemaName: string; name: string }[];
    words: { en: string; vi: string; pl: string };
  }[];
}

/** Issue 434: Month end's `smallPricesLeft`, with the sum of each side. */
export interface SmallPricesLeft extends OtherPricesLeft {
  debit: string;
  credit: string;
  /** credit − debit. */
  net: string;
}

/** Issue 422: Month end's `freeGoods`. */
export interface FreeGoodsLeft {
  count: number;
  bills: {
    bill: string;
    party: string;
    date: string;
    receipt: string;
    item: string;
    units: number;
    each: string;
    amount: string;
    documents: { schemaName: string; name: string }[];
    words: { en: string; vi: string; pl: string };
  }[];
}

/** Issue 258: agent-tools/vatCut.ts VatCutNote. */
export interface VatCutNoteView {
  side: 'sales' | 'purchase';
  invoiceDate: string;
  through: string;
  basis: string;
  ended: boolean;
  lines: {
    line: number;
    item: string;
    tax: string;
    usual: string | null;
    day: string;
    of: 'shipment' | 'stated' | 'invoice';
    ended: boolean;
    words: { en: string; vi: string; pl: string };
  }[];
  message: string;
}

/** A draft's lines without tax, though their item has one now (itemTaxNow.ts). */
export interface ItemTaxNowView {
  /** 1-based, with the item's tax now. */
  lines: { line: number; item: string; tax: string }[];
  fact: { en: string; vi: string; pl: string };
  /** What to look at, and what to do then. */
  question: { en: string; vi: string; pl: string };
  /** For the agent: both, in English. */
  message: string;
}

/** Issue 462: agent-tools/fuelVat.ts VatNotDeclaredNote. */
export interface VatNotDeclaredView {
  through: string;
  basis: string;
  vatUnknown: boolean;
  about: { en: string; vi: string; pl: string };
  lines: {
    line: number;
    item: string;
    tax: string | null;
    itemTax: string | null;
    from: {
      kind: 'order' | 'quote' | 'recurring';
      name: string;
    } | null;
    delivered: 'all' | 'part' | 'none';
    day: string;
    of: 'shipment' | 'stated' | 'invoice';
    words: { en: string; vi: string; pl: string };
  }[];
  message: string;
}

/** An approval's note on an Opening Entry: display only, never signed. */
export interface OpeningBesideView {
  /** The other live Opening Entries. */
  others: { name: string; date: string; submitted: boolean }[];
  /** Each account and party in this one and another, with both amounts. */
  both: {
    account: string;
    party: string | null;
    /** Decimal strings, debit positive, credit negative. */
    here: string;
    there: string;
    /** The other entry. */
    entry: string;
  }[];
  /**
   * Stock that may be counted twice: in this one and another (`openings`),
   * or received item by item as well (`receipts`, with the value; `here`:
   * the stock is in this entry, not in another one).
   */
  stock:
    | { why: 'openings'; entries: string[] }
    | { why: 'receipts'; here: boolean; value: string; receipts: string[] }
    | null;
}

/**
 * #96: an expense claim document's receipt lines, and how many are marked
 * as having no receipt; read from the claim's records, never signed.
 */
export interface ClaimReceiptsView {
  claimant: 'employee' | 'volunteer';
  party: string;
  reference: string;
  lines: number;
  withoutReceipt: number;
}

/* ------------------------------------------------------------------ */
/* A batch (APB-…)                                                     */
/* ------------------------------------------------------------------ */

export interface TillCountRowView {
  denomination: string;
  count: number;
}

/**
 * #21: a till session's batch section (from the signed header and items).
 * #73 (lead r155): plus the session's opening as measured (TillOpeningView),
 * read from the session itself: what the opening count was measured
 * against, and the difference; all null for a till's first session.
 */
export interface TillSectionView extends TillOpeningView {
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
  taxesByAccount: { account: string; amount: string }[];
  loyaltyRedeemed: { points: number; amount: string };
  byMethod: {
    method: string;
    type: string;
    account: string;
    taken: string;
    refunded: string;
  }[];
  openingCount: TillCountRowView[];
  openingTotal: string;
  expectedCash: string;
  closingCount: TillCountRowView[];
  closingTotal: string;
  difference: string;
  overShort: { account: string; amount: string } | null;
  cashOut: { account: string; amount: string } | null;
  /**
   * Task lp1 (#180), only when there are any: returns of points sales
   * discarded from the session after the till paid them back. The count is
   * short by what of `paidBack` was cash; `tooMuch` of it was more than was
   * due. Not signed. `stillCounted`: this batch was asked for before the
   * discard, so the section's own figures still count the return.
   */
  pointsReturns?: {
    invoice: string;
    returnAgainst: string;
    paidBack: string;
    tooMuch: string;
    /** Issue 192: it gave back more than was paid; absent: a sale paid with points. */
    overSale?: true;
    /** Issue 213: saved with a positive quantity; with overSale. */
    positive?: true;
    stillCounted?: true;
    /** What of it was paid from the drawer: the count is short by it. */
    inCash?: string;
    /** What of it wasn't: not in the books. */
    outsideDrawer?: { method: string; amount: string }[];
  }[];
  /**
   * Task lp1 (#182), only when there are any: returns of points sales this
   * batch still holds. It can't post them; the session's page says what is
   * next. Not signed.
   */
  heldReturns?: {
    invoice: string;
    returnAgainst: string;
    overSale?: true;
    positive?: true;
  }[];
}

export interface BatchSummaryView {
  documents: number;
  bySchema: Record<string, number>;
  /** Of those, the returns (credit and debit notes, goods sent back), when any. */
  returns?: Record<string, number>;
  dateRange: { from: string | null; to: string | null };
  accounts: { account: string; debit: string; credit: string }[];
  totals: { debit: string; credit: string };
  /** null: a document's ledger effect isn't itemised. */
  balanced: boolean | null;
  unbalanced: {
    schemaName: string;
    name: string;
    debit: string;
    credit: string;
    cause: string | null;
  }[];
  partial: { schemaName: string; name: string; note: string }[];
  byDimension?: {
    account: string;
    costCenter: string | null;
    project: string | null;
    donorRestriction: string | null;
    debit: string;
    credit: string;
  }[];
  settles?: {
    schemaName: string;
    name: string;
    invoice: { schemaName: string; name: string };
    party: string | null;
    amount: string;
  }[];
  till?: TillSectionView;
}

/** A document of a batch (`?items=1`), in posting order. */
export interface BatchItemView extends DocumentFacts {
  id: string;
  position: number;
  schemaName: string;
  name: string;
  /** #70 B: a payment item's invoices. */
  settles?: PaymentSettleView[];
  /** Issue 317: a refund not posted yet; absent: none. */
  refundChecks?: RefundCheckView[];
  contentHash: string;
  posted: PostedView | null;
  /** Issue 407: posted under another request, `by`. Read live. */
  postedElsewhere?: { by: string };
  /** Issue 383: the batch doesn't post it any more (`leftOut`). Read live. */
  wontPost?: true;
  /** With `?snapshots=1`. */
  snapshot?: Record<string, unknown>;
  /** #22: where import_csv made it from (the approver's detail only). */
  importSource?: {
    mapping: string | null;
    number: string | null;
    importedAt: string | null;
  } | null;
  /** #96: an expense claim's receipt lines (the approver's detail only). */
  claimReceipts?: ClaimReceiptsView | null;
  /**
   * Task pr1 (Refs #175): each rate inside the signed tax rows, in their
   * order, only when a row's lines are at different rates
   * (approvalTaxRates.ts). Display only: not in contentHash, the snapshot,
   * the posting or the signature.
   */
  taxRates?: ApprovalTaxRate[];
  /** Issue 133: with a discount after tax, likewise beside what is signed. */
  afterTaxDiscount?: AfterTaxDiscount;
  /**
   * Issue 318: a journal entry's lines in another currency, read from the
   * signed snapshot (foreignLines.ts). Display only, as `taxRates`.
   */
  foreignLines?: ForeignLinesView;
  /** Issue 378: the exchange gain or loss the entry books; never minus. */
  exchangeGain?: string;
  exchangeLoss?: string;
  /** Issue 378: its rate beside the books', while it can still post. */
  rateCheck?: RateCheckView[];
  /** It couldn't be worked out: a person has to check the rate. */
  rateCheckUnavailable?: true;
  /**
   * Issue 201: what a return gives back in loyalty points
   * (approvalPointsBack.ts). Display only beside the signed figures. Absent
   * on any other document.
   */
  pointsBack?: PointsBack;
  /** Issue 197: earned points later sales used (pointsSpent.ts). Display only. */
  pointsSpent?: PointsSpent;
  /**
   * Issue 208: goods a stock document takes out at a cost of 0, as the stock
   * there is worth less than nothing (costsNothing.ts). Display only.
   */
  costsNothing?: CostsNothingRow[];
  /**
   * Issue 326: supplier's bills entered earlier and dated later than this
   * stock draft, and what of them stays in the wrong place. Display only.
   */
  beforeItsBill?: BeforeItsBill[];
  /**
   * Issue 281, a stock document's cancel that can still happen: the later
   * documents that keep a cost that counted it (keepsCost.ts), and what to
   * tell the Human. Display only.
   */
  keepsCost?: KeepsCostRow[];
  /** How many there are, when `keepsCost` is only the first 100. */
  keepsCostCount?: number;
  /** What the costs of all of them are off by. */
  keepsCostOff?: CostsOff;
  keepsCostNote?: string;
  /** Once it is cancelled: when, and the rows are what was said then. */
  keepsCostAt?: string;
  /**
   * Issue 221: why the purchase invoice posts to stock and the cost of goods
   * sold (approvalReceiptDiscount.ts). Display only beside the signed
   * posting, which holds those rows.
   */
  receiptDiscount?: ReceiptDiscount;
  /** Issue 404: display only, too (the signed posting holds the rows). */
  averageRest?: AverageRestView[];
  /** Issue 489: it posts another amount than its prices say; display only. */
  returnPrice?: ReturnPriceView[];
  /** Issue 478: dated before a goods return in the books; display only. */
  beforeReturn?: BeforeReturnView[];
  /** Issue 440: what can stay on the cost of goods sold; display only. */
  restStays?: RestStaysView;
  /** The same after goods were used, or made into others. */
  usedStays?: RestStaysView;
  /** On an invoice of a closed order, or its cancel; display only. */
  closedOrder?: ClosedOrderView;
  /**
   * Issue 237: the open control findings naming the document (a possible
   * duplicate bill or payment), read live. Information only: not in
   * contentHash, the snapshot or the signature, never a reason to refuse.
   */
  controlFindings?: ControlFindingView[];
  /** Issue 237: "control findings unavailable: <code>", when unread. */
  controlFindingsUnavailable?: string;
  /**
   * Issue 256: the taxes Pacioli chose on an invoice drafted from a receipt
   * or a shipment, from the recorded call (taxChosen.ts). Not in
   * contentHash, the snapshot or the signature. Absent with none.
   */
  taxChosen?: TaxChosenView[];
  /**
   * Task fa3 (#246): depreciation this draft may book twice, read live
   * (fixedAssetDraftWarnings.ts). Not in contentHash, the snapshot or the
   * signature; never stale, never a refusal. Absent with nothing to say;
   * never beside `fixedAssetWarningsUnavailable`.
   */
  fixedAssetWarnings?: FixedAssetWarningView[];
  /** Task fa3: when the warnings were read (ISO instant). */
  fixedAssetWarningsCheckedAt?: string;
  /** Task fa3: the whole document couldn't be checked (a safe code). */
  fixedAssetWarningsUnavailable?: { code: string };
}

/** Issue 256: a line's tax Pacioli chose, and what it started from. */
export interface TaxChosenView {
  /** The line now; the first is 1. */
  line: number;
  /** The line's row name. */
  row: string;
  item: string;
  /** '' when the item has none. */
  itemTax: string;
  tax: string;
  /** What it started from (models/baseModels/Tax/counterpartTax.ts). */
  from:
    | 'counterpart'
    | 'order'
    | 'orderDiffers'
    | 'orderOnly'
    | 'orderCounterpart'
    | 'itemCutEnded'
    | 'itemCutOutside'
    | 'itemOrderNoGst'
    | 'itemOrderOther'
    | 'itemOrderNone';
  order?: string;
  orderTax?: string;
  /** itemCutEnded, itemCutOutside: the days that say so. */
  cut?: {
    through?: string;
    day: string;
    received?: string;
    early?: number;
    units?: number;
  };
  /** The agent's words, in English. */
  note: string;
}

/** Task fa3 (#246): an entry naming no asset, as a warning lists it. */
export interface FixedAssetUnnamedEntryView {
  schemaName: string;
  name: string;
  date: string;
  /** Credit − debit on the account naming no asset, less valid matches. */
  amount: string;
  posted: boolean;
  /** An unposted draft of the same batch (posts under the same decision). */
  inBatch: boolean;
  /** Partly matched: before matches, and what the matches took. */
  partial?: { unnamed: string; matched: string };
}

/**
 * Task fa3 (#246, lead addendum 1): a journal entry dated after the
 * draft whose expense lines name the asset (not cancelled); `amount` is
 * their net debit. Drafting the month takes it into account (#250).
 */
export interface FixedAssetLaterEntryView {
  schemaName: 'JournalEntry';
  name: string;
  date: string;
  amount: string;
  /** In laterPosted: a person's valid match of an entry naming no asset, dated after the draft; `amount` is what it gives this asset. */
  match?: true;
}

/** Task fa3 (#246): see fixedAssetDraftWarnings.ts. */
export type FixedAssetWarningView =
  | {
      code: 'UNLINKED_DEPRECIATION';
      asset: string;
      account: string;
      entries: FixedAssetUnnamedEntryView[];
      amount: string;
      postedAmount: string;
      inBatchAmount: string;
      /** "this draft books it a second time" holds (false: basis changed). */
      secondTime: boolean;
      /** Later-dated drafts booking depreciation for the asset: while one is open, no match can be recorded. */
      laterDrafts: FixedAssetLaterEntryView[];
      /** Later-dated posted depreciation for the asset, and valid matches. */
      laterPosted: FixedAssetLaterEntryView[];
      words: { en: string; vi: string };
    }
  | {
      code: 'DEPRECIATION_BASIS_CHANGED';
      asset: string;
      account: string;
      date: string;
      drafted: string;
      schedule: string;
      /** Booked or drafted for it dated up to `date`, outside this draft. */
      bookedOrDrafted: string;
      /** Task fa5 (#250): how much of the rest entries dated later already hold. */
      heldLater: string;
      /** schedule − bookedOrDrafted − heldLater; ≤ 0: nothing more is needed. */
      due: string;
      reason:
        | 'notInService'
        | 'openingCovers'
        | 'disposed'
        | 'disposalDrafted'
        | null;
      disposal?: { entry: string; date: string };
      inServiceDate?: string;
      openingDate?: string;
      unnamedAlso: boolean;
      laterDrafts: FixedAssetLaterEntryView[];
      laterPosted: FixedAssetLaterEntryView[];
      words: { en: string; vi: string };
    };

/** Issue 237: one open control finding beside a document. */
export interface ControlFindingView {
  /** Round 2 adds the journal-entry and price rules (pages show the
   * duplicate rules only until round 3). */
  rule:
    | 'DUPLICATE_BILL'
    | 'DUPLICATE_PAYMENT'
    | 'UNSUPPORTED_MANUAL_JE'
    | 'UNUSUAL_PAIR'
    | 'PRICE_CREEP';
  strength?: 'exact' | 'likely';
  /** A journal entry's markers (round 2). */
  markers?: string[];
  fingerprint: string;
  /** The finding's other documents. */
  others: string[];
  /** An exact bill finding's keys: einvoice, peppol, billNumber. */
  matchedBy?: string[];
  /** Issue 465: maybe parts of one VAT invoice, `rest` without a receipt. */
  maybeParts?: {
    rest: string;
    together: string | null;
    currency: string;
    /** Items on it and on the others. */
    both: string[];
  };
  /** The supplier records it spans, when more than one (one tax id). */
  suppliers?: string[];
  reason: { en: string; vi: string };
}

/** Issue 354 (staleCause.ts): the causes a request's contents can prove. */
export type StaleCause =
  /** Asked before v0.4.49; the VAT invoice's series and number are new. */
  | 'ASKED_BEFORE_NUMBERS'
  /** As above, or they were entered after the request: it can't be told. */
  | 'NUMBERS_NOT_COVERED'
  /** Asked before v0.4.69; the date printed on the invoice is new. */
  | 'ASKED_BEFORE_DATE'
  /** As above, or it was entered after the request: it can't be told. */
  | 'DATE_NOT_COVERED'
  /** The date printed on the invoice was changed, or taken off, since. */
  | 'DATE_CHANGED'
  | 'DATE_REMOVED'
  /** Asked before v0.4.90; which batch of the goods a line is for is new. */
  | 'ASKED_BEFORE_GOODS_BATCH'
  /** Likewise, what the document was made from, its batches and free lines. */
  | 'ASKED_BEFORE_ORIGIN'
  /** Likewise, of a profit remittance: the year and the notice's day. */
  | 'ASKED_BEFORE_REMITTANCE'
  /** As above, or it was entered after the request: it can't be told. */
  | 'GOODS_BATCH_NOT_COVERED'
  /** A line's batch was changed, or taken off, since. */
  | 'GOODS_BATCH_CHANGED'
  /** Issue 407: the sale counts as tax-exempt, and the request lacks it. */
  | 'EXEMPTION_NOT_COVERED'
  /** The certificate is another one, or it doesn't count as exempt now. */
  | 'EXEMPTION_CHANGED'
  | 'EXEMPTION_REMOVED'
  /** The sale is as it was; its customer's own mark changed since. */
  | 'CUSTOMER_EXEMPTION_CHANGED'
  /** As above, and the sale was asked for again since: that one counts. */
  | 'EXEMPTION_ASKED_AGAIN'
  /** A line without a rate goes at its account's rate, which moved. */
  | 'ACCOUNT_RATE_MOVED'
  /** Issue 404: a goods return that an earlier version posted without a
   * difference to the goods' cost; no document of the goods since. */
  | 'RETURN_COST_NEW'
  /** Issue 379: the same accounts, at another value of the goods. */
  | 'RETURN_VALUE_NEW'
  /** As above, or with one: there are such documents since. */
  | 'RETURN_GOODS_MOVED'
  /** Issue 432: approved before v0.4.78 counted a payment of Frappe Books. */
  | 'LESS_LEFT_COUNTED'
  /** Issue 425: by goods returns since; the update; other documents since. */
  | 'REST_COUNTED_SINCE'
  | 'REST_COUNTED_UPDATED'
  | 'REST_COUNTED_MOVED'
  /** Issue 432: other entries paid some of the invoice since. */
  | 'LESS_LEFT_POSTED'
  /** As either, but the entry pays no more than is left. */
  | 'LEFT_COUNTED_ANEW'
  /** Issue 458: its order moved since, and 8 % VAT had ended for its goods. */
  | 'SHIPPED_AFTER_CUT';

/** Issue 432 (lessLeft.ts): about what is left of a foreign invoice. */
export interface StaleLeft {
  schemaName: string;
  name: string;
  currency: string;
  /** What the approver was shown as open (none for LEFT_COUNTED_ANEW), and
   * what is left now. */
  before?: string;
  now: string;
  /** What the entry pays. */
  pays: string;
  /** What made it less: Frappe Books' payments, or the entries since. */
  by: string[];
}

/** Issue 425: a bill whose rest is counted without goods that went back. */
export interface StaleRest {
  /** The goods returns posted since the approval; none for another cause. */
  by: string[];
  /** Still to come of the bill. */
  goods: { item: string; units: number }[];
  /** The Pacioli that the company file needs once it is posted. */
  needs: string;
  /** It posts the amounts that were approved; absent: that isn't known. */
  isSame?: true;
}

/** Issue 258: the date printed on the invoice, in the request and now. */
export interface StaleDates {
  signed: string | null;
  now: string | null;
}

/**
 * Issue 407: whether a US sale counts as exempt from sales tax, in the
 * request and now: null when it doesn't.
 */
export interface StaleExemption {
  signed: { certificate: string | null } | null;
  now: { certificate: string | null } | null;
}

/**
 * Issue 407 (exemptionMoved.ts): the customer's mark as exempt when the sale
 * was asked for, and now; the sale's own copy; and the newer request.
 */
export interface StaleCustomer {
  customer: string;
  before: { certificate: string | null } | null;
  now: { certificate: string | null } | null;
  sale: { certificate: string | null };
  /** Asked for again since: the request that counts. */
  newerRequest?: string;
  /** The request noted no mark (before v0.4.73): `before` is the sale's. */
  unnoted?: true;
}

/**
 * Issue 407 (exemptionMoved.ts): a draft sale whose customer's mark as exempt
 * is another one than the sale's. `needsPerson`: tax may be due, so a
 * Delegate can't approve it.
 */
export interface ExemptionMovedView {
  kind: 'removed' | 'changed' | 'nowExemptTaxed' | 'nowExempt';
  needsPerson?: true;
  words: { en: string; vi: string; pl: string };
}

/**
 * Issue 407 (United States): lines of an exempt sale that have sales tax all
 * the same. Only while it waits, and display only.
 */
export interface ExemptTaxedView {
  customer: string;
  certificate: string | null;
  /** `line` is 1-based. */
  lines: { line: number; item: string; tax: string }[];
}

/**
 * Issue 407 (United States): lines of an exempt sale that have no tax, though
 * their item has a default one: only a person approves it. As the request
 * kept them, or as it is now.
 */
export interface TaxLeftOutView {
  customer: string;
  certificate: string | null;
  /** 1-based, with the item's usual tax; `since`: set after the request. */
  lines: { line: number; item: string; tax: string; since?: true }[];
}

/** Issue 215: a draft under review that posting would refuse now. */
export interface CantPostView {
  schemaName: string;
  name: string;
  /** The core's words. */
  message: string;
  /** A return: what it returns against (its content's), to name it so. */
  returnAgainst?: string;
  /**
   * Issue 254: DISCOUNT_ACCOUNT_MISSING, RETURN_PAST_INVOICE or
   * INVOICE_SOURCE_GONE; absent for goods (issue 215).
   */
  code?: string;
  /** DISCOUNT_ACCOUNT_MISSING: the discount, formatted. */
  discount?: string;
  /**
   * Issues 354, 253: what an entry's or a bill's `message` says, when the page has its
   * own words for it (`why`); amounts are plain decimals of `currency`.
   */
  facts?: {
    why: string;
    account?: string;
    currency?: string;
    amount?: string;
    available?: string;
    date?: string;
    latest?: string;
    /** Issue 453: rates to cancel first, in this order. */
    invoice?: string;
    rates?: { name: string; date: string }[];
    /** Later entries to cancel first, the newest first; or why not. */
    entries?: { name: string; date: string }[];
    stop?: {
      name: string;
      date: string;
      by: 'closed' | 'bank' | 'other' | 'note';
    };
    moreThan?: number;
    /** Issue 253: a bill with a discount; its goods receipt, and the goods. */
    receipt?: string;
    item?: string;
  };
}

/** Issue 281: a later document whose cost counted the one to be cancelled. */
export interface LaterDocumentRow {
  schemaName: string;
  name: string;
  date: string;
  /** What all its lines there cost, whichever goods they took. */
  cost: string;
  lines: {
    item: string;
    location: string;
    batch?: string;
    quantity: number;
    cost: string;
  }[];
  /** The transfers and manufactures its goods came through. */
  via?: string[];
  /** The invoice a shipment is made again from. */
  invoice?: string;
  /** Issue 485: a goods return, only with the supplier's credit for it. */
  checkCredit?: true;
  /** On the first step: what to check before any of them. */
  checkFirst?: string;
}

/** Issue 281: one that keeps its cost, and why. */
export interface KeepsCostRow extends LaterDocumentRow {
  /**
   * It can't be made again: its month is closed (`lockDate`), it is a till's
   * sale, goods of it were returned, it was invoiced (`invoices`), or its
   * goods went into or came through one that keeps its cost too (`by`, only
   * when that one can't be cancelled), or the VAT of a bill that stays was put
   * where it says the goods went. Or it doesn't have
   * to be: the document to be cancelled took goods out.
   */
  why:
    | 'CLOSED'
    | 'TILL_SALE'
    | 'RETURNED'
    | 'INVOICED'
    | 'USED_BY'
    | 'CAME_THROUGH'
    | 'BILL_STANDS'
    | 'GOODS_WENT_OUT';
  lockDate?: string;
  invoices?: string[];
  by?: string;
  /**
   * `GOODS_WENT_OUT`: where the goods went, what it would have cost without
   * the cancelled document, and `cost` less that (below 0: it cost too
   * little). Without the amounts Pacioli can't say them.
   */
  went?: 'SOLD' | 'USED' | 'MOVED' | 'MADE' | 'SENT_BACK';
  costWithout?: string;
  off?: string;
}

/**
 * What a cancel leaves the cost of goods sold and of goods used off by (below
 * 0: too low), when every one is known; and what of it is in years that are
 * over, without amounts when they aren't known.
 */
export interface CostsOff {
  sold?: string;
  used?: string;
  earlier?: { year: string; sold?: string; used?: string }[];
}

/** Issue 326: one bill of `beforeItsBill` (beforeItsBill.ts). */
export interface BeforeItsBill {
  bill: string;
  billDate: string;
  /** The document's own day. */
  date: string;
  /**
   * What of the bill then stays in the wrong place: VAT above zero, a
   * discount below. Null when it can't be worked out.
   */
  amount: string | null;
  /** Too low by so much on each account; below zero: too high. */
  accounts: { account: string; amount: string }[];
  /** No units are left where it stays. */
  noneLeft: boolean;
  /** The bill can be cancelled and entered again, which puts it right. */
  again?: boolean;
  /** Why not. */
  why?: string;
  /** A return of a debit note's units, dated before the bill. */
  goesBack?: boolean;
  /**
   * Issue 333: dated after the bill, before goods that had left or come back
   * by then.
   */
  passed?: boolean;
  /** In a batch: the bill isn't posted yet, and waits before the document. */
  waits?: boolean;
  words: { en: string; vi: string; pl: string };
}
/** In a batch: one per bill, with its documents dated before it. */
export interface BeforeItsBillInBatch extends BeforeItsBill {
  documents: { schemaName: string; name: string }[];
}

/** Issue 208: one item and place of `costsNothing`. */
export interface CostsNothingRow {
  item: string;
  location: string;
  quantity: number;
  /**
   * The stock there is worth less than nothing; or it was, and these goods'
   * value went to make up for it.
   */
  reason: 'BELOW_ZERO' | 'MADE_UP';
  /** What the stock there is worth: below 0. Null otherwise, or once posted. */
  worth: string | null;
  posted: boolean;
}

/**
 * Issue 398: what the approver of a till session that waits should know about
 * the cashier's sign-in it was opened with. Nothing is said for a signed one
 * either: a session made up in the file can name a real cashier.
 */
export interface SessionSignIn {
  cashier: string;
  fullName: string | null;
  /**
   * - `none`: the owner's key never signed it (made before Pacioli did that);
   * - `earlierKey`: it names an earlier owner's key: can't be checked any more;
   * - `changed`: changed in the file after today's key signed it;
   * - `unknown`: there is no such sign-in in the file;
   * - `revokedBefore`: it was revoked before the session was opened.
   */
  why: 'none' | 'earlierKey' | 'changed' | 'unknown' | 'revokedBefore';
}

export interface BatchView extends RulesView {
  /** Task small75: as an approval's datedAsInvoice, each with its document. */
  /** Issue 379: likewise, the latest that one of its documents needs. */
  opensOnlyIn?: OpensOnlyInView;
  datedAsInvoices?: (DatedAsInvoiceView & {
    schemaName: string;
    name: string;
  })[];
  /** Issue 310: as on an approval, for its documents. */
  answersBeside?: AnswersBeside;
  /** Task small75: of the notes below, while it waits for a decision. */
  notesShown?: NotesShownView;
  id: string;
  kind: 'batch';
  action: 'submit';
  status: BatchStatus;
  /**
   * status, or invalid / superseded / posted / lapsed / partly-posted /
   * stale.
   */
  effectiveStatus: string;
  batchHash: string;
  integrity: { ok: true } | { ok: false; problem: string };
  documents: number;
  posted: number;
  /** Issue 407: how many more were posted under another request. */
  postedElsewhere?: number;
  summary: BatchSummaryView;
  overview: Overview;
  requestedBy: string;
  requestReason: string;
  requestKey: string | null;
  requestedAt: string | null;
  draftedBy: string | null;
  /**
   * Task lp1 (#182): a till batch asked for again by someone other than who
   * closed the session: they made it too, and neither can be its second
   * approver. Absent on every other batch.
   */
  alsoMadeBy?: string;
  /** Issue 199: the approver who counted and closed a cashier's session. */
  countedBy?: string;
  /**
   * Issue 398: a till session's batch that waits, when there is something to
   * say about the cashier's sign-in it was opened with. A note, no lock.
   */
  openedWith?: SessionSignIn;
  /**
   * Issue 199: a till session's batch one of its makers approved, with a
   * second approver required since: posting refuses it, and the session can be
   * asked for again.
   */
  needsSecondApprover?: true;
  /**
   * Issue 383: its documents not posted that were rejected later, the first
   * 20: its approval no longer counts for them. Read live, as those below.
   */
  overruled?: ({ schemaName: string; name: string } & OverruledView)[];
  /** Issue 268: withdrawn by a person, the newest first. */
  withdrawn?: WithdrawnView[];
  /** Issue 268: asked for after a withdrawal. */
  afterWithdrawal?: AfterWithdrawalView[];
  /** Issue 268: others for the same party, the newest five. */
  withdrawnNearby?: WithdrawnNearbyView[];
  /** Issue 268: only for a reader who can withdraw it now. */
  withdraw?: WithdrawOfferView;
  /** Issue 268: each document of it, also where nothing can be withdrawn. */
  withdrawStates?: WithdrawStateView[];
  /** Issue 268: only for a reader who can say it. */
  moneyLater?: MoneyLaterOfferView[];
  /** All it doesn't post for that: those, and what waits for one of them. */
  leftOut?: {
    count: number;
    /** The first 20. */
    documents: NotPostedView[];
    /** Nothing of it posts any more: a journal entry is left out, or all is. */
    nothingPosts?: true;
    /**
     * Finding AV: how many more stay out only because of a journal entry that
     * is left out: they aren't in `count`, and the owner decides about them.
     */
    alsoHeld?: { entry: string; count: number };
  };
  /** Its documents that were rejected before: `documents` has the first 20. */
  rejectedBefore?: {
    count: number;
    documents: ({
      schemaName: string;
      name: string;
    } & RejectedBeforeView['last'][number])[];
  };
  /** A person rejected one of them as it is, so a person decides the batch. */
  needsPerson?: true;
  /** #95 P2: an agent's batch, whom the owner said the agent drafts for. */
  draftedFor: string | null;
  /** #95 r94: the name on that sign-in; null for `owner` or none. */
  draftedForName?: string | null;
  /**
   * #87 S3 (lead r173): a till session's newer batch: who asked, for whose
   * draft, and the batch it replaced (status, signature check); null else.
   */
  askedAgain: {
    by: string;
    at: string | null;
    draftedBy: string | null;
    earlier: {
      id: string;
      status: string;
      signatureCheck:
        | 'valid'
        | 'invalid'
        | 'earlierKey'
        | 'noKey'
        | 'rulesDropped'
        | 'browserDropped'
        | null;
    };
  } | null;
  selfApproved: boolean;
  supersededBy?: string;
  decision: DecisionView | null;
  lapsed: LapsedView | null;
  submitRefusals: SubmitRefusalView[];
  /**
   * v0.4.100: the last refusal of each document that is still a draft as it
   * was approved, the newest first. Absent with none.
   */
  stillRefused?: SubmitRefusalView[];
  /** Pending drafts no longer as approved: missing, changed, submitted… */
  /** #86: status `pricing changed` carries `pricingDrift` (the why). */
  notCurrent?: {
    schemaName: string;
    name: string;
    status: string;
    pricingDrift?: string[];
    pricingDriftFacts?: DriftFactView[];
    /** core r125b (#118): status `close out of date` carries it. */
    closingStale?: ClosingStaleView;
    /**
     * Issue 354: still what was asked for: it reads as changed only because
     * an entry before it can't be posted now (`cantPost`).
     */
    afterRefused?: true;
    /** Issue 325: why a till sale can't be taken at the price paid. */
    noProof?: 'noRecord' | 'saleChanged' | null;
  }[];
  /**
   * Issue 325: rules, coupons and programs that changed after the sales of a
   * till session, which post at the price paid. Read each time, unsigned.
   */
  pricesPaid?: PricePaidView[];
  /** Issue 325: rules made or changed while the till was open. */
  changedWhileOpen?: ChangedWhileOpenView[];
  /**
   * Issue 327: a till session's coupons with fewer uses left than its waiting
   * sales need, so that posting would refuse one (till/couponUses).
   */
  couponsShort?: CouponShortView[];
  /**
   * Issue 263: the totals' debit less credit, only when the server has
   * proved payments' rounding is all of it: each one's exact rows balance. Read each
   * time, unsigned.
   */
  roundedApart?: { difference: string };
  postsToDisabled?: PostsToDisabledView[];
  /** Issue 354: as an approval's `staleCause`, by document. */
  staleCauses?: {
    schemaName: string;
    name: string;
    cause: StaleCause;
    dates?: StaleDates;
    exemption?: StaleExemption;
    customer?: StaleCustomer;
    left?: StaleLeft;
    rest?: StaleRest;
  }[];
  /** Issue 215: the unposted ones posting would refuse now, and why. */
  cantPost?: CantPostView[];
  /** Issue 258: its documents at 8 % after that rate ended. Display only. */
  vatCuts?: ({ schemaName: string; name: string } & VatCutNoteView)[];
  /** As itemTaxNow, by document. Display only. */
  itemTaxesNow?: ({ schemaName: string; name: string } & ItemTaxNowView)[];
  /** Issue 462: as vatNotDeclared, by document. Display only. */
  vatsNotDeclared?: ({
    schemaName: string;
    name: string;
  } & VatNotDeclaredView)[];
  /** Issue 326: as an approval's, one per bill. Display only. */
  beforeItsBill?: BeforeItsBillInBatch[];
  /** Issue 264: as vatCutLeft, by document. Display only. */
  vatCutsLeft?: ({ schemaName: string; name: string } & VatCutLeftView)[];
  /** Issue 384: as returnNote, by document. Display only. */
  returnNotes?: ({ name: string } & ReturnNoteView)[];
  /** Issue 287: as vatNotDeducted, by document. Display only. */
  vatsNotDeducted?: ({
    schemaName: string;
    name: string;
  } & VatNotDeductedView)[];
  /** Issue 321: as vatOnDirectSale, by document. Display only. */
  vatsOnDirectSales?: ({
    schemaName: string;
    name: string;
  } & VatOnDirectSaleView)[];
  /** Issue 319: as prepaidLines, by document. Display only. */
  billsWithPrepaidLines?: ({
    schemaName: string;
    name: string;
  } & PrepaidLinesView)[];
  /** Issue 319: as deferredLines, by document. Display only. */
  invoicesWithDeferredLines?: ({
    schemaName: string;
    name: string;
  } & DeferredLinesView)[];
  /** Issue 319: as allocationMonths, by document. Display only. */
  allocationMonths?: ({
    schemaName: string;
    name: string;
  } & AllocationMonthView)[];
  /** Issue 319: as returnedMonths, by document. Display only. */
  returnedMonths?: ({
    schemaName: string;
    name: string;
  } & ReturnedMonthsView)[];
  /** Issue 340: as partOfInvoice, one for each VAT invoice. Display only. */
  partsOfInvoices?: PartOfInvoiceView[];
  /** Issue 287: as vatInCost, by document. Display only. */
  vatsInCost?: ({ schemaName: string; name: string } & VatInCostView)[];
  /** Issue 330: as keptVat, by document. Display only. */
  keptVats?: ({ schemaName: string; name: string } & KeptVatView)[];
  /** Issue 422: as freeGoods, by document. Display only. */
  freeGoodsOf?: ({ schemaName: string; name: string } & FreeGoodsView)[];
  /** Issue 460: as otherPrice, by document. Display only. */
  otherPrices?: ({ schemaName: string; name: string } & OtherPriceView)[];
  /** Issue 474: as orderVat, by document. Display only. */
  orderVats?: ({ schemaName: string; name: string } & OrderVatView)[];
  /** Issue 298: as contractorVat, by document. Display only. */
  contractorVats?: ({ schemaName: string; name: string } & ContractorVatView)[];
  /** Issue 343: as billedAgain, by document. Display only. */
  billedAgains?: ({ schemaName: string; name: string } & BilledAgainView)[];
  /** Issue 258: as billedTwice, by document. Display only. */
  billedTwices?: ({ schemaName: string; name: string } & BilledTwiceView)[];
  /** Issue 405: as maybeTwice, by document. Display only. */
  maybeTwices?: ({ schemaName: string; name: string } & MaybeTwiceView)[];
  /** As leavesOut, by document. Display only. */
  leavesOuts?: ({ schemaName: string; name: string } & LeavesOutView)[];
  /** As moreThanLeft, by document. Display only. */
  moreThanLefts?: ({ schemaName: string; name: string } & MoreThanLeftView)[];
  /** Issue 472: as creditedBeforeSent, each with its document. */
  creditedBeforeSents?: ({
    schemaName: string;
    name: string;
  } & CreditedBeforeSentView)[];
  /** Issue 407: as exemptionMoved, by document. Display only. */
  exemptionsMoved?: ({
    schemaName: string;
    name: string;
  } & ExemptionMovedView)[];
  /** Issue 407: as taxLeftOut, by document. */
  taxesLeftOut?: ({ schemaName: string; name: string } & TaxLeftOutView)[];
  /** Issue 407: as exemptTaxed, by document. Display only. */
  exemptsTaxed?: ({ schemaName: string; name: string } & ExemptTaxedView)[];
  /** Issue 364: as goodsBack, by document. Display only. */
  goodsBacks?: ({ schemaName: string; name: string } & GoodsBackView)[];
  /** Issue 382: as fctGoods, by journal entry. Display only. */
  fctGoods?: ({ name: string } & FctGoodsNoteView)[];
  /** Issue 265: its cooperative distributions. Display only. */
  distributionSplits?: ({
    schemaName: string;
    name: string;
  } & DistributionSplitNoteView)[];
  /** Issue 265: its sales with a member and no agreement. Display only. */
  memberAgreementsMissing?: {
    schemaName: string;
    name: string;
    party: string;
    date: string;
    original?: string;
    income?: MemberAgreementView['income'];
    nothingIn?: string;
  }[];
  /** Task vn12: its Opening Entries, as openingBeside. Display only. */
  openingsBeside?: ({ name: string } & OpeningBesideView)[];
  /** Issue 237: how many items have open control findings. Display only. */
  controlFindings?: { documents: number };
  controlFindingsUnavailable?: string;
  /** Issue 237: the checked documents not checked; `all` when every one. */
  controlFindingsNotChecked?: { documents: number; all: boolean };
  /**
   * Task fa3 (#246): the unposted documents whose depreciation may be
   * booked twice, each once, in batch order; and those that couldn't be
   * checked (counted apart, never as warned or free). Read live.
   */
  fixedAssetWarningsIn?: { documents: number; names: string[] };
  fixedAssetWarningsUnavailableIn?: { documents: number; names: string[] };
  staleBecause?: string;
  /** With `?items=1` (or `?snapshots=1`). */
  items?: BatchItemView[];
}

/* ------------------------------------------------------------------ */
/* The approvals routes' answers (the envelope's `success` aside)       */
/* ------------------------------------------------------------------ */

/** GET /api/approvals */
export interface ApprovalsListAnswer {
  count: number;
  approvals: ApprovalView[];
}

/** GET /api/approvals?kind=batch */
export interface BatchesListAnswer {
  count: number;
  batches: BatchView[];
}

/** GET /api/approvals/APR-…; POST …/decide adds `replayed`. */
export interface ApprovalDetailAnswer {
  approval: ApprovalView;
  replayed?: boolean;
}

/** GET /api/approvals/APB-…; POST …/decide adds `replayed`. */
export interface BatchDetailAnswer {
  batch: BatchView;
  replayed?: boolean;
}

/** A row of the merged list: a single approval or a batch. */
export type InboxRow = (ApprovalView & { kind: 'single' }) | BatchView;

/** GET /api/approvals?kind=all (#70) */
export interface InboxAnswer {
  /** Rows in this page. */
  count: number;
  /** Rows before paging. */
  total: number;
  /** Requests waiting for a decision, whatever the filter. */
  waitingCount: number;
  offset: number;
  limit: number;
  requests: InboxRow[];
}

/* ------------------------------------------------------------------ */
/* #69 D: the document view's settlements and history                  */
/* ------------------------------------------------------------------ */

/** What took an invoice to what it owes (posted rows only). */
export interface SettlementView {
  date: string | null;
  /**
   * `revaluation` (lead r141): a line of an Exchange Rate Revaluation entry,
   * the invoice restated at a closing rate (no foreign amount moves).
   */
  kind: 'payment' | 'creditNote' | 'journal' | 'revaluation' | 'loyalty';
  schemaName: string | null;
  name: string | null;
  /** The payment's method; null for every other kind. */
  method: string | null;
  /** What it took off what's owed, in the company currency. */
  amount: string;
  /** A foreign invoice: the same in its currency. */
  foreignAmount?: string;
  /**
   * Issue 317: a note's refund that names no note: the journal entry that
   * ties it. The row is the refund's own (number, date, method).
   */
  tiedBy?: string;
}

/** A draft that would settle it, with its newest open approval. */
export interface WaitingSettlementView {
  /**
   * Lead r145: what it is, as `settlements` would list it once posted: a
   * draft payment, credit note (`amount` its whole total: what it takes off
   * is decided when it posts), journal entry, or revaluation (still the
   * owner's to approve).
   */
  kind: 'payment' | 'creditNote' | 'journal' | 'revaluation';
  schemaName: string;
  name: string;
  date: string | null;
  amount: string;
  /**
   * A foreign invoice (lead r146): the same in its currency, as the row
   * `settlements` will list once posted (a draft note's whole total, a
   * journal line's foreign net).
   */
  foreignAmount?: string;
  method: string | null;
  /**
   * The draft's newest approval, open or not (D1 (a)): `status` as stored,
   * `effectiveStatus` as its detail says (stale, lapsed, …); null: never
   * sent for approval.
   */
  approval: {
    id: string;
    kind: 'single' | 'batch';
    status: string;
    effectiveStatus: string;
  } | null;
}

/** Issue 253: a person can draft a payment of this invoice in the UI. */
export interface PayHereView {
  /** What is open, sent back with the form. */
  open: string;
  /** The cash and bank accounts in the books' currency. */
  accounts: string[];
}

/** The fields an invoice's document view gains (#69). */
export interface InvoiceSettlementsView {
  settlements: SettlementView[];
  waitingPayments: WaitingSettlementView[];
  /** Positive; null for a draft. */
  stillOwed: string | null;
  /**
   * The base grand total (before any loyalty points: the stored totals are
   * after them) less every settlement = stillOwed; null: a draft.
   */
  owedTies: boolean | null;
  /** null: nothing owed, or not past due. */
  daysOverdue: number | null;
  /** A credit note only: what it took off its original. */
  appliedToOriginal?: { name: string; amount: string } | null;
}

/** An approval as the document view lists it. */
export interface DocumentApprovalRow {
  id: string;
  action: ApprovalAction;
  status: ApprovalStatus;
  effectiveStatus: string;
  unused: ApprovalView['unused'];
  current: boolean;
  requestedBy: string;
  requestedAt: string | null;
  requestReason: string;
  /** #87 (Product/UX r168): asked again in the UI (who, after which). */
  askedAgain: { by: string; earlier: string } | null;
  /** #87 S3-4: a newer request for the same document and action. */
  askedAgainAs: string | null;
  decision: DecisionView | null;
  posted: PostedView | null;
  order?: ApprovalView['order'];
}

/** A batch holding the document, as the document view lists it. */
export interface DocumentBatchRow {
  id: string;
  item: string;
  position: number;
  status: BatchStatus;
  itemCount: number;
  requestedBy: string;
  requestedAt: string | null;
  /** #87 S3 (lead r173): asked again (a till session's newer batch). */
  askedAgain: { by: string; earlier: string } | null;
  decision: {
    approverId: string | null;
    approverKind: ApproverKind | null;
    reason: string | null;
    decidedAt: string | null;
  } | null;
  postedFromBatch: boolean;
}

/** A line of a document's history (#69), oldest first. */
export interface HistoryEventView {
  at: string | null;
  event:
    | 'drafted'
    | 'requested'
    | 'approved'
    | 'rejected'
    | 'posted'
    | 'cancelled'
    | 'confirmed';
  by: string | null;
  /** The APR or APB; null for drafted. */
  ref: string | null;
  /** On `requested`: the request's effective status. */
  effectiveStatus?: string;
  /** #87: on `requested`, asked again in the approval UI (`by` pressed). */
  again?: boolean;
  /**
   * #87 S4-1 (Product/UX on 0be1c0da): on `requested`, a newer request for
   * the same document and action (absent when none, or once this one
   * posted), so its badge reads "Asked again" as in the list.
   */
  askedAgainAs?: string;
}

/* ------------------------------------------------------------------ */
/* #72: the account ledger (/api/view/ledger), a statement's drill-down */
/* ------------------------------------------------------------------ */

/**
 * The query a statement column's `ledger` carries (#72): add `account` and
 * it opens /api/view/ledger. The balance sheet's `equity.profitAndLoss`
 * carries `periodicity` and `includeClosingEntries` for the P&L instead.
 */
export interface StatementLedgerQuery {
  from: string;
  to: string;
  costCenter?: string;
  project?: string;
  unassigned?: 'costCenter' | 'project';
  closingEntries?: 'included' | 'excluded';
  since?: 'all' | 'fiscalYear';
  periodicity?: 'none';
  includeClosingEntries?: 'true';
}

export interface LedgerLineView {
  date: string;
  referenceType: string;
  referenceName: string;
  account: string;
  /** #48: its label, else its name. */
  label: string;
  party: string | null;
  remark: string | null;
  debit: string;
  credit: string;
  /** The running balance, debit positive. */
  balance: string;
  /** A foreign-currency account's lines only. */
  foreignDebit?: string;
  foreignCredit?: string;
  foreignBalance?: string;
  /** core2 r132b: the line is an Opening Entry's (one not starting the books on `from`). */
  openingEntry?: true;
}

/** GET /api/view/ledger: one account's (or a group's) posted lines. */
export interface LedgerView {
  account: string;
  label: string;
  isGroup: boolean;
  /** The leaf accounts it covers. */
  accounts: string[];
  rootType: string;
  currency: string;
  foreignCurrency: string | null;
  from: string;
  to: string;
  /** #72: how the rows were chosen ("unassigned": rows without one). */
  filters: {
    costCenter: string | null;
    project: string | null;
    closingEntries: 'included' | 'excluded';
    since: 'all' | 'fiscalYear';
  };
  /** #72: where the opening starts (null: the first row). */
  openingFrom: string | null;
  openingBalance: string;
  /**
   * core2 r132b: the Opening Entries in the opening: those starting the
   * books on `from`, read as the opening (as the trial balance), not lines.
   */
  openingEntries: { name: string; date: string }[];
  totals: { debit: string; credit: string };
  /** #72: debit − credit in the period: a statement figure's own. */
  movement: string;
  closingBalance: string;
  foreignOpeningBalance?: string;
  foreignClosingBalance?: string;
  /** #72: a group's figures per account it posts on. */
  accountBalances?: {
    account: string;
    label: string;
    openingBalance: string;
    debit: string;
    credit: string;
    closingBalance: string;
  }[];
  count: number;
  lines: LedgerLineView[];
}

/* ------------------------------------------------------------------ */
/* #73 E: the till                                                     */
/* ------------------------------------------------------------------ */

/** What a till session took per payment method, at every status. */
export interface TillTakingsRow {
  method: string;
  /** The method's type: Cash or Bank (a Card method waits on #74). */
  type: string;
  /**
   * A Cash method's: the session's cash account, where its payments post,
   * even when the method names an account of its own (the batch section's
   * `byMethod` account). Any other method's: its own.
   */
  account: string | null;
  taken: string;
  refunded: string;
  /** taken − refunded. */
  net: string;
}

export interface TillTakingsView {
  takings: TillTakingsRow[];
  takingsTotal: string;
}

/** Who is signed in at the till, as /api/session says it. */
export type TillSignedInView =
  | { role: 'approver' }
  | { role: 'cashier'; cashier: { id: string; fullName: string } };

/**
 * A till, as `GET /api/view/tills` gives it (read-80 note 7, lead r155):
 * a POSProfile, or with none set up the company's one till (`name: null`).
 */
/** Who opened a till's open session, as a cashier asking reads it. */
export type TillSessionOpenedBy = 'you' | 'yourself' | 'cashier' | 'owner';

export interface TillView {
  name: string | null;
  location: string | null;
  /** The profile's default customer; null: the cashier picks one. */
  customer: string | null;
  /** null: no till cash account set (opening is refused, said in words). */
  cashAccount: string | null;
  currency: string;
  /** Notes and coins, largest first, as decimal strings. */
  denominations: string[];
  /** A Cash method's account is the till cash account. */
  methods: { name: string; type: string; account: string | null }[];
  canChangeRate: boolean;
  canEditDiscount: boolean;
  weightBarcode: {
    prefix: string;
    itemCodeDigits: number;
    weightDigits: number;
  } | null;
  /** The till cash account's ledger balance now. */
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
  openSessionBy?: TillSessionOpenedBy;
  /** #80: the unposted closing that blocks the next opening, or null. */
  waitingSession: TillWaitingSessionView | null;
  /** #73: the till's last posted or closed session (null: none yet). */
  lastClose: TillLastCloseView | null;
}

/**
 * lead r160 (#80 follow-up): the till's customer refusals, by reason, on
 * `POST /api/till/sessions/:name/price` and `…/sales`. The page keys on
 * `code` (or `details.reason`, the same), never on the words.
 */
export type TillCustomerRefusalCode =
  | 'CUSTOMER_REQUIRED'
  | 'CUSTOMER_UNKNOWN'
  | 'CUSTOMER_NO_RECEIVABLE';

/** The `details` of a till customer refusal. */
export interface TillCustomerRefusalDetails {
  reason: TillCustomerRefusalCode;
  field: 'customer';
  /** The customer exactly as the request named it (blank: none). */
  customer: string;
  /** It is the till's default customer (a POS profile's `posCustomer`). */
  tillDefault: boolean;
  coreCode: TillCustomerRefusalCode;
}

/** #80: a closed session still blocking the next opening until posted. */
export interface TillWaitingSessionView {
  name: string;
  status: 'closingRequested' | 'approved' | 'rejected';
  /** Included only for an approver; cashiers cannot read approval batches. */
  batch?: string | null;
  /**
   * Issue 408: approved, but it can't post as it is, so it is asked for
   * again. For an approver only, as in the list of sessions.
   */
  needsRequest?: true;
}

/** #73: a till's last posted or closed session, and the cash it left. */
export interface TillLastCloseView {
  session: string;
  closingTotal: string;
  /** The cash taken out at that close; "0.00" if none. */
  cashOut: string;
  /** closingTotal − cashOut: the cash expected in the till at opening. */
  expected: string;
}

/**
 * #73: a session's opening as measured, all null for a till's first
 * session (core's openingOf).
 */
export interface TillOpeningView {
  expectedFrom: string | null;
  expectedAtOpen: string | null;
  /** The opening count − expectedAtOpen. */
  openingDifference: string | null;
}

/* ------------------------------------------------------------------ */
/* #72 / #77 (lead r141): the statements                               */
/* ------------------------------------------------------------------ */

/*
 * The tools' answers (get_profit_and_loss, get_balance_sheet,
 * get_general_ledger, get_cash_flow_statement, get_changes_in_equity), as
 * core declares them in tools/statements.ts and tools/cashFlowEquity.ts.
 * They are declared again here, not re-exported: a re-export, even a type
 * one, makes the UI's typecheck read those modules and everything they
 * import (fyo, models, reports). viewHttp.ts pins each to core's with
 * `Same`, so a difference anywhere fails tsc on either side.
 *
 * GET /api/view/general-ledger and /api/view/changes-in-equity answer the
 * tool's answer as it is, and every csv answer is the tool's. The json
 * P&L, balance sheet and cash flow add their drill-down: the views below.
 */

/** `compare` on the P&L, the cash flow and changes in equity. */
export type PlCompare = 'previousPeriod' | 'previousYear';
/** `compare` on the balance sheet. */
export type BsCompare = 'previousPeriodEnd' | 'sameDateLastYear';

export interface AccountLine {
  account: string;
  /** #48: what to show for it: its label, else its name (the key). */
  label: string;
  parentAccount: string | null;
  rootType: string;
  accountType: string | null;
  accountNumber: string | null;
  level: number;
  isGroup: boolean;
}

/** A statement column: its label ("Jan 2027", "2027-01-01 – 2027-03-15") and days. */
export interface StatementPeriod {
  label: string;
  fromDate: string;
  toDate: string;
}

/** One amount per period, and their total. */
export interface StatementAmounts {
  amounts: string[];
  total: string;
}

/** A row's or a total's amounts; `comparative` only with compare. */
export interface StatementFigures extends StatementAmounts {
  comparative?: StatementAmounts;
}

/** `periodicity` as asked ("monthly" by default; "none": one column, #72). */
export type StatementPeriodicity = 'monthly' | 'quarterly' | 'yearly' | 'none';

/** The cost centre or project filter echoed: null: none; "unassigned": rows without one. */
export interface StatementDimensionFilter {
  costCenter: string | null;
  project: string | null;
}

/** A P&L account row: the account (tree order, `level`, `isGroup`) and its figures. */
export interface ProfitAndLossAccountRow
  extends AccountLine,
    StatementFigures {}

/** The P&L's `income` or `expense`: its account rows and the section total. */
export interface ProfitAndLossSection {
  accounts: ProfitAndLossAccountRow[];
  total: StatementFigures;
}

/** core2 r165: the year compared with, when it isn't 12 months (a first fiscal year), with its length for the page's words. */
export interface StatementComparisonYear {
  start: string;
  end: string;
  otherLength: true;
  length: { months: number; days: number };
}

/** `comparative` (with compare) on the P&L and the cash flow: the comparison's dates and periods. */
export interface StatementComparative {
  compare: PlCompare;
  fromDate: string;
  toDate: string;
  /** core2 r165: why the two columns differ in length (the year before is a first year of another length). */
  note?: string;
  fiscalYear?: StatementComparisonYear;
  periods: StatementPeriod[];
}

/** core2 r165: compare asked, none given (a whole first fiscal year that isn't 12 months: no earlier year in the books). */
export interface StatementNoComparison {
  compare: PlCompare;
  note: string;
}

interface ProfitAndLossHead {
  /** #89: a pack company only: the statement's name for it (e.g. "Statement of Activities"). */
  title?: string;
  /** #89: a pack company only: "us-nonprofit", or (#104) "us-hoa". */
  reportingPack?: 'us-nonprofit' | 'us-hoa';
  fromDate: string;
  toDate: string;
  periodicity: StatementPeriodicity;
  closingEntries: 'included' | 'excluded';
  currency: string;
  source: string;
  /** Only with costCenter or project. */
  filters?: StatementDimensionFilter;
  periods: StatementPeriod[];
  comparative: StatementComparative | null;
  noComparison?: StatementNoComparison;
}

/** get_profit_and_loss (no groupBy, format json). */
export interface ProfitAndLossAnswer extends ProfitAndLossHead {
  income: ProfitAndLossSection;
  expense: ProfitAndLossSection;
  netProfit: StatementFigures;
}

/** get_profit_and_loss (no groupBy, format csv): the totals and the csv. */
export interface ProfitAndLossCsvAnswer extends ProfitAndLossHead {
  totalIncome: StatementFigures;
  totalExpense: StatementFigures;
  netProfit: StatementFigures;
  rowCount: number;
  csv: string;
}

/** A groupBy column: a cost centre's or project's name, or null for Unassigned. */
export interface StatementDimensionColumn {
  key: string | null;
  label: string;
}

/** A grouped P&L account row: one amount per column, and the total. */
export interface ProfitAndLossByDimensionAccountRow
  extends AccountLine,
    StatementAmounts {}

/** A grouped P&L section. */
export interface ProfitAndLossByDimensionSection {
  accounts: ProfitAndLossByDimensionAccountRow[];
  total: StatementAmounts;
}

interface ProfitAndLossByDimensionHead {
  /** #89: a pack company only: the statement's name for it (e.g. "Statement of Activities"). */
  title?: string;
  /** #89: a pack company only: "us-nonprofit", or (#104) "us-hoa". */
  reportingPack?: 'us-nonprofit' | 'us-hoa';
  fromDate: string;
  toDate: string;
  groupBy: 'costCenter' | 'project' | 'netAssetClass';
  closingEntries: 'included' | 'excluded';
  currency: string;
  source: string;
  columns: StatementDimensionColumn[];
}

/** get_profit_and_loss with groupBy (format json). */
export interface ProfitAndLossByDimensionAnswer
  extends ProfitAndLossByDimensionHead {
  income: ProfitAndLossByDimensionSection;
  expense: ProfitAndLossByDimensionSection;
  netProfit: StatementAmounts;
}

/** get_profit_and_loss with groupBy (format csv). */
export interface ProfitAndLossByDimensionCsvAnswer
  extends ProfitAndLossByDimensionHead {
  totalIncome: StatementAmounts;
  totalExpense: StatementAmounts;
  netProfit: StatementAmounts;
  rowCount: number;
  csv: string;
}

/** A balance-sheet account row; `comparativeBalance` only with a comparison. */
export interface BalanceSheetAccountRow extends AccountLine {
  balance: string;
  comparativeBalance?: string;
}

/** The balance sheet's `asset` or `liability`. */
export interface BalanceSheetSection {
  accounts: BalanceSheetAccountRow[];
  total: string;
  comparativeTotal?: string;
}

/** Equity's figures: its accounts, the profit not yet closed, the total. */
/** #90: net assets by class (a US nonprofit pack company only); they add up to `total`. */
export interface BalanceSheetNetAssets {
  withoutDonorRestrictions: string;
  withDonorRestrictions: string;
}

export interface BalanceSheetEquityFigures {
  accountsTotal: string;
  profitBroughtForward: string;
  profitForPeriod: string;
  total: string;
  netAssets?: BalanceSheetNetAssets;
}

/** The balance sheet's `equity`; `comparative` only with a comparison. */
export interface BalanceSheetEquity extends BalanceSheetEquityFigures {
  accounts: BalanceSheetAccountRow[];
  comparative?: BalanceSheetEquityFigures;
}

/** The balance sheet's totals at one date. */
export interface BalanceSheetTotals {
  totalAsset: string;
  totalLiability: string;
  totalEquity: string;
  totalLiabilityAndEquity: string;
  balanced: boolean;
}

/** The balance sheet's `comparative`: "date" when compareDate was given. */
export interface BalanceSheetComparative extends BalanceSheetTotals {
  compare: BsCompare | 'date';
  date: string;
  periodStart: string;
}

interface BalanceSheetHead extends BalanceSheetTotals {
  /** #89: a pack company only: the statement's name for it (e.g. "Statement of Activities"). */
  title?: string;
  /** #89: a pack company only: "us-nonprofit", or (#104) "us-hoa". */
  reportingPack?: 'us-nonprofit' | 'us-hoa';
  date: string;
  periodStart: string;
  currency: string;
  source: string;
  comparative: BalanceSheetComparative | null;
}

/** get_balance_sheet (format json). */
export interface BalanceSheetAnswer extends BalanceSheetHead {
  asset: BalanceSheetSection;
  liability: BalanceSheetSection;
  equity: BalanceSheetEquity;
}

/** get_balance_sheet (format csv). */
export interface BalanceSheetCsvAnswer extends BalanceSheetHead {
  rowCount: number;
  csv: string;
}

/** The general ledger's `filters`: what was asked, resolved. */
export interface GeneralLedgerFilters extends StatementDimensionFilter {
  account: string | null;
  /** The account's leaves (itself when it isn't a group); null without account. */
  accounts: string[] | null;
  party: string | null;
  referenceType: string | null;
  referenceName: string | null;
}

/** A `byDimension` row (with groupBy): one cost centre or project, or Unassigned (key null). */
export interface GeneralLedgerDimensionRow {
  key: string | null;
  label: string;
  debit: string;
  credit: string;
  balance: string;
}

/** A general ledger line, with the running balance after it. */
export interface GeneralLedgerLine {
  date: string;
  account: string;
  label: string;
  party: string | null;
  referenceType: string;
  referenceName: string;
  remark: string | null;
  debit: string;
  credit: string;
  balance: string;
  /** Only when set on the row (#42). */
  costCenter?: string;
  project?: string;
}

interface GeneralLedgerHead {
  fromDate: string;
  toDate: string;
  currency: string;
  source: string;
  filters: GeneralLedgerFilters;
  openingBalance: string;
  totals: { debit: string; credit: string };
  closingBalance: string;
  count: number;
  offset: number;
  limit: number;
  nextOffset: number | null;
  broughtForward: string;
  carriedForward: string;
  /** Only with groupBy. */
  byDimension?: GeneralLedgerDimensionRow[];
}

/** get_general_ledger (format json): one page of lines. */
export interface GeneralLedgerAnswer extends GeneralLedgerHead {
  lines: GeneralLedgerLine[];
}

/** get_general_ledger (format csv). */
export interface GeneralLedgerCsvAnswer extends GeneralLedgerHead {
  rowCount: number;
  csv: string;
}

/** A cash flow section ("cash": the cash accounts themselves). */
export type CashFlowSection = 'cash' | 'operating' | 'investing' | 'financing';
/** An equity component (a changes in equity column). */
export type EquityComponent =
  | 'capital'
  | 'sharePremium'
  | 'otherEquity'
  | 'retainedEarnings';
/** How an equity account's movement is shown. */
export type EquityMovement = 'contributions' | 'distributions' | 'other';
/** A changes in equity row. */
export type EquityRow =
  | 'opening'
  | 'profit'
  | 'contributions'
  | 'distributions'
  | 'other'
  | 'profitClosed'
  | 'closing';
/** A changes in equity column: a component, or the profit not yet closed. */
export type EquityColumn = EquityComponent | 'unclosedProfit';
/** Where a classification came from (null: not classified). */
export type ClassSource =
  | 'company'
  | 'chart'
  | 'accountType'
  | 'equity'
  | 'equityRoot'
  | null;

/** A classification the company set (Statement Classification). */
export interface CompanySetting {
  name: string;
  statement: 'cashFlow' | 'equity';
  account: string;
  section: CashFlowSection | null;
  line: string | null;
  component: EquityComponent | null;
  movement: EquityMovement | null;
}

/** A closing entry the statement found among the rows. */
export interface ClosingEntry {
  name: string;
  date: string;
  /** "entryType" (Closing Entry) or "accounts". */
  recognisedBy: 'entryType' | 'accounts';
}

/** Where `basis.accounts` says an account's classification came from. */
interface BasisAccountBase {
  account: string;
  label: string;
  rootType: string;
  accountType: string | null;
  accountNumber: string | null;
}

/** A cash flow `basis.accounts` row; section null: not classified. */
export interface CashFlowBasisAccount extends BasisAccountBase {
  section: CashFlowSection | null;
  line: string | null;
  source: ClassSource;
  from: string | null;
}

/** A changes in equity `basis.accounts` row. */
export interface EquityBasisAccount extends BasisAccountBase {
  component: EquityComponent;
  movement: EquityMovement;
  source: ClassSource;
  from: string;
}

/** A cash flow account row: its cash effect (credit − debit movement) per period. */
export interface CashFlowAccountRow extends StatementFigures {
  account: string;
  label: string;
}

/** A cash flow line (`line` is its key) and the accounts on it. */
export interface CashFlowLine extends StatementFigures {
  line: string;
  label: string;
  accounts: CashFlowAccountRow[];
}

/** The cash flow's `operating`: net profit, adjustments, working capital, total. */
export interface CashFlowOperating {
  netProfit: StatementFigures;
  adjustments: CashFlowLine[];
  workingCapital: CashFlowLine[];
  total: StatementFigures;
}

/** The cash flow's `investing` or `financing`. */
export interface CashFlowActivity {
  lines: CashFlowLine[];
  total: StatementFigures;
}

/** The cash flow's `unclassified`: accounts with no classification. */
export interface CashFlowUnclassified {
  accounts: CashFlowAccountRow[];
  total: StatementFigures;
}

/** The cash flow's figures (openingCash's total is the first period's, closingCash's the last's). */
export interface CashFlowBody {
  operating: CashFlowOperating;
  investing: CashFlowActivity;
  financing: CashFlowActivity;
  unclassified: CashFlowUnclassified;
  netCashFromActivities: StatementFigures;
  exchangeEffect: StatementFigures;
  netChange: StatementFigures;
  openingCash: StatementFigures;
  /** Lead r111 (#85): the cash an opening entry where the books start brought in after a range's first day. */
  openingBalances: StatementFigures;
  closingCash: StatementFigures;
  reconciles: boolean;
  /**
   * Lead r112 (#85): whether each column ties out (opening cash + opening
   * balances brought in + net change = closing cash, the net change being
   * the cash accounts' own movement), and each range's Total; `reconciles`
   * is all of them.
   */
  tiesOut: CashFlowTiesOut;
}

/** Lead r112 (#85): the tie-out per column, as StatementFigures' shape. */
export interface CashFlowTiesOut {
  amounts: boolean[];
  total: boolean;
  comparative?: { amounts: boolean[]; total: boolean };
}

/** Lead r111 (#85): an opening entry counted in a period, with its cash. */
export interface CashFlowOpeningEntryDetail {
  entry: string;
  date: string;
  /** The index in `periods` (or in comparative.periods when `comparative`). */
  period: number;
  comparative: boolean;
  /** Its rows on the cash accounts, debit − credit. */
  cash: string;
  /** Where that cash is: the period's openingCash or its openingBalances. */
  countedIn: 'openingCash' | 'openingBalances';
}

/** The cash flow's `basis`. */
export interface CashFlowBasis {
  chart: 'TT133' | 'Standard' | 'US-Nonprofit' | 'US-HOA';
  cashAccounts: string[];
  accounts: CashFlowBasisAccount[];
  unclassified: string[];
  settings: CompanySetting[];
  closingEntries: ClosingEntry[];
  revaluationEntries: string[];
  /** #85: opening entries counted in a period's opening (cash or brought in). */
  openingEntries: string[];
  /** Lead r111: per period counted in, each one's date, cash and where its cash is. */
  openingEntryDetails: CashFlowOpeningEntryDetail[];
}

interface CashFlowHead {
  /** #89: a pack company only: the statement's name for it (e.g. "Statement of Activities"). */
  title?: string;
  /** #89: a pack company only: "us-nonprofit", or (#104) "us-hoa". */
  reportingPack?: 'us-nonprofit' | 'us-hoa';
  fromDate: string;
  toDate: string;
  periodicity: StatementPeriodicity;
  method: 'indirect';
  currency: string;
  source: string;
  periods: StatementPeriod[];
  comparative: StatementComparative | null;
  noComparison?: StatementNoComparison;
}

/** get_cash_flow_statement (format json). */
export interface CashFlowAnswer extends CashFlowHead, CashFlowBody {
  basis: CashFlowBasis;
}

/** get_cash_flow_statement (format csv). */
export interface CashFlowCsvAnswer extends CashFlowHead {
  netProfit: StatementFigures;
  netChange: StatementFigures;
  openingCash: StatementFigures;
  openingBalances: StatementFigures;
  closingCash: StatementFigures;
  reconciles: boolean;
  rowCount: number;
  csv: string;
}

/** A changes in equity column: a component or unclosedProfit. */
export interface ChangesInEquityColumn {
  key: EquityColumn;
  label: string;
}

/** A changes in equity row: one amount per column (by key), and the total. */
export interface ChangesInEquityRow {
  row: EquityRow;
  label: string;
  amounts: { [column: string]: string };
  total: string;
}

/** An equity account's rows: one amount per row key (opening, profit, …, closing). */
export interface ChangesInEquityAccountRow extends Record<EquityRow, string> {
  account: string;
  label: string;
  rootType: string;
  component: EquityComponent;
  movement: EquityMovement;
}

/** One period of the statement of changes in equity. */
export interface ChangesInEquityPeriod {
  fromDate: string;
  toDate: string;
  rows: ChangesInEquityRow[];
  accounts: ChangesInEquityAccountRow[];
  closingEntries: ClosingEntry[];
  /** #85: opening entries counted in the opening row. */
  openingEntries: string[];
  /** Lead r112 (#85): those entries with their dates (one after fromDate starts the books mid-range). */
  openingEntryDetails: ChangesInEquityOpeningEntry[];
}

/** Lead r112 (#85): an opening entry counted in the opening row, and its date. */
export interface ChangesInEquityOpeningEntry {
  entry: string;
  date: string;
}

/** The changes in equity `comparative` (with compare). */
export interface ChangesInEquityComparative extends ChangesInEquityPeriod {
  compare: PlCompare;
  /** core2 r165: as the P&L's (the year before is a first year of another length). */
  note?: string;
  fiscalYear?: StatementComparisonYear;
}

/** The changes in equity `basis`. */
export interface ChangesInEquityBasis {
  chart: 'TT133' | 'Standard' | 'US-Nonprofit' | 'US-HOA';
  accounts: EquityBasisAccount[];
  settings: CompanySetting[];
}

interface ChangesInEquityHead {
  /** #89: a pack company only: the statement's name for it (e.g. "Statement of Activities"). */
  title?: string;
  /** #89: a pack company only: "us-nonprofit", or (#104) "us-hoa". */
  reportingPack?: 'us-nonprofit' | 'us-hoa';
  fromDate: string;
  toDate: string;
  currency: string;
  source: string;
  columns: ChangesInEquityColumn[];
  noComparison?: StatementNoComparison;
}

/** get_changes_in_equity (format json). */
export interface ChangesInEquityAnswer extends ChangesInEquityHead {
  rows: ChangesInEquityRow[];
  accounts: ChangesInEquityAccountRow[];
  closingEntries: ClosingEntry[];
  /** #85: opening entries counted in the opening row. */
  openingEntries: string[];
  /** Lead r112 (#85): those entries with their dates. */
  openingEntryDetails: ChangesInEquityOpeningEntry[];
  comparative: ChangesInEquityComparative | null;
  basis: ChangesInEquityBasis;
}

/** get_changes_in_equity (format csv). */
export interface ChangesInEquityCsvAnswer extends ChangesInEquityHead {
  openingTotal: string;
  profit: string;
  closingTotal: string;
  comparative: { compare: PlCompare; fromDate: string; toDate: string } | null;
  rowCount: number;
  csv: string;
}

/*
 * The *ViewAnswer types are the routes' answers, the envelope's `success`
 * aside, as the approvals' are.
 */

/** A statement column with the ledger it opens (add the row's `account`). */
export interface StatementPeriodView extends StatementPeriod {
  ledger: StatementLedgerQuery;
}

/** `comparative` on the P&L and the cash flow views. */
export interface StatementComparativeView extends StatementComparative {
  ledger: StatementLedgerQuery;
  periods: StatementPeriodView[];
}

/** The root account a section total opens, when the section has just one. */
export interface WithTotalAccount {
  totalAccount: string | null;
}

/** GET /api/view/profit-and-loss (json, no groupBy). */
export interface ProfitAndLossView
  extends Omit<
    ProfitAndLossAnswer,
    'periods' | 'comparative' | 'income' | 'expense'
  > {
  /** The whole range's ledger. */
  ledger: StatementLedgerQuery;
  periods: StatementPeriodView[];
  comparative: StatementComparativeView | null;
  income: ProfitAndLossSection & WithTotalAccount;
  expense: ProfitAndLossSection & WithTotalAccount;
}

/** GET /api/view/profit-and-loss (json, groupBy): a ledger per column. */
export interface ProfitAndLossByDimensionView
  extends Omit<
    ProfitAndLossByDimensionAnswer,
    'columns' | 'income' | 'expense'
  > {
  ledger: StatementLedgerQuery;
  /** Unassigned (key null) opens the rows without one. */
  columns: (StatementDimensionColumn & { ledger: StatementLedgerQuery })[];
  income: ProfitAndLossByDimensionSection & WithTotalAccount;
  expense: ProfitAndLossByDimensionSection & WithTotalAccount;
}

export interface ProfitAndLossViewAnswer {
  profitAndLoss:
    | ProfitAndLossView
    | ProfitAndLossByDimensionView
    | ProfitAndLossCsvAnswer
    | ProfitAndLossByDimensionCsvAnswer;
}

/** The balance sheet's equity; `profitAndLoss` opens the P&L of the period's profit. */
export interface BalanceSheetEquityView
  extends Omit<BalanceSheetEquity, 'comparative'> {
  profitAndLoss: StatementLedgerQuery;
  comparative?: BalanceSheetEquityFigures & {
    profitAndLoss: StatementLedgerQuery;
  };
}

/** GET /api/view/balance-sheet (json). */
export interface BalanceSheetView
  extends Omit<
    BalanceSheetAnswer,
    'asset' | 'liability' | 'equity' | 'comparative'
  > {
  /** From periodStart to the date: a row's ledger closes at its balance. */
  ledger: StatementLedgerQuery;
  asset: BalanceSheetSection & WithTotalAccount;
  liability: BalanceSheetSection & WithTotalAccount;
  equity: BalanceSheetEquityView;
  comparative:
    | (BalanceSheetComparative & { ledger: StatementLedgerQuery })
    | null;
}

export interface BalanceSheetViewAnswer {
  balanceSheet: BalanceSheetView | BalanceSheetCsvAnswer;
}

export interface GeneralLedgerViewAnswer {
  generalLedger: GeneralLedgerAnswer | GeneralLedgerCsvAnswer;
}

/**
 * What the cash flow shows of an account row's movement elsewhere, per
 * period, total and comparative: figure = −`movement` − `moved` for the
 * ledger its period opens (VIEW.md). 0 unless the statement splits the
 * account (a disposal, net profit, a revaluation on a non-cash account).
 */
export interface CashFlowMoved extends StatementAmounts {
  /** Only with compare. */
  comparative?: StatementAmounts;
}

export interface CashFlowAccountRowView extends CashFlowAccountRow {
  moved: CashFlowMoved;
}

export interface CashFlowLineView extends Omit<CashFlowLine, 'accounts'> {
  accounts: CashFlowAccountRowView[];
}

/** GET /api/view/cash-flow (json). */
export interface CashFlowView
  extends Omit<
    CashFlowAnswer,
    | 'periods'
    | 'comparative'
    | 'operating'
    | 'investing'
    | 'financing'
    | 'unclassified'
  > {
  /** Opens each of `basis.cashAccounts`, or an account row's `account`. */
  ledger: StatementLedgerQuery;
  periods: StatementPeriodView[];
  comparative: StatementComparativeView | null;
  operating: Omit<CashFlowOperating, 'adjustments' | 'workingCapital'> & {
    adjustments: CashFlowLineView[];
    workingCapital: CashFlowLineView[];
  };
  investing: { lines: CashFlowLineView[]; total: StatementFigures };
  financing: { lines: CashFlowLineView[]; total: StatementFigures };
  unclassified: { accounts: CashFlowAccountRowView[]; total: StatementFigures };
}

export interface CashFlowViewAnswer {
  cashFlow: CashFlowView | CashFlowCsvAnswer;
}

export interface ChangesInEquityViewAnswer {
  changesInEquity: ChangesInEquityAnswer | ChangesInEquityCsvAnswer;
}

/* #90: donor restrictions (US nonprofit pack), GET /api/view/donor-restrictions. */

/** One posted entry naming a restriction: its net effect on it. */
export interface DonorRestrictionEntry {
  entry: string;
  date: string;
  kind: 'contribution' | 'release' | 'opening' | 'other';
  amount: string;
}

/** A restriction and what's left of it (left = contributed − released + other). */
export interface DonorRestrictionView {
  name: string;
  purpose: string;
  kind: 'Purpose' | 'Time';
  availableFrom: string | null;
  donor: string | null;
  /** #90 r117: restricted to long-lived assets (financing on the cash flow). */
  longLivedAssets: boolean;
  disabled: boolean;
  contributed: string;
  released: string;
  other: string;
  left: string;
  /** A Time restriction whose day has come, with something left. */
  due: boolean;
  /** Open release drafts naming it. */
  pendingReleases: { count: number; amount: string };
  entries: DonorRestrictionEntry[];
}

export interface DonorRestrictionsAnswer {
  asOf: string;
  status: 'open' | 'released' | 'all';
  currency: string;
  restrictions: DonorRestrictionView[];
  totals: {
    contributed: string;
    released: string;
    other: string;
    left: string;
  };
}

export interface DonorRestrictionsViewAnswer {
  donorRestrictions: DonorRestrictionsAnswer;
}

// core2 r182 (#104 P6): an association's reserve, per component
// (list_reserve_components; agent-tools/tools/funds.ts).
export interface ReserveComponentLine {
  spentInPeriod: string;
  spentToDate: string;
}
export interface ReserveComponentsAnswer {
  fromDate: string;
  toDate: string;
  accounts: string[];
  components: ({ component: string } & ReserveComponentLine)[];
  noComponent?: ReserveComponentLine;
  total: ReserveComponentLine;
}
export interface ReserveComponentsViewAnswer {
  reserveComponents: ReserveComponentsAnswer;
}

// core r138 (#104 P6, the lead's routes-104-p6 items 1-4): an association's
// statements by fund, its funds, its units and a unit's ledger.

/** A line of a statement by fund. */
export interface FundStatementLine {
  account?: string;
  label: string;
  /** One per fund, in `columns` order (the last column, Total, is `total`). */
  amounts: string[];
  total: string;
}
/** GET /api/view/profit-and-loss?groupBy=fund: profitAndLoss. */
export interface FundProfitAndLossAnswer {
  title: string;
  reportingPack: 'us-nonprofit' | 'us-hoa' | null;
  fromDate: string;
  toDate: string;
  groupBy: 'fund';
  currency: string;
  source: string;
  columns: string[];
  revenues: FundStatementLine[];
  totalRevenues: FundStatementLine;
  expenses: FundStatementLine[];
  totalExpenses: FundStatementLine;
  excess: FundStatementLine;
  changesInFundBalances: FundStatementLine[];
}
export interface FundProfitAndLossViewAnswer {
  profitAndLoss: FundProfitAndLossAnswer;
}
/** GET /api/view/balance-sheet?groupBy=fund: balanceSheet. */
export interface FundBalanceSheetAnswer {
  title: string;
  reportingPack: 'us-nonprofit' | 'us-hoa' | null;
  date: string;
  groupBy: 'fund';
  currency: string;
  source: string;
  columns: string[];
  assets: FundStatementLine[];
  totalAssets: FundStatementLine;
  liabilities: FundStatementLine[];
  totalLiabilities: FundStatementLine;
  fundBalances: FundStatementLine;
  balanced: boolean;
}
export interface FundBalanceSheetViewAnswer {
  balanceSheet: FundBalanceSheetAnswer;
}
/** GET /api/view/funds (list_funds). */
export interface FundView {
  name: string;
  kind: string;
  balanceAccount: string | null;
  interfundAccount: string | null;
  operatingInterfundAccount: string | null;
}
export interface FundsAnswer {
  funds: FundView[];
}
/**
 * task k113 (issue 113 C7): GET /api/view/member-business?from&to:
 * memberBusiness, as get_member_business answers (a cooperative's).
 */
export interface MemberBusinessSide {
  internal: string;
  external: string;
  unmarked: string;
  total: string;
}
export interface MemberBusinessInvoice {
  schemaName: string;
  name: string;
  party: string;
  date: string;
  netTotal: string;
}
export interface MemberBusiness {
  from: string;
  to: string;
  revenue: MemberBusinessSide;
  costs: MemberBusinessSide;
  /** task d113: costs when the charter measures use by purchases. */
  ratioSide: 'revenue' | 'costs';
  internalRatio: number | null;
  minInternalRatio: number | null;
  below: boolean;
  unmarkedInvoices: MemberBusinessInvoice[];
  /** Issue 265: marked with members, not official on the invoice's date. */
  notMembers: string[];
  words: string[];
}
export interface MemberBusinessAnswer extends MemberBusiness {
  currency: string;
  note: string;
}
/**
 * task d113 (issue 113 C7 part 2): GET /api/view/income-distribution?year:
 * incomeDistribution (agent-tools/incomeDistributionPage.ts), a
 * cooperative's year's income distribution, as get_income_distribution
 * answers it, or the year's refusal; and the year's entries.
 */
export type DistributionStaleFact =
  | { what: 'posted'; entries: string[] }
  | { what: 'refused'; code: string; loss?: string; date?: string }
  | { what: 'income'; now: string; was: string }
  | { what: 'fund' | 'member'; name: string; now: string; was: string }
  | { what: 'membership'; parties: string[] }
  | { what: 'split' }
  | { what: 'rows'; accounts: string[] };
export interface DistributionStale {
  kind: 'posted' | 'refused' | 'changed';
  /** The posting refusal's English clause. */
  why: string;
  fact: DistributionStaleFact;
}
export interface DistributionDifferenceView {
  /** account: a row on an account the distribution doesn't use now. */
  kind: 'fund' | 'member' | 'account';
  name: string;
  was: string;
  now: string;
}
export interface DistributionEntryView {
  name: string;
  date: string;
  status: 'draft' | 'posted';
  /**
   * A draft's latest approval asked for (task g113, d113 FU 6: a rejected
   * one too), with its status: pending, approved or rejected; null when
   * none was asked for.
   */
  approval: { id: string; status: string } | null;
  stale: DistributionStale | null;
  /**
   * Issue 265: a posted entry that isn't what the figures give now: every
   * fund and member whose amount differs, as posted and as it is now. Empty
   * when the year has no figures; absent on a draft or a named entry.
   */
  differences?: DistributionDifferenceView[];
  /**
   * Issue 265: an accountant's ordinary entry the owner named as the year's
   * distribution (`change`: to withdraw that); absent for Pacioli's own.
   */
  named?: { change: string; by: string; reason: string };
}
/** A fraction, exact: numerator over denominator. */
export interface DistributionFraction {
  numerator: string;
  denominator: string;
}
export interface DistributionSides {
  members: string;
  others: string;
  fund: string;
}
export interface IncomeDistributionView {
  fiscalYear: string;
  fromDate: string;
  toDate: string;
  preview: boolean;
  incomeAfterTax: string;
  fromMembers: string;
  fromOthers: string;
  basis: {
    revenue: string;
    /** Management and other shared costs, on the owner's stated basis. */
    sharedCosts: string;
    incomeTax: string;
    /** Issue 265: each side by the decree; one can be below zero. */
    beforeTax: DistributionSides | null;
    afterTax: DistributionSides | null;
    notSeparable: boolean;
  };
  funds: {
    name: string;
    account: string;
    indivisible: boolean;
    fromMembers: string;
    fromOthers: string;
    /** The indivisible fund's own income, whole (issue 267). */
    ownIncome: string;
    amount: string;
  }[];
  fromMembersLeft: string;
  fromOthersLeft: string;
  fromMembersByUse: string;
  fromMembersByCapital: string;
  fromOthersByUse: string;
  fromOthersByCapital: string;
  /** The charter's share of members' income paid out by use, hundredths. */
  useShare: number;
  externalBasis: string;
  useMeasure: string;
  totalUse: string;
  totalCapitalDays: string;
  members: {
    party: string;
    memberKind: string;
    use: string;
    capitalDays: string;
    useFraction: DistributionFraction;
    capitalFraction: DistributionFraction;
    byUse: string;
    byCapital: string;
    total: string;
    words: string;
  }[];
  words: string[];
  notes: string[];
  fallbacks: { code: string; amount?: string }[];
  /**
   * Issue 265: invoices marked With members whose party wasn't an official
   * member on their date, and the register's changes for that party (kind
   * `left`: from their last day). Counted as with others.
   */
  notCounted: {
    party: string;
    invoices: {
      schemaName: string;
      name: string;
      date: string;
      amount: string;
    }[];
    membership: { kind: string; from: string }[];
  }[];
  /**
   * Issue 265: members' invoices marked With members on days their written
   * agreement doesn't cover (`ended` empty: it still stands). With others.
   */
  outsideAgreement: {
    party: string;
    invoices: IncomeDistributionView['notCounted'][number]['invoices'];
    agreements: { began: string; ended: string }[];
    /** Fiscal years for which the owner said nothing is in writing. */
    nothingIn: string[];
  }[];
  /**
   * Issue 265: journal entries' income that counts as from members, but in
   * nobody's use, by member. Empty when use decides no share.
   */
  entriesNotInUse: {
    party: string;
    invoices: IncomeDistributionView['notCounted'][number]['invoices'];
  }[];
}
/** Issue 265: an amount the owner gives a side, and how. */
export interface SplitQuestionLineView {
  /** Why it isn't known (models/cooperative/yearSides.ts PendingWhy). */
  why: string;
  documentType: string;
  /** The document that is marked: a return's original. */
  document: string;
  /** The return whose amount it is; absent: the document itself. */
  returned?: string;
  date: string;
  account: string;
  /** What it adds to the year's income; a cost is below zero. */
  amount: string;
  party: string;
  /** The lines marked, all with one purpose; empty: by account, below. */
  lines: string[];
  /** What the save would take, and who must be named with it. */
  purposes: { purpose: string; names: ('member' | 'household')[] }[];
  /** On a document with no lines to mark: the sides its account may have. */
  accountSides: string[];
}
/** Issue 265: what the owner still has to say; `open`: which of the four. */
export interface SplitQuestionsView {
  open: ('agreements' | 'lines' | 'management' | 'tax')[];
  /** By member, and by the fiscal year of the days an agreement must cover. */
  agreements: {
    party: string;
    fiscalYear: string;
    amount: string;
    /** The first and last of those days. */
    first: string;
    last: string;
    documents: {
      schemaName: string;
      name: string;
      date: string;
      amount: string;
      /** It goes by this invoice: a return's, or a shipment's sale. */
      by?: { schemaName: string; name: string; date: string };
    }[];
  }[];
  lines: SplitQuestionLineView[];
  /** `moved`: stated before, on figures that have changed since. */
  management: { amount: string; revenue: string; moved: boolean } | null;
  tax: { amount: string; moved: boolean } | null;
  /** Accounts above that may be shared as management costs are. */
  shareable: string[];
  /** Official members, now or before, to name with an answer. */
  members: string[];
}
/** Issue 265: the year's interest, not said to be the fund's or not. */
export interface SplitInterestView {
  amount: string;
}
/** Issue 265: a year whose distribution is there, and its entry. */
export interface SplitYearReached {
  fiscalYear: string;
  state: 'posted' | 'named' | 'draft';
  entry: string;
}
/**
 * Issue 265: an answer in force; `takeBack` is the settings request.
 * `reaches`: the years with a posted or named distribution that taking it
 * back would change, so the page says so first.
 */
export type SplitAnswerView = {
  by: string;
  /** When it was recorded, an ISO time; empty when not known. */
  at: string;
  reason: string;
} & (
  | {
      what: 'statement';
      kind: string;
      value: Record<string, unknown> | null;
      moved: boolean;
      takeBack: {
        withdrawCooperativeYear: { fiscalYear: string; kind: string };
      };
    }
  | {
      what: 'agreement';
      party: string;
      began: string;
      ended: string | null;
      nothingIn: string | null;
      reaches: SplitYearReached[];
      takeBack: { withdrawMemberAgreement: { change: string } };
    }
  | {
      what: 'mark';
      documentType: string;
      document: string;
      date: string;
      account: string;
      amount: string;
      purpose: string;
      member: string;
      ofHousehold: boolean;
      reaches: SplitYearReached[];
      takeBack: {
        withdrawCooperativePurpose: {
          documentType: string;
          document: string;
          line: string;
        };
      };
    }
);
export interface IncomeDistributionPageView {
  fiscalYear: string;
  fromDate: string;
  toDate: string;
  /** The company's fiscal years, latest first, each with its dates. */
  years: { year: string; fromDate: string; toDate: string }[];
  /** task d113 (Product/UX Q4): the year hasn't ended on the company's today. */
  inProgress: boolean;
  currency: string;
  note: string;
  distribution: IncomeDistributionView | null;
  refusal: { code: string; message: string; loss?: string } | null;
  entries: DistributionEntryView[];
  /**
   * Issue 265: posted entries after the year that take income out of 421,
   * which the owner can name as its distribution; empty once one is posted.
   */
  /** Issue 265: the owner stated that the year can't be separated. */
  notSeparable: boolean;
  /**
   * Issue 265: what the owner still has to say; null when nothing is, or the
   * year has a distribution, drafted, posted or named.
   */
  questions: SplitQuestionsView | null;
  /** Interest to ask about; it holds nothing up. Null as `questions`. */
  interest: SplitInterestView | null;
  /** What the owner has said that counts in the year. */
  answers: SplitAnswerView[];
  candidates: {
    entry: string;
    date: string;
    amount: string;
    to: string[];
    late: boolean;
  }[];
}
export interface IncomeDistributionAnswer {
  incomeDistribution: IncomeDistributionPageView;
}
/**
 * task k113 (issue 113 C7): GET /api/view/coop-members?asOf: coopMembers,
 * as get_members answers (a cooperative's members register).
 */
export interface CoopMemberView {
  party: string;
  kind: 'official' | 'associate-capital' | 'associate';
  kindLabel: string;
  since: string;
  holdsCapital: boolean;
  capitalNote: string | null;
  words: string;
  capital: string;
  capitalPercent: string;
}
export interface CoopLeftMemberView {
  party: string;
  lastDay: string;
  words: string;
  capital: string;
  capitalPercent: string;
}
export interface CoopMemberChangeView {
  change: string;
  party: string;
  kind: string;
  effectiveFrom: string;
  decidedBy: string;
  withdrawable: boolean;
}
export interface CoopMembersAnswer {
  asOf: string;
  currency: string;
  members: CoopMemberView[];
  left: CoopLeftMemberView[];
  capitalContributed: string;
  changes: CoopMemberChangeView[];
  accounts: { membersCapital: string | null; payableToMembers: string | null };
  notes: { preview: string; noMembers: string | null };
}
/** Issue 265: a member's written agreement, or a year with nothing written. */
export interface MemberAgreementLine {
  party: string;
  began: string;
  /** null: still in force. */
  ended: string | null;
  /** The fiscal year the owner said nothing is in writing for. */
  nothingIn: string | null;
}
export interface CoopMembersViewAnswer {
  coopMembers: CoopMembersAnswer;
  agreements: MemberAgreementLine[];
}
/** GET /api/view/property-units?date&includeDisabled: propertyUnits. */
export interface PropertyUnitView {
  name: string;
  share: string | null;
  area: string | null;
  residential: boolean;
  disabled: boolean;
  unitOwners: { party: string; fromDate: string }[];
  unitOwner: string | null;
  /** core r140 (#104 follow-up): withdrawn owner changes, kept and marked. */
  withdrawnUnitOwners: { party: string; fromDate: string }[];
}
export interface PropertyUnitsAnswer {
  date: string;
  associationKind: 'condominium' | 'residential' | null;
  associationKindLabel: string | null;
  units: PropertyUnitView[];
  sharesTotal: string;
}
export interface PropertyUnitsViewAnswer {
  propertyUnits: PropertyUnitsAnswer;
}
/** GET /api/view/unit-ledger?unit: unitLedger. */
export interface UnitLedgerViewLine {
  invoice: string;
  date: string;
  unitOwner: string;
  unitOwnerFrom: string | null;
  unitOwnerUntil: string | null;
  returnAgainst: string | null;
  billed: string;
  paid: string;
  outstanding: string;
}
export interface UnitLedgerTieView {
  words: string;
  account: string;
  unitsOutstanding: string;
  noUnitOutstanding: string;
  unappliedReceipts: string;
  /** Issue 334: owed or paid back without an invoice; "0.00" when none. */
  withoutInvoice: string;
  balance: string;
  ties: boolean;
}
export interface UnitLedgerAnswer {
  unit: string;
  lines: UnitLedgerViewLine[];
  outstanding: string;
  tie: UnitLedgerTieView[];
}
export interface UnitLedgerViewAnswer {
  unitLedger: UnitLedgerAnswer;
}
/** task u104 (#104 P6): GET /api/view/assessment-schedules?asOf: assessmentSchedules. */
export interface AssessmentRunView {
  period: string;
  /** null: the whole period. */
  unit: string | null;
  outcome: 'drafted' | 'skipped';
  code: string | null;
  document: string | null;
  reason: string | null;
  by: string | null;
  at: string | null;
  status: 'draft' | 'posted' | 'cancelled' | 'discarded' | null;
}
export interface AssessmentScheduleView {
  name: string;
  item: string;
  special: boolean;
  basis: 'equal' | 'share';
  perUnit: string | null;
  periodTotal: string | null;
  frequency: 'monthly' | 'quarterly' | 'yearly';
  dayOfMonth: number | null;
  startDate: string;
  endDate: string | null;
  dueDays: number;
  summary: string;
  nextDue: string | null;
  dueAsOf: string[];
  agentId: string | null;
  runs?: AssessmentRunView[];
}
export interface AssessmentSchedulesAnswer {
  asOf: string;
  schedules: AssessmentScheduleView[];
}
export interface AssessmentSchedulesViewAnswer {
  assessmentSchedules: AssessmentSchedulesAnswer;
}
/** task u104 (#104 P6): GET /api/view/delinquent-units?asOf: delinquentUnits. */
export type AgeingBucket = 'notDue' | '1-30' | '31-60' | '61-90' | 'over90';
export interface DelinquentUnit {
  unit: string;
  unitOwners: string[];
  unitOwnerNow: string | null;
  buckets: Record<AgeingBucket, string>;
  onAccount: string;
  overdue: string;
  total: string;
  oldestOverdue: string | null;
  lastPaid: string | null;
  lateFeesCharged: string;
  words: string;
}
export interface LateFeeRuleView {
  graceDays: number;
  amount: string | null;
  percent: string | null;
  minimumOverdue: string | null;
  item: string;
  words: string;
}
export interface DelinquentUnitsAnswer {
  title: string;
  asOf: string;
  count: number;
  units: DelinquentUnit[];
  totals: {
    buckets: Record<AgeingBucket, string>;
    onAccount: string;
    overdue: string;
    total: string;
  };
  allUnitsTotal: string;
  lateFeeRule: LateFeeRuleView | null;
  lateFeeNote: string;
}
export interface DelinquentUnitsViewAnswer {
  delinquentUnits: DelinquentUnitsAnswer;
}

/* ------------------------------------------------------------------ */
/* task set3: GET /api/view/settings (agent-tools/settingsView.ts)     */
/* ------------------------------------------------------------------ */

/** A document type's default series and the name its next document takes. */
export interface SettingsViewNumbering {
  schemaName: string;
  prefix: string;
  nextName: string;
}

/** Issue 363: why an agent on this computer needs the company's key. */
export type AgentKeyReason =
  | 'several_companies'
  | 'cashier_sign_ins'
  | 'person_sign_ins'
  | 'agent_key_always';

/** Issue 363: whether it does now (agent-tools/agentKeyAlways.ts). */
export interface AgentKeyNeed {
  /** The key is needed now, on this computer too. */
  agentKeyRequired: boolean;
  because: AgentKeyReason[];
  /** Kept on after an older file was put back; the owner hasn't decided. */
  keptOn: boolean;
  /** What the company file says; 'unreadable' counts as on. */
  stored: 'on' | 'off' | 'unreadable' | null;
}

export interface SettingsView {
  selling: {
    partialPayments: boolean;
    paymentTerms: { salesDays: number | null; purchaseDays: number | null };
    pricing: {
      pricingRules: boolean;
      coupons: boolean;
      discounting: boolean;
      discountAccount: string | null;
    };
    numbering: SettingsViewNumbering[];
    tills: number;
  };
  stock: null | {
    /** As the core stores it; blank reads as FIFO (its default). */
    valuationMethod: 'FIFO' | 'MovingAverage';
    fixed: boolean;
    defaultLocation: string | null;
    stockInHand: string | null;
    stockReceivedButNotBilled: string | null;
    costOfGoodsSold: string | null;
  };
  accounts: {
    exchangeGain: string | null;
    exchangeLoss: string | null;
    exchangeRevaluation: string | null;
    writeOff: string | null;
    roundOff: string | null;
    discount: string | null;
  };
  payroll: { mappings: string[] };
  approvals: {
    ownerApproverName: string | null;
    namedApprovers: number;
    lockDate: string | null;
  };
  /** Issue 363: whether agents need their key. */
  agentKey: AgentKeyNeed;
}

/* Issue 362: GET /api/view/backups (agent-tools/backupsView.ts). */

/**
 * Issue 376: this company file is a copy, or nobody has decided yet whether
 * it is. In every agent answer; not there means the books.
 */
export interface CompanyCopyView {
  /** The first four of the copy's id; null for a file without a mark. */
  id: string | null;
  name: string | null;
  /** What holds now: `read` also while something is undecided or missing. */
  documents: 'try' | 'read';
  undecided?:
    | 'copyInBooksPlace'
    | 'booksInCopyPlace'
    | 'placeUnreadable'
    | 'markUnreadable';
  /** The copy that was here, before a file without a mark. */
  before?: { id: string; name: string };
  /** Why documents can't be tried yet, though the owner chose it. */
  waitsFor?: 'keys' | 'passkeys';
}

/**
 * Issue 361: what the figures are read by, beside the documents
 * (backend/database/recordTables.ts), in kinds that a person knows.
 */
export type BasicKind =
  | 'account'
  | 'tax'
  | 'party'
  | 'address'
  | 'item'
  | 'bankLine'
  /** Also until when the books are closed. */
  | 'log'
  | 'setting'
  /** Fixed assets, and costs that are spread over months. */
  | 'asset'
  /** What the owner decided, answered or filed for a tax or a report. */
  | 'decision'
  /** Leases, property, funds, grants, shares, payroll, loyalty points. */
  | 'other';
/** Issue 361: a document that was changed outside Pacioli, or its rows. */
export interface ChangedOutside {
  /** It is no document, but one of these: of no date, unless it has its own. */
  basic?: BasicKind;
  /** Of a changed one: `Table.column`, where the record keeps what it held. */
  columns?: string[];
  /** Null: rows that name no document. */
  schemaName: string | null;
  name: string | null;
  /** Its date as Pacioli wrote it; of several rows, the earliest. */
  date: string;
  /** A date that a changed row has now instead; empty when it is no date. */
  now?: string;
  /**
   * The earliest day whose figures it may have changed: a return or a closing
   * up to that day or later is concerned. Empty: every one is.
   */
  first: string;
  /** `backAgain`: found by an earlier check, and as before now. */
  what: ('changed' | 'missing' | 'added' | 'backAgain')[];
  /** Of a document: itself, its lines (what a payment pays too), its tax. */
  rows: ('document' | 'lines' | 'tax' | 'ledger' | 'stock')[];
  /** When a check first found it (ISO, UTC). */
  since: string;
  /** The check before that one, which didn't find it. */
  without?: string;
}
/** What else a check can find, beside the rows of documents. */
export type BooksCheckOther =
  /** The record of the rows is gone, or was emptied. */
  | 'recordGone'
  /** Its own links were changed. */
  | 'recordChanged'
  /** It was turned on, off or started again, and not by the owner. */
  | 'notByOwner'
  /** Something in the file that changes rows by itself. */
  | 'triggers'
  /** The tables of the rows were made in another way. */
  | 'tables'
  /** SQLite finds the file damaged. */
  | 'damaged'
  /** It isn't the file that Pacioli wrote last (`EndFinding`). */
  | EndFinding['kind'];

/**
 * Issue 361, second part: what the note beside the company file says of the
 * end of the record (ledgerEnd.ts). It concerns every period, as it was found
 * first, until the owner accepts it.
 */
export interface EndFinding {
  /**
   * `lastMissing`: the file lacks what Pacioli wrote last. `otherWay`: it goes
   * on in another way than Pacioli wrote. `beforeRecord`: it has no record at
   * all. `noteUnreadable`: the note itself can't be read.
   */
  kind: 'lastMissing' | 'otherWay' | 'beforeRecord' | 'noteUnreadable';
  /** `lastMissing`: the last entry that the file still has (ISO, UTC). */
  from: string | null;
  /** The last one that Pacioli noted. */
  until: string | null;
  seen: string;
  /** Since then the file that was noted is there again. */
  back?: string;
}

export interface BooksCheckAct {
  /** `documents`: added to a record that had only the ledger and stock. */
  what: 'on' | 'documents' | 'again' | 'off';
  at: string;
  by: string | null;
  reason: string | null;
  /** How many were open then; `again`: accepted as they were. */
  documents: number;
  /** The first 50 of them. */
  named: ChangedOutside[];
}

/** Issue 361: whether rows were changed outside Pacioli, by the last check. */
export interface BooksCheckView {
  state: 'never' | 'on' | 'off';
  /** On: the rows count as they were then. */
  since: string | null;
  /**
   * On: since when the documents are recorded too, not only their ledger and
   * stock rows. Null: they aren't, in a record from before v0.4.70, until the
   * owner adds them.
   */
  documentsSince: string | null;
  /** All of the owner's acts, the latest first. */
  acts: BooksCheckAct[];
  running: boolean;
  /** Of the last check; null before the first one ended. */
  checkedAt: string | null;
  /** A later one that didn't get to its end: nothing is known by it. */
  failedAt: string | null;
  lastClean: string | null;
  /** The first check that found what is open. */
  foundAt: string | null;
  /** How many documents and basics; `documents` has the first 50. */
  count: number;
  /** How many of them are basics (`ChangedOutside.basic`); they come first. */
  basics: number;
  /** One of them is rows that name no document. */
  unnamed: boolean;
  documents: ChangedOutside[];
  /** The months of all of them, YYYY-MM: as written, and as they are now. */
  months: string[];
  /** One has no usable date: it may concern every period. */
  undated: boolean;
  other: BooksCheckOther[];
  /** Beside the file: since when its end is known (null: it isn't). */
  end: { since: string | null; findings: EndFinding[] };
  /** Every changed row is of this account: perhaps only its name changed. */
  account?: string;
  /** An update of Pacioli was cut off: what is found may be of it. */
  interrupted: boolean;
  /** What starting again accepts: it is refused if that is another by then. */
  seen: string;
}
/** Issue 361: more of each document, for the owner's page and the agent. */
export interface ChangedOutsideMore extends ChangedOutside {
  /** Its month is closed. */
  closed: boolean;
  /**
   * Debit less credit now; null when they match or it has no rows, and
   * `unreadable` where another program stored what is no amount.
   */
  outOfBalance: string | null;
  /** The approval that has its rows as they were approved. */
  approval: string | null;
  batch: string | null;
  /**
   * **For the owner's own page alone** (server/routes/booksCheck.ts): tax
   * numbers and bank accounts are in it.
   */
  values?: BasicValues[];
  /** A customer, and no supplier: nobody pays them by what was changed. */
  customerOnly?: true;
}
/** Of a basic: what a row held and holds, only what differs. */
export interface BasicValues {
  table: string;
  what: 'changed' | 'missing' | 'added';
  /** Null: it wasn't there, or the record can't say it any more. */
  was: Record<string, string | number> | null;
  is: Record<string, string | number> | null;
  /**
   * Columns that held something else, which the record doesn't say: who or
   * where a person is, their numbers, and words of their own.
   */
  notKept?: string[];
  /** Pacioli itself renamed or deleted it since: it isn't empty now. */
  gone?: true;
}
export interface BooksCheckPage extends BooksCheckView {
  /** The oldest Pacioli that opens the company once the record was on. */
  needs: string;
  /** Bytes: only where the disk may be too small for what the owner can turn on. */
  space?: { more: number; free: number };
  /** The last closed day. */
  lockDate: string | null;
  /** The record can't be started again in it; the file can be accepted. */
  readOnlyCopy?: true;
  documents: ChangedOutsideMore[];
}
/** Issue 361: what was open when a period was closed all the same. */
export interface ChangedAtClosing {
  /** Of those that concern the closed days. */
  count: number;
  /** How many of them are no documents but basics. */
  basics?: number;
  /** More were open than the record keeps by name. */
  atLeast?: true;
  unnamed: boolean;
  /** The first 50 of them. */
  documents: ChangedOutside[];
  months: string[];
  other: BooksCheckOther[];
  ends?: EndFinding[];
}
/** Issue 361: in every agent answer while a finding is open. */
export interface BooksChanged {
  documents: number;
  /** Accounts, tax rates, parties, settings and the like. */
  basics?: number;
  months: string[];
  /** One has no usable date: it may concern any period. */
  undated?: true;
  say: string;
}

/** Issue 376: what these books have from a time when the file was a copy. */
export interface PostedAsCopyView {
  /** When the owner last made a copy with postings the books (ISO, UTC). */
  until: string;
  count: number;
  /** All of them, the latest dated first. */
  documents: {
    schemaName: string;
    name: string;
    date: string;
    posted: boolean;
    cancelled: boolean;
  }[];
  /** For the first 30 days, Home says it too. */
  onHome: boolean;
}

/** Issue 376: a document posted, or cancelled, while the file was a copy. */
export interface InCopyView {
  until: string;
  posted: boolean;
  cancelled: boolean;
}

export interface BackupsView {
  /** When the folder was read (ISO, UTC). */
  checkedAt: string;
  /** Issue 373: the folder's path; null for a company in memory. */
  folder: string | null;
  /** Null: it couldn't be checked. */
  room: null | {
    /** Pacioli's copies of this company file; it prunes them itself. */
    automatic: { files: number; bytes: number };
    /** Issue 376: the same, made while this file was marked as a copy. */
    ofCopies: { files: number; bytes: number };
    /** What else is in the folder; Pacioli never removes it. */
    other: { files: number; bytes: number };
  };
}

/* Issue 233 round 2: a budget's approval (agent-tools/budgets/budgetApproval.ts). */

/** How a budget stands; `setBefore`: stored before budget approvals. */
export type BudgetStatus = 'draft' | 'official' | 'superseded' | 'setBefore';

export interface BudgetChangeMonth {
  period: string;
  before: string | null;
  after: string | null;
  difference: string;
}

export interface BudgetChange {
  account: string;
  costCenter: string | null;
  project: string | null;
  rootType: string | null;
  /** The year's amount in the budget it revises; null when new there. */
  before: string | null;
  /** The year's amount in this draft; null when dropped from it. */
  after: string | null;
  difference: string;
  /** The same year's amount in other months. */
  moved: boolean;
  /** Only the months that change. */
  months: BudgetChangeMonth[];
}

/** Issue 403: amounts are whole đồng; what the paper doesn't have is absent. */
export interface CustomsSlipFacts {
  slipNo: string;
  date: string;
  vat: string;
  duty?: string;
  otherTaxes?: string;
  paidBy: string;
}
export interface CustomsApprovalFacts {
  declarationNo: string;
  date?: string;
  party?: string;
  goods?: {
    goods: string;
    customsValue: string;
    duty?: string;
    otherTaxes?: string;
    vat: string;
    bill?: string;
    billShare?: string;
  }[];
  /** Of the goods together. */
  vat?: string;
  entry?: string;
  slips?: CustomsSlipFacts[];
  /** A later slip, approved by itself. */
  slip?: CustomsSlipFacts;
  vatPaid: string;
  status: string | null;
  entries: {
    name: string;
    status: 'posted' | 'draft' | 'cancelled' | 'missing';
  }[];
}
/** Issue 403: a declared import on the purchase list. */
export interface ListedImport {
  declaration: string;
  declaredOn: string;
  party: string;
  /** Null: no VAT at import, so there is no slip. */
  slip: string | null;
  /** The day from which it can be deducted. */
  day: string;
  /** The return it is on. */
  period: string | null;
  net: string;
  vat: string;
}
export interface ListedImports {
  rows: ListedImport[];
  net: string;
  vat: string;
  /** In the net of the bills on this list, and in `net` or on another return. */
  onBills: string;
  /** The list with them: [23] and [24], for a whole filing period. */
  total: { net: string; vat: string };
  note: string;
}
/** Issue 403: customs papers that name a journal entry. */
export interface CustomsOfEntry {
  declarationNo: string;
  /** It booked the declaration's VAT, or paid one of its slips. */
  part: 'entry' | 'payment';
}

export interface BudgetApprovalFacts {
  name: string;
  fromDate: string | null;
  toDate: string | null;
  description: string | null;
  /**
   * The budget it revises, as it stands now; null for a new budget. Once
   * superseded (by this revision's approve, or another's), officialSince
   * and approvedBy still say what it was (verifier 233b S3-2).
   */
  revises: {
    name: string;
    status: BudgetStatus | null;
    officialSince: string | null;
    approvedBy: string | null;
    supersededBy: string | null;
    supersededAt: string | null;
  } | null;
  /** The budget's status now (null: it was discarded). */
  status: BudgetStatus | null;
  /** Per account (cost centre, project): the year, what changes. */
  changes: BudgetChange[];
  /**
   * Accounts the same in both (a revision only). Counted in accounts, as the
   * Budgets card counts them: one over several centres or projects is one.
   */
  unchanged: number;
  /** How many accounts change (a revision), or the draft's accounts. */
  accountsChanging: number;
  /** Income and expenses only; net is the profit. */
  totals: {
    income: { before: string | null; after: string; difference: string | null };
    expense: {
      before: string | null;
      after: string;
      difference: string | null;
    };
    net: { before: string | null; after: string; difference: string | null };
  };
  /** A draft that revises nothing: the year's budgets already in force. */
  officialBeside: string[];
  /** Its base was superseded since (the decide refuses an approve). */
  baseSuperseded: { base: string; by: string | null } | null;
}

/**
 * Issue 450: bills dated after the change to the deduction method, for what
 * came before it. `sales` are the bills, `delivered` the day the goods came,
 * `vat` and `net` of that part. In none of the figures.
 */
export interface BoughtBeforeDeduction {
  /** The first day on the deduction method. */
  since: string;
  /** Billed in this period: their VAT is on this return. */
  here?: SalesAcross;
  /** Billed before it; `vat`: what [22] can have of theirs, by the books. */
  still?: SalesAcross & {
    /** Taken off 1331 for some of `sales`; the books don't say which. */
    offForSome?: string;
  };
  /** Billed soon after the change; the books don't say when it came. */
  maybe?: {
    count: number;
    vat: string;
    currency: string;
    /** All of them, as in the other two lists. */
    bills: { name: string; party: string; invoiceDate: string; vat: string }[];
  };
  /** For the agent, in English. */
  message: string;
}

/** Issue 226: a payment of VAT that was withheld for foreign contractors. */
export interface ContractorTaxDay {
  parties: string[];
  amount: string;
  day: string;
  entry: string;
  /** The payment names no contractor: theirs as Pacioli reads the books. */
  isRead: boolean;
}
/** When the contractors' VAT was paid to the State; in none of the figures. */
export interface ContractorTaxDays {
  /** On this return, and not paid by the books; the figures without it. */
  unpaid?: {
    parties: string[];
    amount: string;
    without: { '24': string; '25': string; '40': string; '43': string };
  };
  /** On this return, paid after its period. */
  later?: ContractorTaxDay[];
  /** On an earlier return, paid in this period. */
  earlier?: ContractorTaxDay[];
  /** For the agent, in English. */
  message: string;
}

/** Issue 258: a sale delivered in one VAT period and invoiced in another. */
export interface SaleAcross {
  name: string;
  party: string;
  invoiceDate: string;
  /** The last day some of it was delivered: in the period, or before it. */
  delivered: string;
  vat: string;
  /** Before tax, in the currency of `vat` (issue 336). */
  net: string;
}
export interface SalesAcross {
  count: number;
  vat: string;
  net: string;
  currency: string;
  /** At most 50. */
  sales: SaleAcross[];
}
export interface GoodsNotInvoiced {
  count: number;
  /** At most 50. */
  shipments: {
    name: string;
    party: string;
    date: string;
    partly?: PartlyInvoiced;
  }[];
  /** Shipments with less than 1% of an item left; not in `count`. */
  small?: SmallRests;
  /** What to do about `partly`, then the sentence of `small`. */
  words?: { en: string; vi: string; pl: string };
}
/** A shipment that posted invoices have a part of, and what is left of it. */
export interface PartlyInvoiced {
  invoices: string[];
  /** In the stock unit; only goods that have something left. */
  goods: { item: string; rest: number; shipped: number }[];
}
/** Documents with less than 1% of an item left, not in whole pieces. */
export interface SmallRests {
  count: number;
  /** Together, before tax. */
  amount: string;
  documents: string[];
  words: { en: string; vi: string; pl: string };
}
/** What a VAT return asks about them; in none of its figures. */
export interface SalesAcrossPeriods {
  invoicedLater?: SalesAcross;
  /**
   * Issue 336: delivered in the period, while the company deducted VAT, and
   * invoiced when it paid VAT on revenue: on no return of this form.
   */
  beforeDirect?: SalesAcross;
  /** The same as a question: nobody said when these were delivered. */
  maybeBeforeDirect?: SalesAcross & { since: string };
  /** Not asked: the agent gave a day (`delivered`) after the change. */
  saidAfterDirect?: SalesAcross & { since: string };
  deliveredEarlier?: SalesAcross;
  /** Delivered while VAT was on revenue, invoiced in the period. */
  beforeDeduction?: SalesAcross;
  notInvoiced?: GoodsNotInvoiced;
  message: string;
}

/** Issues 405, 409: a shipment or an invoice, the other side in another year. */
export interface GoodsDocument {
  name: string;
  party: string;
  date: string;
  /** Of these goods when they were shipped; none for goods not shipped. */
  cost?: string;
  /** Before tax, less what was credited; none for goods not invoiced. */
  revenue?: string;
  /** The invoices of a shipment, or the shipments of an invoice. */
  others?: { name: string; date: string }[];
  /** Some of the goods came back on this day, after the year. */
  cameBack?: string;
  /** The invoice of the year was credited on this day, after the year. */
  credited?: string;
  /** A draft of the missing side. */
  draft?: string;
  /**
   * On the other list, of the same customer and item: these may be the same
   * goods, without a link. At most five, of `maybeSameCount`.
   */
  maybeSame?: string[];
  maybeSameCount?: number;
  /** On `notInvoiced`: invoices have a part of it. */
  partly?: PartlyInvoiced;
}
export interface GoodsAcross {
  count: number;
  cost?: string;
  revenue?: string;
  documents: GoodsDocument[];
  words: { en: string; vi: string; pl: string };
}
/** Goods shipped and invoiced on two sides of the year's last day. */
export interface GoodsAcrossYearEnd {
  lastDay: string;
  currency: string;
  /** Shipments. */
  invoicedLater?: GoodsAcross;
  notInvoiced?: GoodsAcross;
  /** Invoices. */
  shippedLater?: GoodsAcross;
  notShipped?: GoodsAcross;
  /** Less than 1% of an item: on none of the lists above. */
  smallNotInvoiced?: SmallRests;
  smallNotShipped?: SmallRests;
}

/** Issues 208, 404: goods in a place, with a value that doesn't fit them. */
export interface StockOffRow {
  item: string;
  location: string;
  batch?: string;
  quantity: number;
  value: string;
  /** No units here, but some in these other places. */
  elsewhere?: string[];
  /** Units that left this place after the day; and what is there `asOf`. */
  leftSince?: { units: number; asOf: string; quantity: number; value: string };
}
export interface StockOffRows {
  count: number;
  /** How many of them have units that left since. */
  leftSinceCount?: number;
  /** Signed; the words have it without the sign. */
  amount: string;
  rows: StockOffRow[];
  words: { en: string; vi: string; pl: string };
}
/** Stock that doesn't fit its value, or the stock accounts. */
export interface StockOffValue {
  date: string;
  currency: string;
  noGoods?: StockOffRows;
  noGoodsBelow?: StockOffRows;
  belowNothing?: StockOffRows;
  fewerThanNone?: StockOffRows;
  /** What to do first, in a sentence or two. */
  ask: { en: string; vi: string; pl: string };
  /** Some goods left since: nothing is entered for those lines. */
  leftSinceWords?: { en: string; vi: string; pl: string };
  /** How a value in the stock is put right, for lines whose goods didn't. */
  wayOut?: { en: string; vi: string; pl: string };
  notInAccounts?: {
    /** The stock's value less the stock accounts'. */
    difference: string;
    /** What the movements make of it; with them only. */
    explained?: string;
    count?: number;
    oneWayMovements?: {
      name: string;
      date: string;
      movementType: string;
      line: number;
      item: string;
      quantity: number;
      fromLocation: string;
      toLocation: string;
    }[];
    words: { en: string; vi: string; pl: string };
    /** What puts it right. */
    steps: { en: string; vi: string; pl: string };
  };
}

/* Issue 308: recurring documents' periods that nobody billed or booked. */

/** `about`: the closed day, account, party or last day of the 8% rate. */
export interface RecurringCause {
  is:
    | 'closed'
    | 'again'
    | 'account'
    | 'party'
    | 'vatCut'
    | 'taxSide'
    | 'exempt'
    | 'other';
  about: string | null;
}

export interface RecurringAnswerView {
  answer: 'dismissed' | 'undone';
  /** Null: on the template's end. */
  how: 'elsewhere' | 'notNeeded' | null;
  /** The document it was entered as, when the person named one. */
  document: string | null;
  /** Null: on the template's end, not on a period. */
  period: string | null;
  /** The change that ended the template, when it is on that. */
  auditRecord: string | null;
  note: string;
  by: string;
  at: string;
}

/**
 * - `skipped`: refused, with its `cause`.
 * - `notRun`: due, and nobody drafted it.
 * - `discarded`: its draft is gone.
 * - `notAsked`: its draft waits, and no request for approval does.
 * - `declined`: as notAsked, after a person said no.
 * - `notPosted`: approved, and the agent didn't post it.
 */
export type RecurringOpenWhy =
  | 'skipped'
  | 'notRun'
  | 'discarded'
  | 'notAsked'
  | 'declined'
  | 'notPosted';

export interface RecurringOpenPeriod {
  period: string;
  /** Whom it is for: its draft's, else the template's on that day. */
  party: string | null;
  why: RecurringOpenWhy;
  /** Of a skipped one: why, as the books are today. */
  cause: RecurringCause | null;
  document: string | null;
  /** Sales entered by hand that may be this period's: the person decides. */
  maybe: { name: string; date: string; posted: boolean; party: string }[];
}

/** An agent ended it: no more periods come. */
export interface RecurringStopped {
  how: 'switchedOff' | 'endedEarlier';
  day: string;
  agent: string | null;
  reason: string | null;
  auditRecord: string;
  /** The last date it would now draft; null: none, or switched off. */
  lastDate: string | null;
}

export interface RecurringOpenTemplate {
  template: string;
  documentType: 'SalesInvoice' | 'PurchaseInvoice' | 'JournalEntry';
  /** Whom it is for now: a period drafted from now on goes to them. */
  party: string | null;
  /** Whom the open periods are for, each once. */
  parties: string[];
  /** One period's amount before tax, when the body gives it. */
  each: { amount: string; currency: string } | null;
  /** An entry with wages, tax or insurance that is owed. */
  isOwed: boolean;
  open: RecurringOpenPeriod[];
  stopped: RecurringStopped | null;
  /** What a person said, the newest first; `undone` ones aren't here. */
  answered: RecurringAnswerView[];
}

export interface RecurringOpenView {
  templates: RecurringOpenTemplate[];
}
