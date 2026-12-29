/**
 * Pacioli (#109 part 2, agent r182, preview): `get_pit_return`, Vietnam's
 * return of personal income tax withheld from wages, Mẫu số 05/KK-TNCN, for
 * a quarter, from the period's payroll runs (#40), tied to 3335. Read-only;
 * Pacioli never files or submits it.
 *
 * The form: Circular 89/2026/TT-BTC, Appendix II, Mẫu số 05/KK-TNCN, read
 * in the signed text (pp. 307–309: [01]–[45] and the notes). Its period is
 * "[01] Kỳ tính thuế: Quý … năm …": a quarter only. Art. 22.1(a) (p. 49):
 * payers of wages declare the tax withheld by quarter ("khai theo quý"),
 * and Appendix I point 7.1(a.1) (p. 207) lists 05/KK-TNCN under the
 * quarterly dossier. So a month is refused (PIT_RETURN_QUARTERLY_ONLY), and
 * so is a quarter before 2026-Q3 (the earlier forms were not read).
 *
 * The books post payroll per account, never per employee, so the people
 * come from the runs, passed as calculate_vn_payroll takes them and
 * recalculated here (amounts are never taken from the caller). Per person
 * (an anonymous code) over the quarter:
 * - [15] everyone paid; [16] the residents (on a labour contract of three
 *   months or more: the only kind #40 calculates);
 * - [17]=[18]+[19] those with tax withheld, residents and non-residents;
 * - [20]=[21]+[22] taxable income (gross − taxExemptPay);
 * - [29]=[30]+[31] the taxable income of those with tax withheld
 *   (`basis: "secondary"`: the form doesn't define "thuộc diện phải khấu
 *   trừ thuế"; read here as the people whose tax had to be withheld);
 * - [32]=[33]+[34] assessable income (thu nhập tính thuế);
 * - [35] tax to withhold; [42]=[43]+[44] tax withheld (= [35]: the books
 *   record no exempt tax, [36]–[41]; less where a person was paid twice in a
 *   month by runs that each took the deductions, issue 445);
 * - [23], [24]–[28], [36]–[41], [45]: not in the books (`notFilled`).
 *
 * The ledger tie (r183, verifier r137 S3-1: by payroll period, not posting
 * month): each month's tax from the runs against 3335's credits from the
 * withholding entries (3335 credited in an entry on 3341: the payroll
 * entry) of that payroll period. An entry's period is the one its payroll
 * call (create_draft_vn_payroll_entry, import_payroll_run) was given, from
 * the tool-call log; an entry no payroll call made counts in its posting
 * month. One posted after its period is named (`latePostings`); one posted
 * in the quarter for another quarter's period is named and left out
 * (`otherQuarter`).
 * Payments (Dr 3335 against bank or cash alone) are left out and listed;
 * any other entry on 3335 is a difference, named.
 */
import { returnDeadline } from '../returnDeadline';
import type { Fyo } from 'fyo';
import { getAccountByCode } from 'models/baseModels/Account/accountCode';
import { VN_PAYROLL_ACCOUNTS } from 'regional/payroll/vnRules';
import { parseUnits, Units, ZERO } from '../decimal';
import {
  AgentToolError,
  fieldError,
  FieldIssue,
  validationError,
} from '../errors';
import { employeeSpec, runFields } from '../payroll/inputs';
import { olderRulesIssues, runsAsPosted } from '../payroll/olderRules';
import { paidTogetherOf } from '../payroll/paidTogether';
import { calculateVnPayroll } from '../payroll/vnPayroll';
import { InferShape, s } from '../spec';
import { ReadTool } from '../types';
import { booksCurrency } from 'models/regionalModels/vn/vndFigures';
import {
  pitRunsInBooks,
  PitSourceRun,
  changedPitRateMessage,
} from '../payroll/vndPosting';
import { requireVietnam } from './payroll';
import {
  accountKinds,
  docRow,
  onlyAgainst,
  taxDocs,
  TaxDoc,
  taxMoney as money,
} from './taxLedger';
import { VAT_RETURN_PREVIEW_NOTE, vatPeriod } from './taxPeriod';
import { AGENT_TOOL_CALL } from '../store';

/** The tools that draft a payroll entry, with its `period` (#40, #39). */
const PAYROLL_TOOLS = new Set([
  'create_draft_vn_payroll_entry',
  'import_payroll_run',
]);

