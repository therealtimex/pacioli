/**
 * Issue 236 round 1 (spec research/advisory/03-spec-working-capital.md,
 * revision 2, architect PASS; lead's LEAD-OK-236.md): how each customer
 * actually pays, read from the settlements Pacioli holds. Read-only.
 *
 * - `settlementEvents`: the batched reader (spec §10.1). About six reads,
 *   joined in memory: the invoices, `PaymentFor`, `Payment`,
 *   `JournalEntryAccount`, `JournalEntry`, and the live ledger rows of
 *   journal entries on the cash accounts. Its `rows` are the rows
 *   `invoiceSettlements` lists (payments, journal lines, revaluations);
 *   its `events` carry the cash weight of spec 4.1 on top.
 * - `paymentBehaviour`: per customer and for the company, the paid-late
 *   days (PL = Σ weight × days after due ÷ Σ weight, 4.3), the delay used
 *   (D, 4.4), the stretch between the last 90 days and before (4.7), and
 *   each open invoice's expected date (4.5).
 *
 * **Exact arithmetic** (lead, LEAD-OK-236 (2)): a weight can be a fraction
 * of a minor unit (a payment's write-off spread pro rata, a journal entry
 * that moved only part of its settlement in cash), so weights, N and W are
 * exact BigInt fractions over the 12-decimal units of ../decimal. D is the
 * whole number nearest the unrounded PL, half away from zero; the shown
 * figures are rounded half away from zero, as `ratio()` in ./kpis rounds.
 */
import type { Fyo } from 'fyo';
import { DateTime } from 'luxon';
import { foreignInvoicePosition } from 'models/baseModels/Invoice/foreignInvoice';
import { ModelNameEnum } from 'models/types';
import { cashFlowData } from 'reports/statements/cashFlow';
import { fieldError } from '../errors';
import { companyCurrency } from '../helpers';
import { dateToISO, moneyToString } from '../money';
import { formatUnits, parseUnits, Units, ZERO } from '../decimal';
import { partyStatement, Side } from '../tools/partyStatement';
import { DEFAULT_MONTHS, invoicedIn, windowOf } from './kpis';
import { statedFiscalYear } from 'models/fiscalYear';
import {
  add,
  F0,
  frac,
  Frac,
  nearestWhole,
  over,
  positive,
  roundFrac,
  roundUnits,
  sub,
  times,
} from './frac';

type Row = Record<string, unknown>;

/* ------------------------------------------------------------------ */
/* The named constants (4.11), echoed under `defaults`                 */
/* ------------------------------------------------------------------ */

export const BEHAVIOUR_DEFAULTS = {
  /** The lookback window, in days: (asOf − 365, asOf]. */
  lookbackDays: 365,
  /** A customer's own PL is used from this many invoices (n). */
  minimumSample: 3,
  /** The stretch's recent window, in days: (asOf − 90, asOf]. */
  recentDays: 90,
  /** The stretch needs this many invoices in the recent window… */
  stretchRecentMinimum: 2,
  /** …and this many before it. */
  stretchPriorMinimum: 3,
  /** A stretch warns from this many days later than before. */
  stretchDays: 15,
  /** Group C: a customer who usually pays at least this many days late. */
  dueSoonDelay: 7,
  /** Our own PL at or below this is paying early (round 2). */
  payEarlyDays: -5,
  /** The chase list's length. */
  limit: 3,
  /** Group C's span: asOf..asOf + horizonDays − 1. */
  horizonDays: 7,
} as const;

export const LOOKBACK_MIN = 30;
export const LOOKBACK_MAX = 1095;

/* ------------------------------------------------------------------ */
/* Exact fractions                                                     */
/* ------------------------------------------------------------------ */

export type { Frac } from './frac';
export { frac, nearestWhole, roundFrac } from './frac';
/** Units as a fraction, and a fraction of units as a money string. */
const unitsFrac = (u: Units) => frac(u);
const moneyOf = (f: Frac) => formatUnits(roundUnits(f), 2);
const u = (v: unknown): Units =>
  v === undefined || v === null || v === ''
    ? ZERO
    : parseUnits(String(v)) ?? ZERO;

/* ------------------------------------------------------------------ */
/* Calendar days, from the stored strings (4.2)                        */
/* ------------------------------------------------------------------ */

const day = (s: string) =>
  Date.UTC(+s.slice(0, 4), +s.slice(5, 7) - 1, +s.slice(8, 10));
/** to − from, in calendar days. */
export function daysBetween(from: string, to: string): number {
  return Math.round((day(to) - day(from)) / 86_400_000);
}
export function addDays(date: string, days: number): string {
  return DateTime.fromISO(date, { zone: 'utc' }).plus({ days }).toISODate()!;
}
const later = (a: string, b: string) => (a > b ? a : b);
const iso = (v: unknown) => dateToISO(v) ?? '';

/* ------------------------------------------------------------------ */
/* The batched reader (§10.1)                                          */
/* ------------------------------------------------------------------ */

const INVOICE: Record<Side, string> = {
  receivable: ModelNameEnum.SalesInvoice,
  payable: ModelNameEnum.PurchaseInvoice,
};
/** The payment type that is the counterparty paying (or us paying). */
const CASH_TYPE: Record<Side, string> = {
  receivable: 'Receive',
  payable: 'Pay',
};

