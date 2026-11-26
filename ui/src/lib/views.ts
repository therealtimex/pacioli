/**
 * Pacioli UI, read-only views (Spike 06 WP5): the shapes of /api/view/…
 * (team/ui-dev/wp5-view-contract.md) and what the pages derive from them.
 * Free of Vue and the DOM so `yarn test` checks it under Node.
 *
 * Nothing here recomputes the books: balances, totals and differences come
 * from the API. The checks below only compare what the API says with itself
 * (a running balance that does not add up is shown as a warning).
 */
import { toUnits, unitsToString } from './money';

export interface CompanyView {
  companyName: string;
  country: string;
  currency: string;
  currencyDecimals?: number;
  fiscalYearStart?: string;
  fiscalYearEnd?: string;
  accounts?: {
    name: string;
    rootType: string;
    accountType: string | null;
    parentAccount: string | null;
  }[];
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
  party: string | null;
  remark: string | null;
  debit: string;
  credit: string;
  balance: string;
  foreignDebit?: string;
  foreignCredit?: string;
  foreignBalance?: string;
  exchangeRate?: string;
}

export interface LedgerView {
  account: string;
  currency: string;
  accountCurrency: string | null;
  fromDate: string;
  toDate: string;
  opening: { balance: string; foreignBalance?: string };
  lines: LedgerLine[];
  totals: { debit: string; credit: string };
  closing: { balance: string; foreignBalance?: string };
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

/**
 * Where the ledger the API returned does not add up with itself: the
 * running balance from the opening through every line, the totals, and the
 * closing. Empty when consistent. Keys are i18n keys with params.
 */
export function ledgerProblems(
  l: LedgerView
): { key: string; params: Record<string, string> }[] {
  const out: { key: string; params: Record<string, string> }[] = [];
  let running = toUnits(l.opening?.balance) ?? 0n;
  let debit = 0n;
  let credit = 0n;
  for (const line of l.lines) {
    const d = toUnits(line.debit) ?? 0n;
    const c = toUnits(line.credit) ?? 0n;
    debit += d;
    credit += c;
    running += d - c;
    if (toUnits(line.balance) !== running) {
      out.push({
        key: 'ledger.problemRunning',
        params: {
          doc: `${line.referenceType} ${line.referenceName}`,
          date: line.date,
        },
      });
      running = toUnits(line.balance) ?? running;
    }
  }
  if (
    toUnits(l.totals?.debit) !== debit ||
    toUnits(l.totals?.credit) !== credit
  ) {
    out.push({ key: 'ledger.problemTotals', params: {} });
  }
  if (toUnits(l.closing?.balance) !== running) {
    out.push({ key: 'ledger.problemClosing', params: {} });
  }
  return out;
}

export interface DocumentDecision {
  decision: string;
  approverKind: string;
  approverId: string;
  decidedAt: string;
}

export interface DocumentViewPayload {
  schemaName: string;
  name: string;
  status: 'Draft' | 'Submitted' | 'Cancelled' | string;
  content: Record<string, unknown>;
  ledgerEntries: {
    date: string;
    account: string;
    party: string | null;
    debit: string;
    credit: string;
    reverted: boolean;
  }[];
  approvals: {
    id: string;
    action: string;
    status: string;
    effectiveStatus: string;
    decision: DocumentDecision | null;
  }[];
  batches: {
    id: string;
    position: number;
    status: string;
    effectiveStatus: string;
    decision: DocumentDecision | null;
  }[];
}

export interface BankAccountView {
  account: string;
  accountCurrency: string | null;
  ledgerBalance: string;
  baseLedgerBalance: string;
  statement: { name: string; date: string; closingBalance: string } | null;
  difference: string | null;
  reconciled: boolean | null;
  unreconciledLines: number;
}

export interface BankView {
  currency: string;
  accounts: BankAccountView[];
}

/** How a bank account's ledger and statement compare, as the API states it. */
export function bankState(
  a: BankAccountView
): 'noStatement' | 'matches' | 'differs' {
  if (!a.statement) return 'noStatement';
  const d = toUnits(a.difference);
  return d === 0n && a.reconciled !== false ? 'matches' : 'differs';
}

export interface BankLine {
  name: string;
  statement: string;
  date: string;
  currency: string;
  amount: string;
  foreignAmount: string | null;
  direction: 'in' | 'out' | string;
  description: string | null;
  reference: string | null;
  status: string;
  payment: string | null;
  journalEntry: string | null;
  clearedOn?: string | null;
  reconciledBy?: string | null;
}

export interface BankLinesView {
  account: string;
  currency: string;
  status: string;
  count: number;
  truncated: boolean;
  lines: BankLine[];
}

/** The document a bank line is matched to, if any. */
export function lineMatch(
  l: BankLine
): { schemaName: string; name: string } | null {
  if (l.payment) return { schemaName: 'Payment', name: l.payment };
  if (l.journalEntry)
    return { schemaName: 'JournalEntry', name: l.journalEntry };
  return null;
}

export interface VatListView {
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
    net: string;
    vat: string;
    foreignBasis?: {
      currency: string;
      foreignNet: string;
      exchangeRate: string;
    };
  }[];
  byRate: { rate: string; invoices: number; net: string; vat: string }[];
  total: { invoices: number; net: string; vat: string };
}

export interface AgentAction {
  idempotencyKey: string;
  tool: string;
  status: string;
  agentId: string;
  reason: string;
  error: string | null;
  referenceType: string | null;
  referenceName: string | null;
  attempts: number;
  created: string;
  completedAt: string | null;
}

export interface AgentActionsView {
  count: number;
  actions: AgentAction[];
  nextBefore?: string | null;
}

const DOCUMENT_SCHEMAS = new Set([
  'SalesInvoice',
  'PurchaseInvoice',
  'Payment',
  'JournalEntry',
  'Shipment',
  'PurchaseReceipt',
]);

/** Where a reference opens in the UI: a document, an approval, or nowhere. */
export function referenceLink(
  referenceType: string | null | undefined,
  referenceName: string | null | undefined
):
  | { name: 'document'; params: { schemaName: string; name: string } }
  | { name: 'detail'; params: { id: string } }
  | null {
  if (!referenceType || !referenceName) return null;
  if (DOCUMENT_SCHEMAS.has(referenceType)) {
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

/** The default period: the company's fiscal year, else the calendar year of `today`. */
export function defaultPeriod(
  company: CompanyView | null,
  today: string
): { from: string; to: string } {
  if (company?.fiscalYearStart && company?.fiscalYearEnd) {
    return { from: company.fiscalYearStart, to: company.fiscalYearEnd };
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
