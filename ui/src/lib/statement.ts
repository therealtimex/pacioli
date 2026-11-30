/**
 * r30 (#45, agent-dev issue/45-statements): a party's statement and ageing
 * (GET /api/view/party-statement?party&from&to&side&format) and the
 * overdue list (GET /api/view/overdue?asOf&minDaysOverdue&side), as the
 * views give them. The view's figures only: the page checks a few of their
 * own sums (it warns, never corrects). No Vue, no DOM.
 */
import { sumUnits, toUnits, unitsToString } from './money';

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
  /** format=csv: the lines and the ageing as CSV, in place of `lines`. */
  csv?: string;
}
export interface OverdueView {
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
