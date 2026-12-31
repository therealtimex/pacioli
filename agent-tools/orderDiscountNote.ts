/**
 * Issues 379 and 474: a bill's discount, where its goods, or new ones for those
 * that went back, came with a goods receipt made from the purchase order. They
 * come in at the order's price, so the discount stays on goods received, not yet
 * invoiced, with the VAT where that is part of the cost. `orderDiscountLeft` at
 * Month end, only where all that is billed came: then nothing else is open.
 * No way out by cancelling: a discount can't be shared among several bills by
 * itself, so it is the accountant's. Read live, for display only.
 */
import type { Fyo } from 'fyo';
import { discountLeftByOrders } from 'models/inventory/otherPrice';
import type { LeftAtOtherPrice } from 'models/inventory/otherPrice';
import { fillReturnWords } from 'regional/vnHouseholdReturns';
import type { HouseholdWords } from 'regional/vnHouseholdTax';
import { amountIn, joinWords } from './lateBills';
import {
  abs,
  after,
  CLOSE,
  leftList,
  namedBy,
  NONE,
  OPEN,
  OPEN_AFTER,
  unnamedWords,
  unsureWords,
} from './otherPriceNote';
import type { LeftListOptions } from './orderVatNote';
import { BILLS } from './orderVatNote';
import type { OtherPricesLeft } from './viewTypes';

const COUNT: HouseholdWords = {
  en: 'Order receipts to check for a bill discount ({count})',
  vi: 'Kiểm tra chiết khấu trên hóa đơn đối với hàng nhập từ đơn mua hàng ({count})',
  pl: 'Rabaty z faktur do sprawdzenia przy przyjęciach z zamówień ({count})',
};
const TODO: HouseholdWords = {
  en: 'These goods came in at the purchase order price. The bill includes a discount that the receipt price doesn’t reflect. This difference doesn’t change what you owe the supplier. Don’t cancel anything or enter a debit note for this difference. Show this list and any earlier correction to your accountant{close}. If your accountant makes an entry, include the receipt or bill number in the remarks to help Month end match it.',
  vi: 'Hàng được nhập kho theo giá trên đơn mua hàng. Giá trên phiếu nhập kho chưa phản ánh khoản chiết khấu trên hóa đơn. Chênh lệch này không làm thay đổi số tiền phải trả nhà cung cấp. Đừng hủy chứng từ nào hoặc lập chứng từ điều chỉnh giảm của nhà cung cấp vì khoản chênh lệch này. Hãy cho kế toán xem danh sách này và mọi bút toán đã điều chỉnh trước đó{close}. Nếu kế toán lập bút toán điều chỉnh, hãy ghi số phiếu nhập kho hoặc số hóa đơn vào phần diễn giải để giúp Pacioli đối chiếu khi khóa sổ cuối tháng.',
  pl: 'Towar przyjęto po cenie z zamówienia. Cena na dokumencie przyjęcia nie uwzględnia rabatu z faktury. Ta różnica nie zmienia kwoty należnej dostawcy. Niczego nie anuluj ani nie wprowadzaj z tego powodu korekty zakupu. Pokaż księgowemu tę listę i wcześniejsze korekty{close}. Jeśli księgowy wprowadzi zapis korygujący, podaj w opisie numer przyjęcia lub faktury, aby ułatwić powiązanie zapisu przy zamknięciu miesiąca.',
};
/** Where its VAT is part of the cost: the amount is of both. */
const WITH_VAT: HouseholdWords = {
  en: 'The amount shown is the net effect of the discount and the VAT you can’t deduct.',
  vi: 'Số tiền hiển thị là phần chênh lệch còn lại sau khi tính cả chiết khấu và thuế GTGT không được khấu trừ.',
  pl: 'Podana kwota to różnica po uwzględnieniu zarówno rabatu, jak i VAT, którego nie można odliczyć.',
};
const TOO: Record<'high' | 'low', HouseholdWords> = {
  high: {
    en: 'The total recorded for these goods may be too high by this amount.',
    vi: 'Tổng giá trị đã ghi nhận cho số hàng này có thể cao hơn thực tế một khoản bằng số tiền trên.',
    pl: 'Łączna wartość ujęta w księgach dla tego towaru może być zawyżona o tę kwotę.',
  },
  low: {
    en: 'The total recorded for these goods may be too low by this amount.',
    vi: 'Tổng giá trị đã ghi nhận cho số hàng này có thể thấp hơn thực tế một khoản bằng số tiền trên.',
    pl: 'Łączna wartość ujęta w księgach dla tego towaru może być zaniżona o tę kwotę.',
  },
};
/** Once, below them all: a part can be with the goods that are gone. */
const WHERE: HouseholdWords = {
  en: 'Check how much is still in stock and how much has gone into the cost of goods sold or used.',
  vi: 'Hãy kiểm tra phần còn trong giá trị hàng tồn kho và phần đã tính vào giá vốn hàng bán hoặc chi phí khi sử dụng hàng.',
  pl: 'Sprawdź, jaka część różnicy pozostaje w wartości zapasów, a jaka obciąża koszt sprzedanych lub zużytych towarów.',
};

/** Month end's list; not the goods receipts that another list has. */
export async function orderDiscountLeft(
  fyo: Fyo,
  toDate: string,
  options: LeftListOptions
): Promise<OtherPricesLeft | null> {
  const found = await discountLeftByOrders(fyo, toDate, options.read);
  const its =
    found?.receipts.filter(
      (x) =>
        !x.receipt.receipts.some((r) =>
          options.isSaid(r, !x.isUnsure && !x.moves.length)
        )
    ) ?? [];
  if (!found || !its.length) return null;
  const { account, unnamed } = found;
  const leftWords = (x: LeftAtOtherPrice) =>
    x.isUnsure ? unsureWords(x) : after(x).length ? OPEN_AFTER : OPEN;
  return leftList(fyo, {
    ...{ its, account, isYearEnd: options.isYearEnd },
    listed: its.slice(0, options.limit),
    summary: () => fillReturnWords(COUNT, { count: String(its.length) }),
    todo: joinWords([
      fillReturnWords(TODO, { close: options.isYearEnd ? CLOSE : NONE }),
      WHERE,
      ...unnamedWords(fyo, unnamed),
    ]),
    words: (x) => [
      fillReturnWords(BILLS, { bills: x.receipt.invoices.join(', ') }),
      fillReturnWords(leftWords(x), {
        amount: amountIn(fyo, abs(x.amount)),
        account,
        entries: namedBy(x),
      }),
      ...(x.isUnsure
        ? []
        : [
            ...(x.receipt.discountLeft?.hasVat ? [WITH_VAT] : []),
            TOO[x.amount.isNegative() ? 'low' : 'high'],
          ]),
    ],
  });
}
