/**
 * Home's charts (#26): what they show, taken from the read-only views as
 * they are. No Vue, no DOM.
 *
 * - Income, expenses and net profit by month: the profit and loss view,
 *   monthly, for the fiscal year so far. Each figure is the view's own
 *   `income.total`, `expense.total` or `netProfit` amount for the month.
 * - Cash by month end: each bank account's ledger view for the same range.
 *   An account's figure at a month end is the view's own running balance on
 *   its last line dated on or before that day (its opening balance when
 *   there is none). The total adds the accounts' figures exactly (bigint).
 *
 * Numbers are turned into floats only to place marks on the screen.
 */
import type { LedgerView } from './views';
import type { ProfitAndLoss } from './statements';
import { sumUnits, unitsToString } from './money';
import { pack } from '../locales';

/**
 * The fiscal year so far: its start to today, or to its end when it is over.
 * Without a fiscal year, the calendar year. Null before the year starts.
 */
export function fiscalYearToDate(
  start: string | null | undefined,
  end: string | null | undefined,
  today: string
): { from: string; to: string } | null {
  const from = start || `${today.slice(0, 4)}-01-01`;
  const last = end || `${today.slice(0, 4)}-12-31`;
  if (today < from) return null;
  return { from, to: today < last ? today : last };
}

export interface ChartMonth {
  /** The view's period label: "2026-10", or "2026-11-01..2026-11-28". */
  label: string;
  fromDate: string;
  toDate: string;
}

export interface ProfitMonths {
  months: ChartMonth[];
  income: string[];
  expense: string[];
  net: string[];
}

/** One entry per period of the view, in its order; the amounts as given. */
export function profitMonths(pl: ProfitAndLoss): ProfitMonths {
  return {
    months: pl.periods.map((p) => ({
      label: p.label,
      fromDate: p.fromDate,
      toDate: p.toDate,
    })),
    income: pl.periods.map((_, i) => pl.income.total.amounts[i] ?? ''),
    expense: pl.periods.map((_, i) => pl.expense.total.amounts[i] ?? ''),
    net: pl.periods.map((_, i) => pl.netProfit.amounts[i] ?? ''),
  };
}

/** A ledger's running balance at the end of `date` (as the view gives it). */
export function balanceAt(ledger: LedgerView, date: string): string {
  let balance = ledger.openingBalance;
  for (const l of ledger.lines) {
    if (l.date > date) break;
    balance = l.balance;
  }
  return balance;
}

export interface CashMonths {
  /** The bank accounts, in the order given. */
  accounts: string[];
  /** For each month end: each account's balance, then their total. */
  byAccount: string[][];
  total: string[];
}

/** Each bank account's balance at each month's end, and their total. */
export function cashMonths(
  months: ChartMonth[],
  ledgers: LedgerView[]
): CashMonths {
  const byAccount = months.map((m) =>
    ledgers.map((l) => balanceAt(l, m.toDate))
  );
  return {
    accounts: ledgers.map((l) => l.account),
    byAccount,
    total: byAccount.map((row) => unitsToString(sumUnits(row))),
  };
}

/** A label for the axis: the month ("Oct", "thg 10"), or "15/10" when a
 *  period does not start on the 1st. */
export function shortMonth(m: ChartMonth, lang: string): string {
  const [y, mo, d] = m.fromDate.split('-').map(Number);
  if (d !== 1) return `${d}/${mo}`;
  return new Date(Date.UTC(y, mo - 1, 1)).toLocaleString(pack(lang).locale, {
    month: 'short',
    timeZone: 'UTC',
  });
}

/** Axis ticks: about `count` round steps covering min..max and zero. */
export function niceTicks(values: number[], count = 4): number[] {
  const finite = values.filter((v) => Number.isFinite(v));
  let lo = Math.min(0, ...finite);
  let hi = Math.max(0, ...finite);
  if (lo === hi) hi = lo + 1;
  const raw = (hi - lo) / count;
  const mag = 10 ** Math.floor(Math.log10(raw));
  const step =
    [1, 2, 2.5, 5, 10].map((f) => f * mag).find((s) => s >= raw) ?? 10 * mag;
  lo = Math.floor(lo / step) * step;
  hi = Math.ceil(hi / step) * step;
  const ticks: number[] = [];
  for (let v = lo; v <= hi + step / 2; v += step)
    ticks.push(Math.abs(v) < step / 1e6 ? 0 : v);
  return ticks;
}

/** A short tick label: "20M", "1,5 Tr", "−500K" (the true minus, ui r140). */
export function compactNumber(value: number, lang: string): string {
  return new Intl.NumberFormat(pack(lang).locale, {
    notation: 'compact',
    maximumFractionDigits: 1,
  })
    .format(value)
    .replace(/^-/, '\u2212');
}

/** One series of a chart (ChartSvg.vue). */
export interface ChartSeries {
  key: string;
  label: string;
  kind: 'bar' | 'line';
  /** --color-chart-<tone> */
  tone: 1 | 2 | 3;
  hatch?: boolean;
  /**
   * G3 S8 (audit finding 1): a bar below zero in the danger colour
   * (--color-status-danger-fg) instead of the series' tone, so a loss is
   * never drawn green. It stays below the zero line too, so the colour is
   * never the only sign. Bars only.
   */
  lossTone?: 'danger';
  /** One per category; '' when there is none. */
  values: string[];
}
