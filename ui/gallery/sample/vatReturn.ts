/**
 * issue 109 (ui r141): synthetic VAT returns 01/GTGT in the view's shape
 * (agent-tools get_vat_return), for the gallery and ui/tests. Figures in
 * đồng, worked by the form's printed formulas; the names are made up
 * (shared rule 9).
 */
import type { VatReturn, VatReturnIndicator } from '../../src/lib/vatReturn';

export const VAT_RETURN_PREVIEW =
  'Preview: a Vietnamese accountant must review this before it is used. Pacioli never files or submits a tax return.';

const LABELS: Record<string, string> = {
  '21': 'Không phát sinh hoạt động mua, bán trong kỳ',
  '22': 'Thuế GTGT còn được khấu trừ kỳ trước chuyển sang',
  '23': 'Giá trị hàng hóa, dịch vụ mua vào',
  '24': 'Thuế GTGT của hàng hóa, dịch vụ mua vào',
  '25': 'Thuế GTGT của hàng hóa, dịch vụ mua vào được khấu trừ kỳ này',
  '26': 'Hàng hóa, dịch vụ bán ra không chịu thuế GTGT',
  '27': 'Hàng hóa, dịch vụ bán ra chịu thuế GTGT',
  '28': 'Thuế GTGT của hàng hóa, dịch vụ bán ra chịu thuế',
  '29': 'Hàng hóa, dịch vụ bán ra chịu thuế suất 0%',
  '30': 'Hàng hóa, dịch vụ bán ra chịu thuế suất 5%',
  '31': 'Thuế GTGT, thuế suất 5%',
  '32': 'Hàng hóa, dịch vụ bán ra chịu thuế suất 10%',
  '33': 'Thuế GTGT, thuế suất 10%',
  '32a': 'Hàng hóa, dịch vụ bán ra không kê khai tính nộp thuế',
  '34': 'Tổng doanh thu hàng hóa, dịch vụ bán ra',
  '35': 'Tổng thuế GTGT của hàng hóa, dịch vụ bán ra',
  '36': 'Thuế GTGT phát sinh trong kỳ',
  '37': 'Điều chỉnh giảm',
  '38': 'Điều chỉnh tăng',
  '39a': 'Thuế GTGT nhận bàn giao được khấu trừ trong kỳ',
  '40a': 'Thuế GTGT phải nộp của hoạt động sản xuất kinh doanh trong kỳ',
  '40b':
    'Thuế GTGT mua vào của dự án đầu tư được bù trừ với thuế GTGT còn phải nộp',
  '40': 'Thuế GTGT còn phải nộp trong kỳ',
  '41': 'Thuế GTGT chưa khấu trừ hết kỳ này',
  '42': 'Thuế GTGT đề nghị hoàn',
  '43': 'Thuế GTGT còn được khấu trừ chuyển kỳ sau',
};
const FORMULAS: Record<string, string> = {
  '27': '[29]+[30]+[32]+[32a]-[32b]',
  '28': '[31]+[33]',
  '34': '[26]+[27]+[34a]',
  '35': '[28]',
  '36': '[35]-[25]',
  '40a': '([36]-[22]+[37]-[38]-[39a]) ≥ 0',
  '40': '[40a]-[40b]',
  '41': '([36]-[22]+[37]-[38]-[39a]) ≤ 0, given as a positive amount',
  '43': '[41]-[42]',
};
/**
 * The form's order, as the view gives it (Product/UX S3 on r141: not
 * Object.keys(LABELS), which puts "21"…"43" before "32a"…"40b").
 */
export const VAT_RETURN_ORDER = [
  '21',
  '22',
  '23',
  '24',
  '25',
  '26',
  '27',
  '28',
  '29',
  '30',
  '31',
  '32',
  '33',
  '32a',
  '34',
  '35',
  '36',
  '37',
  '38',
  '39a',
  '40a',
  '40b',
  '40',
  '41',
  '42',
  '43',
];

function lines(
  values: Record<string, string | boolean>,
  secondary: boolean
): VatReturnIndicator[] {
  return VAT_RETURN_ORDER.map((id) => ({
    id,
    label: LABELS[id],
    value: values[id] ?? '0.00',
    ...(FORMULAS[id] ? { formula: FORMULAS[id] } : {}),
    ...(id === '22' ? { source: 'ledger' } : {}),
    ...(id === '32' || id === '33'
      ? { basis: secondary ? 'secondary' : 'form' }
      : {}),
    ...(['37', '38', '39a', '40b', '42'].includes(id)
      ? { source: 'not stated: 0' }
      : {}),
  })) as VatReturnIndicator[];
}

const NOT_FILLED = [
  {
    ids: ['23a', '24a'],
    why: 'Imports (Trong đó: hàng hóa nhập khẩu): the books don’t mark an imported purchase; VAT paid at customs (33312) is not on a purchase invoice, so it shows as a ledger difference on 1331.',
  },
  {
    ids: ['32b'],
    why: 'Sales not counted in the VAT taxable price (note 3): the books don’t tell them apart; 0 in [27].',
  },
  {
    ids: ['34a'],
    why: 'Sales outside the scope of VAT law (note 4, Decree 181/2025 Art. 40.2): the books don’t tell them apart; 0 in [34].',
  },
  ...(
    [
      ['37', 'adjustmentDown'],
      ['38', 'adjustmentUp'],
      ['39a', 'takenOver'],
      ['40b', 'investmentOffset'],
    ] as const
  ).map(([id, field]) => ({
    ids: [id],
    why: `Not in the books: 0 unless stated (${field}).`,
  })),
];

