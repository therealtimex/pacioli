/**
 * #100 P4 (agent r208 part 2; plan-100-partnership.md §7; words
 * team/agent-dev/words-r208-p4.md, Product/UX OK with S3-1..3): a
 * partnership's three drafts, each ONE journal entry naming the partner, as
 * core r115's journal rule requires:
 * - `draft_partner_contribution`: Dr the bank / Cr Partners' Capital;
 * - `draft_partner_distribution`: Dr Partners' Drawings / Cr the bank, with
 *   the `capital` check (listed, never refused);
 * - `draft_guaranteed_payment`: Dr Guaranteed Payments for Services or for
 *   Capital (`kind`) / Cr the bank.
 * Each is refused in words before drafting when its entry couldn't post:
 * not a partnership that day, not a partner (by the day; a guaranteed
 * payment: that day), no partners recorded, or dated in a year whose
 * partnership close is posted (PARTNERS_YEAR_CLOSED: the close moved that
 * year's drawings and result, so nothing more goes into it).
 */
import type { Fyo } from 'fyo';
import { companyToday } from 'models/companyTimeZone';
import { isForeignCurrencyDoc } from 'models/baseModels/Invoice/foreignInvoice';
import {
  beforeClosedYears,
  beforeClosedYearsOn,
  PARTNERS_YEAR_CLOSED,
  partnersClosedYears,
} from 'models/closing/partnersYearClosed';
import { withDbTransaction } from 'models/dbTransaction';
import {
  companyCountryCode,
  organizationTypeOn,
} from 'models/organizationType';
import {
  ensurePartnershipAccounts,
  GUARANTEED_CAPITAL,
  GUARANTEED_SERVICES,
  PartnershipAccountError,
  PARTNERS_CAPITAL,
  PARTNERS_DRAWINGS,
} from 'models/partnership/accounts';
import {
  firstPartnerDay,
  partnerChanges,
  partnerLeftBy,
  partnerShareHistory,
  partnersOn,
} from 'models/partnership/partners';
import { ModelNameEnum } from 'models/types';
import { formatOwnerAmount } from 'regional/forms/us990';
import { formatUnits, parseUnits, Units, ZERO } from '../decimal';
import { AgentToolError, FieldIssue, validationError } from '../errors';
import { resolveAccountRef } from '../imports/accounts';
import {
  GUARANTEED_PAYMENTS_NOTE,
  PARTNER_ACCOUNTS_NOTE,
  partnerBalances,
  PARTNERSHIP,
  partnershipFromOnOrAfter,
} from '../partners';
import { S_CORP, typeWords } from '../shareholding';

import { InferShape, s, writeFields } from '../spec';
import { WriteTool } from '../types';
import { companyDecimals } from './imports';
import { createDraftJournalEntryTool } from './journal';
import { remarkPair } from 'utils/remarks';
import { REMARK_WORDS } from 'utils/remarkWords';

const u = (v: unknown): Units => parseUnits(String(v ?? '0') || '0') ?? ZERO;
const words = (v: Units) => formatOwnerAmount(formatUnits(v, 2));

const fields = {
  ...writeFields,
  party: s.string({
    max: 200,
    description: 'The partner (a party with a recorded share).',
  }),
  amount: s.money({
    description: 'The amount, in the company currency (above 0).',
  }),
  date: s.optional(
    s.date('The day the money moves (default: the company’s today).')
  ),
  bankAccount: s.string({
    max: 200,
    description:
      'The Bank or Cash account the money moves through (a leaf, in the company currency).',
  }),
  userRemark: s.optional(s.string({ max: 500 })),
};
const plainInput = s.object(fields);
const paymentInput = s.object({
  ...fields,
  kind: s.enum(
    ['services', 'capital'] as const,
    'services: for the partner’s work (Schedule K-1 box 4a); capital: for the use of their capital (box 4b).'
  ),
});
type PlainInput = InferShape<typeof plainInput.shape>;
type PaymentInput = InferShape<typeof paymentInput.shape>;

