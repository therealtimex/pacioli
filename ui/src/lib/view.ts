/**
 * Pacioli approval UI: what the pages show, derived only from what the
 * approver API returns (the stored summary and the stored snapshots). Nothing
 * here reads a live draft: the approver sees what was hashed.
 *
 * Kept free of Vue and the DOM so `yarn test` can check it under Node.
 */
import type {
  ClosedOrderView,
  RestStaysView,
} from '../../../agent-tools/viewTypes';
import type { RestrictionReleaseFacts } from './restrictions';
import { formatDay, translate } from './i18n';
import type { Lang } from './i18n';
import {
  currencyDecimals,
  formatAmount,
  sumUnits,
  toUnits,
  unitsToString,
} from './money';
import {
  isStockSchema,
  stockLines,
  stockPosting,
  stockPostedTotal,
} from './stock';
import type { StockLine } from './stock';
import type { CloseApproval, OtherEntry, VnCloseFacts } from './vnClose';
import type { DistributionCheck } from './distributionChecks';
import type { VatWrongSideMark } from './vatSide';
import type {
  ApprovalView,
  BatchView,
  RejectedBeforeView,
  SessionSignIn,
} from '../../../agent-tools/viewTypes';
import type { WontPost } from './statusShown';
import { withdrawnAs } from './withdraw';
export type { ApprovalView, RejectedBeforeView };
import type { NotesShown } from './notesShown';
import type {
  BudgetApprovalFacts,
  CustomsApprovalFacts,
  CustomsOfEntry,
  DistributionStale,
} from '../../../agent-tools/viewTypes';
import type {
  AnswersBeside,
  DocumentFacts,
  FctGoodsNoteView,
  Overview,
  PaymentMoney,
  PaymentSettleView as PaymentSettle,
  RefundCheckView,
  ReplacementView as Replacement,
  ReturnNoteView,
  RulesView,
} from '../../../agent-tools/viewTypes';

/* ------------------------------------------------------------------ */
/* API shapes (as returned by agent-tools/approverHttp.ts)            */
/* ------------------------------------------------------------------ */

export type Snapshot = Record<string, unknown>;

export interface Decision {
  decision: 'approve' | 'reject';
  approverId: string;
  approverKind: string;
  reason: string;
  decidedAt: string;
  keyId?: string | null;
  signatureValid: boolean | null;
  /**
   * #87 (lead r164): what the signature says under today's approver key.
   * earlierKey and noKey can't be checked with it: neither valid nor
   * called tampered, and they post nothing (approved again).
   */
  signatureCheck?:
    | 'valid'
    | 'invalid'
    | 'earlierKey'
    | 'noKey'
    | 'rulesDropped'
    | 'browserDropped'
    | null;
  /**
   * #11: the approver drafted it themselves in the UI and approved it
   * (stored by the approval core and covered by its signature).
   */
  selfApproved?: boolean;
  /**
   * #95: the sign-in that decided: `owner` (the company's approver key,
   * every decision before #95 included) or a named approver's `APC-…`.
   * Absent from an older server.
   */
  approverCredential?: string;
  /** r94 (contract A): the name on that sign-in; null for `owner`. */
  approverCredentialName?: string | null;
  /** #95: when that named approver's sign-in was revoked, if it was. */
  credentialRevokedAt?: string | null;
}

export interface Imbalance {
  debit: string;
  credit: string;
  cause?: string | null;
}

/** Issue 237: one open control finding beside a document. */
export interface ControlFinding {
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
  others: string[];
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
  /**
   * Issue 237 round 3b: on a document not yet posted, for a manual entry, a
   * new pair or a price rise (the page lists them once posted): the note
   * says its own figures and its link doesn't point at a line.
   */
  draft?: {
    pairs?: { debit: string; credit: string }[];
    price?: {
      item: string;
      party: string;
      currency: string;
      price: string;
      baseline: string;
      risePercent: string;
      reason: string;
    };
  };
}

/**
 * Issue 237 round 3: a dismissed finding naming the document, with its
 * dismissal (the quiet line in the note's place, Product/UX 237 r3 S3-3).
 */
export interface DismissedControlFinding extends ControlFinding {
  dismissal: {
    answer: string;
    category: string | null;
    note: string;
    by: string;
    at: string | null;
  };
}

export interface BatchSummary {
  documents: number;
  bySchema: Record<string, number>;
  /** Of those, the returns (credit and debit notes, goods sent back), when any. */
  returns?: Record<string, number>;
  dateRange: { from: string | null; to: string | null };
  accounts: { account: string; debit: string; credit: string }[];
  totals: { debit: string; credit: string };
  /** Whether the totals balance (agent r5, on master since 64b969bb). */
  balanced: boolean;
  /** Journal entries whose content, as it would post, does not balance. */
  unbalanced: ({ schemaName: string; name: string } & Imbalance)[];
  partial: { schemaName: string; name: string; note: string }[];
  /**
   * Journal lines that settle an invoice (agent WP8.3), only when there are
   * any: the entry, the invoice, the party and the amount settled.
   */
  settles?: Settlement[];
  /**
   * #21 (lib/till.ts): a till session's batch: its till section,
   * computed by the core from the item snapshots and the signed counts.
   */
  till?: import('./till').TillSection;
}

/** One journal line settling an invoice from an amount on account. */
export interface Settlement {
  schemaName: string;
  name: string;
  invoice: { schemaName: string; name: string };
  party: string | null;
  amount: string;
}

/** What one document of a batch settles, from the stored summary. */
export function settlesOf(
  summary: { settles?: Settlement[] } | null | undefined,
  item: { schemaName: string; name: string }
): Settlement[] {
  return (summary?.settles ?? []).filter(
    (s) => s.schemaName === item.schemaName && s.name === item.name
  );
}

/**
 * Issue 201: what a return of a sale partly paid with loyalty points gives
 * back, and what the customer can do with it now (agent-tools/viewTypes.ts).
 */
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
 * Issue 221: why a Vietnamese purchase invoice posts to stock and to the cost
 * of goods sold (agent-tools/viewTypes.ts).
 */
export interface ReceiptDiscount {
  receipt: string;
  posted: boolean;
  corrects?: string;
  /** Issue 221 S3: a debit note's or a receipt return's (else the invoice's). */
  kind?: 'note' | 'return';
  /** Issue 287: its VAT is in the goods' cost, less any discount. */
  vat?: true;
  /** Issue 346: what a return puts on the cost of goods sold or used. */
  carried?: string;
  /** Issue 379: off that cost; without it, onto it. */
  carriedOff?: true;
  /** Issue 337: other goods went back than a note names: what the rest change by. */
  otherLine?: string;
  /**
   * A debit note in another currency: what its own rounding and the bill's
   * differ by (signed), on the cost of goods sold.
   */
  rounding?: { amount: string; currency: string };
  /** Issue 379: with it, what a return posts for these goods: their own cost. */
  ownCost?: string;
  /** Some have no row: what all of them left the stock at. */
  ownOut?: string;
  atAverage?: true;
  rows: {
    item: string;
    location: string;
    units: number;
    left: number;
    discount: string;
    inStock: string;
    sold: string;
    back?: string;
    /** Issue 343: in the goods' cost already, since a debit note. */
    cleared?: string;
    /** Issues 287, 302: of `sold`, on accounts units were issued to. */
    issued?: { account: string; amount: string; notExpense?: true }[];
    /** Issue 302: of `sold`, on goods in stock made of the units. */
    made?: { item: string; location: string; left: number; amount: string }[];
    atNet?: number;
    rated?: number;
    /** Issue 323: a note's units still in stock there: they keep their value. */
    noted?: number;
    unbilled?: number;
    billed?: number;
    rate?: string;
    /** Issue 379: what each left the stock at, not the receipt's price. */
    leftAt?: 'average' | 'stock';
    net?: string;
  }[];
}
/** Issue 281: a later document that keeps a cost (agent-tools/viewTypes.ts). */
export interface KeepsCostRow {
  schemaName: string;
  name: string;
  date: string;
  cost: string;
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
  went?: 'SOLD' | 'USED' | 'MOVED' | 'MADE' | 'SENT_BACK';
  costWithout?: string;
  off?: string;
}
/** agent-tools/viewTypes.ts CostsOff: below 0 is too low. */
export interface CostsOff {
  sold?: string;
  used?: string;
  earlier?: { year: string; sold?: string; used?: string }[];
}
/** Issue 298: agent-tools/viewTypes.ts ContractorVatView. */
export interface ContractorVat {
  party: string;
  mayCharge: boolean;
  isReturn: boolean;
  vatInvoice?: { series: string; number: string };
  lines: { line: number; tax: string }[];
  words: { en: string; vi: string; pl: string };
  /** In a batch: the bill it is about. */
  schemaName?: string;
  name?: string;
}
/** Issue 422: agent-tools/viewTypes.ts FreeGoodsView; Month end's bills too. */
export interface FreeGoods {
  schemaName?: string;
  name?: string;
  documents: { schemaName: string; name: string }[];
  words: { en: string; vi: string; pl: string };
}
/** Issue 460: at another price; in a batch, with the bill. */
export type OtherPrice =
  import('../../../agent-tools/viewTypes').OtherPriceView & {
    schemaName?: string;
    name?: string;
  };
/** Issue 474: a bill of the same order has the goods; in a batch, with its document. */
export type OrderVat = import('../../../agent-tools/viewTypes').OrderVatView & {
  schemaName?: string;
  name?: string;
};
/** Issues 460 and 474: Month end's lists. */
export type OtherPricesLeft =
  import('../../../agent-tools/viewTypes').OtherPricesLeft;

/** Issue 330: agent-tools/viewTypes.ts KeptVatView. */
export interface KeptVat {
  bills: string[];
  documents: { schemaName: string; name: string }[];
  amount: string | null;
  unknown: boolean;
  words: { en: string; vi: string; pl: string };
  /** In a batch: the bill it is about. */
  schemaName?: string;
  name?: string;
}
/** Issue 343: agent-tools/viewTypes.ts BilledAgainView. */
export interface BilledAgain {
  receipt: string;
  units: { item: string; quantity: number }[];
  notes: string[];
  before: string[];
  words: { en: string; vi: string; pl: string };
  /** In a batch: the bill it is about. */
  schemaName?: string;
  name?: string;
}
/** Goods of its shipment that an invoice hasn't; in a batch, with the invoice. */
export type LeavesOut =
  import('../../../agent-tools/viewTypes').LeavesOutView & {
    schemaName?: string;
    name?: string;
  };
/** Issue 472; in a batch, with the document it is about. */
export type CreditedBeforeSent =
  import('../../../agent-tools/viewTypes').CreditedBeforeSentView & {
    schemaName?: string;
    name?: string;
  };
/** More than its order has left; in a batch, with the invoice. */
export type MoreThanLeft =
  import('../../../agent-tools/viewTypes').MoreThanLeftView & {
    schemaName?: string;
    name?: string;
  };
/** Issue 405; in a batch, with the document it is about. */
export type MaybeTwice =
  import('../../../agent-tools/viewTypes').MaybeTwiceView & {
    schemaName?: string;
    name?: string;
  };
/** Issue 258: agent-tools/viewTypes.ts BilledTwiceView. */
export interface BilledTwice {
  recurring: boolean;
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
  /** In a batch: the sale it is about. */
  schemaName?: string;
  name?: string;
}
/** Issue 364: agent-tools/viewTypes.ts GoodsBackView. */
export interface GoodsBack {
  kind: 'return' | 'bill' | 'note' | 'cancel';
  source: { schemaName: string; name: string };
  goods: {
    item: string;
    batch?: string;
    line?: string;
    location?: string;
    rate?: string;
    came?: number;
    goes?: number;
    notReturned?: number;
    back?: number;
    included?: number;
  }[];
  returns: { name: string; date: string }[];
  /** `note`: those of `returns` that aren't posted yet. */
  drafts?: string[];
  /** `note`: those of `returns` whose goods a bill was for (issue 452). */
  billed?: string[];
  /** `note`: took the same goods after those returns; the words name them. */
  /** Issue 425: the bill that the words name, on another document. */
  bill?: string;
  since?: { schemaName: string; name: string }[];
  /** With `since`: how to put it right, one after the other. */
  steps?: { en: string; vi: string; pl: string }[];
  words?: { en: string; vi: string; pl: string };
  above?: { en: string; vi: string; pl: string };
  /** Finding AR: a posted return, and the day its goods really left. */
  isPosted?: boolean;
  wentBackOn?: string;
  /** Issue 380: what stays off after a goods return (StaysView). */
  stays?: {
    kind: 'stock' | 'account' | 'untilSold';
    amount: string;
    item?: string;
    location?: string;
    words: { en: string; vi: string; pl: string };
  }[];
  /** Issue 426: no paper says which storage place's goods they were. */
  unsure?: { en: string; vi: string; pl: string };
  /** Issue 379: a debit note for goods at another price waits. */
  waiting?: { notes: string[]; words: { en: string; vi: string; pl: string } };
  /** In a batch: the document it is about. */
  schemaName?: string;
  name?: string;
}
/** Issue 326: agent-tools/viewTypes.ts BeforeItsBill. */
export interface BeforeItsBill {
  bill: string;
  billDate: string;
  date: string;
  amount: string | null;
  accounts: { account: string; amount: string }[];
  noneLeft: boolean;
  again?: boolean;
  why?: string;
  goesBack?: boolean;
  passed?: boolean;
  waits?: boolean;
  words: { en: string; vi: string; pl: string };
  /** In a batch: the documents dated before the bill. */
  documents?: { schemaName: string; name: string }[];
}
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
export interface ReturnGives {
  money: string;
  points: number;
  value: string;
}
export interface PointsBack {
  sale: string;
  money: string;
  program: string;
  points: number;
  value: string;
  stays?: { points: number; value: string };
  /** Issue 273: the draft's own figures, where the request's are others. */
  drafted?: ReturnGives;
  /** Issue 273: what it would give back now, no longer what was asked for. */
  now?: ReturnGives;
  lastDay: string | null;
  today: {
    program: string | null;
    use: 'ok' | 'expired' | 'none' | 'off' | 'ended' | 'usedUp';
    worth: string | null;
  } | null;
}

/**
 * Issue 197: points a sale earned that later sales used and no sale gives any
 * more, once it is cancelled or its goods are back (agent-tools/viewTypes.ts).
 */
export interface PointsSpent {
  sale: string;
  done: boolean;
  usedOn: { sale: string; points: number; value: string | null }[];
}

export type AfterTaxDiscount =
  import('../../../agent-tools/viewTypes').AfterTaxDiscount;

/**
 * Task pr1 (issue 175): each rate inside one signed tax row, from the
 * server (agent-tools/approvalTaxRates.ts); not signed. `rates` null: the
 * row's lines are at different rates and the document changed since, so the
 * row shows no rate.
 */
export interface SignedTaxRate {
  account: string;
  rate: number | null;
  rates: { rate: number; base: string | null; amount: string }[] | null;
}

/**
 * Issue 318: a signed journal entry's lines on an account in another
 * currency (the server's agent-tools/foreignLines.ts).
 */
export interface ForeignLine {
  account: string;
  currency: string;
  /** In `currency`; minus for a credit. */
  amount: string;
  rate: { perOne: string; in: string; of: string } | null;
  worked?: string;
  entered?: string;
  /** Only when it isn't `worked` or `entered`. */
  posted?: string;
}
export interface ForeignLines {
  lines: ForeignLine[];
  exchange: { kind: 'gain' | 'loss' | 'rounding'; amount: string } | null;
  /**
   * Issue 453: gain or loss of period-end rates booked before that goes back, by
   * account, as the payment is of an earlier day. Not in `exchange`.
   */
  takenBack?: { kind: 'gain' | 'loss'; amount: string; account: string }[];
}
/**
 * Whether a foreign line's other amount is posted, will be, or would have
 * been (rejected, replaced, no longer what the draft posts, or, issue 354,
 * refused if it posted now).
 */
export function foreignLinesState(
  status: string | null | undefined,
  posted: boolean,
  cantPost = false
): 'will' | 'posted' | 'would' {
  if (posted) return 'posted';
  return !cantPost &&
    ['pending', 'approved', 'partly-posted'].includes(status ?? '')
    ? 'will'
    : 'would';
}

export interface BatchItem {
  id?: string;
  position: number;
  schemaName: string;
  name: string;
  contentHash: string;
  posted: { at: string; by: string } | null;
  /** Issue 407: posted under another request, `by`. */
  postedElsewhere?: { by: string };
  /** Issue 383: the batch doesn't post it any more. */
  wontPost?: true;
  /** A per-document flag, if the API adds one. */
  balanced?: boolean;
  snapshot?: Snapshot;
  /**
   * #22: where import_csv made it from, read from the import record (not
   * signed, not part of what is approved), or null.
   */
  importSource?: import('./imports').ImportSource | null;
  /** #96: a claim document's receipt lines (not signed). */
  claimReceipts?: ClaimReceipts | null;
  /** Task pr1: its tax rows' rates, when a row mixes them (not signed). */
  taxRates?: SignedTaxRate[];
  /** Issue 133: what a discount after tax does to the tax (not signed). */
  afterTaxDiscount?: AfterTaxDiscount;
  /** Issue 318: its signed lines in another currency, from the server. */
  foreignLines?: ForeignLines;
  /** Issue 378: its rate beside the books', while it can still post. */
  rateCheck?: import('../../../agent-tools/viewTypes').RateCheckView[];
  rateCheckUnavailable?: true;
  /** Issue 201: what a return gives back in loyalty points, read live. */
  pointsBack?: PointsBack;
  /** Issue 197: earned points later sales used, read live. */
  pointsSpent?: PointsSpent;
  /** Issue 208: goods out at a cost of 0, and why, read live. */
  costsNothing?: CostsNothingRow[];
  /** Issue 326: bills entered earlier and dated later, read live. */
  beforeItsBill?: BeforeItsBill[];
  receiptDiscount?: ReceiptDiscount;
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
  /** Issue 256: the taxes Pacioli chose on it (not signed). */
  taxChosen?: TaxChosen[];
  /** Issue 237: open control findings naming it, read live; information. */
  controlFindings?: ControlFinding[];
  /** Issue 237 round 3: the dismissed ones, each with its dismissal. */
  controlFindingsDismissed?: DismissedControlFinding[];
  /** Issue 237: "control findings unavailable: <code>", when unread. */
  controlFindingsUnavailable?: string;
  /** Task fa3 (issue 246): depreciation it may book twice, read live. */
  fixedAssetWarnings?: FixedAssetWarning[];
  fixedAssetWarningsCheckedAt?: string;
  /** Task fa3: couldn't be checked (a code the page never shows). */
  fixedAssetWarningsUnavailable?: { code: string };
  /**
   * #70 B (agent r128): date, party, total and currency from the signed
   * snapshot (the server's documentFacts); absent from an older server.
   */
  date?: string | null;
  party?: string | null;
  total?: string | null;
  currency?: string | null;
  /** Issue 404: more posts than `total`, what the supplier credits. */
  supplierCredit?: true;
  isReturn?: boolean;
  /** #70 B: a payment's invoices, with what each owes now (read live). */
  settles?: PaymentSettle[];
  /** Issue 317: what to check about a refund, read live. */
  refundChecks?: RefundCheckView[];
}

/**
 * #70 B (agent r128): what a document is, a payment's invoices, a cancel's
 * replacement: the server's own shapes (agent-tools/viewTypes.ts).
 */
export type {
  DocumentFacts,
  PaymentMoney,
  PaymentSettleView as PaymentSettle,
  ReplacementView as Replacement,
  SessionSignIn,
} from '../../../agent-tools/viewTypes';

/**
 * Lead's discard rule (agent-tools/approvalEvents.ts, master c7f83aff): an
 * approved draft whose submit was refused was then discarded, so the
 * approval (or the whole batch) lapsed: it posts nothing. Recorded as an
 * event after the decision; the decision and signature are not rewritten.
 */
