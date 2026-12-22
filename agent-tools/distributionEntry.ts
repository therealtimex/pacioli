/**
 * Pacioli (issue 265, task co1 round 2 step 2): the owner says which posted
 * journal entry was a cooperative's distribution for a year, when their
 * accountant worked it out and posted it as an ordinary entry. Saved with
 * POST /api/approvals/settings `distributionEntry`, a Human only (the route
 * refuses a Delegate first), and taken back with
 * `withdrawDistributionEntry`. One approver action and one row, in one
 * transaction. It posts nothing and changes no entry.
 */
import type { Fyo } from 'fyo';
import { COOPERATIVE } from 'models/cooperative/cooperative';
import {
  distributionYear,
  distributionYearOf,
  postedDistributions,
} from 'models/cooperative/distribution';
import {
  COOP_YEAR_STATEMENT,
  DISTRIBUTION_ENTRY,
  namedDistributions,
} from 'models/cooperative/yearStatements';
import { withDbTransaction } from 'models/dbTransaction';
import { organizationTypeOn } from 'models/organizationType';
import { calendarDateString } from 'models/posting/postingContent';
import { ModelNameEnum } from 'models/types';
import { AgentToolError, fieldError } from './errors';
import { moneyToString } from './money';
import { recordApproverAction } from './selfApproval';
import type { Who } from './cooperative';

const NOTHING = 'Nothing was saved.';
const KEY = 'distributionEntry';

export interface DistributionCandidate {
  entry: string;
  date: string;
  /** What it takes out of the undistributed income (421). */
  amount: string;
  /** The numbers of the accounts it credits, for the owner to tell it by. */
  to: string[];
  /** Dated more than a year after the year's end: another year's, likely. */
  late: boolean;
}

export interface DistributionEntryResult {
  fiscalYear: string;
  entry: string;
  changed: boolean;
  actionId: string | null;
  words: string;
}

const refuse = (
  reason: string,
  message: string,
  more: Record<string, unknown> = {}
) =>
  new AgentToolError('BUSINESS_RULE_VIOLATION', `${message} ${NOTHING}`, {
    field: `${KEY}.entry`,
    reason,
    ...more,
  });

/**
 * Posted journal entries dated after the year that take income out of the
 * undistributed income (421 and its accounts), closing entries and Pacioli's
 * own distributions left out, and a loss moved from 911: what the owner can
 * name. Others can fit too (the next year's provisional fund money, a gift
 * to the indivisible fund), so the accounts credited are shown and the owner
 * chooses.
 */
export async function distributionCandidates(
  fyo: Fyo,
  toDate: string
): Promise<DistributionCandidate[]> {
  const numbers = new Map(
    (
      (await fyo.db.getAllRaw(ModelNameEnum.Account, {
        fields: ['name', 'accountNumber'],
      })) as Record<string, unknown>[]
    ).map((a) => [String(a.name), String(a.accountNumber ?? '')])
  );
  const accounts = [...numbers]
    .filter(([, number]) => number.startsWith('421'))
    .map(([name]) => name);
  if (!accounts.length) return [];
  const rows = (await fyo.db.getAllRaw(ModelNameEnum.AccountingLedgerEntry, {
    fields: ['referenceName', 'debit', 'credit'],
    filters: {
      account: ['in', accounts],
      referenceType: ModelNameEnum.JournalEntry,
      reverted: false,
      date: ['>', toDate],
    } as never,
  })) as Record<string, unknown>[];
  const taken = new Map<string, ReturnType<Fyo['pesa']>>();
  for (const r of rows) {
    const name = String(r.referenceName);
    taken.set(
      name,
      (taken.get(name) ?? fyo.pesa(0))
        .add(fyo.pesa(String(r.debit ?? 0)))
        .sub(fyo.pesa(String(r.credit ?? 0)))
    );
  }
  const named = new Set((await namedDistributions(fyo)).map((n) => n.entry));
  const out: DistributionCandidate[] = [];
  for (const [entry, amount] of taken) {
    if (!amount.isPositive() || named.has(entry)) continue;
    const doc = await fyo.doc.getDoc(ModelNameEnum.JournalEntry, entry);
    if (!doc.submitted || doc.cancelled) continue;
    if (doc.entryType === 'Closing Entry' || distributionYearOf(doc)) continue;
    const date = calendarDateString(doc.date) ?? '';
    if (date <= toDate) continue;
    const to = await creditedNumbers(fyo, entry, numbers);
    if (to.length && to.every((n) => n.startsWith('911'))) continue;
    out.push({
      entry,
      date,
      amount: moneyToString(amount),
      to,
      late: date > yearLater(toDate),
    });
  }
  return out.sort(
    (a, b) => a.date.localeCompare(b.date) || a.entry.localeCompare(b.entry)
  );
}

/** The same day a year later, as a date's text. */
const yearLater = (day: string) =>
  `${Number(day.slice(0, 4)) + 1}${day.slice(4)}`;