type Which = 'contribution' | 'distribution' | 'guaranteed';
const NOUN: Record<Which, { plural: string; one: string }> = {
  contribution: {
    plural: 'Contributions from partners',
    one: 'a contribution',
  },
  distribution: {
    plural: 'Distributions to partners',
    one: 'a distribution',
  },
  guaranteed: { plural: 'Guaranteed payments', one: 'a guaranteed payment' },
};
const NOTHING = 'Nothing was drafted.';

/** Refuses unless the company is a US partnership on `date`. */
async function requirePartnership(
  fyo: Fyo,
  date: string,
  which: Which
): Promise<void> {
  const country = await companyCountryCode(fyo);
  const type = await organizationTypeOn(fyo, date);
  if (country === 'us' && type === PARTNERSHIP) return;
  const from =
    country === 'us' ? await partnershipFromOnOrAfter(fyo, date) : null;
  const noun = NOUN[which].plural;
  throw new AgentToolError(
    'BUSINESS_RULE_VIOLATION',
    country !== 'us'
      ? `${noun} are a US partnership's, and this company isn't a US company. ${NOTHING}`
      : `${noun} are for a partnership or multi-member LLC; on ${date} this company is ${typeWords(
          type
        )}. ${
          from
            ? `It is a partnership from ${from}: date it on or after then. `
            : type === S_CORP && which === 'distribution'
            ? 'For a shareholder’s distribution, use draft_shareholder_distribution. '
            : ''
        }${NOTHING}`,
    {
      field: 'date',
      reason: 'NOT_A_PARTNERSHIP',
      organizationType: type,
      date,
      partnershipFrom: from,
    }
  );
}

/**
 * The partner as core r115's journal rule reads them, refused before
 * drafting; answers the day they left when they have (a contribution or
 * distribution may name them).
 */
async function requirePartner(
  fyo: Fyo,
  party: string,
  date: string,
  which: Which
): Promise<{ leftOn: string | null }> {
  const changes = partnerChanges(await partnerShareHistory(fyo));
  const now = partnersOn(changes, date);
  const first = firstPartnerDay(changes, party);
  if (!changes.length || (!now && !first))
    throw new AgentToolError(
      'BUSINESS_RULE_VIOLATION',
      `No partners are recorded by ${date}: the owner records them on the Partners page, under Lists, first. ${NOTHING}`,
      { field: 'party', reason: 'PARTNERS_NOT_RECORDED', party, date }
    );
  const leftOn = partnerLeftBy(changes, party, date);
  if (which === 'guaranteed') {
    if (now?.partners.some((p) => p.party === party)) return { leftOn: null };
    const thatDay = now?.partners.map((p) => p.party) ?? [];
    throw new AgentToolError(
      'BUSINESS_RULE_VIOLATION',
      leftOn
        ? `${party} isn't a partner on ${date} (they left on ${leftOn}). A guaranteed payment is to a partner on its date. A payment for ${party}'s interest is a distribution (draft_partner_distribution). ${NOTHING}`
        : `${party} isn't a partner on ${date} (${
            first
              ? `their first day is ${first}`
              : 'no share is recorded for them'
          }). A guaranteed payment is to a partner on its date${
            thatDay.length
              ? `: partners that day are ${thatDay.join(', ')}`
              : ''
          }. ${NOTHING}`,
      {
        field: 'party',
        reason: 'NOT_A_PARTNER_ON_DAY',
        party,
        date,
        leftOn,
        firstDay: first,
      }
    );
  }
  if (first && first <= date) return { leftOn };
  throw new AgentToolError(
    'BUSINESS_RULE_VIOLATION',
    `${party} isn't a partner by ${date} (${
      first ? `their first day is ${first}` : 'no share is recorded for them'
    }). ${
      which === 'contribution' ? 'A contribution' : 'A distribution'
    } names a partner who has joined by its date. ${NOTHING}`,
    { field: 'party', reason: 'NOT_A_PARTNER', party, date, firstDay: first }
  );
}

/**
 * The drafting-stage words for a date in a closed partnership year: core
 * r117's sentence with Product/UX's ending (words-r209). agent r209b
 * (verifier r160 S3-1): two or more closed years say "cancels those
 * closes, the latest first;" (no second "first").
 */
