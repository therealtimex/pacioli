/**
 * issue 109 part 2 (ui r143): synthetic PIT returns 05/KK-TNCN and CIT
 * quarters in the views' shapes (agent-tools get_pit_return and
 * get_cit_quarters), for the gallery and ui/tests. Figures in đồng; the
 * codes and entry names are made up (shared rule 9).
 */
import type { PitIndicator, PitReturn } from '../../src/lib/pitReturn';
import type { CitQuarters } from '../../src/lib/citQuarters';
import { VAT_RETURN_PREVIEW } from './vatReturn';

const count = (id: string, label: string, value: number, extra = {}) =>
  ({ id, label, unit: 'Người', value, ...extra } as PitIndicator);
const amount = (id: string, label: string, value: string, extra = {}) =>
  ({ id, label, unit: 'VNĐ', value, ...extra } as PitIndicator);
const R = 'Cá nhân cư trú';
const N = 'Cá nhân không cư trú';

/** 2026-Q3: three people, one a non-resident; one withholding posted late. */
export const PIT_RETURN_Q3: PitReturn = {
  preview: VAT_RETURN_PREVIEW,
  form: '05/KK-TNCN',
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
  currency: 'VND',
  salaries: [
    { period: '2026-06', paidOn: '2026-07-05' },
    { period: '2026-07', paidOn: '2026-08-05' },
    { period: '2026-08', paidOn: '2026-09-05' },
  ],
  indicators: [
    count('15', 'Tổng số người lao động', 3),
    count('16', 'Trong đó: Cá nhân cư trú có hợp đồng lao động', 2),
    count('17', 'Tổng số cá nhân đã khấu trừ thuế', 2, {
      formula: '[18]+[19]',
    }),
    count('18', R, 1),
    count('19', N, 1),
    amount('20', 'Tổng thu nhập chịu thuế trả cho cá nhân', '171000000.00', {
      formula: '[21]+[22]',
    }),
    amount('21', R, '126000000.00'),
    amount('22', N, '45000000.00'),
    amount(
      '29',
      'Tổng thu nhập chịu thuế trả cho cá nhân thuộc diện phải khấu trừ thuế',
      '129000000.00',
      { formula: '[30]+[31]', basis: 'secondary' }
    ),
    amount('30', R, '84000000.00', { basis: 'secondary' }),
    amount('31', N, '45000000.00', { basis: 'secondary' }),
    // The people's assessable income summed, as the server does (Product/UX
    // 15 S4-3): NV001 12,300,000 + NV002 0 resident, EXP-01 45,000,000.
    amount('32', 'Thu nhập tính thuế', '57300000.00', { formula: '[33]+[34]' }),
    amount('33', R, '12300000.00'),
    amount('34', N, '45000000.00'),
    amount(
      '35',
      'Số thuế thu nhập cá nhân phải khấu trừ trong kỳ',
      '9750000.00'
    ),
    amount('42', 'Tổng số thuế thu nhập cá nhân đã khấu trừ', '9750000.00', {
      formula: '[43]+[44]',
    }),
    amount('43', R, '750000.00'),
    amount('44', N, '9000000.00'),
  ],
  notFilled: [
    { ids: ['23', '45'], why: 'Life and other non-compulsory insurance …; 0.' },
    {
      ids: ['24', '25', '26', '27', '28'],
      why: 'Exempt income by kind: the runs don’t tell it. …',
    },
    {
      ids: ['36', '37', '38', '39', '40', '41'],
      why: 'Tax exempted …: not in the runs; 0, so [42] = [35].',
    },
  ],
  people: [
    {
      code: 'NV001',
      resident: true,
      months: ['2026-07', '2026-08', '2026-09'],
      taxableIncome: '84000000.00',
      assessableIncome: '12300000.00',
      taxWithheld: '750000.00',
    },
    {
      code: 'NV002',
      resident: true,
      months: ['2026-07', '2026-08', '2026-09'],
      taxableIncome: '42000000.00',
      assessableIncome: '0.00',
      taxWithheld: '0.00',
    },
    {
      code: 'EXP-01',
      resident: false,
      months: ['2026-08', '2026-09'],
      taxableIncome: '45000000.00',
      assessableIncome: '45000000.00',
      taxWithheld: '9000000.00',
    },
  ],
  ledger: {
    account: '3335 - Thuế thu nhập cá nhân',
    ties: true,
    withheld: '9750000.00',
    declared42: '9750000.00',
    months: [
      {
        month: '2026-07',
        fromRuns: '250000.00',
        ledger: '250000.00',
        difference: '0.00',
        ties: true,
      },
      {
        month: '2026-08',
        fromRuns: '4750000.00',
        ledger: '4750000.00',
        difference: '0.00',
        ties: true,
      },
      {
        month: '2026-09',
        fromRuns: '4750000.00',
        ledger: '4750000.00',
        difference: '0.00',
        ties: true,
      },
    ],
    withholdings: [
      {
        schemaName: 'JournalEntry',
        name: 'JV-PAY-2026-07',
        date: '2026-07-31',
        amount: '250000.00',
        side: 'credit',
        month: '2026-07',
        monthFrom: 'payrollPeriod',
        postedIn: '2026-07',
      },
      {
        schemaName: 'JournalEntry',
        name: 'JV-PAY-2026-08',
        date: '2026-08-31',
        amount: '4750000.00',
        side: 'credit',
        month: '2026-08',
        monthFrom: 'payrollPeriod',
        postedIn: '2026-08',
      },
      {
        schemaName: 'JournalEntry',
        name: 'JV-PAY-2026-09',
        date: '2026-10-02',
        amount: '4750000.00',
        side: 'credit',
        month: '2026-09',
        monthFrom: 'payrollPeriod',
        postedIn: '2026-10',
      },
    ],
    latePostings: [
      {
        schemaName: 'JournalEntry',
        name: 'JV-PAY-2026-09',
        date: '2026-10-02',
        amount: '4750000.00',
        side: 'credit',
        month: '2026-09',
        monthFrom: 'payrollPeriod',
        postedIn: '2026-10',
      },
    ],
    otherQuarter: [],
    differences: [],
    paymentsLeftOut: [
      {
        schemaName: 'JournalEntry',
        name: 'JV-PIT-PAY-Q2',
        date: '2026-07-20',
        amount: '1200000.00',
        side: 'debit',
        kind: 'payment',
      },
    ],
  },
  issues: [
    {
      code: 'PIT_POSTED_LATE',
      entries: ['JV-PAY-2026-09'],
      message:
        'Counted in their payroll month, though posted later: JV-PAY-2026-09 (payroll 2026-09, posted 2026-10-02). …',
    },
  ],
};

