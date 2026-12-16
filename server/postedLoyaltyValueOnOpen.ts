/* eslint-disable no-console */
/**
 * Task ly1 (Refs #176): when the server opens a company, every posted sale
 * that redeemed points and has no stored `postedLoyaltyValue` (posted before
 * this release, or by an older build since) gets what its points were worth,
 * proven on its ledger rows (models/baseModels/Invoice/postedLoyaltyValue.ts).
 *
 * - Nothing empty (every open after the first): one query, nothing written,
 *   nothing logged.
 * - It only fills empty values, so no backup is taken: no value that existed
 *   is changed, and no ledger row is touched.
 * - It never stops the open. A sale that can't be read stays empty, is named
 *   in the log, reads as before (at today's point value), and the next open
 *   tries it again. Any other failure is logged the same way.
 */
import type { Fyo } from 'fyo';
import {
  backfillPostedLoyaltyValues,
  PostedLoyaltyBackfill,
} from 'models/baseModels/Invoice/postedLoyaltyValue';

export async function postedLoyaltyValueOnOpen(
  fyo: Fyo,
  dbPath: string
): Promise<PostedLoyaltyBackfill | null> {
  let result: PostedLoyaltyBackfill;
  try {
    result = await backfillPostedLoyaltyValues(fyo);
  } catch (error) {
    const detail = error instanceof Error ? error.message : String(error);
    console.warn(
      `[pacioli] redeemed points: not read on opening ${dbPath} (${detail}); ` +
        'sales read as before, and the next open tries again'
    );
    return null;
  }

  if (result.written) {
    const counts = Object.entries(result.counts)
      .map(([key, n]) => `${key}: ${n}`)
      .join(', ');
    console.log(
      `[pacioli] redeemed points: the value of ${result.written} past ` +
        `redemption(s) read in ${result.ms} ms (${counts})`
    );
  }
  for (const u of result.unknown) {
    console.warn(
      `[pacioli] redeemed points: ${u.name}: its ledger doesn't tell what its ` +
        `points were worth (${u.reason}); read at the program's point value today`
    );
  }
  for (const f of result.failed) {
    console.warn(
      `[pacioli] redeemed points: ${f.name} left empty, read as before ` +
        `(${f.error}); the next open tries again`
    );
  }
  return result;
}
