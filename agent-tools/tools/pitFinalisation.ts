/**
 * Pacioli (#109 part 4, task 109q, preview): `get_pit_finalisation`, the
 * employer's annual finalisation of personal income tax withheld from
 * wages, Mẫu số 05/QTT-TNCN, with its annex 05-1/BK-QTT-TNCN, from the
 * year's payroll runs (#40), tied to the four quarters and to 3335.
 * Read-only; Pacioli never files or submits it.
 *
 * The form: Circular 89/2026/TT-BTC, Appendix II, read in the signed text:
 * - 05/QTT-TNCN pp. 312–314: [01] a calendar year ("Kỳ tính thuế tại chỉ
 *   tiêu [01] … là theo năm dương lịch", note p. 314); Part I [15]–[36] (the
 *   payer's withholding), Part II [37]–[45] (settling on behalf of the
 *   people who authorise it);
 * - 05-1/BK-QTT-TNCN p. 315: residents taxed on the progressive scale, one
 *   row per person ([06]–[25]) and the totals [26]–[39];
 * - Appendix I point 7.1 (p. 208): 05/QTT-TNCN with 05-1, 05-2 and 05-3;
 * - Art. 100.1 (p. 199): a period before 1 July 2026 keeps the old forms.
 *   The year 2026 ends after it, so 2026 is the first year here; earlier
 *   years are refused.
 *
 * From the runs (passed as get_pit_return takes them, recalculated by
 * #40's rules), per anonymous code over the year: Part I as 05/KK's
 * indicators, the annex's resident rows with their money columns. Not from
 * the books: treaty relief, foreign insurers, exempt income by kind, the
 * deductions for charity and voluntary pension, and all of Part II (it
 * needs each person's authorisation, 08/UQ-QTT-TNCN, and the year's tax
 * recomputed on the annual scale: a follow-up). The non-residents' annex
 * 05-2 and the dependants' annex 05-3 aren't built either.
 */
import { returnDeadline } from '../returnDeadline';
import { parseUnits, Units, ZERO } from '../decimal';
import { AgentToolError, validationError } from '../errors';
import { paidOnSpec, paydaySpec } from '../payroll/paymentDay';
import { InferShape, s } from '../spec';
import { ReadTool } from '../types';
import { requireVietnam } from './payroll';
import {
  collectRuns,
  Person,
  pitLedgerTie,
  pitRunSpec,
  TAX_RETURN_PREVIEW_NOTE,
} from './pitReturn';
import { taxMoney as money } from './taxLedger';

export const PIT_FINALISATION_FIRST_YEAR = 2026;

export const PIT_FINALISATION_SOURCE = {
  form: 'Mẫu số 05/QTT-TNCN and 05-1/BK-QTT-TNCN, Circular 89/2026/TT-BTC (30/06/2026), Appendix II',
  firstYear: PIT_FINALISATION_FIRST_YEAR,
  read: 'the signed text: 05/QTT-TNCN pp. 312–314 ([01] a calendar year, [15]–[45], notes); 05-1/BK-QTT-TNCN p. 315 ([06]–[39]); Appendix I point 7.1 p. 208 (the dossier: 05/QTT-TNCN, 05-1, 05-2, 05-3); Art. 100.1 p. 199 (periods before 1 July 2026 keep the old forms)',
  secondary:
    '[30]–[32] read as the people withheld from (as 05/KK’s [29]–[31]); the rates are #40’s rule rows, pending review under the 2025 personal income tax law',
};

const u = (x: unknown) => parseUnits(String(x ?? 0)) ?? ZERO;

const input = s.object({
  year: s.int({
    min: 2000,
    max: 2100,
    description:
      'The tax year (calendar: the form’s [01] is "Năm"). From 2026, the first year on Circular 89/2026’s 05/QTT-TNCN; earlier years are refused.',
  }),
  runs: s.array(pitRunSpec, {
    min: 1,
    max: 120,
    description:
      'The payroll runs PAID in the year, each as calculate_vn_payroll takes it (period YYYY-MM; payrollDate, the day of payment, which has to be in the year; region, employees with anonymous codes, `resident` false for a non-resident). Recalculated here; the same code in two runs is the same person.',
  }),
  filedQuarters: s.optional(
    s.array(
      s.object({
        quarter: s.string({ max: 7, description: '"YYYY-Qn" of this year.' }),
        taxWithheld: s.money({
          description:
            'The tax withheld as filed for that quarter: 05/KK-TNCN’s [42] (or the earlier form’s total for a quarter before 2026-Q3), whole đồng.',
        }),
      }),
      {
        max: 4,
        description:
          'The quarters’ returns as filed, to tie the year to them. A quarter left out is shown from the runs alone.',
      }
    )
  ),
  payday: paydaySpec,
  paidOn: paidOnSpec,
  pitAccount: s.optional(
    s.string({
      max: 40,
      description: 'The account the tax withheld is credited to; default 3335.',
    })
  ),
});
type Args = InferShape<typeof input.shape>;