/** The same quarter with September short in the ledger. */
export const PIT_RETURN_DIFFERS: PitReturn = {
  ...PIT_RETURN_Q3,
  ledger: {
    ...PIT_RETURN_Q3.ledger,
    ties: false,
    withheld: '9250000.00',
    months: [
      ...PIT_RETURN_Q3.ledger.months.slice(0, 2),
      {
        month: '2026-09',
        fromRuns: '4750000.00',
        ledger: '4250000.00',
        difference: '-500000.00',
        ties: false,
      },
    ],
    latePostings: [],
    differences: [
      {
        schemaName: 'JournalEntry',
        name: 'JV-ADJ-0917',
        date: '2026-09-17',
        amount: '500000.00',
        side: 'debit',
        why: 'on 3335 but neither a withholding nor a payment',
      },
    ],
  },
  issues: [
    {
      code: 'LEDGER_DIFFERS',
      months: ['2026-09'],
      entries: ['JV-ADJ-0917'],
      message: 'The ledger differs from the runs: …',
    },
  ],
};

const quarter = (
  q: number,
  setAside: string,
  paid: string,
  unpaid: string,
  extra = {}
) => {
  const first = (q - 1) * 3 + 1;
  const last = new Date(Date.UTC(2026, first + 2, 0)).getUTCDate();
  return {
    quarter: `2026-Q${q}`,
    fromDate: `2026-${String(first).padStart(2, '0')}-01`,
    toDate: `2026-${String(first + 2).padStart(2, '0')}-${last}`,
    dueOn: [null, null, '2026-11-02', '2027-02-01'][q - 1],
    onHoliday: false,
    setAside,
    paid,
    paidAfterYearEnd: '0.00',
    unpaid,
    ...extra,
  };
};

