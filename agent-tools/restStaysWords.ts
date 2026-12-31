/** Issue 440: what restStays.ts says, in the three languages. */
type Words = Record<'en' | 'vi' | 'pl', string>;

/** Other sales and uses that were not cancelled. */
const OTHERS_LINE: Words = {
  en: '{item}: costs recorded for other sales or stock issues of this item may be wrong ({documents}). Pacioli can’t tell by how much.',
  vi: '{item}: giá vốn hoặc chi phí đã ghi nhận cho những lần bán hoặc xuất kho khác của mặt hàng này có thể bị sai ({documents}). Pacioli không xác định được mức chênh lệch.',
  pl: '{item}: koszty zaksięgowane przy innych sprzedażach lub rozchodach tego towaru mogą być błędne ({documents}). Pacioli nie może ustalić, o ile.',
};
export const REST_STAYS_LINE: Record<
  'high' | 'low' | 'either' | 'unknown' | 'others',
  Words
> = {
  others: OTHERS_LINE,
  unknown: {
    en: '{item}: the cost of goods sold may be too high or too low ({documents}). Pacioli can’t tell by how much.',
    vi: '{item}: giá vốn hàng bán có thể cao hơn hoặc thấp hơn số đúng ({documents}). Pacioli không xác định được mức chênh lệch.',
    pl: '{item}: koszt sprzedanych towarów może być zawyżony lub zaniżony ({documents}). Pacioli nie może ustalić, o ile.',
  },
  high: {
    en: '{item}: the cost of goods sold may be too high. Estimated difference: {amount} ({documents}).',
    vi: '{item}: giá vốn hàng bán có thể cao hơn số đúng. Chênh lệch ước tính: {amount} ({documents}).',
    pl: '{item}: koszt sprzedanych towarów może być zawyżony. Szacowana różnica: {amount} ({documents}).',
  },
  low: {
    en: '{item}: the cost of goods sold may be too low. Estimated difference: {amount} ({documents}).',
    vi: '{item}: giá vốn hàng bán có thể thấp hơn số đúng. Chênh lệch ước tính: {amount} ({documents}).',
    pl: '{item}: koszt sprzedanych towarów może być zaniżony. Szacowana różnica: {amount} ({documents}).',
  },
  either: {
    en: '{item}: the cost of goods sold may be too high or too low. Estimated difference: {amount} ({documents}).',
    vi: '{item}: giá vốn hàng bán có thể cao hơn hoặc thấp hơn số đúng. Chênh lệch ước tính: {amount} ({documents}).',
    pl: '{item}: koszt sprzedanych towarów może być zawyżony lub zaniżony. Szacowana różnica: {amount} ({documents}).',
  },
};
/** The same for goods used or made into others, on the return's account. */
export const USED_STAYS_LINE: Record<
  'high' | 'low' | 'either' | 'several' | 'unknown' | 'others',
  Words
