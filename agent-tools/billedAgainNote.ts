/**
 * Issue 343: `billedAgain` beside a supplier's bill draft for units that a
 * debit note took off an earlier bill of the same receipt: which receipt, how
 * many, and which note. The person who approves sees that it is another bill
 * for the receipt, and why that is right. Read live, for display only: not in
 * contentHash, the snapshot or the signature.
 */
import type { Doc } from 'fyo/model/doc';
import type { Invoice } from 'models/baseModels/Invoice/Invoice';
import { billedAgainBy, neverBilled } from 'models/inventory/billedAgain';
import { goodsKey } from 'models/inventory/goodsBack';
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
/** Issue 364: some of the units were never on a bill. */
const PARTLY: HouseholdWords = {
  en: 'Another bill for {receipt}: {units}. Of these goods, {again} were taken off a bill by debit notes ({notes}), and {never} were never billed.',
  vi: 'Thêm một hóa đơn cho {receipt}: {units}. Trong số hàng chưa có hóa đơn, {again} đã được chứng từ trả lại hàng mua trừ khỏi hóa đơn trước ({notes}), và {never} chưa từng có hóa đơn.',
  pl: 'Kolejna faktura do {receipt}: {units}. Z towaru bez faktury {again} odjęły faktury korygujące ({notes}), a na {never} nigdy nie było faktury.',
};
const UNTOLD: HouseholdWords = {
  en: 'Another bill for {receipt}: {units}. Some of these goods were taken off a bill by debit notes ({notes}), and some may never have been billed.',
  vi: 'Thêm một hóa đơn cho {receipt}: {units}. Một phần số hàng này đã được chứng từ trả lại hàng mua trừ khỏi hóa đơn trước ({notes}), và một phần có thể chưa từng có hóa đơn.',
  pl: 'Kolejna faktura do {receipt}: {units}. Część tego towaru odjęły faktury korygujące ({notes}), a na część mogło nigdy nie być faktury.',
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
  const never = await neverBilled(doc.fyo, again.receipt, doc.name);
  const its = [
    ...new Set(((doc as Invoice).items ?? []).map((l) => goodsKey(l))),
  ].flatMap((key) => {
    const at = never.get(key);
    return at?.most ? [{ item: key.split('\u0000')[0], ...at }] : [];
  });
  const said = (of: (x: typeof its[number]) => number) =>
    its.map((x) => `${of(x)} × ${x.item}`).join(', ');
  const isTold = its.every((x) => x.least === x.most);
  return {
    ...again,
    ...(its.length && isTold
      ? {
          neverBilled: its.map((x) => ({ item: x.item, quantity: x.most })),
        }
      : {}),
    words: joinWords([
      fillReturnWords(!its.length ? AGAIN : isTold ? PARTLY : UNTOLD, {
        receipt: again.receipt,
        units: again.units.map((u) => `${u.quantity} × ${u.item}`).join(', '),
        notes: again.notes.join(', '),
        again: said((x) => Math.round((x.open - x.most) * 1000) / 1000),
        never: said((x) => x.most),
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
