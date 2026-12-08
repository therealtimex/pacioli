/**
 * Pacioli (#94, preview): which Form 990 return a US tax-exempt organization
 * files, from its gross receipts and total assets. Pure: amounts are exact
 * cents (bigint), so the tests and the tool share one decision.
 *
 * - Gross receipts are the year's total received from all sources, with no
 *   cost subtracted (the Instructions for Form 990: line 12 plus 6b, 7b, 8b,
 *   9b and 10b).
 * - 990-N needs gross receipts "normally" $50,000 or less, judged on the
 *   organization's age, not on how long its books have been in Pacioli
 *   (`normallyTest`). A year the test needs and nobody has is never taken as
 *   zero: the answer names it.
 * - 990-EZ: this year's gross receipts under $200,000 and total assets at
 *   the year's end under $500,000. Otherwise 990.
 *
 * The limits are data (FORM_990_THRESHOLDS), dated and sourced, so a change
 * is a data edit and a test. Every answer says it is a preview, to review
 * with a US preparer, and never a filing.
 */

export const FORM_990_PREVIEW_NOTE =
  'Preview: review with a US preparer. Not a filing.';

export type Return990 = '990-N' | '990-EZ' | '990';

/** One row of the threshold table: which return, when, since, from where. */
export interface Threshold990 {
  returnType: Return990;
  /** What the row asks, in words. */
  when: string;
  /** Limits in dollars, as decimal strings. */
  limits: Record<string, string>;
  /** Tax years beginning on or after this date. */
  effectiveFrom: string;
  source: string;
  /** When the figures were last checked against the source. */
  checkedOn: string;
}

/**
 * Checked 2026-12-08 against the IRS pages named, to confirm with a US
 * preparer before the tool leaves preview.
 */
export const FORM_990_THRESHOLDS: readonly Threshold990[] = [
  {
    returnType: '990-N',
    when: 'gross receipts normally 50,000 or less: 75,000 or less in the first tax year; an average of 60,000 or less over the first two; an average of 50,000 or less over the three tax years ending with this one',
    limits: {
      normally: '50000.00',
      firstYear: '75000.00',
      firstTwoYearsAverage: '60000.00',
    },
    effectiveFrom: '2010-01-01',
    source:
      'IRS, "Annual Electronic Notice (Form 990-N)"; Instructions for Form 990, "Who must file"',
    checkedOn: '2026-12-08',
  },
  {
    returnType: '990-EZ',
    when: 'gross receipts under 200,000 and total assets at the end of the year under 500,000',
    limits: { grossReceipts: '200000.00', totalAssets: '500000.00' },
    effectiveFrom: '2010-01-01',
    source: 'Instructions for Form 990-EZ, "Who must file"',
    checkedOn: '2026-12-08',
  },
  {
    returnType: '990',
    when: 'gross receipts 200,000 or more, or total assets 500,000 or more',
    limits: {},
    effectiveFrom: '2010-01-01',
    source: 'Instructions for Form 990, "Who must file"',
    checkedOn: '2026-12-08',
  },
];

/** What every answer assumes; the preparer decides the rest. */
export const FORM_990_ASSUMES: readonly string[] = [
  'a 501(c) organization that is not a private foundation (those file Form 990-PF)',
  'not a 509(a)(3) supporting organization (those file Form 990 or 990-EZ however small)',
  'not a church or a governmental unit, which may not need to file at all',
];

const row = (r: Return990) =>
  FORM_990_THRESHOLDS.find((x) => x.returnType === r) as Threshold990;

/** "38500.00" (or "-12.5", "7") → cents. Throws on anything else. */
export function toCents(amount: string): bigint {
  const m = /^(-)?(\d+)(?:\.(\d{1,2}))?$/.exec(amount.trim());
  if (!m) throw new Error(`not an amount: ${amount}`);
  const cents = BigInt(m[2]) * 100n + BigInt((m[3] ?? '').padEnd(2, '0'));
  return m[1] ? -cents : cents;
}