const CAVEAT =
  'An amount set aside on 3334 against 821 early in the year may be an earlier year’s tax …';

/** 2026: short of the 80%, Q1 may include an earlier year's tax. */
export const CIT_2026_SHORT: CitQuarters = {
  preview: VAT_RETURN_PREVIEW,
  year: 2026,
  currency: 'VND',
  deadline: {
    confirmed: true,
    date: '2027-02-01',
    note: 'A Saturday or Sunday is already moved to Monday here …',
  },
  quarters: [
    quarter(1, '90000000.00', '90000000.00', '0.00'),
    quarter(2, '80000000.00', '80000000.00', '0.00'),
    quarter(3, '70000000.00', '50000000.00', '20000000.00'),
    quarter(4, '0.00', '0.00', '0.00'),
  ],
  openingOwed: {
    amount: '15000000.00',
    paid: '15000000.00',
    note: 'Owed on 1 January (an earlier year): payments settle it first.',
  },
  priorYearInQ1: null,
  yearTotals: {
    annualEstimate: '300000000.00',
    annualFinalised: null,
    setAside: '240000000.00',
    setAsidePercentOfEstimate: 80,
    provisionalPaid: '220000000.00',
    paidInYear: '220000000.00',
    paidAfterYearEnd: '0.00',
    paidByDeadline: '220000000.00',
    paidLate: '0.00',
    paidAhead: '0.00',
    provisionalPaidPercent: 73.33,
    requiredShare: {
      percent: 80,
      basis: 'read',
      of: 'annualEstimate',
      amount: '240000000.00',
      cite: 'Decree 252/2026/NĐ-CP Art. 24(3)(a)',
      priorYearLeftOut: '0.00',
      caveat: CAVEAT,
    },
    meetsShare: false,
    stillShort: '20000000.00',
    perQuarter: 'No fixed share per quarter …',
  },
  ledger: {
    account: '3334 - Thuế thu nhập doanh nghiệp',
    ties: true,
    opening: '15000000.00',
    setAside: '240000000.00',
    paidInYear: '235000000.00',
    closing: '20000000.00',
    entries: [
      {
        schemaName: 'JournalEntry',
        name: 'JV-CIT-Q1',
        date: '2026-03-31',
        amount: '90000000.00',
        side: 'credit',
        quarter: 1,
        kind: 'setAside',
      },
      {
        schemaName: 'JournalEntry',
        name: 'JV-CIT-Q2',
        date: '2026-06-30',
        amount: '80000000.00',
        side: 'credit',
        quarter: 2,
        kind: 'setAside',
      },
      {
        schemaName: 'JournalEntry',
        name: 'JV-CIT-Q3',
        date: '2026-09-30',
        amount: '70000000.00',
        side: 'credit',
        quarter: 3,
        kind: 'setAside',
      },
    ],
    payments: [
      {
        schemaName: 'JournalEntry',
        name: 'JV-CIT-PAY-0428',
        date: '2026-04-28',
        amount: '105000000.00',
        side: 'debit',
        kind: 'payment',
        settles: { opening: '15000000.00', Q1: '90000000.00' },
        afterYearEnd: false,
      },
      {
        schemaName: 'JournalEntry',
        name: 'JV-CIT-PAY-0728',
        date: '2026-07-28',
        amount: '80000000.00',
        side: 'debit',
        kind: 'payment',
        settles: { Q2: '80000000.00' },
        afterYearEnd: false,
      },
      {
        schemaName: 'JournalEntry',
        name: 'JV-CIT-PAY-1027',
        date: '2026-10-27',
        amount: '50000000.00',
        side: 'debit',
        kind: 'payment',
        settles: { Q3: '50000000.00' },
        afterYearEnd: false,
      },
    ],
    differences: [],
  },
  annualFinalisation: { produced: false, form: '03/TNDN' },
  issues: [
    {
      code: 'CIT_PROVISIONAL_SHORT',
      against: 'annualEstimate',
      paid: '220000000.00',
      required: '240000000.00',
      shortfall: '20000000.00',
      dueOn: '2027-02-01',
      paidLate: '0.00',
      stillShort: '20000000.00',
      message:
        'The four quarters’ provisional payments … short by 20000000.00 …',
    },
    {
      code: 'CIT_Q1_MAY_INCLUDE_PRIOR_YEAR',
      entries: ['JV-CIT-Q1'],
      message: 'Q1 sets aside 90000000.00 (JV-CIT-Q1, 2026-03-31) …',
    },
  ],
};

