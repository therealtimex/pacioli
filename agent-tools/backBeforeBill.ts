/**
 * Issue 425: goods that went back to the supplier before their bill. Where the
 * bill's prices say that they aren't on it, more of it is still to come, and
 * its draft says so. Where they don't, it asks, as goods that went back can be
 * on a bill, or new ones can come for them. The same on the receipt for the
 * rest, on a debit note, when such a return is cancelled, and at Month end.
 * Read live, for display only: nothing is refused.
 */
import type { Fyo } from 'fyo';
import type { Doc } from 'fyo/model/doc';
import type { Invoice } from 'models/baseModels/Invoice/Invoice';
import type { InvoiceItem } from 'models/baseModels/InvoiceItem/InvoiceItem';
import { isNamedOn } from 'models/inventory/freeLeftOff';
import { restIsOff } from 'models/inventory/leftOffBill';
import { offOf } from 'models/inventory/leftToReceive';
import { postedAt } from 'models/inventory/receiptBilling';
import { leftToTransfer } from 'models/inventory/quantities';
import {
  leftOffOf,
  linesThatCame,
  receiptLineAmounts,
  receivedNotBilledAccount,
  wentBackBefore,
} from 'models/inventory/receiptDiscount';
import type { BackBefore } from 'models/inventory/receiptDiscount';
import { ModelNameEnum } from 'models/types';
import type { Money } from 'pesa';
import { fillReturnWords } from 'regional/vnHouseholdReturns';
import type { HouseholdWords } from 'regional/vnHouseholdTax';
import { storedCalendarDate } from 'utils/dates';
import { notInvoicedAccount } from './freeGoodsNote';
import type { NamedBack } from './otherGoodsBack';
import { amountIn } from './lateBills';
import type { BackBeforeLeft } from './viewTypes';

const { PurchaseInvoice, PurchaseReceipt } = ModelNameEnum;

