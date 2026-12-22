/**
 * ui r144: synthetic 03/TNDN answers (get_cit_return, agent r184) for the
 * gallery and ui/tests/testUiR144.spec.ts. Made-up amounts, no real company.
 */
import type {
  CitReturn,
  CitReturnIndicator,
  CitReturnInterestCap,
} from '../../src/lib/citReturn';
import { VAT_RETURN_PREVIEW } from './vatReturn';

const LABELS: Record<string, string> = {
  A1: 'Tổng lợi nhuận kế toán trước thuế thu nhập doanh nghiệp',
  B1: 'Điều chỉnh tăng tổng lợi nhuận trước thuế thu nhập doanh nghiệp (B1 = B2+B3+B4+B5+B6+B7)',
  B4: 'Các khoản chi không được trừ khi xác định thu nhập chịu thuế',
  B8: 'Điều chỉnh giảm tổng lợi nhuận trước thuế thu nhập doanh nghiệp (B8 = B9+B10+B11+B12)',
  B13: 'Tổng thu nhập chịu thuế (B13 = A1 + B1 − B8)',
  B14: 'Thu nhập chịu thuế từ hoạt động sản xuất kinh doanh',
  C1: 'Thu nhập chịu thuế (C1 = B14)',
  C4: 'Thu nhập tính thuế (TNTT) (C4 = C1 − C2 − C3)',
  C6: 'TNTT sau khi đã trích lập quỹ khoa học công nghệ (C6 = C4 − C5 = C7 + C8)',
  C7: 'Thu nhập tính thuế áp dụng thuế suất phổ thông',
  C7a: 'Thuế suất phổ thông (%)',
  C8: 'Thu nhập tính thuế tính theo thuế suất không ưu đãi khác',
  C8a: 'Thuế suất không ưu đãi khác (%)',
  C9: 'Thuế TNDN từ hoạt động SXKD tính theo thuế suất không ưu đãi (C9 = C7 × C7a + C8 × C8a)',
  C17: 'Thuế TNDN phải nộp của hoạt động sản xuất kinh doanh (C17 = C9 − C10 − C14 − C15 − C16)',
  E: 'Số thuế TNDN phải nộp quyết toán trong kỳ (E = E1 + E2 + E5)',
  E1: 'Thuế TNDN của hoạt động sản xuất kinh doanh',
  G: 'Số thuế TNDN đã tạm nộp (G = G1 + G2 + G3 + G4 + G5)',
  G1: 'Thuế TNDN nộp thừa kỳ trước chuyển sang kỳ này',
  G2: 'Thuế TNDN đã tạm nộp trong năm',
  H: 'Chênh lệch giữa số thuế phải nộp và số thuế đã tạm nộp',
  H1: 'Chênh lệch … của hoạt động sản xuất kinh doanh (H1 = E1 + E5 − G2)',
  I: 'Số thuế TNDN còn phải nộp đến thời hạn nộp hồ sơ khai quyết toán thuế (I = E − G = I1 + I2)',
  I1: 'Thuế TNDN còn phải nộp của hoạt động sản xuất kinh doanh (I1 = E1 + E5 − G1 − G2)',
};
const NOT_FILLED: [string, string, string][] = [
  [
    'B2',
    'Các khoản điều chỉnh tăng doanh thu',
    'revenue adjustments for tax: not marked in the books',
  ],
  [
    'B3',
    'Chi phí của phần doanh thu điều chỉnh giảm',
    'not marked in the books',
  ],
  [
    'B5',
    'Thuế thu nhập đã nộp cho phần thu nhập nhận được ở nước ngoài',
    'tax paid abroad (03-4): not in the books',
  ],
  [
    'B6',
    'Điều chỉnh tăng lợi nhuận do xác định giá thị trường đối với giao dịch liên kết',
    'related-party pricing: not in the books',
  ],
  [
    'B7',
    'Các khoản điều chỉnh làm tăng lợi nhuận trước thuế khác',
    'not marked in the books',
  ],
  [
    'B9',
    'Giảm trừ các khoản doanh thu đã tính thuế năm trước',
    'not marked in the books',
  ],
  [
    'B10',
    'Chi phí của phần doanh thu điều chỉnh tăng',
    'not marked in the books',
  ],
  [
    'B11',
    'Chi phí lãi vay không được trừ kỳ trước được chuyển sang kỳ này',
    'related-party interest cap: not in the books',
  ],
  [
    'B12',
    'Các khoản điều chỉnh làm giảm lợi nhuận trước thuế khác (B12a: nghiên cứu và phát triển)',
    'not marked in the books',
  ],
  [
    'B15',
    'Thu nhập chịu thuế từ hoạt động chuyển nhượng BĐS',
    'real estate apart (03-5): the books don’t tell it; all taxable income is in B14',
  ],
  ['C2', 'Thu nhập miễn thuế', 'exempt income: not marked in the books'],
  [
    'C3',
    'Chuyển lỗ và bù trừ lãi, lỗ (C3a, C3b)',
    'losses carried forward (03-2): from earlier years’ finalisations, not the books',
  ],
  [
    'C5',
    'Trích lập quỹ khoa học công nghệ',
    'the science and technology fund (03-6)',
  ],
  ['C10', 'Thuế TNDN được ưu đãi (C11, C12, C13)', 'incentives (03-3A/3C/3D)'],
  ['C14', 'Thuế TNDN được miễn, giảm theo Hiệp định thuế', 'tax treaties'],
  ['C15', 'Thuế TNDN được miễn, giảm theo từng thời kỳ', 'not in the books'],
  [
    'C16',
    'Thuế TNDN đã nộp đối với thu nhập ở nước ngoài được trừ',
    'tax paid abroad (03-4)',
  ],
  [
    'D',
    'Thuế TNDN phải nộp từ hoạt động chuyển nhượng BĐS (D1–D8)',
    'real estate (03-5)',
  ],
  [
    'E2',
    'Thuế TNDN từ hoạt động chuyển nhượng BĐS (E3, E4)',
    'real estate (03-5, 03-9)',
  ],
  ['E5', 'Thuế TNDN phải nộp khác (E6)', 'not in the books'],
  [
    'G3',
    'Thuế TNDN nộp thừa kỳ trước của hoạt động chuyển nhượng BĐS',
    'real estate',
  ],
  [
    'G4',
    'Thuế TNDN đã tạm nộp trong năm của hoạt động chuyển nhượng BĐS',
    'real estate',
  ],
  [
    'G5',
    'Thuế TNDN đã tạm nộp … chuyển nhượng cơ sở hạ tầng, nhà có thu tiền theo tiến độ',
    'real estate by progress (03-9)',
  ],
];
const APPENDICES = [
  '03-2/TNDN losses carried forward (p. 274)',
  '03-3A, 03-3C, 03-3D/TNDN incentives',
  '03-4/TNDN tax paid abroad',
  '03-5/TNDN real-estate transfers',
  '03-6/TNDN the science and technology fund',
  '03-8, 03-8A, 03-8B, 03-8C/TNDN allocation to provinces',
  '03-9/TNDN provisional tax on real estate collected by progress (p. 298)',
];

