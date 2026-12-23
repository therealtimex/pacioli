/**
 * Issue 330: `keptVat` beside a supplier's bill draft whose receipt had
 * another bill, cancelled after a sale that keeps its VAT. The bill puts that
 * VAT back on the goods in stock (models/inventory/keptVat.ts), and the note
 * says so; or it can't be told where it belongs, and the note says that. Read
 * live, for display only: not in contentHash, the snapshot or the signature.
 */
import type { Doc } from 'fyo/model/doc';
import type { Invoice } from 'models/baseModels/Invoice/Invoice';
import { keptVat, placeKey } from 'models/inventory/keptVat';
import {
  receiptDiscountParts,
  receiptOf,
} from 'models/inventory/receiptDiscount';
import { ModelNameEnum } from 'models/types';
import { fillReturnWords } from 'regional/vnHouseholdReturns';
import type { HouseholdWords } from 'regional/vnHouseholdTax';
import { amountIn, joinWords } from './lateBills';
import { moneyToString } from './money';
import type { KeptVatView } from './viewTypes';

const FILLS: HouseholdWords = {
  en: 'Bill {old} was cancelled, but {documents} kept its VAT in their cost. That left the goods in stock {amount} too low. This bill puts that amount back on them, not in the cost of sales again.',
  vi: 'Hóa đơn {old} đã bị hủy, nhưng {documents} vẫn giữ thuế GTGT của hóa đơn đó trong giá vốn. Vì vậy giá trị hàng còn lại bị ghi thiếu {amount}. Hóa đơn này ghi bù số đó vào hàng tồn kho, không tính lại vào giá vốn hàng bán.',
  pl: 'Faktura {old} została anulowana, ale jej VAT pozostał w koszcie dokumentów: {documents}. Dlatego wartość towaru w magazynie jest za niska o {amount}. Ta faktura dodaje tę kwotę do zapasów, a nie ponownie do kosztu sprzedaży.',
};
/** Less VAT than the cancelled bill, for the goods sold. */
const LESS: HouseholdWords = {
  en: 'It also takes {less} off the cost of sales, because it has less VAT for the goods sold than the cancelled bill.',
  vi: 'Hóa đơn này cũng giảm giá vốn hàng bán {less}, vì thuế GTGT của số hàng đã bán ít hơn so với hóa đơn đã hủy.',
  pl: 'Zmniejsza też koszt sprzedaży o {less}, bo ma mniej VAT na sprzedany towar niż anulowana faktura.',
};
const CANT_TELL: HouseholdWords = {
  en: "Bill {old} was cancelled, but {documents} kept its VAT in their cost. Pacioli can't work out how much of it is missing from the goods in stock. So this bill can count part of the VAT in the cost of sales twice. Ask your accountant before you approve it.",
  vi: 'Hóa đơn {old} đã bị hủy, nhưng {documents} vẫn giữ thuế GTGT của hóa đơn đó trong giá vốn. Pacioli không tính được giá trị hàng còn lại bị ghi thiếu bao nhiêu. Vì vậy hóa đơn này có thể tính một phần thuế GTGT vào giá vốn hàng bán hai lần. Hãy hỏi kế toán trước khi duyệt.',
  pl: 'Faktura {old} została anulowana, ale jej VAT pozostał w koszcie dokumentów: {documents}. Pacioli nie potrafi obliczyć, ile go brakuje w wartości towaru w magazynie. Dlatego ta faktura może policzyć część VAT w koszcie sprzedaży dwa razy. Zanim ją zatwierdzisz, zapytaj księgowego.',
};
const CANT_TELL_MANY: HouseholdWords = {
  en: "Bills {old} were cancelled, but {documents} kept their VAT in their cost. Pacioli can't work out how much of it is missing from the goods in stock. So this bill can count part of the VAT in the cost of sales twice. Ask your accountant before you approve it.",
  vi: 'Các hóa đơn {old} đã bị hủy, nhưng {documents} vẫn giữ thuế GTGT của các hóa đơn đó trong giá vốn. Pacioli không tính được giá trị hàng còn lại bị ghi thiếu bao nhiêu. Vì vậy hóa đơn này có thể tính một phần thuế GTGT vào giá vốn hàng bán hai lần. Hãy hỏi kế toán trước khi duyệt.',
  pl: 'Faktury {old} zostały anulowane, ale ich VAT pozostał w koszcie dokumentów: {documents}. Pacioli nie potrafi obliczyć, ile go brakuje w wartości towaru w magazynie. Dlatego ta faktura może policzyć część VAT w koszcie sprzedaży dwa razy. Zanim ją zatwierdzisz, zapytaj księgowego.',
};

const NAMED = 5;
const list = (names: string[]) =>
  names.slice(0, NAMED).join(', ') + (names.length > NAMED ? ', …' : '');

export async function keptVatNote(doc: Doc): Promise<KeptVatView | null> {
  if (
    doc.schemaName !== ModelNameEnum.PurchaseInvoice ||
    doc.submitted ||
    doc.cancelled ||
    doc.isReturn
  )
    return null;
  const { fyo } = doc;
  const invoice = doc as Invoice;
  const receipt = await receiptOf(invoice);
  const kept = receipt ? await keptVat(fyo, receipt, invoice) : null;
  if (!kept) return null;
  const parts = await receiptDiscountParts(invoice);
  const filled = new Set(
    parts
      .filter((p) => p.outs)
      .map((p) => placeKey(p.item, p.location, p.batch))
  );
  let amount = fyo.pesa(0);
  let unknown = kept.unknown.length > 0;
  for (const [key, at] of kept.at) {
    if (!filled.has(key)) unknown = true;
    else for (const x of at.outs) amount = amount.add(x.has);
  }
  const fills = amount.isPositive() && !amount.isZero();
  if (!fills && !unknown) return null;
  // Above 0: what the bill takes off the cost of what is gone. Said only of
  // sales: goods used are on an account of their own.
  const less = parts.reduce((a, p) => a.add(p.sold), fyo.pesa(0));
  const allSold = parts.every((p) =>
    p.outs
      ? p.outs.every((x) => x.out.referenceType === ModelNameEnum.Shipment)
      : p.sold.isZero()
  );
  const named = {
    old: list(kept.bills),
    documents: list(kept.documents.map((d) => d.name)),
  };
  return {
    bills: kept.bills,
    documents: kept.documents,
    amount: fills ? moneyToString(amount) : null,
    unknown,
    words: joinWords([
      ...(fills
        ? [fillReturnWords(FILLS, { ...named, amount: amountIn(fyo, amount) })]
        : []),
      ...(fills && allSold && less.isPositive() && !less.isZero()
        ? [fillReturnWords(LESS, { less: amountIn(fyo, less) })]
        : []),
      ...(unknown
        ? [
            fillReturnWords(
              kept.bills.length > 1 ? CANT_TELL_MANY : CANT_TELL,
              named
            ),
          ]
        : []),
    ]),
  };
}

/** `{ keptVat }` for an answer, only when there is something to say. */
export async function keptVatField(
  doc: Doc
): Promise<{ keptVat?: KeptVatView }> {
  const note = await keptVatNote(doc);
  return note ? { keptVat: note } : {};
}