/** A bill's draft: its prices tell. */
const TOLD: HouseholdWords = {
  en: "{units} of {item} went back to the supplier before this bill. By its prices they aren't on it, so {more} are still to come. If the supplier's invoice has them all the same, don't approve it, and ask your accountant.",
  vi: '{units} {item} đã được trả lại cho nhà cung cấp trước hóa đơn này. Theo đơn giá, hóa đơn không có số hàng đó, nên còn {more} chưa về. Nếu hóa đơn của nhà cung cấp vẫn có số hàng đó, đừng duyệt và hãy hỏi kế toán.',
  pl: '{item}: {units} szt. wróciło do dostawcy przed tą fakturą. Według cen nie ma ich na niej, więc {more} szt. ma jeszcze przyjść. Jeśli faktura dostawcy mimo to je obejmuje, nie zatwierdzaj jej i zapytaj księgowego.',
};
/** The same, where others that went back can be on it: what comes isn't told. */
const TOLD_SOME: HouseholdWords = {
  en: "{units} of {item} went back to the supplier before this bill, and by its prices they aren't on it.",
  vi: '{units} {item} đã được trả lại cho nhà cung cấp trước hóa đơn này, và theo đơn giá thì hóa đơn không có số hàng đó.',
  pl: '{item}: {units} szt. wróciło do dostawcy przed tą fakturą i według cen nie ma ich na niej.',
};
/** A bill's draft: they don't. The first line stands above the decision. */
const CANT_TELL: HouseholdWords = {
  en: "{units} of {item} went back to the supplier before this bill. Pacioli can't tell whether they are on it.",
  vi: '{units} {item} đã được trả lại cho nhà cung cấp trước hóa đơn này. Pacioli không biết được hóa đơn có số hàng đó hay không.',
  pl: '{item}: {units} szt. wróciło do dostawcy przed tą fakturą. Pacioli nie może ustalić, czy faktura je obejmuje.',
};
const ASK: HouseholdWords = {
  en: `Compare the draft with the supplier's invoice before approving it.
Does the invoice cover only the goods you kept? Have your agent change the draft to match the invoice. One bill is enough: don't enter a second one with this invoice's number, or a debit note for the returned units.
Does the invoice include the returned units, with a credit to follow? Approve only if the bill matches the invoice. When the supplier gives you credit, record only the missing part once as a debit note against that bill.
Does this invoice cover both the goods kept and a delivery still to come? Don't approve the full draft now. Have your agent enter only the part for the goods kept from this receipt. Enter the remaining part from the next receipt when the goods arrive. Use the same invoice series and number for both parts and give your agent the total printed on the invoice. Check that both parts together match the invoice. Until then, Pacioli shows only part of the amount payable and any deductible VAT. If you need to pay or file sooner, ask your accountant first. Don't add VAT a second time. A replacement without a new charge or credit is no reason on its own to enter another bill.`,
  vi: `Hãy đối chiếu bản nháp với hóa đơn của nhà cung cấp trước khi duyệt.
Hóa đơn chỉ có số hàng bạn giữ lại? Hãy yêu cầu trợ lý AI sửa bản nháp cho khớp với hóa đơn. Một hóa đơn là đủ: đừng nhập hóa đơn thứ hai với cùng số hóa đơn này, hay chứng từ trả lại hàng mua cho số hàng đã trả lại.
Hóa đơn có cả số hàng đã trả lại, và nhà cung cấp sẽ điều chỉnh giảm? Chỉ duyệt nếu bản nháp khớp với hóa đơn. Khi nhà cung cấp đã điều chỉnh giảm, chỉ nhập phần còn thiếu, một lần, bằng chứng từ trả lại hàng mua cho hóa đơn này.
Hóa đơn này bao gồm cả số hàng bạn giữ lại và số hàng sẽ giao đợt sau? Đừng duyệt bản nháp cho toàn bộ hóa đơn lúc này. Hãy nhờ trợ lý AI nhập phần hóa đơn cho số hàng giữ lại từ phiếu nhập kho này. Khi hàng về, nhập phần còn lại từ phiếu nhập kho tiếp theo. Dùng cùng ký hiệu và số hóa đơn cho cả hai phần và cho trợ lý AI biết tổng số tiền ghi trên hóa đơn. Kiểm tra để hai phần cộng lại khớp với hóa đơn. Trong thời gian chờ hàng, Pacioli chỉ hiển thị một phần số tiền phải trả và thuế GTGT được khấu trừ (nếu có). Nếu cần thanh toán hoặc nộp tờ khai trước khi hàng về, hãy hỏi kế toán trước. Đừng tính thuế GTGT hai lần. Việc nhận hàng thay thế mà không phải trả thêm tiền và không có điều chỉnh giảm không phải là lý do để nhập thêm hóa đơn.`,
  pl: `Przed zatwierdzeniem porównaj wersję roboczą z fakturą dostawcy.
Faktura obejmuje tylko towar, który został? Poproś agenta o poprawienie wersji roboczej, aby zgadzała się z fakturą. Jedna faktura wystarczy: nie wprowadzaj drugiej z tym samym numerem ani korekty zakupu za zwrócone sztuki.
Faktura obejmuje też zwrócone sztuki, a korekta dopiero przyjdzie? Zatwierdź tylko wtedy, gdy wersja robocza zgadza się z fakturą. Gdy dostawca wystawi korektę, wprowadź tylko brakującą część, jeden raz, jako korektę zakupu do tej faktury.
Ta faktura obejmuje i towar, który został, i dostawę, która dopiero przyjdzie? Nie zatwierdzaj teraz wersji roboczej na całość. Poproś agenta o wprowadzenie z tego przyjęcia tylko części za towar, który został. Pozostałą część wprowadź z następnego przyjęcia, gdy towar przyjdzie. W obu częściach użyj tej samej serii i numeru faktury i podaj agentowi sumę wydrukowaną na fakturze. Sprawdź, czy obie części razem zgadzają się z fakturą. Do tego czasu Pacioli pokazuje tylko część kwoty do zapłaty i VAT do odliczenia. Jeśli musisz wcześniej zapłacić albo złożyć deklarację, najpierw zapytaj księgowego. Nie dodawaj VAT drugi raz. Wymiana towaru bez nowej opłaty i bez korekty nie jest sama w sobie powodem, by wprowadzać kolejną fakturę.`,
};
/** A posted bill of which it can't be told: on its page and at Month end. */
const POSTED: HouseholdWords = {
  en: "{units} of {item} went back to the supplier before {bill}. Compare the supplier's invoice with all bills recorded for it. If the invoice excludes the returned units but the bill includes them, or the combined bills exceed the invoice, ask your accountant before paying, filing or changing anything. Check which units were credited or replaced and whether any of the {missing} units actually arrived but haven't been recorded. If the supplier gave you credit, record only the missing part once as a debit note. Don't enter the same receipt or credit twice.",
  vi: '{units} {item} đã được trả lại cho nhà cung cấp trước {bill}. Hãy đối chiếu hóa đơn của nhà cung cấp với tất cả các phần đã nhập cho hóa đơn đó. Nếu hóa đơn của nhà cung cấp không bao gồm số hàng đã trả lại nhưng hóa đơn trong Pacioli lại có, hoặc tổng số tiền đã nhập vượt quá số tiền trên hóa đơn, hãy hỏi kế toán trước khi thanh toán, nộp tờ khai hoặc thay đổi bất cứ điều gì. Hãy kiểm tra xem số hàng nào đã được điều chỉnh giảm hoặc thay thế và trong số {missing} đơn vị hàng có bao nhiêu đã về nhưng chưa được ghi nhận. Khi nhà cung cấp đã điều chỉnh giảm, chỉ nhập phần còn thiếu, một lần, bằng chứng từ trả lại hàng mua. Đừng ghi nhận cùng một lần nhập kho hoặc cùng một khoản điều chỉnh giảm hai lần.',
  pl: '{item}: {units} szt. wróciło do dostawcy przed {bill}. Porównaj fakturę dostawcy ze wszystkimi częściami, które do niej wprowadzono. Jeśli faktura dostawcy nie obejmuje zwróconych sztuk, a faktura w Pacioli je obejmuje, albo suma części przekracza fakturę, zapytaj księgowego, zanim zapłacisz, złożysz deklarację lub cokolwiek zmienisz. Sprawdź, które sztuki skorygowano lub wymieniono i czy z tych {missing} szt. jakieś już przyszły, a nie są wprowadzone. Jeśli dostawca wystawił korektę, wprowadź tylko brakującą część, jeden raz, jako korektę zakupu. Nie wprowadzaj tego samego przyjęcia ani tej samej korekty dwa razy.',
};
/**
 * Issue 486: the draft of a bill made from the order. Its quantity says nothing
 * of the supplier's invoice, nor of a second delivery.
 */
