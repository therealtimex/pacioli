/**
 * Pacioli (#109 part 2, agent r182, preview): `get_cit_quarters`, Vietnam's
 * provisional corporate income tax by quarter for a year: what each
 * quarter set aside on 3334, what was paid for it and when, against the
 * year's estimate, with the warning when the four quarters fall short of
 * the share the rules require. Read-only; 03/TNDN (the annual
 * finalisation) is not produced.
 *
 * Read in Circular 89/2026/TT-BTC's signed text:
 * - Art. 21.1(a) (p. 42): CIT is paid provisionally by quarter and
 *   finalised yearly; the general case files no quarterly return (Art.
 *   21.4 c.1.1 etc. say "không phải nộp hồ sơ khai thuế quý"), so this is a
 *   payment schedule, not a form;
 * - Art. 21.3 (p. 45): (a) provisional payment follows Art. 24 of Decree
 *   252/2026/NĐ-CP; (b) each quarter's amount from the quarter's results;
 *   (c) what was paid provisionally is set against the year's finalised
 *   tax.
 *
 * Secondary (Decree 252/2026 itself was not read; KPMG, EY and Crowe
 * summaries): Art. 24.3(a), the four quarters' provisional payments must
 * reach 80% of the year's finalised tax; Art. 24.3(b), late-payment
 * interest on the shortfall from the fourth quarter's deadline. Deadline:
 * the last day of the first month of the next quarter. Both are
 * `basis: "secondary"` in the answer.
 *
 * From the ledger, 3334 from 1 January to the fourth quarter's deadline:
 * - set aside: 3334 credited against an expense account (821), by the
 *   entry's quarter; debited against an expense, a reduction;
 * - paid: 3334 debited against bank or cash alone. Payments settle the
 *   oldest amount first (the opening balance, then Q1, Q2 …), so each
 *   quarter shows what was paid by its deadline, late, and not yet;
 * - anything else on 3334 is a difference, named (`ties` false).
 */
import { getAccountByCode } from 'models/baseModels/Account/accountCode';
import { parseUnits, Units, ZERO } from '../decimal';
import { AgentToolError, fieldError } from '../errors';
import { InferShape, s } from '../spec';
import { ReadTool } from '../types';
import { requireVietnam } from './payroll';
import { TAX_RETURN_PREVIEW_NOTE } from './pitReturn';
import {
  accountKinds,
  docRow,
  onlyAgainst,
  owedBefore,
  taxDocs,
  taxMoney as money,
} from './taxLedger';

export const CIT_ACCOUNT = '3334';
/** Secondary: Decree 252/2026/NĐ-CP Art. 24.3(a), from summaries. */
export const CIT_PROVISIONAL_SHARE = { percent: 80, basis: 'secondary' };

export const CIT_QUARTERS_SOURCE = {
  read: 'Circular 89/2026/TT-BTC, the signed text: Art. 21.1(a) p. 42 (provisional by quarter, finalised yearly); Art. 21.3 p. 45 (provisional payment per Art. 24 of Decree 252/2026/NĐ-CP; the quarter’s amount from its results; paid amounts set against the finalisation)',
  secondary:
    'Decree 252/2026/NĐ-CP Art. 24.3(a)/(b), not read: the four quarters must reach 80% of the finalised tax, late-payment interest on the shortfall (KPMG, EY and Crowe summaries, July 2026); the deadline, the last day of the first month of the next quarter (the same summaries)',
};

const cit = s.object({
  year: s.int({
    min: 2026,
    max: 2100,
    description:
      'The tax year (calendar). From 2026, the first year finalised under Circular 89/2026.',
  }),
  annualEstimate: s.string({
    max: 40,
    description:
      'The year’s estimated CIT, in đồng (0 or more): the quarters are measured against it.',
  }),
  annualFinalised: s.optional(
    s.string({
      max: 40,
      description:
        'The year’s CIT as finalised (03/TNDN), once known: the 80% check uses it instead of the estimate.',
    })
  ),
  citAccount: s.optional(
    s.string({ max: 40, description: 'The CIT payable account; default 3334.' })
  ),
});
type CitArgs = InferShape<typeof cit.shape>;

function amountArg(field: string, value: string | undefined): Units | null {
  if (value === undefined) return null;
  const v = parseUnits(value);
  if (v === null || v < ZERO)
    throw fieldError(field, `"${value}" is not an amount of 0 or more`);
  return v;
}

const pad = (n: number) => String(n).padStart(2, '0');
const lastDay = (y: number, m: number) =>
  `${y}-${pad(m)}-${pad(new Date(Date.UTC(y, m, 0)).getUTCDate())}`;

/** Quarter q of year y: its dates and its deadline (secondary). */
function quarter(y: number, q: number) {
  const first = (q - 1) * 3 + 1;
  const dm = q === 4 ? 1 : first + 3;
  return {
    quarter: q,
    fromDate: `${y}-${pad(first)}-01`,
    toDate: lastDay(y, first + 2),
    deadline: lastDay(q === 4 ? y + 1 : y, dm),
  };
}