/** An invoice that can be a subject of timing (4.1). */
export interface SubjectInvoice {
  name: string;
  party: string;
  date: string;
  /** Its dueDate, or its date when it has none. */
  dueDate: string;
  hasDueDate: boolean;
  currency: string;
}

/** A row as `invoiceSettlements` lists it, for check 17. */
export interface SettlementRow {
  invoice: string;
  kind: 'payment' | 'journal' | 'revaluation';
  schemaName: 'Payment' | 'JournalEntry';
  name: string;
  /** The settling document's date. */
  date: string;
  /** As invoiceSettlements gives it: |the PaymentFor row|, a line's net. */
  amount: Units;
}

/** One settlement event with its cash weight (4.1). */
export interface CashEvent {
  invoice: string;
  party: string;
  kind: 'payment' | 'journal';
  schemaName: 'Payment' | 'JournalEntry';
  document: string;
  /** The later of the document's date and the invoice's date. */
  date: string;
  dueDate: string;
  /** date − dueDate, in calendar days (4.2). */
  days: number;
  /** What it took off the receivable (payable), company currency. */
  amount: Frac;
  /** The cash weight: 0 for none. */
  weight: Frac;
  /** Why it carries no weight, when it carries none. */
  noCash?:
    | 'WRONG_PAYMENT_TYPE'
    | 'WRITTEN_OFF'
    | 'NO_CASH_MOVED'
    | 'NOT_A_CREDIT';
}

export interface SettlementEvents {
  side: Side;
  asOf: string;
  invoices: Map<string, SubjectInvoice>;
  rows: SettlementRow[];
  events: CashEvent[];
  cashAccounts: string[];
}

/**
 * Every settlement of the side's live invoices dated on or before `asOf`,
 * read in one pass. `from` (exclusive) leaves out events dated on or
 * before it; rows are never cut by it.
 */
