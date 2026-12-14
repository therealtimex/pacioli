/**
 * #112 part 1 (task 112): a Vietnamese household business's threshold and
 * tax status, for agents (read-only). The owner sets the tax status on the
 * approver surface; no agent tool does (agent-tools/household.ts).
 */
import { companyToday } from 'models/companyTimeZone';
import {
  householdThreshold,
  householdTaxStatusOn,
  HOUSEHOLD_TAX_STATUS_WORDS,
  requireHousehold,
} from '../household';
import {
  householdTax,
  inTaxTable,
  parseQuarter,
  quarterOf,
} from '../householdTax';
import { fieldError } from '../errors';
import {
  HOUSEHOLD_TAX_CHECKED,
  HOUSEHOLD_TAX_WORDS,
} from 'regional/vnHouseholdTax';
import { InferShape, s } from '../spec';
import { ReadTool } from '../types';

const asOfInput = s.object({
  asOf: s.optional(
    s.date("The day (YYYY-MM-DD); default: the company's today.")
  ),
});
type AsOfArgs = InferShape<typeof asOfInput.shape>;

export const getHouseholdThresholdTool: ReadTool = {
  name: 'get_household_threshold',
  kind: 'read',
  description:
    "A Vietnamese household business's (organizationType household, #112) revenue for the calendar year to date (`asOf`, default today) against the revenue threshold: `revenueToDate` (the revenue accounts' 511 credits − debits, a return reducing it), `threshold` (in force on the day, with its basis and source: 1 billion đồng, Decree 141/2026 Art. 1(1), from 1 January 2026) and the dated `table` (500 million, Decree 68/2026 as issued, replaced), `remaining`, `percentOfThreshold`, `status`: under; near (from `nearAt`, 80 % of it: Pacioli's own warning, said in `rule`); crossed (`crossedOn`: the first day the cumulative revenue was over it, strictly); overAllYear (last year's revenue, `priorYear`, was over it). `duty`: whether the e-invoice duty applies (crossed or overAllYear), in words (en, vi, pl): coded e-invoices or e-invoices from a connected cash register, the location's code, and registering within 30 days after the tax period in which it passed (Decree 141 Art. 1(2); no date worked out: the tax period is Decree 68/2026's, not read). `months`: revenue and its running total by month. A year the table is not checked for (before 2026, after 2026) is refused; so is a company that is not a household. Read-only preview: no tax amounts here (get_household_tax gives the VAT and PIT preview, #134).",
  input: asOfInput,
  async run(ctx, args: AsOfArgs) {
    return householdThreshold(
      ctx.fyo,
      args.asOf ?? (await companyToday(ctx.fyo))
    );
  },
};

export const getHouseholdTaxStatusTool: ReadTool = {
  name: 'get_household_tax_status',
  kind: 'read',
  description:
    "A Vietnamese household business's tax status (#112) on a day (`asOf`, default today): `status` (notSubject: no VAT or PIT, book S1a-HKD; revenuePercent: VAT and PIT as a % of revenue, S2a-HKD; taxableIncome: VAT as a % of revenue and PIT on taxable income, S2b-HKD, S2c-HKD, S2d-HKD and S2e-HKD; null: not set; a household with other taxes keeps S3a-HKD too, whatever its status), from `effectiveFrom`, with its words and books, and `history`: every row the owner recorded (status, effectiveFrom, approverId, reason, actionId), none overwritten; a change mid-year takes effect from its own date. Only the owner sets it, on the approver surface (POST /api/approvals/settings householdTaxStatus); no agent tool does. #134: `quarter` is the calendar quarter of `asOf`'s VAT and PIT as a % of revenue, a PREVIEW (get_household_tax's answer for that quarter: by sector group, the allowance, notes, the due date); for a day outside the 2026 rate table `quarter` is null with `quarterRefused` (YEAR_NOT_IN_TABLE). Nothing is filed, and Pacioli never prepares personal returns. Refused for a company that is not a household.",
  input: asOfInput,
  async run(ctx, args: AsOfArgs) {
    await requireHousehold(ctx.fyo);
    const asOf = args.asOf ?? (await companyToday(ctx.fyo));
    const { inForce, history } = await householdTaxStatusOn(ctx.fyo, asOf);
    // #134: the quarter's VAT and PIT, a preview; refused outside the table.
    const q = quarterOf(asOf);
    const year = asOf.slice(0, 4);
    return {
      asOf,
      status: inForce?.status ?? null,
      effectiveFrom: inForce?.effectiveFrom ?? null,
      words: inForce ? HOUSEHOLD_TAX_STATUS_WORDS[inForce.status] : null,
      history,
      ...(inTaxTable(q.from, q.to)
        ? { quarter: await householdTax(ctx.fyo, q.from, q.to, 'asOf') }
        : {
            quarter: null,
            quarterRefused: {
              reason: 'YEAR_NOT_IN_TABLE',
              checked: HOUSEHOLD_TAX_CHECKED,
              words: Object.fromEntries(
                Object.entries(HOUSEHOLD_TAX_WORDS.yearNotInTable).map(
                  ([k, v]) => [k, v.replace('{year}', year)]
                )
              ),
            },
          }),
    };
  },
};

