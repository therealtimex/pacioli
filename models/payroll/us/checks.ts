/**
 * Pacioli (#103 round 1, plan §4): the checks on a US payroll run's totals.
 * They are **listed, never refused**: the provider's figures stand, and
 * the import goes ahead. Each check says what it expected, what the run
 * has, the difference, and the tolerance: **a cent per employee in the
 * run** (#103's "within a cent per employee").
 *
 * Round 1 checks the run's totals: the Social Security and Medicare shares
 * against their wage bases, Additional Medicare, FUTA (the state's credit
 * reduction when the run names one state), and the bases against each
 * other.
 *
 * Checks that need a person's year-to-date are listed as **not checked**
 * (`ok: null`), with the reason: the wage base, Additional Medicare's
 * $200,000, and FUTA's $7,000. Their totals are kept only by the company's
 * choice (plan §1d), which comes later.
 *
 * Column names are the `us-payroll` preset's (contract r97); a column the
 * run doesn't have isn't checked.
 */
import { PayrollYearError, usPayrollYear, UsPayrollYear } from './rates';

export interface RunColumnTotal {
  column: string;
  kind: string;
  account: string | null;
  /** The run's total, a decimal string at the currency's minor unit. */
  total: string;
}

export interface RunCheck {
  check: string;
  /** true: within tolerance; false: listed; null: not checked (see note). */
  ok: boolean | null;
  expected: string | null;
  actual: string | null;
  difference: string | null;
  tolerance: string | null;
  note?: string;
}

/** Cents as a BigInt from a decimal string ("1234.5" → 123450n). */
function cents(v: string): bigint {
  const m = /^(-?)(\d+)(?:\.(\d{1,2}))?$/.exec(v.trim());
  if (!m) throw new Error(`not an amount: ${v}`);
  const c = BigInt(m[2]) * 100n + BigInt((m[3] ?? '').padEnd(2, '0') || '0');
  return m[1] ? -c : c;
}

function toAmount(c: bigint): string {
  const neg = c < 0n;
  const a = neg ? -c : c;
  return `${neg ? '-' : ''}${a / 100n}.${String(a % 100n).padStart(2, '0')}`;
}

type Rate = [num: bigint, den: bigint];

/** A decimal rate ("0.062") as a fraction. */
function fraction(rate: string): Rate {
  const [i, f = ''] = rate.split('.');
  const den = 10n ** BigInt(f.length);
  return [BigInt(i) * den + BigInt(f || '0'), den];
}

const plus = (a: Rate, b: Rate, sign = 1n): Rate => [
  a[0] * b[1] + sign * b[0] * a[1],
  a[1] * b[1],
];

/** round(amount × rate) to the cent, half away from zero. */
function times(amount: bigint, rate: string | Rate): bigint {
  const [num, den] = typeof rate === 'string' ? fraction(rate) : rate;
  const x = amount * num * 2n;
  const q = x / den;
  return (q + (q >= 0n ? 1n : -1n)) / 2n;
}

/** A rate as a percentage for the words: 0.006 → "0.6%". */
function pct(rate: string | Rate): string {
  const [num, den] = typeof rate === 'string' ? fraction(rate) : rate;
  const tenThousandths = (num * 1000000n) / den; // percent × 10^4
  const whole = tenThousandths / 10000n;
  const frac = String(tenThousandths % 10000n)
    .padStart(4, '0')
    .replace(/0+$/, '');
  return `${whole}${frac ? `.${frac}` : ''}%`;
}

/**
 * The checks of a run with these column totals, paid on `payDate`, to
 * `employees` employees, on a nonprofit chart or not.
 */
