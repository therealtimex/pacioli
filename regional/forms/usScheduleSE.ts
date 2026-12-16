/**
 * Pacioli (#177, task us3, preview): Schedule SE (Form 1040),
 * Self-Employment Tax, for the business Pacioli keeps the books of, and
 * Form 1040-ES's payment dates: the dated table by tax year, and the
 * arithmetic. Pure: amounts are cents, dates calendar days (YYYY-MM-DD).
 * The books are read in agent-tools/tools/usScheduleSE.ts.
 *
 * - Schedule SE's only figure from the books is line 2, "Net profit or
 *   (loss) from Schedule C, line 31". The rest of the form is arithmetic on
 *   it: × 92.35% (4a), "If less than $400, stop; you don't owe
 *   self-employment tax" (4c), 12.4% up to the year's wage base (10), 2.9%
 *   on all of it (11), their sum (12) and half of that (13).
 * - Wages, other businesses and the rest of the return aren't in the books:
 *   they're named, never assumed (SCHEDULE_SE_LEAVES_OUT).
 * - Each line is rounded half up to the cent, and the next line reads the
 *   rounded one, as the form is filled in.
 *
 * Only the years in SCHEDULE_SE_YEARS are answered. Pacioli files nothing
 * and gives no income tax, safe harbour or amount to pay.
 */
import { usLegalHolidays } from 'models/payroll/us/rates';
import { addDays, weekday } from 'models/payroll/us/schedule';

export const SCHEDULE_SE_PREVIEW_NOTE =
  'Preview: review with a US preparer. Not a filing.';

export interface ScheduleSeYear {
  year: number;
  form: string;
  instructions: string;
  /** Line 7, in cents. */
  wageBase: bigint;
  wageBaseSource: string;
  /** Ten-thousandths: 9235 is 92.35%. */
  netEarningsRate: bigint;
  /** Ten-thousandths: 12.4% and 2.9%. */
  socialSecurityRate: bigint;
  medicareRate: bigint;
  /** Line 4c under this, in cents: stop, no tax. */
  floor: bigint;
  estimatedTax: {
    /** Each payment's 15th, and the date the year's form prints. */
    payments: readonly { fifteenth: string; printed: string }[];
    /** The next January's legal holidays, for the fourth payment. */
    nextJanuaryHolidays: readonly string[];
    holidaysSource: string;
    source: string;
    rule: string;
    /** The form's own footnote to the January payment. */
    januaryNote: string;
  };
  checkedOn: string;
}

/** The tax years Pacioli has, each from that year's own documents. */
export const SCHEDULE_SE_YEARS: readonly ScheduleSeYear[] = [
  {
    year: 2026,
    form: 'Schedule SE (Form 1040) 2026, https://www.irs.gov/pub/irs-pdf/f1040sse.pdf (created 4/27/26)',
    instructions:
      'Instructions for Schedule SE (Form 1040) (2026), https://www.irs.gov/instructions/i1040sse',
    wageBase: 18450000n,
    wageBaseSource:
      'Social Security Administration, Cost-of-Living Increase and Other Determinations for 2026, 90 FR 49047 (November 3, 2025), https://www.federalregister.gov/d/2025-19763: "The OASDI contribution and benefit base is $184,500 for remuneration paid in 2026 and self-employment income earned in tax years beginning in 2026."; Schedule SE (Form 1040) 2026, line 7',
    netEarningsRate: 9235n,
    socialSecurityRate: 1240n,
    medicareRate: 290n,
    floor: 40000n,
    estimatedTax: {
      payments: [
        { fifteenth: '2026-04-15', printed: '2026-04-15' },
        { fifteenth: '2026-06-15', printed: '2026-06-15' },
        { fifteenth: '2026-09-15', printed: '2026-09-15' },
        { fifteenth: '2027-01-15', printed: '2027-01-15' },
      ],
      nextJanuaryHolidays: [
        '2027-01-01', // New Year's Day
        '2027-01-18', // Birthday of Martin Luther King, Jr. (third Monday)
      ],
      holidaysSource:
        'Publication 15 (2026), section 11 (the 2026 legal holidays); 5 U.S.C. 6103 (January 2027)',
      source:
        'Form 1040-ES (2026), Payment Due Dates, https://www.irs.gov/pub/irs-pdf/f1040es.pdf',
      rule: '"If any payment date falls on a Saturday, Sunday, or legal holiday, use the next business day." (Form 1040-ES (2026), Payment Due Dates; section 7503)',
      januaryNote:
        'You don’t have to make the payment due January 15, 2027, if you file your 2026 tax return by February 1, 2027, and pay the entire balance due with your return.',
    },
    checkedOn: '2026-12-15',
  },
];

export function scheduleSeYear(year: number): ScheduleSeYear | undefined {
  return SCHEDULE_SE_YEARS.find((y) => y.year === year);
}

