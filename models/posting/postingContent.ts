/**
 * Pacioli: the posting-relevant content of a document, and its hash.
 *
 * This is what a posting gate (models/posting/gate.ts) is asked about: every
 * field that decides what a document posts, normalised so the hash changes
 * only when the posting changes (money as exact decimal strings, calendar
 * dates as YYYY-MM-DD).
 *
 * For Payment the content and hash are byte-identical to agent-tools'
 * `postingContent` / `documentHash` of Spike 02, so approvals recorded
 * before the gate existed keep their hash (tested in
 * models/posting/tests/testPostingGate.spec.ts). So were invoices until
 * Spike 08 r2, which added each line's `description`: content recorded in
 * the earlier shape is checked in that shape (legacyPostingContent,
 * isLegacyPostingContent; agent-tools/approvals.ts contentMatches), pinned
 * on a file made at ddaa40e0 (agent-tools/tests/
 * testApprovalContentDescription.spec.ts).
 */
import { createHash } from 'crypto';
import type { Doc } from 'fyo/model/doc';
import { isPesa } from 'fyo/utils';
import { ModelNameEnum } from 'models/types';
import { storedCalendarDateToDate, toCalendarDate } from 'utils/dates';

export type PostingContent = Record<string, unknown>;

/** Money → exact decimal string, trailing zeros trimmed (min. 2 decimals). */
export function moneyString(value: unknown): string {
  if (value === null || value === undefined) {
    return '0.00';
  }

  if (!isPesa(value)) {
    throw new Error(`expected Money, got ${typeof value}`);
  }

  const store = value.store;
  const negative = store.startsWith('-');
  const unsigned = negative ? store.slice(1) : store;
  const [int, frac = ''] = unsigned.split('.');
  let trimmed = frac.replace(/0+$/, '');
  if (trimmed.length < 2) {
    trimmed = trimmed.padEnd(2, '0');
  }

  const out = `${int}.${trimmed}`;
  return negative && !/^0\.0+$/.test(out) ? `-${out}` : out;
}

/** Document date (in-memory Date or a stored form) → `YYYY-MM-DD`. */
export function calendarDateString(value: unknown): string | null {
  if (value === null || value === undefined || value === '') {
    return null;
  }

  if (typeof value === 'string') {
    const stored = storedCalendarDateToDate(value);
    if (stored) {
      return toCalendarDate(stored);
    }
  }

  if (!(value instanceof Date) && typeof value !== 'string') {
    return null;
  }

  return toCalendarDate(value);
}

/** JSON with sorted keys and undefined members dropped. */
export function canonicalJSON(value: unknown): string {
  if (Array.isArray(value)) {
    return `[${value.map(canonicalJSON).join(',')}]`;
  }

  if (value && typeof value === 'object') {
    const obj = value as Record<string, unknown>;
    return `{${Object.keys(obj)
      .sort()
      .filter((k) => obj[k] !== undefined)
      .map((k) => `${JSON.stringify(k)}:${canonicalJSON(obj[k])}`)
      .join(',')}}`;
  }

  return JSON.stringify(value);
}

const str = (v: unknown) =>
  v === undefined || v === null || v === '' ? null : String(v);
const money = (v: unknown) =>
  v === undefined || v === null ? null : moneyString(v);
const bool = (v: unknown) => Boolean(v);
const rows = (v: unknown) => (v as Doc[] | undefined) ?? [];

function paymentContent(doc: Doc): PostingContent {
  return {
    schemaName: 'Payment',
    name: str(doc.name),
    party: str(doc.party),
    paymentType: str(doc.paymentType),
    date: calendarDateString(doc.date),
    account: str(doc.account),
    paymentAccount: str(doc.paymentAccount),
    paymentMethod: str(doc.paymentMethod),
    amount: money(doc.amount),
    writeoff: money(doc.writeoff),
    currency: str(doc.currency),
    exchangeRate: str(doc.exchangeRate),
    referenceId: str(doc.referenceId),
    clearanceDate: calendarDateString(doc.clearanceDate),
    for: rows(doc.for).map((row) => ({
      referenceType: str(row.referenceType),
      referenceName: str(row.referenceName),
      amount: money(row.amount),
    })),
    taxes: rows(doc.taxes).map((row) => ({
      account: str(row.account),
      amount: money(row.amount),
    })),
  };
}