const ASK_ORDER: HouseholdWords = {
  en: `Compare the draft with the supplier's invoice before approving it.
Does the invoice cover only the goods you kept? Have your agent change the draft to match the invoice. Don't enter a second bill or a debit note for the returned units.
Does the invoice include the returned units, with a credit to follow? Approve only if the bill matches the invoice. When the supplier gives you credit, record only the missing part once as a debit note against that bill.
Will the supplier replace the goods on the same invoice without a credit or new charge? Don't enter a debit note for those units. Before approval, ask your accountant how to record the invoice and the replacements. Record each delivery only once, when it arrives.`,
  vi: `Hãy đối chiếu bản nháp với hóa đơn của nhà cung cấp trước khi duyệt.
Hóa đơn chỉ có số hàng bạn giữ lại? Hãy yêu cầu trợ lý AI sửa bản nháp cho khớp với hóa đơn. Đừng nhập hóa đơn thứ hai hay chứng từ trả lại hàng mua cho số hàng đã trả lại.
Hóa đơn có cả số hàng đã trả lại, và nhà cung cấp sẽ điều chỉnh giảm? Chỉ duyệt nếu bản nháp khớp với hóa đơn. Khi nhà cung cấp đã điều chỉnh giảm, chỉ nhập phần còn thiếu, một lần, bằng chứng từ trả lại hàng mua cho hóa đơn này.
Nhà cung cấp sẽ gửi hàng thay thế theo cùng hóa đơn, không điều chỉnh giảm và không tính thêm tiền? Đừng nhập chứng từ trả lại hàng mua cho số hàng đó. Trước khi duyệt, hãy hỏi kế toán cách ghi nhận hóa đơn và hàng thay thế. Mỗi lần giao hàng chỉ nhập kho một lần, khi hàng về.`,
  pl: `Przed zatwierdzeniem porównaj wersję roboczą z fakturą dostawcy.
Faktura obejmuje tylko towar, który został? Poproś agenta o poprawienie wersji roboczej, aby zgadzała się z fakturą. Nie wprowadzaj drugiej faktury ani korekty zakupu za zwrócone sztuki.
Faktura obejmuje też zwrócone sztuki, a korekta dopiero przyjdzie? Zatwierdź tylko wtedy, gdy wersja robocza zgadza się z fakturą. Gdy dostawca wystawi korektę, wprowadź tylko brakującą część, jeden raz, jako korektę zakupu do tej faktury.
Dostawca wymieni towar w ramach tej samej faktury, bez korekty i bez nowej opłaty? Nie wprowadzaj korekty zakupu za te sztuki. Przed zatwierdzeniem zapytaj księgowego, jak ująć fakturę i nowy towar. Każdą dostawę wprowadź tylko raz, gdy przyjdzie.`,
};
const WENT_BEFORE: HouseholdWords = {
  en: '{units} of {item} went back to the supplier before {bill}.',
  vi: '{units} {item} đã được trả lại cho nhà cung cấp trước {bill}.',
  pl: '{item}: {units} szt. wróciło do dostawcy przed {bill}.',
};
const CHECK_ORDER: HouseholdWords = {
  en: "Check the supplier's invoice, credits and replacements against the bill, receipts and return. If the invoice excludes the returned units but the bill includes them, ask your accountant to check the bill before paying or changing anything. Don't enter a credit or a receipt just to clear the warning.",
  vi: 'Hãy đối chiếu hóa đơn, các khoản điều chỉnh giảm và hàng thay thế của nhà cung cấp với hóa đơn trong Pacioli, các phiếu nhập kho và phiếu trả hàng. Nếu hóa đơn của nhà cung cấp không có số hàng đã trả lại nhưng hóa đơn trong Pacioli có, hãy nhờ kế toán kiểm tra trước khi trả tiền hoặc thay đổi bất cứ điều gì. Đừng nhập chứng từ trả lại hàng mua hay phiếu nhập kho chỉ để cảnh báo này biến mất.',
  pl: 'Porównaj fakturę dostawcy, korekty i wymieniony towar z fakturą w Pacioli, przyjęciami i zwrotem. Jeśli faktura dostawcy nie obejmuje zwróconych sztuk, a faktura w Pacioli je obejmuje, poproś księgowego o jej sprawdzenie, zanim zapłacisz lub cokolwiek zmienisz. Nie wprowadzaj korekty ani przyjęcia tylko po to, by ostrzeżenie zniknęło.',
};
/** The goods receipt for the rest of such a bill. */
const REST: HouseholdWords = {
  en: "{units} of {item} went back to the supplier before {bill}, and Pacioli can't tell whether they are on it. It counts them as delivered for it. If the supplier's invoice doesn't have them, or new ones came for them, {missing} can be missing on this goods receipt. Once everything is in, count the goods. For those that are missing, have your agent enter a goods receipt of its own, not made from the bill, at the bill's price, with the VAT if you can't deduct it. Don't have a bill made from it.",
  vi: '{units} {item} đã được trả lại cho nhà cung cấp trước {bill}, và Pacioli không biết được hóa đơn có số hàng đó hay không. Pacioli tính số hàng đó là đã giao cho hóa đơn này. Nếu hóa đơn của nhà cung cấp không có số hàng đó, hoặc bạn đã nhận hàng mới thay thế, phiếu nhập kho này có thể thiếu {missing}. Khi toàn bộ hàng đã về, hãy kiểm đếm. Với số hàng còn thiếu, hãy yêu cầu trợ lý AI lập một phiếu nhập kho riêng, không lập từ hóa đơn, theo đơn giá trên hóa đơn, cộng thuế GTGT nếu bạn không được khấu trừ. Đừng lập hóa đơn từ phiếu nhập kho đó.',
  pl: '{item}: {units} szt. wróciło do dostawcy przed {bill}, a Pacioli nie może ustalić, czy faktura je obejmuje. Liczy je jako dostarczone do niej. Jeśli faktura dostawcy ich nie obejmuje albo przyszedł za nie nowy towar, na tym przyjęciu może brakować {missing} szt. Gdy wszystko przyjdzie, policz towar. Na brakujące sztuki poproś agenta o osobne przyjęcie, nieutworzone z faktury, po cenie z faktury, z VAT, jeśli go nie odliczasz. Nie twórz z niego faktury.',
};
/** A bill from before v0.4.90, whose rest counted them as delivered. */
const SHORT: HouseholdWords = {
  en: "{units} of {item} went back to the supplier before {bill} and aren't on it. So the goods receipt for the rest has {missing} too few, and {amount} stays on {account}. Once everything is in, count the goods, and have your agent enter one more goods receipt for them, not made from the bill{price}. Don't have a bill made from that goods receipt, and don't enter a debit note.",
  vi: '{units} {item} đã được trả lại cho nhà cung cấp trước {bill} và không có trên hóa đơn đó. Vì vậy phiếu nhập kho cho số hàng còn lại thiếu {missing}, và {amount} nằm lại ở {account}. Khi toàn bộ hàng đã về, hãy kiểm đếm, và yêu cầu trợ lý AI lập thêm một phiếu nhập kho cho số hàng đó, không lập từ hóa đơn{price}. Đừng lập hóa đơn từ phiếu nhập kho đó, và đừng nhập chứng từ trả lại hàng mua.',
  pl: '{item}: {units} szt. wróciło do dostawcy przed {bill} i nie ma ich na niej. Dlatego na przyjęciu reszty brakuje {missing} szt., a na {account} zostaje {amount}. Gdy wszystko przyjdzie, policz towar i poproś agenta o jeszcze jedno przyjęcie na te sztuki, nieutworzone z faktury{price}. Nie twórz faktury z tego przyjęcia i nie wprowadzaj faktury korygującej.',
};
const AT: HouseholdWords = {
  en: ', at {each} each',
  vi: ', với đơn giá {each}',
  pl: ', po {each} za sztukę',
};
const DIFFERENCE: HouseholdWords = {
  en: 'a difference',
  vi: 'một khoản chênh lệch',
  pl: 'różnica',
};
/** A goods return that the bill counted is cancelled, or will be. */
const MANY: HouseholdWords = {
  en: "{bill} counts {missing} of {item} as gone back before it, but that goods return is cancelled. If it was only entered again, nothing is wrong: don't enter a debit note for it. If the goods never went back, {missing} of them aren't on the bill: ask the supplier for a bill, or send them back. Of the rest, receive what really comes.",
  vi: '{bill} tính {missing} {item} là đã trả lại trước đó, nhưng phiếu trả hàng ấy đã bị hủy. Nếu phiếu đó chỉ được lập lại thì không có gì sai: đừng nhập chứng từ trả lại hàng mua cho số hàng đó. Nếu hàng thực ra chưa hề được trả lại, {missing} trong số đó không có trên hóa đơn: hãy yêu cầu nhà cung cấp lập hóa đơn, hoặc trả lại số hàng đó. Với số hàng còn lại, hãy nhập đúng số thực nhận.',
  pl: '{bill} liczy {missing} szt. {item} jako zwrócone przed nią, ale ten zwrot został anulowany. Jeśli tylko wprowadzono go ponownie, wszystko się zgadza: nie wprowadzaj za te sztuki faktury korygującej. Jeśli towar w ogóle nie wrócił, {missing} szt. nie ma na fakturze: poproś dostawcę o fakturę albo odeślij je. Z reszty przyjmij tyle, ile naprawdę przyjdzie.',
};
const CANCEL: HouseholdWords = {
  en: "{bill} counts {missing} of {item} from this goods return as not on it. If you cancel this only to enter it again, nothing goes wrong: don't enter a debit note for it. If the goods never went back, {missing} of them aren't on the bill: ask the supplier for a bill, or send them back. Of the rest, receive what really comes.",
  vi: '{bill} tính {missing} {item} của phiếu trả hàng này là không có trên hóa đơn. Nếu bạn hủy chỉ để lập lại thì không có gì sai: đừng nhập chứng từ trả lại hàng mua cho số hàng đó. Nếu hàng thực ra chưa hề được trả lại, {missing} trong số đó không có trên hóa đơn: hãy yêu cầu nhà cung cấp lập hóa đơn, hoặc trả lại số hàng đó. Với số hàng còn lại, hãy nhập đúng số thực nhận.',
  pl: '{bill} liczy {missing} szt. {item} z tego zwrotu jako nieobjęte fakturą. Jeśli anulujesz go tylko po to, by wprowadzić go ponownie, wszystko się zgadza: nie wprowadzaj za te sztuki faktury korygującej. Jeśli towar w ogóle nie wrócił, {missing} szt. nie ma na fakturze: poproś dostawcę o fakturę albo odeślij je. Z reszty przyjmij tyle, ile naprawdę przyjdzie.',
};
/** A debit note's draft. */
const NOTE_TOLD: HouseholdWords = {
  en: "{units} of {item} went back to the supplier before {bill}, and by its prices they aren't on it. If this debit note is for those, don't approve it: you don't owe for them, and the supplier owes you nothing.",
  vi: '{units} {item} đã được trả lại cho nhà cung cấp trước {bill}, và theo đơn giá thì hóa đơn không có số hàng đó. Nếu chứng từ này là cho số hàng đó, đừng duyệt: bạn không nợ tiền hàng đó, và nhà cung cấp cũng không nợ bạn.',
  pl: '{item}: {units} szt. wróciło do dostawcy przed {bill} i według cen nie ma ich na niej. Jeśli ta korekta dotyczy tych sztuk, nie zatwierdzaj jej: nic za nie nie jesteś winien ani dostawca nic nie jest winien Tobie.',
};
const NOTE_ASK: HouseholdWords = {
  en: "{units} of {item} went back to the supplier before {bill}. Did the supplier give you a credit note for these? If not, don't approve this.",
  vi: '{units} {item} đã được trả lại cho nhà cung cấp trước {bill}. Nhà cung cấp đã đưa hóa đơn điều chỉnh giảm cho số hàng này chưa? Nếu chưa, đừng duyệt chứng từ này.',
  pl: '{item}: {units} szt. wróciło do dostawcy przed {bill}. Czy dostawca wystawił na nie korektę? Jeśli nie, nie zatwierdzaj tego.',
};

