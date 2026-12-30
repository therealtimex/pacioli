/** What closedOrder.ts says, in the three languages. */
type Words = Record<'en' | 'vi' | 'pl', string>;
type Side = 'sale' | 'purchase';

export const CLOSED_ORDER_LINE = '{item}: {units}';

/** Units that went back and that no note takes off are on a draft invoice. */
export const WENT_BACK: Record<Side, Words> = {
  sale: {
    en: 'These units of order {order} came back, and no credit note takes them off yet. They are on this invoice, or on another draft of the order.\nDoes the customer get an invoice for them? Then a credit note has to come too. If not, have your agent check which draft has them, and lower the quantity there.',
    vi: 'Số hàng này của đơn hàng {order} đã được trả lại, và chưa có hóa đơn điều chỉnh giảm nào cho số hàng đó. Số hàng này đang nằm trên hóa đơn này, hoặc trên một bản nháp khác của đơn hàng.\nBạn có lập hóa đơn cho khách về số hàng này không? Nếu có thì cần thêm hóa đơn điều chỉnh giảm. Nếu không, hãy bảo agent của bạn kiểm tra bản nháp nào có số hàng này và giảm số lượng ở đó.',
    pl: 'Te sztuki z zamówienia {order} wróciły, a żadna faktura korygująca jeszcze ich nie odejmuje. Są na tej fakturze albo w innym szkicu do tego zamówienia.\nCzy klient dostaje za nie fakturę? Wtedy potrzebna jest też faktura korygująca. Jeśli nie, zleć agentowi sprawdzenie, w którym szkicu są, i zmniejszenie tam ilości.',
  },
  purchase: {
    en: 'These units of order {order} went back to the supplier, and no debit note takes them off yet. They are on this bill, or on another draft of the order.\nAre they on the supplier’s bill? Then its debit note has to come too. If not, have your agent check which draft has them, and lower the quantity there.',
    vi: 'Số hàng này của đơn hàng {order} đã trả lại nhà cung cấp, và chưa có hóa đơn điều chỉnh giảm nào cho số hàng đó. Số hàng này đang nằm trên hóa đơn này, hoặc trên một bản nháp khác của đơn hàng.\nHóa đơn của nhà cung cấp có ghi số hàng này không? Nếu có thì cần thêm hóa đơn điều chỉnh giảm của nhà cung cấp. Nếu không, hãy bảo agent của bạn kiểm tra bản nháp nào có số hàng này và giảm số lượng ở đó.',
    pl: 'Te sztuki z zamówienia {order} wróciły do dostawcy, a żadna korekta jeszcze ich nie odejmuje. Są na tej fakturze albo w innym szkicu do tego zamówienia.\nCzy są na fakturze dostawcy? Wtedy potrzebna jest też jego faktura korygująca. Jeśli nie, zleć agentowi sprawdzenie, w którym szkicu są, i zmniejszenie tam ilości.',
  },
};