/**
 * October 2026, monthly: 8% sales in [32]/[33] (secondary), a journal
 * entry on 33311 the lists don't have (a ledger difference), the month's
 * VAT payment left out as a settlement, and one sale with no VAT category.
 * [36] 5,100,000 − [22] 1,200,000 = [40a] 3,900,000 to pay.
 */
export const VAT_RETURN_OCTOBER: VatReturn = {
  preview: VAT_RETURN_PREVIEW,
  form: '01/GTGT',
  period: '2026-10',
  declares: 'monthly',
  periodLabel: 'Tháng 10 năm 2026',
  fromDate: '2026-10-01',
  toDate: '2026-10-31',
  deadline: {
    dueOn: '2026-11-20',
    lawDay: '2026-11-20',
    onHoliday: false,
    source: 'Decree 252/2026/NĐ-CP Art. 10(2)',
    note: 'A Saturday or Sunday is already moved to Monday here …',
  },
  currency: 'VND',
  indicators: lines(
    {
      '21': false,
      '22': '1200000.00',
      '23': '50000000.00',
      '24': '5000000.00',
      '25': '5000000.00',
      '26': '2000000.00',
      '27': '110000000.00',
      '28': '10100000.00',
      '30': '10000000.00',
      '31': '500000.00',
      '32': '100000000.00',
      '33': '9600000.00',
      '34': '112000000.00',
      '35': '10100000.00',
      '36': '5100000.00',
      '40a': '3900000.00',
      '40': '3900000.00',
    },
    true
  ),
  reducedRate: {
    rate: '8',
    basis: 'secondary',
    invoices: 3,
    net: '20000000.00',
    vat: '1600000.00',
    tenPercent: { invoices: 9, net: '80000000.00', vat: '8000000.00' },
    note: 'The form has no 8% line; these are in [32]/[33] with their reduced tax (a secondary source; the reduction decree’s appendix is not produced here).',
  },
  purchasesWithoutVat: [],
  notFilled: NOT_FILLED,
  ledger: {
    ties: false,
    outputVat: {
      account: '33311 - Thuế GTGT đầu ra',
      ledger: '10400000.00',
      declared28: '10100000.00',
      difference: '300000.00',
    },
    inputVat: {
      account: '1331 - Thuế GTGT được khấu trừ của hàng hóa, dịch vụ',
      ledger: '5000000.00',
      declared24: '5000000.00',
      difference: '0.00',
    },
    differences: [
      {
        schemaName: 'JournalEntry',
        name: 'JV-2026-10-0007',
        outputVat: '300000.00',
        inputVat: '0.00',
      },
    ],
    settlementsLeftOut: [
      {
        schemaName: 'Payment',
        name: 'PAY-2026-10-0003',
        outputVat: '-6700000.00',
        inputVat: '0.00',
        kind: 'payment',
      },
    ],
  },
  issues: [
    {
      code: 'SALES_WITHOUT_VAT_CATEGORY',
      invoices: ['SINV-1042'],
      net: '1500000.00',
      message:
        '1 sales invoice(s) with lines that have no VAT template (1500000.00): left out of every line; give them their category (VAT-…-OUT) or say which line they belong on.',
    },
    {
      code: 'LEDGER_DIFFERS',
      message:
        'The ledger differs from the return: 33311 10400000.00 against [28] 10100000.00, 1331 5000000.00 against [24] 5000000.00; the entries in ledger.differences are on those accounts but not on an invoice in the VAT lists.',
    },
  ],
};

/**
 * The third quarter of 2026, quarterly: 10% only, the ledger ties, more
 * bought than sold: [36] −800,000 − [22] 0 → [41] = [43] 800,000 carried.
 */
export const VAT_RETURN_Q3: VatReturn = {
  ...VAT_RETURN_OCTOBER,
  period: '2026-Q3',
  declares: 'quarterly',
  periodLabel: 'Quý 3 năm 2026',
  fromDate: '2026-07-01',
  toDate: '2026-09-30',
  deadline: {
    dueOn: '2026-11-02',
    lawDay: '2026-10-31',
    onHoliday: false,
    source: 'Decree 252/2026/NĐ-CP Art. 10(3)',
    note: 'A Saturday or Sunday is already moved to Monday here …',
  },
  indicators: lines(
    {
      '21': false,
      '22': '0.00',
      '23': '48000000.00',
      '24': '4800000.00',
      '25': '4800000.00',
      '27': '40000000.00',
      '28': '4000000.00',
      '32': '40000000.00',
      '33': '4000000.00',
      '34': '40000000.00',
      '35': '4000000.00',
      '36': '-800000.00',
      '41': '800000.00',
      '43': '800000.00',
    },
    false
  ),
  reducedRate: {
    rate: '8',
    basis: 'secondary',
    invoices: 0,
    net: '0.00',
    vat: '0.00',
    tenPercent: { invoices: 6, net: '40000000.00', vat: '4000000.00' },
  },
  ledger: {
    ties: true,
    outputVat: {
      account: '33311 - Thuế GTGT đầu ra',
      ledger: '4000000.00',
      declared28: '4000000.00',
      difference: '0.00',
    },
    inputVat: {
      account: '1331 - Thuế GTGT được khấu trừ của hàng hóa, dịch vụ',
      ledger: '4800000.00',
      declared24: '4800000.00',
      difference: '0.00',
    },
    differences: [],
    settlementsLeftOut: [],
  },
  issues: [],
};