/** 2026 with an earlier year's 10,000,000 stated in Q1: the 80% reached. */
export const CIT_2026_STATED: CitQuarters = {
  ...CIT_2026_SHORT,
  quarters: [
    quarter(1, '90000000.00', '80000000.00', '0.00', {
      ofWhichPriorYear: '10000000.00',
    }),
    ...CIT_2026_SHORT.quarters.slice(1, 3),
    quarter(4, '60000000.00', '60000000.00', '0.00', {
      paidAfterYearEnd: '60000000.00',
    }),
  ],
  priorYearInQ1: {
    amount: '10000000.00',
    paid: '10000000.00',
    unpaid: '0.00',
    note: 'Stated as an earlier year’s tax booked in Q1 …',
  },
  yearTotals: {
    ...CIT_2026_SHORT.yearTotals,
    setAside: '290000000.00',
    setAsidePercentOfEstimate: 96.66,
    provisionalPaid: '270000000.00',
    paidAfterYearEnd: '60000000.00',
    paidByDeadline: '270000000.00',
    provisionalPaidPercent: 90,
    requiredShare: {
      ...CIT_2026_SHORT.yearTotals.requiredShare!,
      priorYearLeftOut: '10000000.00',
    },
    meetsShare: true,
    stillShort: '0.00',
  },
  ledger: {
    ...CIT_2026_SHORT.ledger,
    setAside: '300000000.00',
    closing: '80000000.00',
    entries: [
      ...CIT_2026_SHORT.ledger.entries,
      {
        ...CIT_2026_SHORT.ledger.entries[0],
        name: 'JV-CIT-Q4',
        date: '2026-12-31',
        amount: '60000000.00',
        quarter: 4,
      },
    ],
  },
  issues: [],
};

/** The same, with Q4's 60,000,000 paid after its last day. */
export const CIT_2026_LATE: CitQuarters = {
  ...CIT_2026_STATED,
  // The oldest is settled first, as the server does: Q3's 20,000,000, then Q4.
  quarters: [
    ...CIT_2026_STATED.quarters.slice(0, 2),
    quarter(3, '70000000.00', '70000000.00', '0.00', {
      paidAfterYearEnd: '20000000.00',
    }),
    quarter(4, '60000000.00', '40000000.00', '20000000.00', {
      paidAfterYearEnd: '40000000.00',
    }),
  ],
  ledger: {
    ...CIT_2026_STATED.ledger,
    payments: [
      ...CIT_2026_STATED.ledger.payments,
      {
        ...CIT_2026_STATED.ledger.payments[0],
        name: 'JV-CIT-PAY-0225',
        date: '2027-02-25',
        amount: '60000000.00',
        settles: { Q3: '20000000.00', Q4: '40000000.00' },
        afterYearEnd: true,
      },
    ],
  },
  yearTotals: {
    ...CIT_2026_STATED.yearTotals,
    paidByDeadline: '210000000.00',
    paidLate: '60000000.00',
    meetsShare: false,
  },
  issues: [
    {
      code: 'CIT_PROVISIONAL_SHORT',
      against: 'annualEstimate',
      paid: '210000000.00',
      required: '240000000.00',
      shortfall: '30000000.00',
      dueOn: '2027-02-01',
      paidLate: '60000000.00',
      stillShort: '0.00',
      message: 'The four quarters’ provisional payments by 2027-02-01 …',
    },
  ],
};

