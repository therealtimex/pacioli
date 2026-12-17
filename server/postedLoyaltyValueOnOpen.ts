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
  keepWaitingTillValues,
  PostedLoyaltyBackfill,
} from 'models/baseModels/Invoice/postedLoyaltyValue';
import { restorePostedPrograms } from 'models/baseModels/Invoice/postedProgram';
import { backupBeforeRepair } from './writeOffRepairOnOpen';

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

/**
 * Task lp1 (Refs #178): and every till sale still waiting for its session
 * whose points' value isn't kept, from its own saved figures. Under the same
 * rules: only an empty value, and never stops the open. Done here, before any
 * close or approval, so a session counted or approved before this release
 * still posts under what was signed.
 */
export async function waitingTillValuesOnOpen(
  fyo: Fyo,
  dbPath: string
): Promise<void> {
  try {
    const { kept, unproven } = await keepWaitingTillValues(fyo);
    for (const { name, value } of kept)
      console.log(
        `[pacioli] redeemed points: ${name}, waiting for its till session, ` +
          `keeps the ${fyo.pesa(value).round(2)} its saved totals say its ` +
          'points were worth'
      );
    for (const name of unproven)
      console.warn(
        `[pacioli] redeemed points: ${name}, waiting for its till session: ` +
          "its saved totals don't tell what its points were worth; read at " +
          "the program's point value today"
      );
  } catch (error) {
    const detail = error instanceof Error ? error.message : String(error);
    console.warn(
      `[pacioli] redeemed points: the till sales waiting in ${dbPath} were ` +
        `not read (${detail}); the next open tries again`
    );
  }
}

/**
 * Issue 201: and before both, each posted sale whose loyalty program an older
 * version overwrote with the customer's later one gets its own back, from its
 * point entries. It changes a stored value, so the file is backed up first
 * (`backups/<file>_before-loyalty-program-repair_<open time>.books.db`);
 * nothing to change, nothing written and no backup. Never stops the open: the
 * next one tries again.
 */
export async function postedProgramsOnOpen(
  fyo: Fyo,
  dbPath: string
): Promise<void> {
  try {
    let backup = '';
    const restored = await restorePostedPrograms(fyo, () => {
      backup = backupBeforeRepair(dbPath, 'loyalty-program-repair');
    });
    if (restored.length)
      console.log(
        `[pacioli] loyalty program: ${restored.length} posted sale(s) ` +
          `repaired; backup ${backup}`
      );
    for (const { name, was, program } of restored)
      console.log(
        `[pacioli] loyalty program: ${name} posted in ${program}, and has it ` +
          `back (an earlier version had saved ${was ?? 'none'} over it)`
      );
  } catch (error) {
    const detail = error instanceof Error ? error.message : String(error);
    console.warn(
      `[pacioli] loyalty program: posted sales not checked on opening ` +
        `${dbPath} (${detail}); the next open tries again`
    );
  }
}
