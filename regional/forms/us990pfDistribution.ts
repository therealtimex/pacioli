/**
 * Pacioli (#105 piece 105-5, preview): a private foundation's minimum
 * distribution, Form 990-PF Parts IX–XII, pure over the year's figures
 * (cents), rolled from year to year (plan-105 §5; words: Product/UX B4,
 * Q1, Q2 and words-105-5).
 *
 * - Part IX: 1a the average of the month-end investment values (a month
 *   without a value is missing, never 0); 1b the average over the months
 *   of (the cash at the month's start + at its end) ÷ 2; 1c other assets
 *   and 2 acquisition indebtedness from the preparer's figures, 0 when no
 *   account has a balance, otherwise undetermined; 4 = 1.5% of 3; 6 = 5% of
 *   5, for a short year × days ÷ 365 (366 in a leap year) [I-990PF].
 * - Part X: 1 = IX 6; 2a the year's excise tax; 2b income tax (the
 *   preparer's, 0); 7 = 1 − 2c (never below 0).
 * - Part XI: 1a grants paid and the charitable expenses, on the cash basis
 *   as the books allow; 1b, 2, 3 the preparer's (0).
 * - Part XII: this year's qualifying distributions go first to last year's
 *   undistributed income (4a), then to this year (4d), the rest out of
 *   corpus (4e); the carryover from the 5 years before is applied to this
 *   year oldest first (5); 6e is last year's income still undistributed,
 *   6f this year's, to distribute by the end of next year; 8 the carryover
 *   from 5 years back that ages out; 10 what carries to next year by year.
 *
 * Rates and periods: Instructions for Form 990-PF (2025), Parts IX–XII,
 * www.irs.gov/instructions/i990pf (checked 2026-12-12). A preview, never a
 * filing.
 */
import { formatOwnerAmount as money, fromCents } from './us990';
import { FORM_990PF_PREVIEW_NOTE } from './us990pf';

export const FORM_990PF_DISTRIBUTION_YEARS: readonly {
  /** The first day a tax year may begin on for these rules. */
  effectiveFrom: string;
  /** Line 4: hundredths of a percent of line 3 (150 = 1.5%). */
  cashBasisPoints: bigint;
  /** Line 6: hundredths of a percent of line 5 (500 = 5%). */
  returnBasisPoints: bigint;
  /** Excess distributions carry over this many years. */
  carryYears: number;
  source: string;
  checkedOn: string;
}[] = [
  {
    effectiveFrom: '2025-01-01',
    cashBasisPoints: 150n,
    returnBasisPoints: 500n,
    carryYears: 5,
    source:
      'IRS, Instructions for Form 990-PF (2025) (www.irs.gov/instructions/i990pf): Part IX line 4, "generally 1.5% of the fair market value of all assets (minus any acquisition indebtedness)"; line 6, 5%, and for a short tax period "the number of days in the short tax period by 365 (or 366 in a leap year)"; Part X, "the amount that the foundation must distribute by the end of 2026 … to avoid the 30% tax on the undistributed portion"; Part XII, the excess "available as a carryover for the 5 succeeding years", line 6f "must distribute the amount shown by the end of its 2026 tax year"',
    checkedOn: '2026-12-12',
  },
];

export const FORM_990PF_FIRST_YEAR = FORM_990PF_DISTRIBUTION_YEARS[0];

/** The rules for a year beginning on `fromDate`, or null before the first. */
export function distributionRulesFor(fromDate: string) {
  let found: typeof FORM_990PF_DISTRIBUTION_YEARS[number] | null = null;
  for (const r of FORM_990PF_DISTRIBUTION_YEARS)
    if (fromDate >= r.effectiveFrom) found = r;
  return found;
}

/** Product/UX words-105-5 S3: where the preparer's figures are recorded. */
export const PREPARER_FIGURES_PLACE =
  "the approval page's settings, under Form 990-PF: figures from your preparer";

