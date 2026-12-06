/**
 * #69 (lead r127/r128; Product/UX S1-2): how an invoice came to owe what
 * it owes. These are the rows its document view lists:
 * - **payments**, by their `PaymentFor` row;
 * - **credit notes**, by what each took off it;
 * - **journal entries**, by the line that names it; a line of an Exchange
 *   Rate Revaluation entry is `revaluation` (core-dev-2's r93 note, lead
 *   r141): what restating the invoice at a closing rate moved, in the
 *   company currency only;
 * - **loyalty points** redeemed on it.
 *
 * Also: the drafts that would settle it, still owed, whether those add up,
 * and days overdue.
 *
 * A read shape only, derived from stored rows. Nothing here posts, and
 * nothing is stored: lead r128 decided a credit note's amount is derived,
 * never stored.
 *
 * **What a credit note took off its original** isn't stored. The core
 * (`Invoice._applyReturnToOriginal`) applies min(the original's
 * outstanding, |the note's total|) and leaves the rest on the note as
 * owed back. A refund (a payment for the note) then brings the note's
 * |outstanding| down by its amount (`Payment`), and a journal line naming
 * the note does too. So:
 *
 *   applied = |note baseGrandTotal| − |note outstanding| − (what was paid
 *             or settled against the note)
 *
 * `owedTies` checks it on the original: its base grand total before any
 * loyalty points (the stored totals are after them), less every row here,
 * is its outstanding. core-dev-2 reads this derivation (lead
 * r128).
 *
 * **A foreign invoice** (#5) is settled by journal entries and credit
 * notes only. It lists the rows `foreignInvoicePosition` counts:
 * - a live credit note, for its whole total;
 * - each live journal line naming it, net.
 * Each row has its company amount and `foreignAmount`. `owedTies` is in
 * the invoice's currency, against `foreignOutstanding`. A waiting row
 * (a draft journal line or credit note) gives its `foreignAmount` the same
 * way, so it reads as the row it becomes once posted (lead r146). A draft
 * payment can't name a foreign invoice (`assertNotForeignInvoice`).
 */
import { Fyo } from 'fyo';
import {
  foreignInvoicePosition,
  isForeignCurrencyDoc,
} from 'models/baseModels/Invoice/foreignInvoice';
import { toCalendarDate } from 'utils/dates';
import { Units, ZERO, abs, formatUnits, parseUnits } from './decimal';
import { dateToISO, moneyToString } from './money';
import type {
  InvoiceSettlementsView,
  SettlementView,
  WaitingSettlementView,
} from './viewTypes';

type Row = Record<string, unknown>;

export type Settlement = SettlementView;
export type WaitingSettlement = WaitingSettlementView;

/**
 * A draft's newest open approval: a single one pending or approved, else
 * the batch (pending or approved, not superseded) holding it unposted.
 */
async function openApprovalOf(
  fyo: Fyo,
  schemaName: string,
  name: string
): Promise<WaitingSettlement['approval']> {
  const singles = (await fyo.db.getAllRaw('AgentApproval', {
    fields: ['name', 'status', 'created'],
    filters: {
      referenceType: schemaName,
      referenceName: name,
      status: ['in', ['pending', 'approved']],
    } as never,
    orderBy: 'created',
    order: 'desc',
  })) as Row[];
  const items = (await fyo.db.getAllRaw('AgentApprovalBatchItem', {
    fields: ['batch', 'consumedAt'],
    filters: { referenceType: schemaName, referenceName: name },
  })) as Row[];
  const batches: { id: string; status: string; created: string }[] = [];
  for (const i of items) {
    if (i.consumedAt) continue;
    const [b] = (await fyo.db.getAllRaw('AgentApprovalBatch', {
      fields: ['name', 'status', 'supersededBy', 'created'],
      filters: { name: String(i.batch) },
    })) as Row[];
    if (
      b &&
      !b.supersededBy &&
      ['pending', 'approved'].includes(String(b.status))
    )
      batches.push({
        id: String(b.name),
        status: String(b.status),
        created: String(b.created),
      });
  }
  const single = singles[0]
    ? {
        id: String(singles[0].name),
        kind: 'single' as const,
        status: String(singles[0].status),
        created: String(singles[0].created),
      }
    : null;
  const batch = batches.sort((a, b) => b.created.localeCompare(a.created))[0];
  const newest =
    single && batch
      ? single.created >= batch.created
        ? single
        : { ...batch, kind: 'batch' as const }
      : single ?? (batch ? { ...batch, kind: 'batch' as const } : null);
  return newest
    ? { id: newest.id, kind: newest.kind, status: newest.status }
    : null;
}

const u = (v: unknown): Units =>
  v === undefined || v === null || v === ''
    ? ZERO
    : parseUnits(String(v)) ?? ZERO;

const live = (r: Row) => Boolean(r.submitted) && !r.cancelled;
const draft = (r: Row) => !r.submitted && !r.cancelled;

