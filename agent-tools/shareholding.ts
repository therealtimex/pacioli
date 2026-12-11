/**
 * Pacioli (#101 part 1, tools r152; plan-101-scorp.md §2, the lead's
 * decision 1): an S corporation's shareholders, written by the approver
 * only (POST /api/approvals/settings `shareholding`, recorded as an
 * approver action, as microTaxGroup). Agents read them
 * (get_shareholders) and never write ownership; nothing here posts.
 *
 * One change per request, in one transaction:
 * - `issued`: `shares` more for `party` from `date` (incorporation, new
 *   stock);
 * - `transferred`: `shares` from `from` to `to`, sold on `date`. The
 *   seller is a shareholder on the day of the sale (Instructions for Form
 *   1120-S (2025), "Shareholder's Pro Rata Share Items"), so both new
 *   counts are held from the next day;
 * - `correction`: `party` holds exactly `shares` from `date` (0: none), to
 *   put a recorded count right or record a redemption.
 *
 * Refused in words, with nothing changed: a company that isn't an S
 * corporation on the day the new counts are held from, a party that
 * doesn't exist, a count that isn't a whole number, a seller holding fewer
 * shares than sold, and a change dated before a party's later recorded one
 * (record changes in date order: rows are never rewritten).
 *
 * r152b (Product/UX r152 S2-2, the lead's decision): the owner withdraws
 * a party's latest change (`withdrawShareholding`, recorded; the rows stay,
 * marked withdrawn, and are no longer read), one at a time, latest first,
 * so an earlier change can be put in and the later ones recorded again.
 * Any party may be a shareholder (S4-2): its Customer/Supplier role isn't
 * read.
 */
import type { Fyo } from 'fyo';
import { companyToday } from 'models/companyTimeZone';
import { withDbTransaction } from 'models/dbTransaction';
import {
  organizationTypeDef,
  organizationTypeHistory,
  organizationTypeOn,
} from 'models/organizationType';
import {
  changesLatestFirst,
  changeWords,
  holdingsOn,
  SHAREHOLDING,
  SHAREHOLDING_KINDS,
  shareholdingHistory,
  shareholdingView,
  ShareholdingKind,
  ShareholdingRow,
  transferEffectiveFrom,
} from 'models/sCorp/shareholding';
import { ModelNameEnum } from 'models/types';
import { AgentToolError, fieldError } from './errors';
import { recordApproverAction } from './selfApproval';

const NOTHING = 'Nothing was changed.';
export const S_CORP = 's-corp';
/** The most shares one change records (a sanity bound, not a rule). */
export const MAX_SHARES = 1_000_000_000;

/**
 * A type in words ("a C corporation", "an S corporation"), the id kept for
 * `details`. agent r209 (verifier r159 S4): "an" before a vowel, and before
 * a capital letter said with one (S, F, H, L, M, N, R, X standing alone or
 * in initials: "an S corporation", "an LLC").
 */
export function typeWords(type: string | null): string {
  if (!type) return 'of no organization type';
  const label = organizationTypeDef(type)?.label ?? type;
  const an = /^([AEIOU]|[FHLMNRSX](?![a-z]))/.test(label);
  return `${an ? 'an' : 'a'} ${label}`;
}

/**
 * The first day on or after `day` that the company is an S corporation
 * (a recorded or held change into it), else null.
 */
export async function sCorpFromOnOrAfter(
  fyo: Fyo,
  day: string
): Promise<string | null> {
  if ((await organizationTypeOn(fyo, day)) === S_CORP) return day;
  const days = [
    ...new Set(
      (await organizationTypeHistory(fyo))
        .map((h) => h.effectiveFrom)
        .filter((d) => d > day)
    ),
  ].sort();
  for (const d of days)
    if ((await organizationTypeOn(fyo, d)) === S_CORP) return d;
  return null;
}

/**
 * Refused unless the company is an S corporation on `day`. r152b
 * (Product/UX r152 S3): the days and the type in words, as ui r154 does
 * for a household; the ids stay in `details`.
 */