const round = (n: number) => Math.round(n * 1e6) / 1e6;
const sum = (list: { units: number }[]) =>
  round(list.reduce((a, x) => a + x.units, 0));

/** Of goods that went back before a bill: on it or not, as far as it tells. */
export interface OnBill {
  item: string;
  batch: string;
  receipt: string;
  /** Not on it. */
  leftOff: number;
  /** Can't be told; 0 when the bill has no more than stayed. */
  untold: number;
  /** Of `untold`, how many can be missing; and what is still to come. */
  missing: number;
  more: number;
}

const onBillOf = (x: BackBefore): OnBill => {
  const leftOff = sum(leftOffOf(x));
  const more = round(Math.max(0, x.billed - x.stayed));
  const open = x.parts ? sum(x.parts) - leftOff : x.units;
  const untold = more > 0 ? round(open) : 0;
  const { item, batch, receipt } = x;
  const missing = Math.min(untold, more);
  return { item, batch, receipt, leftOff, untold, missing, more };
};

export const onBillBefore = async (bill: Invoice): Promise<OnBill[]> =>
  (await wentBackBefore(bill)).map(onBillOf);

const varsOf = (x: OnBill, units: number, bill = '') => ({
  item: x.item,
  bill,
  units: String(units),
  more: String(x.more),
  missing: String(x.missing),
});

