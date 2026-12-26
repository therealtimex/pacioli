/**
 * issue 109 (task vn11): months of the contractor tax return as
 * `POST /api/view/fct-return` answers them, for the gallery and
 * ui/tests/testContractorReturnPage.spec.ts. Synthetic.
 */
import type {
  FctLink,
  FctLinkEntry,
  FctOtherForm,
  FctReturn,
  FctReturnContractor,
  FctUndecided,
  FctUnlinked,
} from '../src/lib/fctReturn';

export const HARBOR = 'Harbor Consulting (sample)';
export const DELTA = 'Delta Design (sample)';
export const ORION = 'Orion Leasing (sample)';
export const QUIET = 'Quiet Studio (sample)';

export const harbor: FctReturnContractor = {
  party: HARBOR,
  movement: true,
  vatGroup: 'services',
  citLine: 'services',
  priceIncludesTax: true,
  columns: {
    '5': '90000000.00',
    '7': '100000000.00',
    '8': 5,
    '9': '5000000.00',
    '10': '100000000.00',
    '11': 5,
    '12': '0.00',
    '13': '5000000.00',
    '14': '10000000.00',
  },
  payments: [
    {
      schemaName: 'JournalEntry',
      name: 'JV-1012',
      date: '2026-08-12',
      paid: '90000000.00',
      dueOn: '2026-08-24',
    },
  ],
  withholdings: [
    {
      schemaName: 'JournalEntry',
      name: 'JV-1012',
      date: '2026-08-12',
      vat: '5000000.00',
      cit: '5000000.00',
    },
  ],
  ledger: { vat: '5000000.00', cit: '5000000.00', ties: true },
};
/** Two payments, a price before tax, and no VAT in the books. */
export const orion: FctReturnContractor = {
  party: ORION,
  movement: true,
  vatGroup: 'services',
  citLine: 'machineryLease',
  priceIncludesTax: false,
  columns: {
    '5': '180000000.00',
    '7': '200000000.00',
    '8': 5,
    '9': '10000000.00',
    '10': '200000000.00',
    '11': 5,
    '12': '4000000.00',
    '13': '6000000.00',
    '14': '16000000.00',
  },
  payments: [
    {
      schemaName: 'Payment',
      name: 'PAY-1003',
      date: '2026-08-05',
      paid: '100000000.00',
      dueOn: '2026-08-17',
    },
    {
      schemaName: 'Payment',
      name: 'PAY-1007',
      date: '2026-08-26',
      paid: '80000000.00',
      dueOn: '2026-09-07',
    },
  ],
  withholdings: [
    {
      schemaName: 'JournalEntry',
      name: 'JV-1015',
      date: '2026-08-26',
      vat: '0.00',
      cit: '6000000.00',
    },
  ],
  ledger: { vat: '0.00', cit: '6000000.00', ties: false },
};
export const delta: FctUndecided = {
  party: DELTA,
  movement: true,
  missing: ['citLine'],
  paid: '45000000.00',
  payments: [
    {
      schemaName: 'Payment',
      name: 'PAY-1005',
      date: '2026-08-18',
      paid: '45000000.00',
      dueOn: '2026-08-28',
    },
  ],
  withholdings: [],
};

/** Its CIT line takes in reinsurance, which has a form of its own. */
export const REINSURER = 'Beta Reinsurance (sample)';
export const reinsurer: FctReturnContractor = {
  ...harbor,
  party: REINSURER,
  citLine: 'securitiesReinsurance',
  securitiesKind: null,
};
/** Decided: its tax goes on the other form. */
export const onOther: FctOtherForm = {
  party: REINSURER,
  movement: true,
  paid: harbor.columns['5'],
  payments: harbor.payments,
};

/** Paid on the month's last day, its tax recorded the month after. */
export const late: FctReturnContractor = {
  ...harbor,
  columns: {
    ...harbor.columns,
    '7': '90000000.00',
    '9': '4500000.00',
    '10': '90000000.00',
    '13': '4500000.00',
    '14': '9000000.00',
  },
  withholdings: [],
  ledger: { vat: '0.00', cit: '0.00', ties: false },
};
/** The month after: the tax entry alone. */
export const taxAlone: FctReturnContractor = {
  ...harbor,
  columns: {
    ...harbor.columns,
    '5': '0.00',
    '7': '10000000.00',
    '9': '500000.00',
    '10': '10000000.00',
    '13': '500000.00',
    '14': '1000000.00',
  },
  payments: [],
  ledger: { vat: '5000000.00', cit: '5000000.00', ties: false },
};

/** Paid twice, the tax in an entry of its own: which payment is it for? */
export const apart: FctUnlinked = {
  party: HARBOR,
  reason: 'TAX_APART',
  booksClosed: false,
  paid: harbor.columns['5'],
  payments: harbor.payments,
  withholdings: [
    {
      schemaName: 'JournalEntry',
      name: 'JV-1019',
      date: '2026-08-30',
      vat: '5000000.00',
      cit: '5000000.00',
    },
  ],
  otherPayments: [
    { schemaName: 'JournalEntry', name: 'JV-1017', date: '2026-08-27' },
  ],
};
/** No tax recorded for it in the month, and the books are closed. */
export const unrecorded: FctUnlinked = {
  ...apart,
  reason: 'TAX_NOT_RECORDED',
  booksClosed: true,
  withholdings: [],
  otherPayments: [],
};

