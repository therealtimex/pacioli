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
import { ModelNameEnum } from 'models/types';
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
  namedBy,
  NONE,
  OPEN,
  OPEN_AFTER,
  unnamedWords,
  unsureWords,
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
/** Two ways on one draft: `{bills}` are those of the second. */
const APART: HouseholdWords = {
  en: 'The goods of bill {bills} go on a new goods receipt from the order, by themselves. What follows is about that one.',
  vi: 'Hàng của hóa đơn {bills} được ghi trên một phiếu nhập kho mới lập từ đơn mua hàng, riêng với hàng khác. Phần dưới đây nói về phiếu đó.',
  pl: 'Towar z faktury {bills} trafia na nowe przyjęcie z zamówienia, osobno. To, co poniżej, dotyczy tego przyjęcia.',
};
const REBILL: HouseholdWords = {
  en: 'Some goods of bill {bills} came in before, so a goods receipt made from it could bring them in twice. Cancel nothing, and ask your accountant first, if a month or year of these documents or of the payment is closed, a tax return is filed for one, some of this VAT has been put right already, the goods receipts don’t have all that the bill has, or the bill has a discount. If a debit note is posted against this bill, or you’re unsure you can restore every payment and how it was split between bills, cancel nothing and ask your accountant first. Otherwise approve this goods receipt only for goods that are here and not recorded yet. Then have your agent cancel the bill, its payment first if there is one, and make one bill from each goods receipt, with the same date, invoice number and VAT, the later ones as part of the same VAT invoice. Only change the records in Pacioli. Restore the original payment against the replacement bills, with the same date, amount and account. Do not pay again. Then check that the bills come to the supplier’s invoice, and that what you owe is the same as before.',
  vi: 'Một phần hàng của hóa đơn {bills} đã nhập kho trước đó, nên phiếu nhập kho lập từ hóa đơn này có thể nhập trùng. Đừng hủy gì, và hãy hỏi kế toán trước, nếu một tháng hoặc năm của các chứng từ này hay của khoản thanh toán đã khóa sổ, đã nộp tờ khai thuế cho kỳ đó, một phần số thuế GTGT này đã được điều chỉnh, các phiếu nhập kho không có đủ hàng trên hóa đơn, hoặc hóa đơn có chiết khấu. Nếu đã ghi sổ chứng từ trả lại hàng mua cho hóa đơn này, hoặc bạn không chắc có thể ghi nhận lại từng khoản thanh toán và cách phân bổ cho từng hóa đơn, đừng hủy gì và hãy hỏi kế toán trước. Nếu không, chỉ duyệt phiếu nhập kho này cho hàng đã về và chưa được ghi nhận. Sau đó yêu cầu agent hủy hóa đơn (nếu đã có thanh toán thì hủy thanh toán trước), rồi lập một hóa đơn từ mỗi phiếu nhập kho, cùng ngày, số hóa đơn và thuế GTGT, các hóa đơn sau ghi là một phần của cùng hóa đơn GTGT. Chỉ sửa sổ trong Pacioli. Ghi nhận lại khoản đã thanh toán cho các hóa đơn lập lại, cùng ngày, số tiền và tài khoản. Đừng trả tiền lần nữa. Sau đó kiểm tra tổng các hóa đơn có khớp với hóa đơn của nhà cung cấp không, và số tiền bạn nợ có như trước không.',
  pl: 'Część towaru z faktury {bills} przyszła już wcześniej, więc przyjęcie utworzone z niej mogłoby go wprowadzić drugi raz. Niczego nie anuluj i najpierw zapytaj księgowego, jeśli miesiąc lub rok tych dokumentów albo płatności jest zamknięty, złożono za niego deklarację, część tego VAT jest już poprawiona, przyjęcia nie mają wszystkiego, co jest na fakturze, albo faktura ma rabat. Jeśli do tej faktury zaksięgowano korektę zakupu lub nie masz pewności, czy uda się odtworzyć każdą płatność i jej podział między faktury, niczego nie anuluj i najpierw zapytaj księgowego. W przeciwnym razie zatwierdź to przyjęcie tylko na towar, który jest na miejscu i nie jest jeszcze zapisany. Potem poproś agenta o anulowanie faktury (najpierw jej płatności, jeśli jest) i utworzenie po jednej fakturze z każdego przyjęcia, z tą samą datą, numerem i VAT, a późniejszych jako części tej samej faktury VAT. Zmień tylko zapisy w Pacioli. Przypisz pierwotną płatność do nowych zapisów faktury, z tą samą datą, kwotą i kontem. Nie płać ponownie. Potem sprawdź, czy faktury dają razem fakturę dostawcy i czy kwota do zapłaty jest taka jak przedtem.',
};
/** It has to stay, and its other goods came with another receipt. */
const ASK: HouseholdWords = {
  en: 'Some goods of bill {bills} came in before with a goods receipt from the order, so a goods receipt made from the bill could bring them in twice. Don’t cancel the bill either: a goods receipt was made from it, goods from a receipt linked to it went back, or it has a debit note. So cancel nothing. Approve this goods receipt only for goods that are here and not recorded yet, and ask your accountant how to add this VAT to what the goods cost.',
  vi: 'Một phần hàng của hóa đơn {bills} đã nhập kho trước đó bằng phiếu nhập kho lập từ đơn mua hàng, nên phiếu nhập kho lập từ hóa đơn này có thể nhập trùng. Cũng đừng hủy hóa đơn này: đã có phiếu nhập kho lập từ hóa đơn, một số hàng trên phiếu nhập kho liên quan đến hóa đơn đã được trả lại, hoặc hóa đơn đã có chứng từ trả lại hàng mua. Vì vậy đừng hủy gì. Chỉ duyệt phiếu nhập kho này cho hàng đã về và chưa được ghi nhận, và hãy hỏi kế toán cách tính số thuế GTGT này vào giá của hàng.',
  pl: 'Część towaru z faktury {bills} przyszła już wcześniej na przyjęciu z zamówienia, więc przyjęcie utworzone z faktury mogłoby go wprowadzić drugi raz. Nie anuluj też tej faktury: utworzono z niej przyjęcie, zwrócono towar z przyjęcia powiązanego z nią albo ma korektę zakupu. Dlatego niczego nie anuluj. Zatwierdź to przyjęcie tylko na towar, który jest na miejscu i nie jest jeszcze zapisany, i zapytaj księgowego, jak doliczyć ten VAT do kosztu towaru.',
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
  en: 'The goods receipt and its bill were both made from the order, so this VAT isn’t in the cost of the goods. Your stock or the cost of what you sold is too low by it. What you owe is right. If a line below says what to do, do only that. For the others: cancel nothing, and ask your accountant about this list{close}, if a month or year of these documents or of the payment is closed, a tax return is filed for one, some of this VAT has been put right already, the goods receipts don’t have all that the bill has, or the bill has a discount. If a debit note is posted against this bill, or you’re unsure you can restore every payment and how it was split between bills, cancel nothing and ask your accountant first. Otherwise have your agent cancel the bill, its payment first if there is one, and make the bill again from the goods receipt, with the same date, invoice number and VAT; with several goods receipts, one bill from each, the later ones as part of the same VAT invoice. Only change the records in Pacioli. Restore the original payment against the replacement bills, with the same date, amount and account. Do not pay again. Then check that the bills come to the supplier’s invoice, and that what you owe is the same as before. Is an entry made for it? Include the receipt or bill number in the remark so Month end can match the entry.',
  vi: 'Phiếu nhập kho và hóa đơn đều được lập từ đơn mua hàng, nên số thuế GTGT này chưa nằm trong giá của hàng. Giá trị hàng tồn kho hoặc giá vốn của hàng đã bán thấp hơn thực tế đúng số đó. Số tiền bạn nợ là đúng. Nếu một dòng bên dưới nói cần làm gì, chỉ làm theo dòng đó. Với các dòng khác: đừng hủy gì, và hãy hỏi kế toán về danh sách này{close}, nếu một tháng hoặc năm của các chứng từ này hay của khoản thanh toán đã khóa sổ, đã nộp tờ khai thuế cho kỳ đó, một phần số thuế GTGT này đã được điều chỉnh, các phiếu nhập kho không có đủ hàng trên hóa đơn, hoặc hóa đơn có chiết khấu. Nếu đã ghi sổ chứng từ trả lại hàng mua cho hóa đơn này, hoặc bạn không chắc có thể ghi nhận lại từng khoản thanh toán và cách phân bổ cho từng hóa đơn, đừng hủy gì và hãy hỏi kế toán trước. Nếu không, hãy yêu cầu agent hủy hóa đơn (nếu đã có thanh toán thì hủy thanh toán trước) và lập lại hóa đơn từ phiếu nhập kho, cùng ngày, số hóa đơn và thuế GTGT; nếu có nhiều phiếu, mỗi phiếu một hóa đơn, các hóa đơn sau ghi là một phần của cùng hóa đơn GTGT. Chỉ sửa sổ trong Pacioli. Ghi nhận lại khoản đã thanh toán cho các hóa đơn lập lại, cùng ngày, số tiền và tài khoản. Đừng trả tiền lần nữa. Sau đó kiểm tra tổng các hóa đơn có khớp với hóa đơn của nhà cung cấp không, và số tiền bạn nợ có như trước không. Có bút toán điều chỉnh? Hãy ghi số phiếu nhập kho hoặc số hóa đơn trong phần diễn giải, để phần khóa sổ cuối tháng đối chiếu được bút toán.',
  pl: 'Przyjęcie i jego faktura powstały z zamówienia, więc tego VAT nie ma w koszcie towaru. Wartość zapasów lub koszt sprzedanych towarów jest o tyle za niski. Kwota do zapłaty jest poprawna. Jeśli wiersz poniżej mówi, co zrobić, zrób tylko to. Pozostałe: niczego nie anuluj i zapytaj księgowego o tę listę{close}, jeśli miesiąc lub rok tych dokumentów albo płatności jest zamknięty, złożono za niego deklarację, część tego VAT jest już poprawiona, przyjęcia nie mają wszystkiego, co jest na fakturze, albo faktura ma rabat. Jeśli do tej faktury zaksięgowano korektę zakupu lub nie masz pewności, czy uda się odtworzyć każdą płatność i jej podział między faktury, niczego nie anuluj i najpierw zapytaj księgowego. W przeciwnym razie poproś agenta o anulowanie faktury (najpierw jej płatności, jeśli jest) i utworzenie jej ponownie z przyjęcia, z tą samą datą, numerem i VAT; gdy przyjęć jest kilka, po jednej fakturze z każdego, a późniejszych jako części tej samej faktury VAT. Zmień tylko zapisy w Pacioli. Przypisz pierwotną płatność do nowych zapisów faktury, z tą samą datą, kwotą i kontem. Nie płać ponownie. Potem sprawdź, czy faktury dają razem fakturę dostawcy i czy kwota do zapłaty jest taka jak przedtem. Powstaje zapis, który to poprawia? Podaj w opisie numer przyjęcia lub faktury, aby zamknięcie miesiąca mogło go dopasować.',
};
/**
 * Where a goods receipt was made from the bill, so that Pacioli refuses its
 * cancel: the others are made again from it. `{others}` are from the order.
 */
