import { randomUUID } from 'crypto';
/** InvoiceNow stored identity and lifecycle state (Refs #120). No sending. */
import type { Fyo } from 'fyo';
import type { Doc } from 'fyo/model/doc';
import { ValidationError } from 'fyo/utils/errors';
import { isSingaporeCompany } from 'regional/sg';
import { isStoredSubmitted } from './addressSnapshot';

export class InvoiceNowPreparedError extends ValidationError {
  readonly code = 'INVOICENOW_PREPARED';
  constructor() {
    super(
      'This InvoiceNow file has been prepared. You cannot cancel this invoice. Ask your agent to draft a credit note to correct it.'
    );
  }
}
export const INVOICE_NOW_SYSTEM_FIELDS = [
  'documentUuid',
  'partyLegalRegistrationSnapshot',
  'invoiceNowPreparedAt',
  'invoiceNowPreparedBy',
  'invoiceNowGstAtPreparation',
] as const;
export interface LegalIdentity {
  legalRegistrationNumber: string | null;
  isIndividual: boolean;
}
export const text = (v: unknown): string | null =>
  typeof v === 'string' && v.trim() ? v.trim() : null;
export function legalIdentity(row: Record<string, unknown>): LegalIdentity {
  return {
    legalRegistrationNumber: text(row.legalRegistrationNumber),
    isIndividual: row.isIndividual === true || row.isIndividual === 1,
  };
}
export function parseLegalIdentity(value: unknown): LegalIdentity | null {
  if (typeof value !== 'string') return null;
  try {
    const row = JSON.parse(value) as Record<string, unknown>;
    if (
      !row ||
      typeof row !== 'object' ||
      typeof row.isIndividual !== 'boolean' ||
      !(
        row.legalRegistrationNumber === null ||
        typeof row.legalRegistrationNumber === 'string'
      )
    )
      return null;
    return legalIdentity(row);
  } catch {
    return null;
  }
}
/**
 * task gstn (#120, L16): the customer's GST registration number as signed
 * on a Singapore sale (`gstRegistrationNumber` in the snapshot), or null
 * when the snapshot has none: a party without one, a purchase, or a
 * document posted before gstn. Never today's party.
 */
export function parseSnapshotGstNumber(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  try {
    const row = JSON.parse(value) as Record<string, unknown> | null;
    return row && typeof row === 'object'
      ? text(row.gstRegistrationNumber)
      : null;
  } catch {
    return null;
  }
}
export function classifyLegacyTaxId(
  value: unknown
): 'empty' | 'gst-only' | 'uen-candidate' | 'review' {
  const v = text(value)?.toUpperCase().replace(/[\s-]/g, '');
  if (!v) return 'empty';
  if (/^M\d{8}[A-Z]$/.test(v)) return 'gst-only';
  if (/^(?:\d{8,9}[A-Z]|[ST]\d{2}[A-Z]{2}\d{4}[A-Z])$/.test(v))
    return 'uen-candidate';
  return 'review';
}
export async function legalSnapshotFormula(
  doc: Doc
): Promise<string | null | undefined> {
  if (
    !isSingaporeCompany(doc.fyo) ||
    !doc.fieldMap.partyLegalRegistrationSnapshot
  )
    return undefined;
  if (await isStoredSubmitted(doc)) return undefined;
  if (!doc.party) return null;
  const row = (await doc.fyo.db.get('Party', String(doc.party))) as Record<
    string,
    unknown
  >;
  // task gstn: a sale (invoice or credit note) also keeps the customer's
  // GST registration number (Party.taxId), only when the party has one, so
  // a snapshot without it keeps its bytes.
  const gst = doc.schemaName === 'SalesInvoice' ? text(row?.taxId) : null;
  return JSON.stringify({
    ...legalIdentity(row),
    ...(gst ? { gstRegistrationNumber: gst } : {}),
  });
}

export const SRCA_S_CODE = 'SRCA-S';

/** task gstn (L-gstn-1 = A): an SRCA-S sale for a customer with no GST number. */
export class SrcaSNoCustomerGstError extends ValidationError {
  readonly code = 'SG_SRCA_S_NO_CUSTOMER_GST';
  readonly field = 'party';
  constructor(readonly documentName: string, readonly party: string) {
    super(
      `${documentName} has a line on SRCA-S (customer accounting), and ${party} has no GST registration number. ` +
        `A customer-accounting tax invoice must show the customer's GST registration number [S15 §11.21]. ` +
        `Record it on the party (set_party_gst_registration_number) and post again, or use another GST code if this sale isn't under customer accounting. Nothing was posted.`
    );
    this.name = 'SrcaSNoCustomerGstError';
  }
}

/**
 * task gstn (L-gstn-1 = A, lead 12-13): a Singapore sales invoice (never a
 * credit note) with a line on SRCA-S posts only when its party has a GST
 * registration number, read from the party as the snapshot reads it. The
 * number's shape isn't checked (SG5's warning only). Read-only.
 */