> = {
  others: OTHERS_LINE,
  unknown: {
    en: '{item}: the amount on {account} may be too high or too low ({documents}). Pacioli can’t tell by how much.',
    vi: '{item}: số tiền trên tài khoản {account} có thể cao hơn hoặc thấp hơn số đúng ({documents}). Pacioli không xác định được mức chênh lệch.',
    pl: '{item}: kwota na koncie {account} może być zawyżona lub zaniżona ({documents}). Pacioli nie może ustalić, o ile.',
  },
  high: {
    en: '{item}: the amount on {account} may be too high. Estimated difference: {amount} ({documents}).',
    vi: '{item}: số tiền trên tài khoản {account} có thể cao hơn số đúng. Chênh lệch ước tính: {amount} ({documents}).',
    pl: '{item}: kwota na koncie {account} może być zawyżona. Szacowana różnica: {amount} ({documents}).',
  },
  low: {
    en: '{item}: the amount on {account} may be too low. Estimated difference: {amount} ({documents}).',
    vi: '{item}: số tiền trên tài khoản {account} có thể thấp hơn số đúng. Chênh lệch ước tính: {amount} ({documents}).',
    pl: '{item}: kwota na koncie {account} może być zaniżona. Szacowana różnica: {amount} ({documents}).',
  },
  either: {
    en: '{item}: the amount on {account} may be too high or too low. Estimated difference: {amount} ({documents}).',
    vi: '{item}: số tiền trên tài khoản {account} có thể cao hơn hoặc thấp hơn số đúng. Chênh lệch ước tính: {amount} ({documents}).',
    pl: '{item}: kwota na koncie {account} może być zawyżona lub zaniżona. Szacowana różnica: {amount} ({documents}).',
  },
  several: {
    en: '{item}: check {account} ({documents}). The difference may be larger than {amount} or go either way.',
    vi: '{item}: hãy kiểm tra tài khoản {account} ({documents}). Số tiền ghi sổ có thể cao hơn hoặc thấp hơn số đúng, và chênh lệch có thể vượt quá {amount}.',
    pl: '{item}: sprawdź konto {account} ({documents}). Kwota może być zawyżona lub zaniżona, a różnica może przekraczać {amount}.',
  },
};
/** Not always a goods return: a debit note after it is one too. */
const RECORDED: Words = {
  en: 'Pacioli recorded a cost difference for this item on one or more of the documents listed.',
  vi: 'Pacioli đã ghi nhận chênh lệch giá vốn hoặc chi phí của mặt hàng này trên một hoặc nhiều chứng từ nêu trên.',
  pl: 'Pacioli zaksięgował różnicę w koszcie tego towaru na podstawie jednego lub kilku wymienionych dokumentów.',
};
const USED_ACCOUNT: Words = {
  en: 'Where an account is shown, it’s the one Pacioli used to record the difference for the documents listed. It can be cost of goods sold even if the stock issue used another account.',
  vi: 'Nếu có nêu tài khoản, đó là tài khoản Pacioli dùng để ghi nhận chênh lệch liên quan đến các chứng từ được liệt kê. Đó có thể là tài khoản giá vốn hàng bán, dù phiếu xuất kho dùng tài khoản khác.',
  pl: 'Jeśli podano konto, Pacioli zaksięgował na nim różnicę wynikającą z wymienionych dokumentów. Może to być konto kosztu sprzedanych towarów, nawet jeśli na dokumencie rozchodu wskazano inne konto.',
};
const USED_SEVERAL: Words = {
  en: 'If a receipt had this item at several prices, the difference can be larger or go the other way.',
  vi: 'Nếu một phiếu nhập kho có mặt hàng này với nhiều giá, chênh lệch có thể lớn hơn hoặc theo chiều ngược lại.',
  pl: 'Jeśli jedno przyjęcie towaru miało ten towar w kilku cenach, różnica może być większa albo w drugą stronę.',
};
/** Of the stock, and of an account that is shown. */
const USED_YEAR_END: Words = {
  en: 'If any quantity or value remains at year end, ask your accountant before closing the year.',
  vi: 'Nếu cuối năm còn hàng hoặc còn giá trị trong kho, hãy hỏi kế toán trước khi khóa sổ năm.',
  pl: 'Jeśli na koniec roku zostanie jakaś ilość albo wartość, zapytaj księgowego przed zamknięciem roku.',
};
const USED_YEAR_END_ACCOUNT: Words = {
  en: 'If the account shown is separate from cost of goods sold, ask even if you sold everything. The total cost can be right while both accounts are wrong.',
  vi: 'Nếu tài khoản nêu ở đây không phải là tài khoản giá vốn hàng bán, hãy hỏi kế toán cả khi bạn đã bán hết hàng: tổng chi phí có thể đúng trong khi cả hai tài khoản đều sai.',
  pl: 'Jeśli wskazane konto jest inne niż konto kosztu sprzedanych towarów, zapytaj księgowego nawet po sprzedaży całego zapasu. Suma kosztów może się zgadzać, choć kwoty na obu kontach są błędne.',
};
const USED_LATER: Words = {
  en: 'A later sale won’t correct an earlier period. A journal entry alone won’t change the cost Pacioli carries in stock.',
  vi: 'Lần bán sau không sửa được kỳ trước. Chỉ lập bút toán điều chỉnh thì không thay đổi được giá trị hàng tồn kho trong sổ kho của Pacioli.',
  pl: 'Późniejsza sprzedaż nie poprawi rozliczenia wcześniejszego okresu. Sam zapis w dzienniku nie zmieni wyceny zapasów w Pacioli.',
};
const USED_ASKED: Words = {
  en: 'If you cancel this movement, the amount on the account shown here may be wrong and stock may be off in the opposite direction. Ask your accountant before cancelling if you’re unsure.',
  vi: 'Nếu bạn hủy phiếu này, số tiền trên tài khoản hiển thị có thể bị sai và giá trị hàng trong kho có thể lệch theo chiều ngược lại. Nếu chưa chắc, hãy hỏi kế toán trước khi hủy.',
  pl: 'Jeśli anulujesz ten ruch, kwota na wskazanym koncie może być błędna, a wartość zapasów może się różnić od prawidłowej w przeciwną stronę. W razie wątpliwości zapytaj księgowego przed anulowaniem.',
};
const USED_CANCELLED: Words = {
  en: 'After you cancelled this movement, the amount on the account shown here may be wrong.',
  vi: 'Sau khi bạn hủy phiếu này, số tiền trên tài khoản hiển thị có thể bị sai.',
  pl: 'Po anulowaniu tego ruchu kwota na wskazanym koncie może być błędna.',
};
const USED_LEFT: Words = {
  en: 'Some or all of the difference may still be in stock.',
  vi: 'Một phần hoặc toàn bộ chênh lệch có thể vẫn nằm trong giá trị hàng trong kho.',
  pl: 'Część lub całość różnicy może nadal być uwzględniona w wartości zapasów.',
};
const USED_ENDS: Words = {
  en: 'This notice can disappear when both the quantity and stock value reach zero.',
  vi: 'Thông báo này có thể biến mất khi cả số lượng lẫn giá trị trong kho về 0.',
  pl: 'Ten komunikat może zniknąć, gdy ilość i wartość w magazynie spadną do zera.',
};
const OTHERS_ASKED: Words = {
  en: 'Cancelling this movement may affect costs recorded for other sales or stock issues.',
  vi: 'Việc hủy phiếu này có thể ảnh hưởng đến giá vốn hoặc chi phí đã ghi nhận cho các lần bán hoặc xuất kho khác.',
  pl: 'Anulowanie tego ruchu może wpłynąć na koszty innych sprzedaży lub rozchodów.',
};
const OTHERS_CANCELLED: Words = {
  en: 'After this cancellation, check the costs recorded for other sales or stock issues.',
  vi: 'Sau khi hủy phiếu này, hãy kiểm tra giá vốn hoặc chi phí đã ghi nhận cho các lần bán hoặc xuất kho khác.',
  pl: 'Po anulowaniu tego ruchu sprawdź koszty innych sprzedaży lub rozchodów.',
};
const OTHERS_UNSURE: Words = {
  en: 'If you’re unsure, ask your accountant before cancelling or closing the year.',
  vi: 'Nếu chưa chắc, hãy hỏi kế toán trước khi hủy hoặc khóa sổ năm.',
  pl: 'W razie wątpliwości zapytaj księgowego przed anulowaniem lub zamknięciem roku.',
};
const OTHERS_AFTER: Words = {
  en: 'If you’re unsure, ask your accountant before making a correction or closing the year.',
  vi: 'Nếu chưa chắc, hãy hỏi kế toán trước khi điều chỉnh hoặc khóa sổ năm.',
  pl: 'W razie wątpliwości zapytaj księgowego przed wprowadzeniem korekty lub zamknięciem roku.',
};
/** Of each paragraph its texts. */
const paragraphs = (...all: Words[][]): Words => {
  const of = (lang: keyof Words) =>
    all.map((some) => some.map((w) => w[lang]).join(' ')).join('\n');
  return { en: of('en'), vi: of('vi'), pl: of('pl') };
};
/** What the lines show: amounts, accounts without one, or only others. */
export type Shown = 'amounts' | 'unknown' | 'others';
const usedStays = (shown: Shown) => {
  if (shown === 'others')
    return {
      asked: paragraphs(
        [OTHERS_ASKED, OTHERS_UNSURE],
        [RECORDED],
        [USED_YEAR_END, USED_LATER]
      ),
      cancelled: paragraphs(
        [OTHERS_CANCELLED, OTHERS_AFTER, USED_YEAR_END],
        [RECORDED, USED_ENDS],
        [USED_LATER]
      ),
    };
  const several = shown === 'amounts' ? [USED_SEVERAL] : [];
  const yearEnd = [USED_YEAR_END, USED_YEAR_END_ACCOUNT];
  return {
    asked: paragraphs(
      [USED_ASKED],
      [RECORDED, USED_ACCOUNT],
      [...several, ...yearEnd, USED_LATER]
    ),
    cancelled: paragraphs(
      [USED_CANCELLED, ...yearEnd],
      [RECORDED, USED_ACCOUNT, USED_LEFT, USED_ENDS],
      [...several, USED_LATER]
    ),
  };
};
/**
 * Beside the request to cancel the movement, and at Month end after it. The
 * first paragraph is what to do: the pages fold the others.
 */
