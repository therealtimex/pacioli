/** What looseInvoices.ts says: finance-architect's words. */
type Words = Record<'en' | 'vi' | 'pl', string>;
type Side = 'sale' | 'purchase';

const SOME: Words = {
  en: 'Is it for only some of them? Then don’t approve this one either: have your agent lower the quantity first.',
  vi: 'Nếu hóa đơn đó chỉ cho một phần số hàng này? Vậy cũng đừng duyệt hóa đơn này: hãy yêu cầu agent giảm số lượng trước.',
  pl: 'Dotyczy tylko części? Wtedy tej też nie zatwierdzaj: najpierw poproś agenta o zmniejszenie ilości.',
};
const withSome = (w: Words): Words => ({
  en: `${w.en} ${SOME.en}`,
  vi: `${w.vi} ${SOME.vi}`,
  pl: `${w.pl} ${SOME.pl}`,
});

/** On the approval of an invoice of the order. */
export const ALSO_INVOICED: Record<Side, { fact: Words; todo: Words }> = {
  sale: {
    fact: {
      en: 'Invoice {name} of {date} to the same customer has {items} too, and isn’t linked to any shipment.',
      vi: 'Hóa đơn {name} ngày {date} cho cùng khách hàng cũng có {items} và chưa liên kết với phiếu xuất kho nào.',
      pl: 'Faktura {name} z {date} dla tego samego klienta też zawiera {items} i nie jest powiązana z żadnym wydaniem.',
    },
    todo: withSome({
      en: 'If it is for these goods, don’t approve this one: they would be invoiced twice.',
      vi: 'Nếu hóa đơn đó là cho số hàng này, đừng duyệt hóa đơn này: hàng sẽ bị lập hóa đơn hai lần.',
      pl: 'Jeśli dotyczy tego towaru, nie zatwierdzaj tej: towar byłby zafakturowany dwa razy.',
    }),
  },
  purchase: {
    fact: {
      en: 'Bill {name} of {date} from the same supplier has {items} too, and isn’t linked to any goods receipt.',
      vi: 'Hóa đơn {name} ngày {date} của cùng nhà cung cấp cũng có {items} và chưa liên kết với phiếu nhập kho nào.',
      pl: 'Faktura {name} z {date} od tego samego dostawcy też zawiera {items} i nie jest powiązana z żadnym przyjęciem.',
    },
    todo: withSome({
      en: 'If it is for these goods, don’t approve this one: you would owe them twice.',
      vi: 'Nếu hóa đơn đó là cho số hàng này, đừng duyệt hóa đơn này: bạn sẽ nợ hai lần.',
      pl: 'Jeśli dotyczy tego towaru, nie zatwierdzaj tej: zapłata za niego byłaby należna dwa razy.',
    }),
  },
};

/** On the order, instead of "You can still invoice this from the order": three
 * paragraphs, what there is, the question, and what is left if not. */
export const MAYBE_INVOICED: Record<Side, Words> = {
  sale: {
    en: 'Shipped, and not invoiced from the order: {items}. There is also {invoices} to the same customer, without an order, with {units}.\nWere these goods invoiced there? Then don’t invoice them again: the customer would be charged twice. If all of them were, none of these is left to invoice.\nWhat wasn’t invoiced there you can still invoice from the order.',
    vi: 'Đã giao, chưa lập hóa đơn từ đơn hàng: {items}. Còn có {invoices} cho cùng khách hàng, không ghi đơn hàng, có {units}.\nSố hàng này đã được lập hóa đơn ở đó rồi phải không? Vậy đừng lập hóa đơn lần nữa: khách hàng sẽ bị tính tiền hai lần. Nếu tất cả đã có ở đó thì số hàng này không còn gì để lập hóa đơn.\nPhần chưa có ở đó vẫn có thể lập hóa đơn từ đơn hàng.',
    pl: 'Wydane, a niezafakturowane z zamówienia: {items}. Jest też {invoices} dla tego samego klienta, bez zamówienia, z towarem: {units}.\nCzy ten towar tam zafakturowano? Wtedy nie fakturuj go ponownie: klient zostałby obciążony dwa razy. Jeśli cały, nic z tego nie zostało do zafakturowania.\nTo, czego tam nie ma, nadal można zafakturować z zamówienia.',
  },
  purchase: {
    en: 'Received, and not billed from the order: {items}. There is also {invoices} from the same supplier, without an order, with {units}.\nWere these goods billed there? Then don’t enter a bill for them again: you would owe them twice. If all of them were, none of these is left to bill.\nFor what wasn’t billed there you can still enter the bill from the goods receipt.',
    vi: 'Đã nhận, chưa có hóa đơn gắn với đơn hàng: {items}. Còn có {invoices} của cùng nhà cung cấp, không ghi đơn hàng, có {units}.\nSố hàng này đã có trong hóa đơn đó rồi phải không? Vậy đừng nhập hóa đơn lần nữa: bạn sẽ nợ hai lần. Nếu tất cả đã có ở đó thì số hàng này không còn gì để nhập hóa đơn.\nPhần chưa có ở đó vẫn có thể nhập hóa đơn từ phiếu nhập kho.',
    pl: 'Przyjęte, a bez faktury z zamówienia: {items}. Jest też {invoices} od tego samego dostawcy, bez zamówienia, z towarem: {units}.\nCzy ten towar jest na tamtej fakturze? Wtedy nie wprowadzaj faktury ponownie: zapłata byłaby należna dwa razy. Jeśli cały, nic z tego nie zostało do wprowadzenia.\nNa to, czego tam nie ma, nadal można wprowadzić fakturę z przyjęcia.',
  },
};