export async function settlementEvents(
  fyo: Fyo,
  args: { side: Side; asOf: string; from?: string }
): Promise<SettlementEvents> {
  const { side, asOf } = args;
  const schema = INVOICE[side];
  const sales = side === 'receivable';

  const invoiceRows = (await fyo.db.getAllRaw(schema, {
    // Only a sales invoice has isPOS (a till sale, never a subject).
    fields: [
      'name',
      'party',
      'date',
      'dueDate',
      'currency',
      'returnAgainst',
      ...(sales ? ['isPOS'] : []),
    ],
    filters: { submitted: true, cancelled: false },
  })) as Row[];
  const invoices = new Map<string, SubjectInvoice>();
  for (const r of invoiceRows) {
    if (r.returnAgainst || Number(r.isPOS)) continue;
    const date = iso(r.date);
    if (!date || date > asOf) continue;
    const due = dateToISO(r.dueDate);
    invoices.set(String(r.name), {
      name: String(r.name),
      party: String(r.party ?? ''),
      date,
      dueDate: due ?? date,
      hasDueDate: !!due,
      currency: String(r.currency ?? ''),
    });
  }

  const cash = await cashFlowData(fyo, [{ fromDate: asOf, toDate: asOf }]);
  const cashAccounts = new Set(cash.cashAccounts);

  const rows: SettlementRow[] = [];
  const events: CashEvent[] = [];
  const inWindow = (date: string) =>
    date <= asOf && (!args.from || date > args.from);

  // Payments.
  const payments = new Map<string, Row>();
  for (const p of (await fyo.db.getAllRaw(ModelNameEnum.Payment, {
    fields: ['name', 'date', 'paymentType', 'amount', 'writeoff'],
    filters: { submitted: true, cancelled: false },
  })) as Row[])
    payments.set(String(p.name), p);
  const paymentFor = (await fyo.db.getAllRaw('PaymentFor', {
    fields: ['parent', 'referenceName', 'amount'],
    filters: { referenceType: schema },
  })) as Row[];
  for (const r of paymentFor) {
    const inv = invoices.get(String(r.referenceName));
    const p = payments.get(String(r.parent));
    if (!inv || !p) continue;
    const docDate = iso(p.date);
    if (docDate > asOf) continue;
    const amount = u(r.amount);
    const row: SettlementRow = {
      invoice: inv.name,
      kind: 'payment',
      schemaName: 'Payment',
      name: String(p.name),
      date: docDate,
      amount: amount < 0n ? -amount : amount,
    };
    rows.push(row);
    const date = later(docDate, inv.date);
    if (!inWindow(date)) continue;
    const total = u(p.amount);
    const writeoff = u(p.writeoff);
    let weight = F0;
    let noCash: CashEvent['noCash'];
    if (p.paymentType !== CASH_TYPE[side]) noCash = 'WRONG_PAYMENT_TYPE';
    else if (total <= 0n || writeoff >= total) noCash = 'WRITTEN_OFF';
    else weight = frac(amount * (total - writeoff), total);
    if (!noCash && !positive(weight)) noCash = 'WRITTEN_OFF';
    events.push({
      invoice: inv.name,
      party: inv.party,
      kind: 'payment',
      schemaName: 'Payment',
      document: row.name,
      date,
      dueDate: inv.dueDate,
      days: daysBetween(inv.dueDate, date),
      amount: unitsFrac(amount),
      weight,
      ...(noCash ? { noCash } : {}),
    });
  }

  // Journal entries.
  const entries = new Map<string, Row>();
  for (const e of (await fyo.db.getAllRaw(ModelNameEnum.JournalEntry, {
    fields: ['name', 'date', 'entryType'],
    filters: { submitted: true, cancelled: false },
  })) as Row[])
    entries.set(String(e.name), e);
  const lines = (await fyo.db.getAllRaw('JournalEntryAccount', {
    fields: ['parent', 'referenceName', 'debit', 'credit', 'idx'],
    filters: { referenceType: schema },
    orderBy: 'idx',
    order: 'asc',
  })) as Row[];
  /** entry → invoice → net (a sales invoice's credit − debit). */
  const nets = new Map<string, Map<string, Units>>();
  for (const l of lines) {
    const inv = invoices.get(String(l.referenceName));
    const e = entries.get(String(l.parent));
    if (!inv || !e) continue;
    const docDate = iso(e.date);
    if (docDate > asOf) continue;
    const net = sales ? u(l.credit) - u(l.debit) : u(l.debit) - u(l.credit);
    const revaluation = e.entryType === 'Exchange Rate Revaluation';
    rows.push({
      invoice: inv.name,
      kind: revaluation ? 'revaluation' : 'journal',
      schemaName: 'JournalEntry',
      name: String(e.name),
      date: docDate,
      amount: net,
    });
    // A revaluation is never a settlement for timing (4.1).
    if (revaluation) continue;
    const byInvoice = nets.get(String(e.name)) ?? new Map<string, Units>();
    byInvoice.set(inv.name, (byInvoice.get(inv.name) ?? ZERO) + net);
    nets.set(String(e.name), byInvoice);
  }
  if (nets.size) {
    // C: the entry's net debit (credit, for the payable side) on the cash
    // accounts, from its live ledger rows.
    const moved = new Map<string, Units>();
    for (const r of (await fyo.db.getAllRaw(
      ModelNameEnum.AccountingLedgerEntry,
      {
        fields: ['referenceName', 'account', 'debit', 'credit'],
        filters: {
          referenceType: ModelNameEnum.JournalEntry,
          reverted: false,
          account: ['in', [...cashAccounts]],
        },
      }
    )) as Row[]) {
      const name = String(r.referenceName);
      if (!nets.has(name)) continue;
      const m = sales ? u(r.debit) - u(r.credit) : u(r.credit) - u(r.debit);
      moved.set(name, (moved.get(name) ?? ZERO) + m);
    }
    for (const [entry, byInvoice] of [...nets].sort(([a], [b]) =>
      a < b ? -1 : a > b ? 1 : 0
    )) {
      const e = entries.get(entry)!;
      const docDate = iso(e.date);
      const L = [...byInvoice.values()]
        .filter((n) => n > 0n)
        .reduce((a, n) => a + n, ZERO);
      const C = moved.get(entry) ?? ZERO;
      for (const [name, net] of byInvoice) {
        const inv = invoices.get(name)!;
        const date = later(docDate, inv.date);
        if (!inWindow(date)) continue;
        let weight = F0;
        let noCash: CashEvent['noCash'];
        if (net <= 0n) noCash = 'NOT_A_CREDIT';
        else if (C <= 0n) noCash = 'NO_CASH_MOVED';
        else weight = C >= L ? frac(net) : frac(net * C, L);
        events.push({
          invoice: name,
          party: inv.party,
          kind: 'journal',
          schemaName: 'JournalEntry',
          document: entry,
          date,
          dueDate: inv.dueDate,
          days: daysBetween(inv.dueDate, date),
          amount: unitsFrac(net),
          weight,
          ...(noCash ? { noCash } : {}),
        });
      }
    }
  }

  const byEvent = (a: CashEvent, b: CashEvent) =>
    a.date < b.date
      ? -1
      : a.date > b.date
      ? 1
      : compareNames(a.document, b.document) ||
        compareNames(a.invoice, b.invoice);
  events.sort(byEvent);
  return {
    side,
    asOf,
    invoices,
    rows,
    events,
    cashAccounts: [...cashAccounts].sort(),
  };
}

const collator = new Intl.Collator('en', { numeric: true });
/** Names in a fixed order, numbers by value (SINV-9 before SINV-10). */
export const compareNames = (a: string, b: string) =>
  collator.compare(a, b) || (a < b ? -1 : a > b ? 1 : 0);

/* ------------------------------------------------------------------ */
/* Paid-late days (4.3, 4.4)                                           */
/* ------------------------------------------------------------------ */

export interface Pl {
  /** Σ weight × days, Σ weight; W > 0 when there is a PL. */
  N: Frac;
  W: Frac;
  /** Invoices with at least one event of weight > 0. */
  n: number;
  /** Σ weight of the events paid on or before their due date. */
  onTime: Frac;
  latest: string | null;
  /** Non-cash settlements: invoices with no cash weight, and the amount. */
  withoutCash: { invoices: Set<string>; amount: Frac };
}

