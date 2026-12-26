/**
 * Task al1 (#283): what a return (a credit or debit note) of a schedule's
 * source does to the schedule. It is read from the posted returns; nothing is
 * stored. A source with no return gives no effect, and the schedule is as it
 * was. The rule is finance-architect's (2026-12-22):
 *
 * - **What came first is told by when each was entered,** not by its date,
 *   which can be backdated: the schedule's `created`, and the earliest ledger
 *   row of the return (the repair of old returns keeps that row).
 * - **Entered before the schedule:** it only limits what the schedule starts
 *   with, the lesser of its total and what was left of the source then. The
 *   owner may have taken the return off already.
 * - **Entered after it:** it comes off the schedule when only one amount is
 *   possible: the only schedule on that source and account, which started
 *   with everything that was left (an opening always did).
 * - **Everything returned:** nothing is left, for every schedule on it.
 * - **Otherwise the schedule stops:** nobody but the owner knows which part
 *   was returned. Their answer is a new schedule for what is left.
 * - **Cancelled returns** no longer count, but a schedule stays stopped when
 *   a newer one was made on the source while the return stood: after it was
 *   entered and before it was cancelled.
 *
 * The months before a return's month keep their amounts; from that month on,
 * what is left is spread evenly, the last month taking the rest; and no month
 * goes past what is left. So the schedule never goes down (monthRoom).
 */
import type { Fyo } from 'fyo';
import type { Money } from 'pesa';
import { roundHalfAwayFromZero } from 'utils/currency';
import { storedCalendarDate } from 'utils/dates';

export interface SourceReturn {
  name: string;
  date: string;
  /** What it took off the balance account. */
  amount: Money;
}

export interface ReturnEffect {
  /** What the schedule started with: at most its total. */
  start: Money;
  /** Entered before the schedule was made: they only limit `start`. */
  before: SourceReturn[];
  /** Entered after it: they come off it, by date. */
  given: SourceReturn[];
  /** Nothing is left of the source. */
  all: boolean;
  /** It spreads nothing from `date` on; `newer`: those made since. */
  stopped: {
    date: string;
    returns: SourceReturn[];
    newer: string[];
  } | null;
  /** Made to replace a stopped one: it counts from this date. */
  from: string | null;
  /** When the last return that touches it was entered (ms). */
  entered: number;
}

export interface ReturnableSchedule {
  name: string;
  kind: 'Prepaid Expense' | 'Deferred Revenue';
  sourceType: string;
  sourceName: string;
  total: Money;
  balanceAccount: string;
  openingDate: string | null;
  /** When it was made (ms). */
  created: number;
}

const INVOICES = ['PurchaseInvoice', 'SalesInvoice'];
const LEDGER = 'AccountingLedgerEntry';
type Raw = Record<string, unknown>;
const ms = (v: unknown) => new Date(v as string).getTime() || 0;
const sum = (fyo: Fyo, xs: SourceReturn[]) =>
  xs.reduce((a, x) => a.add(x.amount), fyo.pesa(0));
const byDate = (a: SourceReturn, b: SourceReturn) =>
  a.date.localeCompare(b.date) || a.name.localeCompare(b.name);

interface Known extends SourceReturn {
  entered: number;
  live: boolean;
  /** When it was cancelled (ms): its reversal's rows; never for a live one. */
  ended: number;
}

/** A source on one account: what it posted there, and its returns. */
export interface SourceOnAccount {
  posted: Money;
  returns: Known[];
}

/** A return that is still a draft, as if it had posted now. */
export interface ReturnToCome {
  type: string;
  source: string;
  name: string;
  date: string;
  /** What it would take off a balance account. */
  amount: (prepaid: boolean, account: string) => Money;
}

/** The invoices of `type` among `names` that have a posted return. */
export async function sourcesWithReturns(
  fyo: Fyo,
  type: string,
  names: string[],
  /**
   * Issue 320: only the returns entered before then (ms), by their first row
   * on the account: a document's rows can be some milliseconds apart.
   */
  before = Infinity,
  toCome?: ReturnToCome
): Promise<
  Map<string, (prepaid: boolean, account: string) => SourceOnAccount>
