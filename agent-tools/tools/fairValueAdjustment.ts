/**
 * Pacioli (#105 piece 105-3b, task f105; plan-105 §3 "The books
 * (optional)"; words team/task/f105/words-105-3b.md with Product/UX's
 * PRODUCTUX-1.md): `draft_fair_value_adjustment {asOf}`, a private
 * foundation's investments brought to the month's recorded value.
 *
 * - The value: the month's total from get_investment_values (105-3a), the
 *   latest recorded row per account (a correction wins).
 * - The books: the posted balances at `asOf` of the investment accounts
 *   (the leaves under 1400) plus 1490 - Investments: fair value adjustment.
 * - The draft: ONE journal entry dated `asOf`, Dr 1490 / Cr 4950 for a
 *   rise, Dr 4950 / Cr 1490 for a fall. It never posts: request_approval,
 *   then submit_document.
 * - Never touches 4941: realized gains stay proceeds less cost, so Part IV
 *   (the excise tax) is the same however often values are adjusted.
 * - Refused (an error, "Nothing was saved."): not a month's last day, a
 *   month not ended, before the books start, not a foundation that day, a
 *   year already closed, an adjustment already waiting (not asked, waiting
 *   for approval, or approved and not posted), a later month adjusted.
 * - Answered with nothing drafted (journalEntry null, "Nothing was
 *   drafted."): the books already hold the value; the month isn't valued;
 *   a value recorded for an account with no balance that day; or an entry
 *   not posted yet, dated on or before `asOf`, on an investment account.
 */
import type { Fyo } from 'fyo';
import { companyToday } from 'models/companyTimeZone';
import { closingEntryNames } from 'models/closing/yearEnd';
import { fiscalYearOf } from 'models/fiscalYear';
import {
  accountRows,
  FAIR_VALUE_ADJUSTMENT,
  investmentAccounts,
  isMonthEnd,
  isUnder,
  monthEndOf,
} from 'models/foundation/valuations';
import {
  organizationTypeHistory,
  organizationTypeOn,
  PRIVATE_FOUNDATION,
} from 'models/organizationType';
import { ModelNameEnum } from 'models/types';
import { formatOwnerAmount, fromCents, toCents } from 'regional/forms/us990';
import { storedCalendarDate, toCalendarDate } from 'utils/dates';
import { listApprovalRecords } from '../approvals';
import { AgentToolError } from '../errors';
import { monthWords } from '../investmentValuation';
import { overruledBy, rejectionsAgainst, rejectionsOf } from '../lastDecision';
import { typeWords } from '../shareholding';
import { InferShape, s, writeFields } from '../spec';
import { ToolContext, WriteTool } from '../types';
import { investmentValuesOf, listWords } from './investmentValues';
import { createDraftJournalEntryTool } from './journal';
import { companyCurrency } from 'models/baseModels/JournalEntry/foreignCurrency';
import { remarkAmount, remarkDate, remarkPair } from 'utils/remarks';
import { REMARK_WORDS } from 'utils/remarkWords';

export const UNREALIZED_GAINS = '4950';
export const REALIZED_GAINS = '4941';
const NOTHING = 'Nothing was saved.';
const NOTHING_DRAFTED = 'Nothing was drafted.';
/** Product/UX PRODUCTUX-1 S4: on a drafted answer only. */
export const FAIR_VALUE_NOTE =
  'Posts nothing: request_approval, then submit_document.';

const day = (v: unknown) =>
  v instanceof Date
    ? storedCalendarDate(v) ?? ''
    : String(v ?? '').slice(0, 10);

const refuse = (message: string, reason: string, extra = {}) =>
  new AgentToolError('BUSINESS_RULE_VIOLATION', message, {
    field: 'asOf',
    reason,
    ...extra,
  });

