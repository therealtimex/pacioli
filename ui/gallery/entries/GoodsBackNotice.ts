import { h } from 'vue';
import GoodsBackNotice from '../../src/components/GoodsBackNotice.vue';
import type { GoodsBack } from '../../src/lib/view';
import { as, SIGNED_IN } from '../as';
import { defineEntry } from '../types';

const RECEIPT = { schemaName: 'PurchaseReceipt', name: 'PREC-1001' };
const line = { item: 'Hàng 1', location: 'Kho 1', came: 5 };
const goes: GoodsBack = {
  kind: 'return',
  source: RECEIPT,
  goods: [
    { ...line, line: 'a', rate: '100000.00', goes: 2, notReturned: 3 },
    { ...line, line: 'b', rate: '120000.00', goes: 1, notReturned: 4 },
  ],
  returns: [],
};
/** As agent-tools/goodsBackNote.ts words them. */
const kept: GoodsBack = {
  kind: 'bill',
  source: RECEIPT,
  goods: [{ item: 'Hàng 1', back: 2, included: 0 }],
  returns: [{ name: 'PREC-1002', date: '2026-12-10' }],
  words: {
    en: "Went back from PREC-1001: 2 × Hàng 1 (PREC-1002, 10 December 2026). This bill doesn't include them.",
    vi: 'Đã trả lại từ PREC-1001: 2 × Hàng 1 (PREC-1002, 10/12/2026). Hóa đơn này không tính số hàng đó.',
    pl: 'Zwrócono z PREC-1001: 2 × Hàng 1 (PREC-1002, 10.12.2026). Ta faktura ich nie obejmuje.',
  },
};
const has: GoodsBack = {
  ...kept,
  goods: [{ item: 'Hàng 1', back: 2, included: 2 }],
  words: {
    en: "Went back from PREC-1001: 2 × Hàng 1 (PREC-1002, 10 December 2026). This bill still includes 2 × Hàng 1 that went back. If the supplier's bill is for them too, ask the supplier to correct it. A credit is entered as a debit note. If they send a new bill for the goods you kept, cancel this one and enter the new one. If the supplier's bill is only for the goods you kept, correct the quantity here first.",
    vi: 'Đã trả lại từ PREC-1001: 2 × Hàng 1 (PREC-1002, 10/12/2026). Hóa đơn này vẫn tính 2 × Hàng 1 đã trả lại. Nếu hóa đơn của nhà cung cấp có cả số hàng này, hãy yêu cầu họ xử lý hóa đơn. Nếu họ điều chỉnh giảm, nhập chứng từ trả lại hàng mua. Nếu họ gửi hóa đơn thay thế cho số hàng bạn giữ lại, hủy hóa đơn này và nhập hóa đơn mới. Nếu hóa đơn của nhà cung cấp chỉ tính số hàng bạn giữ lại, hãy sửa số lượng ở đây trước.',
    pl: 'Zwrócono z PREC-1001: 2 × Hàng 1 (PREC-1002, 10.12.2026). Ta faktura nadal obejmuje zwrócony towar: 2 × Hàng 1. Jeśli faktura dostawcy też je obejmuje, poproś dostawcę o korektę. Fakturę korygującą wprowadza się jako korektę zakupu. Jeśli dostawca przyśle nową fakturę tylko za zatrzymany towar, anuluj tę i wprowadź nową. Jeśli faktura dostawcy obejmuje tylko zatrzymany towar, najpierw popraw tutaj ilość.',
  },
  above: {
    en: 'This bill still includes 2 × Hàng 1 that went back.',
    vi: 'Hóa đơn này vẫn tính 2 × Hàng 1 đã trả lại.',
    pl: 'Ta faktura nadal obejmuje zwrócony towar: 2 × Hàng 1.',
  },
};
const note = (notes: GoodsBack[], lang: 'en' | 'vi' | 'pl' = 'en') =>
  as({ ...SIGNED_IN.vnOwner, lang }, () => h(GoodsBackNotice, { notes }));

export default defineEntry({
  id: 'goods-back-notice',
  title: 'Goods that go back before they are billed',
  group: 'Document',
  source: 'GoodsBackNotice.vue',
  about:
    'Issue 364. On a goods return: its receipt or shipment, what goes back now, and what isn’t returned after it, by line. On a bill or invoice: what went back before, and whether it has those goods all the same. On the approval, the document’s own page, and in a batch once per document. Display only.',
  states: [
    {
      id: 'default',
      kind: 'default',
      label: 'A return, from a receipt with two prices',
      render: () => note([goes]),
    },
    {
      id: 'customer',
      kind: 'other',
      label: 'A customer’s goods',
      render: () =>
        note([
          {
            ...goes,
            source: { schemaName: 'Shipment', name: 'SHPM-1004' },
            goods: [goes.goods[0]],
          },
        ]),
    },
    {
      id: 'kept',
      kind: 'other',
      label: 'A bill for the goods kept',
      render: () => note([kept]),
    },
    {
      id: 'has',
      kind: 'other',
      label: 'A bill that has the goods that went back',
      render: () => note([has]),
    },
    {
      id: 'batch',
      kind: 'other',
      label: 'A batch: a return and a bill',
      render: () =>
        note([
          { ...goes, schemaName: 'PurchaseReceipt', name: 'PREC-1005' },
          { ...has, schemaName: 'PurchaseInvoice', name: 'PINV-1003' },
        ]),
    },
    {
      id: 'vi',
      kind: 'long',
      label: 'In Vietnamese',
      render: () => note([goes, has], 'vi'),
    },
    {
      id: 'pl',
      kind: 'long',
      label: 'In Polish',
      render: () => note([goes, has], 'pl'),
    },
  ],
  notApplicable: {
    focus: 'Its links have the app’s own focus ring.',
    disabled: 'Nothing in it can be used.',
    loading: 'It comes with its page, never on its own.',
    error: 'It comes with its page, never on its own.',
  },
});
