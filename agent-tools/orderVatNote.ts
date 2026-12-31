/**
 * Issue 474: VAT that can't be deducted, where a goods receipt and its bill are
 * both made from the purchase order (models/inventory/orderVat.ts). `orderVat`
 * on the goods receipt's draft, its approval and in a batch, before it happens;
 * `orderVatLeft` at Month end, what it left. The bill's own page says it where
 * the goods came first (vatInCost.ts `notTied`).
 * Read live, for display only: not in contentHash, the snapshot or the
 * signature, and nothing is refused.
 */
import type { Fyo } from 'fyo';
import type { Doc } from 'fyo/model/doc';
import { vatOfOrderBills } from 'models/inventory/orderVat';
import { LeftAtOtherPrice, vatLeftByOrders } from 'models/inventory/otherPrice';
import { quantityText } from 'models/inventory/quantities';
import { receivedNotBilledAccount } from 'models/inventory/receiptDiscount';
import type { receivedNotBilled } from 'models/inventory/receivedNotBilled';
import { fillReturnWords } from 'regional/vnHouseholdReturns';
import type { HouseholdWords } from 'regional/vnHouseholdTax';
import { amountIn, joinWords } from './lateBills';
import { moneyToString } from './money';
import {
  abs,
  after,
  CLOSE,
  inLines,
  leftList,
  MOVED,
  NONE,
  OPEN,
  OPEN_AFTER,
  unnamedWords,
} from './otherPriceNote';
import type { OrderVatView, OtherPricesLeft } from './viewTypes';

