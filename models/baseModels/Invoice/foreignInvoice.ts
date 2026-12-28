/**
 * Pacioli (issue #5): sales and purchase invoices in a currency other than
 * the company's.
 *
 * An invoice is in its party's currency (`Party.currency`, upstream's
 * `currency` formula). When that differs from the company currency:
 *
 * - **The rate is the caller's.** `exchangeRate` (company currency per unit)
 *   must be set and positive (`FOREIGN_RATE_REQUIRED`); Pacioli never looks
 *   one up (upstream's formula fetched one online; that is gone).
 * - **Amounts are in the invoice currency,** rounded to its minor unit like
 *   any invoice (USD cents, JPY yen).
 * - **The ledger is in the company currency,** each row rounded on its own:
 *   every line, tax row and discount is `round(amount × rate)` to the
 *   company currency's minor unit, and the receivable (payable) is their sum,
 *   which is `baseGrandTotal`. So the posting balances with no round-off row
 *   and `baseGrandTotal` is exactly what the party's account holds.
 *   `outstandingAmount` stays in the company currency, as upstream.
 * - **Settlement is a journal entry** (journalReference.ts): a line on the
 *   invoice's receivable or payable account that names the invoice carries
 *   the amount in the invoice currency and the payment's rate. It takes from
 *   the invoice's position (`foreignInvoicePosition`: what is still owed in
 *   both currencies) at the invoice's own book value, the remaining company
 *   amount when it settles the rest; the difference from the payment's rate
 *   goes to the exchange gain or loss account on a generated line
 *   (foreignCurrency.ts applyForeignCurrency). A Payment document records no
 *   foreign amount, so it cannot settle a foreign invoice
 *   (`FOREIGN_INVOICE_PAYMENT`).
 * - **A credit note (return)** is at the invoice's rate and in its currency
 *   (`FOREIGN_RETURN_RATE`), and only while nothing has settled the invoice
 *   (`FOREIGN_RETURN_AFTER_SETTLEMENT`): returning what a settlement left
 *   would leave a rounding residue in the company currency with nothing
 *   owed in the invoice currency. Settle the rest after the credit note.
 * - **The return that brings back the last goods** of an account takes what
 *   rounding left there, beside its own rows (issue 295, foreignRest.ts).
 * - Loyalty points on a foreign invoice are refused (`FOREIGN_LOYALTY`), and
 *   so is a price list (`FOREIGN_PRICE_LIST`): a list has no currency, its
 *   rates are in the company currency, and Pacioli never converts a rate.
 * - A line in another unit (#17) is stored in the stock unit; its amount is
 *   in the invoice currency like any line's, so it posts round(amount ×
 *   rate) too.
 */
import type { Fyo } from 'fyo';
import type { Doc } from 'fyo/model/doc';
import { ValidationError } from 'fyo/utils/errors';
import { calendarDateString } from 'models/posting/postingContent';
import { ModelNameEnum } from 'models/types';
import type { Money } from 'pesa';
import { getCurrencyMinorUnit, roundHalfAwayFromZero } from 'utils/currency';
import { atStoredRate, divisorOf, rateString, toBooks } from './bookRate';
import {
  CountedOldPayments,
  countOldPayments,
  leftBesideOldPayments,
  oldForeignPayments,
} from './oldForeignPayments';

export class ForeignInvoiceError extends ValidationError {
  code: string;
  constructor(code: string, message: string) {
    super(message);
    this.code = code;
    this.name = 'ForeignInvoiceError';
  }
}

const companyCurrencyOf = (fyo: Fyo) =>
  (fyo.singles.SystemSettings?.currency as string) || '';

const decimalsOf = (currency: string) =>
  getCurrencyMinorUnit(currency)?.decimals ?? 2;

/** True for an invoice whose currency is set and is not the company's. */
export function isForeignCurrencyDoc(fyo: Fyo, currency: unknown): boolean {
  const company = companyCurrencyOf(fyo);
  return Boolean(currency) && Boolean(company) && currency !== company;
}

interface InvoiceLike extends Doc {
  currency?: string;
  exchangeRate?: number;
  baseGrandTotal?: Money;
  /** Issue 295: a posted return's, as it posted; empty on a draft. */
  foreignRest?: string | null;
  /** A draft's, worked out from the returns before it (foreignRest.ts). */
  _foreignRest?: ForeignRest | null;
  keepsStoredAmounts?: boolean;
  items?: Doc[];
  taxes?: Doc[];
  getPostedLineAmounts(): { lines: Money[]; discount: Money };
}