/** November 2026 with nothing bought or sold: [21] ticked, all zero. */
export const VAT_RETURN_NOTHING: VatReturn = {
  ...VAT_RETURN_Q3,
  period: '2026-11',
  declares: 'monthly',
  periodLabel: 'Tháng 11 năm 2026',
  fromDate: '2026-11-01',
  toDate: '2026-11-30',
  deadline: {
    dueOn: '2026-12-21',
    lawDay: '2026-12-20',
    onHoliday: false,
    source: 'Decree 252/2026/NĐ-CP Art. 10(2)',
    note: 'A Saturday or Sunday is already moved to Monday here …',
  },
  indicators: lines({ '21': true }, false),
  ledger: {
    ...VAT_RETURN_Q3.ledger,
    outputVat: {
      ...VAT_RETURN_Q3.ledger.outputVat,
      ledger: '0.00',
      declared28: '0.00',
    },
    inputVat: {
      ...VAT_RETURN_Q3.ledger.inputVat,
      ledger: '0.00',
      declared24: '0.00',
    },
  },
};

/** The view's refusal before 2026-07 (422, the usual envelope). */
export const VAT_RETURN_REFUSAL = {
  status: 422,
  code: 'BUSINESS_RULE_VIOLATION',
  message:
    '2026-06 is before 2026-07: its return uses the forms in force before Circular 89/2026 (Art. 100.1), which Pacioli has not checked against their text, so it gives no return for it. Periods from 2026-07 use the Circular 89/2026 form.',
  details: {
    field: 'period',
    reason: 'VAT_RETURN_FORM_NOT_VERIFIED',
    preview: VAT_RETURN_PREVIEW,
  },
};

/** Issue128: two synthetic contractor payments, VND form and USD ledger. */
export const VAT_RETURN_USD_FCT: VatReturn = {
  ...VAT_RETURN_NOTHING,
  period: '2026-08',
  periodLabel: 'Tháng 8 năm 2026',
  fromDate: '2026-08-01',
  toDate: '2026-08-31',
  deadline: {
    dueOn: '2026-09-21',
    lawDay: '2026-09-20',
    onHoliday: false,
    source: 'Decree 252/2026/NĐ-CP Art. 10(2)',
    note: 'A Saturday or Sunday is already moved to Monday here …',
  },
  indicators: lines(
    {
      '21': false,
      '23': '50000000.00',
      '24': '2500000.00',
      '25': '2500000.00',
      '36': '-2500000.00',
      '41': '2500000.00',
      '43': '2500000.00',
    },
    false
  ),
  notFilled: [
    { ids: ['22'], why: 'State the prior filed VND amount.' },
    ...VAT_RETURN_NOTHING.notFilled,
  ],
  vndFrom: {
    asEntered: 0,
    converted: 2,
    documents: [
      {
        referenceType: 'JournalEntry',
        referenceName: 'JV-FCT-SAMPLE-A',
        rate: '24000',
        source: 'Sample corrected payment quote',
        history: [
          { rate: '25000', source: 'Sample original payment quote' },
          { rate: '24000', source: 'Sample corrected payment quote' },
        ],
      },
      {
        referenceType: 'JournalEntry',
        referenceName: 'JV-FCT-SAMPLE-B',
        rate: '26000',
        source: 'Sample second payment quote',
        history: [{ rate: '26000', source: 'Sample second payment quote' }],
      },
    ],
  },
  ledger: {
    ...VAT_RETURN_NOTHING.ledger,
    currency: 'USD',
    ties: true,
    differences: [],
    settlementsLeftOut: [],
  },
  issues: [
    {
      code: 'FCT_VAT_NOT_ON_1331',
      message: 'Synthetic source deduction differs.',
      inReturn: '2500000.00',
      on1331: '0.00',
      against33311: ['JV-1003'],
    },
  ],
};

/**
 * Issues 289, 291: October after an earlier period changed too, with sales
 * on the company's own templates and VAT on 1332: more than nine lines.
 */