const FACT: HouseholdWords = {
  en: '{item}: bill {bill}, made from the same order, has {units} of these units. {amount} of its VAT would stay on the account “{account}”, and your stock or the cost of what you sell would be too low by as much.',
  vi: '{item}: hóa đơn {bill}, lập từ cùng đơn mua hàng, có {units} đơn vị trong số này. {amount} thuế GTGT của hóa đơn sẽ bị treo ở tài khoản “{account}”, và giá trị hàng tồn kho hoặc giá vốn của hàng đã bán sẽ thấp hơn thực tế đúng số đó.',
  pl: '{item}: faktura {bill}, utworzona z tego samego zamówienia, ma {units} szt. z tego towaru. {amount} VAT z niej zostałoby na koncie „{account}”, a wartość zapasów lub koszt sprzedaży byłyby o tyle za niskie.',
};
/** A bill in another currency. */
const FACT_ONLY: HouseholdWords = {
  en: '{item}: bill {bill}, made from the same order, has {units} of these units. Its VAT on them would stay on the account “{account}”, and your stock or the cost of what you sell would be too low by as much.',
  vi: '{item}: hóa đơn {bill}, lập từ cùng đơn mua hàng, có {units} đơn vị trong số này. Thuế GTGT của số hàng này sẽ bị treo ở tài khoản “{account}”, và giá trị hàng tồn kho hoặc giá vốn của hàng đã bán sẽ thấp hơn thực tế đúng số đó.',
  pl: '{item}: faktura {bill}, utworzona z tego samego zamówienia, ma {units} szt. z tego towaru. VAT od nich zostałby na koncie „{account}”, a wartość zapasów lub koszt sprzedaży byłyby o tyle za niskie.',
};
const RECEIVE: HouseholdWords = {
  en: 'Don’t approve this. Is a request waiting for you? Reject it. Then have your agent discard this goods receipt and make a new one from bill {bills}, for the goods that came in: then the VAT is part of what they cost.',
  vi: 'Đừng duyệt. Có yêu cầu đang chờ bạn duyệt? Hãy từ chối yêu cầu đó. Sau đó yêu cầu agent bỏ phiếu nhập kho này và lập phiếu mới từ hóa đơn {bills}, cho số hàng đã về: khi đó thuế GTGT được tính vào giá của hàng.',
  pl: 'Nie zatwierdzaj tego. Czeka na Ciebie wniosek? Odrzuć go. Potem poproś agenta, aby odrzucił to przyjęcie i utworzył nowe z faktury {bills}, na towar, który przyszedł: wtedy VAT wejdzie do jego kosztu.',
};
const RECEIVE_LATER: HouseholdWords = {
  en: 'Don’t approve this: bill {bills} isn’t posted either. Is a request waiting for you? Reject it. Then have your agent discard this goods receipt, ask for your approval of the bill first, and then make the goods receipt from it, for the goods that came in: then the VAT is part of what they cost.',
  vi: 'Đừng duyệt: hóa đơn {bills} cũng chưa được ghi sổ. Có yêu cầu đang chờ bạn duyệt? Hãy từ chối yêu cầu đó. Sau đó yêu cầu agent bỏ phiếu nhập kho này, trình bạn duyệt hóa đơn trước, rồi lập phiếu nhập kho từ hóa đơn đó, cho số hàng đã về: khi đó thuế GTGT được tính vào giá của hàng.',
  pl: 'Nie zatwierdzaj tego: faktura {bills} też nie jest zaksięgowana. Czeka na Ciebie wniosek? Odrzuć go. Potem poproś agenta, aby odrzucił to przyjęcie, najpierw przedstawił Ci do zatwierdzenia fakturę, a potem utworzył z niej przyjęcie na towar, który przyszedł: wtedy VAT wejdzie do jego kosztu.',
};
const OTHERS: HouseholdWords = {
  en: 'Goods that no bill has yet stay on a goods receipt from the order.',
  vi: 'Hàng chưa có trên hóa đơn nào thì vẫn để trên phiếu nhập kho lập từ đơn mua hàng.',
  pl: 'Towar, którego nie ma jeszcze na żadnej fakturze, zostaje na przyjęciu z zamówienia.',
};
const REBILL: HouseholdWords = {
  en: 'Some goods of bill {bills} came in before, so a goods receipt made from it could bring them in twice. Approve this one if the goods are here. Then have your agent cancel the bill, its payment first if there is one, and make one bill from each goods receipt, with the same invoice number, the later ones as part of the same VAT invoice. Is the month closed, or a tax return filed for it? Then cancel nothing, and ask your accountant first.',
  vi: 'Một phần hàng của hóa đơn {bills} đã nhập kho trước đó, nên phiếu nhập kho lập từ hóa đơn này có thể nhập trùng. Hãy duyệt phiếu này nếu hàng đã về. Sau đó yêu cầu agent hủy hóa đơn (nếu đã có thanh toán thì hủy thanh toán trước), rồi lập một hóa đơn từ mỗi phiếu nhập kho, cùng số hóa đơn, các hóa đơn sau ghi là một phần của cùng hóa đơn GTGT. Tháng đó đã khóa sổ hoặc đã nộp tờ khai thuế? Khi đó đừng hủy gì, hãy hỏi kế toán trước.',
  pl: 'Część towaru z faktury {bills} przyszła już wcześniej, więc przyjęcie utworzone z niej mogłoby go wprowadzić drugi raz. Zatwierdź to przyjęcie, jeśli towar jest na miejscu. Potem poproś agenta o anulowanie faktury (najpierw jej płatności, jeśli jest) i utworzenie po jednej fakturze z każdego przyjęcia, z tym samym numerem, a późniejszych jako części tej samej faktury VAT. Miesiąc jest zamknięty albo deklaracja za niego jest złożona? Wtedy niczego nie anuluj i najpierw zapytaj księgowego.',
};

