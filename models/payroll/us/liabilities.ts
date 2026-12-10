/**
 * Pacioli (#103 round 2, plan §5): US payroll liabilities by agency, the
 * deposits that cleared them, and the federal deposit schedule with its
 * due dates and late flags. Read from the ledger; nothing is written. Each
 * answer is a **preview**: a US preparer reviews it before anything is
 * filed or paid, and no penalty is computed.
 *
 * - **A liability** is a posted voucher's net credit to an agency's
 *   accounts. It's dated by **pay date**: an imported run's (`PayrollRun`),
 *   else the voucher's own date. Pub 15 §11: "The deposit rules are based
 *   on the dates when wages are paid (cash basis)".
 * - **A deposit** is a voucher's net debit to them that also touches a
 *   bank or cash account. A net debit that doesn't (a correction) lowers
 *   the liability on its date.
 * - **Deposits clear the dues in order** (first due, first cleared); a due
 *   cleared after its date is **late**, by its days; one not cleared when
 *   due is **unpaid** or **short**. Pub 15's accuracy-of-deposits safe
 *   harbor ($100 or 2%) and its make-up dates aren't applied: that's the
 *   preparer's call, and it says so.
 */
import type { Fyo } from 'fyo';
import { companyToday } from 'models/companyTimeZone';
import { ModelNameEnum } from 'models/types';
import { storedCalendarDate } from 'utils/dates';
import { postedPayrollRuns, PayrollRunRecord } from '../payrollRun';
import {
  FoundPayrollAccounts,
  usNoFutaNote,
  usPayrollAccountsOf,
} from './accounts';
import { ledgerCents, toAmount } from './money';
import { usLegalHolidays, usPayrollYear, UsPayrollYear } from './rates';
import {
  BusinessDays,
  daysBetween,
  DepositSchedule,
  Due,
  duesFor,
  previousQuarter,
  quarterBounds,
  quarterOf,
} from './schedule';

export const PREVIEW_WORDS =
  'Preview from the books: not a filed return or a payment. A US preparer reviews it first.';

/** A voucher's effect on a set of accounts. */
export interface VoucherEvent {
  referenceType: string;
  voucher: string;
  /** The pay date (a run's) or the voucher's date. */
  date: string;
  /** The voucher's own ledger date. */
  ledgerDate: string;
  /** The PayrollRun whose entry it is, if any. */
  run: string | null;
  /** Net credit (a liability) or, for a deposit, net debit. */
  amount: bigint;
}

interface LedgerRow {
  account: string;
  debit: unknown;
  credit: unknown;
  date: unknown;
  referenceType: string;
  referenceName: string;
}

/** The ledger as the payroll readers need it. */
export interface PayrollLedger {
  accounts: FoundPayrollAccounts;
  /** Form 941's accounts: federal withholding, Social Security, Medicare. */
  irs941: string[];
  rows: (LedgerRow & { day: string })[];
  bank: Set<string>;
  runsByEntry: Map<string, PayrollRunRecord>;
  /** The books' first ledger day (any account), or null. */
  firstDay: string | null;
}