export const MONTH: FctReturn = {
  period: '2026-08',
  fromDate: '2026-08-01',
  toDate: '2026-08-31',
  dueOn: '2026-09-21',
  declareByMonth: { inForce: false, periods: [] },
  currency: 'VND',
  contractors: [harbor],
  totals: {
    '9': '5000000.00',
    '12': '0.00',
    '13': '5000000.00',
    '14': '10000000.00',
  },
  undecided: [],
  otherForm: [],
  possibleContractors: [],
  ledger: {
    vatAccount: '3331',
    citAccount: '3334',
    ties: true,
    unattributed: [],
    sharedEntries: [],
  },
  vatCut: 'x',
};
/** One payment's own return. */
export const ONE: FctReturn = {
  ...MONTH,
  payment: {
    schemaName: 'JournalEntry',
    name: 'JV-1012',
    date: '2026-08-12',
    dueOn: '2026-08-24',
  },
  unlinked: [],
};
const NONE = { '9': '0.00', '12': '0.00', '13': '0.00', '14': '0.00' };
export const ONE_WITHOUT: FctReturn = {
  ...ONE,
  contractors: [],
  totals: NONE,
  unlinked: [apart],
};
/** Everything at once: three paid, one left out, one that differs. */
export const BUSY: FctReturn = {
  ...MONTH,
  contractors: [
    harbor,
    orion,
    {
      ...harbor,
      party: QUIET,
      movement: false,
      payments: [],
      withholdings: [],
    },
  ],
  totals: {
    '9': '15000000.00',
    '12': '4000000.00',
    '13': '11000000.00',
    '14': '26000000.00',
  },
  undecided: [delta],
  possibleContractors: Array.from({ length: 7 }, (_, i) => ({
    party: `Overseas Supplier ${i + 1} (sample)`,
    currency: 'USD',
    paid: `${(i + 1) * 12}000000.00`,
    payments: [],
  })),
  ledger: {
    ...MONTH.ledger,
    ties: false,
    unattributed: [
      {
        schemaName: 'JournalEntry',
        name: 'JV-1021',
        date: '2026-08-28',
        amount: '2500000.00',
        account: '3334',
      },
    ],
    sharedEntries: [
      {
        schemaName: 'JournalEntry',
        name: 'JV-1019',
        date: '2026-08-22',
        parties: [HARBOR, ORION],
      },
    ],
  },
};
/** Nobody marked was paid; the books still have something to look at. */
export const EMPTY: FctReturn = {
  ...MONTH,
  contractors: [],
  totals: { '9': '0.00', '12': '0.00', '13': '0.00', '14': '0.00' },
  possibleContractors: BUSY.possibleContractors.slice(0, 2),
  ledger: {
    ...MONTH.ledger,
    ties: false,
    unattributed: BUSY.ledger.unattributed,
  },
};
/** Books in dollars: the form in đồng, the books' side in dollars. */
export const USD: FctReturn = {
  ...MONTH,
  contractors: [
    {
      ...harbor,
      ledger: {
        vat: '190.00',
        cit: '196.08',
        currency: 'USD',
        expectedVat: '196.08',
        expectedCit: '196.08',
        ties: false,
      },
    },
  ],
  ledger: { ...MONTH.ledger, currency: 'USD', ties: false },
  vndFrom: {
    documents: [
      {
        referenceType: 'JournalEntry',
        referenceName: 'JV-1012',
        rate: '25500',
        history: [
          { rate: '25400', source: 'Bank, 12 August' },
          { rate: '25500', source: 'Bank, 12 August, corrected' },
        ],
      },
    ],
  },
};

