import { h } from 'vue';
import { INVOICED_AGAIN } from '../../../agent-tools/invoicedAgainWords';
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
/** Issue 466: as agent-tools/invoicedAgain.ts fills its words. */
const typed = (side: 'sale' | 'purchase', name: string) => {
  const { fact, todo } = INVOICED_AGAIN[side];
  const fill = (words: string, date: string) =>
    words
      .replace('{name}', name)
      .replace('{date}', date)
      .replace('{items}', 'Ghế gỗ (4)');
  const said = {
    en: fill(fact.en, '8 Dec 2026'),
    vi: fill(fact.vi, '08/12/2026'),
    pl: fill(fact.pl, '08.12.2026'),
  };
  return {
    fact: said,
    words: {
      en: `${said.en} ${todo.en}`,
      vi: `${said.vi} ${todo.vi}`,
      pl: `${said.pl} ${todo.pl}`,
    },
  };
};
const typedAgain: MaybeTwice = {
  of: 'SalesInvoice',
  count: 1,
  documents: [
    {
      name: 'SINV-1004',
      date: '2026-12-08',
      items: ['Ghế gỗ'],
      ...typed('sale', 'SINV-1004'),
    },
  ],
};
const billTypedAgain: MaybeTwice = {
  of: 'PurchaseInvoice',
  count: 1,
  documents: [
    {
      name: 'PINV-1006',
      date: '2026-12-08',
      items: ['Ghế gỗ'],
      ...typed('purchase', 'PINV-1006'),
    },
  ],
};
const receivedWords = {
  en: 'Ghế gỗ: 4 came in with PREC-1004 on 2 Dec 2026, and Pacioli has no bill for them. With this goods receipt, Pacioli would have 4 more than you were billed for.',
  vi: 'Ghế gỗ: 4 đã nhập theo PREC-1004 ngày 02/12/2026, và Pacioli chưa có hóa đơn cho số hàng đó. Thêm phiếu nhập này, Pacioli sẽ có nhiều hơn 4 so với số lượng trên hóa đơn mua.',
  pl: 'Ghế gỗ: 4 przyjęto z PREC-1004 dnia 02.12.2026, a Pacioli nie ma na nie faktury zakupu. Z tym przyjęciem Pacioli miałoby o 4 więcej, niż jest na fakturach zakupu.',
};
/** Issue 460, as agent-tools/maybeReceived.ts words it. */
const received: MaybeTwice = {
  of: 'PurchaseReceipt',
  count: 1,
  documents: [
    {
      name: 'PREC-1004',
      date: '2026-12-02',
      items: ['Ghế gỗ'],
      words: receivedWords,
      fact: receivedWords,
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
    'On the approval of an invoice made from a shipment, or a shipment made from an invoice (issue 405): the posted documents to the same customer that may be for the same goods already. On a goods receipt made from a bill (issue 460): what came in and has no bill. Display only: a customer may buy the same item again.',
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
      id: 'typed-again',
      kind: 'other',
      label: 'An invoice typed by itself, after one of an order',
      render: () => note([typedAgain]),
    },
    {
      id: 'bill-typed-again',
      kind: 'other',
      label: 'The same for a bill, in Vietnamese',
      render: () => note([billTypedAgain], 'vi'),
    },
    {
      id: 'typed-again-pl',
      kind: 'other',
      label: 'The same for an invoice, in Polish',
      render: () => note([typedAgain], 'pl'),
    },
    {
      id: 'bought',
      kind: 'other',
      label: 'A goods receipt made from a bill, after goods that have no bill',
      render: () => note([received]),
    },
    {
      id: 'bought-batch',
      kind: 'other',
      label: 'The same in a batch, in Vietnamese',
      render: () =>
        note(
          [
            { ...received, schemaName: 'PurchaseReceipt', name: 'PREC-1007' },
            { ...invoiced, schemaName: 'SalesInvoice', name: 'SINV-1009' },
          ],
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
