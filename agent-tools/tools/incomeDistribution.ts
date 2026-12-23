/**
 * #113 C4 (task i113; plan team/task/i113/plan.md, words W6): a Vietnamese
 * cooperative's year's income distribution, a preview.
 *
 * - `get_income_distribution {fiscalYear}`: the figures and W6's words
 *   (models/cooperative/distribution.ts). Read only.
 * - `draft_income_distribution {fiscalYear, date?}`: ONE draft journal
 *   entry, Dr 4211 / Cr each fund / Cr payable to members, one row per
 *   member naming them, its reference "Income distribution {year}". Posts
 *   only through approval; at posting it must still be the distribution
 *   as it is then (DISTRIBUTION_STALE).
 */
import type { Fyo } from 'fyo';
import { companyToday } from 'models/companyTimeZone';
import {
  CooperativeAccountError,
  ensureMemberAccounts,
} from 'models/cooperative/accounts';
import {
  distributionLines,
  distributionReference,
  incomeDistribution,
  IncomeDistribution,
  postedDistributions,
  unitsToString,
} from 'models/cooperative/distribution';
import type { SideAmounts } from 'models/cooperative/sideShares';
import { withDbTransaction } from 'models/dbTransaction';
import { yearStartEntryNames, yearStartStates } from 'models/closing/yearEnd';
import { fiscalYearOf } from 'models/fiscalYear';
import { AgentToolError } from '../errors';
import { moneyToString } from '../money';
import { InferShape, s, writeFields } from '../spec';
import { ReadTool, WriteTool } from '../types';
import { createDraftJournalEntryTool } from './journal';
import { companyCurrency } from 'models/baseModels/JournalEntry/foreignCurrency';
import { remarkAmount, remarkPair } from 'utils/remarks';
import { REMARK_WORDS } from 'utils/remarkWords';

const fiscalYearField = s.string({
  pattern: /^\d{4}$/,
  patternHint: 'the calendar year the fiscal year begins in, e.g. 2026',
  description:
    'The fiscal year to distribute, by the calendar year it begins in.',
});

const pct = (f: { n: bigint; d: bigint }) => ({
  numerator: String(f.n),
  denominator: String(f.d),
});

const sidesView = (s: SideAmounts | null, u: (v: bigint) => string) =>
  s && { members: u(s.members), others: u(s.others), fund: u(s.fund) };

/** The distribution as the tools answer it (amounts as decimal strings). */
export function distributionView(d: IncomeDistribution) {
  const u = (v: bigint) => unitsToString(v, d.decimals);
  return {
    fiscalYear: d.fiscalYear,
    fromDate: d.fromDate,
    toDate: d.toDate,
    preview: true,
    incomeAfterTax: u(d.incomeAfterTax),
    fromMembers: u(d.internal),
    fromOthers: u(d.external),
    basis: {
      revenue: u(d.basis.revenue),
      // Issue 265: each side before and after income tax, by the decree.
      sharedCosts: u(d.basis.shared),
      incomeTax: u(d.basis.tax),
      beforeTax: sidesView(d.basis.beforeTax, u),
      afterTax: sidesView(d.basis.sides, u),
      notSeparable: d.basis.notSeparable,
    },
    funds: d.funds.map((f) => ({
      name: f.name,
      account: f.account,
      indivisible: f.indivisible,
      fromMembers: u(f.fromMembers),
      fromOthers: u(f.fromOthers),
      ownIncome: u(f.ownIncome),
      amount: u(f.amount),
    })),
    fromMembersLeft: u(d.internalRemainder),
    fromOthersLeft: u(d.externalRemainder),
    fromMembersByUse: u(d.internalByUse),
    fromMembersByCapital: u(d.internalByCapital),
    fromOthersByUse: u(d.externalByUse),
    fromOthersByCapital: u(d.externalByCapital),
    // task d113: the charter's share paid out by use, hundredths (7000 = 70%).
    useShare: d.charter.useShare,
    externalBasis: d.charter.externalBasis,
    useMeasure: d.charter.useMeasure,
    totalUse: u(d.totalUse),
    totalCapitalDays: String(d.totalCapitalDays),
    members: d.members.map((m) => ({
      party: m.party,
      memberKind: m.memberKind,
      use: u(m.use),
      capitalDays: String(m.capitalDays),
      useFraction: pct(m.useFraction),
      capitalFraction: pct(m.capitalFraction),
      byUse: u(m.byUse),
      byCapital: u(m.byCapital),
      total: u(m.total),
      words: m.words,
    })),
    words: d.words,
    notes: d.notes,
    // task d113 (Product/UX S3-5): the notes' fallbacks, as codes.
    fallbacks: d.fallbacks.map((f) => ({
      code: f.code,
      ...(f.amount !== undefined ? { amount: u(f.amount) } : {}),
    })),
    // Issue 265: whose invoices don't count as with members, and why.
    notCounted: d.notCounted.map((n) => ({
      ...n,
      invoices: n.invoices.map((i) => ({ ...i, amount: u(i.amount) })),
    })),
    // Issue 265: a member's, on days their written agreement doesn't cover.
    outsideAgreement: d.outsideAgreement.map((n) => ({
      ...n,
      invoices: n.invoices.map((i) => ({ ...i, amount: u(i.amount) })),
    })),
    // Issue 265: entries' income from members that no use counts.
    entriesNotInUse: d.entriesNotInUse.map((n) => ({
      ...n,
      invoices: n.invoices.map((i) => ({ ...i, amount: u(i.amount) })),
    })),
  };
}

