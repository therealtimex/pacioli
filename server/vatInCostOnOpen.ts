/* eslint-disable no-console */
/**
 * Issue 287: when the server opens a company, a posted bill whose VAT is in
 * its cost, and that lost its mark for it in an older build, gets it back from
 * its ledger (models/baseModels/Invoice/vatInCost.ts, `restoreVatInCost`).
 * Without it, a debit note on that bill would take its VAT off 133.
 *
 * It only fills empty values, so no backup is taken: no value that existed is
 * changed, and no ledger row is touched. It never stops the open; what fails
 * is logged, and the next open tries again.
 */
import type { Fyo } from 'fyo';
import { restoreVatInCost } from 'models/baseModels/Invoice/vatInCost';

export async function vatInCostOnOpen(
  fyo: Fyo,
  dbPath: string
): Promise<string[]> {
  try {
    const found = await restoreVatInCost(fyo);
    if (found.length)
      console.log(
        `[pacioli] VAT in the cost: ${found.length} bill(s) marked again ` +
          `from their ledger (${found.join(', ')})`
      );
    return found;
  } catch (error) {
    const detail = error instanceof Error ? error.message : String(error);
    console.warn(
      `[pacioli] VAT in the cost: not read on opening ${dbPath} (${detail}); ` +
        'the next open tries again'
    );
    return [];
  }
}
