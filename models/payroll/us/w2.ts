/**
 * Pacioli (#103, core r104; plan §6): a **preview** of a year's W-3 totals
 * (and each W-2's, by anonymous code, only when the company chose to keep
 * employee totals, plan §1d), from the imported runs' wage bases and the
 * ledger's taxes withheld, tied to the year's four Forms 941. Nothing is
 * filed, and there are no names, addresses or SSNs: the W-2s themselves
 * stay in the payroll provider's software.
 *
 * General Instructions for Forms W-2 and W-3 (2026),
 * https://www.irs.gov/instructions/iw2w3:
 * - **Box 1** wages, tips, other compensation: the runs' `fit_wages`;
 * - **Box 2** federal income tax withheld: the ledger's Federal Income Tax
 *   Withheld, credited in the year (by pay date);
 * - **Boxes 3 and 7** Social Security wages and tips: `ss_wages`,
 *   `ss_tips`; **box 4** Social Security tax withheld: the employee
 *   Social Security account;
 * - **Box 5** Medicare wages and tips: `medicare_wages`; **box 6**
 *   Medicare tax withheld (with Additional Medicare): the employee Medicare
 *   account;
 * - **Boxes 16 and 17** by state (`state_wages_<ST>`, State Income Tax
 *   Withheld: ST), **18 and 19** by locality (`local_wages_<code>`, Local
 *   Income Tax Withheld: code).
 *
 * **The four quarters tie to the W-3** (the IRS compares them): box 1 to
 * Σ line 2, box 2 to Σ line 3, box 3 to Σ line 5a column 1, box 5 to Σ
 * line 5c, box 7 to Σ line 5b; boxes 4 and 6 to the employee's half of
 * lines 5a–5c column 2 (and line 5d), within the 941s' fractions of cents.
 * Every difference is named.
 */
import { PayrollNote, payrollNotes } from './form940';
import type { Fyo } from 'fyo';
import { EmployeeTotals, PayrollRunRecord } from '../payrollRun';
import { RunColumnTotal } from './checks';
import { Form941Preview, Tie, usForm941Preview } from './form941';
import { PREVIEW_WORDS, readPayrollLedger, voucherEvents } from './liabilities';
import { cents, toAmount } from './money';
import { usPayrollYear } from './rates';

/** Boxes 1 to 7, and 16 to 19 by state and locality. */
export interface W2Boxes {
  '1': string;
  '2': string;
  '3': string;
  '4': string;
  '5': string;
  '6': string;
  '7': string;
  states: { state: string; '16': string; '17': string }[];
  localities: { locality: string; '18': string; '19': string }[];
}

export interface W2Employee {
  /** The anonymous code from the payroll sheet: never a name or ID. */
  code: string;
  boxes: W2Boxes;
  /** The per-employee checks a W-2 needs (plan §4.5). */
  checks: { check: string; ok: boolean; note: string }[];
}

export interface W2TotalsPreview {
  preview: true;
  words: string;
  year: number;
  from: string;
  to: string;
  runs: string[];
  /** The W-3's boxes: the year's totals. */
  w3: W2Boxes & { c: number | null };
  /**
   * Each code's W-2, only when the company keeps employee totals (the
   * mapping's keepEmployeeTotals); null otherwise, and `notes` says why.
   */
  employees: W2Employee[] | null;
  ties: Tie[];
  notes: string[];
  /** core r105 item 4: each note as a code and params, as the 940's. */
  noteCodes: PayrollNote[];
}

const columnOf = (cols: RunColumnTotal[], c: string) =>
  cols.find((x) => x.column === c);

/** Sums by column over several runs' column lists. */
function sums(lists: { column: string; total: string }[][]) {
  const out = new Map<string, bigint>();
  for (const cols of lists)
    for (const c of cols)
      out.set(c.column, (out.get(c.column) ?? 0n) + cents(c.total));
  return out;
}

/** The boxes from column sums: wages from bases, taxes from `withheld`. */
function boxesOf(
  col: (c: string) => bigint,
  withheld: {
    fit: bigint;
    ss: bigint;
    med: bigint;
    state: (st: string) => bigint;
    local: (code: string) => bigint;
  },
  states: string[],
  localities: string[]
): W2Boxes {
  return {
    '1': toAmount(col('fit_wages')),
    '2': toAmount(withheld.fit),
    '3': toAmount(col('ss_wages')),
    '4': toAmount(withheld.ss),
    '5': toAmount(col('medicare_wages')),
    '6': toAmount(withheld.med),
    '7': toAmount(col('ss_tips')),
    // A state or locality with no wages and no tax has no row: a mapping
    // with several gives every run each one's columns (core r105 item 0).
    states: states
      .filter((st) => col(`state_wages_${st}`) || withheld.state(st))
      .map((st) => ({
        state: st,
        '16': toAmount(col(`state_wages_${st}`)),
        '17': toAmount(withheld.state(st)),
      })),
    localities: localities
      .filter((k) => col(`local_wages_${k}`) || withheld.local(k))
      .map((k) => ({
        locality: k,
        '18': toAmount(col(`local_wages_${k}`)),
        '19': toAmount(withheld.local(k)),
      })),
  };
}