const AGAIN: HouseholdWords = {
  en: 'Goods receipt {own} was made from the bill, so don’t cancel the bill. Cancel nothing, and ask your accountant, if the month or year of {others} is closed, a tax return is filed for it, or any of its goods have been sold, moved or sent back. Can you match every line of each receipt to be cancelled ({others}) to the goods still to be recorded on the corresponding bill? If unsure or only part matches, cancel nothing and ask your accountant. Otherwise have your agent cancel {others}, and record the same goods again with goods receipts made from bill {bills}. Recreate each receipt separately with its original date, location and quantities.',
  vi: 'Phiếu nhập kho {own} được lập từ hóa đơn, nên đừng hủy hóa đơn. Đừng hủy gì, và hãy hỏi kế toán, nếu tháng hoặc năm của {others} đã khóa sổ, đã nộp tờ khai thuế cho kỳ đó, hoặc một phần hàng của phiếu này đã được bán, chuyển kho hay trả lại. Có đối chiếu được từng dòng của mỗi phiếu nhập kho định hủy ({others}) với số hàng còn phải ghi nhận trên hóa đơn tương ứng không? Nếu chưa chắc hoặc chỉ khớp một phần, đừng hủy gì và hãy hỏi kế toán. Nếu khớp hết, hãy yêu cầu agent hủy {others}, rồi ghi nhận lại chính số hàng đó bằng phiếu nhập kho lập từ hóa đơn {bills}. Lập lại riêng từng phiếu theo đúng ngày, kho và số lượng ban đầu.',
  pl: 'Przyjęcie {own} utworzono z faktury, więc nie anuluj faktury. Niczego nie anuluj i zapytaj księgowego, jeśli miesiąc lub rok {others} jest zamknięty, złożono za niego deklarację albo coś z tego towaru sprzedano, przesunięto lub zwrócono. Czy każda pozycja każdego anulowanego przyjęcia ({others}) odpowiada towarowi, który pozostał do przyjęcia z właściwej faktury? W razie wątpliwości lub częściowej zgodności niczego nie anuluj i zapytaj księgowego. Jeśli wszystko się zgadza, poproś agenta o anulowanie {others} i ponowne zapisanie tego samego towaru przyjęciami utworzonymi z faktury {bills}. Odtwórz każde przyjęcie osobno z pierwotną datą, magazynem i ilościami.',
};
/** Pacioli refuses to cancel a bill that has one. */
const NOTED: HouseholdWords = {
  en: 'The bill has a debit note ({notes}), so Pacioli can’t cancel the bill. Cancel nothing, and ask your accountant.',
  vi: 'Hóa đơn đã có chứng từ trả lại hàng mua ({notes}), nên Pacioli không thể hủy hóa đơn. Đừng hủy gì, và hãy hỏi kế toán.',
  pl: 'Faktura ma korektę zakupu ({notes}), więc Pacioli nie może jej anulować. Niczego nie anuluj i zapytaj księgowego.',
};
/** Bills made again from the goods receipts wouldn't come to the same. */
const SENT_BACK: HouseholdWords = {
  en: 'Goods from a receipt linked to this bill went back ({backs}). Cancel nothing and ask your accountant.',
  vi: 'Một số hàng trên phiếu nhập kho liên quan đến hóa đơn này đã được trả lại ({backs}). Đừng hủy gì cả. Hãy hỏi kế toán.',
  pl: 'Zwrócono towar z przyjęcia powiązanego z tą fakturą ({backs}). Niczego nie anuluj. Zapytaj księgowego.',
};
/** Cancelling the bill then would put that part in twice. */
const PART: HouseholdWords = {
  en: 'A part has been put right already. Leave the bill in place. Ask your accountant to check what remains for goods still in stock and what belongs to goods already sold.',
  vi: 'Một phần đã được điều chỉnh. Giữ nguyên hóa đơn. Hãy nhờ kế toán kiểm tra phần còn phải điều chỉnh cho hàng tồn kho và phần thuộc giá vốn hàng đã bán.',
  pl: 'Część jest już poprawiona. Zostaw fakturę bez zmian. Poproś księgowego o sprawdzenie, ile pozostało do skorygowania w zapasach, a ile w koszcie sprzedanych towarów.',
};
export const BILLS: HouseholdWords = {
  en: 'billed by {bills}.',
  vi: 'hóa đơn {bills}.',
  pl: 'faktura {bills}.',
};