export function closedYearDraftWords(
  label: string,
  date: string,
  closedYears: string[],
  // core r122: the model's answer (beforeClosedYearsOn) from the tools.
  before = beforeClosedYears(date, closedYears)
): string {
  const one = closedYears.length === 1;
  if (before) return beforeClosedYearDraftWords(label, date, closedYears);
  const years = one
    ? closedYears[0]
    : `${closedYears.slice(0, -1).join(', ')} and ${
        closedYears[closedYears.length - 1]
      }`;
  const head = one
    ? `${label} is dated ${date}, in the year to ${years}, which is closed. Its close moved the year's result`
    : `${label} is dated ${date}, and the years to ${years} are closed. Their closes moved each year's result`;
  return `${head} and the partners' drawings into their capital by their shares, and it would change them afterwards, so it can't be drafted. If it belongs to that year, an approver cancels ${
    one ? 'the close first' : 'those closes, the latest first'
  }; then draft it, have it approved, and close ${
    // agent r212 (verifier r163 S4-1; core r121): several years close
    // again the earliest first, as core's words say.
    one ? 'the year again' : 'the years again, the earliest first'
  }. If its date is wrong, draft it with the right date. ${NOTHING}`;
}

/**
 * agent r211 (Product/UX words-r120, core r120): a date before the closed
 * year. A close takes only its year's movement, so the draft would change
 * the capital that year started with; a wrong date is the likely case, so
 * its branch comes first. Core r120 answered Product/UX's case: a year
 * before the books' first can be closed once its partners are recorded,
 * so the "If it's right" branch stays.
 */
function beforeClosedYearDraftWords(
  label: string,
  date: string,
  closedYears: string[]
): string {
  const one = closedYears.length === 1;
  const years = one
    ? closedYears[0]
    : `${closedYears.slice(0, -1).join(', ')} and ${
        closedYears[closedYears.length - 1]
      }`;
  return `${label} is dated ${date}, before the closed ${
    one ? 'year' : 'years'
  } to ${years}, and it would change the partners' capital ${
    one ? 'that year' : 'those years'
  } started with, so it can't be drafted. If its date is wrong, draft it with the right date. If it's right, an approver cancels ${
    one ? 'the close first' : 'those closes, the latest first'
  }; then draft it, have it approved, close the year it falls in, and close ${
    one ? `the year to ${years} again` : 'the years again, the earliest first'
  }. ${NOTHING}`;
}

/**
 * S3-3: nothing is drafted into a year whose partnership close is posted.
 * agent r209 (core r117; Product/UX on words-r209): core's sentence, with
 * the drafting-stage ending Product/UX chose (no entry exists yet, so
 * nothing to approve or ask for again).
 */
async function requireYearOpen(
  fyo: Fyo,
  date: string,
  which: Which,
  party: string
): Promise<void> {
  const closedYears = await partnersClosedYears(fyo, date);
  if (!closedYears.length) return;
  const label =
    which === 'contribution'
      ? `A contribution from ${party}`
      : which === 'distribution'
      ? `A distribution to ${party}`
      : `A guaranteed payment to ${party}`;
  throw new AgentToolError(
    'BUSINESS_RULE_VIOLATION',
    closedYearDraftWords(
      label,
      date,
      closedYears,
      await beforeClosedYearsOn(fyo, date, closedYears)
    ),
    { field: 'date', reason: PARTNERS_YEAR_CLOSED, date, closedYears }
  );
}

/**
 * The first Bank account to suggest. agent r209 (verifier r159 S4, R159d):
 * one in the company currency, so a foreign account refused isn't offered
 * back as the one to use.
 */
async function firstBank(fyo: Fyo): Promise<string | null> {
  const rows = (await fyo.db.getAllRaw(ModelNameEnum.Account, {
    fields: ['name', 'currency'],
    filters: { accountType: 'Bank', isGroup: false, disabled: false },
    orderBy: 'name',
    order: 'asc',
  })) as { name: string; currency?: string | null }[];
  return (
    rows.find((r) => !r.currency || !isForeignCurrencyDoc(fyo, r.currency))
      ?.name ?? null
  );
}