/** PL over `events` (those dated in (from, to]). */
export function plOf(
  events: CashEvent[],
  window: { from: string; to: string }
): Pl {
  let N = F0;
  let W = F0;
  let onTime = F0;
  let latest: string | null = null;
  const sampled = new Set<string>();
  const without = new Map<string, Frac>();
  for (const e of events) {
    if (e.date <= window.from || e.date > window.to) continue;
    if (positive(e.weight)) {
      N = add(N, times(e.weight, BigInt(e.days)));
      W = add(W, e.weight);
      if (e.days <= 0) onTime = add(onTime, e.weight);
      sampled.add(e.invoice);
      if (!latest || e.date > latest) latest = e.date;
    }
    // Settled without cash (4.1): a journal entry's credit beyond the cash
    // it moved. A payment's write-off and a wrong-type payment are no cash
    // either, and not counted here (the spec counts journal entries).
    if (e.kind === 'journal' && positive(e.amount)) {
      const rest = sub(e.amount, e.weight);
      if (positive(rest))
        without.set(e.invoice, add(without.get(e.invoice) ?? F0, rest));
    }
  }
  let amount = F0;
  for (const v of without.values()) amount = add(amount, v);
  return {
    N,
    W,
    n: sampled.size,
    onTime,
    latest,
    withoutCash: {
      invoices: new Set([...without.keys()].filter((i) => !sampled.has(i))),
      amount,
    },
  };
}

/** PL shown to one decimal and exact (6), as `ratio()` gives them. */
export function plFigure(pl: Pl) {
  if (!positive(pl.W)) return null;
  const q = over(pl.N, pl.W);
  return { days: roundFrac(q, 1), exact: roundFrac(q, 6), D: nearestWhole(q) };
}

function plOut(pl: Pl) {
  const figure = plFigure(pl);
  return {
    paidLateDays: figure ? figure.days : null,
    exact: figure ? figure.exact : null,
    n: pl.n,
    weight: moneyOf(pl.W),
    onTimeShare: positive(pl.W)
      ? {
          percent: roundFrac(times(over(pl.onTime, pl.W), 100n), 1),
          exact: roundFrac(times(over(pl.onTime, pl.W), 100n), 6),
        }
      : null,
    latestEvent: pl.latest,
    settledWithoutCash: {
      invoices: pl.withoutCash.invoices.size,
      amount: moneyOf(pl.withoutCash.amount),
    },
  };
}

export type Basis = 'customer' | 'company' | 'none';

export interface DelayUsed {
  days: number;
  basis: Basis;
  /** The n behind it: the customer's, the company's, or 0. */
  n: number;
}

/** D and its basis (4.3, 4.4). */
export function delayUsed(customer: Pl | null, company: Pl): DelayUsed {
  const min = BEHAVIOUR_DEFAULTS.minimumSample;
  const fig = (pl: Pl) => plFigure(pl)!.D;
  if (customer && customer.n >= min && positive(customer.W))
    return { days: fig(customer), basis: 'customer', n: customer.n };
  if (company.n >= min && positive(company.W))
    return { days: fig(company), basis: 'company', n: company.n };
  return { days: 0, basis: 'none', n: 0 };
}

/* ------------------------------------------------------------------ */
/* Open invoices and their expected dates (4.5)                        */
/* ------------------------------------------------------------------ */

export interface OpenInvoice {
  party: string;
  name: string;
  date: string;
  dueDate: string;
  hasDueDate: boolean;
  daysOverdue: number;
  outstanding: Units;
  /** A foreign invoice's outstanding in its currency, as at asOf. */
  foreign: { currency: string; amount: string } | null;
  delay: DelayUsed;
  /** The expected date; null when later than usual. */
  expected: string | null;
  laterThanUsual: boolean;
}

export function expectedOf(
  asOf: string,
  dueDate: string,
  delay: DelayUsed
): { daysOverdue: number; expected: string | null; laterThanUsual: boolean } {
  const daysOverdue = Math.max(0, daysBetween(dueDate, asOf));
  if (daysOverdue > Math.max(delay.days, 0))
    return { daysOverdue, expected: null, laterThanUsual: true };
  return {
    daysOverdue,
    expected: later(addDays(dueDate, delay.days), asOf),
    laterThanUsual: false,
  };
}

/* ------------------------------------------------------------------ */
/* The behaviour read                                                  */
/* ------------------------------------------------------------------ */

export interface BehaviourArgs {
  asOf: string;
  party?: string;
  lookbackDays?: number;
}

export interface CustomerBehaviour {
  party: string;
  pl: Pl;
  delay: DelayUsed;
  recent: Pl;
  prior: Pl;
  stretch: {
    status: 'warn' | 'noWarning' | 'notEnoughHistory';
    /** PL(recent) − PL(prior), when both samples are big enough. */
    difference: Frac | null;
  };
  open: OpenInvoice[];
  /** Customer credit on account as at asOf: max(0, −ageing.onAccount). */
  credit: Units;
  noDueDate: number;
}

export interface Behaviour {
  asOf: string;
  lookbackDays: number;
  window: { from: string; to: string };
  recentWindow: { from: string; to: string };
  priorWindow: { from: string; to: string };
  company: Pl;
  customers: CustomerBehaviour[];
  read: SettlementEvents;
}

