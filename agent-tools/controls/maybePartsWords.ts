import { amountWords } from '../packs/lines';
import type { MaybeParts } from './duplicates';

/**
 * Issue 465: one VAT invoice on bills that can be its parts. Right or one too
 * many, by whether they have an item in common (finance-architect's words).
 */
export function maybePartsWords(
  { rest, both, currency, together }: MaybeParts,
  en: string,
  vi: string
): { en: string; vi: string } {
  const sum = (lang: 'en' | 'vi') =>
    `${amountWords(together ?? '0', lang)} ${currency}`;
  const items = both.join(', ');
  return both.length
    ? {
        en: `${en} have the same VAT invoice, and ${rest}, made without a goods receipt, has ${items} too, so some units may be entered twice. Did the supplier bill all of these units on that invoice? Before you change either bill, compare their lines and the sum, ${sum(
          'en'
        )}, VAT included, with the supplier's invoice. If it is more, ${rest} has too much: have your agent correct it.`,
        vi: `${vi} có cùng một hóa đơn GTGT, và ${rest}, không lập từ phiếu nhập kho, cũng có ${items}, nên có thể có hàng bị ghi hai lần. Nhà cung cấp có xuất tất cả số hàng này trên hóa đơn đó không? Trước khi sửa hóa đơn nào, hãy so sánh các dòng của chúng và tổng cộng ${sum(
          'vi'
        )}, đã gồm thuế GTGT, với hóa đơn của nhà cung cấp. Nếu nhiều hơn, ${rest} đang ghi thừa: hãy yêu cầu agent sửa.`,
      }
    : {
        en: `${en} have the same VAT invoice. That is right if they are parts of it: together they come to ${sum(
          'en'
        )}, VAT included. Compare that with the supplier's invoice.`,
        vi: `${vi} có cùng một hóa đơn GTGT. Như vậy là đúng nếu đó là các phần của hóa đơn: tổng cộng ${sum(
          'vi'
        )}, đã gồm thuế GTGT. Hãy so sánh với hóa đơn của nhà cung cấp.`,
      };
}