async function bankIssue(
  fyo: Fyo,
  ref: string,
  issues: FieldIssue[]
): Promise<string | null> {
  const res = await resolveAccountRef(fyo, ref);
  if (!res.ok) {
    issues.push({ field: 'bankAccount', message: res.message });
    return null;
  }
  const row = (await fyo.db.get(ModelNameEnum.Account, res.name)) as Record<
    string,
    unknown
  >;
  const example = await firstBank(fyo);
  const use = `Use a Bank or Cash account${
    example ? `, such as ${example}` : ''
  }.`;
  let message: string | null = null;
  if (row.rootType === 'Expense')
    message = `"${
      res.name
    }" is an expense account. A contribution, distribution or guaranteed payment moves money, so it goes through a Bank or Cash account${
      example ? `, such as ${example}` : ''
    }.`;
  else if (
    row.isGroup ||
    row.disabled ||
    !['Bank', 'Cash'].includes(String(row.accountType ?? ''))
  )
    message = `"${res.name}" is not an enabled Bank or Cash account that takes postings. ${use}`;
  else if (row.currency && isForeignCurrencyDoc(fyo, row.currency as string))
    message = `"${res.name}" is in ${String(
      row.currency
    )}; it is drafted in the company currency. ${use}`;
  if (message) {
    issues.push({ field: 'bankAccount', message });
    return null;
  }
  return res.name;
}

export interface CapitalCheck {
  check: 'capital';
  status: 'clear' | 'listed';
  words: string;
  source: string;
  details: {
    party: string;
    date: string;
    capital: string;
    drawings: string;
    before: string;
    after: string;
    beyond: string;
  };
}

/**
 * The partner's book capital before this distribution: their Partners'
 * Capital balance less their Partners' Drawings not yet closed, from posted
 * entries dated on or before `date` (the same day's included, whatever
 * order they were entered in). This year's profit share isn't in it until
 * the close.
 */
export async function capitalCheck(
  fyo: Fyo,
  args: { party: string; amount: Units; date: string }
): Promise<CapitalCheck> {
  const row = (await partnerBalances(fyo, args.date)).find(
    (b) => b.party === args.party
  );
  const capital = u(row?.capital);
  const drawings = u(row?.drawings);
  const before = capital - drawings;
  const after = before - args.amount;
  const beyond = after < ZERO ? -after : ZERO;
  const who = args.party;
  const head = `${who}'s book capital before this one is ${words(before)}${
    drawings !== ZERO
      ? ` (capital ${words(capital)} less drawings not yet closed of ${words(
          drawings
        )})`
      : ''
  }`;
  return {
    check: 'capital',
    status: beyond > ZERO ? 'listed' : 'clear',
    words:
      beyond > ZERO
        ? `${head}; this one, ${words(args.amount)}, goes ${words(
            beyond
          )} beyond it. This year's share of profit is added only at the year's close, so a partner can draw against it. Cash beyond a partner's tax basis is a gain to them (IRC §731(a)): the preparer checks.`
        : `${head}; this one, ${words(args.amount)}, leaves ${words(after)}.`,
    source:
      'IRC §731(a); Form 1065 Schedule K-1 item L (book basis here; the K-1 uses the tax basis).',
    details: {
      party: who,
      date: args.date,
      capital: formatUnits(capital, 2),
      drawings: formatUnits(drawings, 2),
      before: formatUnits(before, 2),
      after: formatUnits(after, 2),
      beyond: formatUnits(beyond, 2),
    },
  };
}

const NO_PROPORTION_NOTE =
  "Partners needn't draw in proportion to their shares: a partnership has no one-class-of-stock rule, so there is no proportion check.";

/** S3-1 (core r115b's words): a partner who has left, paid for their interest. */
const leftWords = (party: string, leftOn: string) =>
  `${party} left on ${leftOn}. A payment to a partner who has left, for their interest, goes on Partners' Capital or Partners' Drawings, naming them; your US preparer treats it under section 736.`;