export async function readPayrollLedger(fyo: Fyo): Promise<PayrollLedger> {
  const accounts = await usPayrollAccountsOf(fyo);
  const irs941 = [
    accounts.fitWithheld,
    accounts.ssEmployee,
    accounts.ssEmployer,
    accounts.medicareEmployee,
    accounts.medicareEmployer,
  ].filter((a): a is string => Boolean(a));
  const payroll = [
    ...irs941,
    ...(accounts.futa ? [accounts.futa] : []),
    ...Object.values(accounts.suta),
    ...Object.values(accounts.stateWithheld),
    ...Object.values(accounts.localWithheld),
  ];
  const bank = new Set(
    (
      (await fyo.db.getAllRaw(ModelNameEnum.Account, {
        fields: ['name'],
        filters: { accountType: ['in', ['Bank', 'Cash']] } as never,
      })) as { name: string }[]
    ).map((r) => r.name)
  );
  const rows = payroll.length
    ? (
        (await fyo.db.getAllRaw(ModelNameEnum.AccountingLedgerEntry, {
          fields: [
            'account',
            'debit',
            'credit',
            'date',
            'referenceType',
            'referenceName',
          ],
          filters: {
            account: ['in', [...payroll, ...bank]],
            reverted: false,
          } as never,
        })) as unknown as LedgerRow[]
      ).map((r) => ({ ...r, day: storedCalendarDate(r.date as string) ?? '' }))
    : [];
  const [first] = (await fyo.db.getAllRaw(ModelNameEnum.AccountingLedgerEntry, {
    fields: ['date'],
    orderBy: 'date',
    order: 'asc',
    limit: 1,
  })) as { date: unknown }[];
  const runsByEntry = new Map(
    (await postedPayrollRuns(fyo, '0001-01-01', '9999-12-31')).map((r) => [
      r.journalEntry,
      r,
    ])
  );
  return {
    accounts,
    irs941,
    rows,
    bank,
    runsByEntry,
    firstDay: first ? storedCalendarDate(first.date as string) : null,
  };
}

/**
 * Each voucher's net effect on `set`: liabilities (net credit; a net debit
 * without a bank account is a negative one) and deposits (net debit with a
 * bank or cash account in the voucher).
 */
export function voucherEvents(
  l: PayrollLedger,
  set: string[]
): { liabilities: VoucherEvent[]; deposits: VoucherEvent[] } {
  const inSet = new Set(set);
  const by = new Map<
    string,
    { net: bigint; bank: boolean; day: string; type: string; name: string }
  >();
  for (const r of l.rows) {
    const key = `${r.referenceType}\u0000${r.referenceName}`;
    const v = by.get(key) ?? {
      net: 0n,
      bank: false,
      day: r.day,
      type: r.referenceType,
      name: r.referenceName,
    };
    if (inSet.has(r.account))
      v.net += ledgerCents(r.credit) - ledgerCents(r.debit);
    if (l.bank.has(r.account)) v.bank = true;
    by.set(key, v);
  }
  const liabilities: VoucherEvent[] = [];
  const deposits: VoucherEvent[] = [];
  for (const v of by.values()) {
    if (v.net === 0n) continue;
    const run =
      v.type === ModelNameEnum.JournalEntry
        ? l.runsByEntry.get(v.name) ?? null
        : null;
    const e: VoucherEvent = {
      referenceType: v.type,
      voucher: v.name,
      date: run?.payDate ?? v.day,
      ledgerDate: v.day,
      run: run?.name ?? null,
      amount: v.net,
    };
    if (v.net < 0n && v.bank) deposits.push({ ...e, amount: -v.net });
    else liabilities.push(e);
  }
  const order = (a: VoucherEvent, b: VoucherEvent) =>
    (a.date + a.voucher).localeCompare(b.date + b.voucher);
  return {
    liabilities: liabilities.sort(order),
    deposits: deposits.sort(order),
  };
}

function assertDay(field: string, d: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(d) || Number.isNaN(Date.parse(d)))
    throw new Error(`${field}: "${d}" isn't a date (YYYY-MM-DD)`);
}

/* ------------------------------------------------------------------ */
/* Liabilities by agency                                              */

export interface AgencyAccount {
  account: string;
  opening: string;
  accrued: string;
  paid: string;
  closing: string;
}

export interface Agency {
  agency: string;
  form: string | null;
  accounts: AgencyAccount[];
  opening: string;
  accrued: string;
  paid: string;
  closing: string;
  /** Deposits in the period: vouchers debiting these from a bank or cash account. */
  deposits: {
    voucher: string;
    referenceType: string;
    date: string;
    amount: string;
  }[];
}