export async function requireSCorpOn(
  fyo: Fyo,
  day: string,
  nothing = ''
): Promise<void> {
  const type = await organizationTypeOn(fyo, day);
  if (type === S_CORP) return;
  const sFrom = await sCorpFromOnOrAfter(fyo, day);
  const today = await companyToday(fyo);
  const was = day < today ? 'was' : 'is';
  const then = sFrom
    ? ` it is an S corporation from ${sFrom}. Record shareholders from ${sFrom} or a later day.`
    : ' shareholders are recorded for an S corporation only, from the day it is one.';
  throw new AgentToolError(
    'BUSINESS_RULE_VIOLATION',
    `On ${day} this company ${was} ${typeWords(type)};${then}${
      nothing ? ` ${nothing}` : ''
    }`,
    {
      reason: 'NOT_AN_S_CORP',
      organizationType: type,
      day,
      sCorporationFrom: sFrom,
    }
  );
}

export interface ShareholdingInput {
  kind: string;
  date: string;
  party?: string;
  from?: string;
  to?: string;
  shares: number;
}

async function requireParty(fyo: Fyo, field: string, name: unknown) {
  if (typeof name !== 'string' || !name.trim())
    throw fieldError(field, `name the shareholder (a party). ${NOTHING}`);
  if (!(await fyo.db.exists(ModelNameEnum.Party, name)))
    throw fieldError(
      field,
      `"${name}" is not a party in this company: add the shareholder as a party first. ${NOTHING}`,
      'NOT_FOUND'
    );
  return name;
}

function requireShares(shares: unknown, min: number): number {
  if (
    typeof shares !== 'number' ||
    !Number.isInteger(shares) ||
    shares < min ||
    shares > MAX_SHARES
  )
    throw fieldError(
      'shareholding.shares',
      `${String(
        shares
      )} is not a number of shares: give a whole number from ${min} to ${MAX_SHARES.toLocaleString(
        'en-US'
      )}. ${NOTHING}`
    );
  return shares;
}

/**
 * A change before a later recorded one for the same party is refused.
 * r152b (S2-2, S4-1): the refusal names the later changes in words, latest
 * first, and says to withdraw them first.
 */
function requireInOrder(
  rows: ShareholdingRow[],
  party: string,
  effectiveFrom: string,
  date: string
) {
  const later = changesLatestFirst(rows).filter(
    (c) => c.parties.includes(party) && c.effectiveFrom > effectiveFrom
  );
  if (later.length)
    throw new AgentToolError(
      'BUSINESS_RULE_VIOLATION',
      `${party} already has ${
        later.length === 1 ? 'a change' : 'changes'
      } that count${
        later.length === 1 ? 's' : ''
      } after ${effectiveFrom}: ${later
        .map((c) => c.words)
        .join('; ')}. Rows are never rewritten: withdraw ${
        later.length === 1 ? 'it' : 'them, latest first,'
      } (withdrawShareholding), record the change of ${date}, then record ${
        later.length === 1 ? 'it' : 'them'
      } again. ${NOTHING}`,
      {
        reason: 'SHAREHOLDING_OUT_OF_ORDER',
        party,
        laterFrom: later[later.length - 1].effectiveFrom,
        withdrawFirst: later.map((c) => c.change),
      }
    );
}

export interface ShareholdingChange {
  party: string;
  before: number;
  shares: number;
  effectiveFrom: string;
}

