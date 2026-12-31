import { h } from 'vue';
import type {
  GoodsAcross,
  GoodsAcrossYearEnd,
} from '../../../agent-tools/viewTypes';
import GoodsAcrossYearEndNotice from '../../src/components/GoodsAcrossYearEndNotice.vue';
import { as, SIGNED_IN } from '../as';
import { LONG_WORD } from '../demo';
import { defineEntry } from '../types';

/** Issues 405, 409: agent-tools/goodsAcrossYearEnd.ts. Made-up documents. */
const some = (
  count: number,
  own: string,
  other: string | null,
  words: GoodsAcross['words'],
  party = 'Nội thất An Bình'
): GoodsAcross => ({
  count,
  words,
  documents: Array.from({ length: count }, (_, i) => ({
    name: `${own}-${2008 + i}`,
    party,
    date: '2026-12-30',
    ...(own === 'SHPM' || other ? { cost: '30000000.00' } : {}),
    ...(own === 'SINV' || other ? { revenue: '50000000.00' } : {}),
    ...(other
      ? { others: [{ name: `${other}-${3001 + i}`, date: '2027-01-05' }] }
      : {}),
  })),
});
const later = (count: number, party?: string) =>
  some(
    count,
    'SHPM',
    'SINV',
    {
      en: `Shipped by 31 Dec 2026 and invoiced after it: ${count}. Their cost is in this year. Their revenue is in the next. If the customers had the goods by 31 Dec 2026, the revenue belongs to this year too, and this year’s profit and the income tax on it are usually too low. Don’t give an invoice an earlier date. Ask your accountant before you close the year.`,
      vi: `Đã xuất giao đến ngày 31/12/2026 nhưng lập hóa đơn sau ngày đó: ${count}. Giá vốn nằm trong năm nay, còn doanh thu nằm ở năm sau. Nếu khách đã nhận hàng chậm nhất ngày 31/12/2026 thì doanh thu cũng thuộc năm nay; khi đó lợi nhuận năm nay và thuế thu nhập tính trên đó thường bị thấp. Đừng ghi lùi ngày hóa đơn. Hãy hỏi kế toán trước khi khóa sổ năm.`,
      pl: `Wydane do 31.12.2026, a zafakturowane później: ${count}. Koszt jest w tym roku, a przychód w następnym. Zapytaj księgowego, zanim zamkniesz rok.`,
    },
    party
  );
const notShipped = (count: number) =>
  some(count, 'SINV', null, {
    en: `Invoiced by 31 Dec 2026, and Pacioli finds no shipment for some or all of it: ${count}. Their revenue is in this year, without a cost. If the goods left by 31 Dec 2026, enter the shipment with the day they really left.`,
    vi: `Đã lập hóa đơn đến ngày 31/12/2026 nhưng Pacioli không tìm thấy phiếu xuất kho cho một phần hoặc toàn bộ số hàng: ${count}. Doanh thu nằm trong năm nay mà chưa có giá vốn.`,
    pl: `Zafakturowane do 31.12.2026, a Pacioli nie znajduje wydania na część lub całość: ${count}. Przychód jest w tym roku, bez kosztu.`,
  });
const show = (goods: Omit<GoodsAcrossYearEnd, 'lastDay' | 'currency'>) =>
  h(GoodsAcrossYearEndNotice, {
    goods: { lastDay: '2026-12-31', currency: 'VND', ...goods },
  });
const BOTH = { invoicedLater: later(2), notShipped: notShipped(1) };

const maybeSame = (
  of: GoodsAcross,
  names: string[],
  en: string
): GoodsAcross => ({
  ...of,
  words: { ...of.words, en },
  documents: of.documents.map((d) => ({
    ...d,
    maybeSame: names,
    maybeSameCount: names.length,
  })),
});
const SAME =
  'has the same customer and the same goods; the list names it beside each. If it is the same sale, make no second invoice and no second shipment.';
