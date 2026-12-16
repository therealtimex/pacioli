/**
 * issue 177 (task us3): the self-employment tax section of the Schedule C
 * page, on `GET /api/view/schedule-se-preview` (get_schedule_se_preview):
 * the answer's shape, whether the year has ended, the figures to show, the
 * words for what it can and can't say, and the percents in the session's
 * number format. Every figure is the server's: nothing is worked out here.
 */

export interface ScheduleSe {
  status: 'preview';
  /** false while any account is on no Schedule C line. */
  complete: boolean;
  year: string;
  fromDate: string;
  asOf: string;
  currency: string;
  outcome: 'no-profit' | 'under-400' | 'tax';
  line31: string;
  netEarnings: string | null;
  socialSecurity: string | null;
  medicare: string | null;
  selfEmploymentTax: string | null;
  deductibleHalf: string | null;
  rates: {
    netEarnings: string;
    socialSecurity: string;
    medicare: string;
    floor: string;
    wageBase: string;
  };
  unplaced: { accounts: number; amount: string } | null;
  leavesOut: { item: string; note: string }[];
  estimatedTax: {
    /** The company's today, which `state` goes by. */
    today: string;
    dates: {
      payment: 1 | 2 | 3 | 4;
      due: string;
      state: 'passed' | 'next' | 'later';
    }[];
  };
  source: { checkedOn: string };
}

/** The section's heading: the link near the page's top goes there. */
export const SCHEDULE_SE_HEADING = 'schedule-se-title';

/** The year has ended by the company's today: "so far" is dropped. */
export const yearEnded = (year: string, today: string) =>
  today.slice(0, 4) > year;

/** A key, or its own words for a year that has ended. */
export const seKey = (key: string, ended: boolean) =>
  `scheduleC.se.${key}${ended ? 'Past' : ''}`;

/** "92.35%" in the session's number format ("92,35%"). */
export function percentWords(percent: string, lang: string): string {
  return `${new Intl.NumberFormat(lang, {
    maximumFractionDigits: 2,
  }).format(parseFloat(percent))}%`;
}

export type SeFigure =
  | 'line31'
  | 'net'
  | 'socialSecurity'
  | 'medicare'
  | 'tax'
  | 'half';

/**
 * The figures an outcome has, in the form's order: a loss or no profit has
 * none, and net earnings under $400 stop there.
 */
export function seFigures(se: ScheduleSe): [SeFigure, string][] {
  if (se.outcome === 'no-profit') return [];
  const rows: [SeFigure, string | null][] = [
    ['line31', se.line31],
    ['net', se.netEarnings],
    ['socialSecurity', se.socialSecurity],
    ['medicare', se.medicare],
    ['tax', se.selfEmploymentTax],
    ['half', se.deductibleHalf],
  ];
  return rows.filter((r): r is [SeFigure, string] => r[1] !== null);
}

/**
 * The sentence for an outcome without a tax figure, or null. While an
 * account is on no line it says what the figures show without it, and
 * never that there is no tax (verifier v1).
 */
export function seOutcomeKey(se: ScheduleSe, ended: boolean): string | null {
  if (se.outcome === 'tax') return null;
  const key = se.outcome === 'no-profit' ? 'noProfit' : 'under';
  return se.unplaced ? `scheduleC.se.${key}Unplaced` : seKey(key, ended);
}

/** The items the closed summary names; the rest are counted. */
export const SE_NAMED_FIRST = 2;