/** At Month end. */
const COUNT: Record<'one' | 'more', HouseholdWords> = {
  one: {
    en: '1 goods receipt is without the VAT of its bill{amount}.',
    vi: '1 phiếu nhập kho chưa có thuế GTGT của hóa đơn{amount}.',
    pl: 'Przyjęcia bez VAT ze swojej faktury: 1{amount}.',
  },
  more: {
    en: '{count} goods receipts are without the VAT of their bills{amount}.',
    vi: '{count} phiếu nhập kho chưa có thuế GTGT của hóa đơn{amount}.',
    pl: 'Przyjęcia bez VAT ze swoich faktur: {count}{amount}.',
  },
};
const SUM: Record<'one' | 'more', HouseholdWords> = {
  one: { en: ': {amount}', vi: ': {amount}', pl: ', {amount}' },
  more: {
    en: ': {amount} in all',
    vi: ': tổng cộng {amount}',
    pl: ', razem {amount}',
  },
};
const TODO: HouseholdWords = {
  en: 'The goods receipt and its bill were both made from the order, so this VAT isn’t in the cost of the goods. Your stock or the cost of what you sold is too low by it. What you owe is right. Is the month open, and no tax return filed for it? Then have your agent cancel the bill, its payment first if there is one, and make the bill again from the goods receipt, one from each if there are several. Otherwise cancel nothing, and show this list to your accountant{close}. An entry that puts it right needs the number of the goods receipt or its bill in its remark: then Month end stops naming it.',
  vi: 'Phiếu nhập kho và hóa đơn đều được lập từ đơn mua hàng, nên số thuế GTGT này chưa nằm trong giá của hàng. Giá trị hàng tồn kho hoặc giá vốn của hàng đã bán thấp hơn thực tế đúng số đó. Số tiền bạn nợ là đúng. Tháng đó chưa khóa sổ và chưa nộp tờ khai thuế? Khi đó hãy yêu cầu agent hủy hóa đơn (nếu đã có thanh toán thì hủy thanh toán trước) và lập lại hóa đơn từ phiếu nhập kho, mỗi phiếu một hóa đơn nếu có nhiều phiếu. Nếu không, đừng hủy gì, hãy cho kế toán xem danh sách này{close}. Bút toán điều chỉnh phải ghi số phiếu nhập kho hoặc số hóa đơn trong phần diễn giải: khi đó phần khóa sổ cuối tháng sẽ không nhắc lại nữa.',
  pl: 'Przyjęcie i jego faktura powstały z zamówienia, więc tego VAT nie ma w koszcie towaru. Wartość zapasów lub koszt sprzedanych towarów jest o tyle za niski. Kwota do zapłaty jest poprawna. Miesiąc jest otwarty i nie złożono za niego deklaracji? Poproś agenta o anulowanie faktury (najpierw jej płatności, jeśli jest) i utworzenie jej ponownie z przyjęcia, po jednej z każdego, jeśli jest ich kilka. W przeciwnym razie niczego nie anuluj i pokaż tę listę księgowemu{close}. Zapis, który to poprawia, musi mieć w opisie numer przyjęcia lub faktury: wtedy zamknięcie miesiąca przestanie o tym przypominać.',
};
/** Cancelling the bill then would put that part in twice. */
const PART: HouseholdWords = {
  en: 'A part has been put right already, so don’t have the bill cancelled. Have the rest put right by an entry or by stock movements too, or ask your accountant.',
  vi: 'Một phần đã được điều chỉnh, nên đừng yêu cầu hủy hóa đơn. Hãy để phần còn lại được điều chỉnh bằng bút toán hoặc phiếu kho, hoặc hỏi kế toán.',
  pl: 'Część jest już poprawiona, więc nie zlecaj anulowania faktury. Resztę też popraw zapisem lub dokumentami magazynowymi albo zapytaj księgowego.',
};
const IF_PART: HouseholdWords = {
  en: 'Has any of it been put right already? Then don’t have the bill cancelled: only the rest is put right, by an entry or by stock movements.',
  vi: 'Đã có phần nào được điều chỉnh chưa? Nếu có, đừng yêu cầu hủy hóa đơn: chỉ điều chỉnh phần còn lại, bằng bút toán hoặc phiếu kho.',
  pl: 'Czy cokolwiek z tego jest już poprawione? Wtedy nie zlecaj anulowania faktury: poprawia się tylko resztę, zapisem lub dokumentami magazynowymi.',
};
const BILLS: HouseholdWords = {
  en: 'billed by {bills}.',
  vi: 'hóa đơn {bills}.',
  pl: 'faktura {bills}.',
};

