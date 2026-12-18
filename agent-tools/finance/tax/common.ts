/**
 * Issue 235 (tax cash planning): the pieces every country's tax calendar
 * shares (research/advisory/02-spec-tax-cash.md rev 3, §4): an obligation,
 * the queue that allocates payments to it oldest first, its status, and the
 * documents read off the ledger. Read-only: nothing here writes.
 */
import type { Fyo } from 'fyo';
import { formatUnits, parseUnits, Units, ZERO } from '../../decimal';
import { ledgerDateToISO } from '../../money';

export const money = (x: Units) => formatUnits(x, 2);
export const u = (x: unknown) => parseUnits(String(x ?? 0)) ?? ZERO;
export const sum = (xs: Units[]) => xs.reduce((a, b) => a + b, ZERO);

/** §4.2. */
export type AmountBasis =
  | 'owed'
  | 'accruing'
  | 'estimated'
  | 'stated'
  | 'unknown';
/** §4.1: a return or schedule tool's figure, or an account's movement. */
export type AmountMethod = 'returnTool' | 'ledgerMovement' | 'stated';
/** §4.3. */
export type DateBasis = 'rule' | 'stated' | 'none';
/** §4.4. */
export type ObligationStatus =
  | 'paid'
  | 'partlyPaid'
  | 'unpaid'
  | 'overdue'
  | 'credit'
  | 'notSized';
/** §4.5's layers: 1 on trade, 2 payroll, 3 profit. */
export type Layer = 1 | 2 | 3;

export interface DateUsed {
  /** The last day it can be paid without a charge; null: no date. */
  used: string | null;
  basis: DateBasis;
  /** The rule's source text (basis rule), or where a stated day came from. */
  source?: string;
  /** The law's own day, where the day used differs from it. */
  lawDay?: string;
  /** The day used is a Saturday or Sunday and no rule moves it. */
  onWeekend?: boolean;
  /** VN: the law's day is 30 April (vnTaxDeadlines.ts). */
  onHoliday?: boolean;
  note?: string;
  /** basis none: why. */
  reason?: string;
}

export interface Payment {
  schemaName: string;
  name: string;
  date: string;
  amount: Units;
  /** VAT/GST: the same return's input tax set off in the same entry. */
  offset?: Units;
  /** Its issue-231 links name the entry that booked this obligation. */
  linked?: boolean;
}

export interface Correction {
  schemaName: string;
  name: string;
  date: string;
  amount: Units;
  why: string;
}

export interface Obligation {
  id: string;
  kind: string;
  label: string;
  country: string | null;
  period: { from: string; to: string } | null;
  /** Account codes (or names where the chart has no codes). */
  accounts: string[];
  /** Positive: owed; negative: a credit (§4.2). null: unknown. */
  amount: Units | null;
  currency: string;
  basis: AmountBasis;
  method: AmountMethod | null;
  source: string;
  date: DateUsed;
  layer: Layer | null;
  /** The queue that allocates its payments. */
  queue: string | null;
  /** Filled by the queue. */
  paid: Units;
  corrected: Units;
  payments: {
    schemaName: string;
    name: string;
    date: string;
    amount: Units;
    offset?: Units;
    linked?: boolean;
  }[];
  corrections: {
    schemaName: string;
    name: string;
    date: string;
    amount: Units;
    why: string;
  }[];
  /** basis unknown: the reason, and the fact that would size it. */
  reason?: string;
  fact?: string;
  code?: string;
  /** Anything else to show with it. */
  extra?: Record<string, unknown>;
}

export function obligation(
  o: Omit<Obligation, 'paid' | 'corrected' | 'payments' | 'corrections'>
): Obligation {
  return { ...o, paid: ZERO, corrected: ZERO, payments: [], corrections: [] };
}

/** §4.4's status, at the end of asOf. */
export function statusOf(o: Obligation, asOf: string): ObligationStatus {
  if (o.basis === 'unknown' || o.amount === null) return 'notSized';
  if (o.amount < ZERO) return 'credit';
  const settled = o.paid + o.corrected;
  if (settled >= o.amount) return 'paid';
  if (o.date.used !== null && o.date.used < asOf) return 'overdue';
  return settled > ZERO ? 'partlyPaid' : 'unpaid';
}