export const USED_STAYS = {
  amounts: usedStays('amounts'),
  unknown: usedStays('unknown'),
  others: usedStays('others'),
};
const REST_OFF: Words = {
  en: 'If sold goods come back, or their sale is cancelled, the cost of goods sold can be off.',
  vi: 'Nếu hàng đã bán quay về kho hoặc lần bán đó bị hủy, giá vốn hàng bán có thể lệch so với số đúng.',
  pl: 'Jeśli sprzedane towary wrócą albo sprzedaż zostanie anulowana, koszt sprzedanych towarów może być niedokładny.',
};
const REST_SEVERAL: Words = {
  en: 'The difference can exceed the estimate or go the other way if one receipt had the item at several prices.',
  vi: 'Nếu một phiếu nhập kho ghi mặt hàng này theo nhiều mức giá, chênh lệch có thể lớn hơn mức ước tính hoặc theo chiều ngược lại.',
  pl: 'Jeśli na jednym przyjęciu towar miał kilka cen, różnica może przekroczyć szacunek lub mieć przeciwny kierunek.',
};
const REST_SOME: Words = {
  en: 'If only some of the sold goods came back, the cost can also be right already: that depends on how your accountant works it out.',
  vi: 'Nếu chỉ một phần hàng đã bán quay về kho, giá vốn cũng có thể đã đúng: điều đó tùy theo cách tính của kế toán.',
  pl: 'Jeśli wróciła tylko część sprzedanych towarów, koszt może też być już prawidłowy: zależy to od sposobu liczenia przez księgowego.',
};
const REST_ESTIMATE: Words = {
  en: 'Any amount shown is an estimate. Selling the goods later may offset some or all of the difference in cost of goods sold. It won’t correct an earlier period.',
  vi: 'Số tiền hiển thị, nếu có, chỉ là ước tính. Việc bán hàng sau đó có thể bù trừ một phần hoặc toàn bộ chênh lệch giá vốn hàng bán nhưng không sửa được số liệu của kỳ trước.',
  pl: 'Każda podana kwota jest szacunkowa. Późniejsza sprzedaż może wyrównać część lub całość różnicy w koszcie sprzedanych towarów. Nie poprawi rozliczenia wcześniejszego okresu.',
};
const REST_THEN: Words = {
  en: "If they go back to the supplier instead, it can stay as a value with no goods: ask your accountant. This notice stays until neither goods nor a value of the item are left, even if most of the difference has gone by then. If the goods won't be sold by the end of the year, ask your accountant before the year is closed. Don't correct it with a journal entry alone.",
  vi: 'Nếu hàng được trả lại nhà cung cấp, chênh lệch có thể vẫn còn dù không còn hàng: hãy hỏi kế toán. Thông báo này còn hiện cho đến khi mặt hàng đó không còn cả hàng lẫn giá trị trong kho, dù khi đó phần lớn chênh lệch đã hết. Nếu đến cuối năm vẫn chưa bán hết hàng, hãy hỏi kế toán trước khi khóa sổ năm. Đừng chỉ dùng một bút toán để điều chỉnh.',
  pl: 'Jeśli towary wrócą do dostawcy, może pozostać wartość bez towaru: zapytaj księgowego. Ten komunikat pozostaje, dopóki w magazynie jest ten towar albo jego wartość, nawet jeśli większość różnicy już się wyrównała. Jeśli towary nie zostaną sprzedane do końca roku, zapytaj księgowego przed zamknięciem roku. Nie poprawiaj tego wyłącznie zapisem w dzienniku.',
};
const SALE_ASKED: Words = {
  en: 'Cancelling this sale may affect costs recorded for other sales or stock issues.',
  vi: 'Việc hủy lần bán này có thể ảnh hưởng đến giá vốn hoặc chi phí đã ghi nhận cho các lần bán hoặc xuất kho khác.',
  pl: 'Anulowanie tej sprzedaży może wpłynąć na koszty innych sprzedaży lub rozchodów.',
};
const SALE_CANCELLED: Words = {
  en: 'After this cancellation, check the costs recorded for other sales or stock issues.',
  vi: 'Sau khi hủy lần bán này, hãy kiểm tra giá vốn hoặc chi phí đã ghi nhận cho các lần bán hoặc xuất kho khác.',
  pl: 'Po anulowaniu tej sprzedaży sprawdź koszty innych sprzedaży lub rozchodów.',
};
/** Only others: the title for the sale's own cost doesn't fit then. */
export const OTHERS_TITLE: Words = {
  en: 'Check the costs of other sales or stock issues',
  vi: 'Kiểm tra giá vốn hoặc chi phí của các lần bán hoặc xuất kho khác',
  pl: 'Sprawdź koszty innych sprzedaży lub rozchodów',
};
export const REST_STAYS = {
  amounts: paragraphs(
    [RECORDED, REST_OFF, REST_SEVERAL, REST_SOME],
    [REST_ESTIMATE, REST_THEN]
  ),
  unknown: paragraphs(
    [RECORDED, REST_OFF, REST_SOME],
    [REST_ESTIMATE, REST_THEN]
  ),
  others: {
    asked: paragraphs(
      [SALE_ASKED, OTHERS_UNSURE],
      [RECORDED],
      [USED_YEAR_END, USED_LATER]
    ),
    cancelled: paragraphs(
      [SALE_CANCELLED, OTHERS_AFTER, USED_YEAR_END],
      [RECORDED, USED_ENDS],
      [USED_LATER]
    ),
  },
};

