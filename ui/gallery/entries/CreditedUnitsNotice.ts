import { h } from 'vue';
import CreditedUnitsNotice from '../../src/components/CreditedUnitsNotice.vue';
import type { CreditedBeforeSent } from '../../src/lib/view';
import { as, SIGNED_IN } from '../as';
import { defineEntry } from '../types';

type Goods = CreditedBeforeSent['goods'][number];
/** As agent-tools/creditedBeforeSent.ts words them. Made-up documents. */
const chairs: Goods = {
  item: 'Ghế gỗ',
  units: 10,
  credited: 4,
  rest: 6,
  notes: ['SINV-1002'],
  fact: {
    en: '4 Ghế gỗ were credited (SINV-1002).',
    vi: 'Hóa đơn điều chỉnh giảm SINV-1002: đã trừ 4 Ghế gỗ.',
    pl: 'Faktura korygująca SINV-1002: odjęto 4 Ghế gỗ.',
  },
  words: {
    en: '4 Ghế gỗ were credited (SINV-1002). If the customer gets that many fewer, 6 belong on this shipment, not 10: reject this and have it changed. If the credit only lowered the price, or the goods are to be sent all the same, 10 is right.',
    vi: 'Hóa đơn điều chỉnh giảm SINV-1002: đã trừ 4 Ghế gỗ. Nếu khách nhận ít đi đúng số đó, phiếu xuất kho này chỉ xuất 6, không phải 10: hãy từ chối và cho sửa lại. Nếu chỉ giảm giá, hoặc vẫn giao số hàng đó, thì 10 là đúng.',
    pl: 'Faktura korygująca SINV-1002: odjęto 4 Ghế gỗ. Jeśli klient dostaje o tyle mniej, na tym wydaniu powinno być 6, a nie 10: odrzuć i zleć zmianę. Jeśli korekta tylko obniżyła cenę albo towar ma być mimo to wysłany, 10 jest poprawne.',
  },
};
/** The same when some were sent earlier. */
const chairsSent: Goods = {
  ...chairs,
  words: {
    en: `${chairs.words.en} Or were the credited ones sent earlier, and do they come back? Then 10 is right too.`,
    vi: `${chairs.words.vi} Hoặc số hàng bị trừ đã giao trước đó và sẽ được trả lại? Khi đó 10 cũng đúng.`,
    pl: `${chairs.words.pl} A może odjęty towar wysłano już wcześniej i wróci? Wtedy 10 też jest poprawne.`,
  },
};
/** From an order, all of them credited, by two notes. */
const lamps: Goods = {
  item: 'Đèn bàn',
  units: 12,
  credited: 12,
  rest: 0,
  notes: ['SINV-1004', 'SINV-1006'],
  fact: {
    en: '12 Đèn bàn were credited (SINV-1004, SINV-1006).',
    vi: 'Hóa đơn điều chỉnh giảm SINV-1004, SINV-1006: đã trừ 12 Đèn bàn.',
    pl: 'Faktura korygująca SINV-1004, SINV-1006: odjęto 12 Đèn bàn.',
  },
  words: {
    en: '12 Đèn bàn were credited (SINV-1004, SINV-1006). If the customer gets that many fewer, none belong on this shipment: reject this and have it changed or discarded. The order still has them: have it amended too, or closed if nothing more is to come. Otherwise they are drafted again next time. If the credit only lowered the price, or the goods are to be sent all the same, 12 is right.',
    vi: 'Hóa đơn điều chỉnh giảm SINV-1004, SINV-1006: đã trừ 12 Đèn bàn. Nếu khách nhận ít đi đúng số đó, phiếu xuất kho này không còn gì để xuất của mặt hàng này: hãy từ chối và cho sửa hoặc hủy bản nháp. Đơn hàng vẫn còn số hàng đó: hãy cho sửa cả đơn hàng, hoặc đóng đơn hàng nếu không còn gì để giao nhận. Nếu không, lần sau chúng lại được đưa vào bản nháp. Nếu chỉ giảm giá, hoặc vẫn giao số hàng đó, thì 12 là đúng.',
    pl: 'Faktura korygująca SINV-1004, SINV-1006: odjęto 12 Đèn bàn. Jeśli klient dostaje o tyle mniej, na tym wydaniu nie powinno być tego towaru: odrzuć i zleć zmianę albo usunięcie szkicu. Zamówienie nadal je zawiera: zleć też jego zmianę albo zamknięcie, jeśli nic więcej nie ma być dostarczone. Inaczej następnym razem znów trafią do szkicu. Jeśli korekta tylko obniżyła cenę albo towar ma być mimo to wysłany, 12 jest poprawne.',
  },
};
const paint: Goods = {
  item: 'Sơn',
  units: 2.5,
  credited: 0.5,
  rest: 2,
  notes: ['PINV-1003'],
  fact: {
    en: '0.5 Sơn were debited (PINV-1003).',
    vi: 'Hóa đơn điều chỉnh giảm PINV-1003: đã trừ 0,5 Sơn.',
    pl: 'Faktura korygująca PINV-1003: odjęto 0,5 Sơn.',
  },
  words: {
    en: '0.5 Sơn were debited (PINV-1003). If that many fewer came, 2 belong on this goods receipt, not 2.5: reject this and have it changed. If the debit note only lowered the price, or all 2.5 came, 2.5 is right.',
    vi: 'Hóa đơn điều chỉnh giảm PINV-1003: đã trừ 0,5 Sơn. Nếu hàng về ít đi đúng số đó, phiếu nhập kho này chỉ nhập 2, không phải 2,5: hãy từ chối và cho sửa lại. Nếu chỉ giảm giá, hoặc cả 2,5 đã về, thì 2,5 là đúng.',
    pl: 'Faktura korygująca PINV-1003: odjęto 0,5 Sơn. Jeśli przyszło o tyle mniej, na tym przyjęciu powinno być 2, a nie 2,5: odrzuć i zleć zmianę. Jeśli korekta tylko obniżyła cenę albo przyszło wszystkie 2,5, 2,5 jest poprawne.',
  },
};
const shipment = (goods: Goods[]): CreditedBeforeSent => ({
  of: 'Shipment',
  goods,
});
const receipt: CreditedBeforeSent = { of: 'PurchaseReceipt', goods: [paint] };
const inBatch: CreditedBeforeSent[] = [
  { ...shipment([chairs, lamps]), schemaName: 'Shipment', name: 'SHPM-1011' },
  { ...receipt, schemaName: 'PurchaseReceipt', name: 'PREC-1012' },
];
const show = (notes: CreditedBeforeSent[], lang: 'en' | 'vi' | 'pl' = 'en') =>
  as({ ...SIGNED_IN.vnOwner, lang }, () => h(CreditedUnitsNotice, { notes }));