/** The leaf numbered `code`, or a refusal naming it. */
async function leaf(fyo: Fyo, code: string): Promise<string> {
  const rows = await accountRows(fyo);
  const row = rows.find((r) => r.accountNumber === code && !r.isGroup);
  if (!row)
    throw refuse(
      `This company has no account ${code}: a fair value adjustment is drafted on a private foundation's chart (its accounts are made when it becomes one). ${NOTHING}`,
      'FAIR_VALUE_ACCOUNT_MISSING',
      { account: code }
    );
  return row.name;
}

interface Entry {
  entry: string;
  date: string;
  submitted: boolean;
  accounts: Set<string>;
}

/** Journal entries (not cancelled) with a line on any of `accounts`. */
async function entriesOn(fyo: Fyo, accounts: string[]): Promise<Entry[]> {
  if (!accounts.length) return [];
  const lines = (await fyo.db.getAllRaw(ModelNameEnum.JournalEntryAccount, {
    fields: ['parent', 'account'],
    filters: { account: ['in', accounts] },
  })) as { parent: string; account: string }[];
  const by = new Map<string, Set<string>>();
  for (const l of lines) {
    const set = by.get(l.parent) ?? new Set<string>();
    set.add(l.account);
    by.set(l.parent, set);
  }
  if (!by.size) return [];
  const heads = (await fyo.db.getAllRaw(ModelNameEnum.JournalEntry, {
    fields: ['name', 'date', 'submitted', 'cancelled'],
    filters: { name: ['in', [...by.keys()]] },
  })) as Record<string, unknown>[];
  return heads
    .filter((h) => !h.cancelled)
    .map((h) => ({
      entry: String(h.name),
      date: day(h.date),
      submitted: !!h.submitted,
      accounts: by.get(String(h.name))!,
    }))
    .sort(
      (a, b) => a.date.localeCompare(b.date) || a.entry.localeCompare(b.entry)
    );
}

/** Posted balance at `asOf` (debit less credit, cents) of `accounts`. */
async function bookCents(
  fyo: Fyo,
  accounts: string[],
  asOf: string
): Promise<bigint> {
  if (!accounts.length) return 0n;
  const rows = (await fyo.db.getAllRaw(ModelNameEnum.AccountingLedgerEntry, {
    fields: ['debit', 'credit', 'date'],
    filters: { account: ['in', accounts], reverted: false },
  })) as Record<string, unknown>[];
  const cents = (v: unknown) => toCents(fyo.pesa((v ?? 0) as number).round(2));
  return rows
    .filter((r) => day(r.date) <= asOf)
    .reduce((x, r) => x + cents(r.debit) - cents(r.credit), 0n);
}

/** Refusals that hold whatever the values: dates, type, the year. */
async function refuseDates(fyo: Fyo, asOf: string): Promise<void> {
  if (!isMonthEnd(asOf))
    throw refuse(
      `An adjustment is made for a month's last day${
        /^\d{4}-\d{2}-\d{2}$/.test(asOf)
          ? `: ${monthEndOf(asOf)}, not ${asOf}`
          : ''
      }. ${NOTHING}`,
      'FAIR_VALUE_NOT_MONTH_END'
    );
  if (asOf > (await companyToday(fyo)))
    throw refuse(
      `${monthWords(
        asOf
      )} hasn't ended yet, so it can't be adjusted. Adjust it on or after ${asOf}. ${NOTHING}`,
      'FAIR_VALUE_MONTH_NOT_ENDED'
    );
  const booksFrom = toCalendarDate(
    (await fyo.getValue('AccountingSettings', 'fiscalYearStart')) as
      | Date
      | string
      | undefined
  );
  if (booksFrom && asOf < booksFrom)
    throw refuse(
      `${asOf} is before this company's books start (the fiscal year from ${booksFrom}), so there's nothing to adjust. ${NOTHING}`,
      'FAIR_VALUE_BEFORE_BOOKS'
    );
  const type = await organizationTypeOn(fyo, asOf);
  if (type !== PRIVATE_FOUNDATION) {
    const from = (await organizationTypeHistory(fyo))
      .filter((h) => h.toType === PRIVATE_FOUNDATION && h.effectiveFrom > asOf)
      .map((h) => h.effectiveFrom)
      .sort()[0];
    throw refuse(
      `On ${asOf} this company is ${
        type === 'nonprofit' ? 'a nonprofit' : typeWords(type)
      }, not a private foundation, so its investments aren't adjusted to fair value here.${
        from ? ` It's a private foundation from ${from}.` : ''
      } ${NOTHING}`,
      'FAIR_VALUE_NOT_A_FOUNDATION',
      { organizationType: type, ...(from ? { foundationFrom: from } : {}) }
    );
  }
  const fy = await fiscalYearOf(fyo, asOf);
  const [closing] = await closingEntryNames(fyo, { date: fy.end });
  if (closing)
    throw refuse(
      `${fy.start.slice(0, 4)}${
        fy.start.slice(0, 4) === fy.end.slice(0, 4)
          ? ''
          : `–${fy.end.slice(0, 4)}`
      } is closed (its closing entry ${closing} is posted), so ${asOf} can't be adjusted now. ${NOTHING}`,
      'FAIR_VALUE_YEAR_CLOSED',
      { closingEntry: closing }
    );
}

