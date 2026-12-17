/** issue 116 (task vn12): synthetic answers for a micro-enterprise's owner. */
import type { MicroSize, MicroUntaken } from '../../src/lib/microOwner';

const entry = (
  n: number,
  date: string,
  accounts: string[],
  amount: string,
  party: string | null = null
) => ({
  date,
  referenceType: 'JournalEntry',
  referenceName: `JV-SAMPLE-${1000 + n}`,
  accounts,
  amount,
  party,
  optional: [],
});

/** As ui/gallery/demo.ts's: a sample imports nothing from outside sample/. */
const LONG_WORD = 'Rückerstattungsbescheinigungsverfahrensdokumentation';

export const UNTAKEN: MicroUntaken = {
  fromDate: '2027-01-01',
  toDate: '2027-12-31',
  spans: [{ fromDate: '2027-01-01', toDate: '2027-12-31', group: 1 }],
  total: 162,
  byOptionalBook: [
    { book: 'VN-S4a-DNSN', count: 84 },
    { book: 'VN-S4c-DNSN', count: 6 },
    { book: 'VN-S4d-DNSN', count: 1 },
  ],
  inNoBook: 73,
  entries: [
    entry(
      1,
      '2027-01-05',
      ['1121 - Tiền Việt Nam', '1111 - Tiền Việt Nam'],
      '40000000.00'
    ),
    entry(
      2,
      '2027-01-08',
      ['156 - Hàng hóa', '1111 - Tiền Việt Nam'],
      '12500000.00'
    ),
    entry(
      3,
      '2027-02-11',
      ['6422 - Chi phí quản lý doanh nghiệp', '1121 - Tiền Việt Nam'],
      '3200000.00',
      'Điện lực Mẫu'
    ),
  ],
  nextOffset: 50,
};
export const UNTAKEN_NONE: MicroUntaken = {
  ...UNTAKEN,
  total: 0,
  byOptionalBook: [],
  inNoBook: 0,
  entries: [],
  nextOffset: null,
};
export const UNTAKEN_OPTIONAL: MicroUntaken = {
  ...UNTAKEN,
  total: 1,
  byOptionalBook: [{ book: 'VN-S4d-DNSN', count: 1 }],
  inNoBook: 0,
  entries: [],
  nextOffset: null,
};
export const UNTAKEN_LONG: MicroUntaken = {
  ...UNTAKEN,
  nextOffset: null,
  entries: [
    {
      ...entry(
        9,
        '2027-03-31',
        ['1121', '1111', '133', '242', '3341'],
        '123456789012.00'
      ),
      referenceName: `JV-${LONG_WORD.repeat(2)}`,
      party: LONG_WORD.repeat(2),
    },
  ],
};

const LIMITS = [
  {
    sector: 'agricultureIndustryConstruction',
    revenue: '3000000000',
    capital: '3000000000',
    headcount: 10,
  },
  {
    sector: 'tradeServices',
    revenue: '10000000000',
    capital: '3000000000',
    headcount: 10,
  },
];
export const SIZE_INDUSTRY: MicroSize = {
  asOf: '2028-03-15',
  lastYear: {
    fromDate: '2027-01-01',
    toDate: '2027-12-31',
    revenue: '4000000000.00',
    capital: '6000000000.00',
    capitalAsOf: '2027-12-31',
    anySector: false,
  },
  thisYear: null,
  keepsUntil: '2028-12-31',
  changeFrom: '2029-01-01',
  limits: LIMITS,
};
export const SIZE_ANY: MicroSize = {
  ...SIZE_INDUSTRY,
  thisYear: {
    fromDate: '2028-01-01',
    toDate: '2028-03-15',
    revenue: '11000000000.00',
    capital: '17000000000.00',
    capitalAsOf: '2028-03-15',
    anySector: true,
  },
};
export const SIZE_CAPITAL: MicroSize = {
  ...SIZE_INDUSTRY,
  lastYear: { ...SIZE_INDUSTRY.lastYear!, revenue: null, anySector: true },
};