/** On a bill's own page; `above` stands above the decision on its draft. */
export function billWords(bill: Invoice, its: OnBill[]) {
  const words: HouseholdWords[] = [];
  const above: HouseholdWords[] = [];
  for (const x of its) {
    // With nothing more on the bill than stayed, it is as any other.
    if (x.leftOff && x.more && !bill.submitted)
      words.push(
        fillReturnWords(x.untold ? TOLD_SOME : TOLD, varsOf(x, x.leftOff))
      );
    if (!x.untold) continue;
    const vars = varsOf(x, x.untold, bill.name ?? '');
    if (bill.submitted) above.push(fillReturnWords(POSTED, vars));
    else above.push(fillReturnWords(CANT_TELL, vars));
    words.push(above[above.length - 1]);
    if (!bill.submitted) words.push(ASK);
  }
  return { words, above };
}

/** The same on a bill made from the order: what to do once, for all of them. */
export function orderBillWords(bill: Invoice, its: OnBill[]) {
  const above = its.map((x) =>
    fillReturnWords(
      bill.submitted ? WENT_BEFORE : CANT_TELL,
      varsOf(x, x.untold, bill.name ?? '')
    )
  );
  return { words: [...above, bill.submitted ? CHECK_ORDER : ASK_ORDER], above };
}