/** The parties with rows on the side's control accounts by asOf. */
async function partiesOf(
  fyo: Fyo,
  asOf: string,
  side: Side = 'receivable'
): Promise<string[]> {
  const accounts = (
    (await fyo.db.getAllRaw(ModelNameEnum.Account, {
      fields: ['name'],
      filters: {
        accountType: side === 'receivable' ? 'Receivable' : 'Payable',
        isGroup: false,
      },
    })) as { name: string }[]
  ).map((r) => r.name);
  if (!accounts.length) return [];
  const parties = new Set<string>();
  for (const r of (await fyo.db.getAllRaw(ModelNameEnum.AccountingLedgerEntry, {
    fields: ['party', 'date'],
    filters: { reverted: false, account: ['in', accounts] },
  })) as Row[]) {
    if (!r.party || iso(r.date) > asOf) continue;
    parties.add(String(r.party));
  }
  return [...parties];
}

async function roleOf(fyo: Fyo, party: string): Promise<string | null> {
  const [row] = (await fyo.db.getAllRaw('Party', {
    fields: ['role'],
    filters: { name: party },
    limit: 1,
  })) as Row[];
  return row ? String(row.role ?? '') : null;
}

/**
 * The internal behaviour function: the tools call it once (§5), never
 * each other.
 */
export async function paymentBehaviour(
  fyo: Fyo,
  args: BehaviourArgs
): Promise<Behaviour> {
  const { asOf } = args;
  const lookbackDays = args.lookbackDays ?? BEHAVIOUR_DEFAULTS.lookbackDays;
  if (args.party !== undefined) {
    const role = await roleOf(fyo, args.party);
    if (role === null)
      throw fieldError(
        'party',
        `Party "${args.party}" does not exist`,
        'NOT_FOUND'
      );
    if (role === 'Supplier')
      throw fieldError(
        'party',
        `Party "${args.party}" is a supplier: how customers pay is read on side "receivable"; for how we pay a supplier, pass side "payable"`
      );
  }
  const from = addDays(asOf, -lookbackDays);
  // Together the two make exactly the lookback window (4.7): with a
  // lookback of 90 days or less, the recent window is the lookback and the
  // prior one is empty (verifier v41 S4-2).
  const recentFrom = later(addDays(asOf, -BEHAVIOUR_DEFAULTS.recentDays), from);
  const window = { from, to: asOf };
  const recentWindow = { from: recentFrom, to: asOf };
  const priorWindow = { from, to: recentFrom };

  const read = await settlementEvents(fyo, {
    side: 'receivable',
    asOf,
    from,
  });
  const company = plOf(read.events, window);

  const byParty = new Map<string, CashEvent[]>();
  for (const e of read.events)
    byParty.set(e.party, [...(byParty.get(e.party) ?? []), e]);

  const parties = new Set<string>([
    ...byParty.keys(),
    ...(await partiesOf(fyo, asOf)),
  ]);
  const wanted = [...parties]
    .filter((p) => !args.party || p === args.party)
    .sort(compareNames);
  if (args.party && !wanted.includes(args.party)) wanted.push(args.party);

  const customers: CustomerBehaviour[] = [];
  for (const party of wanted) {
    const role = await roleOf(fyo, party);
    if (role === null || role === 'Supplier') continue;
    const events = byParty.get(party) ?? [];
    const pl = plOf(events, window);
    const delay = delayUsed(pl, company);
    const recent = plOf(events, recentWindow);
    const prior = plOf(events, priorWindow);
    const D = BEHAVIOUR_DEFAULTS;
    const enough =
      recent.n >= D.stretchRecentMinimum &&
      prior.n >= D.stretchPriorMinimum &&
      positive(recent.W) &&
      positive(prior.W);
    const difference = enough
      ? sub(over(recent.N, recent.W), over(prior.N, prior.W))
      : null;
    const warn =
      difference !== null &&
      !positive(sub(frac(BigInt(D.stretchDays)), difference));

    const st = await partyStatement(fyo, {
      party,
      fromDate: asOf,
      toDate: asOf,
      side: 'receivable',
    });
    const open: OpenInvoice[] = [];
    for (const i of st.ageing.items) {
      if (i.bucket === 'onAccount' || !i.outstanding.isPositive()) continue;
      const inv = read.invoices.get(i.name);
      // POS sales (and anything not a subject) are not chased (4.1).
      if (i.schemaName !== ModelNameEnum.SalesInvoice || !inv) continue;
      const at = expectedOf(asOf, inv.dueDate, delay);
      let foreign: OpenInvoice['foreign'] = null;
      if (inv.currency && inv.currency !== companyCurrency(fyo)) {
        const pos = await foreignInvoicePosition(
          fyo,
          ModelNameEnum.SalesInvoice,
          inv.name,
          undefined,
          [],
          asOf
        );
        if (pos)
          foreign = {
            currency: pos.currency,
            amount: moneyToString(pos.foreign),
          };
      }
      open.push({
        party,
        name: inv.name,
        date: inv.date,
        dueDate: inv.dueDate,
        hasDueDate: inv.hasDueDate,
        outstanding: u(moneyToString(i.outstanding)),
        foreign,
        delay,
        ...at,
      });
    }
    const onAccount = u(moneyToString(st.ageing.onAccount));
    const sampled = new Set(
      events
        .filter((e) => positive(e.weight) && e.date > from && e.date <= asOf)
        .map((e) => e.invoice)
    );
    const noDueDate = new Set(
      [...sampled, ...open.map((o) => o.name)].filter(
        (n) => !read.invoices.get(n)?.hasDueDate
      )
    ).size;
    customers.push({
      party,
      pl,
      delay,
      recent,
      prior,
      stretch: {
        status: enough ? (warn ? 'warn' : 'noWarning') : 'notEnoughHistory',
        difference,
      },
      open,
      credit: onAccount < 0n ? -onAccount : ZERO,
      noDueDate,
    });
  }
  return {
    asOf,
    lookbackDays,
    window,
    recentWindow,
    priorWindow,
    company,
    customers,
    read,
  };
}