/** Issue 443: `one` where the goods there have one price. */
export const WORTH_OUTSIDE_LINE: Record<'one' | 'several' | 'none', Words> = {
  one: {
    en: '{item}: {units} left after {document}, worth {value}. By the prices you paid for this item: {from}',
    vi: '{item}: còn {units} sau {document}, giá trị {value}. Theo các đơn giá bạn đã mua mặt hàng này: {from}',
    pl: '{item}: po {document} zostało {units}, warte {value}. Według cen zakupu tego towaru: {from}',
  },
  several: {
    en: '{item}: {units} left after {document}, worth {value}. By the prices you paid for this item: {from} to {to}',
    vi: '{item}: còn {units} sau {document}, giá trị {value}. Theo các đơn giá bạn đã mua mặt hàng này: từ {from} đến {to}',
    pl: '{item}: po {document} zostało {units}, warte {value}. Według cen zakupu tego towaru: od {from} do {to}',
  },
  none: {
    en: '{item}: none left after {document}, but a value of {value}',
    vi: '{item}: không còn hàng sau {document}, nhưng còn giá trị {value}',
    pl: '{item}: po {document} nic nie zostało, ale jest wartość {value}',
  },
};
export const WORTH_OUTSIDE: Words = {
  en: "These goods went back to the supplier from a goods receipt with the item at several prices, or with free goods. The value of the remaining goods no longer matched their prices. The difference went the other way on the account Pacioli used for the supplier return, which can be cost of goods sold or another account. Other such goods returns can be off too, without being named here. If customers have brought goods back since, the value has changed again: it can be right now, or still be off.\nCancel nothing, and don't correct it with a journal entry alone. Show your accountant the goods return and the value of the item before the year is closed. This notice stays until neither goods nor a value of the item are left, also when your accountant has dealt with it.",
  vi: 'Hàng này đã được trả lại nhà cung cấp từ một phiếu nhập kho có mặt hàng đó với nhiều giá, hoặc có hàng tặng. Giá trị của số hàng còn lại khi đó không khớp với giá mua. Tài khoản mà Pacioli dùng để ghi nhận chênh lệch khi trả hàng cho nhà cung cấp bị lệch theo chiều ngược lại. Đó có thể là tài khoản giá vốn hàng bán hoặc một tài khoản khác. Những lần trả hàng khác như vậy cũng có thể bị lệch mà không được nêu ở đây. Nếu sau đó khách đã trả lại hàng, giá trị này đã thay đổi thêm: có thể đã đúng, hoặc vẫn còn lệch.\nĐừng hủy chứng từ nào, và đừng chỉ dùng một bút toán để điều chỉnh. Hãy cho kế toán xem phiếu trả hàng và giá trị của mặt hàng trước khi khóa sổ năm. Thông báo này còn hiện cho đến khi mặt hàng đó không còn cả hàng lẫn giá trị trong kho, kể cả khi kế toán đã xử lý xong.',
  pl: 'Te towary wróciły do dostawcy z przyjęcia, które miało ten towar w kilku cenach albo z towarem gratis. Wartość pozostałych towarów nie odpowiadała wtedy ich cenom. Na koncie, na którym Pacioli ujął różnicę przy zwrocie do dostawcy, odchylenie było w przeciwną stronę. Może to być konto kosztu sprzedanych towarów lub inne konto. Inne takie zwroty też mogą być niedokładne, choć nie ma ich tutaj. Jeśli klienci zwrócili potem towar, wartość znów się zmieniła: może już być prawidłowa albo nadal niedokładna.\nNiczego nie anuluj i nie poprawiaj tego wyłącznie zapisem w dzienniku. Pokaż księgowemu ten zwrot i wartość towaru przed zamknięciem roku. Ten komunikat pozostaje, dopóki w magazynie jest ten towar albo jego wartość, także gdy księgowy już się tym zajął.',
};

/** Issue 451: customers' returns that were posted the wrong way round. */
export const WRONG_WAY_LINE: Record<'exact' | 'unsure', Words> = {
  exact: {
    en: '{document}: {items}, {amount} too much on the stock account',
    vi: '{document}: {items}, tài khoản hàng tồn kho cao hơn {amount}',
    pl: '{document}: {items}, na koncie zapasów o {amount} za dużo',
  },
  unsure: {
    en: '{document}: {items}',
    vi: '{document}: {items}',
    pl: '{document}: {items}',
  },
};
export const WRONG_WAY: Record<'exact' | 'unsure', Words> = {
  exact: {
    en: "A customer brought these goods back after goods of the same kind had gone back to the supplier. An earlier version of Pacioli moved the stock account the wrong way for it. The account is now above the value of your goods by this amount, and the cost of goods sold is too low by as much. Your profit is too high by that. It doesn't even out by itself.\nCorrect it in one of two ways, not both:\n1. If nothing has happened with these goods since, and neither the month nor the year is closed or filed: ask your agent to cancel the customer's return and enter it again with the same date, for the same credit note if it has one. If Pacioli refuses, leave it and take the second way.\n2. Your accountant makes a journal entry for this amount: debit cost of goods sold, credit the stock account. If the return is in a year that is closed, your accountant decides which account takes it instead of cost of goods sold. After that, don't cancel the return any more.\n{several}Does another notice on this page name the same goods, and say to cancel nothing? It is about another amount. For this one, take the second way.\nThis notice goes away once the stock account and the value of your goods agree.",
    vi: 'Khách đã trả lại hàng này sau khi hàng cùng loại đã được trả lại nhà cung cấp. Một phiên bản Pacioli trước đây đã ghi tài khoản hàng tồn kho ngược chiều cho phiếu này. Hiện tài khoản cao hơn giá trị hàng của bạn đúng bằng số tiền này, và giá vốn hàng bán thấp hơn bấy nhiêu. Lợi nhuận của bạn vì vậy cao hơn đúng số tiền đó. Chênh lệch này không tự hết.\nHãy điều chỉnh bằng một trong hai cách, không dùng cả hai:\n1. Nếu từ đó đến nay hàng này chưa có thay đổi gì, và cả tháng lẫn năm đó đều chưa khóa sổ, chưa kê khai: hãy nhờ agent của bạn hủy phiếu khách trả hàng rồi nhập lại với cùng ngày, và cho cùng hóa đơn điều chỉnh giảm nếu có. Nếu Pacioli từ chối, hãy để nguyên và dùng cách thứ hai.\n2. Kế toán lập một bút toán với số tiền này: ghi nợ giá vốn hàng bán, ghi có tài khoản hàng tồn kho. Nếu phiếu trả hàng thuộc năm đã khóa sổ, kế toán quyết định tài khoản nào nhận số này thay cho giá vốn hàng bán. Sau đó đừng hủy phiếu khách trả hàng nữa.\n{several}Có thông báo khác trên trang này cũng nêu hàng này và nói đừng hủy chứng từ nào? Thông báo đó nói về số tiền khác. Với số tiền ở đây, hãy dùng cách thứ hai.\nThông báo này sẽ hết khi tài khoản hàng tồn kho khớp với giá trị hàng của bạn.',
    pl: 'Klient zwrócił te towary po tym, jak takie same towary wróciły do dostawcy. Wcześniejsza wersja Pacioli zapisała to na koncie zapasów w odwrotną stronę. Konto jest teraz o tę kwotę wyższe niż wartość towarów, a koszt sprzedanych towarów o tyle samo za niski. Twój zysk jest o tyle za wysoki. To nie wyrówna się samo.\nPopraw to jednym z dwóch sposobów, nie obydwoma:\n1. Jeśli od tego czasu nic się z tymi towarami nie działo, a miesiąc i rok nie są zamknięte ani rozliczone: poproś agenta, żeby anulował zwrot od klienta i wprowadził go ponownie z tą samą datą, do tej samej faktury korygującej, jeśli ją ma. Jeśli Pacioli odmówi, zostaw to i wybierz drugi sposób.\n2. Księgowy robi zapis w dzienniku na tę kwotę: Wn koszt sprzedanych towarów, Ma konto zapasów. Jeśli zwrot jest w zamkniętym roku, księgowy decyduje, które konto przyjmie tę kwotę zamiast kosztu sprzedanych towarów. Potem nie anuluj już tego zwrotu.\n{several}Czy inny komunikat na tej stronie wymienia te same towary i mówi, żeby niczego nie anulować? Dotyczy innej kwoty. Dla kwoty podanej tutaj wybierz drugi sposób.\nTen komunikat zniknie, gdy konto zapasów będzie zgodne z wartością towarów.',
  },
  unsure: {
    en: "A customer brought these goods back after goods of the same kind had gone back to the supplier. An earlier version of Pacioli moved the stock account the wrong way for it. The account and the value of your goods don't agree, but not only because of this, or part of it is corrected already. So Pacioli can't give an amount here.\nCancel nothing. Show your accountant these returns and the difference between the stock account and the value of your goods before the year is closed. This notice goes away once the two agree.",
    vi: 'Khách đã trả lại hàng này sau khi hàng cùng loại đã được trả lại nhà cung cấp. Một phiên bản Pacioli trước đây đã ghi tài khoản hàng tồn kho ngược chiều cho phiếu này. Tài khoản và giá trị hàng của bạn không khớp, nhưng không chỉ vì lý do này, hoặc một phần đã được điều chỉnh. Vì vậy Pacioli không nêu được số tiền ở đây.\nĐừng hủy chứng từ nào. Hãy cho kế toán xem các phiếu này và chênh lệch giữa tài khoản hàng tồn kho với giá trị hàng của bạn trước khi khóa sổ năm. Thông báo này sẽ hết khi hai số khớp nhau.',
    pl: 'Klient zwrócił te towary po tym, jak takie same towary wróciły do dostawcy. Wcześniejsza wersja Pacioli zapisała to na koncie zapasów w odwrotną stronę. Konto i wartość towarów nie zgadzają się, ale nie tylko z tego powodu, albo część jest już poprawiona. Dlatego Pacioli nie może tu podać kwoty.\nNiczego nie anuluj. Pokaż księgowemu te zwroty i różnicę między kontem zapasów a wartością towarów przed zamknięciem roku. Ten komunikat zniknie, gdy obie kwoty będą zgodne.',
  },
};
/** With more than one line, in the place of `{several}`. */
const WRONG_WAY_SEVERAL: Words = {
  en: 'There are several: correct them all in the same way, or have your accountant make one entry for the sum.\n',
  vi: 'Có nhiều phiếu: hãy điều chỉnh tất cả theo cùng một cách, hoặc để kế toán lập một bút toán cho tổng số tiền.\n',
  pl: 'Jest ich kilka: popraw wszystkie w ten sam sposób albo niech księgowy zrobi jeden zapis na łączną kwotę.\n',
};

