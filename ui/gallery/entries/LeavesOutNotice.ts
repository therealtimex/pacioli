import { h } from 'vue';
import LeavesOutNotice from '../../src/components/LeavesOutNotice.vue';
import type { LeavesOut } from '../../src/lib/view';
import { as, SIGNED_IN } from '../as';
import { defineEntry } from '../types';

/** As agent-tools/leavesOut.ts words them. Made-up documents. */
const note = (shipment: string, goods: LeavesOut['goods']): LeavesOut => {
  const items = (of: string) =>
    goods.map((g) => `${g.rest} ${of} ${g.shipped} ${g.item}`).join(', ');
  return {
    shipment,
    goods,
    fact: {
      en: `This invoice leaves out goods of shipment ${shipment}: ${items(
        'of'
      )}.`,
      vi: `Hóa đơn này còn thiếu hàng của phiếu xuất kho ${shipment}: ${items(
        'trong'
      )}.`,
      pl: `Na tej fakturze brakuje towaru z wydania ${shipment}: ${items(
        'z'
      )}.`,
    },
    todo: {
      en: 'Does the customer still have to pay for them? Then have your agent add them here, or invoice them later from the shipment. Did you give them away, or agree on one price for all? Then ask your accountant what the invoice needs. In Vietnam, goods given away and samples need an invoice too.',
      vi: 'Nếu khách hàng còn phải trả tiền cho số hàng này, hãy bảo trợ lý thêm vào hóa đơn này, hoặc lập hóa đơn sau từ phiếu xuất kho. Nếu bạn cho, tặng số hàng này hoặc đã thỏa thuận một giá cho tất cả, hãy hỏi kế toán cần ghi gì trên hóa đơn. Tại Việt Nam, hàng cho, biếu, tặng và hàng mẫu cũng phải có hóa đơn.',
      pl: 'Czy klient ma jeszcze za to zapłacić? Zleć agentowi dopisanie tego tutaj albo późniejszą fakturę z wydania. Czy to był prezent albo jedna cena za wszystko? Zapytaj księgowego, co ma być na fakturze. W Wietnamie faktury wymagają też prezenty i próbki.',
    },
  };
};
const chairs = note('SHPM-1007', [{ item: 'Ghế gỗ', rest: 3, shipped: 7 }]);
const more = note('SHPM-1008', [
  { item: 'Bàn tròn', rest: 1, shipped: 2 },
  { item: 'Đèn bàn', rest: 12, shipped: 40 },
]);
const show = (notes: LeavesOut[], lang: 'en' | 'vi' | 'pl' = 'en') =>
  as({ ...SIGNED_IN.vnOwner, lang }, () => h(LeavesOutNotice, { notes }));

export default defineEntry({
  id: 'leaves-out-notice',
  title: 'An invoice without some goods of its shipment',
  group: 'Document',
  source: 'LeavesOutNotice.vue',
  about:
    'On the approval of an invoice made from a shipment, when it has fewer units than are left to invoice. Display only: the owner may have a reason.',
  states: [
    {
      id: 'default',
      kind: 'default',
      label: 'Three of seven left out',
      render: () => show([chairs]),
    },
    {
      id: 'batch',
      kind: 'other',
      label: 'Two invoices of a batch',
      render: () =>
        show([
          { ...chairs, schemaName: 'SalesInvoice', name: 'SINV-1009' },
          { ...more, schemaName: 'SalesInvoice', name: 'SINV-1010' },
        ]),
    },
    {
      id: 'vi',
      kind: 'long',
      label: 'In Vietnamese',
      render: () => show([more], 'vi'),
    },
    {
      id: 'pl',
      kind: 'long',
      label: 'In Polish',
      render: () => show([more], 'pl'),
    },
  ],
  notApplicable: {
    focus: 'Its links have the app’s own focus ring.',
    disabled: 'Nothing in it can be used.',
    loading: 'It comes with its page, never on its own.',
    error: 'It comes with its page, never on its own.',
  },
});
