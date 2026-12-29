/**
 * Issue 445: a person who is paid twice in one calendar month (the salary, then
 * a bonus or a 13th month's pay) pays income tax on both together, with the
 * family deductions and the lowest rates once. A run is calculated as if it
 * were the month's only pay, unless it is told what was paid earlier
 * (`paidEarlier`), so two such runs withhold too little. Read-only.
 */
import { inForce } from 'regional/payroll/vnRules';
import {
  formatUnits,
  parseUnits,
  roundHalfAwayFromZero,
  Units,
  ZERO,
} from '../decimal';
import {
  PayrollInput,
  PayrollRow,
  PayrollRun,
  progressiveTax,
  VN_PAYROLL_RULES,
} from './vnPayroll';

const u = (x: string) => parseUnits(x) ?? ZERO;
const total = (rows: PayrollRow[], of: (r: PayrollRow) => string) =>
  rows.reduce((a, r) => a + u(of(r)), ZERO);

/** The month whose tax a run is for: the day it is paid counts. */
export const paidIn = ({
  period,
  payrollDate,
}: Pick<PayrollInput, 'period' | 'payrollDate'>): string =>
  (payrollDate ?? period).slice(0, 7);

type Days = Pick<PayrollInput, 'period' | 'payrollDate'>;
const monthAfter = (month: string) =>
  new Date(Date.UTC(Number(month.slice(0, 4)), Number(month.slice(5)), 1))
    .toISOString()
    .slice(0, 7);

/**
 * Whether two payrolls were paid in one month. Known only if both have a day of
 * payment. Without one the pay may have been paid in its own month or the next
 * (December's salary in January), so where that can meet the other payroll it
 * is a question, for `month`, and no amount depends on it.
 */
export function paidInOne(
  a: Days,
  b: Days
): { is: boolean; month: string } | null {
  if (a.payrollDate && b.payrollDate)
    return paidIn(a) === paidIn(b) ? { is: true, month: paidIn(a) } : null;
  if (!a.payrollDate && !b.payrollDate)
    return a.period === b.period ? { is: false, month: a.period } : null;
  const [day, none] = a.payrollDate ? [a, b] : [b, a];
  const month = paidIn(day);
  return month === none.period || month === monthAfter(none.period)
    ? { is: false, month }
    : null;
}

export interface Together {
  /** Residents whose deductions more than one of the runs took. */
  twice: number;
  /** Of them, those with too little tax withheld, and how much in all. */
  people: number;
  missing: string;
  /** What the runs, added up, have otherwise than the month together. */
  persons: Counted[];
}

/**
 * Runs paid in one month. A non-resident has one rate and no deductions, so
 * nothing is missing for them. `of`: only the people of that run.
 */
export function taxTogether(runs: PayrollRun[], of?: PayrollRun): Together {
  const byCode = new Map<string, PayrollRow[]>();
  for (const row of runs.flatMap((r) => r.rows))
    if (row.resident)
      byCode.set(row.code, [...(byCode.get(row.code) ?? []), row]);
  const brackets = inForce(
    VN_PAYROLL_RULES.pitBrackets,
    runs[0]?.payrollDate ?? ''
  );
  const out = { twice: 0, people: 0, persons: [] as Together['persons'] };
  let missing: Units = ZERO;
  for (const [code, rows] of byCode) {
    if (rows.length < 2 || !brackets) continue;
    if (of && !of.rows.some((r) => r.code === code)) continue;
    const deductions = rows.map((r) => u(r.familyDeduction));
    if (deductions.filter((d) => d > ZERO).length > 1) out.twice += 1;
    const deduction = deductions.reduce((a, d) => (d > a ? d : a), ZERO);
    const left =
      total(rows, (r) => r.taxableIncome) -
      total(rows, (r) => r.employeeInsurance) -
      deduction;
    const assessable = left > ZERO ? left : ZERO;
    const tax = roundHalfAwayFromZero(
      progressiveTax(assessable, brackets.value),
      0
    );
    const less = tax - total(rows, (r) => r.amounts.pit);
    // Each run rounds to the đồng by itself.
    const isLess = less > u(String(rows.length));
    out.persons.push({
      code,
      assessable: assessable - total(rows, (r) => r.assessableIncome),
      familyDeduction: deduction - total(rows, (r) => r.familyDeduction),
      tax: isLess ? less : ZERO,
    });
    if (!isLess) continue;
    out.people += 1;
    missing += less;
  }
  return { ...out, missing: formatUnits(missing, 0) };
}

/** What a return shows otherwise than its runs added up. */
export interface Counted {
  code: string;
  assessable: Units;
  familyDeduction: Units;
  tax: Units;
}

/** A tax year's family deductions (Decree 253/2026 Art. 48). */
const MOST_MONTHS = 12;

/**
 * The year's settlement gives a deduction for each month of work (Decree
 * 253/2026 Art. 48(1)(b)), also where two months' salaries were paid in one, so
 * there it is one for each `period`. A run that was told what was paid earlier
 * took none itself. A year by the day of payment can have thirteen months'
 * salaries (issue 446): the oldest gets none, as a year has twelve deductions.
 *
 * The assessable income is the year's too (Art. 46(2), 66(1)(a), issue 448): a
 * month below its deductions leaves the rest of them to the others.
 */
