/**
 * Issue 120, task inf0 piece 2 (lic): the owner's page to confirm older
 * invoices' party UEN (pages/InvoiceNowConfirm.vue), its pure parts.
 *
 * The view: GET /api/view/invoicenow-older-identity?party (the server's
 * agent-tools/invoiceNowOlderIdentity.ts). The write: the owner's
 * POST /api/approvals/settings `invoiceNowLegacyIdentity`.
 *
 * Task gstn piece 2: for a business, the owner may also confirm the
 * customer's GST registration number, stored on the sales documents only.
 */
import { ApiError } from './api';

export type ConfirmSide = 'sales' | 'purchase';

export interface ConfirmDocument {
  schemaName: 'SalesInvoice' | 'PurchaseInvoice';
  name: string;
  side: ConfirmSide;
  isReturn: boolean;
  date: string;
  total: string;
  currency: string | null;
}

export interface OlderIdentityView {
  party: { id: string; name: string; sides: ConfirmSide[] };
  partyNow: { legalRegistrationNumber: string | null; isIndividual: boolean };
  documents: ConfirmDocument[];
  documentsToList: number;
  /** The party's GST registration number now, when sales are listed (gstn). */
  gstNumber: string | null;
}

export type ConfirmChoice = '' | 'business' | 'individual';

/** What the owner has entered: kept across a document link and Back (S3-3). */
export interface ConfirmEntries {
  choice: ConfirmChoice;
  number: string;
  /** The customer's GST registration number (gstn), for the sales. */
  gst: string;
  reason: string;
  /** `${schemaName}/${name}` of the documents the owner unticked. */
  unticked: string[];
}

export const emptyEntries = (): ConfirmEntries => ({
  choice: '',
  number: '',
  gst: '',
  reason: '',
  unticked: [],
});

/**
 * Kept for the page's session (Product/UX S3-3), by party, in this module
 * (as lib/gstF5.ts gstF5Kept): following a document's link and coming Back
 * keeps the ticks, the choice, the number and the reason. Cleared once a
 * confirmation saves.
 */
export const confirmKept = new Map<string, ConfirmEntries>();

/** The confirmation's maximum per call (the server's, 200). */
export const CONFIRM_MAX = 200;
/** Rows shown before "Show all" (the F5 groups' pattern). */
export const CONFIRM_SHOWN = 10;

/** The route's props: `?party=` as the page's `party` ('' when none). */
export const confirmRouteProps = (r: {
  query: Record<string, unknown>;
}): { party: string } => ({
  party: typeof r.query.party === 'string' ? r.query.party : '',
});

export const docKey = (d: Pick<ConfirmDocument, 'schemaName' | 'name'>) =>
  `${d.schemaName}/${d.name}`;

/** The sides line's key: one side, or both. */
export function sidesKey(sides: readonly ConfirmSide[]): string | null {
  const sales = sides.includes('sales');
  const purchase = sides.includes('purchase');
  if (sales && purchase) return 'invoiceNowConfirm.sides.both';
  if (sales) return 'invoiceNowConfirm.sides.sales';
  if (purchase) return 'invoiceNowConfirm.sides.purchase';
  return null;
}

type T = (key: string, params?: Record<string, string | number>) => string;

/**
 * A number as shown on the page, never as sent: its hyphens non-breaking,
 * so "M2-1234567-K" never breaks across lines in the line above Confirm,
 * the done line or "On the party now" (Product/UX gstn as-built S3-1).
 */
export const shownNumber = (n: string) => n.replace(/-/g, '\u2011');

/**
 * The GST number the call sends (gstn): as the server stores it, trimmed
 * and uppercased; null unless a business is chosen, one was typed and a
 * ticked document is a sale (the server stores it on the sales only).
 */
export function gstToSend(
  choice: ConfirmChoice,
  gst: string,
  ticked: readonly Pick<ConfirmDocument, 'side'>[]
): string | null {
  const g = gst.trim().toUpperCase();
  return choice === 'business' && g && ticked.some((d) => d.side === 'sales')
    ? g
    : null;
}

/** The business words' key: with the GST number on all, some or none. */
function businessKey(
  base: 'summary' | 'done',
  count: number,
  gst: string | null,
  sales: number
): string {
  const k = `invoiceNowConfirm.${base}.business`;
  if (!gst) return count === 1 ? `${k}One` : k;
  if (sales < count) return `${k}GstSome`;
  return count === 1 ? `${k}GstOne` : `${k}Gst`;
}

/**
 * The line above Confirm (Product/UX S2-3): what will be stored, updated
 * as the owner types; null until there is something to say.
 */
export function summaryWords(
  t: T,
  choice: ConfirmChoice,
  number: string,
  count: number,
  /** gstn: the GST number sent (gstToSend), and how many ticked are sales. */
  gst: string | null = null,
  sales = 0,
  /**
   * Sweep 12-19 (gstn FU 10, Product/UX S4-1): the GST number as typed. With
   * no sale ticked it isn't stored this time, and the line says so.
   */
  typedGst = ''
): string | null {
  if (!count) return null;
  if (choice === 'individual')
    return t(
      count === 1
        ? 'invoiceNowConfirm.summary.individualOne'
        : 'invoiceNowConfirm.summary.individual',
      { count }
    );
  const n = number.trim();
  if (choice === 'business' && n) {
    const words = t(businessKey('summary', count, gst, sales), {
      number: shownNumber(n),
      count,
      ...(gst ? { gst: shownNumber(gst), sales } : {}),
    });
    return !gst && typedGst.trim() && !sales
      ? `${words} ${t('invoiceNowConfirm.summary.gstNoSales')}`
      : words;
  }
  return null;
}

/** The done notice's body. */
export function doneWords(
  t: T,
  identity: { legalRegistrationNumber: string | null; isIndividual: boolean },
  count: number,
  /** gstn: the GST number stored, and on how many sales. */
  gst: string | null = null,
  sales = 0
): string {
  if (identity.isIndividual || !identity.legalRegistrationNumber)
    return t(
      count === 1
        ? 'invoiceNowConfirm.done.individualOne'
        : 'invoiceNowConfirm.done.individual',
      { count }
    );
  return t(businessKey('done', count, gst, sales), {
    number: shownNumber(identity.legalRegistrationNumber),
    count,
    ...(gst ? { gst: shownNumber(gst), sales } : {}),
  });
}

/** Where a refusal belongs on the page (mapped by field and code, never the message). */
export type RefusalPlace =
  | 'documents'
  | 'number'
  | 'gst'
  | 'party'
  | 'company'
  | 'other';

export function refusalPlace(err: unknown): RefusalPlace {
  if (!(err instanceof ApiError)) return 'other';
  const field = String(
    (err.details as { field?: unknown } | null | undefined)?.field ?? ''
  );
  if (/documents$/.test(field)) return 'documents';
  if (/legalRegistrationNumber$/.test(field)) return 'number';
  if (/gstRegistrationNumber$/.test(field)) return 'gst';
  if (/party$/.test(field)) return 'party';
  if (field === 'company' || field.endsWith('.company')) return 'company';
  return 'other';
}
