/**
 * issue 112 (task vn12): a household's income tax by each of its two
 * methods, side by side, as `GET /api/view/household-methods?year=` gives
 * it (agent-tools/householdTaxMethods.ts, VIEW.md). Read-only.
 */
import type { HouseholdTaxStatusValue, Words3 } from './household';
import { pack } from '../locales';

/** One working of the income method: the 1 billion off, or not. */
export interface IncomeReading {
  id: 'noAllowance' | 'allowance';
  takenOff: string;
  income: string;
  percent: string;
  pit: string;
  reduction: string;
  result: string;
}

export interface MethodChoice {
  year: number;
  madeThrough: number;
  holdsYears: number;
  rule: 'choice' | 'unsure' | 'incomeOnly' | 'locked' | 'notInTable';
  firstReturnDue: string | null;
  revenueBefore?: string;
  /** The year the limit is tested on still runs. */
  revenueSoFar?: boolean;
  freeFrom?: string;
  limit?: string;
}

export interface HouseholdMethods {
  year: number;
  asOf: string;
  inProgress: boolean;
  status: HouseholdTaxStatusValue | null;
  revenue: string;
  under: boolean;
  vat: string | null;
  reductionPercent: string | null;
  onRevenue: {
    missing: 'noGroup' | 'noCosts' | null;
    noGroup: string[];
    noLine: string | null;
    figures: {
      takenOff: string;
      taxed: string;
      groups: {
        group: string;
        words: Words3;
        percent: string;
        revenue: string;
        takenOff: string;
        pit: string;
      }[];
      pit: string;
      reduction: string;
      result: string;
    } | null;
  };
  onIncome: {
    missing: 'noGroup' | 'noCosts' | null;
    costs: string;
    outsideCosts: string;
    monthsWithoutCosts: string[];
    same: boolean;
    readings: IncomeReading[] | null;
  };
  choice: MethodChoice;
}

export interface HouseholdMethodsView {
  today: string;
  years: number[];
  methods: HouseholdMethods | null;
}

/** The address's `from`: the page came from Settings, else the tax card. */
export const METHODS_FROM_SETTINGS = 'settings';

/** The owner still has something to choose: the link to the tax status. */
export const canChoose = (c: MethodChoice) =>
  c.rule === 'choice' || c.rule === 'unsure';

/**
 * Months in words, runs joined ("March–July, September"): "2026-03" ….
 * In the page's language, with no year (the page names it).
 */
export function monthRunWords(months: string[], lang: string): string {
  // A month alone is "Tháng 3"; inside a sentence it isn't a capital, but
  // an English month always is.
  const inSentence = (w: string) =>
    lang === 'en' ? w : w.toLocaleLowerCase(pack(lang).locale);
  const name = (n: number) =>
    inSentence(
      new Date(Date.UTC(2026, n - 1, 1)).toLocaleString(pack(lang).locale, {
        month: 'long',
        timeZone: 'UTC',
      })
    );
  const runs: [number, number][] = [];
  for (const n of months.map((m) => Number(m.slice(5, 7)))) {
    const last = runs[runs.length - 1];
    if (last && n === last[1] + 1) last[1] = n;
    else runs.push([n, n]);
  }
  return runs
    .map(([a, b]) => (a === b ? name(a) : `${name(a)} – ${name(b)}`))
    .join(', ');
}