// Product/UX words-105-5 §2 (OK as written).
export const NOT_IN_PACIOLI =
  "Not in Pacioli, your preparer's: program-related investments (Part XI 1b), assets bought for charitable use (2), set-asides (3), income tax on unrelated business income (Part X 2b), blockage discounts (Part IX 1e), and the elections (Part XII 4b, 4c, 7).";

// The Lead (12-12): grants paid from the accounts, said plainly as the
// interim basis, until the Grant record (105-2a) lands.
export const GRANTS_PAID_BASIS =
  'Grants paid: 5500 - Grants to organizations and individuals, less the change in 2500 - Grants payable.';

/**
 * verifier-2 r194 S2-1, Product/UX's S4: the basis, saying a grant reduced
 * back to income only when there is one, with its figure.
 */
export function grantsPaidBasis(writtenBack: bigint): string {
  return writtenBack > 0n
    ? `${GRANTS_PAID_BASIS.slice(0, -1)}; ${money(
        writtenBack
      )} reduced back to 4920 - Miscellaneous income isn't paid, so it's left out.`
    : GRANTS_PAID_BASIS;
}

export type PreparerKind = 'opening' | 'otherAssets' | 'acquisitionDebt';

export interface Stated {
  amount: bigint;
  source: string;
}

export interface Balance {
  account: string;
  amount: bigint;
}

export interface DistributionInput {
  fiscalYear: string;
  fromDate: string;
  toDate: string;
  /** The last day of next year: the day this year's amount is due by. */
  nextToDate: string;
  today: string;
  /** Each month end of the year up to today. */
  months: {
    asOf: string;
    /** The month's investment value; null when a value is missing. */
    investments: bigint | null;
    cashStart: bigint;
    cashEnd: bigint;
  }[];
  /** Other asset accounts with a balance at a month end of the year. */
  otherAssetAccounts: string[];
  otherAssetsStated: Stated | null;
  /** Debt accounts (2700) with a balance at a month end of the year. */
  debtAccounts: string[];
  debtStated: Stated | null;
  tax: bigint;
  grantsExpense: bigint;
  /** The year's change in 2500 - Grants payable (a rise is positive). */
  grantsPayableChange: bigint;
  /**
   * verifier-2 r194 S2-1: the year's grants payable reduced back to income
   * (Dr 2500 / Cr 4920, an earlier year's grant the board withdrew): 2500
   * falls, but nothing is paid, so it isn't a qualifying distribution.
   */
  grantsWrittenBack?: bigint;
  /** The charitable part of each expense, as the books record it. */
  expenses: Balance[];
  /** The year's change in each payable for expenses (a rise is positive). */
  payables: Balance[];
  /** Expenses not counted: fundraising and other expenses not mapped. */
  notCounted: Balance[];
  /** Expenses left out by the form's rule (depreciation, the tax, fees). */
  leftOut: (Balance & { why: 'depreciation' | 'investment' | 'excise' })[];
  /**
   * Last year's figures carried in, or why they aren't known: `books`
   * (Pacioli's own answer for last year), `stated` (recorded once).
   */
  opening:
    | {
        from: 'books' | 'stated';
        undistributed: bigint;
        /** Income of the years before last still undistributed (2b). */
        older: bigint;
        excess: { year: number; amount: bigint }[];
        source?: string;
      }
    | { from: 'unknown'; why: 'notStated' | 'previousUndecided' };
}

const MONTHS = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
];
const monthWords = (day: string) =>
  `${MONTHS[Number(day.slice(5, 7)) - 1]} ${day.slice(0, 4)}`;

function listWords(names: string[]): string {
  if (names.length < 2) return names.join('');
  return `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`;
}

/** n ÷ d, half up (away from 0) to the unit. */
export function divideHalfUp(n: bigint, d: bigint): bigint {
  const neg = n < 0n !== d < 0n;
  const a = n < 0n ? -n : n;
  const b = d < 0n ? -d : d;
  const q = (a * 2n + b) / (2n * b);
  return neg ? -q : q;
}

