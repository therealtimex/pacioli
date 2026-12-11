/**
 * Pacioli (#103, core r104; plan §6): a **preview** of Form 940 for a
 * calendar year, from the imported runs (`PayrollRun`, their `gross_pay`
 * and `futa_wages`) and the ledger (FUTA Payable: what was owed and what
 * was deposited), with its ties. Nothing is filed: a US preparer reviews
 * it first.
 *
 * Instructions for Form 940 (2026), https://www.irs.gov/instructions/i940
 * (reviewed 2026-12-10):
 * - **Line 3:** total payments to all employees: the runs' `gross_pay`.
 * - **Lines 4 and 5** (exempt payments; payments over $7,000 per
 *   employee, after the exempt ones) need each employee's year, which the
 *   runs don't keep: they're null, and **line 6** is line 3 less line 7.
 * - **Line 7:** total taxable FUTA wages: the runs' `futa_wages` (the
 *   provider stops each employee at $7,000).
 * - **Line 8:** line 7 × 0.6% (6.0% less the 5.4% maximum credit).
 * - **Lines 9 and 10** are 0: Pacioli assumes the wages were subject to
 *   state unemployment tax, paid on time (it doesn't hold the state
 *   returns); the notes say so.
 * - **Line 11 and Schedule A:** each credit-reduction state's FUTA wages ×
 *   its reduction (the year's DOL list, rates.ts). A run's FUTA wages are
 *   its state's when it paid in one state (`suta_<ST>` or
 *   `suta_wages_<ST>` not zero; with none reported, a mapping's only
 *   state); a run that paid in several, or in none named, is listed, not
 *   allocated (core r105 item 0).
 * - **Line 12:** 8 + 9 + 10 + 11. **Line 13:** the deposits that cleared
 *   this year's line 12 (earlier years' first, each by its own form),
 *   whenever made, and what a deposit made by the Q4 due date paid beyond
 *   it. **14** balance due, **15** overpayment.
 * - **Part 5 (16a–16d, 17):** the year's FUTA by quarter of pay date at
 *   0.6%, the credit reduction in the fourth quarter ("the associated
 *   liability should be recorded as being incurred in the fourth
 *   quarter"); required only when line 12 is over $500.
 * - **Deposits:** a quarter's FUTA plus what was carried, if over $500, is
 *   due by the last day of the next month (the fourth quarter's, with the
 *   credit reduction, by January 31), moved to the next business day;
 *   $500 or less is carried to the next quarter.
 *
 * A 501(c)(3) organization owes no FUTA (IRC §3306(c)(8)): on the US
 * nonprofit chart there is no Form 940, and the answer says why.
 */
import type { Fyo } from 'fyo';
import { reportingPack, US_NONPROFIT } from 'models/statements/packWords';
import { companyToday } from 'models/companyTimeZone';
import { US_NONPROFIT_NO_FUTA } from './accounts';
import { RunColumnTotal } from './checks';
import { Tie } from './form941';
import { PREVIEW_WORDS, readPayrollLedger, voucherEvents } from './liabilities';
import { cents, fraction, pct, plus, times, toAmount } from './money';
import { US_PAYROLL_YEARS, usPayrollYear } from './rates';
import { BusinessDays, daysBetween, quarterOf, returnDue } from './schedule';

export interface Form940Quarter {
  quarter: string;
  /** Part 5's line: the quarter's FUTA (the fourth with the credit reduction). */
  liability: string;
  /** Undeposited from earlier quarters, carried in (at most $500 each time). */
  carriedIn: string;
  /** What must be deposited by `due`, or 0 when it's carried. */
  amountDue: string;
  /** The deposit due date, or null when $500 or less is carried. */
  due: string | null;
  /** Deposited against it by `due` (and after, for a late one). */
  paid: string;
  paidOn: string | null;
  status: 'paid' | 'late' | 'short' | 'unpaid' | 'open' | 'carried';
  daysLate: number | null;
  /**
   * core r107 (Product/UX r150 recheck S3): only on a quarter left owing,
   * when a deposit made from January 1 went to an earlier year's FUTA
   * first (paid oldest first) instead of this quarter. `noteCodes` index by
   * index with `notes`: `f940_deposit_to_earlier_year` {amount, date, year}.
   */
  notes?: string[];
  noteCodes?: PayrollNote[];
}