export const VAT_RETURN_CHANGED: VatReturn = {
  ...VAT_RETURN_OCTOBER,
  changes: {
    version: '0.4.42',
    period: '2026-10',
    lines: [
      { id: '22', before: '1000000.00', now: '1200000.00' },
      { id: '24', before: '4700000.00', now: '5000000.00' },
      { id: '25', before: '4700000.00', now: '5000000.00' },
      { id: '27', before: '100000000.00', now: '110000000.00' },
      { id: '28', before: '9100000.00', now: '10100000.00' },
      { id: '32', before: '90000000.00', now: '100000000.00' },
      { id: '33', before: '8600000.00', now: '9600000.00' },
      { id: '34', before: '102000000.00', now: '112000000.00' },
      { id: '35', before: '9100000.00', now: '10100000.00' },
      { id: '36', before: '4400000.00', now: '5100000.00' },
      { id: '40a', before: '3400000.00', now: '3900000.00' },
      { id: '40', before: '3400000.00', now: '3900000.00' },
    ],
    causes: [
      {
        why: 'ownTemplate',
        documents: Array.from({ length: 12 }, (_, i) => `SINV-${1101 + i}`),
        net: '10000000.00',
        vat: '1000000.00',
      },
      { why: 'inputVat', documents: ['PINV-1010'], vat: '300000.00' },
    ],
    effect: 'both',
    carriedForwardChanged: true,
    message: 'from the server',
  },
  issues: [
    { code: 'EARLIER_PERIOD_CHANGED', message: 'from the server' },
    ...VAT_RETURN_OCTOBER.issues,
  ],
};

/** The same month with only a missed sale: nine lines, too little declared. */
export const VAT_RETURN_TOO_LITTLE: VatReturn = {
  ...VAT_RETURN_OCTOBER,
  changes: {
    version: '0.4.42',
    period: '2026-10',
    lines: [
      { id: '27', before: '100000000.00', now: '110000000.00' },
      { id: '28', before: '9100000.00', now: '10100000.00' },
      { id: '32', before: '90000000.00', now: '100000000.00' },
      { id: '33', before: '8600000.00', now: '9600000.00' },
      { id: '34', before: '102000000.00', now: '112000000.00' },
      { id: '35', before: '9100000.00', now: '10100000.00' },
      { id: '36', before: '4100000.00', now: '5100000.00' },
      { id: '40a', before: '2900000.00', now: '3900000.00' },
      { id: '40', before: '2900000.00', now: '3900000.00' },
    ],
    causes: [
      {
        why: 'ownTemplate',
        documents: ['SINV-1101', 'SINV-1102'],
        net: '10000000.00',
        vat: '1000000.00',
      },
    ],
    effect: 'tooLittle',
    amount: '1000000.00',
    message: 'from the server',
  },
};

/**
 * Issue 298: bills of foreign contractors whose VAT is withheld, in a period
 * that earlier versions showed otherwise, each kind with its own words.
 */
export const VAT_RETURN_CONTRACTORS: VatReturn = {
  ...VAT_RETURN_OCTOBER,
  issues: [
    {
      code: 'CONTRACTOR_BILL_VAT',
      documents: ['PINV-1012', 'PINV-1019'],
      vat: '3200000.00',
      earlier: {
        lines: [
          { id: '24', before: '9400000.00', now: '4700000.00' },
          { id: '25', before: '9400000.00', now: '4700000.00' },
          { id: '40', before: '0.00', now: '3400000.00' },
          { id: '43', before: '1300000.00', now: '0.00' },
        ],
      },
      message: 'from the server',
    },
    {
      code: 'CONTRACTOR_VAT_INVOICE',
      documents: ['PINV-1021'],
      vat: '1500000.00',
      message: 'from the server',
    },
    {
      code: 'CONTRACTOR_BILL_VAT',
      documents: ['PINV-1024'],
      vat: '200000.00',
      notes: true,
      message: 'from the server',
    },
    {
      code: 'CONTRACTOR_OWN_VAT',
      documents: ['PINV-1027'],
      vat: '800000.00',
      message: 'from the server',
    },
    {
      code: 'CONTRACTOR_VAT_IN_22',
      vat: '600000.00',
      message: 'from the server',
    },
    {
      code: 'BILLS_CAR_LIMIT',
      documents: ['PINV-1031', 'PINV-1032'],
      bills: [
        {
          invoice: 'PINV-1031',
          net: '2000000000.00',
          vat: '40000000.00',
        },
        {
          invoice: 'PINV-1032',
          net: '3400000000.00',
          vat: '180000000.00',
        },
      ],
      message: 'from the server',
    },
  ],
};

/** Issue 298: contractors named, taken off and on other terms too late. */
export const VAT_RETURN_CONTRACTORS_LATE: VatReturn = {
  ...VAT_RETURN_OCTOBER,
  contractorChanges: {
    day: '2026-11-20',
    added: ['Sample Studio Ltd', 'Sample Cloud Inc'],
    takenOff: ['Sample Survey GmbH'],
    otherTerms: ['Sample Design Pte'],
    lines: [
      { id: '24', before: '8200000.00', now: '5000000.00' },
      { id: '25', before: '8200000.00', now: '5000000.00' },
      { id: '36', before: '1900000.00', now: '5100000.00' },
      { id: '40a', before: '700000.00', now: '3900000.00' },
      { id: '40', before: '700000.00', now: '3900000.00' },
    ],
    message: 'from the server',
  },
};

/** Issue 390: [22] was lower before; and a payment that names nobody. */
export const VAT_RETURN_CARRIED: VatReturn = {
  ...VAT_RETURN_OCTOBER,
  issues: [
    {
      code: 'CONTRACTOR_TAX_WAS_IN_22',
      before: '880000.00',
      now: '1200000.00',
      reasons: [{ why: 'unpaid', amount: '320000.00' }],
      message: 'from the server',
    },
    {
      code: 'CONTRACTOR_TAX_PAYMENT_UNNAMED',
      entries: ['JV-1031', 'JV-1044'],
      amount: '450000.00',
      message: 'from the server',
    },
  ],
};

