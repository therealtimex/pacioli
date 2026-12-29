/** Issue 440: what restStays.ts says, in the three languages. */
type Words = Record<'en' | 'vi' | 'pl', string>;

export const REST_STAYS_LINE: Record<'high' | 'low' | 'either', Words> = {
  high: {
    en: '{item}: too high by at most {amount} ({documents})',
    vi: '{item}: cao hơn nhiều nhất {amount} ({documents})',
    pl: '{item}: za wysoki najwyżej o {amount} ({documents})',
  },
  low: {
    en: '{item}: too low by at most {amount} ({documents})',
    vi: '{item}: thấp hơn nhiều nhất {amount} ({documents})',
    pl: '{item}: za niski najwyżej o {amount} ({documents})',
  },
  either: {
    en: '{item}: too high or too low by at most {amount} ({documents})',
    vi: '{item}: cao hơn hoặc thấp hơn nhiều nhất {amount} ({documents})',
    pl: '{item}: za wysoki albo za niski najwyżej o {amount} ({documents})',
  },
};
export const REST_STAYS: Words = {
  en: "Goods like these went back to the supplier after the sale. If sold goods come back too, or their sale is cancelled, the cost of goods sold can be off by at most this amount. It can be more, or the other way, if one goods receipt had the item at several prices.\nIt evens out once the goods are sold again. If they go back to the supplier instead, it can stay as a value with no goods: ask your accountant. This notice stays until neither goods nor a value of the item are left, even if most of the difference has gone by then. If the goods won't be sold by the end of the year, ask your accountant before the year is closed. Don't correct it with a journal entry alone.",
  vi: 'Sau khi bán, hàng cùng loại đã được trả lại nhà cung cấp. Nếu hàng đã bán cũng quay về kho hoặc lần bán đó bị hủy, giá vốn hàng bán có thể lệch so với số đúng, nhiều nhất bằng số tiền này. Nếu một phiếu nhập kho có mặt hàng đó với nhiều giá, chênh lệch có thể lớn hơn hoặc theo chiều ngược lại.\nChênh lệch tự hết khi hàng được bán lại. Nếu hàng được trả lại nhà cung cấp, chênh lệch có thể vẫn còn dù không còn hàng: hãy hỏi kế toán. Thông báo này còn hiện cho đến khi mặt hàng đó không còn cả hàng lẫn giá trị trong kho, dù khi đó phần lớn chênh lệch đã hết. Nếu đến cuối năm vẫn chưa bán hết hàng, hãy hỏi kế toán trước khi khóa sổ năm. Đừng chỉ dùng một bút toán để điều chỉnh.',
  pl: 'Po sprzedaży takie same towary wróciły do dostawcy. Jeśli sprzedane towary też wrócą albo sprzedaż zostanie anulowana, koszt sprzedanych towarów może być niedokładny, najwyżej o tę kwotę. Różnica może być większa albo w drugą stronę, jeśli jedno przyjęcie towaru miało ten towar w kilku cenach.\nWyrówna się to, gdy towary zostaną znowu sprzedane. Jeśli wrócą do dostawcy, może pozostać wartość bez towaru: zapytaj księgowego. Ten komunikat pozostaje, dopóki w magazynie jest ten towar albo jego wartość, nawet jeśli większość różnicy już się wyrównała. Jeśli towary nie zostaną sprzedane do końca roku, zapytaj księgowego przed zamknięciem roku. Nie poprawiaj tego wyłącznie zapisem w dzienniku.',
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
  en: "These goods went back to the supplier from a goods receipt with the item at several prices, or with free goods. The goods left then got a value that doesn't fit their prices, and the cost of goods sold was then off the other way. Other such goods returns can be off too, without being named here. If customers have brought goods back since, the value has changed again: it can be right now, or still be off.\nCancel nothing, and don't correct it with a journal entry alone. Show your accountant the goods return and the value of the item before the year is closed. This notice stays until neither goods nor a value of the item are left, also when your accountant has dealt with it.",
  vi: 'Hàng này đã được trả lại nhà cung cấp từ một phiếu nhập kho có mặt hàng đó với nhiều giá, hoặc có hàng tặng. Sau đó, giá trị của số hàng còn lại không khớp với giá mua, và giá vốn hàng bán khi đó lệch theo chiều ngược lại. Những lần trả hàng khác như vậy cũng có thể bị lệch mà không được nêu ở đây. Nếu sau đó khách đã trả lại hàng, giá trị này đã thay đổi thêm: có thể đã đúng, hoặc vẫn còn lệch.\nĐừng hủy chứng từ nào, và đừng chỉ dùng một bút toán để điều chỉnh. Hãy cho kế toán xem phiếu trả hàng và giá trị của mặt hàng trước khi khóa sổ năm. Thông báo này còn hiện cho đến khi mặt hàng đó không còn cả hàng lẫn giá trị trong kho, kể cả khi kế toán đã xử lý xong.',
  pl: 'Te towary wróciły do dostawcy z przyjęcia, które miało ten towar w kilku cenach albo z towarem gratis. Wartość pozostałych towarów nie pasuje potem do ich cen, a koszt sprzedanych towarów różnił się wtedy o tyle samo w drugą stronę. Inne takie zwroty też mogą być niedokładne, choć nie ma ich tutaj. Jeśli klienci zwrócili potem towar, wartość znów się zmieniła: może już być prawidłowa albo nadal niedokładna.\nNiczego nie anuluj i nie poprawiaj tego wyłącznie zapisem w dzienniku. Pokaż księgowemu ten zwrot i wartość towaru przed zamknięciem roku. Ten komunikat pozostaje, dopóki w magazynie jest ten towar albo jego wartość, także gdy księgowy już się tym zajął.',
};