/** On the draft of the goods receipt for the rest of a bill, by item. */
export async function restWords(
  doc: Doc,
  /** Less what the bill's debit notes gave back. */
  stillAsked: (bill: Invoice, its: OnBill[]) => Promise<OnBill[]>
): Promise<{ bill: Invoice; words: HouseholdWords[] } | null> {
  const name = doc.backReference as string | undefined;
  if (doc.schemaName !== PurchaseReceipt || doc.returnAgainst || !name)
    return null;
  if (doc.submitted || doc.cancelled) return null;
  const { fyo } = doc;
  const bill = (await fyo.doc.getDoc(PurchaseInvoice, name)) as Invoice;
  if (!bill.submitted || bill.cancelled) return null;
  const mine = new Set(
    ((doc.items as Doc[] | undefined) ?? []).map((r) => String(r.item ?? ''))
  );
  const back = await wentBackBefore(bill);
  const words: HouseholdWords[] = [];
  for (const x of await stillAsked(bill, back.map(onBillOf)))
    if (mine.has(x.item) && x.untold)
      words.push(fillReturnWords(REST, varsOf(x, x.untold, name)));
  for (const [item, n] of await restIsOff(bill, back))
    if (mine.has(item)) words.push(await offWords(bill, item, n, back));
  return words.length ? { bill, words } : null;
}

/** What is off in the count of a posted bill: too few, or too many. */
async function offWords(
  bill: Invoice,
  item: string,
  n: number,
  back: BackBefore[]
): Promise<HouseholdWords> {
  const { fyo } = bill;
  const vars = {
    item,
    bill: bill.name ?? '',
    units: String(sum(back.filter((x) => x.item === item).flatMap(leftOffOf))),
    missing: String(Math.abs(n)),
  };
  if (n < 0) return fillReturnWords(MANY, vars);
  const each = await priceOfRest(bill, item);
  return fillReturnWords(SHORT, {
    ...vars,
    account: notInvoicedAccount(fyo),
    amount: each ? amountIn(fyo, each.mul(String(n))) : DIFFERENCE,
    price: each
      ? fillReturnWords(AT, { each: amountIn(fyo, each) })
      : { en: '', vi: '', pl: '' },
  });
}

/** What one of those still to come costs, with VAT that is a cost; or null. */
async function priceOfRest(bill: Invoice, item: string): Promise<Money | null> {
  const account = receivedNotBilledAccount(bill.fyo);
  const receipt = bill.backReference;
  if (!account || !receipt) return null;
  const amounts = new Map(
    (await receiptLineAmounts(bill)).map((x) => [x.row, x.posted])
  );
  const prices = new Map<string, Money>();
  for (const l of bill.items ?? []) {
    if (l.item !== item) continue;
    const key = `${item}\u0000${(l.batch as string) || ''}`;
    const told = await linesThatCame(bill, receipt, account, key);
    if (!told) return null;
    const own = told.lines.find((x) => x.row === l.name);
    if (!own || !(own.units > own.came)) continue;
    const posted = amounts.get(l.name!);
    const each =
      posted?.div(String(own.units)) ??
      bill.fyo.pesa((l.rate?.float ?? 0) * (bill.exchangeRate || 1));
    prices.set(each.round(), each);
  }
  return prices.size === 1 ? [...prices.values()][0] : null;
}

/** Of a debit note's draft: goods with more on it than went back after its bill. */
async function wentBefore(
  note: Doc
): Promise<{ bill: Invoice; its: OnBill[] } | null> {
  const { fyo, schemaName, returnAgainst } = note;
  if (schemaName !== PurchaseInvoice || !returnAgainst) return null;
  if (note.submitted || note.cancelled) return null;
  const name = String(returnAgainst);
  const bill = (await fyo.doc.getDoc(PurchaseInvoice, name)) as Invoice;
  const its = (await onBillBefore(bill)).filter((x) => x.leftOff || x.untold);
  if (!its.length) return null;
  const live = { submitted: true, cancelled: false };
  const unitsIn = async (
    type: string,
    filters: Record<string, string>,
    item: string
  ) => {
    const names = (
      (await fyo.db.getAllRaw(type, {
        fields: ['name'],
        filters: { ...filters, ...live },
      })) as { name: string }[]
    ).map((r) => r.name);
    const rows = names.length
      ? ((await fyo.db.getAllRaw(`${type}Item`, {
          fields: ['quantity'],
          filters: { parent: ['in', names], item },
        })) as { quantity: number }[])
      : [];
    return rows.reduce((a, r) => a + Math.abs(r.quantity), 0);
  };
  const out: OnBill[] = [];
  for (const item of new Set(its.map((x) => x.item))) {
    const mine = ((note.items as Doc[] | undefined) ?? [])
      .filter((l) => l.item === item)
      .reduce((a, l) => a + Math.abs(Number(l.quantity ?? 0)), 0);
    const all = its.filter((x) => x.item === item);
    const back = await unitsIn(
      PurchaseReceipt,
      { returnAgainst: all[0].receipt },
      item
    );
    const had = await unitsIn(PurchaseInvoice, { returnAgainst: name }, item);
    const before = (await wentBackBefore(bill)).filter((x) => x.item === item);
    // Those that went back after the bill are what it is for, first.
    if (mine > Math.max(0, back - sum(before) - had)) out.push(...all);
  }
  return out.length ? { bill, its: out } : null;
}