/* ------------------------------------------------------------------ */
/* Output                                                              */
/* ------------------------------------------------------------------ */

export const money = (x: Units) => formatUnits(x, 2);
const span = (w: { from: string; to: string }) => ({
  fromDate: addDays(w.from, 1),
  toDate: w.to,
});

export function defaultsOut(lookbackDays: number) {
  return { ...BEHAVIOUR_DEFAULTS, lookbackDays };
}

export function stretchOut(c: CustomerBehaviour) {
  const fig = (pl: Pl) => plFigure(pl);
  return {
    status: c.stretch.status,
    recent: { paidLateDays: fig(c.recent)?.days ?? null, n: c.recent.n },
    prior: { paidLateDays: fig(c.prior)?.days ?? null, n: c.prior.n },
    difference: c.stretch.difference
      ? roundFrac(c.stretch.difference, 1)
      : null,
  };
}

export function openOut(o: OpenInvoice) {
  return {
    party: o.party,
    invoice: o.name,
    date: o.date,
    dueDate: o.dueDate,
    ...(o.hasDueDate ? {} : { noDueDate: true }),
    daysOverdue: o.daysOverdue,
    outstanding: money(o.outstanding),
    ...(o.foreign ? { foreign: o.foreign } : {}),
    delay: o.delay,
    expected: o.expected,
    laterThanUsual: o.laterThanUsual,
  };
}

export const FORMULA = {
  weight:
    'a Receive payment row: its amount × (the payment amount − its write-off) ÷ the payment amount; a journal entry: each invoice its entry credits (lines netted per invoice), up to the cash the entry moved (its net debit on the cash accounts), pro rata when it moved less; credit notes, loyalty points, revaluations and Pay payments are no cash',
  days: "the event date − the due date (the invoice date when it has none), in calendar days; the event date is the later of the settling document's date and the invoice's date",
  paidLateDays:
    'Σ (weight × days) ÷ Σ weight over the cash events dated in the lookback window, to one decimal (half away from zero); n counts the invoices with at least one',
  delayUsed:
    "the whole number nearest the unrounded paid-late days, half away from zero: the customer's when its n is 3 or more, else the company's when its n is 3 or more, else 0 (basis none)",
  expected:
    'an open invoice is expected on its due date + the delay used, never before asOf; one already more days overdue than the delay (or than 0) is later than usual and has no expected date',
  stretch:
    'the paid-late days of the last 90 days against the rest of the lookback window: a warning when the recent n is 2 or more, the prior n 3 or more, and the recent figure is 15 days or more later',
};

export function behaviourOut(fyo: Fyo, b: Behaviour, party?: string) {
  const company = plOut(b.company);
  return {
    asOf: b.asOf,
    side: 'receivable' as const,
    currency: companyCurrency(fyo),
    window: span(b.window),
    recentWindow: span(b.recentWindow),
    // Null when empty (a lookback of 90 days or less).
    priorWindow:
      b.priorWindow.to > b.priorWindow.from ? span(b.priorWindow) : null,
    company: {
      ...company,
      delayUsed: delayUsed(null, b.company),
    },
    customers: b.customers.map((c) => ({
      party: c.party,
      ...plOut(c.pl),
      delayUsed: c.delay,
      noDueDate: c.noDueDate,
      stretch: stretchOut(c),
      open: {
        total: money(c.open.reduce((a, o) => a + o.outstanding, ZERO)),
        overdue: money(
          c.open
            .filter((o) => o.daysOverdue > 0)
            .reduce((a, o) => a + o.outstanding, ZERO)
        ),
        invoices: c.open.map(openOut),
      },
      creditOnAccount: money(c.credit),
    })),
    ...(party
      ? {
          events: b.read.events
            .filter(
              (e) =>
                e.party === party &&
                e.date > b.window.from &&
                e.date <= b.window.to
            )
            .map((e) => ({
              date: e.date,
              invoice: e.invoice,
              schemaName: e.schemaName,
              document: e.document,
              dueDate: e.dueDate,
              days: e.days,
              amount: moneyOf(e.amount),
              weight: moneyOf(e.weight),
              ...(e.noCash ? { noCash: e.noCash } : {}),
            })),
        }
      : {}),
    formula: FORMULA,
    defaults: defaultsOut(b.lookbackDays),
    basis: {
      cashAccounts: b.read.cashAccounts,
      source:
        'posted invoices, payments and journal entries, the live ledger only (a cancelled document is gone); outstanding amounts as get_party_statement gives them as at asOf; nothing is written',
    },
  };
}