/** Cents → "38500.00". */
export function fromCents(c: bigint): string {
  const neg = c < 0n;
  const a = neg ? -c : c;
  return `${neg ? '-' : ''}${a / 100n}.${String(a % 100n).padStart(2, '0')}`;
}

/** The average, rounded half up to the cent, for display only. */
function averageCents(sum: bigint, n: number): bigint {
  const d = BigInt(n);
  return sum >= 0n ? (sum * 2n + d) / (2n * d) : -((-sum * 2n + d) / (2n * d));
}

export type YearSource = 'books' | 'stated';
export interface YearReceipts {
  /** The fiscal year, by the calendar year it begins in. */
  fiscalYear: number;
  amount: bigint;
  source: YearSource;
  /** For a stated year: where the figure comes from (e.g. last year's return). */
  statedSource?: string;
}

export type NormallyRule = 'first-year' | 'two-year' | 'three-year';

export interface NormallyResult {
  decided: boolean;
  /** Which rule applies; null when the organization's age isn't known. */
  rule: NormallyRule | null;
  /** The years the rule needs, oldest first. */
  needs: number[];
  /** The figures it has for them (from the books or stated). */
  years: YearReceipts[];
  /** What it lacks: 'firstTaxYear' and/or the years with no figure. */
  missing: string[];
  sum: bigint | null;
  average: bigint | null;
  limit: bigint;
  /** decided: whether gross receipts are normally within the limit. */
  withinLimit: boolean | null;
  /**
   * Not decided: what the years it has would give, clearly not the test
   * (lead r126 answer 7).
   */
  fromKnownYearsOnly: {
    years: YearReceipts[];
    average: bigint;
    limit: bigint;
    wouldBeWithinLimit: boolean;
  } | null;
}

/**
 * The "normally $50,000 or less" test for `fiscalYear`.
 * - firstTaxYear = fiscalYear: the first year, limit 75,000 on its own.
 * - firstTaxYear = fiscalYear − 1: the first two years averaged, 60,000.
 * - older: the three years ending with this one averaged, 50,000.
 * - no firstTaxYear: undecided; the three-year rule's years are shown as
 *   known-years-only.
 * `known` gives each year's figure that is in the books or stated.
 */
export function normallyTest(
  fiscalYear: number,
  firstTaxYear: number | null,
  known: ReadonlyMap<number, YearReceipts>
): NormallyResult {
  const limits = row('990-N').limits;
  let rule: NormallyRule | null = null;
  let needs: number[];
  let limit: bigint;
  if (firstTaxYear === null) {
    needs = [fiscalYear - 2, fiscalYear - 1, fiscalYear];
    limit = toCents(limits.normally);
  } else if (fiscalYear === firstTaxYear) {
    rule = 'first-year';
    needs = [fiscalYear];
    limit = toCents(limits.firstYear);
  } else if (fiscalYear === firstTaxYear + 1) {
    rule = 'two-year';
    needs = [firstTaxYear, fiscalYear];
    limit = toCents(limits.firstTwoYearsAverage);
  } else {
    rule = 'three-year';
    needs = [fiscalYear - 2, fiscalYear - 1, fiscalYear];
    limit = toCents(limits.normally);
  }
  const years = needs
    .map((y) => known.get(y))
    .filter((x): x is YearReceipts => !!x);
  const missing = [
    ...(firstTaxYear === null ? ['firstTaxYear'] : []),
    ...needs.filter((y) => !known.has(y)).map(String),
  ];
  const sumOf = (ys: YearReceipts[]) => ys.reduce((s, y) => s + y.amount, 0n);
  if (!missing.length) {
    const sum = sumOf(years);
    return {
      decided: true,
      rule,
      needs,
      years,
      missing,
      sum,
      average: averageCents(sum, years.length),
      limit,
      // The sum against n × limit: no rounding decides it.
      withinLimit: sum <= limit * BigInt(years.length),
      fromKnownYearsOnly: null,
    };
  }
  const fromKnownYearsOnly = years.length
    ? {
        years,
        average: averageCents(sumOf(years), years.length),
        limit,
        wouldBeWithinLimit: sumOf(years) <= limit * BigInt(years.length),
      }
    : null;
  return {
    decided: false,
    rule,
    needs,
    years,
    missing,
    sum: null,
    average: null,
    limit,
    withinLimit: null,
    fromKnownYearsOnly,
  };
}