export function wrongWayWords(way: keyof typeof WRONG_WAY, several: boolean) {
  const { en, vi, pl } = WRONG_WAY[way];
  const S = WRONG_WAY_SEVERAL;
  return {
    en: en.replace('{several}', several ? S.en : ''),
    vi: vi.replace('{several}', several ? S.vi : ''),
    pl: pl.replace('{several}', several ? S.pl : ''),
  };
}

/** Issue 467: stock documents cancelled after goods of the item had gone out. */
export const OFF_AFTER_CANCEL_LINE: Record<
  'high' | 'low' | 'late' | 'changed' | 'made' | 'from' | 'same',
  Words
> = {
  high: {
    en: '{item}: going by the goods documents that stand now, the stock on {date} is worth about {amount} too much, and the cost of the goods sold or used is as much too low. Cancelled after such goods had gone out: {documents}.',
    vi: '{item}: theo các chứng từ kho còn hiệu lực, giá trị hàng tồn ngày {date} đang thừa khoảng {amount}, và giá vốn của hàng đã bán hoặc đã dùng đang thiếu đúng số đó. Chứng từ đã bị hủy sau khi hàng loại này được xuất kho: {documents}.',
    pl: '{item}: według obowiązujących dokumentów magazynowych zapas na dzień {date} ma wartość za wysoką o około {amount}, a koszt towarów sprzedanych lub zużytych jest o tyle samo za niski. Anulowano po wydaniu takich towarów: {documents}.',
  },
  low: {
    en: '{item}: going by the goods documents that stand now, the stock on {date} is worth about {amount} too little, and the cost of the goods sold or used is as much too high. Cancelled after such goods had gone out: {documents}.',
    vi: '{item}: theo các chứng từ kho còn hiệu lực, giá trị hàng tồn ngày {date} đang thiếu khoảng {amount}, và giá vốn của hàng đã bán hoặc đã dùng đang thừa đúng số đó. Chứng từ đã bị hủy sau khi hàng loại này được xuất kho: {documents}.',
    pl: '{item}: według obowiązujących dokumentów magazynowych zapas na dzień {date} ma wartość za niską o około {amount}, a koszt towarów sprzedanych lub zużytych jest o tyle samo za wysoki. Anulowano po wydaniu takich towarów: {documents}.',
  },
  late: {
    en: "{item}: the value of the stock on {date} can be wrong, and with it the cost of the goods sold or used. Cancelled after such goods had gone out: {documents}. Goods documents of this item were also entered later than their dates, so Pacioli can't say by how much.",
    vi: '{item}: giá trị hàng tồn ngày {date} có thể sai, và giá vốn của hàng đã bán hoặc đã dùng cũng vậy. Chứng từ đã bị hủy sau khi hàng loại này được xuất kho: {documents}. Ngoài ra, có chứng từ kho của mặt hàng này được nhập muộn hơn ngày ghi trên chứng từ, nên Pacioli không tính được sai bao nhiêu.',
    pl: '{item}: wartość zapasu na dzień {date} może być błędna, a z nią koszt towarów sprzedanych lub zużytych. Anulowano po wydaniu takich towarów: {documents}. Niektóre dokumenty magazynowe tego towaru wprowadzono też później niż ich data, więc Pacioli nie może podać kwoty.',
  },
  changed: {
    en: "{item}: the value of the stock on {date} can be wrong, and with it the cost of the goods sold or used. Cancelled after such goods had gone out: {documents}. A bill, a credit note or a goods return has changed the value of this stock, too, so Pacioli can't say by how much.",
    vi: '{item}: giá trị hàng tồn ngày {date} có thể sai, và giá vốn của hàng đã bán hoặc đã dùng cũng vậy. Chứng từ đã bị hủy sau khi hàng loại này được xuất kho: {documents}. Giá trị hàng tồn này còn thay đổi do một hóa đơn mua hàng, một hóa đơn điều chỉnh giảm hoặc một phiếu trả hàng, nên Pacioli không tính được sai bao nhiêu.',
    pl: '{item}: wartość zapasu na dzień {date} może być błędna, a z nią koszt towarów sprzedanych lub zużytych. Anulowano po wydaniu takich towarów: {documents}. Wartość tego zapasu zmieniła też faktura, korekta lub zwrot towaru, więc Pacioli nie może podać kwoty.',
  },
  made: {
    en: "{item}: some of it was used to make {made}. On {date} the stock value of {item} and of the goods made from it can be wrong, and with it the cost of the goods sold or used. Pacioli can't say which of them is off, or by how much. Cancelled after {item} had gone out: {documents}.",
    vi: '{item}: một phần đã được dùng để sản xuất {made}. Giá trị hàng tồn ngày {date} của {item} và của các mặt hàng làm ra từ đó có thể sai, và giá vốn của hàng đã bán hoặc đã dùng cũng vậy. Pacioli không xác định được mặt hàng nào bị sai và sai bao nhiêu. Chứng từ đã bị hủy sau khi {item} được xuất kho: {documents}.',
    pl: '{item}: część zużyto do wytworzenia: {made}. Na dzień {date} wartość zapasu {item} i wytworzonych z niego towarów może być błędna, a z nią koszt towarów sprzedanych lub zużytych. Pacioli nie może podać, która wartość jest błędna ani o ile. Anulowano po wydaniu {item}: {documents}.',
  },
  from: {
    en: "{item}: the value of the stock on {date} can be wrong, and with it the cost of the goods sold or used. Cancelled after such goods had gone out: {documents}. It is itself made from goods whose cost can be wrong after a cancel, so Pacioli can't say by how much.",
    vi: '{item}: giá trị hàng tồn ngày {date} có thể sai, và giá vốn của hàng đã bán hoặc đã dùng cũng vậy. Chứng từ đã bị hủy sau khi hàng loại này được xuất kho: {documents}. Bản thân mặt hàng này được sản xuất từ hàng có giá vốn có thể sai do một chứng từ bị hủy, nên Pacioli không tính được sai bao nhiêu.',
    pl: '{item}: wartość zapasu na dzień {date} może być błędna, a z nią koszt towarów sprzedanych lub zużytych. Anulowano po wydaniu takich towarów: {documents}. Sam jest wytworzony z towarów, których koszt może być błędny po anulowaniu, więc Pacioli nie może podać kwoty.',
  },
  same: {
    en: "{item}: the value of the stock on {date} can be wrong, and with it the cost of the goods sold or used. The cancellation of {documents} and an issue of this item have the same recorded time. Pacioli can't tell which came first, so it gives no amount.",
    vi: '{item}: Giá trị hàng tồn kho ngày {date} có thể sai. Giá vốn hàng bán hoặc giá trị hàng đã xuất dùng cũng có thể sai. Thời điểm ghi nhận việc hủy {documents} trùng với thời điểm ghi nhận một lần xuất kho mặt hàng này. Pacioli không xác định được việc nào diễn ra trước, nên không nêu số tiền.',
    pl: '{item}: Wartość zapasów na dzień {date} może być błędna, podobnie jak koszt towarów sprzedanych lub zużytych. Anulowanie dokumentów {documents} i wydanie tego towaru mają ten sam zapisany czas. Pacioli nie może ustalić, co było pierwsze, więc nie podaje kwoty.',
  },
};
/** More than three names: the rest are counted. */
export const AND_MORE: Words = {
  en: '{names} and {count} more',
  vi: '{names} và {count} mục khác',
  pl: '{names} i jeszcze {count}',
};
/** `known`: an amount is there, so stock can be brought back at its price. */
export const OFF_AFTER_CANCEL: Record<'known' | 'unknown', Words> = {
  known: {
    en: "The cancel is one cause, there can be others. Ask your accountant before you close the year whether to take the stock out and bring it back at its right prices.\nA journal entry alone can't change the cost that Pacioli carries in stock.",
    vi: 'Việc hủy là một nguyên nhân, có thể còn nguyên nhân khác. Trước khi khóa sổ năm, hãy hỏi kế toán có nên xuất số hàng tồn ra rồi nhập lại theo đúng giá không.\nBút toán trên sổ cái không tự làm thay đổi giá trị hàng tồn kho trên sổ kho của Pacioli.',
    pl: 'Anulowanie to jedna przyczyna, mogą być też inne. Przed zamknięciem roku zapytaj księgowego, czy wydać zapas i przyjąć go z powrotem po właściwych cenach.\nSam zapis w księdze głównej nie zmieni wyceny zapasów w ewidencji magazynowej Pacioli.',
  },
  unknown: {
    en: "Show this to your accountant before you close the year.\nA journal entry alone can't change the cost that Pacioli carries in stock.",
    vi: 'Hãy cho kế toán xem trước khi khóa sổ năm.\nBút toán trên sổ cái không tự làm thay đổi giá trị hàng tồn kho trên sổ kho của Pacioli.',
    pl: 'Pokaż to księgowemu przed zamknięciem roku.\nSam zapis w księdze głównej nie zmieni wyceny zapasów w ewidencji magazynowej Pacioli.',
  },
};

