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
/* Shared                                                              */
/* ------------------------------------------------------------------ */

export type ApprovalStatus = 'pending' | 'approved' | 'rejected' | 'superseded';
export type ApprovalAction = 'submit' | 'cancel' | 'confirm';
export type ApproverKind = 'human' | 'delegate';
export type BatchStatus = 'pending' | 'approved' | 'rejected';

/** What a submit approval posts, per account and party (signed). */
export interface PostingLine {
  account: string;
  party: string | null;
  debit: string;
  credit: string;
  /** #42 P4: only when set. */
  costCenter?: string;
  project?: string;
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
  /** null when no approver token is configured to check it. */
  signatureValid: boolean | null;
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
  code: string | null;
  discarded: { schemaName: string; name: string };
  by: string | null;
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
  | 'tillSession'
  | 'batch'
  | 'document';

export interface OverviewType {
  schemaName: string;
  isReturn: boolean;
  /** A payment's Receive or Pay; null for every other type. */
  paymentType: string | null;
  count: number;
  total: string | null;
  currency: string;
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
  parties: { first: string | null; more: number };
  dateRange: { from: string | null; to: string | null };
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

export interface ApprovalView {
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
    approved: string;
    now: string;
  } | null;
  postsToDisabled?: PostsToDisabledView[];
  unused: {
    because: 'posted' | 'cancelled' | 'discarded';
    by: string | null;
    message: string;
  } | null;
  postingChecked: boolean;
  imbalance: { debit: string; credit: string; cause: string | null } | null;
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
  /** #70 B: a payment's invoices (the detail only). */
  settles?: PaymentSettleView[];
}

/* ------------------------------------------------------------------ */
/* A batch (APB-…)                                                     */
/* ------------------------------------------------------------------ */

export interface TillCountRowView {
  denomination: string;
  count: number;
}

/** #21: a till session's batch section (from the signed header and items). */
export interface TillSectionView {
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
}

export interface BatchSummaryView {
  documents: number;
  bySchema: Record<string, number>;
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
  contentHash: string;
  posted: PostedView | null;
  /** With `?snapshots=1`. */
  snapshot?: Record<string, unknown>;
  /** #22: where import_csv made it from (the approver's detail only). */
  importSource?: {
    mapping: string | null;
    number: string | null;
    importedAt: string | null;
  } | null;
}

export interface BatchView {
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
  summary: BatchSummaryView;
  overview: Overview;
  requestedBy: string;
  requestReason: string;
  requestKey: string | null;
  requestedAt: string | null;
  draftedBy: string | null;
  selfApproved: boolean;
  supersededBy?: string;
  decision: DecisionView | null;
  lapsed: LapsedView | null;
  submitRefusals: SubmitRefusalView[];
  /** Pending drafts no longer as approved: missing, changed, submitted… */
  notCurrent?: { schemaName: string; name: string; status: string }[];
  postsToDisabled?: PostsToDisabledView[];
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
  kind: 'payment' | 'creditNote' | 'journal' | 'loyalty';
  schemaName: string | null;
  name: string | null;
  /** The payment's method; null for every other kind. */
  method: string | null;
  /** What it took off what's owed, in the company currency. */
  amount: string;
  /** A foreign invoice: the same in its currency. */
  foreignAmount?: string;
}

/** A draft that would settle it, with its newest open approval. */
export interface WaitingSettlementView {
  schemaName: string;
  name: string;
  date: string | null;
  amount: string;
  method: string | null;
  approval: { id: string; kind: 'single' | 'batch'; status: string } | null;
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
   * The method's account; a Cash method with none set: the session's cash
   * account, as the batch section's `byMethod` gives it.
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