/** Payments' rows naming `schemaName name`, with their payment. */
async function paymentRowsFor(fyo: Fyo, schemaName: string, name: string) {
  const rows = (await fyo.db.getAllRaw('PaymentFor', {
    fields: ['parent', 'amount'],
    filters: { referenceType: schemaName, referenceName: name },
  })) as Row[];
  const out: { payment: Row; amount: Units }[] = [];
  for (const r of rows) {
    const [payment] = (await fyo.db.getAllRaw('Payment', {
      fields: ['name', 'date', 'paymentMethod', 'submitted', 'cancelled'],
      filters: { name: String(r.parent) },
    })) as Row[];
    if (payment) out.push({ payment, amount: u(r.amount) });
  }
  return out;
}

/** Journal lines naming `schemaName name`, with their entry. */
async function journalRowsFor(fyo: Fyo, schemaName: string, name: string) {
  const rows = (await fyo.db.getAllRaw('JournalEntryAccount', {
    fields: ['parent', 'debit', 'credit', 'foreignDebit', 'foreignCredit'],
    filters: { referenceType: schemaName, referenceName: name },
  })) as Row[];
  const out: { entry: Row; line: Row }[] = [];
  for (const line of rows) {
    const [entry] = (await fyo.db.getAllRaw('JournalEntry', {
      fields: ['name', 'date', 'submitted', 'cancelled', 'entryType'],
      filters: { name: String(line.parent) },
    })) as Row[];
    if (entry) out.push({ entry, line });
  }
  return out;
}

/** What paying or settling `note` took off it (refunds, journal lines). */
async function settledAgainst(fyo: Fyo, schemaName: string, note: string) {
  let total = ZERO;
  for (const p of await paymentRowsFor(fyo, schemaName, note))
    if (live(p.payment)) total += abs(p.amount);
  for (const j of await journalRowsFor(fyo, schemaName, note))
    if (live(j.entry)) total += abs(u(j.line.credit) - u(j.line.debit));
  return total;
}

/**
 * What a posted credit note took off its original: see the module note.
 * Null for a note that isn't live.
 */
export async function appliedToOriginal(
  fyo: Fyo,
  schemaName: string,
  note: Row
): Promise<Units | null> {
  if (!live(note)) return null;
  const applied =
    abs(u(note.baseGrandTotal)) -
    abs(u(note.outstandingAmount)) -
    (await settledAgainst(fyo, schemaName, String(note.name)));
  return applied > ZERO ? applied : ZERO;
}

const byDate = <T extends { date: string | null; name: string | null }>(
  a: T,
  b: T
) =>
  (a.date ?? '').localeCompare(b.date ?? '') ||
  (a.name ?? '').localeCompare(b.name ?? '', undefined, { numeric: true });

function daysBetween(from: string, to: string): number {
  const d = (s: string) =>
    Date.UTC(+s.slice(0, 4), +s.slice(5, 7) - 1, +s.slice(8, 10));
  return Math.round((d(to) - d(from)) / 86_400_000);
}

/**
 * The document view's settlement fields for a sales or purchase invoice
 * (a credit note included).
 *
 * `asOf` (YYYY-MM-DD) dates `daysOverdue`. The default is today as the
 * core reads it (the local date; #57's clock in specs).
 */
