/**
 * #70 (lead r127/r128; Product/UX S2-1, S2-3): what an approval or a batch
 * is about, in one shape for the approvals inbox. It gives the kind, the
 * total and its currency, the parties, the dates, and how many of the
 * documents posted.
 *
 * Read from the signed snapshots (what the approver approves), never the
 * live drafts. It is a read shape only: nothing here is hashed or signed.
 * It takes plain content, so approvals.ts and batches.ts can both call it.
 */
import { Units, ZERO, formatUnits, parseUnits } from './decimal';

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

export interface OverviewEntry {
  schemaName: string;
  /** The document's content as signed (a cancel's or confirm's `document`). */
  content: Record<string, unknown>;
  posted: boolean;
}

export interface OverviewType {
  schemaName: string;
  isReturn: boolean;
  /** A payment's Receive or Pay; null for every other type. */
  paymentType: string | null;
  count: number;
  total: string | null;
  currency: string;
}

export interface Overview {
  kind: OverviewKind;
  documents: number;
  postedCount: number;
  byType: OverviewType[];
  /**
   * The documents' total when they're of one type, one direction and one
   * currency. A till session's is its net takings. Null otherwise: an
   * invoice and the payment of it never add up into one figure.
   */
  total: { amount: string; currency: string } | null;
  parties: { first: string | null; more: number };
  dateRange: { from: string | null; to: string | null };
}

const STOCK = ['Shipment', 'PurchaseReceipt', 'StockMovement'];

const units = (v: unknown): Units | null =>
  v === undefined || v === null || v === '' ? null : parseUnits(String(v));

const text = (v: unknown) => (typeof v === 'string' && v !== '' ? v : null);

const rowsOf = (v: unknown) =>
  Array.isArray(v) ? (v as Record<string, unknown>[]) : [];

/**
 * A document's total as the approver reads it. That is an invoice's or a
 * stock transfer's grand total (negative for a credit note or a return), a
 * payment's amount, a journal entry's total debit, a stock movement's
 * amount, or an order's grand total. Null when its content has none.
 */
export function documentTotal(
  schemaName: string,
  content: Record<string, unknown>
): Units | null {
  if (schemaName === 'Payment') return units(content.amount);
  if (schemaName === 'JournalEntry') {
    const rows = rowsOf(content.accounts);
    if (!rows.length) return null;
    return rows.reduce((s, r) => s + (units(r.debit) ?? ZERO), ZERO);
  }
  if (schemaName === 'StockMovement') return units(content.amount);
  return units(content.grandTotal);
}

/** The parties a document names: its party, or a journal entry's rows'. */
function partiesOf(content: Record<string, unknown>): string[] {
  const party = text(content.party);
  if (party) return [party];
  return rowsOf(content.accounts)
    .map((r) => text(r.party))
    .filter((p): p is string => p !== null);
}

function singleKind(schemaName: string, action: string): OverviewKind {
  if (action === 'cancel') return 'cancel';
  if (action === 'confirm') return 'orderConfirm';
  if (schemaName === 'SalesInvoice') return 'invoice';
  if (schemaName === 'PurchaseInvoice') return 'bill';
  if (schemaName === 'Payment') return 'payment';
  if (schemaName === 'JournalEntry') return 'journal';
  if (STOCK.includes(schemaName)) return 'stock';
  return 'document';
}

/**
 * The overview of a request's documents, in posting order.
 *
 * - A single approval passes `{ action }`.
 * - A batch passes `{ batch: true }`.
 * - A till session's batch also passes `till`, its section's sales and
 *   returns totals (returns as a positive figure, as the section gives them).
 */
export function overviewOf(
  entries: OverviewEntry[],
  options: {
    companyCurrency: string;
    action?: string;
    batch?: boolean;
    till?: {
      currency: string;
      sales: { total: string };
      returns: { total: string };
    } | null;
  }
): Overview {
  const types: (OverviewType & { sum: Units | null; key: string })[] = [];
  const parties: string[] = [];
  let from: string | null = null;
  let to: string | null = null;
  let postedCount = 0;
  for (const e of entries) {
    const c = e.content;
    if (e.posted) postedCount++;
    const date = text(c.date);
    if (date) {
      if (!from || date < from) from = date;
      if (!to || date > to) to = date;
    }
    for (const p of partiesOf(c)) if (!parties.includes(p)) parties.push(p);
    const currency =
      e.schemaName === 'JournalEntry' || STOCK.includes(e.schemaName)
        ? options.companyCurrency
        : text(c.currency) ?? options.companyCurrency;
    const isReturn = c.isReturn === true;
    const paymentType = e.schemaName === 'Payment' ? text(c.paymentType) : null;
    const key = [e.schemaName, isReturn, paymentType, currency].join('\u0000');
    let t = types.find((x) => x.key === key);
    if (!t) {
      t = {
        key,
        schemaName: e.schemaName,
        isReturn,
        paymentType,
        count: 0,
        total: null,
        currency,
        sum: ZERO,
      };
      types.push(t);
    }
    t.count++;
    const total = documentTotal(e.schemaName, c);
    t.sum = t.sum === null || total === null ? null : t.sum + total;
  }

  let total: Overview['total'] = null;
  if (options.till) {
    const net =
      (units(options.till.sales.total) ?? ZERO) -
      (units(options.till.returns.total) ?? ZERO);
    total = { amount: formatUnits(net), currency: options.till.currency };
  } else if (types.length) {
    // One type, credit notes netted in (their totals are negative), one
    // payment direction, one currency, and every total known.
    const first = types[0];
    const one = types.every(
      (x) =>
        x.schemaName === first.schemaName &&
        x.paymentType === first.paymentType &&
        x.currency === first.currency &&
        x.sum !== null
    );
    if (one)
      total = {
        amount: formatUnits(types.reduce((s, x) => s + (x.sum ?? ZERO), ZERO)),
        currency: first.currency,
      };
  }

  return {
    kind: options.batch
      ? options.till
        ? 'tillSession'
        : 'batch'
      : singleKind(entries[0]?.schemaName ?? '', options.action ?? 'submit'),
    documents: entries.length,
    postedCount,
    byType: types.map(({ key: _key, sum, ...t }) => ({
      ...t,
      total: sum === null ? null : formatUnits(sum),
    })),
    total,
    parties: {
      first: parties[0] ?? null,
      more: Math.max(0, parties.length - 1),
    },
    dateRange: { from, to },
  };
}