const goodsOf = (x: OnBill) => `${x.item}\u0000${x.batch}`;

export interface OffBill {
  bill: string;
  /** By item and batch. */
  goods: Set<string>;
}

/** The goods of which a debit note's page says that its bill hasn't got them. */
export async function offItsBill(note: Doc): Promise<OffBill | null> {
  const of = await wentBefore(note);
  const goods = new Set(of?.its.filter((x) => x.leftOff).map(goodsOf));
  return of && goods.size ? { bill: of.bill.name!, goods } : null;
}

/** On a debit note's draft, about goods that went back before its bill. */
export async function noteWords(
  note: Doc,
  /** Goods that another question on it is about (goodsBackAsks.ts). */
  named: NamedBack[] = []
): Promise<{ bill: string; receipt: string; words: HouseholdWords[] } | null> {
  const of = await wentBefore(note);
  if (!of) return null;
  const name = of.bill.name!;
  const asked = await namedBefore(of.bill, named);
  const words: HouseholdWords[] = [];
  for (const x of of.its) {
    if (x.leftOff)
      words.push(fillReturnWords(NOTE_TOLD, varsOf(x, x.leftOff, name)));
    const open = round(x.untold - (asked.get(goodsOf(x)) ?? 0));
    if (open > 0) words.push(fillReturnWords(NOTE_ASK, varsOf(x, open, name)));
  }
  return words.length
    ? { bill: name, receipt: of.its[0].receipt, words }
    : null;
}

/** Of `named`, by item and batch: the units that went back before `bill`. */
async function namedBefore(bill: Invoice, named: NamedBack[]) {
  const out = new Map<string, number>();
  if (!named.length) return out;
  const { fyo } = bill;
  const at = (await postedAt(fyo, [bill.name!])).get(bill.name!);
  const rows = (await fyo.db.getAllRaw(ModelNameEnum.StockLedgerEntry, {
    fields: ['referenceName', 'created'],
    filters: {
      referenceType: PurchaseReceipt,
      referenceName: ['in', named.map((x) => x.name)],
    },
  })) as { referenceName: string; created: string }[];
  // The same time as wentBackBefore reads.
  const before = new Set(
    rows.flatMap((r) =>
      at && String(r.created ?? '') >= at ? [] : [r.referenceName]
    )
  );
  for (const x of named)
    if (before.has(x.name))
      out.set(x.goods, round((out.get(x.goods) ?? 0) + x.units));
  return out;
}

/** On the cancel of a goods return that a posted bill counted. */
export async function cancelWords(doc: Doc): Promise<HouseholdWords[]> {
  if (doc.backReference || !doc.returnAgainst) return [];
  const { fyo } = doc;
  const bills = (await fyo.db.getAllRaw(PurchaseInvoice, {
    fields: ['name', 'returnAgainst'],
    filters: {
      backReference: String(doc.returnAgainst),
      ...{ submitted: true, cancelled: false },
    },
  })) as { name: string; returnAgainst: string | null }[];
  const own = bills.filter((b) => !b.returnAgainst);
  if (own.length !== 1) return [];
  const [{ name }] = own;
  const bill = (await fyo.doc.getDoc(PurchaseInvoice, name)) as Invoice;
  const back = await wentBackBefore(bill);
  const off = await restIsOff(bill, back);
  const words: HouseholdWords[] = [];
  for (const x of back.map(onBillOf)) {
    const mine = ((doc.items as Doc[] | undefined) ?? [])
      .filter(
        (l) => l.item === x.item && ((l.batch as string) || '') === x.batch
      )
      .reduce((a, l) => a + Math.abs(Number(l.quantity ?? 0)), 0);
    const missing = Math.min(mine, x.leftOff);
    if (!(missing > 0) || off.has(x.item)) continue;
    const vars = { ...varsOf(x, missing, name), missing: String(missing) };
    words.push(fillReturnWords(CANCEL, vars));
  }
  return words;
}

const dayOf = (d: unknown) =>
  storedCalendarDate(d as string) ?? String(d ?? '').slice(0, 10);

