/**
 * Pacioli UI, read-only views (Spike 06 WP5): the shapes of /api/view/…
 * (agent-tools/VIEW.md) and what the pages derive from them.
 * Free of Vue and the DOM so `yarn test` checks it under Node.
 *
 * Nothing here recomputes the books: balances, totals and differences come
 * from the API. The checks below only compare what the API says with itself
 * (a running balance that does not add up is shown as a warning).
 */
import type {
  AnswersBeside,
  ListedImports,
} from '../../../agent-tools/viewTypes';
import { toUnits, unitsToString } from './money';
import type { CoopRegister } from './cooperative';
import type { FixedAssetAccount } from './lineAccount';
import type { WithdrawnCurrency } from './setup';
import type { VatReturn } from './vatReturn';
import type { FixedAssetWarningsRead } from './view';

export interface CompanyView {
  companyName: string;
  country: string;
  currency: string;
  currencyDecimals?: number;
  /** #77 (the gallery's shape test): the rest of what the server sends. */
  currencyFractionUnits?: number | null;
  /** Issue 168 (task cur2): the currency is no longer in use, else null. */
  currencyWithdrawn?: WithdrawnCurrency | null;
  fiscalYearStart?: string;
  fiscalYearEnd?: string;
  chartOfAccounts?: string | null;
  /** Nothing dated on or before it posts (#35); null when open. */
  lockDate?: string | null;
  /**
   * Task hm6: the first day anything is posted, null with nothing posted
   * (Home counts "behind" from it while the books have no lock).
   */
  booksStart?: string | null;
  /** Issue 363: agents need their key; kept on until the owner decides. */
  agentKeyRequired?: boolean;
  keptOn?: boolean;
  /** #89: "us-nonprofit" for a company on the US nonprofit pack, "us-hoa" (issue 104) on the homeowners' association pack, else null. */
  reportingPack?: 'us-nonprofit' | 'us-hoa' | null;
  /**
   * Issues 107 and 98 (core r95): the organization's type (Vietnam tt133, tt99,
   * micro, household, cooperative; the US sole-proprietor, partnership,
   * s-corp, c-corp, nonprofit, hoa), else null.
   */
  organizationType?: string | null;
  settings?: {
    enablePartialPayment: boolean;
    enableInventory: boolean;
    enableDiscounting: boolean;
    enablePriceList: boolean;
    enablePricingRule: boolean;
    writeOffAccount: string | null;
  };
  accounts?: {
    name: string;
    rootType: string;
    accountType: string | null;
    parentAccount: string | null;
  }[];
  /** Issue 381, Vietnam: for a bill's fixed asset; absent with none. */
  fixedAssetAccounts?: FixedAssetAccount[];
  /** Issue 319: the accounts for costs paid in advance; absent with none. */
  prepaidAccounts?: string[];
  /** Tax templates, for an invoice line's tax (#11 forms). */
  taxTemplates?: {
    name: string;
    details?: { account: string; rate: number }[];
  }[];
  paymentMethods?: { name: string; type: string; account: string | null }[];
  /** #84: the company's IANA time zone, for times shown to the owner. */
  timeZone?: string;
  /** Stored (`set`), the country's, or UTC for want of one (`fallback`). */
  timeZoneSource?: 'set' | 'country' | 'fallback';
  /**
   * ui r135 (core-dev-2 r105): the company's country's zones, its setup
   * zone first, then countryInfo's, each once ([] for none), listed first
   * in the zone field; exactly one means the country gives its zone.
   */
  countryTimeZones?: string[];
}

export interface PlainTrialBalance {
  fromDate: string;
  toDate: string;
  currency: string;
  accounts: {
    account: string;
    rootType: string;
    parentAccount: string | null;
    openingDebit: string;
    openingCredit: string;
    debit: string;
    credit: string;
    closingDebit: string;
    closingCredit: string;
  }[];
  totals: Record<string, string>;
  balanced: boolean;
}

