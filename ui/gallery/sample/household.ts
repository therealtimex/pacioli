/**
 * issue 112: a household business's page, as GET /api/view/household gives
 * it, for a made-up café (synthetic: no real company's figures). The duty
 * and rule words are the server's (regional/vnHousehold.ts), shortened.
 */
import type {
  HouseholdThreshold,
  HouseholdView,
  RevenueBook,
} from '../../src/lib/household';

const RULE = {
  en: "Near: revenue for the year to date at 80% of the threshold or more (Pacioli's own warning, not a rule of law).",
  vi: 'Sắp đến ngưỡng: doanh thu từ đầu năm đạt từ 80% ngưỡng trở lên (cảnh báo của Pacioli, không phải quy định pháp luật).',
  pl: 'Blisko progu: przychód od początku roku wynosi co najmniej 80% progu (ostrzeżenie Pacioli, nie przepis prawa).',
};
const DUTY = {
  en: "Revenue over 1 billion đồng a year: issue e-invoices with the tax authority's code, or e-invoices generated from a cash register connected to the tax authority. A household at or under 1 billion last year that passes it this year registers within 30 days of the end of the quarter in which it passed (Decree 141/2026 Art. 1(2)).",
  vi: 'Doanh thu trên 01 tỷ đồng/năm: sử dụng hóa đơn điện tử có mã của cơ quan thuế, hoặc hóa đơn điện tử khởi tạo từ máy tính tiền có kết nối chuyển dữ liệu với cơ quan thuế. Đăng ký trong thời gian 30 ngày kể từ ngày cuối cùng của kỳ tính thuế có doanh thu vượt (Nghị định 141/2026, Điều 1 khoản 2).',
  pl: 'Przychód powyżej 1 mld đồng rocznie: e-faktury z kodem urzędu skarbowego albo z kasy fiskalnej połączonej z urzędem. Rejestracja w ciągu 30 dni od ostatniego dnia okresu podatkowego, w którym przekroczono próg (Dekret 141/2026 art. 1 ust. 2).',
};
/** issue 140 (task hh6): Decree 254's triggers, shortened. */
const OTHER_TRIGGERS = {
  en: 'From 1 July 2026, whatever your revenue: selling an asset whose ownership or use must be registered also needs these e-invoices (Decree 254/2026 Art. 6(1)(d)); selling straight to consumers in retail, food and drink, hotels and similar sectors means e-invoices from a cash register (Art. 6(1)(c)).',
  vi: 'Từ ngày 01/07/2026, không phụ thuộc doanh thu: hộ bán tài sản phải đăng ký quyền sở hữu, quyền sử dụng cũng phải áp dụng hóa đơn điện tử này (Nghị định 254/2026, Điều 6 khoản 1 điểm d); hộ bán lẻ, ăn uống, khách sạn và các ngành tương tự bán trực tiếp đến người tiêu dùng sử dụng hóa đơn điện tử từ máy tính tiền (điểm c).',
  pl: 'Od 1 lipca 2026, bez względu na przychód: sprzedaż składnika podlegającego rejestracji też wymaga tych e-faktur (dekret 254/2026 art. 6 ust. 1 lit. d); sprzedaż bezpośrednio konsumentom w detalu, gastronomii, hotelach i podobnych branżach oznacza e-faktury z kasy fiskalnej (lit. c).',
};
/** issue 140: crossed on 15 November, in Q4 2026: register by 30/01/2027. */
const REGISTRATION = {
  period: {
    key: '2026-Q4',
    from: '2026-10-01',
    to: '2026-12-31',
    words: { en: 'Q4 2026', vi: 'quý IV/2026', pl: 'IV kwartał 2026' },
  },
  by: '2027-01-30',
  basis:
    'Decree 141/2026/NĐ-CP Art. 1(2) (Decree 68/2026 Art. 8(5)(c)); the quarter: Decree 68/2026 Art. 10(1)',
  words: {
    en: 'Register for e-invoices by 30/01/2027: 30 days after the end of Q4 2026.',
    vi: 'Đăng ký sử dụng hóa đơn điện tử chậm nhất ngày 30/01/2027: 30 ngày kể từ ngày cuối cùng của quý IV/2026.',
    pl: 'Zarejestruj się do e-faktur do 30/01/2027: 30 dni od końca IV kwartał 2026.',
  },
};
const TABLE: HouseholdThreshold['table'] = [
  {
    amount: '500000000.00',
    from: '2026-01-01',
    inForce: false,
    basis: 'Decree 68/2026/NĐ-CP as issued (Art. 3 and others)',
    basisWords: {
      en: 'Decree 68/2026/NĐ-CP as issued',
      vi: 'Nghị định 68/2026/NĐ-CP (bản ban hành)',
      pl: 'Dekret 68/2026/NĐ-CP w pierwotnym brzmieniu',
    },
    url: '',
    note: 'Replaced from 1 January 2026 by Decree 141/2026.',
  },
  {
    amount: '1000000000.00',
    from: '2026-01-01',
    inForce: true,
    basis:
      'Decree 141/2026/NĐ-CP Art. 1(1), in force from 1 January 2026 (Art. 3)',
    basisWords: {
      en: 'Decree 141/2026/NĐ-CP, Art. 1(1), in force from 1 January 2026',
      vi: 'Nghị định 141/2026/NĐ-CP, Điều 1 khoản 1, hiệu lực từ 01/01/2026',
      pl: 'Dekret 141/2026/NĐ-CP, art. 1 ust. 1, obowiązuje od 1 stycznia 2026',
    },
    url: '',
    note: 'Replaces "500 triệu đồng" with "01 tỷ đồng" in Decree 68/2026.',
  },
];

