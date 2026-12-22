/**
 * Task fa2 (#246 round 2): a person matches a posted journal entry that
 * names no asset to fixed assets, or takes a match back
 * (POST /api/approvals/fixed-asset-match). The owner's key or a named
 * approver, in their sign-in's name; never the agent's key (the approvals
 * routes refuse it) or a Delegate (`NEEDS_PERSON`, lead's L-2).
 *
 * Each decision is one ApproverAction plus one FixedAssetMatch row, in one
 * transaction, after every rule is checked again inside it: the entry's
 * fingerprint and amount must be what the person read (`CONFLICT`
 * `ENTRY_CHANGED`), and a depreciation draft pending for an asset refuses
 * (`DEPRECIATION_DRAFT_PENDING`). A take back names the match it means
 * (task fa6): when another match stands there, or none, it is refused before
 * any other rule is read. Nothing here writes a journal entry, a
 * line, a ledger row or an approval; future depreciation drafts go through
 * the approval gate as before, with what they compute.
 */
import type { Fyo } from 'fyo';
import type { DocValueMap } from 'fyo/core/types';
import type { Money } from 'pesa';
import { withDbTransaction } from 'models/dbTransaction';
import { getPeriodLock } from 'models/closing/periodLock';
import {
  ACKNOWLEDGEABLE,
  FIXED_ASSET_MATCH,
  MatchRow,
  entryContents,
  matchKey,
  moneyString,
  nextMatchName,
  unnamedOn,
} from 'models/fixedAssets/matches';
import {
  bookedInMonth,
  entryNotMatchable,
  ineligibility,
  matchContext,
  pendingDraft,
} from 'models/fixedAssets/matchCandidates';
import { ModelNameEnum } from 'models/types';
import { getCurrencyMinorUnit } from 'utils/currency';
import { AgentToolError } from './errors';
import { moneyToString } from './money';
import { assertDeciderName, recordApproverAction } from './selfApproval';

export const MIN_MATCH_NOTE = 10;
export const MATCH_ANSWERS = ['matched', 'unmatched'] as const;

export interface MatchWho {
  approverId: string;
  approverKind: 'human' | 'delegate';
  /** `owner`, or the named approver's credential id. */
  credential: string;
}

export interface MatchInput extends MatchWho {
  answer: 'matched' | 'unmatched';
  entry: string;
  account: string;
  fingerprint?: string;
  entryAmount?: string;
  allocations?: { asset: string; amount: string }[];
  acknowledge?: string[];
  /** With unmatched (task fa6): the id of the match to take back, as read. */
  match?: string;
  note: string;
}

const refuse = (
  code: ConstructorParameters<typeof AgentToolError>[0],
  message: string,
  details: Record<string, unknown>
): never => {
  throw new AgentToolError(code, `${message} Nothing was recorded.`, details);
};

function companyDecimals(fyo: Fyo): number {
  return (
    getCurrencyMinorUnit(
      (fyo.singles.SystemSettings?.currency as string) || 'USD'
    )?.decimals ?? 2
  );
}

/**
 * An amount as an exact money string in the company currency (lead's
 * control 1): no more decimals than its minor unit.
 */
function exactMoney(fyo: Fyo, field: string, value: string): Money {
  const v = value.trim();
  const decimals = companyDecimals(fyo);
  const frac = v.split('.')[1] ?? '';
  if (!/^-?\d+(\.\d+)?$/.test(v) || frac.replace(/0+$/, '').length > decimals)
    refuse(
      'VALIDATION_ERROR',
      `${field}: "${value}" isn't an amount in the company currency (${decimals} decimal${
        decimals === 1 ? '' : 's'
      } at most).`,
      {
        field,
        reason: 'NOT_EXACT_MONEY',
        issues: [{ field, message: 'exact money' }],
      }
    );
  return fyo.pesa(v);
}

/** A match row as the route and tools give it. */
export function matchRowOut(r: MatchRow) {
  return {
    id: r.id,
    entry: r.entry,
    account: r.account,
    action: r.action,
    allocations: r.allocations,
    entryAmount: r.entryAmount,
    entryDate: r.entryDate,
    fingerprint: r.fingerprint,
    note: r.note,
    acknowledged: r.acknowledged,
    inClosedPeriod: r.inClosedPeriod,
    decidedBy: r.decidedBy,
    approverKind: r.approverKind,
    credential: r.credential,
    actionId: r.actionId,
    decidedAt: r.decidedAt,
  };
}

