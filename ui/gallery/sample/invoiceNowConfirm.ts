/**
 * Issue 120 (task inf0, lic): sample answers of GET
 * /api/view/invoicenow-older-identity, for the gallery and ui/tests.
 * Synthetic only (shared rule 9): made-up parties, numbers and amounts.
 * Pure data: only `import type`, so a test can load it without the UI.
 */
import type { CompanyView } from '../../src/lib/views';
import type {
  ConfirmDocument,
  OlderIdentityView,
} from '../../src/lib/invoiceNowConfirm';
import { COMPANY } from './company';

/** A Singapore sample company (SGD), for the page's sign-in. */
export const SG_COMPANY: CompanyView = {
  ...COMPANY,
  companyName: 'Kallang Tea Traders Pte. Ltd. (sample)',
  country: 'Singapore',
  currency: 'SGD',
  organizationType: null,
};

const day = (i: number) =>
  `2026-${String(1 + Math.floor(i / 28)).padStart(2, '0')}-${String(
    1 + (i % 28)
  ).padStart(2, '0')}`;

const sale = (
  i: number,
  o: Partial<ConfirmDocument> = {}
): ConfirmDocument => ({
  schemaName: 'SalesInvoice',
  name: `SINV-${String(1001 + i)}`,
  side: 'sales',
  isReturn: false,
  date: day(i * 3),
  total: String(1200 + i * 135.5),
  currency: 'SGD',
  ...o,
});

const purchase = (
  i: number,
  o: Partial<ConfirmDocument> = {}
): ConfirmDocument => ({
  schemaName: 'PurchaseInvoice',
  name: `PINV-${String(2001 + i)}`,
  side: 'purchase',
  isReturn: false,
  date: day(i * 5 + 1),
  total: String(480 + i * 62.25),
  currency: 'SGD',
  ...o,
});

/** A customer and supplier: 9 sales (a credit note, one in USD), 4 purchases. */
export const OI_BOTH: OlderIdentityView = {
  party: {
    id: 'Marina Bay Provisions (sample)',
    name: 'Marina Bay Provisions (sample)',
    sides: ['sales', 'purchase'],
  },
  partyNow: { legalRegistrationNumber: '202612345A', isIndividual: false },
  documents: [
    ...Array.from({ length: 9 }, (_, i) =>
      sale(
        i,
        i === 4
          ? { name: 'SRET-1001', isReturn: true, total: '-320.00' }
          : i === 6
          ? { currency: 'USD', total: '2450.00' }
          : {}
      )
    ),
    ...Array.from({ length: 4 }, (_, i) => purchase(i)),
  ],
  documentsToList: 13,
  // Task gstn piece 2: the party's GST number now, for reference.
  gstNumber: 'M21234567K',
};

/** A supplier only, three purchases, nothing on the party now. */
export const OI_SUPPLIER: OlderIdentityView = {
  party: {
    id: 'Tanjong Packaging (sample)',
    name: 'Tanjong Packaging (sample)',
    sides: ['purchase'],
  },
  partyNow: { legalRegistrationNumber: null, isIndividual: false },
  documents: [
    purchase(0),
    purchase(1, { name: 'PRET-2001', isReturn: true, total: '-96.00' }),
    purchase(2),
  ],
  documentsToList: 3,
  gstNumber: null,
};

/** Over the confirmation's 200: the oldest 200 listed, 37 after them. */
export const OI_MANY: OlderIdentityView = {
  party: {
    id: 'Rückerstattungsbescheinigungsverfahrensdokumentation Holdings (sample)',
    name: 'Rückerstattungsbescheinigungsverfahrensdokumentation Holdings (sample)',
    sides: ['sales'],
  },
  partyNow: { legalRegistrationNumber: null, isIndividual: true },
  documents: Array.from({ length: 200 }, (_, i) =>
    sale(i, { name: `SINV-${String(3001 + i)}`, date: day(i % 300) })
  ),
  documentsToList: 237,
  gstNumber: null,
};

/** Nothing left for the party. */
export const OI_EMPTY: OlderIdentityView = {
  ...OI_SUPPLIER,
  documents: [],
  documentsToList: 0,
};

/** The view as the server answers it. */
export const olderIdentityAnswer = (v: OlderIdentityView) => ({
  olderIdentity: v,
});