const SOURCE = {
  read: 'Circular 89/2026/TT-BTC, the signed text: form 03/TNDN pp. 270–273 (indicators and formulas; note 3 on G2), appendices pp. 274–299',
  rates:
    'Decree 320/2025/NĐ-CP, Art. 11 (consolidated text 19/VBHN-BTC, Official Gazette No. 338, 19 June 2026, pp. 69–70)',
};
const ORDER = [
  'A1',
  'B1',
  'B4',
  'B8',
  'B13',
  'B14',
  'C1',
  'C4',
  'C6',
  'C7',
  'C7a',
  'C8',
  'C8a',
  'C9',
  'C17',
  'E',
  'E1',
  'G',
  'G1',
  'G2',
  'H',
  'H1',
  'I',
  'I1',
];
/** The indicators in the form's order from values and extras by id. */
function indicators(
  v: Record<string, string | number | null>,
  extra: Record<string, Partial<CitReturnIndicator>> = {}
): CitReturnIndicator[] {
  return ORDER.map((id) => ({
    id,
    label: LABELS[id],
    value: v[id] ?? '0.00',
    basis: id === 'C7a' ? 'read' : 'books',
    ...(id === 'A1' ? { from: 'B02-DNN line 50' } : {}),
    ...(id === 'G1' ? { from: 'an overpayment on 3334 at 1 January' } : {}),
    ...(id === 'B4'
      ? {
          notChecked:
            "Pacioli doesn't check purchases of 5 million đồng or more paid in cash. They may not be deductible (Decree 320/2025 Art. 9(1), amended by Decree 441/2026). Ask your accountant.",
        }
      : {}),
    ...(extra[id] ?? {}),
  }));
}
const WINDOW = {
  from: '2026-01-01',
  to: '2027-03-31',
  note: 'Circular 89/2026 form 03/TNDN note 3',
};
const base = {
  preview: VAT_RETURN_PREVIEW,
  form: '03/TNDN',
  year: 2026,
  period: { from: '2026-01-01', to: '2026-12-31' },
  deadline: {
    dueOn: '2027-03-31',
    lawDay: '2027-03-31',
    onHoliday: false,
    source: 'Decree 252/2026/NĐ-CP Art. 10(5)(a)',
    note: 'A Saturday or Sunday is already moved to Monday here …',
  },
  source: SOURCE,
  currency: 'VND',
  notFilled: NOT_FILLED.map(([id, label, why]) => ({
    id,
    label,
    why,
    value: null,
  })),
  appendices: APPENDICES.map((form) => ({
    form,
    filled: false,
    why: 'The books don’t tell it: an accountant prepares it where it applies.',
  })),
  note: 'From the books for 2026: B02-DNN, 3334 and the accounts named.',
};

