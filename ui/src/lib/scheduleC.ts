/**
 * issue 99 (task 99): the Schedule C summary page's helpers, on
 * `GET /api/view/schedule-c-summary` (agent-tools get_schedule_c_summary):
 * the answer's shape, which company sees the page, the year, the 1099
 * totals in the address, the refusals in words and the CSV's file name.
 */
import { isUs } from './donors';
import type { CompanyView } from './views';

/** The first tax year Pacioli has Schedule C for (its dated table). */
export const SCHEDULE_C_FIRST_YEAR = 2026;
export const SOLE_PROPRIETOR = 'sole-proprietor';

export interface ScheduleCAccount {
  account: string;
  accountNumber: string | null;
  amount: string;
  by: 'company' | 'type' | 'standard' | 'name';
  from?: string;
}
export interface ScheduleCLine {
  line: string;
  part: 'I' | 'II' | 'III';
  label: string;
  kind: 'account' | 'total' | 'listed';
  amount: string | null;
  listed?: true;
  note: string | null;
  accounts: ScheduleCAccount[];
}
export interface ScheduleC {
  status: 'preview';
  /** v2: false while any account is on no line. */
  complete: boolean;
  statusNote: string;
  year: string;
  fromDate: string;
  toDate: string;
  currency: string;
  source: { form: string; instructions: string; checkedOn: string };
  lines: ScheduleCLine[];
  meals: {
    line: '24b';
    total: string;
    percent: number;
    deductible: string;
    notDeductible: string;
    rule: string;
    source: string;
  };
  tie: {
    profitAndLoss: string;
    line31: string;
    differences: {
      kind: 'meals-not-deductible' | 'outside' | 'unmapped';
      account?: string;
      amount: string;
      why: string;
    }[];
    ties: boolean;
    difference: string;
    /** v2: accounts on no line and what line 31 leaves out; null: none. */
    unplaced: { accounts: number; amount: string } | null;
    note: string;
  };
  outside: {
    account: string;
    accountNumber: string | null;
    rootType: string;
    amount: string;
    by: string;
    why: string;
  }[];
  unmapped: {
    account: string;
    accountNumber: string | null;
    rootType: string;
    amount: string;
  }[];
  draws: { account: string; amount: string; note: string }[];
  forThePreparer: {
    item:
      | 'home-office'
      | 'vehicle'
      | 'depreciation'
      | 'self-employment-tax'
      | 'meals-80-percent';
    line: string;
    amount: string | null;
    note: string;
  }[];
  received1099: {
    forms: { form: string; payer: string; amount: string }[];
    total: string;
    line1: string;
    overLine1: boolean;
    note: string;
  };
}

/** Reports → Schedule C: a US company whose type is sole-proprietor. */
export const isSoleProprietor = (
  c: Pick<CompanyView, 'country' | 'organizationType'> | null | undefined
) => !!c && isUs(c.country) && c.organizationType === SOLE_PROPRIETOR;

/**
 * The year to show: the address's, else the latest year that has ended
 * (the one an owner files for), never before the table's first.
 */
export function scheduleCYearOf(q: unknown, today: string): string {
  if (typeof q === 'string' && /^\d{4}$/.test(q)) return q;
  return String(Math.max(SCHEDULE_C_FIRST_YEAR, Number(today.slice(0, 4)) - 1));
}

/** The years to choose from: this year back to the table's first. */
export function scheduleCYears(today: string, shown: string): string[] {
  const last = Math.max(Number(today.slice(0, 4)), Number(shown));
  const out: string[] = [];
  for (let y = last; y >= SCHEDULE_C_FIRST_YEAR; y--) out.push(String(y));
  return out;
}

/** A 1099 total typed on the page: "" (none) or a plain amount. */
export function amount1099(v: unknown): string | null {
  if (typeof v !== 'string') return null;
  const s = v.replace(/[,\s]/g, '');
  return /^\d+(\.\d{1,2})?$/.test(s) ? s : null;
}

/** The view's query: the year, and the 1099 totals given. */
export function scheduleCQuery(
  year: string,
  nec: string | null,
  k: string | null
): Record<string, string> {
  return {
    year,
    ...(nec ? { nec } : {}),
    ...(k ? { k } : {}),
  };
}

/** The view's refusals the page says in words (not as an error). */
export function scheduleCRefusalKey(err: unknown): string | null {
  const d = (
    err as {
      details?: { reason?: unknown; field?: unknown; countryCode?: unknown };
    } | null
  )?.details;
  if (d?.reason === 'SCHEDULE_C_NOT_A_SOLE_PROPRIETOR')
    // ui r185 (sweep 470(2), words-r185 W3): off the US, the country is
    // why, not the type.
    return 'countryCode' in d && d.countryCode !== 'us'
      ? 'scheduleC.refused.notUs'
      : 'scheduleC.refused.notSoleProprietor';
  if (d?.field === 'year') return 'scheduleC.refused.year';
  return null;
}

/** A line's own words (vi/pl under the printed English label). */
export const scheduleCLineKey = (line: string) => `scheduleC.line.${line}`;

/** How an account came to be on its line, in words. */
export const scheduleCByKey = (by: string) => `scheduleC.by.${by}`;

export const scheduleCFileName = (r: Pick<ScheduleC, 'year'>) =>
  `schedule-c-${r.year}-preview.csv`;
