/**
 * Issue 326: whether a posted bill can be cancelled and entered again so
 * that its VAT goes where the goods went. Its cancel alone doesn't say so: it
 * goes through beside a sale that has to stay (an invoice, a till, goods
 * brought back), which keeps its share, and the bill entered again would
 * count that share twice. Read-only.
 */
import type { Fyo } from 'fyo';
import { ValidationError } from 'fyo/utils/errors';
import type { PurchaseInvoice } from 'models/baseModels/PurchaseInvoice/PurchaseInvoice';
import { ModelNameEnum } from 'models/types';
import { assertCancelCosts } from './costsTaken';
import type { KeepsCost } from './costsTaken';
import { LaterDocumentsError } from './stockWorth';
import { liveYearMoves } from './yearMoveEntries';

/** Why it has to stay as it is; null: it can be entered again. */
export type BillStays =
  /** Its discount before tax can't be entered in Pacioli. */
  | { why: 'DISCOUNT' }
  | { why: 'PAID'; by: string[] }
  | { why: 'NOTED'; by: string[] }
  /** Entries of issue 301 move its part to another year. */
  | { why: 'MOVED'; by: string[] }
  /** These counted it, and have to stay. */
  | { why: 'COUNTED'; by: KeepsCost[] }
  /** Its cancel is refused for something else, in the cancel's words. */
  | { why: 'REFUSED'; message: string };

export async function whyBillStays(
  fyo: Fyo,
  name: string
): Promise<BillStays | null> {
  const bill = (await fyo.doc.getDoc(ModelNameEnum.PurchaseInvoice, name, {
    skipDocumentCache: true,
  })) as PurchaseInvoice;
  if (!bill.getTotalDiscount().isZero()) return { why: 'DISCOUNT' };
  const paid = (await bill.getLinkedPayments())
    .filter((p) => p.submitted && !p.cancelled)
    .map((p) => String(p.name));
  if (paid.length) return { why: 'PAID', by: paid };
  const notes = (await fyo.db.getAllRaw(ModelNameEnum.PurchaseInvoice, {
    fields: ['name'],
    filters: { returnAgainst: name, submitted: true, cancelled: false },
    orderBy: 'name',
    order: 'asc',
  })) as { name: string }[];
  if (notes.length) return { why: 'NOTED', by: notes.map((n) => n.name) };
  const moves = await liveYearMoves(fyo, name);
  if (moves.length) return { why: 'MOVED', by: moves.map((m) => m.name) };
  try {
    await bill.assertNothingStands();
    const keeps = await assertCancelCosts(bill);
    return keeps.length ? { why: 'COUNTED', by: keeps } : null;
  } catch (e) {
    if (e instanceof LaterDocumentsError) {
      const keeps = e.keeps as KeepsCost[];
      if (keeps.length) return { why: 'COUNTED', by: keeps };
      // The cancel names the others, in order; they are made again after it.
      if (e.cancelFirst.length) return null;
    }
    if (!(e instanceof ValidationError)) throw e;
    return { why: 'REFUSED', message: e.message };
  }
}
