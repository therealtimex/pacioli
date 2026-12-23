/* eslint-disable no-console */
/**
 * Issue 301: when the server opens a company, the entries that move a late
 * bill's part to another year, and that lost which bill they are for in an
 * older build, get it back (models/inventory/yearMoveEntries.ts,
 * `restoreYearMoves`): posted ones from their stock rows, drafts from the call
 * that drafted them. Without it, the bill could be cancelled from under them,
 * a draft posted alone, or a second set drafted. An entry that the older build
 * cancelled first loses the stock rows it left (`dropCancelledYearMoveStock`).
 *
 * As `discountOnOpen`: it only fills empty values, or finishes a cancel, so no
 * backup is taken, and it never stops the open; what fails is logged, and the
 * next open tries again.
 */
import type { Fyo } from 'fyo';
import {
  dropCancelledYearMoveStock,
  restoreYearMoves,
} from 'models/inventory/yearMoveEntries';

export async function yearMovesOnOpen(
  fyo: Fyo,
  dbPath: string
): Promise<string[]> {
  try {
    const dropped = await dropCancelledYearMoveStock(fyo);
    if (dropped.length)
      console.log(
        `[pacioli] late bills: the stock rows of ${dropped.length} cancelled ` +
          `entries taken away (${dropped.join(', ')})`
      );
    const found = await restoreYearMoves(fyo);
    if (found.length)
      console.log(
        `[pacioli] late bills: ${found.length} entries marked ` +
          `again (${found.join(', ')})`
      );
    return found;
  } catch (error) {
    const detail = error instanceof Error ? error.message : String(error);
    console.warn(
      `[pacioli] late bills: entries not read on opening ${dbPath} ` +
        `(${detail}); the next open tries again`
    );
    return [];
  }
}