function invoiceContent(doc: Doc): PostingContent {
  return {
    schemaName: doc.schemaName,
    name: str(doc.name),
    party: str(doc.party),
    date: calendarDateString(doc.date),
    account: str(doc.account),
    currency: str(doc.currency),
    exchangeRate: str(doc.exchangeRate),
    isReturn: bool(doc.isReturn),
    returnAgainst: str(doc.returnAgainst),
    makeAutoPayment: bool(doc.makeAutoPayment),
    makeAutoStockTransfer: bool(doc.makeAutoStockTransfer),
    discountAmount: money(doc.discountAmount),
    discountPercent: str(doc.discountPercent),
    discountAfterTax: bool(doc.discountAfterTax),
    items: rows(doc.items).map((row) => ({
      item: str(row.item),
      // Pacioli (Spike 08 r2): what the line is, so an approver can tell an
      // e-invoice's lines apart. Always present (null when unset): a
      // snapshot without it has the earlier shape (legacyPostingContent).
      description: str(row.description),
      account: str(row.account),
      quantity: str(row.quantity),
      rate: money(row.rate),
      amount: money(row.amount),
      tax: str(row.tax),
      itemDiscountAmount: money(row.itemDiscountAmount),
      itemDiscountPercent: str(row.itemDiscountPercent),
    })),
    taxes: rows(doc.taxes).map((row) => ({
      account: str(row.account),
      rate: str(row.rate),
      amount: money(row.amount),
      // Pacioli (Spike 04 r2): the VAT stated on the e-invoice, only when set.
      ...(isPesa(row.statedAmount) && !row.statedAmount.isZero()
        ? { statedAmount: money(row.statedAmount) }
        : {}),
      // Pacioli (Spike 04 r2 addendum): its foreign basis, only when set.
      ...(row.foreignCurrency
        ? {
            foreignNet: str(row.foreignNet),
            foreignCurrency: str(row.foreignCurrency),
            foreignExchangeRate: str(row.foreignExchangeRate),
          }
        : {}),
    })),
    netTotal: money(doc.netTotal),
    grandTotal: money(doc.grandTotal),
    baseGrandTotal: money(doc.baseGrandTotal),
  };
}

function journalEntryContent(doc: Doc): PostingContent {
  return {
    schemaName: doc.schemaName,
    name: str(doc.name),
    entryType: str(doc.entryType),
    date: calendarDateString(doc.date),
    referenceNumber: str(doc.referenceNumber),
    referenceDate: calendarDateString(doc.referenceDate),
    userRemark: str(doc.userRemark),
    // Pacioli (Spike 04 r2 item 10): a revaluation's basis, only when set.
    ...(doc.revaluationBasis
      ? { revaluationBasis: str(doc.revaluationBasis) }
      : {}),
    accounts: rows(doc.accounts).map((row) => ({
      account: str(row.account),
      debit: money(row.debit),
      credit: money(row.credit),
      // Pacioli (Spike 04 r2): the line's party, only when set.
      ...(row.party ? { party: str(row.party) } : {}),
      // Pacioli (Spike 06 WP10): the invoice the line settles, only when set.
      ...(row.referenceName
        ? {
            referenceType: str(row.referenceType),
            referenceName: str(row.referenceName),
          }
        : {}),
      // Pacioli (Spike 04 / WP1.3): only on foreign-currency and generated
      // lines, so the hash of every other entry is unchanged.
      ...foreignLineContent(row),
    })),
  };
}

