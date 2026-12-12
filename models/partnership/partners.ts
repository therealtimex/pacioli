/**
 * Pacioli (#100 P1, core r115; team/core-dev/plan-100-partnership.md §3, the
 * lead's L-2): a partnership's partners and their shares, by day.
 *
 * - **Stored:** each change the owner records is one table, every partner
 *   from one day (`effectiveFrom`): their share of profit and of losses, in
 *   hundredths of a percent (60% is 6000), and their type (general,
 *   limited or an LLC member). One PartnerShare row per partner, all with
 *   the change's approver action id. Rows are never rewritten; the owner
 *   withdraws the latest change (agent-tools/partners.ts).
 * - **On a day** the partners are the latest change in force that day
 *   (the latest day on or before it, then the later recorded). A partner
 *   not in it has left: their last day is the day before.
 * - **Each change adds up to 100%,** of profit and of losses, so every day
 *   with partners does (agent-tools/partners.ts refuses otherwise).
 * - **The year's split by days** comes with P2 (the close): "the Form 1065
 *   instructions (2025), 'How Income Is Shared Among Partners': for each
 *   change in a partner's interest, the partnership will either allocate
 *   its items using a proration method or a closing-of-the-books method";
 *   Pacioli prorates by days and says so (Q-100-P1, for the preparer).
 */
import type { Fyo } from 'fyo';
import { storedCalendarDate } from 'utils/dates';

export const PARTNER_SHARE = 'PartnerShare';
export const PARTNER_TYPES = ['general', 'limited', 'llc-member'] as const;
export type PartnerType = typeof PARTNER_TYPES[number];
/** 100% in hundredths of a percent. */
export const WHOLE = 10000;

export interface PartnerShareRow {
  name: string;
  seq: number;
  party: string;
  profitShare: number;
  lossShare: number;
  partnerType: PartnerType;
  effectiveFrom: string;
  approverId: string;
  reason: string;
  actionId: string;
  withdrawn: boolean;
}

export interface PartnerLine {
  party: string;
  profitShare: number;
  lossShare: number;
  partnerType: PartnerType;
}

/** One recorded change: every partner from its day. */
export interface PartnerChange {
  /** Its approver action id (how the owner names it to withdraw it). */
  change: string;
  effectiveFrom: string;
  partners: PartnerLine[];
  approverId: string;
  reason: string;
  /** The order it was recorded in (its first row's). */
  seq: number;
}

const isoOf = (v: unknown): string =>
  v instanceof Date
    ? storedCalendarDate(v) ?? ''
    : String(v ?? '').slice(0, 10);

/** The rows (withdrawn ones left out unless asked), as recorded. */
export async function partnerShareHistory(
  fyo: Fyo,
  withWithdrawn = false
): Promise<PartnerShareRow[]> {
  if (!fyo.schemaMap[PARTNER_SHARE]) return [];
  const rows = (await fyo.db.getAllRaw(PARTNER_SHARE, {
    fields: [
      'name',
      'party',
      'profitShare',
      'lossShare',
      'partnerType',
      'effectiveFrom',
      'approverId',
      'reason',
      'actionId',
      'withdrawn',
    ],
  })) as Record<string, unknown>[];
  return rows
    .map(
      (r): PartnerShareRow => ({
        name: String(r.name),
        seq: Number(r.name),
        party: String(r.party),
        profitShare: Number(r.profitShare ?? 0),
        lossShare: Number(r.lossShare ?? 0),
        partnerType: String(r.partnerType) as PartnerType,
        effectiveFrom: isoOf(r.effectiveFrom),
        approverId: String(r.approverId ?? ''),
        reason: String(r.reason ?? ''),
        actionId: String(r.actionId ?? ''),
        withdrawn: Boolean(r.withdrawn),
      })
    )
    .filter((r) => withWithdrawn || !r.withdrawn)
    .sort((a, b) => a.seq - b.seq);
}

/** The changes, oldest day first (then as recorded). */
export function partnerChanges(rows: PartnerShareRow[]): PartnerChange[] {
  const byAction = new Map<string, PartnerChange>();
  for (const r of rows) {
    let c = byAction.get(r.actionId);
    if (!c) {
      c = {
        change: r.actionId,
        effectiveFrom: r.effectiveFrom,
        partners: [],
        approverId: r.approverId,
        reason: r.reason,
        seq: r.seq,
      };
      byAction.set(r.actionId, c);
    }
    c.partners.push({
      party: r.party,
      profitShare: r.profitShare,
      lossShare: r.lossShare,
      partnerType: r.partnerType,
    });
  }
  return [...byAction.values()].sort((a, b) =>
    a.effectiveFrom === b.effectiveFrom
      ? a.seq - b.seq
      : a.effectiveFrom < b.effectiveFrom
      ? -1
      : 1
  );
}

