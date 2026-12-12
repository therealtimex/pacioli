import { Doc } from 'fyo/model/doc';
import { reportingPack, US_HOA } from 'models/statements/packWords';
import { HoaError } from './errors';
import { isoDay } from './units';

/**
 * Pacioli (#104 P3a): a homeowners' association's unit (or lot). Product/UX
 * words-104 W5 and words-p3a. Only on the association's books; a share is
 * a percent between 0 and 100 with at most 4 decimals; no two unit owners
 * from the same date (OWNERS_OUT_OF_ORDER, worded by Product/UX r186b).
 */
export class PropertyUnit extends Doc {
  share?: number | null;
  owners?: Doc[];

  async validate() {
    await super.validate();
    if ((await reportingPack(this.fyo)) !== US_HOA)
      throw new HoaError(
        'NOT_AN_ASSOCIATION',
        "Units are for a homeowners' or condo association's books; this company isn't one (Settings, Type of organization).",
        'name'
      );
    const share = this.share;
    if (share !== null && share !== undefined && String(share) !== '') {
      const n = Number(share);
      const exact = Math.round(n * 10000) / 10000;
      if (!Number.isFinite(n) || n < 0 || n > 100 || Math.abs(exact - n) > 1e-9)
        throw new HoaError(
          'SHARE_OUT_OF_RANGE',
          `${this.name as string}'s share is ${String(
            share
          )}%; a share is from 0% to 100%, with at most 4 decimals. Correct it. Nothing was saved.`,
          'share'
        );
    }
    const byDate = new Map<string, string[]>();
    for (const row of this.owners ?? []) {
      // core r140: a withdrawn change no longer holds its date.
      if (row.withdrawn) continue;
      const d = isoDay(row.fromDate);
      byDate.set(d, [...(byDate.get(d) ?? []), String(row.party ?? '')]);
    }
    for (const [date, parties] of [...byDate].sort())
      if (parties.length > 1)
        throw new HoaError(
          'OWNERS_OUT_OF_ORDER',
          // core r140 (#104 follow-up; Product/UX words-r186b): the owner
          // already recorded from that date is named first.
          `${this.name as string}'s owner from ${date} is already ${
            parties[0]
          }. Pick another date. Nothing was saved.`,
          'owners'
        );
  }
}