export async function setShareholding(
  fyo: Fyo,
  input: ShareholdingInput & {
    approverId: string;
    approverKind: 'human' | 'delegate';
    reason: string;
  }
): Promise<{
  kind: ShareholdingKind;
  date: string;
  changes: ShareholdingChange[];
  changed: boolean;
  actionId: string | null;
  /** r152b: what was recorded, in words (S4-1: a sale's day and the day it counts from). */
  words: string;
}> {
  if (!(SHAREHOLDING_KINDS as readonly string[]).includes(input.kind))
    throw fieldError(
      'shareholding.kind',
      `"${
        input.kind
      }" is not a change of shareholding (${SHAREHOLDING_KINDS.join(
        ', '
      )}). ${NOTHING}`
    );
  const kind = input.kind as ShareholdingKind;
  const rows = await shareholdingHistory(fyo);
  const changes: ShareholdingChange[] = [];

  if (kind === 'transferred') {
    const from = await requireParty(fyo, 'shareholding.from', input.from);
    const to = await requireParty(fyo, 'shareholding.to', input.to);
    if (from === to)
      throw fieldError(
        'shareholding.to',
        `a transfer goes from one shareholder to another, and both are ${from}. ${NOTHING}`
      );
    const shares = requireShares(input.shares, 1);
    const effectiveFrom = transferEffectiveFrom(input.date);
    await requireSCorpOn(fyo, effectiveFrom, NOTHING);
    // What each holds at the end of the sale's day.
    const held = holdingsOn(rows, input.date);
    const sellerHas = held.get(from) ?? 0;
    if (sellerHas < shares)
      throw new AgentToolError(
        'BUSINESS_RULE_VIOLATION',
        `${from} holds ${sellerHas} share${sellerHas === 1 ? '' : 's'} on ${
          input.date
        }, so can't transfer ${shares}. ${NOTHING}`,
        {
          reason: 'SHARES_NOT_HELD',
          party: from,
          held: sellerHas,
          shares,
          date: input.date,
        }
      );
    requireInOrder(rows, from, effectiveFrom, input.date);
    requireInOrder(rows, to, effectiveFrom, input.date);
    changes.push(
      {
        party: from,
        before: sellerHas,
        shares: sellerHas - shares,
        effectiveFrom,
      },
      {
        party: to,
        before: held.get(to) ?? 0,
        shares: (held.get(to) ?? 0) + shares,
        effectiveFrom,
      }
    );
  } else {
    const party = await requireParty(fyo, 'shareholding.party', input.party);
    const shares = requireShares(input.shares, kind === 'issued' ? 1 : 0);
    const effectiveFrom = input.date;
    await requireSCorpOn(fyo, effectiveFrom, NOTHING);
    requireInOrder(rows, party, effectiveFrom, input.date);
    const before = holdingsOn(rows, effectiveFrom).get(party) ?? 0;
    const after = kind === 'issued' ? before + shares : shares;
    if (after > MAX_SHARES) requireShares(after, 0);
    if (kind === 'correction' && after === before)
      return {
        kind,
        date: input.date,
        changes: [],
        changed: false,
        actionId: null,
        words: `Nothing changed: ${party} already holds ${after} share${
          after === 1 ? '' : 's'
        } from ${effectiveFrom}.`,
      };
    changes.push({ party, before, shares: after, effectiveFrom });
  }

  const actionId = await withDbTransaction(fyo, async () => {
    const id = await recordApproverAction(fyo, {
      action: 'set_shareholding',
      approverId: input.approverId,
      approverKind: input.approverKind,
      reason: input.reason,
      detail: { kind, date: input.date, changes },
    });
    for (const c of changes)
      await fyo.doc
        .getNewDoc(SHAREHOLDING, {
          party: c.party,
          shares: c.shares,
          effectiveFrom: c.effectiveFrom,
          kind,
          changeDate: input.date,
          approverId: input.approverId,
          reason: input.reason,
          actionId: id,
        })
        .sync();
    return id;
  });
  return {
    kind,
    date: input.date,
    changes,
    changed: true,
    actionId,
    words: `Recorded ${recordedWords(kind, input.date, changes)}.`,
  };
}

/** The change just recorded, in words. */
function recordedWords(
  kind: ShareholdingKind,
  date: string,
  changes: ShareholdingChange[]
): string {
  const [a, b] = changes;
  if (kind === 'transferred')
    return `a transfer of ${a.before - a.shares} share${
      a.before - a.shares === 1 ? '' : 's'
    } from ${a.party} to ${b.party} on ${date}, which counts from ${
      a.effectiveFrom
    }: the seller holds the shares on the day of the sale. From ${
      a.effectiveFrom
    } ${a.party} holds ${a.shares} and ${b.party} ${b.shares}`;
  if (kind === 'issued')
    return `an issue of ${a.shares - a.before} share${
      a.shares - a.before === 1 ? '' : 's'
    } to ${a.party} on ${date}: ${a.party} holds ${a.shares} from ${date}`;
  return `a correction: ${a.party} holds ${a.shares} share${
    a.shares === 1 ? '' : 's'
  } from ${date} (${a.before} before)`;
}

/** A change still in force, with whether the owner may withdraw it now. */
export function withdrawableChanges(rows: ShareholdingRow[]) {
  const changes = changesLatestFirst(rows);
  return changes.map((c) => ({
    change: c.change,
    kind: c.kind,
    changeDate: c.changeDate,
    effectiveFrom: c.effectiveFrom,
    parties: c.parties,
    words: c.words,
    // The latest change of every party it touches.
    withdrawable: c.parties.every(
      (p) => changes.find((x) => x.parties.includes(p)) === c
    ),
  }));
}