const tie = (
  name: string,
  expected: bigint,
  actual: bigint,
  tol: bigint,
  note: string
): Tie => {
  const d = actual - expected;
  return {
    tie: name,
    ok: (d < 0n ? -d : d) <= tol,
    expected: toAmount(expected),
    actual: toAmount(actual),
    difference: toAmount(d),
    note,
  };
};

/**
 * The W-3 totals (and the W-2s by code when kept) for calendar `year`, by
 * pay date. Refused for a year the rates table doesn't hold
 * (PayrollYearError), and outside the US.
 */
export async function usW2Totals(
  fyo: Fyo,
  q: { year: number }
): Promise<W2TotalsPreview> {
  const y = usPayrollYear(q.year);
  const from = `${q.year}-01-01`;
  const to = `${q.year}-12-31`;
  const l = await readPayrollLedger(fyo);
  const a = l.accounts;
  const n = payrollNotes();
  const runs: PayrollRunRecord[] = [...l.runsByEntry.values()]
    .filter((r) => r.payDate >= from && r.payDate <= to)
    .sort((x, z) => (x.payDate + x.name).localeCompare(z.payDate + z.name));

  // The ledger's withheld taxes in the year, by pay date.
  const owed = (acc: string | null | undefined) => {
    if (!acc) return 0n;
    return voucherEvents(l, [acc])
      .liabilities.filter((e) => e.date >= from && e.date <= to)
      .reduce((s, e) => s + e.amount, 0n);
  };
  const states = [
    ...new Set([
      ...Object.keys(a.stateWithheld),
      ...runs.flatMap((r) =>
        r.columns
          .map((c) => /^state_wages_([A-Z]{2})$/.exec(c.column)?.[1])
          .filter((s): s is string => Boolean(s))
      ),
    ]),
  ].sort();
  const localities = [
    ...new Set([
      ...Object.keys(a.localWithheld),
      ...runs.flatMap((r) =>
        r.columns
          .map((c) => /^local_wages_([A-Za-z0-9]+)$/.exec(c.column)?.[1])
          .filter((s): s is string => Boolean(s))
      ),
    ]),
  ].sort();

  const total = sums(runs.map((r) => r.columns));
  const col = (c: string) => total.get(c) ?? 0n;
  const fit = owed(a.fitWithheld);
  const ss = owed(a.ssEmployee);
  const med = owed(a.medicareEmployee);
  const w3Boxes = boxesOf(
    col,
    {
      fit,
      ss,
      med,
      state: (st) => owed(a.stateWithheld[st]),
      local: (k) => owed(a.localWithheld[k]),
    },
    states,
    localities
  );

  // The W-2s by code, only from runs that kept employee totals.
  const kept = runs.filter((r) => r.employeeTotals);
  let employees: W2Employee[] | null = null;
  const ties: Tie[] = [];
  if (kept.length) {
    const byCode = new Map<string, { column: string; total: string }[][]>();
    for (const r of kept)
      for (const [code, cols] of Object.entries(
        r.employeeTotals as EmployeeTotals
      ))
        byCode.set(code, [
          ...(byCode.get(code) ?? []),
          Object.entries(cols).map(([column, t]) => ({ column, total: t })),
        ]);
    employees = [...byCode.entries()]
      .sort(([x], [z]) => x.localeCompare(z))
      .map(([code, lists]) => {
        const m = sums(lists);
        const c = (k: string) => m.get(k) ?? 0n;
        const boxes = boxesOf(
          c,
          {
            fit: c('fit_withheld'),
            ss: c('ss_employee'),
            med: c('medicare_employee'),
            state: (st) => c(`state_withheld_${st}`),
            local: (k) => c(`local_withheld_${k}`),
          },
          states,
          localities
        );
        const checks: W2Employee['checks'] = [];
        const ssBase = cents(y.socialSecurityWageBase);
        checks.push({
          check: 'ss_wage_base',
          ok: c('ss_wages') + c('ss_tips') <= ssBase,
          note: `Social Security wages and tips at most the ${q.year} wage base, $${y.socialSecurityWageBase}`,
        });
        const futaBase = cents(y.futaWageBase);
        checks.push({
          check: 'futa_wage_base',
          ok: c('futa_wages') <= futaBase,
          note: `FUTA wages at most $${y.futaWageBase}`,
        });
        const over = c('medicare_wages') - cents(y.additionalMedicareThreshold);
        const addl = over > 0n ? over : 0n;
        checks.push({
          check: 'addl_medicare_wages',
          ok: c('addl_medicare_wages') === addl,
          note: `Additional Medicare wages are Medicare wages over $${
            y.additionalMedicareThreshold
          } (${toAmount(addl)} here)`,
        });
        return { code, boxes, checks };
      });

    // The W-2s add up to the W-3, where every run kept its codes.
    const sum = (k: '1' | '2' | '3' | '4' | '5' | '6' | '7') =>
      employees!.reduce((s, e) => s + cents(e.boxes[k]), 0n);
    for (const k of ['1', '2', '3', '4', '5', '6', '7'] as const)
      ties.push(
        tie(
          `w2_box_${k}`,
          cents(w3Boxes[k]),
          sum(k),
          0n,
          `The W-2s' box ${k} added up, against the W-3's.`
        )
      );
    if (kept.length < runs.length)
      n.add(
        'w2_runs_without_totals',
        {
          kept: kept.length,
          total: runs.length,
          without: runs.filter((r) => !r.employeeTotals).map((r) => r.name),
        },
        `Only ${kept.length} of the year's ${
          runs.length
        } runs kept employee totals (${runs
          .filter((r) => !r.employeeTotals)
          .map((r) => r.name)
          .join(
            ', '
          )} didn't: they were imported before the company chose it, or by a mapping without it), so the W-2s don't add up to the W-3.`
      );
  } else
    n.add(
      'w2_no_employee_totals',
      {},
      "No W-2 per employee: the company keeps no employee totals (it chooses that on its payroll mapping, keepEmployeeTotals; the codes stay anonymous). The W-3's totals come from the runs and the ledger; the W-2s themselves are the provider's."
    );

  // The four quarters' 941s.
  const q941: Form941Preview[] = [];
  for (const quarter of [1, 2, 3, 4])
    q941.push(await usForm941Preview(fyo, { year: q.year, quarter }));
  const sumLine = (k: string) =>
    q941.reduce((s, f) => s + cents(String(f.lines[k] ?? '0')), 0n);
  const employeesPaid = runs.reduce((s, r) => s + BigInt(r.employees), 0n);
  ties.unshift(
    tie(
      'box_1',
      sumLine('2'),
      cents(w3Boxes['1']),
      0n,
      "Box 1 against the four 941s' line 2."
    ),
    tie(
      'box_2',
      sumLine('3'),
      cents(w3Boxes['2']),
      0n,
      "Box 2 against the four 941s' line 3."
    ),
    tie(
      'box_3',
      sumLine('5a_1'),
      cents(w3Boxes['3']),
      0n,
      "Box 3 against the four 941s' line 5a, column 1."
    ),
    tie(
      'box_5',
      sumLine('5c_1'),
      cents(w3Boxes['5']),
      0n,
      "Box 5 against the four 941s' line 5c, column 1."
    ),
    tie(
      'box_7',
      sumLine('5b_1'),
      cents(w3Boxes['7']),
      0n,
      "Box 7 against the four 941s' line 5b, column 1."
    ),
    tie(
      'box_4',
      (sumLine('5a_2') + sumLine('5b_2')) / 2n,
      cents(w3Boxes['4']),
      employeesPaid,
      `Box 4 against half the four 941s' lines 5a and 5b, column 2, within a cent per employee per run (${toAmount(
        employeesPaid
      )}); line 7's fractions of cents explain less.`
    ),
    tie(
      'box_6',
      sumLine('5c_2') / 2n + sumLine('5d_2'),
      cents(w3Boxes['6']),
      employeesPaid,
      `Box 6 against half the four 941s' line 5c, column 2, plus line 5d, within a cent per employee per run (${toAmount(
        employeesPaid
      )}).`
    )
  );
  const runFit = runs.reduce((s, r) => {
    const c = columnOf(r.columns, 'fit_withheld');
    return s + (c ? cents(c.total) : 0n);
  }, 0n);
  ties.push(
    tie(
      'box_2_runs',
      runFit,
      fit,
      0n,
      "Box 2 (the ledger) against the runs' fit_withheld columns: a difference is a posting outside the runs."
    )
  );
  n.add(
    'w2_boxes_8_14',
    {},
    "Boxes 8 to 14 (allocated tips, dependent care, nonqualified plans, box 12 codes, box 13, box 14) need each employee's benefits, which the runs don't hold: they're the provider's."
  );
  if (kept.length === 0)
    n.add(
      'w2_box_c_null',
      {},
      "The W-3's box c (how many W-2s) needs employee totals, so it's null."
    );

  return {
    preview: true,
    words: `${PREVIEW_WORDS} W-2 and W-3 totals for ${q.year}.`,
    year: q.year,
    from,
    to,
    runs: runs.map((r) => r.name),
    w3: { ...w3Boxes, c: employees ? employees.length : null },
    employees,
    ties,
    notes: n.notes,
    noteCodes: n.noteCodes,
  };
}