/**
 * The payroll liabilities by agency over `from`..`to` (ledger dates): the
 * IRS for Form 941 and for Form 940, each state, each locality. For each,
 * the balance at the start, what accrued and what was paid in the period,
 * the balance at the end, and the deposits.
 */
export async function usPayrollLiabilities(
  fyo: Fyo,
  q: { from: string; to: string }
): Promise<{
  preview: true;
  words: string;
  from: string;
  to: string;
  agencies: Agency[];
  /** core r102: on the US nonprofit chart, why there's no Form 940. */
  notes: string[];
}> {
  assertDay('from', q.from);
  assertDay('to', q.to);
  const l = await readPayrollLedger(fyo);
  const a = l.accounts;
  const groups: { agency: string; form: string | null; set: string[] }[] = [
    { agency: 'IRS', form: '941', set: l.irs941 },
    ...(a.futa ? [{ agency: 'IRS', form: '940', set: [a.futa] }] : []),
    ...[...new Set([...Object.keys(a.suta), ...Object.keys(a.stateWithheld)])]
      .sort()
      .map((st) => ({
        agency: `State: ${st}`,
        form: null,
        set: [a.suta[st], a.stateWithheld[st]].filter((x): x is string =>
          Boolean(x)
        ),
      })),
    ...Object.keys(a.localWithheld)
      .sort()
      .map((k) => ({
        agency: `Locality: ${k}`,
        form: null,
        set: [a.localWithheld[k]],
      })),
  ];
  const agencies: Agency[] = [];
  for (const g of groups) {
    if (!g.set.length) continue;
    const accounts: AgencyAccount[] = [];
    const sum = { opening: 0n, accrued: 0n, paid: 0n };
    for (const acc of g.set) {
      let opening = 0n;
      let accrued = 0n;
      let paid = 0n;
      for (const r of l.rows) {
        if (r.account !== acc) continue;
        const c = ledgerCents(r.credit);
        const d = ledgerCents(r.debit);
        if (r.day < q.from) opening += c - d;
        else if (r.day <= q.to) {
          accrued += c;
          paid += d;
        }
      }
      sum.opening += opening;
      sum.accrued += accrued;
      sum.paid += paid;
      accounts.push({
        account: acc,
        opening: toAmount(opening),
        accrued: toAmount(accrued),
        paid: toAmount(paid),
        closing: toAmount(opening + accrued - paid),
      });
    }
    const { deposits } = voucherEvents(l, g.set);
    agencies.push({
      agency: g.agency,
      form: g.form,
      accounts,
      opening: toAmount(sum.opening),
      accrued: toAmount(sum.accrued),
      paid: toAmount(sum.paid),
      closing: toAmount(sum.opening + sum.accrued - sum.paid),
      deposits: deposits
        .filter((e) => e.ledgerDate >= q.from && e.ledgerDate <= q.to)
        .map((e) => ({
          voucher: e.voucher,
          referenceType: e.referenceType,
          date: e.ledgerDate,
          amount: toAmount(e.amount),
        })),
    });
  }
  return {
    preview: true,
    words: PREVIEW_WORDS,
    from: q.from,
    to: q.to,
    agencies,
    notes: [await usNoFutaNote(fyo)].filter((n): n is string => !!n),
  };
}

/* ------------------------------------------------------------------ */
/* The deposit schedule                                               */

export interface ScheduleBasis {
  value: DepositSchedule | null;
  /** lookback: from the ledger; stated: the company's; next-day: Pub 15's $100,000 rule. */
  basis: 'lookback' | 'stated' | 'next-day' | null;
  lookback: {
    from: string;
    to: string;
    covered: boolean;
    total: string | null;
  };
  note: string;
}

export interface DueRow {
  quarter: string;
  kind: Due['kind'];
  from: string;
  to: string;
  amount: string;
  due: string;
  paid: string;
  /** The day the deposits cleared it in full, or null. */
  paidOn: string | null;
  status: 'paid' | 'late' | 'short' | 'unpaid' | 'open' | 'none';
  /** Days after the due date it was cleared (late), or is still owed (short, unpaid). */
  daysLate: number | null;
}