export interface Tt133TrialBalance {
  fromDate: string;
  toDate: string;
  currency: string;
  rows: {
    account: string;
    accountNumber: string;
    name: string;
    level: number;
    isGroup: boolean;
    openingDebit: string;
    openingCredit: string;
    periodDebit: string;
    periodCredit: string;
    closingDebit: string;
    closingCredit: string;
  }[];
  totals: Record<string, string>;
  balanced: boolean;
}

/** One row of either trial balance, in one shape for the table. */
export interface TbRow {
  account: string;
  label: string;
  level: number;
  isGroup: boolean;
  openingDebit: string;
  openingCredit: string;
  debit: string;
  credit: string;
  closingDebit: string;
  closingCredit: string;
}

export function trialBalanceRows(tb: PlainTrialBalance | Tt133TrialBalance): {
  rows: TbRow[];
  totals: Omit<TbRow, 'account' | 'label' | 'level' | 'isGroup'>;
  balanced: boolean;
} {
  const t = tb.totals ?? {};
  if ('rows' in tb) {
    return {
      rows: tb.rows.map((r) => ({
        account: r.account,
        label: r.account,
        level: Math.max(0, (r.level ?? 1) - 1),
        isGroup: Boolean(r.isGroup),
        openingDebit: r.openingDebit,
        openingCredit: r.openingCredit,
        debit: r.periodDebit,
        credit: r.periodCredit,
        closingDebit: r.closingDebit,
        closingCredit: r.closingCredit,
      })),
      totals: {
        openingDebit: t.openingDebit,
        openingCredit: t.openingCredit,
        debit: t.periodDebit,
        credit: t.periodCredit,
        closingDebit: t.closingDebit,
        closingCredit: t.closingCredit,
      },
      balanced: tb.balanced,
    };
  }
  return {
    rows: tb.accounts.map((a) => ({
      ...a,
      label: a.account,
      level: 0,
      isGroup: false,
    })),
    totals: {
      openingDebit: t.openingDebit,
      openingCredit: t.openingCredit,
      debit: t.debit,
      credit: t.credit,
      closingDebit: t.closingDebit,
      closingCredit: t.closingCredit,
    },
    balanced: tb.balanced,
  };
}

export interface LedgerLine {
  date: string;
  referenceType: string;
  referenceName: string;
  /** The account the row is posted on: a leaf, or in a group's ledger also the group itself or a subgroup. */
  account: string;
  party: string | null;
  /** A journal entry's remark or a payment's reference; null for an invoice. */
  remark: string | null;
  debit: string;
  credit: string;
  balance: string;
  foreignDebit?: string;
  foreignCredit?: string;
  foreignBalance?: string;
  /** core2 r132b: an Opening Entry's line (one not starting the books on `from`). */
  openingEntry?: true;
}

/** GET /api/view/ledger → { ledger } (agent-tools/VIEW.md, "The ledger"). */
export interface LedgerView {
  account: string;
  isGroup: boolean;
  accounts: string[];
  rootType: string;
  currency: string;
  foreignCurrency: string | null;
  from: string;
  to: string;
  openingBalance: string;
  /** core2 r132b: the Opening Entries the opening includes (books start on `from`). */
  openingEntries?: { name: string; date: string }[];
  totals: { debit: string; credit: string };
  closingBalance: string;
  foreignOpeningBalance?: string;
  foreignClosingBalance?: string;
  /** #72: how the rows were chosen (optional: a server before #72). */
  filters?: {
    costCenter: string | null;
    project: string | null;
    closingEntries: 'included' | 'excluded';
    since: 'all' | 'fiscalYear';
  };
  /** #72: where the opening starts (null: the first row). */
  openingFrom?: string | null;
  /** #72: debits − credits in the period: a statement figure's own. */
  movement?: string;
  count: number;
  lines: LedgerLine[];
}

/** A signed balance (debit positive) as an amount and a side. */
export function sided(balance: string | null | undefined): {
  amount: string;
  side: 'debit' | 'credit' | null;
} {
  const u = toUnits(balance);
  if (u === null) return { amount: String(balance ?? ''), side: null };
  if (u === 0n) return { amount: '0', side: null };
  return u > 0n
    ? { amount: unitsToString(u), side: 'debit' }
    : { amount: unitsToString(-u), side: 'credit' };
}