export interface Lapse {
  at: string;
  code: string | null;
  discarded: { schemaName: string; name: string };
  /** Who discarded the draft (the agent's id). */
  by: string | null;
  /**
   * #95: the lapse in the server's words; with `APPROVER_REVOKED` (the
   * named approver who approved it was revoked before it posted) it says
   * whose sign-in, by whom and why, and `discarded` names the document.
   * Issue 365: so with `APPROVER_SIGN_IN_UNVERIFIED` (the owner's key hasn't
   * signed the sign-in it was approved with).
   */
  message?: string | null;
  /** Issue 408: when Pacioli recorded that that sign-in's key was replaced. */
  keyReplacedAt?: string;
}

/** A submit under the approval that a core or tool rule refused. */
export interface SubmitRefusal {
  at: string;
  schemaName: string;
  name: string;
  code: string | null;
  message: string | null;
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
  /** Likewise, what it was made from, its batches and free lines. */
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
  | 'REST_COUNTED_SINCE'
  | 'REST_COUNTED_UPDATED'
  | 'REST_COUNTED_MOVED'
  /** Issue 432: other entries paid some of the invoice since. */
  | 'LESS_LEFT_POSTED'
  /** As either, but the entry pays no more than is left. */
  | 'LEFT_COUNTED_ANEW'
  /** Issue 458: its order moved since, and 8 % VAT had ended for its goods. */
  | 'SHIPPED_AFTER_CUT';

/** Issue 258: the date printed on the invoice, in the request and now. */
export interface StaleDates {
  signed: string | null;
  now: string | null;
}

/** Issue 407: whether a US sale counts as tax-exempt; null when not. */
export type Exemption = { certificate: string | null } | null;
export interface StaleExemption {
  signed: Exemption;
  now: Exemption;
}
/** Issue 407: the customer's own mark, at the request and now. */
export type StaleCustomer =
  import('../../../agent-tools/viewTypes').StaleCustomer;
/** Issue 432: what is left of a foreign invoice. */
export type StaleLeft = import('../../../agent-tools/viewTypes').StaleLeft;
export type StaleRest = import('../../../agent-tools/viewTypes').StaleRest;
/** Issue 407; in a batch, with the document it is about. */
export type ExemptionMoved =
  import('../../../agent-tools/viewTypes').ExemptionMovedView & {
    schemaName?: string;
    name?: string;
  };
/** Issue 407; in a batch, with the document it is about. */
export type ExemptTaxed =
  import('../../../agent-tools/viewTypes').ExemptTaxedView & {
    schemaName?: string;
    name?: string;
  };
/** Issue 407; in a batch, with the document it is about. */
export type TaxLeftOut =
  import('../../../agent-tools/viewTypes').TaxLeftOutView & {
    schemaName?: string;
    name?: string;
  };
type T = (key: string, params?: Record<string, string>) => string;
/** A customer's mark within a sentence. */
export const markWords = (e: Exemption, t: T) =>
  e ? exemptionWords(e, t, true) : t('taxExempt.notExempt');
/**
 * What the certificate says, "no certificate recorded", or "No"; beside what
 * it was, "Yes, no certificate recorded".
 */
export const exemptionWords = (
  e: Exemption | undefined,
  t: T,
  inSentence = false
) => {
  if (!e) return t('taxExempt.no');
  if (e.certificate) return e.certificate;
  return t(inSentence ? 'taxExempt.noCertificate' : 'taxExempt.yesBare');
};

const STALE_CAUSE_KEYS: Record<StaleCause, string> = {
  ASKED_BEFORE_NUMBERS: 'staleCause.askedBeforeNumbers',
  NUMBERS_NOT_COVERED: 'staleCause.numbersNotCovered',
  ASKED_BEFORE_DATE: 'staleCause.askedBeforeDate',
  DATE_NOT_COVERED: 'staleCause.dateNotCovered',
  DATE_CHANGED: 'staleCause.dateChanged',
  DATE_REMOVED: 'staleCause.dateRemoved',
  ASKED_BEFORE_GOODS_BATCH: 'staleCause.askedBeforeGoodsBatch',
  ASKED_BEFORE_ORIGIN: 'staleCause.askedBeforeOrigin',
  ASKED_BEFORE_REMITTANCE: 'staleCause.askedBeforeRemittance',
  GOODS_BATCH_NOT_COVERED: 'staleCause.goodsBatchNotCovered',
  GOODS_BATCH_CHANGED: 'staleCause.goodsBatchChanged',
  EXEMPTION_NOT_COVERED: 'staleCause.exemptionNotCovered',
  EXEMPTION_CHANGED: 'staleCause.exemptionChanged',
  EXEMPTION_REMOVED: 'staleCause.exemptionRemoved',
  CUSTOMER_EXEMPTION_CHANGED: 'staleCause.customerExemptionChanged',
  EXEMPTION_ASKED_AGAIN: 'staleCause.exemptionAskedAgain',
  ACCOUNT_RATE_MOVED: 'staleCause.accountRateMoved',
  RETURN_COST_NEW: 'staleCause.returnCostNew',
  RETURN_VALUE_NEW: 'staleCause.returnValueNew',
  RETURN_GOODS_MOVED: 'staleCause.returnGoodsMoved',
  LESS_LEFT_COUNTED: 'staleCause.lessLeftCounted',
  LESS_LEFT_POSTED: 'staleCause.lessLeftPosted',
  LEFT_COUNTED_ANEW: 'staleCause.leftCountedAnew',
  REST_COUNTED_SINCE: 'staleCause.restCountedSince',
  REST_COUNTED_UPDATED: 'staleCause.restCountedUpdated',
  REST_COUNTED_MOVED: 'staleCause.restCountedMoved',
  SHIPPED_AFTER_CUT: 'staleCause.shippedAfterCut',
};
export const staleCauseKey = (cause: StaleCause) => STALE_CAUSE_KEYS[cause];
/** The causes that say nobody edited the document. */
const UNEDITED: (StaleCause | undefined)[] = [
  'ASKED_BEFORE_NUMBERS',
  'ASKED_BEFORE_DATE',
  'ASKED_BEFORE_GOODS_BATCH',
  'ASKED_BEFORE_ORIGIN',
  'ASKED_BEFORE_REMITTANCE',
  'CUSTOMER_EXEMPTION_CHANGED',
  'EXEMPTION_ASKED_AGAIN',
  'ACCOUNT_RATE_MOVED',
  'RETURN_COST_NEW',
  'RETURN_VALUE_NEW',
  'RETURN_GOODS_MOVED',
  'LESS_LEFT_COUNTED',
  'LESS_LEFT_POSTED',
  'LEFT_COUNTED_ANEW',
  'REST_COUNTED_SINCE',
  'REST_COUNTED_UPDATED',
  'REST_COUNTED_MOVED',
  'SHIPPED_AFTER_CUT',
];
const isUnedited = (cause: StaleCause | undefined) => UNEDITED.includes(cause);

/**
 * r45 (agent-dev r42, master 5dce90ba): an unposted document that posts to
 * an account disabled since it was approved. Not stale (its content and
 * posting are as approved), but Post would stop at it. A batch's detail
 * gives it (pending or approved); a single approval's will too.
 */
/** Issue 215: a draft under review that posting would refuse now. */
export interface CantPost {
  schemaName: string;
  name: string;
  /** The server's words (English). */
  message: string;
  /** A return: what it returns against (its content's), to name it so. */
  returnAgainst?: string;
  /**
   * Issue 254: DISCOUNT_ACCOUNT_MISSING, RETURN_PAST_INVOICE or
   * INVOICE_SOURCE_GONE; issue 354: a journal entry's, EXCHANGE_RATE_REQUIRED
   * say; absent for goods (issue 215).
   */
  code?: string;
  /** DISCOUNT_ACCOUNT_MISSING: the discount, formatted. */
  discount?: string;
  /** Issue 354: what `message` says about an entry (cantPostWhy). */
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
export interface PostsToDisabled {
  schemaName: string;
  name: string;
  accounts: string[];
}

/** Issue 325: a price rule's discount, as a till's sales had it. */
export interface TillDiscount {
  kind: 'percentage' | 'rate' | 'amount' | 'freeItems';
  value: string;
}

export interface DatedAsInvoice {
  /** The shipment, in a batch. */
  name?: string;
  date: string;
  invoice: string;
}

/** Issue 414: an approval decided by a sign-in that still waits for the owner. */
export interface WaitsForOwner {
  approver: string | null;
  since: string | null;
  why: 'tap' | 'peopleConfirmed' | 'noPassword';
  /** A new passphrase from the owner that nobody has signed in with yet. */
  unused?: true;
}

/** Its words' key: a new passphrase nobody used isn't "signed in" yet. */
export const waitsWordsKey = (w: WaitsForOwner) =>
  w.why === 'tap' && w.unused ? 'newPassphrase' : w.why;

export interface Batch extends RulesView {
  /** Issue 268: withdrawn, asked for again after that, and what can be. */
  withdrawn?: BatchView['withdrawn'];
  afterWithdrawal?: BatchView['afterWithdrawal'];
  withdrawnNearby?: BatchView['withdrawnNearby'];
  withdraw?: BatchView['withdraw'];
  withdrawStates?: BatchView['withdrawStates'];
  moneyLater?: BatchView['moneyLater'];
  /** Task small75: with its invoice's date, as nobody gave one. */
  datedAsInvoices?: DatedAsInvoice[];
  /** Task small75: the mark of its notes, while it waits. */
  notesShown?: NotesShown;
  /** Issue 310: what people answered; never part of what is signed. */
  answersBeside?: AnswersBeside;
  /** Issue 263: apart by a payment's rounding alone, proved by the server. */
  roundedApart?: { difference: string };
  /** Issue 383: which of it a later rejection took back; read live. */
  overruled?: BatchView['overruled'];
  leftOut?: BatchView['leftOut'];
  /** Issue 383: which of it were rejected before; read live. */
  rejectedBefore?: BatchView['rejectedBefore'];
  needsPerson?: true;
  id: string;
  kind: 'batch';
  action: string;
  status: string;
  effectiveStatus: string;
  batchHash: string;
  integrity: { ok: boolean; problem?: string };
  documents: number;
  posted: number;
  /** Issue 407: how many more were posted under another request. */
  postedElsewhere?: number;
  summary: BatchSummary;
  requestedBy: string;
  requestReason: string;
  requestedAt: string;
  /**
   * #11: the person who drafted it in the approval UI (stored and signed by
   * the core); null or absent for an agent's request.
   */
  draftedBy?: string | null;
  /** Issue 182: a till batch's second maker, who asked again (absent: none). */
  alsoMadeBy?: string;
  /** Issue 199: the approver who counted and closed a cashier's session. */
  countedBy?: string;
  /** Issue 398: about the cashier's sign-in the session was opened with. */
  openedWith?: SessionSignIn;
  /**
   * Issue 199: a till batch one of its makers approved, with a second approver
   * required since: it posts nothing, and its session asks again.
   */
  needsSecondApprover?: true;
  /**
   * #95 P2: an agent's request, whom the owner said the agent drafts for
   * (`owner` or a named approver's `APC-…`; signed with the decision); null
   * when not said, or a UI draft. Absent from an older server.
   */
  draftedFor?: string | null;
  /** r94 (core-dev's contract A): the named approver's name, or null. */
  draftedForName?: string | null;
  /**
   * #87 S3 (lead r173): a till session's newer batch: who asked, for whose
   * draft, the batch it replaced; null for a first request.
   */
  askedAgain?: {
    by: string;
    at: string | null;
    draftedBy: string | null;
    earlier: { id: string; status: string; signatureCheck: string | null };
  } | null;
  /** #11: approved by the person who drafted it (signed, v3). */
  selfApproved?: boolean;
  decision: Decision | null;
  notCurrent?: {
    schemaName: string;
    name: string;
    status: string;
    /** #86: with status `pricing changed`, why. */
    pricingDrift?: string[];
    /** core r125b: with status `close out of date`, why. */
    closingStale?: ClosingStale;
    /** #86 S3-5: the same, as facts worded per language (driftWords). */
    pricingDriftFacts?: DriftFact[];
    /**
     * task g113 (d113 FU 3): with status `distribution out of date`, a
     * cooperative's income distribution posting would refuse, as facts.
     */
    distributionStale?: Approval['distributionStale'];
    /** Issue 354: only because an entry before it can't be posted now. */
    afterRefused?: true;
    /** Issue 325: why a till sale can't be taken at the price paid. */
    noProof?: 'noRecord' | 'saleChanged' | null;
  }[];
  /** Issue 325: changed after the till's sales, which post as paid. */
  pricesPaid?: {
    kind: 'rule' | 'coupon' | 'loyaltyProgram';
    name: string;
    title: string;
    item: string | null;
    atSale: TillDiscount | null;
    now: {
      state: 'changed' | 'off' | 'notApplicable';
      discount: TillDiscount | null;
    };
    changedAt: string | null;
    changedBy: string | null;
    sales: string[];
    total: string;
  }[];
  /** Issue 325: rules made or changed while the till was open. */
  changedWhileOpen?: {
    name: string;
    title: string;
    item: string;
    changedAt: string;
    changedBy: string | null;
    before: TillDiscount | null;
    isNew: boolean;
    atSale: TillDiscount;
    sales: string[];
    firstSaleAt: string;
    /** Below zero: more. */
    lessPaid: string | null;
    /** Against no rule; missing from an older Pacioli. */
    lessThanWithoutRule?: string | null;
  }[];
  /** Issue 327: a till's coupons with too few uses left for its sales. */
  couponsShort?: {
    code: string;
    limit: number;
    used: number;
    sales: string[];
    elsewhere: number;
    raiseTo: number;
    approved?: true;
  }[];
  items?: BatchItem[];
  lapsed?: Lapse | null;
  /** Issue 414: approved by a sign-in the owner hasn't confirmed yet. */
  waitsForOwner?: WaitsForOwner | null;
  submitRefusals?: SubmitRefusal[];
  /** v0.4.100: the last one of each document that is still not posted. */
  stillRefused?: SubmitRefusal[];
  /** r45: unposted items that post to an account disabled since. */
  postsToDisabled?: PostsToDisabled[];
  /** Issue 354: the ones it no longer covers, where the cause is known. */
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
  /** Issue 215: what posting would refuse now, and why; read each time. */
  cantPost?: CantPost[];
  /** Issue 258: its documents with 8 % VAT after that rate ended. */
  vatCuts?: ({ schemaName: string; name: string } & VatCutNote)[];
  /** As itemTaxNow, each with its document. */
  itemTaxesNow?: ItemTaxNow[];
  vatsNotDeclared?: ({ schemaName: string; name: string } & VatNotDeclared)[];
  /** Issue 326: its documents dated before a bill, one row per bill. */
  beforeItsBill?: BeforeItsBill[];
  /** Issue 264: its documents with goods that left at 8 %, now at 10 %. */
  vatCutsLeft?: ({ schemaName: string; name: string } & VatCutLeft)[];
  /** Issue 287: its documents with VAT on 133 this company can't deduct. */
  vatsNotDeducted?: ({ schemaName: string; name: string } & VatNotDeducted)[];
  /** Issue 321: its sales with VAT though it is paid on revenue. */
  vatsOnDirectSales?: ({
    schemaName: string;
    name: string;
  } & VatOnDirectSale)[];
  /** Issue 287: its bills whose VAT is in the cost. */
  vatsInCost?: ({ schemaName: string; name: string } & VatInCost)[];
  /** Issue 319: as an approval's, by document; display only. */
  billsWithPrepaidLines?: ({
    schemaName: string;
    name: string;
  } & PrepaidLines)[];
  invoicesWithDeferredLines?: ({
    schemaName: string;
    name: string;
  } & DeferredLines)[];
  allocationMonths?: ({
    schemaName: string;
    name: string;
  } & AllocationMonth)[];
  returnedMonths?: ({
    schemaName: string;
    name: string;
  } & ReturnedMonths)[];
  /** Issue 340: its VAT invoices entered in parts; display only. */
  partsOfInvoices?: PartOfInvoice[];
  keptVats?: KeptVat[];
  freeGoodsOf?: FreeGoods[];
  otherPrices?: OtherPrice[];
  orderVats?: OrderVat[];
  /** Issue 298: VAT on foreign contractors' bills; display only. */
  contractorVats?: ContractorVat[];
  /** Issue 293: bills its payments pay in cash (not signed). */
  cashCosts?: { schemaName: string; name: string; cashCost: CashCost }[];
  /** Issues 245, 250: display only. */
  /** Issue 379: display only. */
  opensOnlyIn?: OpensOnlyIn;
  /** Issue 420: display only. */
  countAsPaid?: {
    schemaName: string;
    name: string;
    countsAsPaid: CountsAsPaid;
  }[];
  /** Issue 420: display only. */
  heldTaxNotesIn?: {
    schemaName: string;
    name: string;
    heldTaxNotes: HeldTaxNotes;
  }[];
  /** Issue 432: display only. */
  foreignPaidBefores?: {
    schemaName: string;
    name: string;
    foreignPaidBefore: ForeignPaidBefore;
  }[];
  writeOffsOnto?: {
    schemaName: string;
    name: string;
    writeOffOnto: WriteOffOnto;
  }[];
  depreciationsLeftOut?: {
    schemaName: string;
    name: string;
    depreciationLeftOut: DepreciationLeftOut;
  }[];
  /** Issue 438: display only. */
  payrollMonths?: {
    schemaName: string;
    name: string;
    payrollMonth: PayrollMonth;
  }[];
  billedAgains?: BilledAgain[];
  /** Issue 258: recurring sales billed by hand too; display only. */
  billedTwices?: BilledTwice[];
  /** Issue 405: as maybeTwice, each with its document. */
  maybeTwices?: MaybeTwice[];
  /** As leavesOut, each with its document. */
  leavesOuts?: LeavesOut[];
  /** Issue 472: as creditedBeforeSent, each with its document. */
  creditedBeforeSents?: CreditedBeforeSent[];
  /** As moreThanLeft, each with its document. */
  moreThanLefts?: MoreThanLeft[];
  /** Issue 407: as exemptionMoved, each with its document. */
  exemptionsMoved?: ExemptionMoved[];
  /** Issue 407: as taxLeftOut, each with its document. */
  taxesLeftOut?: TaxLeftOut[];
  /** Issue 407: as exemptTaxed, each with its document. */
  exemptsTaxed?: ExemptTaxed[];
  /** Issue 364: as goodsBack, each with its document. */
  goodsBacks?: GoodsBack[];
  /** Issue 382: as fctGoods, each with its journal entry. */
  fctGoods?: (FctGoodsNoteView & { name: string })[];
  /** Issue 384: as an approval's, by document. */
  returnNotes?: (ReturnNoteView & { name: string })[];
  /** Issue 265: its cooperative distributions, the split to be checked. */
  distributionSplits?: {
    schemaName: string;
    name: string;
    fiscalYear: string;
    note: string;
    /** Posting would refuse it: its own line says why. */
    outOfDate?: true;
    notSeparable?: true;
  }[];
  /** Issue 265: its sales with a member and no agreement on their day. */
  memberAgreementsMissing?: {
    schemaName: string;
    name: string;
    party: string;
    date: string;
    original?: string;
    income?: 'party' | 'nobody' | 'several';
    nothingIn?: string;
  }[];
  /** Task vn12: its opening entries, as a single approval's openingBeside. */
  openingsBeside?: ({ name: string } & OpeningBeside)[];
  /** Issue 237: how many items have open control findings. */
  controlFindings?: { documents: number };
  controlFindingsUnavailable?: string;
  /** Issue 237: the checked documents not checked; `all` when every one. */
  controlFindingsNotChecked?: { documents: number; all: boolean };
  /** Task fa3 (issue 246): the drafts warned, and those not checked, apart. */
  fixedAssetWarningsIn?: { documents: number; names: string[] };
  fixedAssetWarningsUnavailableIn?: { documents: number; names: string[] };
  /**
   * r29 (master 87daa889): a later batch replaced this one (a till session
   * asked for again); this one can no longer be decided.
   */
  supersededBy?: string | null;
}

/** Issue 264: the server's VatCutLeft (agent-tools/vatCutLeft.ts). */
export interface VatCutLeft {
  /** The VAT invoice is already issued: corrected itself, not drafted again. */
  issued: boolean;
  lines: {
    line: number;
    of: 'shipment' | 'stated';
    /** Only part of the line had left by the rate's last day. */
    part: boolean;
    words: { en: string; vi: string; pl: string };
  }[];
}

/** Issue 287: the server's note (agent-tools/vatNotDeducted.ts). */
export interface VatNotDeducted {
  who: 'micro' | 'household' | 'landlord' | 'direct';
  /** The micro-enterprise's tax group on the day, else null. */
  group: number | null;
  /** What the entry puts on 133, in the company's currency. */
  amount: string;
  /** The income tax is on profit, so it comes out too high. */
  incomeTax: boolean;
  /** The recurring template it was drafted from. */
  template: string | null;
}

/** Issue 301: a bill's part in another year's costs (agent-tools/lateBills.ts). */
export interface LateBill {
  document: string;
  state: 'open' | 'waiting' | 'incomplete' | 'olderVersion' | 'accountant';
  entries: string[];
  words: { en: string; vi: string; pl: string };
}

/** Receipts with a bill's part in the wrong place (agent-tools/wrongAmounts.ts). */
export interface WrongAmountLine {
  state:
    | 'open'
    | 'corrected'
    | 'correctedLater'
    | 'correctsEarlier'
    | 'cancelled'
    | 'price'
    | 'amountUnknown'
    | 'cantTell';
  receipts: string[];
  documents: string[];
  entries: { name: string; date: string }[];
  possible: { name: string; date: string; text: string }[];
  words: { en: string; vi: string; pl: string };
}
export interface WrongAmountList {
  /** Without those that are corrected. */
  count: number;
  lines: WrongAmountLine[];
  advice: { en: string; vi: string; pl: string } | null;
  /** The advice by subject, a paragraph each. */
  steps: { en: string; vi: string; pl: string }[];
}

/** Issue 321: the server's note (agent-tools/vatOnDirectSale.ts). */
export interface VatOnDirectSale {
  who: 'micro' | 'household' | 'landlord' | 'direct';
  /** The VAT it books on 33311, in the company's currency. */
  amount: string;
  /** The number of the VAT invoice the customer has already. */
  issued: string | null;
  /** The day that decides: of delivery when it is known. */
  date: string;
  /** Only the accountant can say which VAT it has: change nothing. */
  ask: 'askMethod' | 'askTaxpayer' | null;
  /** In the year after the change, when the day of delivery isn't known. */
  since: { day: string; taxpayer: boolean } | null;
  /** The till session it was sold in. */
  till: string | null;
  /** The recurring template it was drafted from. */
  template: string | null;
  /** Its items whose tax puts VAT on every sale; `group`: with one too. */
  items: {
    item: string;
    group: string | null;
    priceLists: string[];
    pricingRules: string[];
  }[];
}

/** Issue 345: agent-tools/dateGoes.ts, on the cancel of a journal entry. */
export interface DateGoes {
  entry: string;
  date: string;
  accounts: { account: string; latest: string }[];
  replacement: string | null;
  note: string;
}

/** Issue 293: agent-tools/notByBank.ts, purchases not paid by bank. */
export type NotByBankReason =
  | 'paidInCash'
  | 'pastDue'
  | 'dueSoon'
  | 'paidByBankLater'
  | 'noDueDate'
  | 'otherAccount'
  | 'writtenOff'
  | 'paymentNamesNoBill'
  | 'debitNote'
  | 'offTwicePastDue'
  | 'offTwiceCash'
  | 'olderRule'
  | 'householdRule';
export interface NotByBankRow {
  bill: string;
  party: string;
  taxId: string | null;
  invoiceNumber: string | null;
  day: string;
  dueDate: string | null;
  total: string;
  amount: string;
  vat?: string;
  cost?: string;
  reason: NotByBankReason;
  on: string;
  paidBy: { schemaName: string; name: string }[];
  method?: string;
  account?: string;
  /** The entry pays partly in cash, so it takes no answer as it is. */
  withCash?: true;
  /** Issue 298: a contractor now, not yet when this period's return was due. */
  deductedIn?: string;
  /** Paid by bank by this day, the part keeps its VAT. */
  payBy?: string;
  /** The supplier was paid for no bill: it may have been for this one. */
  maybePaid?: true;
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
/** Issue 293, for Home: PayByBankView of agent-tools/viewTypes.ts. */
export interface PayByBank {
  period: string;
  late: number;
  soon: number;
  total: string;
  payBy: string;
  drafted: number;
}
export interface NotByBank {
  from: string;
  to: string;
  off: { rows: NotByBankRow[]; total: string };
  back: { rows: NotByBankRow[]; total: string };
  toCheck: NotByBankRow[];
  /** What a bank payment still saves; only in the running period. */
  inTime?: {
    rows: NotByBankRow[];
    late: number;
    soon: number;
    total: string;
    payBy: string | null;
  };
  /** Cash to a supplier of such a purchase, for no bill; absent with none. */
  namesNoBill?: {
    party: string;
    amount: string;
    /** The last of them. */
    on: string;
    paidBy: { schemaName: string; name: string }[];
    /** Of an account that doesn't say cash or bank. */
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
  unread?: 'currency';
  note: string;
}
/** Issue 379: the oldest Pacioli that opens the file once it is posted. */
export interface OpensOnlyIn {
  needs: string;
}

/** Issue 420: invoices that the nearest whole amount pays in full. */
export interface CountsAsPaid {
  invoices: string[];
  /** The rounding difference, and the account that it goes to. */
  amount: string;
  account: string;
  more: boolean;
  tax: { amount: string; from: string; to: string; back: boolean }[];
  date: string;
  earlierMonth: boolean;
  needs: string | null;
  note: string;
}
/** Issue 420: a settlement of invoices whose tax waited for the payment. */
export interface HeldTaxNotes {
  back: { amount: string; from: string; to: string }[];
  invoices: { schemaName: string; name: string }[];
  date: string;
  unknown: { schemaName: string; name: string; payments: string[] }[];
  note: string;
}
/** Issue 445: totals in VND; null: it would be one person's amount. */
export interface PaidEarlierTotals {
  people: number;
  paid: string | null;
  taxWithheld: string | null;
}
/** Issue 438: a payroll draft whose month has another, or by older rules. */
export interface PayrollMonth {
  /** YYYY-MM. */
  month: string;
  already: {
    name: string;
    status: 'Posted' | 'Draft';
    /** How many of the draft's people are in it; null: not known. */
    people: number | null;
  }[];
  /** Paid in the same calendar month to some of the same people. */
  together?: {
    month: string;
    people: number;
    /** null: it would be one person's amount. */
    missing: string | null;
    isOneRunPossible: boolean;
    entries: { name: string; status: 'Posted' | 'Draft' }[];
  };
  /** May have been paid in one month: a day of payment is missing. */
  dayMissing?: {
    month: string;
    entries: string[];
    /** Those without a day, the draft too. */
    without: string[];
    isOwn: boolean;
  }[];
  /** What the agent gave as paid earlier in the month. */
  told?: PaidEarlierTotals & {
    month: string;
    unknown: number;
    otherPerson: number;
    differs?: { told: PaidEarlierTotals; inPacioli: PaidEarlierTotals };
  };
  older?: {
    employeeInsurance: string;
    employerInsurance: string;
    tradeUnionFee: string;
    taxTooMuch: string;
  };
  note: string;
}
/** Issue 432: foreign invoices with a payment that Frappe Books recorded. */
export interface ForeignPaidBefore {
  tooMuch: {
    schemaName: string;
    name: string;
    currency: string;
    payments: string[];
    left: string;
    more: string;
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
    /** The payments after the day of the rates. */
    payments: string[];
    atOne?: true;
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
/** Issue 245: a write-off onto cash or what a customer or supplier owes. */
export interface WriteOffOnto {
  account: string;
  kind: 'cash' | 'receivable' | 'payable';
  amount: string;
  tooHigh: boolean;
  note: string;
}
/** Issue 250: assets that a month's depreciation leaves out. */
export interface DepreciationLeftOut {
  month: string;
  date: string;
  assets: {
    asset: string;
    name: string;
    kind:
      | 'missing'
      | 'soldLater'
      | 'disposalDrafted'
      | 'draftedLater'
      | 'heldLater';
    amount: string | null;
    disposal?: { entry: string; date: string };
    entries?: string[];
    nextYear?: boolean;
  }[];
  count: number;
  note: string;
}
/** Issue 293: what paying bills in cash may cost, before the payment. */
export interface CashCost {
  bills: {
    bill: string;
    party: string;
    day: string;
    invoiceNumber: string | null;
    total: string;
    amount: string;
    vat: string | null;
    cost: string | null;
    sameDay: string[];
    check?: 'debitNote' | 'olderRule' | 'householdRule';
  }[];
  vat: string | null;
  cost: string | null;
  household: boolean;
  paidBefore: boolean;
  note: string;
}

/** Issue 319: a bill's lines paid in advance (agent-tools/prepaidLine.ts). */
export interface PrepaidLines {
  account: string;
  lines: number[];
  amount: string;
  currency: string;
  words: { en: string; vi: string; pl: string };
}
/** Issue 319: an invoice's, for income in advance (deferredLine.ts). */
export interface DeferredLines extends PrepaidLines {
  unpaid?: { amount: string; words: PrepaidLines['words'] };
  taxOnRevenue?: PrepaidLines['words'];
}
/** Issue 319: a schedule's month (agent-tools/allocationMonth.ts). */
export interface AllocationMonth {
  schedule: string;
  amount: string;
  source: { schemaName: string; name: string } | null;
  words: { en: string; vi: string; pl: string };
  above?: true;
  earlierYear?: { en: string; vi: string; pl: string };
  taxOnRevenue?: { en: string; vi: string; pl: string }[];
  sourceApproval?: {
    approverId: string | null;
    decidedAt: string | null;
    requestReason: string;
    draftedBy: string | null;
  };
}
/** Issue 319: months a return leaves booked (agent-tools/returnedMonths.ts). */
export interface ReturnedMonths {
  schedule: string;
  source: { schemaName: string; name: string };
  returns?: string[];
  /** The linked entry it spreads (agent-tools/linkedSchedules.ts). */
  entry?: string;
  words: { en: string; vi: string; pl: string };
  /** With `entry`: what to do before the return is approved, and by whom. */
  first?: {
    by: 'agent' | 'accountant';
    words: { en: string; vi: string; pl: string };
  };
}
/** Issue 340: a VAT invoice entered in parts (agent-tools/partOfInvoice.ts). */
export interface PartOfInvoice {
  series: string;
  number: string;
  parts: string[];
  together: string | null;
  currency: string;
  /** Issue 465: the one of them without a goods receipt. */
  rest?: string;
  toCome?: { item: string; units: number }[];
  /** The account that has their amount until they come in. */
  waitsOn?: string;
}
/** Issue 287: a bill's VAT in its cost (agent-tools/vatInCost.ts). */
export interface VatInCost {
  who: 'micro' | 'household' | 'landlord' | 'direct';
  group: number | null;
  /** The bill's VAT, in the company's currency; posted, less its notes'. */
  amount: string;
  /** Issue 364: posted, with debit notes: what it was before them. */
  before?: string;
  /** Issue 351: what of it the company pays to the tax office itself. */
  selfOwed: string | null;
  /** Goods that would leave something on 3389. */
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
    /** What would stay, signed: more than nothing when the bill is dearer. */
    amount: string | null;
    /** Issue 434: the bill's currency, where it isn't the company's. */
    byRate?: string;
  }[];
  /** VAT on goods that left in an earlier financial year. */
  earlierYear: string | null;
}

/** Lines without tax whose item has one now (agent-tools/itemTaxNow.ts). */
export type ItemTaxNow =
  import('../../../agent-tools/viewTypes').ItemTaxNowView & {
    /** In a batch: which document it is about. */
    schemaName?: string;
    name?: string;
  };

/** Issue 462: the server's VatNotDeclaredNote (agent-tools/fuelVat.ts). */
export interface VatNotDeclared {
  /** The question and the rule, once above the lines. */
  about: { en: string; vi: string; pl: string };
  lines: {
    line: number;
    of: 'shipment' | 'stated' | 'invoice';
    words: { en: string; vi: string; pl: string };
  }[];
}

/** Issue 258: the server's VatCutNote (agent-tools/vatCut.ts). */
export interface VatCutNote {
  side: 'sales' | 'purchase';
  /** Whether any line's day is after the rate's last day. */
  ended: boolean;
  lines: {
    line: number;
    item: string;
    /** The day that decides, and whose it is. */
    day: string;
    of: 'shipment' | 'stated' | 'invoice';
    ended: boolean;
    words: { en: string; vi: string; pl: string };
  }[];
}

/** Task vn12: the server's OpeningBesideView (agent-tools/openings.ts). */
export interface OpeningBeside {
  others: { name: string; date: string; submitted: boolean }[];
  both: {
    account: string;
    party: string | null;
    /** Debit positive, credit negative. */
    here: string;
    there: string;
    entry: string;
  }[];
  stock:
    | { why: 'openings'; entries: string[] }
    | { why: 'receipts'; here: boolean; value: string; receipts: string[] }
    | null;
}

/**
 * #86 S3-5 (Product/UX r168): a pricing drift line as facts, worded per
 * language on the page (the server's DriftFact).
 */
export type DriftFact =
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

export interface Approval extends RulesView {
  /** Issue 268: withdrawn, asked for again after that, and what can be. */
  withdrawn?: ApprovalView['withdrawn'];
  afterWithdrawal?: ApprovalView['afterWithdrawal'];
  withdrawnNearby?: ApprovalView['withdrawnNearby'];
  withdraw?: ApprovalView['withdraw'];
  withdrawStates?: ApprovalView['withdrawStates'];
  moneyLater?: ApprovalView['moneyLater'];
  /** Task small75: with its invoice's date, as nobody gave one. */
  datedAsInvoice?: DatedAsInvoice;
  /** Task small75: the mark of its notes, while it waits. */
  notesShown?: NotesShown;
  /** Issue 310: what people answered; never part of what is signed. */
  answersBeside?: AnswersBeside;
  id: string;
  schemaName: string;
  name: string;
  action: 'submit' | 'cancel' | string;
  status: string;
  effectiveStatus: string;
  current: boolean;
  snapshotValid: boolean;
  contentHash: string;
  currentContentHash: string | null;
  documentStatus: string | null;
  requestedBy: string;
  requestReason: string;
  requestedAt: string;
  /**
   * #11: the person who drafted it in the approval UI (stored and signed by
   * the core); null or absent for an agent's request.
   */
  draftedBy?: string | null;
  /**
   * #95 P2: an agent's request, whom the owner said the agent drafts for
   * (`owner` or a named approver's `APC-…`; signed with the decision); null
   * when not said, or a UI draft. Absent from an older server.
   */
  draftedFor?: string | null;
  /** r94 (core-dev's contract A): the named approver's name, or null. */
  draftedForName?: string | null;
  /** #87 (Product/UX r168): who pressed in the approval UI. */
  askedBy?: string | null;
  /** #87: asked for again in the UI after an earlier request. */
  askedAgain?: {
    by: string;
    at: string | null;
    draftedBy: string | null;
    earlier: { id: string; status: string; signatureCheck: string | null };
  } | null;
  /** #87 S3-4: a newer request for the same document and action. */
  askedAgainAs?: string | null;
  /** #11: approved by the person who drafted it (signed, v3). */
  selfApproved?: boolean;
  decision: Decision | null;
  posted: { at: string; by: string } | null;
  snapshot: Snapshot;
  /** Set when the content, as it would post, does not balance (agent r5). */
  imbalance: Imbalance | null;
  lapsed?: Lapse | null;
  /**
   * Issue 414 U3: approved by an approver with a password whom the owner has
   * to confirm (again) first; it posts nothing until then.
   */
  waitsForOwner?: WaitsForOwner | null;
  submitRefusals?: SubmitRefusal[];
  /**
   * r45: the document posts to an account disabled since (agent-dev's next
   * round gives it on a single approval's detail).
   */
  postsToDisabled?: PostsToDisabled[];
  /** Issue 354: why it no longer covers its draft, when that is known. */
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
  /** Issue 215: what posting would refuse now, and why; read each time. */
  cantPost?: CantPost[];
  /**
   * #86 (lead r165): posting would refuse it though its rows are the same
   * (a pricing rule, coupon or loyalty program changed, switched off or
   * used up); the server's words. The approval is then `stale`.
   */
  /**
   * core r125 (issue 118): a year-end close that posting would refuse as stale:
   * the code and the server's English clause ("since it was drafted, …").
   */
  closingStale?: ClosingStale;
  /**
   * task d113 (issue 113 C7): a cooperative's income distribution draft
   * that posting would refuse (DISTRIBUTION_STALE), as facts; shown only,
   * as a year-end close out of date (lib/incomeDistribution).
   */
  /** replacedBy (Product/UX d113-2 S3-1): the year's newer draft that
   * matches the books now, and its open approval. */
  distributionStale?: DistributionStale & {
    fiscalYear: string;
    replacedBy?: { entry: string; approvalId: string | null };
  };
  /**
   * core2 r183: an older Vietnamese draft on the other side's VAT template
   * (lib/vatSide.ts): approving is refused; the status stays as it was.
   */
  vatWrongSide?: VatWrongSideMark;
  /** Issue 258: 8 % VAT after that rate ended; display only (VatCutNotice). */
  vatCut?: VatCutNote;
  /** Lines without tax whose item has one now (ItemTaxNowNotice). */
  itemTaxNow?: ItemTaxNow;
  /** Issue 462: maybe fuel, with no VAT; display only (FuelNotice). */
  vatNotDeclared?: VatNotDeclared;
  /** Issue 264: goods that left at 8 %, now at 10 % (VatCutNotice). */
  vatCutLeft?: VatCutLeft;
  /** Issue 287: VAT on 133 this company can't deduct; display only. */
  vatNotDeducted?: VatNotDeducted;
  /** Issue 321: a sale's VAT though it is paid on revenue; display only. */
  vatOnDirectSale?: VatOnDirectSale;
  /** Issue 319: costs paid in advance, and their months; display only. */
  prepaidLines?: PrepaidLines[];
  deferredLines?: DeferredLines[];
  allocationMonths?: AllocationMonth[];
  returnedMonths?: ReturnedMonths[];
  /** Issue 340: the other bills of its VAT invoice; display only. */
  partOfInvoice?: PartOfInvoice;
  /** Issue 287: a bill's VAT in its cost. */
  vatInCost?: VatInCost;
  /** Issue 330: VAT a sale kept from a cancelled bill; display only. */
  keptVat?: KeptVat;
  freeGoods?: FreeGoods;
  otherPrice?: OtherPrice;
  orderVat?: OrderVat;
  /** Issue 298: VAT on a foreign contractor's bill; display only. */
  contractorVat?: ContractorVat;
  billedAgain?: BilledAgain;
  /** Issue 258: a recurring sale's period billed by hand too. */
  billedTwice?: BilledTwice;
  /** Issue 405: its goods may be invoiced or shipped already. */
  maybeTwice?: MaybeTwice;
  /** Goods of its shipment that aren't on this invoice. */
  leavesOut?: LeavesOut;
  creditedBeforeSent?: CreditedBeforeSent;
  /** More units than its order has left to invoice. */
  moreThanLeft?: MoreThanLeft;
  /** Issue 407: its customer's sales tax exemption is another one now. */
  exemptionMoved?: ExemptionMoved;
  /** Issue 407: lines of an exempt sale without their item's usual tax. */
  taxLeftOut?: TaxLeftOut;
  /** Issue 407: lines of an exempt sale with sales tax all the same. */
  exemptTaxed?: ExemptTaxed;
  /** Issue 364: goods that go back, or went back before this bill. */
  goodsBack?: GoodsBack;
  /** Issue 382: agent-tools/fct/fctDraftNote.ts. */
  fctGoods?: FctGoodsNoteView;
  /** Issue 384: agent-tools/returnNote.ts. */
  returnNote?: ReturnNoteView;
  /** Issue 265: a cooperative's distribution; display only. */
  distributionSplit?: {
    fiscalYear: string;
    note: string;
    outOfDate?: true;
    notSeparable?: true;
  };
  /** Issue 265: the agreement a sale with a member counts under, or none. */
  memberAgreement?: {
    party: string;
    /** The sale's day; a credit note's is that of the sale it takes back. */
    date: string;
    original?: string;
    /** A journal entry's income for members, and who it names. */
    income?: 'party' | 'nobody' | 'several';
    agreement: { began: string; ended: string | null } | null;
  };
  /**
   * Issue 120 SG9a part 2: a Singapore sale whose SRCA-S lines come to
   * S$10,000 or less excluding GST (SGD), for the review's attention;
   * display only (not hashed or signed).
   */
  customerAccountingNotOverThreshold?: { value: string };
  /**
   * Task vn12 (issue 116): an opening entry beside another live one, or
   * with its stock received by item too; display only (OpeningBesideNotice).
   */
  openingBeside?: OpeningBeside;
  /** core2 r169 (#90 P5): a release's page: what it does, read live. */
  restrictionRelease?: RestrictionReleaseFacts;
  /** issue 104 P2 (core2 r178): a transfer between an association's funds. */
  fundTransfer?: FundTransfer;
  pricingDrift?: string[];
  /** #86 S3-5 (Product/UX r168): the same, as facts (driftWords). */
  pricingDriftFacts?: DriftFact[];
  /**
   * r36 (core-dev-2 r13, master d5c4621e): what it posts, per account and
   * party, signed with the decision (v4/v5); null for a cancel and for an
   * approval made before (v2/v3).
   */
  posting?: PostingLine[] | null;
  /**
   * Issue 233 round 2: a budget's approval: what changes against the
   * budget it revises, the year's totals, how its base and the year stand.
   */
  budget?: BudgetApprovalFacts;
  /** Issue 403: customs papers as signed, with their entries' state now. */
  customs?: CustomsApprovalFacts;
  /** Issue 403: the customs papers that name this journal entry. */
  forCustoms?: CustomsOfEntry[];
  /**
   * #53, a confirm approval: the order as signed (describeApproval's
   * confirmedOrderOf), and its status now (null: discarded).
   */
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
  /**
   * The first line the draft now posts differently (the approval is then
   * stale), with the amounts as the server words them; null when it posts
   * the same, or when not checked (`postingChecked` false: lists, a
   * document no longer a draft, no posting stored).
   */
  postsDifferently?: PostingDifference | null;
  /** Issue 263: apart by a payment's rounding alone, proved by the server. */
  roundedApart?: { difference: string };
  postingChecked?: boolean;
  /**
   * r39 (core-dev-2 r14, master a307d281): an approved approval never used,
   * its document posted under another, cancelled, or discarded
   * (`effectiveStatus: 'unused'`). It authorises nothing.
   */
  unused?: Unused | null;
  /** #96: an expense claim's receipt lines (the detail only; not signed). */
  claimReceipts?: ClaimReceipts | null;
  /** Task pr1: its tax rows' rates, when a row mixes them (not signed). */
  taxRates?: SignedTaxRate[];
  /** Issue 133: what a discount after tax does to the tax (not signed). */
  afterTaxDiscount?: AfterTaxDiscount;
  /** Issue 318: its signed lines in another currency, from the server. */
  foreignLines?: ForeignLines;
  /** Issue 378: its rate beside the books', while it can still post. */
  rateCheck?: import('../../../agent-tools/viewTypes').RateCheckView[];
  rateCheckUnavailable?: true;
  /** Issue 201: what a return gives back in loyalty points, read live. */
  pointsBack?: PointsBack;
  /** Issue 197: earned points later sales used, read live. */
  pointsSpent?: PointsSpent;
  /** Issue 208: goods out at a cost of 0, and why, read live. */
  costsNothing?: CostsNothingRow[];
  /** Issue 326: bills entered earlier and dated later, read live. */
  beforeItsBill?: BeforeItsBill[];
  /** Issue 281: what a cancel leaves at a cost that counted it, read live. */
  keepsCost?: KeepsCostRow[];
  keepsCostCount?: number;
  keepsCostOff?: CostsOff;
  /** Once it is cancelled: when, and the rows are what was said then. */
  keepsCostAt?: string;
  /** Issue 335: its discount before tax can't be entered again. */
  discountGoes?: { bill: string; why?: 'more' | 'refused'; note: string };
  /** Issue 345: once cancelled, it can't be entered again on its date. */
  dateGoes?: DateGoes;
  /** Issue 328: a cancel's earlier rejections, read live (not signed). */
  rejectedBefore?: RejectedBeforeView;
  /** Issue 328: a person rejected it before, so a person decides it. */
  needsPerson?: true;
  /** Issue 328: approved, but a rejection counts instead. */
  overruled?: ApprovalView['overruled'];
  /** Issue 293: bills it pays in cash (not signed). */
  cashCost?: CashCost;
  /** Issues 245, 250: display only. */
  writeOffOnto?: WriteOffOnto;
  /** Issue 420: display only. */
  countsAsPaid?: CountsAsPaid;
  /** Issue 379: display only. */
  opensOnlyIn?: OpensOnlyIn;
  /** Issue 432: display only. */
  foreignPaidBefore?: ForeignPaidBefore;
  /** Issue 420: display only. */
  heldTaxNotes?: HeldTaxNotes;
  depreciationLeftOut?: DepreciationLeftOut;
  /** Issue 438: display only. */
  payrollMonth?: PayrollMonth;
  receiptDiscount?: ReceiptDiscount;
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
  /** Issue 256: the taxes Pacioli chose on it (not signed). */
  taxChosen?: TaxChosen[];
  /** Issue 237: open control findings naming it, read live; information. */
  controlFindings?: ControlFinding[];
  /** Issue 237 round 3: the dismissed ones, each with its dismissal. */
  controlFindingsDismissed?: DismissedControlFinding[];
  /** Issue 237: "control findings unavailable: <code>", when unread. */
  controlFindingsUnavailable?: string;
  /** Task fa3 (issue 246): depreciation it may book twice, read live. */
  fixedAssetWarnings?: FixedAssetWarning[];
  fixedAssetWarningsCheckedAt?: string;
  /** Task fa3: couldn't be checked (a code the page never shows). */
  fixedAssetWarningsUnavailable?: { code: string };
  /** #70 (agent r128): kind, total, parties, dates, from what is signed. */
  overview?: Overview;
  /** #70 B: a cancel's document as signed. */
  cancels?: DocumentFacts & { schemaName: string; name: string };
  /** #70 B: a cancel's replacement as the agent names it; null: none. */
  replacement?: Replacement | null;
  /** #70 B: a payment's invoices (the detail only). */
  settles?: PaymentSettle[];
  /** Issue 317: what to check about a refund, read live. */
  refundChecks?: RefundCheckView[];
  /**
   * issue 101 part 3 (agent r203b2): a shareholder distribution's checks as
   * at the request; display only, absent on any other approval.
   */
  distributionChecks?: DistributionCheck[] | null;
}

/** #96: a claim document's receipt lines, and how many have no receipt. */
export interface ClaimReceipts {
  claimant: 'employee' | 'volunteer';
  party: string;
  reference: string;
  lines: number;
  withoutReceipt: number;
}

export interface Unused {
  because: 'posted' | 'cancelled' | 'discarded' | string;
  /** The approval it went through instead, when it was a single one. */
  by: string | null;
  /** The server's sentence (English). */
  message: string;
}

/** An unused approval's note in words: the key and its parameters. */
export function unusedWords(
  a: Pick<Approval, 'schemaName' | 'name' | 'unused' | 'documentStatus'>
): {
  key: string;
  by: string | null;
} | null {
  const u = a.unused;
  if (!u) return null;
  if (u.because === 'discarded') return { key: 'unused.discarded', by: null };
  if (u.because === 'cancelled')
    return { key: u.by ? 'unused.cancelledBy' : 'unused.cancelled', by: u.by };
  if (u.because === 'posted')
    return {
      key:
        (u.by ? 'unused.postedBy' : 'unused.posted') +
        (a.documentStatus === 'Cancelled' ? 'ThenCancelled' : ''),
      by: u.by,
    };
  return null;
}

/**
 * The list's tabs: "Approved" keeps live approvals only; an unused one
 * (it authorises nothing) has its own tab, fetched as approved.
 */
export function rowsForFilter(rows: ListRow[], filter: string): ListRow[] {
  if (filter === 'unused')
    return rows.filter((r) => r.effectiveStatus === 'unused');
  if (filter === 'approved')
    return rows.filter((r) => r.effectiveStatus !== 'unused');
  return rows;
}

/** A line of what an approval signed it posts. */
export interface PostingLine {
  account: string;
  party: string | null;
  debit: string;
  credit: string;
  /**
   * #42: a row's cost centre and project, when the server's preview gives
   * them (agent-tools/postingPreview.ts sums by account and party only, on
   * master 35e1eecc: none yet). Shown when set.
   */
  costCenter?: string | null;
  project?: string | null;
  /**
   * #90 (core-dev-2 r116): the donor restriction the row gives to or takes
   * from; the preview keeps a row apart per restriction. Shown when set.
   */
  donorRestriction?: string | null;
}

/**
 * #42 P2: a row's cost centre and project, each only when set (as
 * models/posting/postingContent.ts dimensionsOf signs them). #90 (r116): a
 * journal line's donor restriction too (journalEntryContent signs it, only
 * when set).
 */
export function dimensionsOf(r: Record<string, unknown> | null | undefined): {
  costCenter?: string;
  project?: string;
  donorRestriction?: string;
  cooperativePurpose?: string;
} {
  const s = (v: unknown) =>
    typeof v === 'string' && v.trim() ? v.trim() : null;
  const costCenter = s(r?.costCenter);
  const project = s(r?.project);
  const donorRestriction = s(r?.donorRestriction);
  const cooperativePurpose = s(r?.cooperativePurpose);
  return {
    ...(costCenter ? { costCenter } : {}),
    ...(project ? { project } : {}),
    ...(donorRestriction ? { donorRestriction } : {}),
    // Issue 265: what a cooperative's line is for, signed only when set.
    ...(cooperativePurpose ? { cooperativePurpose } : {}),
  };
}

export interface PostingDifference {
  account: string;
  party: string | null;
  /** "Dr 1,000.00", "Cr …", or "nothing", as the server words it. */
  approved: string;
  now: string;
  /**
   * Issue 263: all that changed is that a payment's money now moves once,
   * without its write-off going in and out of the cash account. `now` is
   * null when no money moved.
   */
  moved?: {
    account: string;
    way: 'in' | 'out';
    whole: string;
    back: string;
    now: string | null;
  };
  /** Issue 287: a bill's VAT left this account under 133 for the cost. */
  vatInCost?: { account: string; amount: string };
  /** Issue 287: the other way round, since the VAT method was changed. */
  vatDeducted?: { account: string; amount: string };
  /** Issue 302: its discount left the cost of goods sold for these. */
  discountMoved?: { account: string; amount: string; to: string[] };
  /** Issue 355: VAT that stayed on goods received goes to these now. */
  vatOnGoods?: { account: string; amount: string; to: string[] };
}

/**
 * Lead r43 (verifier-2's r46 note 1): the line under the signed rows,
 * "they name the document's party on each account". True only of a
 * document with one party (an invoice or a payment) whose every signed row
 * names that same party; never a journal entry (no document party; it
 * signs a party on its party lines only, and its own rows agree; verifier-2
 * r49).
 */
const PARTY_DOCUMENTS = new Set(['SalesInvoice', 'PurchaseInvoice', 'Payment']);
export function signedPartyNote(a: {
  schemaName: string;
  posting?: { party?: string | null }[] | null;
}): boolean {
  const rows = a.posting ?? [];
  return (
    PARTY_DOCUMENTS.has(a.schemaName) &&
    rows.length > 0 &&
    rows.every((l) => Boolean(l.party) && l.party === rows[0].party)
  );
}

/**
 * What the approval detail says about the signed posting:
 * - `none`: a cancel (it reverses what posted), nothing to show;
 * - `notRecorded`: an approval made before postings were signed;
 * - `differs`: the draft now posts differently (stale: ask again);
 * - `pricing` (#86): its rows are the same, but posting would refuse it
 *   (a pricing rule, coupon or loyalty program changed): stale;
 * - `same`: checked, it still posts exactly this;
 * - `signed`: shown, nothing said of it: not checked now (posted, or no
 *   longer a draft), or posting would refuse it (`cantPost` says why).
 */
export function signedPostingState(
  a: Pick<
    Approval,
    | 'action'
    | 'posting'
    | 'postsDifferently'
    | 'postingChecked'
    | 'posted'
    | 'documentStatus'
    | 'current'
    | 'pricingDrift'
    | 'closingStale'
    | 'distributionStale'
    | 'cantPost'
  >
):
  | 'none'
  | 'notRecorded'
  | 'differs'
  | 'pricing'
  | 'closing'
  | 'distribution'
  | 'same'
  | 'signed' {
  // A cancel reverses what posted; #53's confirm posts nothing.
  if (a.action === 'cancel' || a.action === 'confirm') return 'none';
  if (!a.posting) return 'notRecorded';
  if (a.postsDifferently) return 'differs';
  // #86: never "still posts exactly this" for a draft posting would refuse.
  if (a.pricingDrift?.length) return 'pricing';
  // core r125 (issue 118): nor for a year-end close gone out of date.
  if (a.closingStale) return 'closing';
  // task d113: nor for an income distribution gone out of date.
  if (a.distributionStale) return 'distribution';
  // Issue 254: nor for one posting would refuse now, whatever the reason.
  if (a.cantPost?.length) return 'signed';
  // The server compares only a current, unposted draft's posting.
  return a.postingChecked &&
    !a.posted &&
    a.current &&
    a.documentStatus === 'Draft'
    ? 'same'
    : 'signed';
}

/* ------------------------------------------------------------------ */
/* Balance                                                             */
/* ------------------------------------------------------------------ */

export interface BalanceIssue {
  debit: string;
  credit: string;
  difference: string;
}

/**
 * Whether the summary's totals balance. Unbalanced when the API says so or
 * when the stated totals differ (either is enough; neither is ever ignored).
 */
export function summaryBalanceIssue(
  summary: BatchSummary
): BalanceIssue | null {
  const debit = toUnits(summary.totals?.debit);
  const credit = toUnits(summary.totals?.credit);
  const differs = debit === null || credit === null || debit !== credit;
  if (!differs && summary.balanced !== false) {
    return null;
  }

  return {
    debit: summary.totals?.debit ?? '',
    credit: summary.totals?.credit ?? '',
    difference:
      debit !== null && credit !== null ? unitsToString(debit - credit) : '?',
  };
}

/**
 * A batch's balance issue; none when the server has proved that payments'
 * rounding is the whole difference (issue 263: `roundedApart`), to the unit.
 */
export function batchBalanceIssue(
  batch: Pick<Batch, 'summary' | 'roundedApart'>
): BalanceIssue | null {
  const issue = summaryBalanceIssue(batch.summary);
  const proved = toUnits(batch.roundedApart?.difference);
  return issue && proved && proved === toUnits(issue.difference) ? null : issue;
}

/** A cancel approval's snapshot wraps the document: { action: 'cancel', document }. */
export function contentOf(snapshot: Snapshot | undefined | null): Snapshot {
  if (!snapshot) return {};
  // #53: a confirm approval's snapshot wraps the order the same way.
  if (
    (snapshot.action === 'cancel' || snapshot.action === 'confirm') &&
    snapshot.document
  ) {
    return snapshot.document as Snapshot;
  }

  return snapshot;
}

export function isCancelSnapshot(snapshot: Snapshot | undefined | null) {
  return Boolean(snapshot && snapshot.action === 'cancel');
}

/**
 * The approval actions (agent-tools/approvals.ts APPROVAL_ACTIONS, pinned in
 * testApprovalUi): post a draft, cancel a posted document, and (#53)
 * confirm a purchase order, which posts nothing.
 */
export const APPROVAL_ACTIONS = ['submit', 'cancel', 'confirm'] as const;
export type ApprovalAction = typeof APPROVAL_ACTIONS[number];
/** An approval's action as the UI tells it apart; anything else: submit. */
export const actionOf = (a: { action?: string } | null | undefined) =>
  a?.action === 'cancel' || a?.action === 'confirm' ? a.action : 'submit';

const rowsOf = (v: unknown) =>
  Array.isArray(v) ? (v as Record<string, unknown>[]) : [];

/** A stored journal entry whose debit and credit lines differ. */
export function journalImbalance(
  snapshot: Snapshot | undefined
): Imbalance | null {
  const content = contentOf(snapshot);
  if (content.schemaName !== 'JournalEntry') return null;
  const rows = rowsOf(content.accounts);
  const debit = sumUnits(rows.map((r) => r.debit));
  const credit = sumUnits(rows.map((r) => r.credit));
  if (debit === credit) return null;
  return {
    debit: unitsToString(debit),
    credit: unitsToString(credit),
    cause: null,
  };
}

export interface DocumentWarning extends Imbalance {
  schemaName: string;
  name: string;
}

const docKey = (schemaName: string, name: string) =>
  `${schemaName}\u0000${name}`;

/**
 * Issue 245 round 2 (task dw2 v2, Product/UX S2): whether the batch's signed
 * posting ("What posts to the ledger") has this item exactly: the summary
 * itemised it (it isn't among the partial ones), flags no imbalance in it,
 * the batch is intact and its totals balance. Then a discounted invoice's
 * lines worked out from the snapshot alone, which leave the discount out,
 * need not be shown with a false red total. The signature is the page's
 * own check (its mismatch).
 */
export function postsExactlyInBatch(
  batch: Batch,
  item: { schemaName: string; name: string }
): boolean {
  const same = (d: { schemaName: string; name: string }) =>
    d.schemaName === item.schemaName && d.name === item.name;
  if (!batch.integrity?.ok) return false;
  if (batchBalanceIssue(batch)) return false;
  if ((batch.summary.unbalanced ?? []).some(same)) return false;
  return !(batch.summary.partial ?? []).some(same);
}

/**
 * Every document in the batch known not to balance: from the API's summary
 * (agent r5), from a per-item flag, and from the stored snapshots themselves
 * when they were loaded. Keyed by schema and name, in posting order.
 */
export function unbalancedDocuments(
  batch: Batch
): Map<string, DocumentWarning> {
  const out = new Map<string, DocumentWarning>();
  for (const u of batch.summary?.unbalanced ?? []) {
    out.set(docKey(u.schemaName, u.name), { ...u, cause: u.cause ?? null });
  }

  for (const item of batch.items ?? []) {
    const key = docKey(item.schemaName, item.name);
    if (out.has(key)) continue;
    const fromSnapshot = item.snapshot ? journalImbalance(item.snapshot) : null;
    if (fromSnapshot) {
      out.set(key, {
        schemaName: item.schemaName,
        name: item.name,
        ...fromSnapshot,
      });
    } else if (item.balanced === false) {
      out.set(key, {
        schemaName: item.schemaName,
        name: item.name,
        debit: '',
        credit: '',
        cause: null,
      });
    }
  }

  return out;
}

export function itemWarning(
  warnings: Map<string, DocumentWarning>,
  item: { schemaName: string; name: string }
): DocumentWarning | null {
  return warnings.get(docKey(item.schemaName, item.name)) ?? null;
}

export function approvalImbalance(a: Approval): Imbalance | null {
  return a.imbalance ?? journalImbalance(a.snapshot);
}

/* ------------------------------------------------------------------ */
/* Deciding                                                            */
/* ------------------------------------------------------------------ */

/**
 * r45: what the disabled-account warning says, by the approval's state:
 * pending (approving is refused until the account is enabled) or approved
 * (Post stops at it: enable it and post, the approval holds; or discard
 * the draft, which lapses the approval, a batch whole).
 *
 * By the effective state, not the stored status (verifier-2 r48): a batch
 * that lapsed by a discard stays `approved` while it posts nothing, so
 * "the approval still holds… then post" would be untrue. Only an approval
 * that can still post gets the approved words (approved, or a batch
 * partly posted); a pending one that can still be decided gets the
 * pending words; lapsed, superseded, invalid, stale, unused or posted:
 * nothing. Nothing either when no item posts to a disabled account.
 */
/** Issue 254: the server's code (agent-tools/invoicePostable.ts). */
export const DISCOUNT_ACCOUNT_MISSING = 'DISCOUNT_ACCOUNT_MISSING';
const CAN_POST = new Set(['approved', 'partly-posted']);
const CAN_DECIDE = new Set(['pending', 'stale']);
export function disabledWarning(
  r: { status: string; effectiveStatus?: string; lapsed?: Lapse | null },
  items: PostsToDisabled[] | undefined,
  batch: boolean
): { title: string; key: string; items: PostsToDisabled[] } | null {
  if (!items?.length || isLapsed(r)) return null;
  const effective = r.effectiveStatus ?? r.status;
  if (r.status === 'pending' && CAN_DECIDE.has(effective))
    return {
      title: 'disabled.titlePending',
      key: 'disabled.whatPending',
      items,
    };
  if (r.status === 'approved' && CAN_POST.has(effective))
    return {
      title: 'disabled.title',
      key: batch ? 'disabled.whatBatch' : 'disabled.whatSingle',
      items,
    };
  return null;
}

/**
 * Issue 215: what a draft posting would refuse now says, by the same states
 * as disabledWarning: pending (Approve is refused; reject it, or it can be
 * approved once it can post again) or approved (Post stops at it). A till
 * session's documents can't be discarded one by one, so it has its own words.
 */
export function cantPostWarning(
  r: { status: string; effectiveStatus?: string; lapsed?: Lapse | null },
  items: CantPost[] | undefined,
  kind: 'Single' | 'Batch' | 'Till'
): {
  title: string;
  /** Goods' way out, or the first of `keys`. */
  key: string;
  /** What can be done, one sentence or more per kind of reason. */
  keys: string[];
  items: CantPost[];
} | null {
  if (!items?.length || isLapsed(r)) return null;
  const effective = r.effectiveStatus ?? r.status;
  const pending = r.status === 'pending' && CAN_DECIDE.has(effective);
  // Stale too: goods that are gone move the cost, so it also reads as changed.
  if (
    !pending &&
    !(
      r.status === 'approved' &&
      (CAN_POST.has(effective) || effective === 'stale')
    )
  )
    return null;
  const state = pending ? 'pending' : 'approved';
  // Issue 254: an invoice's reasons have their own way out; goods (issue 215)
  // give no code.
  const discount = items.some((i) => i.code === DISCOUNT_ACCOUNT_MISSING);
  const goods = items.some((i) => !i.code);
  // Issue 354: an entry's lines in another currency.
  const ofEntry = (i: CantPost) => i.schemaName === 'JournalEntry' && !!i.code;
  const entry = items.some(ofEntry);
  const invoice = items.some(
    (i) => i.code && i.code !== DISCOUNT_ACCOUNT_MISSING && !ofEntry(i)
  );
  const keys = [
    ...(goods ? [`cantPost.${state}${kind}`] : []),
    ...(discount ? [`cantPost.discount${kind}`] : []),
    ...(invoice ? [`cantPost.invoice.${state}${kind}`] : []),
    // A till's batch holds no such entry.
    ...(entry
      ? [`cantPost.entry.${state}${kind === 'Till' ? 'Batch' : kind}`]
      : []),
    // The other ways out say it themselves; a till's batch asks again for
    // the same documents, so rejecting it is no way out.
    ...(discount && !goods && !invoice && !entry && pending && kind !== 'Till'
      ? [`cantPost.reject${kind}`]
      : []),
  ];
  const title = pending
    ? 'cantPost.titlePending'
    : goods && !discount && !invoice && !entry
    ? 'cantPost.title'
    : discount && !goods && !invoice && !entry
    ? 'cantPost.titleDiscount'
    : 'cantPost.titleAny';
  return { title, key: keys[0], keys, items };
}

const ENTRY_WHY = [
  'moreThanBalance',
  'laterEntries',
  'noGainAccount',
  'noLossAccount',
];
/** Issue 253: `why` of a supplier's bill with a discount, and its words. */
const BILL_WHY: Record<string, string[]> = {
  severalPricesPart: ['part.why', 'part.whole', 'part.steps', 'together'],
  severalPricesCurrency: ['currency.why', 'currency.steps', 'together'],
};
/**
 * Issue 253 (Product/UX): the same in short paragraphs, for a phone: why, what
 * to do in which case, and what to compare. Null for another reason.
 */
export function cantPostBill(
  { facts }: Pick<CantPost, 'facts'>,
  lang: Lang
): string[] | null {
  const keys = facts && BILL_WHY[facts.why];
  if (!keys) return null;
  const { receipt = '', item = '', currency = '' } = facts;
  return keys.map((key) =>
    translate(lang, `cantPost.billWhy.${key}`, { receipt, item, currency })
  );
}
/**
 * Issue 354 (Product/UX): why an entry in another currency can't post now, in
 * the reader's language; null for a reason that has only the server's words.
 */
export function cantPostWhy(
  { facts }: Pick<CantPost, 'facts'>,
  lang: Lang
): string | null {
  if (!facts || !ENTRY_WHY.includes(facts.why)) return null;
  if (facts.why === 'laterEntries') return laterEntriesWhy(facts, lang);
  const { why, account = '', currency = '' } = facts;
  const money = (v?: string) =>
    `${formatAmount(v, currencyDecimals(currency), lang)} ${currency}`;
  return translate(lang, `cantPost.entryWhy.${why}`, {
    account,
    currency,
    amount: money(facts.amount),
    available: money(facts.available),
  });
}

/** What to cancel first, three by name; or why that isn't the way. */
function laterEntriesWhy(
  {
    account = '',
    entries = [],
    stop,
    moreThan,
  }: NonNullable<CantPost['facts']>,
  lang: Lang
): string {
  const named = (e: { name: string; date: string }) =>
    `${e.name} (${formatDay(lang, e.date)})`;
  const more = entries.length - 3;
  const key = stop
    ? {
        closed: 'laterClosed',
        bank: 'laterBank',
        other: 'laterOther',
        note: 'laterNote',
      }[stop.by]
    : moreThan
    ? 'laterCount'
    : more > 0
    ? 'laterEntriesMore'
    : 'laterEntries';
  return translate(lang, `cantPost.entryWhy.${key}`, {
    account,
    entries: entries.slice(0, 3).map(named).join(', '),
    more: String(more),
    entry: stop ? named(stop) : '',
    count: String(moreThan ?? 0),
  });
}

/**
 * Issue 215 (Product/UX): whether every document the page calls changed
 * also can't post now. Its cost moved with the goods, so asking again ends
 * at the same stop: only "can't post" is said then.
 */
export function changedOnlyAsCantPost(
  changed: { schemaName: string; name: string }[],
  cantPost: CantPost[] | undefined
): boolean {
  const said = new Set(
    (cantPost ?? []).map((c) => `${c.schemaName}/${c.name}`)
  );
  return (
    changed.length > 0 &&
    changed.every((c) => said.has(`${c.schemaName}/${c.name}`))
  );
}

/** Issue 407: its posted documents, whichever request they posted under. */
export const allPosted = (b: Pick<Batch, 'posted' | 'postedElsewhere'>) =>
  b.posted + (b.postedElsewhere ?? 0);

/** Issue 215: the unposted documents before the first that can't post. */
export function postsBefore(b: Pick<Batch, 'items' | 'cantPost'>): number {
  const first = b.cantPost?.[0];
  if (!first) return 0;
  const left = (b.items ?? []).filter((i) => !i.posted && !i.postedElsewhere);
  return Math.max(
    0,
    left.findIndex(
      (i) => i.schemaName === first.schemaName && i.name === first.name
    )
  );
}

/** i18n keys of the reasons Approve is not offered (Reject stays possible). */
/** core r125 (issue 118): why a year-end close would be refused as stale. */
export interface ClosingStale {
  code: string;
  /** The server's English clause, "since it was drafted, …". */
  since: string;
  /** core2 r167: a Vietnamese close's facts, to word it in vi/pl. */
  facts?: VnCloseFacts;
  /** core2 r170: the entry of the same close that is out of date. */
  otherEntry?: OtherEntry;
  /** core2 r170: the close's pending approvals, this one included. */
  closeApprovals?: CloseApproval[];
}
/**
 * A batch's not-current items that changed (not a close out of date; nor,
 * issue 327, one whose coupon alone is used up: `couponsShort` says that; nor,
 * issue 354, one after an entry that can't post: `cantPost` says that).
 */
export const changedItems = (b: Pick<Batch, 'notCurrent' | 'couponsShort'>) =>
  (b.notCurrent ?? []).filter(
    (n) =>
      !n.closingStale &&
      !n.afterRefused &&
      !(
        n.pricingDriftFacts?.length &&
        n.pricingDriftFacts.every(
          (f) =>
            f.kind === 'coupon' &&
            f.state === 'usedUp' &&
            b.couponsShort?.some((c) => c.code === f.code)
        )
      )
  );
/** A batch's year-end closes out of date (core r125b). */
export const staleCloses = (b: Pick<Batch, 'notCurrent'>) =>
  (b.notCurrent ?? []).filter((n) => n.closingStale);
/**
 * Task lp1 (vn9 follow-up 1): a household's old year start (4212 to 4211).
 * A household has none, so it is discarded and no close is drafted again.
 */
export const isHouseholdYearStart = (c: unknown): boolean =>
  (c as { code?: unknown } | null | undefined)?.code ===
  'CLOSING_YEAR_START_HOUSEHOLD';
/**
 * The way out of a batch whose closes are out of date, as the keys to say
 * one after the other. `documents`: how many the batch holds.
 */
export const closesStaleWayOutKeys = (
  closes: unknown[],
  documents: number
): string[] =>
  !closes.length || !closes.every(isHouseholdYearStart)
    ? ['batch.closesStaleWayOut']
    : [
        'batch.householdYearStartWayOut',
        ...(documents > closes.length ? ['batch.householdYearStartRest'] : []),
      ];
/** "Since it was drafted, …." : the server's clause as a sentence. */
/**
 * ui r167 (Product/UX r166 S3; core r126 lists it too): a single approval
 * stale only because its year-end close is out of date: its rows the same
 * (current, nothing posts differently) and no pricing drift.
 */
export const approvalOutOfDate = (
  a: Pick<
    Approval,
    | 'effectiveStatus'
    | 'closingStale'
    | 'distributionStale'
    | 'current'
    | 'postsDifferently'
    | 'pricingDrift'
    | 'staleCause'
  >
) =>
  a.effectiveStatus === 'stale' &&
  // Issue 354: nobody edited it, and the server knows what moved.
  (isUnedited(a.staleCause) ||
    // task d113: an income distribution out of date is out of date too.
    ((!!a.closingStale || !!a.distributionStale) &&
      a.current !== false &&
      !a.postsDifferently &&
      !a.pricingDrift?.length));
/** Issue 354: a batch's changed items, less those whose cause is known. */
export const changedOtherwise = (
  b: Pick<Batch, 'notCurrent' | 'couponsShort' | 'staleCauses'>
) =>
  changedItems(b).filter(
    (n) =>
      !b.staleCauses?.some(
        (c) => c.schemaName === n.schemaName && c.name === n.name
      )
  );
/**
 * ui r167: a batch stale only through year-end closes out of date; issue 354:
 * or documents that nobody edited.
 */
export const batchOutOfDate = (
  b: Pick<Batch, 'effectiveStatus' | 'notCurrent' | 'staleCauses'>
) =>
  b.effectiveStatus === 'stale' &&
  (staleCloses(b).length > 0 || !!b.staleCauses?.length) &&
  changedOtherwise(b).length === 0 &&
  (b.staleCauses ?? []).every((c) => isUnedited(c.cause));
/**
 * Issue 354 (Product/UX): a batch that still covers all of its documents, and
 * reads as stale only because one of them can't be posted now.
 */
export const batchCantPost = (
  b: Pick<Batch, 'effectiveStatus' | 'notCurrent'>
) =>
  b.effectiveStatus === 'stale' &&
  !!b.notCurrent?.length &&
  b.notCurrent.every((n) => n.afterRefused);
export const sinceSentence = (since: string) =>
  `${since.charAt(0).toUpperCase()}${since.slice(1)}${
    /[.!?]$/.test(since) ? '' : '.'
  }`;

export function batchApproveBlockers(batch: Batch): string[] {
  const out: string[] = [];
  if (!batch.integrity?.ok) out.push('block.integrity');
  if (batch.effectiveStatus === 'invalid' && batch.integrity?.ok)
    out.push('block.invalid');
  // ui r166 (Product/UX r125 S2): a close out of date is not "changed
  // since the request"; it has its own words and way out.
  if (changedItems(batch).length) out.push('block.notCurrent');
  if (staleCloses(batch).length) out.push('block.closingStale');
  if (batch.couponsShort?.length) out.push('block.couponsShort');
  // r45: approving is refused (ACCOUNT_DISABLED) while it posts to one.
  // Issue 215: approving is refused while posting would refuse one of them.
  if (batch.status === 'pending' && batch.cantPost?.length)
    out.push('block.cantPost');
  if (batch.status === 'pending' && batch.postsToDisabled?.length)
    out.push('block.postsToDisabled');
  if (unbalancedDocuments(batch).size) out.push('block.unbalancedDocs');
  return out;
}

export function approvalApproveBlockers(a: Approval): string[] {
  const out: string[] = [];
  if (a.snapshotValid === false) out.push('block.snapshot');
  if (a.effectiveStatus === 'invalid' && a.snapshotValid !== false)
    out.push('block.invalid');
  if (a.status === 'pending' && a.current === false) out.push('block.stale');
  // #86: approving is refused (APPROVAL_STALE) while posting would refuse it.
  if (a.status === 'pending' && a.pricingDrift?.length)
    out.push('block.pricingDrift');
  // core r125 (issue 118): approving is refused while the close is out of date.
  if (a.status === 'pending' && a.closingStale) out.push('block.closingStale');
  // task d113: nor while an income distribution draft is out of date (the
  // page holds Approve back; posting refuses it anyway).
  if (a.status === 'pending' && a.distributionStale)
    out.push('block.distributionStale');
  // core2 r183: approving is refused while a line is on the other side.
  if (a.status === 'pending' && a.vatWrongSide) out.push('block.vatWrongSide');
  // Issue 215: approving is refused while posting would refuse it.
  if (a.status === 'pending' && a.cantPost?.length) out.push('block.cantPost');
  if (a.status === 'pending' && a.postsToDisabled?.length)
    out.push('block.postsToDisabled');
  if (approvalImbalance(a)) out.push('block.unbalancedDoc');
  // Issue 233 round 2: a budget revision whose base another revision
  // replaced since (the server refuses it: BUDGET_BASE_SUPERSEDED).
  if (a.status === 'pending' && a.budget?.baseSuperseded)
    out.push('block.budgetBaseGone');
  return out;
}

export type ApproverKind = 'human' | 'delegate';

/** How a recorded decision is labelled: "Human: Demo Approver", "Delegate: pacioli-lead". */
export function decisionLabel(d: { approverKind: string; approverId: string }) {
  const kind: ApproverKind =
    d.approverKind === 'delegate' ? 'delegate' : 'human';
  return { kind, key: `approverKind.${kind}`, id: d.approverId };
}

/**
 * The reason a Delegate's decision is stored with: it starts by saying on
 * whose authority. Always in English, whatever the UI language, so the
 * record reads the same for everyone.
 */
export function delegateReason(authority: string, reason: string): string {
  return `On the authority of ${authority.trim()}: ${reason.trim()}`;
}

/** What is sent as the decision, from the panel's fields; null when incomplete. */
export function decisionInput(f: {
  kind: ApproverKind;
  humanName: string;
  delegateId: string;
  authority: string;
  reason: string;
}): { approverKind: ApproverKind; approverId: string; reason: string } | null {
  const reason = f.reason.trim();
  if (!reason) return null;
  if (f.kind === 'human') {
    const name = f.humanName.trim();
    return name ? { approverKind: 'human', approverId: name, reason } : null;
  }
  const id = f.delegateId.trim();
  const authority = f.authority.trim();
  if (!id || !authority) return null;
  return {
    approverKind: 'delegate',
    approverId: id,
    reason: delegateReason(authority, reason),
  };
}

export type DecideField = 'delegateId' | 'authority' | 'reason' | 'name';

/**
 * The required fields a decision is missing, in the order they appear:
 * a Delegate's id and authority, the reason, and (deciding as the Human) a
 * sign-in name. Empty means decisionInput() gives a decision.
 */
export function missingFields(f: {
  kind: ApproverKind;
  humanName: string;
  delegateId: string;
  authority: string;
  reason: string;
}): DecideField[] {
  const out: DecideField[] = [];
  if (f.kind === 'delegate') {
    if (!f.delegateId.trim()) out.push('delegateId');
    if (!f.authority.trim()) out.push('authority');
  }
  if (!f.reason.trim()) out.push('reason');
  if (f.kind === 'human' && !f.humanName.trim()) out.push('name');
  return out;
}

/** Only a pending request can be decided; anything else shows why not. */
export function isDecidable(x: { status: string }) {
  return x.status === 'pending';
}

/* ------------------------------------------------------------------ */
/* List                                                                */
/* ------------------------------------------------------------------ */

export interface ListRow {
  id: string;
  kind: 'batch' | 'single';
  /** e.g. "3 JournalEntry, 1 Payment" or "JournalEntry JV-0001". */
  what: {
    schemaName: string;
    count: number;
    name?: string;
    /** A single document's snapshot content: names its type (r23). */
    content?: Record<string, unknown>;
  }[];
  action: string;
  documents: number;
  dateFrom: string | null;
  dateTo: string | null;
  requestedBy: string;
  /** #11: the person who drafted it in the UI; null for an agent's request. */
  draftedBy: string | null;
  /** #11: approved by its drafter (the record's own signed flag). */
  selfApproved: boolean;
  requestedAt: string;
  reason: string;
  status: string;
  effectiveStatus: string;
  decision: Decision | null;
  /** Warnings worth seeing in the list already. */
  flags: string[];
  /**
   * A pending batch: how many of its drafts changed since the request (the
   * list's cheap check, the same as the detail's), so approving would be refused.
   */
  notCurrent: number;
  /** Issue 354: a pending batch: how many it no longer covers, cause known. */
  notCovered: number;
  /** Issue 354: a pending batch with an entry that can't be posted now. */
  hasRefused: boolean;
  /**
   * ui r166: a pending batch's year-end closes out of date (core r125b);
   * ui r167: 1 for a pending single close out of date (core r126).
   */
  closesStale: number;
  /**
   * ui r167 (Product/UX r166 S3): stale only because a year-end close is
   * out of date; its badge reads "Out of date", not "Changed since request".
   */
  outOfDate: boolean;
  /** Issue 354: its badge reads "Can't post" (batchCantPost). */
  cantPost?: boolean;
  /** Issue 328: its badge reads "Approved · cancellation blocked". */
  overruled?: boolean;
  /** Issue 383: its badge reads "Approved · won’t post". */
  wontPost?: WontPost;
  /** Issue 268: its badge reads "Approval withdrawn", or "Posting stopped…". */
  withdrawn?: 'own' | 'owner';
  /** Issue 354: a single's `staleCause`. */
  staleCause?: StaleCause;
  /** It lapsed: it posts nothing. */
  lapsed: boolean;
  /**
   * What ended it (customer check of v0.4.75, CG): only a refused submit
   * discards the draft. Null: not said.
   */
  lapseCode: string | null;
  /** #87 S3-4: a newer request for the same document (singles only). */
  askedAgainAs: string | null;
}

/** Issue 383: what a later rejection leaves of it, for its badge. */
export const batchWontPost = (
  b: Pick<Batch, 'leftOut'>
): WontPost | undefined =>
  b.leftOut && (b.leftOut.nothingPosts ?? b.leftOut.count);
export const approvalWontPost = (
  a: Pick<Approval, 'overruled' | 'action'>
): WontPost | undefined =>
  !a.overruled || a.action === 'cancel'
    ? undefined
    : a.action === 'confirm'
    ? 'use'
    : true;

export function batchRow(b: Batch): ListRow {
  const flags: string[] = [];
  if (batchBalanceIssue(b)) flags.push('flag.unbalanced');
  if (b.summary?.unbalanced?.length) flags.push('flag.unbalancedDocs');
  if (!b.integrity?.ok) flags.push('flag.integrity');
  // Issue 383: some of it was rejected before.
  if (b.rejectedBefore && b.status === 'pending')
    flags.push('flag.rejectedBefore');
  return {
    id: b.id,
    kind: 'batch',
    what: Object.entries(b.summary?.bySchema ?? {}).map(
      ([schemaName, count]) => ({ schemaName, count })
    ),
    action: b.action,
    documents: b.documents,
    dateFrom: b.summary?.dateRange?.from ?? null,
    dateTo: b.summary?.dateRange?.to ?? null,
    requestedBy: b.requestedBy,
    draftedBy: b.draftedBy ?? null,
    selfApproved: b.selfApproved === true,
    requestedAt: b.requestedAt,
    reason: b.requestReason,
    status: b.status,
    effectiveStatus: b.effectiveStatus,
    decision: b.decision,
    flags,
    notCurrent:
      b.status === 'pending'
        ? (b.notCurrent ?? []).filter(
            (n) =>
              !n.closingStale &&
              !n.afterRefused &&
              !b.staleCauses?.some(
                (c) => c.schemaName === n.schemaName && c.name === n.name
              )
          ).length
        : 0,
    notCovered: b.status === 'pending' ? b.staleCauses?.length ?? 0 : 0,
    hasRefused:
      b.status === 'pending' && !!b.notCurrent?.some((n) => n.afterRefused),
    closesStale: b.status === 'pending' ? staleCloses(b).length : 0,
    outOfDate: batchOutOfDate(b),
    cantPost: batchCantPost(b),
    ...(b.leftOut ? { wontPost: batchWontPost(b) } : {}),
    ...(withdrawnAs(b) ? { withdrawn: withdrawnAs(b) } : {}),
    lapsed: isLapsed(b),
    lapseCode: b.lapsed?.code ?? null,
    askedAgainAs: null,
  };
}

export function approvalRow(a: Approval): ListRow {
  const date = (contentOf(a.snapshot).date as string | undefined) ?? null;
  const flags: string[] = [];
  if (approvalImbalance(a)) flags.push('flag.unbalancedDocs');
  if (a.snapshotValid === false) flags.push('flag.integrity');
  // Issue 328: not to be taken for a first request.
  if (a.rejectedBefore && a.status === 'pending')
    flags.push('flag.rejectedBefore');
  // core2 r183 (Product/UX's S4): marked in the list, as a stale close is.
  if (a.vatWrongSide) flags.push('flag.vatWrongSide');
  if (a.vatCut?.ended) flags.push('flag.vatCut');
  if (a.itemTaxNow) flags.push('flag.itemTaxNow');
  if (a.vatNotDeclared) flags.push('flag.vatNotDeclared');
  if (a.vatCutLeft) flags.push('flag.vatCutLeft');
  if (a.vatNotDeducted) flags.push('flag.vatNotDeducted');
  if (a.vatOnDirectSale) flags.push('flag.vatOnDirectSale');
  if (a.vatInCost?.left.some((l) => l.kind === 'price' || l.kind === 'notTied'))
    flags.push('flag.vatInCostLeft');
  return {
    id: a.id,
    kind: 'single',
    what: [
      {
        schemaName: a.schemaName,
        count: 1,
        name: a.name,
        content: contentOf(a.snapshot),
      },
    ],
    action: a.action,
    documents: 1,
    dateFrom: date,
    dateTo: date,
    requestedBy: a.requestedBy,
    draftedBy: a.draftedBy ?? null,
    selfApproved: a.selfApproved === true,
    requestedAt: a.requestedAt,
    reason: a.requestReason,
    status: a.status,
    effectiveStatus: a.effectiveStatus,
    decision: a.decision,
    flags,
    notCurrent: 0,
    notCovered: 0,
    hasRefused: false,
    closesStale: a.status === 'pending' && a.closingStale ? 1 : 0,
    outOfDate: approvalOutOfDate(a),
    ...(a.staleCause ? { staleCause: a.staleCause } : {}),
    ...(a.overruled && a.action === 'cancel' ? { overruled: true } : {}),
    ...(a.overruled && a.action !== 'cancel'
      ? { wontPost: approvalWontPost(a) }
      : {}),
    ...(withdrawnAs(a) ? { withdrawn: withdrawnAs(a) } : {}),
    lapsed: isLapsed(a),
    lapseCode: a.lapsed?.code ?? null,
    askedAgainAs: a.askedAgainAs ?? null,
  };
}

/**
 * Lapsed (lead's discard rule): by the view's effective status or its lapse
 * event, either one (an effective status of invalid or posted wins in the
 * view, and a lapse never makes a decision postable).
 */
export function isLapsed(r: {
  effectiveStatus?: string;
  lapsed?: Lapse | null;
}): boolean {
  return r.effectiveStatus === 'lapsed' || !!r.lapsed;
}

/** Pending first, then the rest; newest request first within each. */
export function listRows(batches: Batch[], approvals: Approval[]): ListRow[] {
  const rows = [...batches.map(batchRow), ...approvals.map(approvalRow)];
  return rows.sort((a, b) => {
    const pa = a.status === 'pending' ? 0 : 1;
    const pb = b.status === 'pending' ? 0 : 1;
    if (pa !== pb) return pa - pb;
    if (a.requestedAt !== b.requestedAt)
      return a.requestedAt < b.requestedAt ? 1 : -1;
    return a.id < b.id ? 1 : -1;
  });
}

/* ------------------------------------------------------------------ */
/* One document's stored snapshot                                      */
/* ------------------------------------------------------------------ */

export interface LedgerLine {
  account: string;
  party: string | null;
  debit: string;
  credit: string;
  /** Foreign-currency lines: the line currency, foreign amount and rate. */
  currency: string | null;
  foreignAmount: string | null;
  rate: string | null;
  /** i18n key: exchange difference / FX adjustment line. */
  note: string | null;
  /** #69 (lead r164, S4): the note's values (the points redeemed). */
  noteParams?: Record<string, string>;
  /** A journal line against an invoice: the invoice it settles. */
  reference: { schemaName: string; name: string } | null;
  /** #42: the line's cost centre and project, only when set (signed). */
  costCenter?: string | null;
  project?: string | null;
  /** #90: a journal line's donor restriction, only when set (signed). */
  donorRestriction?: string | null;
}

/**
 * The invoice a journal line is against. The stored snapshot names it
 * referenceType / referenceName; the document view (agent tools'
 * serialiser) as against: { schemaName, name }.
 */
export function lineReference(
  r: Record<string, unknown>
): { schemaName: string; name: string } | null {
  const against =
    r.against && typeof r.against === 'object'
      ? (r.against as Record<string, unknown>)
      : {};
  const name = str(r.referenceName) ?? str(against.name);
  const schemaName = str(r.referenceType) ?? str(against.schemaName);
  return name && schemaName ? { schemaName, name } : null;
}

export interface DocumentView {
  schemaName: string;
  name: string;
  cancel: boolean;
  /** Header fields: [i18n key, value]; values shown as stored. */
  fields: [string, string][];
  lines: LedgerLine[];
  /** Currency the line amounts are in (null: the company currency). */
  linesCurrency: string | null;
  totals: { debit: string; credit: string };
  balanced: boolean;
  items: Record<string, unknown>[];
  /** Task ac1: each discounted line's own figures, in `items`' order. */
  lineDiscounts: (LineBreakdown | null)[] | null;
  taxes: Record<string, unknown>[];
  references: Record<string, unknown>[];
  /** i18n key when the lines are not the complete ledger effect. */
  partial: string | null;
  /**
   * r22 (#18): a stock document's lines (item, places, quantity and unit,
   * rate, amount, a movement line's account); empty for any other document.
   * Its ledger lines are its signed `posting`.
   */
  stock: StockLine[];
  /** r22: a posted stock document's stock ledger entries (document view only). */
  stockEntries: Record<string, unknown>[];
  /**
   * Issue 245 round 2 (task dw2): the Amounts box, on an invoice with a
   * discount (off the whole invoice or, issue 253, on its lines alone) or a
   * payment with a write-off; else null.
   */
  amounts: DocumentAmounts | null;
}

/** Issue 245 round 2: one row of the Amounts box. */
export interface AmountRow {
  /** i18n key of the label. */
  key: string;
  /** The label's values: `percent` as signed, formatted by the page; `item`. */
  params?: Record<string, string>;
  /** A figure, exact (never rounded); absent on a percentage row. */
  amount?: string;
  /** A percentage as signed, without "%". */
  percent?: string;
  /** The last row: the total, or the money moved. */
  total?: boolean;
}

/**
 * Why a whole-invoice discount is shown as entered rather than worked out:
 * after tax or with points (expected), or (unchecked) both an amount and a
 * percentage, an unreadable figure, or totals that don't match it.
 */
export type AmountsFallback =
  | 'afterTax'
  | 'points'
  | 'both'
  | 'unreadable'
  | 'mismatch';

export interface DocumentAmounts {
  /** Worked out from the document's own totals, or the discount as entered. */
  worked: boolean;
  rows: AmountRow[];
  fallback: AmountsFallback | null;
  /** A fallback the page marks for attention (both, unreadable, mismatch). */
  unchecked: boolean;
  /** Issue 133: the tax is on the price before a discount after tax. */
  taxOnFull?: boolean;
  /**
   * Issue 253: a supplier's bill whose discount has no account to post to: it
   * comes off what its lines cost (Vietnam).
   */
  offCost?: boolean;
}

/** Exact units of a figure that must be there: missing or '' is unreadable. */
const present = (v: unknown): bigint | null =>
  v === null || v === undefined || v === '' ? null : toUnits(v);

/** Not zero, an unreadable value included (it is set, as something). */
const isSet = (v: unknown) => toUnits(v) !== 0n;

/**
 * Issue 245 round 2 (task dw2, LEAD-OK-plan.md): how an invoice's total is
 * reached when it has a discount off the whole invoice, from its own figures
 * (the signed snapshot on an approval, the view API's document on its page).
 *
 * The discount is read off the totals, D = net + Σ tax − grand (the core's
 * identity, Invoice.getGrandTotal), in exact scaled decimals; it is never
 * worked out from a percentage. Anything that can't be exact is shown as
 * entered, with no arithmetic: points either way, both an amount and a percentage, an unreadable figure,
 * a D of the wrong sign, or an amount the totals don't match.
 */
function invoiceAmounts(
  c: Snapshot,
  currency: string | null
): DocumentAmounts | null {
  const page =
    c.discount && typeof c.discount === 'object'
      ? (c.discount as Record<string, unknown>)
      : null;
  const amountIn = page ? page.amount : c.discountAmount;
  const percentIn = page ? page.percent : c.discountPercent;
  const afterTax = Boolean(page ? page.afterTax : c.discountAfterTax);
  const hasA = isSet(amountIn);
  const hasP = isSet(percentIn);
  if (!hasA && !hasP) return lineDiscountAmounts(c, currency);
  const a = toUnits(amountIn);
  const p = toUnits(percentIn);

  const asEntered = (fallback: AmountsFallback): DocumentAmounts => {
    const key = afterTax ? 'amounts.discountAfter' : 'amounts.discountBefore';
    const rows: AmountRow[] = [];
    if (hasA)
      rows.push({
        key,
        amount: a === null ? String(amountIn) : unitsToString(a),
      });
    if (hasP)
      rows.push({
        key,
        percent: p === null ? String(percentIn) : unitsToString(p, 0),
      });
    return {
      worked: false,
      rows,
      fallback,
      unchecked:
        fallback === 'both' ||
        fallback === 'unreadable' ||
        fallback === 'mismatch',
    };
  };

  if (hasA && hasP) return asEntered('both');
  if (afterTax) {
    const its = afterTaxAmounts(
      c,
      lineDiscounts(c).length
        ? { key: 'amounts.discountsAfterLess' }
        : hasA
        ? { key: 'amounts.discountAfterLess', entered: a }
        : { key: 'amounts.discountAfterLessPercent', percent: p }
    );
    return its === undefined ? asEntered('afterTax') : its;
  }
  if (
    c.redeemLoyaltyPoints ||
    isSet(c.returnedPointsValue) ||
    c.loyaltyRedemption ||
    c.loyaltyReturned
  )
    return asEntered('points');
  if (a === null || p === null) return asEntered('unreadable');

  const net = present(c.netTotal);
  const grand = present(c.grandTotal);
  const taxes = rowsOf(c.taxes).map((r) => present(r.amount));
  if (net === null || grand === null || taxes.some((u) => u === null))
    return asEntered('unreadable');
  const tax = (taxes as bigint[]).reduce((x, y) => x + y, 0n);
  // What the totals take off: positive on an invoice, negative on a return
  // (its net and tax are negative, its discount gives back the other way).
  const d = net + tax - grand;
  const sign = c.isReturn ? -1n : 1n;
  if (d * sign <= 0n) return asEntered('mismatch');

  // An approval from before the account was in the content says nothing.
  const account = page ? page.account : c.discountAccount;
  const offCost =
    c.schemaName === 'PurchaseInvoice' && !c.isReturn && account === null;
  const linesDiscounted = rowsOf(c.items).some((r) =>
    page
      ? Boolean(r.discount)
      : isSet(r.itemDiscountAmount) || isSet(r.itemDiscountPercent)
  );
  const discountRows: AmountRow[] = [];
  if (hasA) {
    // The signed amount, with the document's sign (a return stores its share
    // of the invoice's as a positive amount).
    const abs = a < 0n ? -a : a;
    const whole = sign * abs;
    if (!linesDiscounted) {
      if (d !== whole) return asEntered('mismatch');
    } else {
      // Exact: the line part is what the totals take beyond the signed
      // whole-invoice amount; 0 or the other way round is not a split.
      const lines = d - whole;
      if (lines * sign <= 0n) return asEntered('mismatch');
      discountRows.push({
        key: 'amounts.discountsLines',
        amount: unitsToString(-lines),
      });
    }
    discountRows.push({
      key: 'amounts.discountBefore',
      amount: unitsToString(-whole),
    });
  } else {
    // A percentage is never turned into an amount: with line discounts the
    // row is all of them, its label naming the whole-invoice percentage.
    discountRows.push({
      key: linesDiscounted
        ? 'amounts.discountsBothPercent'
        : 'amounts.discountBeforePercent',
      params: { percent: unitsToString(p, 0) },
      amount: unitsToString(-d),
    });
  }
  return {
    worked: true,
    rows: [
      { key: 'amounts.lines', amount: unitsToString(net) },
      ...discountRows,
      { key: 'amounts.beforeTax', amount: unitsToString(net - d) },
      { key: 'amounts.tax', amount: unitsToString(tax) },
      { key: 'amounts.total', amount: unitsToString(grand), total: true },
    ],
    fallback: null,
    unchecked: false,
    ...(offCost ? { offCost } : {}),
  };
}

/** Points either way: the total has more in it than discount and tax. */
const hasPoints = (c: Snapshot) =>
  !!c.redeemLoyaltyPoints ||
  isSet(c.returnedPointsValue) ||
  !!c.loyaltyRedemption ||
  !!c.loyaltyReturned;

/**
 * Issue 133: an invoice with its discount after tax, worked out from its own
 * totals. What they take off is the discount as it posts, and the server
 * says which one that is (`afterTaxDiscount`): without the tax in it, or, on
 * an invoice from before issue 122, all of it. A credit note that takes the
 * rest has the invoice's terms, not its own: they are never shown for it.
 * Undefined when the server doesn't say, or the figures don't fit: then as
 * entered; null for such a note: no box.
 */
function afterTaxAmounts(
  c: Snapshot,
  as: { key: string; entered?: bigint | null; percent?: bigint | null }
): DocumentAmounts | null | undefined {
  const said = c.afterTaxDiscount as AfterTaxDiscount | undefined;
  const way = said?.tax;
  if (way !== 'less' && way !== 'full' && way !== 'none') return undefined;
  const rest = !!said?.rest;
  const no = rest ? null : undefined;
  const net = present(c.netTotal);
  const grand = present(c.grandTotal);
  const taxes = rowsOf(c.taxes).map((r) => present(r.amount));
  if (
    hasPoints(c) ||
    net === null ||
    grand === null ||
    taxes.some((u) => u === null)
  )
    return no;
  const tax = (taxes as bigint[]).reduce((x, y) => x + y, 0n);
  const d = net + tax - grand;
  const off = c.isReturn ? -d : d;
  const row: AmountRow = {
    key: 'amounts.discountAfterFull',
    amount: unitsToString(-d),
  };
  if (rest) {
    if (way === 'less') row.key = 'amounts.discountsAfterLess';
  } else {
    if (off <= 0n || as.percent === null || as.entered === null)
      return undefined;
    if (as.entered !== undefined) {
      const whole = abs(as.entered);
      if (way === 'less' ? off > whole : off !== whole) return undefined;
      if (way === 'less') row.params = { amount: unitsToString(whole) };
    } else if (as.percent !== undefined && way === 'less')
      row.params = { percent: unitsToString(as.percent, 0) };
    if (way === 'less') row.key = as.key;
  }
  return {
    worked: true,
    rows: [
      { key: 'amounts.lines', amount: unitsToString(net) },
      row,
      { key: 'amounts.beforeTax', amount: unitsToString(net - d) },
      { key: 'amounts.tax', amount: unitsToString(tax) },
      { key: 'amounts.total', amount: unitsToString(grand), total: true },
    ],
    fallback: null,
    unchecked: false,
    ...(way === 'full' ? { taxOnFull: true } : {}),
  };
}

const abs = (u: bigint) => (u < 0n ? -u : u);
const ONE = toUnits('1') as bigint;

/** One line's discount as it is entered, and what it can come to. */
interface LineDiscount {
  /** Its place among the document's lines. */
  index: number;
  item: string;
  /** Off each unit. */
  each: unknown;
  percent: unknown;
  /** Exact, unsigned, before the core rounds it; empty: unreadable. */
  comesTo: bigint[];
}

/** The lines with a discount, from a signed snapshot or the view API. */
function lineDiscounts(c: Snapshot): LineDiscount[] {
  return rowsOf(c.items).flatMap((r, index) => {
    const page =
      r.discount && typeof r.discount === 'object'
        ? (r.discount as Record<string, unknown>)
        : null;
    const each = page ? page.amount : r.itemDiscountAmount;
    const percent = page ? page.percent : r.itemDiscountPercent;
    const hasEach = isSet(each);
    const hasPercent = isSet(percent);
    if (!hasEach && !hasPercent) return [];
    const amount = present(r.amount);
    const comesTo: (bigint | null)[] = [];
    if (page) {
      // The view gives the line after its discount as the core keeps it.
      const left = present(r.discountedAmount);
      comesTo.push(
        amount === null || left === null ? null : abs(amount) - abs(left)
      );
    } else {
      // The snapshot doesn't say which one counts when a line holds both.
      const quantity = present(r.quantity);
      const e = toUnits(each);
      const p = toUnits(percent);
      if (hasEach)
        comesTo.push(
          quantity === null || e === null ? null : abs(e * quantity) / ONE
        );
      if (hasPercent)
        comesTo.push(
          amount === null || p === null ? null : abs(amount * p) / ONE / 100n
        );
    }
    return [
      {
        index,
        item: String(r.item ?? ''),
        each: hasEach ? each : null,
        percent: hasPercent ? percent : null,
        comesTo: comesTo.some((x) => x === null) ? [] : (comesTo as bigint[]),
      },
    ];
  });
}

/** More ways to add up than this isn't worth checking: shown as entered. */
const MOST_SUMS = 4096;

/**
 * Task ac1 (issue 253): an invoice whose only discounts are on its lines: how its
 * total is reached, as for a discount off the whole invoice. The discount
 * is what the totals take off (D, as above), shown when it is what the
 * lines' own discounts come to, each rounded to the currency's smallest
 * unit as the core rounds it (so within one unit a line). Otherwise each
 * line's discount is shown as entered, with no arithmetic. Null when no
 * line has one, or when the totals take none (discounting is off): the
 * invoice gives no discount then, and reads as one without.
 */
function lineDiscountAmounts(
  c: Snapshot,
  currency: string | null
): DocumentAmounts | null {
  const lines = lineDiscounts(c);
  if (!lines.length) return null;
  const asEntered = (fallback: AmountsFallback): DocumentAmounts => ({
    worked: false,
    rows: lines.flatMap((l): AmountRow[] => {
      const params = { item: l.item };
      const each = toUnits(l.each);
      const percent = toUnits(l.percent);
      return [
        ...(l.each !== null
          ? [
              {
                key: 'amounts.lineDiscountEach',
                params,
                amount: each === null ? String(l.each) : unitsToString(each),
              },
            ]
          : []),
        ...(l.percent !== null
          ? [
              {
                key: 'amounts.lineDiscount',
                params,
                percent:
                  percent === null
                    ? String(l.percent)
                    : unitsToString(percent, 0),
              },
            ]
          : []),
      ];
    }),
    fallback,
    unchecked: fallback !== 'afterTax' && fallback !== 'points',
  });
  const net = present(c.netTotal);
  const grand = present(c.grandTotal);
  const taxes = rowsOf(c.taxes).map((r) => present(r.amount));
  const readable =
    net !== null && grand !== null && taxes.every((u) => u !== null);
  const tax = (taxes as bigint[]).reduce((x, y) => x + (y ?? 0n), 0n);
  const d = readable ? net + tax - grand : null;
  if (d === 0n) return null;
  if (c.discountAfterTax || c.lineDiscountsAfterTax)
    return (
      afterTaxAmounts(c, { key: 'amounts.discountsAfterLess' }) ??
      asEntered('afterTax')
    );
  if (
    c.redeemLoyaltyPoints ||
    isSet(c.returnedPointsValue) ||
    c.loyaltyRedemption ||
    c.loyaltyReturned
  )
    return asEntered('points');
  if (!readable || d === null) return asEntered('unreadable');
  if (lines.some((l) => !l.comesTo.length)) return asEntered('unreadable');
  if (d > 0n === Boolean(c.isReturn)) return asEntered('mismatch');
  let sums = new Set([0n]);
  for (const l of lines) {
    const next = new Set<bigint>();
    for (const s of sums) for (const x of l.comesTo) next.add(s + x);
    sums = next;
    if (sums.size > MOST_SUMS) return asEntered('both');
  }
  const slack =
    (ONE / 10n ** BigInt(currencyDecimals(currency))) * BigInt(lines.length);
  if (![...sums].some((s) => abs(s - abs(d)) <= slack))
    return asEntered(
      lines.some((l) => l.comesTo.length > 1) ? 'both' : 'mismatch'
    );
  return {
    worked: true,
    rows: [
      { key: 'amounts.lines', amount: unitsToString(net) },
      { key: 'amounts.discountsLines', amount: unitsToString(-d) },
      { key: 'amounts.beforeTax', amount: unitsToString(net - d) },
      { key: 'amounts.tax', amount: unitsToString(tax) },
      { key: 'amounts.total', amount: unitsToString(grand), total: true },
    ],
    fallback: null,
    unchecked: false,
  };
}

/** A discounted line's own figures (Product/UX ac1 S2), for its row. */
export interface LineBreakdown {
  /** As entered: a percentage, or an amount off each unit; null: not so. */
  percent: string | null;
  each: string | null;
  /** What it takes off the line, signed; null: only what was entered. */
  off: string | null;
  /** The line after it. */
  net: string | null;
}

/** Half away from zero, as the core rounds each line's discount. */
function roundTo(u: bigint, unit: bigint): bigint {
  const up = ((abs(u) + unit / 2n) / unit) * unit;
  return u < 0n ? -up : up;
}

/**
 * Which of its figures each line takes, when exactly one way makes them add
 * up to `target`; else null. A line has two only when it holds an amount
 * and a percentage, and the signed content doesn't say which one counts.
 */
function onlyWay(options: bigint[][], target: bigint): bigint[] | null {
  let ways = new Map<bigint, bigint[] | null>([[0n, []]]);
  for (const line of options) {
    const next = new Map<bigint, bigint[] | null>();
    for (const [sum, way] of ways)
      for (const x of new Set(line))
        next.set(sum + x, next.has(sum + x) || !way ? null : [...way, x]);
    ways = next;
    if (ways.size > MOST_SUMS) return null;
  }
  return ways.get(target) ?? null;
}

/**
 * Task ac1 (issue 253, Product/UX S2): each discounted line's discount and
 * what the line comes to, by its place in `items`. The figures are shown
 * only when, to the unit, the lines' discounts add up to the box's and the
 * lines after them to its total before tax; else what was entered is, with
 * no arithmetic. Null when no line has one or the totals take none.
 */
function lineBreakdowns(
  c: Snapshot,
  amounts: DocumentAmounts | null,
  currency: string | null
): (LineBreakdown | null)[] | null {
  const lines = amounts ? lineDiscounts(c) : [];
  if (!amounts || !lines.length) return null;
  const items = rowsOf(c.items);
  const unit = ONE / 10n ** BigInt(currencyDecimals(currency));
  const options = lines.map((l) => l.comesTo.map((x) => roundTo(x, unit)));
  const row = (key: string) => {
    const r = amounts.rows.find((x) => x.key === key);
    return r ? toUnits(r.amount) : null;
  };
  const gross = items.map((r) => present(r.amount));
  let offs: bigint[] | null = null;
  if (
    amounts.worked &&
    options.every((o) => o.length) &&
    gross.every((g) => g !== null) &&
    (gross as bigint[]).reduce((x, y) => x + y, 0n) === row('amounts.lines')
  ) {
    const own = row('amounts.discountsLines');
    const all = row('amounts.discountsBothPercent');
    if (own !== null) offs = onlyWay(options, abs(own));
    else if (all !== null && lines.every((l) => l.comesTo.length === 1)) {
      // The whole invoice's percentage is off what the lines leave, before
      // their rounding (Invoice.getInvoiceDiscountAmount).
      const left =
        abs(row('amounts.lines') ?? 0n) -
        lines.reduce((x, l) => x + l.comesTo[0], 0n);
      const p = toUnits(c.discountPercent ?? pageDiscount(c)?.percent) ?? 0n;
      const whole = roundTo((left * p) / ONE / 100n, unit);
      const mine = options.map((o) => o[0]);
      if (mine.reduce((x, y) => x + y, whole) === abs(all)) offs = mine;
    }
  }
  const out: (LineBreakdown | null)[] = items.map(() => null);
  lines.forEach((l, i) => {
    const off = offs ? offs[i] : null;
    // With both entered: the one the total takes.
    const both = options[i].length === 2 && off !== null;
    const each = l.each !== null && !(both && options[i][0] !== off);
    const percent = l.percent !== null && !(both && options[i][1] !== off);
    const plain = (v: unknown, pad?: number) => {
      const u = toUnits(v);
      return u === null ? String(v) : unitsToString(u, pad);
    };
    const g = gross[l.index];
    const sign = c.isReturn ? -1n : 1n;
    out[l.index] = {
      percent: percent ? plain(l.percent, 0) : null,
      each: each ? plain(l.each) : null,
      off: off === null ? null : unitsToString(-sign * off),
      net: off === null || g === null ? null : unitsToString(g - sign * off),
    };
  });
  return out;
}

/** The page answer's discount off the whole invoice. */
const pageDiscount = (c: Snapshot) =>
  c.discount && typeof c.discount === 'object'
    ? (c.discount as Record<string, unknown>)
    : null;

/**
 * Issue 245 round 2: a payment with a write-off: the debt it settles
 * (`amount`), what is written off, and the money that moves, amount −
 * writeoff (the core's amountPaid). Its tax rows move tax between tax
 * accounts, not money (Payment.getPosting). No box without a readable
 * write-off, amount and direction.
 */
function paymentAmounts(c: Snapshot): DocumentAmounts | null {
  const writeoff = present(c.writeoff);
  const amount = present(c.amount);
  if (!writeoff || amount === null) return null;
  const moved =
    c.paymentType === 'Receive'
      ? 'amounts.received'
      : c.paymentType === 'Pay'
      ? 'amounts.paidOut'
      : null;
  if (!moved) return null;
  return {
    worked: true,
    rows: [
      { key: 'amounts.settled', amount: unitsToString(amount) },
      { key: 'amounts.writtenOff', amount: unitsToString(-writeoff) },
      { key: moved, amount: unitsToString(amount - writeoff), total: true },
    ],
    fallback: null,
    unchecked: false,
  };
}

/**
 * Issue 245 round 2 (Product/UX dw2-1 S2-1): whether a payment's signed
 * content has a readable write-off (PaymentSettlesCard then says "Settled").
 */
export function hasWriteOff(snapshot: Snapshot | undefined | null): boolean {
  const u = present(contentOf(snapshot).writeoff);
  return u !== null && u !== 0n;
}

/** The header fields a worked-out box shows instead (not repeated above it). */
const MOVED_FIELDS: Record<string, string[]> = {
  SalesInvoice: ['field.netTotal', 'field.grandTotal'],
  PurchaseInvoice: ['field.netTotal', 'field.grandTotal'],
  Payment: ['field.amount', 'field.writeoff'],
};

const str = (v: unknown) =>
  v === null || v === undefined || v === '' ? null : String(v);

const neg = (v: unknown) => {
  const u = toUnits(v);
  return u === null ? String(v) : unitsToString(-u);
};

/** #52: the document view says no shipping bill is recorded for an export. */
export const SHIPPING_BILL_NONE = 'none';

/** Signed amount (debit positive) to a debit/credit pair. */
function sided(units: bigint): { debit: string; credit: string } {
  return units >= 0n
    ? { debit: unitsToString(units), credit: '0.00' }
    : { debit: '0.00', credit: unitsToString(-units) };
}

function foreign(rate: unknown) {
  const u = toUnits(rate);
  return (
    rate !== null &&
    rate !== undefined &&
    rate !== '' &&
    u !== 0n &&
    u !== toUnits('1')
  );
}

/**
 * Task en1: a journal entry's remark for a page in `lang`: Pacioli's English
 * copy (remarkEn) on an en page when the entry has one, else the stored
 * remark, in the company's language.
 */
export function remarkFor(
  c: Record<string, unknown>,
  lang: string | undefined
): string | null {
  return (lang === 'en' ? str(c.remarkEn) : null) ?? str(c.userRemark);
}

/**
 * Issue 258: the fields of a request that no longer covers the date printed
 * on the invoice: that row is the request's, and the one now is beside it.
 */
export function withAskedDate(
  fields: [string, string][],
  dates: StaleDates | undefined
): [string, string][] {
  if (!dates) return fields;
  const now: [string, string] = ['field.invoiceDateNow', dates.now ?? '–'];
  const at = fields.findIndex(([k]) => k === 'field.invoiceDate');
  const total = fields.findIndex(([k]) => k === 'field.netTotal');
  const out = [...fields];
  if (at < 0) out.splice(total < 0 ? out.length : total, 0, now);
  else out.splice(at, 1, ['field.invoiceDateAsked', out[at][1]], now);
  return out;
}

/**
 * Issue 407: likewise for whether the sale counts as tax-exempt. The values
 * are Exemptions as JSON (`exemptionWords` says them).
 */
export function withAskedExemption(
  fields: [string, string][],
  exemption: StaleExemption | undefined
): [string, string][] {
  if (!exemption) return fields;
  const rows: [string, string][] = [
    ['field.taxExemptAsked', JSON.stringify(exemption.signed)],
    ['field.taxExemptNow', JSON.stringify(exemption.now)],
  ];
  const out = fields.filter(([k]) => k !== 'field.taxExempt');
  const at = fields.findIndex(([k]) =>
    ['field.taxExempt', 'field.netTotal'].includes(k)
  );
  out.splice(at < 0 ? out.length : at, 0, ...rows);
  return out;
}

export function documentView(
  snapshot: Snapshot | undefined,
  companyCurrency: string | null,
  lang?: string,
  /** Issue 133: beside a signed snapshot; the page's document has its own. */
  afterTaxDiscount?: AfterTaxDiscount | null
): DocumentView {
  const cancel = isCancelSnapshot(snapshot);
  const c = afterTaxDiscount
    ? { ...contentOf(snapshot), afterTaxDiscount }
    : contentOf(snapshot);
  const schemaName = String(c.schemaName ?? '');
  const fields: [string, string][] = [];
  const lines: LedgerLine[] = [];
  const field = (key: string, v: unknown) => {
    const s = str(v);
    if (s !== null) fields.push([key, s]);
  };
  let linesCurrency: string | null = null;
  let partial: string | null = null;
  let items: Record<string, unknown>[] = [];
  let taxes: Record<string, unknown>[] = [];
  let references: Record<string, unknown>[] = [];
  let stock: StockLine[] = [];
  let stockEntries: Record<string, unknown>[] = [];

  field('field.date', c.date);
  // r39 (core-dev-2 r14): an invoice's due date, when it has one (it is
  // part of the posting content, so what is approved).
  field('field.dueDate', c.dueDate);
  // #47: the order an invoice or transfer fulfils, when it has one (in the
  // posting content only when set, so what is approved; old hashes keep).
  field('field.order', c.order);

  if (schemaName === 'JournalEntry') {
    field('field.entryType', c.entryType);
    field('field.referenceNumber', c.referenceNumber);
    field('field.referenceDate', c.referenceDate);
    field('field.remark', remarkFor(c, lang));
    field('field.revaluationBasis', c.revaluationBasis);
    // Issue 457: of a profit remittance (in the content only when set).
    field('field.profitRemittanceYear', c.profitRemittanceYear);
    field('field.remittanceNoticeDate', c.remittanceNoticeDate);
    for (const r of rowsOf(c.accounts)) {
      const isForeign = Boolean(r.currency);
      const foreignAmount = isForeign
        ? toUnits(r.foreignDebit) !== 0n
          ? str(r.foreignDebit)
          : toUnits(r.foreignCredit) !== 0n
          ? neg(r.foreignCredit)
          : '0'
        : null;
      lines.push({
        account: String(r.account ?? ''),
        party: str(r.party),
        debit: String(r.debit ?? '0.00'),
        credit: String(r.credit ?? '0.00'),
        currency: str(r.currency),
        foreignAmount,
        rate: isForeign ? str(r.exchangeRate) : null,
        note:
          r.isExchangeDifference && r.fxAdjustment
            ? 'line.ratesTakenBack'
            : r.isExchangeDifference
            ? 'line.exchangeDifference'
            : r.fxAdjustment
            ? 'line.fxAdjustment'
            : null,
        reference: lineReference(r),
        // #42 P2: in the posting content only when set (so approved).
        ...dimensionsOf(r),
      });
    }
  } else if (schemaName === 'Payment') {
    field('field.paymentType', c.paymentType);
    field('field.party', c.party);
    field('field.paymentMethod', c.paymentMethod);
    field('field.amount', c.amount);
    // The view API's serialisation names the accounts by role instead.
    field('field.cashAccount', c.cashAccount);
    field('field.partyAccount', c.partyAccount);
    field('field.currency', c.currency);
    field('field.exchangeRate', c.exchangeRate);
    field('field.referenceId', c.referenceId);
    field('field.clearanceDate', c.clearanceDate);
    if (toUnits(c.writeoff)) field('field.writeoff', c.writeoff);
    const isForeign =
      foreign(c.exchangeRate) && str(c.currency) !== companyCurrency;
    // What the payment posts (agent-tools/batches.ts ledgerEffectOf):
    // Dr paymentAccount, Cr account, by the amount.
    const partyAccount = c.paymentType === 'Pay' ? c.paymentAccount : c.account;
    for (const [account, units] of [
      [c.paymentAccount, toUnits(c.amount) ?? 0n],
      [c.account, -(toUnits(c.amount) ?? 0n)],
    ] as [unknown, bigint][]) {
      lines.push({
        account: String(account ?? ''),
        party: account === partyAccount ? str(c.party) : null,
        ...sided(units),
        currency: isForeign ? str(c.currency) : null,
        foreignAmount: null,
        rate: isForeign ? str(c.exchangeRate) : null,
        note: null,
        reference: null,
      });
    }
    references = rowsOf(c.for);
    taxes = rowsOf(c.taxes);
    if (toUnits(c.writeoff) || taxes.length) partial = 'partial.writeoff';
  } else if (
    schemaName === 'SalesInvoice' ||
    schemaName === 'PurchaseInvoice'
  ) {
    field('field.party', c.party);
    field('field.currency', c.currency);
    field('field.exchangeRate', c.exchangeRate);
    // task k113 (issue 113 C7, c113 FU 12): a cooperative's invoice, with a
    // member or with others (in the posting content only when set, so what
    // is approved).
    field('field.memberTransaction', c.memberTransaction);
    // Issue 457: the goods document it was made from (only when set).
    field('field.backReference', c.backReference);
    const invoiceNow = c.invoiceNow as
      | Record<string, unknown>
      | null
      | undefined;
    if (invoiceNow) {
      const identity = invoiceNow.partyLegalIdentity as {
        legalRegistrationNumber?: string | null;
        isIndividual?: boolean;
      } | null;
      field(
        'field.legalRegistrationNumber',
        identity?.isIndividual
          ? '__INVOICENOW_INDIVIDUAL__'
          : identity?.legalRegistrationNumber ||
              '__INVOICENOW_IDENTITY_MISSING__'
      );
      // task gstn (issue 120): the customer's GST number, as signed on a sale
      // (no row when none was signed).
      if (schemaName === 'SalesInvoice')
        field(
          'field.partyGstRegistrationNumber',
          invoiceNow.partyGstRegistrationNumber
        );
      if (schemaName === 'PurchaseInvoice') {
        field(
          'field.receivedByPeppol',
          invoiceNow.receivedByPeppol ? '__YES__' : '__NO__'
        );
        field('field.supplierDocumentUuid', invoiceNow.supplierDocumentUuid);
      }
    }
    field('field.documentUuid', c.documentUuid);
    // Issue 238: the supplier's own bill number, as signed (in the content
    // only when set).
    if (schemaName === 'PurchaseInvoice')
      field('field.supplierReference', c.supplierReference);
    // Issue 340: the VAT invoice's series and number, as signed (in the
    // content only when set), on a bill or a sale issued elsewhere.
    field('field.invoiceSeries', c.invoiceSeries);
    field('field.invoiceNumber', c.invoiceNumber);
    // Issue 258: the date printed on it, as signed (only when set). The VAT
    // rate and the return go by it, so it is compared with the paper.
    field('field.invoiceDate', c.invoiceDate);
    // Issue 407: a US sale to a tax-exempt customer, as signed (only when
    // exempt). The sales tax report lists it as exempt by this.
    if (c.customerTaxExempt)
      field(
        'field.taxExempt',
        JSON.stringify({ certificate: str(c.exemptionCertificate) })
      );

    if (c.isReturn) field('field.returnAgainst', c.returnAgainst ?? '—');
    // task rsn: a note's reason, as signed (in the content only when set;
    // a note stored before it was asked for has none).
    if (c.isReturn) field('field.returnReason', c.returnReason);
    // #52 (India): an export, and (the document view only, not signed
    // content) its shipping bill: number|date|port, or none recorded yet.
    if (c.gstExport) {
      field('field.gstExport', c.gstExport);
      if ('shippingBill' in c && !c.isReturn) {
        const b = c.shippingBill as Record<string, unknown> | null;
        field(
          'field.shippingBill',
          b
            ? `${str(b.billNumber) ?? ''}|${str(b.billDate) ?? ''}|${
                str(b.portCode) ?? ''
              }`
            : SHIPPING_BILL_NONE
        );
      }
    }
    field('field.netTotal', c.netTotal);
    field('field.grandTotal', c.grandTotal);
    field('field.outstandingAmount', c.outstandingAmount);
    if (
      c.baseGrandTotal !== undefined &&
      !sameNumber(c.baseGrandTotal, c.grandTotal)
    ) {
      field('field.baseGrandTotal', c.baseGrandTotal);
    }
    // Issue 295: signed only on a return that takes any.
    const rest = c.foreignRest as { largest?: unknown } | undefined;
    if (rest) field('field.foreignRest', rest.largest);
    items = rowsOf(c.items);
    taxes = rowsOf(c.taxes);
    const isForeign = foreign(c.exchangeRate);
    if (isForeign) linesCurrency = str(c.currency);
    // Sales: Dr party account, Cr income and tax. Purchase: the reverse.
    const sign = schemaName === 'PurchaseInvoice' ? -1n : 1n;
    const total = isForeign ? c.grandTotal : c.baseGrandTotal ?? c.grandTotal;
    const push = (account: unknown, units: bigint, party: unknown) =>
      units !== 0n &&
      lines.push({
        account: String(account ?? ''),
        party: str(party),
        ...sided(units),
        currency: null,
        foreignAmount: null,
        rate: null,
        note: null,
        reference: null,
      });
    push(c.account, sign * (toUnits(total) ?? 0n), c.party);
    for (const r of items)
      push(r.account, -sign * (toUnits(r.amount) ?? 0n), null);
    for (const r of taxes)
      push(r.account, -sign * (toUnits(r.amount) ?? 0n), null);
    const discounted =
      toUnits(c.discountAmount) ||
      toUnits(c.discountPercent) ||
      items.some(
        (r) => toUnits(r.itemDiscountAmount) || toUnits(r.itemDiscountPercent)
      );
    // r162 (#69, the bookkeeper's v0.4.2 check): a sales invoice that
    // redeems loyalty points also posts Dr its loyalty expense account
    // (SalesInvoice.getPosting): points × the program's conversion factor,
    // master data the content doesn't carry. grandTotal is net of exactly
    // that amount, and the gate refuses content that wouldn't post balanced
    // (agent-tools/approvals.ts journalImbalance), so it is what the lines
    // above leave over. A redemption is never on a foreign invoice (the core
    // refuses it). With a discount the leftover holds the discount too, so
    // it stays partial as before. Issue 201: a return posts it the other way.
    if (
      schemaName === 'SalesInvoice' &&
      c.redeemLoyaltyPoints &&
      !discounted &&
      !isForeign
    ) {
      const left =
        sumUnits(lines.map((l) => l.credit)) -
        sumUnits(lines.map((l) => l.debit));
      // #69 (lead r164, Product/UX S4): the line says why it's there.
      if (
        push(
          c.loyaltyExpenseAccount,
          left > 0n !== Boolean(c.isReturn) ? left : 0n,
          null
        ) &&
        c.loyaltyPoints
      )
        Object.assign(lines[lines.length - 1], {
          note: c.isReturn ? 'line.loyaltyPointsBack' : 'line.loyaltyPoints',
          noteParams: { count: String(c.loyaltyPoints) },
        });
    }
    partial = discounted
      ? 'partial.discount'
      : isForeign
      ? 'partial.foreign'
      : null;
  } else if (isStockSchema(schemaName)) {
    // r22 (#18): a stock document. Its lines are its own (places, units);
    // its ledger lines are what it posts, as its approval signs them
    // (`posting`, the accounts and amounts its valuation gives). A movement
    // that posts nothing (a transfer) has none.
    if (schemaName === 'StockMovement') {
      field('field.movementType', c.movementType);
    } else {
      field('field.party', c.party);
      if (c.isReturn) field('field.returnAgainst', c.returnAgainst ?? '—');
      field('field.backReference', c.backReference);
    }
    stock = stockLines(c);
    stockEntries = rowsOf(c.stockLedgerEntries);
    const posting = stockPosting(c);
    if (posting === null) partial = 'partial.stockNoPosting';
    for (const r of posting ?? [])
      lines.push({
        account: r.account,
        party: null,
        debit: r.debit,
        credit: r.credit,
        currency: null,
        foreignAmount: null,
        rate: null,
        note: null,
        reference: null,
      });
  } else {
    field('field.party', c.party);
    field('field.grandTotal', c.grandTotal);
    items = rowsOf(c.items);
  }

  const debit = sumUnits(lines.map((l) => l.debit));
  const credit = sumUnits(lines.map((l) => l.credit));
  const amounts =
    schemaName === 'Payment'
      ? paymentAmounts(c)
      : schemaName === 'SalesInvoice' || schemaName === 'PurchaseInvoice'
      ? invoiceAmounts(c, str(c.currency) ?? companyCurrency)
      : null;
  const lineDiscounted = schemaName.endsWith('Invoice')
    ? lineBreakdowns(c, amounts, str(c.currency) ?? companyCurrency)
    : null;
  const moved = amounts?.worked ? MOVED_FIELDS[schemaName] ?? [] : [];
  return {
    schemaName,
    name: String(c.name ?? ''),
    cancel,
    fields: fields.filter(([k]) => !moved.includes(k)),
    amounts,
    lines,
    linesCurrency,
    totals: { debit: unitsToString(debit), credit: unitsToString(credit) },
    balanced: debit === credit,
    items,
    lineDiscounts: lineDiscounted,
    taxes,
    references,
    partial,
    stock,
    stockEntries,
  };
}

/**
 * Task gst1 (issue 175): an invoice's tax rows as the page shows them, one
 * per account and rate. A stored row is one per tax account outside
 * Vietnam, and its `rate` is one line's when the lines' rates differ; the
 * read gives each rate in `rates` (rate, base, amount; they add up to the
 * row), and its `rate` is null then. Rows without `rates` (a payment's
 * write-off) show as they are. A 0% part with no tax beside other rates (a
 * nil-rated line) gets no row of its own, as on the print.
 *
 * Task pr1: an approval's signed rows take their rates from `signed`
 * (`taxRates`), by position; the amounts stay the signed ones' parts.
 */
export function taxRowsByRate(
  taxes: object[],
  signed?: SignedTaxRate[] | null
): Record<string, unknown>[] {
  return (taxes as Record<string, unknown>[]).flatMap((stored, i) => {
    const given = signed?.[i];
    const row =
      given && given.account === stored.account
        ? { ...stored, rate: given.rate, rates: given.rates }
        : stored;
    const rates = Array.isArray(row.rates)
      ? (row.rates as Record<string, unknown>[])
      : null;
    if (!rates || !rates.length) return [row];
    return rates
      .filter(
        (p, _, all) =>
          all.length === 1 || Number(p.rate) !== 0 || toUnits(p.amount) !== 0n
      )
      .map((p) => ({ ...row, rate: p.rate, amount: p.amount }));
  });
}

function sameNumber(a: unknown, b: unknown) {
  const x = toUnits(a);
  const y = toUnits(b);
  return x !== null && x === y;
}

/* ------------------------------------------------------------------ */
/* One line per document in a batch                                    */
/* ------------------------------------------------------------------ */

export interface DocumentSummaryLine {
  date: string | null;
  /** The party, or for a journal entry its remark or first account. */
  what: string | null;
  /** Grand total (invoice), amount (payment), total debit (journal entry). */
  total: string | null;
  /** Set when the total is in a currency other than the company's. */
  currency: string | null;
  /** Task ac1 (issue 245): a payment with a write-off, the server's figures. */
  payment?: PaymentMoney;
  /** Issue 404: `total` is what a supplier credits; more posts than that. */
  supplierCredit?: true;
  /**
   * i18n key of a qualifier the document's name doesn't already say: a
   * cancellation. r24: a return, a payment's direction and a movement's
   * type are in the name (lib/docTypes), so they are no tag.
   */
  tag: string | null;
  cancel: boolean;
  /**
   * A journal entry with no remark: the page may show the agent's reason
   * (from the call that created the draft) beside `what`, never in place
   * of it. See `lineParts`.
   */
  needsReason: boolean;
}

/**
 * RULE (approval surface): a line the Human scans always carries facts from
 * the hashed content. The agent's words may be added beside them, marked as
 * the agent's, but never stand in for them. So `facts` is always the
 * snapshot's own `what` (a journal entry's remark, else party, else first
 * account), and `agent` is only ever extra: the creating call's reason, for
 * a journal entry with no remark.
 */
export function lineParts(
  line: DocumentSummaryLine,
  reason: string | null | undefined
): { facts: string | null; agent: string | null } {
  return {
    facts: line.what,
    agent: line.needsReason && reason ? reason : null,
  };
}

/**
 * What a document's row in the batch list says, from its stored snapshot
 * (the content that was hashed), never from the live draft.
 */
export function documentSummary(
  snapshot: Snapshot | undefined,
  companyCurrency: string | null,
  lang?: string
): DocumentSummaryLine {
  const c = contentOf(snapshot);
  const out: DocumentSummaryLine = {
    date: str(c.date),
    what: str(c.party),
    total: null,
    currency: null,
    tag: null,
    cancel: isCancelSnapshot(snapshot),
    needsReason: false,
  };
  const ownCurrency = (cur: unknown, rate: unknown) => {
    const s = str(cur);
    return s && s !== companyCurrency && foreign(rate) ? s : null;
  };
  switch (c.schemaName) {
    case 'SalesInvoice':
    case 'PurchaseInvoice':
      out.total = str(c.grandTotal);
      out.currency = ownCurrency(c.currency, c.exchangeRate);
      break;
    case 'Payment':
      out.total = str(c.amount);
      out.currency = ownCurrency(c.currency, c.exchangeRate);
      break;
    case 'JournalEntry': {
      const rows = rowsOf(c.accounts);
      out.needsReason = str(c.userRemark) === null;
      out.what =
        remarkFor(c, lang) ??
        str(rows.find((r) => str(r.party))?.party) ??
        str(rows[0]?.account);
      out.total = unitsToString(sumUnits(rows.map((r) => r.debit)));
      break;
    }
    case 'Shipment':
    case 'PurchaseReceipt':
    case 'StockMovement': {
      // r22: the value it posts (a shipment's lines carry only a reference
      // price); a movement's line names its first item (its type is in
      // its name, r24).
      out.total = stockPostedTotal(c);
      if (c.schemaName === 'StockMovement') {
        out.what = str(stockLines(c)[0]?.item);
      }
      break;
    }
    default:
      out.total = str(c.grandTotal);
  }
  if (out.cancel) out.tag = 'summary.cancel';
  return out;
}

/**
 * What a journal entry's own lines settle (lines `against` an invoice), from
 * a stored snapshot or the document view: the same shape as the batch
 * summary's `settles`, the amount being a sales
 * invoice's credit or a purchase invoice's debit, as the server sums it.
 */
export function journalSettles(
  content: Snapshot | null | undefined
): Settlement[] {
  const c = contentOf(content);
  if (c.schemaName !== 'JournalEntry') return [];
  const out: Settlement[] = [];
  for (const r of rowsOf(c.accounts)) {
    const ref = lineReference(r);
    if (!ref) continue;
    const { name: invoice, schemaName: type } = ref;
    // Issue 317: a credit or debit note's line is on the other side.
    const [own, other] =
      type === 'SalesInvoice' ? [r.credit, r.debit] : [r.debit, r.credit];
    const side = toUnits(own ?? '0') ? own : other;
    const units = toUnits(side ?? '0');
    out.push({
      schemaName: 'JournalEntry',
      name: String(c.name ?? ''),
      invoice: { schemaName: type, name: invoice },
      party: str(r.party),
      amount: units === null ? String(side) : unitsToString(units),
    });
  }
  return out;
}

/**
 * A journal entry's own party: the first party on its lines, the one its
 * summary line names when it has no remark (documentSummary).
 */
export function journalParty(
  content: Snapshot | null | undefined
): string | null {
  const c = contentOf(content);
  if (c.schemaName !== 'JournalEntry') return null;
  return str(rowsOf(c.accounts).find((r) => str(r.party))?.party);
}

/**
 * The rows of a settles list. A settled invoice's party is left off its row
 * when it is the entry's own party (one entry settling twelve invoices of a
 * supplier names that supplier once, not twelve times). A different party
 * always stays on its row: that is a fact the Human must see.
 *
 * `partyOnce`: the entry's party, when rows left it off and the entry's
 * line does not show it (a remark wins there), so the list names it once.
 */
export function settlesRows(
  settles: Settlement[],
  entryParty: string | null,
  partyShown: boolean
): {
  rows: (Settlement & { showParty: boolean })[];
  partyOnce: string | null;
} {
  const same = (p: string | null) =>
    p !== null && entryParty !== null && p.trim() === entryParty.trim();
  const rows = settles.map((s) => ({ ...s, showParty: !same(s.party) }));
  const left = rows.some((r) => !r.showParty);
  return { rows, partyOnce: left && !partyShown ? entryParty : null };
}

/**
 * A sign-in name that looks like an agent's or a Delegate's id (one word with
 * a hyphen, e.g. "pacioli-lead") rather than a person's name.
 */
export function looksLikeAgentId(name: string): boolean {
  const n = name.trim();
  return n.length > 0 && !/\s/.test(n) && n.includes('-');
}

/** Issue 359: approved, but the approval rules don't let it post as it is. */
export const isHeldByRules = (r: {
  rulesNotMet?: string;
  rulesUnverified?: string;
}): boolean => Boolean(r.rulesNotMet || r.rulesUnverified);

/**
 * After an approval: what happens next. Posting is the agent's step
 * (submit_batch for a batch; submit_document or cancel_document for one
 * document), so the page says so until everything is posted.
 */
export function postingNotice(r: {
  decision: { decision: string } | null;
  posted: number;
  postedElsewhere?: number;
  documents: number;
  effectiveStatus?: string;
  lapsed?: Lapse | null;
  needsSecondApprover?: true;
  rulesNotMet?: string;
  rulesUnverified?: string;
  overruled?: unknown;
  /** Issue 383: a batch posts its others. */
  leftOut?: Batch['leftOut'];
}): { key: string; posted: number; documents: number } | null {
  if (r.decision?.decision !== 'approve') return null;
  // Issues 328, 383: nor what a rejection overrules.
  if (r.leftOut ? r.leftOut.nothingPosts : r.overruled) return null;
  const documents = r.documents - (r.leftOut?.count ?? 0);
  // Issue 359: nor what the approval rules hold back.
  if (isHeldByRules(r)) return null;
  // A lapsed approval or batch posts nothing: no next step to offer.
  if (isLapsed(r)) return null;
  // r29: nor a superseded one (its replacement is the one to post).
  if (r.effectiveStatus === 'superseded') return null;
  // r39: nor an unused one (its document posted or went another way).
  if (r.effectiveStatus === 'unused') return null;
  // #87: nor one decided under a key today's can't check: it posts
  // nothing, and the decision says to approve it again.
  if (r.effectiveStatus === 'unverifiable') return null;
  // Issue 199: nor one that needs a second approver first.
  if (r.needsSecondApprover) return null;
  const posted = allPosted(r);
  if (posted >= documents) return null;
  return {
    key: posted === 0 ? 'posting.next' : 'posting.advancing',
    posted,
    documents,
  };
}

/**
 * issue 104 P2 (core2 r178; ui r184): a journal entry that moves money between
 * an association's funds: the funds as the books name them ("Operating
 * fund"), the amount as the server writes it (en-US) and, from core2 r182,
 * as a decimal (`amountValue`); the server's English sentence.
 */
export interface FundTransfer {
  from: string;
  to: string;
  amount: string;
  amountValue?: string;
  sentence: string;
}

/** Task fa3 (issue 246): an entry naming no asset, as a warning lists it. */
export interface FixedAssetUnnamedEntry {
  schemaName: string;
  name: string;
  date: string;
  amount: string;
  posted: boolean;
  /** An unposted draft of the same batch. */
  inBatch: boolean;
  /** Partly matched: what it held naming no asset, and what was matched. */
  partial?: { unnamed: string; matched: string };
}

/** Task fa3 (issue 246, lead addendum 1): later-dated depreciation naming the asset. */
export interface FixedAssetLaterEntry {
  schemaName: 'JournalEntry';
  name: string;
  date: string;
  amount: string;
  /** A person's valid match, dated after the draft (in laterPosted). */
  match?: boolean;
}

/** Task fa3 (issue 246): agent-tools/fixedAssetDraftWarnings.ts. */
export type FixedAssetWarning =
  | {
      code: 'UNLINKED_DEPRECIATION';
      asset: string;
      account: string;
      entries: FixedAssetUnnamedEntry[];
      amount: string;
      postedAmount: string;
      inBatchAmount: string;
      secondTime: boolean;
      laterDrafts?: FixedAssetLaterEntry[];
      laterPosted?: FixedAssetLaterEntry[];
      words?: { en: string; vi: string };
    }
  | {
      code: 'DEPRECIATION_BASIS_CHANGED';
      asset: string;
      account: string;
      date: string;
      drafted: string;
      schedule: string;
      bookedOrDrafted: string;
      /** Task fa5 (issue 250): what entries dated later already hold. */
      heldLater?: string;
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
      laterDrafts?: FixedAssetLaterEntry[];
      laterPosted?: FixedAssetLaterEntry[];
      words?: { en: string; vi: string };
    };

/** Issue 256: a line's tax Pacioli chose, and what it started from. */
export interface TaxChosen {
  line: number;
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
  /** Issue 261: the days that keep the order's 8% from being used. */
  cut?: {
    through?: string;
    day: string;
    received?: string;
    early?: number;
    units?: number;
  };
  note: string;
}

/** Task fa3: what a document carries (approval, batch item, draft page). */
export interface FixedAssetWarningsRead {
  fixedAssetWarnings?: FixedAssetWarning[];
  fixedAssetWarningsCheckedAt?: string;
  fixedAssetWarningsUnavailable?: { code: string };
}