> {
  const out = new Map<
    string,
    (prepaid: boolean, account: string) => SourceOnAccount
  >();
  if (!INVOICES.includes(type) || !names.length) return out;
  const returns = (
    (await fyo.db.getAllRaw(type, {
      fields: ['name', 'date', 'submitted', 'cancelled', 'returnAgainst'],
      filters: { returnAgainst: ['in', [...new Set(names)]] },
    })) as Raw[]
  ).filter((r) => r.submitted);
  const coming =
    toCome?.type === type && names.includes(toCome.source) ? toCome : null;
  if (!returns.length && !coming) return out;
  const sources = [
    ...new Set([
      ...returns.map((r) => String(r.returnAgainst)),
      ...(coming ? [coming.source] : []),
    ]),
  ];
  const ledger = (await fyo.db.getAllRaw(LEDGER, {
    fields: [
      'referenceName',
      'account',
      'debit',
      'credit',
      'reverted',
      'created',
    ],
    filters: {
      referenceType: type,
      referenceName: [
        'in',
        [...sources, ...returns.map((r) => String(r.name))],
      ],
    },
  })) as Raw[];
  const rowsOf = (name: unknown) =>
    ledger.filter((l) => String(l.referenceName) === String(name));
  for (const source of sources)
    out.set(source, (prepaid, account) => {
      const net = (name: unknown) =>
        rowsOf(name)
          .filter((l) => !l.reverted && l.account === account)
          .reduce(
            (a, l) =>
              a
                .add(fyo.pesa(String(l.debit ?? 0)))
                .sub(fyo.pesa(String(l.credit ?? 0))),
            fyo.pesa(0)
          );
      const side = (m: Money) => (prepaid ? m : m.neg());
      return {
        posted: side(net(source)),
        returns: returns
          .filter(
            (r) =>
              String(r.returnAgainst) === source &&
              rowsOf(r.name).some((l) => l.account === account) &&
              Math.min(
                ...rowsOf(r.name)
                  .filter((l) => l.account === account)
                  .map((l) => ms(l.created))
              ) < before
          )
          .map((r) => ({
            name: String(r.name),
            date: storedCalendarDate(r.date as string) ?? '',
            amount: r.cancelled ? fyo.pesa(0) : side(net(r.name)).neg(),
            entered: Math.min(...rowsOf(r.name).map((l) => ms(l.created))),
            live: !r.cancelled,
            ended: r.cancelled
              ? Math.max(...rowsOf(r.name).map((l) => ms(l.created)))
              : Infinity,
          }))
          .concat(
            coming?.source === source
              ? [
                  {
                    name: coming.name,
                    date: coming.date,
                    amount: coming.amount(prepaid, account),
                    entered: Date.now(),
                    live: true,
                    ended: Infinity,
                  },
                ]
              : []
          )
          .sort(byDate),
      };
    });
  return out;
}

/** Each schedule's effect; one whose source has no return isn't in it. */
export async function returnEffects(
  fyo: Fyo,
  schedules: ReturnableSchedule[],
  /** Issue 320: as it stood then (ms), of the schedules made by then. */
  before = Infinity,
  toCome?: ReturnToCome
): Promise<Map<string, ReturnEffect>> {
  const out = new Map<string, ReturnEffect>();
  for (const type of INVOICES) {
    const mine = schedules.filter((s) => s.sourceType === type && s.sourceName);
    const sources = await sourcesWithReturns(
      fyo,
      type,
      mine.map((s) => s.sourceName),
      before,
      toCome
    );
    for (const s of mine) {
      const source = sources.get(s.sourceName);
      if (!source) continue;
      const on = source(s.kind === 'Prepaid Expense', s.balanceAccount);
      if (!on.returns.length) continue;
      const group = mine.filter(
        (g) =>
          g.sourceName === s.sourceName && g.balanceAccount === s.balanceAccount
      );
      out.set(s.name, effectOn(fyo, s, group, on));
    }
  }
  return out;
}

