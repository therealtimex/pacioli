import { h } from 'vue';
import MaybeTwiceNotice from '../../src/components/MaybeTwiceNotice.vue';
import type { MaybeTwice } from '../../src/lib/view';
import { as, SIGNED_IN } from '../as';
import { defineEntry } from '../types';

/** As agent-tools/maybeTwice.ts words them: what there is, then what to do. */
const ofWords = (words: { en: string; vi: string; pl: string }) => ({
  words,
  fact: {
    en: words.en.split(' If ')[0],
    vi: words.vi.split(' Nếu ')[0],
    pl: words.pl.split(' Jeśli ')[0],
  },
});
const invoiced: MaybeTwice = {
  of: 'SalesInvoice',
  count: 1,
  documents: [
    {
      name: 'SINV-1003',
      date: '2026-12-24',
      items: ['Ghế gỗ'],
      ...ofWords({
        en: 'Invoice SINV-1003 of 24 Dec 2026 to the same customer has Ghế gỗ too, and isn’t linked to any shipment. If it is for these goods, don’t approve this one: they would be invoiced twice.',
        vi: 'Hóa đơn SINV-1003 ngày 24/12/2026 cho cùng khách hàng cũng có Ghế gỗ và chưa liên kết với phiếu xuất kho nào. Nếu hóa đơn đó là cho số hàng này, đừng duyệt hóa đơn này: hàng sẽ bị lập hóa đơn hai lần.',
        pl: 'Faktura SINV-1003 z 24.12.2026 dla tego samego klienta też zawiera Ghế gỗ i nie jest powiązana z żadnym wydaniem. Jeśli dotyczy tego towaru, nie zatwierdzaj tej: towar byłby zafakturowany dwa razy.',
      }),
    },
  ],
};
const shipped: MaybeTwice = {
  of: 'Shipment',
  count: 7,
  others: [14, 12, 9, 7, 5, 2].map((d, i) => ({
    name: `SHPM-${998 - i * 3}`,
    date: `2026-12-${String(d).padStart(2, '0')}`,
  })),
  documents: [
    {
      name: 'SHPM-1002',
      date: '2026-12-22',
      items: ['Ghế gỗ', 'Bàn tròn'],
      ...ofWords({
        en: 'Shipment SHPM-1002 of 22 Dec 2026 to the same customer has Ghế gỗ, Bàn tròn too, and isn’t linked to any invoice. If it was these goods, don’t approve this one: they would leave your stock twice.',
        vi: 'Phiếu xuất kho SHPM-1002 ngày 22/12/2026 cho cùng khách hàng cũng có Ghế gỗ, Bàn tròn và chưa liên kết với hóa đơn nào. Nếu phiếu đó là cho số hàng này, đừng duyệt phiếu này: hàng sẽ bị trừ khỏi kho hai lần.',
        pl: 'Wydanie SHPM-1002 z 22.12.2026 dla tego samego klienta też zawiera Ghế gỗ, Bàn tròn i nie jest powiązane z żadną fakturą. Jeśli to był ten towar, nie zatwierdzaj tego: towar zostałby zdjęty ze stanu dwa razy.',
      }),
    },
  ],
};
const billWords = {
  en: 'Bill PINV-1003 of 8 Dec 2026 from the same supplier has Ghế gỗ (4) too, and isn’t linked to any goods receipt.',
  vi: 'Hóa đơn PINV-1003 ngày 08/12/2026 của cùng nhà cung cấp cũng có Ghế gỗ (4) và chưa liên kết với phiếu nhập kho nào.',
  pl: 'Faktura PINV-1003 z 08.12.2026 od tego samego dostawcy też zawiera Ghế gỗ (4) i nie jest powiązana z żadnym przyjęciem.',
};
/** As agent-tools/looseInvoices.ts words it. */
const billed: MaybeTwice = {
  of: 'PurchaseInvoice',
  count: 1,
  documents: [
    {
      name: 'PINV-1003',
      date: '2026-12-08',
      items: ['Ghế gỗ'],
      fact: billWords,
      words: {
        en: `${billWords.en} If it is for these goods, don’t approve this one: you would owe them twice. Is it for only some of them? Then don’t approve this one either: have your agent lower the quantity first.`,
        vi: `${billWords.vi} Nếu hóa đơn đó là cho số hàng này, đừng duyệt hóa đơn này: bạn sẽ nợ hai lần. Nếu hóa đơn đó chỉ cho một phần số hàng này? Vậy cũng đừng duyệt hóa đơn này: hãy yêu cầu agent giảm số lượng trước.`,
        pl: `${billWords.pl} Jeśli dotyczy tego towaru, nie zatwierdzaj tej: zapłata za niego byłaby należna dwa razy. Dotyczy tylko części? Wtedy tej też nie zatwierdzaj: najpierw poproś agenta o zmniejszenie ilości.`,
      },
    },
  ],
};
const note = (notes: MaybeTwice[], lang: 'en' | 'vi' | 'pl' = 'en') =>
  as({ ...SIGNED_IN.vnOwner, lang }, () => h(MaybeTwiceNotice, { notes }));

export default defineEntry({
  id: 'maybe-twice-notice',
  title: 'Goods that may be invoiced or shipped twice',
  group: 'Document',
  source: 'MaybeTwiceNotice.vue',
  about:
    'On the approval of an invoice made from a shipment, or a shipment made from an invoice (issue 405): the posted documents to the same customer that may be for the same goods already. Display only: a customer may buy the same item again.',
  states: [
    {
      id: 'default',
      kind: 'default',
      label: 'An invoice, after one that isn’t linked to a shipment',
      render: () => note([invoiced]),
    },
    {
      id: 'batch',
      kind: 'other',
      label: 'A batch with an invoice, and a shipment with more than are named',
      render: () =>
        note([
          { ...invoiced, schemaName: 'SalesInvoice', name: 'SINV-1009' },
          { ...shipped, schemaName: 'Shipment', name: 'SHPM-1011' },
        ]),
    },
    {
      id: 'bill',
      kind: 'other',
      label: 'A bill of an order, after one that names no order',
      render: () => note([billed]),
    },
    {
      id: 'bill-batch',
      kind: 'other',
      label: 'The same in a batch, in Vietnamese',
      render: () =>
        note(
          [{ ...billed, schemaName: 'PurchaseInvoice', name: 'PINV-1009' }],
          'vi'
        ),
    },
    {
      id: 'vi',
      kind: 'long',
      label: 'In Vietnamese',
      render: () => note([invoiced, shipped], 'vi'),
    },
    {
      id: 'pl',
      kind: 'long',
      label: 'In Polish',
      render: () => note([invoiced, shipped], 'pl'),
    },
  ],
  notApplicable: {
    focus: 'Its links have the app’s own focus ring.',
    disabled: 'Nothing in it can be used.',
    loading: 'It comes with its page, never on its own.',
    error: 'It comes with its page, never on its own.',
  },
});