const MAYBE_SAME = {
  notInvoiced: maybeSame(
    some(1, 'SHPM', null, { en: '', vi: '', pl: '' }),
    ['SINV-2008'],
    `Shipped by 31 Dec 2026, and Pacioli finds no invoice for some or all of it: 1. The cost is in this year.\nFor 1 of these, there is an invoice without a shipment that ${SAME}\nFirst look whether these goods are invoiced already, on an invoice that isn’t linked to the shipment. If it has all of them and is dated in this year, there is nothing to do, though they stay on this list: don’t make a second invoice. If any part of a sale still needs an invoice, check when it’s due. If you’ve already filed the VAT return for that period or changed VAT methods, ask your accountant before invoicing. When due, invoice only the missing part from the shipment. If overdue, do it promptly with the actual issue date.`
  ),
  notShipped: maybeSame(
    notShipped(1),
    ['SHPM-2008'],
    `Invoiced by 31 Dec 2026, and Pacioli finds no shipment for some or all of it: 1. Their revenue is in this year, without a cost.\nFor 1 of these, there is a shipment without an invoice that ${SAME}`
  ),
};
const partly = some(1, 'SHPM', null, {
  en: 'Shipped by 31 Dec 2026, and Pacioli finds no invoice for some or all of it: 1. The cost is in this year.\nSome shipments are invoiced only in part; the list says how much isn’t. Does the customer still have to pay for it? Then follow the advice below before your agent invoices it from the shipment. Did you give it away, or agree on one price for all? Then don’t invoice it as a sale, and ask your accountant what the invoice needs. In Vietnam, goods given away and samples need an invoice too.\nFirst look whether these goods are invoiced already, on an invoice that isn’t linked to the shipment. If it has all of them and is dated in this year, there is nothing to do, though they stay on this list: don’t make a second invoice. If any part of a sale still needs an invoice, check when it’s due. If you’ve already filed the VAT return for that period or changed VAT methods, ask your accountant before invoicing. When due, invoice only the missing part from the shipment. If overdue, do it promptly with the actual issue date.',
  vi: '',
  pl: '',
});
const PARTLY = {
  notInvoiced: {
    ...partly,
    documents: partly.documents.map((d) => ({
      ...d,
      partly: {
        invoices: ['SINV-2001', 'SINV-2004'],
        goods: [
          { item: 'Ghế gỗ', rest: 3, shipped: 7 },
          { item: 'Sơn dầu', rest: 0.5, shipped: 12 },
        ],
      },
    })),
  },
  smallNotInvoiced: {
    count: 4,
    amount: '1500000.00',
    documents: [],
    words: {
      en: 'Shipments with less than 1% of an item not invoiced: 4, together 1,500,000 đồng before tax. That is usually only rounding of the weight. If the amount is too high for that, ask your agent which shipments they are.',
      vi: '',
      pl: '',
    },
  },
};

export default defineEntry({
  id: 'goods-across-year-end',
  title: 'Goods on two sides of the year’s end',
  group: 'Document',
  source: 'GoodsAcrossYearEndNotice.vue',
  about:
    'Month end, for a period that ends on the year’s last day (issues 405 and 409): goods shipped in the year and invoiced after it, invoiced in it and shipped after it, or with one of the two only. The cost is in one year and the revenue in the other. It stops nothing. The words come from the server; more than three documents of a kind are folded.',
  states: [
    {
      id: 'default',
      kind: 'default',
      label: 'Two kinds',
      render: () => show(BOTH),
    },
    {
      id: 'default-vi',
      kind: 'other',
      label: 'The same, in Vietnamese',
      render: () => as({ ...SIGNED_IN.vnOwner, lang: 'vi' }, () => show(BOTH)),
    },
    {
      id: 'maybe-same',
      kind: 'other',
      label: 'The same customer and item on both lists',
      render: () => show(MAYBE_SAME),
    },
    {
      id: 'partly',
      kind: 'other',
      label: 'A shipment invoiced in part, and small rests',
      render: () => show(PARTLY),
    },
    {
      id: 'focus',
      kind: 'focus',
      label: 'Many: folded, Show documents has the focus',
      render: () => show({ invoicedLater: later(24) }),
      focus: '[data-test="goods-invoicedLater-toggle"]',
    },
    {
      id: 'long',
      kind: 'long',
      label: 'A customer with a long, unbroken name',
      render: () => show({ invoicedLater: later(1, LONG_WORD) }),
    },
  ],
  notApplicable: {
    disabled: 'Nothing here is disabled.',
    loading: 'Shown once the check has read the books.',
    error: 'The page says its own errors.',
  },
});