/** Product/UX PRODUCTUX-1: an adjustment not posted, in its state's words. */
async function refuseWaiting(fyo: Fyo, w: Entry): Promise<never> {
  const all = await listApprovalRecords(fyo, {
    schemaName: ModelNameEnum.JournalEntry,
    name: w.entry,
  });
  const pending = all.find((a) => a.status === 'pending')?.id ?? null;
  // Issue 383: not one that a later rejection took back: it posts nothing.
  const rejections = await rejectionsOf(
    fyo,
    {
      schemaName: ModelNameEnum.JournalEntry,
      name: w.entry,
      action: 'submit',
    },
    all
  );
  let approved: string | null = null;
  for (const a of all)
    if (
      !approved &&
      a.status === 'approved' &&
      !a.consumedAt &&
      !overruledBy(a, await rejectionsAgainst(fyo, a, rejections))
    )
      approved = a.id;
  const what = `A fair value adjustment for ${w.date} (${w.entry})`;
  throw refuse(
    pending
      ? `${what} is waiting for approval (${pending}). Draft another once it's posted. ${NOTHING}`
      : approved
      ? `${what} is approved (${approved}) but not posted. Submit it before drafting another. ${NOTHING}`
      : `A fair value adjustment for ${w.date} is already drafted (${w.entry}) and isn't posted. Ask for its approval, or discard it, before drafting another. ${NOTHING}`,
    'FAIR_VALUE_ADJUSTMENT_WAITING',
    {
      entry: w.entry,
      ...(pending
        ? { approval: pending }
        : approved
        ? { approval: approved }
        : {}),
    }
  );
}

export interface FairValuePlan {
  asOf: string;
  month: string;
  valued: boolean;
  missing: string[];
  /** Accounts with a value recorded but no balance in the books that day. */
  noBalance: string[];
  /** Drafts on an investment account dated on or before asOf. */
  unposted: string[];
  recorded: string | null;
  books: string;
  atCost: string;
  adjusted: string;
  difference: string | null;
  /** The draft's two lines, or null when there's nothing to draft. */
  lines: { account: string; debit?: string; credit?: string }[] | null;
  words: string | null;
  fvaAccount: string;
  gainsAccount: string;
  realizedAccount: string | null;
}

