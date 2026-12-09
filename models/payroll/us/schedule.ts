/**
 * Pacioli (#103 round 2, plan §5): the federal deposit schedule for Form
 * 941 taxes, as IRS Publication 15 §11 states it. Pure: dates are calendar
 * days (YYYY-MM-DD), amounts cents. The ledger is read in `liabilities.ts`.
 *
 * - **Monthly** (lookback taxes at or under $50,000): a month's taxes are
 *   due by the 15th of the next month.
 * - **Semiweekly** (over $50,000): taxes on Wednesday, Thursday or Friday
 *   pay dates are due the following Wednesday; on Saturday to Tuesday, the
 *   following Friday. "At least 3 business days following the close of the
 *   semiweekly period", a day more for each legal holiday: the third
 *   business day after the period's last day gives both. A period that
 *   spans two quarters is two deposits.
 * - **A day that isn't a business day** (Saturday, Sunday, a District of
 *   Columbia legal holiday): the next business day.
 * - **$100,000 next day:** taxes accumulated in a deposit period reaching
 *   $100,000 on a day are due the next business day, and accumulating
 *   starts again the day after. A monthly depositor becomes semiweekly for
 *   the rest of the year and the next.
 * - **$2,500:** a quarter whose taxes, or the prior quarter's, are under
 *   $2,500, with no next-day deposit in it, may be paid with the return.
 */
import { UsPayrollYear, usLegalHolidays } from './rates';

export type DepositSchedule = 'monthly' | 'semiweekly';

export type DueKind = 'monthly' | 'semiweekly' | 'next-day' | 'with-return';

export interface Due {
  /** The quarter its taxes belong to, e.g. 2026-Q1. */
  quarter: string;
  kind: DueKind;
  /** The first and last pay dates whose taxes it holds. */
  from: string;
  to: string;
  amount: bigint;
  /** The deposit's due date. */
  due: string;
}

const DAY = 86400000;
const asDate = (d: string) => new Date(`${d}T00:00:00Z`);
const asDay = (t: Date) => t.toISOString().slice(0, 10);

export function addDays(d: string, n: number): string {
  return asDay(new Date(asDate(d).getTime() + n * DAY));
}

/** Calendar days from `a` to `b` (b − a). */
export function daysBetween(a: string, b: string): number {
  return Math.round((asDate(b).getTime() - asDate(a).getTime()) / DAY);
}

/** 0 Sunday … 6 Saturday. */
export const weekday = (d: string) => asDate(d).getUTCDay();

export function quarterOf(d: string): string {
  return `${d.slice(0, 4)}-Q${Math.floor((Number(d.slice(5, 7)) - 1) / 3) + 1}`;
}

export function quarterBounds(q: string): { from: string; to: string } {
  const y = Number(q.slice(0, 4));
  const n = Number(q.slice(6));
  const m = (n - 1) * 3 + 1;
  const from = `${y}-${String(m).padStart(2, '0')}-01`;
  const next =
    n === 4 ? `${y + 1}-01-01` : `${y}-${String(m + 3).padStart(2, '0')}-01`;
  return { from, to: addDays(next, -1) };
}

export function previousQuarter(q: string): string {
  const y = Number(q.slice(0, 4));
  const n = Number(q.slice(6));
  return n === 1 ? `${y - 1}-Q4` : `${y}-Q${n - 1}`;
}

/** Business days: the years whose legal holidays the table lacks are noted. */
export class BusinessDays {
  readonly unknownYears = new Set<number>();
  private holidays = new Map<number, Set<string> | null>();

  isBusinessDay(d: string): boolean {
    const w = weekday(d);
    if (w === 0 || w === 6) return false;
    const y = Number(d.slice(0, 4));
    if (!this.holidays.has(y)) {
      const h = usLegalHolidays(y);
      this.holidays.set(y, h ? new Set(h) : null);
    }
    const h = this.holidays.get(y);
    if (!h) {
      this.unknownYears.add(y);
      return true;
    }
    return !h.has(d);
  }

  /** `d` itself if a business day, else the next one. */
  onOrNext(d: string): string {
    let x = d;
    while (!this.isBusinessDay(x)) x = addDays(x, 1);
    return x;
  }