/** Paid late in part, and more tax paid in 2027 that may be for 2026. */
export const CIT_2026_UNKNOWN: CitQuarters = {
  ...CIT_2026_LATE,
  yearTotals: {
    ...CIT_2026_LATE.yearTotals,
    annualEstimate: null,
    annualFinalised: '400000000.00',
    requiredShare: {
      ...CIT_2026_SHORT.yearTotals.requiredShare!,
      of: 'annualFinalised',
      amount: '320000000.00',
      priorYearLeftOut: '10000000.00',
    },
    stillShort: null,
  },
  issues: [
    {
      ...CIT_2026_LATE.issues[0],
      against: 'annualFinalised',
      required: '320000000.00',
      shortfall: '110000000.00',
      stillShort: null,
      otherPaid: '130000000.00',
    },
  ],
};

/** 2027: every quarter has its last day; the first's is always a holiday. */
export const CIT_2027: CitQuarters = {
  ...CIT_2026_SHORT,
  year: 2027,
  deadline: { ...CIT_2026_SHORT.deadline, date: '2028-01-31' },
  quarters: CIT_2026_SHORT.quarters.map((q, i) => ({
    ...q,
    quarter: `2027-Q${i + 1}`,
    fromDate: q.fromDate.replace('2026', '2027'),
    toDate: q.toDate.replace('2026', '2027'),
    dueOn: ['2027-04-30', '2027-08-02', '2027-11-01', '2028-01-31'][i],
    onHoliday: i === 0,
  })),
  ledger: {
    ...CIT_2026_SHORT.ledger,
    entries: CIT_2026_SHORT.ledger.entries.map((e) => ({
      ...e,
      date: e.date.replace('2026', '2027'),
    })),
    payments: CIT_2026_SHORT.ledger.payments.map((p) => ({
      ...p,
      date: p.date.replace('2026', '2027'),
    })),
  },
  issues: CIT_2026_SHORT.issues.map((i) =>
    i.code === 'CIT_PROVISIONAL_SHORT' ? { ...i, dueOn: '2028-01-31' } : i
  ),
};

/**
 * Issue 128: two sample July payroll runs, their form in VND and ledger in
 * USD. NV001's tax on Law 109/2025's brackets (issue 223): 20,300,000 →
 * 500,000 + 10,300,000 × 10% = 1,530,000; / 25,432.5 = 60.16 USD.
 */