/** A profit, a fine on 811-01 not deductible, still 46 million to pay. */
export const CIT_RETURN_PAYABLE: CitReturn = {
  ...base,
  indicators: indicators(
    {
      A1: '1200000000.00',
      B1: '30000000.00',
      B4: '30000000.00',
      B13: '1230000000.00',
      B14: '1230000000.00',
      C1: '1230000000.00',
      C4: '1230000000.00',
      C6: '1230000000.00',
      C7: '1230000000.00',
      C7a: 20,
      C8a: null,
      C9: '246000000.00',
      C17: '246000000.00',
      E: '246000000.00',
      E1: '246000000.00',
      G: '200000000.00',
      G2: '200000000.00',
      H: '46000000.00',
      H1: '46000000.00',
      I: '46000000.00',
      I1: '46000000.00',
    },
    {
      B4: {
        accounts: [
          { code: '811-01', amount: '30000000.00', accounts: ['811-01'] },
        ],
      },
      G2: {
        payments: [
          { name: 'JV-2026-0041', date: '2026-04-28', forYear: '60000000.00' },
          { name: 'JV-2026-0102', date: '2026-07-29', forYear: '70000000.00' },
          { name: 'JV-2026-0163', date: '2026-10-29', forYear: '70000000.00' },
        ],
        window: WINDOW,
      },
    }
  ),
  result: { kind: 'payable', amount: '46000000.00' },
  loss: null,
  provisional: {
    share: {
      percent: 80,
      basis: 'read',
      of: 'annualFinalised',
      amount: '196800000.00',
    },
    meetsShare: true,
    issues: [],
  },
  issues: [
    {
      code: 'CIT_RATE_CHECK',
      why: 'lower',
      basis: 'read',
      priorYear: 2025,
      priorYearTotal: '18500000000',
      months: 12,
      pointsTo: 17,
      stated: null,
      message: '2025’s total revenue on the books is 18500000000 đồng, …',
    },
  ],
};

/**
 * A loss year, no account named, an overpayment carried in and a payment
 * after 31 March: nothing to pay, overpaid.
 */
export const CIT_RETURN_LOSS: CitReturn = {
  ...base,
  indicators: indicators(
    {
      A1: '-150000000.00',
      B13: '-150000000.00',
      B14: '-150000000.00',
      C1: '-150000000.00',
      C7a: 20,
      C8a: null,
      G: '25000000.00',
      G1: '15000000.00',
      G2: '10000000.00',
      H: '-10000000.00',
      H1: '-10000000.00',
      I: '-25000000.00',
      I1: '-25000000.00',
    },
    {
      B4: {
        accounts: [],
        note: 'No accounts named in nonDeductibleAccounts: 0.',
      },
      G2: {
        payments: [
          { name: 'JV-2026-0040', date: '2026-04-27', forYear: '10000000.00' },
        ],
        window: WINDOW,
      },
    }
  ),
  result: { kind: 'overpaid', amount: '25000000.00' },
  loss: '150000000.00',
  provisional: {
    share: {
      percent: 80,
      basis: 'read',
      of: 'annualFinalised',
      amount: '0.00',
    },
    meetsShare: true,
    issues: [],
  },
  issues: [
    {
      code: 'CIT_PAID_AFTER_FILING_DEADLINE',
      entries: ['JV-2027-0019'],
      message:
        'Paid for 2026 after 2027-03-31, so not in G2 (the form’s note 3): JV-2027-0019 (2027-04-10, 5000000.00).',
    },
    {
      code: 'CIT_LOSS_YEAR',
      loss: '150000000.00',
      message: 'The year’s taxable result is a loss of 150000000.00 đồng: …',
    },
  ],
};