const readInput = s.object({ fiscalYear: fiscalYearField });

export const getIncomeDistributionTool: ReadTool = {
  name: 'get_income_distribution',
  kind: 'read',
  description:
    "Vietnamese cooperatives (#113 C4, preview): the fiscal year's income after tax and how the charter distributes it. Income after tax (the year's income − expense, closing entries left out) splits into fromMembers, fromOthers and the indivisible fund's own income (Decree 113/2024 Art. 20; from 2027-02-01, Decree 440/2026 Art. 24). Each posted income and expense goes by what it was for: its line's purpose, else the account; goods from stock follow the sale they went to; a sale counts with members only when the party is an official member with a written agreement on its date; management costs are shared on the basis the owner stated; `basis` has each side before and after income tax. The fund's own income goes whole to the first indivisible fund (`ownIncome`). Each charter fund takes its share of each side, indivisible funds first. Of the members' rest, the charter's use share goes by each member's use (by sales: the lines counted with members; by purchases: the bills marked With members under the member's written agreement; before tax and after discounts; optionally one item group or account) and the rest by capital-days (capital held × days held on the members' capital account); the others' rest by the charter's basis. Every amount is exact by largest remainder; the funds and members add up to incomeAfterTax. members[]: party, memberKind, use, capitalDays, useFraction and capitalFraction (exact), byUse, byCapital, total, words. `words` are W6's; `notes` list what the preview assumes; `fallbacks` the notes that change the figures, as codes (MEMBERS_NO_INCOME, OTHERS_NO_INCOME, NO_MEMBER_SALES, NOT_MEMBER_THAT_DAY with amount: invoices marked With members whose party, or the member the owner named for a household's sale, wasn't an official member on their date, counted as with others; `notCounted` names each such party or member with the invoices and the members register's changes for them, and only the owner corrects that register, OUTSIDE_AGREEMENT with amount: a member's or their household's invoices on days the member's written agreement doesn't cover, counted as with others and named in `outsideAgreement`, UNNAMED_CAPITAL with amount, NO_USE, NO_CAPITAL, OTHERS_BY_USE, OTHERS_BY_CAPITAL). Refused (BUSINESS_RULE_VIOLATION, details.reason): NOT_A_COOPERATIVE, DISTRIBUTION_NO_CHARTER, DISTRIBUTION_LOSS (a loss is carried, Art. 89), DISTRIBUTION_NOTHING, DISTRIBUTION_NO_BASIS, DISTRIBUTION_NO_FUND (income of the indivisible fund, and no such fund in the charter), DISTRIBUTION_NOT_KNOWN: amounts with no side yet, in details.pending[] { why, amount, account, documentType, document, line, party }. why: mark (a cost needs its line's purpose), confirm (the owner lists its side), agreement (no written agreement recorded with the member `party`, for the day `agreedOn`: the sale's own, also for its return and for the cost of its goods, where `invoice` names it, so it can be in another year; on a bill, when the charter measures use by purchases), nobody (a journal entry's income marked for members that names no member: the owner names them), several (the same, on an entry with several `party` names who aren't all members under an agreement: the owner names one, or the entry is cancelled and drafted again, one for each), sale (goods shipped on no invoice Pacioli can find), loss (an indivisible asset sold at a loss), lines, basis or tax (the owner hasn't stated the basis for management costs, or income tax by side), basis-moved or tax-moved (stated, and the books changed since), interest (the owner said some is on the indivisible fund's savings, and no line of it is marked the fund's). On a stock document `line` is the account its goods were posted to. Never guess a side: list them for the Human; only the owner records purposes, agreements and the year's statements. Issue 265, a preview: `notes` starts with what to check, so tell the Human that an accountant must check the split before anyone approves the distribution, or gives the split to the tax office. `posted`: the entries posted as that year's distribution, Pacioli's or the one the owner named; when there is one, the year is done, so answer from that entry, not from these figures. If the accountant's amounts for the year are already posted as an ordinary journal entry, the year is done: don't draft it again, or members are credited twice. Tell the Human to name that entry on the Income distribution page; only the owner can, and drafting is then refused (DISTRIBUTION_POSTED). Read only; draft_income_distribution drafts it.",
  input: readInput,
  async run(ctx, input: InferShape<typeof readInput.shape>) {
    return {
      ...distributionView(await incomeDistribution(ctx.fyo, input.fiscalYear)),
      // The year is done: Pacioli's own entry, or the one the owner named.
      posted: await postedDistributions(ctx.fyo, input.fiscalYear),
    };
  },
};

