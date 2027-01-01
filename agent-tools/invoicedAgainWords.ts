/** What invoicedAgain.ts says: finance-architect's words. */
type Words = Record<'en' | 'vi' | 'pl', string>;

/** On the approval of an invoice or bill that was typed by itself. */
export const INVOICED_AGAIN: Record<
  'sale' | 'purchase',
  { fact: Words; todo: Words }
> = {
  sale: {
    fact: {
      en: 'Invoice {name} dated {date} for the same customer includes {items}. Pacioli couldn’t match the full quantity in this draft to shipments still to be invoiced.',
      vi: 'Hóa đơn {name} ngày {date} của cùng khách hàng có {items}. Pacioli không tìm thấy đủ số lượng trên các phiếu xuất kho chưa lập hóa đơn để khớp với bản nháp này.',
      pl: 'Faktura {name} z dnia {date} dla tego samego klienta obejmuje {items}. Pacioli nie znalazło na wydaniach czekających na fakturę wystarczającej ilości, aby pokryć całą ilość ze szkicu.',
    },
    todo: {
      en: 'Check the order and shipment. If this draft would charge the customer twice for any units, don’t approve it. If only part is duplicated, have your agent keep just the units still to be invoiced.',
      vi: 'Hãy kiểm tra đơn bán hàng và phiếu xuất kho. Nếu duyệt bản nháp này sẽ khiến khách hàng bị tính tiền hai lần cho bất kỳ phần hàng nào, đừng duyệt. Nếu chỉ trùng một phần, hãy yêu cầu trợ lý chỉ giữ lại số hàng còn phải lập hóa đơn.',
      pl: 'Sprawdź zamówienie i wydanie towaru. Jeśli klient miałby zapłacić drugi raz za choćby część tej samej dostawy, nie zatwierdzaj szkicu. Jeśli powtarza się tylko część, poproś agenta o pozostawienie wyłącznie ilości, która pozostała do zafakturowania.',
    },
  },
  purchase: {
    fact: {
      en: 'Bill {name} dated {date} from the same supplier includes {items}. Pacioli couldn’t match the full quantity in this draft to goods receipts still to be billed.',
      vi: 'Hóa đơn {name} ngày {date} của cùng nhà cung cấp có {items}. Pacioli không tìm thấy đủ số lượng trên các phiếu nhập kho chưa có hóa đơn để khớp với bản nháp này.',
      pl: 'Faktura {name} z dnia {date} od tego samego dostawcy obejmuje {items}. Pacioli nie znalazło na przyjęciach czekających na fakturę wystarczającej ilości, aby pokryć całą ilość ze szkicu.',
    },
    todo: {
      en: 'Check the supplier’s invoice and the goods receipt. If this draft would record the same purchase twice, even in part, don’t approve it. If only part is duplicated, ask your agent to reconcile both records with the supplier’s invoice before changing the draft.',
      vi: 'Hãy đối chiếu hóa đơn của nhà cung cấp với phiếu nhập kho. Nếu bản nháp này ghi trùng dù chỉ một phần của lần mua đó, đừng duyệt. Nếu chỉ trùng một phần, hãy yêu cầu trợ lý đối chiếu cả hai chứng từ với hóa đơn của nhà cung cấp trước khi sửa bản nháp.',
      pl: 'Porównaj fakturę dostawcy z przyjęciem towaru. Jeśli szkic powiela choćby część tego samego zakupu, nie zatwierdzaj go. Jeśli powtarza się tylko część, poproś agenta o porównanie obu dokumentów z fakturą dostawcy przed zmianą szkicu.',
    },
  },
};
