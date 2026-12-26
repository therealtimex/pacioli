/** #216: read-only cooperative CIT on revenue preview. */
import { companyToday } from 'models/companyTimeZone';
import { cooperativeRevenueTax } from '../cooperativeRevenueTax';
import { fieldError } from '../errors';
import { parseQuarter, quarterOf } from '../householdTax';
import { InferShape, s } from '../spec';
import type { ReadTool } from '../types';

const input = s.object({
  quarter: s.optional(
    s.string({ max: 7, description: 'A calendar quarter, e.g. 2027-Q3.' })
  ),
  fromDate: s.optional(s.date('First day (YYYY-MM-DD).')),
  toDate: s.optional(s.date('Last day (YYYY-MM-DD).')),
});
type Args = InferShape<typeof input.shape>;
export const getCooperativeRevenueTaxTool: ReadTool = {
  name: 'get_cooperative_revenue_tax',
  kind: 'read',
  description:
    '#216: preview of Decree 320/2025 Art. 12(5) CIT on taxable revenue for a Vietnamese cooperative. Quarter or fromDate..toDate; default current quarter. Four cooperative rates: services including identified interest 5%, education/health/performing arts services 2%, goods 1%, other 2%. Read `choice` for the owner’s year-specific eligibility, classifications, exemptions and saved date; `toSort`, `financialIncomeToSort`, and `totals.incomplete` before using `citSubtotal`. In `toSort`, a row with `spread` { entry, words, documents } is a month of income paid ahead (#319): tell the Human its words, and they ask the accountant. A subtotal is never an amount payable when `totals.complete` is false. The owner alone saves choices in POST /api/approvals/settings cooperativeRevenueChoice. 03/TNDN is a separate profit-method comparison, not another payable amount or the return for this choice. Nothing is filed or posted.',
  input,
  async run(ctx, args: Args) {
    if (args.quarter) {
      const q = parseQuarter(args.quarter);
      if (!q)
        throw fieldError(
          'quarter',
          `"${args.quarter}" is not a quarter; use 2027-Q3.`
        );
      return cooperativeRevenueTax(ctx.fyo, q.from, q.to);
    }
    if (args.fromDate || args.toDate) {
      if (!args.fromDate || !args.toDate)
        throw fieldError(
          args.fromDate ? 'toDate' : 'fromDate',
          'Give both dates or a quarter.'
        );
      return cooperativeRevenueTax(ctx.fyo, args.fromDate, args.toDate);
    }
    const q = quarterOf(await companyToday(ctx.fyo));
    return cooperativeRevenueTax(ctx.fyo, q.from, q.to);
  },
};