/** Q3 S4: a contribution from a partner who has left. */
const backWords = (party: string, leftOn: string) =>
  `${party} left on ${leftOn}: this is read as money back to the partnership. If ${party} is rejoining, the owner records their share from that day first.`;

async function draft(
  ctx: Parameters<WriteTool['run']>[0],
  args: PlainInput & { kind?: 'services' | 'capital' },
  call: Parameters<WriteTool['run']>[2],
  which: Which
) {
  const { fyo } = ctx;
  const issues: FieldIssue[] = [];
  const date = args.date ?? (await companyToday(fyo));
  const amount = u(args.amount);
  if (amount <= ZERO)
    issues.push({ field: 'amount', message: 'must be above 0' });
  await requirePartnership(fyo, date, which);
  const party = args.party.trim();
  let leftOn: string | null = null;
  if (!(await fyo.db.exists(ModelNameEnum.Party, party)))
    issues.push({ field: 'party', message: `no party "${party}".` });
  else leftOn = (await requirePartner(fyo, party, date, which)).leftOn;
  await requireYearOpen(fyo, date, which, party);
  const bank = await bankIssue(fyo, args.bankAccount, issues);
  if (issues.length || !bank) throw validationError(issues);

  const d = companyDecimals(fyo);
  const out = await withDbTransaction(fyo, async () => {
    let made: string[];
    try {
      made = (await ensurePartnershipAccounts(fyo))
        .filter((a) => a.created)
        .map((a) => a.name);
    } catch (e) {
      if (!(e instanceof PartnershipAccountError)) throw e;
      throw new AgentToolError('BUSINESS_RULE_VIOLATION', e.message, {
        field: 'party',
        reason: e.code,
        ...(e.account ? { account: e.account } : {}),
      });
    }
    const account =
      which === 'contribution'
        ? PARTNERS_CAPITAL
        : which === 'distribution'
        ? PARTNERS_DRAWINGS
        : args.kind === 'capital'
        ? GUARANTEED_CAPITAL
        : GUARANTEED_SERVICES;
    const money = formatUnits(amount, d);
    // Task en1: with its English copy when the company's language isn't en.
    const remark = remarkPair(fyo, (language) =>
      language !== 'en'
        ? REMARK_WORDS.partner[language](
            which === 'contribution' || which === 'distribution'
              ? which
              : 'guaranteed',
            party,
            args.kind === 'capital' ? 'capital' : 'services'
          )
        : which === 'contribution'
        ? `Partner contribution from ${party}`
        : which === 'distribution'
        ? `Partner distribution to ${party}`
        : `Guaranteed payment (${args.kind}) to ${party}`
    );
    const drafted = await createDraftJournalEntryTool.run(
      ctx,
      {
        idempotencyKey: args.idempotencyKey,
        agentId: args.agentId,
        reason: args.reason,
        date,
        entryType: 'Bank Entry',
        // The agent's own remark is passed through.
        ...(args.userRemark != null ? { userRemark: args.userRemark } : remark),
        lines:
          which === 'contribution'
            ? [
                { account: bank, debit: money },
                { account, credit: money, party },
              ]
            : [
                { account, debit: money, party },
                { account: bank, credit: money },
              ],
      },
      call
    );
    return { drafted, account, made };
  });

  const notes: string[] = [];
  if (leftOn)
    notes.push(
      which === 'contribution'
        ? backWords(party, leftOn)
        : leftWords(party, leftOn)
    );
  if (which === 'distribution') notes.push(NO_PROPORTION_NOTE);
  if (which === 'guaranteed') notes.push(GUARANTEED_PAYMENTS_NOTE);
  notes.push(PARTNER_ACCOUNTS_NOTE);
  const box =
    which === 'guaranteed' ? (args.kind === 'capital' ? '4b' : '4a') : null;
  return {
    ...out.drafted,
    result: {
      ...(out.drafted.result as Record<string, unknown>),
      [which === 'guaranteed' ? 'guaranteedPayment' : which]: {
        party,
        amount: formatUnits(amount, d),
        date,
        account: out.account,
        ...(box ? { kind: args.kind, k1Box: box } : {}),
        accountsCreated: out.made,
        bankAccount: bank,
        leftOn,
      },
      ...(which === 'distribution'
        ? { checks: [await capitalCheck(fyo, { party, amount, date })] }
        : {}),
      words:
        which === 'guaranteed'
          ? `Drafted: a guaranteed payment of ${words(
              amount
            )} to ${party} on ${date}, on ${
              out.account
            } (an expense; Schedule K-1 box ${box}).`
          : which === 'distribution'
          ? `Drafted: a distribution of ${words(
              amount
            )} to ${party} on ${date}, on ${PARTNERS_DRAWINGS}.`
          : `Drafted: a contribution of ${words(
              amount
            )} from ${party} on ${date}, to ${PARTNERS_CAPITAL}.`,
      notes,
      note: 'Posts nothing: request_approval, then submit_document. A preview for a US preparer to check; Pacioli files nothing.',
    },
  };
}

