/**
 * Synthetic sample data (shared rule 9): a year's transactions with related
 * parties (issue 111 A), as the view gives them. The figures add up: row II
 * is rows 1 and 2 and what has no row.
 */
import type { RelatedYear, YearDoc } from '../../src/lib/relatedYear';

export const PARENT = 'Gamma Holdings (sample)';
export const LENDER = 'Delta Finance (sample)';
export const QUIET = 'Epsilon Trading (sample)';

const doc = (
  schemaName: string,
  name: string,
  date: string,
  sold: string,
  bought: string
): YearDoc => ({ schemaName, name, date, sold, bought });
const SALE = doc(
  'SalesInvoice',
  'SINV-1001',
  '2026-03-10',
  '120000000.00',
  '0.00'
);
const GOODS = doc(
  'PurchaseInvoice',
  'PINV-1001',
  '2026-04-02',
  '0.00',
  '300000000.00'
);
const ADVICE = doc(
  'PurchaseInvoice',
  'PINV-1002',
  '2026-05-20',
  '0.00',
  '50000000.00'
);
const MACHINE = doc(
  'PurchaseInvoice',
  'PINV-1003',
  '2026-06-15',
  '0.00',
  '40000000.00'
);
const INTEREST = doc(
  'JournalEntry',
  'JV-1004',
  '2026-06-30',
  '0.00',
  '35000000.00'
);
const VAN = doc(
  'SalesInvoice',
  'SINV-1005',
  '2026-08-01',
  '15000000.00',
  '0.00'
);
const FEE = doc('JournalEntry', 'JV-1006', '2026-09-30', '0.00', '2000000.00');

const of = (
  party: string,
  documents: YearDoc[],
  sold: string,
  bought: string
) => ({
  party,
  sold,
  bought,
  documents,
});

