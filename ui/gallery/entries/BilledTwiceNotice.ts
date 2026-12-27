import { h } from 'vue';
import BilledTwiceNotice from '../../src/components/BilledTwiceNotice.vue';
import type { BilledTwice } from '../../src/lib/view';
import { as, SIGNED_IN } from '../as';
import { defineEntry } from '../types';

/** As agent-tools/billedTwice.ts words them. */
const afterHand: BilledTwice = {
  recurring: true,
  others: [
    {
      name: 'SINV-1003',
      date: '2027-01-05',
      posted: true,
      period: '2027-01-01',
      items: ['Thuê bàn'],
    },
  ],
  words: {
    en: 'This may bill Khách Mẫu twice. It is the recurring sale for 2027-01-01, and SINV-1003 of 2027-01-05 (already posted) has Thuê bàn too.',
    vi: 'Có thể bạn đang tính tiền Khách Mẫu hai lần. Đây là hóa đơn định kỳ của kỳ 2027-01-01, và SINV-1003 ngày 2027-01-05 (đã ghi sổ) cũng có Thuê bàn.',
    pl: 'Możliwe, że Khách Mẫu zapłaci dwa razy. To sprzedaż cykliczna za 2027-01-01, a SINV-1003 z 2027-01-05 (już zaksięgowana) też zawiera Thuê bàn.',
  },
  todo: {
    en: 'If both are for the same delivery or service, reject this one and have your agent discard the draft. Home then lists 2027-01-01 as not billed: choose “Entered another way” there.',
    vi: 'Nếu cả hai cùng tính cho một lần giao hàng hoặc cung cấp dịch vụ, hãy từ chối hóa đơn này rồi bảo agent của bạn bỏ bản nháp. Khi đó trang Tổng quan sẽ nêu kỳ 2027-01-01 là chưa xuất hóa đơn: hãy chọn “Đã lập bằng cách khác”.',
    pl: 'Jeśli obie dotyczą tej samej dostawy lub usługi, odrzuć tę sprzedaż i poproś agenta o usunięcie szkicu. Strona Start wymieni wtedy 2027-01-01 jako okres bez faktury: wybierz tam „Wprowadzono inaczej”.',
  },
};
const ofRun: BilledTwice = {
  recurring: true,
  others: [
    {
      name: 'SINV-1005',
      date: '2027-01-05',
      posted: false,
      period: '2027-01-01',
      items: ['Thuê bàn'],
    },
  ],
  words: {
    en: 'This may bill Khách Mẫu twice. It is the recurring sale for 2027-01-01, and SINV-1005 of 2027-01-05 (still a draft) has Thuê bàn too. The right one has the VAT rate that applied when it was delivered.',
    vi: 'Có thể bạn đang tính tiền Khách Mẫu hai lần. Đây là hóa đơn định kỳ của kỳ 2027-01-01, và SINV-1005 ngày 2027-01-05 (vẫn là bản nháp) cũng có Thuê bàn. Hóa đơn đúng là hóa đơn có thuế suất GTGT áp dụng tại thời điểm giao hàng hoặc cung cấp dịch vụ.',
    pl: 'Możliwe, że Khách Mẫu zapłaci dwa razy. To sprzedaż cykliczna za 2027-01-01, a SINV-1005 z 2027-01-05 (nadal szkic) też zawiera Thuê bàn. Właściwa jest ta ze stawką VAT z dnia dostawy lub wykonania usługi.',
  },
  todo: {
    en: 'If the sales named here are for the same delivery or service, reject this batch. Then have your agent discard the draft that is too much and ask again with only the right one.',
    vi: 'Nếu các hóa đơn nêu ở đây cùng tính cho một lần giao hàng hoặc cung cấp dịch vụ, hãy từ chối lô này. Sau đó bảo agent của bạn bỏ bản nháp thừa và gửi lại yêu cầu chỉ có hóa đơn đúng.',
    pl: 'Jeśli wymienione tu sprzedaże dotyczą tej samej dostawy lub usługi, odrzuć tę partię. Potem poproś agenta o usunięcie zbędnego szkicu i ponowną prośbę tylko z właściwą sprzedażą.',
  },
};
const ofHand: BilledTwice = {
  recurring: false,
  others: [
    {
      name: 'SINV-1004',
      date: '2027-01-01',
      posted: false,
      period: '2027-01-01',
      items: ['Thuê bàn'],
    },
  ],
  words: {
    en: 'This may bill Khách Mẫu twice. SINV-1004 (still a draft), the recurring sale for 2027-01-01, has Thuê bàn too. The right one has the VAT rate that applied when it was delivered.',
    vi: 'Có thể bạn đang tính tiền Khách Mẫu hai lần. SINV-1004 (vẫn là bản nháp), hóa đơn định kỳ của kỳ 2027-01-01, cũng có Thuê bàn. Hóa đơn đúng là hóa đơn có thuế suất GTGT áp dụng tại thời điểm giao hàng hoặc cung cấp dịch vụ.',
    pl: 'Możliwe, że Khách Mẫu zapłaci dwa razy. SINV-1004 (nadal szkic), sprzedaż cykliczna za 2027-01-01, też zawiera Thuê bàn. Właściwa jest ta ze stawką VAT z dnia dostawy lub wykonania usługi.',
  },
  todo: {
    en: 'If the sales named here are for the same delivery or service, reject this batch. Then have your agent discard the draft that is too much and ask again with only the right one.',
    vi: 'Nếu các hóa đơn nêu ở đây cùng tính cho một lần giao hàng hoặc cung cấp dịch vụ, hãy từ chối lô này. Sau đó bảo agent của bạn bỏ bản nháp thừa và gửi lại yêu cầu chỉ có hóa đơn đúng.',
    pl: 'Jeśli wymienione tu sprzedaże dotyczą tej samej dostawy lub usługi, odrzuć tę partię. Potem poproś agenta o usunięcie zbędnego szkicu i ponowną prośbę tylko z właściwą sprzedażą.',
  },
};
const note = (notes: BilledTwice[], lang: 'en' | 'vi' | 'pl' = 'en') =>
  as({ ...SIGNED_IN.vnOwner, lang }, () => h(BilledTwiceNotice, { notes }));