const threshold = (over: Partial<HouseholdThreshold>): HouseholdThreshold => ({
  asOf: '2026-08-31',
  year: 2026,
  currency: 'VND',
  revenueToDate: '800000000.00',
  threshold: { ...TABLE[1] },
  table: TABLE,
  checked: { from: '2026-01-01', through: '2026-12-31' },
  remaining: '200000000.00',
  percentOfThreshold: 80,
  nearAt: '800000000.00',
  status: 'near',
  crossedOn: null,
  priorYear: { year: 2025, revenue: '0.00', over: false },
  months: [],
  rule: RULE,
  duty: {
    applies: false,
    words: DUTY,
    registration: null,
    otherTriggers: OTHER_TRIGGERS,
  },
  preview: true,
  note: 'Read-only preview.',
  ...over,
});

const book = (
  rows: [string, string, string][],
  total: string
): RevenueBook => ({
  book: {
    id: 'VN-S1a-HKD',
    name: {
      local: 'Sổ doanh thu bán hàng hóa, dịch vụ',
      en: 'Sales revenue book',
    },
    status: 'preview',
    statusNote:
      'Layout read from Circular 152/2025’s signed text in the Official Gazette (Công báo No. 51, 23/01/2026). Q-112-3 is open: till takings are one line per day.',
  },
  fromDate: '2026-08-01',
  toDate: '2026-08-31',
  currency: 'VND',
  columns: [
    {
      key: 'postingDate',
      code: 'A',
      label: { local: 'Ngày tháng', en: 'Date' },
      amount: false,
    },
    {
      key: 'description',
      code: 'B',
      label: { local: 'Diễn giải', en: 'Description' },
      amount: false,
    },
    {
      key: 'amount',
      code: '1',
      label: { local: 'Số tiền', en: 'Amount' },
      amount: true,
    },
  ],
  sections: [
    {
      key: 'location',
      heading: 'Địa điểm kinh doanh: Café Mẫu',
      rows: [
        ...rows.map(([postingDate, description, amount]) => ({
          kind: 'entry',
          cells: { postingDate, description, amount },
        })),
        {
          kind: 'total',
          cells: { postingDate: '', description: 'Tổng cộng', amount: total },
        },
      ],
    },
  ],
  checks: [
    {
      id: 'revenue-equals-ledger',
      label: {
        local: 'Tổng doanh thu = số phát sinh tài khoản doanh thu',
        en: 'The revenue = the ledger',
      },
      ties: true,
      differences: [],
    },
  ],
});

