/**
 * r30 (#45, agent-dev issue/45-statements): a party's statement and ageing
 * (GET /api/view/party-statement?party&from&to&side&format) and the
 * overdue list (GET /api/view/overdue?asOf&minDaysOverdue&side), as the
 * views give them. The view's figures only: the page checks a few of their
 * own sums (it warns, never corrects). No Vue, no DOM.
 */
import type {
  NotesInDoubt,
  OpenAmountsInDoubt,
} from '../../../agent-tools/viewTypes';
import { sumUnits, toUnits, unitsToString } from './money';
import type { PaymentMoney } from './view';

export type Side = 'receivable' | 'payable';
export const SIDES: readonly Side[] = ['receivable', 'payable'];
/** The ageing's buckets, in order (agent-tools/tools/partyStatement.ts BUCKETS). */
export const BUCKETS = ['notDue', '1-30', '31-60', '61-90', 'over90'] as const;
export type Bucket = typeof BUCKETS[number];

export interface StatementLine {
  date: string;
  schemaName: string;
  name: string;
  /** Invoice, Credit note, Debit note, Receive, Pay, Journal, or a schema. */
  kind: string;
  /** A journal line's reference, when it names a document. */
  against: string | null;
  /** + increases what the party owes (a customer) or is owed (a supplier). */
  amount: string;
  balance: string;
  /** Task ac1 (issue 245): a payment with a write-off: `amount` is the debt. */
  payment?: PaymentMoney;
  foreign: { currency: string; amount: string } | null;
}
export interface AgedItem {
  schemaName: string;
  name: string;
  date: string;
  dueDate: string;
  daysOverdue: number;
  outstanding: string;
  bucket: Bucket | 'onAccount';
}
export interface PartyStatementView {
  party: string;
  side: Side;
  currency: string;
  fromDate: string;
  toDate: string;
  opening: string;
  lines?: StatementLine[];
  closing: string;
  ageing: {
    asOf: string;
    buckets: Record<Bucket, string>;
    onAccount: string;
    total: string;
    /** buckets + onAccount − closing: always 0 (the server's own check). */
    difference: string;
    items: AgedItem[];
  };
  /** Issue 413: absent unless a note from Frappe Books puts it in doubt. */
  notesInDoubt?: NotesInDoubt;
  openAmountsInDoubt?: OpenAmountsInDoubt;
  /** format=csv: the lines and the ageing as CSV, in place of `lines`. */
  csv?: string;
}
export interface OverdueView {
  notesInDoubt?: NotesInDoubt;
  openAmountsInDoubt?: OpenAmountsInDoubt;
  asOf: string;
  side: Side;
  minDaysOverdue: number;
  count: number;
  parties: {
    party: string;
    items: Omit<AgedItem, 'bucket'>[];
    total: string;
  }[];
}

/**
 * A line's kind in words (the core's names; pinned in the suite against
 * partyStatement.ts): null for another, which the page shows by its
 * document type instead.
 */
export const LINE_KINDS = [
  'Invoice',
  'Credit note',
  'Debit note',
  'Receive',
  'Pay',
  'Payment',
  'Journal',
] as const;
export function lineKindKey(kind: string): string | null {
  return (LINE_KINDS as readonly string[]).includes(kind)
    ? `statement.kind.${kind
        .split(' ')
        .map((w) => w[0].toUpperCase() + w.slice(1))
        .join('')}`
    : null;
}

/** This month, as the statement's default period: its first and last day. */
export function thisMonth(today: string): { from: string; to: string } {
  const y = Number(today.slice(0, 4));
  const m = Number(today.slice(5, 7));
  const last = new Date(Date.UTC(y, m, 0)).getUTCDate();
  const mm = String(m).padStart(2, '0');
  return {
    from: `${y}-${mm}-01`,
    to: `${y}-${mm}-${String(last).padStart(2, '0')}`,
  };
}

/**
 * The statement's own sums, checked on the page (exact, minor units):
 * opening + the lines = closing, each line's running balance, the
 * buckets + on account = the ageing's total = closing, and the server's
 * `difference` (0). Each problem is a word key; none: [].
 */
export function statementProblems(s: PartyStatementView): string[] {
  const out: string[] = [];
  const d = toUnits(s.ageing.difference) ?? 0n;
  if (d !== 0n) out.push('statement.problem.difference');
  if (s.lines) {
    let run = toUnits(s.opening) ?? 0n;
    let runOk = true;
    for (const l of s.lines) {
      run += toUnits(l.amount) ?? 0n;
      if (run !== toUnits(l.balance)) runOk = false;
    }
    if (!runOk) out.push('statement.problem.running');
    if (run !== toUnits(s.closing)) out.push('statement.problem.closing');
  }
  const buckets = sumUnits([
    ...BUCKETS.map((b) => s.ageing.buckets[b]),
    s.ageing.onAccount,
  ]);
  if (buckets !== toUnits(s.ageing.total) || buckets !== toUnits(s.closing))
    out.push('statement.problem.ageing');
  return out;
}

/** The overdue list's grand total (exact). */
export function overdueTotal(v: OverdueView): string {
  return unitsToString(sumUnits(v.parties.map((p) => p.total)));
}

/** Lines a statement page shows (the Report template's ledger: 50). */
export const STATEMENT_PAGE_SIZE = 50;

/**
 * Task ga2 (G3 area 2, issue 144; lead's OK on Q1): one page of a party's
 * statement, 50 lines a page, as the Report template's ledger.
 *
 * - Page 1 opens with the view's opening balance; a later page opens with
 *   Brought forward, the view's running balance on the line before it.
 * - A page before the last ends with Carried forward, the view's running
 *   balance on its own last line; the last page ends with the view's
 *   closing balance.
 *
 * Every figure is the view's own: nothing is added up here. `page` is
 * kept within the pages there are (the caller reads it with lib/paging's
 * `pageOf`, which makes junk or past the end page 1). Printing, the CSV
 * and the agent's read take the whole statement from the view, never
 * this.
 */
export function statementPage(
  s: Pick<PartyStatementView, 'opening' | 'closing' | 'lines'>,
  page: number,
  size = STATEMENT_PAGE_SIZE
): {
  lines: StatementLine[];
  /** The index of the page's first line in the whole statement. */
  start: number;
  /** Page 1: null (the opening balance opens it). */
  broughtForward: string | null;
  /** The last page: null (the closing balance ends it). */
  carriedForward: string | null;
  /** The opening balance, on page 1 only. */
  opening: string | null;
  /** The closing balance, on the last page only. */
  closing: string | null;
} {
  const all = s.lines ?? [];
  const pages = Math.max(1, Math.ceil(all.length / size));
  const p = Math.min(Math.max(1, Math.floor(page) || 1), pages);
  const start = (p - 1) * size;
  const lines = all.slice(start, start + size);
  const last = p === pages;
  return {
    lines,
    start,
    broughtForward: p > 1 ? all[start - 1].balance : null,
    carriedForward: last ? null : lines[lines.length - 1].balance,
    opening: p === 1 ? s.opening : null,
    closing: last ? s.closing : null,
  };
}

/**
 * A period with nothing in it: no lines, and nothing owed either side of
 * it. A statement with an opening balance and no lines is still shown: the
 * balance is real.
 */
export function statementIsEmpty(
  s: Pick<PartyStatementView, 'opening' | 'closing' | 'lines'>
): boolean {
  return (
    !(s.lines ?? []).length &&
    (toUnits(s.opening) ?? 0n) === 0n &&
    (toUnits(s.closing) ?? 0n) === 0n
  );
}