const draftInput = s.object({
  ...writeFields,
  fiscalYear: fiscalYearField,
  date: s.optional(
    s.date(
      "The entry's day, after the fiscal year's end (default: the company's today)."
    )
  ),
});
type DraftInput = InferShape<typeof draftInput.shape>;

const refuse = (code: string, message: string, more = {}) =>
  new AgentToolError('BUSINESS_RULE_VIOLATION', message, {
    reason: code,
    ...more,
  });

/** Issue 329: what the year start of `day` still lacks, for the note. */
async function yearStartNote(fyo: Fyo, day: string): Promise<string | null> {
  const states = await yearStartStates(fyo, day);
  const open = states?.open.find((o) => o.date === day);
  if (open?.kind === 'wrong')
    return `The year start for ${day} (4212 to 4211) moved ${moneyToString(
      open.moved
    )}, not last year's result, ${moneyToString(open.need)} (${open.entries
      .map((e) => e.name)
      .join(
        ', '
      )}): this entry debits 4211, so correct the year start first (create_draft_closing_entries with yearStartOnly).`;
  if (open?.kind === 'unsure')
    return `The year start for ${day} (4212 to 4211) isn't certain: ${open.others
      .map((e) => `${e.name} of ${e.date}`)
      .join(
        ', '
      )} moves an amount between them too. This entry debits 4211: ask the accountant first.`;
  // Posted by the close, or by hand on that day: nothing to say.
  if (
    !open &&
    (states?.posted.includes(day) ||
      (await yearStartEntryNames(fyo, { date: day })).length)
  )
    return null;
  return `The year start for ${day} (4212 to 4211) isn't posted yet: this entry debits 4211, which holds the year's income after tax once it is.`;
}