/** August: near the threshold (800 million, 80 %). */
export const HOUSEHOLD_NEAR: HouseholdView = {
  from: '2026-08-01',
  to: '2026-08-31',
  threshold: threshold({}),
  thresholdRefusal: null,
  taxStatus: {
    asOf: '2026-08-31',
    status: 'notSubject',
    effectiveFrom: '2026-01-01',
    words: {
      en: 'Not subject to VAT or PIT',
      vi: 'Không phải nộp thuế GTGT, thuế TNCN',
      pl: 'Niepodlegające VAT ani PIT',
      books: ['VN-S1a-HKD'],
    },
    history: [],
  },
  bookFor: { status: 'notSubject', book: 'VN-S1a-HKD', changes: [] },
  cash: {
    in: '100000000.00',
    out: '12500000.00',
    net: '87500000.00',
    note: 'Cash and bank (111, 112), per document.',
  },
  book: book(
    [
      [
        '2026-08-15',
        'Bán hàng tại quầy ngày 15/08/2026 (2 hóa đơn)',
        '100000000.00',
      ],
    ],
    '100000000.00'
  ),
};

/** November: over it since 15 November, the duty in words. */
export const HOUSEHOLD_CROSSED: HouseholdView = {
  ...HOUSEHOLD_NEAR,
  from: '2026-11-01',
  to: '2026-11-30',
  threshold: threshold({
    asOf: '2026-11-30',
    revenueToDate: '1100000000.00',
    remaining: '0.00',
    percentOfThreshold: 110,
    status: 'crossed',
    crossedOn: '2026-11-15',
    duty: {
      applies: true,
      words: DUTY,
      registration: REGISTRATION,
      otherTriggers: OTHER_TRIGGERS,
    },
  }),
  taxStatus: {
    ...HOUSEHOLD_NEAR.taxStatus,
    status: null,
    words: null,
    effectiveFrom: null,
  },
  bookFor: { status: null, book: null, changes: [] },
  book: book(
    [
      [
        '2026-11-15',
        'Bán hàng tại quầy ngày 15/11/2026 (2 hóa đơn)',
        '100000000.00',
      ],
    ],
    '100000000.00'
  ),
};

/** 2025: a year the threshold table lacks; a long description; no revenue. */
export const HOUSEHOLD_NO_YEAR: HouseholdView = {
  ...HOUSEHOLD_NEAR,
  from: '2025-01-01',
  to: '2025-12-31',
  threshold: null,
  thresholdRefusal: 'asOf: 2025 is not in the household threshold table.',
  book: book([], '0.00'),
};

/** issue 134: a business line with no sector group yet has no tax figure. */
const NOT_CONFIRMED = 'Chưa chọn nhóm ngành nghề';
const line = (
  key: string,
  heading: string,
  entries: [string, string, string, string][],
  total: string
) => ({
  key,
  heading,
  rows: [
    ...entries.map(([voucherNo, voucherDate, description, amount]) => ({
      kind: 'entry',
      cells: { voucherNo, voucherDate, description, amount },
    })),
    {
      kind: 'groupTotal',
      cells: { description: 'Tổng cộng (1)', amount: total },
    },
    {
      kind: 'groupVat',
      cells: { description: 'Thuế GTGT', amount: NOT_CONFIRMED },
    },
    {
      kind: 'groupPit',
      cells: { description: 'Thuế TNCN', amount: NOT_CONFIRMED },
    },
  ],
});

/**
 * task 112 v2: Q4, % of revenue: S2a-HKD by business line; issue 134: no
 * sector group chosen yet, so the tax rows say so.
 */
