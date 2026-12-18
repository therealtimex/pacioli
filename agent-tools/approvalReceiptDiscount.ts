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
import {
  ReceiptDiscountPart,
  receiptDiscountParts,
} from 'models/inventory/receiptDiscount';
import {
  CORRECTION_LINK,
  correctionPlan,
  debitNotesLess,
} from 'models/inventory/receiptDiscountCorrection';
import { calendarDateString } from 'models/posting/postingContent';
import { ModelNameEnum } from 'models/types';
import { moneyToString } from './money';
import type { ReceiptDiscount } from './viewTypes';

/** `{ receiptDiscount }` for a purchase invoice with one; else nothing. */
export async function withReceiptDiscount(
  fyo: Fyo,
  approval: { schemaName: string; name: string }
): Promise<{ receiptDiscount?: ReceiptDiscount }> {
  const { schemaName, name } = approval;
  if (schemaName === ModelNameEnum.JournalEntry)
    return withCorrection(fyo, name);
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
  return view(parts, Boolean(doc.submitted));
}

/**
 * Issue 221, condition 5: a journal entry correcting an invoice posted
 * before issue 221. A draft's split is what posting it now gives (none if
 * posting it now would be refused: the gate says why); a posted one's is
 * what it posted.
 */
async function withCorrection(
  fyo: Fyo,
  name: string
): Promise<{ receiptDiscount?: ReceiptDiscount }> {
  if (!(await fyo.db.exists(ModelNameEnum.JournalEntry, name))) return {};
  const entry = await fyo.doc.getDoc(ModelNameEnum.JournalEntry, name, {
    skipDocumentCache: true,
  });
  const invoice = entry.get(CORRECTION_LINK) as string | undefined;
  if (!invoice) return {};
  const posted = Boolean(entry.submitted || entry.cancelled);
  let parts: ReceiptDiscountPart[];
  if (posted) {
    const doc = (await fyo.doc.getDoc(
      ModelNameEnum.PurchaseInvoice,
      invoice
    )) as Invoice;
    parts = await receiptDiscountParts(doc, {
      storedIn: { schemaName: ModelNameEnum.JournalEntry, name },
      less: await debitNotesLess(fyo, invoice),
    });
  } else {
    const date =
      calendarDateString(entry.get('date')) ??
      String(entry.get('date')).slice(0, 10);
    try {
      parts = (await correctionPlan(fyo, invoice, date, name)).parts;
    } catch {
      return {};
    }
  }
  if (!parts.length) return {};
  return view(parts, Boolean(entry.submitted), invoice);
}

function view(
  parts: ReceiptDiscountPart[],
  posted: boolean,
  corrects?: string
): { receiptDiscount: ReceiptDiscount } {
  return {
    receiptDiscount: {
      receipt: parts[0].receipt,
      posted,
      ...(corrects ? { corrects } : {}),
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