/** Match a posted entry to assets, or take its match back. */
export async function decideFixedAssetMatch(fyo: Fyo, input: MatchInput) {
  if (input.approverKind === 'delegate')
    refuse(
      'BUSINESS_RULE_VIOLATION',
      "Matching a posted entry to an asset is a person's review, not a Delegate's: the owner or a named approver decides it.",
      { field: 'approverKind', reason: 'NEEDS_PERSON' }
    );
  await assertDeciderName(fyo, input.credential, input);
  const note = input.note.trim();
  if (note.length < MIN_MATCH_NOTE)
    refuse(
      'VALIDATION_ERROR',
      `note: say why, and what shows it, in at least ${MIN_MATCH_NOTE} characters.`,
      {
        field: 'note',
        reason: 'NOTE_TOO_SHORT',
        issues: [
          { field: 'note', message: `at least ${MIN_MATCH_NOTE} characters` },
        ],
      }
    );
  return input.answer === 'matched'
    ? await confirm(fyo, input, note)
    : await takeBack(fyo, input, note);
}

async function confirm(fyo: Fyo, input: MatchInput, note: string) {
  const zero = fyo.pesa(0);
  const allocationsIn = input.allocations ?? [];
  if (
    !input.fingerprint ||
    input.entryAmount === undefined ||
    !allocationsIn.length
  )
    refuse(
      'VALIDATION_ERROR',
      "A match gives the entry's fingerprint and amount as read, and at least one allocation.",
      {
        field: !input.fingerprint
          ? 'fingerprint'
          : input.entryAmount === undefined
          ? 'entryAmount'
          : 'allocations',
        reason: 'REQUIRED',
      }
    );
  const acknowledge = [...new Set(input.acknowledge ?? [])];
  for (const code of acknowledge)
    if (!(ACKNOWLEDGEABLE as readonly string[]).includes(code))
      refuse(
        'VALIDATION_ERROR',
        `acknowledge: "${code}" isn't a warning that can be accepted (${ACKNOWLEDGEABLE.join(
          ', '
        )}).`,
        { field: 'acknowledge', reason: 'UNKNOWN_ACKNOWLEDGEMENT', code }
      );
  const entryAmount = exactMoney(fyo, 'entryAmount', input.entryAmount!);
  const seen = new Set<string>();
  const allocations = allocationsIn.map((a, i) => {
    const field = `allocations[${i}].amount`;
    const amount = exactMoney(fyo, field, a.amount);
    if (amount.isZero())
      refuse(
        'VALIDATION_ERROR',
        `${field}: an allocation of 0 matches nothing.`,
        {
          field,
          reason: 'ZERO_AMOUNT',
        }
      );
    if (seen.has(a.asset))
      refuse(
        'VALIDATION_ERROR',
        `allocations[${i}].asset: ${a.asset} is given twice; give one amount per asset.`,
        {
          field: `allocations[${i}].asset`,
          reason: 'DUPLICATE_ASSET',
          asset: a.asset,
        }
      );
    seen.add(a.asset);
    return { asset: a.asset, amount };
  });

  return await withDbTransaction(fyo, async () => {
    const content = (await entryContents(fyo, [input.entry])).get(input.entry)!;
    if (!content.exists)
      refuse('NOT_FOUND', `There is no journal entry ${input.entry}.`, {
        field: 'entry',
        reason: 'NOT_FOUND',
      });
    const remaining = unnamedOn(fyo, content, input.account);
    if (
      !content.submitted ||
      content.cancelled ||
      content.fingerprint !== input.fingerprint ||
      !remaining.eq(entryAmount)
    )
      refuse(
        'CONFLICT',
        `${input.entry} changed since you read it (it was cancelled, or what it holds on ${input.account} is different). Read it again before matching.`,
        {
          field: 'fingerprint',
          reason: 'ENTRY_CHANGED',
          fingerprint: content.fingerprint,
          entryAmount: moneyToString(remaining),
        }
      );
    const ctx = await matchContext(fyo);
    const notMatchable = await entryNotMatchable(
      fyo,
      ModelNameEnum.JournalEntry,
      content,
      ctx.fa
    );
    if (notMatchable)
      refuse(
        'BUSINESS_RULE_VIOLATION',
        notMatchable === 'OPENING_ENTRY'
          ? `${input.entry} is the Opening Entry that starts the books: it is the assets' history, held by their openings, not depreciation to match.`
          : `${input.entry} credits a fixed asset account: it looks like a disposal, which can't be matched in this round. Leave it unreconciled, or ask an accountant.`,
        { field: 'entry', reason: 'NOT_MATCHABLE', notMatchable }
      );
    if (remaining.isZero())
      refuse(
        'BUSINESS_RULE_VIOLATION',
        `${input.entry} holds nothing naming no asset on ${input.account}.`,
        { field: 'entry', reason: 'NOTHING_TO_MATCH' }
      );
    const key = matchKey(input.entry, input.account);
    const latest = ctx.book.latest.get(key);
    if (latest?.action === 'matched') {
      const lapsed = !ctx.book.active.some((m) => m.id === latest.id);
      refuse(
        'BUSINESS_RULE_VIOLATION',
        lapsed
          ? `${input.entry} has a match on ${input.account} that no longer counts (${latest.id}). Take it back first, with a note; then match it again.`
          : `${input.entry} is already matched on ${input.account} (${latest.id}, by ${latest.decidedBy}). Take that match back first, with a note; then match it again.`,
        { field: 'entry', reason: 'MATCH_EXISTS', match: latest.id, lapsed }
      );
    }
    const total = allocations.reduce((s, a) => s.add(a.amount), zero);
    const month = content.date.slice(0, 7);
    const consequence = [];
    for (const [i, a] of allocations.entries()) {
      const field = `allocations[${i}].asset`;
      const asset = ctx.assets.find((x) => x.name === a.asset);
      if (!asset)
        refuse('NOT_FOUND', `${field}: there is no fixed asset ${a.asset}.`, {
          field,
          reason: 'NOT_FOUND',
          asset: a.asset,
        });
      if (asset!.accumulatedDepreciationAccount !== input.account)
        refuse(
          'VALIDATION_ERROR',
          `${field}: ${a.asset}'s accumulated depreciation account is ${
            asset!.accumulatedDepreciationAccount
          }, not ${input.account}.`,
          { field, reason: 'NOT_ON_ACCOUNT', asset: a.asset }
        );
      if (a.amount.isNegative() !== remaining.isNegative())
        refuse(
          'BUSINESS_RULE_VIOLATION',
          `allocations[${i}].amount: ${input.entry} ${
            remaining.isNegative()
              ? 'reverses depreciation (a debit)'
              : 'books depreciation (a credit)'
          } on ${input.account}, so every amount takes its sign.`,
          {
            field: `allocations[${i}].amount`,
            reason: 'MIXED_SIGNS',
            asset: a.asset,
          }
        );
      const state = ctx.states.get(asset!.name)!;
      const why = ineligibility(
        asset!,
        content.date,
        state,
        ctx.disposed.get(asset!.name)
      );
      if (why)
        refuse(
          'BUSINESS_RULE_VIOLATION',
          ineligibleWords(asset!.name, content.date, why, state, asset!),
          {
            field,
            reason: why,
            asset: a.asset,
            ...(why === 'DEPRECIATION_DRAFT_PENDING'
              ? { drafts: state.draftEntries }
              : why === 'ASSET_DRAFT_PENDING'
              ? { drafts: state.pendingEntries }
              : {}),
          }
        );
      const depreciable = asset!.cost.sub(asset!.residualValue);
      const after = state.booked.add(a.amount);
      const afterOpening = state.bookedBy.linked
        .add(state.bookedBy.matched)
        .add(a.amount);
      if (after.gt(depreciable) || afterOpening.isNegative())
        refuse(
          'BUSINESS_RULE_VIOLATION',
          after.gt(depreciable)
            ? `Matching ${moneyToString(a.amount)} to ${
                a.asset
              } would bring its depreciation to ${moneyToString(
                after
              )}, more than its cost less residual value (${moneyToString(
                depreciable
              )}).`
            : `Matching ${moneyToString(a.amount)} to ${
                a.asset
              } would reverse more than the depreciation booked for it after its start (${moneyToString(
                state.bookedBy.linked.add(state.bookedBy.matched)
              )}).`,
          {
            field: `allocations[${i}].amount`,
            reason: 'OVER_DEPRECIATED',
            asset: a.asset,
          }
        );
      if (a.amount.isPositive()) {
        const inMonth = await bookedInMonth(fyo, asset!, month, ctx.book);
        if (inMonth.entries.length && !acknowledge.includes('DUPLICATE_PERIOD'))
          refuse(
            'BUSINESS_RULE_VIOLATION',
            `${
              a.asset
            } already has depreciation booked for ${month} (${inMonth.entries
              .map((e) => `${e.entry}, ${moneyToString(e.amount)}`)
              .join('; ')}). If ${
              input.entry
            } is not a second booking of ${month}, confirm again with acknowledge ["DUPLICATE_PERIOD"].`,
            {
              field: 'acknowledge',
              reason: 'DUPLICATE_PERIOD',
              asset: a.asset,
              entries: inMonth.entries.map((e) => ({
                entry: e.entry,
                amount: moneyToString(e.amount),
                matched: e.matched,
              })),
            }
          );
      }
      consequence.push({
        asset: a.asset,
        amount: moneyToString(a.amount),
        bookedBefore: moneyToString(state.booked),
        bookedAfter: moneyToString(after),
      });
    }
    if (total.abs().gt(remaining.abs()))
      refuse(
        'BUSINESS_RULE_VIOLATION',
        `The allocations add up to ${moneyToString(total)}, more than ${
          input.entry
        } holds naming no asset on ${input.account} (${moneyToString(
          remaining
        )}).`,
        {
          field: 'allocations',
          reason: 'OVER_REMAINING',
          remaining: moneyToString(remaining),
        }
      );
    const { lockDate } = await getPeriodLock(fyo);
    const inClosedPeriod = !!lockDate && content.date <= lockDate;
    const stored = allocations.map((a) => ({
      asset: a.asset,
      amount: moneyString(a.amount),
    }));
    const actionId = await recordApproverAction(fyo, {
      action: 'match_fixed_asset_entry',
      approverId: input.approverId,
      approverKind: input.approverKind,
      reason: note,
      detail: {
        entry: input.entry,
        account: input.account,
        entryDate: content.date,
        entryAmount: moneyString(remaining),
        fingerprint: content.fingerprint,
        allocations: stored,
        acknowledged: acknowledge,
        inClosedPeriod,
        credential: input.credential,
      },
    });
    const row = await insertRow(fyo, {
      key,
      entry: input.entry,
      account: input.account,
      action: 'matched',
      allocations: JSON.stringify(stored),
      entryAmount: moneyString(remaining),
      entryDate: content.date,
      fingerprint: content.fingerprint,
      note,
      acknowledged: JSON.stringify(acknowledge),
      inClosedPeriod,
      decidedBy: input.approverId,
      approverKind: input.approverKind,
      credential: input.credential,
      actionId,
    });
    return {
      match: row,
      consequence: {
        assets: consequence,
        remainingAfter: moneyToString(remaining.sub(total)),
        inClosedPeriod,
      },
    };
  });
}