function foreignLineContent(row: Doc): PostingContent {
  if (!row.currency && !row.isExchangeDifference) {
    return {};
  }

  const n = (v: unknown) => String(Number(v ?? 0));
  return {
    currency: str(row.currency),
    foreignDebit: n(row.foreignDebit),
    foreignCredit: n(row.foreignCredit),
    exchangeRate: n(row.exchangeRate),
    fxAdjustment: bool(row.fxAdjustment),
    isExchangeDifference: bool(row.isExchangeDifference),
    // Spike 05 r3: a rate-less line's company amount, only when it differs
    // from the posted one, so no other entry's hash changes.
    ...transactionAmountContent(row),
  };
}

function transactionAmountContent(row: Doc): PostingContent {
  const amount = row.transactionAmount;
  if (!isPesa(amount) || amount.isZero() || Number(row.exchangeRate ?? 0) > 0) {
    return {};
  }

  const posted = [row.debit, row.credit].find((m) => isPesa(m) && !m.isZero());
  if (isPesa(posted) && posted.eq(amount)) {
    return {};
  }

  return { transactionAmount: money(amount) };
}

function stockTransferContent(doc: Doc): PostingContent {
  return {
    schemaName: doc.schemaName,
    name: str(doc.name),
    party: str(doc.party),
    date: calendarDateString(doc.date),
    backReference: str(doc.backReference),
    isReturn: bool(doc.isReturn),
    returnAgainst: str(doc.returnAgainst),
    items: rows(doc.items).map((row) => ({
      item: str(row.item),
      location: str(row.location),
      quantity: str(row.quantity),
      rate: money(row.rate),
      amount: money(row.amount),
      batch: str(row.batch),
      serialNumber: str(row.serialNumber),
    })),
    grandTotal: money(doc.grandTotal),
  };
}

/**
 * The posting content of `doc`. Only meaningful for posting schemas
 * (POSTING_SCHEMAS in models/posting/gate.ts).
 */
export function postingContent(doc: Doc): PostingContent {
  switch (doc.schemaName) {
    case ModelNameEnum.Payment:
      return paymentContent(doc);
    case ModelNameEnum.SalesInvoice:
    case ModelNameEnum.PurchaseInvoice:
      return invoiceContent(doc);
    case ModelNameEnum.JournalEntry:
      return journalEntryContent(doc);
    case ModelNameEnum.Shipment:
    case ModelNameEnum.PurchaseReceipt:
      return stockTransferContent(doc);
    default:
      throw new Error(`${doc.schemaName} does not post to the ledger`);
  }
}

export function contentHashOf(content: PostingContent): string {
  return createHash('sha256').update(canonicalJSON(content)).digest('hex');
}

export function postingContentHash(doc: Doc): string {
  return contentHashOf(postingContent(doc));
}

/**
 * Pacioli (Spike 08 r2): the posting content in the shape it had before
 * invoice lines carried `description`, or null where the shapes are the
 * same (not an invoice). Approvals and batches recorded in that shape stay
 * valid: their hash is compared with the current content in their shape
 * (see isLegacyPostingContent). `description` decides nothing a posting
 * writes, so an approval that never covered it still covers the posting.
 */
export function legacyPostingContent(
  content: PostingContent
): PostingContent | null {
  if (!isInvoiceContent(content)) {
    return null;
  }

  return {
    ...content,
    items: (content.items as PostingContent[]).map((row) => {
      const copy = { ...row };
      delete copy.description;
      return copy;
    }),
  };
}

/**
 * Whether stored content (an approval's or batch item's snapshot) has the
 * shape from before Spike 08 r2: an invoice with lines and no
 * `description` key on any of them.
 */
export function isLegacyPostingContent(content: PostingContent): boolean {
  if (!isInvoiceContent(content)) {
    return false;
  }

  const items = content.items as PostingContent[];
  return items.length > 0 && items.every((row) => !('description' in row));
}

function isInvoiceContent(content: PostingContent): boolean {
  return (
    (content.schemaName === ModelNameEnum.SalesInvoice ||
      content.schemaName === ModelNameEnum.PurchaseInvoice) &&
    Array.isArray(content.items)
  );
}