export const PIT_RETURN_USD: PitReturn = {
  ...PIT_RETURN_Q3,
  indicators: PIT_RETURN_Q3.indicators.map((i) => {
    const counts: Record<string, number> = {
      '15': 2,
      '16': 1,
      '17': 2,
      '18': 1,
      '19': 1,
    };
    const values: Record<string, string> = {
      '20': '70000000.00',
      '21': '40000000.00',
      '22': '30000000.00',
      '29': '70000000.00',
      '30': '40000000.00',
      '31': '30000000.00',
      '32': '50300000.00',
      '33': '20300000.00',
      '34': '30000000.00',
      '35': '7530000.00',
      '42': '7530000.00',
      '43': '1530000.00',
      '44': '6000000.00',
    };
    return { ...i, value: counts[i.id] ?? values[i.id] ?? i.value };
  }),
  people: [
    {
      code: 'NV001',
      resident: true,
      months: ['2026-07'],
      taxableIncome: '40000000.00',
      assessableIncome: '20300000.00',
      taxWithheld: '1530000.00',
    },
    {
      code: 'NN002',
      resident: false,
      months: ['2026-07'],
      taxableIncome: '30000000.00',
      assessableIncome: '30000000.00',
      taxWithheld: '6000000.00',
    },
  ],
  ledger: {
    account: PIT_RETURN_Q3.ledger.account,
    currency: 'USD',
    ties: true,
    withheld: '300.16',
    declared42: '300.16',
    months: [
      {
        month: '2026-07',
        fromRuns: '300.16',
        ledger: '300.16',
        difference: '0.00',
        ties: true,
      },
    ],
    withholdings: [
      {
        schemaName: 'JournalEntry',
        name: 'JV-PAY-USD-A',
        date: '2026-07-31',
        amount: '60.16',
        side: 'credit',
        month: '2026-07',
        monthFrom: 'payrollPeriod',
        postedIn: '2026-07',
      },
      {
        schemaName: 'JournalEntry',
        name: 'JV-PAY-USD-B',
        date: '2026-08-03',
        amount: '240.00',
        side: 'credit',
        month: '2026-07',
        monthFrom: 'payrollPeriod',
        postedIn: '2026-08',
      },
    ],
    latePostings: [
      {
        schemaName: 'JournalEntry',
        name: 'JV-PAY-USD-B',
        date: '2026-08-03',
        amount: '240.00',
        side: 'credit',
        month: '2026-07',
        monthFrom: 'payrollPeriod',
        postedIn: '2026-08',
      },
    ],
    otherQuarter: [],
    differences: [],
    paymentsLeftOut: [],
    rateSources: [
      {
        referenceType: 'JournalEntry',
        referenceName: 'JV-PAY-USD-A',
        rate: '25432.5',
        source: 'Sample bank buying rate, July',
        basis: 'recorded',
        history: [{ rate: '25432.5', source: 'Sample bank buying rate, July' }],
      },
      {
        referenceType: 'JournalEntry',
        referenceName: 'JV-PAY-USD-B',
        rate: '25000',
        source: 'Sample bank buying rate, August',
        basis: 'recorded',
        history: [{ rate: '25000', source: 'Sample bank buying rate, August' }],
      },
    ],
  },
  issues: [
    {
      code: 'PIT_POSTED_LATE',
      entries: ['JV-PAY-USD-B'],
      message: 'JV-PAY-USD-B records July payroll, posted in August.',
    },
  ],
};

export const PIT_RETURN_USD_RATE_CHANGED: PitReturn = {
  ...PIT_RETURN_USD,
  ledger: {
    ...PIT_RETURN_USD.ledger,
    ties: false,
    declared42: '298.85',
    months: [
      {
        month: '2026-07',
        fromRuns: '298.85',
        ledger: '300.16',
        difference: '1.31',
        ties: false,
      },
    ],
    rateSources: PIT_RETURN_USD.ledger.rateSources!.map((d) =>
      d.referenceName === 'JV-PAY-USD-A'
        ? {
            ...d,
            rate: '26000',
            source:
              'Sample corrected rate with a long source: the buying rate from the bank used for payroll, checked against the voucher',
            history: [
              ...d.history,
              { rate: '26000', source: 'Sample corrected payroll bank rate' },
            ],
          }
        : d
    ),
  },
  issues: [
    ...PIT_RETURN_USD.issues,
    {
      code: 'PIT_RATE_CHANGED',
      entries: ['JV-PAY-USD-A'],
      message: 'The recorded VND rate changed; the USD posting is unchanged.',
    },
    {
      code: 'LEDGER_DIFFERS',
      message: 'The USD ledger differs from the converted run by 1.31.',
    },
  ],
};