const COMMON = `The company must be a US partnership (or multi-member LLC) on \`date\` (BUSINESS_RULE_VIOLATION, reason NOT_A_PARTNERSHIP, details.partnershipFrom when it becomes one later) with partners recorded by then (PARTNERS_NOT_RECORDED); a date in a year whose partnership close is posted is refused (PARTNERS_YEAR_CLOSED: cancel the close first, an approver). \`bankAccount\` is a Bank or Cash leaf in the company currency; an expense account is refused in words. The partners' accounts are made on first use (details accountsCreated). Answers the draft, \`words\`, and \`notes\` (P1's accounts note, said once). Posts nothing: request_approval, then submit_document.`;

export const draftPartnerContributionTool: WriteTool = {
  name: 'draft_partner_contribution',
  kind: 'write',
  description: `United States partnerships (#100 P4): DRAFT a partner's contribution of money as ONE journal entry: Dr \`bankAccount\` / Cr ${PARTNERS_CAPITAL} (the line names the partner, \`party\`). The party must have been a partner by \`date\` (reason NOT_A_PARTNER); a partner who has left may put money back (said in notes). Property contributions aren't drafted here. ${COMMON}`,
  input: plainInput,
  async run(ctx, args: PlainInput, call) {
    return draft(ctx, args, call, 'contribution');
  },
};

export const draftPartnerDistributionTool: WriteTool = {
  name: 'draft_partner_distribution',
  kind: 'write',
  description: `United States partnerships (#100 P4): DRAFT a distribution (a draw) of money to a partner as ONE journal entry: Dr ${PARTNERS_DRAWINGS} (the line names the partner, \`party\`) / Cr \`bankAccount\`. The party must have been a partner by \`date\` (reason NOT_A_PARTNER); a partner who has left may be paid for their interest (section 736, said in notes). Answers \`checks\`: \`capital\` (listed, never refused): the partner's book capital before this one, their Partners' Capital balance less their drawings not yet closed from posted entries dated on or before \`date\` (details party, date, capital, drawings, before, after, beyond); beyond it: listed (IRC §731(a)). This year's profit share is added only at the close. No proportion check (a partnership has no one-class-of-stock rule). For an S corporation use draft_shareholder_distribution. ${COMMON}`,
  input: plainInput,
  async run(ctx, args: PlainInput, call) {
    return draft(ctx, args, call, 'distribution');
  },
};

export const draftGuaranteedPaymentTool: WriteTool = {
  name: 'draft_guaranteed_payment',
  kind: 'write',
  description: `United States partnerships (#100 P4): DRAFT a guaranteed payment to a partner as ONE journal entry: Dr ${GUARANTEED_SERVICES} (\`kind\` services, Schedule K-1 box 4a) or ${GUARANTEED_CAPITAL} (\`kind\` capital, box 4b), naming the partner (\`party\`) / Cr \`bankAccount\`. An expense of the partnership, whatever the profit. The party must be a partner ON \`date\` (reason NOT_A_PARTNER_ON_DAY; for a partner who has left, the words point to draft_partner_distribution). No withholding: a partner isn't an employee. ${COMMON}`,
  input: paymentInput,
  async run(ctx, args: PaymentInput, call) {
    return draft(ctx, args, call, 'guaranteed');
  },
};