/** The cancel of a posted invoice whose units have no delivery. */
export const NOT_AGAIN: Record<Side, Words> = {
  sale: {
    en: 'Order {order} is closed, and Pacioli has no shipment for these units. Once this invoice is cancelled, they can’t be invoiced from the order again.\nDoes the customer still have to pay for them? Then have your agent make an invoice of their own for these units, and invoice what was shipped from the order again.',
    vi: 'Đơn hàng {order} đã đóng, và Pacioli không có phiếu xuất kho nào cho số lượng này. Sau khi hủy hóa đơn này, không thể lập lại hóa đơn từ đơn hàng cho số lượng này.\nKhách hàng còn phải trả tiền cho số lượng này không? Nếu có, hãy bảo agent của bạn lập một hóa đơn riêng cho số lượng này, và lập lại hóa đơn từ đơn hàng cho phần đã giao.',
    pl: 'Zamówienie {order} jest zamknięte, a Pacioli nie ma wydania dla tych ilości. Po anulowaniu tej faktury nie da się ich ponownie zafakturować z zamówienia.\nCzy klient nadal ma za nie zapłacić? Wtedy zleć agentowi wystawienie na te ilości osobnej faktury i ponowne zafakturowanie z zamówienia tego, co wydano.',
  },
  purchase: {
    en: 'Order {order} is closed, and Pacioli has no goods receipt for these units. Once this bill is cancelled, they can’t be billed from the order again.\nDo you still have to pay the supplier for them? Then have your agent enter what was received again, from the goods receipt, and a bill of their own for these units. Both get the supplier’s bill number.',
    vi: 'Đơn hàng {order} đã đóng, và Pacioli không có phiếu nhập kho nào cho số lượng này. Sau khi hủy hóa đơn này, không thể nhập lại hóa đơn từ đơn hàng cho số lượng này.\nBạn còn phải trả tiền cho nhà cung cấp về số lượng này không? Nếu có, hãy bảo agent của bạn nhập lại hóa đơn từ phiếu nhập kho cho phần đã nhận, và nhập một hóa đơn riêng cho số lượng này. Cả hai đều ghi số hóa đơn của nhà cung cấp.',
    pl: 'Zamówienie {order} jest zamknięte, a Pacioli nie ma przyjęcia dla tych ilości. Po anulowaniu tej faktury nie da się ich ponownie wprowadzić z zamówienia.\nCzy nadal masz za nie zapłacić dostawcy? Wtedy zleć agentowi ponowne wprowadzenie z przyjęcia faktury na to, co przyjęto, i osobnej faktury na te ilości. Na obu ma być numer faktury dostawcy.',
  },
};

/** On an order: what was delivered and has no invoice yet. */
export const TO_INVOICE: Record<Side, Record<'confirmed' | 'closed', Words>> = {
  sale: {
    confirmed: {
      en: 'Shipped and not invoiced yet: {items}. You can still invoice this from the order after it is closed.',
      vi: 'Đã giao nhưng chưa lập hóa đơn: {items}. Sau khi đóng đơn hàng, bạn vẫn có thể lập hóa đơn từ đơn hàng cho phần này.',
      pl: 'Wydane, a jeszcze niezafakturowane: {items}. Po zamknięciu zamówienia nadal można to z niego zafakturować.',
    },
    closed: {
      en: 'Shipped and not invoiced yet: {items}. You can still invoice this from the order.',
      vi: 'Đã giao nhưng chưa lập hóa đơn: {items}. Bạn vẫn có thể lập hóa đơn từ đơn hàng cho phần này.',
      pl: 'Wydane, a jeszcze niezafakturowane: {items}. Nadal można to zafakturować z zamówienia.',
    },
  },
  purchase: {
    confirmed: {
      en: 'Received and not billed yet: {items}. You can still enter the bill from the goods receipt after the order is closed.',
      vi: 'Đã nhận nhưng chưa có hóa đơn: {items}. Sau khi đóng đơn hàng, bạn vẫn có thể nhập hóa đơn từ phiếu nhập kho cho phần này.',
      pl: 'Przyjęte, a jeszcze bez faktury: {items}. Po zamknięciu zamówienia nadal można wprowadzić fakturę z przyjęcia.',
    },
    closed: {
      en: 'Received and not billed yet: {items}. You can still enter the bill from the goods receipt.',
      vi: 'Đã nhận nhưng chưa có hóa đơn: {items}. Bạn vẫn có thể nhập hóa đơn từ phiếu nhập kho cho phần này.',
      pl: 'Przyjęte, a jeszcze bez faktury: {items}. Nadal można wprowadzić fakturę z przyjęcia.',
    },
  },
};