export interface Form940Preview {
  preview: true;
  words: string;
  year: number;
  /** False on the US nonprofit chart: no FUTA, no Form 940. */
  applies: boolean;
  from: string;
  to: string;
  runs: string[];
  lines: Record<string, string | null> | null;
  /** Lines 1a/1b: the state, or several (Schedule A required). */
  states: string[];
  scheduleA: {
    state: string;
    futaWages: string;
    reduction: string;
    amount: string;
  }[];
  /** Runs whose FUTA wages have no one state (none or several named). */
  unallocated: { run: string; futaWages: string; states: string[] }[];
  /** Part 5 is required only when line 12 is over $500. */
  part5Required: boolean;
  quarters: Form940Quarter[];
  ties: Tie[];
  notes: string[];
  /**
   * core r105 item 4: each note as a stable code and its params, index by
   * index with `notes`, so a page words it in its own language (it never
   * shows the English). Amounts are strings, as on the lines.
   */
  noteCodes: PayrollNote[];
}

/** A note as a code and params (core r105 item 4); see `noteCodes`. */
export interface PayrollNote {
  code: string;
  params: Record<string, string | number | string[]>;
}

/** Notes kept two ways: the English, and the code with its params. */
export function payrollNotes() {
  const notes: string[] = [];
  const noteCodes: PayrollNote[] = [];
  return {
    notes,
    noteCodes,
    add(code: string, params: PayrollNote['params'], text: string) {
      notes.push(text);
      noteCodes.push({ code, params });
    },
  };
}

const columnOf = (cols: RunColumnTotal[], c: string) =>
  cols.find((x) => x.column === c);

/**
 * The Form 940 preview for calendar `year` (by pay date); `asOf` (default
 * today) dates the deposits' states. Refused for a year the rates table
 * doesn't hold (PayrollYearError), and outside the US.
 */
