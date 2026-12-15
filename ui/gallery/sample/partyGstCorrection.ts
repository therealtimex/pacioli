/**
 * Issue 120 (task gn1): sample answers of GET
 * /api/view/party-gst-correction, for the gallery and ui/tests.
 * Synthetic only (shared rule 9): made-up parties, numbers and amounts.
 * Pure data: only `import type`, so a test can load it without the UI.
 */
import type {
  IssuedSale,
  PartyGstCorrectionView,
} from '../../src/lib/partyGstCorrection';

/** i days before 2026-12-28, as YYYY-MM-DD. */
const day = (i: number) =>
  new Date(Date.UTC(2026, 11, 28) - i * 86_400_000).toISOString().slice(0, 10);

/** The i-th newest sale issued with the number. */
const sale = (i: number, o: Partial<IssuedSale> = {}): IssuedSale => ({
  name: `SINV-${String(1042 - i)}`,
  date: day(i * 3),
  total: String(1200 + i * 135.5),
  currency: 'SGD',
  isReturn: false,
  invoiceNowPrepared: false,
  ...o,
});

/** 12 sales kept (a credit note, one with its InvoiceNow file, one in USD); drafts, a reprint, SRCA-S sales. */
export const PG_MANY: PartyGstCorrectionView = {
  party: {
    name: 'Marina Bay Provisions (sample)',
    gstRegistrationNumber: 'M2-1234567-K',
  },
  postedInvoices: { sales: 13, purchase: 2, count: 15 },
  issuedWithNumber: Array.from({ length: 12 }, (_, i) =>
    sale(
      i,
      i === 1
        ? { name: 'SRET-1003', isReturn: true, total: '-320.00' }
        : i === 2
        ? { invoiceNowPrepared: true }
        : i === 4
        ? { currency: 'USD', total: '2450.00' }
        : {}
    )
  ),
  issuedWithNumberCount: 12,
  approvedDrafts: 2,
  reprintFromParty: 1,
  customerAccountingSales: 3,
};

/** Nothing reaches further: no kept sales, no drafts, no reprints, no SRCA-S. */
export const PG_QUIET: PartyGstCorrectionView = {
  party: {
    name: 'Orchard Lane Florist (sample)',
    gstRegistrationNumber: 'M91234567X',
  },
  postedInvoices: { sales: 0, purchase: 0, count: 0 },
  issuedWithNumber: [],
  issuedWithNumberCount: 0,
  approvedDrafts: 0,
  reprintFromParty: 0,
  customerAccountingSales: 0,
};

/** No number on record: nothing to correct. */
export const PG_NONE: PartyGstCorrectionView = {
  ...PG_QUIET,
  party: { name: 'Orchard Lane Florist (sample)', gstRegistrationNumber: null },
};

/** Over 200 kept: the newest 200 listed; a long party name. */
export const PG_LONG: PartyGstCorrectionView = {
  ...PG_MANY,
  party: {
    name: 'Tanjong Pagar Heritage Spice & Dry Goods Wholesale Trading Company (sample)',
    gstRegistrationNumber: 'M2-1234567-K',
  },
  issuedWithNumber: Array.from({ length: 200 }, (_, i) => sale(i)),
  issuedWithNumberCount: 237,
};

/** PG_MANY after someone else changed the number meanwhile. */
export const PG_MOVED: PartyGstCorrectionView = {
  ...PG_MANY,
  party: { ...PG_MANY.party, gstRegistrationNumber: 'M2-7654321-A' },
  issuedWithNumber: [],
  issuedWithNumberCount: 0,
};

export const pgAnswer = (v: PartyGstCorrectionView) => ({
  partyGstCorrection: v,
});

/** The settings call's answer for a correction (to null: a removal). */
export const pgSaved = (
  from: string,
  to: string | null,
  signedSales: string[],
  shape = false
) => ({
  settings: { requireSecondApprover: false },
  changed: true,
  actionId: 'APA-0121',
  partyGstRegistrationCorrectionRequest: {
    party: 'Marina Bay Provisions (sample)',
    before: { taxId: from },
    after: { taxId: to },
    changed: true,
    actionId: 'APA-0121',
    auditRecord: 'approver-action:APA-0121#Marina Bay Provisions (sample)',
    signedSales,
    warning: shape
      ? { code: 'SG_PARTY_GST_NUMBER_SHAPE', text: 'Saved, but …' }
      : null,
  },
});