/** Services: nothing shows whether they were done. */
export const SERVICES: Record<Side, Record<'confirmed' | 'closed', Words>> = {
  sale: {
    confirmed: {
      en: 'Not invoiced yet, and Pacioli can’t see whether it was done: {items}. Once the order is closed, this can’t be invoiced from it. If it is due, invoice it before you close the order.',
      vi: 'Chưa có hóa đơn, và Pacioli không biết việc này đã làm hay chưa: {items}. Sau khi đóng đơn hàng, không thể lập hóa đơn từ đơn hàng cho phần này. Nếu còn phải thanh toán, hãy lập hóa đơn trước khi đóng đơn hàng.',
      pl: 'Jeszcze bez faktury, a Pacioli nie wie, czy to wykonano: {items}. Po zamknięciu zamówienia nie da się tego z niego zafakturować. Jeśli to się należy, zafakturuj to przed zamknięciem zamówienia.',
    },
    closed: {
      en: 'Not invoiced, and Pacioli can’t see whether it was done: {items}. This can’t be invoiced from the closed order. If it is due, have it put on an invoice of its own. Delivered goods are still invoiced from the order.',
      vi: 'Chưa có hóa đơn, và Pacioli không biết việc này đã làm hay chưa: {items}. Không thể lập hóa đơn từ đơn hàng đã đóng cho phần này. Nếu còn phải thanh toán, hãy lập một hóa đơn riêng cho phần này. Hàng đã giao vẫn lập hóa đơn từ đơn hàng.',
      pl: 'Bez faktury, a Pacioli nie wie, czy to wykonano: {items}. Nie da się tego zafakturować z zamkniętego zamówienia. Jeśli to się należy, ujmij to na osobnej fakturze. Dostarczony towar nadal fakturuje się z zamówienia.',
    },
  },
  purchase: {
    confirmed: {
      en: 'Not invoiced yet, and Pacioli can’t see whether it was done: {items}. Once the order is closed, this can’t be invoiced from it. If it is due, invoice it before you close the order.',
      vi: 'Chưa có hóa đơn, và Pacioli không biết việc này đã làm hay chưa: {items}. Sau khi đóng đơn hàng, không thể lập hóa đơn từ đơn hàng cho phần này. Nếu còn phải thanh toán, hãy lập hóa đơn trước khi đóng đơn hàng.',
      pl: 'Jeszcze bez faktury, a Pacioli nie wie, czy to wykonano: {items}. Po zamknięciu zamówienia nie da się tego z niego zafakturować. Jeśli to się należy, zafakturuj to przed zamknięciem zamówienia.',
    },
    closed: {
      en: 'Not invoiced, and Pacioli can’t see whether it was done: {items}. This can’t be invoiced from the closed order. If it is due, have it put on an invoice of its own. Delivered goods are still billed from the goods receipt. Is it one bill from the supplier? Then both get its number.',
      vi: 'Chưa có hóa đơn, và Pacioli không biết việc này đã làm hay chưa: {items}. Không thể lập hóa đơn từ đơn hàng đã đóng cho phần này. Nếu còn phải thanh toán, hãy lập một hóa đơn riêng cho phần này. Hàng đã nhận vẫn nhập hóa đơn từ phiếu nhập kho. Nếu là một hóa đơn của nhà cung cấp, hãy ghi số hóa đơn đó cho cả hai.',
      pl: 'Bez faktury, a Pacioli nie wie, czy to wykonano: {items}. Nie da się tego zafakturować z zamkniętego zamówienia. Jeśli to się należy, ujmij to na osobnej fakturze. Fakturę za dostarczony towar nadal wprowadza się z przyjęcia. Czy to jedna faktura dostawcy? Wtedy podaj na obu jej numer.',
    },
  },
};

/** Vietnam, bought: one VAT invoice can't be on two bills made this way,
 * until issue 465. */
export const NUMBER_ONCE: Words = {
  en: 'Pacioli takes the VAT invoice’s series and number only once: give them to the bill for the goods. The VAT list then has no number for the other one. Tell your accountant that the two are one invoice.',
  vi: 'Pacioli chỉ nhận ký hiệu và số của một hóa đơn GTGT một lần: hãy ghi cho hóa đơn của phần hàng hóa. Bảng kê thuế GTGT khi đó không có số cho hóa đơn còn lại. Hãy báo kế toán rằng cả hai là một hóa đơn.',
  pl: 'Pacioli przyjmuje serię i numer faktury VAT tylko raz: podaj je przy fakturze za towar. Na liście VAT druga nie ma wtedy numeru. Powiedz księgowemu, że obie to jedna faktura.',
};
