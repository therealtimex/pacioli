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
import { Fyo } from 'fyo';
import { adjustingSummary } from './einvoiceApproval';
import { receivedNotBilledAccount } from 'models/inventory/receiptDiscount';
import { postingContent } from 'models/posting/postingContent';
import { Units, ZERO, formatUnits, parseUnits } from './decimal';
import { dateToISO } from './money';
import { paymentMoneyOf } from './paymentMoney';
import { refundsOf, tiedRefundOf } from './refunds';
import type {
  DocumentFacts,
  Overview,
  OverviewKind,
  OverviewType,
  PaymentMoney,
  PaymentSettleView,
  ReplacementView,
} from './viewTypes';

export type { DocumentFacts, Overview, OverviewKind, OverviewType };

export interface OverviewEntry {
  schemaName: string;
  /** The document's content as signed (a cancel's or confirm's `document`). */
  content: Record<string, unknown>;
  posted: boolean;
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
 *
 * Task ac1 (the bookkeeper's v0.4.38 check): goods sent back to a supplier
 * read as the value they post, below zero. Their grand total is the debit
 * note's, less a discount the return's own rows don't take (#221). Content
 * from before `posting` was signed keeps its grand total.
 *
 * Issue 404: with `received`, the account of goods received and not yet
 * billed, that value is what it takes off there: what the supplier credits. A
 * part of the goods' cost that the return posts to other accounts isn't.
 */
export function documentTotal(
  schemaName: string,
  content: Record<string, unknown>,
  received?: string | null
): Units | null {
  if (schemaName === 'Payment') return units(content.amount);
  if (schemaName === 'JournalEntry') {
    const rows = rowsOf(content.accounts);
    if (!rows.length) return null;
    return rows.reduce((s, r) => s + (units(r.debit) ?? ZERO), ZERO);
  }
  if (schemaName === 'StockMovement') return units(content.amount);
  // Issue 403: the VAT of a declaration, or what a later slip paid of it.
  if (isCustoms(schemaName)) {
    const rows = rowsOf(content.goods ?? (content.slip && [content.slip]));
    return rows.length
      ? rows.reduce((sum, r) => sum + (units(r.vat) ?? ZERO), ZERO)
      : null;
  }
  const back = sentBack(schemaName, content, received);
  return back ? -(back.credit ?? back.debits) : units(content.grandTotal);
}

/** A return to a supplier, as signed: its debits, and those on `received`. */
function sentBack(
  schemaName: string,
  content: Record<string, unknown>,
  received?: string | null
): { debits: Units; credit: Units | null } | null {
  const rows = rowsOf(content.posting);
  if (
    schemaName !== 'PurchaseReceipt' ||
    content.isReturn !== true ||
    !rows.length
  )
    return null;
  const sum = (of: Record<string, unknown>[], k: 'debit' | 'credit') =>
    of.reduce((s, r) => s + (units(r[k]) ?? ZERO), ZERO);
  const its = received ? rows.filter((r) => r.account === received) : [];
  const credit = sum(its, 'debit') - sum(its, 'credit');
  return { debits: sum(rows, 'debit'), credit: credit > ZERO ? credit : null };
}

/** `supplierCredit` where a return's total isn't all that it posts; else {}. */
function creditIn(
  schemaName: string,
  content: Record<string, unknown>,
  received?: string | null
): { supplierCredit?: true } {
  const back = sentBack(schemaName, content, received);
  return back && back.credit !== null && back.credit !== back.debits
    ? { supplierCredit: true }
    : {};
}

/**
 * Task ac1 (#245): what a payment writes off, from its content: null for
 * any other document, a payment without a direction, or a figure that can't
 * be read; zero when it writes nothing off.
 */
function writtenOffOf(
  schemaName: string,
  content: Record<string, unknown>
): Units | null {
  if (schemaName !== 'Payment') return null;
  if (content.paymentType !== 'Receive' && content.paymentType !== 'Pay')
    return null;
  return units(content.writeoff || '0');
}

/** `payment` for one payment with a write-off, from its content; else {}. */
function paymentMoneyIn(
  schemaName: string,
  content: Record<string, unknown>
): { payment?: PaymentMoney } {
  const payment =
    schemaName === 'Payment'
      ? paymentMoneyOf({
          paymentType: content.paymentType,
          amount: text(content.amount),
          writeoff: text(content.writeoff),
        })
      : null;
  return payment ? { payment } : {};
}

/**
 * The parties a document names: its party, or a journal entry's rows'.
 * Task ls1 (#148): the approvals search reads them from the signed
 * snapshots too.
 */
export function partiesOf(content: Record<string, unknown>): string[] {
  const party = text(content.party);
  if (party) return [party];
  return rowsOf(content.accounts)
    .map((r) => text(r.party))
    .filter((p): p is string => p !== null);
}

const isCustoms = (schemaName: string) =>
  ['CustomsDeclaration', 'CustomsBooking', 'CustomsSlip'].includes(schemaName);

function singleKind(schemaName: string, action: string): OverviewKind {
  if (action === 'cancel') return 'cancel';
  if (schemaName === 'Budget') return 'budget';
  if (isCustoms(schemaName)) return 'customs';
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
    /** Issue 404: see documentTotal. */
    received?: string | null;
    action?: string;
    batch?: boolean;
    till?: {
      currency: string;
      sales: { total: string };
      returns: { total: string };
    } | null;
  }
): Overview {
  const types: (OverviewType & {
    sum: Units | null;
    key: string;
    /** Task ac1: written off, summed; null once one can't be read. */
    off: Units | null;
  })[] = [];
  const parties: string[] = [];
  let from: string | null = null;
  let to: string | null = null;
  let postedCount = 0;
  let einvoices = 0;
  // #114 6a (agent r188): each credit note's adjusting e-invoice, in one line.
  const adjusts: string[] = [];
  for (const e of entries) {
    const c = e.content;
    if (e.posted) postedCount++;
    if (c.einvoice) einvoices++;
    const line = adjustingSummary(c.einvoice, c.grandTotal, c.currency);
    if (line) adjusts.push(line);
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
        off: ZERO,
      };
      types.push(t);
    }
    t.count++;
    const total = documentTotal(e.schemaName, c, options.received);
    t.sum = t.sum === null || total === null ? null : t.sum + total;
    const off = writtenOffOf(e.schemaName, c);
    t.off = t.off === null || off === null ? null : t.off + off;
  }
  const moneyOf = (t: typeof types[number]): { payment?: PaymentMoney } => {
    const payment =
      t.off !== null && t.sum !== null
        ? paymentMoneyOf({
            paymentType: t.paymentType,
            amount: formatUnits(t.sum),
            writeoff: formatUnits(t.off),
          })
        : null;
    return payment ? { payment } : {};
  };

  let total: Overview['total'] = null;
  let payment: { payment?: PaymentMoney } = {};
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
    if (one) {
      total = {
        amount: formatUnits(types.reduce((s, x) => s + (x.sum ?? ZERO), ZERO)),
        currency: first.currency,
      };
      // Payments of one direction and currency are one type.
      payment = moneyOf(first);
    }
  }

  return {
    kind: options.batch
      ? options.till
        ? 'tillSession'
        : 'batch'
      : singleKind(entries[0]?.schemaName ?? '', options.action ?? 'submit'),
    documents: entries.length,
    postedCount,
    byType: types.map((x) => {
      const { key: _key, sum, off: _off, ...t } = x;
      return {
        ...t,
        total: sum === null ? null : formatUnits(sum),
        ...moneyOf(x),
      };
    }),
    total,
    ...payment,
    ...(entries.length === 1
      ? creditIn(entries[0].schemaName, entries[0].content, options.received)
      : {}),
    parties: {
      first: parties[0] ?? null,
      more: Math.max(0, parties.length - 1),
    },
    dateRange: { from, to },
    ...(einvoices
      ? {
          einvoice: {
            documents: einvoices,
            ...(adjusts.length ? { adjusts } : {}),
          },
        }
      : {}),
  };
}