/**
 * A foreign invoice's posted company-currency amounts: each line, tax row
 * and the discount at `round(amount × rate)`, and the total the receivable
 * (payable) takes. Signed like the document's amounts (a return's are
 * negative).
 *
 * Issue 276: at the bank's printed rate (bookRate.ts), unless the document
 * was saved with the total the stored rate gave before; it keeps that one.
 * When both ways give the same total, the document doesn't say which one
 * posted it: a line of an invoice posted before may then read one minor unit
 * off its ledger row, and another line the other way. The total is right.
 */
export function foreignBaseAmounts(doc: InvoiceLike): BaseAmounts {
  const amounts = baseAmountsBy(doc, toBooks);
  // Issue 295: only a document at the printed rate takes any.
  const rest = foreignRestTaken(doc);
  if (rest) return withRest(amounts, rest);
  return postedAtPrintedRate(doc, amounts)
    ? amounts
    : baseAmountsBy(doc, atStoredRate);
}

/**
 * Whether the document's rows are at the bank's printed rate, and not at the
 * stored one (issue 276): its saved total tells, where the two differ.
 */
export function postedAtPrintedRate(
  doc: InvoiceLike,
  amounts = baseAmountsBy(doc, toBooks)
): boolean {
  const saved = doc.baseGrandTotal;
  return (
    !!foreignRestTaken(doc) ||
    !saved ||
    saved.eq(amounts.total) ||
    !divisorOf(doc.exchangeRate) ||
    !saved.eq(baseAmountsBy(doc, atStoredRate).total)
  );
}

/** Its rows at the stored rate, as before issue 276. */
export const amountsAtStoredRate = (doc: InvoiceLike): BaseAmounts =>
  baseAmountsBy(doc, atStoredRate);

interface BaseAmounts {
  lines: Money[];
  taxes: Money[];
  discount: Money;
  total: Money;
}

/**
 * Issue 295: what a return takes beside its rows at the rate, by row, in the
 * company's currency and signed as the document's amounts.
 */
export interface ForeignRest {
  lines: Record<number, Money>;
  taxes: Record<number, Money>;
  discount?: Money;
}

export function hasForeignRest(rest: ForeignRest): boolean {
  return [
    ...Object.values(rest.lines),
    ...Object.values(rest.taxes),
    ...(rest.discount ? [rest.discount] : []),
  ].some((m) => !m.isZero());
}

/** A posted document's stored one, or a draft's as worked out; or null. */
export function foreignRestTaken(doc: InvoiceLike): ForeignRest | null {
  return doc.keepsStoredAmounts
    ? readForeignRest(doc.fyo, doc.foreignRest)
    : doc._foreignRest ?? null;
}

/** The stored text: plain decimals by row, in the order of the rows. */
export function foreignRestText(fyo: Fyo, rest: ForeignRest | null) {
  if (!rest) return null;
  const decimals = decimalsOf(companyCurrencyOf(fyo));
  const byRow = (rows: Record<number, Money>) =>
    Object.fromEntries(
      Object.entries(rows)
        .filter(([, m]) => !m.isZero())
        .map(([i, m]) => [i, m.round(decimals)])
    );
  return JSON.stringify({
    lines: byRow(rest.lines),
    taxes: byRow(rest.taxes),
    ...(rest.discount && !rest.discount.isZero()
      ? { discount: rest.discount.round(decimals) }
      : {}),
  });
}

/**
 * What a document took, as its approval signs it: by row, and the most that
 * any row, any account or the total differs by. Null when it took nothing.
 */
export function foreignRestContent(doc: InvoiceLike) {
  const rest = foreignRestTaken(doc);
  const text = foreignRestText(doc.fyo, rest);
  if (!rest || !text) return null;
  const rows: [unknown, Money | undefined][] = [
    ...(doc.items ?? []).map((r, i): [unknown, Money | undefined] => [
      r.account,
      rest.lines[i],
    ]),
    ...(doc.taxes ?? []).map((r, i): [unknown, Money | undefined] => [
      r.account,
      rest.taxes[i],
    ]),
    [doc.discountAccount, rest.discount?.neg()],
  ];
  const zero = doc.fyo.pesa(0);
  const byAccount = new Map<unknown, Money>();
  let largest = zero;
  let total = zero;
  const see = (m: Money) => {
    if (m.abs().gt(largest)) largest = m.abs();
  };
  for (const [account, amount] of rows) {
    if (!amount) continue;
    // By itself too: opposite cents on one account come to nothing there.
    see(amount);
    byAccount.set(account, (byAccount.get(account) ?? zero).add(amount));
    total = total.add(amount);
  }
  for (const amount of [...byAccount.values(), total]) see(amount);
  return {
    largest: largest.round(decimalsOf(companyCurrencyOf(doc.fyo))),
    ...(JSON.parse(text) as {
      lines: Record<string, string>;
      taxes: Record<string, string>;
      discount?: string;
    }),
  };
}