type Problem = { key: string; params: Record<string, string> };

/** One currency's running balance through the lines, against what each line and the closing state. */
function running(
  opening: string | undefined,
  closing: string | undefined,
  lines: LedgerLine[],
  pick: (l: LedgerLine) => [unknown, unknown, unknown]
) {
  const lineProblems: LedgerLine[] = [];
  let balance = toUnits(opening) ?? 0n;
  let debit = 0n;
  let credit = 0n;
  for (const line of lines) {
    const [dv, cv, bv] = pick(line);
    const d = toUnits(dv) ?? 0n;
    const c = toUnits(cv) ?? 0n;
    debit += d;
    credit += c;
    balance += d - c;
    // Each stated balance against opening + every line so far, so one
    // wrong line is flagged alone.
    if (toUnits(bv) !== balance) lineProblems.push(line);
  }
  return {
    lineProblems,
    debit,
    credit,
    closingOk: toUnits(closing) === balance,
  };
}

/**
 * The accounts a group's lines are posted on that are not among its leaves:
 * the group itself or a subgroup (older books can have such rows; the trial
 * balance counts them, and so does the ledger). In the order they appear.
 */
export function groupOwnAccounts(l: LedgerView): string[] {
  if (!l.isGroup) return [];
  const leaves = new Set(l.accounts);
  return [...new Set(l.lines.map((x) => x.account))].filter(
    (a) => !leaves.has(a)
  );
}

/**
 * Where the ledger the API returned does not add up with itself: the
 * running balance from the opening through every line, the totals, and the
 * closing, in the company currency and (for a foreign account) in its own.
 * Empty when consistent. Keys are i18n keys with params.
 */
export function ledgerProblems(
  l: LedgerView,
  /** A document type in words (r23); the schema name if not given. */
  typeName: (schemaName: string) => string = (s) => s
): Problem[] {
  const out: Problem[] = [];
  const lineProblem = (suffix: string) => (line: LedgerLine) => ({
    key: `ledger.problemRunning${suffix}`,
    params: {
      doc: `${typeName(line.referenceType)} ${line.referenceName}`,
      date: line.date,
    },
  });
  const base = running(l.openingBalance, l.closingBalance, l.lines, (x) => [
    x.debit,
    x.credit,
    x.balance,
  ]);
  out.push(...base.lineProblems.map(lineProblem('')));
  if (
    toUnits(l.totals?.debit) !== base.debit ||
    toUnits(l.totals?.credit) !== base.credit
  ) {
    out.push({ key: 'ledger.problemTotals', params: {} });
  }
  if (!base.closingOk) out.push({ key: 'ledger.problemClosing', params: {} });
  if (l.foreignCurrency) {
    const fx = running(
      l.foreignOpeningBalance,
      l.foreignClosingBalance,
      l.lines,
      (x) => [x.foreignDebit, x.foreignCredit, x.foreignBalance]
    );
    out.push(...fx.lineProblems.map(lineProblem('Foreign')));
    if (!fx.closingOk) {
      out.push({ key: 'ledger.problemClosingForeign', params: {} });
    }
  }
  return out;
}

export interface DocumentDecision {
  decision?: string;
  approverKind: string;
  approverId: string;
  reason?: string;
  decidedAt: string;
}

export interface DocumentLedgerEntry {
  date: string;
  account: string;
  party: string | null;
  debit: string;
  credit: string;
  reverted: boolean;
}

/**
 * The posting types the document route serves (agent-tools/approvals.ts
 * POSTABLE_SCHEMAS; a test compares the two): since #18 the stock
 * documents too, so a reference to one links to its page.
 */
export const DOCUMENT_SCHEMAS = [
  'SalesInvoice',
  'PurchaseInvoice',
  'Payment',
  'JournalEntry',
  'Shipment',
  'PurchaseReceipt',
  'StockMovement',
] as const;