/**
 * A stated 15% (C8, C8a), two codes where 811 takes 811-01 already
 * counted, short of the 80%.
 */
export const CIT_RETURN_STATED: CitReturn = {
  ...base,
  indicators: indicators(
    {
      A1: '800000000.00',
      B1: '42000000.00',
      B4: '42000000.00',
      B13: '842000000.00',
      B14: '842000000.00',
      C1: '842000000.00',
      C4: '842000000.00',
      C6: '842000000.00',
      C7: '0.00',
      C7a: 20,
      C8: '842000000.00',
      C8a: 15,
      C9: '126300000.00',
      C17: '126300000.00',
      E: '126300000.00',
      E1: '126300000.00',
      G: '90000000.00',
      G2: '90000000.00',
      H: '36300000.00',
      H1: '36300000.00',
      I: '36300000.00',
      I1: '36300000.00',
    },
    {
      B4: {
        accounts: [
          { code: '811-01', amount: '30000000.00', accounts: ['811-01'] },
          {
            code: '811',
            amount: '12000000.00',
            accounts: ['811-02'],
            alreadyCounted: ['811-01'],
            note: '811-01 already counted under an earlier code: once in B4.',
          },
        ],
      },
      C8a: { basis: 'stated' },
      G2: {
        payments: [
          { name: 'JV-2026-0050', date: '2026-07-30', forYear: '90000000.00' },
        ],
        window: WINDOW,
      },
    }
  ),
  result: { kind: 'payable', amount: '36300000.00' },
  loss: null,
  provisional: {
    share: {
      percent: 80,
      basis: 'read',
      of: 'annualFinalised',
      amount: '101040000.00',
    },
    meetsShare: false,
    issues: [
      {
        code: 'CIT_PROVISIONAL_SHORT',
        message: 'The provisional payments are below 80% …',
        against: 'annualFinalised',
        paid: '90000000.00',
        required: '101040000.00',
        shortfall: '11040000.00',
        dueOn: '2027-02-01',
        paidLate: '0.00',
        stillShort: '11040000.00',
      },
    ],
  },
  issues: [],
};

/**
 * ui r188 (issue 111 P3): the interest cap's block, as core2 r184 gives it
 * (verifier-2's synthetic books: 6351 200m, 5151 5m, 214 50m, line 30
 * 348m), its English in place (the page shows its own words).
 */
const CAP_HEAD = {
  title: 'Interest cap (Decree 255/2026, Art. 16(3))',
  why: "Shown because a party was related to the company in the year. The cap is for a company with related-party transactions: with none in the year, it doesn't apply.",
  help: "Not for credit institutions or insurers, nor for ODA loans, preferential loans the Government borrowed abroad and lends on, and loans for national target programmes or the State's social welfare projects (such as resettlement, worker, student and social housing).",
  formUnchanged: true as const,
};
const capRows = (
  v: Record<string, string>,
  income: string[] = ['5151']
): NonNullable<CitReturnInterestCap['rows']> => [
  {
    id: 'profit',
    label: 'Net profit from business activities',
    value: v.profit,
  },
  {
    id: 'interestExpense',
    label: 'Interest expense',
    value: v.expense,
    accounts: ['6351'],
  },
  {
    id: 'interestIncome',
    label: 'less interest income from deposits and loans',
    value: v.income,
    accounts: income,
  },
  { id: 'netInterest', label: 'Net interest expense', value: v.net },
  {
    id: 'depreciation',
    label: 'Depreciation',
    value: v.dep,
    accounts: ['2141'],
  },
  {
    id: 'base',
    label: 'Base: profit + net interest expense + depreciation',
    value: v.base,
  },
  { id: 'cap', label: 'Cap: 30% of the base', value: v.cap },
  { id: 'over', label: 'Over the cap', value: v.over },
];
export const INTEREST_CAP_PROMPT: CitReturnInterestCap = {
  ...CAP_HEAD,
  prompt: 'Tick the accounts that hold loan interest above to see the cap.',
};
export const INTEREST_CAP_OVER: CitReturnInterestCap = {
  ...CAP_HEAD,
  rows: capRows({
    profit: '348000000.00',
    expense: '200000000.00',
    income: '5000000.00',
    net: '195000000.00',
    dep: '50000000.00',
    base: '593000000.00',
    cap: '177900000.00',
    over: '17100000.00',
  }),
  over: '17100000.00',
  note: 'By law, the 17100000.00 over the cap isn’t deductible this year; …',
};
export const INTEREST_CAP_BASE_ZERO: CitReturnInterestCap = {
  ...CAP_HEAD,
  rows: capRows(
    {
      profit: '-552000000.00',
      expense: '200000000.00',
      income: '0.00',
      net: '200000000.00',
      dep: '50000000.00',
      base: '-302000000.00',
      cap: '0.00',
      over: '200000000.00',
    },
    []
  ),
  over: '200000000.00',
  note: 'The base is 0 or below, so the cap is 0. …',
};
export const INTEREST_CAP_WITHIN: CitReturnInterestCap = {
  ...CAP_HEAD,
  rows: capRows({
    profit: '900000000.00',
    expense: '200000000.00',
    income: '5000000.00',
    net: '195000000.00',
    dep: '50000000.00',
    base: '1145000000.00',
    cap: '343500000.00',
    over: '0.00',
  }),
  over: '0.00',
  note: 'This year’s net interest expense is within the cap.',
};