/** The pieces a reader of one year needs: the schedule, the dues, and what cleared them. */
export interface YearDeposits {
  year: number;
  schedule: ScheduleBasis;
  dues: (Due & { paid: bigint; paidOn: string | null })[];
  /** Deposits beyond the dues they could clear, by quarter (941 line 15a). */
  overpaid: Map<string, bigint>;
  nextDay: string[];
  becameSemiweekly: string | null;
  holidaysUnknown: number[];
  /** The year's quarters a covered prior quarter without taxes kept from the $2,500 rule. */
  priorQuarterZero: string[];
  liabilities: VoucherEvent[];
  deposits: VoucherEvent[];
}

/**
 * Form 941 deposits for `year`: the schedule (Pub 15 §11's lookback, the
 * company's stated one where the books don't cover the lookback, or the
 * $100,000 rule), each due, and what cleared it.
 */
export function depositsForYear(
  l: PayrollLedger,
  year: number,
  y: UsPayrollYear,
  stated: DepositSchedule | null
): YearDeposits {
  const { liabilities, deposits } = voucherEvents(l, l.irs941);
  const days = new BusinessDays();
  const covered = (d: string) => l.firstDay !== null && l.firstDay <= d;
  const total = (from: string, to: string) =>
    liabilities
      .filter((e) => e.date >= from && e.date <= to)
      .reduce((s, e) => s + e.amount, 0n);
  const quarterTotal = (q: string) => {
    const b = quarterBounds(q);
    return covered(b.from) ? total(b.from, b.to) : null;
  };
  const byDayOf = (yr: number) => {
    const m = new Map<string, bigint>();
    for (const e of liabilities)
      if (e.date.startsWith(`${yr}-`))
        m.set(e.date, (m.get(e.date) ?? 0n) + e.amount);
    return m;
  };

  const memo = new Map<number, ScheduleBasis>();
  const dueMemo = new Map<number, ReturnType<typeof duesFor>>();
  const firstYear = liabilities.length
    ? Number(liabilities[0].date.slice(0, 4))
    : year;
  const scheduleOf = (yr: number): ScheduleBasis => {
    const hit = memo.get(yr);
    if (hit) return hit;
    const from = `${yr - 2}-07-01`;
    const to = `${yr - 1}-06-30`;
    const isCovered = covered(from);
    const t = isCovered ? total(from, to) : null;
    const max = BigInt(y.deposit.lookbackMonthlyMax) * 100n;
    let s: ScheduleBasis = {
      value: null,
      basis: null,
      lookback: {
        from,
        to,
        covered: isCovered,
        total: t === null ? null : toAmount(t),
      },
      note: `The books don't cover the lookback period (${from} to ${to}), so the schedule can't be read from them: state it (monthly or semiweekly).`,
    };
    if (t !== null)
      s = {
        ...s,
        value: t > max ? 'semiweekly' : 'monthly',
        basis: 'lookback',
        note: `Taxes of ${toAmount(
          t
        )} in the lookback period (${from} to ${to}) are ${
          t > max ? 'over' : 'at or under'
        } $${y.deposit.lookbackMonthlyMax}: ${
          t > max ? 'semiweekly' : 'monthly'
        } (Pub 15 §11).`,
      };
    else if (stated && yr === year)
      s = {
        ...s,
        value: stated,
        basis: 'stated',
        note: `${stated}, as the company states it: the books don't cover the lookback period (${from} to ${to}).`,
      };
    if (yr > firstYear) {
      const prev = duesOf(yr - 1);
      // Pub 15 §11: the following year follows a monthly depositor's
      // switch (core-verify r62 S4-5), not a next-day deposit by one
      // already semiweekly.
      if (prev.becameSemiweekly)
        s = {
          ...s,
          value: 'semiweekly',
          basis: 'next-day',
          note: `Semiweekly: taxes reached $${y.deposit.nextDay} on ${
            prev.nextDay[0]
          }, so the company is a semiweekly depositor for the rest of ${
            yr - 1
          } and for ${yr} (Pub 15 §11).`,
        };
    }
    memo.set(yr, s);
    return s;
  };
  const duesOf = (yr: number) => {
    const hit = dueMemo.get(yr);
    if (hit) return hit;
    // A year whose schedule isn't known is laid out monthly, only to put
    // its deposits in order; its dues aren't reported.
    const r = duesFor(
      byDayOf(yr),
      scheduleOf(yr).value ?? 'monthly',
      y,
      days,
      quarterTotal
    );
    dueMemo.set(yr, r);
    return r;
  };

  const schedule = scheduleOf(year);
  // Every year's dues, in order, cleared by the deposits in date order.
  const years = [
    ...new Set([...liabilities.map((e) => Number(e.date.slice(0, 4))), year]),
  ].sort((a, b) => a - b);
  const all = years.flatMap((yr) =>
    duesOf(yr).dues.map((d) => ({
      ...d,
      paid: 0n,
      paidOn: null as string | null,
    }))
  );
  all.sort((a, b) => (a.due + a.from).localeCompare(b.due + b.from));
  // A deposit clears the dues of its own quarter or earlier ones, first
  // due first; what's left is an overpayment of the quarter of the last due
  // it cleared, or of its own date's quarter (core-verify r62 S2-1: Form
  // 941's line 13 counts it, 15a shows it). It never pays a later quarter:
  // applying an overpayment to the next return is the employer's choice.
  const overpaid = new Map<string, bigint>();
  for (const dep of deposits) {
    const depQuarter = quarterOf(dep.ledgerDate);
    let left = dep.amount;
    let last: string | null = null;
    for (const d of all) {
      if (left <= 0n) break;
      if (d.quarter > depQuarter) continue;
      const need = d.amount - d.paid;
      if (need <= 0n) continue;
      const take = left < need ? left : need;
      d.paid += take;
      left -= take;
      last = d.quarter;
      if (d.paid === d.amount) d.paidOn = dep.ledgerDate;
    }
    if (left > 0n) {
      const q = last ?? depQuarter;
      overpaid.set(q, (overpaid.get(q) ?? 0n) + left);
    }
  }
  const mine = duesOf(year);
  return {
    year,
    schedule,
    dues: all.filter((d) => d.from.startsWith(`${year}-`)),
    overpaid,
    nextDay: mine.nextDay,
    becameSemiweekly: mine.becameSemiweekly,
    // Only the years the asked year's due dates fall in (core-verify r62
    // S4-3): other years are read only to put the deposits in order.
    holidaysUnknown: [
      ...new Set(mine.dues.map((d) => Number(d.due.slice(0, 4)))),
    ]
      .filter((yr) => !usLegalHolidays(yr))
      .sort(),
    priorQuarterZero: [1, 2, 3, 4]
      .map((n) => `${year}-Q${n}`)
      .filter((q) => {
        const of = mine.dues.filter((d) => d.quarter === q);
        return (
          of.length > 0 &&
          !of.some((d) => d.kind === 'with-return' || d.kind === 'next-day') &&
          quarterTotal(previousQuarter(q)) === 0n
        );
      }),
    liabilities,
    deposits,
  };
}

