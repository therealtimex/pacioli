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
 */
import type { Fyo } from 'fyo';
import { withDbTransaction } from 'models/dbTransaction';
import { organizationTypeOn } from 'models/organizationType';
import {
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

/** Refused unless the company is an S corporation on `day`. */
export async function requireSCorpOn(
  fyo: Fyo,
  day: string,
  nothing = ''
): Promise<void> {
  const type = await organizationTypeOn(fyo, day);
  if (type === S_CORP) return;
  throw new AgentToolError(
    'BUSINESS_RULE_VIOLATION',
    `This company is not an S corporation on ${day} (organizationType: ${
      type ?? 'none'
    }); shareholders are recorded for a US S corporation (s-corp) only.${
      nothing ? ` ${nothing}` : ''
    }`,
    { reason: 'NOT_AN_S_CORP', organizationType: type, day }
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

/** A change before a later recorded one for the same party is refused. */
function requireInOrder(
  rows: ShareholdingRow[],
  party: string,
  effectiveFrom: string
) {
  const later = rows.find(
    (r) => r.party === party && r.effectiveFrom > effectiveFrom
  );
  if (later)
    throw new AgentToolError(
      'BUSINESS_RULE_VIOLATION',
      `${party} already has a change recorded from ${later.effectiveFrom} (${later.shares} shares), after ${effectiveFrom}: record changes in date order, so the later one isn't overwritten. ${NOTHING}`,
      {
        reason: 'SHAREHOLDING_OUT_OF_ORDER',
        party,
        laterFrom: later.effectiveFrom,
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
    requireInOrder(rows, from, effectiveFrom);
    requireInOrder(rows, to, effectiveFrom);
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
    requireInOrder(rows, party, effectiveFrom);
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
  return { kind, date: input.date, changes, changed: true, actionId };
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
  };
}> {
  const rows = await shareholdingHistory(fyo);
  if (!rows.length && (await organizationTypeOn(fyo, today)) !== S_CORP)
    return {};
  const held = holdingsOn(rows, today);
  return {
    shareholding: {
      asOf: today,
      shareholders: [...held].map(([party, shares]) => ({ party, shares })),
      totalShares: [...held.values()].reduce((s, v) => s + v, 0),
      history: rows.map(shareholdingView),
    },
  };
}