/**
 * r183 (S3-1): the payroll period (YYYY-MM) a journal entry was drafted
 * for, from the payroll call that drafted it; null when none did.
 */
export async function payrollPeriodOf(
  fyo: Fyo,
  journalEntry: string
): Promise<string | null> {
  const rows = (await fyo.db.getAllRaw(AGENT_TOOL_CALL, {
    fields: ['tool', 'request'],
    filters: { referenceType: 'JournalEntry', referenceName: journalEntry },
  })) as { tool: string; request: unknown }[];
  for (const r of rows) {
    if (!PAYROLL_TOOLS.has(r.tool)) continue;
    let req: unknown = r.request;
    if (typeof req === 'string')
      try {
        req = JSON.parse(req);
      } catch {
        continue;
      }
    const period = (req as { period?: unknown } | null)?.period;
    if (typeof period === 'string' && /^\d{4}-(0[1-9]|1[0-2])$/.test(period))
      return period;
  }
  return null;
}

/** "2026-09-30" plus or minus days. */
const shift = (date: string, days: number) =>
  new Date(Date.parse(`${date}T00:00:00Z`) + days * 86_400_000)
    .toISOString()
    .slice(0, 10);

/** The same sentence as the VAT return's. */
export const TAX_RETURN_PREVIEW_NOTE = VAT_RETURN_PREVIEW_NOTE;

export const PIT_RETURN_FORM_FROM = '2026-07-01';

export const PIT_RETURN_SOURCE = {
  form: 'Mẫu số 05/KK-TNCN, Circular 89/2026/TT-BTC (30/06/2026), Appendix II',
  inForceFrom: PIT_RETURN_FORM_FROM,
  read: 'the signed text: the form pp. 307–309 ([01] a quarter only, [15]–[45], notes); Art. 22.1(a) p. 49 (wages: declared by quarter, finalised yearly); Appendix I point 7.1(a.1) p. 207 (05/KK-TNCN in the quarterly dossier)',
  secondary:
    '[29]–[31] read as the people withheld from; the non-resident rate (20%, Luật Thuế TNCN Art. 25) is #40’s rule row, pending review under the 2025 law',
};

const u = (x: unknown) => parseUnits(String(x ?? 0)) ?? ZERO;

export const pitRunSpec = s.object({
  journalEntry: s.optional(
    s.string({
      max: 140,
      description:
        'The payroll journal entry supplying this run’s VND rate; required for nonzero PIT on books kept outside VND. Give each entry once.',
    })
  ),
  ...runFields,
  employees: s.array(employeeSpec, { min: 1, max: 1000 }),
});

const pitReturnInput = s.object({
  period: s.string({
    max: 7,
    description:
      'The quarter declared, "YYYY-Qn" (the form’s [01] is a quarter only: Circular 89/2026 Art. 22.1(a)). From 2026-Q3.',
  }),
  runs: s.array(pitRunSpec, {
    min: 1,
    max: 36,
    description:
      'The quarter’s payroll runs, each as calculate_vn_payroll takes it (period YYYY-MM inside the quarter, region, employees with anonymous codes, `resident` false for a non-resident). Recalculated here; the same code in two runs is the same person.',
  }),
  pitAccount: s.optional(
    s.string({
      max: 40,
      description: 'The account the tax withheld is credited to; default 3335.',
    })
  ),
});
type PitReturnArgs = InferShape<typeof pitReturnInput.shape>;

export interface Person {
  code: string;
  resident: boolean;
  months: Set<string>;
  taxable: Units;
  assessable: Units;
  exempt: Units;
  /** What was withheld. */
  pit: Units;
  /** Issue 445: what had to be, all pay of a month together. */
  due: Units;
  /** #109q: for the annual annex 05-1/BK-QTT-TNCN. */
  insurance: Units;
  familyDeduction: Units;
  dependants: number;
}

type RunInput = PitReturnArgs['runs'][number];

/**
 * #109q (shared with get_pit_finalisation): the runs recalculated by #40's
 * rules, per anonymous code over the period, and the tax per payroll month.
 * A run outside [fromDate, toDate], a run #40 refuses, or a code that is a
 * resident in one run and not in another is an issue.
 *
 * Issue 438: a run that was posted by an older Pacioli's rules is taken as it
 * was posted, where the ledger proves it (`told`: what the answer says of it).
 */
