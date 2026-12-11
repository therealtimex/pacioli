/**
 * Pacioli (#100 P1, core r115; plan-100-partnership.md §3 and §5's read):
 * `get_partners`, a US partnership's partners as the owner recorded them
 * (POST /api/approvals/settings partnerShares; an agent never writes them,
 * and may say what to record), with each partner's book balances on
 * Partners' Capital and Partners' Drawings.
 */
import { companyToday } from 'models/companyTimeZone';
import {
  companyCountryCode,
  organizationTypeOn,
} from 'models/organizationType';
import { AgentToolError } from '../errors';
import { partnerBalances, PARTNERSHIP, partnersView } from '../partners';
import { typeWords } from '../shareholding';
import { InferShape, s } from '../spec';
import { ReadTool } from '../types';

export const PARTNERS_NOTE =
  'A preview for a US preparer to check. Pacioli files nothing. The balances are book figures: the K-1’s capital account analysis is on the tax basis (the preparer’s), and the K-1 amounts come with the Form 1065 summary.';

const input = s.object({
  asOf: s.optional(
    s.date('The day to read the partners on (default: the company’s today).')
  ),
});
type Input = InferShape<typeof input.shape>;

export const getPartners: ReadTool = {
  name: 'get_partners',
  kind: 'read',
  description: `United States partnerships and multi-member LLCs (#100, preview): the partners, as the owner recorded them (POST /api/approvals/settings partnerShares; an agent never writes them, and may say what to record). Only for a US company that is a partnership (organization type "${PARTNERSHIP}") on \`asOf\` (default today), or has partners recorded (BUSINESS_RULE_VIOLATION, details.reason PARTNERS_NOT_A_PARTNERSHIP, otherwise). \`partners\`: each partner on \`asOf\`, their type (general, limited or llc-member), \`profitPercent\` and \`lossPercent\` ("60%", "33.34%"; they add up to 100%) and \`since\`. \`left\`: partners who have left, with their last day. \`changes\`: every change in force, latest first, in words, with its \`partners\` (as above) and \`left\` (who it ended, with their last day); only the first is \`withdrawable\` (by the owner). \`balances\`: each partner's book balance on Partners' Capital (credit) and Partners' Drawings (debit) on \`balancesOn\` (\`asOf\`; say the day with them), from the rows that name them. \`notes\`: the shared accounts (one Partners' Capital and one Partners' Drawings, each row naming its partner), guaranteed payments, and how a year with a change is split (by days). ${PARTNERS_NOTE}`,
  input,
  async run(ctx, args: Input) {
    const fyo = ctx.fyo;
    const country = await companyCountryCode(fyo);
    const asOf = args.asOf ?? (await companyToday(fyo));
    const type = await organizationTypeOn(fyo, asOf);
    const view = await partnersView(fyo, asOf);
    if (country !== 'us' || (type !== PARTNERSHIP && !view.changes.length))
      throw new AgentToolError(
        'BUSINESS_RULE_VIOLATION',
        `Partners are kept for a US partnership or multi-member LLC (organization type "${PARTNERSHIP}"); this company ${
          country === 'us'
            ? `is ${typeWords(type)} on ${asOf}`
            : 'is not a US company'
        }. A company is set up as a partnership, or becomes one while nothing is posted in it.`,
        {
          reason: 'PARTNERS_NOT_A_PARTNERSHIP',
          organizationType: type,
          countryCode: country,
          day: asOf,
        }
      );
    return {
      ...view,
      balancesOn: asOf,
      balances: await partnerBalances(fyo, asOf),
      note: PARTNERS_NOTE,
    };
  },
};