export const getCitQuartersTool: ReadTool = {
  name: 'get_cit_quarters',
  kind: 'read',
  description:
    'Vietnam (#109, preview): provisional corporate income tax by quarter for a `year` (from 2026), read-only, from 3334. Circular 89/2026 Art. 21: CIT is paid provisionally by quarter (no quarterly return) and finalised yearly. Per quarter: `setAside` (3334 credited against an expense, 821, in the quarter), `paidByDeadline`, `paidLate`, `unpaid` (payments, Dr 3334 against bank or cash, settle the oldest amount first: the opening balance, then Q1 …) and the deadline (basis "secondary"). `year`: the provisional payments made by the fourth quarter’s deadline against `annualEstimate` (and `annualFinalised` when given), with issue CIT_PROVISIONAL_SHORT when they are below 80% of it (Decree 252/2026 Art. 24.3, basis "secondary": interest on the shortfall). `ledger` ties 3334: opening + set aside − paid = closing, naming any other entry (`ties` false, issue LEDGER_DIFFERS). `annualFinalisation`: what 03/TNDN would need from the books (not produced). `preview` in every answer. Vietnamese VND companies only.',
  input: cit,
  async run(ctx, args: CitArgs) {
    const { fyo } = ctx;
    await requireVietnam(fyo);
    const estimate = amountArg('annualEstimate', args.annualEstimate)!;
    const finalised = amountArg('annualFinalised', args.annualFinalised);
    const code = args.citAccount ?? CIT_ACCOUNT;
    const account = await getAccountByCode(fyo, code);
    if (!account)
      throw new AgentToolError(
        'NOT_FOUND',
        `no account ${code} in this company's chart`,
        { field: 'citAccount', preview: TAX_RETURN_PREVIEW_NOTE }
      );
    const y = args.year;
    const qs = [1, 2, 3, 4].map((q) => quarter(y, q));
    const yearFrom = `${y}-01-01`;
    const yearTo = `${y}-12-31`;
    const windowTo = qs[3].deadline;

    const kinds = await accountKinds(fyo);
    const opening = await owedBefore(fyo, account.name, yearFrom);
    const docs = await taxDocs(fyo, account.name, yearFrom, windowTo);

    const setAside = qs.map(() => ZERO);
    const entries: Record<string, unknown>[] = [];
    const payments: {
      date: string;
      amount: Units;
      row: Record<string, unknown>;
    }[] = [];
    const differences: Record<string, unknown>[] = [];
    let closing = opening;
    for (const doc of docs) {
      const inYear = doc.date <= yearTo;
      if (inYear) closing += doc.owed;
      if (inYear && onlyAgainst(doc, kinds.expense) && doc.owed !== ZERO) {
        const qi = Math.floor((Number(doc.date.slice(5, 7)) - 1) / 3);
        setAside[qi] += doc.owed;
        entries.push(
          docRow(doc, {
            quarter: qi + 1,
            kind: doc.owed > ZERO ? 'setAside' : 'reduced',
          })
        );
      } else if (doc.owed < ZERO && onlyAgainst(doc, kinds.money)) {
        const row = docRow(doc, { kind: 'payment' });
        payments.push({ date: doc.date, amount: -doc.owed, row });
      } else if (inYear)
        differences.push(
          docRow(doc, {
            why: `on ${code} but neither a CIT amount set aside or reduced (against an expense) nor a payment (against bank or cash alone)`,
          })
        );
      // After 31 December only payments count (for the fourth quarter);
      // anything else there belongs to the next year.
    }

    // Payments settle the oldest amount first.
    const owed = [
      opening > ZERO ? opening : ZERO,
      ...setAside.map((v) => (v > ZERO ? v : ZERO)),
    ];
    const deadlines = ['', ...qs.map((q) => q.deadline)];
    const byDeadline = owed.map(() => ZERO);
    const late = owed.map(() => ZERO);
    let ahead = ZERO;
    for (const pay of payments) {
      let left = pay.amount;
      const applied: Record<string, string> = {};
      for (let i = 0; i < owed.length && left > ZERO; i++) {
        const open = owed[i] - byDeadline[i] - late[i];
        if (open <= ZERO) continue;
        const take = open < left ? open : left;
        if (i === 0 || pay.date <= deadlines[i]) byDeadline[i] += take;
        else late[i] += take;
        applied[i === 0 ? 'opening' : `Q${i}`] = money(take);
        left -= take;
      }
      if (left > ZERO) {
        ahead += left;
        applied.ahead = money(left);
      }
      pay.row.settles = applied;
    }

    const quarters = qs.map((q, i) => ({
      quarter: `${y}-Q${q.quarter}`,
      fromDate: q.fromDate,
      toDate: q.toDate,
      deadline: q.deadline,
      deadlineBasis: 'secondary',
      setAside: money(setAside[i]),
      paidByDeadline: money(byDeadline[i + 1]),
      paidLate: money(late[i + 1]),
      unpaid: money((owed[i + 1] - byDeadline[i + 1] - late[i + 1]) as Units),
    }));

    // The year against the estimate and the 80% share.
    const paidForYear =
      byDeadline.slice(1).reduce((a, b) => a + b, ZERO) +
      late.slice(1).reduce((a, b) => a + b, ZERO) +
      ahead;
    const base = finalised ?? estimate;
    const required = (base * BigInt(CIT_PROVISIONAL_SHARE.percent)) / 100n;
    const short = required - paidForYear;
    const percentOf = (v: Units) =>
      base === ZERO ? null : Number((v * 10000n) / base) / 100;
    const issues: Record<string, unknown>[] = [];
    if (short > ZERO)
      issues.push({
        code: 'CIT_PROVISIONAL_SHORT',
        basis: 'secondary',
        against: finalised === null ? 'annualEstimate' : 'annualFinalised',
        paid: money(paidForYear),
        required: money(required),
        shortfall: money(short),
        message: `The four quarters' provisional payments, ${money(
          paidForYear
        )} by ${windowTo}, are below 80% of the year's ${
          finalised === null ? 'estimated' : 'finalised'
        } CIT (${money(required)} of ${money(base)}): short by ${money(
          short
        )}. Decree 252/2026/NĐ-CP Art. 24.3(a) requires the four quarters to reach 80% of the finalised tax, and Art. 24.3(b) charges late-payment interest on the shortfall from the fourth quarter's deadline (secondary: from KPMG, EY and Crowe summaries; Circular 89/2026 Art. 21.3(a) refers to that article). ${
          finalised === null
            ? 'Measured against the estimate: the rule is on the finalised tax.'
            : ''
        }`.trim(),
      });
    const ties = differences.length === 0;
    if (!ties)
      issues.push({
        code: 'LEDGER_DIFFERS',
        entries: differences.map((d) => d.name),
        message: `${differences
          .map((d) => `${String(d.name)} (${String(d.date)})`)
          .join(', ')} ${
          differences.length === 1 ? 'is' : 'are'
        } on ${code} but neither a CIT amount set aside (against an expense) nor a payment (against bank or cash alone): the quarters leave ${
          differences.length === 1 ? 'it' : 'them'
        } out.`,
      });
    const totalSetAside = setAside.reduce((a, b) => a + b, ZERO);
    const paidInYear = payments
      .filter((x) => x.date <= yearTo)
      .reduce((a, x) => a + x.amount, ZERO);

    return {
      preview: TAX_RETURN_PREVIEW_NOTE,
      year: y,
      source: CIT_QUARTERS_SOURCE,
      currency: 'VND',
      quarters,
      openingOwed: {
        amount: money(opening),
        paid: money(byDeadline[0]),
        note: 'Owed on 1 January (an earlier year): payments settle it first.',
      },
      yearTotals: {
        annualEstimate: money(estimate),
        annualFinalised: finalised === null ? null : money(finalised),
        setAside: money(totalSetAside),
        setAsidePercentOfEstimate: percentOf(totalSetAside),
        provisionalPaid: money(paidForYear),
        paidBy: windowTo,
        paidAhead: money(ahead),
        provisionalPaidPercent: percentOf(paidForYear),
        requiredShare: {
          ...CIT_PROVISIONAL_SHARE,
          of: finalised === null ? 'annualEstimate' : 'annualFinalised',
          amount: money(required),
          cite: 'Decree 252/2026/NĐ-CP Art. 24.3(a), referred to by Circular 89/2026 Art. 21.3(a)',
        },
        meetsShare: short <= ZERO,
        perQuarter:
          'No fixed share per quarter: each quarter’s amount comes from its results (Circular 89/2026 Art. 21.3(b)).',
      },
      ledger: {
        account: code,
        ties,
        opening: money(opening),
        setAside: money(totalSetAside),
        paidInYear: money(paidInYear),
        closing: money(closing),
        check: 'opening + setAside − paidInYear = closing, when ties',
        entries,
        payments: payments.map((x) => x.row),
        differences,
      },
      annualFinalisation: {
        produced: false,
        form: '03/TNDN, Circular 89/2026 (the form itself not read this round)',
        dossier:
          'Appendix I point 6.2(b), pp. 205–207 (read): 03/TNDN with 03-2/TNDN losses carried forward; 03-3A/3C/3D incentives; 03-4 tax paid abroad; 03-5 real-estate transfers; 03-6 the science and technology fund; 03-8/8A/8B/8C allocation to provinces; 03-9 the provisional payments made; plus the year’s financial statements.',
        fromTheBooks: [
          'the year’s accounting profit before tax (the income statement, B02)',
          'the adjustments to taxable income: non-deductible expenses and exempt income, which the books don’t mark yet',
          '03-2: each earlier year’s loss and what is left of it',
          '03-9: the provisional payments by quarter, with their payment vouchers (this tool’s payments)',
          '03-4, 03-5, 03-8: tax paid abroad, real-estate income apart, and the split by province, where they apply',
        ],
      },
      issues,
      note: `From 3334 in the ledger, 1 January to ${windowTo}. ${TAX_RETURN_PREVIEW_NOTE}`,
    };
  },
};
