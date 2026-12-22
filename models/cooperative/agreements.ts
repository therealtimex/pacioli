/**
 * Pacioli (issue 265, task co1 round 2 step 4): the members' written
 * agreements, as the owner stated them. Business with an official member
 * counts as with members only under one (Law 17/2023 Art. 4), so a sale
 * marked "with a member":
 * - on a day an agreement covers: with members;
 * - on another day, for a member with an agreement recorded: with others;
 * - for a member with none recorded: not known yet, so the year has no
 *   split until the owner says.
 */
import type { Fyo } from 'fyo';
import { calendarDateString } from 'models/posting/postingContent';

export const COOPERATIVE_AGREEMENT = 'CooperativeAgreement';

export interface Agreement {
  row: string;
  change: string;
  party: string;
  /** First and last day, both counted; `ended` empty while it stands. */
  began: string;
  ended: string;
  approverId: string;
  reason: string;
}

const day = (v: unknown) => (v ? calendarDateString(v) ?? '' : '');

/** The agreements not withdrawn, by member and first day. */
export async function agreementsInForce(fyo: Fyo): Promise<Agreement[]> {
  if (!fyo.schemaMap[COOPERATIVE_AGREEMENT]) return [];
  const rows = (await fyo.db.getAllRaw(COOPERATIVE_AGREEMENT, {
    fields: [
      'name',
      'party',
      'began',
      'ended',
      'approverId',
      'reason',
      'actionId',
    ],
    filters: { withdrawn: false },
  })) as Record<string, unknown>[];
  return rows
    .map((r) => ({
      row: String(r.name),
      change: String(r.actionId ?? ''),
      party: String(r.party ?? ''),
      began: day(r.began),
      ended: day(r.ended),
      approverId: String(r.approverId ?? ''),
      reason: String(r.reason ?? ''),
    }))
    .sort(
      (a, b) =>
        a.party.localeCompare(b.party) ||
        a.began.localeCompare(b.began) ||
        Number(a.row) - Number(b.row)
    );
}

export type AgreementOn = 'covered' | 'outside' | 'none';

/** Whether an agreement covers `party` on `date`; `none`: none recorded. */
export function agreementOn(
  agreements: readonly Agreement[],
  party: string,
  date: string
): AgreementOn {
  const theirs = agreements.filter((a) => a.party === party);
  if (!theirs.length) return 'none';
  return theirs.some((a) => a.began <= date && (!a.ended || date <= a.ended))
    ? 'covered'
    : 'outside';
}

/** The agreement in force for `party` that shares a day with a new one. */
export function overlapping(
  agreements: readonly Agreement[],
  next: { party: string; began: string; ended?: string }
): Agreement | null {
  return (
    agreements.find(
      (a) =>
        a.party === next.party &&
        (!next.ended || a.began <= next.ended) &&
        (!a.ended || next.began <= a.ended)
    ) ?? null
  );
}