/** Issue 391: [22] from the books, with what is and isn't on 1331. */
export const VAT_RETURN_CARRIED_IN: VatReturn = {
  ...VAT_RETURN_OCTOBER,
  issues: [
    {
      code: 'VAT_ON_1331_WAS_IN_22',
      before: '2400000.00',
      now: '1200000.00',
      higher: true,
      reasons: [
        { why: 'notBooked', amount: '1250000.00' },
        { why: 'notDeducted', amount: '1850000.00' },
        { why: 'refund', amount: '600000.00' },
      ],
      message: 'from the server',
    },
    {
      code: 'CONTRACTOR_VAT_ENTRY_UNNAMED',
      entries: ['JV-1052'],
      countedAs: 'own',
      amount: '300000.00',
      message: 'from the server',
    },
    {
      code: 'CONTRACTOR_VAT_ADDED_TO_22',
      amount: '1250000.00',
      contractors: [
        {
          party: 'Sample Cloud Inc',
          amount: '800000.00',
          months: ['2026-08', '2026-09'],
        },
        {
          party: 'Sample Studio Ltd',
          amount: '450000.00',
          months: ['2026-09'],
        },
      ],
      message: 'from the server',
    },
    {
      code: 'VAT_OFF_1331_IN_PERIOD',
      entries: ['JV-1061'],
      amount: '900000.00',
      ownRefund: '0.00',
      takenOff22: '900000.00',
      beyond22: '0.00',
      asks42: true,
      message: 'from the server',
    },
  ],
};

/** Issue 298: marked, but no foreign contractor is chosen for the return. */
export const VAT_RETURN_CONTRACTORS_NOT_NAMED: VatReturn = {
  ...VAT_RETURN_OCTOBER,
  issues: [
    {
      code: 'CONTRACTOR_NOT_NAMED',
      documents: ['PINV-1012', 'PINV-1019'],
      vat: '3200000.00',
      message: 'from the server',
    },
  ],
};

/** Issue 397: VAT withheld for foreign contractors in [23] to [25]. */
export const VAT_RETURN_CONTRACTORS_PAID: VatReturn = {
  ...VAT_RETURN_OCTOBER,
  indicators: VAT_RETURN_OCTOBER.indicators.map((i) => {
    const part = {
      '23': '40000000.00',
      '24': '2000000.00',
      '25': '2000000.00',
    }[i.id];
    return part ? { ...i, ofWhichFct: part, basis: 'secondary' as const } : i;
  }),
  issues: [],
};

/** Issue 226: when that VAT was paid. Made-up names. */
const taxDay = (day: string, amount: string, entry: string) => ({
  ...{ parties: ['Northwind Ltd'], amount, day, entry, isRead: false },
});
export const VAT_RETURN_TAX_UNPAID: VatReturn = {
  ...VAT_RETURN_CONTRACTORS_PAID,
  fctInput: {
    taxDays: {
      unpaid: {
        parties: ['Northwind Ltd'],
        amount: '1400000.00',
        without: {
          '24': '3600000.00',
          '25': '3600000.00',
          '40': '5300000.00',
          '43': '0.00',
        },
      },
      later: [taxDay('2026-11-12', '600000.00', 'JV-1012')],
      message: 'for the agent',
    },
  },
};
export const VAT_RETURN_TAX_DAYS: VatReturn = {
  ...VAT_RETURN_CONTRACTORS_PAID,
  fctInput: {
    taxDays: {
      later: [
        { ...taxDay('2026-11-12', '2000000.00', 'JV-1012'), isRead: true },
      ],
      earlier: [taxDay('2026-10-14', '900000.00', 'JV-1003')],
      message: 'for the agent',
    },
  },
};

