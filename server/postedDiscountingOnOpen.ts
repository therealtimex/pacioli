/* eslint-disable no-console */
/**
 * Task pd1 (Refs #167): when the server opens a company, every posted invoice
 * with no stored `postedDiscounting` (posted before this release, or by an
 * older build since) gets the discounting it posted with, read from its
 * ledger rows, then its stored totals (models/baseModels/Invoice/
 * postedDiscounting.ts).
 *
 * - Nothing empty (every open after the first): one query per invoice
 *   table, nothing written, nothing logged.
 * - It only fills empty values, so no backup is taken: no value that existed
 *   is changed, and no ledger row is touched.
 * - It never stops the open. An invoice that can't be read stays empty, is
 *   named in the log line, and reads as before (from its stored totals); the
 *   next open tries it again. Any other failure is logged the same way.
 */
import type { Fyo } from 'fyo';
import {
  backfillPostedDiscounting,
  PostedDiscountingBackfill,
} from 'models/baseModels/Invoice/postedDiscounting';

export async function postedDiscountingOnOpen(
  fyo: Fyo,
  dbPath: string
): Promise<PostedDiscountingBackfill | null> {
  let result: PostedDiscountingBackfill;
  try {
    result = await backfillPostedDiscounting(fyo);
  } catch (error) {
    const detail = error instanceof Error ? error.message : String(error);
    console.warn(
      `[pacioli] posted discounting: not read on opening ${dbPath} (${detail}); ` +
        'invoices read as before, and the next open tries again'
    );
    return null;
  }

  if (result.written || result.failed.length) {
    const counts = Object.entries(result.counts)
      .map(([key, n]) => `${key}: ${n}`)
      .join(', ');
    console.log(
      `[pacioli] posted discounting: ${result.written} invoice(s) read in ` +
        `${result.ms} ms (${counts || 'none'})` +
        (result.ledgerNotTotals.length
          ? `; ledger kept over totals: ${result.ledgerNotTotals.join(', ')}`
          : '')
    );
  }
  for (const f of result.failed) {
    console.warn(
      `[pacioli] posted discounting: ${f.name} left empty, read as before ` +
        `(${f.error}); the next open tries again`
    );
  }
  return result;
}