/** GET /api/view/document/:schemaName/:name (agent-tools/VIEW.md, "One document"). */
export interface DocumentViewPayload {
  /** The document as the agent tools serialise it. */
  document: Record<string, unknown> & {
    schemaName: string;
    name: string;
    /** Draft, Submitted, Cancelled, or an invoice's Paid / Unpaid / PartlyPaid / Applied / RefundDue / Refunded. */
    status: string;
    ledgerEntries?: DocumentLedgerEntry[];
    /** Issue 310: once posted; never for a viewer. */
    answersBeside?: AnswersBeside;
  } & FixedAssetWarningsRead;
  approvals: {
    id: string;
    action: 'submit' | 'cancel' | string;
    status: string;
    effectiveStatus: string;
    requestedAt?: string;
    decision: DocumentDecision | null;
  }[];
  batches: {
    id: string;
    item: string;
    position: number;
    itemCount?: number;
    status: string;
    decision: DocumentDecision | null;
    postedFromBatch: boolean;
  }[];
  /** #69: drafted, each approval asked and decided, posted (lib/settlements). */
  history?: unknown;
}

/** How the page shows a document's status: posted unless draft or cancelled. */
export function documentState(
  status: string
): 'draft' | 'posted' | 'cancelled' {
  // ui r140 (the bookkeeper's v0.4.7 check): an order's view says 'draft'
  // and 'cancelled' in lower case; it was read as posted (green).
  const s = String(status ?? '').toLowerCase();
  if (s === 'draft') return 'draft';
  if (s === 'cancelled') return 'cancelled';
  return 'posted';
}

/**
 * The statuses a document view gives, with their words (docStatus.*). The
 * stock documents' view (#18) says `Posted` where the others say
 * `Submitted`: the same state, the same words. A status not listed is shown
 * as the view gives it (a test reads the views' sources for every one).
 */
export const DOCUMENT_STATUSES = [
  'Draft',
  'Submitted',
  'Cancelled',
  'Paid',
  'Unpaid',
  'PartlyPaid',
  'Applied',
  'RefundDue',
  'Refunded',
] as const;
const STATUS_ALIASES: Record<string, string> = { Posted: 'Submitted' };
/** Issue 317: a debit note's refund is money to receive, in other words. */
const SUPPLIER_WORDS = ['RefundDue', 'Refunded'];
export function documentStatusKey(
  status: string,
  schemaName?: string
): string | null {
  const s = STATUS_ALIASES[status] ?? status;
  if (!(DOCUMENT_STATUSES as readonly string[]).includes(s)) return null;
  return schemaName === 'PurchaseInvoice' && SUPPLIER_WORDS.includes(s)
    ? `docStatus.${s}.supplier`
    : `docStatus.${s}`;
}

export interface BankStatementView {
  name: string;
  date: string;
  /** null for a statement imported without balances (so are difference and reconciled). */
  closingBalance: string | null;
  ledgerBalance: string;
  difference: string | null;
  reconciled: boolean | null;
}

/** One entry of GET /api/view/bank (agent-tools/VIEW.md, "The bank"). */
export interface BankAccountView {
  account: string;
  currency: string;
  foreign: boolean;
  /** In the account's own currency. */
  ledgerBalance: string;
  /** The same rows in the company currency. */
  baseLedgerBalance: string;
  latestStatement: BankStatementView | null;
  unreconciledLines: number;
}

export interface BankView {
  count: number;
  accounts: BankAccountView[];
}

/** How a bank account's ledger and latest statement compare, as the API states it. */
export function bankState(
  a: BankAccountView
): 'noStatement' | 'noBalances' | 'matches' | 'differs' {
  const st = a.latestStatement;
  if (!st) return 'noStatement';
  if (st.closingBalance === null || st.difference === null) return 'noBalances';
  return toUnits(st.difference) === 0n && st.reconciled !== false
    ? 'matches'
    : 'differs';
}

export interface BankLine {
  name: string;
  statement: string;
  account: string;
  date: string;
  currency: string;
  amount: string;
  foreignAmount: string | null;
  direction: 'in' | 'out' | string;
  description: string | null;
  reference: string | null;
  /** Unreconciled, Drafted (matched to a draft) or Reconciled. */
  status: string;
  payment: string | null;
  journalEntry: string | null;
  match?: { schemaName: string; name: string } | null;
}