/** What is still to pay (0 for a credit, a paid or an unknown item). */
export function unpaidOf(o: Obligation): Units {
  if (o.amount === null || o.amount <= ZERO) return ZERO;
  const left = o.amount - o.paid - o.corrected;
  return left > ZERO ? left : ZERO;
}

/**
 * §4.4's allocation: one queue, an opening item first ("opening before
 * <first listed period>", the account's credit balance on the day before),
 * then its obligations in period order. Payments and corrections, oldest
 * first, settle the oldest amount still open. What is paid beyond every
 * amount is `overpaid` (a credit, never cash).
 */
export function allocate(
  opening: Obligation | null,
  items: Obligation[],
  payments: Payment[],
  corrections: Correction[]
): { overpaid: Units } {
  const open = [opening, ...items]
    .filter((o): o is Obligation => !!o && o.amount !== null && o.amount > ZERO)
    .sort(
      (a, b) =>
        (a === opening ? -1 : b === opening ? 1 : 0) ||
        (a.period?.from ?? '').localeCompare(b.period?.from ?? '') ||
        a.id.localeCompare(b.id)
    );
  const events = [
    ...payments.map((p) => ({ ...p, kind: 'payment' as const, why: '' })),
    ...corrections.map((c) => ({ ...c, kind: 'correction' as const })),
  ].sort(
    (a, b) => a.date.localeCompare(b.date) || a.name.localeCompare(b.name)
  );
  let overpaid = ZERO;
  for (const e of events) {
    let left = e.amount;
    for (const o of open) {
      if (left <= ZERO) break;
      const room = unpaidOf(o);
      if (room <= ZERO) continue;
      const take = left < room ? left : room;
      left -= take;
      if (e.kind === 'payment') {
        o.paid += take;
        o.payments.push({
          schemaName: e.schemaName,
          name: e.name,
          date: e.date,
          amount: take,
          ...(e.offset ? { offset: e.offset } : {}),
        });
      } else {
        o.corrected += take;
        o.corrections.push({
          schemaName: e.schemaName,
          name: e.name,
          date: e.date,
          amount: take,
          why: e.why,
        });
      }
    }
    if (left > ZERO) overpaid += left;
  }
  return { overpaid };
}

/** One posted document's ledger rows (not reverted). */
export interface LedgerDoc {
  schemaName: string;
  name: string;
  date: string;
  rows: {
    account: string;
    party: string | null;
    debit: Units;
    credit: Units;
  }[];
}

interface RawRow {
  account: string;
  party?: string | null;
  debit: unknown;
  credit: unknown;
  referenceType: string;
  referenceName: string;
  date: unknown;
}

/**
 * The documents with an entry on any of `accounts` dated from `fromDate` to
 * `toDate` (inclusive), each with all its rows, oldest first.
 */
export async function ledgerDocs(
  fyo: Fyo,
  accounts: string[],
  fromDate: string,
  toDate: string
): Promise<LedgerDoc[]> {
  if (!accounts.length) return [];
  const keys = new Map<string, LedgerDoc>();
  for (const r of (await fyo.db.getAllRaw('AccountingLedgerEntry', {
    fields: ['referenceType', 'referenceName', 'date'],
    filters: { account: ['in', accounts], reverted: false } as never,
  })) as unknown as RawRow[]) {
    const date = ledgerDateToISO(r.date) ?? '';
    if (date < fromDate || date > toDate) continue;
    const key = `${r.referenceType}\u0000${r.referenceName}`;
    if (!keys.has(key))
      keys.set(key, {
        schemaName: r.referenceType,
        name: r.referenceName,
        date,
        rows: [],
      });
  }
  for (const doc of keys.values()) {
    for (const r of (await fyo.db.getAllRaw('AccountingLedgerEntry', {
      fields: ['account', 'party', 'debit', 'credit'],
      filters: {
        referenceType: doc.schemaName,
        referenceName: doc.name,
        reverted: false,
      },
    })) as unknown as RawRow[])
      doc.rows.push({
        account: r.account,
        party: r.party ?? null,
        debit: u(r.debit),
        credit: u(r.credit),
      });
  }
  return [...keys.values()].sort(
    (a, b) => a.date.localeCompare(b.date) || a.name.localeCompare(b.name)
  );
}

