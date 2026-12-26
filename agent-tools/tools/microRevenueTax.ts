/**
 * Task vn12 (issue 116, piece 4): a micro-enterprise's VAT and CIT as a % of
 * revenue, read-only.
 */
import { companyToday } from 'models/companyTimeZone';
import { fieldError } from '../errors';
import { parseQuarter, quarterOf } from '../householdTax';

import { microRevenueTaxRead } from '../microRevenueTaxPage';
import { InferShape, s } from '../spec';
import type { ReadTool } from '../types';

const input = s.object({
  quarter: s.optional(
    s.string({
      max: 7,
      description:
        'A calendar quarter, "2027-Q3". Or give fromDate and toDate.',
    })
  ),
  fromDate: s.optional(s.date('The first day (YYYY-MM-DD).')),
  toDate: s.optional(s.date('The last day (YYYY-MM-DD).')),
});
type Args = InferShape<typeof input.shape>;

export const getMicroRevenueTaxTool: ReadTool = {
  name: 'get_micro_revenue_tax',
  kind: 'read',
  description:
    "#116: a Vietnamese micro-enterprise's VAT and corporate income tax as a % of revenue (Circular 58/2026 tax groups 1, 2 and 3) for a period (`quarter` \"2027-Q3\", or `fromDate`..`toDate`; default: the quarter of the company's today), a PREVIEW: nothing is posted or filed. `spans`: the period cut where the tax group changes, each with `group`, `vatOnRevenue` and `citOnRevenue` (which of the two is on revenue there; ignore the other's amount) and `tax`: `kinds` (goods, services, leasing, agents, production, digital, other) with their business lines, revenue, and each tax's `percent`, `article` and `amount` (null with `noFigure` saying why); `toSort`: revenue with no kind yet (`line` null: the item has no business line; `year`: the year whose kinds it goes by, a return's being its sale's, or its own when the sale's year can have no kinds: before 2026 or not a micro-enterprise then); a row with `spread` { entry, words, documents } is a month of income paid ahead (#319): tell the Human its words, and they ask the accountant; `totals`, with `vatComplete`/`citComplete` false while something is left out: say so. `financialIncome` (account 515) is not in the figure, and `citComplete` is false while there is any: interest is taxed too. Always pass on `notes.citConditions` with a CIT figure: only the owner knows whether last year's revenue was at most 3 billion and that costs and income can't be determined; never say the company may use the method, and never recommend one. Only the owner sorts the lines into kinds (POST /api/approvals/settings microBusinessKinds). Refused for a company that isn't a micro-enterprise (NOT_MICRO).",
  input,
  async run(ctx, args: Args) {
    if (args.quarter) {
      const q = parseQuarter(args.quarter);
      if (!q)
        throw fieldError(
          'quarter',
          `"${args.quarter}" is not a quarter; write it as 2027-Q3.`
        );
      return microRevenueTaxRead(ctx.fyo, q.from, q.to);
    }
    if (args.fromDate || args.toDate) {
      if (!args.fromDate || !args.toDate)
        throw fieldError(
          args.fromDate ? 'toDate' : 'fromDate',
          'Give both fromDate and toDate, or a quarter.'
        );
      return microRevenueTaxRead(ctx.fyo, args.fromDate, args.toDate);
    }
    const q = quarterOf(await companyToday(ctx.fyo));
    return microRevenueTaxRead(ctx.fyo, q.from, q.to);
  },
};