/* ------------------------------------------------------------------ */
/* #70 B: the review, per document                                     */
/* ------------------------------------------------------------------ */

/** What the review lists per document, from its content as signed. */
export function documentFacts(
  schemaName: string,
  content: Record<string, unknown>,
  companyCurrency: string,
  received?: string | null
): DocumentFacts {
  const total = documentTotal(schemaName, content, received);
  return {
    isReturn: content.isReturn === true,
    date: text(content.date),
    party: partiesOf(content)[0] ?? null,
    total: total === null ? null : formatUnits(total),
    currency:
      schemaName === 'JournalEntry' || STOCK.includes(schemaName)
        ? companyCurrency
        : text(content.currency) ?? companyCurrency,
    ...paymentMoneyIn(schemaName, content),
    ...creditIn(schemaName, content, received),
  };
}

const INVOICES = ['SalesInvoice', 'PurchaseInvoice'];

/**
 * A payment's invoices, as its signed `for` rows name them, with what each
 * owes now, read live (null while the invoice is a draft, or when it's
 * gone or cancelled), and after this payment.
 *
 * - **Not posted yet:** after = now − this payment, never below 0; what it
 *   pays beyond that is `overpayment`.
 * - **Posted** (verifier-2 r103): the invoice's outstanding already counts
 *   it, so after = now, and it isn't taken off a second time.
 *   `paymentPosted` says which, read from the payment itself (posted and
 *   not cancelled), not from the approval.
 *
 * A payment settles invoices in the company currency only: a foreign
 * invoice is settled by a journal entry (#5).
 */
export async function paymentSettles(
  fyo: Fyo,
  content: Record<string, unknown>,
  payment: string
): Promise<PaymentSettleView[]> {
  const [pay] = (await fyo.db.getAllRaw('Payment', {
    fields: ['submitted', 'cancelled'],
    filters: { name: payment },
  })) as Record<string, unknown>[];
  const paymentPosted = Boolean(pay?.submitted) && !pay?.cancelled;
  return settleRows(
    fyo,
    rowsOf(content.for).map((row) => ({
      schemaName: text(row.referenceType),
      name: text(row.referenceName),
      amount: units(row.amount) ?? ZERO,
    })),
    paymentPosted,
    { schemaName: 'Payment', name: payment }
  );
}