/**
 * r152b (S2-2): withdraw one change (named by its approver action id, as
 * GET shows it), only while it is the latest change of every party it
 * touches. Recorded as approver action `withdraw_shareholding` (who, why,
 * what); the rows stay, marked withdrawn, and are no longer read.
 */
export async function withdrawShareholding(
  fyo: Fyo,
  input: {
    change: string;
    approverId: string;
    approverKind: 'human' | 'delegate';
    reason: string;
  }
): Promise<{
  change: string;
  changed: boolean;
  actionId: string | null;
  words: string;
}> {
  const rows = await shareholdingHistory(fyo);
  const list = withdrawableChanges(rows);
  const c = list.find((x) => x.change === input.change);
  if (!c) {
    const all = await shareholdingHistory(fyo, true);
    if (all.some((r) => r.actionId === input.change && r.withdrawn))
      return {
        change: input.change,
        changed: false,
        actionId: null,
        words: `Nothing changed: ${changeWords(
          all.filter((r) => r.actionId === input.change)
        )} was already withdrawn.`,
      };
    throw fieldError(
      'withdrawShareholding.change',
      `"${input.change}" is not a shareholding change in force (GET settings shareholding.changes lists them, latest first). ${NOTHING}`,
      'NOT_FOUND'
    );
  }
  if (!c.withdrawable) {
    const first = list.filter(
      (x) =>
        x !== c &&
        x.parties.some((p) => c.parties.includes(p)) &&
        (x.effectiveFrom > c.effectiveFrom ||
          (x.effectiveFrom === c.effectiveFrom &&
            list.indexOf(x) < list.indexOf(c)))
    );
    throw new AgentToolError(
      'BUSINESS_RULE_VIOLATION',
      `Changes are withdrawn latest first: ${first
        .map((x) => x.words)
        .join('; ')} came after ${c.words}. Withdraw ${
        first.length === 1 ? 'that' : 'those, latest first,'
      } first. ${NOTHING}`,
      {
        reason: 'SHAREHOLDING_NOT_LATEST',
        change: c.change,
        withdrawFirst: first.map((x) => x.change),
      }
    );
  }
  const own = rows.filter((r) => (r.actionId ?? `row-${r.seq}`) === c.change);
  const actionId = await withDbTransaction(fyo, async () => {
    const id = await recordApproverAction(fyo, {
      action: 'withdraw_shareholding',
      approverId: input.approverId,
      approverKind: input.approverKind,
      reason: input.reason,
      detail: {
        change: c.change,
        kind: c.kind,
        changeDate: c.changeDate,
        effectiveFrom: c.effectiveFrom,
        rows: own.map((r) => ({ party: r.party, shares: r.shares })),
      },
    });
    for (const r of own)
      await fyo.db.update(SHAREHOLDING, {
        name: r.name,
        withdrawn: true,
        withdrawnBy: input.approverId,
        withdrawnReason: input.reason,
        withdrawActionId: id,
      });
    return id;
  });
  return {
    change: c.change,
    changed: true,
    actionId,
    words: `Withdrew ${c.words}. The rows stay in the history, marked withdrawn.`,
  };
}

/** For GET /api/approvals/settings: the shareholders on a day (S corporations only). */
export async function shareholdingSettings(
  fyo: Fyo,
  today: string
): Promise<{
  shareholding?: {
    asOf: string;
    shareholders: { party: string; shares: number }[];
    totalShares: number;
    history: ReturnType<typeof shareholdingView>[];
    changes: ReturnType<typeof withdrawableChanges>;
  };
}> {
  const rows = await shareholdingHistory(fyo);
  const all = await shareholdingHistory(fyo, true);
  if (!all.length && (await organizationTypeOn(fyo, today)) !== S_CORP)
    return {};
  const held = holdingsOn(rows, today);
  return {
    shareholding: {
      asOf: today,
      shareholders: [...held].map(([party, shares]) => ({ party, shares })),
      totalShares: [...held.values()].reduce((s, v) => s + v, 0),
      history: all.map(shareholdingView),
      // r152b: the changes in force, latest first, and which can be
      // withdrawn now.
      changes: withdrawableChanges(rows),
    },
  };
}