export async function collectRuns(
  fyo: Fyo,
  inputs: RunInput[],
  fromDate: string,
  toDate: string,
  periodLabel: string,
  form: 'quarter' | 'year',
  pitAccount?: string
): Promise<{
  people: Map<string, Person>;
  byMonth: Map<string, Units>;
  issues: FieldIssue[];
  runs: PitSourceRun[];
  told: Record<string, unknown>[];
}> {
  const issues: FieldIssue[] = [];
  const calculated: PitSourceRun[] = [];
  for (const [i, input] of inputs.entries()) {
    const month = `${input.period}-01`;
    if (
      !/^\d{4}-\d{2}$/.test(input.period) ||
      month < fromDate ||
      month > toDate
    ) {
      issues.push({
        field: `runs[${i}].period`,
        message: `${input.period} is not a month of ${periodLabel}`,
      });
      continue;
    }
    const out = calculateVnPayroll(input);
    if (!out.ok)
      for (const x of out.issues)
        issues.push({ field: `runs[${i}].${x.field}`, message: x.message });
    else
      calculated.push({
        index: i,
        run: out.run,
        journalEntry: input.journalEntry,
      });
  }
  const { runs, told } = await runsAsPosted(fyo, calculated, inputs, {
    pit: pitAccount ?? VN_PAYROLL_ACCOUNTS.pit,
    payable: VN_PAYROLL_ACCOUNTS.payable,
    periodOf: payrollPeriodOf,
  });
  const people = new Map<string, Person>();
  const byMonth = new Map<string, Units>();
  for (const { index, run } of runs) {
    byMonth.set(
      run.period,
      (byMonth.get(run.period) ?? ZERO) + u(run.totals.pit)
    );
    for (const [j, row] of run.rows.entries()) {
      const p0 = people.get(row.code);
      if (p0 && p0.resident !== row.resident) {
        issues.push({
          field: `runs[${index}].employees[${j}].resident`,
          message: `${row.code} is ${
            p0.resident ? 'a resident' : 'a non-resident'
          } in another run of ${periodLabel}; a person is one or the other for the return`,
        });
        continue;
      }
      const person = p0 ?? {
        code: row.code,
        resident: row.resident,
        months: new Set<string>(),
        taxable: ZERO,
        assessable: ZERO,
        exempt: ZERO,
        pit: ZERO,
        due: ZERO,
        insurance: ZERO,
        familyDeduction: ZERO,
        dependants: 0,
      };
      person.months.add(run.period);
      person.taxable += u(row.taxableIncome);
      person.assessable += u(row.assessableIncome);
      person.exempt += u(row.amounts.grossPay) - u(row.taxableIncome);
      person.pit += u(row.amounts.pit);
      person.due += u(row.amounts.pit);
      person.insurance += u(row.employeeInsurance);
      person.familyDeduction += u(row.familyDeduction);
      person.dependants = Math.max(person.dependants, row.dependants);
      people.set(row.code, person);
    }
  }
  // Issue 445: the salary and a bonus, each with the month's deductions.
  const twice = paidTogetherOf(
    runs.map(({ run, index }) => ({
      run,
      payrollDate: inputs[index].payrollDate,
    })),
    form
  );
  for (const x of twice.persons) {
    const person = people.get(x.code)!;
    person.assessable += x.assessable;
    person.familyDeduction += x.familyDeduction;
    person.due += x.tax;
  }
  return {
    people,
    byMonth,
    issues,
    runs,
    told: [...olderRulesIssues(told), ...twice.issues],
  };
}

/**
 * #235 (factored out of pitLedgerTie, unchanged): a payroll credit to a
 * liability (3335 withheld; the tax calendar's insurance on 338x too): the
 * account credited in an entry that posts to 3341 (the payroll entry, where
 * 3341 nets to the net pay, or a separate Dr 3341 / Cr 3335). Its month is
 * the payroll period of the payroll call that drafted the entry, else the
 * posting month. Null when the document isn't one.
 */
