/**
 * Pacioli (#103 round 2, plan §6): a **preview** of Form 941 for a
 * quarter, from the imported runs (`PayrollRun`, their wage bases) and the
 * ledger (what was withheld and owed, what was deposited), with its ties.
 * Nothing is filed: a US preparer reviews it first. Lines follow the
 * Instructions for Form 941 (Rev. March 2026),
 * https://www.irs.gov/instructions/i941.
 *
 * - **Line 1:** employees "for the pay period including March 12, June 12,
 *   September 12, or December 12". Runs are kept by month, not by pay
 *   period, so it's the largest run of the quarter's third month, and says
 *   so when there's more than one.
 * - **Lines 2, 5a to 5d (column 1):** the runs' bases (`fit_wages`,
 *   `ss_wages`, `ss_tips`, `medicare_wages`, `addl_medicare_wages`).
 *   Column 2 is 12.4%, 12.4%, 2.9% and 0.9% of column 1.
 * - **Line 3:** the ledger's federal income tax withheld.
 * - **Line 7:** fractions of cents: the ledger's Social Security and
 *   Medicare (both shares) minus line 5e. More than rounding is listed.
 * - **Lines 5f, 8, 9, 11:** 0, not from the books (a Section 3121(q)
 *   notice, third-party sick pay, uncollected tips taxes, Form 8974).
 * - **Line 13:** the deposits that cleared this quarter's taxes, whenever
 *   made, and what a deposit paid beyond them (line 15a shows it). A deposit
 *   clears its own quarter or earlier ones, never a later one. An
 *   overpayment applied from a prior quarter isn't in the books.
 * - **Line 16:** under $2,500; the month's liabilities (monthly); or the
 *   day's, for Schedule B (semiweekly).
 *
 * Pay dates decide the quarter: "wages paid" (Pub 15 §11's cash basis).
 */
import type { Fyo } from 'fyo';
import { companyToday } from 'models/companyTimeZone';
import { RunColumnTotal } from './checks';
import { plus, fraction, times, toAmount, cents } from './money';
import { usPayrollYear } from './rates';
import {
  depositsForYear,
  DueRow,
  dueRow,
  PREVIEW_WORDS,
  readPayrollLedger,
  ScheduleBasis,
  voucherEvents,
} from './liabilities';
import { DepositSchedule, quarterBounds } from './schedule';

export interface Tie {
  tie: string;
  ok: boolean;
  expected: string | null;
  actual: string | null;
  difference: string | null;
  note: string;
  /**
   * core r105 item 4: when the note's words depend on the case, its code
   * and params, so a page words it itself (else the tie's name and ok
   * say it).
   */
  code?: string;
  params?: Record<string, string | number | string[]>;
}

export interface Form941Preview {
  preview: true;
  words: string;
  year: number;
  quarter: number;
  from: string;
  to: string;
  runs: string[];
  lines: Record<string, string | number | null>;
  line16: {
    box: 'under-2500' | 'monthly' | 'semiweekly' | null;
    months: { month: string; liability: string }[];
    days: { date: string; liability: string }[];
    total: string;
  };
  schedule: ScheduleBasis;
  dues: DueRow[];
  ties: Tie[];
  notes: string[];
}

const BASES = [
  'fit_wages',
  'ss_wages',
  'ss_tips',
  'medicare_wages',
  'addl_medicare_wages',
] as const;
/** Bases every run must have for its lines; the others are 0 when absent. */
const REQUIRED = new Set(['fit_wages', 'ss_wages', 'medicare_wages']);

const columnOf = (cols: RunColumnTotal[], c: string) =>
  cols.find((x) => x.column === c);

/**
 * The Form 941 preview for `year`'s `quarter` (1 to 4). `stated` is the
 * company's deposit schedule where the books don't cover the lookback;
 * `asOf` (default the company's today, #84; core r105) dates the late
 * flags. Refused for a year the rates table doesn't hold, and outside the
 * US.
 */