/** The numbers (else names) of the accounts an entry credits, but 421's. */
async function creditedNumbers(
  fyo: Fyo,
  entry: string,
  numbers: Map<string, string>
): Promise<string[]> {
  const rows = (await fyo.db.getAllRaw(ModelNameEnum.AccountingLedgerEntry, {
    fields: ['account', 'credit'],
    filters: {
      referenceType: ModelNameEnum.JournalEntry,
      referenceName: entry,
      reverted: false,
    } as never,
  })) as Record<string, unknown>[];
  const to = rows
    .filter((r) => fyo.pesa(String(r.credit ?? 0)).isPositive())
    .map((r) => numbers.get(String(r.account)) || String(r.account))
    .filter((n) => !n.startsWith('421'));
  return [...new Set(to)].sort((a, b) => a.localeCompare(b));
}

/** Records that `entry` was the year's distribution. The owner's only. */
export async function nameDistributionEntry(
  fyo: Fyo,
  input: { fiscalYear: string; entry: string } & Who
): Promise<DistributionEntryResult> {
  const { fiscalYear } = input;
  const entry = input.entry.trim();
  const { toDate } = await distributionYear(fyo, fiscalYear);
  if ((await organizationTypeOn(fyo, toDate)) !== COOPERATIVE)
    throw refuse(
      'NOT_A_COOPERATIVE',
      `On ${toDate} this company isn't a cooperative, so it has no income distribution.`,
      { field: `${KEY}.fiscalYear` }
    );
  const named = await namedDistributions(fyo);
  const same = named.find((n) => n.entry === entry && !n.lapsed);
  if (same?.fiscalYear === fiscalYear)
    return {
      fiscalYear,
      entry,
      changed: false,
      actionId: null,
      words: `Nothing changed: ${entry} is already recorded as ${fiscalYear}'s distribution.`,
    };
  if (same)
    throw refuse(
      'DISTRIBUTION_ENTRY_OTHER_YEAR',
      `${entry} is recorded as ${same.fiscalYear}'s distribution. Withdraw that first.`,
      { entry, fiscalYear: same.fiscalYear }
    );
  if (!entry || !(await fyo.db.exists(ModelNameEnum.JournalEntry, entry)))
    throw fieldError(
      `${KEY}.entry`,
      `there is no journal entry "${entry}". ${NOTHING}`,
      'NOT_FOUND'
    );
  const posted = await postedDistributions(fyo, fiscalYear);
  if (posted.length)
    throw refuse(
      'DISTRIBUTION_POSTED',
      `${fiscalYear}'s distribution is already posted (${posted.join(', ')}).`,
      { posted }
    );
  const can = (await distributionCandidates(fyo, toDate)).find(
    (c) => c.entry === entry
  );
  if (!can)
    throw refuse(
      'DISTRIBUTION_ENTRY_UNFIT',
      `${entry} can't be ${fiscalYear}'s distribution. It must be a posted journal entry dated after ${toDate} that takes income out of the undistributed income (account 421), and not a closing entry.`,
      { entry, yearEnd: toDate }
    );
  const actionId = await withDbTransaction(fyo, async () => {
    const id = await recordApproverAction(fyo, {
      action: 'name_distribution_entry',
      approverId: input.approverId,
      approverKind: input.approverKind,
      reason: input.reason,
      detail: {
        name: entry,
        fiscalYear,
        date: can.date,
        amount: can.amount,
      },
    });
    await fyo.doc
      .getNewDoc(COOP_YEAR_STATEMENT, {
        fiscalYear,
        kind: DISTRIBUTION_ENTRY,
        entry,
        approverId: input.approverId,
        reason: input.reason,
        actionId: id,
      })
      .sync();
    return id;
  });
  return {
    fiscalYear,
    entry,
    changed: true,
    actionId,
    words: `Recorded. ${entry} was ${fiscalYear}'s distribution, so Pacioli won't draft or post another for that year.`,
  };
}

/** Takes back one of the owner's statements, named by its approver action. */
export async function withdrawDistributionEntry(
  fyo: Fyo,
  input: { change: string } & Who
): Promise<DistributionEntryResult> {
  const found = (await namedDistributions(fyo)).find(
    (n) => n.change === input.change
  );
  if (!found)
    throw fieldError(
      'withdrawDistributionEntry.change',
      `"${input.change}" isn't a recorded distribution entry in force. ${NOTHING}`,
      'NOT_FOUND'
    );
  const { fiscalYear, entry } = found;
  const actionId = await withDbTransaction(fyo, async () => {
    const id = await recordApproverAction(fyo, {
      action: 'withdraw_distribution_entry',
      approverId: input.approverId,
      approverKind: input.approverKind,
      reason: input.reason,
      detail: { name: entry, change: found.change, fiscalYear },
    });
    await fyo.db.update(COOP_YEAR_STATEMENT, {
      name: found.row,
      withdrawn: true,
      withdrawnBy: input.approverId,
      withdrawnReason: input.reason,
      withdrawActionId: id,
    });
    return id;
  });
  return {
    fiscalYear,
    entry,
    changed: true,
    actionId,
    words: `Withdrawn. ${entry} no longer counts as ${fiscalYear}'s distribution. The entry stays posted.`,
  };
}