export function usRunChecks(run: {
  payDate: string;
  employees: number;
  columns: RunColumnTotal[];
  nonprofit: boolean;
}): RunCheck[] {
  const year = Number(run.payDate.slice(0, 4));
  let y: UsPayrollYear;
  try {
    y = usPayrollYear(year);
  } catch (e) {
    if (!(e instanceof PayrollYearError)) throw e;
    return [
      {
        check: 'year',
        ok: false,
        expected: null,
        actual: null,
        difference: null,
        tolerance: null,
        note: e.message,
      },
    ];
  }

  const total = (c: string): bigint | null => {
    const col = run.columns.find((x) => x.column === c);
    if (!col) return null;
    try {
      return cents(col.total);
    } catch {
      throw new Error(
        `columns: ${c}: ${col.total} isn't an amount in cents (at most two decimals)`
      );
    }
  };
  const tol = BigInt(Math.max(run.employees, 1));
  const out: RunCheck[] = [];
  const compare = (
    check: string,
    expected: bigint,
    actual: bigint,
    note?: string
  ) => {
    const diff = actual - expected;
    out.push({
      check,
      ok: (diff < 0n ? -diff : diff) <= tol,
      expected: toAmount(expected),
      actual: toAmount(actual),
      difference: toAmount(diff),
      tolerance: toAmount(tol),
      ...(note ? { note } : {}),
    });
  };

  const ssWages = total('ss_wages');
  const ssTips = total('ss_tips') ?? 0n;
  const mcWages = total('medicare_wages');
  const addlWages = total('addl_medicare_wages') ?? 0n;

  if (ssWages !== null) {
    const base = ssWages + ssTips;
    const expect = times(base, y.socialSecurityRate);
    const what = `${pct(y.socialSecurityRate)} of Social Security wages${
      ssTips ? ' and tips' : ''
    } (${toAmount(base)})`;
    const er = total('ss_employer');
    if (er !== null) compare('ss_employer', expect, er, what);
    const ee = total('ss_employee');
    if (ee !== null) compare('ss_employee', expect, ee, what);
  }
  if (mcWages !== null) {
    const expect = times(mcWages, y.medicareRate);
    const er = total('medicare_employer');
    if (er !== null)
      compare(
        'medicare_employer',
        expect,
        er,
        `${pct(y.medicareRate)} of Medicare wages (${toAmount(
          mcWages
        )}); no employer share of Additional Medicare`
      );
    const ee = total('medicare_employee');
    if (ee !== null)
      compare(
        'medicare_employee',
        expect + times(addlWages, y.additionalMedicareRate),
        ee,
        `${pct(y.medicareRate)} of Medicare wages, plus ${pct(
          y.additionalMedicareRate
        )} of Additional Medicare wages (${toAmount(addlWages)})`
      );
  }
  const addl = total('addl_medicare');
  if (addl !== null)
    compare(
      'addl_medicare',
      times(addlWages, y.additionalMedicareRate),
      addl,
      `${pct(y.additionalMedicareRate)} of Additional Medicare wages`
    );

  const futa = total('futa');
  if (run.nonprofit) {
    if (futa !== null)
      compare(
        'futa_nonprofit',
        0n,
        futa,
        'a 501(c)(3) organization owes no FUTA (IRC §3306(c)(8); Pub 15 §15)'
      );
  } else {
    const futaWages = total('futa_wages');
    if (futa !== null && futaWages !== null) {
      const states = run.columns
        .map((c) => /^suta_([A-Z]{2})$/.exec(c.column)?.[1])
        .filter((s): s is string => Boolean(s));
      const net = plus(fraction(y.futaRate), fraction(y.futaMaxCredit), -1n);
      const reduction =
        states.length === 1 ? y.futaCreditReductions[states[0]] : undefined;
      const rate = reduction ? plus(net, fraction(reduction)) : net;
      compare(
        'futa',
        times(futaWages, rate),
        futa,
        `${pct(rate)} of FUTA wages (${toAmount(futaWages)})${
          reduction
            ? `: ${pct(net)} plus ${states[0]}'s ${
                y.year
              } credit reduction of ${pct(reduction)}`
            : states.length > 1
            ? `; with several states, each state's credit reduction isn't checked here`
            : ''
        }`
      );
    }
  }

  const gross = total('gross_pay');
  const fitWages = total('fit_wages');
  if (gross !== null && fitWages !== null)
    out.push({
      check: 'bases',
      ok: fitWages <= gross,
      expected: `at most ${toAmount(gross)}`,
      actual: toAmount(fitWages),
      difference: null,
      tolerance: null,
      note: 'federal income tax wages are gross pay less pre-tax deductions, so never more than gross pay',
    });
  if (ssWages !== null && mcWages !== null)
    out.push({
      check: 'bases_ss_medicare',
      ok: ssWages <= mcWages,
      expected: `at most ${toAmount(mcWages)}`,
      actual: toAmount(ssWages),
      difference: null,
      tolerance: null,
      note: "Social Security wages stop at the wage base; Medicare wages don't",
    });

  out.push({
    check: 'per_employee',
    ok: null,
    expected: null,
    actual: null,
    difference: null,
    tolerance: null,
    note: `not checked: the company keeps no per-employee totals (#103 §1d), so the Social Security wage base (${y.socialSecurityWageBase} in ${y.year}), Additional Medicare from ${y.additionalMedicareThreshold}, and FUTA's ${y.futaWageBase} per employee are taken from the provider's wage columns as given`,
  });
  return out;
}
