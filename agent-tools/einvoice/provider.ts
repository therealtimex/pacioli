/**
 * Pacioli (#114, plan-114 §1): the provider-neutral e-invoice adapter.
 *
 * A provider (Viettel, VNPT, …, and the fake for tests) implements
 * `EInvoiceProvider`. Pacioli builds one `IssueRequest` from a posted sales
 * invoice, stores it, and sends exactly those bytes; what comes back is an
 * `IssueOutcome`.
 *
 * The one rule that makes "never two invoices" hold: an `unknown` outcome
 * (a timeout, a dropped connection, a 5xx after sending) is never sent
 * again blind. The next step is always `lookup(clientRef)`; only
 * `not-found` allows sending again, with the same `clientRef` (the
 * provider's transaction id, Viettel's transactionUuid).
 *
 * Round 1: originals. Round 6a (contract-114-6a §5): adjusting e-invoices for
 * credit notes (`kind: 'adjusting'`, `original`, `adjustment: 'decrease'`,
 * the amounts negative). No replacing, no cancel, no till yet.
 */
import { createHash } from 'crypto';

export type IssueKind = 'original' | 'adjusting' | 'replacing';

export interface IssueParty {
  name: string;
  taxId: string | null;
  address: string | null;
  email: string | null;
}

export interface IssueLine {
  /** The item, as printed. */
  name: string;
  description: string | null;
  unit: string | null;
  quantity: number;
  unitPrice: string;
  discount: string | null;
  /** Before VAT, as posted. */
  amount: string;
  /** The line's VAT rate in percent from its tax template; null with none. */
  vatRate: number | null;
}

/**
 * The e-invoice an adjusting one adjusts, as its credit note's approval
 * signed it (contract-114-6a §2: the block's `original`).
 */
export interface IssueOriginalRef {
  /** Pacioli's name of the original sales invoice. */
  invoice: string;
  template: string | null;
  series: string;
  number: string;
  /** The original invoice's date (calendar day). */
  date: string;
  /** The tax authority's code; null only if awaiting-code ever allows it. */
  authorityCode: string | null;
}

export interface IssueRequest {
  /** Pacioli's id for this send, the provider's transaction id. */
  clientRef: string;
  kind: IssueKind;
  /** The posted invoice it issues (Pacioli's name, for the provider's notes). */
  invoice: string;
  template: string | null;
  series: string | null;
  issueDate: string;
  currency: string;
  exchangeRate: number | null;
  seller: IssueParty;
  buyer: IssueParty;
  lines: IssueLine[];
  /** The tax rows as posted (rate, amount). */
  vat: { rate: number; amount: string }[];
  totals: { beforeVat: string; vat: string; total: string };
  /** `adjusting` only: the e-invoice it adjusts, as signed. */
  original?: IssueOriginalRef;
  /**
   * `adjusting` only: a credit note decreases (Circular 91/2026 Art. 10: a
   * decrease is a negative number; `lines[].amount`, `vat` and `totals` are).
   */
  adjustment?: 'decrease';
}

/**
 * What the provider holds under a clientRef, so that Pacioli can tell another
 * sale's e-invoice from this one's (sameInvoice.ts). Only what the provider
 * tells: a field left out isn't compared, `null` says that it has none. Never
 * filled from the request.
 */
export interface HeldInvoice {
  buyerName?: string | null;
  /** The whole code, a branch's part too. */
  buyerTaxId?: string | null;
  /**
   * The invoice's own date (ngày lập) as YYYY-MM-DD, never the day it was
   * signed or sent: compared as text, and a difference stops all sending.
   */
  issueDate?: string;
  currency?: string;
  /** Negative on a decrease, as sent. */
  total?: string;
  vat?: string;
  lines?: { name: string; quantity: number; amount: string }[];
  /** The e-invoice that an adjusting one names. */
  adjusts?: { series: string; number: string } | null;
}

export type IssueOutcome =
  | {
      status: 'issued';
      series: string;
      number: string;
      issuedAt: string;
      lookupCode: string | null;
      authorityCode: string | null;
      providerRef: string | null;
      holds?: HeldInvoice;
    }
  | {
      status: 'awaiting-code';
      series: string;
      number: string;
      issuedAt: string;
      lookupCode: string | null;
      providerRef: string | null;
      holds?: HeldInvoice;
    }
  | { status: 'refused'; code: string; message: string }
  /** The provider already has this clientRef: look it up, never send again. */
  | { status: 'duplicate' }
  | { status: 'unknown'; why: string };

export type LookupOutcome = IssueOutcome | { status: 'not-found' };

/** The provider's account, resolved per company from the environment. */
export interface ProviderCredentials {
  username: string;
  password: string;
}

export interface ProviderContext {
  credentials: ProviderCredentials;
  environment: 'sandbox' | 'production';
}

export interface EInvoiceProvider {
  id: string;
  /** tools r149: its name for the pages ("Viettel S-Invoice"); else known by id. */
  name?: string;
  /** Sends the request; a thrown error or a timeout is `unknown`. */
  issue(req: IssueRequest, ctx: ProviderContext): Promise<IssueOutcome>;
  /**
   * By Pacioli's clientRef: whether the provider has it, and what it `holds`.
   * Asked before every send.
   */
  lookup(clientRef: string, ctx: ProviderContext): Promise<LookupOutcome>;
  /** For an invoice awaiting the tax authority's code. */
  authorityCode?(
    providerRef: string,
    ctx: ProviderContext
  ): Promise<IssueOutcome>;
}

/**
 * The provider's transaction id for one send, as a UUID: the same company
 * file (its instanceId), invoice and kind always give the same one, so a
 * retry after a lost reply is found, never issued again.
 */
export function clientRefOf(
  instanceId: string,
  invoice: string,
  kind: IssueKind,
  seq = 1
): string {
  const h = createHash('sha256')
    .update(`pacioli-einvoice:${instanceId}:${invoice}:${kind}:${seq}`)
    .digest('hex');
  // A version-5-shaped UUID from the hash (RFC 4122 variant bits).
  const v = (parseInt(h[16], 16) & 0x3) | 0x8;
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-5${h.slice(13, 16)}-${v.toString(
    16
  )}${h.slice(17, 20)}-${h.slice(20, 32)}`;
}