export async function usForm941Preview(
  fyo: Fyo,
  q: {
    year: number;
    quarter: number;
    stated?: DepositSchedule | null;
    asOf?: string;
  },
  /** The clock, for a pin (core r105 item 3); the company's today from it. */
  now: Date = new Date()
): Promise<Form941Preview> {
  if (![1, 2, 3, 4].includes(q.quarter))
    throw new Error(`quarter: ${q.quarter} isn't 1, 2, 3 or 4`);
  const y = usPayrollYear(q.year);
  const qq = `${q.year}-Q${q.quarter}`;
  const { from, to } = quarterBounds(qq);
  const asOf = q.asOf ?? (await companyToday(fyo, now));
  const l = await readPayrollLedger(fyo);
  const a = l.accounts;
  const notes: string[] = [];

  const runs = [...l.runsByEntry.values()]
    .filter((r) => r.payDate >= from && r.payDate <= to)
    .sort((x, z) => (x.payDate + x.name).localeCompare(z.payDate + z.name));

  // Line 1.
  const third = `${q.year}-${String(q.quarter * 3).padStart(2, '0')}`;
  const ofThird = runs.filter((r) => r.period === third);
  const line1 = ofThird.length
    ? Math.max(...ofThird.map((r) => r.employees))
    : 0;
  if (ofThird.length > 1)
    notes.push(
      `Line 1: ${ofThird.length} runs are for ${third} (${ofThird
        .map((r) => `${r.name}: ${r.employees}`)
        .join(
          ', '
        )}). Pacioli keeps runs by month, not by pay period, so line 1 is the largest; check it against the pay period that includes the 12th.`
    );
  else if (!ofThird.length)
    notes.push(
      `Line 1: no run is for ${third}, the month whose 12th the line counts; it's 0.`
    );

  // Bases.
  const base: Record<string, bigint> = {};
  const lacking: string[] = [];
  for (const b of BASES) base[b] = 0n;
  for (const r of runs)
    for (const b of BASES) {
      const c = columnOf(r.columns, b);
      if (c) base[b] += cents(c.total);
      else if (REQUIRED.has(b)) lacking.push(`${r.name} (${b})`);
    }
  const basesOk = !lacking.length;

  // The ledger.
  const sum = (set: (string | null)[]) => {
    const { liabilities } = voucherEvents(
      l,
      set.filter((x): x is string => Boolean(x))
    );
    const of = liabilities.filter((e) => e.date >= from && e.date <= to);
    return { total: of.reduce((s, e) => s + e.amount, 0n), events: of };
  };
  const fit = sum([a.fitWithheld]);
  const ssMed = sum([
    a.ssEmployee,
    a.ssEmployer,
    a.medicareEmployee,
    a.medicareEmployer,
  ]);
  const all941 = sum(l.irs941);

  const ss2 = plus(
    fraction(y.socialSecurityRate),
    fraction(y.socialSecurityRate)
  );
  const med2 = plus(fraction(y.medicareRate), fraction(y.medicareRate));
  const l5a2 = times(base.ss_wages, ss2);
  const l5b2 = times(base.ss_tips, ss2);
  const l5c2 = times(base.medicare_wages, med2);
  const l5d2 = times(base.addl_medicare_wages, y.additionalMedicareRate);
  const l5e = l5a2 + l5b2 + l5c2 + l5d2;
  const l3 = fit.total;
  const l6 = l3 + l5e;
  const l7 = ssMed.total - l5e;
  const l10 = l6 + l7;
  const l12 = l10 > 0n ? l10 : 0n;

  // Deposits and line 13.
  const yd = depositsForYear(l, q.year, y, q.stated ?? null);
  const mine = yd.dues.filter((d) => d.quarter === qq);
  const l13 =
    mine.reduce((s, d) => s + d.paid, 0n) + (yd.overpaid.get(qq) ?? 0n);
  const l14 = l12 > l13 ? l12 - l13 : 0n;
  const l15 = l13 > l12 ? l13 - l12 : 0n;

  // Line 16.
  const byMonth = new Map<string, bigint>();
  const byDay = new Map<string, bigint>();
  for (const e of all941.events) {
    byMonth.set(
      e.date.slice(0, 7),
      (byMonth.get(e.date.slice(0, 7)) ?? 0n) + e.amount
    );
    byDay.set(e.date, (byDay.get(e.date) ?? 0n) + e.amount);
  }
  const months = [0, 1, 2].map((i) => {
    const m = `${q.year}-${String((q.quarter - 1) * 3 + 1 + i).padStart(
      2,
      '0'
    )}`;
    return { month: m, liability: toAmount(byMonth.get(m) ?? 0n) };
  });
  const days = [...byDay.entries()]
    .sort(([x], [z]) => x.localeCompare(z))
    .map(([date, v]) => ({ date, liability: toAmount(v) }));
  // Line 16's first box (941 instructions 03/2026): line 12 under $2,500
  // this quarter, or last quarter (a with-return due), with no $100,000
  // next-day obligation in the quarter. Semiweekly or not: a quarter after
  // the switch with little or no tax gets it, and no Schedule B ("Don't
  // complete Schedule B if ... line 12 ... is less than $2,500", Schedule
  // B instructions 06/2025; core r101).
  const nextDayHere = mine.some((d) => d.kind === 'next-day');
  const under =
    mine.some((d) => d.kind === 'with-return') ||
    (l12 < 250000n && !nextDayHere);
  // Line 16's boxes: monthly "for the entire quarter", semiweekly "for any
  // part of this quarter" (task 103p, FINDING-line16): a monthly depositor
  // whose taxes reached $100,000 is semiweekly from the next day (Pub 15
  // §11). A next-day deposit already rules out under-2500 (no with-return
  // due in such a quarter, schedule.ts).
  const box: Form941Preview['line16']['box'] = under
    ? 'under-2500'
    : yd.becameSemiweekly && yd.becameSemiweekly <= to
    ? 'semiweekly'
    : yd.schedule.value;
  const total16 = all941.total;

  // Ties.
  const ties: Tie[] = [];
  const runFit = runs.reduce((s, r) => {
    const c = columnOf(r.columns, 'fit_withheld');
    return s + (c ? cents(c.total) : 0n);
  }, 0n);
  const fitFromRuns = fit.events
    .filter((e) => e.run)
    .reduce((s, e) => s + e.amount, 0n);
  ties.push({
    tie: 'line_3',
    ok: runFit === fitFromRuns,
    expected: toAmount(runFit),
    actual: toAmount(fitFromRuns),
    difference: toAmount(fitFromRuns - runFit),
    note: "Line 3 from the runs' entries against the runs' fit_withheld columns.",
  });
  const employees = runs.reduce((s, r) => s + BigInt(r.employees), 0n);
  const tol = 2n * employees;
  ties.push({
    tie: 'line_7',
    ok: basesOk && (l7 < 0n ? -l7 : l7) <= tol,
    expected: toAmount(l5e),
    actual: toAmount(ssMed.total),
    difference: toAmount(l7),
    note: basesOk
      ? `Line 7 (fractions of cents): the ledger's Social Security and Medicare less line 5e. Rounding gives at most 2 cents per employee per run (${toAmount(
          tol
        )} here); more is listed.`
      : `Line 7 can't be told from rounding: ${lacking.join(
          ', '
        )} lack a basis column.`,
  });
  const outside = all941.events.filter((e) => !e.run);
  ties.push({
    tie: 'outside_runs',
    ok: !outside.length,
    expected: '0.00',
    actual: toAmount(outside.reduce((s, e) => s + e.amount, 0n)),
    difference: null,
    note: outside.length
      ? `Posted to the 941 accounts outside an imported run, so their wages aren't on lines 2 and 5: ${outside
          .map((e) => `${e.voucher} (${e.date}, ${toAmount(e.amount)})`)
          .join(', ')}.`
      : 'Every posting to the 941 accounts is an imported run.',
  });
  ties.push({
    tie: 'bases',
    ok: basesOk,
    expected: null,
    actual: null,
    difference: null,
    note: basesOk
      ? 'Every run has fit_wages, ss_wages and medicare_wages.'
      : `Without these, lines 2 and 5 leave the runs out: ${lacking.join(
          ', '
        )}.`,
  });

  if (!yd.schedule.value)
    notes.push(
      `${yd.schedule.note} Line 16 shows both the months and the days.`
    );
  if (yd.holidaysUnknown.length)
    notes.push(
      `${yd.holidaysUnknown.join(
        ', '
      )}'s legal holidays aren't in Pacioli yet: a due date then is moved past weekends only.`
    );
  if (under)
    notes.push(
      'Line 16: line 12 this quarter or last is under $2,500 with no next-day deposit, so it may be paid with the return (941 instructions, line 16).'
    );
  notes.push(
    "Lines 5f, 8, 9 and 11 are 0: they aren't in the books (a Section 3121(q) notice, third-party sick pay, uncollected employee tax on tips or group-term life insurance, Form 8974's credit). Line 13 has no overpayment applied from a prior quarter."
  );

  return {
    preview: true,
    words: `${PREVIEW_WORDS} Form 941 for Q${q.quarter} ${q.year}.`,
    year: q.year,
    quarter: q.quarter,
    from,
    to,
    runs: runs.map((r) => r.name),
    lines: {
      '1': line1,
      '2': toAmount(base.fit_wages),
      '3': toAmount(l3),
      '5a_1': toAmount(base.ss_wages),
      '5a_2': toAmount(l5a2),
      '5b_1': toAmount(base.ss_tips),
      '5b_2': toAmount(l5b2),
      '5c_1': toAmount(base.medicare_wages),
      '5c_2': toAmount(l5c2),
      '5d_1': toAmount(base.addl_medicare_wages),
      '5d_2': toAmount(l5d2),
      '5e': toAmount(l5e),
      '5f': '0.00',
      '6': toAmount(l6),
      '7': toAmount(l7),
      '8': '0.00',
      '9': '0.00',
      '10': toAmount(l10),
      '11': '0.00',
      '12': toAmount(l12),
      '13': toAmount(l13),
      '14': toAmount(l14),
      '15a': toAmount(l15),
    },
    line16: { box, months, days, total: toAmount(total16) },
    schedule: yd.schedule,
    dues: yd.schedule.value ? mine.map((d) => dueRow(d, asOf)) : [],
    ties,
    notes,
  };
}