const isLeap = (y: number) => (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0;
const dayNumber = (iso: string) => Date.parse(`${iso}T00:00:00Z`) / 86400000;

/** The year's days, and the days of a full year (365, 366 if leap). */
export function yearDays(fromDate: string, toDate: string) {
  const days = dayNumber(toDate) - dayNumber(fromDate) + 1;
  // The instructions say "366 in a leap year": the year the short period
  // ends in decides.
  const ofYear = isLeap(Number(toDate.slice(0, 4))) ? 366 : 365;
  return { days, ofYear, short: days < ofYear };
}

/** "extra distributions from 2022, 1,500.00, and from 2024, 800.00". */
export function excessWords(excess: { year: number; amount: bigint }[]) {
  const parts = excess.map(
    (e, i) =>
      `${i ? 'from' : 'extra distributions from'} ${e.year}, ${money(e.amount)}`
  );
  if (parts.length < 2) return parts.join('');
  return `${parts.slice(0, -1).join(', ')}, and ${parts[parts.length - 1]}`;
}

/** Product/UX words-105-5 §3: the opening as recorded (and echoed). */
export function openingWords(
  fiscalYear: string,
  undistributed: bigint,
  excess: { year: number; amount: bigint }[],
  source: string
) {
  const last = Number(fiscalYear) - 1;
  return `Carried into ${fiscalYear}: undistributed income from ${last}, ${money(
    undistributed
  )}${
    excess.length ? `; ${excessWords(excess)}` : ''
  }. From '${source}' (as you recorded).`;
}

/** Product/UX words-105-5 S3: line 1c or 2 as recorded (and echoed). */
export function statedWords(
  kind: 'otherAssets' | 'acquisitionDebt',
  fiscalYear: string,
  s: Stated
) {
  const what =
    kind === 'otherAssets'
      ? 'other assets (line 1c)'
      : 'debt for investments (line 2)';
  return `Recorded for ${fiscalYear}: ${what}, ${money(s.amount)}, from '${
    s.source
  }' (as you recorded).`;
}

export interface DistributionPreview {
  status: 'preview';
  statusNote: string;
  fiscalYear: string;
  fromDate: string;
  toDate: string;
  /** Every input is known (the months so far, in a year in progress). */
  decided: boolean;
  yearInProgress: boolean;
  headline: string;
  reason: string | null;
  missing: {
    months: string[];
    opening: 'notStated' | 'previousUndecided' | null;
    otherAssets: boolean;
    acquisitionDebt: boolean;
  };
  /** The month's value is in `months`; a month with none is in `missing`. */
  partIX: {
    months: {
      asOf: string;
      investments: string | null;
      cash: string;
    }[];
    line1a: string | null;
    line1b: string;
    line1c: string | null;
    line1d: string | null;
    line1e: string;
    line2: string | null;
    line3: string | null;
    line4: string | null;
    line5: string | null;
    line6: string | null;
    shortYear: { days: number; ofYear: number; words: string } | null;
    /** Not the result: the valued months alone (Product/UX Q2: no words). */
    fromKnownMonthsOnly: string | null;
  };
  partX: {
    line1: string | null;
    line2a: string;
    line2b: string;
    line2c: string;
    line3: string | null;
    line4: string;
    line5: string | null;
    line6: string;
    line7: string | null;
  };
  partXI: {
    grantsPaid: string;
    grantsExpense: string;
    grantsPayableChange: string;
    grantsWrittenBack: string;
    expensesAccrual: string;
    cashAdjustment: string;
    expenses: { account: string; amount: string }[];
    payables: { account: string; change: string }[];
    notCounted: { account: string; amount: string; words: string }[];
    leftOut: { account: string; amount: string; why: string }[];
    line1a: string;
    line1b: string;
    line2: string;
    line3: string;
    line4: string;
  };
  partXII: {
    /** Column (a) Corpus, (b) years before last, (c) last year, (d) this year. */
    line1: string | null;
    line2a: string | null;
    line2b: string | null;
    line3: { year: number; amount: string }[];
    line3f: string | null;
    line4: string;
    line4a: string | null;
    line4d: string | null;
    line4e: string | null;
    line5: string | null;
    line6a: string | null;
    line6b: string | null;
    line6e: string | null;
    line6f: string | null;
    line8: string | null;
    line9: string | null;
    line10: { year: number; amount: string }[];
  };
  /** What carries into next year (null when this year isn't decided). */
  carry: {
    undistributed: bigint;
    older: bigint;
    excess: { year: number; amount: bigint }[];
  } | null;
  sentences: {
    opening: string | null;
    shortYear: string | null;
    yearInProgress: string | null;
    grantsPaid: string;
    cash: string | null;
    otherAssets: string | null;
    acquisitionDebt: string | null;
    notInPacioli: string;
  };
  warnings: {
    kind: 'due' | 'late' | 'expiring';
    words: string;
  }[];
  /** The due date window: shown from 90 days before (Product/UX Q1). */
  due: {
    year: string;
    by: string;
    amount: string;
    distributed: string;
    left: string;
    shownFrom: string;
  } | null;
  recordAt: {
    section: 'form990pfFigure';
    fiscalYear: string;
    kind: PreparerKind;
  }[];
  rules: { effectiveFrom: string; source: string; checkedOn: string };
  /**
   * #105-7 (task f105; Product/UX PRODUCTUX-2): for the Foundation page,
   * which composes its own words. The expiring carryover's amount and
   * year when `warnings` has an `expiring` one; the accounts whose
   * balances make line 1c or line 2 the preparer's.
   */
  expiring: { year: string; amount: string } | null;
  otherAssetAccounts: string[];
  debtAccounts: string[];
}

const DUE_WINDOW_DAYS = 90;

/** The last day of the month `iso` is in. */
function monthEndOfDay(iso: string) {
  const [y, m] = iso.split('-').map(Number);
  return new Date(Date.UTC(y, m, 0)).toISOString().slice(0, 10);
}

function daysBefore(iso: string, n: number) {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() - n);
  return d.toISOString().slice(0, 10);
}