/** What the adjustment would be (posts and saves nothing). */
export async function fairValuePlan(
  ctx: ToolContext,
  asOf: string
): Promise<FairValuePlan> {
  const { fyo } = ctx;
  await refuseDates(fyo, asOf);
  const month = monthWords(asOf);
  const fva = await leaf(fyo, FAIR_VALUE_ADJUSTMENT);
  const gains = await leaf(fyo, UNREALIZED_GAINS);
  const rows = await accountRows(fyo);
  const realized =
    rows.find((r) => r.accountNumber === REALIZED_GAINS && !r.isGroup)?.name ??
    null;

  const adjustments = (await entriesOn(fyo, [fva, gains])).filter(
    (e) => e.accounts.size === 2
  );
  const waiting = adjustments.find((a) => !a.submitted);
  if (waiting) await refuseWaiting(fyo, waiting);
  const later = adjustments.filter((a) => a.submitted && a.date > asOf).pop();
  if (later)
    throw refuse(
      `The investments were already adjusted to the value recorded for ${later.date} (${later.entry}). Adjusting an earlier month now would put ${later.date} off that value. Adjust ${later.date} or a later month instead. ${NOTHING}`,
      'FAIR_VALUE_LATER_ADJUSTED',
      { entry: later.entry, date: later.date }
    );

  const fy = await fiscalYearOf(fyo, asOf);
  const values = await investmentValuesOf(ctx, asOf.slice(0, 4), {
    range: { fromDate: fy.start, toDate: fy.end },
  });
  const m = values.months.find((x) => x.asOf === asOf);
  const invest = investmentAccounts(rows).map((r) => r.name);
  const fvaLeaves = rows
    .filter((r) => !r.isGroup && isUnder(rows, r.name, FAIR_VALUE_ADJUSTMENT))
    .map((r) => r.name);
  const atCost = await bookCents(fyo, invest, asOf);
  const adjusted = await bookCents(fyo, fvaLeaves, asOf);
  const books = atCost + adjusted;
  const base = {
    asOf,
    month,
    books: fromCents(books),
    atCost: fromCents(atCost),
    adjusted: fromCents(adjusted),
    fvaAccount: fva,
    gainsAccount: gains,
    realizedAccount: realized,
    noBalance: [] as string[],
    unposted: [] as string[],
    lines: null,
  };

  if (!m || !m.valued) {
    const missing = m?.missing ?? [];
    const heldThen = (m?.accounts ?? [])
      .filter((a) => a.held)
      .map((a) => a.account);
    const anyValue = !!m && m.accounts.some((a) => a.fairValue !== null);
    return {
      ...base,
      valued: false,
      missing,
      recorded: null,
      difference: null,
      words:
        !anyValue || !missing.length
          ? `No value recorded for ${month}, so there's nothing to adjust to. The owner records the values for ${asOf} first, from the custodians' statements${
              heldThen.length
                ? `: ${listWords(heldThen)} held investments that month`
                : ''
            }. ${NOTHING_DRAFTED}`
          : `${month}: no value recorded for ${listWords(missing)}, which ${
              missing.length === 1 ? 'held' : 'each held'
            } investments that month, so the month can't be adjusted yet. The owner records ${
              missing.length === 1 ? 'its value' : 'their values'
            } for ${asOf} first. ${NOTHING_DRAFTED}`,
    };
  }

  // PRODUCTUX-1 S3-4: the books not caught up with the statement.
  const noBalance = m.accounts.filter(
    (a) => !a.held && a.fairValue !== null && toCents(a.fairValue) !== 0n
  );
  if (noBalance.length) {
    const one = noBalance.length === 1;
    const names = noBalance.map((a) => a.account);
    return {
      ...base,
      valued: true,
      missing: [],
      noBalance: names,
      recorded: m.total,
      difference: null,
      words: `${month}: ${
        one
          ? `${names[0]} has ${formatOwnerAmount(
              toCents(noBalance[0].fairValue!)
            )} recorded`
          : `${listWords(names)} have values recorded`
      } for ${asOf} but no balance in the books that day, so adjusting now would count all of it as a gain. Post ${
        one ? 'its purchase' : 'their purchases'
      } first, or, if the ${
        one ? 'statement shows' : 'statements show'
      } nothing held, the owner records 0.00 for ${
        one ? 'it' : 'them'
      }. ${NOTHING_DRAFTED}`,
    };
  }
  // verdict-v1 S4-1: a draft on a 1490 leaf alone (a hand-made entry) too;
  // an adjustment (1490 with 4950) was refused above as waiting.
  const watched = [...invest, ...fvaLeaves];
  const unposted = (await entriesOn(fyo, watched)).filter(
    (e) => !e.submitted && e.date <= asOf
  );
  if (unposted.length) {
    const names = unposted.map((e) => e.entry);
    const touched = [...new Set(unposted.flatMap((e) => [...e.accounts]))]
      .filter((a) => watched.includes(a))
      .sort();
    const one = unposted.length === 1;
    return {
      ...base,
      valued: true,
      missing: [],
      unposted: names,
      recorded: m.total,
      difference: null,
      words: `${
        one ? `${names[0]}, dated ${unposted[0].date},` : listWords(names)
      } ${one ? 'touches' : 'touch'} ${listWords(touched)} and ${
        one ? "isn't" : "aren't"
      } posted yet, so the books may not match the custodian's statement for ${asOf}. Post ${
        one ? 'it' : 'them'
      }, or discard ${one ? 'it' : 'them'}, first. ${NOTHING_DRAFTED}`,
    };
  }

  const recorded = m.total === null ? 0n : toCents(m.total);
  const diff = recorded - books;
  if (diff === 0n)
    return {
      ...base,
      valued: true,
      missing: [],
      recorded: fromCents(recorded),
      difference: fromCents(0n),
      words: `Nothing to adjust for ${month}: the books already hold the investments at ${formatOwnerAmount(
        recorded
      )}, the value recorded for ${asOf}. ${NOTHING_DRAFTED}`,
    };
  const money = fromCents(diff < 0n ? -diff : diff);
  return {
    ...base,
    valued: true,
    missing: [],
    recorded: fromCents(recorded),
    difference: fromCents(diff),
    lines:
      diff > 0n
        ? [
            { account: fva, debit: money },
            { account: gains, credit: money },
          ]
        : [
            { account: gains, debit: money },
            { account: fva, credit: money },
          ],
    words: null,
  };
}

