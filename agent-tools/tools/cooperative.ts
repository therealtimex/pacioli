/**
 * Pacioli (#113 C5, task m113; plan-113 row C5): a Vietnamese cooperative's
 * reads for its agent.
 * - `get_cooperative_charter`: the charter's rules in force and every change
 *   (C1; written by the owner only).
 * - `get_members`: the members register (C1), with each member's capital
 *   held on the day and its share of all capital contributed.
 * - `get_member_business`: business with members against business with
 *   others (C2's mark), in the company's currency.
 * Nothing here writes. A preview until a Vietnamese accountant has
 * reviewed it.
 */
import type { Fyo } from 'fyo';
import { companyToday } from 'models/companyTimeZone';
import {
  COOPERATIVE,
  COOPERATIVE_PREVIEW_NOTE,
  percentWords,
} from 'models/cooperative/cooperative';
import { memberBusiness } from 'models/cooperative/memberTransaction';
import { organizationTypeOn } from 'models/organizationType';
import { ModelNameEnum } from 'models/types';
import type { Money } from 'pesa';
import {
  capitalHeld,
  cooperativeView,
  requireCooperativeOn,
} from '../cooperative';
import { fieldError } from '../errors';
import { companyCurrency } from '../helpers';
import { moneyToString } from '../money';
import { InferShape, s } from '../spec';
import { ReadTool } from '../types';

/**
 * A cooperative on `day`, or a company with charter or member rows (the
 * register stays readable after the type changes); else NOT_A_COOPERATIVE.
 */
export async function requireCooperativeOrRows(
  fyo: Fyo,
  day: string,
  field: string
): Promise<void> {
  if (!fyo.schemaMap[ModelNameEnum.CooperativeCharter])
    return requireCooperativeOn(fyo, day, field);
  if ((await organizationTypeOn(fyo, day)) === COOPERATIVE) return;
  for (const schema of [
    ModelNameEnum.CooperativeCharter,
    ModelNameEnum.CooperativeMember,
  ])
    if (
      (
        (await fyo.db.getAllRaw(schema, {
          fields: ['name'],
          limit: 1,
        })) as unknown[]
      ).length
    )
      return;
  return requireCooperativeOn(fyo, day, field);
}

/** A share of `total` in hundredths of a percent, rounded half up. */
export function shareOf(part: Money, total: Money): number {
  if (total.isZero()) return 0;
  return Math.round((part.float / total.float) * 10000);
}

const asOfInput = s.object({
  asOf: s.optional(
    s.date('The day to read on, YYYY-MM-DD (default: the company’s today).')
  ),
});
type AsOfInput = InferShape<typeof asOfInput.shape>;

const NOT_COOP = `Only for a Vietnamese company that is a cooperative (organization type "${COOPERATIVE}") on the day, or has a charter or members recorded (BUSINESS_RULE_VIOLATION, details.reason NOT_A_COOPERATIVE, otherwise).`;

export const getCooperativeCharter: ReadTool = {
  name: 'get_cooperative_charter',
  kind: 'read',
  description: `Vietnamese cooperatives (#113, preview): the charter's rules (Điều lệ) as the owner recorded them (POST /api/approvals/settings cooperativeCharter; an agent never writes them, and may say what to record). ${NOT_COOP} \`inForce\`: the rules on \`asOf\` (default today), or null: kind (cooperative or union), funds (each with its share of income from members and from others, "20%", whether it is indivisible, and its account), useSharePercent (paid out by use, at least 51%, Law on Cooperatives 2023 Art. 86), externalBasis (income from others by capital or by use), useMeasure (sales to or purchases from members, optionally one item group or account), minInternalPercent (the lowest share of business with members) and decidedBy. \`changes\`: every change in force, latest first, in words; only the first is \`withdrawable\` (by the owner). \`note\`: the preview note.`,
  input: asOfInput,
  async run(ctx, args: AsOfInput) {
    const fyo = ctx.fyo;
    const asOf = args.asOf ?? (await companyToday(fyo));
    await requireCooperativeOrRows(fyo, asOf, 'asOf');
    const view = await cooperativeView(fyo, asOf);
    return {
      asOf,
      inForce: view.charter.inForce,
      changes: view.charter.changes,
      note: COOPERATIVE_PREVIEW_NOTE,
    };
  },
};