/** From the stored text, or from what an approval signed. */
export function readForeignRest(fyo: Fyo, text: unknown): ForeignRest | null {
  if (typeof text !== 'string' || !text) return null;
  const { lines, taxes, discount } = JSON.parse(text) as {
    lines?: Record<string, string>;
    taxes?: Record<string, string>;
    discount?: string;
  };
  const byRow = (rows: Record<string, string> = {}) =>
    Object.fromEntries(Object.entries(rows).map(([i, m]) => [i, fyo.pesa(m)]));
  return {
    lines: byRow(lines),
    taxes: byRow(taxes),
    ...(discount ? { discount: fyo.pesa(discount) } : {}),
  };
}

function withRest(amounts: BaseAmounts, rest: ForeignRest): BaseAmounts {
  const add = (rows: Money[], more: Record<number, Money>) =>
    rows.map((m, i) => (more[i] ? m.add(more[i]) : m));
  const lines = add(amounts.lines, rest.lines);
  const taxes = add(amounts.taxes, rest.taxes);
  const discount = rest.discount
    ? amounts.discount.add(rest.discount)
    : amounts.discount;
  return { lines, taxes, discount, total: totalOf(lines, taxes, discount) };
}

const totalOf = (lines: Money[], taxes: Money[], discount: Money) =>
  [...lines, ...taxes]
    .reduce((a, b) => a.add(b), discount.mul(0))
    .sub(discount);

function baseAmountsBy(doc: InvoiceLike, way: typeof toBooks): BaseAmounts {
  const fyo = doc.fyo;
  const decimals = decimalsOf(companyCurrencyOf(fyo));
  const base = (m: Money | undefined) =>
    way(m ?? fyo.pesa(0), doc.exchangeRate, decimals);
  const posted = doc.getPostedLineAmounts();
  const lines = posted.lines.map(base);
  const taxes = (doc.taxes ?? []).map((t) => base(t.amount as Money));
  const discount = base(posted.discount);
  return { lines, taxes, discount, total: totalOf(lines, taxes, discount) };
}

/** Throws unless a foreign invoice follows the rules above. */
export async function validateForeignInvoice(doc: InvoiceLike) {
  const fyo = doc.fyo;
  if (!isForeignCurrencyDoc(fyo, doc.currency)) {
    return;
  }

  const label = `${doc.schemaName} ${doc.name ?? '(new)'}`;
  if (!(Number(doc.exchangeRate ?? 0) > 0)) {
    throw new ForeignInvoiceError(
      'FOREIGN_RATE_REQUIRED',
      `${label} is in ${String(doc.currency)}: give exchangeRate, the ` +
        `${companyCurrencyOf(fyo)} amount of one ${String(doc.currency)} ` +
        `(Pacioli never picks a rate).`
    );
  }

  // #5 with #14: a price list's rates are in the company currency.
  if (doc.priceList) {
    throw new ForeignInvoiceError(
      'FOREIGN_PRICE_LIST',
      `${label} is in ${String(doc.currency)}; price list ` +
        `${String(doc.priceList)} has rates in ${companyCurrencyOf(fyo)}. ` +
        `State each line's rate in ${String(doc.currency)} (Pacioli never ` +
        `converts a rate).`
    );
  }

  if (doc.redeemLoyaltyPoints) {
    throw new ForeignInvoiceError(
      'FOREIGN_LOYALTY',
      `${label} is in ${String(doc.currency)}; loyalty points are in ` +
        `${companyCurrencyOf(fyo)} and cannot be redeemed on it.`
    );
  }

  const against = doc.returnAgainst as string | undefined;
  if (!against) {
    return;
  }

  const [original] = (await fyo.db.getAllRaw(doc.schemaName, {
    fields: ['currency', 'exchangeRate'],
    filters: { name: against },
  })) as { currency?: string; exchangeRate?: number }[];
  if (
    !original ||
    original.currency !== doc.currency ||
    Number(original.exchangeRate) !== Number(doc.exchangeRate)
  ) {
    throw new ForeignInvoiceError(
      'FOREIGN_RETURN_RATE',
      `${label} returns ${against}, which is in ` +
        `${String(original?.currency)} at ${String(
          original?.exchangeRate
        )}; a credit note is in the invoice's currency at its rate.`
    );
  }

  // Checked on the draft and at submit, not again on a posted note (cancel).
  if (await isStoredSubmitted(doc)) {
    return;
  }

  // A settlement or a year-end revaluation of the invoice (both journal
  // lines that name it): its book value is no longer the invoice's own.
  const settled = await settlementsOf(fyo, doc.schemaName, against);
  if (settled.length) {
    throw new ForeignInvoiceError(
      'FOREIGN_RETURN_AFTER_SETTLEMENT',
      `${label} returns ${against}, which ${[
        ...new Set(settled.map((s) => s.parent)),
      ].join(', ')} already settled in part or revalued. A credit note on ` +
        `a foreign invoice is possible only before any settlement or ` +
        `revaluation; settle the rest instead.`
    );
  }

  // Issue 432: one that Frappe Books recorded has settled it too.
  const old = await leftBesideOldPayments(
    fyo,
    doc.schemaName,
    against,
    await foreignInvoicePosition(fyo, doc.schemaName, against)
  );
  if (old) {
    throw new ForeignInvoiceError(
      'FOREIGN_RETURN_AFTER_SETTLEMENT',
      `${label} returns ${against}, on which Frappe Books recorded a ` +
        `payment (${old.payments.join(', ')}). A credit note on a foreign ` +
        `invoice is possible only before any payment. ${
          old.foreign.isZero()
            ? 'Ask the accountant how to record the return.'
            : 'Settle the rest instead, or ask the accountant how to record ' +
              'the return.'
        }`
    );
  }
}