export interface BankLinesView {
  count: number;
  total: number;
  truncated: boolean;
  lines: BankLine[];
}

/** The document a bank line is reconciled or drafted to, if any. */
export function lineMatch(
  l: BankLine
): { schemaName: string; name: string } | null {
  if (l.match) return { schemaName: l.match.schemaName, name: l.match.name };
  if (l.payment) return { schemaName: 'Payment', name: l.payment };
  if (l.journalEntry)
    return { schemaName: 'JournalEntry', name: l.journalEntry };
  return null;
}

/**
 * What a bank line's match cell says, from its status: Reconciled shows the
 * document it cleared against; Drafted shows the document and that it is a
 * draft; anything else says it is not matched. Never more than one of them.
 */
export function lineState(l: BankLine): 'reconciled' | 'drafted' | 'unmatched' {
  if (l.status === 'Reconciled') return 'reconciled';
  if (l.status === 'Drafted') return 'drafted';
  return 'unmatched';
}

/**
 * The match cell, link and labels from one place: the link only for a line
 * that is Reconciled or Drafted (an Unreconciled line never links, whatever
 * else it carries), so the link and the label can never disagree.
 */
export function lineCell(l: BankLine): {
  state: 'reconciled' | 'drafted' | 'unmatched';
  match: { schemaName: string; name: string } | null;
} {
  const state = lineState(l);
  return { state, match: state === 'unmatched' ? null : lineMatch(l) };
}

/**
 * Whether Home lists a bank account: one with a statement, unmatched lines
 * or a balance. The view API lists every leaf account of type Bank, which in
 * some charts includes cash equivalents (e.g. monetary gold) that are never
 * used; those are left to the Bank page.
 */
export function bankAccountInUse(a: BankAccountView): boolean {
  return (
    a.latestStatement !== null ||
    a.unreconciledLines > 0 ||
    nonZero(a.ledgerBalance) ||
    nonZero(a.baseLedgerBalance)
  );
}
/** Not zero, or not a number (shown rather than hidden). */
const nonZero = (v: unknown) => toUnits(v) !== 0n;

/** Issue 287: agent-tools/purchaseVatCheck.ts, as get_purchase_vat_check. */
export interface PurchaseVatRow {
  schemaName: string;
  name: string;
  date: string;
  party: string | null;
  kinds: ('cost' | 'goods' | 'asset' | 'prepaid' | 'entry')[];
  amount: string;
  notes: string[];
  closed: boolean;
  /** An entry that moved this much more than its purchases have to move. */
  tooMuch?: true;
}
export interface PurchaseVatView {
  toCost: { rows: PurchaseVatRow[]; total: string };
  toDeduct: { rows: PurchaseVatRow[]; total: string };
  balance133: string;
  /** What entries moved too much from 133 to the cost. */
  movedTooMuch?: string;
  /** One of `toCost` is dated before this financial year. */
  earlierYear?: true;
  /** The same of `toDeduct`. */
  earlierYearToDeduct?: true;
  /** 133 also has VAT from before this day: see the check's file. */
  earlierVatBefore?: string;
}

/** Issue 321: agent-tools/salesVatCheck.ts, as get_sales_vat_check. */
export interface SalesVatRow {
  schemaName: string;
  name: string;
  date: string;
  party: string | null;
  amount: string;
  notes: string[];
  closed: boolean;
  earlierYear: boolean;
  /** The number of the VAT invoice the customer has. */
  issued: string | null;
  /** Only the accountant can say which VAT it has. */
  ask: 'askMethod' | 'askTaxpayer' | null;
  /** In the year after the change, when the day of delivery isn't known. */
  since: { day: string; taxpayer: boolean } | null;
  /** A till session's: how many, and the one an entry can link. */
  sales?: { count: number; link: string };
}
export interface SalesVatView {
  rows: SalesVatRow[];
  total: string;
  items: {
    item: string;
    tax: string;
    group: string | null;
    fullRate: string | null;
  }[];
}