/**
 * `batch`: vatOfOrderBills. `isSaid`: whether the notice of a bill in the same
 * batch has this item's VAT, with a better way, as that bill is a draft still.
 */
export async function orderVatNote(
  doc: Doc,
  batch?: string[],
  isSaid: (bill: string, item: string) => boolean = () => false
): Promise<OrderVatView | null> {
  const { fyo } = doc;
  const found = (await vatOfOrderBills(doc, batch)).filter(
    (x) => !isSaid(x.bill, x.item)
  );
  const account = receivedNotBilledAccount(fyo);
  if (!found.length || !account) return null;
  const named = (its: typeof found) =>
    [...new Set(its.map((x) => x.bill))].join(', ');
  const its = (way: typeof found[number]['way']) =>
    found.filter((x) => x.way === way);
  const [receive, rebill, ask] = [its('receive'), its('rebill'), its('ask')];
  const isLater = receive.some((x) => x.isDraft);
  const others = receive.length ? [...rebill, ...ask] : [];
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
      way: x.way,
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
      ...(others.length
        ? [fillReturnWords(APART, { bills: named(others) })]
        : []),
      ...(rebill.length
        ? [fillReturnWords(REBILL, { bills: named(rebill) })]
        : []),
      ...(ask.length ? [fillReturnWords(ASK, { bills: named(ask) })] : []),
    ]),
    next: [
      ...(receive.length
        ? [
            `Before request_approval: discard_draft this goods receipt (if a request is pending, the Human rejects it first), and make it from ${named(
              receive
            )} with draft_receipt_from_invoice${
              isLater ? ', once the bill is posted' : ''
            }, with the same date and location. Change the quantities there to what came in (update_draft_stock_document). Goods that no bill has yet stay on a goods receipt from the order.`,
          ]
        : []),
      ...(others.length
        ? [
            `The goods of ${named(
              others
            )} go on a new goods receipt from the order (draft_receipt_from_order with \`lines\`), by themselves. What follows is about that one.`,
          ]
        : []),
      ...(rebill.length
        ? [
            `Some goods of ${named(
              rebill
            )} came in before. Show the Human the bill and earlier receipts. Wait for confirmation of what actually arrived and is still unrecorded. A new receipt from the bill (draft_receipt_from_invoice) could duplicate goods. Use this order receipt only for those confirmed units, with the actual date and location, through normal approval. Before requesting any cancellation, confirm with the Human that all affected months and years are open, no affected return has been filed, no part of this VAT has already been corrected, the bill has no discount and no posted debit note, the posted receipts cover the whole invoice exactly once and every payment, and how it was split between bills, can be restored. If any answer is no or unknown, stop and ask the Human to consult their accountant. Otherwise obtain their go-ahead. Request each cancellation separately, payment records first if any, then the bill. Wait for each to complete. Use draft_invoice_from_receipt for each affected receipt, for the billed units only. Preserve the bill's date and the supplier's invoiceSeries, invoiceNumber and invoiceDate where supplied. Check date, lineTaxes, prices and any exchange rate against the originals. Use partOfInvoice, with partOfInvoiceTotal, only for a confirmed additional part of the same supplier invoice. Show the Human the combined parts and reconcile quantities, total, VAT and balance. Stop on any mismatch. Restore each original payment record and its allocations once, with the same date, amount and account, through normal approval. Never send money again. A service or a missing receipt falls outside this way: ask the Human.`,
          ]
        : []),
      ...(ask.length
        ? [
            `Don't cancel ${named(
              ask
            )} (a goods receipt was made from it, goods from a receipt linked to it went back, or it has a debit note), and some of its goods came in with a goods receipt from the order, so a new receipt from it (draft_receipt_from_invoice) could duplicate goods. Cancel and correct nothing. Show the Human the bill and the earlier receipts, use this order receipt only for the units they confirm as arrived and not recorded yet, and ask them to take the amount to their accountant.`,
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

export interface LeftListOptions {
  limit: number;
  isYearEnd: boolean;
  /**
   * Whether another list has it. `hasAmount`: this one gives an amount, and
   * not of what stock movements have left, which the other can't tell.
   */
  isSaid: (receipt: string, hasAmount: boolean) => boolean;
  read?: typeof receivedNotBilled;
}

/** Month end's list; not the goods receipts that another list has. */
export async function orderVatLeft(
  fyo: Fyo,
  toDate: string,
  options: LeftListOptions
): Promise<OtherPricesLeft | null> {
  const found = await vatLeftByOrders(fyo, toDate, options.read);
  const its =
    found?.receipts.filter(
      (x) =>
        !x.receipt.receipts.some((r) =>
          options.isSaid(r, !x.isUnsure && !x.moves.length)
        )
    ) ?? [];
  if (!found || !its.length) return null;
  const { account, unnamed } = found;
  const listed = its.slice(0, options.limit);
  const { from, billFrom, notes, backs } = await cancelStops(fyo, listed);
  /** What to do with it, where its bill can't be cancelled. */
  const instead = ({ receipt: { receipts, invoices } }: LeftAtOtherPrice) => {
    const noted = invoices.flatMap((name) => notes.get(name) ?? []);
    if (noted.length)
      return [fillReturnWords(NOTED, { notes: noted.join(', ') })];
    const own = receipts.filter((name) =>
      invoices.includes(from.get(name) ?? '')
    );
    // Goods of a receipt made from the bill can come from it again.
    const gone = receipts
      .filter(
        (name) =>
          !own.length || invoices.some((bill) => billFrom.get(bill) === name)
      )
      .flatMap((name) => backs.get(name) ?? []);
    if (gone.length)
      return [fillReturnWords(SENT_BACK, { backs: gone.join(', ') })];
    const others = receipts.filter((name) => !own.includes(name));
    return own.length && others.length
      ? [
          fillReturnWords(AGAIN, {
            ...{ own: own.join(', '), others: others.join(', ') },
            bills: [...new Set(own.map((name) => from.get(name)))].join(', '),
          }),
        ]
      : [];
  };
  const leftWords = (x: LeftAtOtherPrice) =>
    x.isUnsure ? unsureWords(x) : after(x).length ? OPEN_AFTER : OPEN;
  return leftList(fyo, {
    ...{ its, account, isYearEnd: options.isYearEnd },
    listed,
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
    ]),
    words: (x) => [
      fillReturnWords(BILLS, { bills: x.receipt.invoices.join(', ') }),
      fillReturnWords(leftWords(x), {
        amount: amountIn(fyo, abs(x.amount)),
        account,
        entries: namedBy(x),
      }),
      ...(x.isUnsure ? [] : after(x).length ? [PART] : instead(x)),
    ],
  });
}

/**
 * The bills that goods receipts were made from, the goods receipts that bills
 * were made from, bills' debit notes, and by goods receipt what went back.
 */
async function cancelStops(fyo: Fyo, its: LeftAtOtherPrice[]) {
  const { PurchaseReceipt, PurchaseInvoice } = ModelNameEnum;
  const read = async (schemaName: string, field: string, names: string[]) =>
    (await fyo.db.getAllRaw(schemaName, {
      fields: ['name', 'backReference', 'returnAgainst'],
      filters: {
        [field]: ['in', names],
        ...{ submitted: true, cancelled: false },
      },
    })) as Record<string, unknown>[];
  const receipts = its.flatMap((x) => x.receipt.receipts);
  const invoices = its.flatMap((x) => x.receipt.invoices);
  const [made, bills] = [
    await read(PurchaseReceipt, 'name', receipts),
    await read(PurchaseInvoice, 'name', invoices),
  ];
  const by = (all: Record<string, unknown>[]) => {
    const out = new Map<string, string[]>();
    for (const r of all) {
      const of = String(r.returnAgainst);
      out.set(of, [...(out.get(of) ?? []), String(r.name)]);
    }
    return out;
  };
  const sent = by(await read(PurchaseReceipt, 'returnAgainst', receipts));
  return {
    from: new Map(
      made.map((r) => [String(r.name), String(r.backReference ?? '')])
    ),
    notes: by(await read(PurchaseInvoice, 'returnAgainst', invoices)),
    billFrom: new Map(
      bills.map((b) => [String(b.name), String(b.backReference ?? '')])
    ),
    backs: sent,
  };
}
