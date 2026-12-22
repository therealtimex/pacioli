/**
 * Pacioli (issue 265, task co1 round 2 step 4): the members' written
 * agreements, as the owner stated them. Business with an official member
 * counts as with members only under one (Law 17/2023 Art. 4), so a sale
 * marked "with a member":
 * - on a day an agreement covers: with members;
 * - on another day, for a member with an agreement recorded: with others;
 * - for a member with none recorded: not known yet, so the year has no
 *   split until the owner says.
 *
 * The owner may also say that there is nothing in writing with a member in
 * a fiscal year. That is a row of the same table, for exactly that year,
 * but no agreement: the two are always read apart.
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

export interface Agreements {
  written: Agreement[];
  /** Fiscal years with nothing in writing: `began` and `ended` are its days. */
  nothing: Agreement[];
}

/** The fiscal year a "nothing in writing" row is about, as it is named. */
export const yearOfNothing = (a: Agreement): string => a.began.slice(0, 4);

const day = (v: unknown) => (v ? calendarDateString(v) ?? '' : '');

/** What isn't withdrawn, by member and first day. */
export async function agreementsInForce(fyo: Fyo): Promise<Agreements> {
  if (!fyo.schemaMap[COOPERATIVE_AGREEMENT])
    return { written: [], nothing: [] };
  const rows = (await fyo.db.getAllRaw(COOPERATIVE_AGREEMENT, {
    fields: [
      'name',
      'party',
      'began',
      'ended',
      'nothingInWriting',
      'approverId',
      'reason',
      'actionId',
    ],
    filters: { withdrawn: false },
  })) as Record<string, unknown>[];
  const read = (of: typeof rows) =>
    of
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
  return {
    written: read(rows.filter((r) => !r.nothingInWriting)),
    nothing: read(rows.filter((r) => !!r.nothingInWriting)),
  };
}

const covering = (of: readonly Agreement[], party: string, date: string) =>
  of.find(
    (a) => a.party === party && a.began <= date && (!a.ended || date <= a.ended)
  ) ?? null;

/** The written agreement that covers `party` on `date`, or null. */
export const writtenOn = (
  agreements: Agreements,
  party: string,
  date: string
) => covering(agreements.written, party, date);

/** The year with nothing in writing with `party` that `date` is in, or null. */
export const nothingOn = (
  agreements: Agreements,
  party: string,
  date: string
) => covering(agreements.nothing, party, date);

export type AgreementOn = 'covered' | 'outside' | 'none';

/**
 * Whether an agreement covers `party` on `date`; `none`: nobody has said. A
 * member with any written agreement is `outside` on other days already, so
 * "nothing in writing" only changes one with none.
 */
export function agreementOn(
  agreements: Agreements,
  party: string,
  date: string
): AgreementOn {
  if (writtenOn(agreements, party, date)) return 'covered';
  return agreements.written.some((a) => a.party === party) ||
    nothingOn(agreements, party, date)
    ? 'outside'
    : 'none';
}

/** The row in force for `party` that shares a day with a new one. */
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
