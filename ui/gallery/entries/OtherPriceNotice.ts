import { h } from 'vue';
import OtherPriceNotice from '../../src/components/OtherPriceNotice.vue';
import type { OtherPrice, OtherPricesLeft } from '../../src/lib/view';
import { as, SIGNED_IN } from '../as';
import { defineEntry } from '../types';

/** As agent-tools/otherPriceNote.ts words them. */
const note: OtherPrice = {
  account: 'Hàng mua đang đi đường',
  amount: '-80000',
  goods: [
    {
      item: 'Tea box',
      receipts: ['PREC-1001'],
      units: 8,
      receiptRate: '80000',
      billRate: '90000',
      amount: '-80000',
    },
  ],
  words: {
    en: 'Tea box: 8 at 80,000 đồng in PREC-1001, 90,000 đồng on this bill. 80,000 đồng would stay on the account “Goods received, not yet invoiced”, and your stock or the cost of what you sold would be wrong by as much.\nCompare the price with the supplier’s invoice. Does the invoice have more than you agreed? Ask the supplier before you approve.\nIs the bill wrong? Have your agent correct it.\nIs the goods receipt wrong? Don’t approve yet. If nothing of it was sold, moved or sent back and its month is open, have your agent discard this bill, enter the goods receipt again at the invoice’s price, and make the bill from that one. Otherwise approve the bill, as what you owe is right, and show your accountant the 80,000 đồng.',
    vi: 'Hộp trà: 8 giá 80.000 đồng trên PREC-1001, 90.000 đồng trên hóa đơn này. 80.000 đồng sẽ bị treo ở tài khoản “Hàng đã nhận, chưa có hóa đơn”, và giá trị hàng tồn kho hoặc giá vốn của hàng đã bán sẽ sai đúng số đó.\nHãy so sánh giá với hóa đơn của nhà cung cấp. Giá trên hóa đơn cao hơn giá đã thỏa thuận? Hãy hỏi nhà cung cấp trước khi duyệt.\nHóa đơn này sai? Hãy yêu cầu agent sửa.\nPhiếu nhập kho sai? Đừng duyệt vội. Nếu chưa có hàng nào của phiếu này được bán, chuyển kho hoặc trả lại, và tháng đó chưa khóa sổ, hãy yêu cầu agent bỏ hóa đơn này, nhập lại phiếu nhập kho theo giá trên hóa đơn, rồi lập hóa đơn từ phiếu mới. Nếu không, hãy duyệt hóa đơn, vì số tiền bạn nợ là đúng, và cho kế toán xem số 80.000 đồng đó.',
    pl: 'pl',
  },
  next: '',
};
const row = (n: number): OtherPricesLeft['receipts'][number] => ({
  receipt: `PREC-${1000 + n}`,
  receipts: [`PREC-${1000 + n}`],
  invoices: [`PINV-${1000 + n}`],
  party: 'Green Hill Tea',
  date: '2026-08-01',
  amount: '-80000',
  documents: [
    { schemaName: 'PurchaseReceipt', name: `PREC-${1000 + n}` },
    { schemaName: 'PurchaseInvoice', name: `PINV-${1000 + n}` },
  ],
  words: {
    en: `PREC-${
      1000 + n
    } (Green Hill Tea): Tea box: 8 came in at 80,000 đồng and were billed at 90,000 đồng (PINV-${
      1000 + n
    }). 80,000 đồng is left on the account “Goods received, not yet invoiced”.`,
    vi: `PREC-${
      1000 + n
    } (Green Hill Tea): Hộp trà: 8 nhập với giá 80.000 đồng, trên hóa đơn là 90.000 đồng (PINV-${
      1000 + n
    }). 80.000 đồng còn treo ở tài khoản “Hàng đã nhận, chưa có hóa đơn”.`,
    pl: 'pl',
  },
});
const left = (isYearEnd: boolean, count = 2): OtherPricesLeft => ({
  count,
  account: note.account,
  amount: String(count * 80000),
  isYearEnd,
  summary: {
    en: `${count} goods receipts were billed at another price: ${(
      count * 80000
    ).toLocaleString('en')} đồng in all.`,
    vi: `${count} phiếu nhập kho có hóa đơn với giá khác: tổng cộng ${(
      count * 80000
    ).toLocaleString('de')} đồng.`,
    pl: 'pl',
  },
  todo: {
    en: `Compare each bill with the supplier’s invoice, and show the list to your accountant${
      isYearEnd ? ' before you close the year' : ''
    }. Is the bill right? Then your stock or the cost of what you sold is wrong. Is the bill wrong? Then what you owe is wrong, and the VAT with it. An entry that puts it right needs the number of the goods receipt or its bill in its remark: then Month end stops naming it.`,
    vi: `Hãy so sánh từng hóa đơn với hóa đơn của nhà cung cấp và cho kế toán xem danh sách này${
      isYearEnd ? ' trước khi khóa sổ năm' : ''
    }. Hóa đơn đã nhập đúng? Khi đó giá trị hàng tồn kho hoặc giá vốn của hàng đã bán bị sai. Hóa đơn đã nhập sai? Khi đó số tiền bạn nợ và thuế GTGT bị sai. Bút toán điều chỉnh phải ghi số phiếu nhập kho hoặc số hóa đơn trong phần diễn giải: khi đó phần khóa sổ cuối tháng sẽ không nhắc lại nữa.`,
    pl: 'pl',
  },
  receipts: Array.from({ length: count }, (_, i) => row(i + 1)),
});
type Props = { notes?: OtherPrice[]; left?: OtherPricesLeft };
const show = (props: Props, lang: 'en' | 'vi' = 'en') =>
  as({ ...SIGNED_IN.vnOwner, lang }, () => h(OtherPriceNotice, props));

export default defineEntry({
  id: 'other-price-notice',
  title: 'A bill at another price than its goods receipt',
  group: 'Document',
  source: 'OtherPriceNotice.vue',
  about:
    'A supplier’s bill has goods at another price than their goods receipt (issue 460). Asked on the bill’s draft, its approval and in a batch; at Month end one line with the list of what is left. Display only: nothing is stopped.',
  states: [
    {
      id: 'default',
      kind: 'default',
      label: 'On a bill: which of the two is wrong?',
      render: () => show({ notes: [note] }),
    },
    {
      id: 'batch',
      kind: 'long',
      label: 'A batch: each bill with its name, the steps once',
      render: () =>
        show({
          notes: ['PINV-1001', 'PINV-1002'].map((name) => ({
            ...note,
            schemaName: 'PurchaseInvoice',
            name,
            words: {
              ...note.words,
              en: note.words.en.replace('the 80,000 đồng.', 'the differences.'),
            },
          })),
        }),
    },
    {
      id: 'month-end',
      kind: 'other',
      label: 'At Month end: the list is closed',
      render: () => show({ left: left(false) }),
    },
    {
      id: 'year-end',
      kind: 'other',
      label: 'In the year’s last month: open, with all 53',
      render: () => show({ left: left(true, 53) }),
    },
    {
      id: 'vi',
      kind: 'other',
      label: 'In Vietnamese',
      render: () => show({ notes: [note] }, 'vi'),
    },
    {
      id: 'year-end-vi',
      kind: 'other',
      label: 'The year’s last month in Vietnamese',
      render: () => show({ left: left(true) }, 'vi'),
    },
  ],
  notApplicable: {
    focus: 'Its links and its list take focus as they do everywhere.',
    disabled: 'It has nothing to press but its list.',
    loading: 'Shown with the page’s data, never on its own.',
    error: 'It reads what the page already has; the page shows its errors.',
  },
});