/**
 * Take back the match the person read (`input.match`), and only that one.
 *
 * Task fa6: at most one match stands on an entry and account (the latest
 * row there), however many assets it is split over, valid or lapsed. If it
 * isn't the one named, somebody decided there since the person read it: the
 * request is refused, saying what stands now, before the rules about assets
 * and drafts (they would describe a match the person hasn't seen). An id
 * from elsewhere gets the same answer, with nothing about that other match.
 * The named match is taken back even if whether it counts changed since: the
 * answer says what that did (`lapsed`, `consequence`).
 */
async function takeBack(fyo: Fyo, input: MatchInput, note: string) {
  // Refused, not taken as "the latest": a page opened before this rule is
  // the one likely to be old. Its own reason: such a page would word
  // REQUIRED as a Match's.
  if (!input.match)
    refuse(
      'VALIDATION_ERROR',
      `The request didn't say which match of ${input.entry} to take back (match: its id, as read). If this page was open before Pacioli was updated, copy your note, reload the page and take the match back again.`,
      { field: 'match', reason: 'MATCH_REQUIRED' }
    );
  return await withDbTransaction(fyo, async () => {
    const ctx = await matchContext(fyo);
    const key = matchKey(input.entry, input.account);
    const latest = ctx.book.latest.get(key);
    if (latest?.action !== 'matched') {
      // Who took back the one named: the decision right after it (another
      // match may have been made and taken back since).
      const rows = ctx.book.history.get(key) ?? [];
      const at = rows.findIndex(
        (r) => r.id === input.match && r.action === 'matched'
      );
      const gone = at < 0 ? undefined : rows[at + 1];
      refuse(
        'BUSINESS_RULE_VIOLATION',
        `${input.entry} has no match on ${input.account} to take back${
          gone
            ? `: ${gone.decidedBy} already took that one back${
                gone.decidedAt ? ` (${gone.decidedAt})` : ''
              }`
            : ''
        }.`,
        {
          field: 'match',
          reason: 'NOTHING_TO_UNDO',
          ...(gone
            ? { takenBackBy: gone.decidedBy, takenBackAt: gone.decidedAt }
            : {}),
        }
      );
    }
    const active = ctx.book.active.find((m) => m.id === latest!.id);
    if (latest!.id !== input.match)
      refuse(
        'CONFLICT',
        `The match of ${input.entry} on ${
          input.account
        } you read no longer stands. It is now matched to ${latest!.allocations
          .map((a) => `${a.asset} (${a.amount})`)
          .join(', ')} by ${latest!.decidedBy} (${latest!.id})${
          active ? '' : ', a match that no longer counts'
        }. Read it before you take that one back.`,
        {
          field: 'match',
          reason: 'MATCH_CHANGED',
          standing: {
            id: latest!.id,
            allocations: latest!.allocations,
            decidedBy: latest!.decidedBy,
            decidedAt: latest!.decidedAt,
            lapsed: !active,
          },
        }
      );
    const consequence = [];
    // A lapsed match counts nothing: taking it back changes no amount.
    for (const a of active?.amounts ?? []) {
      const asset = ctx.assets.find((x) => x.name === a.asset)!;
      const state = ctx.states.get(a.asset)!;
      // Core reading S3-1: a posted disposal took off the accumulated
      // depreciation this match counted; taking it back would leave the
      // disposed asset below 0, with no way to match it again.
      const disposedOn = ctx.disposed.get(a.asset);
      if (disposedOn && disposedOn >= latest!.entryDate)
        refuse(
          'BUSINESS_RULE_VIOLATION',
          `${a.asset} was disposed of on ${disposedOn}, and that disposal took off the depreciation this match counts. Cancel the disposal first; then take the match back.`,
          { field: 'entry', reason: 'ASSET_DISPOSED', asset: a.asset }
        );
      const pending = pendingDraft(state);
      if (pending)
        refuse(
          'BUSINESS_RULE_VIOLATION',
          ineligibleWords(a.asset, latest!.entryDate, pending, state, asset),
          {
            field: 'entry',
            reason: pending,
            asset: a.asset,
            drafts:
              pending === 'DEPRECIATION_DRAFT_PENDING'
                ? state.draftEntries
                : state.pendingEntries,
          }
        );
      // Core reading S3-2: the same floor as on confirm.
      if (
        state.bookedBy.linked
          .add(state.bookedBy.matched)
          .sub(a.amount)
          .isNegative()
      )
        refuse(
          'BUSINESS_RULE_VIOLATION',
          `Taking back the match of ${moneyToString(a.amount)} to ${
            a.asset
          } would leave less depreciation booked for it after its start than its matched reversals take off (${moneyToString(
            state.bookedBy.linked.add(state.bookedBy.matched).sub(a.amount)
          )}). Take back the reversal first.`,
          { field: 'entry', reason: 'OVER_DEPRECIATED', asset: a.asset }
        );
      const after = state.booked.sub(a.amount);
      if (after.gt(asset.cost.sub(asset.residualValue)))
        refuse(
          'BUSINESS_RULE_VIOLATION',
          `Taking back the reversal of ${moneyToString(
            a.amount.neg()
          )} would bring ${a.asset}'s depreciation to ${moneyToString(
            after
          )}, more than its cost less residual value. Take back the match of the entry it reverses first.`,
          { field: 'entry', reason: 'OVER_DEPRECIATED', asset: a.asset }
        );
      consequence.push({
        asset: a.asset,
        amount: moneyToString(a.amount),
        bookedBefore: moneyToString(state.booked),
        bookedAfter: moneyToString(after),
      });
    }
    const actionId = await recordApproverAction(fyo, {
      action: 'unmatch_fixed_asset_entry',
      approverId: input.approverId,
      approverKind: input.approverKind,
      reason: note,
      detail: {
        entry: input.entry,
        account: input.account,
        takesBack: latest!.id,
        lapsed: !active,
        credential: input.credential,
      },
    });
    const row = await insertRow(fyo, {
      key,
      entry: input.entry,
      account: input.account,
      action: 'unmatched',
      allocations: '[]',
      entryAmount: latest!.entryAmount,
      entryDate: latest!.entryDate,
      fingerprint: latest!.fingerprint,
      note,
      acknowledged: '[]',
      inClosedPeriod: latest!.inClosedPeriod,
      decidedBy: input.approverId,
      approverKind: input.approverKind,
      credential: input.credential,
      actionId,
    });
    return {
      match: row,
      takesBack: latest!.id,
      lapsed: !active,
      // Empty for a lapsed match: it counted nothing.
      consequence: { assets: consequence },
    };
  });
}