/** Issue 480: at Month end, after a production was cancelled. */
export const MADE_STAYS_TITLE = {
  production: {
    en: 'Check the value of finished goods after a production was cancelled',
    vi: 'Kiểm tra giá trị thành phẩm sau khi hủy phiếu sản xuất',
    pl: 'Sprawdź wartość wyrobów gotowych po anulowaniu produkcji',
  },
  /** Where only transfers of them were. */
  transfer: {
    en: 'Check the value of finished goods after a transfer was cancelled',
    vi: 'Kiểm tra giá trị thành phẩm sau khi hủy phiếu chuyển kho',
    pl: 'Sprawdź wartość wyrobów gotowych po anulowaniu przesunięcia',
  },
};
const MADE_HEAD = {
  production: {
    en: 'Cancelled production {movement}',
    vi: 'Phiếu sản xuất đã hủy {movement}',
    pl: 'Anulowana produkcja {movement}',
  },
  transfer: {
    en: 'Cancelled transfer {movement}',
    vi: 'Phiếu chuyển kho đã hủy {movement}',
    pl: 'Anulowane przesunięcie {movement}',
  },
};
const MADE_OFF = {
  high: {
    en: ' · Material {material} · {documents}: The cancellation may have left the value of {finished} too high by {amount}. Check the value of {material} too.',
    vi: ' · Nguyên vật liệu {material} · {documents}: Sau khi hủy phiếu, giá trị tồn kho của {finished} có thể cao hơn thực tế {amount}. Hãy kiểm tra cả giá trị tồn kho của {material}.',
    pl: ' · Materiał {material} · {documents}: Po anulowaniu wartość zapasu wyrobów gotowych ({finished}) mogła zostać zawyżona o {amount}. Sprawdź też wartość zapasu materiału ({material}).',
  },
  low: {
    en: ' · Material {material} · {documents}: The cancellation may have left the value of {finished} too low by {amount}. Check the value of {material} too.',
    vi: ' · Nguyên vật liệu {material} · {documents}: Sau khi hủy phiếu, giá trị tồn kho của {finished} có thể thấp hơn thực tế {amount}. Hãy kiểm tra cả giá trị tồn kho của {material}.',
    pl: ' · Materiał {material} · {documents}: Po anulowaniu wartość zapasu wyrobów gotowych ({finished}) mogła zostać zaniżona o {amount}. Sprawdź też wartość zapasu materiału ({material}).',
  },
};
export const madeStaysLine = (
  head: keyof typeof MADE_HEAD,
  way: keyof typeof MADE_OFF
): Words => ({
  en: MADE_HEAD[head].en + MADE_OFF[way].en,
  vi: MADE_HEAD[head].vi + MADE_OFF[way].vi,
  pl: MADE_HEAD[head].pl + MADE_OFF[way].pl,
});
const MADE_NOT_SO: Words = {
  en: 'Don’t use a material receipt and a material issue to correct this difference.',
  vi: 'Đừng lập phiếu nhập và phiếu xuất vật tư để điều chỉnh khoản chênh lệch này.',
  pl: 'Nie koryguj tej różnicy za pomocą przyjęcia i wydania wewnętrznego.',
};
const MADE_ASK: Words = {
  en: 'If any affected period is closed, a tax return for it has been filed or any of these finished goods have since been sold or used, ask your accountant before changing anything.',
  vi: 'Nếu đã khóa sổ hoặc nộp tờ khai thuế cho bất kỳ kỳ nào có liên quan, hoặc nếu sau đó đã bán hay sử dụng một phần hoặc toàn bộ số thành phẩm này, hãy hỏi kế toán trước khi thay đổi bất cứ điều gì.',
  pl: 'Jeśli którykolwiek z tych okresów jest zamknięty, złożono już za niego deklarację podatkową lub później sprzedano albo zużyto choć część tych wyrobów, przed wprowadzeniem zmian porozmawiaj z księgowym.',
};
const MADE_ALREADY: Words = {
  en: 'Already made a correction? This warning can remain after a different correction. Don’t correct it twice. Show your accountant what was done first.',
  vi: 'Đã điều chỉnh rồi? Cảnh báo này có thể vẫn còn nếu bạn đã điều chỉnh bằng cách khác. Đừng điều chỉnh lần nữa. Trước hết, hãy cho kế toán xem bạn đã điều chỉnh thế nào.',
  pl: 'Korekta już wprowadzona? Jeśli różnicę skorygowano w inny sposób, ostrzeżenie może nadal się pojawiać. Nie koryguj jej ponownie. Najpierw pokaż księgowemu, co już zrobiono.',
};
const MADE_STOP: Words = {
  en: 'Don’t cancel anything. Ask your accountant to check the documents listed and the cost of any goods sold or used.',
  vi: 'Đừng hủy chứng từ nào. Hãy nhờ kế toán kiểm tra các chứng từ nêu trên, giá vốn hàng đã bán và chi phí của hàng đã sử dụng.',
  pl: 'Niczego nie anuluj. Poproś księgowego o sprawdzenie wymienionych dokumentów oraz kosztu sprzedanych lub zużytych wyrobów.',
};
/** Billed goods can be sent back again only for a debit note. */
const MADE_CREDIT: Words = {
  en: 'Check which units on goods return {return} the supplier billed. To enter the return again, you’ll need a debit note for the billed units. If the supplier hasn’t credited all those units or you’re unsure, don’t cancel the return. Ask your accountant first.',
  vi: 'Hãy kiểm tra xem nhà cung cấp đã lập hóa đơn cho phần hàng nào trên phiếu trả hàng {return}. Để lập lại phiếu, bạn cần chứng từ trả lại hàng mua cho phần hàng đã có hóa đơn. Nếu nhà cung cấp chưa điều chỉnh giảm cho toàn bộ phần hàng đó hoặc bạn chưa chắc chắn, đừng hủy phiếu. Hãy hỏi kế toán trước.',
  pl: 'Sprawdź, które sztuki ze zwrotu {return} dostawca ujął na fakturze. Do ponownego wprowadzenia zwrotu potrzebna będzie faktura korygująca za te sztuki. Jeśli dostawca nie objął korektą wszystkich tych sztuk lub masz wątpliwości, nie anuluj zwrotu. Najpierw zapytaj księgowego.',
};
/** Also with a debit note: against the receipt alone they can't go again. */
const MADE_BILLED: Words = {
  en: 'If the supplier billed any of those units, stop here and ask your accountant before cancelling anything, even if a debit note already covers them. The steps below are only for units the supplier never billed.',
  vi: 'Nếu nhà cung cấp đã lập hóa đơn cho bất kỳ phần hàng nào trong số đó, hãy dừng lại và hỏi kế toán trước khi hủy bất cứ chứng từ nào, kể cả khi đã có chứng từ trả lại hàng mua cho phần hàng đó. Các bước dưới đây chỉ áp dụng cho hàng chưa từng có hóa đơn.',
  pl: 'Jeśli dostawca zafakturował choć część tego towaru, zatrzymaj się i zapytaj księgowego przed anulowaniem jakiegokolwiek dokumentu, nawet jeśli jest już do niego faktura korygująca. Poniższe kroki dotyczą tylko towaru, którego dostawca nigdy nie zafakturował.',
};
const MADE_ROUTE: Words = {
  en: 'If none of these apply, have your agent cancel only goods return {return} and re-enter it once against the same receipt, using the original date, lines, quantities and prices. Leave any existing debit note in place. Then check both stock values again.',
  vi: 'Nếu không thuộc trường hợp nào ở trên, hãy nhờ agent chỉ hủy phiếu trả hàng cho nhà cung cấp {return}, rồi lập lại phiếu đó đúng một lần từ cùng phiếu nhập kho, giữ nguyên ngày, các dòng hàng, số lượng và đơn giá. Giữ nguyên chứng từ trả lại hàng mua nếu có. Sau đó kiểm tra lại giá trị tồn kho của cả thành phẩm và nguyên vật liệu.',
  pl: 'Jeśli żaden z tych przypadków nie zachodzi, poproś agenta, aby anulował tylko zwrot do dostawcy {return} i wprowadził go ponownie jeden raz na podstawie tego samego dokumentu przyjęcia, zachowując pierwotną datę, pozycje, ilości i ceny. Pozostaw ewentualną korektę faktury zakupu bez zmian. Następnie sprawdź ponownie wartość zapasów materiału i wyrobów gotowych.',
};
const MADE_CARE = [[MADE_NOT_SO], [MADE_ASK], [MADE_ALREADY]];
/**
 * `route`: one goods return, which can go and come back, after the cautions.
 * `stop` comes before them.
 */