/** `batch`: vatOfOrderBills. */
export async function orderVatNote(
  doc: Doc,
  batch?: string[]
): Promise<OrderVatView | null> {
  const { fyo } = doc;
  const found = await vatOfOrderBills(doc, batch);
  const account = receivedNotBilledAccount(fyo);
  if (!found.length || !account) return null;
  const named = (its: typeof found) =>
    [...new Set(its.map((x) => x.bill))].join(', ');
  const rebill = found.filter((x) => x.isPartIn);
  const receive = found.filter((x) => !x.isPartIn);
  const isLater = receive.some((x) => x.isDraft);
  const all = ((doc.items ?? []) as Doc[]).reduce(
    (a, l) => a + Number(l.quantity ?? 0),
    0
  );
  const hasOthers = all - found.reduce((a, x) => a + x.units, 0) > 1e-6;
  return {
    account,
    goods: found.map((x) => ({
      ...{ item: x.item, bill: x.bill, units: x.units },
      amount: x.amount && moneyToString(x.amount),
      way: x.isPartIn ? 'rebill' : 'receive',
    })),
    words: inLines([
      ...found.map((x) =>
        fillReturnWords(x.amount ? FACT : FACT_ONLY, {
          ...{ item: x.item, bill: x.bill, account },
          units: quantityText(x.units),
          ...(x.amount ? { amount: amountIn(fyo, x.amount) } : {}),
        })
      ),
      ...(receive.length
        ? [
            joinWords([
              fillReturnWords(isLater ? RECEIVE_LATER : RECEIVE, {
                bills: named(receive),
              }),
              ...(hasOthers ? [OTHERS] : []),
            ]),
          ]
        : []),
      ...(rebill.length
        ? [fillReturnWords(REBILL, { bills: named(rebill) })]
        : []),
    ]),
    next: [
      ...(receive.length
        ? [
            `Before request_approval: discard_draft this goods receipt (if a request is pending, the Human rejects it first), and make it from ${named(
              receive
            )} with draft_receipt_from_invoice${
              isLater ? ', once the bill is posted' : ''
            }. Change the quantities there to what came in (update_draft_stock_document). Goods that no bill has yet stay on a goods receipt from the order.`,
          ]
        : []),
      ...(rebill.length
        ? [
            `Some goods of ${named(
              rebill
            )} came in before: draft_receipt_from_invoice would bring them in twice, so go on with this goods receipt, and tell the Human. Once it is posted, and only with the Human's go-ahead, while the month is open and no tax return is filed for it: have the bill cancelled, its payment first, and make one bill from each goods receipt with draft_invoice_from_receipt, the later ones with partOfInvoice: true. Otherwise the accountant decides.`,
          ]
        : []),
    ].join(' '),
  };
}

/** `{ orderVat }` for an answer, only when there is something to say. */
export async function orderVatField(
  doc: Doc
): Promise<{ orderVat?: OrderVatView }> {
  const note = await orderVatNote(doc);
  return note ? { orderVat: note } : {};
}

/** Month end's list; not the goods receipts that another list has. */
export async function orderVatLeft(
  fyo: Fyo,
  toDate: string,
  options: {
    limit: number;
    isYearEnd: boolean;
    isSaid: (receipt: string) => boolean;
    read?: typeof receivedNotBilled;
  }
): Promise<OtherPricesLeft | null> {
  const found = await vatLeftByOrders(fyo, toDate, options.read);
  const its =
    found?.receipts.filter((x) => !x.receipt.receipts.some(options.isSaid)) ??
    [];
  if (!found || !its.length) return null;
  const { account, unnamed } = found;
  const leftWords = (x: LeftAtOtherPrice) =>
    x.isUnsure ? MOVED : after(x).length ? OPEN_AFTER : OPEN;
  return leftList(fyo, {
    ...{ its, account, isYearEnd: options.isYearEnd },
    listed: its.slice(0, options.limit),
    summary: (many, sum) =>
      fillReturnWords(COUNT[many], {
        count: String(its.length),
        amount: sum
          ? fillReturnWords(SUM[many], { amount: amountIn(fyo, sum) })
          : NONE,
      }),
    todo: joinWords([
      fillReturnWords(TODO, { close: options.isYearEnd ? CLOSE : NONE }),
      ...unnamedWords(fyo, unnamed),
      ...(unnamed || its.some((x) => x.isUnsure) ? [IF_PART] : []),
    ]),
    words: (x) => [
      fillReturnWords(BILLS, { bills: x.receipt.invoices.join(', ') }),
      fillReturnWords(leftWords(x), {
        amount: amountIn(fyo, abs(x.amount)),
        account,
        entries: (x.isUnsure ? x.moves : after(x)).join(', '),
      }),
      ...(!x.isUnsure && after(x).length ? [PART] : []),
    ],
  });
}