/* ------------------------------------------------------------------ */
/* Our own timing with suppliers (4.9, round 2)                        */
/* ------------------------------------------------------------------ */

export interface SupplierArgs {
  asOf: string;
  party?: string;
  lookbackDays?: number;
  horizonDays?: number;
}

export interface BillDue {
  party: string;
  name: string;
  date: string;
  dueDate: string;
  hasDueDate: boolean;
  outstanding: Units;
  foreign: { currency: string; amount: string } | null;
}

export interface SupplierTiming {
  asOf: string;
  lookbackDays: number;
  horizonDays: number;
  window: { from: string; to: string };
  company: Pl;
  suppliers: { party: string; pl: Pl }[];
  illustration:
    | {
        window: { fromDate: string; toDate: string; days: number };
        purchases: Units;
        invoices: number;
        pl: Frac;
      }
    | { reason: string }
    | null;
  bills: BillDue[];
  read: SettlementEvents;
}

/**
 * How the company pays its suppliers (4.9): the PL of 4.3 over its own
 * cash events on purchase invoices, the illustration when it pays 5 days or
 * more early, and the bills due in asOf..asOf + horizonDays − 1. It never
 * suggests paying late and drafts nothing.
 */
export async function supplierTiming(
  fyo: Fyo,
  args: SupplierArgs
): Promise<SupplierTiming> {
  const { asOf } = args;
  const lookbackDays = args.lookbackDays ?? BEHAVIOUR_DEFAULTS.lookbackDays;
  const horizonDays = args.horizonDays ?? BEHAVIOUR_DEFAULTS.horizonDays;
  if (args.party !== undefined) {
    const role = await roleOf(fyo, args.party);
    if (role === null)
      throw fieldError(
        'party',
        `Party "${args.party}" does not exist`,
        'NOT_FOUND'
      );
    if (role === 'Customer')
      throw fieldError(
        'party',
        `Party "${args.party}" is a customer: how we pay suppliers is read on side "payable"; for how a customer pays, pass side "receivable"`
      );
  }
  const from = addDays(asOf, -lookbackDays);
  const window = { from, to: asOf };
  const read = await settlementEvents(fyo, { side: 'payable', asOf, from });
  const company = plOf(read.events, window);

  const byParty = new Map<string, CashEvent[]>();
  for (const e of read.events)
    byParty.set(e.party, [...(byParty.get(e.party) ?? []), e]);
  const parties = [
    ...new Set([...byParty.keys(), ...(await partiesOf(fyo, asOf, 'payable'))]),
  ].sort(compareNames);
  const suppliers: SupplierTiming['suppliers'] = [];
  const last = addDays(asOf, horizonDays - 1);
  const bills: BillDue[] = [];
  for (const party of parties) {
    const role = await roleOf(fyo, party);
    if (role === null || role === 'Customer') continue;
    // With a party, its figures and its bills only (lead, v44 S4-4).
    if (args.party && party !== args.party) continue;
    suppliers.push({ party, pl: plOf(byParty.get(party) ?? [], window) });
    const st = await partyStatement(fyo, {
      party,
      fromDate: asOf,
      toDate: asOf,
      side: 'payable',
    });
    for (const i of st.ageing.items) {
      if (i.bucket === 'onAccount' || !i.outstanding.isPositive()) continue;
      const inv = read.invoices.get(i.name);
      if (i.schemaName !== ModelNameEnum.PurchaseInvoice || !inv) continue;
      if (inv.dueDate < asOf || inv.dueDate > last) continue;
      let foreign: BillDue['foreign'] = null;
      if (inv.currency && inv.currency !== companyCurrency(fyo)) {
        const pos = await foreignInvoicePosition(
          fyo,
          ModelNameEnum.PurchaseInvoice,
          inv.name,
          undefined,
          [],
          asOf
        );
        if (pos)
          foreign = {
            currency: pos.currency,
            amount: moneyToString(pos.foreign),
          };
      }
      bills.push({
        party,
        name: inv.name,
        date: inv.date,
        dueDate: inv.dueDate,
        hasDueDate: inv.hasDueDate,
        outstanding: u(moneyToString(i.outstanding)),
        foreign,
      });
    }
  }
  bills.sort(
    (a, b) =>
      (a.dueDate < b.dueDate ? -1 : a.dueDate > b.dueDate ? 1 : 0) ||
      compareNames(a.party, b.party) ||
      compareNames(a.name, b.name)
  );

  // The illustration (4.9), over the KPI window (4.8).
  let illustration: SupplierTiming['illustration'] = null;
  if (positive(company.W)) {
    const pl = over(company.N, company.W);
    if (!positive(add(pl, frac(-BigInt(BEHAVIOUR_DEFAULTS.payEarlyDays))))) {
      if (!(await statedFiscalYear(fyo)))
        illustration = { reason: 'NO_FISCAL_YEAR' };
      else {
        const spans = windowOf(asOf, DEFAULT_MONTHS);
        const fromDate = spans[0].fromDate;
        const toDate = spans[spans.length - 1].toDate;
        const p = await invoicedIn(
          fyo,
          ModelNameEnum.PurchaseInvoice,
          fromDate,
          toDate
        );
        illustration = {
          window: {
            fromDate,
            toDate,
            days: daysBetween(fromDate, toDate) + 1,
          },
          purchases: u(moneyToString(p.total)),
          invoices: p.count,
          pl,
        };
      }
    }
  }
  return {
    asOf,
    lookbackDays,
    horizonDays,
    window,
    company,
    suppliers,
    illustration,
    bills,
    read,
  };
}