export const getMembers: ReadTool = {
  name: 'get_members',
  kind: 'read',
  description: `Vietnamese cooperatives (#113, preview): the members register as the owner recorded it (POST /api/approvals/settings cooperativeMember; admitting a member is the cooperative's decision, never an agent's), with each member's capital. ${NOT_COOP} \`members\`: each member on \`asOf\` (default today): kind (official, associate-capital, associate), kindLabel, since, holdsCapital (official and associate-capital hold capital), capital (members' capital held on \`asOf\`: credit less debit on the members' capital account naming them, reversed entries left out, in the company's currency), capitalPercent (of all capital contributed on \`asOf\`, "12.5%"), capitalNote (an associate without capital who still holds some) and words. \`left\`: members who have left, with their last day and any capital they still hold. \`capitalContributed\`: all members' capital on \`asOf\`. \`changes\`: every change in force, latest first; only each member's latest is \`withdrawable\` (by the owner). \`accounts\`: members' capital and payable to members (made with the first member). \`notes\`: the preview note, and the empty register's note.`,
  input: asOfInput,
  async run(ctx, args: AsOfInput) {
    const fyo = ctx.fyo;
    const asOf = args.asOf ?? (await companyToday(fyo));
    await requireCooperativeOrRows(fyo, asOf, 'asOf');
    const view = await cooperativeView(fyo, asOf);
    const held = await capitalHeld(fyo, asOf);
    const total = [...held.values()].reduce((a, b) => a.add(b), fyo.pesa(0));
    const capitalOf = (party: string) => {
      const h = held.get(party) ?? fyo.pesa(0);
      return {
        capital: moneyToString(h),
        capitalPercent: percentWords(shareOf(h, total)),
      };
    };
    return {
      asOf,
      currency: companyCurrency(fyo),
      members: view.members.members.map((m) => ({
        ...m,
        ...capitalOf(m.party),
      })),
      left: view.members.left.map((l) => ({ ...l, ...capitalOf(l.party) })),
      capitalContributed: moneyToString(total),
      changes: view.members.changes,
      accounts: view.accounts,
      notes: view.notes,
    };
  },
};

const businessInput = s.object({
  fromDate: s.date('The first day, YYYY-MM-DD.'),
  toDate: s.date('The last day, YYYY-MM-DD (inclusive).'),
});
type BusinessInput = InferShape<typeof businessInput.shape>;

export const getMemberBusiness: ReadTool = {
  name: 'get_member_business',
  kind: 'read',
  description: `Vietnamese cooperatives (#113, preview): business with members against business with others, from posted sales and purchase invoices dated \`fromDate\` to \`toDate\` (inclusive) by their mark (memberTransaction; Law on Cooperatives 2023 Art. 4). ${NOT_COOP} \`revenue\` and \`costs\`: internal, external, unmarked (of external: invoices from before the mark, counted as business with others, Art. 85) and total, before tax, in the company's currency (\`currency\`; a foreign-currency invoice at its rate). \`ratioSide\`: the side the charter in force on \`toDate\` measures use by, \`costs\` when it is purchases from members, else \`revenue\`; \`internalRatio\`: that side's internal over its total, in hundredths of a percent (2200 = 22%), null when that side has nothing; \`minInternalRatio\`: the charter's lowest on \`toDate\` (null: none set); \`below\`: that ratio under it (listed, never refused). \`unmarkedInvoices\`: those counted as external for having no mark, each with schemaName, name, party, date and netTotal (before tax, in the company's currency). \`notMembers\`: parties whose invoices are marked with members but who weren't official members on the invoice's date, so counted as external; only the owner corrects the members register. \`words\`: the lines for the owner.`,
  input: businessInput,
  async run(ctx, args: BusinessInput) {
    const fyo = ctx.fyo;
    if (args.fromDate > args.toDate)
      throw fieldError('toDate', `${args.toDate} is before ${args.fromDate}`);
    await requireCooperativeOrRows(fyo, args.toDate, 'toDate');
    return {
      ...(await memberBusiness(fyo, args.fromDate, args.toDate)),
      currency: companyCurrency(fyo),
      note: COOPERATIVE_PREVIEW_NOTE,
    };
  },
};