export async function payrollCreditOf(
  fyo: Fyo,
  doc: TaxDoc,
  payableName: string | undefined
): Promise<PayrollCredit | null> {
  const on3341 = !!payableName && (doc.other.get(payableName) ?? ZERO) !== ZERO;
  if (!(doc.owed > ZERO && on3341)) return null;
  const posted = doc.date.slice(0, 7);
  const period =
    doc.schemaName === 'JournalEntry'
      ? await payrollPeriodOf(fyo, doc.name)
      : null;
  return {
    month: period ?? posted,
    monthFrom: period ? 'payrollPeriod' : 'postingDate',
    posted,
  };
}

export interface PayrollCredit {
  month: string;
  monthFrom: 'payrollPeriod' | 'postingDate';
  /** The posting month. */
  posted: string;
}

/**
 * #109q (shared with get_pit_finalisation): the payroll periods' tax tied to
 * the withholdings credited to 3335 (see the file's head), over `months`.
 */
export async function pitLedgerTie(
  fyo: Fyo,
  opts: {
    pitAccount?: string;
    fromDate: string;
    toDate: string;
    months: Set<string>;
    byMonth: Map<string, Units>;
    runs?: PitSourceRun[];
    periodLabel: string;
    otherCode: string;
    otherWord: string;
  }
) {
  const code = opts.pitAccount ?? VN_PAYROLL_ACCOUNTS.pit;
  const account = await getAccountByCode(fyo, code);
  if (!account)
    throw fieldError(
      'pitAccount',
      `no account ${code} in this company's chart`,
      'NOT_FOUND'
    );
  const fx =
    booksCurrency(fyo) !== 'VND'
      ? await pitRunsInBooks(
          fyo,
          opts.runs ?? [],
          payrollPeriodOf,
          account.name
        )
      : null;
  const comparedRuns = fx?.byMonth ?? opts.byMonth;
  const payable = await getAccountByCode(fyo, VN_PAYROLL_ACCOUNTS.payable);
  const kinds = await accountKinds(fyo);
  // r183 (S3-1): a quarter's withholdings may be posted after it (a
  // September payroll posted in October), so read around the quarter.
  const docs = await taxDocs(
    fyo,
    account.name,
    shift(opts.fromDate, -92),
    shift(opts.toDate, 183)
  );
  const inPeriod = (d: string) => d >= opts.fromDate && d <= opts.toDate;
  const ledgerByMonth = new Map<string, Units>();
  const withholdings: Record<string, unknown>[] = [];
  const latePostings: Record<string, unknown>[] = [];
  const otherPeriod: Record<string, unknown>[] = [];
  const payments: Record<string, unknown>[] = [];
  const differences: Record<string, unknown>[] = [];
  for (const doc of docs) {
    const w = await payrollCreditOf(fyo, doc, payable?.name);
    if (w) {
      const { month: m, posted } = w;
      const row = docRow(doc, {
        month: m,
        monthFrom: w.monthFrom,
        postedIn: posted,
      });
      if (opts.months.has(m)) {
        ledgerByMonth.set(m, (ledgerByMonth.get(m) ?? ZERO) + doc.owed);
        withholdings.push(row);
        if (posted > m) latePostings.push(row);
      } else if (inPeriod(doc.date)) otherPeriod.push(row);
      continue;
    }
    // Payments and other entries: by posting date, in the quarter.
    if (!inPeriod(doc.date)) continue;
    if (doc.owed < ZERO && onlyAgainst(doc, kinds.money))
      payments.push(docRow(doc, { kind: 'payment' }));
    else {
      // Issue 438: too much was withheld, and it goes back to the employees.
      const isBack =
        doc.owed < ZERO &&
        !!payable &&
        onlyAgainst(doc, new Set([payable.name]));
      differences.push(
        docRow(doc, {
          ...(isBack ? { kind: 'givenBack' } : {}),
          why: isBack
            ? 'takes tax off 3335 to give it back to the employees (3341)'
            : 'on 3335 but neither a withholding (in an entry on 3341) nor a payment (against bank or cash alone)',
        })
      );
    }
  }
  const months = [...new Set([...comparedRuns.keys(), ...ledgerByMonth.keys()])]
    .sort()
    .map((m) => {
      const runsTax = comparedRuns.get(m) ?? ZERO;
      const ledger = ledgerByMonth.get(m) ?? ZERO;
      return {
        month: m,
        fromRuns: money(runsTax),
        ledger: money(ledger),
        difference: money(ledger - runsTax),
        ties: ledger === runsTax,
      };
    });
  const ledgerTotal = [...ledgerByMonth.values()].reduce((a, b) => a + b, ZERO);
  const ties = differences.length === 0 && months.every((m) => m.ties);
  const out: Record<string, unknown>[] = [];
  const drafts =
    fx?.rateSources.filter((d) => d.draft).map((d) => d.referenceName) ?? [];
  if (drafts.length)
    out.push({
      code: 'PIT_PAYROLL_DRAFT',
      entries: drafts,
      message: `${drafts.join(
        ', '
      )} are drafts: the ledger counts them once they are approved and posted.`,
    });
  const changedRates = fx && changedPitRateMessage(fx.rateSources);
  if (changedRates)
    out.push({
      code: 'PIT_RATE_CHANGED',
      entries: fx.rateSources
        .filter((d) => d.history.length > 1)
        .map((d) => d.referenceName),
      message: changedRates,
    });
  const named = (rows: Record<string, unknown>[]) =>
    rows
      .map(
        (d) =>
          `${String(d.name)} (payroll ${String(d.month)}, posted ${String(
            d.date
          )})`
      )
      .join('; ');
  if (latePostings.length)
    out.push({
      code: 'PIT_POSTED_LATE',
      entries: latePostings.map((d) => d.name),
      message: `Counted in their payroll month, though posted later: ${named(
        latePostings
      )}. The return takes the tax in the payroll month; an accountant confirms the month the pay was paid in.`,
    });
  if (otherPeriod.length)
    out.push({
      code: opts.otherCode,
      entries: otherPeriod.map((d) => d.name),
      message: `Posted in ${opts.periodLabel} but for another ${
        opts.otherWord
      }'s payroll, so left out: ${named(otherPeriod)}.`,
    });
  if (!ties)
    out.push({
      code: 'LEDGER_DIFFERS',
      months: months.filter((m) => !m.ties).map((m) => m.month),
      entries: differences.map((d) => d.name),
      message: `The ledger differs from the runs: ${[
        ...months
          .filter((m) => !m.ties)
          .map(
            (m) =>
              `${m.month}: ${code} withheld ${m.ledger} against the runs' ${m.fromRuns}`
          ),
        ...differences.map(
          (d) =>
            `${String(d.name)} (${String(d.date)}) ${
              d.kind === 'givenBack'
                ? `takes tax off ${code} to give it back to the employees: the figures here stay what was withheld, and an accountant settles it with the year’s tax`
                : `is on ${code} but is neither a withholding nor a payment`
            }`
        ),
      ].join('; ')}.`,
    });

  return {
    code,
    ties,
    ledgerTotal,
    ...(fx
      ? {
          currency: booksCurrency(fyo),
          declaredTotal: fx.declaredTotal,
          rateSources: fx.rateSources,
        }
      : {}),
    months,
    withholdings,
    latePostings,
    otherPeriod,
    differences,
    payments,
    issues: out,
  };
}

export const getPitReturnTool: ReadTool = {
  name: 'get_pit_return',
  kind: 'read',
  description:
    'Vietnam (#109, preview): the return of personal income tax withheld from wages, 05/KK-TNCN (Circular 89/2026/TT-BTC form), for a quarter "YYYY-Qn" from 2026-Q3 (the form and Art. 22.1(a) allow a quarter only; a month is refused with details.reason PIT_RETURN_QUARTERLY_ONLY). Read-only, from the quarter’s payroll `runs` (calculate_vn_payroll inputs, recalculated here; `resident` false for a non-resident) and the ledger. `indicators` by the form’s numbers with the Vietnamese label: [15] people paid, [16] residents; [17]=[18]+[19] people withheld from, resident and not; [20]=[21]+[22] taxable income; [29]=[30]+[31] taxable income of those withheld from (basis "secondary"); [32]=[33]+[34] assessable income; [35] tax to withhold; [42]=[43]+[44] tax withheld. `notFilled` names what the books don’t tell ([23], [24]–[28], [36]–[41], [45]). `people`: per anonymous code, resident or not, the months, taxable and assessable income and tax. `ledger` ties each month’s tax to the credits on 3335 from that payroll period’s withholding entries (the period from the payroll call that drafted each entry, else its posting month; one posted late is named in `latePostings`, issue PIT_POSTED_LATE, up to 183 days after the quarter: one posted later than that isn’t read; one posted in the quarter for another quarter’s payroll in `otherQuarter`, left out) (3335 credited in an entry on 3341, as the payroll entry), leaving out payments (bank or cash; listed) and naming any other entry and any month that differs (`ties` false, issue LEDGER_DIFFERS). `preview` in every answer: a Vietnamese accountant must review it; Pacioli never files or submits. Vietnamese companies: payroll runs and form figures are VND. On foreign-currency books, each nonzero-tax run needs journalEntry so the ledger check converts its PIT at that document’s recorded VND rate, in the books currency. Missing rates are refused together (VND_RATE_MISSING); changed rates and their histories are named in ledger.rateSources; a quarter before 2026-Q3: BUSINESS_RULE_VIOLATION, details.reason PIT_RETURN_FORM_NOT_VERIFIED.',
  input: pitReturnInput,
  async run(ctx, args: PitReturnArgs) {
    const { fyo } = ctx;
    await requireVietnam(fyo, 'The PIT return 05/KK-TNCN', true);
    const p = vatPeriod(args.period);
    if (p.kind === 'month')
      throw new AgentToolError(
        'BUSINESS_RULE_VIOLATION',
        `${
          args.period
        } is a month: 05/KK-TNCN declares a quarter ("[01] Kỳ tính thuế: Quý … năm …"), and Circular 89/2026 Art. 22.1(a) has payers of wages declare the tax withheld by quarter. Ask for its quarter, e.g. ${p.fromDate.slice(
          0,
          4
        )}-Q${Math.ceil(Number(p.fromDate.slice(5, 7)) / 3)}.`,
        {
          field: 'period',
          reason: 'PIT_RETURN_QUARTERLY_ONLY',
          preview: TAX_RETURN_PREVIEW_NOTE,
        }
      );
    if (p.fromDate < PIT_RETURN_FORM_FROM)
      throw new AgentToolError(
        'BUSINESS_RULE_VIOLATION',
        `${args.period} is before 2026-Q3: its return uses the forms in force before Circular 89/2026 (Art. 100.1), which Pacioli has not checked against their text, so it gives no return for it.`,
        {
          field: 'period',
          reason: 'PIT_RETURN_FORM_NOT_VERIFIED',
          preview: TAX_RETURN_PREVIEW_NOTE,
        }
      );

    // The runs, recalculated.
    const {
      people,
      byMonth,
      issues,
      runs: calculatedRuns,
      told,
    } = await collectRuns(
      fyo,
      args.runs,
      p.fromDate,
      p.toDate,
      args.period,
      'quarter',
      args.pitAccount
    );
    if (issues.length) throw validationError(issues);

    // The indicators.
    const all = [...people.values()];
    const res = all.filter((x) => x.resident);
    const non = all.filter((x) => !x.resident);
    const withheld = (xs: Person[]) => xs.filter((x) => x.pit > ZERO);
    const taxed = (xs: Person[]) => xs.filter((x) => x.due > ZERO);
    const total = (
      xs: Person[],
      k: 'taxable' | 'assessable' | 'pit' | 'due' | 'exempt'
    ) => xs.reduce((a, x) => a + x[k], ZERO);
    const count = (id: string, label: string, n: number, extra = {}) => ({
      id,
      label,
      unit: 'Người',
      value: n,
      ...extra,
    });
    const amount = (id: string, label: string, v: Units, extra = {}) => ({
      id,
      label,
      unit: 'VNĐ',
      value: money(v),
      ...extra,
    });
    const v35 = total(all, 'due');
    const v42 = total(all, 'pit');
    const indicators = [
      count('15', 'Tổng số người lao động', all.length),
      count('16', 'Trong đó: Cá nhân cư trú có hợp đồng lao động', res.length),
      count('17', 'Tổng số cá nhân đã khấu trừ thuế', withheld(all).length, {
        formula: '[18]+[19]',
      }),
      count('18', 'Cá nhân cư trú', withheld(res).length),
      count('19', 'Cá nhân không cư trú', withheld(non).length),
      amount(
        '20',
        'Tổng thu nhập chịu thuế trả cho cá nhân',
        total(all, 'taxable'),
        {
          formula: '[21]+[22]',
        }
      ),
      amount('21', 'Cá nhân cư trú', total(res, 'taxable')),
      amount('22', 'Cá nhân không cư trú', total(non, 'taxable')),
      amount(
        '29',
        'Tổng thu nhập chịu thuế trả cho cá nhân thuộc diện phải khấu trừ thuế',
        total(taxed(all), 'taxable'),
        { formula: '[30]+[31]', basis: 'secondary' }
      ),
      amount('30', 'Cá nhân cư trú', total(taxed(res), 'taxable'), {
        basis: 'secondary',
      }),
      amount('31', 'Cá nhân không cư trú', total(taxed(non), 'taxable'), {
        basis: 'secondary',
      }),
      amount('32', 'Thu nhập tính thuế', total(all, 'assessable'), {
        formula: '[33]+[34]',
      }),
      amount('33', 'Cá nhân cư trú', total(res, 'assessable')),
      amount('34', 'Cá nhân không cư trú', total(non, 'assessable')),
      amount('35', 'Số thuế thu nhập cá nhân phải khấu trừ trong kỳ', v35),
      amount('42', 'Tổng số thuế thu nhập cá nhân đã khấu trừ', v42, {
        formula: '[43]+[44]',
      }),
      amount('43', 'Cá nhân cư trú', total(res, 'pit')),
      amount('44', 'Cá nhân không cư trú', total(non, 'pit')),
    ];
    const exemptPay = total(all, 'exempt');
    const notFilled = [
      {
        ids: ['23', '45'],
        why: 'Life and other non-compulsory insurance bought from insurers not set up in Vietnam: the runs don’t carry it; 0.',
      },
      {
        ids: ['24', '25', '26', '27', '28'],
        why: `Exempt income by kind: the runs don’t tell it. Their taxExemptPay (${money(
          exemptPay
        )} this quarter) is left out of [20]; the accountant says whether any of it is exempt income for [24]–[28].`,
      },
      {
        ids: ['36', '37', '38', '39', '40', '41'],
        why: 'Tax exempted (high-tech and digital-industry staff, others; note on [38], [40]: Decree 253/2026 Art. 41–42): not in the runs; 0, so [42] = [35], unless too little was withheld (PAYROLL_PAID_TOGETHER).',
      },
    ];

    // The ledger tie: 3335.
    const quarterMonths = new Set(
      [0, 1, 2].map((i) => {
        const m = Number(p.fromDate.slice(5, 7)) + i;
        return `${p.fromDate.slice(0, 4)}-${String(m).padStart(2, '0')}`;
      })
    );
    const tie = await pitLedgerTie(fyo, {
      pitAccount: args.pitAccount,
      fromDate: p.fromDate,
      toDate: p.toDate,
      months: quarterMonths,
      byMonth,
      runs: calculatedRuns,
      periodLabel: args.period,
      otherCode: 'PIT_OTHER_QUARTER',
      otherWord: 'quarter',
    });
    const {
      code,
      ties,
      ledgerTotal,
      months,
      withholdings,
      latePostings,
      differences,
      payments,
    } = tie;
    const otherQuarter = tie.otherPeriod;
    const out = [...told, ...tie.issues];

    return {
      preview: TAX_RETURN_PREVIEW_NOTE,
      form: '05/KK-TNCN',
      source: PIT_RETURN_SOURCE,
      period: args.period,
      declares: 'quarterly',
      periodLabel: p.label,
      fromDate: p.fromDate,
      toDate: p.toDate,
      // issue 109 F: the form and the tax, the same day.
      deadline: await returnDeadline(ctx.fyo, 'quarter', p.toDate),
      currency: 'VND',
      indicators,
      notFilled,
      people: all.map((x) => ({
        code: x.code,
        resident: x.resident,
        months: [...x.months].sort(),
        taxableIncome: money(x.taxable),
        assessableIncome: money(x.assessable),
        taxWithheld: money(x.pit),
      })),
      ledger: {
        account: code,
        ties,
        withheld: money(ledgerTotal),
        declared42: money(tie.declaredTotal ?? v42),
        ...(tie.currency
          ? { currency: tie.currency, rateSources: tie.rateSources }
          : {}),
        months,
        withholdings,
        latePostings,
        otherQuarter,
        differences,
        paymentsLeftOut: payments,
      },
      issues: out,
      note: `From the runs (recalculated by #40's rules; each run's status is preview) and the ledger. ${TAX_RETURN_PREVIEW_NOTE}`,
    };
  },
};