async function insertRow(
  fyo: Fyo,
  values: Record<string, unknown> & { key: string }
): Promise<ReturnType<typeof matchRowOut>> {
  const name = await nextMatchName(fyo, values.key);
  const doc = fyo.doc.getNewDoc(
    FIXED_ASSET_MATCH,
    { name, ...values } as DocValueMap,
    false
  );
  await doc.sync();
  return matchRowOut({
    id: name,
    key: values.key,
    entry: String(values.entry),
    account: String(values.account),
    action: values.action as MatchRow['action'],
    allocations: JSON.parse(
      String(values.allocations)
    ) as MatchRow['allocations'],
    entryAmount: String(values.entryAmount),
    entryDate: String(values.entryDate),
    fingerprint: String(values.fingerprint),
    note: String(values.note),
    acknowledged: JSON.parse(
      String(values.acknowledged)
    ) as MatchRow['acknowledged'],
    inClosedPeriod: !!values.inClosedPeriod,
    decidedBy: String(values.decidedBy),
    approverKind: String(values.approverKind),
    credential: String(values.credential),
    actionId: String(values.actionId),
    decidedAt: doc.created ? new Date(doc.created as Date).toISOString() : null,
  });
}

function ineligibleWords(
  asset: string,
  date: string,
  why: string,
  state: { draftEntries: string[]; pendingEntries: string[] },
  row: { openingDate: string | null; inServiceDate: string }
): string {
  switch (why) {
    case 'BEFORE_OPENING':
      return `${asset} was brought in with an opening on ${
        row.openingDate ?? ''
      }, so an entry dated ${date} is part of that opening, not depreciation after it.`;
    case 'BEFORE_IN_SERVICE':
      return `${asset} was put in use on ${row.inServiceDate}; it has no depreciation on ${date}.`;
    case 'ASSET_DISPOSED':
      return `${asset} has a posted disposal: a match can't change the depreciation that disposal took off. Leave the entry unreconciled, or ask an accountant.`;
    case 'ASSET_DRAFT_PENDING':
      return `${asset} is named in a draft not posted (${state.pendingEntries.join(
        ', '
      )}), such as its disposal. Post or discard it first: a match now would leave that draft as drafted before the match, and it would post so.`;
    default:
      return `${asset} has depreciation in a draft not posted (${state.draftEntries.join(
        ', '
      )}). Post or discard it first: a match now would make that draft book the same month twice.`;
  }
}