export default defineEntry({
  id: 'billed-twice-notice',
  title: 'A customer who may be billed twice',
  group: 'Document',
  source: 'BilledTwiceNotice.vue',
  about:
    'A draft sale that may bill its customer twice for one period of a recurring sale (issue 258): the other sale, its date, and what both have. On its approval and its own page; in a batch once per sale. Display only.',
  states: [
    {
      id: 'default',
      kind: 'default',
      label: 'The recurring sale, after one made by hand was posted',
      render: () => note([afterHand]),
    },
    {
      id: 'batch',
      kind: 'other',
      label: 'A batch with both drafts, and one whose other sale is posted',
      render: () =>
        note([
          { ...ofRun, schemaName: 'SalesInvoice', name: 'SINV-1004' },
          { ...ofHand, schemaName: 'SalesInvoice', name: 'SINV-1005' },
          {
            ...afterHand,
            todo: ofRun.todo,
            schemaName: 'SalesInvoice',
            name: 'SINV-1009',
          },
        ]),
    },
    {
      id: 'vi',
      kind: 'long',
      label: 'In Vietnamese',
      render: () => note([afterHand], 'vi'),
    },
    {
      id: 'pl',
      kind: 'long',
      label: 'In Polish',
      render: () => note([afterHand], 'pl'),
    },
  ],
  notApplicable: {
    focus: 'Its links have the app’s own focus ring.',
    disabled: 'Nothing in it can be used.',
    loading: 'It comes with its page, never on its own.',
    error: 'It comes with its page, never on its own.',
  },
});