export interface ReturnDecision {
  returnType: Return990 | 'undetermined';
  /** The threshold row that decided it (none when undetermined). */
  threshold: Threshold990 | null;
  /** Returns the organization may file instead (a bigger one). */
  mayInstead: Return990[];
  reasons: string[];
}

const usd = (c: bigint) => {
  const [whole, frac] = fromCents(c < 0n ? -c : c).split('.');
  return `${c < 0n ? '-' : ''}${whole.replace(/\B(?=(\d{3})+(?!\d))/g, ',')}${
    frac === '00' ? '' : `.${frac}`
  }`;
};

/**
 * The return: 990 when this year's gross receipts or total assets reach the
 * 990-EZ limits (whatever the normally test says); else 990-N when gross
 * receipts are normally within the limit, 990-EZ when not; undetermined
 * when the normally test can't be decided.
 * `grossReceiptsComplete`: false when this year isn't wholly in the books
 * and nobody stated it, so its figure is only a floor (it can still prove
 * 990, never less).
 */
export function decideReturn(input: {
  fiscalYear: number;
  grossReceipts: bigint;
  grossReceiptsComplete: boolean;
  totalAssets: bigint;
  normally: NormallyResult;
}): ReturnDecision {
  const ez = row('990-EZ');
  const gLimit = toCents(ez.limits.grossReceipts);
  const aLimit = toCents(ez.limits.totalAssets);
  const {
    fiscalYear: y,
    grossReceipts: g,
    totalAssets: a,
    normally: n,
  } = input;
  if (g >= gLimit || a >= aLimit) {
    return {
      returnType: '990',
      threshold: row('990'),
      mayInstead: [],
      reasons: [
        g >= gLimit
          ? `gross receipts ${usd(g)} in ${y}${
              input.grossReceiptsComplete ? '' : ' (at least)'
            } are 200,000 or more`
          : `total assets ${usd(a)} at the end of ${y} are 500,000 or more`,
      ],
    };
  }
  if (!input.grossReceiptsComplete || !n.decided) {
    const lacks = n.missing.map((m) =>
      m === 'firstTaxYear'
        ? 'firstTaxYear (the organization’s first tax year)'
        : `gross receipts for ${m} (statedGrossReceipts)`
    );
    return {
      returnType: 'undetermined',
      threshold: null,
      mayInstead: [],
      reasons: [
        `990-N or 990-EZ: gross receipts ${usd(g)} in ${y}${
          input.grossReceiptsComplete ? '' : ' (at least)'
        } and total assets ${usd(
          a
        )} are under the 990-EZ limits; the normally test needs ${lacks.join(
          ' and '
        )}`,
      ],
    };
  }
  const avg = usd(n.average as bigint);
  const limit = usd(n.limit);
  const ruleWords =
    n.rule === 'first-year'
      ? `in ${y}, its first tax year (limit ${limit})`
      : n.rule === 'two-year'
      ? `averaged over its first two tax years ${n.needs.join(
          ' and '
        )} (limit ${limit})`
      : `averaged over ${n.needs.join(', ')} (limit ${limit})`;
  if (n.withinLimit) {
    return {
      returnType: '990-N',
      threshold: row('990-N'),
      mayInstead: ['990-EZ', '990'],
      reasons: [`gross receipts normally ${avg}: ${ruleWords}, so 990-N`],
    };
  }
  return {
    returnType: '990-EZ',
    threshold: row('990-EZ'),
    mayInstead: ['990'],
    reasons: [
      `gross receipts normally ${avg}: ${ruleWords}, over it, so not 990-N`,
      `gross receipts ${usd(g)} under 200,000 and total assets ${usd(
        a
      )} under 500,000, so 990-EZ`,
    ],
  };
}