export default defineEntry({
  id: 'credited-units-notice',
  title: 'Goods that were credited before they were sent',
  group: 'Document',
  source: 'CreditedUnitsNotice.vue',
  about:
    'On the approval of a shipment or goods receipt with units that a credit or debit note took off (issue 472). It asks: the books don’t tell a note for goods from one that only lowered the price. Display only.',
  states: [
    {
      id: 'default',
      kind: 'default',
      label: 'Four of ten credited',
      render: () => show([shipment([chairs])]),
    },
    {
      id: 'receipt',
      kind: 'other',
      label: 'A goods receipt',
      render: () => show([receipt]),
    },
    ...(['en', 'vi', 'pl'] as const).map((lang) => ({
      id: `sent-${lang}`,
      kind: 'other' as const,
      label: `Some were sent earlier, ${lang}`,
      render: () => show([shipment([chairsSent])], lang),
    })),
    {
      id: 'batch',
      kind: 'other',
      label: 'A shipment and a goods receipt of a batch',
      render: () => show(inBatch),
    },
    {
      id: 'order',
      kind: 'long',
      label: 'Two items, one of them credited in full, from an order',
      render: () => show([shipment([chairs, lamps])]),
    },
    {
      id: 'vi',
      kind: 'long',
      label: 'The same in Vietnamese',
      render: () => show([shipment([chairs, lamps])], 'vi'),
    },
    {
      id: 'pl',
      kind: 'long',
      label: 'The same in Polish',
      render: () => show([shipment([chairs, lamps])], 'pl'),
    },
    {
      id: 'batch-vi',
      kind: 'long',
      label: 'The batch in Vietnamese',
      render: () => show(inBatch, 'vi'),
    },
    {
      id: 'batch-pl',
      kind: 'long',
      label: 'The batch in Polish',
      render: () => show(inBatch, 'pl'),
    },
  ],
  notApplicable: {
    focus: 'Its links have the app’s own focus ring.',
    disabled: 'Nothing in it can be used.',
    loading: 'It comes with its page, never on its own.',
    error: 'It comes with its page, never on its own.',
  },
});
