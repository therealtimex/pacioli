import { h } from 'vue';
import type { ReturnNoteView } from '../../../agent-tools/viewTypes';
import ReturnNotice from '../../src/components/ReturnNotice.vue';
import { as, SIGNED_IN } from '../as';
import { defineEntry } from '../types';

type Note = ReturnNoteView & { name?: string };
/** As agent-tools/returnNote.ts words them. */
const charged: Note = {
  kind: 'charged',
  schemaName: 'SalesInvoice',
  invoice: 'SINV-1001',
  words: {
    en: "An earlier version of Pacioli changed the lines of SINV-1001 after it had posted, and they can't be put back. The price, the discount or the tax of this return can be wrong. 100,000 was charged for these goods, before discount and tax. Take the discount and the tax from the invoice as it was issued, and compare the result with the total of this return.",
    vi: 'Một phiên bản Pacioli trước đây đã thay đổi các dòng của SINV-1001 sau khi ghi sổ, và không khôi phục được. Đơn giá, chiết khấu hoặc thuế trên phiếu trả này có thể sai. Số tiền đã tính cho các mặt hàng này là 100.000, trước chiết khấu và thuế.',
    pl: 'pl',
  },
};
const sums: Note = {
  kind: 'sums',
  schemaName: 'PurchaseInvoice',
  invoice: 'PINV-1002',
  words: {
    en: 'Nothing of PINV-1002 is left after this return. With it, 180,000 of 200,000 is given back.',
    vi: 'Phiếu này trả lại toàn bộ phần còn lại của PINV-1002. Tính cả phiếu này, số tiền hoàn là 180.000 trên tổng 200.000.',
    pl: 'pl',
  },
};
const madeUp: Note = {
  kind: 'sums',
  schemaName: 'SalesInvoice',
  invoice: 'SINV-1003',
  returns: ['SINV-1004'],
  words: {
    en: 'An earlier version of Pacioli had changed the lines of SINV-1003, so SINV-1004 gave back 11,000 too much (110,000 instead of 99,000). This return makes up for it: it gives back 88,000 instead of 99,000. All returns together come to the 198,000 that was charged.',
    vi: 'Một phiên bản Pacioli trước đây đã thay đổi các dòng của SINV-1003, nên SINV-1004 đã hoàn thừa 11.000 (110.000 thay vì 99.000). Phiếu này bù lại phần đó: hoàn 88.000 thay vì 99.000. Tính chung tất cả các phiếu trả, số tiền hoàn đúng bằng 198.000 đã tính.',
    pl: 'pl',
  },
};
const notice = (notes: Note[], lang: 'en' | 'vi' = 'en') =>
  as({ ...SIGNED_IN.vnOwner, lang }, () => h(ReturnNotice, { notes }));

export default defineEntry({
  id: 'return-notice',
  title: 'What a return gives back',
  group: 'Document',
  source: 'ReturnNotice.vue',
  about:
    'On the approval of a credit or debit note, on its draft and in a batch (issue 384): what was charged, where the lines of its invoice were changed after it had posted and can’t be put back; or both sums, where all of the invoice is back and they differ; or that this return makes up for a wrong one before. The last two are plain notes: the amount can be meant, or is right. Display only: the person can still approve.',
  states: [
    {
      id: 'default',
      kind: 'default',
      label: 'The lines of its invoice were changed',
      render: () => notice([charged]),
    },
    {
      id: 'sums',
      kind: 'other',
      label: 'All is back, and the sums differ',
      render: () => notice([sums]),
    },
    {
      id: 'madeUp',
      kind: 'other',
      label: 'It makes up for a wrong one before',
      render: () => notice([madeUp]),
    },
    {
      id: 'madeUpVi',
      kind: 'other',
      label: 'The same, in Vietnamese',
      render: () => notice([madeUp], 'vi'),
    },
    {
      id: 'batch',
      kind: 'other',
      label: 'A batch: two returns, each by its name',
      render: () =>
        notice([
          { ...charged, name: 'SINV-1010' },
          { ...sums, name: 'PINV-1011' },
        ]),
    },
    {
      id: 'vi',
      kind: 'other',
      label: 'In Vietnamese',
      render: () => notice([charged], 'vi'),
    },
  ],
  notApplicable: {
    focus: 'Its links take focus as every document link does.',
    disabled: 'Its links always work.',
    long: 'One set of words for each return; a batch shows one notice each.',
    loading: 'Shown with the page’s data, never on its own.',
    error: 'It reads what the page already has; the page shows its errors.',
  },
});