export const RELATED_2026: RelatedYear = {
  year: 2026,
  from: '2026-01-01',
  to: '2026-12-31',
  currency: 'VND',
  preview: 'A preview: a Vietnamese accountant must review it.',
  parties: [
    {
      party: LENDER,
      country: 'Vietnam',
      taxId: '0101234567',
      letters: ['d'],
      since: '2026-03-01',
      until: null,
      missing: [],
      hasTransactions: true,
    },
    {
      party: QUIET,
      country: null,
      taxId: '0107654321',
      letters: ['g'],
      since: null,
      until: null,
      missing: ['country'],
      hasTransactions: false,
    },
    {
      party: PARENT,
      country: 'Singapore',
      taxId: null,
      letters: ['a', 'k'],
      since: null,
      until: null,
      missing: ['taxId'],
      hasTransactions: true,
    },
  ],
  rows: [
    { id: 'II', sold: '135000000.00', bought: '427000000.00', parties: [] },
    { id: '1', sold: '120000000.00', bought: '340000000.00', parties: [] },
    {
      id: '1.1',
      sold: '0.00',
      bought: '40000000.00',
      parties: [of(PARENT, [MACHINE], '0.00', '40000000.00')],
    },
    {
      id: '1.2',
      sold: '120000000.00',
      bought: '300000000.00',
      parties: [of(PARENT, [SALE, GOODS], '120000000.00', '300000000.00')],
    },
    {
      id: '2',
      sold: '0.00',
      bought: '85000000.00',
      parties: [of(PARENT, [ADVICE], '0.00', '50000000.00')],
    },
    {
      id: '2.4.2',
      sold: '0.00',
      bought: '35000000.00',
      parties: [of(LENDER, [INTEREST], '0.00', '35000000.00')],
    },
  ],
  toPlace: { sold: '15000000.00', bought: '52000000.00' },
  servicesToSort: {
    sold: '0.00',
    bought: '50000000.00',
    lines: [{ ...ADVICE, party: PARENT, item: 'Management advice' }],
  },
  accountantRows: ['2.1', '2.2', '2.3', '2.4.1', '2.5'],
  notPlaced: {
    sold: '15000000.00',
    bought: '2000000.00',
    lines: [
      { ...VAN, party: PARENT, item: 'Delivery van', why: 'otherIncome' },
      { ...FEE, party: LENDER, item: null, why: 'entry' },
    ],
  },
  notOnForm: {
    loans: [
      {
        party: LENDER,
        borrowed: '500000000.00',
        repaid: '100000000.00',
        lent: '0.00',
        collected: '0.00',
        documents: [
          {
            schemaName: 'JournalEntry',
            name: 'JV-1002',
            date: '2026-03-01',
            kind: 'borrowed',
            amount: '500000000.00',
          },
          {
            schemaName: 'JournalEntry',
            name: 'JV-1005',
            date: '2026-07-01',
            kind: 'repaid',
            amount: '100000000.00',
          },
        ],
      },
    ],
    capital: [
      {
        party: PARENT,
        account: '4111 - Contributed capital',
        debit: '0.00',
        credit: '900000000.00',
        documents: [
          {
            schemaName: 'JournalEntry',
            name: 'JV-1001',
            date: '2026-01-05',
            debit: '0.00',
            credit: '900000000.00',
          },
        ],
      },
    ],
  },
  likelyServices: [
    {
      item: 'Setup fee',
      sold: '0.00',
      bought: '20000000.00',
      lines: [
        {
          ...GOODS,
          party: PARENT,
          item: 'Setup fee',
          bought: '20000000.00',
        },
      ],
    },
  ],
  interestAccounts: { ticked: { paid: true, earned: false } },
  onAccruals: [
    {
      ...doc(
        'PurchaseInvoice',
        'PINV-1002',
        '2026-05-20',
        '0.00',
        '50000000.00'
      ),
      party: PARENT,
      item: 'Management advice',
    },
  ],
  severalParties: [
    {
      ...doc('JournalEntry', 'JV-1007', '2026-10-31', '0.00', '1500000.00'),
      parties: [LENDER],
      interestPaid: '6000000.00',
      interestEarned: '0.00',
      loans: [{ kind: 'borrowed', amount: '30000000.00' }],
      capital: [],
    },
  ],
  interestNoParty: {
    paid: '4000000.00',
    earned: '0.00',
    documents: [
      {
        schemaName: 'JournalEntry',
        name: 'JV-1003',
        date: '2026-04-30',
        paid: '4000000.00',
        earned: '0.00',
      },
    ],
  },
  sectionII: {
    revenue: { total: '18500000000.00' },
    revenueLimit: '50000000000.00',
    related: '562000000.00',
    relatedLimit: '30000000000.00',
  },
};

const NONE = { sold: '0.00', bought: '0.00' };
/** Everything has its row: nothing to place, nothing apart. */
export const RELATED_PLACED: RelatedYear = {
  ...RELATED_2026,
  rows: RELATED_2026.rows.map((r) =>
    r.id === 'II'
      ? { ...r, sold: '120000000.00', bought: '375000000.00' }
      : r.id === '2'
      ? { ...r, bought: '35000000.00', parties: [] }
      : r
  ),
  toPlace: NONE,
  servicesToSort: { ...NONE, lines: [] },
  notPlaced: { ...NONE, lines: [] },
  notOnForm: { loans: [], capital: [] },
  likelyServices: [],
  onAccruals: [],
  severalParties: [],
  interestNoParty: { paid: '0.00', earned: '0.00', documents: [] },
  sectionII: { ...RELATED_2026.sectionII, related: '495000000.00' },
};
/** Only products to check: the line at the top and section 3 for them. */
export const RELATED_CHECK: RelatedYear = {
  ...RELATED_PLACED,
  likelyServices: RELATED_2026.likelyServices,
};
/** Related, but nothing between them in the year. */
export const RELATED_QUIET: RelatedYear = {
  ...RELATED_PLACED,
  parties: RELATED_2026.parties.filter((p) => p.party === QUIET),
  rows: RELATED_2026.rows.map((r) => ({ ...r, ...NONE, parties: [] })),
  sectionII: { ...RELATED_2026.sectionII, related: '0.00' },
};
export const RELATED_NONE: RelatedYear = { ...RELATED_QUIET, parties: [] };