/** Issue 403: VAT paid at customs, which the return leaves out. */
const customs = (
  words: Record<'en' | 'vi' | 'pl', string>,
  amounts: Record<string, string> = {},
  names?: Record<string, string>
) => ({ words, amounts, ...(names ? { names } : {}) });
export const VAT_RETURN_IMPORTS: VatReturn = {
  ...VAT_RETURN_OCTOBER,
  issues: [
    {
      code: 'IMPORT_VAT_NOT_ON_RETURN',
      message: '',
      entries: ['JV-1031'],
      say: [
        customs(
          {
            en: '{amount} of VAT paid at customs (33312) is in the books and not on this return: [24] and [25] are too low by it.',
            vi: 'Sổ sách có {amount} thuế GTGT đã nộp ở khâu nhập khẩu (33312), nhưng tờ khai này không có: chỉ tiêu [24] và [25] thiếu số đó.',
            pl: 'W księgach jest {amount} VAT zapłaconego przy imporcie (33312), którego nie ma w tej deklaracji: pola [24] i [25] są o tyle za niskie.',
          },
          { amount: '3000000.00' }
        ),
        customs(
          {
            en: '[40] is too high by up to {high}.',
            vi: 'Chỉ tiêu [40] có thể cao hơn số đúng, nhiều nhất là {high}.',
            pl: 'Pole [40] jest za wysokie, najwyżej o {high}.',
          },
          { high: '3000000.00' }
        ),
        customs({
          en: 'Before you file, have your accountant add it to [24] and [24a], what of it can be deducted to [25], and the value on the customs declaration to [23] and [23a]. You need the slip that shows it was paid.',
          vi: 'Trước khi nộp tờ khai, hãy nhờ kế toán cộng số này vào [24] và [24a], phần được khấu trừ vào [25], và giá trị trên tờ khai hải quan vào [23] và [23a]. Bạn cần có chứng từ nộp thuế.',
          pl: 'Przed złożeniem deklaracji poproś księgowego o dodanie tej kwoty do pól [24] i [24a], części podlegającej odliczeniu do pola [25], a wartości ze zgłoszenia celnego do pól [23] i [23a]. Potrzebny jest dowód zapłaty.',
        }),
        customs({
          en: 'This is the difference between the VAT accounts (1331, 1332) and [24]: don’t look for another.',
          vi: 'Đây chính là chênh lệch giữa tài khoản 133 và chỉ tiêu [24], không có chênh lệch nào khác.',
          pl: 'To jest cała różnica między kontami VAT (1331, 1332) a polem [24]; innej nie ma.',
        }),
      ],
    },
    {
      code: 'IMPORT_VAT_IN_22',
      message: '',
      entries: ['JV-1019'],
      say: [
        customs({
          en: '[22] has VAT paid at customs (33312) that Pacioli’s earlier returns don’t have in [24].',
          vi: 'Chỉ tiêu [22] có thuế GTGT đã nộp ở khâu nhập khẩu (33312) mà các tờ khai trước của Pacioli không có ở chỉ tiêu [24].',
          pl: 'Pole [22] zawiera VAT zapłacony przy imporcie (33312), którego wcześniejsze deklaracje z Pacioli nie mają w polu [24].',
        }),
        customs({
          en: 'Give your agent [43] of the return you filed for the period before, also when it is 0 (it is 0 if you have never filed one): that is the right [22].',
          vi: 'Hãy cho agent biết chỉ tiêu [43] trên tờ khai bạn đã nộp cho kỳ trước, kể cả khi bằng 0 (nếu chưa từng nộp tờ khai nào thì là 0): đó là số đúng cho chỉ tiêu [22].',
          pl: 'Podaj agentowi pole [43] deklaracji złożonej za poprzedni okres, także gdy wynosi 0 (jeśli żadnej jeszcze nie złożono, to 0): to jest właściwe [22].',
        }),
      ],
    },
    {
      code: 'IMPORT_VAT_ON_SUPPLIER',
      message: '',
      documents: ['PINV-1031'],
      say: [
        customs(
          {
            en: '{bill} has {vat} of VAT on imports (33312) in what you owe the supplier, and [23] is too high by it. Check it before you pay.',
            vi: 'Hóa đơn {bill} có {vat} thuế GTGT hàng nhập khẩu (33312) nằm trong số phải trả nhà cung cấp, nên chỉ tiêu [23] cao hơn thực tế đúng số đó. Hãy kiểm tra trước khi thanh toán.',
            pl: 'Faktura {bill} ma {vat} VAT od importu (33312) w kwocie należnej dostawcy, a pole [23] jest o tyle za wysokie. Sprawdź ją przed zapłatą.',
          },
          { vat: '30000000.00' },
          { bill: 'PINV-1031' }
        ),
        customs({
          en: 'Have any goods on this bill been sold or used since it was posted? If so, ask your accountant before cancelling it. To correct a bill, cancel it and enter it again without that tax. If the bill is paid, or its month is closed or filed, ask your accountant first.',
          vi: 'Từ khi ghi sổ hóa đơn này, bạn đã bán hoặc sử dụng phần nào của số hàng trên hóa đơn chưa? Nếu có, hãy hỏi kế toán trước khi hủy hóa đơn. Để sửa hóa đơn, hãy hủy và nhập lại không có mẫu thuế đó. Nếu hóa đơn đã thanh toán, hoặc tháng của hóa đơn đã khóa sổ hay đã nộp tờ khai, hãy hỏi kế toán trước.',
          pl: 'Czy od zaksięgowania tej faktury sprzedano lub zużyto choć część towarów z tej faktury? Jeśli tak, przed jej anulowaniem zapytaj księgowego. Aby poprawić fakturę, anuluj ją i wprowadź ponownie bez tego podatku. Jeśli faktura jest zapłacona albo jej miesiąc zamknięto lub rozliczono, najpierw zapytaj księgowego.',
        }),
        customs({
          en: 'Then book the VAT with an entry: debit 1331, credit 33312.',
          vi: 'Sau đó ghi thuế GTGT bằng một bút toán: Nợ 1331, Có 33312.',
          pl: 'Następnie zaksięguj VAT zapisem: Wn 1331, Ma 33312.',
        }),
      ],
    },
  ],
};

/**
 * Issue 403: what no filed return has, as the server says it: two months, one
 * of them for two reasons, each a paragraph.
 */