/* ---- vn11 (Product/UX ask 16): which payment a tax entry is for ---- */
const je = (name: string) => ({ schemaName: 'JournalEntry', name });
/** Two payments and two tax entries of their own: which is whose? */
export const LINK_ENTRIES: FctLinkEntry[] = [
  {
    withholding: { ...je('JV-1019'), date: '2026-08-30' },
    vat: '5000000.00',
    cit: '5000000.00',
    linkedTo: null,
    choices: [
      { ...je('JV-1012'), date: '2026-08-12', paid: '90000000.00' },
      { ...je('JV-1017'), date: '2026-08-27', paid: '45000000.00' },
    ],
  },
  {
    withholding: { ...je('JV-1020'), date: '2026-08-31' },
    vat: '2500000.00',
    cit: '2500000.00',
    linkedTo: null,
    choices: [
      { ...je('JV-1012'), date: '2026-08-12', paid: '90000000.00' },
      { ...je('JV-1017'), date: '2026-08-27', paid: '45000000.00' },
    ],
  },
];
/** The same, with JV-1019 linked to this payment. */
export const LINKED_ENTRIES: FctLinkEntry[] = [
  { ...LINK_ENTRIES[0], linkedTo: je('JV-1012') },
];
export const TAX_LINK: FctLink = {
  party: HARBOR,
  withholding: { ...je('JV-1019'), date: '2026-08-30' },
  payment: { ...je('JV-1012'), date: '2026-08-12' },
  savedOn: '2026-12-18',
  actionId: 'APA-0431',
};
/** Two tax entries the question offers, and one shared it can't. */
export const apartTwo: FctUnlinked = {
  ...apart,
  withholdings: [
    ...apart.withholdings,
    {
      schemaName: 'JournalEntry',
      name: 'JV-1020',
      date: '2026-08-31',
      vat: '2500000.00',
      cit: '2500000.00',
    },
    {
      schemaName: 'JournalEntry',
      name: 'JV-1018',
      date: '2026-08-28',
      vat: '1000000.00',
      cit: '1000000.00',
      shared: true,
    },
  ],
};
/** One payment's page, before the owner says which payment. */
export const ONE_ASK: FctReturn = {
  ...ONE_WITHOUT,
  payment: {
    ...ONE.payment!,
    linkedTax: [],
    linkQuestion: [{ party: HARBOR, entries: LINK_ENTRIES }],
  },
  unlinked: [apartTwo],
};
/** After: its tax is in JV-1019, as the owner said. */
export const ONE_LINKED: FctReturn = {
  ...ONE,
  payment: {
    ...ONE.payment!,
    linkedTax: [TAX_LINK],
    linkQuestion: [
      { party: HARBOR, entries: [LINKED_ENTRIES[0], LINK_ENTRIES[1]] },
    ],
  },
};
/** September: paid on the 30th, its tax posted 2 October, linked (C). */
export const MOVED_IN: FctReturn = {
  ...MONTH,
  period: '2026-09',
  contractors: [
    {
      ...harbor,
      payments: [
        {
          ...harbor.payments[0],
          name: 'JV-1004',
          date: '2026-09-30',
          dueOn: '2026-10-12',
        },
      ],
      withholdings: [
        {
          ...je('JV-1006'),
          date: '2026-10-02',
          vat: '5000000.00',
          cit: '5000000.00',
          linkedTo: je('JV-1004'),
          linkedOn: '2026-12-18',
          postedIn: '2026-10',
        },
      ],
    },
  ],
  taxLinks: {
    here: [],
    linkedIn: [
      {
        party: HARBOR,
        withholding: { ...je('JV-1006'), date: '2026-10-02' },
        payment: { ...je('JV-1004'), date: '2026-09-30' },
        savedOn: '2026-12-18',
        actionId: 'APA-0431',
        vatStaysIn: '2026-10',
      },
    ],
    linkedOut: [],
    stale: [],
  },
};
/** October: the entry went to September; nothing else of Harbor's (D). */
export const MOVED_OUT: FctReturn = {
  ...MONTH,
  period: '2026-10',
  contractors: [],
  totals: NONE,
  taxLinks: {
    here: [],
    linkedIn: [],
    linkedOut: MOVED_IN.taxLinks!.linkedIn,
    stale: [],
  },
};
/** A month with a link that no longer holds (the entry was cancelled). */
/**
 * JV-1019 was cancelled after its link was saved (Product/UX ask 17 S4-2:
 * as the page would have it): August has no tax for Harbor's payment, so no
 * figures, and JV-1019 is no longer among its tax entries.
 */
export const LOST: FctReturn = {
  ...MONTH,
  contractors: [],
  totals: { '9': '0.00', '12': '0.00', '13': '0.00', '14': '0.00' },
  unlinked: [
    {
      ...apart,
      reason: 'TAX_NOT_RECORDED',
      withholdings: [],
      otherPayments: [],
    },
  ],
  taxLinks: {
    here: [],
    linkedIn: [],
    linkedOut: [],
    stale: [
      {
        ...TAX_LINK,
        why: 'JV-1019 is no longer posted in the month of JV-1012 or the next',
        reason: 'withholdingGone',
      },
    ],
  },
};
/** issue 382: goods with a price of their own, a row beside the services. */
export const GOODS_APART: FctReturn = {
  ...MONTH,
  contractors: [
    {
      ...harbor,
      columns: {
        '5': '900000.00',
        '7': '1000000.00',
        '8': 5,
        '9': '50000.00',
        '10': '1000000.00',
        '11': 5,
        '12': '0.00',
        '13': '50000.00',
        '14': '100000.00',
      },
      goods: {
        columns: {
          '5': '2970000.00',
          '7': '3000000.00',
          '8': 0,
          '9': '0.00',
          '10': '3000000.00',
          '11': 1,
          '12': '0.00',
          '13': '30000.00',
          '14': '30000.00',
        },
      },
      payments: [{ ...harbor.payments[0], paid: '3870000.00' }],
      ledger: { vat: '50000.00', cit: '80000.00', ties: true },
    },
  ],
  totals: {
    '9': '50000.00',
    '12': '0.00',
    '13': '80000.00',
    '14': '130000.00',
  },
};