export const HOUSEHOLD_S2A: HouseholdView = {
  ...HOUSEHOLD_CROSSED,
  from: '2026-10-01',
  to: '2026-12-31',
  taxStatus: {
    asOf: '2026-12-31',
    status: 'revenuePercent',
    effectiveFrom: '2026-11-15',
    words: {
      en: 'VAT and PIT as a % of revenue',
      vi: 'Nộp thuế GTGT, thuế TNCN theo tỷ lệ % trên doanh thu',
      pl: 'VAT i PIT jako % przychodu',
      books: ['VN-S2a-HKD'],
    },
    history: [],
  },
  // task 112b: one status for the whole period (the split: HOUSEHOLD_SPLIT).
  bookFor: { status: 'revenuePercent', book: 'VN-S2a-HKD', changes: [] },
  book: {
    ...book([], '300000000.00'),
    book: {
      id: 'VN-S2a-HKD',
      name: {
        local: 'Sổ doanh thu bán hàng hóa, dịch vụ',
        en: 'Sales revenue book by sector group, with VAT and PIT',
      },
      status: 'preview',
      statusNote:
        'Layout read from Circular 152/2025’s signed text in the Official Gazette (Công báo No. 51, 23/01/2026). For a household paying VAT and PIT as a % of revenue (Art. 5): the revenue by sector group, each with its VAT and PIT (a preview).',
    },
    columns: [
      {
        key: 'voucherNo',
        code: 'A',
        label: { local: 'Số hiệu', en: 'Number' },
        amount: false,
      },
      {
        key: 'voucherDate',
        code: 'B',
        label: { local: 'Ngày tháng', en: 'Date' },
        amount: false,
      },
      {
        key: 'description',
        code: 'C',
        label: { local: 'Diễn giải', en: 'Description' },
        amount: false,
      },
      {
        key: 'amount',
        code: '1',
        label: { local: 'Số tiền', en: 'Amount' },
        amount: true,
      },
    ],
    sections: [
      line(
        'line|Bánh ngọt',
        '1. Ngành nghề: Bánh ngọt',
        [
          [
            '',
            '2026-10-15',
            'Bán hàng tại quầy ngày 15/10/2026',
            '40000000.00',
          ],
          [
            '',
            '2026-11-15',
            'Bán hàng tại quầy ngày 15/11/2026',
            '40000000.00',
          ],
          [
            '',
            '2026-12-15',
            'Bán hàng tại quầy ngày 15/12/2026',
            '40000000.00',
          ],
        ],
        '120000000.00'
      ),
      line(
        'line|Đồ uống',
        '2. Ngành nghề: Đồ uống',
        [
          [
            '',
            '2026-10-15',
            'Bán hàng tại quầy ngày 15/10/2026',
            '60000000.00',
          ],
          [
            '',
            '2026-11-15',
            'Bán hàng tại quầy ngày 15/11/2026',
            '60000000.00',
          ],
          [
            '',
            '2026-12-15',
            'Bán hàng tại quầy ngày 15/12/2026',
            '60000000.00',
          ],
        ],
        '180000000.00'
      ),
      {
        key: 'payable',
        heading: 'Tổng số thuế phải nộp',
        rows: [
          {
            kind: 'payableVat',
            cells: {
              description: 'Tổng số thuế GTGT phải nộp',
              amount: NOT_CONFIRMED,
            },
          },
          {
            kind: 'payablePit',
            cells: {
              description: 'Tổng số thuế TNCN phải nộp',
              amount: NOT_CONFIRMED,
            },
          },
        ],
      },
    ],
  },
};

/**
 * task 112b: the year 2026, not subject until 14 November, % of revenue
 * from 15 November: each status's own book for its own days (`parts`).
 */
export const HOUSEHOLD_SPLIT: HouseholdView = {
  ...HOUSEHOLD_S2A,
  from: '2026-01-01',
  to: '2026-12-31',
  bookFor: {
    status: 'revenuePercent',
    book: 'VN-S2a-HKD',
    changes: [{ status: 'revenuePercent', effectiveFrom: '2026-11-15' }],
  },
  parts: [
    {
      from: '2026-01-01',
      to: '2026-11-14',
      status: 'notSubject',
      book: 'VN-S1a-HKD',
      read: {
        ...book(
          [
            [
              '2026-03-15',
              'Bán hàng tại quầy ngày 15/03/2026 (2 hóa đơn)',
              '100000000.00',
            ],
          ],
          '100000000.00'
        ),
        fromDate: '2026-01-01',
        toDate: '2026-11-14',
      },
    },
    {
      from: '2026-11-15',
      to: '2026-12-31',
      status: 'revenuePercent',
      book: 'VN-S2a-HKD',
      read: {
        ...HOUSEHOLD_S2A.book,
        fromDate: '2026-11-15',
        toDate: '2026-12-31',
      },
    },
  ],
};