/**
 * Issue 317: the same for a journal entry's lines on a credit or debit note,
 * which tie a refund to it or are the refund. [] for every other entry.
 */
export async function entryRefunds(
  fyo: Fyo,
  content: Record<string, unknown>,
  entry: string
): Promise<PaymentSettleView[]> {
  const takes: Parameters<typeof settleRows>[1] = [];
  for (const line of rowsOf(content.accounts)) {
    const schemaName = text(line.referenceType);
    const name = text(line.referenceName);
    if (!schemaName || !name || !INVOICES.includes(schemaName)) continue;
    if (!(await fyo.getValue(schemaName, name, 'returnAgainst'))) continue;
    const net = (units(line.debit) ?? ZERO) - (units(line.credit) ?? ZERO);
    takes.push({ schemaName, name, amount: net < ZERO ? -net : net });
  }
  if (!takes.length) return [];
  const [doc] = (await fyo.db.getAllRaw('JournalEntry', {
    fields: ['submitted', 'cancelled'],
    filters: { name: entry },
  })) as Record<string, unknown>[];
  const rows = await settleRows(
    fyo,
    takes,
    Boolean(doc?.submitted) && !doc?.cancelled,
    { schemaName: 'JournalEntry', name: entry }
  );
  return (await tiedRefundOf(fyo, entry))
    ? rows.map((r) => ({ ...r, ties: true as const }))
    : rows;
}

async function settleRows(
  fyo: Fyo,
  takes: { schemaName: string | null; name: string | null; amount: Units }[],
  paymentPosted: boolean,
  self: { schemaName: string; name: string }
): Promise<PaymentSettleView[]> {
  const out: PaymentSettleView[] = [];
  for (const { schemaName, name, amount: thisPayment } of takes) {
    if (!schemaName || !name || !INVOICES.includes(schemaName)) continue;
    const [inv] = (await fyo.db.getAllRaw(schemaName, {
      fields: [
        'party',
        'date',
        'grandTotal',
        'currency',
        'outstandingAmount',
        'submitted',
        'cancelled',
        'returnAgainst',
      ],
      filters: { name },
    })) as Record<string, unknown>[];
    const live = inv && Boolean(inv.submitted) && !inv.cancelled;
    // Issue 317: what a note owes is stored below zero, as it is owed back.
    // Read as an invoice's, a refund of all of it seemed to pay it twice.
    const isReturn = Boolean(inv?.returnAgainst);
    const stored = live ? units(inv.outstandingAmount) ?? ZERO : null;
    const now = stored !== null && isReturn ? -stored : stored;
    out.push({
      schemaName,
      name,
      party: inv ? text(inv.party) : null,
      date: inv ? dateToISO(inv.date) : null,
      grandTotal:
        inv && units(inv.grandTotal) !== null
          ? formatUnits(units(inv.grandTotal)!)
          : null,
      currency: (inv && text(inv.currency)) || companyCurrencyOf(fyo),
      status: !inv
        ? null
        : inv.cancelled
        ? 'Cancelled'
        : inv.submitted
        ? 'Submitted'
        : 'Draft',
      paymentPosted,
      outstandingNow: now === null ? null : formatUnits(now),
      thisPayment: formatUnits(thisPayment),
      outstandingAfter:
        now === null
          ? null
          : paymentPosted
          ? formatUnits(now)
          : formatUnits(now > thisPayment ? now - thisPayment : ZERO),
      overpayment:
        now !== null && !paymentPosted && thisPayment > now
          ? formatUnits(thisPayment - now)
          : null,
      ...(isReturn
        ? {
            isReturn: true as const,
            refundedBefore: await refundsOf(fyo, schemaName, name, self),
          }
        : {}),
    });
  }
  return out;
}

/** The document a cancel's agent names as its replacement, read live. */
export async function replacementFacts(
  fyo: Fyo,
  ref: { schemaName: string; name: string } | null
): Promise<ReplacementView | null> {
  if (!ref) return null;
  const [row] = (await fyo.db.getAllRaw(ref.schemaName, {
    fields: ['submitted', 'cancelled'],
    filters: { name: ref.name },
  })) as Record<string, unknown>[];
  if (!row) return { ...ref, status: null, ...EMPTY_FACTS(fyo) };
  const doc = await fyo.doc.getDoc(ref.schemaName, ref.name, {
    skipDocumentCache: true,
  });
  return {
    ...ref,
    status: row.cancelled ? 'Cancelled' : row.submitted ? 'Submitted' : 'Draft',
    ...documentFacts(
      ref.schemaName,
      postingContent(doc) as Record<string, unknown>,
      companyCurrencyOf(fyo),
      receivedNotBilledAccount(fyo)
    ),
  };
}

const EMPTY_FACTS = (fyo: Fyo): DocumentFacts => ({
  isReturn: false,
  date: null,
  party: null,
  total: null,
  currency: companyCurrencyOf(fyo),
});

const companyCurrencyOf = (fyo: Fyo) =>
  (fyo.singles.SystemSettings?.currency as string | undefined) ?? '';