export interface VatListView {
  /** issue 287: the owner hasn't saved the VAT method. */
  vatMethodNotSaved?: { message: string; before?: string };
  kind: 'sales' | 'purchase';
  fromDate: string;
  toDate: string;
  currency: string;
  vatAccounts: string[];
  rows: {
    invoice: string;
    date: string;
    invoiceSeries: string | null;
    invoiceNumber: string | null;
    invoiceDate: string | null;
    party: string;
    taxId: string | null;
    isReturn: boolean;
    rate: string;
    /** Issue 289: the company's own template the rate was read from. */
    ownTemplate?: string;
    net: string;
    vat: string;
    foreignBasis?: {
      currency: string;
      foreignNet: string;
      exchangeRate: string;
    };
    /** issue 287: this VAT is in the purchase's cost, not on 1331. */
    vatInCost?: boolean;
  }[];
  byRate: { rate: string; invoices: number; net: string; vat: string }[];
  total: { invoices: number; net: string; vat: string };
  vatInCost?: { invoices: number; net: string; vat: string };
  /** Issue 258: 8% invoices dated after the rate ended, to check. */
  vatCut?: VatReturn['vatCut'];
  /** Issue 388: invoices whose sums at each rate are wrong, by name. */
  leftoverDiscounts?: { note: string; invoices: string[] };
  /** Issue 133: a rate on their lines and no VAT in the books, by name. */
  noVatPosted?: { note: string; invoices: string[] };
  /** Issue 403: declared imports, which no invoice on the list has. */
  imports?: ListedImports;
  /** Tax on an account the list doesn't read: in none of its figures. */
  vatElsewhere?: {
    note: string;
    vat: string;
    invoices: {
      invoice: string;
      account: string;
      vat: string;
      /** The company can't deduct this bill's VAT. */
      vatInCost?: true;
    }[];
  };
}

export interface AgentAction {
  idempotencyKey: string;
  tool: string;
  status: string;
  agentId: string;
  reason: string;
  /**
   * A failed call's error: the envelope { code, error, details } (r40: the
   * page printed it as JSON); a plain string from an older log.
   */
  error: string | AgentActionError | null;
  referenceType: string | null;
  referenceName: string | null;
  attempts: number;
  created: string;
  completedAt: string | null;
}

export interface AgentActionError {
  code?: string;
  error?: string;
  details?: Record<string, unknown>;
}

/** A failed call's code and the server's message, from either shape. */
export function actionError(
  e: AgentAction['error']
): { code: string | null; message: string } | null {
  if (!e) return null;
  if (typeof e === 'string') return { code: null, message: e };
  return { code: e.code ?? null, message: e.error ?? e.code ?? '' };
}

export interface AgentActionsView {
  count: number;
  actions: AgentAction[];
  nextBefore?: string | null;
}

/**
 * The calls that create a draft and name it: create_draft_* (including
 * create_draft_from_bank_line) and import_*. request_batch_approval is
 * logged under the batch, and a refused attempt names no document.
 */
const CREATING_TOOL = /^(create_draft_|import_)/;

/**
 * The reason the agent gave when it created a document: that of the
 * earliest completed creating call among the document's own calls (any
 * order; `created` is ISO time). Null when there is none or it is blank.
 */
export function creatingReason(actions: AgentAction[]): string | null {
  let first: AgentAction | null = null;
  for (const a of actions) {
    if (!CREATING_TOOL.test(a.tool) || a.status !== 'completed') continue;
    if (!first || a.created < first.created) first = a;
  }
  const reason = first?.reason?.trim();
  return reason ? reason : null;
}

/** At most this many pages of a document's calls (1000 each). */
const REASON_PAGES = 3;

/**
 * Fetch one document's calls (`/api/view/agent-actions?referenceType&
 * referenceName`, newest first, so the creating call is on the last page)
 * and give its creating reason. `get` is the view request.
 */
export async function fetchCreatingReason(
  get: (params: Record<string, string>) => Promise<AgentActionsView>,
  referenceType: string,
  referenceName: string
): Promise<string | null> {
  const all: AgentAction[] = [];
  let before: string | null | undefined;
  for (let page = 0; page < REASON_PAGES; page++) {
    const out = await get({
      referenceType,
      referenceName,
      limit: '1000',
      ...(before ? { before } : {}),
    });
    all.push(...out.actions);
    before = out.nextBefore;
    if (!before) break;
  }
  return creatingReason(all);
}