export const getPitFinalisationTool: ReadTool = {
  name: 'get_pit_finalisation',
  kind: 'read',
  description:
    'Vietnam (#109, preview): the employer’s annual finalisation of personal income tax withheld from wages, 05/QTT-TNCN with its annex 05-1/BK-QTT-TNCN (Circular 89/2026/TT-BTC forms), for a calendar `year` from 2026. Read-only, from the year’s payroll `runs` (calculate_vn_payroll inputs, recalculated here; `resident` false for a non-resident) and the ledger. Issue 446: a run belongs to the year in which it was PAID (`payrollDate`), as in get_pit_return, and a person has at most twelve monthly deductions (PIT_TWELVE_DEDUCTIONS; fewer: PIT_FEWER_DEDUCTIONS). `indicators` by the form’s numbers with the Vietnamese label: [15] people paid, [16] residents; [17]=[18]+[19] people withheld from; [21] residents with a family deduction; [22]=[23]+[24] taxable income; [30]=[31]+[32] taxable income of those withheld from (basis "secondary"); [33]=[34]+[35] tax withheld. `notFilled` names what the books don’t tell ([20], [25], [26]–[29], [36], and Part II [37]–[45]: `partII` says what it needs). `annex`: 05-1’s rows for residents by anonymous code (never a name: [07]–[09] are left to the accountant) with [12] taxable income, [15] dependants, [16] family deduction, [18] insurance, [20] assessable income, [21] tax withheld, and the totals by code [26]–[35]. `quarters`: each quarter’s tax from the runs (Q3 on is get_pit_return’s [42]), against `filedQuarters` when given (issue QUARTER_DIFFERS). `ledger` ties each month’s tax to 3335 as get_pit_return does (LEDGER_DIFFERS, PIT_POSTED_LATE, PIT_OTHER_YEAR). `preview` in every answer: a Vietnamese accountant must review it; Pacioli never files or submits. Vietnamese companies: the runs, annual annex and filed-quarter amounts remain VND. On foreign-currency books each nonzero-tax run needs journalEntry; the ledger check uses that entry’s own VND rate and the books currency, refusing all missing rates together and naming changed histories; a year before 2026: BUSINESS_RULE_VIOLATION, details.reason PIT_FINALISATION_FORM_NOT_VERIFIED.',
  input,
  async run(ctx, args: Args) {
    const { fyo } = ctx;
    await requireVietnam(fyo, 'The PIT finalization 05/QTT-TNCN', true);
    const year = args.year;
    if (year < PIT_FINALISATION_FIRST_YEAR)
      throw new AgentToolError(
        'BUSINESS_RULE_VIOLATION',
        `${year} is before 2026: its finalisation uses the forms in force before Circular 89/2026 (Art. 100.1 keeps them for periods before 1 July 2026), which Pacioli has not checked against their text, so it gives no finalisation for it.`,
        {
          field: 'year',
          reason: 'PIT_FINALISATION_FORM_NOT_VERIFIED',
          preview: TAX_RETURN_PREVIEW_NOTE,
        }
      );
    const fromDate = `${year}-01-01`;
    const toDate = `${year}-12-31`;

    const {
      people,
      byMonth,
      issues,
      runs: calculatedRuns,
      told,
      salaries,
    } = await collectRuns(
      fyo,
      args.runs,
      fromDate,
      toDate,
      String(year),
      'year',
      args.pitAccount,
      args.payday
    );
    const filed = new Map<string, Units>();
    for (const [i, q] of (args.filedQuarters ?? []).entries()) {
      const m = /^(\d{4})-Q([1-4])$/.exec(q.quarter);
      if (!m || Number(m[1]) !== year)
        issues.push({
          field: `filedQuarters[${i}].quarter`,
          message: `${q.quarter} is not a quarter of ${year} ("${year}-Qn")`,
        });
      else if (filed.has(q.quarter))
        issues.push({
          field: `filedQuarters[${i}].quarter`,
          message: `${q.quarter} is given twice`,
        });
      else filed.set(q.quarter, u(q.taxWithheld));
    }
    if (issues.length) throw validationError(issues);

    // Part I.
    const all = [...people.values()];
    const res = all.filter((x) => x.resident);
    const non = all.filter((x) => !x.resident);
    const withheld = (xs: Person[]) => xs.filter((x) => x.pit > ZERO);
    const taxed = (xs: Person[]) => xs.filter((x) => x.due > ZERO);
    const total = (
      xs: Person[],
      k: 'taxable' | 'assessable' | 'pit' | 'insurance' | 'familyDeduction'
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
    const v33 = total(all, 'pit');
    const indicators = [
      count('15', 'Tổng số người lao động', all.length),
      count('16', 'Trong đó: Cá nhân cư trú có hợp đồng lao động', res.length),
      count('17', 'Tổng số cá nhân đã khấu trừ thuế', withheld(all).length, {
        formula: '[18]+[19]',
      }),
      count('18', 'Cá nhân cư trú', withheld(res).length),
      count('19', 'Cá nhân không cư trú', withheld(non).length),
      count(
        '21',
        'Tổng số cá nhân giảm trừ gia cảnh',
        res.filter((x) => x.familyDeduction > ZERO).length
      ),
      amount(
        '22',
        'Tổng thu nhập chịu thuế trả cho cá nhân',
        total(all, 'taxable'),
        { formula: '[23]+[24]' }
      ),
      amount('23', 'Cá nhân cư trú', total(res, 'taxable')),
      amount('24', 'Cá nhân không cư trú', total(non, 'taxable')),
      amount(
        '30',
        'Tổng thu nhập chịu thuế trả cho cá nhân thuộc diện phải khấu trừ thuế',
        total(taxed(all), 'taxable'),
        { formula: '[31]+[32]', basis: 'secondary' }
      ),
      amount('31', 'Cá nhân cư trú', total(taxed(res), 'taxable'), {
        basis: 'secondary',
      }),
      amount('32', 'Cá nhân không cư trú', total(taxed(non), 'taxable'), {
        basis: 'secondary',
      }),
      amount('33', 'Tổng số thuế thu nhập cá nhân đã khấu trừ', v33, {
        formula: '[34]+[35]',
      }),
      amount('34', 'Cá nhân cư trú', total(res, 'pit')),
      amount('35', 'Cá nhân không cư trú', total(non, 'pit')),
    ];
    const exemptPay = all.reduce((a, x) => a + x.exempt, ZERO);
    const partII = {
      ids: ['37', '38', '39', '40', '41', '42', '43', '44', '45'],
      why: 'Part II (settling on behalf of the people who authorise it) is not filled: it needs each person’s authorisation (08/UQ-QTT-TNCN, Circular 89/2026 Appendix I point 7.1) and the year’s tax recomputed on the annual scale, whose rule Pacioli has not read; a follow-up.',
    };
    const notFilled = [
      {
        ids: ['20'],
        why: 'People relieved under a double tax treaty: not in the runs; 0.',
      },
      {
        ids: ['25', '36'],
        why: 'Life and other non-compulsory insurance bought from insurers not set up in Vietnam: the runs don’t carry it; 0.',
      },
      {
        ids: ['26', '27', '28', '29'],
        why: `Exempt income by kind (petroleum contracts, science and technology, start-up experts): the runs don’t tell it. Their taxExemptPay (${money(
          exemptPay
        )} this year) is left out of [22]; the accountant says whether any of it is exempt income for [26]–[29].`,
      },
      partII,
    ];

    // The annex 05-1: residents on the progressive scale.
    const residents = [...res].sort((a, b) => a.code.localeCompare(b.code));
    const annex = {
      form: '05-1/BK-QTT-TNCN',
      covers:
        'residents taxed on the progressive scale; non-residents go on 05-2/BK-QTT-TNCN (not built)',
      rows: residents.map((x, i) => ({
        '06': i + 1,
        code: x.code,
        months: [...x.months].sort(),
        '12': money(x.taxable),
        '13': money(ZERO),
        '14': money(ZERO),
        '15': x.dependants,
        '16': money(x.familyDeduction),
        '18': money(x.insurance),
        '20': money(x.assessable),
        '21': money(x.pit),
      })),
      totals: {
        26: money(total(residents, 'taxable')),
        27: money(ZERO),
        28: money(ZERO),
        29: residents.reduce((a, x) => a + x.dependants, 0),
        30: money(total(residents, 'familyDeduction')),
        32: money(total(residents, 'insurance')),
        34: money(total(residents, 'assessable')),
        35: money(total(residents, 'pit')),
      },
      notFilled: [
        {
          ids: ['07', '08', '09'],
          why: 'Name, tax code and ID number: Pacioli keeps an anonymous code only (rule: never a name); the accountant fills them from the payroll records.',
        },
        {
          ids: ['10', '11'],
          why: 'Authorisation to settle on their behalf, and foreigners leaving within the year: not in the runs.',
        },
        {
          ids: ['13', '14', '27', '28'],
          why: 'Taxable income exempt by treaty or under a petroleum contract: not in the runs; 0.',
        },
        {
          ids: ['17', '19', '31', '33'],
          why: 'Deductions for charity and voluntary pension: not in the runs; 0.',
        },
        {
          ids: ['22', '23', '24', '25', '36', '37', '38', '39'],
          why: 'The settlement on behalf of the person: Part II, a follow-up.',
        },
      ],
    };

    // The four quarters.
    const quarters = [1, 2, 3, 4].map((n) => {
      const q = `${year}-Q${n}`;
      let fromRuns = ZERO;
      for (const [m, v] of byMonth)
        if (Math.ceil(Number(m.slice(5, 7)) / 3) === n) fromRuns += v;
      const f = filed.get(q);
      const onNewForm =
        `${year}-${String(n * 3 - 2).padStart(2, '0')}-01` >= '2026-07-01';
      return {
        quarter: q,
        form: onNewForm ? '05/KK-TNCN' : 'before Circular 89/2026 (Art. 100.1)',
        fromRuns: money(fromRuns),
        filed: f === undefined ? null : money(f),
        difference: f === undefined ? null : money(f - fromRuns),
        ties: f === undefined ? null : f === fromRuns,
      };
    });
    const quartersTotal = [...byMonth.values()].reduce((a, b) => a + b, ZERO);

    // The year's tie to 3335.
    const months = new Set(
      Array.from(
        { length: 12 },
        (_, i) => `${year}-${String(i + 1).padStart(2, '0')}`
      )
    );
    const tie = await pitLedgerTie(fyo, {
      pitAccount: args.pitAccount,
      fromDate,
      toDate,
      months,
      byMonth,
      runs: calculatedRuns,
      paidOn: args.paidOn,
      periodLabel: String(year),
      otherCode: 'PIT_OTHER_YEAR',
      otherWord: 'year',
    });
    const out: Record<string, unknown>[] = [...told];
    const differing = quarters.filter((q) => q.ties === false);
    if (differing.length)
      out.push({
        code: 'QUARTER_DIFFERS',
        quarters: differing.map((q) => q.quarter),
        message: `The quarters as filed differ from the runs: ${differing
          .map(
            (q) =>
              `${q.quarter}: filed ${String(q.filed)} against the runs' ${
                q.fromRuns
              }`
          )
          .join(
            '; '
          )}. A supplementary return for the quarter, or the runs, needs a look.`,
      });
    out.push(...tie.issues);

    return {
      preview: TAX_RETURN_PREVIEW_NOTE,
      form: '05/QTT-TNCN',
      source: PIT_FINALISATION_SOURCE,
      year,
      periodLabel: `Năm ${year}`,
      fromDate,
      toDate,
      // issue 109 F: the form and any tax left, the same day.
      deadline: await returnDeadline(ctx.fyo, 'finalisation', toDate),
      currency: 'VND',
      salaries,
      indicators,
      notFilled,
      partII,
      annex,
      quarters,
      quartersTotal: money(quartersTotal),
      ledger: {
        account: tie.code,
        ties: tie.ties,
        withheld: money(tie.ledgerTotal),
        declared33: money(tie.declaredTotal ?? v33),
        ...(tie.currency
          ? { currency: tie.currency, rateSources: tie.rateSources }
          : {}),
        months: tie.months,
        withholdings: tie.withholdings,
        latePostings: tie.latePostings,
        otherYear: tie.otherPeriod,
        differences: tie.differences,
        paymentsLeftOut: tie.payments,
      },
      issues: out,
      note: `From the runs (recalculated by #40's rules; each run's status is preview) and the ledger. ${TAX_RETURN_PREVIEW_NOTE}`,
    };
  },
};
