/**
 * #120, task inf0 piece 2 (lic): the owner's page to confirm an older
 * invoice's party UEN reads one party's documents that need it.
 *
 * Which documents: exactly those the InvoiceNow readiness check
 * (agent-tools/sgInvoiceNow/readiness.ts, read here, not changed) flags
 * `PARTY_LEGAL_ID_NOT_CONFIRMED` for this party, posted and not cancelled,
 * dated from 1 November 2025 (the F5 page's own floor, viewHttp
 * GST_F5_INVOICENOW_FROM), so every document an F5 row lists for the party
 * is here, both sides, any period. Unlike the readiness tool's answer it
 * isn't capped at 500 listed documents of any party: it checks only this
 * party's. At most `limit` (200, the confirmation's own maximum) are
 * returned, oldest first; `documentsToList` counts them all.
 *
 * The write: the owner's POST /api/approvals/settings with
 * `invoiceNowLegacyIdentity` (agent-tools/invoiceNowLegacy.ts), which
 * takes the customer's GST number for the sales too (task gstn piece 2).
 */
import type { Fyo } from 'fyo';
import { calendarDateString } from 'models/posting/postingContent';
import { isSingaporeCompany } from 'regional/sg';
import { AgentToolError, fieldError } from './errors';
import { sgIdentifiers } from './sgIdentifiers';
import {
  invoiceNowCompanyPeppolId,
  invoiceNowDocumentsOf,
  invoiceNowUnitCodes,
} from './sgInvoiceNow/document';
import { checkInvoiceNowDocument } from './sgInvoiceNow/readiness';
import { companyContact } from './tools/contacts';

/** The F5 page's floor (viewHttp GST_F5_INVOICENOW_FROM). */
export const OLDER_IDENTITY_FROM = '2025-11-01';
/** The confirmation's maximum per call (approverHttp, invoiceNowLegacyIdentity). */
export const OLDER_IDENTITY_LIMIT = 200;

export type OlderIdentitySide = 'sales' | 'purchase';

export interface OlderIdentityDocument {
  schemaName: 'SalesInvoice' | 'PurchaseInvoice';
  name: string;
  side: OlderIdentitySide;
  isReturn: boolean;
  date: string;
  total: string;
  currency: string | null;
}

export interface OlderIdentityView {
  party: { id: string; name: string; sides: OlderIdentitySide[] };
  /** The party's identity as it stands now, for reference only (S4-1). */
  partyNow: { legalRegistrationNumber: string | null; isIndividual: boolean };
  documents: OlderIdentityDocument[];
  documentsToList: number;
  /**
   * Task gstn piece 2: the party's GST registration number now
   * (`Party.taxId`), only when sales are listed (the owner may confirm it
   * for them), else null. For reference only, as partyNow: never prefilled.
   */
  gstNumber: string | null;
}

const SIDES = [
  ['sales', 'SalesInvoice'],
  ['purchase', 'PurchaseInvoice'],
] as const;

const str = (v: unknown): string | null =>
  typeof v === 'string' && v.trim() ? v.trim() : null;

function refuse(reason: string, message: string) {
  return new AgentToolError('BUSINESS_RULE_VIOLATION', message, { reason });
}

export async function olderIdentityOf(
  fyo: Fyo,
  party: string,
  limit = OLDER_IDENTITY_LIMIT
): Promise<OlderIdentityView> {
  if (!isSingaporeCompany(fyo))
    throw refuse(
      'INVOICENOW_NOT_SINGAPORE',
      'Older InvoiceNow identities are confirmed only for a Singapore company. Nothing was read.'
    );
  const ids = await sgIdentifiers(fyo);
  if (!ids?.gstRegistrationNumber)
    throw refuse(
      'INVOICENOW_NO_GST_NUMBER',
      'InvoiceNow is for GST-registered businesses, and this company has no GST registration number in Settings. Nothing was read.'
    );
  const found = (await fyo.db.getAllRaw('Party', {
    fields: ['name', 'legalRegistrationNumber', 'isIndividual', 'taxId'],
    filters: { name: party },
  })) as Record<string, unknown>[];
  if (!found.length)
    throw fieldError('party', `There is no party "${party}".`, 'NOT_FOUND');

  const context = {
    identity: {
      gstRegistrationNumber: ids.gstRegistrationNumber,
      uen: ids.uen,
      peppolId: await invoiceNowCompanyPeppolId(fyo),
    },
    company: await companyContact(fyo),
    units: await invoiceNowUnitCodes(fyo),
  };

  const all: OlderIdentityDocument[] = [];
  for (const [side, schemaName] of SIDES) {
    const rows = (
      (await fyo.db.getAllRaw(schemaName, {
        fields: [
          'name',
          'date',
          'submitted',
          'cancelled',
          'partyLegalRegistrationSnapshot',
          'invoiceNowPreparedAt',
          'invoiceNowPreparedBy',
          'invoiceNowGstAtPreparation',
          'grandTotal',
          'currency',
          'returnAgainst',
        ],
        filters: { party },
      })) as Record<string, unknown>[]
    )
      .map((r): Record<string, unknown> & { date: string } => ({
        ...r,
        date: calendarDateString(r.date) ?? '',
      }))
      // What the confirmation accepts (invoiceNowLegacy.ts): posted, no
      // stored identity, no preparation marker; and not cancelled.
      .filter(
        (r) =>
          r.date >= OLDER_IDENTITY_FROM &&
          !!r.submitted &&
          !r.cancelled &&
          !r.partyLegalRegistrationSnapshot &&
          !r.invoiceNowPreparedAt &&
          !r.invoiceNowPreparedBy &&
          !r.invoiceNowGstAtPreparation
      );
    if (!rows.length) continue;
    const loaded = await invoiceNowDocumentsOf(
      fyo,
      rows.map((r) => ({ schemaName, name: String(r.name) })),
      { strict: false, context }
    );
    for (const [i, row] of rows.entries()) {
      const { lacks } = checkInvoiceNowDocument(loaded[i].check);
      if (!lacks.some((l) => l.code === 'PARTY_LEGAL_ID_NOT_CONFIRMED'))
        continue;
      all.push({
        schemaName,
        name: String(row.name),
        side,
        isReturn: !!str(row.returnAgainst),
        date: row.date,
        total: String(row.grandTotal ?? '0'),
        currency: str(row.currency),
      });
    }
  }
  // Oldest first, sales before purchases on a day (Product/UX's sketch).
  all.sort((a, b) =>
    a.date !== b.date
      ? a.date < b.date
        ? -1
        : 1
      : a.side !== b.side
      ? a.side === 'sales'
        ? -1
        : 1
      : a.name < b.name
      ? -1
      : 1
  );
  const p = found[0];
  const listed = all.slice(0, limit);
  return {
    party: {
      id: party,
      name: party,
      sides: SIDES.map(([side]) => side).filter((s) =>
        all.some((d) => d.side === s)
      ),
    },
    partyNow: {
      legalRegistrationNumber: str(p.legalRegistrationNumber),
      isIndividual: !!p.isIndividual,
    },
    documents: listed,
    documentsToList: all.length,
    gstNumber: listed.some((d) => d.side === 'sales') ? str(p.taxId) : null,
  };
}