const taxInput = s.object({
  quarter: s.optional(
    s.string({
      max: 7,
      description:
        'A calendar quarter, "2026-Q3". Or give fromDate and toDate.',
    })
  ),
  fromDate: s.optional(s.date('The first day (YYYY-MM-DD).')),
  toDate: s.optional(s.date('The last day (YYYY-MM-DD).')),
});
type TaxArgs = InferShape<typeof taxInput.shape>;

export const getHouseholdTaxTool: ReadTool = {
  name: 'get_household_tax',
  kind: 'read',
  description:
    "#134: a Vietnamese household business's VAT and PIT as a % of revenue for a period (`quarter` \"2026-Q3\", or `fromDate`..`toDate` within one year; default: the quarter of the company's today), as a PREVIEW read from Law 48/2024 Art. 12(2), Law 109/2025 Art. 7(3), Circular 69/2025 Appendix I and Decree 68/2026 Art. 3–4 (`reading`): once the year's revenue is over 1 billion đồng VAT is on all of it, PIT on the part above the 1-billion allowance. Worked out cumulatively over the calendar year (the quarter revenue passes 1 billion carries the year's VAT so far). `groups`: per sector group (goods 1 %/0.5 %, services 5 %/2 %, leasing 5 %/5 %, agents VAT unconfirmed/5 %, production 3 %/1.5 %, digital 5 %/5 %, other 2 %/1 %) its business lines, revenue, VAT, PIT, the allowance used, the bases; `unassigned`: business lines with no sector group (no figure; `totals.complete` false); `allowance.chosen`: false when the owner has not chosen a spread (Pacioli's default, highest PIT rate first, Decree 68 Art. 4(3)); `notes` in en/vi/pl; `due` for a quarter (Decree 68 Art. 8(3)(a)). The owner sets the sector groups and spread on the approver surface (POST /api/approvals/settings householdTaxSetup); no agent tool does. Under the taxableIncome status, PIT is null (S2c-HKD's). A year outside the table (only 2026) is refused (YEAR_NOT_IN_TABLE); so is a company that is not a household. Nothing is posted or filed, and Pacioli never prepares personal returns.",
  input: taxInput,
  async run(ctx, args: TaxArgs) {
    if (args.quarter) {
      const q = parseQuarter(args.quarter);
      if (!q)
        throw fieldError(
          'quarter',
          `"${args.quarter}" is not a quarter; write it as 2026-Q3.`
        );
      return householdTax(ctx.fyo, q.from, q.to, 'quarter');
    }
    if (args.fromDate || args.toDate) {
      if (!args.fromDate || !args.toDate)
        throw fieldError(
          args.fromDate ? 'toDate' : 'fromDate',
          'Give both fromDate and toDate, or a quarter.'
        );
      return householdTax(ctx.fyo, args.fromDate, args.toDate);
    }
    const q = quarterOf(await companyToday(ctx.fyo));
    return householdTax(ctx.fyo, q.from, q.to, 'quarter');
  },
};