export async function usForm940Preview(
  fyo: Fyo,
  q: { year: number; asOf?: string },
  /** The clock, for a pin (core r105 item 3); the company's today from it. */
  now: Date = new Date()
): Promise<Form940Preview> {
  const y = usPayrollYear(q.year);
  const from = `${q.year}-01-01`;
  const to = `${q.year}-12-31`;
  // S4-2 (verifier r67): the company's today (#84), not the machine's.
  const asOf = q.asOf ?? (await companyToday(fyo, now));
  const l = await readPayrollLedger(fyo);
  const words = `${PREVIEW_WORDS} Form 940 for ${q.year}.`;
  const empty = {
    preview: true as const,
    words,
    year: q.year,
    from,
    to,
    states: [],
    scheduleA: [],
    unallocated: [],
    part5Required: false,
    quarters: [],
    ties: [],
  };
  if ((await reportingPack(fyo)) === US_NONPROFIT || !l.accounts.futa)
    return {
      ...empty,
      applies: false,
      runs: [],
      lines: null,
      ...((await reportingPack(fyo)) === US_NONPROFIT
        ? {
            notes: [US_NONPROFIT_NO_FUTA],
            noteCodes: [{ code: 'us_nonprofit_no_futa', params: {} }],
          }
        : {
            notes: [
              "This chart has no FUTA Payable account, so there's no Form 940 to show.",
            ],
            noteCodes: [{ code: 'f940_no_futa_account', params: {} }],
          }),
    };
  const futaAccount = l.accounts.futa;
  const n = payrollNotes();

  const {
    runs,
    l3,
    l6,
    l7,
    l8,
    l11,
    l12,
    lacking,
    byState,
    byQuarter,
    unallocated,
    runFuta,
    scheduleA,
    net,
  } = futaLines(l, y, from, to);
  const states = [...byState.keys()].sort();

  // Part 5: each quarter's FUTA at 0.6%; the credit reduction in Q4.
  const qs = [1, 2, 3, 4].map((n) => `${q.year}-Q${n}`);
  const liability = qs.map((qq, i) => {
    const base = times(byQuarter.get(qq) ?? 0n, net);
    return i === 3 ? base + l11 : base;
  });
  // Line 17 must equal line 12: rounding per quarter goes to Q4, as 16d is
  // "line 17 minus lines 16a–16c".
  liability[3] += l12 - liability.reduce((s, v) => s + v, 0n);
  const part5Required = l12 > cents(y.deposit.futaDepositOver);

  // The ledger: FUTA Payable's liabilities and deposits.
  const { liabilities, deposits } = voucherEvents(l, [futaAccount]);
  const ledgerIn = (a: string, b: string) =>
    liabilities
      .filter((e) => e.date >= a && e.date <= b)
      .reduce((s, e) => s + e.amount, 0n);
  // What earlier years owed, year by year, oldest first: their postings,
  // but for each year the rates table holds, its form's line 12 in their
  // place (verifier r67 R1). A credit reduction the provider didn't
  // accrue, paid late, then clears that year's form and isn't counted
  // again in the next. Each year is floored at 0 on its own (r105 item
  // 2): one year's over-accrual doesn't stand in for another's shortfall.
  const days = new BusinessDays();
  const earlierYears = new Set<number>(
    US_PAYROLL_YEARS.filter((e) => e.year < q.year).map((e) => e.year)
  );
  for (const e of liabilities)
    if (e.date < from) earlierYears.add(Number(e.date.slice(0, 4)));
  const earlier = [...earlierYears]
    .sort((a, b) => a - b)
    .map((yr) => {
      const pf = `${yr}-01-01`;
      const pt = `${yr}-12-31`;
      const posted = ledgerIn(pf, pt);
      const py = US_PAYROLL_YEARS.find((e) => e.year === yr);
      // A rates-table year owes the larger of its form's line 12 and its
      // postings (verifier r68 R1): FUTA journalled outside the runs is
      // owed too, but a credit reduction accrued by journal (as the
      // futa_account tie asks) is already in line 12, so it isn't added.
      const l12y = py ? futaLines(l, py, pf, pt).l12 : posted;
      const owed = l12y > posted ? l12y : posted;
      return {
        year: yr,
        left: owed > 0n ? owed : 0n,
        /** What it owed in all: its form's line 12, or its postings. */
        form: owed > 0n ? owed : 0n,
        /** The form's line 12 above FUTA Payable's postings that year. */
        shortfall: py && owed > posted ? owed - posted : 0n,
        /** Its own FUTA Payable postings not yet paid (paid first). */
        own: posted > 0n ? posted : 0n,
        /**
         * Its Form 940's due date: January 31 next, or the next business
         * day (weekends, and the legal holidays of the rates table's years).
         */
        due: returnDue(`${yr}-Q4`, days),
        /**
         * What was paid it by its due date and isn't named: a deposit
         * before this year's January 1, and one from then as far as it paid
         * its own postings (core r108b, Product/UX r108 S3).
         */
        paid: 0n,
      };
    });
  const owedYear = liabilities.filter((e) => e.date >= from && e.date <= to);
  const ledgerYear = owedYear.reduce((s, e) => s + e.amount, 0n);
  const fromRuns = owedYear
    .filter((e) => e.run)
    .reduce((s, e) => s + e.amount, 0n);
  const outside = owedYear.filter((e) => !e.run);

  // Deposits clear the oldest FUTA first: earlier years, then this one.
  // Line 13 is what cleared this year's form (line 12, not FUTA Payable's
  // postings: verifier r67 R1), whenever made, plus what a deposit made by
  // the fourth quarter's due date paid beyond it (line 15).
  const q4Due = returnDue(`${q.year}-Q4`, days);
  let left = l12;
  let early = 0n;
  let l13 = 0n;
  const applied: { date: string; amount: bigint }[] = [];
  /**
   * What deposits made from January 1 paid earlier years, oldest first, as
   * named (core r108, the lead's rule): a deposit made by an earlier year's
   * Form 940 due date pays that year's own FUTA Payable postings first, and
   * that part is its normal deposit, named nowhere; only what it paid
   * beyond them (a credit reduction the books didn't accrue) is named.
   * One made after the due date is named in full.
   */
  const diverted: { date: string; amount: bigint; year: number }[] = [];
  for (const d of deposits) {
    let amt = d.amount;
    for (const e of earlier) {
      if (amt <= 0n) break;
      const take = amt < e.left ? amt : e.left;
      e.left -= take;
      amt -= take;
      const ownPart = take < e.own ? take : e.own;
      e.own -= ownPart;
      const named = d.ledgerDate <= e.due ? take - ownPart : take;
      // Paid by the due date and not named: before January 1 in full
      // (named shares start then), from January 1 the own part. A deposit
      // before January 1 but after the due date (a year two back) is
      // neither: it isn't counted as paid on time.
      if (d.ledgerDate <= e.due)
        e.paid += d.ledgerDate < from ? take : take - named;
      if (d.ledgerDate >= from && named > 0n)
        diverted.push({ date: d.ledgerDate, amount: named, year: e.year });
    }
    if (amt <= 0n) continue;
    if (d.ledgerDate < from) {
      early += amt;
      continue;
    }
    const toYear = amt < left ? amt : left > 0n ? left : 0n;
    left -= toYear;
    amt -= toYear;
    const beyond = d.ledgerDate <= q4Due ? amt : 0n;
    if (toYear + beyond > 0n) {
      l13 += toYear + beyond;
      applied.push({ date: d.ledgerDate, amount: toYear + beyond });
    }
  }
  // S4-1 (verifier r67): a deposit before January 1 that no earlier
  // year's FUTA took isn't counted, but it is named.
  if (early > 0n)
    n.add(
      'f940_early_deposits',
      { amount: toAmount(early), before: from },
      `Deposits to FUTA Payable of ${toAmount(
        early
      )} made before ${from} cleared no earlier year's FUTA and aren't counted on line 13. If one was an overpayment you applied to this year, add it yourself.`
    );
  const l14 = l12 > l13 ? l12 - l13 : 0n;
  const l15 = l13 > l12 ? l13 - l12 : 0n;
  // The deposits due: a quarter's FUTA plus what was carried, over $500,
  // by the last day of the next month; the deposits applied in date order.
  const over = cents(y.deposit.futaDepositOver);
  const pool = applied.map((a) => ({ ...a }));
  let carried = 0n;
  const quarters: Form940Quarter[] = qs.map((qq, i) => {
    const total = carried + liability[i];
    const carriedIn = carried;
    if (total <= over && i < 3) {
      carried = total;
      return {
        quarter: qq,
        liability: toAmount(liability[i]),
        carriedIn: toAmount(carriedIn),
        amountDue: '0.00',
        due: null,
        paid: '0.00',
        paidOn: null,
        status: 'carried',
        daysLate: null,
      };
    }
    carried = 0n;
    const due = returnDue(qq, days);
    let need = total;
    let paid = 0n;
    let paidOn: string | null = null;
    for (const p of pool) {
      if (need <= 0n) break;
      if (p.amount <= 0n) continue;
      const take = p.amount < need ? p.amount : need;
      p.amount -= take;
      need -= take;
      paid += take;
      paidOn = p.date;
    }
    // A fourth quarter of $500 or less may be paid with the return.
    const withReturn = i === 3 && total <= over;
    const status: Form940Quarter['status'] =
      total === 0n
        ? 'paid'
        : need <= 0n
        ? paidOn && paidOn > due
          ? 'late'
          : 'paid'
        : asOf <= due || withReturn
        ? 'open'
        : paid > 0n
        ? 'short'
        : 'unpaid';
    return {
      quarter: qq,
      liability: toAmount(liability[i]),
      carriedIn: toAmount(carriedIn),
      amountDue: toAmount(total),
      due,
      paid: toAmount(paid),
      paidOn,
      status,
      daysLate:
        status === 'late' && paidOn
          ? daysBetween(due, paidOn)
          : status === 'short' || status === 'unpaid'
          ? daysBetween(due, asOf)
          : null,
    };
  });

  // core r107 item 3 (Product/UX r150 recheck S3): a deposit that went to
  // an earlier year is named on the quarter it would otherwise have paid:
  // the earliest one still owing, as the deposits are applied in order.
  const owing = quarters.map((x) =>
    ['short', 'unpaid', 'open'].includes(x.status)
      ? cents(x.amountDue) - cents(x.paid)
      : 0n
  );
  /** What the quarters' notes name, by the year it went to. */
  const named = new Map<number, bigint>();
  for (const v of diverted) {
    const i = owing.findIndex((o) => o > 0n);
    if (i < 0) break;
    owing[i] -= v.amount;
    named.set(v.year, (named.get(v.year) ?? 0n) + v.amount);
    const qn = payrollNotes();
    const x = quarters[i];
    qn.add(
      'f940_deposit_to_earlier_year',
      { amount: toAmount(v.amount), date: v.date, year: v.year },
      `${toAmount(v.amount)} deposited on ${v.date} went to ${
        v.year
      }'s FUTA first (FUTA is paid oldest first, and ${
        v.year
      }'s was still owed), not to this quarter. If ${
        v.year
      }'s was paid some other way, record that payment against FUTA Payable, dated when it was made.`
    );
    x.notes = [...(x.notes ?? []), ...qn.notes];
    x.noteCodes = [...(x.noteCodes ?? []), ...qn.noteCodes];
  }

  // r105 item 1 (verifier r67b S3): an earlier year whose form is above
  // its postings (a credit reduction not accrued) is owed first, so this
  // year's deposits may have paid it. Named when this year shows a balance
  // due. core r108 (Product/UX r107 S3): with what went to it as the
  // quarters' notes name it (their sum), never "up to" a cap, so the year
  // and its quarters never disagree. core r108b (Product/UX r108 S3): its
  // reason covers the whole amount: the year's whole 940, the credit
  // reduction inside it, and what of it was paid by its due date (left
  // out when nothing was), then what went.
  for (const e of earlier) {
    const took = named.get(e.year) ?? 0n;
    // core r110 (the lead, on core-verify r70 S4-1): what went to that year
    // beyond what this year's quarters owe finds no quarter's note; the
    // year names it, so took + rest is every share that went.
    const rest =
      diverted
        .filter((v) => v.year === e.year)
        .reduce((sum, v) => sum + v.amount, 0n) - took;
    // core r111 (core-verify r72 S4-2): a year whose shares all found no
    // quarter (an older year's took what the quarters owed) is named too,
    // with the rest alone. Reached with two earlier years in the rates
    // table; with one, a balance due leaves a quarter owing for its first.
    if (e.shortfall > 0n && took + rest > 0n && l14 > 0n)
      n.add(
        'f940_earlier_year_first',
        {
          year: e.year,
          form: toAmount(e.form),
          shortfall: toAmount(e.shortfall),
          paid: toAmount(e.paid),
          due: e.due,
          took: toAmount(took),
          rest: toAmount(rest),
        },
        `${e.year}'s Form 940 is ${toAmount(e.form)} (${toAmount(
          e.shortfall
        )} more than FUTA Payable's ${
          e.year
        } postings: a credit reduction the books didn't accrue)${
          e.paid > 0n
            ? `, and ${toAmount(e.paid)} of it was paid by its due date (${
                e.due
              })`
            : ''
        }. FUTA is paid oldest first, so ${
          took === 0n
            ? `${toAmount(rest)} of the deposits made from ${from} went to ${
                e.year
              } beyond what ${
                q.year
              }'s quarters owe, and line 13 here is lower by as much`
            : `${toAmount(took)} of the deposits made from ${from} went to ${
                e.year
              } before this year, ${
                rest > 0n
                  ? `and ${toAmount(rest)} more went to ${e.year} beyond what ${
                      q.year
                    }'s quarters owe; line 13 here is lower by ${toAmount(
                      took + rest
                    )} in all`
                  : 'and line 13 here is lower by as much'
              }`
        }. If ${
          e.year
        }'s was paid outside FUTA Payable, record that payment against FUTA Payable and line 13 here rises by it.`
      );
  }

  // Ties.
  const employees = runs.reduce((s, r) => s + BigInt(r.employees), 0n);
  const tol = employees;
  const ties: Tie[] = [];
  const diff = ledgerYear - l12;
  const shortByReduction = l11 !== 0n && diff === -l11;
  ties.push({
    tie: 'futa_account',
    ok: (diff < 0n ? -diff : diff) <= tol,
    ...(shortByReduction
      ? {
          code: 'f940_futa_short_by_credit_reduction',
          params: { amount: toAmount(l11) },
        }
      : {}),
    expected: toAmount(l12),
    actual: toAmount(ledgerYear),
    difference: toAmount(diff),
    note: shortByReduction
      ? `Line 12 against FUTA Payable's ${
          q.year
        } postings: the books are short by exactly line 11, the credit reduction (${toAmount(
          l11
        )}). The runs accrued FUTA at ${pct(
          net
        )} only; the credit reduction is owed too, with the fourth quarter's deposit.`
      : `Line 12 against FUTA Payable's ${
          q.year
        } postings (by pay date), within a cent per employee per run (${toAmount(
          tol
        )}); more is listed.`,
  });
  ties.push({
    tie: 'futa_runs',
    ok: fromRuns === runFuta,
    expected: toAmount(runFuta),
    actual: toAmount(fromRuns),
    difference: toAmount(fromRuns - runFuta),
    note: "The runs' entries on FUTA Payable against the runs' futa columns.",
  });
  ties.push({
    tie: 'outside_runs',
    ok: !outside.length,
    expected: '0.00',
    actual: toAmount(outside.reduce((s, e) => s + e.amount, 0n)),
    difference: null,
    note: outside.length
      ? `Posted to FUTA Payable outside an imported run, so their wages aren't on line 7: ${outside
          .map((e) => `${e.voucher} (${e.date}, ${toAmount(e.amount)})`)
          .join(', ')}.`
      : 'Every posting to FUTA Payable is an imported run.',
  });
  ties.push({
    tie: 'bases',
    ok: !lacking.length,
    expected: null,
    actual: null,
    difference: null,
    note: lacking.length
      ? `Without these, lines 3 and 7 leave the runs out: ${lacking.join(
          ', '
        )}.`
      : 'Every run has gross_pay and futa_wages.',
  });
  ties.push({
    tie: 'states',
    ok: !unallocated.length,
    expected: null,
    actual: null,
    difference: null,
    note: unallocated.length
      ? `Schedule A needs each state's FUTA wages; these runs paid in ${unallocated
          .map(
            (u) =>
              `${u.run}: ${
                u.states.length ? u.states.join(', ') : 'no state named'
              }`
          )
          .join('; ')}, so their FUTA wages (${toAmount(
          unallocated.reduce((s, u) => s + cents(u.futaWages), 0n)
        )}) aren't given a state, and line 11 leaves them out. Import such a run as one run per state, or give your preparer each state's FUTA wages for Schedule A.`
      : "Every run's FUTA wages are one state's.",
    // core r105 item 4: the runs and their wages, for the page's words.
    ...(unallocated.length
      ? {
          code: 'f940_runs_unallocated',
          params: {
            runs: unallocated.map((u) => u.run),
            futaWages: toAmount(
              unallocated.reduce((s, u) => s + cents(u.futaWages), 0n)
            ),
          },
        }
      : {}),
  });

  n.add(
    'f940_lines_4_5',
    {},
    "Lines 4 and 5 need each employee's year (exempt payments, and what passed $7,000), which the runs don't keep: line 6 is line 3 less line 7, the provider's FUTA wages."
  );
  n.add(
    'f940_lines_9_10',
    {},
    'Lines 9 and 10 are 0: Pacioli assumes every FUTA wage was subject to state unemployment tax and the state tax was paid on time; it holds no state returns. The preparer confirms it.'
  );
  if (scheduleA.length)
    n.add(
      'f940_credit_reduction',
      {
        year: q.year,
        states: scheduleA.map((a) => a.state),
        reductions: scheduleA.map((a) => a.reduction),
      },
      `Credit reduction (Schedule A): ${scheduleA
        .map((a) => `${a.state} ${pct(a.reduction)}`)
        .join(', ')} in ${
        q.year
      }, from the Department of Labor's list. It's owed with the fourth quarter's deposit and counted in Part 5's fourth quarter.`
    );
  if (!part5Required)
    n.add(
      'f940_part5_blank',
      { over: y.deposit.futaDepositOver },
      `Part 5 is left blank: line 12 is $${y.deposit.futaDepositOver} or less.`
    );
  if (days.unknownYears.size)
    n.add(
      'holidays_unknown',
      { years: [...days.unknownYears].map(String) },
      `${[...days.unknownYears].join(
        ', '
      )}'s legal holidays aren't in Pacioli yet: a due date then is moved past weekends only.`
    );

  return {
    ...empty,
    applies: true,
    runs: runs.map((r) => r.name),
    states,
    scheduleA,
    unallocated,
    part5Required,
    quarters,
    lines: {
      '1a': states.length === 1 ? states[0] : null,
      '1b': states.length > 1 ? 'multi-state' : null,
      '2': scheduleA.length ? 'credit-reduction' : null,
      '3': toAmount(l3),
      '4': null,
      '5': null,
      '6': toAmount(l6),
      '7': toAmount(l7),
      '8': toAmount(l8),
      '9': '0.00',
      '10': '0.00',
      '11': toAmount(l11),
      '12': toAmount(l12),
      '13': toAmount(l13),
      '14': toAmount(l14),
      '15': toAmount(l15),
      '16a': part5Required ? toAmount(liability[0]) : null,
      '16b': part5Required ? toAmount(liability[1]) : null,
      '16c': part5Required ? toAmount(liability[2]) : null,
      '16d': part5Required ? toAmount(liability[3]) : null,
      '17': part5Required ? toAmount(l12) : null,
    },
    ties,
    notes: n.notes,
    noteCodes: n.noteCodes,
  };
}