export const VAT_RETURN_FILED_LATER: VatReturn = {
  ...VAT_RETURN_OCTOBER,
  issues: [
    {
      code: 'FILED_LATER',
      message: '',
      say: [
        {
          words: {
            en: '[38] of the return filed for {record} has {amount} for {period} that the books don’t have any more.',
            vi: 'Chỉ tiêu [38] của tờ khai đã nộp kỳ {record} có {amount} của kỳ {period} mà sổ sách không còn nữa.',
            pl: 'Pole [38] deklaracji złożonej za {record} ma {amount} za {period}, czego w księgach już nie ma.',
          },
          names: { period: '2026-07', record: '2026-08' },
          amounts: { amount: '10000000.00' },
          apart: true,
        },
        {
          words: {
            en: 'That return was too low: ask your accountant soon about a supplementary return for {record}, with interest for late payment.',
            vi: 'Tờ khai đó đã khai thiếu: hãy sớm hỏi kế toán về việc khai bổ sung cho kỳ {record}, kèm tiền chậm nộp.',
            pl: 'Tamta deklaracja była za niska: jak najszybciej zapytaj księgowego o korektę za {record} i odsetki za zwłokę.',
          },
          names: { record: '2026-08' },
          amounts: {},
        },
        {
          words: {
            en: 'Entered or cancelled since: {documents}.',
            vi: 'Chứng từ ghi sổ hoặc hủy từ đó đến nay: {documents}.',
            pl: 'Wprowadzone lub anulowane od tego czasu: {documents}.',
          },
          names: { documents: 'PINV-1007' },
          amounts: {},
        },
        {
          words: {
            en: '{amount} for {period} was deducted twice: in [38] of the return filed for {record}, and in the return recorded for {period} after that.',
            vi: '{amount} của kỳ {period} đã được khấu trừ hai lần: ở chỉ tiêu [38] của tờ khai đã nộp kỳ {record}, và trong tờ khai kỳ {period} được ghi nhận sau đó.',
            pl: '{amount} za {period} odliczono dwa razy: w polu [38] deklaracji złożonej za {record} i w deklaracji za {period} zapisanej później.',
          },
          names: { period: '2026-08', record: '2026-09' },
          amounts: { amount: '4000000.00' },
          apart: true,
        },
        {
          words: {
            en: 'The credit on that return was too high by it: ask your accountant soon about a supplementary return for {record} and [37] of the return being made.',
            vi: 'Số thuế chuyển kỳ sau trên tờ khai đó cao hơn thực tế đúng số này: hãy sớm hỏi kế toán về việc khai bổ sung cho kỳ {record} và chỉ tiêu [37] của tờ khai đang lập.',
            pl: 'Nadwyżka w tamtej deklaracji była o tyle za wysoka: jak najszybciej zapytaj księgowego o korektę za {record} i pole [37] sporządzanej deklaracji.',
          },
          names: { record: '2026-09' },
          amounts: {},
        },
        {
          words: {
            en: 'Entered after the return for {period} was filed: {favour} less VAT to pay for that period. Look at the returns you filed before you file it. Ask your accountant about [38] of the return being made.',
            vi: 'Được ghi sổ sau khi nộp tờ khai kỳ {period}: thuế GTGT phải nộp của kỳ đó giảm {favour}. Hãy xem lại các tờ khai đã nộp trước khi khai khoản này. Hãy hỏi kế toán về chỉ tiêu [38] của tờ khai đang lập.',
            pl: 'Wprowadzono po złożeniu deklaracji za {period}: o {favour} mniej VAT do zapłaty za ten okres. Zanim to wykażesz, sprawdź złożone deklaracje. Zapytaj księgowego o pole [38] sporządzanej deklaracji.',
          },
          names: { period: '2026-08' },
          amounts: { favour: '33000000.00' },
          apart: true,
        },
        {
          words: {
            en: '{theirs} of it is VAT withheld for a foreign contractor. You can deduct it only with the voucher for paying it to the state. If you haven’t declared and paid it yet, do that first: it can be overdue.',
            vi: 'Trong đó {theirs} là thuế GTGT nộp thay nhà thầu nước ngoài. Chỉ được khấu trừ khi có chứng từ đã nộp số thuế này vào ngân sách. Nếu chưa khai và nộp, hãy làm việc đó trước: khoản này có thể đã quá hạn.',
            pl: 'Z tego {theirs} to VAT zagranicznego wykonawcy. Można go odliczyć tylko z dowodem jego wpłaty do budżetu państwa. Jeśli nie został jeszcze zadeklarowany i wpłacony, zrób to najpierw: może być po terminie.',
          },
          names: {},
          amounts: { theirs: '5000000.00' },
        },
        {
          words: {
            en: 'Entered or cancelled since: {documents}.',
            vi: 'Chứng từ ghi sổ hoặc hủy từ đó đến nay: {documents}.',
            pl: 'Wprowadzone lub anulowane od tego czasu: {documents}.',
          },
          names: { documents: 'PINV-1012, SINV-1031' },
          amounts: {},
          apart: true,
        },
      ],
    },
  ],
};

/**
 * Issue 403: August's return was filed with more in [38] and [37] than Pacioli
 * had named. A bill entered since can be the one in [38]; [37] is named once.
 */