/** PRODUCTUX-1 Q3: the book figure, split only when 1490 has a balance. */
function bookWords(plan: FairValuePlan): string {
  const books = formatOwnerAmount(toCents(plan.books));
  const adjusted = toCents(plan.adjusted);
  const atCost = formatOwnerAmount(toCents(plan.atCost));
  if (adjusted === 0n)
    return `the books hold the investments at cost, ${books}`;
  return adjusted > 0n
    ? `the books hold the investments at ${books} (${atCost} at cost and ${formatOwnerAmount(
        adjusted
      )} from earlier adjustments)`
    : `the books hold the investments at ${books} (${atCost} at cost, less ${formatOwnerAmount(
        -adjusted
      )} from earlier adjustments)`;
}

export function draftedWords(plan: FairValuePlan, entry: string): string {
  const diff = toCents(plan.difference!);
  const amount = formatOwnerAmount(diff < 0n ? -diff : diff);
  return `Drafted: the fair value adjustment for ${
    plan.asOf
  } (${entry}). The value recorded for that day is ${formatOwnerAmount(
    toCents(plan.recorded!)
  )} and ${bookWords(plan)}, so ${amount} ${
    diff > 0n ? 'goes to' : 'comes off'
  } ${plan.fvaAccount} as an unrealized ${diff > 0n ? 'gain' : 'loss'}, on ${
    plan.gainsAccount
  }. The excise tax doesn't change: it counts a gain only when an investment is sold, as proceeds less cost (${
    plan.realizedAccount ?? REALIZED_GAINS
  }).`;
}

/** PRODUCTUX-1 S3-2: the entry's own remark. */
export const remarkOf = (asOf: string, recorded: string) =>
  `Fair value adjustment for ${asOf}: the investments brought to the value recorded, ${formatOwnerAmount(
    toCents(recorded)
  )}.`;

const input = s.object({
  ...writeFields,
  asOf: s.date(
    "The month's last day whose recorded values the investments are brought to, e.g. 2026-03-31."
  ),
});
type Input = InferShape<typeof input.shape>;