/**
 * Task fx111: the default chart (635 and 515 with no sub-accounts), with
 * Pacioli's own exchange differences left out: a 400k realised loss on 635
 * and a 600k revaluation gain on 515.
 */
export const INTEREST_CAP_FX: CitReturnInterestCap = {
  ...CAP_HEAD,
  rows: [
    {
      id: 'profit',
      label: 'Net profit from business activities',
      value: '348000000.00',
    },
    {
      id: 'interestAccountsTotal',
      label: 'On the ticked 635 accounts',
      value: '200400000.00',
    },
    {
      id: 'exchangeLosses',
      label: 'less exchange losses Pacioli posted',
      value: '400000.00',
    },
    {
      id: 'interestExpense',
      label: 'Interest expense',
      value: '200000000.00',
      accounts: ['635'],
    },
    {
      id: 'interestIncomeAccountsTotal',
      label: 'On the ticked 515 accounts',
      value: '5600000.00',
    },
    {
      id: 'exchangeGains',
      label: 'less exchange gains Pacioli posted',
      value: '600000.00',
    },
    {
      id: 'interestIncome',
      label: 'less interest income from deposits and loans',
      value: '5000000.00',
      accounts: ['515'],
    },
    { id: 'netInterest', label: 'Net interest expense', value: '195000000.00' },
    {
      id: 'depreciation',
      label: 'Depreciation',
      value: '50000000.00',
      accounts: ['2141'],
    },
    {
      id: 'base',
      label: 'Base: profit + net interest expense + depreciation',
      value: '593000000.00',
    },
    { id: 'cap', label: 'Cap: 30% of the base', value: '177900000.00' },
    { id: 'over', label: 'Over the cap', value: '17100000.00' },
  ],
  over: '17100000.00',
  note: 'By law, the 17100000.00 over the cap isn’t deductible this year; …',
  exchangeDifferences: {
    losses: '400000.00',
    gains: '600000.00',
    entries: ['JV-0012', 'JV-0031'],
  },
  exchangeNote:
    'Exchange differences Pacioli posted on payments, transfers and revaluations (2 entries) are left out: …',
};

/**
 * Task vn11: a cooperative with a related party that gave 15% when the year
 * before points to 17%: the rate's three notes together.
 */
export const CIT_RETURN_RATE_NOTES: CitReturn = {
  ...CIT_RETURN_STATED,
  interestCap: INTEREST_CAP_PROMPT,
  issues: [
    {
      code: 'CIT_RATE_CHECK',
      why: 'differs',
      basis: 'read',
      priorYear: 2025,
      priorYearTotal: '4200000000',
      months: 12,
      pointsTo: 17,
      stated: 15,
      message: '2025’s total revenue on the books is 4200000000 đồng, …',
    },
    {
      code: 'CIT_RATE_RELATED_COMPANY',
      basis: 'read',
      stated: 15,
      message: 'A related party is marked for 2026. …',
    },
    {
      code: 'CIT_RATE_COOPERATIVE',
      basis: 'read',
      stated: 15,
      message: 'A cooperative has 15% and 17% on the same test …',
    },
  ],
};