export function dueRow(d: YearDeposits['dues'][number], asOf: string): DueRow {
  let status: DueRow['status'];
  let daysLate: number | null = null;
  if (d.amount <= 0n) status = 'none';
  else if (d.paidOn) {
    const late = daysBetween(d.due, d.paidOn);
    status = late > 0 ? 'late' : 'paid';
    daysLate = late > 0 ? late : null;
  } else if (d.due < asOf) {
    status = d.paid > 0n ? 'short' : 'unpaid';
    daysLate = daysBetween(d.due, asOf);
  } else status = 'open';
  return {
    quarter: d.quarter,
    kind: d.kind,
    from: d.from,
    to: d.to,
    amount: toAmount(d.amount),
    due: d.due,
    paid: toAmount(d.paid),
    paidOn: d.paidOn,
    status,
    daysLate,
  };
}

/**
 * Form 941's deposit schedule for `year`: monthly or semiweekly and why,
 * each deposit due, what cleared it and when, and the late ones with
 * their days. `stated` is the company's schedule, used only where the
 * books don't cover the lookback period; `asOf` (default today) is the day
 * a due not yet cleared is measured to. Refused for a year the rates table
 * doesn't hold, and outside the US.
 */
export async function usDepositSchedule(
  fyo: Fyo,
  q: { year: number; stated?: DepositSchedule | null; asOf?: string },
  /** The clock, for a pin (core r105 item 3); the company's today from it. */
  now: Date = new Date()
): Promise<{
  preview: true;
  words: string;
  year: number;
  schedule: ScheduleBasis;
  dues: DueRow[];
  nextDay: string[];
  becameSemiweekly: string | null;
  notes: string[];
  /**
   * The year's quarters whose covered prior quarter had no taxes, which
   * Pacioli doesn't count as under $2,500 (the note says it in words). A
   * field so a reader needn't parse the note (core r101, task 103p S4).
   */
  priorQuarterZero: string[];
}> {
  const y = usPayrollYear(q.year);
  // core r105 item 3: the company's today (#84), not the machine's UTC.
  const asOf = q.asOf ?? (await companyToday(fyo, now));
  assertDay('asOf', asOf);
  if (q.stated && q.stated !== 'monthly' && q.stated !== 'semiweekly')
    throw new Error(
      `stated: "${String(q.stated)}" isn't monthly or semiweekly`
    );
  const l = await readPayrollLedger(fyo);
  const yd = depositsForYear(l, q.year, y, q.stated ?? null);
  const notes: string[] = [];
  // core r102: dues hold Form 940's FUTA deposits; on the nonprofit chart,
  // say why there are none.
  const noFuta = await usNoFutaNote(fyo);
  if (noFuta) notes.push(noFuta);
  if (!yd.schedule.value)
    notes.push(
      `${yd.schedule.note} Until then, no due date or late flag is given.`
    );
  // Both are null only when nothing gives a schedule, and then a stated
  // one is the basis ('stated'), so this note always has both.
  const { value: given, basis } = yd.schedule;
  if (q.stated && given && basis && basis !== 'stated' && given !== q.stated)
    notes.push(
      `The company states ${q.stated}; the books give ${given} (${basis}).`
    );
  if (yd.holidaysUnknown.length)
    notes.push(
      `${yd.holidaysUnknown.join(
        ', '
      )}'s legal holidays aren't in Pacioli yet: a due date then is moved past weekends only, and may be a day early.`
    );
  for (const q of yd.priorQuarterZero)
    notes.push(
      `${q}: the prior quarter (${previousQuarter(
        q
      )}) had no taxes. Pacioli doesn't count a quarter without taxes as under $2,500 for paying with the return (the instructions don't settle it). If the preparer does, ${q}'s taxes may be paid with the return and its late flags fall away.`
    );
  notes.push(
    "Pub 15's accuracy-of-deposits rule (a shortfall up to $100 or 2%, made up by its date) isn't applied, and no penalty is computed: that's the preparer's call."
  );
  return {
    preview: true,
    words: PREVIEW_WORDS,
    year: q.year,
    schedule: yd.schedule,
    dues: yd.schedule.value ? yd.dues.map((d) => dueRow(d, asOf)) : [],
    nextDay: yd.nextDay,
    becameSemiweekly: yd.becameSemiweekly,
    notes,
    priorQuarterZero: [...yd.priorQuarterZero],
  };
}
