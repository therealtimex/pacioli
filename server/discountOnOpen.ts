/* eslint-disable no-console */
/**
 * Issue 302: when the server opens a company, a posted bill whose discount
 * went where its goods were, and that lost its mark for it in an older build,
 * gets it back from its rows (models/inventory/receiptDiscount.ts,
 * `restoreDiscountOnGoods`). Without it, a debit note on that bill would put
 * the discount back on the cost of goods sold.
 *
 * As `vatInCostOnOpen`: it only fills empty values, so no backup is taken, and
 * it never stops the open; what fails is logged, and the next open tries again.
 */
import type { Fyo } from 'fyo';
import { restoreDiscountOnGoods } from 'models/inventory/receiptDiscount';

export async function discountOnOpen(
  fyo: Fyo,
  dbPath: string
): Promise<string[]> {
  try {
    const found = await restoreDiscountOnGoods(fyo);
    if (found.length)
      console.log(
        `[pacioli] discount on the goods: ${found.length} bill(s) marked ` +
          `again from their rows (${found.join(', ')})`
      );
    return found;
  } catch (error) {
    const detail = error instanceof Error ? error.message : String(error);
    console.warn(
      `[pacioli] discount on the goods: not read on opening ${dbPath} ` +
        `(${detail}); the next open tries again`
    );
    return [];
  }
}
