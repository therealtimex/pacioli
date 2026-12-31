import { h } from 'vue';
import FreeGoodsNotice from '../../src/components/FreeGoodsNotice.vue';
import type { FreeGoods } from '../../src/lib/view';
import { as, SIGNED_IN } from '../as';
import { defineEntry } from '../types';

/** As agent-tools/freeGoodsNote.ts words them. */
const documents = [{ schemaName: 'PurchaseReceipt', name: 'PREC-1001' }];
const ask: FreeGoods = {
  documents,
  words: {
    en: "Tea box: 2 units on goods receipt PREC-1001 came free, and this bill has 9 units more than the ones that came at a price.\nIf they came free with this order, check the supplier's invoice before you approve: does it charge for them after all? If not, ask your agent to add them to this bill at price 0. If so, ask your agent to correct the goods receipt first. If some of the goods are already sold, ask your accountant first. If nothing is changed, 200,000 đồng can stay on goods received, not yet invoiced (3389).",
    vi: 'Hộp trà: phiếu nhập kho PREC-1001 có 2 đơn vị hàng tặng, và hóa đơn này nhiều hơn số hàng nhập có đơn giá trên phiếu là 9 đơn vị.\nNếu đây là hàng tặng kèm đơn hàng này, trước khi phê duyệt hãy xem hóa đơn của nhà cung cấp: số hàng tặng có bị tính tiền không? Nếu không, hãy bảo trợ lý thêm số hàng tặng vào hóa đơn này với đơn giá 0. Nếu có, hãy bảo trợ lý sửa phiếu nhập kho trước. Nếu đã bán một phần hàng, hãy hỏi kế toán trước. Nếu không làm vậy, 200.000 đồng có thể nằm lại ở hàng đã nhận, chưa có hóa đơn (3389).',
    pl: 'pl',
  },
};
const short: FreeGoods = {
  documents,
  words: {
    en: "Tea box: 2 units on goods receipt PREC-1001 came free, and bill PINV-1001 doesn't have them. Pacioli counts them as billed, so this goods receipt has 2 units fewer than are still to come on the bill.\nIf the supplier doesn't charge for the free ones and everything comes in, also have your agent enter a goods receipt of its own for the missing units: 2 of Tea box at 100,000 đồng, not made from the bill. Without it, 200,000 đồng stays on goods received, not yet invoiced (3389).\nDon't have a bill made from that goods receipt: the units are on PINV-1001 already.",
    vi: 'vi',
    pl: 'pl',
  },
};
/** Issue 425: as agent-tools/backBeforeBill.ts words it at Month end. */
const before: FreeGoods = {
  documents: [
    ...documents,
    { schemaName: 'PurchaseInvoice', name: 'PINV-1001' },
  ],
  words: {
    en: "2 of Tea box went back to the supplier before PINV-1001. Compare the supplier's invoice with all bills recorded for it. If the invoice excludes the returned units but the bill includes them, or the combined bills exceed the invoice, ask your accountant before paying, filing or changing anything. Check which units were credited or replaced and whether any of the 2 units actually arrived but haven't been recorded. If the supplier gave you credit, record only the missing part once as a debit note. Don't enter the same receipt or credit twice.",
    vi: '2 Hộp trà đã được trả lại cho nhà cung cấp trước PINV-1001. Hãy đối chiếu hóa đơn của nhà cung cấp với tất cả các phần đã nhập cho hóa đơn đó. Nếu hóa đơn của nhà cung cấp không bao gồm số hàng đã trả lại nhưng hóa đơn trong Pacioli lại có, hoặc tổng số tiền đã nhập vượt quá số tiền trên hóa đơn, hãy hỏi kế toán trước khi thanh toán, nộp tờ khai hoặc thay đổi bất cứ điều gì. Hãy kiểm tra xem số hàng nào đã được điều chỉnh giảm hoặc thay thế và trong số 2 đơn vị hàng có bao nhiêu đã về nhưng chưa được ghi nhận. Khi nhà cung cấp đã điều chỉnh giảm, chỉ nhập phần còn thiếu, một lần, bằng chứng từ trả lại hàng mua. Đừng ghi nhận cùng một lần nhập kho hoặc cùng một khoản điều chỉnh giảm hai lần.',
    pl: 'pl',
  },
};
const backBefore = (lang: 'en' | 'vi') =>
  as({ ...SIGNED_IN.vnOwner, lang }, () =>
    h(FreeGoodsNotice, { notes: [before], count: 1, isBackBefore: true })
  );
const note = (notes: FreeGoods[], lang: 'en' | 'vi' = 'en', count?: number) =>
  as({ ...SIGNED_IN.vnOwner, lang }, () =>
    h(FreeGoodsNotice, { notes, count })
  );

export default defineEntry({
  id: 'free-goods-notice',
  title: 'Free goods left off a bill',
  group: 'Document',
  source: 'FreeGoodsNotice.vue',
  about:
    'Goods came free, the supplier’s bill leaves them out, and it has more of the same item still to come (issue 422). A question on the bill’s draft, what is missing on the draft of the receipt for the rest, and what is left at Month end. Display only: nothing is stopped.',
  states: [
    {
      id: 'default',
      kind: 'default',
      label: 'On a bill: does the supplier charge for them?',
      render: () => note([ask]),
    },
    {
      id: 'receipt',
      kind: 'other',
      label: 'On the receipt for the rest: what it lacks',
      render: () => note([short]),
    },
    {
      id: 'batch',
      kind: 'long',
      label: 'A batch: a bill and a receipt, each with its name',
      render: () =>
        note([
          { ...ask, schemaName: 'PurchaseInvoice', name: 'PINV-1002' },
          { ...short, schemaName: 'PurchaseReceipt', name: 'PREC-1004' },
        ]),
    },
    {
      id: 'month-end',
      kind: 'other',
      label: 'At Month end, with how many there are',
      render: () =>
        note(
          [
            short,
            {
              documents,
              words: {
                ...short.words,
                en: short.words.en.replace(/PINV-1001/g, 'PINV-1003'),
              },
            },
          ],
          'en',
          2
        ),
    },
    {
      id: 'back-before',
      kind: 'other',
      label: 'At Month end: goods that went back before their bill (issue 425)',
      render: () => backBefore('en'),
    },
    {
      id: 'back-before-vi',
      kind: 'other',
      label: 'The same in Vietnamese',
      render: () => backBefore('vi'),
    },
    {
      id: 'vi',
      kind: 'other',
      label: 'In Vietnamese',
      render: () => note([ask], 'vi'),
    },
  ],
  notApplicable: {
    focus: 'Its links take focus as every document link does.',
    disabled: 'It has nothing to press.',
    loading: 'Shown with the page’s data, never on its own.',
    error: 'It reads what the page already has; the page shows its errors.',
  },
});
