/**
 * Pacioli (#103 round 1, lead core-task r97): US payroll tax rates, wage
 * bases and thresholds, one entry per calendar year, each with its source.
 *
 * A year is picked by the **pay date** (wages count when paid: Pub 15,
 * "Wages paid"). A year that isn't here is refused in words, never guessed.
 *
 * Confirmed 2026-12-09 from:
 * - Publication 15 (2026), "For use in 2026"
 *   (https://www.irs.gov/publications/p15):
 *   - §9, "Tax rates and the social security wage base limit";
 *   - §12, Table 3 (the three prior years' bases);
 *   - §11, "Depositing Taxes" (lookback, $100,000 next-day, payment with
 *     return);
 *   - §14, "Federal Unemployment (FUTA) Tax".
 * - IRS Topic 751 (https://www.irs.gov/taxtopics/tc751, reviewed
 *   2026-11-09): 6.2% and 1.45%, each share; the 2026 base.
 * - IRS Topic 560 (https://www.irs.gov/taxtopics/tc560, reviewed
 *   2026-11-25): Additional Medicare 0.9% on wages over $200,000 in a
 *   calendar year, "without regard to filing status".
 * - US DOL, FUTA Credit Reductions (https://oui.doleta.gov/unemploy/futa_credit.asp,
 *   updated 2026-11-12): reduced_credit_states_2010-2025.xlsx (2025) and
 *   final_credit_states_2026.xlsx (2026).
 *
 * The SSA's "Contribution and Benefit Base" page
 * (https://www.ssa.gov/oact/cola/cbb.html) is the primary source for the
 * base. It refused an automated read; the bases here are Pub 15 (2026)'s.
 *
 * **Next year's entry** comes from Pub 15 for that year (published each
 * December) and DOL's final list (after November 10). Add it with its
 * sources and a pin.
 *
 * Rates are decimal strings (exact), amounts in USD.
 */

export interface UsPayrollYear {
  year: number;
  /** Social Security, each share (employee and employer). */
  socialSecurityRate: string;
  /** The Social Security wage base: wages above it per employee aren't taxed. */
  socialSecurityWageBase: string;
  /** Medicare, each share; no base. */
  medicareRate: string;
  /** Additional Medicare, the employee's only (no employer match). */
  additionalMedicareRate: string;
  /** Wages per employee per calendar year above which it is withheld. */
  additionalMedicareThreshold: string;
  /** FUTA's gross rate, its base per employee, the maximum state credit. */
  futaRate: string;
  futaWageBase: string;
  futaMaxCredit: string;
  /** States whose FUTA credit is reduced this year, by the reduction. */
  futaCreditReductions: Record<string, string>;
  /** Pub 15 §11 deposit thresholds. */
  deposit: {
    /** Lookback-period taxes at or under this: monthly; over: semiweekly. */
    lookbackMonthlyMax: string;
    /** Taxes accumulated on a day at or over this: deposit next business day. */
    nextDay: string;
    /** A quarter's (or the prior quarter's) liability under this may be paid with Form 941. */
    payWithReturnUnder: string;
    /** FUTA owed for a quarter at or under this needn't be deposited yet. */
    futaDepositOver: string;
  };
  sources: string[];
}

const PUB15_2026 =
  'IRS Publication 15 (2026), https://www.irs.gov/publications/p15';
const TOPIC_751 = 'IRS Topic 751, https://www.irs.gov/taxtopics/tc751';
const TOPIC_560 = 'IRS Topic 560, https://www.irs.gov/taxtopics/tc560';
const DOL_FUTA =
  'US DOL, FUTA Credit Reductions, https://oui.doleta.gov/unemploy/futa_credit.asp';

const COMMON = {
  socialSecurityRate: '0.062',
  medicareRate: '0.0145',
  additionalMedicareRate: '0.009',
  additionalMedicareThreshold: '200000',
  futaRate: '0.06',
  futaWageBase: '7000',
  futaMaxCredit: '0.054',
  deposit: {
    lookbackMonthlyMax: '50000',
    nextDay: '100000',
    payWithReturnUnder: '2500',
    futaDepositOver: '500',
  },
};

export const US_PAYROLL_YEARS: readonly UsPayrollYear[] = [
  {
    year: 2025,
    ...COMMON,
    // Pub 15 (2026) §12 Table 3: "2025—social security | $176,100 | 12.4%".
    socialSecurityWageBase: '176100',
    // DOL reduced_credit_states_2010-2025.xlsx, CY 2025.
    futaCreditReductions: { CA: '0.012', VI: '0.045' },
    sources: [
      `${PUB15_2026}, §12 Table 3 (the 2025 base)`,
      TOPIC_751,
      TOPIC_560,
      `${DOL_FUTA} (CY 2025: California 1.2%, Virgin Islands 4.5%)`,
    ],
  },
  {
    year: 2026,
    ...COMMON,
    // Pub 15 (2026) §9 and Topic 751: "For earnings in 2026, this base limit is $184,500."
    socialSecurityWageBase: '184500',
    // DOL final_credit_states_2026.xlsx, column "Final 2026 FUTA Credit
    // Reduction": California 1.5% (its BCR add-on waived). The Virgin
    // Islands repaid all outstanding advances before November 10, 2026,
    // so its final reduction is 0 (its 4.8% "due to outstanding advance"
    // doesn't apply; core-verify r61 S2-1).
    futaCreditReductions: { CA: '0.015' },
    sources: [
      `${PUB15_2026}, §9, §11, §14`,
      TOPIC_751,
      TOPIC_560,
      `${DOL_FUTA} (final 2026: California 1.5%; the Virgin Islands repaid before November 10, so none)`,
    ],
  },
];

/** A year the table doesn't hold. */
export class PayrollYearError extends Error {
  readonly code = 'PAYROLL_YEAR_UNKNOWN';
  constructor(readonly year: number) {
    super(
      `${year}'s US payroll rates aren't in Pacioli yet (it has ${US_PAYROLL_YEARS.map(
        (y) => y.year
      ).join(
        ', '
      )}). They're added from that year's Publication 15 and the Department of Labor's credit reductions; nothing was guessed.`
    );
    this.name = 'PayrollYearError';
  }
}

/** The year's entry, or PayrollYearError. */
export function usPayrollYear(year: number): UsPayrollYear {
  const y = US_PAYROLL_YEARS.find((e) => e.year === year);
  if (!y) throw new PayrollYearError(year);
  return y;
}