  /** The `n`th business day after `d`. */
  after(d: string, n: number): string {
    let x = d;
    for (let i = 0; i < n; ) {
      x = addDays(x, 1);
      if (this.isBusinessDay(x)) i++;
    }
    return x;
  }
}

/**
 * Form 941's due date for a quarter (the 941 instructions' table): April
 * 30, July 31, October 31 and January 31, or the next business day.
 */
export function returnDue(q: string, days: BusinessDays): string {
  const y = Number(q.slice(0, 4));
  const n = Number(q.slice(6));
  const d = [`${y}-04-30`, `${y}-07-31`, `${y}-10-31`, `${y + 1}-01-31`][n - 1];
  return days.onOrNext(d);
}

/** A semiweekly deposit period's last day: Friday, or Tuesday. */
function semiweeklyEnd(d: string): string {
  const w = weekday(d);
  // Wed (3), Thu (4), Fri (5) → that Friday; Sat (6) → +3, Sun (0) → +2,
  // Mon (1) → +1, Tue (2) → 0: that Tuesday.
  const toEnd = w >= 3 && w <= 5 ? 5 - w : w === 6 ? 3 : 2 - w;
  return addDays(d, toEnd);
}

/**
 * The dues of one year's 941 taxes, `byDay` the taxes by pay date (that
 * year's only), on `schedule`. `quarterTotal(q)` gives a quarter's taxes,
 * or null when the books don't cover it (for the $2,500 rule's prior
 * quarter).
 */
export function duesFor(
  byDay: Map<string, bigint>,
  schedule: DepositSchedule,
  y: Pick<UsPayrollYear, 'deposit'>,
  days: BusinessDays,
  quarterTotal: (q: string) => bigint | null
): { dues: Due[]; nextDay: string[]; becameSemiweekly: string | null } {
  const nextDayAt = BigInt(y.deposit.nextDay) * 100n;
  const under = BigInt(y.deposit.payWithReturnUnder) * 100n;
  let current: DepositSchedule = schedule;
  let becameSemiweekly: string | null = null;
  const open = new Map<string, Due>();
  const dues: Due[] = [];
  const nextDay: string[] = [];

  for (const d of [...byDay.keys()].sort()) {
    const amount = byDay.get(d)!;
    const quarter = quarterOf(d);
    const monthly = current === 'monthly';
    const end = monthly ? d.slice(0, 7) : semiweeklyEnd(d);
    const key = `${current}|${end}|${quarter}`;
    const due = monthly
      ? days.onOrNext(`${addDays(`${d.slice(0, 7)}-01`, 32).slice(0, 7)}-15`)
      : days.after(semiweeklyEnd(d), 3);
    const o = open.get(key) ?? {
      quarter,
      kind: current,
      from: d,
      to: d,
      amount: 0n,
      due,
    };
    o.amount += amount;
    o.to = d;
    open.set(key, o);
    if (o.amount >= nextDayAt) {
      dues.push({ ...o, kind: 'next-day', due: days.after(d, 1) });
      nextDay.push(d);
      open.delete(key);
      if (current === 'monthly') {
        current = 'semiweekly';
        becameSemiweekly = addDays(d, 1);
      }
    }
  }
  dues.push(...open.values());

  // $2,500: the quarter's taxes, or the prior quarter's, under it.
  const out: Due[] = [];
  const quarters = [...new Set(dues.map((x) => x.quarter))].sort();
  for (const q of quarters) {
    const of = dues.filter((x) => x.quarter === q);
    const total = of.reduce((s, x) => s + x.amount, 0n);
    const prior = quarterTotal(previousQuarter(q));
    const small =
      total < under || (prior !== null && prior > 0n && prior < under);
    if (small && !of.some((x) => x.kind === 'next-day')) {
      out.push({
        quarter: q,
        kind: 'with-return',
        from: of.map((x) => x.from).sort()[0],
        to: of
          .map((x) => x.to)
          .sort()
          .slice(-1)[0],
        amount: total,
        due: returnDue(q, days),
      });
    } else out.push(...of);
  }
  out.sort((a, b) => (a.due + a.from).localeCompare(b.due + b.from));
  return { dues: out, nextDay, becameSemiweekly };
}
