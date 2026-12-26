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
    en: 'This may bill Khách Mẫu twice. It is the recurring sale for 2027-01-01, and SINV-1003 of 2027-01-05 has Thuê bàn too (already posted). If both are for the same delivery, reject this one and have your agent discard the draft. The recurring sale for 2027-01-01 then counts as done.',
    vi: 'Có thể tính tiền Khách Mẫu hai lần. Đây là hóa đơn định kỳ của kỳ 2027-01-01, và SINV-1003 ngày 2027-01-05 cũng có Thuê bàn (đã ghi sổ). Nếu cả hai là cho cùng một lần giao hàng hoặc cung cấp dịch vụ, hãy từ chối hóa đơn này rồi bảo agent của bạn bỏ bản nháp. Khi đó kỳ 2027-01-01 của hóa đơn định kỳ được coi là đã xong.',
    pl: 'Możliwe, że Khách Mẫu zapłaci dwa razy. To sprzedaż cykliczna za 2027-01-01, a SINV-1003 z 2027-01-05 też zawiera Thuê bàn (już zaksięgowana). Jeśli obie dotyczą tej samej dostawy, odrzuć tę i poproś agenta o usunięcie szkicu. Sprzedaż cykliczna za 2027-01-01 liczy się wtedy jako wykonana.',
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
    en: 'This may bill Khách Mẫu twice. It is the recurring sale for 2027-01-01, and SINV-1005 of 2027-01-05 has Thuê bàn too (still a draft). If both are for the same delivery, approve only the right one. Reject the other and have your agent discard its draft.',
    vi: 'Có thể tính tiền Khách Mẫu hai lần. Đây là hóa đơn định kỳ của kỳ 2027-01-01, và SINV-1005 ngày 2027-01-05 cũng có Thuê bàn (vẫn là bản nháp). Nếu cả hai là cho cùng một lần giao hàng hoặc cung cấp dịch vụ, chỉ duyệt hóa đơn đúng. Hãy từ chối hóa đơn còn lại rồi bảo agent của bạn bỏ bản nháp đó.',
    pl: 'Możliwe, że Khách Mẫu zapłaci dwa razy. To sprzedaż cykliczna za 2027-01-01, a SINV-1005 z 2027-01-05 też zawiera Thuê bàn (nadal szkic). Jeśli obie dotyczą tej samej dostawy, zatwierdź tylko właściwą. Drugą odrzuć i poproś agenta o usunięcie jej szkicu.',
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
    en: 'This may bill Khách Mẫu twice. SINV-1004, the recurring sale for 2027-01-01, has Thuê bàn too (still a draft). If both are for the same delivery, approve only the right one. Reject the other and have your agent discard its draft.',
    vi: 'Có thể tính tiền Khách Mẫu hai lần. SINV-1004, hóa đơn định kỳ của kỳ 2027-01-01, cũng có Thuê bàn (vẫn là bản nháp). Nếu cả hai là cho cùng một lần giao hàng hoặc cung cấp dịch vụ, chỉ duyệt hóa đơn đúng. Hãy từ chối hóa đơn còn lại rồi bảo agent của bạn bỏ bản nháp đó.',
    pl: 'Możliwe, że Khách Mẫu zapłaci dwa razy. SINV-1004, sprzedaż cykliczna za 2027-01-01, też zawiera Thuê bàn (nadal szkic). Jeśli obie dotyczą tej samej dostawy, zatwierdź tylko właściwą. Drugą odrzuć i poproś agenta o usunięcie jej szkicu.',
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
      label: 'A batch with both drafts',
      render: () =>
        note([
          { ...ofRun, schemaName: 'SalesInvoice', name: 'SINV-1004' },
          { ...ofHand, schemaName: 'SalesInvoice', name: 'SINV-1005' },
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