export const draftFairValueAdjustmentTool: WriteTool = {
  name: 'draft_fair_value_adjustment',
  kind: 'write',
  description: `United States private foundations (#105 105-3b, preview): DRAFT the fair value adjustment for a month's last day (asOf) as ONE journal entry dated asOf, bringing the investments in the books (the leaves under 1400 plus ${FAIR_VALUE_ADJUSTMENT} Investments: fair value adjustment, posted balances) to the month's total value recorded by the owner (get_investment_values; an agent never records one): a rise Dr ${FAIR_VALUE_ADJUSTMENT} / Cr ${UNREALIZED_GAINS} Unrealized gains and losses on investments, a fall Dr ${UNREALIZED_GAINS} / Cr ${FAIR_VALUE_ADJUSTMENT}. Never touches ${REALIZED_GAINS}: realized gains stay proceeds less cost, so the excise tax doesn't change. Drafts nothing (journalEntry null, \`words\` say why; don't retry) when the books already hold the value, the month isn't fully valued (\`missing\`), an account has a value but no balance that day (\`noBalance\`), or an entry on an investment account dated on or before asOf isn't posted (\`unposted\`). Refused in words (details.reason): FAIR_VALUE_NOT_MONTH_END, FAIR_VALUE_MONTH_NOT_ENDED, FAIR_VALUE_BEFORE_BOOKS, FAIR_VALUE_NOT_A_FOUNDATION, FAIR_VALUE_YEAR_CLOSED, FAIR_VALUE_ADJUSTMENT_WAITING (one is drafted, waiting for approval, or approved and not posted), FAIR_VALUE_LATER_ADJUSTED. Answers the draft, \`journalEntry\`, \`adjustment\` (asOf, recorded, books, atCost, adjusted, difference) and \`words\`. Posts nothing: request_approval, then submit_document.`,
  input,
  async run(ctx, args: Input, call) {
    // A checkpointed call (its draft saved) answers from the draft.
    if (call.reference?.schemaName === ModelNameEnum.JournalEntry) {
      const name = call.reference.name;
      return {
        result: {
          name,
          journalEntry: name,
          words: `Drafted: the fair value adjustment for ${args.asOf} (${name}).`,
          note: FAIR_VALUE_NOTE,
        },
        reference: call.reference,
      };
    }
    const plan = await fairValuePlan(ctx, args.asOf);
    const adjustment = {
      asOf: plan.asOf,
      valued: plan.valued,
      missing: plan.missing,
      noBalance: plan.noBalance,
      unposted: plan.unposted,
      recorded: plan.recorded,
      books: plan.books,
      atCost: plan.atCost,
      adjusted: plan.adjusted,
      difference: plan.difference,
    };
    if (!plan.lines)
      return {
        result: { journalEntry: null, adjustment, words: plan.words },
        reference: null,
      };
    const drafted = await createDraftJournalEntryTool.run(
      ctx,
      {
        idempotencyKey: args.idempotencyKey,
        agentId: args.agentId,
        reason: args.reason,
        date: plan.asOf,
        entryType: 'Journal Entry',
        // Task lr1: the remark in the company's language; en1: and its
        // English copy.
        ...remarkPair(ctx.fyo, (language) =>
          language === 'en'
            ? remarkOf(plan.asOf, plan.recorded!)
            : REMARK_WORDS.fairValue[language](
                remarkDate(language, plan.asOf),
                remarkAmount(language, plan.recorded!, companyCurrency(ctx.fyo))
              )
        ),
        lines: plan.lines,
      },
      call
    );
    const result = drafted.result as Record<string, unknown>;
    const name = String(result.name);
    return {
      result: {
        ...result,
        journalEntry: name,
        adjustment,
        words: draftedWords(plan, name),
        note: FAIR_VALUE_NOTE,
      },
      reference: { schemaName: ModelNameEnum.JournalEntry, name },
    };
  },
};