export const SUPPLIER_FORMULA = {
  weight:
    'a Pay payment row: its amount × (the payment amount − its write-off) ÷ the payment amount; a journal entry: each purchase invoice its entry debits (lines netted per invoice), up to the cash the entry paid out (its net credit on the cash accounts), pro rata when it paid less; debit notes, revaluations and Receive payments are no cash',
  days: "the event date − the due date (the invoice date when it has none), in calendar days; the event date is the later of the paying document's date and the invoice's date",
  paidLateDays:
    'Σ (weight × days) ÷ Σ weight over our cash events dated in the lookback window, to one decimal (half away from zero): negative when we pay before the due date; n counts the invoices with at least one',
  illustration:
    'when we pay 5 days or more early: the purchases invoiced in the key-figures window (get_finance_kpis: tax included, returns netted) ÷ its days × |paidLateDays| is roughly the cash held by suppliers instead of in our bank on an average day; an illustration from the average day, not a forecast',
  billsDue:
    "open purchase invoices as at asOf due in asOf..asOf + horizonDays − 1, by due date; pay by = the due date; with a party, that supplier's only",
};

export function supplierOut(fyo: Fyo, t: SupplierTiming, party?: string) {
  const ill = t.illustration;
  const fig = plFigure(t.company);
  return {
    asOf: t.asOf,
    side: 'payable' as const,
    currency: companyCurrency(fyo),
    window: span(t.window),
    company: {
      ...plOut(t.company),
      says: fig
        ? Number(fig.exact) < 0
          ? `we pay ${fig.days.replace('-', '')} days before the due date (n ${
              t.company.n
            })`
          : Number(fig.exact) > 0
          ? `we pay ${fig.days} days after the due date (n ${t.company.n})`
          : `we pay on the due date (n ${t.company.n})`
        : 'no payment of ours to a supplier in the lookback window',
    },
    suppliers: t.suppliers.map((x) => ({ party: x.party, ...plOut(x.pl) })),
    illustration:
      ill === null
        ? null
        : 'reason' in ill
        ? { amount: null, reason: ill.reason }
        : {
            label:
              'an illustration from the average day of the window, not a forecast',
            window: ill.window,
            purchases: money(ill.purchases),
            invoices: ill.invoices,
            dailyPurchases: moneyOf(
              over(frac(ill.purchases), frac(BigInt(ill.window.days)))
            ),
            paidEarlyDays: roundFrac(frac(-ill.pl.n, ill.pl.d), 1),
            amount: moneyOf(
              over(
                times(frac(-ill.pl.n, ill.pl.d), ill.purchases),
                frac(BigInt(ill.window.days))
              )
            ),
            says: 'roughly this much sits with suppliers instead of in the bank on an average day',
          },
    billsDue: {
      horizonDays: t.horizonDays,
      fromDate: t.asOf,
      toDate: addDays(t.asOf, t.horizonDays - 1),
      count: t.bills.length,
      total: money(t.bills.reduce((a, b) => a + b.outstanding, ZERO)),
      items: t.bills.map((b) => ({
        party: b.party,
        invoice: b.name,
        date: b.date,
        dueDate: b.dueDate,
        ...(b.hasDueDate ? {} : { noDueDate: true }),
        payBy: b.dueDate,
        outstanding: money(b.outstanding),
        ...(b.foreign ? { foreign: b.foreign } : {}),
      })),
    },
    ...(party
      ? {
          events: t.read.events
            .filter(
              (e) =>
                e.party === party &&
                e.date > t.window.from &&
                e.date <= t.window.to
            )
            .map((e) => ({
              date: e.date,
              invoice: e.invoice,
              schemaName: e.schemaName,
              document: e.document,
              dueDate: e.dueDate,
              days: e.days,
              amount: moneyOf(e.amount),
              weight: moneyOf(e.weight),
              ...(e.noCash ? { noCash: e.noCash } : {}),
            })),
        }
      : {}),
    formula: SUPPLIER_FORMULA,
    defaults: {
      lookbackDays: t.lookbackDays,
      horizonDays: t.horizonDays,
      payEarlyDays: BEHAVIOUR_DEFAULTS.payEarlyDays,
      kpiMonths: DEFAULT_MONTHS,
    },
    basis: {
      cashAccounts: t.read.cashAccounts,
      never:
        'Pacioli never suggests paying a supplier late and drafts no payment here',
      source:
        'posted purchase invoices, payments and journal entries, the live ledger only (a cancelled document is gone); outstanding amounts as get_party_statement gives them as at asOf; nothing is written',
    },
  };
}