/** `cents` × `rate` ten-thousandths, to the cent, half up (cents ≥ 0). */
function share(cents: bigint, rate: bigint): bigint {
  return (cents * rate + 5000n) / 10000n;
}

/**
 * - no-profit: line 31 is zero or a loss; nothing else is worked out.
 * - under-400: the form stops at line 4c; no tax figure.
 * - tax: lines 4a to 13.
 */
export type ScheduleSeFigures =
  | { outcome: 'no-profit' }
  | { outcome: 'under-400'; netEarnings: bigint }
  | {
      outcome: 'tax';
      netEarnings: bigint;
      socialSecurity: bigint;
      medicare: bigint;
      tax: bigint;
      deductibleHalf: bigint;
      overWageBase: boolean;
    };

/** Schedule SE Part I for line 2 alone (line 31, in cents). */
export function scheduleSeFigures(
  y: ScheduleSeYear,
  line31: bigint
): ScheduleSeFigures {
  if (line31 <= 0n) return { outcome: 'no-profit' };
  const netEarnings = share(line31, y.netEarningsRate);
  if (netEarnings < y.floor) return { outcome: 'under-400', netEarnings };
  const overWageBase = netEarnings > y.wageBase;
  const socialSecurity = share(
    overWageBase ? y.wageBase : netEarnings,
    y.socialSecurityRate
  );
  const medicare = share(netEarnings, y.medicareRate);
  const tax = socialSecurity + medicare;
  return {
    outcome: 'tax',
    netEarnings,
    socialSecurity,
    medicare,
    tax,
    deductibleHalf: share(tax, 5000n),
    overWageBase,
  };
}

/** `day`, or the next day that isn't a weekend day or one of `holidays`. */
export function nextBusinessDay(
  day: string,
  holidays: ReadonlySet<string>
): string {
  let d = day;
  while (weekday(d) === 0 || weekday(d) === 6 || holidays.has(d))
    d = addDays(d, 1);
  return d;
}

export interface EstimatedTaxDate {
  payment: 1 | 2 | 3 | 4;
  fifteenth: string;
  due: string;
  /** By today: the first one not yet passed is the next. */
  state: 'passed' | 'next' | 'later';
}

/** The year's four payment dates, the weekend and holiday rule applied. */
export function estimatedTaxDates(
  y: ScheduleSeYear,
  today: string
): EstimatedTaxDate[] {
  const holidays = new Set([
    ...(usLegalHolidays(y.year) ?? []),
    ...y.estimatedTax.nextJanuaryHolidays,
  ]);
  const dues = y.estimatedTax.payments.map((p) => ({
    fifteenth: p.fifteenth,
    due: nextBusinessDay(p.fifteenth, holidays),
  }));
  const next = dues.findIndex((d) => d.due >= today);
  return dues.map((d, i) => ({
    payment: (i + 1) as EstimatedTaxDate['payment'],
    ...d,
    state: i === next ? 'next' : next === -1 || i < next ? 'passed' : 'later',
  }));
}

export type LeftOutItem =
  | 'wages'
  | 'other-businesses'
  | 'spouse'
  | 'additional-medicare'
  | 'church'
  | 'optional-methods'
  | 'line-31'
  | 'not-subject';

/** What the books don't have, each with what it would change. */
export const SCHEDULE_SE_LEAVES_OUT: readonly {
  item: LeftOutItem;
  note: string;
}[] = [
  {
    item: 'wages',
    note: 'Wages from a job: they use up part of the year’s social security maximum first (lines 8a to 9), so the social security part can be lower.',
  },
  {
    item: 'other-businesses',
    note: 'Other businesses, farms and partnerships of the same person: one Schedule SE combines them, so a loss in one reduces the others, and the $400 test is on the total.',
  },
  {
    item: 'spouse',
    note: 'A spouse’s business: each spouse has their own Schedule SE, and a business the two run together may be split between them.',
  },
  {
    item: 'additional-medicare',
    note: 'The 0.9% Additional Medicare Tax (Form 8959): it can apply when wages and self-employment earnings together are over $250,000 (married filing jointly), $125,000 (married filing separately) or $200,000 (others).',
  },
  {
    item: 'church',
    note: 'Church employee income, and the rules for ministers and members of religious orders.',
  },
  {
    item: 'optional-methods',
    note: 'The farm and nonfarm optional methods (Part II).',
  },
  {
    item: 'line-31',
    note: 'What the preparer still changes on line 31: the business use of the home (line 30) isn’t taken off, and depreciation is the books’ figure, not the tax figure.',
  },
  {
    item: 'not-subject',
    note: 'Income on Schedule C that self-employment tax doesn’t apply to: a statutory employee’s, and a notary public’s fees.',
  },
];