export const draftIncomeDistributionTool: WriteTool = {
  name: 'draft_income_distribution',
  kind: 'write',
  description:
    "Vietnamese cooperatives (#113 C4, preview): DRAFT the fiscal year's income distribution (get_income_distribution's figures) as ONE journal entry dated `date` (after the year's end; default the company's today): Dr 4211 the income after tax / Cr each charter fund its amount / Cr payable to members (3388-01, made on first use) one row per member naming them. Its reference is \"Income distribution {fiscalYear}\"; userRemark carries W6's heading and footer. Refused: get_income_distribution's refusals; DISTRIBUTION_DATE (on or before the year's end); DISTRIBUTION_POSTED (that year's distribution is already posted); DISTRIBUTION_CHART (no 4211 leaf). At posting the core recomputes it and refuses DISTRIBUTION_STALE, with details.kind: changed (\"The members' shares have changed since this draft: … Discard it, then draft it again.\") when the books, the charter or the members changed; posted (the year's distribution is already posted: discard this draft); refused (the year now refuses, e.g. a loss or an amount with no side: discard this draft). A draft made before Pacioli's split was corrected is refused too, and says so. Answers the draft, `distribution` (as get_income_distribution) and `notes` (e.g. the year start not posted yet). Issue 265, a preview: `notes` starts with what to check, so tell the Human that an accountant must check the split before anyone approves the distribution, or gives the split to the tax office. If the accountant's amounts differ, draft them with create_draft_journal_entry, without this reference, on the accounts this draft uses and with one row per member naming them; the General Meeting of members must have passed the amounts. Once that entry is posted, don't draft this year's distribution again: members would be credited twice. Tell the Human to name that entry on the Income distribution page; only the owner can, and another draft is then refused (DISTRIBUTION_POSTED), also at posting. Posts nothing: request_approval, then submit_document.",
  input: draftInput,
  async run(ctx, args: DraftInput, call) {
    const { fyo } = ctx;
    const date = args.date ?? (await companyToday(fyo));
    const d = await incomeDistribution(fyo, args.fiscalYear);
    if (date <= d.toDate)
      throw refuse(
        'DISTRIBUTION_DATE',
        `The distribution of ${d.yearWords} is decided after the year ends, so it is dated after ${d.toDate}; ${date} isn't. Nothing was drafted.`,
        { field: 'date', date, yearEnd: d.toDate }
      );
    const posted = await postedDistributions(fyo, args.fiscalYear);
    if (posted.length)
      throw refuse(
        'DISTRIBUTION_POSTED',
        `${d.yearWords}'s distribution is already posted (${posted.join(
          ', '
        )}). Nothing was drafted.`,
        { field: 'fiscalYear', posted }
      );
    if (!d.accounts.retained)
      throw refuse(
        'DISTRIBUTION_CHART',
        "A cooperative's distribution debits TT133's 4211, and this company has no account 4211. Nothing was drafted.",
        { field: 'fiscalYear' }
      );

    const notes = [...d.notes];
    const nextStart = (await fiscalYearOf(fyo, date)).start;
    if (nextStart > d.toDate) {
      const note = await yearStartNote(fyo, nextStart);
      if (note) notes.push(note);
    }

    // Task lr1: the remark in the company's language; en1: and its English
    // copy, whose figure is in en form (d.words has the company's).
    const currency = companyCurrency(fyo);
    const income = unitsToString(d.incomeAfterTax, d.decimals);
    const companyForm = fyo.format(fyo.pesa(income), 'Currency');
    const remark = remarkPair(fyo, (language, enCopy) => {
      if (language !== 'en')
        return REMARK_WORDS.incomeDistribution[language](
          d.fiscalYear,
          remarkAmount(language, income, currency)
        );
      const en = `${d.words[0]} ${d.words[d.words.length - 1]}`;
      return enCopy
        ? en.split(companyForm).join(remarkAmount('en', income, currency))
        : en;
    });
    const out = await withDbTransaction(fyo, async () => {
      let payable: string;
      try {
        payable = (await ensureMemberAccounts(fyo)).payable.name;
      } catch (e) {
        if (!(e instanceof CooperativeAccountError)) throw e;
        throw refuse(e.code, e.message, { field: 'fiscalYear' });
      }
      const lines = distributionLines(d, {
        retained: d.accounts.retained!,
        payable,
      }).map((l) => ({
        account: l.account,
        ...(l.debit ? { debit: unitsToString(l.debit, d.decimals) } : {}),
        ...(l.credit ? { credit: unitsToString(l.credit, d.decimals) } : {}),
        ...(l.party ? { party: l.party } : {}),
      }));
      const drafted = await createDraftJournalEntryTool.run(
        ctx,
        {
          idempotencyKey: args.idempotencyKey,
          agentId: args.agentId,
          reason: args.reason,
          date,
          entryType: 'Journal Entry',
          referenceNumber: distributionReference(args.fiscalYear),
          ...remark,
          lines,
        },
        call
      );
      return { drafted, payable };
    });

    return {
      ...out.drafted,
      result: {
        ...(out.drafted.result as Record<string, unknown>),
        distribution: distributionView(d),
        payableToMembers: out.payable,
        notes,
      },
    };
  },
};
