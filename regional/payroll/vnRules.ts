/**
 * Pacioli (#40): Vietnam's payroll rules as effective-dated data.
 *
 * Every table is a list of periods, each valid from a date (inclusive) until
 * the next one starts. A change in the law is a new row, not new code: the
 * calculation (agent-tools/payroll/vnPayroll.ts) takes, for a payroll date,
 * the row in force on that date.
 *
 * PREVIEW: compiled from the decrees and resolutions named on each row, not
 * yet reviewed by a Vietnamese accountant (anh Nam, through the Human). Rows
 * marked `pendingReview` are the ones most in need of confirmation. Until the
 * review, every result says so (`status: "preview"`).
 *
 * Amounts are VND a month.
 */

export interface Effective<T> {
  /** YYYY-MM-DD, inclusive. */
  from: string;
  value: T;
  /** The legal source. */
  source: string;
  pendingReview?: string;
}

/** Mức lương cơ sở (base salary): BHXH and BHYT are capped at 20 times it. */
export const BASE_SALARY: Effective<number>[] = [
  { from: '2023-07-01', value: 1_800_000, source: 'Nghị định 24/2023/NĐ-CP' },
  { from: '2024-07-01', value: 2_340_000, source: 'Nghị định 73/2024/NĐ-CP' },
];

export type Region = 'I' | 'II' | 'III' | 'IV';

/** Lương tối thiểu vùng (regional minimum wage): BHTN is capped at 20 times it. */
export const REGIONAL_MINIMUM_WAGE: Effective<Record<Region, number>>[] = [
  {
    from: '2022-07-01',
    value: { I: 4_680_000, II: 4_160_000, III: 3_640_000, IV: 3_250_000 },
    source: 'Nghị định 38/2022/NĐ-CP',
  },
  {
    from: '2024-07-01',
    value: { I: 4_960_000, II: 4_410_000, III: 3_860_000, IV: 3_450_000 },
    source: 'Nghị định 74/2024/NĐ-CP',
  },
  {
    from: '2026-01-01',
    value: { I: 5_310_000, II: 4_730_000, III: 4_140_000, IV: 3_700_000 },
    source: 'Nghị định 293/2025/NĐ-CP',
    pendingReview:
      'the 2026 regional minimum wages: confirm the decree and amounts',
  },
];

/** Contribution rates, as fractions of the insurance salary (capped). */
export interface InsuranceRates {
  employee: { bhxh: number; bhyt: number; bhtn: number };
  /**
   * BHXH: 17% (3% sickness and maternity, 14% retirement and survivorship)
   * + 0.5% occupational accident and disease.
   */
  employer: { bhxh: number; bhyt: number; bhtn: number };
  /** Kinh phí công đoàn, paid by the employer when it applies. */
  tradeUnionFee: number;
  /** Caps, as multiples: BHXH and BHYT × base salary, BHTN × regional minimum. */
  capMultiple: number;
}

export const INSURANCE_RATES: Effective<InsuranceRates>[] = [
  {
    from: '2018-01-01',
    value: {
      employee: { bhxh: 0.08, bhyt: 0.015, bhtn: 0.01 },
      employer: { bhxh: 0.175, bhyt: 0.03, bhtn: 0.01 },
      tradeUnionFee: 0.02,
      capMultiple: 20,
    },
    source:
      'Luật BHXH 2014 (and 2024, from 2025-07-01), Luật BHYT, Luật Việc làm; Nghị định 58/2020/NĐ-CP (0.5% TNLĐ-BNN); Luật Công đoàn (2% KPCĐ)',
  },
];

/** Giảm trừ gia cảnh (family deductions), a month. */
export interface FamilyDeductions {
  personal: number;
  perDependant: number;
}

export const FAMILY_DEDUCTIONS: Effective<FamilyDeductions>[] = [
  {
    from: '2020-07-01',
    value: { personal: 11_000_000, perDependant: 4_400_000 },
    source: 'Nghị quyết 954/2020/UBTVQH14',
  },
  {
    from: '2026-01-01',
    value: { personal: 15_500_000, perDependant: 6_200_000 },
    source: 'Nghị quyết 110/2025/UBTVQH15',
    pendingReview:
      'the 2026 family deductions: confirm the resolution and amounts',
  },
];

/** A progressive bracket: income up to `upTo` (null: no limit) at `rate`. */
export interface Bracket {
  upTo: number | null;
  rate: number;
}

/** Biểu thuế lũy tiến từng phần, for a resident employee's monthly income. */
export const PIT_BRACKETS: Effective<Bracket[]>[] = [
  {
    from: '2009-01-01',
    value: [
      { upTo: 5_000_000, rate: 0.05 },
      { upTo: 10_000_000, rate: 0.1 },
      { upTo: 18_000_000, rate: 0.15 },
      { upTo: 32_000_000, rate: 0.2 },
      { upTo: 52_000_000, rate: 0.25 },
      { upTo: 80_000_000, rate: 0.3 },
      { upTo: null, rate: 0.35 },
    ],
    source: 'Luật Thuế TNCN 2007 (sửa đổi 2012), Điều 22',
    pendingReview:
      'the new personal income tax law (2025) changes the brackets; add its table and date once confirmed',
  },
];

/**
 * A non-resident's employment income: a flat rate on the taxable income,
 * with no family deduction (r182, #109 part 2).
 */
export const NON_RESIDENT_PIT_RATE: Effective<number>[] = [
  {
    from: '2009-01-01',
    value: 0.2,
    source: 'Luật Thuế TNCN 2007 (sửa đổi 2012), Điều 25',
    pendingReview:
      'secondary for periods under the 2025 personal income tax law: confirm its non-resident rate and the date it applies from',
  },
];

/** The row of `table` in force on `date`, or undefined before the first. */
export function inForce<T>(
  table: Effective<T>[],
  date: string
): Effective<T> | undefined {
  let found: Effective<T> | undefined;
  for (const row of table) {
    if (row.from <= date && (!found || row.from > found.from)) found = row;
  }
  return found;
}

/** TT133 accounts a payroll entry posts to. */
export const VN_PAYROLL_ACCOUNTS = {
  /** Phải trả công nhân viên. */
  payable: '3341',
  bhxh: '3383',
  bhyt: '3384',
  bhtn: '3385',
  tradeUnion: '3382',
  /** Thuế thu nhập cá nhân. */
  pit: '3335',
} as const;

/**
 * agent r187: the payroll accounts on the company's chart. Circular 99/2025
 * (organization type tt99) keeps unemployment insurance (bảo hiểm thất
 * nghiệp) on 3386, as Circular 200 did; Circular 133's 3385 isn't in its
 * chart. The other accounts have the same codes on both.
 */
export function vnPayrollAccountsFor(
  organizationType: string | null | undefined
): Record<keyof typeof VN_PAYROLL_ACCOUNTS, string> {
  return organizationType === 'tt99'
    ? { ...VN_PAYROLL_ACCOUNTS, bhtn: '3386' }
    : { ...VN_PAYROLL_ACCOUNTS };
}

export const VN_PAYROLL_STATUS_NOTE =
  'Bản xem trước, cần kế toán rà soát. Preview, needs local review: the rates, caps, deductions and brackets come from the decrees and resolutions named with each rule and have not yet been reviewed by a Vietnamese accountant.';