/** Credit − debit of the document on `account`. */
export const netCredit = (doc: LedgerDoc, account: string) =>
  sum(
    doc.rows.filter((r) => r.account === account).map((r) => r.credit - r.debit)
  );

/** The account's credit balance at the end of `date` (credit − debit). */
export async function creditBalance(
  fyo: Fyo,
  account: string,
  date: string
): Promise<Units> {
  let b = ZERO;
  for (const r of (await fyo.db.getAllRaw('AccountingLedgerEntry', {
    fields: ['debit', 'credit', 'date'],
    filters: { account, reverted: false },
  })) as unknown as RawRow[]) {
    if ((ledgerDateToISO(r.date) ?? '') > date) continue;
    b += u(r.credit) - u(r.debit);
  }
  return b;
}

const pad = (n: number) => String(n).padStart(2, '0');
export const monthOf = (date: string) => date.slice(0, 7);
/** The first day of the month `n` months after `month` (YYYY-MM). */
export function addMonths(month: string, n: number): string {
  const y = +month.slice(0, 4);
  const m = +month.slice(5, 7) - 1 + n;
  const yy = y + Math.floor(m / 12);
  return `${yy}-${pad((((m % 12) + 12) % 12) + 1)}`;
}
export const monthEnd = (month: string) =>
  new Date(Date.UTC(+month.slice(0, 4), +month.slice(5, 7), 0))
    .toISOString()
    .slice(0, 10);
export const dayBefore = (date: string) =>
  new Date(Date.parse(`${date}T00:00:00Z`) - 86_400_000)
    .toISOString()
    .slice(0, 10);
export const isWeekend = (date: string) => {
  const d = new Date(`${date}T00:00:00Z`).getUTCDay();
  return d === 0 || d === 6;
};
export const quarterOf = (month: string) =>
  `${month.slice(0, 4)}-Q${Math.floor((+month.slice(5, 7) - 1) / 3) + 1}`;
export function quarterSpan(q: string): { from: string; to: string } {
  const y = q.slice(0, 4);
  const n = +q.slice(6);
  const first = `${y}-${pad(n * 3 - 2)}`;
  return { from: `${first}-01`, to: monthEnd(`${y}-${pad(n * 3)}`) };
}

/** An obligation as it is returned: amounts as exact strings. */
export function obligationOut(o: Obligation, asOf: string) {
  const status = statusOf(o, asOf);
  return {
    id: o.id,
    kind: o.kind,
    label: o.label,
    country: o.country,
    period: o.period,
    accounts: o.accounts,
    amount: o.amount === null ? null : money(o.amount),
    currency: o.currency,
    basis: o.basis,
    method: o.method,
    source: o.source,
    date: o.date,
    layer: o.layer,
    queue: o.queue,
    paid: money(o.paid),
    ...(o.corrected !== ZERO ? { corrected: money(o.corrected) } : {}),
    unpaid: money(unpaidOf(o)),
    status,
    ...(status === 'overdue' && o.date.used
      ? { overdueSince: o.date.used }
      : {}),
    payments: o.payments.map((p) => ({
      ...p,
      amount: money(p.amount),
      ...(p.offset ? { offset: money(p.offset) } : {}),
    })),
    corrections: o.corrections.map((c) => ({ ...c, amount: money(c.amount) })),
    ...(o.reason ? { reason: o.reason } : {}),
    ...(o.fact ? { fact: o.fact } : {}),
    ...(o.code ? { code: o.code } : {}),
    ...Object.fromEntries(
      Object.entries(o.extra ?? {}).map(([k, v]) => [
        k,
        typeof v === 'bigint' ? money(v) : v,
      ])
    ),
  };
}
