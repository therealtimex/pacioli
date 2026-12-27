/**
 * r23: a document's type in words (#1, verifier-2's r33 note): "Sales
 * invoice SINV-1001", "Thu tiền PAY-1002", "Material receipt SMOV-1001",
 * never the schema name. The name comes from the type and, where the
 * content says more, from its own fields (the stored snapshot on an
 * approval, the document view on its page):
 * - a return invoice is a credit note (sales) or a debit note (purchase);
 *   a returned shipment or purchase receipt is a sales or purchase return;
 * - a payment is named by its direction (paymentType, as the batch line's
 *   "received / paid" tag reads it);
 * - a stock movement is named by its movement type.
 * A type this file does not know keeps its schema name (a test reads the
 * document route's types from source, so a new one fails until named).
 * Pure: no Vue, no DOM.
 */
import { MOVEMENT_TYPES } from './stock';

/**
 * The types with names: the document route's (agent-tools/approvals.ts
 * POSTABLE_SCHEMAS), the quote (agent-tools/tools/quotes.ts SALES_QUOTE)
 * and the orders (#47).
 */
export const NAMED_TYPES = [
  'SalesInvoice',
  'PurchaseInvoice',
  'Payment',
  'JournalEntry',
  'Shipment',
  'PurchaseReceipt',
  'StockMovement',
  'SalesQuote',
  // #47: orders (agent-tools/tools/orders.ts), which never post.
  'SalesOrder',
  'PurchaseOrder',
  // Issue 233 round 2: a budget, made official by a person's approval.
  'Budget',
  // Issue 403 (Vietnam): customs papers, confirmed by a person's approval.
  'CustomsDeclaration',
  'CustomsBooking',
  'CustomsSlip',
] as const;
export const isCustomsPaper = (schemaName: unknown) =>
  ['CustomsDeclaration', 'CustomsBooking', 'CustomsSlip'].includes(
    String(schemaName)
  );

const PAYMENT_DIRECTIONS = ['Receive', 'Pay'] as const;
/**
 * Types whose return has its own name: invoices (credit / debit note) and,
 * ui-verify2 r35 note 1, the stock documents' returns (a shipment's return
 * brings goods back in; a purchase receipt's sends them back).
 */
const RETURNABLE: readonly string[] = [
  'SalesInvoice',
  'PurchaseInvoice',
  'Shipment',
  'PurchaseReceipt',
];

/**
 * A payment's `paymentType` field in words (ui-verify2 r35 note 2), or null
 * for a value without them (shown as given).
 */
export function paymentTypeKey(v: unknown): string | null {
  return (PAYMENT_DIRECTIONS as readonly string[]).includes(String(v))
    ? `paymentType.${String(v)}`
    : null;
}

/**
 * ui r185 (Product/UX's v0.4.16 check, words-r185 W9): a journal entry's
 * type, as JournalEntry.json's options store it, in words (`entryType.` and
 * the value without spaces); null for another value (shown as given). en
 * keeps the stored words (Product/UX Q4).
 */
export const ENTRY_TYPES = [
  'Journal Entry',
  'Bank Entry',
  'Cash Entry',
  'Credit Card Entry',
  'Debit Note',
  'Credit Note',
  'Contra Entry',
  'Excise Entry',
  'Write Off Entry',
  'Opening Entry',
  'Depreciation Entry',
  'Exchange Rate Revaluation',
  'Closing Entry',
] as const;
export function entryTypeKey(v: unknown): string | null {
  return (ENTRY_TYPES as readonly string[]).includes(String(v))
    ? `entryType.${String(v).replace(/ /g, '')}`
    : null;
}

/** Every key documentTypeKey can give (for the words test). */
export function documentTypeKeys(): string[] {
  return [
    ...NAMED_TYPES.map((s) => `docType.${s}`),
    'docType.SalesInvoice.return',
    'docType.PurchaseInvoice.return',
    'docType.Shipment.return',
    'docType.PurchaseReceipt.return',
    ...PAYMENT_DIRECTIONS.map((d) => `docType.Payment.${d}`),
    ...PAYMENT_DIRECTIONS.map((d) => `paymentType.${d}`),
    ...MOVEMENT_TYPES.map((m) => `docType.StockMovement.${m}`),
  ];
}

/**
 * The i18n key of a document's type name, or null for a type without one.
 * `content` is what the page has of the document (snapshot content or the
 * document view); without it, the type's plain name.
 */
export function documentTypeKey(
  schemaName: unknown,
  content?: Record<string, unknown> | null
): string | null {
  const s = String(schemaName ?? '');
  if (!(NAMED_TYPES as readonly string[]).includes(s)) return null;
  const c = content ?? {};
  if (
    RETURNABLE.includes(s) &&
    (c.isReturn === true ||
      (typeof c.returnAgainst === 'string' && c.returnAgainst))
  )
    return `docType.${s}.return`;
  if (
    s === 'Payment' &&
    (PAYMENT_DIRECTIONS as readonly string[]).includes(String(c.paymentType))
  )
    return `docType.Payment.${String(c.paymentType)}`;
  if (
    s === 'StockMovement' &&
    (MOVEMENT_TYPES as readonly string[]).includes(String(c.movementType))
  )
    return `docType.StockMovement.${String(c.movementType)}`;
  return `docType.${s}`;
}

/** A document's type in words through `tr`, or its schema name if unnamed. */
export function documentTypeName(
  tr: (key: string) => string,
  schemaName: unknown,
  content?: Record<string, unknown> | null
): string {
  const k = documentTypeKey(schemaName, content);
  return k ? tr(k) : String(schemaName ?? '');
}

/** "Sales invoice × 2, Credit note × 3": what a batch holds, for its summary. */
export function batchKinds(
  tr: (key: string) => string,
  summary?: {
    bySchema?: Record<string, number>;
    returns?: Record<string, number>;
  } | null
): string {
  return Object.entries(summary?.bySchema ?? {})
    .flatMap(([schemaName, all]) => {
      const back = summary?.returns?.[schemaName] ?? 0;
      return [
        [documentTypeName(tr, schemaName), all - back],
        [documentTypeName(tr, schemaName, { isReturn: true }), back],
      ] as const;
    })
    .filter(([, n]) => n > 0)
    .map(([name, n]) => `${name} × ${n}`)
    .join(', ');
}