export const VAT_RETURN_FILED_HIGHER: VatReturn = {
  ...VAT_RETURN_OCTOBER,
  issues: [
    {
      code: 'FILED_LATER',
      message: '',
      say: [
        {
          words: {
            en: 'Entered after the return for {period} was filed: {amount} less VAT to pay for that period.',
            vi: 'Được ghi sổ sau khi nộp tờ khai kỳ {period}: thuế GTGT phải nộp của kỳ đó giảm {amount}.',
            pl: 'Wprowadzono po złożeniu deklaracji za {period}: o {amount} mniej VAT do zapłaty za ten okres.',
          },
          names: { period: '2026-07' },
          amounts: { amount: '3000000.00' },
          apart: true,
        },
        {
          words: {
            en: '[38] of the return filed for {record} was {over} higher than what Pacioli named then.',
            vi: 'Chỉ tiêu [38] của tờ khai đã nộp kỳ {record} cao hơn số Pacioli đã nêu lúc đó {over}.',
            pl: 'Pole [38] deklaracji złożonej za {record} było o {over} wyższe niż kwota, którą Pacioli wtedy podał.',
          },
          names: { record: '2026-08' },
          amounts: { over: '3000000.00' },
        },
        {
          words: {
            en: 'Was that for this? Then it is on a return already: enter 0 for it, and don’t file it a second time.',
            vi: 'Có phải số đó là cho khoản này không? Nếu đúng, khoản này đã có trên tờ khai rồi: hãy ghi 0 cho khoản này và không khai lần thứ hai.',
            pl: 'Czy chodziło o tę kwotę? Jeśli tak, jest już w deklaracji: wpisz za nią 0 i nie wykazuj jej w deklaracji drugi raz.',
          },
          names: {},
          amounts: {},
        },
        {
          words: {
            en: 'For what no filed return has, ask your accountant about [38] of the return being made.',
            vi: 'Với phần chưa có trên tờ khai đã nộp nào, hãy hỏi kế toán về chỉ tiêu [38] của tờ khai đang lập.',
            pl: 'O to, czego nie ma w żadnej złożonej deklaracji, zapytaj księgowego: chodzi o pole [38] sporządzanej deklaracji.',
          },
          names: {},
          amounts: {},
        },
        {
          words: {
            en: 'If it was for this, the owner can take the record of the return for {record} back and record it again with the same figures: nothing else dated up to the end of {record} was entered since, and Pacioli then counts it as filed.',
            vi: 'Nếu số đó là cho khoản này, chủ doanh nghiệp có thể hủy bản ghi tờ khai kỳ {record} rồi ghi nhận lại với đúng các số cũ: từ đó đến nay không ghi sổ khoản nào khác có ngày đến hết kỳ {record}, và Pacioli sẽ tính khoản này là đã khai.',
            pl: 'Jeśli chodziło o tę kwotę, właściciel może wycofać zapis deklaracji za {record} i zapisać ją ponownie z tymi samymi kwotami: od tego czasu nie wprowadzono nic innego z datą do końca okresu {record}, a Pacioli uzna ją za złożoną.',
          },
          names: { record: '2026-08' },
          amounts: {},
        },
        {
          words: {
            en: 'Entered or cancelled since: {documents}.',
            vi: 'Chứng từ ghi sổ hoặc hủy từ đó đến nay: {documents}.',
            pl: 'Wprowadzone lub anulowane od tego czasu: {documents}.',
          },
          names: { documents: 'PINV-1007' },
          amounts: {},
        },
      ],
    },
    {
      code: 'FILED_HIGHER',
      message: '',
      say: [
        {
          words: {
            en: '[37] of the return filed for {period} is {amount} higher than what Pacioli named for it. If that was for something that isn’t in Pacioli, it can be right. If you enter that later, don’t file it a second time.',
            vi: 'Chỉ tiêu [37] của tờ khai đã nộp kỳ {period} cao hơn số Pacioli đã nêu {amount}. Nếu đó là khoản chưa có trong Pacioli thì có thể đúng. Nếu sau này bạn ghi khoản đó vào sổ, đừng khai lại lần nữa.',
            pl: 'Pole [37] deklaracji złożonej za {period} jest o {amount} wyższe niż kwota, którą Pacioli dla niego podał. Jeśli chodziło o coś, czego nie ma w Pacioli, może to być prawidłowe. Jeśli wprowadzisz to później, nie wykazuj tego w deklaracji drugi raz.',
          },
          names: { period: '2026-08' },
          amounts: { amount: '4000000.00' },
          apart: true,
        },
        {
          words: {
            en: 'If you don’t know what it was for, ask your accountant: you may have paid too much. Don’t change the return being made for it by yourself.',
            vi: 'Nếu không rõ đó là khoản nào, hãy hỏi kế toán: có thể bạn đã nộp thừa. Đừng tự sửa tờ khai đang lập vì khoản này.',
            pl: 'Jeśli nie wiesz, o co chodziło, zapytaj księgowego: być może zapłacono za dużo. Nie zmieniaj z tego powodu samodzielnie sporządzanej deklaracji.',
          },
          names: {},
          amounts: {},
        },
      ],
    },
  ],
};
