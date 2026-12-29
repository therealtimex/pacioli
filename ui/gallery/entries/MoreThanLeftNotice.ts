import { h } from 'vue';
import MoreThanLeftNotice from '../../src/components/MoreThanLeftNotice.vue';
import type { MoreThanLeft } from '../../src/lib/view';
import { as, SIGNED_IN } from '../as';
import { defineEntry } from '../types';

const todo = {
  en: 'That is by all shipments, returns, credit notes and invoices of the order, also those that are still drafts. So the customer could be asked to pay twice. Compare them before you approve. Too many here? Have your agent lower the quantity, or discard the draft that is wrong. Does the customer still have to pay for all of it? Then it can stay as it is.',
  vi: 'Phần còn lại được tính theo mọi phiếu xuất kho, phiếu trả hàng, hóa đơn điều chỉnh giảm và hóa đơn của đơn hàng, kể cả bản nháp. Khách hàng có thể bị yêu cầu trả tiền hai lần. Hãy đối chiếu trước khi duyệt. Nếu hóa đơn này ghi thừa, hãy bảo trợ lý giảm số lượng, hoặc hủy bản nháp bị sai. Nếu khách hàng vẫn còn phải trả tiền cho toàn bộ số hàng này, có thể giữ nguyên.',
  pl: 'Liczą się wszystkie wydania, zwroty, faktury korygujące i faktury do tego zamówienia, także te, które są jeszcze szkicami. Klient mógłby więc zostać poproszony o zapłatę dwa razy. Porównaj je, zanim zatwierdzisz. Jest tu za dużo? Zleć agentowi zmniejszenie ilości albo odrzucenie błędnego szkicu. Czy klient nadal ma zapłacić za całość? Wtedy może zostać tak, jak jest.',
};
/** As agent-tools/moreThanLeft.ts words them. Made-up documents. */
const chairs: MoreThanLeft = {
  order: 'SO-1003',
  notes: [],
  goods: [{ item: 'Ghế gỗ', units: 2, left: 1 }],
  fact: {
    en: 'The whole order SO-1003 has less left to invoice than is on this invoice: 2 Ghế gỗ here, 1 left.',
    vi: 'Hóa đơn này ghi nhiều hàng hơn phần chưa lập hóa đơn của cả đơn hàng SO-1003: Ghế gỗ (hóa đơn này 2, còn lại 1).',
    pl: 'Całe zamówienie SO-1003 ma do zafakturowania mniej, niż jest na tej fakturze: Ghế gỗ (na tej fakturze 2, pozostało 1).',
  },
  todo,
};
const ifPrice: MoreThanLeft = {
  order: 'SO-1004',
  notes: ['SINV-1012'],
  goods: [{ item: 'Bàn tròn', units: 4, left: 3, notes: ['SINV-1012'] }],
  fact: {
    en: 'Is this credit for goods that came back: SINV-1012? If it only lowered a price, the whole order SO-1004 has less left to invoice than is on this invoice: 4 Bàn tròn here, 3 left.',
    vi: 'Hóa đơn điều chỉnh giảm SINV-1012 có phải là cho hàng trả lại không? Nếu hóa đơn đó chỉ giảm giá, thì hóa đơn này ghi nhiều hàng hơn phần chưa lập hóa đơn của cả đơn hàng SO-1004: Bàn tròn (hóa đơn này 4, còn lại 3).',
    pl: 'Faktura korygująca SINV-1012: czy dotyczy zwróconego towaru? Jeśli tylko obniżyła cenę, całe zamówienie SO-1004 ma do zafakturowania mniej, niż jest na tej fakturze: Bàn tròn (na tej fakturze 4, pozostało 3).',
  },
  todo,
};
const ifNotUndone: MoreThanLeft = {
  order: 'SO-1005',
  notes: ['SINV-1015'],
  goods: [{ item: 'Bàn tròn', units: 3, left: 1, undoing: ['SINV-1015'] }],
  fact: {
    en: "Were too many units invoiced, and did this credit take them off: SINV-1015? If it only lowered a price, or was for goods that came back and whose return isn't entered yet, the whole order SO-1005 has less left to invoice than is on this invoice: 3 Bàn tròn here, 1 left.",
    vi: 'Hóa đơn điều chỉnh giảm SINV-1015 có phải là để bớt số hàng đã ghi thừa trên hóa đơn không? Nếu hóa đơn đó chỉ giảm giá, hoặc là cho hàng trả lại mà chưa lập phiếu trả hàng, thì hóa đơn này ghi nhiều hàng hơn phần chưa lập hóa đơn của cả đơn hàng SO-1005: Bàn tròn (hóa đơn này 3, còn lại 1).',
    pl: 'Faktura korygująca SINV-1015: czy odjęła towar, którego zafakturowano za dużo? Jeśli tylko obniżyła cenę albo dotyczyła zwróconego towaru, a zwrotu jeszcze nie wprowadzono, całe zamówienie SO-1005 ma do zafakturowania mniej, niż jest na tej fakturze: Bàn tròn (na tej fakturze 3, pozostało 1).',
  },
  todo,
};
const show = (notes: MoreThanLeft[], lang: 'en' | 'vi' | 'pl' = 'en') =>
  as({ ...SIGNED_IN.vnOwner, lang }, () => h(MoreThanLeftNotice, { notes }));

export default defineEntry({
  id: 'more-than-left-notice',
  title: 'An invoice with more than its order has left',
  group: 'Document',
  source: 'MoreThanLeftNotice.vue',
  about:
    'On the approval of an invoice made from a shipment, when it has more units than the whole order has left to invoice. Display only: the customer may still owe more.',
  states: [
    {
      id: 'default',
      kind: 'default',
      label: 'Two here, one left',
      render: () => show([chairs]),
    },
    {
      id: 'price',
      kind: 'other',
      label: 'Only if a credit note was for a price',
      render: () => show([ifPrice]),
    },
    {
      id: 'undoing',
      kind: 'other',
      label: 'Only if a credit note didn’t correct the quantity',
      render: () => show([ifNotUndone]),
    },
    {
      id: 'batch',
      kind: 'other',
      label: 'Two invoices of a batch',
      render: () =>
        show([
          { ...chairs, schemaName: 'SalesInvoice', name: 'SINV-1009' },
          { ...ifPrice, schemaName: 'SalesInvoice', name: 'SINV-1010' },
        ]),
    },
    {
      id: 'vi',
      kind: 'long',
      label: 'In Vietnamese',
      render: () => show([ifNotUndone], 'vi'),
    },
    {
      id: 'pl',
      kind: 'long',
      label: 'In Polish',
      render: () => show([ifNotUndone], 'pl'),
    },
  ],
  notApplicable: {
    focus: 'Its links have the app’s own focus ring.',
    disabled: 'Nothing in it can be used.',
    loading: 'It comes with its page, never on its own.',
    error: 'It comes with its page, never on its own.',
  },
});