export function distributionPreview(
  input: DistributionInput
): DistributionPreview {
  const rules = distributionRulesFor(input.fromDate) ?? FORM_990PF_FIRST_YEAR;
  const year = input.fiscalYear;
  const last = String(Number(year) - 1);
  const yearInProgress = input.today <= input.toDate;
  const s = (c: bigint | null) => (c === null ? null : fromCents(c));

  // Part IX.
  const missingMonths = input.months
    .filter((m) => m.investments === null)
    .map((m) => m.asOf);
  const n = BigInt(input.months.length || 1);
  const valued = input.months.filter((m) => m.investments !== null);
  const line1a =
    input.months.length && !missingMonths.length
      ? divideHalfUp(
          valued.reduce((x, m) => x + (m.investments as bigint), 0n),
          n
        )
      : null;
  const fromKnownMonthsOnly =
    missingMonths.length && valued.length
      ? divideHalfUp(
          valued.reduce((x, m) => x + (m.investments as bigint), 0n),
          BigInt(valued.length)
        )
      : null;
  const line1b = input.months.length
    ? divideHalfUp(
        input.months.reduce((x, m) => x + m.cashStart + m.cashEnd, 0n),
        2n * n
      )
    : 0n;
  const otherUnknown =
    !input.otherAssetsStated && input.otherAssetAccounts.length > 0;
  const line1c = input.otherAssetsStated
    ? input.otherAssetsStated.amount
    : otherUnknown
    ? null
    : 0n;
  const debtUnknown = !input.debtStated && input.debtAccounts.length > 0;
  const line2 = input.debtStated
    ? input.debtStated.amount
    : debtUnknown
    ? null
    : 0n;
  const line1d =
    line1a === null || line1c === null ? null : line1a + line1b + line1c;
  const line3 = line1d === null || line2 === null ? null : line1d - line2;
  const line4 =
    line3 === null ? null : divideHalfUp(line3 * rules.cashBasisPoints, 10000n);
  const line5 = line3 === null || line4 === null ? null : line3 - line4;
  const { days, ofYear, short } = yearDays(input.fromDate, input.toDate);
  const line6 =
    line5 === null
      ? null
      : short
      ? divideHalfUp(
          line5 * rules.returnBasisPoints * BigInt(days),
          10000n * BigInt(ofYear)
        )
      : divideHalfUp(line5 * rules.returnBasisPoints, 10000n);

  // Part X.
  const x2c = input.tax;
  const x3 = line6 === null ? null : line6 - x2c < 0n ? 0n : line6 - x2c;
  const x7 = x3;

  // Part XI.
  const grantsPaid =
    input.grantsExpense -
    input.grantsPayableChange -
    (input.grantsWrittenBack ?? 0n);
  const accrual = input.expenses.reduce((x, e) => x + e.amount, 0n);
  const payableRise = input.payables.reduce((x, p) => x + p.amount, 0n);
  const xi1a = grantsPaid + accrual - payableRise;
  const qualifying = xi1a;

  // Part XII.
  const open = input.opening.from === 'unknown' ? null : input.opening;
  const lineCarry = (open?.excess ?? [])
    .filter(
      (e) => e.year >= Number(year) - rules.carryYears && e.year < Number(year)
    )
    .sort((a, b) => a.year - b.year);
  const decided =
    x7 !== null && open !== null && line1a !== null && input.months.length > 0;
  let xii: DistributionPreview['partXII'] = {
    line1: s(x7),
    line2a: open ? fromCents(open.undistributed) : null,
    line2b: open ? fromCents(open.older) : null,
    line3: lineCarry.map((e) => ({
      year: e.year,
      amount: fromCents(e.amount),
    })),
    line3f: open
      ? fromCents(lineCarry.reduce((x, e) => x + e.amount, 0n))
      : null,
    line4: fromCents(qualifying),
    line4a: null,
    line4d: null,
    line4e: null,
    line5: null,
    line6a: null,
    line6b: null,
    line6e: null,
    line6f: null,
    line8: null,
    line9: null,
    line10: [],
  };
  let carry: DistributionPreview['carry'] = null;
  let x4a = 0n;
  let x4d = 0n;
  let x5 = 0n;
  let x6e = 0n;
  let x6f = 0n;
  let x8 = 0n;
  if (open) {
    const q = qualifying < 0n ? 0n : qualifying;
    x4a = q < open.undistributed ? q : open.undistributed;
    let rest = q - x4a;
    if (x7 !== null) {
      x4d = rest < x7 ? rest : x7;
      rest -= x4d;
    }
    const x4e = rest;
    // The carryover applied to this year, oldest first.
    const left = lineCarry.map((e) => ({ ...e }));
    if (x7 !== null) {
      let need = x7 - x4d;
      for (const e of left) {
        const use = e.amount < need ? e.amount : need;
        e.amount -= use;
        need -= use;
        x5 += use;
      }
    }
    x6e = open.undistributed - x4a;
    const oldest = Number(year) - rules.carryYears;
    x8 = left
      .filter((e) => e.year === oldest)
      .reduce((x, e) => x + e.amount, 0n);
    const line10 = [
      ...left.filter((e) => e.year > oldest && e.amount > 0n),
      ...(x4e > 0n ? [{ year: Number(year), amount: x4e }] : []),
    ];
    const f3 = lineCarry.reduce((x, e) => x + e.amount, 0n);
    const x6a = f3 + x4e - x5;
    const x9 = x6a - x8;
    if (x7 !== null) x6f = x7 - x4d - x5;
    xii = {
      ...xii,
      line4a: fromCents(x4a),
      line4d: x7 === null ? null : fromCents(x4d),
      line4e: x7 === null ? null : fromCents(x4e),
      line5: x7 === null ? null : fromCents(x5),
      line6a: x7 === null ? null : fromCents(x6a),
      line6b: fromCents(open.older),
      line6e: fromCents(x6e),
      line6f: x7 === null ? null : fromCents(x6f),
      line8: x7 === null ? null : fromCents(x8),
      line9: x7 === null ? null : fromCents(x9),
      line10:
        x7 === null
          ? []
          : line10.map((e) => ({ year: e.year, amount: fromCents(e.amount) })),
    };
    if (decided)
      carry = {
        undistributed: x6f,
        older: open.older + x6e,
        excess: line10,
      };
  }

  // Words.
  const missingParts: string[] = [];
  if (!input.months.length)
    missingParts.push(`no month of ${year} has ended yet`);
  if (missingMonths.length)
    missingParts.push(
      // Product/UX on 105-6 as built, S4-5: every month said once.
      missingMonths.length > 1 && missingMonths.length === input.months.length
        ? `values are missing for every month of ${year}${
            yearInProgress ? ' so far' : ''
          }`
        : `values are missing for ${listWords(missingMonths.map(monthWords))}`
    );
  const openingWhy =
    input.opening.from === 'unknown' ? input.opening.why : null;
  if (openingWhy === 'notStated')
    missingParts.push("last year's undistributed amount isn't known");
  if (openingWhy === 'previousUndecided')
    missingParts.push(`${last}'s minimum distribution isn't worked out yet`);
  if (otherUnknown) missingParts.push("other assets (line 1c) aren't known");
  if (debtUnknown)
    missingParts.push("debt for investments (line 2) isn't known");

  let headline: string;
  let reason: string | null = null;
  if (!decided) {
    // Product/UX on 105-5 as built, #4: each clause's own next step, in
    // this order, "Record" once.
    const toRecord =
      missingMonths.length > 0 ||
      openingWhy === 'notStated' ||
      otherUnknown ||
      debtUnknown;
    const ending = [
      ...(!input.months.length
        ? [
            `It can be worked out once ${monthWords(
              monthEndOfDay(input.fromDate)
            )} ends.`,
          ]
        : []),
      ...(openingWhy === 'previousUndecided'
        ? [`Open ${last}'s figures to see what they're missing.`]
        : []),
      ...(toRecord
        ? [
            // Product/UX r189 S4-2 and 105-6 S4-5: "it" for one thing.
            openingWhy === 'notStated'
              ? missingMonths.length || otherUnknown || debtUnknown
                ? "Record them, or ask your preparer for last year's figure."
                : "Record it, or ask your preparer for last year's figure."
              : 'Record them.',
          ]
        : []),
    ].join(' ');
    // Product/UX B4: "…for March 2026, and last year's…" (clauses, with
    // the comma).
    const clauses =
      missingParts.length < 2
        ? missingParts.join('')
        : `${missingParts.slice(0, -1).join(', ')}, and ${
            missingParts[missingParts.length - 1]
          }`;
    headline = `The minimum distribution can't be worked out yet: ${clauses}. ${ending}`;
  } else {
    headline =
      x6f > 0n
        ? `To distribute by ${input.nextToDate}: ${money(x6f)}.`
        : // Product/UX on 105-5 as built, #1.
          `${year}'s minimum distribution is met: nothing more to distribute by ${input.nextToDate}.`;
    reason = `5% of the average value of investments and cash not used for charitable work: ${money(
      line6 as bigint
    )}; less the excise tax, ${money(
      x2c
    )}; less what was distributed in ${year}${
      // Product/UX on 105-5 as built, #2: the order first.
      x4a > 0n ? ` for ${year}'s own amount` : ''
    }, ${money(x4d)}${
      x4a > 0n ? ` (the first ${money(x4a)} went to ${last}'s amount)` : ''
    }${
      x5 > 0n
        ? `; less extra distributions carried from earlier years, ${money(x5)}`
        : ''
    }.`;
  }

  const plural = (list: string[], one: string, many: string) =>
    list.length === 1 ? one : many;
  const sentences: DistributionPreview['sentences'] = {
    opening:
      input.opening.from === 'books'
        ? `From Pacioli's ${last} figures.`
        : input.opening.from === 'stated'
        ? openingWords(
            year,
            input.opening.undistributed,
            input.opening.excess,
            input.opening.source ?? ''
          )
        : null,
    shortYear:
      short && line6 !== null
        ? `${year} is a short year (${days} days), so the 5% is taken for ${days} of ${ofYear} days: ${money(
            line6
          )}.`
        : null,
    yearInProgress:
      yearInProgress && input.months.length
        ? `${year} isn't over: these figures use the month ends to ${monthWords(
            input.months[input.months.length - 1].asOf
          )} and what's been distributed so far.`
        : null,
    grantsPaid: grantsPaidBasis(input.grantsWrittenBack ?? 0n),
    cash:
      payableRise === 0n
        ? null
        : `The form counts what was paid in the year. Pacioli's books record grants and expenses when they're owed, not when they're paid. ${
            payableRise > 0n
              ? `Payables rose by ${money(
                  payableRise
                )} in the year: owed but not yet paid, so left out.`
              : `Payables fell by ${money(
                  -payableRise
                )}: paid this year for earlier years, so added.`
          } Your preparer confirms the cash figure.`,
    otherAssets: input.otherAssetsStated
      ? statedWords('otherAssets', year, input.otherAssetsStated)
      : otherUnknown
      ? `${listWords(input.otherAssetAccounts)} ${plural(
          input.otherAssetAccounts,
          'has a balance',
          'have balances'
        )}. Your preparer decides how much of ${plural(
          input.otherAssetAccounts,
          'it',
          'them'
        )} counts toward the minimum (line 1c, other assets) and how much is used for charitable work. Record their figure, or 0, in ${PREPARER_FIGURES_PLACE}.`
      : null,
    acquisitionDebt: input.debtStated
      ? statedWords('acquisitionDebt', year, input.debtStated)
      : debtUnknown
      ? `${listWords(input.debtAccounts)} ${plural(
          input.debtAccounts,
          'has a balance',
          'have balances'
        )}, so the debt taken on to buy investments isn't known. Record your preparer's figure, or 0 if none of it was for investments, in ${PREPARER_FIGURES_PLACE}.`
      : null,
    notInPacioli: NOT_IN_PACIOLI,
  };

  // Warnings (Product/UX B4, Q1, Q2).
  const warnings: DistributionPreview['warnings'] = [];
  const shownFrom = daysBefore(input.toDate, DUE_WINDOW_DAYS);
  let due: DistributionPreview['due'] = null;
  if (open && open.undistributed > 0n) {
    due = {
      year: last,
      by: input.toDate,
      amount: fromCents(open.undistributed),
      distributed: fromCents(x4a),
      left: fromCents(x6e),
      shownFrom,
    };
    if (x6e > 0n && !yearInProgress)
      warnings.push({
        kind: 'late',
        words: `${last}'s minimum distribution wasn't fully made by ${
          input.toDate
        }: ${money(
          x6e
        )} is still undistributed. A 30% tax on that amount may apply. Distribute it as soon as you can, and talk to your US preparer.`,
      });
    else if (x6e > 0n && input.today >= shownFrom)
      warnings.push({
        kind: 'due',
        words: `${last}'s minimum distribution is due by ${
          input.toDate
        }: ${money(open.undistributed)}. Distributed so far: ${money(
          x4a
        )}; left: ${money(x6e)}.`,
      });
  }
  if (open && x7 !== null && x8 > 0n && yearInProgress)
    warnings.push({
      kind: 'expiring',
      words: `${money(x8)} of extra distributions from ${
        Number(year) - rules.carryYears
      } can't be used after this year.`,
    });

  const recordAt: DistributionPreview['recordAt'] = [];
  if (openingWhy === 'notStated')
    recordAt.push({
      section: 'form990pfFigure',
      fiscalYear: year,
      kind: 'opening',
    });
  if (otherUnknown)
    recordAt.push({
      section: 'form990pfFigure',
      fiscalYear: year,
      kind: 'otherAssets',
    });
  if (debtUnknown)
    recordAt.push({
      section: 'form990pfFigure',
      fiscalYear: year,
      kind: 'acquisitionDebt',
    });

  return {
    expiring: warnings.some((w) => w.kind === 'expiring')
      ? { year: String(Number(year) - rules.carryYears), amount: fromCents(x8) }
      : null,
    otherAssetAccounts: input.otherAssetAccounts,
    debtAccounts: input.debtAccounts,
    status: 'preview',
    statusNote: FORM_990PF_PREVIEW_NOTE,
    fiscalYear: year,
    fromDate: input.fromDate,
    toDate: input.toDate,
    decided,
    yearInProgress,
    headline,
    reason,
    missing: {
      months: missingMonths.map((m) => m.slice(0, 7)),
      opening: openingWhy,
      otherAssets: otherUnknown,
      acquisitionDebt: debtUnknown,
    },
    partIX: {
      months: input.months.map((m) => ({
        asOf: m.asOf,
        investments: s(m.investments),
        cash: fromCents(divideHalfUp(m.cashStart + m.cashEnd, 2n)),
      })),
      line1a: s(line1a),
      line1b: fromCents(line1b),
      line1c: s(line1c),
      line1d: s(line1d),
      line1e: '0.00',
      line2: s(line2),
      line3: s(line3),
      line4: s(line4),
      line5: s(line5),
      line6: s(line6),
      shortYear: short
        ? { days, ofYear, words: sentences.shortYear ?? '' }
        : null,
      fromKnownMonthsOnly: s(fromKnownMonthsOnly),
    },
    partX: {
      line1: s(line6),
      line2a: fromCents(input.tax),
      line2b: '0.00',
      line2c: fromCents(x2c),
      line3: s(x3),
      line4: '0.00',
      line5: s(x3),
      line6: '0.00',
      line7: s(x7),
    },
    partXI: {
      grantsPaid: fromCents(grantsPaid),
      grantsExpense: fromCents(input.grantsExpense),
      grantsPayableChange: fromCents(input.grantsPayableChange),
      grantsWrittenBack: fromCents(input.grantsWrittenBack ?? 0n),
      expensesAccrual: fromCents(accrual),
      cashAdjustment: fromCents(-payableRise),
      expenses: input.expenses.map((e) => ({
        account: e.account,
        amount: fromCents(e.amount),
      })),
      payables: input.payables.map((p) => ({
        account: p.account,
        change: fromCents(p.amount),
      })),
      notCounted: input.notCounted.map((e) => ({
        account: e.account,
        amount: fromCents(e.amount),
        words: `${e.account}, ${money(
          e.amount
        )}: not counted as a qualifying distribution. Your preparer decides whether any of it is charitable.`,
      })),
      leftOut: input.leftOut.map((e) => ({
        account: e.account,
        amount: fromCents(e.amount),
        why: e.why,
      })),
      line1a: fromCents(xi1a),
      line1b: '0.00',
      line2: '0.00',
      line3: '0.00',
      line4: fromCents(qualifying),
    },
    partXII: xii,
    carry,
    sentences,
    warnings,
    due,
    recordAt,
    rules: {
      effectiveFrom: rules.effectiveFrom,
      source: rules.source,
      checkedOn: rules.checkedOn,
    },
  };
}