function effectOn(
  fyo: Fyo,
  s: ReturnableSchedule,
  group: ReturnableSchedule[],
  { posted, returns }: SourceOnAccount
): ReturnEffect {
  const live = returns.filter((r) => r.live && r.amount.isPositive());
  const early = (r: Known) => r.entered <= s.created;
  // An opening's amount already has what was both dated and entered by then.
  const before = live.filter(
    (r) => early(r) && (!s.openingDate || r.date <= s.openingDate)
  );
  const after = live.filter((r) => !before.includes(r));
  const leftThen = posted.sub(sum(fyo, before));
  const start = s.total.gt(leftThen)
    ? leftThen.isPositive()
      ? leftThen
      : fyo.pesa(0)
    : s.total;
  const all = live.length > 0 && !posted.gt(sum(fyo, live));
  const only = group.length === 1;
  const whole = Boolean(s.openingDate) || start.gte(leftThen);
  /** Made while the return stood, the oldest first. */
  const madeSince = (r: Known) =>
    group
      .filter(
        (g) => g.name !== s.name && g.created > r.entered && g.created < r.ended
      )
      .sort((a, b) => a.created - b.created)
      .map((g) => g.name);

  let stopped: ReturnEffect['stopped'] = null;
  if (after.length && !all && !(only && whole))
    stopped = {
      date: after[0].date,
      returns: after,
      newer: [...new Set(after.flatMap(madeSince))],
    };
  else if (!all) {
    const gone = returns.find(
      (r) => !r.live && r.entered > s.created && madeSince(r).length
    );
    if (gone)
      stopped = {
        date: gone.date,
        returns: [gone],
        newer: madeSince(gone),
      };
  }
  // The returns between an older schedule and this one: it took over then.
  const took = returns.filter(
    (r) =>
      early(r) &&
      s.created < r.ended &&
      group.some((g) => g.name !== s.name && g.created < r.entered)
  );
  return {
    start,
    before,
    given: stopped ? [] : after,
    all,
    stopped,
    from: took.length ? took[took.length - 1].date : null,
    entered: Math.max(0, ...live.map((r) => r.entered)),
  };
}

/** What is left to spread, by the returns dated up to `asOf`; never below 0. */
export function leftAt(fyo: Fyo, e: ReturnEffect, asOf = '9999-12-31'): Money {
  const given = e.given.filter((r) => r.date <= asOf);
  // Several schedules, everything returned: 0 for each, whatever its part.
  if (e.all && given.length && given.length === e.given.length)
    return fyo.pesa(0);
  const left = e.start.sub(sum(fyo, given));
  return left.isPositive() ? left : fyo.pesa(0);
}

/** Months from `startMonth` to `date`'s month: 0 in the first month. */
const monthsTo = (startMonth: string, date: string) => {
  const at = (d: string) => Number(d.slice(0, 4)) * 12 + Number(d.slice(5, 7));
  return at(date) - at(startMonth);
};

export interface SpreadPart {
  /** Allocated by the end of each month; [0] is before the first. */
  to: Money[];
  /** The monthly amount from the last return's month on. */
  monthly: Money;
  /** The month that amount starts. */
  from: string;
}

/** The schedule's months, with the returns dated up to `asOf` taken off. */
export function spreadAfterReturns(
  fyo: Fyo,
  s: { startMonth: string; months: number },
  e: ReturnEffect,
  decimals: number,
  asOf = '9999-12-31'
): SpreadPart {
  const least = (a: Money, b: Money) => (a.gt(b) ? b : a);
  const n = s.months;
  const to: Money[] = Array.from({ length: n + 1 }, () => fyo.pesa(0));
  let monthly = fyo.pesa(0);
  let from = s.startMonth;
  /** Spread `total` over the months after the first `kept`. */
  const spread = (kept: number, total: Money) => {
    if (kept >= n) return;
    const rest = total.sub(to[kept]);
    monthly = rest.isPositive()
      ? roundHalfAwayFromZero(rest.div(String(n - kept)), decimals)
      : fyo.pesa(0);
    for (let k = kept + 1; k <= n; k++)
      to[k] =
        k === n
          ? total
          : least(to[kept].add(monthly.mul(String(k - kept))), total);
  };
  spread(0, e.start);
  const given = e.given.filter((r) => r.date <= asOf);
  given.forEach((r, i) => {
    const kept = Math.max(0, Math.min(n, monthsTo(s.startMonth, r.date)));
    const left = leftAt(fyo, {
      ...e,
      given: given.slice(0, i + 1),
      all: false,
    });
    spread(kept, left);
    if (kept > 0 && kept < n) from = r.date.slice(0, 7);
    else if (kept === 0) from = s.startMonth;
  });
  const left = leftAt(fyo, e, asOf);
  return {
    to: to.map((m) => least(m, left)),
    monthly: least(monthly, left),
    from,
  };
}