const DOCUMENT_LINKS = new Set<string>(DOCUMENT_SCHEMAS);

/** Where a reference opens in the UI: a document, an approval, or nowhere. */
export function referenceLink(
  referenceType: string | null | undefined,
  referenceName: string | null | undefined
):
  | { name: 'document'; params: { schemaName: string; name: string } }
  | { name: 'detail'; params: { id: string } }
  | null {
  if (!referenceType || !referenceName) return null;
  if (DOCUMENT_LINKS.has(referenceType)) {
    return {
      name: 'document',
      params: { schemaName: referenceType, name: referenceName },
    };
  }
  if (
    referenceType === 'AgentApproval' ||
    referenceType === 'AgentApprovalBatch'
  ) {
    return { name: 'detail', params: { id: referenceName } };
  }
  return null;
}

/**
 * The default period: the company's fiscal year that holds `today`, else
 * the calendar year of `today`. tools r147 (verifier-2 r146b S4 1): the
 * company view's fiscalYearStart is the one stored at setup and never
 * rolled forward, so only its month and day are read (as the server's
 * fiscalYearStartOn does); the year is the one that holds `today`.
 */
export function defaultPeriod(
  company: CompanyView | null,
  today: string
): { from: string; to: string } {
  if (company?.fiscalYearStart) {
    const monthDay = company.fiscalYearStart.slice(5);
    const y = Number(today.slice(0, 4));
    const from =
      `${y}-${monthDay}` <= today ? `${y}-${monthDay}` : `${y - 1}-${monthDay}`;
    const next = Date.parse(
      `${Number(from.slice(0, 4)) + 1}-${monthDay}T00:00:00Z`
    );
    return {
      from,
      to: new Date(next - 86_400_000).toISOString().slice(0, 10),
    };
  }
  const y = today.slice(0, 4);
  return { from: `${y}-01-01`, to: `${y}-12-31` };
}

const DATE = /^\d{4}-\d{2}-\d{2}$/;

/** A period from route query values, falling back to `fallback` for anything not a date. */
export function periodFrom(
  q: { from?: unknown; to?: unknown },
  fallback: { from: string; to: string }
): { from: string; to: string } {
  const from =
    typeof q.from === 'string' && DATE.test(q.from) ? q.from : fallback.from;
  const to = typeof q.to === 'string' && DATE.test(q.to) ? q.to : fallback.to;
  return { from, to };
}

/**
 * task k113 (issue 113 C7): GET /api/view/member-business?from&to, a
 * cooperative's business with members (agent-tools/viewTypes.ts
 * MemberBusinessAnswer). Money in the company's currency, "1000000.00";
 * ratios in hundredths of a percent (2200 = 22%).
 */
export interface MemberBusinessSide {
  internal: string;
  external: string;
  unmarked: string;
  total: string;
}
/**
 * task k113 (Product/UX S2-1): GET /api/view/coop-members?asOf, a
 * cooperative's members register (agent-tools/viewTypes.ts
 * CoopMembersAnswer).
 */
export type CoopMembersView = CoopRegister & {
  asOf: string;
  currency: string;
  accounts: { membersCapital: string | null; payableToMembers: string | null };
  notes: { preview: string; noMembers: string | null };
};
export interface MemberBusinessView {
  from: string;
  to: string;
  revenue: MemberBusinessSide;
  costs: MemberBusinessSide;
  /** task d113: costs when the charter measures use by purchases. */
  ratioSide: 'revenue' | 'costs';
  internalRatio: number | null;
  minInternalRatio: number | null;
  below: boolean;
  /** Product/UX S3-3: each with its party, day and amount before tax. */
  /** Issue 265: marked with members, not official on the invoice's date. */
  notMembers?: string[];
  unmarkedInvoices: {
    schemaName: string;
    name: string;
    party: string;
    date: string;
    netTotal: string;
  }[];
  words: string[];
  currency: string;
  note: string;
}
