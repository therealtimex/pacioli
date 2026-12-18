/**
 * Issue 221 (the lead's condition 3): `receiptDiscount` on an approval's
 * answer, beside the signed posting: why a Vietnamese purchase invoice made
 * from a receipt posts to stock and to the cost of goods sold. The posting
 * the approval signs holds those rows; this says how they were split. Read
 * live, for display only: not in contentHash, the snapshot, the posting or
 * the signature. A draft's split is what posting it now gives; a posted
 * invoice's is what it posted.
 */
import type { Fyo } from 'fyo';
import type { Invoice } from 'models/baseModels/Invoice/Invoice';
import { receiptDiscountParts } from 'models/inventory/receiptDiscount';
import { ModelNameEnum } from 'models/types';
import { moneyToString } from './money';
import type { ReceiptDiscount } from './viewTypes';

/** `{ receiptDiscount }` for a purchase invoice with one; else nothing. */
export async function withReceiptDiscount(
  fyo: Fyo,
  approval: { schemaName: string; name: string }
): Promise<{ receiptDiscount?: ReceiptDiscount }> {
  const { schemaName, name } = approval;
  if (
    schemaName !== ModelNameEnum.PurchaseInvoice ||
    !(await fyo.db.exists(schemaName, name))
  )
    return {};
  const doc = (await fyo.doc.getDoc(schemaName, name, {
    skipDocumentCache: true,
  })) as Invoice;
  const parts = await receiptDiscountParts(doc);
  if (!parts.length) return {};
  return {
    receiptDiscount: {
      receipt: parts[0].receipt,
      posted: Boolean(doc.submitted),
      rows: parts.map((p) => ({
        item: p.item,
        location: p.location,
        units: p.units,
        left: p.left,
        discount: moneyToString(p.discount),
        inStock: moneyToString(p.inStock),
        sold: moneyToString(p.sold),
      })),
    },
  };
}