function ofYear(runs: PayrollRun[]) {
  type Row = { row: PayrollRow; date: string };
  const byCode = new Map<string, Map<string, Row[]>>();
  for (const run of runs)
    for (const row of run.rows.filter((r) => r.resident)) {
      const months = byCode.get(row.code) ?? new Map<string, Row[]>();
      months.set(run.period, [
        ...(months.get(run.period) ?? []),
        { row, date: run.payrollDate },
      ]);
      byCode.set(row.code, months);
    }
  const persons: Counted[] = [];
  const once = new Map<string, number>();
  const counted = new Map<number, number>();
  let above = 0;
  for (const [code, months] of byCode) {
    const periods = [...months.keys()].sort();
    let deductions = ZERO;
    for (const period of periods.slice(-MOST_MONTHS)) {
      const its = months.get(period)!;
      const deduction = its
        .map(({ row, date }) => {
          const rule = inForce(VN_PAYROLL_RULES.familyDeductions, date)!.value;
          return (
            u(String(rule.personal)) +
            u(String(rule.perDependant)) * BigInt(row.dependants)
          );
        })
        .reduce((a, d) => (d > a ? d : a), ZERO);
      deductions += deduction;
      if (
        deduction <
        total(
          its.map((x) => x.row),
          (r) => r.familyDeduction
        )
      )
        once.set(period, (once.get(period) ?? 0) + 1);
    }
    const n = periods.length;
    if (n < MOST_MONTHS) counted.set(n, (counted.get(n) ?? 0) + 1);
    if (n > MOST_MONTHS) above += 1;
    const rows = [...months.values()].flat().map((x) => x.row);
    const left =
      total(rows, (r) => r.taxableIncome) -
      total(rows, (r) => r.employeeInsurance) -
      deductions;
    persons.push({
      code,
      assessable:
        (left > ZERO ? left : ZERO) - total(rows, (r) => r.assessableIncome),
      familyDeduction: deductions - total(rows, (r) => r.familyDeduction),
      tax: ZERO,
    });
  }
  return { persons, once, counted, above };
}

/** For a tax return: what it shows for people paid twice, and says of it. */
export function paidTogetherOf(runs: PayrollRun[], form: 'quarter' | 'year') {
  const byName = (a: { month: string }, b: { month: string }) =>
    a.month < b.month ? -1 : 1;
  // A return has every run's day of payment (issue 446).
  const byMonth = new Map<string, PayrollRun[]>();
  for (const run of runs) {
    const month = paidIn(run);
    byMonth.set(month, [...(byMonth.get(month) ?? []), run]);
  }
  const months = [...byMonth]
    .map(([month, its]) => ({ month, ...taxTogether(its) }))
    .sort(byName);
  const persons: Counted[] = months.flatMap((x) => x.persons);
  const year = form === 'year' ? ofYear(runs) : null;
  if (year)
    persons.splice(
      0,
      persons.length,
      ...year.persons,
      // Of the months of payment only the tax: the rest goes by the period.
      ...persons.map((x) => ({
        ...x,
        assessable: ZERO,
        familyDeduction: ZERO,
      }))
    );
  const less = months.filter((x) => x.people);
  const once = year
    ? [...year.once].map(([month, people]) => ({ month, people })).sort(byName)
    : months
        .filter((x) => x.twice && !x.people)
        .map((x) => ({ month: x.month, people: x.twice }));
  const isPeriod = year ? 'month that the pay is for' : 'month of payment';
  const issues: Record<string, unknown>[] = [];
  if (less.length)
    issues.push({
      code: 'PAYROLL_PAID_TOGETHER',
      months: less.map((x) => x.month),
      details: less.map(({ month, people, missing }) => ({
        ...{ month, people, missing },
      })),
      message: `The same people are in more than one payroll paid in the same month, and each took the family deduction and the lowest rates, so by Pacioli’s calculation too little tax was withheld: ${less
        .map((x) => `${x.month}: ${x.missing} VND (people: ${x.people})`)
        .join(
          '; '
        )}. The form counts one family deduction for each ${isPeriod}; the tax withheld stays what was really withheld. Don’t file it before the accountant has said how the missing tax is settled. Never change a posted entry, and don’t draft a correction by yourself. If the missing tax has been booked since: pay for the same \`period\` is given as one run with everything; pay for two periods stays two runs, the second with \`paidEarlier\`.`,
    });
  const quiet = once.filter((x) => !less.some((y) => y.month === x.month));
  if (quiet.length)
    issues.push({
      code: 'PAYROLL_DEDUCTION_ONCE',
      months: quiet.map((x) => x.month),
      details: quiet,
      message: `Some people are in more than one payroll of a month, and the form counts their family deduction once: ${quiet
        .map((x) => `${x.month} (people: ${x.people})`)
        .join(
          '; '
        )}. By Pacioli’s calculation, no tax is missing for these months.`,
    });
  if (year?.above)
    issues.push({
      code: 'PIT_TWELVE_DEDUCTIONS',
      people: year.above,
      message: `More than twelve months’ salaries were paid in the year (people: ${year.above}). A year has at most twelve family deductions, so the oldest month has none here.`,
    });
  if (year?.counted.size) {
    const its = [...year.counted].sort(([a], [b]) => a - b);
    issues.push({
      code: 'PIT_FEWER_DEDUCTIONS',
      details: its.map(([months, people]) => ({ ...{ months, people } })),
      message: `Deductions are counted for ${its
        .map(([months, people]) => `${months} months (people: ${people})`)
        .join(
          ', '
        )}. At the yearly settlement, a person’s own deduction can be for all 12: ask your accountant.`,
    });
  }
  return { persons, issues };
}