/** The change in force on `day`, or null when no partners are recorded by then. */
export function partnersOn(
  changes: PartnerChange[],
  day: string
): PartnerChange | null {
  let found: PartnerChange | null = null;
  for (const c of changes) if (c.effectiveFrom <= day) found = c;
  return found;
}

/** The first day `party` is a partner, or null when never. */
export function firstPartnerDay(
  changes: PartnerChange[],
  party: string
): string | null {
  return (
    changes.find((c) => c.partners.some((p) => p.party === party))
      ?.effectiveFrom ?? null
  );
}

/** A share in words: 6000 → "60%", 3334 → "33.34%". */
export function percentWords(hundredths: number): string {
  const whole = Math.floor(hundredths / 100);
  const rest = hundredths % 100;
  return rest ? `${whole}.${String(rest).padStart(2, '0')}%` : `${whole}%`;
}

const TYPE_WORDS: Record<PartnerType, string> = {
  general: 'general',
  limited: 'limited',
  'llc-member': 'LLC member',
};

/** A partner's line in words: "A (general) 60% of profit and losses". */
export function partnerLineWords(p: PartnerLine): string {
  const share =
    p.profitShare === p.lossShare
      ? `${percentWords(p.profitShare)} of profit and losses`
      : `${percentWords(p.profitShare)} of profit, ${percentWords(
          p.lossShare
        )} of losses`;
  return `${p.party} (${TYPE_WORDS[p.partnerType] ?? p.partnerType}) ${share}`;
}

const dayBefore = (d: string) => {
  const x = new Date(`${d}T00:00:00.000Z`);
  x.setUTCDate(x.getUTCDate() - 1);
  return x.toISOString().slice(0, 10);
};

/**
 * r115b: the last day of a partner who has left by `day` (was a partner on
 * an earlier change in force and isn't one on `day`); null for a partner
 * that day or someone never one before it.
 */
export function partnerLeftBy(
  changes: PartnerChange[],
  party: string,
  day: string
): string | null {
  let lastDay: string | null = null;
  let was = false;
  for (const c of changes) {
    if (c.effectiveFrom > day) break;
    const is = c.partners.some((p) => p.party === party);
    if (was && !is) lastDay = dayBefore(c.effectiveFrom);
    if (is) lastDay = null;
    was = is;
  }
  return was ? null : lastDay;
}

/** Who a change leaves out of the change before it, with their last day. */
export function partnersLeaving(
  before: PartnerChange | null,
  change: { effectiveFrom: string; partners: PartnerLine[] }
): { party: string; lastDay: string }[] {
  if (!before) return [];
  return before.partners
    .filter((p) => !change.partners.some((x) => x.party === p.party))
    .map((p) => ({ party: p.party, lastDay: dayBefore(change.effectiveFrom) }));
}

/**
 * The split of a year by days when the shares change during it, said once
 * for get_partners (P1) and the close (P2). 26 CFR 1.706-4(a)(3)(iii): the
 * interim closing method unless the partners agree to proration, and (f):
 * that agreement is dated, written and kept with the books (core-dev-2's
 * reading, Product/UX words-p2 S3-4). #123 (task p123): the close stays by
 * days; the Form 1065 preview uses the year's recorded method
 * (agent-tools/partnershipAllocation.ts), an interim closing by default.
 */
export const SPLIT_METHOD_NOTE =
  "When the shares change during a year, Pacioli's year-end close splits the books' result by days. The Form 1065 preview splits the year at each change instead (an interim closing of the books, the default under the section 706 regulations), unless the owner records that the partners selected proration by days in writing for that year. Your US preparer checks which the return uses.";

/**
 * A change in words: "From 2025-07-01: A (general) 50% of profit and
 * losses, B (general) 50% of profit and losses. Partner C left on
 * 2025-06-30: no share from 2025-07-01."
 */
export function changeWords(
  change: { effectiveFrom: string; partners: PartnerLine[] },
  before: PartnerChange | null
): string {
  const leaving = partnersLeaving(before, change)
    .map(
      (l) =>
        ` ${l.party} left on ${l.lastDay}: no share from ${change.effectiveFrom}. Their capital stays on Partners' Capital until it's paid out; a payout names them.`
    )
    .join('');
  return `From ${change.effectiveFrom}: ${change.partners
    .map(partnerLineWords)
    .join(', ')}.${leaving}`;
}
