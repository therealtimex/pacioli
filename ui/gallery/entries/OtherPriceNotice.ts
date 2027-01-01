import { h } from 'vue';
import OtherPriceNotice from '../../src/components/OtherPriceNotice.vue';
import type { OrderVat, OtherPrice, OtherPricesLeft } from '../../src/lib/view';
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
    en: 'Tea box: 8 at 80,000 đồng in PREC-1001, 90,000 đồng on this bill. 80,000 đồng would stay on the account “Goods received, not yet invoiced”, and your stock or the cost of what you sold would be wrong by as much.\nCompare the price with the supplier’s invoice. Does the invoice have more than you agreed? Ask the supplier before you approve.\nIs the bill wrong? Have your agent correct it.\nIs the goods receipt wrong? Don’t approve yet. Is nothing of it sold, moved or sent back, its month open and no tax return filed for it? Then reject the request if one is waiting for you, and have your agent discard this bill, cancel the original goods receipt in Pacioli before replacing it, enter the new one with its own date at the invoice’s price, and make the bill from that one. If Pacioli refuses the cancel, stop and ask your accountant. Approve only after checking against the supplier’s invoice. In any other case approve the bill, as what you owe is right, and show your accountant the 80,000 đồng.',
    vi: 'Hộp trà: 8 giá 80.000 đồng trên PREC-1001, 90.000 đồng trên hóa đơn này. 80.000 đồng sẽ bị treo ở tài khoản “Hàng đã nhận, chưa có hóa đơn”, và giá trị hàng tồn kho hoặc giá vốn của hàng đã bán sẽ sai đúng số đó.\nHãy so sánh giá với hóa đơn của nhà cung cấp. Giá trên hóa đơn cao hơn giá đã thỏa thuận? Hãy hỏi nhà cung cấp trước khi duyệt.\nHóa đơn này sai? Hãy yêu cầu agent sửa.\nPhiếu nhập kho sai? Đừng duyệt vội. Chưa có hàng nào của phiếu này được bán, chuyển kho hoặc trả lại, tháng đó chưa khóa sổ và chưa nộp tờ khai thuế? Khi đó hãy từ chối yêu cầu nếu có yêu cầu đang chờ bạn duyệt, rồi bảo agent bỏ hóa đơn này, hủy phiếu nhập kho cũ trong Pacioli trước khi lập phiếu mới, nhập phiếu mới đúng ngày của nó theo giá trên hóa đơn và lập hóa đơn từ phiếu mới. Nếu Pacioli không cho hủy, hãy dừng lại và hỏi kế toán. Chỉ duyệt sau khi đã đối chiếu với hóa đơn của nhà cung cấp. Trong các trường hợp khác, hãy duyệt hóa đơn, vì số tiền bạn nợ là đúng, và cho kế toán xem số 80.000 đồng đó.',
    pl: 'pl',
  },
  next: '',
};
/** Issue 434: a bill in dollars, where the exchange rate can be why. */
const byRate: OtherPrice = {
  account: note.account,
  amount: '-3516',
  goods: [
    {
      item: 'Tea box',
      receipts: ['PREC-1001'],
      units: 10,
      receiptRate: '222387',
      billRate: '222738.6',
      amount: '-3516',
    },
  ],
  words: {
    en: 'Tea box: 10 at 222,387 đồng in PREC-1001, 222,739 đồng on this bill. 3,516 đồng would stay on the account “Goods received, not yet invoiced”.\nThe exchange rate may explain the price difference, or a part of it. Check the price in USD against the supplier’s invoice and your agreement.\nCheck the rate and how to account for the difference using your accountant’s instructions for this purchase. If those instructions don’t cover it or you’re unsure, show your accountant the invoice, receipt and details of any advance before approving. Have your agent correct any errors in the draft. Don’t cancel the receipt just because the rate changed.',
    vi: 'Hộp trà: 10 giá 222.387 đồng trên PREC-1001, 222.739 đồng trên hóa đơn này. 3.516 đồng sẽ bị treo ở tài khoản “Hàng đã nhận, chưa có hóa đơn”.\nChênh lệch giá, hoặc một phần chênh lệch, có thể do tỷ giá. Hãy đối chiếu đơn giá bằng USD với hóa đơn của nhà cung cấp và thỏa thuận mua hàng.\nHãy kiểm tra tỷ giá và cách xử lý chênh lệch theo hướng dẫn của kế toán áp dụng cho lần mua này. Nếu hướng dẫn chưa bao quát trường hợp này hoặc bạn chưa chắc, hãy cho kế toán xem hóa đơn, phiếu nhập kho và thông tin về khoản trả trước, nếu có, trước khi duyệt. Nếu bản nháp có sai sót, hãy yêu cầu trợ lý sửa. Đừng hủy phiếu nhập kho chỉ vì tỷ giá thay đổi.',
    pl: 'pl',
  },
  next: '',
};
/** Issue 434, as agent-tools/typedBillPrice.ts words it. */
const typed: OtherPrice = {
  ...note,
  isTyped: true,
  words: {
    en: 'Tea box: Pacioli found no matching bill for 8 units on PREC-1001 at 80,000 đồng per unit. This draft shows 90,000 đồng per unit.\nIs this bill for the goods on PREC-1001? Check the supplier’s invoice, quantities, prices and exchange rate. For the units shown, the price difference could leave 80,000 đồng on account “Goods received, not yet invoiced”. If this invoice covers only goods on PREC-1001, don’t approve this draft. Have your agent check that the bill can be made from that receipt, replace this draft with the linked draft and compare it with the supplier’s invoice. Check any remaining price difference before approving. Don’t receive the goods again.\nIf it’s a separate purchase, this warning alone is no reason to reject it.',
    vi: 'Hộp trà: Pacioli chưa tìm thấy hóa đơn khớp với 8 đơn vị trên phiếu nhập kho PREC-1001, đơn giá 80.000 đồng. Đơn giá trên bản nháp này là 90.000 đồng.\nHóa đơn này có phải cho số hàng trên PREC-1001 không? Hãy kiểm tra hóa đơn của nhà cung cấp, số lượng, giá và tỷ giá. Với số hàng nêu trên, chênh lệch giá có thể khiến tài khoản “Hàng đã nhận, chưa có hóa đơn” còn dư 80.000 đồng. Nếu hóa đơn này chỉ gồm hàng trên phiếu nhập kho PREC-1001, đừng duyệt bản nháp này. Hãy yêu cầu trợ lý kiểm tra xem có thể lập hóa đơn từ phiếu đó không, thay bản nháp này bằng bản nháp lập từ phiếu và đối chiếu với hóa đơn của nhà cung cấp. Hãy kiểm tra phần chênh lệch giá còn lại trước khi duyệt. Đừng nhập kho số hàng này lần nữa.\nNếu đây là một lần mua khác, riêng cảnh báo này không phải là lý do để từ chối.',
    pl: 'pl',
  },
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
    }. Is the bill right? Then your stock or the cost of what you sold is wrong. Is the bill wrong? Then what you owe is wrong, and the VAT with it. Is an entry made for it? Include the receipt or bill number in the remark so Month end can match the entry.`,
    vi: `Hãy so sánh từng hóa đơn với hóa đơn của nhà cung cấp và cho kế toán xem danh sách này${
      isYearEnd ? ' trước khi khóa sổ năm' : ''
    }. Hóa đơn đã nhập đúng? Khi đó giá trị hàng tồn kho hoặc giá vốn của hàng đã bán bị sai. Hóa đơn đã nhập sai? Khi đó số tiền bạn nợ và thuế GTGT bị sai. Có bút toán điều chỉnh? Hãy ghi số phiếu nhập kho hoặc số hóa đơn trong phần diễn giải, để phần khóa sổ cuối tháng đối chiếu được bút toán.`,
    pl: 'pl',
  },
  receipts: Array.from({ length: count }, (_, i) => row(i + 1)),
});
/** Issue 474, as agent-tools/orderVatNote.ts words it. */
const orderVat: OrderVat = {
  account: 'Hàng mua đang đi đường',
  goods: [
    {
      ...{ item: 'Tea box', bill: 'PINV-1001', units: 6 },
      ...{ amount: '60000', way: 'receive' },
    },
  ],
  words: {
    en: 'Tea box: bill PINV-1001, made from the same order, has 6 of these units. 60,000 đồng of its VAT would stay on the account “Goods received, not yet invoiced”, and your stock or the cost of what you sell would be too low by as much.\nDon’t approve this. Is a request waiting for you? Reject it. Then have your agent discard this goods receipt and make a new one from bill PINV-1001, for the goods that came in: then the VAT is part of what they cost.',
    vi: 'Hộp trà: hóa đơn PINV-1001, lập từ cùng đơn mua hàng, có 6 đơn vị trong số này. 60.000 đồng thuế GTGT của hóa đơn sẽ bị treo ở tài khoản “Hàng đã nhận, chưa có hóa đơn”, và giá trị hàng tồn kho hoặc giá vốn của hàng đã bán sẽ thấp hơn thực tế đúng số đó.\nĐừng duyệt. Có yêu cầu đang chờ bạn duyệt? Hãy từ chối yêu cầu đó. Sau đó yêu cầu agent bỏ phiếu nhập kho này và lập phiếu mới từ hóa đơn PINV-1001, cho số hàng đã về: khi đó thuế GTGT được tính vào giá của hàng.',
    pl: 'pl',
  },
  next: '',
};
const orderVatLeft: OtherPricesLeft = {
  ...left(false, 1),
  amount: '60000',
  summary: {
    en: '1 goods receipt is without the VAT of its bill: 60,000 đồng.',
    vi: '1 phiếu nhập kho chưa có thuế GTGT của hóa đơn: 60.000 đồng.',
    pl: 'pl',
  },
  todo: {
    en: 'The goods receipt and its bill were both made from the order, so this VAT isn’t in the cost of the goods. Your stock or the cost of what you sold is too low by it. What you owe is right. Cancel nothing, and ask your accountant about this list, if a month or year of these documents or of the payment is closed, a tax return is filed for one, some of this VAT has been put right already, the goods receipts don’t have all that the bill has, or the bill has a discount. Otherwise have your agent cancel the bill, its payment first if there is one, and make the bill again from the goods receipt, with the same date, invoice number and VAT; with several goods receipts, one bill from each, the later ones as part of the same VAT invoice. Only change the records in Pacioli. Restore the original payment against the replacement bills, with the same date, amount and account. Do not pay again. Then check that the bills come to the supplier’s invoice, and that what you owe is the same as before. Is an entry made for it? Include the receipt or bill number in the remark so Month end can match the entry.',
    vi: 'Phiếu nhập kho và hóa đơn đều được lập từ đơn mua hàng, nên số thuế GTGT này chưa nằm trong giá của hàng.',
    pl: 'pl',
  },
  receipts: [
    {
      ...row(1),
      amount: '-60000',
      words: {
        en: 'PREC-1001 (Green Hill Tea): billed by PINV-1001. 60,000 đồng is left on the account “Goods received, not yet invoiced”.',
        vi: 'PREC-1001 (Green Hill Tea): hóa đơn PINV-1001. 60.000 đồng còn treo ở tài khoản “Hàng đã nhận, chưa có hóa đơn”.',
        pl: 'pl',
      },
    },
  ],
};
/** Issue 434, as agent-tools/pricesLeft.ts words them. */
const typedLeft: OtherPricesLeft = {
  ...left(false, 1),
  amount: '80000',
  summary: {
    en: '1 separately entered bill may match goods receipts.',
    vi: '1 hóa đơn nhập riêng có thể khớp với phiếu nhập kho.',
    pl: 'pl',
  },
  todo: {
    en: 'Check each suggested match against the supplier’s invoice. Pacioli hasn’t linked the documents. If they concern different purchases, make no entry for this suggestion. If they match or you’re unsure, show your accountant the documents and any earlier corrections before making an entry, entering another bill or cancelling anything. The “Goods received, not yet invoiced” report still shows the documents separately. If a correction is needed, include the receipt or bill number in the entry’s description to help Month end identify it.',
    vi: 'Hãy đối chiếu từng trường hợp được gợi ý với hóa đơn của nhà cung cấp. Pacioli chưa liên kết các chứng từ này. Nếu chúng thuộc các lần mua khác nhau, đừng lập bút toán theo gợi ý này. Nếu chúng khớp hoặc bạn chưa chắc, hãy cho kế toán xem các chứng từ và mọi điều chỉnh trước đó trước khi lập bút toán, nhập thêm hóa đơn hoặc hủy chứng từ. Báo cáo “Hàng đã nhận, chưa có hóa đơn” vẫn hiển thị riêng các chứng từ. Nếu cần điều chỉnh, hãy ghi số phiếu nhập kho hoặc số hóa đơn trong phần diễn giải để giúp Pacioli nhận diện bút toán khi khóa sổ cuối tháng.',
    pl: 'pl',
  },
  receipts: [
    {
      ...row(1),
      amount: '-80000',
      words: {
        en: 'PREC-1001 (Green Hill Tea): may relate to the same purchase as PINV-1001. Tea box: 8 came in at 80,000 đồng, and PINV-1001 has 90,000 đồng. If they match, the difference for these documents on “Goods received, not yet invoiced” is 80,000 đồng debit.',
        vi: 'PREC-1001 (Green Hill Tea): có thể thuộc cùng lần mua với PINV-1001. Hộp trà: 8 nhập với giá 80.000 đồng, trên PINV-1001 là 90.000 đồng. Nếu các chứng từ khớp nhau, chênh lệch của các chứng từ này trên tài khoản “Hàng đã nhận, chưa có hóa đơn” là Nợ 80.000 đồng.',
        pl: 'pl',
      },
    },
  ],
};
const smallLeft: OtherPricesLeft = {
  ...typedLeft,
  amount: '14',
  summary: {
    en: 'Small differences on “Goods received, not yet invoiced” · 1 receipt · 14 đồng credit.',
    vi: 'Chênh lệch nhỏ trên tài khoản “Hàng đã nhận, chưa có hóa đơn” · 1 phiếu nhập kho · Có 14 đồng.',
    pl: 'pl',
  },
  todo: {
    en: 'Check the receipts, bills and any earlier corrections before making an entry. Confirm that the documents belong together. Rounding unit prices to the nearest ten may explain the differences. Don’t correct the same difference twice.',
    vi: 'Trước khi lập bút toán, hãy kiểm tra các phiếu nhập kho, hóa đơn và mọi điều chỉnh trước đó. Hãy xác nhận các chứng từ thuộc cùng lần mua. Chênh lệch có thể do làm tròn đơn giá đến hàng chục. Đừng điều chỉnh cùng một khoản chênh lệch hai lần.',
    pl: 'pl',
  },
  receipts: [
    {
      ...row(1),
      amount: '14',
      words: {
        en: 'PREC-1001 (Green Hill Tea): Tea box: 10 came in at 222,740 đồng and were billed at 222,739 đồng (PINV-1001). The difference for these documents on “Goods received, not yet invoiced” is 14 đồng credit.',
        vi: 'PREC-1001 (Green Hill Tea): Hộp trà: 10 nhập với giá 222.740 đồng, trên hóa đơn là 222.739 đồng (PINV-1001). Chênh lệch của các chứng từ này trên tài khoản “Hàng đã nhận, chưa có hóa đơn” là Có 14 đồng.',
        pl: 'pl',
      },
    },
  ],
};
type Props = {
  notes?: OtherPrice[];
  orderVats?: OrderVat[];
  left?: OtherPricesLeft;
  isOrderVat?: boolean;
};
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
      id: 'rate',
      kind: 'other',
      label: 'A bill in dollars: the rate can be why',
      render: () => show({ notes: [byRate] }),
    },
    {
      id: 'rate-vi',
      kind: 'other',
      label: 'The same in Vietnamese',
      render: () => show({ notes: [byRate] }, 'vi'),
    },
    {
      id: 'typed',
      kind: 'other',
      label: 'A bill typed by itself: is it for these goods?',
      render: () => show({ notes: [typed] }),
    },
    {
      id: 'typed-vi',
      kind: 'other',
      label: 'The same in Vietnamese',
      render: () => show({ notes: [typed] }, 'vi'),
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
    {
      id: 'typed-left',
      kind: 'other',
      label: 'At Month end: typed bills that may belong to goods',
      render: () => show({ left: typedLeft }),
    },
    {
      id: 'typed-left-vi',
      kind: 'other',
      label: 'The same in Vietnamese',
      render: () => show({ left: typedLeft }, 'vi'),
    },
    {
      id: 'small-left',
      kind: 'other',
      label: 'At Month end: prices rounded to tens, in one row',
      render: () => show({ left: smallLeft }),
    },
    {
      id: 'order-vat',
      kind: 'other',
      label: 'On a goods receipt: a bill of the same order has the goods',
      render: () => show({ orderVats: [orderVat] }),
    },
    {
      id: 'order-vat-vi',
      kind: 'other',
      label: 'The same in Vietnamese',
      render: () => show({ orderVats: [orderVat] }, 'vi'),
    },
    {
      id: 'order-vat-left',
      kind: 'other',
      label: 'At Month end: the VAT that such bills left',
      render: () => show({ left: orderVatLeft, isOrderVat: true }),
    },
  ],
  notApplicable: {
    focus: 'Its links and its list take focus as they do everywhere.',
    disabled: 'It has nothing to press but its list.',
    loading: 'Shown with the page’s data, never on its own.',
    error: 'It reads what the page already has; the page shows its errors.',
  },
});
