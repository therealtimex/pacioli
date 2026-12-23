/**
 * Issue 343: `billedAgain` beside a supplier's bill draft for units that a
 * debit note took off an earlier bill of the same receipt: which receipt, how
 * many, and which note. The person who approves sees that it is another bill
 * for the receipt, and why that is right. Read live, for display only: not in
 * contentHash, the snapshot or the signature.
 */
import type { Doc } from 'fyo/model/doc';
import type { Invoice } from 'models/baseModels/Invoice/Invoice';
import { billedAgainBy } from 'models/inventory/billedAgain';
import { ModelNameEnum } from 'models/types';
import { fillReturnWords } from 'regional/vnHouseholdReturns';
import type { HouseholdWords } from 'regional/vnHouseholdTax';
import { joinWords } from './lateBills';
import type { BilledAgainView } from './viewTypes';

const AGAIN: HouseholdWords = {
  en: 'Billed again from {receipt}: {units}. Debit notes that took these units off: {notes}.',
  vi: 'Hóa đơn này tính lại hàng của {receipt}: {units}. Chứng từ trả lại hàng mua đã trừ số hàng này: {notes}.',
  pl: 'Ponownie zafakturowano z {receipt}: {units}. Faktury korygujące, które wcześniej odjęły te jednostki: {notes}.',
};
const BEFORE: HouseholdWords = {
  en: 'Billed again before: {bills}.',
  vi: 'Đã tính lại trước đó: {bills}.',
  pl: 'Wcześniej zafakturowano ponownie: {bills}.',
};

export async function billedAgainNote(
  doc: Doc
): Promise<BilledAgainView | null> {
  if (
    doc.schemaName !== ModelNameEnum.PurchaseInvoice ||
    doc.submitted ||
    doc.cancelled
  )
    return null;
  const again = await billedAgainBy(doc as Invoice);
  if (!again) return null;
  return {
    ...again,
    words: joinWords([
      fillReturnWords(AGAIN, {
        receipt: again.receipt,
        units: again.units.map((u) => `${u.quantity} × ${u.item}`).join(', '),
        notes: again.notes.join(', '),
      }),
      ...(again.before.length
        ? [fillReturnWords(BEFORE, { bills: again.before.join(', ') })]
        : []),
    ]),
  };
}

/** `{ billedAgain }` for an answer, only when it bills units again. */
export async function billedAgainField(
  doc: Doc
): Promise<{ billedAgain?: BilledAgainView }> {
  const note = await billedAgainNote(doc);
  return note ? { billedAgain: note } : {};
}