export async function srcaSNoCustomerGst(
  doc: Doc
): Promise<SrcaSNoCustomerGstError | null> {
  if (doc.schemaName !== 'SalesInvoice' || !isSingaporeCompany(doc.fyo))
    return null;
  if (doc.isReturn || doc.returnAgainst) return null;
  const items = (doc.items ?? []) as { tax?: unknown }[];
  if (!items.some((item) => item.tax === SRCA_S_CODE)) return null;
  const party = text(doc.party);
  if (!party) return null;
  const row = (await doc.fyo.db.exists('Party', party))
    ? ((await doc.fyo.db.get('Party', party)) as Record<string, unknown>)
    : null;
  if (text(row?.taxId)) return null;
  return new SrcaSNoCustomerGstError(String(doc.name ?? 'This sale'), party);
}
async function gstRegistered(fyo: Fyo): Promise<boolean> {
  const values = await fyo.db.getSingleValues({
    parent: 'AccountingSettings',
    fieldname: 'gstRegistrationNumber',
  });
  return !!text(values[0]?.value);
}
/** Always read stored preparation state; changing an instance cannot reopen cancellation. */
export async function assertInvoiceNowCancellable(doc: Doc): Promise<void> {
  if (
    !isSingaporeCompany(doc.fyo) ||
    !doc.name ||
    !doc.fieldMap.invoiceNowPreparedAt
  )
    return;
  const row = (await doc.fyo.db.get(
    doc.schemaName,
    String(doc.name)
  )) as Record<string, unknown>;
  const prepared = !!(
    row.invoiceNowPreparedAt ||
    row.invoiceNowPreparedBy ||
    row.invoiceNowGstAtPreparation
  );
  const registered = await gstRegistered(doc.fyo);
  if (prepared && (registered || !!row.invoiceNowGstAtPreparation)) {
    throw new InvoiceNowPreparedError();
  }
}
/** Ordinary saves cannot replace system-owned identifiers or preparation metadata. */
export async function keepInvoiceNowSystemFields(doc: Doc): Promise<void> {
  if (!doc.fieldMap.documentUuid) return;
  const row =
    doc.name && (await doc.fyo.db.exists(doc.schemaName, String(doc.name)))
      ? ((await doc.fyo.db.get(doc.schemaName, String(doc.name))) as Record<
          string,
          unknown
        >)
      : null;
  if (
    row?.submitted &&
    doc.schemaName === 'PurchaseInvoice' &&
    doc.fieldMap.receivedByPeppol
  ) {
    doc.receivedByPeppol = !!row.receivedByPeppol;
    doc.supplierDocumentUuid = text(row.supplierDocumentUuid);
  }
  if (
    doc.fieldMap.supplierDocumentUuid &&
    text(doc.supplierDocumentUuid) &&
    !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(
      String(doc.supplierDocumentUuid)
    )
  ) {
    throw new ValidationError(
      'Give the supplier document UUID in its full UUID format.'
    );
  }
  if (row?.submitted && !row.cancelled && doc.cancelled)
    await assertInvoiceNowCancellable(doc);
  for (const field of INVOICE_NOW_SYSTEM_FIELDS) {
    if (!doc.fieldMap[field]) continue;
    if (field === 'partyLegalRegistrationSnapshot' && !row?.submitted) continue;
    // The UUID is system-generated on the first submitted save, never accepted from input.
    if (
      field === 'documentUuid' &&
      !row?.documentUuid &&
      doc.submitted &&
      !row?.submitted &&
      ['SalesInvoice', 'PurchaseInvoice'].includes(doc.schemaName)
    ) {
      doc.documentUuid = randomUUID();
      continue;
    }
    const stored = row?.[field] ?? null;
    if (field === 'invoiceNowGstAtPreparation') doc[field] = !!stored;
    else doc[field] = stored as string | null;
  }
}
export function invoiceNowContent(doc: Doc): Record<string, unknown> {
  if (
    !isSingaporeCompany(doc.fyo) ||
    !doc.fieldMap.partyLegalRegistrationSnapshot
  )
    return {};
  return {
    invoiceNow: {
      partyLegalIdentity: parseLegalIdentity(
        doc.partyLegalRegistrationSnapshot
      ),
      // task gstn (#120, L16): IBT-048, signed only when the snapshot has
      // it (absent otherwise, so older approvals keep their bytes).
      ...(doc.schemaName === 'SalesInvoice' &&
      parseSnapshotGstNumber(doc.partyLegalRegistrationSnapshot)
        ? {
            partyGstRegistrationNumber: parseSnapshotGstNumber(
              doc.partyLegalRegistrationSnapshot
            ),
          }
        : {}),
      ...(doc.schemaName === 'PurchaseInvoice'
        ? {
            receivedByPeppol: !!doc.receivedByPeppol,
            supplierDocumentUuid: text(doc.supplierDocumentUuid),
          }
        : {}),
    },
  };
}
/** Internal seam for slice 3b, called only after successful file preparation.
 * The mapper must run this in its transaction with its stored artifact/provenance.
 * There is deliberately no public agent setter for this marker.
 */
export async function markInvoiceNowPrepared(
  fyo: Fyo,
  schemaName: 'SalesInvoice' | 'PurchaseInvoice',
  name: string,
  by: string
): Promise<void> {
  if (!isSingaporeCompany(fyo) || !text(by))
    throw new ValidationError(
      'InvoiceNow preparation needs a Singapore company and a preparer.'
    );
  const row = (await fyo.db.get(schemaName, name)) as Record<string, unknown>;
  if (
    !row.submitted ||
    row.cancelled ||
    !row.documentUuid ||
    !parseLegalIdentity(row.partyLegalRegistrationSnapshot)
  )
    throw new ValidationError(
      'Prepare a posted invoice with its stored legal identity.'
    );
  const identity = parseLegalIdentity(row.partyLegalRegistrationSnapshot)!;
  if (!identity.isIndividual && !identity.legalRegistrationNumber)
    throw new ValidationError(
      'Confirm the legal registration number before preparing this InvoiceNow file.'
    );
  if (row.invoiceNowPreparedAt) return;
  await fyo.db.update(schemaName, {
    name,
    invoiceNowPreparedAt: new Date().toISOString(),
    invoiceNowPreparedBy: by.trim(),
    invoiceNowGstAtPreparation: await gstRegistered(fyo),
  });
}