export async function invoiceSettlements(
  fyo: Fyo,
  schemaName: string,
  name: string,
  options: { asOf?: string; loyaltyValue?: string | null } = {}
): Promise<InvoiceSettlementsView> {
  const [inv] = (await fyo.db.getAllRaw(schemaName, {
    fields: [
      'name',
      'date',
      'dueDate',
      'currency',
      'grandTotal',
      'baseGrandTotal',
      'outstandingAmount',
      'returnAgainst',
      'submitted',
      'cancelled',
    ],
    filters: { name },
  })) as Row[];
  const sales = schemaName === 'SalesInvoice';
  const foreign = isForeignCurrencyDoc(fyo, inv.currency);
  const isReturn = Boolean(inv.returnAgainst);
  const settlements: Settlement[] = [];
  const waitingPayments: WaitingSettlement[] = [];

  for (const p of await paymentRowsFor(fyo, schemaName, name)) {
    const row = {
      date: dateToISO(p.payment.date),
      schemaName: 'Payment',
      name: String(p.payment.name),
      method: (p.payment.paymentMethod as string) || null,
      amount: formatUnits(abs(p.amount)),
    };
    if (live(p.payment)) settlements.push({ ...row, kind: 'payment' });
    else if (draft(p.payment))
      waitingPayments.push({
        ...row,
        kind: 'payment',
        approval: await openApprovalOf(fyo, 'Payment', row.name),
      });
  }

  for (const j of await journalRowsFor(fyo, schemaName, name)) {
    // Net, as the core counts it: a sales invoice's credit − debit, a
    // purchase invoice's debit − credit (a credit note's, its absolute).
    const net = sales
      ? u(j.line.credit) - u(j.line.debit)
      : u(j.line.debit) - u(j.line.credit);
    const foreignNet = sales
      ? u(j.line.foreignCredit) - u(j.line.foreignDebit)
      : u(j.line.foreignDebit) - u(j.line.foreignCredit);
    const kind =
      j.entry.entryType === 'Exchange Rate Revaluation'
        ? ('revaluation' as const)
        : ('journal' as const);
    const row = {
      date: dateToISO(j.entry.date),
      schemaName: 'JournalEntry',
      name: String(j.entry.name),
      method: null,
      amount: formatUnits(isReturn ? abs(net) : net),
    };
    const inForeign = foreign
      ? { foreignAmount: formatUnits(isReturn ? abs(foreignNet) : foreignNet) }
      : {};
    if (live(j.entry)) settlements.push({ ...row, kind, ...inForeign });
    else if (draft(j.entry))
      waitingPayments.push({
        ...row,
        kind,
        ...inForeign,
        approval: await openApprovalOf(fyo, 'JournalEntry', row.name),
      });
  }

  if (!isReturn) {
    const notes = (await fyo.db.getAllRaw(schemaName, {
      fields: [
        'name',
        'date',
        'grandTotal',
        'baseGrandTotal',
        'outstandingAmount',
        'submitted',
        'cancelled',
      ],
      filters: { returnAgainst: name, submitted: true, cancelled: false },
    })) as Row[];
    for (const note of notes) {
      // A foreign invoice counts a note's whole total (foreignInvoicePosition).
      const amount = foreign
        ? abs(u(note.baseGrandTotal))
        : (await appliedToOriginal(fyo, schemaName, note)) ?? ZERO;
      settlements.push({
        date: dateToISO(note.date),
        kind: 'creditNote',
        schemaName,
        name: String(note.name),
        method: null,
        amount: formatUnits(amount),
        ...(foreign
          ? { foreignAmount: formatUnits(abs(u(note.grandTotal))) }
          : {}),
      });
    }
    // Lead r145: a draft credit note waits too, for its whole total: what
    // it takes off is decided when it posts (min(what is owed then, its
    // total), as above). On a foreign invoice, its whole total in the
    // invoice's currency too, as the posted row (lead r146).
    const drafts = (await fyo.db.getAllRaw(schemaName, {
      fields: ['name', 'date', 'grandTotal', 'baseGrandTotal'],
      filters: { returnAgainst: name, submitted: false, cancelled: false },
    })) as Row[];
    for (const note of drafts)
      waitingPayments.push({
        date: dateToISO(note.date),
        kind: 'creditNote',
        schemaName,
        name: String(note.name),
        method: null,
        amount: formatUnits(abs(u(note.baseGrandTotal))),
        ...(foreign
          ? { foreignAmount: formatUnits(abs(u(note.grandTotal))) }
          : {}),
        approval: await openApprovalOf(fyo, schemaName, String(note.name)),
      });
  }

  if (options.loyaltyValue && u(options.loyaltyValue) !== ZERO)
    settlements.push({
      date: dateToISO(inv.date),
      kind: 'loyalty',
      schemaName: null,
      name: null,
      method: null,
      amount: formatUnits(u(options.loyaltyValue)),
    });

  settlements.sort(byDate);
  waitingPayments.sort(byDate);

  const posted = live(inv);
  const owed = posted ? abs(u(inv.outstandingAmount)) : null;
  let owedTies: boolean | null = null;
  let appliedTo: { name: string; amount: string } | null = null;
  if (posted && foreign && !isReturn) {
    const position = await foreignInvoicePosition(fyo, schemaName, name);
    const left = settlements.reduce(
      (s, x) => s - u(x.foreignAmount),
      abs(u(inv.grandTotal))
    );
    owedTies = position ? left === u(moneyToString(position.foreign)) : null;
  } else if (posted) {
    // verifier-2 r105: a redemption already lowers the stored totals, so
    // the sum starts from the total before the points, and the loyalty row
    // (where they went) comes off it like any other.
    const points = settlements
      .filter((x) => x.kind === 'loyalty')
      .reduce((s, x) => s + u(x.amount), ZERO);
    let left = settlements.reduce(
      (s, x) => s - u(x.amount),
      abs(u(inv.baseGrandTotal)) + points
    );
    if (isReturn) {
      // A note: what it took off its original, then refunds, leave its
      // |outstanding| (owed back).
      const applied = (await appliedToOriginal(fyo, schemaName, inv)) ?? ZERO;
      appliedTo = {
        name: String(inv.returnAgainst),
        amount: formatUnits(applied),
      };
      left -= applied;
    }
    owedTies = left === owed;
  }

  // Ageing as list_overdue: by the due date, else the invoice date.
  let daysOverdue: number | null = null;
  if (posted && !isReturn && owed !== null && owed > ZERO) {
    const due = dateToISO(inv.dueDate) ?? dateToISO(inv.date);
    const asOf = options.asOf ?? toCalendarDate(new Date());
    if (due && asOf) {
      const days = daysBetween(due, asOf);
      daysOverdue = days > 0 ? days : null;
    }
  }

  return {
    settlements,
    waitingPayments,
    stillOwed: owed === null ? null : formatUnits(owed),
    owedTies,
    daysOverdue,
    ...(isReturn ? { appliedToOriginal: appliedTo } : {}),
  };
}