/** Month end's list: posted bills where such goods still make a difference. */
export async function backBeforeLeft(
  fyo: Fyo,
  toDate: string,
  limit: number,
  /** Bills that wait for a debit note, or for nothing (waitingNotes.ts). */
  waiting: Map<string, number>
): Promise<BackBeforeLeft | null> {
  const account = receivedNotBilledAccount(fyo);
  if (!account) return null;
  const fields = ['name', 'date', 'party', 'backReference', 'returnAgainst'];
  type Paper = Record<string, string | null> & { cancelled?: unknown };
  const receipts = (await fyo.db.getAllRaw(PurchaseReceipt, {
    fields: [...fields, 'cancelled'],
    filters: { submitted: true },
  })) as Paper[];
  const from = new Set(
    receipts.flatMap((r) =>
      r.returnAgainst && !r.backReference ? [r.returnAgainst] : []
    )
  );
  if (!from.size) return null;
  const bills = (
    (await fyo.db.getAllRaw(PurchaseInvoice, {
      fields,
      filters: { submitted: true, cancelled: false },
    })) as Paper[]
  ).filter((b) => dayOf(b.date) <= toDate);
  const out: BackBeforeLeft['bills'] = [];
  for (const b of bills) {
    const receipt = b.backReference ?? '';
    if (b.returnAgainst || !from.has(receipt)) continue;
    const name = b.name!;
    const bill = (await fyo.doc.getDoc(PurchaseInvoice, name)) as Invoice;
    const back = await wentBackBefore(bill);
    const documents = [
      { schemaName: PurchaseInvoice, name },
      { schemaName: PurchaseReceipt, name: receipt },
    ];
    const head = { bill: name, party: b.party ?? '', date: dayOf(b.date) };
    const add = (
      kind: BackBeforeLeft['bills'][number]['kind'],
      item: string,
      units: number,
      words: HouseholdWords
    ) => out.push({ ...head, receipt, kind, item, units, documents, words });
    for (const x of back.map(onBillOf))
      if (x.untold && waiting.has(`${name}\u0000${x.item}`))
        add(
          'untold',
          x.item,
          x.untold,
          fillReturnWords(POSTED, varsOf(x, x.untold, name))
        );
    const notes = bills.filter((x) => x.returnAgainst === name);
    for (const [item, n] of await restIsOff(bill, back)) {
      if (await canBeForRest(bill, notes, item)) continue;
      const left = (bill.items ?? [])
        .filter((l) => l.item === item)
        .reduce((a, l) => a + leftToTransfer(l), 0);
      // The others are in, and those don't come.
      if (n < 0 && round(left + n) === 0) continue;
      if (n > 0) {
        if ((await ownUnits(fyo, receipts, bills, b.party, item)) >= n)
          continue;
        const its = receipts.filter((r) => r.backReference === name);
        const names = [name, receipt, ...its.map((r) => r.name!)];
        if (await isNamedOn(fyo, account, names)) continue;
      }
      const kind = n > 0 ? 'short' : 'many';
      add(kind, item, Math.abs(n), await offWords(bill, item, n, back));
    }
  }
  if (!out.length) return null;
  return { count: out.length, bills: out.slice(0, limit) };
}

/**
 * Whether a debit note can be for some of the item that are still to come: it
 * has the price and discount of such a line, or the lines can't be told.
 */
async function canBeForRest(
  bill: Invoice,
  notes: Record<string, unknown>[],
  item: string
): Promise<boolean> {
  if (!notes.length) return false;
  const { fyo, backReference: receipt } = bill;
  const account = receivedNotBilledAccount(fyo);
  if (!receipt || !account) return true;
  const its = (bill.items ?? []).filter((l) => l.item === item);
  const toCome = new Set<string>();
  for (const batch of new Set(its.map((l) => (l.batch as string) || ''))) {
    const key = `${item}\u0000${batch}`;
    const told = await linesThatCame(bill, receipt, account, key);
    if (!told) return true;
    for (const l of its)
      if (told.lines.some((x) => x.row === l.name && x.units > x.came))
        toCome.add(priceOf(l));
  }
  for (const { name } of notes) {
    const note = (await fyo.doc.getDoc(
      PurchaseInvoice,
      name as string
    )) as Invoice;
    if (note.items?.some((l) => l.item === item && toCome.has(priceOf(l))))
      return true;
  }
  return false;
}

/** A line's price and its discount, for each unit. */
const priceOf = (l: InvoiceItem) =>
  `${l.rate?.float ?? 0} ${offOf({ ...l.getValidDict(false, true) })}`;

/** Units of the item that came on their own, and that no bill was made from. */
async function ownUnits(
  fyo: Fyo,
  receipts: (Record<string, string | null> & { cancelled?: unknown })[],
  bills: Record<string, string | null>[],
  party: string | null,
  item: string
): Promise<number> {
  const names = receipts
    .filter(
      (r) =>
        !r.cancelled &&
        !r.backReference &&
        !r.returnAgainst &&
        r.party === party &&
        !bills.some((b) => b.backReference === r.name)
    )
    .map((r) => r.name!);
  if (!names.length) return 0;
  const rows = (await fyo.db.getAllRaw(ModelNameEnum.PurchaseReceiptItem, {
    fields: ['quantity'],
    filters: { parent: ['in', names], item },
  })) as { quantity: number }[];
  return rows.reduce((a, r) => a + Number(r.quantity ?? 0), 0);
}