export const MADE_STAYS = {
  stop: paragraphs([MADE_STOP], ...MADE_CARE),
  route: paragraphs(...MADE_CARE, [MADE_CREDIT, MADE_BILLED], [MADE_ROUTE]),
};

/** Issue 488: a debit note is cancelled, and a later one that depends on it stays. */
export const NOTES_LEFT_OFF_TITLE: Words = {
  en: 'A later debit note may depend on this one',
  vi: 'Chứng từ trả lại hàng mua lập sau có thể phụ thuộc vào chứng từ này',
  pl: 'Późniejsza korekta zakupu może zależeć od tej korekty',
};
export const NOTES_LEFT_OFF_LINE: Record<'exact' | 'unsure', Words> = {
  exact: {
    en: 'If you cancel {note}, the difference for {later} on account {account} will be {amount}. Check the costs affected by {later} too.',
    vi: 'Nếu hủy {note}, số tiền chênh lệch trên tài khoản {account} đối với {later} sẽ là {amount}. Hãy kiểm tra cả các khoản chi phí chịu ảnh hưởng của {later}.',
    pl: 'Jeśli anulujesz {note}, różnica na koncie {account} z tytułu {later} wyniesie {amount}. Sprawdź też koszty, na które wpływa {later}.',
  },
  unsure: {
    en: 'If you cancel {note}, the amount recorded for {later} on account {account} and the related costs may be wrong. Pacioli can’t tell by how much.',
    vi: 'Nếu hủy {note}, số tiền đã ghi cho {later} trên tài khoản {account} và các chi phí liên quan có thể bị sai. Pacioli không xác định được mức chênh lệch.',
    pl: 'Jeśli anulujesz {note}, kwota zaksięgowana dla {later} na koncie {account} i powiązane koszty mogą być błędne. Pacioli nie może określić wielkości różnicy.',
  },
};
export const NOTES_LEFT_OFF: Words = {
  en: 'Pacioli found no safe sequence of steps. Before approving the cancellation, show your accountant the bill and all its debit notes. Ask them to check the costs and the value of any finished goods.',
  vi: 'Pacioli không tìm được cách hủy an toàn. Trước khi duyệt yêu cầu hủy, hãy đưa hóa đơn mua hàng và tất cả chứng từ trả lại hàng mua liên quan cho kế toán kiểm tra chi phí và giá trị thành phẩm (nếu có).',
  pl: 'Pacioli nie znalazło bezpiecznego sposobu anulowania. Przed zatwierdzeniem anulowania pokaż księgowej lub księgowemu fakturę zakupu i wszystkie jej korekty. Poproś o sprawdzenie kosztów i wartości ewentualnych wyrobów gotowych.',
};

