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
 * - Otherwise 990-EZ: this year's gross receipts under $200,000 and total
 *   assets at the year's end under $500,000. Else 990. Assets never take
 *   990-N away (Instructions for Form 990, General Instruction A); receipts
 *   of $200,000 or more can never pass the normally test.
 *
 * The limits are data (FORM_990_THRESHOLDS), dated and sourced, so a change
 * is a data edit and a test. Every answer says it is a preview, to review
 * with a US preparer, and never a filing.
 */

import type { AccountTerm, FormDefinition } from './types';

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
    when: 'not 990-N, gross receipts under 200,000 and total assets at the end of the year under 500,000',
    limits: { grossReceipts: '200000.00', totalAssets: '500000.00' },
    effectiveFrom: '2010-01-01',
    source: 'Instructions for Form 990-EZ, "Who must file"',
    checkedOn: '2026-12-08',
  },
  {
    returnType: '990',
    when: 'gross receipts 200,000 or more; or total assets 500,000 or more when gross receipts are not normally 50,000 or less (990-N stays open whatever the assets)',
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

/**
 * #105-1 (tools-dev, plan-105.md §1; Product/UX words-105 A4): a private
 * foundation files Form 990-PF every year, whatever its size, and files it
 * electronically. Instructions for Form 990-PF (2025),
 * www.irs.gov/instructions/i990pf, "A. Who Must File" ("Private
 * foundations exempt under section 501(a)") and "J. When and How To File",
 * "Required electronic filing". Checked 2026-12-11.
 */
export const FORM_990PF_RETURN = {
  returnType: '990-PF',
  reason:
    'A private foundation files Form 990-PF every year, whatever its size, and files it electronically.',
  formLinesNote:
    "These are Form 990 lines, kept for reference. A private foundation files Form 990-PF instead; Pacioli doesn't prepare its summary yet.",
  assumes: [
    'a private foundation that is not an operating foundation, not an exempt operating foundation, and not a charitable trust treated as a foundation',
  ],
  source:
    'Instructions for Form 990-PF (2025), www.irs.gov/instructions/i990pf: "A. Who Must File"; "J. When and How To File", "Required electronic filing"',
  checkedOn: '2026-12-11',
} as const;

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

/**
 * core2 r142 (Product/UX r157 S4, the lead; shared with Form 1120-S): an
 * amount in a sentence an owner or preparer reads, thousands grouped and
 * two decimals: 10,000.00; −2,000.00; 0.05. `dropZeroCents`: no ".00" on
 * a whole amount (the 990's words; a figure with cents keeps them). A
 * negative takes the true minus (U+2212), as the owner pages do (Product/UX
 * words-r142 S4). Never the process locale: en-US grouping always. JSON
 * amounts and CSV amount columns stay `fromCents`.
 */
export function formatOwnerAmount(
  amount: bigint | string,
  opts: { dropZeroCents?: boolean } = {}
): string {
  const c = typeof amount === 'string' ? toCents(amount) : amount;
  const [whole, frac] = fromCents(c < 0n ? -c : c).split('.');
  return `${c < 0n ? '\u2212' : ''}${whole.replace(
    /\B(?=(\d{3})+(?!\d))/g,
    ','
  )}${opts.dropZeroCents && frac === '00' ? '' : `.${frac}`}`;
}

/** The average, rounded half up to the cent, for display only. */
function averageCents(sum: bigint, n: number): bigint {
  const d = BigInt(n);
  return sum >= 0n ? (sum * 2n + d) / (2n * d) : -((-sum * 2n + d) / (2n * d));
}

/** The 990's words: whole dollars without ".00", as the IRS limits read. */
const usd = (c: bigint) => formatOwnerAmount(c, { dropZeroCents: true });

/**
 * 'books-floor': this fiscal year, not wholly in the books and not stated:
 * what the books have so far, a floor (the year's whole figure is at least
 * this).
 */
export type YearSource = 'books' | 'stated' | 'books-floor';
export interface YearReceipts {
  /** The fiscal year, by the calendar year it begins in. */
  fiscalYear: number;
  amount: bigint;
  source: YearSource;
  /** For a stated year: where the figure comes from (e.g. last year's return). */
  statedSource?: string;
}

export type NormallyRule = 'first-year' | 'two-year' | 'three-year';

/**
 * The third tax year of an organization whose first tax year may have been
 * short. Appendix B of the Instructions for Form 990 goes by age: "between
 * 1 and 3 years old", the first two tax years averaged (60,000); "three
 * years old or more", the three years ending with this one (50,000). An
 * organization formed after the first day of its first tax year is under
 * three at the end of its third, and Appendix B doesn't say on which date
 * the age counts. So both rules are run; when they agree the answer stands,
 * when they don't it is the preparer's question, never chosen here.
 */
export interface AgeQuestion {
  /** As given: true formed after the first tax year's first day; null not said. */
  firstTaxYearShort: boolean | null;
  twoYear: {
    needs: number[];
    years: YearReceipts[];
    average: bigint | null;
    limit: bigint;
    withinLimit: boolean | null;
    missing: string[];
  };
  threeYearWithinLimit: boolean | null;
  /** true: both rules give the same answer; false: they differ; null: one can't be decided. */
  agree: boolean | null;
  note: string;
}

export interface NormallyResult {
  decided: boolean;
  /** Which rule applies; null when the organization's age isn't known. */
  rule: NormallyRule | null;
  /** The years the rule needs, oldest first. */
  needs: number[];
  /** The figures it has for them (from the books, stated, or a floor). */
  years: YearReceipts[];
  /** What it lacks: 'firstTaxYear' and/or the years with no figure. */
  missing: string[];
  sum: bigint | null;
  average: bigint | null;
  limit: bigint;
  /** decided: whether gross receipts are normally within the limit. */
  withinLimit: boolean | null;
  /**
   * Decided on this year's floor: the years with it already sum over the
   * limit, so the whole year can only be further over (never within).
   */
  onFloor: boolean;
  /** The third tax year when the first may have been short; else null. */
  ageQuestion: AgeQuestion | null;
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

interface RuleCheck {
  rule: NormallyRule | null;
  needs: number[];
  limit: bigint;
  years: YearReceipts[];
  missing: string[];
  sum: bigint | null;
  average: bigint | null;
  withinLimit: boolean | null;
  onFloor: boolean;
}

const sumOf = (ys: YearReceipts[]) => ys.reduce((s, y) => s + y.amount, 0n);

/** One rule on the figures known, with this year's floor when it has one. */
function checkRule(
  rule: NormallyRule | null,
  needs: number[],
  limit: bigint,
  known: ReadonlyMap<number, YearReceipts>,
  floor: YearReceipts | null
): RuleCheck {
  const missing = needs.filter((y) => !known.has(y)).map(String);
  const cap = (n: number) => limit * BigInt(n);
  if (!missing.length) {
    const years = needs.map((y) => known.get(y) as YearReceipts);
    const sum = sumOf(years);
    return {
      rule,
      needs,
      limit,
      years,
      missing,
      sum,
      average: averageCents(sum, years.length),
      // The sum against n × limit: no rounding decides it.
      withinLimit: sum <= cap(years.length),
      onFloor: false,
    };
  }
  // Only this year lacks its whole figure: if its floor already takes the
  // sum over the limit, the whole year can only be further over.
  if (
    floor &&
    missing.length === 1 &&
    missing[0] === String(floor.fiscalYear) &&
    floor.amount >= 0n
  ) {
    const years = needs.map((y) => known.get(y) ?? floor);
    const sum = sumOf(years);
    if (sum > cap(years.length))
      return {
        rule,
        needs,
        limit,
        years,
        missing: [],
        sum,
        average: averageCents(sum, years.length),
        withinLimit: false,
        onFloor: true,
      };
  }
  return {
    rule,
    needs,
    limit,
    years: needs.map((y) => known.get(y)).filter((x): x is YearReceipts => !!x),
    missing,
    sum: null,
    average: null,
    withinLimit: null,
    onFloor: false,
  };
}

/** r130 (Product/UX S4): a whole predicate, never "is can't be decided". */
const withinWords = (w: boolean | null) =>
  w === null
    ? 'can’t be decided yet'
    : w
    ? 'is within the limit'
    : 'is over the limit';

/** "a", "a and b", "a, b and c". */
const listWords = (xs: string[]) =>
  xs.length < 2
    ? xs.join('')
    : `${xs.slice(0, -1).join(', ')} and ${xs[xs.length - 1]}`;

/**
 * The "normally $50,000 or less" test for `fiscalYear`.
 * - firstTaxYear = fiscalYear: the first year, limit 75,000 on its own.
 * - firstTaxYear = fiscalYear − 1: the first two years averaged, 60,000.
 * - older: the three years ending with this one averaged, 50,000. In the
 *   third tax year, unless `firstTaxYearShort` is false, the two-year rule
 *   is run as well (`AgeQuestion`).
 * - no firstTaxYear: undecided; the three-year rule's years are shown as
 *   known-years-only.
 * `known` gives each year's figure that is in the books or stated. `floor`:
 * this year's figure so far when it isn't wholly in the books nor stated.
 */
export function normallyTest(
  fiscalYear: number,
  firstTaxYear: number | null,
  known: ReadonlyMap<number, YearReceipts>,
  opts: { floor?: YearReceipts | null; firstTaxYearShort?: boolean | null } = {}
): NormallyResult {
  const limits = row('990-N').limits;
  const floor = opts.floor ?? null;
  const short = opts.firstTaxYearShort ?? null;
  const fromKnown = (c: RuleCheck) =>
    c.years.length
      ? {
          years: c.years,
          average: averageCents(sumOf(c.years), c.years.length),
          limit: c.limit,
          wouldBeWithinLimit:
            sumOf(c.years) <= c.limit * BigInt(c.years.length),
        }
      : null;
  const result = (
    c: RuleCheck,
    extra: Partial<NormallyResult> = {}
  ): NormallyResult => ({
    decided: c.withinLimit !== null,
    rule: c.rule,
    needs: c.needs,
    years: c.years,
    missing: c.missing,
    sum: c.sum,
    average: c.average,
    limit: c.limit,
    withinLimit: c.withinLimit,
    onFloor: c.onFloor,
    ageQuestion: null,
    fromKnownYearsOnly: c.withinLimit === null ? fromKnown(c) : null,
    ...extra,
  });
  const threeYears = [fiscalYear - 2, fiscalYear - 1, fiscalYear];
  if (firstTaxYear === null) {
    const c = checkRule(
      null,
      threeYears,
      toCents(limits.normally),
      known,
      null
    );
    return result(
      { ...c, missing: ['firstTaxYear', ...c.missing] },
      {
        decided: false,
        sum: null,
        average: null,
        withinLimit: null,
        onFloor: false,
        fromKnownYearsOnly: fromKnown(c),
      }
    );
  }
  if (fiscalYear === firstTaxYear)
    return result(
      checkRule(
        'first-year',
        [fiscalYear],
        toCents(limits.firstYear),
        known,
        floor
      )
    );
  const twoYear = () =>
    checkRule(
      'two-year',
      [firstTaxYear, firstTaxYear + 1],
      toCents(limits.firstTwoYearsAverage),
      known,
      floor
    );
  if (fiscalYear === firstTaxYear + 1) return result(twoYear());
  const c3 = checkRule(
    'three-year',
    threeYears,
    toCents(limits.normally),
    known,
    floor
  );
  if (fiscalYear !== firstTaxYear + 2 || short === false) return result(c3);

  // The third tax year, the first maybe short: both rules.
  const c2 = twoYear();
  const agree =
    c3.withinLimit === null || c2.withinLimit === null
      ? null
      : c3.withinLimit === c2.withinLimit;
  const formed =
    short === true
      ? `it was formed after the first day of ${firstTaxYear}, so it is under three years old at the end of ${fiscalYear}`
      : `if it was formed after the first day of ${firstTaxYear}, it is under three years old at the end of ${fiscalYear}`;
  const both = `the three-year rule (${threeYears.join(', ')}, limit ${usd(
    c3.limit
  )}) ${withinWords(
    c3.withinLimit
  )}; the two-year rule (its first two tax years ${firstTaxYear} and ${
    firstTaxYear + 1
  }, limit ${usd(c2.limit)}) ${withinWords(c2.withinLimit)}`;
  const note =
    agree === true
      ? `Its third tax year: ${both}. They agree, so the organization’s age at the year’s end doesn’t change the answer.`
      : `Its third tax year: ${both}. Appendix B of the Instructions for Form 990 goes by age: “between 1 and 3 years old”, the first two tax years; “three years old or more”, the three years ending with this one. ${formed[0].toUpperCase()}${formed.slice(
          1
        )}, and Appendix B doesn’t say on which date the age counts: a question for the preparer, not chosen here.${
          short === null
            ? ` If it existed on the first day of ${firstTaxYear}, give firstTaxYearShort: false (the three-year rule).`
            : ''
        }`;
  const ageQuestion: AgeQuestion = {
    firstTaxYearShort: short,
    twoYear: {
      needs: c2.needs,
      years: c2.years,
      average: c2.average,
      limit: c2.limit,
      withinLimit: c2.withinLimit,
      missing: c2.missing,
    },
    threeYearWithinLimit: c3.withinLimit,
    agree,
    note,
  };
  if (agree === true) return result(c3, { ageQuestion });
  const missing = [...new Set([...c2.missing, ...c3.missing])].sort();
  return result(
    { ...c3, missing },
    {
      decided: false,
      sum: null,
      average: null,
      withinLimit: null,
      onFloor: false,
      ageQuestion,
      fromKnownYearsOnly: missing.length ? fromKnown(c3) : null,
    }
  );
}

export interface ReturnDecision {
  returnType: Return990 | 'undetermined';
  /** The threshold row that decided it (none when undetermined). */
  threshold: Threshold990 | null;
  /** Returns the organization may file instead (a bigger one). */
  mayInstead: Return990[];
  reasons: string[];
}

/**
 * The return (Instructions for Form 990, General Instruction A): 990 when
 * this year's gross receipts reach 200,000. Else 990-N when gross receipts
 * are normally within the limit, whatever the assets: the 500,000 assets
 * limit only separates 990-EZ from 990 (an organization eligible for 990-N
 * is excepted from it). Else 990 when total assets reach 500,000, 990-EZ
 * when not; undetermined when the normally test can't be decided.
 * `grossReceiptsComplete`: false when this year isn't wholly in the books
 * and nobody stated it, so its figure is only a floor: it can prove 990,
 * and it proves "not 990-N" when the test is over on it (`onFloor`); then
 * 990 at 500,000 assets, else 990-EZ while the whole year stays under
 * 200,000.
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
  const complete = input.grossReceiptsComplete;
  const atLeast = complete ? '' : ' (at least)';
  if (g >= gLimit) {
    return {
      returnType: '990',
      threshold: row('990'),
      mayInstead: [],
      reasons: [
        `gross receipts ${usd(g)} in ${y}${atLeast} are 200,000 or more`,
      ],
    };
  }
  const bigAssets = a >= aLimit;
  const assetsWords = `total assets ${usd(
    a
  )} at the end of ${y} are 500,000 or more`;
  const ageNote = n.ageQuestion ? [n.ageQuestion.note] : [];
  // A floor proves only "over"; decided within on it can't happen, but a
  // floor never yields 990-N.
  if (!n.decided || (!complete && !n.onFloor)) {
    const lacks = (n.decided ? [String(y)] : n.missing).map((m) =>
      m === 'firstTaxYear'
        ? 'firstTaxYear (the organization’s first tax year)'
        : `gross receipts for ${m} (statedGrossReceipts)`
    );
    const why =
      n.ageQuestion?.agree === false
        ? 'the normally test’s rule is the preparer’s question'
        : `the normally test needs ${listWords(lacks)}`;
    return {
      returnType: 'undetermined',
      threshold: null,
      mayInstead: [],
      reasons: [
        bigAssets
          ? `990-N or 990: gross receipts ${usd(
              g
            )} in ${y}${atLeast} are under 200,000 and ${assetsWords}, so not 990-EZ; ${why}`
          : `990-N or 990-EZ: gross receipts ${usd(
              g
            )} in ${y}${atLeast} and total assets ${usd(
              a
            )} are under the 990-EZ limits; ${why}`,
        ...ageNote,
      ],
    };
  }
  const avg = `${n.onFloor ? 'at least ' : ''}${usd(n.average as bigint)}`;
  const limit = usd(n.limit);
  const ruleWords =
    n.rule === 'first-year'
      ? `in ${y}, its first tax year (limit ${limit})`
      : n.rule === 'two-year'
      ? `averaged over its first two tax years ${n.needs.join(
          ' and '
        )} (limit ${limit})`
      : `averaged over ${n.needs.join(', ')} (limit ${limit})`;
  const floorWords = n.onFloor
    ? ` (${y} isn’t wholly in the books: its ${usd(
        g
      )} so far is a floor, and already over)`
    : '';
  if (n.withinLimit) {
    return {
      returnType: '990-N',
      threshold: row('990-N'),
      mayInstead: bigAssets ? ['990'] : ['990-EZ', '990'],
      reasons: [
        `gross receipts normally ${avg}: ${ruleWords}, so 990-N`,
        ...(bigAssets
          ? [`${assetsWords}, so it may file 990 instead, not 990-EZ`]
          : []),
        ...ageNote,
      ],
    };
  }
  const notN = `gross receipts normally ${avg}: ${ruleWords}, over it${floorWords}, so not 990-N`;
  if (bigAssets) {
    return {
      returnType: '990',
      threshold: row('990'),
      mayInstead: [],
      reasons: [notN, `${assetsWords}, so 990`, ...ageNote],
    };
  }
  return {
    returnType: '990-EZ',
    threshold: row('990-EZ'),
    mayInstead: ['990'],
    reasons: [
      notN,
      complete
        ? `gross receipts ${usd(g)} under 200,000 and total assets ${usd(
            a
          )} under 500,000, so 990-EZ`
        : `gross receipts at least ${usd(g)} in ${y} and total assets ${usd(
            a
          )} under 500,000, so 990-EZ while the whole year’s gross receipts stay under 200,000; 990 if they reach it`,
      ...ageNote,
    ],
  };
}

// ------------------------------------------------------------ Part VIII

/**
 * Accounts a company may put on line 1b (membership dues that are
 * contributions: members get no significant benefit for them) instead of
 * their default line, by account number. The pack's 4220 Membership dues is
 * on line 2 (program service revenue) unless named here (lead r126 Q3).
 */
export const DUES_DEFAULT_ACCOUNT = '4220';

/** Which income account numbers may move to 1b: contributions and program service revenue. */
export function mayGoOnLine1b(accountNumber: string): boolean {
  return (
    /^4[12]\d*$/.test(accountNumber) &&
    !['4130', '4140', '4210'].some((p) => accountNumber.startsWith(p))
  );
}

const L = (en: string) => ({ local: en, en });
const credit = (prefixes: string[], exclude: string[] = []): AccountTerm => ({
  prefixes,
  ...(exclude.length ? { exclude } : {}),
  measure: 'movement',
  side: 'net',
  // Income is a credit: shown positive.
  sign: -1,
});
const debit = (prefixes: string[]): AccountTerm => ({
  prefixes,
  measure: 'movement',
  side: 'net',
});
const none = (reason: string) => ({ kind: 'none' as const, reason });
const accounts = (...terms: AccountTerm[]) => ({
  kind: 'accounts' as const,
  terms,
});
const formula = (expression: string) => ({
  kind: 'formula' as const,
  expression,
});

/**
 * Form 990 Part VIII (Statement of Revenue), column (A), on the US
 * nonprofit chart (#89), by account number; a company's own sub-accounts
 * land on their group's line. `onLine1b`: account numbers set on line 1b
 * (membership dues that are contributions), off their default line.
 */
export function partVIIIDefinition(
  onLine1b: readonly string[] = []
): FormDefinition {
  const moved = [...onLine1b];
  const duesMoved = moved.includes(DUES_DEFAULT_ACCOUNT);
  return {
    id: 'US-990-PVIII',
    country: 'United States',
    name: L('Form 990, Part VIII: Statement of Revenue (column A)'),
    basis:
      'IRS Form 990 and its Instructions, Part VIII; mapped to the US nonprofit chart (#89) by account number',
    status: 'preview',
    statusNote: FORM_990_PREVIEW_NOTE,
    kind: 'period',
    columns: ['current'],
    columnLabels: { current: L('(A) Total revenue') },
    excludeClosingEntries: true,
    csvHeaders: { label: 'Line', code: 'Line no.', note: 'Note' },
    // 4800 (net assets released from restrictions, #90) nets to zero: a
    // release debits and credits it. It is not revenue.
    coverage: { rootTypes: ['Income'], exclude: ['4800'] },
    appliesTo: {
      country: 'United States',
      accountCodes: ['4140', '4320', '4340', '8400'],
    },
    lines: [
      {
        code: '1a',
        label: L('Federated campaigns'),
        level: 1,
        source: none(
          'no account in the pack: add a 41xx sub-account and it goes on 1f'
        ),
      },
      {
        code: '1b',
        label: L('Membership dues'),
        level: 1,
        note: 'dues that are contributions (no significant benefit to members)',
        source: moved.length
          ? accounts(credit(moved))
          : none(
              `membership dues (${DUES_DEFAULT_ACCOUNT}) are on line 2 by default; an account whose dues give members no significant benefit can be set on 1b`
            ),
      },
      {
        code: '1c',
        label: L('Fundraising events'),
        level: 1,
        note: 'sponsorships at events (4320)',
        source: accounts(credit(['4320'])),
      },
      {
        code: '1d',
        label: L('Related organizations'),
        level: 1,
        source: none('no account in the pack'),
      },
      {
        code: '1e',
        label: L('Government grants (contributions)'),
        level: 1,
        source: accounts(credit(['4140'])),
      },
      {
        code: '1f.1',
        label: L('All other contributions: in-kind (4130)'),
        level: 2,
        source: accounts(credit(['4130'])),
      },
      {
        code: '1f.2',
        label: L('All other contributions: the rest of 41xx'),
        level: 2,
        source: accounts(credit(['41'], ['4130', '4140', ...moved])),
      },
      {
        code: '1f',
        label: L(
          'All other contributions, gifts, grants, and similar amounts not included above'
        ),
        level: 1,
        source: formula('1f.1 + 1f.2'),
      },
      {
        code: '1g',
        label: L('Noncash contributions included in lines 1a–1f'),
        level: 1,
        memo: true,
        note: 'in-kind (4130) only',
        source: formula('1f.1'),
      },
      {
        code: '1h',
        label: L('Total. Add lines 1a–1f'),
        level: 1,
        source: formula('1a + 1b + 1c + 1d + 1e + 1f'),
      },
      {
        code: '2a',
        label: L('Program service revenue: program fees (4210)'),
        level: 1,
        source: accounts(credit(['4210'])),
      },
      {
        code: '2b',
        label: L('Program service revenue: membership dues (4220)'),
        level: 1,
        source: duesMoved
          ? none(`${DUES_DEFAULT_ACCOUNT} is set on line 1b`)
          : accounts(credit([DUES_DEFAULT_ACCOUNT])),
      },
      {
        code: '2c',
        label: L('Program service revenue'),
        level: 1,
        source: none('a company’s own 42xx accounts are on 2f in this preview'),
      },
      {
        code: '2d',
        label: L('Program service revenue'),
        level: 1,
        source: none('a company’s own 42xx accounts are on 2f in this preview'),
      },
      {
        code: '2e',
        label: L('Program service revenue'),
        level: 1,
        source: none('a company’s own 42xx accounts are on 2f in this preview'),
      },
      {
        code: '2f',
        label: L('All other program service revenue'),
        level: 1,
        source: accounts(
          credit(['42'], ['4210', DUES_DEFAULT_ACCOUNT, ...moved])
        ),
      },
      {
        code: '2g',
        label: L('Total. Add lines 2a–2f'),
        level: 1,
        source: formula('2a + 2b + 2c + 2d + 2e + 2f'),
      },
      {
        code: '3',
        label: L(
          'Investment income (including dividends, interest, and other similar amounts)'
        ),
        level: 0,
        source: accounts(credit(['4910'])),
      },
      {
        code: '4',
        label: L('Income from investment of tax-exempt bond proceeds'),
        level: 0,
        source: none('no account in the pack'),
      },
      {
        code: '5',
        label: L('Royalties'),
        level: 0,
        source: none('no account in the pack'),
      },
      {
        code: '6d',
        label: L('Net rental income or (loss)'),
        level: 0,
        source: none('no account in the pack'),
      },
      {
        code: '7d',
        label: L('Net gain or (loss) from sales of assets'),
        level: 0,
        source: none('no account in the pack'),
      },
      {
        code: '8a',
        label: L('Gross income from fundraising events'),
        level: 0,
        note: 'not including the 1c contributions',
        source: accounts(credit(['43'], ['4320', '4340'])),
      },
      {
        code: '8b',
        label: L('Less: direct expenses (fundraising events)'),
        level: 1,
        source: accounts(debit(['81', '82', '83'])),
      },
      {
        code: '8c',
        label: L('Net income or (loss) from fundraising events'),
        level: 1,
        source: formula('8a - 8b'),
      },
      {
        code: '9a',
        label: L('Gross income from gaming activities'),
        level: 0,
        source: accounts(credit(['4340'])),
      },
      {
        code: '9b',
        label: L('Less: direct expenses (gaming)'),
        level: 1,
        source: accounts(debit(['84'])),
      },
      {
        code: '9c',
        label: L('Net income or (loss) from gaming activities'),
        level: 1,
        source: formula('9a - 9b'),
      },
      {
        code: '10c',
        label: L('Net income or (loss) from sales of inventory'),
        level: 0,
        source: none(
          'no sales-of-inventory account in the pack yet; 9100 Cost of goods sold would be 10b'
        ),
      },
      {
        code: '11a',
        label: L('Other revenue: miscellaneous income (4920)'),
        level: 1,
        source: accounts(credit(['4920'])),
      },
      {
        code: '11b',
        label: L('Other revenue: discounts (4930)'),
        level: 1,
        note: 'net, usually negative',
        source: accounts(credit(['4930'])),
      },
      {
        code: '11d',
        label: L('All other revenue'),
        level: 1,
        source: accounts(credit(['49'], ['4910', '4920', '4930'])),
      },
      {
        code: '11e',
        label: L('Total. Add lines 11a–11d'),
        level: 1,
        source: formula('11a + 11b + 11d'),
      },
      {
        code: '12',
        label: L('Total revenue'),
        level: 0,
        top: true,
        source: formula('1h + 2g + 3 + 4 + 5 + 6d + 7d + 8c + 9c + 10c + 11e'),
      },
      {
        code: 'GR',
        label: L('Gross receipts: line 12 + 6b + 7b + 8b + 9b + 10b'),
        level: 0,
        top: true,
        note: '6b, 7b and 10b have no account in the pack',
        source: formula('12 + 8b + 9b'),
      },
    ],
  };
}

/** Part VIII with the pack's defaults (membership dues on line 2). */
export const US_990_PVIII: FormDefinition = partVIIIDefinition();

// ------------------------------------------------------------- Part IX

export type FunctionalColumn = 'program' | 'management' | 'fundraising';

/** The column by the account's group: 5xxx, 6xxx, 7xxx. */
export function partIXColumn(accountNumber: string): FunctionalColumn | null {
  return accountNumber.startsWith('5')
    ? 'program'
    : accountNumber.startsWith('6')
    ? 'management'
    : accountNumber.startsWith('7')
    ? 'fundraising'
    : null;
}

/** Expense accounts that are not in Part IX, and where they go. */
export const PART_IX_LEFT_OUT: readonly { prefix: string; why: string }[] = [
  {
    prefix: '6960',
    why: 'foreign exchange differences: the preparer places them (Part VIII 11 or Part IX 24)',
  },
  { prefix: '81', why: 'direct costs of fundraising events: Part VIII 8b' },
  { prefix: '82', why: 'direct costs of fundraising events: Part VIII 8b' },
  { prefix: '83', why: 'direct costs of fundraising events: Part VIII 8b' },
  { prefix: '84', why: 'direct costs of gaming: Part VIII 9b' },
  {
    prefix: '9100',
    why: 'cost of goods sold: Part VIII 10b (no sales-of-inventory account yet)',
  },
  { prefix: '9200', why: 'stock adjustment: the preparer places it' },
  {
    prefix: '9300',
    why: 'expenses included in valuation: the preparer places them',
  },
];

export interface PartIXLine {
  line: string;
  label: string;
  /** Account numbers (prefixes) on this line; 24e takes the rest. */
  prefixes: string[];
  note?: string;
}

export const PART_IX_LINES: readonly PartIXLine[] = [
  {
    line: '7',
    label: 'Other salaries and wages',
    prefixes: ['5100', '6100', '7100'],
    note: 'salaries and benefits together: lines 5, 8 and 9 (officers, pensions, benefits) need a split the pack doesn’t have',
  },
  // core r97 (#103): the employer's payroll taxes, per function (5110
  // program, 6110 administrative, 7110 fundraising; models/payroll/us).
  {
    line: '10',
    label: 'Payroll taxes',
    prefixes: ['5110', '6110', '7110'],
  },
  {
    line: '11g',
    label: 'Fees for services (nonemployees): other',
    prefixes: ['6200'],
  },
  { line: '13', label: 'Office expenses', prefixes: ['5200', '7200'] },
  { line: '16', label: 'Occupancy', prefixes: ['5300', '6300'] },
  {
    line: '22',
    label: 'Depreciation, depletion, and amortization',
    prefixes: ['6400'],
  },
  {
    line: '24e',
    label: 'All other expenses',
    // tools r151b (#74, core-dev-2's reading S3): 6210 "Merchant fees",
    // made on first use beside 6200 by card clearing
    // (models/cardClearing/accounts.ts): card processing fees aren't
    // fees for services (11g).
    prefixes: ['5400', '7300', '6210', '69'],
  },
];