async function isStoredSubmitted(doc: Doc): Promise<boolean> {
  if (!doc.name) {
    return false;
  }
  const [row] = (await doc.fyo.db.getAllRaw(doc.schemaName, {
    fields: ['submitted'],
    filters: { name: doc.name },
  })) as { submitted?: unknown }[];
  return Boolean(row?.submitted);
}

/** Refuses a Payment that names a foreign-currency invoice. */
export async function assertNotForeignInvoice(
  fyo: Fyo,
  schemaName: string,
  name: string,
  payment: string
) {
  const currency = await fyo.getValue(schemaName, name, 'currency');
  if (!isForeignCurrencyDoc(fyo, currency)) {
    return;
  }

  throw new ForeignInvoiceError(
    'FOREIGN_INVOICE_PAYMENT',
    `${payment} pays ${name}, which is in ${String(currency)}. A payment ` +
      `records no ${String(currency)} amount, so a foreign invoice is ` +
      `settled by a journal entry with the amount in ${String(
        currency
      )} and the payment's rate (create_draft_payment does this).`
  );
}

interface SettlementRow {
  parent: string;
  /** The journal entry's date, YYYY-MM-DD. */
  date: string;
  debit: Money;
  credit: Money;
  foreignDebit: Money;
  foreignCredit: Money;
}

/**
 * Live (submitted, not cancelled) journal lines that name the invoice: its
 * settlements and its year-end revaluations; with `asOf`, those dated on or
 * before it.
 */
async function settlementsOf(
  fyo: Fyo,
  schemaName: string,
  name: string,
  except?: string,
  asOf?: string
): Promise<SettlementRow[]> {
  const rows = (await fyo.db.getAllRaw(ModelNameEnum.JournalEntryAccount, {
    fields: ['parent', 'debit', 'credit', 'foreignDebit', 'foreignCredit'],
    filters: { referenceType: schemaName, referenceName: name },
  })) as Record<string, unknown>[];
  if (!rows.length) {
    return [];
  }

  const parents = [...new Set(rows.map((r) => String(r.parent)))];
  const live = new Map(
    (
      (await fyo.db.getAllRaw(ModelNameEnum.JournalEntry, {
        fields: ['name', 'date'],
        filters: {
          name: ['in', parents],
          submitted: true,
          cancelled: false,
        } as never,
      })) as { name: string; date: unknown }[]
    ).map((r) => [r.name, calendarDateString(r.date) ?? ''])
  );
  const m = (v: unknown) =>
    fyo.pesa(v === null || v === undefined || v === '' ? 0 : String(v));
  return rows
    .filter(
      (r) =>
        live.has(String(r.parent)) &&
        String(r.parent) !== except &&
        (!asOf || live.get(String(r.parent))! <= asOf)
    )
    .map((r) => ({
      parent: String(r.parent),
      date: live.get(String(r.parent))!,
      debit: m(r.debit),
      credit: m(r.credit),
      foreignDebit: m(r.foreignDebit),
      foreignCredit: m(r.foreignCredit),
    }));
}

/**
 * Live documents naming a foreign invoice dated after `date` (YYYY-MM-DD):
 * journal entries with a line on it (settlements, revaluations) and credit
 * notes against it, by name. A revaluation as of `date` would not see
 * them, though they have already taken from the book value it would
 * restate (verifier-2 r11), so it refuses such an invoice.
 */