/**
 * A year's lines 3 to 12 from its runs (by pay date). Also used for the
 * years before the one shown, so a deposit that cleared an earlier year's
 * form isn't counted again (core-verify r67 R1).
 */
function futaLines(
  l: Awaited<ReturnType<typeof readPayrollLedger>>,
  y: ReturnType<typeof usPayrollYear>,
  from: string,
  to: string
) {
  const runs = [...l.runsByEntry.values()]
    .filter((r) => r.payDate >= from && r.payDate <= to)
    .sort((x, z) => (x.payDate + x.name).localeCompare(z.payDate + z.name));

  // Lines 3 and 7, and each run's state.
  const net = plus(fraction(y.futaRate), fraction(y.futaMaxCredit), -1n);
  let l3 = 0n;
  let l7 = 0n;
  const lacking: string[] = [];
  const byState = new Map<string, bigint>();
  const unallocated: Form940Preview['unallocated'] = [];
  const byQuarter = new Map<string, bigint>();
  let runFuta = 0n;
  for (const r of runs) {
    const gross = columnOf(r.columns, 'gross_pay');
    const fw = columnOf(r.columns, 'futa_wages');
    const futa = columnOf(r.columns, 'futa');
    if (gross) l3 += cents(gross.total);
    else lacking.push(`${r.name} (gross_pay)`);
    if (!fw) {
      lacking.push(`${r.name} (futa_wages)`);
      continue;
    }
    const w = cents(fw.total);
    l7 += w;
    if (futa) runFuta += cents(futa.total);
    const qq = quarterOf(r.payDate);
    byQuarter.set(qq, (byQuarter.get(qq) ?? 0n) + w);
    // A run's state is one it paid in: its suta_ST or suta_wages_ST total
    // isn't zero. A mapping with several states gives every run each
    // state's columns (core r105 item 0, Product/UX r150 S2). With none
    // reported, a mapping's only state is still the run's.
    const named = [
      ...new Set(
        r.columns
          .map((c) => /^suta(?:_wages)?_([A-Z]{2})$/.exec(c.column)?.[1])
          .filter((s): s is string => Boolean(s))
      ),
    ];
    const paidIn = named.filter((st) =>
      r.columns.some(
        (c) =>
          (c.column === `suta_${st}` || c.column === `suta_wages_${st}`) &&
          cents(c.total) !== 0n
      )
    );
    const states = paidIn.length ? paidIn : named.length === 1 ? named : [];
    if (states.length === 1)
      byState.set(states[0], (byState.get(states[0]) ?? 0n) + w);
    else if (w !== 0n)
      unallocated.push({ run: r.name, futaWages: toAmount(w), states });
  }
  const l6 = l3 - l7;
  const l8 = times(l7, net);

  // Schedule A and line 11.
  const scheduleA = [...byState.entries()]
    .filter(([st]) => y.futaCreditReductions[st])
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([state, w]) => {
      const reduction = y.futaCreditReductions[state];
      return {
        state,
        futaWages: toAmount(w),
        reduction,
        amount: toAmount(times(w, reduction)),
      };
    });
  const l11 = scheduleA.reduce((s, a) => s + cents(a.amount), 0n);
  const l12 = l8 + l11;
  return {
    net,
    runs,
    l3,
    l6,
    l7,
    l8,
    l11,
    l12,
    lacking,
    byState,
    byQuarter,
    unallocated,
    runFuta,
    scheduleA,
  };
}
