/**
 * issue 105 (105-7): a private foundation's page, as the three views give
 * it, for a made-up foundation (synthetic: no real company's figures).
 */
import type {
  DistributionView,
  GrantDetail,
  GrantsView,
  ValuesView,
} from '../../src/lib/foundation';

const month = (asOf: string, value: string | null, extra = {}) => ({
  asOf,
  valued: value !== null,
  accounts: [
    {
      account: '1410 - Investments at cost',
      held: true,
      fairValue: value,
      source: value ? `Custodian A statement, ${asOf.slice(0, 7)}` : null,
      recordedBy: value ? 'Owner (synthetic)' : null,
    },
  ],
  total: value,
  missing: value ? [] : ['1410 - Investments at cost'],
  noBalance: [],
  ...extra,
});

export const FOUNDATION_VALUES: ValuesView = {
  fiscalYear: '2026',
  accounts: ['1410 - Investments at cost'],
  months: [
    month('2026-01-31', '412000.00'),
    month('2026-02-28', '415500.00'),
    month('2026-03-31', null),
  ],
  allValued: false,
};

export const FOUNDATION_DISTRIBUTION: DistributionView = {
  fiscalYear: '2026',
  fromDate: '2026-01-01',
  toDate: '2026-12-31',
  decided: true,
  yearInProgress: true,
  missing: {
    months: [],
    opening: null,
    otherAssets: false,
    acquisitionDebt: false,
  },
  partIX: {
    months: [
      { asOf: '2026-01-31', investments: '412000.00' },
      { asOf: '2026-02-28', investments: '415500.00' },
    ],
    line6: '20500.00',
    shortYear: null,
  },
  partX: { line2c: '310.00' },
  partXII: {
    line4a: '2000.00',
    line4d: '6000.00',
    line5: '1500.00',
    line6f: '12690.00',
    line8: '1500.00',
  },
  warnings: [{ kind: 'due' }, { kind: 'expiring' }],
  due: {
    year: '2025',
    by: '2026-12-31',
    amount: '9000.00',
    distributed: '2000.00',
    left: '7000.00',
  },
  expiring: { year: '2021', amount: '1500.00' },
  otherAssetAccounts: ['1500 - Program-related loans'],
  debtAccounts: [],
  previousYear: { year: '2025', decided: true },
  stated: {
    openingRecordable: true,
    opening: {
      amount: '9000.00',
      excess: [{ year: '2021', amount: '1500.00' }],
      source: "Preparer's worksheet for the 2025 return",
      recordedBy: 'Owner (synthetic)',
    },
    otherAssets: null,
    acquisitionDebt: null,
  },
};

/** Not worked out yet: a month and line 1c missing, the opening not stated. */
export const FOUNDATION_CANT_YET: DistributionView = {
  ...FOUNDATION_DISTRIBUTION,
  decided: false,
  missing: {
    months: ['2026-03'],
    opening: 'notStated',
    otherAssets: true,
    acquisitionDebt: false,
  },
  partXII: {
    line4a: null,
    line4d: null,
    line5: null,
    line6f: null,
    line8: null,
  },
  warnings: [],
  due: null,
  expiring: null,
  previousYear: null,
  stated: {
    openingRecordable: true,
    opening: null,
    otherAssets: null,
    acquisitionDebt: null,
  },
};

export const FOUNDATION_GRANTS: GrantsView = {
  totals: {
    counted: 2,
    awaiting: 1,
    approved: '45000.00',
    paid: '20000.00',
    reduced: '0.00',
    left: '25000.00',
    waiting: '5000.00',
  },
  grants: [
    {
      grant: 'GR-0001',
      grantee: 'Reading Bridge (synthetic)',
      purpose: 'After-school reading programme',
      approvedOn: '2026-03-10',
      amount: '30000.00',
      paid: '15000.00',
      reduced: '0.00',
      left: '15000.00',
      waiting: '5000.00',
      awaiting: false,
    },
    {
      grant: 'GR-0002',
      grantee: 'River Clinic (synthetic)',
      purpose: 'Mobile clinic fuel',
      approvedOn: '2026-04-02',
      amount: '15000.00',
      paid: '5000.00',
      reduced: '0.00',
      left: '10000.00',
      waiting: '0.00',
      awaiting: false,
    },
    {
      grant: 'GR-0003',
      grantee: 'Hill School (synthetic)',
      purpose: 'Library books',
      approvedOn: '2026-05-20',
      amount: '8000.00',
      paid: '0.00',
      reduced: '0.00',
      left: '8000.00',
      waiting: '0.00',
      awaiting: true,
      rejected: true,
    },
  ],
};

export const FOUNDATION_GRANT_DETAIL: GrantDetail = {
  ...FOUNDATION_GRANTS.grants[0],
  entries: [
    {
      kind: 'commitment',
      entry: 'JV-1004',
      date: '2026-03-10',
      amount: '30000.00',
      state: 'posted',
    },
    {
      kind: 'payment',
      entry: 'PAY-1010',
      date: '2026-04-15',
      amount: '15000.00',
      state: 'posted',
    },
    {
      kind: 'payment',
      entry: 'PAY-1021',
      date: '2026-06-30',
      amount: '5000.00',
      state: 'waiting',
    },
  ],
};