export async function laterDocumentsOf(
  fyo: Fyo,
  schemaName: string,
  name: string,
  date: string
): Promise<string[]> {
  const entries = (await settlementsOf(fyo, schemaName, name))
    .filter((s) => s.date > date)
    .map((s) => s.parent);
  const returns = (
    (await fyo.db.getAllRaw(schemaName, {
      fields: ['name', 'date'],
      filters: { returnAgainst: name, submitted: true, cancelled: false },
    })) as { name: string; date: unknown }[]
  )
    .filter((r) => (calendarDateString(r.date) ?? '') > date)
    .map((r) => r.name);
  return [...new Set([...entries, ...returns])].sort();
}

export interface InvoicePosition {
  currency: string;
  /** The invoice's rate. */
  rate: number;
  /** Still owed, in the invoice currency (positive while owed). */
  foreign: Money;
  /** Still owed, company currency: the book value of `foreign`. */
  base: Money;
  /** Issue 432: the payments that Frappe Books recorded, counted in both. */
  old?: CountedOldPayments;
}

/** A pending (batch-projected) settlement line, see foreignCurrency.ts. */
export interface PendingSettlement {
  schemaName: string;
  name: string;
  /** The settling entry. */
  reference: string;
  foreign: Money;
  base: Money;
}

/**
 * What a foreign invoice still owes, in its currency and at book value in
 * the company currency: its grand totals, less its live credit notes, less
 * the live journal lines that name it (and any `pending` ones of a batch
 * projection), leaving out `except`'s own lines. A line counts net (a
 * sales invoice's credit − debit, a purchase invoice's debit − credit), so
 * a year-end revaluation (a company-amount line with no foreign amount)
 * moves the book value and not what is owed in the currency. A payment that
 * Frappe Books recorded comes off too, at the invoice's rate (issue 432). With `asOf`
 * (YYYY-MM-DD), the position at the end of that day: credit notes and
 * journal entries dated after it are left out. Null for an invoice in the
 * company currency (or one that does not exist).
 */
export async function foreignInvoicePosition(
  fyo: Fyo,
  schemaName: string,
  name: string,
  except?: string,
  pending: PendingSettlement[] = [],
  asOf?: string
): Promise<InvoicePosition | null> {
  const [invoice] = (await fyo.db.getAllRaw(schemaName, {
    fields: ['currency', 'exchangeRate', 'grandTotal', 'baseGrandTotal'],
    filters: { name },
  })) as Record<string, unknown>[];
  if (!invoice || !isForeignCurrencyDoc(fyo, invoice.currency)) {
    return null;
  }

  const m = (v: unknown) =>
    fyo.pesa(v === null || v === undefined || v === '' ? 0 : String(v));
  let foreign = m(invoice.grandTotal).abs();
  let base = m(invoice.baseGrandTotal).abs();

  const returns = (
    (await fyo.db.getAllRaw(schemaName, {
      fields: ['grandTotal', 'baseGrandTotal', 'date'],
      filters: { returnAgainst: name, submitted: true, cancelled: false },
    })) as Record<string, unknown>[]
  ).filter((r) => !asOf || (calendarDateString(r.date) ?? '') <= asOf);
  for (const r of returns) {
    foreign = foreign.sub(m(r.grandTotal).abs());
    base = base.sub(m(r.baseGrandTotal).abs());
  }

  const sales = schemaName === ModelNameEnum.SalesInvoice;
  for (const s of await settlementsOf(fyo, schemaName, name, except, asOf)) {
    foreign = foreign.sub(
      sales
        ? s.foreignCredit.sub(s.foreignDebit)
        : s.foreignDebit.sub(s.foreignCredit)
    );
    base = base.sub(sales ? s.credit.sub(s.debit) : s.debit.sub(s.credit));
  }

  for (const p of pending) {
    if (
      p.schemaName === schemaName &&
      p.name === name &&
      p.reference !== except
    ) {
      foreign = foreign.sub(p.foreign);
      base = base.sub(p.base);
    }
  }

  const currency = String(invoice.currency);
  const before = {
    foreign: roundHalfAwayFromZero(foreign, decimalsOf(currency)),
    base,
  };
  const position = {
    currency,
    rate: Number(invoice.exchangeRate),
    ...before,
  };
  const paid = await oldForeignPayments(fyo, schemaName, name, asOf);
  if (!paid) return position;
  const old = countOldPayments(paid, before, currency);
  return {
    ...position,
    foreign: before.foreign.sub(old.counted),
    base: before.base.sub(old.paid),
    old,
  };
}

export { rateString };