/** Issue 488, at Month end: an earlier debit note was cancelled, a later one stands. */
export const NOTES_AFTER_CANCEL_TITLE: Words = {
  en: 'Check costs after a debit note was cancelled',
  vi: 'Kiểm tra chi phí sau khi hủy chứng từ trả lại hàng mua',
  pl: 'Sprawdź koszty po anulowaniu korekty zakupu',
};
export const NOTES_AFTER_CANCEL_LINE: Record<'exact' | 'unsure', Words> = {
  exact: {
    en: 'Cancelled debit notes · {cancelled}. Later debit notes to check · {later}. For goods receipt {receipt}, the net difference on account {account} before any journal corrections is {amount}.',
    vi: 'Chứng từ trả lại hàng mua đã hủy · {cancelled}. Chứng từ lập sau cần kiểm tra · {later}. Với phiếu nhập kho {receipt}, chênh lệch ròng trên tài khoản {account} trước khi tính các bút toán điều chỉnh là {amount}.',
    pl: 'Anulowane korekty zakupu · {cancelled}. Późniejsze korekty do sprawdzenia · {later}. Dla przyjęcia towaru {receipt} różnica netto na koncie {account} przed uwzględnieniem zapisów korygujących wynosi {amount}.',
  },
  unsure: {
    en: 'Cancelled debit notes · {cancelled}. Later debit notes to check · {later}. The amount on account {account} and the related costs may be wrong. Pacioli can’t tell by how much.',
    vi: 'Chứng từ trả lại hàng mua đã hủy · {cancelled}. Chứng từ lập sau cần kiểm tra · {later}. Số tiền trên tài khoản {account} và các chi phí liên quan có thể bị sai. Pacioli không xác định được mức chênh lệch.',
    pl: 'Anulowane korekty zakupu · {cancelled}. Późniejsze korekty do sprawdzenia · {later}. Kwota na koncie {account} i powiązane koszty mogą być błędne. Pacioli nie może określić wielkości różnicy.',
  },
};
export const NOTES_AFTER_CANCEL: Words = {
  en: 'Don’t cancel anything else or make an entry just to clear the account. Show your accountant the receipt, bill, all debit notes and any corrections. Ask them to check costs and the value of any finished goods. This notice can remain after a journal entry. Don’t correct the same difference twice.',
  vi: 'Đừng hủy thêm chứng từ nào hoặc lập bút toán chỉ để đưa số dư tài khoản về 0. Hãy đưa phiếu nhập kho, hóa đơn mua hàng, tất cả chứng từ trả lại hàng mua và các bút toán điều chỉnh (nếu có) cho kế toán kiểm tra chi phí và giá trị thành phẩm (nếu có). Thông báo này có thể vẫn còn sau khi đã ghi bút toán điều chỉnh. Đừng điều chỉnh cùng một khoản chênh lệch hai lần.',
  pl: 'Nie anuluj niczego więcej ani nie wprowadzaj zapisu tylko po to, by wyzerować konto. Pokaż księgowej lub księgowemu dokument przyjęcia, fakturę zakupu, wszystkie jej korekty i ewentualne zapisy korygujące. Poproś o sprawdzenie kosztów i wartości wyrobów gotowych. Komunikat może pozostać po zaksięgowaniu korekty. Nie koryguj tej samej różnicy dwa razy.',
};
